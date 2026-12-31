import { createNetwork, createCacheStore } from "./harness.mjs";

export const PRESETS = {
  US: { country: "美国", code: "US", region: "加利福尼亚", city: "洛杉矶", isp: "Cloudflare" },
  JP: { country: "日本", code: "JP", region: "东京都", city: "东京", isp: "IIJ" },
  DE: { country: "德国", code: "DE", region: "黑森州", city: "法兰克福", isp: "Hetzner" },
  SG: { country: "新加坡", code: "SG", region: "新加坡", city: "新加坡", isp: "DigitalOcean" },
  HK: { country: "中国香港", code: "HK", region: "香港", city: "香港", isp: "HKT" },
};

const CN_PLACES = [
  { province: "广东", city: "深圳" },
  { province: "上海", city: "上海" },
  { province: "北京", city: "北京" },
  { province: "江苏", city: "南京" },
  { province: "浙江", city: "杭州" },
];

export function landingPayload(presetKey = "US", overrides = {}) {
  const preset = { ...PRESETS[presetKey], ...overrides };
  return {
    success: true,
    country: preset.country,
    country_code: preset.code,
    region: preset.region,
    city: preset.city,
    ip: preset.ip,
    connection: { isp: preset.isp },
  };
}

export function createScenario() {
  const entries = new Map();
  const hosts = new Map();
  const exits = new Map();
  const nodes = [];
  const counters = { cn: 0, foreign: 0, exit: 0, direct: 0, cnV6: 0, foreignV6: 0 };
  const usedIps = new Set();

  function nextIp(group) {
    for (let i = 1; i < 60000; i++) {
      const ip = `10.${group}.${Math.floor(i / 250)}.${(i % 250) + 1}`;
      if (!usedIps.has(ip)) {
        usedIps.add(ip);
        return ip;
      }
    }
    throw new Error("IP 池耗尽");
  }

  function nextExitPayload(presetKey = "US", overrides = {}) {
    const ip = overrides.ip ?? nextIp(3);
    usedIps.add(ip);
    return landingPayload(presetKey, { ...overrides, ip });
  }

  function identity(node) {
    return [node.server, node.port ?? 443, node.path ?? "", node.type ?? ""].join("|");
  }

  function register({ node, entryInfo, landingInfo }) {
    nodes.push(node);
    entries.set(entryInfo.ip, entryInfo);
    exits.set(identity(node), landingInfo);
    return node;
  }

  function cnInfo(ip, { isp = "中国电信", province, city } = {}) {
    const idx = counters.cn++ % CN_PLACES.length;
    const place = { province: province ?? CN_PLACES[idx].province, city: city ?? CN_PLACES[idx].city };
    return {
      ip,
      spec: { country: "中国", province: place.province, city: place.city, isp, ip, countryCode: "CN" },
      who: {
        success: true,
        country: "中国",
        region: place.province,
        city: place.city,
        ip,
        country_code: "CN",
        connection: { isp },
      },
    };
  }

  function foreignInfo(ip, presetKey = "US", overrides = {}) {
    const preset = { ...PRESETS[presetKey], ...overrides };
    return {
      ip,
      spec: { country: preset.country, province: preset.region, city: preset.city, isp: preset.isp, ip, countryCode: preset.code },
      who: {
        success: true,
        country: preset.country,
        region: preset.region,
        city: preset.city,
        ip,
        country_code: preset.code,
        connection: { isp: preset.isp },
      },
    };
  }

  function addCnNode({ name, ip, domain, type = "ss", port = 443, path, isp, province, city, landing = "US", landingOverrides, exitIp } = {}) {
    const entryIp = ip ?? nextIp(1);
    usedIps.add(entryIp);
    const node = { name: name ?? `CN-${++counters.cn}`, type, server: domain ?? entryIp, port };
    if (path) node.path = path;
    if (domain) hosts.set(domain, entryIp);
    const entryInfo = cnInfo(entryIp, { isp, province, city });
    const landingInfo = nextExitPayload(typeof landing === "string" ? landing : "US", {
      ...(typeof landing === "string" ? {} : landing),
      ...landingOverrides,
      ...(exitIp ? { ip: exitIp } : {}),
    });
    return register({ node, entryInfo, landingInfo });
  }

  function addForeignNode({ name, ip, domain, type = "ss", port = 443, path, country = "US", overrides, landing, landingOverrides, exitIp } = {}) {
    const entryIp = ip ?? nextIp(2);
    usedIps.add(entryIp);
    const node = { name: name ?? `FOREIGN-${++counters.foreign}`, type, server: domain ?? entryIp, port };
    if (path) node.path = path;
    if (domain) hosts.set(domain, entryIp);
    const entryInfo = foreignInfo(entryIp, country, overrides);
    const landingInfo = nextExitPayload(landing ?? (country === "US" ? "JP" : country), {
      ...landingOverrides,
      ...(exitIp ? { ip: exitIp } : {}),
    });
    return register({ node, entryInfo, landingInfo });
  }

  function addDirectNode({ name, ip, domain, type = "ss", port = 443, country = "DE", overrides, city } = {}) {
    const entryIp = ip ?? nextIp(4);
    usedIps.add(entryIp);
    const node = { name: name ?? `DIRECT-${++counters.direct}`, type, server: domain ?? entryIp, port };
    if (domain) hosts.set(domain, entryIp);
    const info = foreignInfo(entryIp, country, { ...overrides, ...(city ? { city } : {}) });
    const landingInfo = { ...info.who };
    return register({ node, entryInfo: info, landingInfo });
  }

  function addCnV6Node({ name, type = "vless", port = 443, isp, province, city, landing = "US" } = {}) {
    const tail = (++counters.cnV6).toString(16).padStart(4, "0");
    const ip = `2001:0db8:0000:0000:0000:0000:0000:${tail}`;
    const node = { name: name ?? `CN-V6-${counters.cnV6}`, type, server: ip, port };
    const entryInfo = cnInfo(ip, { isp, province, city });
    const landingInfo = nextExitPayload(landing);
    return register({ node, entryInfo, landingInfo });
  }

  function addForeignV6Node({ name, type = "vless", port = 443, country = "US", overrides, landing } = {}) {
    const tail = (++counters.foreignV6).toString(16).padStart(4, "0");
    const ip = `2001:0db8:0000:0000:0000:0000:0001:${tail}`;
    const node = { name: name ?? `FOREIGN-V6-${counters.foreignV6}`, type, server: ip, port };
    const entryInfo = foreignInfo(ip, country, overrides);
    const landingInfo = nextExitPayload(landing ?? "JP");
    return register({ node, entryInfo, landingInfo });
  }

  function network({ latency = {}, fail = {}, failDelay = 200 } = {}) {
    return createNetwork({ entries, hosts, exits, latency, fail, failDelay });
  }

  function toPlainNodes() {
    return nodes.map((node) => structuredClone(node));
  }

  return {
    entries,
    hosts,
    exits,
    nodes,
    addCnNode,
    addForeignNode,
    addDirectNode,
    addCnV6Node,
    addForeignV6Node,
    network,
    toPlainNodes,
    createCacheStore,
  };
}
