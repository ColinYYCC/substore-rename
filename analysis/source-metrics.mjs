// 静态指标：行数、字节、最长行、超长行数量、业务代码行数、重复请求模板数量。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const baseline = fs.readFileSync(path.join(HERE, "..", "NodeRenameV2.js"), "utf8");
const candidate = fs.readFileSync(path.join(HERE, "candidate.js"), "utf8");
const chunks = ["runtime.js", "naming.js", "node-processor.js", "operator.js"].map((name) =>
  fs.readFileSync(path.join(HERE, "optimized-src", name), "utf8")
);

function metrics(text, { dropVendorMd5 = false } = {}) {
  let lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  if (dropVendorMd5) lines = lines.filter((line) => !line.includes("var MD5="));
  const lengths = lines.map((line) => line.length);
  const nonEmpty = lines.filter((line) => line.trim() !== "");
  const comments = nonEmpty.filter((line) => /^\s*(\/\/|\/\*|\*)/.test(line));
  return {
    lines: lines.length,
    bytes: Buffer.byteLength(lines.join("\n")),
    nonEmptyLines: nonEmpty.length,
    commentLines: comments.length,
    maxLineLength: Math.max(...lengths),
    linesOver300Chars: lengths.filter((length) => length > 300).length,
    linesOver160Chars: lengths.filter((length) => length > 160).length,
  };
}

const baselineAll = metrics(baseline);
const baselineWithoutMd5 = metrics(baseline, { dropVendorMd5: true });
const baselineLogic = baseline.slice(baseline.indexOf("const $ = $substore;")).replace(/var MD5=[\s\S]*$/, "");
const candidateAll = metrics(candidate);
const candidateWithoutMd5 = metrics(candidate, { dropVendorMd5: true });
const candidateLogic = chunks.join("\n");

const output = {
  baseline: {
    file: baselineAll,
    logicOnlyWithoutMd5: metrics(baselineLogic),
    duplicateRequestTemplates: (baseline.match(/withTimeout\(\$\.http\.get/g) || []).length,
    deadRetryBranches: (baseline.match(/if \(reTry < maxRE\)/g) || []).length,
  },
  candidate: {
    file: candidateAll,
    fileWithoutMd5: candidateWithoutMd5,
    logicOnly: metrics(candidateLogic),
    duplicateRequestTemplates: (candidate.match(/withTimeout\(\$\.http\.get/g) || []).length,
    deadRetryBranches: (candidate.match(/if \(reTry < maxRE\)/g) || []).length,
  },
  sourceChunks: Object.fromEntries(
    ["md5.js", "runtime.js", "naming.js", "node-processor.js", "operator.js"].map((name) => [name, metrics(fs.readFileSync(path.join(HERE, "optimized-src", name), "utf8"))])
  ),
};
console.log(JSON.stringify(output, null, 2));
