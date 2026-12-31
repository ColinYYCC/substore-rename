// 单个“版本 × 场景”的基准执行器，由 run-bench.mjs 用独立子进程调用。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runScript, createCacheStore } from "./harness.mjs";
import { createScenario } from "./fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(process.argv[2]);
const source = fs.readFileSync(
  path.join(HERE, config.variant === "candidate" ? "candidate.js" : "..", config.variant === "candidate" ? "" : "NodeRenameV2.js"),
  "utf8"
);

function addForeignDomainV6(s, index) {
  const domain = `v6-host-${index}.example.com`;
  s.addForeignNode({ name: `V6DOM-${index}`, domain, country: "US", landing: "JP" });
  const oldIp = s.hosts.get(domain);
  const info = s.entries.get(oldIp);
  const ipv6 = `2001:0db8:0000:0000:0000:0002:${Math.floor(index / 65536).toString(16).padStart(4, "0")}:${(index % 65536).toString(16).padStart(4, "0")}`;
  s.hosts.set(domain, ipv6);
  s.entries.set(ipv6, {
    ip: ipv6,
    spec: { ...info.spec, ip: ipv6 },
    who: { ...info.who, ip: ipv6 },
  });
}

function buildScenario(name) {
  const s = createScenario();
  if (name === "ipv4-domain-foreign" || name === "tune-ipv4-ip-foreign") {
    if (name === "tune-ipv4-ip-foreign") {
      for (let i = 1; i <= config.n; i++) s.addForeignNode({ name: `T-${i}`, country: "US", landing: "JP" });
    } else {
      for (let i = 1; i <= config.n; i++) s.addForeignNode({ name: `F-${i}`, domain: `host-${i}.example.com`, country: "US", landing: "JP" });
    }
  } else if (name === "ipv4-domain-cn") {
    for (let i = 1; i <= config.n; i++) s.addCnNode({ name: `C-${i}`, domain: `cn-host-${i}.example.com`, isp: "中国电信", landing: "US" });
  } else if (name === "ipv6-ip-foreign") {
    for (let i = 1; i <= config.n; i++) s.addForeignV6Node({ name: `V6-${i}`, country: "US", landing: "JP" });
  } else if (name === "ipv6-domain-foreign") {
    for (let i = 1; i <= config.n; i++) addForeignDomainV6(s, i);
  } else if (name === "ipv4-ip-foreign") {
    for (let i = 1; i <= config.n; i++) s.addForeignNode({ name: `P-${i}`, country: "US", landing: "JP" });
  } else if (name === "direct-ip") {
    for (let i = 1; i <= config.n; i++) s.addDirectNode({ name: `D-${i}`, country: "DE" });
  } else {
    throw new Error("未知场景: " + name);
  }
  return s;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function startHeapSampler() {
  let peak = 0;
  const timer = setInterval(() => {
    const used = process.memoryUsage().heapUsed;
    if (used > peak) peak = used;
  }, 2);
  return () => {
    clearInterval(timer);
    return peak;
  };
}

async function measureOnce(scenario, cacheStore, latency, args) {
  const network = scenario.network({ latency });
  const nodes = scenario.toPlainNodes();
  global.gc?.();
  global.gc?.();
  const baseHeap = process.memoryUsage().heapUsed;
  const stopSampler = startHeapSampler();
  let run;
  try {
    run = await runScript({ source, args, nodes, network, cacheStore, env: { isLoon: false, isSurge: true } });
  } finally {
    var peak = stopSampler();
  }
  const resultCount = run.result.length;
  const logCount = run.logCount;
  global.gc?.();
  global.gc?.();
  const retainedHeap = process.memoryUsage().heapUsed - baseHeap;
  return {
    durationMs: Number(run.durationMs.toFixed(2)),
    peakHeapDeltaMB: Number((Math.max(0, peak - baseHeap) / 1048576).toFixed(3)),
    retainedHeapDeltaMB: Number((retainedHeap / 1048576).toFixed(3)),
    calls: run.calls,
    resultCount,
    logCount,
  };
}

const scenario = buildScenario(config.scenario);
const latency = config.latency ?? {};
let cacheStore = createCacheStore();
let warm = null;
if (config.warmCache) {
  await measureOnce(scenario, cacheStore, {}, config.args);
  // 保持同一个 cacheStore 作为持久化缓存，再清掉预热产生的临时对象。
  global.gc?.();
  warm = "done";
}
const reps = [];
for (let i = 0; i < (config.reps ?? 3); i++) {
  // 除“缓存已预热”场景外，每个重复都从空缓存开始，否则重复会被缓存命中污染。
  const repCache = config.warmCache ? cacheStore : createCacheStore();
  reps.push(await measureOnce(scenario, repCache, latency, config.args));
}
const output = {
  variant: config.variant,
  scenario: config.scenario,
  n: config.n,
  args: config.args,
  latency,
  warm,
  reps,
  medianDurationMs: Number(median(reps.map((r) => r.durationMs)).toFixed(2)),
  medianPeakHeapDeltaMB: Number(median(reps.map((r) => r.peakHeapDeltaMB)).toFixed(3)),
  medianRetainedHeapDeltaMB: Number(median(reps.map((r) => r.retainedHeapDeltaMB)).toFixed(3)),
};
process.stdout.write(JSON.stringify(output));
