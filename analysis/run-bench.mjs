// 基准总控：每个“版本 × 场景”起一个独立子进程，输出 analysis/bench-results.json。
// 运行：node analysis/run-bench.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LATENCY = { ali: 20, landing: 120, spec: 40, inia: 60 };

const configs = [];
function add(id, scenario, n, args, latency, reps, opts = {}) {
  for (const variant of opts.variants ?? ["baseline", "candidate"]) {
    configs.push({ id, variant, scenario, n, args, latency, reps, warmCache: Boolean(opts.warmCache) });
  }
}

add("lat-ipv4-domain-foreign", "ipv4-domain-foreign", 100, { bs: 10 }, LATENCY, 3);
add("lat-ipv4-domain-cn", "ipv4-domain-cn", 100, { bs: 10 }, LATENCY, 3);
add("lat-ipv6-ip-foreign", "ipv6-ip-foreign", 100, { bs: 10 }, LATENCY, 3);
add("lat-ipv6-domain-foreign", "ipv6-domain-foreign", 100, { bs: 10 }, LATENCY, 3);
add("lat-ipv4-ip-foreign", "ipv4-ip-foreign", 100, { bs: 10 }, LATENCY, 3);
add("lat-default-bs-direct", "direct-ip", 100, {}, LATENCY, 3);
add("cpu-ipv4-ip-foreign", "ipv4-ip-foreign", 2000, { bs: 10, offtz: true }, {}, 3);
add("cache-hit-ipv4-ip-foreign", "ipv4-ip-foreign", 2000, { bs: 10, offtz: true }, {}, 3, { warmCache: true });
for (const bs of [5, 10, 20]) {
  add(`tune-bs-${bs}`, "tune-ipv4-ip-foreign", 40, { bs, offtz: true }, LATENCY, 2, { variants: ["candidate"] });
}

const results = [];
for (const config of configs) {
  const started = Date.now();
  const child = spawnSync(process.execPath, ["--expose-gc", path.join(HERE, "bench-one.mjs"), JSON.stringify(config)], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
    timeout: 180000,
  });
  if (child.status !== 0) {
    console.error("子进程失败", config.id, config.variant, child.stderr);
    process.exit(1);
  }
  const parsed = JSON.parse(child.stdout);
  results.push({ id: config.id, ...parsed });
  console.log(
    `${config.id.padEnd(28)} ${config.variant.padEnd(9)} median=${String(parsed.medianDurationMs).padStart(7)}ms ` +
      `peak=${String(parsed.medianPeakHeapDeltaMB).padStart(6)}MB retained=${String(parsed.medianRetainedHeapDeltaMB).padStart(6)}MB ` +
      `out=${parsed.reps[0].resultCount} child=${Date.now() - started}ms`
  );
}
fs.writeFileSync(path.join(HERE, "bench-results.json"), JSON.stringify(results, null, 2));
console.log("结果已写入 analysis/bench-results.json");
