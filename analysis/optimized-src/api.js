// 四类接口的缓存读取、批量缓存写入、原生超时请求封装。
function safeGetCacheItem(key) {
  if (!hasScriptCache() || typeof scriptResourceCache.get !== "function") return null;
  try { return scriptResourceCache.get(key); } catch { return null; }
}

function safeGetCacheTime(key) {
  if (!hasScriptCache() || typeof scriptResourceCache.gettime !== "function") return NaN;
  try {
    const value = scriptResourceCache.gettime(key);
    if (value === null || value === undefined) return NaN;
    const num = Number(value);
    return Number.isFinite(num) ? num : NaN;
  } catch { return NaN; }
}

// 运行结束统一调用一次真实 _persist 落盘；任何异常都不影响节点结果返回。
function flushScriptCacheOnce(state) {
  if (!state.cacheDirty) return;
  state.cacheDirty = false;
  if (!hasScriptCache() || typeof scriptResourceCache._persist !== "function") return;
  try { scriptResourceCache._persist(); } catch (error) { delog("缓存统一落盘失败(已忽略): " + (error && error.message)); }
}

async function cachedQuery(state, { cache, cacheKey, timeoutLabel, timeoutMs, request, parse, isCacheable }) {
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const pending = (async () => {
    const cached = safeGetCacheItem(cacheKey);
    if (cached !== null && cached !== undefined && isCacheable(cached)) {
      state.apiRead++;
      return cached;
    }
    const ms = state.onen && state.cd >= 1 ? state.cd : timeoutMs;
    const options = request();
    options.timeout = ms; // 同时交给底层原生超时，让超时请求真正断开，不堆积后台连接
    const response = await withTimeout($.http.get(options), ms + 200, timeoutLabel);
    if (response && typeof response.statusCode === "number" && response.statusCode >= 400) {
      throw new Error(timeoutLabel + "-HTTP-" + response.statusCode);
    }
    const data = parse(JSON.parse(response.body));
    if (isCacheable(data) && hasScriptCache() && typeof scriptResourceCache.set === "function") {
      try {
        // 借用官方 set 写入真实 resourceCache（官方 {time, data} 格式与正确 TTL），跳过每次 set 的整表落盘。
        scriptResourceCache.set.call(
          state.batchCacheThis,
          cacheKey,
          data,
          state.cacheTtlMs === null ? undefined : state.cacheTtlMs
        );
        state.cacheDirty = true;
        state.apiWrite++;
      } catch (error) {
        delog("写入缓存内存失败(不影响命名): " + (error && error.message));
      }
    }
    return data;
  })();
  cache.set(cacheKey, pending);
  pending.catch(() => {}); // 防止共享 Promise 产生未处理拒绝，原 pending 仍原样返回给调用方
  return pending;
}

function isUsableLandingData(data) {
  return Boolean(
    data && typeof data === "object" &&
    typeof data.country === "string" && data.country.trim() !== "" &&
    typeof data.countryCode === "string" && /^[A-Za-z]{2}$/.test(data.countryCode) &&
    typeof data.query === "string" && data.query.trim() !== ""
  );
}

function markLandingFailure(state, cacheKey) {
  state.negLandingMem.add(cacheKey);
  const negKey = "ng3-" + cacheKey;
  if (!hasScriptCache() || typeof scriptResourceCache.set !== "function") return;
  try {
    scriptResourceCache.set.call(state.batchCacheThis, negKey, 1, LANDING_NEG_TTL_MS);
    state.cacheDirty = true;
  } catch (error) { delog("写入负缓存失败(已忽略): " + (error && error.message)); }
}

async function queryLanding(state, node) {
  const landingKey = getLandingKey(state, node);
  const negKey = "ng3-" + landingKey;
  if (state.negLandingMem.has(landingKey) || safeGetCacheItem(negKey)) {
    throw new Error("landing-failed-cached");
  }
  return cachedQuery(state, {
    cache: state.landingCache,
    cacheKey: landingKey,
    timeoutLabel: "timeout-OUTIA",
    timeoutMs: state.timeout,
    isCacheable: isUsableLandingData,
    request() {
      const policy = ProxyUtils.produce([node], TARGET);
      if (typeof policy !== "string" || policy.trim() === "") throw new Error("produce-empty");
      return { url: IP_API_LANDING_URL, node: policy, "policy-descriptor": policy };
    },
    parse(raw) {
      if (!raw || raw.status !== "success") throw new Error((raw && raw.message) || "ip-api fail");
      const cc = typeof raw.countryCode === "string" ? raw.countryCode.toUpperCase() : "";
      if (typeof raw.country !== "string" || raw.country.trim() === "") throw new Error("落地结果缺少 country");
      if (!/^[A-Z]{2}$/.test(cc)) throw new Error("落地结果缺少有效 countryCode");
      if (typeof raw.query !== "string" || raw.query.trim() === "") throw new Error("落地结果缺少 ip");
      return {
        country: normalizeCountryName(raw.country, cc),
        countryCode: cc,
        city: typeof raw.city === "string" ? raw.city : "",
        query: raw.query.trim(),
        isp: typeof raw.isp === "string" ? raw.isp : "",
        regionName: typeof raw.regionName === "string" ? raw.regionName : "",
      };
    },
  }).catch((error) => {
    markLandingFailure(state, landingKey);
    throw error;
  });
}

async function resolveHost(state, host) {
  const literal = canonicalizeIp(host);
  if (literal) return literal;
  try {
    return await cachedQuery(state, {
      cache: state.aliCache,
      cacheKey: memoMD5(state, "al-" + host),
      timeoutLabel: "timeout-AliD",
      timeoutMs: state.timeout,
      isCacheable: (value) => isValidIPv4(value),
      request() {
        const dnsServer = ALI_DNS[Math.random() < 0.5 ? 0 : 1];
        return { url: `https://${dnsServer}/resolve?name=${encodeURIComponent(host)}&type=A&short=1` };
      },
      parse(resdata) {
        return Array.isArray(resdata) && typeof resdata[0] === "string" && isValidIPv4(resdata[0]) ? resdata[0] : "keyn";
      },
    });
  } catch (error) {
    // DNS 失败只回退使用原域名，绝不中断该节点后续落地命名
    delog(host + " DNS解析未成功，回退原地址: " + (error && error.message));
    return host;
  }
}

async function querySpec(state, ip) {
  return cachedQuery(state, {
    cache: state.specCache,
    cacheKey: memoMD5(state, "sc-" + ip),
    timeoutLabel: "timeout-SPEC",
    timeoutMs: state.timeout,
    isCacheable: (data) => Boolean(data && typeof data === "object" && typeof data.countryCode === "string"),
    request() { return { url: SPEEDTEST_URL + encodeURIComponent(ip) }; },
    parse(resdata) {
      if (!resdata || !resdata.data || typeof resdata.data !== "object") throw new Error((resdata && resdata.message) || "SPEC 返回缺少 data");
      const d = resdata.data;
      const cc = typeof d.countryCode === "string" && /^[A-Za-z]{2}$/.test(d.countryCode) ? d.countryCode.toUpperCase() : "";
      return {
        country: typeof d.country === "string" ? d.country : "",
        regionName: typeof d.province === "string" ? d.province : "",
        city: typeof d.city === "string" ? d.city : "",
        isp: typeof d.isp === "string" ? d.isp : "",
        ip: typeof d.ip === "string" ? d.ip : ip,
        countryCode: cc,
      };
    },
  });
}

async function queryEntry(state, ipOrHost) {
  return cachedQuery(state, {
    cache: state.entryCache,
    cacheKey: memoMD5(state, "ia-" + ipOrHost),
    timeoutLabel: "timeout-INIA",
    timeoutMs: state.timeout,
    isCacheable: (data) => Boolean(
      data && typeof data === "object" &&
      typeof data.country === "string" && data.country.trim() !== "" &&
      typeof data.countryCode === "string" && /^[A-Za-z]{2}$/.test(data.countryCode) &&
      typeof data.query === "string" && data.query.trim() !== ""
    ),
    request() { return { url: IPWHO_URL + encodeURIComponent(ipOrHost) + "?lang=zh-CN" }; },
    parse(raw) {
      if (!raw || !raw.success) throw new Error((raw && raw.message) || "ipwho.is error");
      if (typeof raw.country !== "string" || raw.country.trim() === "") throw new Error("入口结果缺少 country");
      const cc = typeof raw.country_code === "string" ? raw.country_code.toUpperCase() : "";
      if (!/^[A-Z]{2}$/.test(cc)) throw new Error("入口结果缺少有效 country_code");
      if (typeof raw.ip !== "string" || raw.ip.trim() === "") throw new Error("入口结果缺少 ip");
      return {
        country: normalizeCountryName(raw.country, cc),
        city: typeof raw.city === "string" ? raw.city : "",
        query: raw.ip,
        regionName: typeof raw.region === "string" ? raw.region : "",
        countryCode: cc,
        isp: (raw.connection && typeof raw.connection.isp === "string") ? raw.connection.isp : "",
      };
    },
  });
}
