import vm from "node:vm";

export function createCacheStore() {
  const entries = new Map();
  return {
    entries,
    get(key) {
      const entry = entries.get(key);
      return entry ? structuredClone(entry.value) : undefined;
    },
    set(key, value) {
      entries.set(key, { value: structuredClone(value), time: Date.now() });
    },
    gettime(key) {
      const entry = entries.get(key);
      return entry ? entry.time : 0;
    },
  };
}

function sleep(ms, unref = false) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (unref) timer.unref();
  });
}

function classifyUrl(url) {
  if (url.startsWith("https://ipwho.is/?")) return "landing";
  if (url.startsWith("https://ipwho.is/")) return "inia";
  if (url.startsWith("https://api-v3.speedtest.cn/")) return "spec";
  if (/^https:\/\/(223\.5\.5\.5|223\.6\.6\.6)\/resolve/.test(url)) return "ali";
  throw new Error("模拟器未识别的接口: " + url);
}

/**
 * 网络行为模拟器。latency 单位毫秒；fail[api] 可为 "error" / "bad" / "timeout"。
 * entries: IP -> { spec, who }；hosts: 域名 -> IP | null；exits: 节点身份 -> 落地信息。
 */
export function createNetwork({ entries = new Map(), hosts = new Map(), exits = new Map(), latency = {}, fail = {}, failDelay = 200 } = {}) {
  const stats = { calls: { ali: 0, landing: 0, spec: 0, inia: 0 }, produce: 0 };
  const tokenToNode = new Map();
  let tokenSeq = 0;

  function nodeIdentity(node) {
    return [node.server, node.port ?? 443, node.path ?? "", node.type ?? ""].join("|");
  }

  const ProxyUtils = {
    produce(nodes) {
      stats.produce++;
      const token = "mock-policy-" + ++tokenSeq;
      tokenToNode.set(token, nodes[0]);
      return token;
    },
  };

  async function httpGet(options) {
    const api = classifyUrl(options.url);
    stats.calls[api]++;
    const delayMs = latency[api] ?? 0;

    if (fail[api] === "timeout") {
      await sleep(failDelay, true);
      throw new Error(`mock ${api} timeout`);
    }
    await sleep(delayMs);
    if (fail[api] === "error") throw new Error(`mock ${api} network error`);

    if (api === "ali") {
      const name = new URL(options.url).searchParams.get("name");
      if (fail.ali === "bad") return { body: JSON.stringify([]), status: 200 };
      const ip = hosts.get(name);
      return { body: JSON.stringify(ip ? [ip] : []), status: 200 };
    }

    if (api === "landing") {
      if (fail.landing === "bad") return { body: JSON.stringify({ success: false, message: "mock landing failure" }), status: 200 };
      const node = tokenToNode.get(options.node ?? options["policy-descriptor"]);
      const data = exits.get(nodeIdentity(node));
      if (!data) return { body: JSON.stringify({ success: false, message: "mock missing exit " + nodeIdentity(node) }), status: 200 };
      return { body: JSON.stringify(data), status: 200 };
    }

    if (api === "inia") {
      if (fail.inia === "bad") return { body: JSON.stringify({ success: false, message: "mock inia failure" }), status: 200 };
      const query = decodeURIComponent(new URL(options.url).pathname.slice(1));
      const ip = entries.has(query) ? query : hosts.get(query);
      const info = ip ? entries.get(ip) : null;
      if (!info) return { body: JSON.stringify({ success: false, message: "mock missing entry " + query }), status: 200 };
      const who = info.who;
      return { body: JSON.stringify({ ...who, ip: info.ip }), status: 200 };
    }

    if (api === "spec") {
      if (fail.spec === "bad") return { body: JSON.stringify({ message: "mock spec failure" }), status: 200 };
      const ip = new URL(options.url).searchParams.get("ip");
      const info = entries.get(ip);
      if (!info) return { body: JSON.stringify({ message: "mock missing entry " + ip }), status: 200 };
      return { body: JSON.stringify({ data: info.spec }), status: 200 };
    }

    throw new Error("unreachable");
  }

  return { entries, hosts, exits, latency, fail, failDelay, stats, ProxyUtils, httpGet, nodeIdentity };
}

/**
 * 执行一份节点命名脚本。每次调用建新的 vm 上下文（模拟 Sub-Store 每次重新执行脚本），
 * cacheStore 可以传入以模拟持久化缓存跨次保留。
 */
export async function runScript({
  file = "NodeRenameV2.js",
  source = null,
  args = {},
  nodes = [],
  cacheStore = createCacheStore(),
  env = { isLoon: false, isSurge: true },
  network = createNetwork(),
  captureLogs = false,
} = {}) {
  if (source == null) source = loadSource(file);
  const logs = [];
  let logCount = 0;
  const notifications = [];
  const errors = [];
  const persistent = new Map();

  const $substore = {
    env,
    read(key) {
      return persistent.get(key);
    },
    write(value, key) {
      persistent.set(key, value);
      return value;
    },
    notify(...items) {
      notifications.push(items);
    },
    error(message) {
      errors.push(String(message));
    },
    http: { get: network.httpGet },
  };

  const sandbox = {
    $substore,
    $arguments: args,
    scriptResourceCache: cacheStore,
    ProxyUtils: network.ProxyUtils,
    console: {
      log(...items) {
        logCount++;
        if (captureLogs) logs.push(items.map(String).join(" "));
      },
      error(...items) {
        logCount++;
        if (captureLogs) logs.push(items.map(String).join(" "));
      },
    },
    setTimeout,
    clearTimeout,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(source + "\n;globalThis.__operator = operator;", context, { filename: file });
  const operator = context.__operator;
  if (typeof operator !== "function") throw new Error("脚本未暴露 operator");

  const started = process.hrtime.bigint();
  const result = await operator(nodes, env.isLoon ? "Loon" : "Surge", { ...env, source: { demoSub: { name: "演示订阅" } } });
  const durationMs = Number(process.hrtime.bigint() - started) / 1e6;

  return {
    result,
    notifications,
    errors,
    logs,
    logCount,
    persistent,
    cacheStore,
    network,
    durationMs,
    calls: network.stats.calls,
  };
}
