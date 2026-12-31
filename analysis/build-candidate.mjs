// 把原脚本的头部注释/参数定义与 analysis/optimized-src 下的拆分源码拼成可直接运行的候选单文件。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const baseline = fs.readFileSync(path.join(root, "NodeRenameV2.js"), "utf8");
const marker = "const $ = $substore;";
const markerIndex = baseline.indexOf(marker);
if (markerIndex < 0) throw new Error("未找到原脚本实现起点");

const parts = ["md5.js", "runtime.js", "naming.js", "node-processor.js", "operator.js"].map((name) => {
  const file = path.join(here, "optimized-src", name);
  return `\n// ===== ${name} =====\n` + fs.readFileSync(file, "utf8");
});

const banner = "\n// ===== 优化候选实现（由 analysis/build-candidate.mjs 生成，请改 optimized-src 而不是本文件） =====\n";
const output = baseline.slice(0, markerIndex) + banner + parts.join("\n");
fs.writeFileSync(path.join(here, "candidate.js"), output);
console.log(`已生成 analysis/candidate.js（${output.split("\n").length} 行，${Buffer.byteLength(output)} 字节）`);
