// 把 schema 头部与 analysis/optimized-src 下的拆分源码拼成单文件；同时生成根目录脚本和 analysis/candidate.js 镜像。
// 日常修改请改 optimized-src 下的文件，然后运行：node analysis/build-candidate.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const schema = fs.readFileSync(path.join(here, "optimized-src", "schema.js"), "utf8");

const parts = ["md5.js", "runtime.js", "api.js", "naming.js", "node-processor.js", "operator.js"].map((name) => {
  const file = path.join(here, "optimized-src", name);
  return `\n// ===== ${name} =====\n` + fs.readFileSync(file, "utf8");
});

const banner = "\n// ===== 实现部分（由 analysis/build-candidate.mjs 从 optimized-src 生成；请改分片后重新生成） =====\n";
const output = schema + banner + parts.join("\n");
const targets = [path.join(root, "NodeRenameV2.js"), path.join(here, "candidate.js")];
for (const target of targets) fs.writeFileSync(target, output);
console.log(`已生成 NodeRenameV2.js 和 analysis/candidate.js（${output.split("\n").length} 行，${Buffer.byteLength(output)} 字节）`);
