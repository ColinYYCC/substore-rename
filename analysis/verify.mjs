// 功能等价 + 问题修复回归测试。运行：node analysis/verify.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runScript, createCacheStore } from "./harness.mjs";
import { createScenario } from "./fixtures.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const baselineSource = fs.readFileSync(path.join(HERE, "..", "NodeRenameV2.js"), "utf8");
const candidateSource = fs.readFileSync(path.join(HERE, "candidate.js"), "utf8");
let passed = 0;
const failures = [];
function check(condition, name, detail = "") {
  if (condition) passed++;
  else failures.push(`${name}${detail ? " :: " + detail : ""}`);
}
function eq(actual, expected, name) {
  check(JSON.stringify(actual) === JSON.stringify(expected), name, `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}
function strip(nodes) {
  const ignored = new Set(["keyrk", "keyinsp", "keyoutld", "keyinipapi", "qc"]);
  return nodes.map((node) => {
    const copy = { ...node };
    for (const key of ignored) delete copy[key];
    return copy;
  });
}
async function run(source, { args = {}, builder, env, fail, latency, cacheStore, captureLogs = false }) {
  const scenario = builder();
  const network = scenario.network({ fail, latency });
  const result = await runScript({
    source,
    file: source === candidateSource ? "candidate.js" : "NodeRenameV2.js",
    args,
    nodes: scenario.toPlainNodes(),
    network,
    env,
    cacheStore,
    captureLogs,
  });
  return { scenario, network, ...result };
}
async function runBoth(spec) {
  const env = spec.env ?? { isLoon: true, isSurge: false };
  const base = await run(baselineSource, { ...spec, env });
  const cand = await run(candidateSource, { ...spec, env });
  return { base, cand };
}
function buildMixed({ direct = true, cnV6 = true, hostnames = true, gameNames = false } = {}) {
  const s = createScenario();
  s.addCnNode({ name: gameNames ? "游戏-CN-电信" : "CN-电信", isp: "中国电信", province: "广东", city: "深圳" });
  s.addCnNode({ name: "CN-联通", isp: "中国联通", province: "上海", city: "上海" });
  s.addCnNode({ name: "CN-未知", isp: "鹏博士", province: "北京", city: "北京" });
  s.addForeignNode({ name: "US-1", country: "US" });
  s.addForeignNode({ name: "JP-1", country: "JP" });
  if (hostnames) {
    s.addForeignNode({ name: "HOST-1", domain: "node-1.example.com", country: "US" });
    s.addCnNode({ name: "CN-HOST", domain: "cn-host.example.com", isp: "中国移动", province: "浙江", city: "杭州" });
  }
  if (cnV6) s.addCnV6Node({ name: "CN-V6", isp: "中国移动", province: "江苏", city: "南京" });
  s.addForeignV6Node({ name: "US-V6", country: "US" });
  if (direct) {
    s.addDirectNode({ name: "DIRECT-DE", country: "DE" });
    if (hostnames) s.addDirectNode({ name: "DIRECT-HOST", country: "SG", domain: "direct.example.com" });
  }
  return s;
}
const mixed = () => buildMixed();
const noDirect = () => buildMixed({ direct: false });
const noDirectNoCnV6 = () => buildMixed({ direct: false, cnV6: false });
const directNoCnV6 = () => buildMixed({ direct: true, cnV6: false });
// 1) 正常路径功能等价（排除已单独验证的缺陷场景）
const equivalenceCases = [
  ["默认参数", {}],
  ["iisp", { iisp: true }],
  ["city", { city: true }],
  ["sheng", { sheng: true }],
  ["sheng+city", { sheng: true, city: true }],
  ["iisp+city+sheng+yuan", { iisp: true, city: true, sheng: true, yuan: true }],
  ["flag 单独使用", { flag: true }],
  ["yw", { yw: true }],
  ["yisp", { yisp: true }],
  ["yisp+yw", { yisp: true, yw: true }],
  ["name 前缀", { name: "机场" }],
  ["bl+snone+fgf+sn+name", { bl: true, snone: true, fgf: "-", sn: "_", name: "机场" }],
  ["xy+city+iisp", { xy: true, city: true, iisp: true }],
  ["xy+city+inflag", { xy: true, city: true, inflag: true }],
  ["xy+yuan+iisp", { xy: true, yuan: true, iisp: true }],
  ["timeout=500", { timeout: 500 }],
  ["game+iisp（有入口字段）", { game: true, iisp: true }, () => buildMixed({ direct: false, gameNames: true })],
  ["inflag（无直连节点）", { inflag: true }, noDirect],
  ["inflag+city+iisp（无直连）", { inflag: true, city: true, iisp: true }, noDirect],
  ["flag+iisp（无直连无CNv6）", { flag: true, iisp: true }, noDirectNoCnV6],
  ["flag+city（无直连无CNv6）", { flag: true, city: true }, noDirectNoCnV6],
  ["flag+inflag（无直连无CNv6）", { flag: true, inflag: true }, noDirectNoCnV6],
  ["flag+yuan+iisp+city（无CNv6）", { flag: true, yuan: true, iisp: true, city: true }, directNoCnV6],
  ["dnsjx（无直连）", { dnsjx: true }, noDirect],
];
for (const [name, args, builder = mixed] of equivalenceCases) {
  const { base, cand } = await runBoth({ args, builder });
  eq(strip(cand.result), strip(base.result), `等价: ${name}`);
  eq(cand.calls, base.calls, `接口次数: ${name}`);
}
// 2) 缓存：第二次运行全部命中缓存；以及命中过半时默认只读缓存
{
  for (const args of [{}, { iisp: true, city: true }]) {
    const cacheBase = createCacheStore();
    const cacheCand = createCacheStore();
    const b1 = await run(baselineSource, { args, builder: mixed, cacheStore: cacheBase });
    const c1 = await run(candidateSource, { args, builder: mixed, cacheStore: cacheCand });
    const b2 = await run(baselineSource, { args, builder: mixed, cacheStore: cacheBase });
    const c2 = await run(candidateSource, { args, builder: mixed, cacheStore: cacheCand });
    eq(strip(c1.result), strip(b1.result), `缓存首轮输出: ${JSON.stringify(args)}`);
    eq(strip(c2.result), strip(b2.result), `缓存次轮输出: ${JSON.stringify(args)}`);
    eq(c2.calls, { ali: 0, landing: 0, spec: 0, inia: 0 }, `候选次轮零请求: ${JSON.stringify(args)}`);
    eq(b2.calls, c2.calls, `缓存次轮请求一致: ${JSON.stringify(args)}`);
  }
  // 旧缓存兼容：候选只更换了落地缓存键，Ali/SPEC/INIA 仍复用原键，只有落地查询需要重查一次。
  const compat = () => {
    const s = createScenario();
    s.addCnNode({ name: "C1", domain: "c1.example.com" });
    s.addForeignNode({ name: "F1", domain: "f1.example.com" });
    s.addCnV6Node({ name: "V6" });
    return s;
  };
  const compatStore = createCacheStore();
  const compatEnv = { isLoon: true, isSurge: false };
  await run(baselineSource, { args: { iisp: true, city: true }, builder: compat, env: compatEnv, cacheStore: compatStore });
  const bCompat = await run(baselineSource, { args: { iisp: true, city: true }, builder: compat, env: compatEnv, cacheStore: compatStore });
  const cCompat = await run(candidateSource, { args: { iisp: true, city: true }, builder: compat, env: compatEnv, cacheStore: compatStore });
  eq(strip(cCompat.result), strip(bCompat.result), "旧缓存兼容：候选复用旧 Ali/SPEC/INIA 缓存后输出一致");
  eq(cCompat.calls, { ali: 0, landing: 3, spec: 0, inia: 0 }, "旧缓存兼容：只有落地查询重查，其余缓存命中");
  const grow = (extra) => () => {
    const s = createScenario();
    for (let i = 1; i <= 6; i++) s.addForeignNode({ name: `N${i}`, country: i % 2 ? "US" : "JP" });
    for (let i = 1; i <= extra; i++) s.addCnNode({ name: `EXTRA${i}`, isp: "中国电信" });
    return s;
  };
  const cacheBase = createCacheStore();
  const cacheCand = createCacheStore();
  const warmBase = await run(baselineSource, { args: {}, builder: grow(0), cacheStore: cacheBase });
  const warmCand = await run(candidateSource, { args: {}, builder: grow(0), cacheStore: cacheCand });
  eq(strip(warmCand.result), strip(warmBase.result), "缓存预热输出");
  const b = await run(baselineSource, { args: {}, builder: grow(2), cacheStore: cacheBase });
  const c = await run(candidateSource, { args: {}, builder: grow(2), cacheStore: cacheCand });
  eq(strip(c.result), strip(b.result), "命中过半+cd=0：输出等价（未命中节点丢弃）");
  eq(c.calls, b.calls, "命中过半+cd=0：请求次数等价");
  check(c.result.length === 6, "命中过半+cd=0：只保留 6 个已缓存节点", `实际 ${c.result.length}`);
  const cacheBase2 = createCacheStore();
  const cacheCand2 = createCacheStore();
  await run(baselineSource, { args: {}, builder: grow(0), cacheStore: cacheBase2 });
  await run(candidateSource, { args: {}, builder: grow(0), cacheStore: cacheCand2 });
  const b2 = await run(baselineSource, { args: { cd: 300 }, builder: grow(2), cacheStore: cacheBase2 });
  const c2 = await run(candidateSource, { args: { cd: 300 }, builder: grow(2), cacheStore: cacheCand2 });
  eq(strip(c2.result), strip(b2.result), "命中过半+cd=300：输出等价");
  eq(c2.calls, b2.calls, "命中过半+cd=300：请求次数等价");
}
// 3) Surge 全节点落地 IP 相同时的早退分支保持原行为
{
  const builder = () => {
    const s = createScenario();
    for (let i = 1; i <= 4; i++) s.addForeignNode({ name: `S${i}`, country: "US", landing: "US", exitIp: "10.3.9.9" });
    return s;
  };
  const { base, cand } = await runBoth({ args: {}, builder, env: { isLoon: false, isSurge: true } });
  eq(strip(cand.result), strip(base.result), "Surge 落地 IP 全相同：输出等价");
  check(cand.notifications.some((n) => String(n[0]).includes("安装对应版本")), "Surge 落地 IP 全相同：仍提示安装支持版本");
}
// 4) 问题回归：基线有错、候选已修
{
  const collision = () => {
    const s = createScenario();
    s.addForeignNode({ name: "A", ip: "10.2.9.9", port: 443, path: "/a", country: "US", landing: "JP" });
    s.addForeignNode({ name: "B", ip: "10.2.9.9", port: 443, path: "/b", country: "US", landing: "DE" });
    return s;
  };
  const { base, cand } = await runBoth({ args: {}, builder: collision });
  eq(base.result.map((n) => n.name), ["日本 01"], "基线: 同 server:port 不同 path 丢节点");
  eq(cand.result.map((n) => n.name), ["日本 01", "德国 01"], "修复: 缓存键区分线路，保留 2 个节点");
  check(base.calls.landing === 1 && cand.calls.landing === 2, "修复: 落地查询从 1 次纠正为 2 次");

  for (const [order, expectedBase] of [["direct-first", "德国 01"], ["foreign-first", "🇺🇸德国 01"]]) {
    const builder = () => {
      const s = createScenario();
      if (order === "direct-first") {
        s.addDirectNode({ name: "D-DE", country: "DE" });
        s.addForeignNode({ name: "US", country: "US" });
      } else {
        s.addForeignNode({ name: "US", country: "US" });
        s.addDirectNode({ name: "D-DE", country: "DE" });
      }
      return s;
    };
    const env = { isLoon: true, isSurge: false };
    const b = await run(baselineSource, { args: { inflag: true, bs: 1 }, builder, env });
    const c = await run(candidateSource, { args: { inflag: true, bs: 1 }, builder, env });
    eq(b.result.map((n) => n.name), order === "direct-first" ? ["德国 01", "🇺🇸日本 01"] : ["🇺🇸日本 01", "🇺🇸德国 01"], `基线: inflag 直连节点旗帜异常 (${order})`);
    check(c.result.some((n) => n.name.startsWith("🇩🇪德国")), `修复: inflag 直连节点旗帜正确 (${order})`, JSON.stringify(c.result.map((n) => n.name)));
  }

  const gameBuilder = () => {
    const s = createScenario();
    s.addForeignNode({ name: "游戏 1", country: "US" });
    s.addForeignNode({ name: "游戏 2", country: "US" });
    return s;
  };
  const envLoon = { isLoon: true, isSurge: false };
  const bGame = await run(baselineSource, { args: { game: true }, builder: gameBuilder, env: envLoon });
  const cGame = await run(candidateSource, { args: { game: true }, builder: gameBuilder, env: envLoon });
  eq(bGame.result.map((n) => n.name), ["日本 Game 01", "日本Game 01"], "基线: game 第二节点丢空格");
  eq(cGame.result.map((n) => n.name), ["日本 Game 01", "日本 Game 02"], "修复: game 命名一致");
  const bGame2 = await run(baselineSource, { args: { game: true, fgf: "-" }, builder: gameBuilder, env: envLoon });
  const cGame2 = await run(candidateSource, { args: { game: true, fgf: "-" }, builder: gameBuilder, env: envLoon });
  eq(bGame2.result.map((n) => n.name), ["日本-Game 01", "日本Game 01"], "基线: game+fgf 第二节点丢分隔符");
  eq(cGame2.result.map((n) => n.name), ["日本-Game 01", "日本-Game 02"], "修复: game+fgf 命名一致");

  const directDns = () => {
    const s = createScenario();
    s.addDirectNode({ name: "D-DE", country: "DE", domain: "direct.example.com" });
    return s;
  };
  const bDns = await run(baselineSource, { args: { dnsjx: true }, builder: directDns, env: envLoon });
  const cDns = await run(candidateSource, { args: { dnsjx: true }, builder: directDns, env: envLoon });
  eq(bDns.result[0].server, "", "基线: dnsjx + 直连域名节点 server 被清空");
  check(/^\d{1,3}(\.\d{1,3}){3}$/.test(cDns.result[0].server), "修复: dnsjx + 直连节点 server 保留解析后的 IP", cDns.result[0].server);

  const flagBuilder = () => {
    const s = createScenario();
    s.addCnNode({ name: "V4", isp: "中国电信", province: "广东", city: "深圳", landing: "US" });
    s.addCnV6Node({ name: "V6", isp: "中国电信", province: "广东", city: "深圳", landing: "US" });
    return s;
  };
  const bFi = await run(baselineSource, { args: { flag: true, iisp: true }, builder: flagBuilder, env: envLoon });
  const cFi = await run(candidateSource, { args: { flag: true, iisp: true }, builder: flagBuilder, env: envLoon });
  eq(bFi.result.map((n) => n.name), ["🅳 🇺🇸美国 01", "🅲 🇺🇸美国 01"], "基线: flag+iisp 下 CN IPv6 运营商图标被覆盖");
  eq(cFi.result.map((n) => n.name), ["🅳 🇺🇸美国 01", "🅳 🇺🇸美国 02"], "修复: flag+iisp 下 IPv4/IPv6 运营商图标一致");
  const bFc = await run(baselineSource, { args: { flag: true, city: true }, builder: flagBuilder, env: envLoon });
  const cFc = await run(candidateSource, { args: { flag: true, city: true }, builder: flagBuilder, env: envLoon });
  eq(bFc.result.map((n) => n.name), ["深圳 🇺🇸美国 01", "🅲深圳 🇺🇸美国 01"], "基线: flag+city 下 CN IPv6 多出 🅲");
  eq(cFc.result.map((n) => n.name), ["深圳 🇺🇸美国 01", "深圳 🇺🇸美国 02"], "修复: flag+city 下 IPv4/IPv6 一致");

  const unsupported = () => {
    const s = createScenario();
    s.addForeignNode({ name: "dup" });
    s.addForeignNode({ name: "dup" });
    return s;
  };
  const envNo = { isLoon: false, isSurge: false };
  const bUn = await run(baselineSource, { args: { xy: true, flag: true }, builder: unsupported, env: envNo });
  const cUn = await run(candidateSource, { args: { xy: true, flag: true }, builder: unsupported, env: envNo });
  eq(bUn.result.map((n) => n.name), ["dup 01", "dup 02"], "基线: 不支持平台在 worker 返回后仍继续改名");
  eq(cUn.result.map((n) => n.name), ["dup", "dup"], "修复: 不支持平台整体原样返回");
  check(cUn.errors.length === 1, "修复: 不支持平台只报一次错", `实际 ${cUn.errors.length}`);

  const allFail = () => {
    const s = createScenario();
    for (let i = 1; i <= 4; i++) s.addForeignNode({ name: `N${i}` });
    return s;
  };
  const bAf = await run(baselineSource, { args: { xy: true, flag: true }, builder: allFail, env: { isLoon: false, isSurge: true }, fail: { landing: "error" }, captureLogs: true });
  const cAf = await run(candidateSource, { args: { xy: true, flag: true }, builder: allFail, env: { isLoon: false, isSurge: true }, fail: { landing: "error" }, captureLogs: true });
  check(bAf.notifications.some((n) => String(n[0]).includes("安装对应版本")), "基线: xy+flag 落地全失败仍误报安装提示");
  check(!cAf.notifications.some((n) => String(n[0]).includes("安装对应版本")), "修复: xy+flag 落地全失败不再误报安装提示");

  const leak = await run(baselineSource, { args: {}, builder: () => { const s = createScenario(); s.addCnNode({ name: "X" }); return s; }, env: envLoon });
  const leakC = await run(candidateSource, { args: {}, builder: () => { const s = createScenario(); s.addCnNode({ name: "X" }); return s; }, env: envLoon });
  check(Object.hasOwn(leak.result[0], "keyrk"), "基线: 非 debug 输出节点带 keyrk 调试字段");
  check(!Object.hasOwn(leakC.result[0], "keyrk"), "修复: 非 debug 输出不再带 keyrk");

  const defaultBs = () => { const s = createScenario(); s.addForeignNode({ name: "B1" }); s.addForeignNode({ name: "B2" }); return s; };
  const bBs = await run(baselineSource, { args: {}, builder: defaultBs, env: envLoon });
  const cBs = await run(candidateSource, { args: {}, builder: defaultBs, env: envLoon });
  check(bBs.notifications.some((n) => String(n[1]).includes("批处理数量: 9 个")), "基线: 未传 bs 时默认并发 9");
  check(cBs.notifications.some((n) => String(n[1]).includes("批处理数量: 10 个")), "修复: 未传 bs 时默认并发 10（与 schema 一致）");

  const directOnly = () => { const s = createScenario(); s.addDirectNode({ name: "D", country: "DE" }); return s; };
  const bDoc = await run(baselineSource, { args: {}, builder: directOnly, env: envLoon });
  const cDoc = await run(candidateSource, { args: {}, builder: directOnly, env: envLoon });
  eq(bDoc.result.map((n) => n.name), ["德国 01"], "文档对照: 默认直连实际输出不带“直连”前缀");
  eq(cDoc.result.map((n) => n.name), ["德国 01"], "行为保持: 候选默认直连输出不变");

  for (const api of ["ali", "landing", "spec", "inia"]) {
    const builder = () => {
      const s = createScenario();
      s.addForeignNode({ name: "D", domain: "node.example.com" });
      return s;
    };
    const b = await run(baselineSource, { args: { timeout: 300 }, builder, env: envLoon, fail: { [api]: "error" } });
    const c = await run(candidateSource, { args: { timeout: 300 }, builder, env: envLoon, fail: { [api]: "error" } });
    check(b.calls[api] === 1, `基线: ${api} 失败只发 1 次请求`, JSON.stringify(b.calls));
    check(c.calls[api] === 1, `修复: ${api} 失败仍只发 1 次请求`, JSON.stringify(c.calls));
  }
  check(!/maxRE|function GRa|function sleep/.test(candidateSource), "修复: 已删除死重试代码 maxRE/GRa/sleep");
}

console.log(`通过 ${passed} 项，失败 ${failures.length} 项`);
if (failures.length) {
  for (const failure of failures) console.error("FAIL:", failure);
  process.exit(1);
}
