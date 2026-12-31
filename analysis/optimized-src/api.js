// 接口查询与缓存：只缓存校验通过的数据；失败不写长期缓存（落地失败另记 10 分钟负缓存）。
function safeGetCacheItem(key) {
  if (!hasScriptCache() || typeof scriptResourceCache.get !== "function") return null;
  try { return scriptResourceCache.get(key); } catch { return null; }
}

function safeGetCacheTime(key) {
  // 官方 gettime 返回绝对过期时间戳（非剩余时间）
  if (!hasScriptCache() || typeof scriptResourceCache.gettime !== "function") return NaN;
  try {
    const value = scriptResourceCache.gettime(key);
    if (value === null || value === undefined) return NaN;
    const num = Number(value);
    return Number.isFinite(num) ? num : NaN;
  } catch { return NaN; }
}

function flushScriptCacheOnce(state) {
  if (!state.cacheDirty) return;
  state.cacheDirty = false;
  if (!hasScriptCache() || typeof scriptResourceCache._persist !== "function") return;
  try { scriptResourceCache._persist(); } catch (error) { delog("缓存统一落盘失败(已忽略): " + (error && error.message)); }
}

// memKey 默认等于 cacheKey，供备用补查传不同内存键绕开本轮已失败的 Promise。
async function cachedQuery(state, { cache, cacheKey, memKey = cacheKey, timeoutLabel, timeoutMs, request, parse, isCacheable, rawText = false }) {
  if (cache.has(memKey)) return cache.get(memKey);
  const pending = (async () => {
    const cached = safeGetCacheItem(cacheKey);
    if (cached !== null && cached !== undefined && isCacheable(cached)) {
      state.apiRead++;
      return cached;
    }
    const ms = state.onen && state.cd >= 1 ? state.cd : timeoutMs;
    const options = request();
    // options.timeout 让原生层超时断开 socket；外层计时器 ms+200 只兜底防 Promise 挂死
    options.timeout = ms;
    const response = await withTimeout($.http.get(options), ms + 200, timeoutLabel);
    if (response && typeof response.statusCode === "number" && response.statusCode >= 400) {
      throw new Error(timeoutLabel + "-HTTP-" + response.statusCode);
    }
    const data = parse(rawText ? String(response && response.body || "") : JSON.parse(response.body));
    if (isCacheable(data) && hasScriptCache() && typeof scriptResourceCache.set === "function") {
      try {
        // 借用官方 set 写官方 {time,data} 格式与 TTL，但跳过每次落盘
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
  cache.set(memKey, pending);
  pending.catch(() => {}); // 防未处理拒绝告警，原 pending 照常抛给调用方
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
  // 独立 ng3- 键存 10 分钟负缓存，不占用主缓存键，也不受 h/min 影响
  state.negLandingMem.add(cacheKey);
  const negKey = "ng3-" + cacheKey;
  if (!hasScriptCache() || typeof scriptResourceCache.set !== "function") return;
  try {
    scriptResourceCache.set.call(state.batchCacheThis, negKey, 1, LANDING_NEG_TTL_MS);
    state.cacheDirty = true;
  } catch (error) { delog("写入负缓存失败(已忽略): " + (error && error.message)); }
}

function isRateLimitError(error) {
  // ip-api 限流除了 HTTP 429，也可能是 HTTP 200 且 message 含 quota / too many requests
  const msg = String((error && error.message) || error || "");
  return /HTTP-429|HTTP-403.*rate|rate\s*limit|quota|too\s+many\s+requests/i.test(msg);
}

function buildLandingRequestOptions(node, url) {
  const policy = ProxyUtils.produce([node], TARGET);
  if (typeof policy !== "string" || policy.trim() === "") throw new Error("produce-empty");
  return { url, node: policy, "policy-descriptor": policy };
}

// 429/限流备用源：Cloudflare trace 只有 ip 和两位国家码 loc（无城市/ISP）。
function queryLandingCfFallback(state, landingKey, node) {
  return cachedQuery(state, {
    cache: state.landingCache,
    cacheKey: landingKey,
    // memKey 必须加后缀：主查询刚失败，landingCache[landingKey] 已是 rejected Promise，不换键会直接返回失败结果
    memKey: landingKey + "#cf-fallback",
    timeoutLabel: "timeout-CF-OUTIA",
    timeoutMs: state.timeout,
    rawText: true,
    isCacheable: isUsableLandingData,
    request() { return buildLandingRequestOptions(node, CF_TRACE_URL); },
    parse(text) {
      const mIp = text.match(/(?:^|\n)\s*ip\s*=\s*([^\r\n]+)/);
      const mLoc = text.match(/(?:^|\n)\s*loc\s*=\s*([A-Za-z]{2})\s*(?:\r?\n|$)/);
      if (!mIp || !mLoc) throw new Error("CF trace 缺少 ip 或 loc");
      const ip = mIp[1].trim();
      const cc = mLoc[1].trim().toUpperCase();
      if (!cc || !ip) throw new Error("CF trace 字段无效");
      return {
        country: countryNameFromCode(cc),
        countryCode: cc,
        city: "",
        query: ip,
        isp: "",
      };
    },
  });
}

// 落地查询：先查负缓存 → 经节点查 ip-api → 限流则 CF trace 补查 → 仍失败记负缓存并抛错。
async function queryLanding(state, node) {
  const landingKey = getLandingKey(state, node);
  const negKey = "ng3-" + landingKey;
  if (state.negLandingMem.has(landingKey) || safeGetCacheItem(negKey)) {
    throw new Error("landing-failed-cached");
  }
  try {
    return await cachedQuery(state, {
      cache: state.landingCache,
      cacheKey: landingKey,
      timeoutLabel: "timeout-OUTIA",
      timeoutMs: state.timeout,
      isCacheable: isUsableLandingData,
      request() { return buildLandingRequestOptions(node, IP_API_LANDING_URL); },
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
        };
      },
    });
  } catch (primaryError) {
    if (isRateLimitError(primaryError)) {
      state.rl429Count++;
      try {
        const rescued = await queryLandingCfFallback(state, landingKey, node);
        state.rlRescuedCount++;
        return rescued;
      } catch (fallbackError) {
        delog("429限流备用补查也未成功: " + (fallbackError && fallbackError.message));
      }
    }
    markLandingFailure(state, landingKey);
    throw primaryError;
  }
}

// 域名解析为 IPv4（本机直连阿里 DoH，不经节点）。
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
        // "keyn" 不是合法 IPv4 故不会写入持久缓存；仅当请求本身抛错时才走 catch 回退原域名
        return Array.isArray(resdata) && typeof resdata[0] === "string" && isValidIPv4(resdata[0]) ? resdata[0] : "keyn";
      },
    });
  } catch (error) {
    delog(host + " DNS解析未成功，回退原地址: " + (error && error.message));
    return host;
  }
}

// 国内 IPv4 入口归属（speedtest 接口，直连查指定 IP）。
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
        regionName: typeof d.province === "string" ? d.province : "",
        city: typeof d.city === "string" ? d.city : "",
        isp: typeof d.isp === "string" ? d.isp : "",
        countryCode: cc,
      };
    },
  });
}

// 入口归属兜底（ipwho.is，本机直连查指定地址，支持 IPv4/IPv6/域名）。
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
