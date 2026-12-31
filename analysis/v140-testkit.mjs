import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT_SOURCE = fs.readFileSync(path.join(HERE, "..", "NodeRenameV2.js"), "utf8");
const APPEND = "\n;globalThis.__api = { md5Utf8, canonicalizeIp, isValidIPv6, operator };\n";

export const landingOk = (country = "美国", cc = "US", ip = "23.4.5.6", city = "洛杉矶", isp = "TestISP") => ({
  landing: { status: "success", country, countryCode: cc, city, regionName: city, query: ip, isp },
});

export function createOfficialCache(prefill = {}, faults = {}, onWriteExternal = null) {
  const cacheStore = {
    resourceCache: structuredClone(prefill),
    persistCalls: 0, persistBytes: 0, setCalls: 0, lastTtls: [], revokeAllCalls: 0,
    _persist() {
      this.persistCalls++;
      const text = JSON.stringify(this.resourceCache);
      this.persistBytes += Buffer.byteLength(text);
      if (faults.persistThrow) throw new Error("mock persist full");
      if (faults.onPersist) faults.onPersist(text);
    },
    get(id, ttl) {
      if (faults.getThrow) throw new Error("mock get fail");
      const e = this.resourceCache[id];
      if (!e || e.time <= Date.now()) return null;
      if (ttl && Date.now() + Number(ttl) > e.time) return null;
      return e.data;
    },
    gettime(id) {
      if (faults.gettimeThrow) throw new Error("mock gettime fail");
      const e = this.resourceCache[id];
      return e && e.time > Date.now() ? e.time : null;
    },
    set(id, value, ttl) {
      if (faults.setThrow) throw new Error("mock set fail");
      cacheStore.setCalls++;
      cacheStore.lastTtls.push(ttl);
      this.resourceCache[id] = { time: Date.now() + (ttl === undefined ? 1728e5 : Number(ttl)), data: value };
      this._persist();
    },
    revokeAll() { this.revokeAllCalls++; this.resourceCache = {}; this._persist(); },
  };
  void onWriteExternal;
  return cacheStore;
}

export function createEnv({ args = {}, env = { isLoon: true, isSurge: false }, faults = {}, prefillCache = {}, omitCache = false } = {}) {
  const persistent = new Map(Object.entries(faults.persistentInit || {}));
  const cacheStore = createOfficialCache(prefillCache, faults);
  const calls = { landing: 0, cf: 0, ali: 0, spec: 0, inia: 0 };
  const seenOptions = [];
  let active = 0, maxActive = 0;
  const tokenMap = new Map();
  const notify = [], errors = [], logs = [];
  const httpTimeoutValues = [];

  function infoForCfExitFail(opts, tMap, fObj) {
    const ent = tMap.get(opts.node);
    return Boolean((ent && ent.cfFail) || (fObj.cfFailAll));
  }
  const httpGet = async (options) => {
    httpTimeoutValues.push(options.timeout);
    active++; maxActive = Math.max(maxActive, active);
    try {
      const u = options.url;
      let kind = null, payload = null, delay = faults.delayMs ?? 3;
      if (u.startsWith("http://ip-api.com/")) {
        kind = "landing";
        const rawInfo = tokenMap.get(options.node) || { landing: { status: "success", country: "美国", countryCode: "US", city: "LA", regionName: "CA", query: "23.4.5.6", isp: "ISP" } };
        const srv = (rawInfo.nodeRef && rawInfo.nodeRef.server) || null;
        const dyn = (faults.dynamicLanding && srv) ? faults.dynamicLanding[srv] : null;
        const info = dyn || rawInfo;
        if (info.landingDelayMs !== undefined) delay = info.landingDelayMs;
        if (info.landing429) { calls.landing++; return { statusCode: 429, headers: { "x-ttl": "60", "x-rl": "0" }, body: JSON.stringify({ status: "fail", message: "rate limit" }) }; }
        if (info.landingRateMsg) { calls.landing++; return { statusCode: 200, headers: {}, body: JSON.stringify({ status: "fail", message: info.landingRateMsg }) }; }
        if (info.exitFail || delay > (options.timeout || 8000)) {
          await new Promise((r) => setTimeout(r, options.timeout || 50));
          calls[kind]++;
          throw new Error("Request timeout");
        }
        payload = info.landing;
      } else if (u === "https://www.cloudflare.com/cdn-cgi/trace") {
        kind = "cf";
        if (infoForCfExitFail(options, tokenMap, faults)) { calls.cf++; throw new Error("Request timeout"); }
        calls.cf++;
        const cfEnt = tokenMap.get(options.node) || {};
        const loc = cfEnt.cfLoc || "JP";
        const ip = cfEnt.cfIp || "198.51.100.23";
        return { statusCode: 200, headers: { "content-type": "text/plain" }, body: "fl=x\nip=" + ip + "\nloc=" + loc + "\ncolo=NRT\n" };
      } else if (/^https:\/\/223\./.test(u)) {
        kind = "ali";
        if (faults.dnsFail) { calls[kind]++; throw new Error("timeout-AliD"); }
        const name = decodeURIComponent(new URL(u).searchParams.get("name") || "");
        payload = (faults.dnsMap && faults.dnsMap[name]) || ["10.1.0.1"];
      } else if (u.startsWith("https://api-v3.speedtest.cn/")) {
        kind = "spec";
        const ip = decodeURIComponent(u.split("ip=")[1]);
        const info = (faults.ipMap && faults.ipMap[ip]) || {};
        if (info.specFail) { calls[kind]++; throw new Error("SPEC error"); }
        payload = { data: { country: info.specCountry ?? (info.cn === false ? "美国" : "中国"), province: info.province ?? "广东", city: info.city ?? "深圳", isp: info.isp === undefined ? "中国电信" : info.isp, ip, countryCode: info.cc === undefined ? (info.cn === false ? "US" : "CN") : info.cc } };
      } else if (u.startsWith("https://ipwho.is/")) {
        kind = "inia";
        const ip = decodeURIComponent(new URL(u).pathname.slice(1));
        const info = (faults.ipMap && faults.ipMap[ip]) || {};
        if (info.iniaFail) { calls[kind]++; throw new Error("INIA error"); }
        payload = { success: true, country: info.inCountry || "美国", country_code: info.inCc || "US", city: info.inCity || "LA", region: info.inRegion || "CA", ip: info.inQuery || ip, connection: { isp: info.inIsp || "US ISP" } };
      }
      await new Promise((r) => setTimeout(r, delay));
      calls[kind]++;
      return { statusCode: 200, headers: {}, body: JSON.stringify(payload) };
    } finally {
      active--;
    }
  };

  const $substore = {
    env,
    read(key) { if (faults.readThrow) throw new Error("mock read fail"); return persistent.get(key); },
    write(data, key) {
      if (faults.writeThrow) throw new Error("mock write fail");
      persistent.set(key, data);
      return true;
    },
    notify(...a) { notify.push(a); if (faults.notifyThrow) throw new Error("mock notify fail"); },
    error(...a) { errors.push(a.join(" ")); },
    http: { get: httpGet },
  };

  const ProxyUtils = {
    produce(nodes) {
      const pk = nodes[0];
      if (faults.emptyProduce || pk._noProduce) return "";
      const token = "tok-" + Math.random().toString(36).slice(2);
      tokenMap.set(token, { ...(pk._landingInfo || landingOk()), nodeRef: pk });
      return token;
    },
  };

  const makeCtx = (runArgs) => vm.createContext({
    $substore, $arguments: runArgs, scriptResourceCache: omitCache ? undefined : cacheStore,
    ProxyUtils, console: { log: (...a) => logs.push(a.join(" ")) },
    setTimeout, clearTimeout, TextEncoder,
  });
  const mainCtx = makeCtx(args);
  vm.runInContext(SCRIPT_SOURCE + APPEND, mainCtx, { timeout: 5000 });

  let seq = 0;
  const makeNode = (over = {}, landingInfo) => ({ name: "节点" + (++seq), type: "ss", server: "10.1.0.1", port: 443, cipher: "aes-128-gcm", password: "p", ...over, ...(landingInfo ? { _landingInfo: landingInfo } : {}) });

  return {
    cacheStore, persistent, calls, notify, errors, logs, seenOptions, httpTimeoutValues, makeNode,
    maxActive: () => maxActive, activeNow: () => active,
    mainApi: mainCtx.__api,
    async run(nodes, runArgs = args, runEnv) {
      notify.length = 0; errors.length = 0; logs.length = 0;
      const ctx = makeCtx(runArgs);
      vm.runInContext(SCRIPT_SOURCE + APPEND, ctx, { timeout: 5000 });
      const out = await ctx.__api.operator(nodes.map((n) => ({ ...n })), env.isSurge ? "Surge" : "Loon", runEnv || { ...env, source: {} });
      return out;
    },
  };
}

export function createCheck() {
  let pass = 0;
  const fails = [];
  return {
    check(cond, name, detail = "") {
      if (cond) pass++;
      else { fails.push(name); console.log("FAIL:", name, detail); }
    },
    report(label) {
      console.log(`${label}：通过 ${pass} 项，失败 ${fails.length} 项`);
      if (fails.length) process.exit(1);
    },
  };
}

export const pick = (arr) => arr.map((n) => ({ name: n.name, server: n.server, port: n.port }));
