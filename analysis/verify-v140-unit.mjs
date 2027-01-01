import net from "node:net";
import crypto from "node:crypto";
import { createEnv, createCheck, landingOk, pick } from "./v140-testkit.mjs";

const { check, report } = createCheck();
const md5 = (s) => crypto.createHash("md5").update(s, "utf8").digest("hex");

// 1. MD5 UTF-8 与 IPv6 解析/规范化
{
  const e = createEnv();
  check(e.mainApi.md5Utf8("abc") === md5("abc"), "MD5 ASCII abc 与 crypto 一致");
  check(e.mainApi.md5Utf8("中文测试") === md5("中文测试"), "MD5 中文 UTF-8 与 crypto 一致");
  check(e.mainApi.md5Utf8("-abc") !== e.mainApi.md5Utf8("ĭabc"), "MD5 低字节碰撞对已消除");
  check(["2001:db8::1", "2001:0db8:0000:0000:0000:0000:0000:0001", "[2001:DB8::1]"].map((f) => e.mainApi.canonicalizeIp(f)).every((v) => v === "2001:db8:0:0:0:0:0:1"), "IPv6 多写法规范化成同一字符串");
  check(e.mainApi.isValidIPv6("2001:db8::1") === net.isIPv6("2001:db8::1") && !e.mainApi.isValidIPv6("fe80::1%") && e.mainApi.isValidIPv6("fe80::1%eth0"), "IPv6 与 net.isIPv6 一致且空 zone 拒绝");
}

// 1b. 默认 timeout 固定沿用原版 2000ms（用户明确要求默认 timeout 以原版为准，不再改动）
{
  const e = createEnv();
  await e.run([e.makeNode({ name: "默认超时", server: "10.8.8.8" })], { offtz: true });
  check(e.httpTimeoutValues.length > 0 && e.httpTimeoutValues.every((v) => v === 2000), "不传 timeout 参数时原生请求超时默认严格为 2000ms", JSON.stringify(e.httpTimeoutValues));
}

// 2. 查不到落地剔除（成功率 25% > 15% 护栏 → 15 个失败剔除，5 个成功命名保留）
{
  const e = createEnv();
  const nodes = [];
  for (let i = 0; i < 20; i++) {
    nodes.push(e.makeNode({ name: `原名${i}`, server: `10.0.0.${i + 1}` }, i < 5 ? landingOk(i < 2 ? "日本" : "美国", i < 2 ? "JP" : "US", `23.4.5.${10 + i}`) : { exitFail: true }));
  }
  const out = await e.run(nodes, { bs: 5, timeout: 50, offtz: true });
  const names = out.map((n) => n.name);
  check(out.length === 5, "15 个落地失败节点被剔除，输出恰好 5 个成功命名节点", JSON.stringify(names));
  check(names.filter((n) => n.startsWith("原名")).length === 0, "正常轮次不留任何保留原名回退节点");
  check(e.httpTimeoutValues.every((v) => typeof v === "number"), "所有 HTTP 请求均传递了原生数值 timeout");
}

// 2b. 护栏触发：20 个全部查不到（0% < 15%）→ 判定接口异常，不删光、全部保留原名
{
  const e = createEnv();
  const ns = Array.from({ length: 20 }, (_, i) => e.makeNode({ name: `原名${i}`, server: `10.0.1.${i + 1}` }, { exitFail: true }));
  const out = await e.run(ns, { bs: 5, timeout: 50, offtz: false });
  check(out.length === 20, "全失败触发 <15% 护栏时 20 个节点全部保留不被删光", `out=${out.length}`);
  check(out.every((n) => /^原名\d+$/.test(n.name)), "护栏保留节点名称保持原名不加序号", JSON.stringify(out.slice(0, 5).map((n) => n.name)));
}

// 2c. 429 限流自动走 Cloudflare 备用源补查，不删节点、写入缓存且二次命中
{
  const e = createEnv();
  const ns = [];
  for (let i = 0; i < 10; i++) ns.push(e.makeNode({ name: "N" + i, server: "10.60.0." + (i + 1) }, landingOk("美国", "US", "23.40.0." + (i + 1))));
  ns.push(e.makeNode({ name: "限流A", server: "10.61.0.1" }, Object.assign({}, landingOk(), { landing429: true, cfLoc: "JP", cfIp: "198.51.100.101" })));
  ns.push(e.makeNode({ name: "限流B", server: "10.61.0.2" }, Object.assign({}, landingOk(), { landingRateMsg: "quota exceeded for this ip", cfLoc: "HK", cfIp: "198.51.100.102" })));
  ns.push(e.makeNode({ name: "限流双失败", server: "10.61.0.3" }, Object.assign({}, landingOk(), { landing429: true, cfFail: true })));
  const out = await e.run(ns, { timeout: 100, offtz: false });
  check(out.length === 12, "2 个 429 经备用源救回 + 1 个双失败剔除（共 12 出）", JSON.stringify(out.map((n) => n.name)));
  check(out.some((n) => n.name.startsWith("日本")) && out.some((n) => n.name.startsWith("香港")), "429 补查节点使用备用源国家码映射中文命名", JSON.stringify(out.map((n) => n.name)));
  check(!out.some((n) => n.name.includes("限流双失败")), "429 且备用源也失败的真失败节点被剔除");
  check(JSON.stringify(e.notify.at(-1)).includes("429补回2个"), "通知明确报告 429 备用源补回 2 个", JSON.stringify(e.notify.at(-1)));
  const lBefore = e.calls.landing, cfBefore = e.calls.cf;
  const out2 = await e.run(ns, { timeout: 100, offtz: true });
  check(e.calls.cf === cfBefore, "补查结果写入主落地缓存，二次运行不再请求备用源");
}

// 3. 落地成功但 SPEC/INIA/DNS 全失败仍按落地命名，不被删除
{
  const e = createEnv({ faults: { dnsFail: true, ipMap: { "10.1.0.1": { specFail: true, iniaFail: true }, "domain-example.test": { iniaFail: true } } } });
  const n1 = e.makeNode({ name: "A", server: "domain-example.test" }, landingOk("日本", "JP", "23.4.5.99"));
  const out = await e.run([n1], { iisp: true, city: true, timeout: 100, offtz: true });
  check(out.length === 1 && out[0].name.startsWith("日本"), "DNS/SPEC/INIA 全失败不影响已成功的落地命名", JSON.stringify(out.map((n) => n.name)));
}

// 4. 官方缓存：单次 _persist、TTL 正确、二次命中 0 HTTP、无全局键写、剩余时间不加倍
{
  const e = createEnv();
  const nodes = Array.from({ length: 12 }, (_, i) => e.makeNode({ name: `N${i}`, server: `10.2.0.${i + 1}` }, landingOk("日本", "JP", `23.4.9.${i + 1}`)));
  const r1 = await e.run(nodes, { bs: 5, timeout: 300, h: "2", offtz: true });
  check(r1.length === 12 && e.cacheStore.persistCalls === 1, "第一轮 12 个命名且多次 set 只触发 1 次 _persist", `persist=${e.cacheStore.persistCalls}`);
  check(e.cacheStore.setCalls >= 12, "确认官方 set 被多次调用但借用假 this 跳过单条落盘", `setCalls=${e.cacheStore.setCalls}`);
  const deltas = Object.values(e.cacheStore.resourceCache).map((v) => v.time - Date.now());
  check(deltas.every((d) => d > 7195e3 && d <= 7200e3), "h=2 时条目真实有效期 ≈ 2 小时");
  check(!e.persistent.has("#sub-store-csr-expiration-time") && !e.persistent.has("#SubStoreNullvalue"), "不写全局 TTL 键与失败计数键");

  const landingBefore = e.calls.landing;
  const r2 = await e.run(nodes, { bs: 5, timeout: 300, cd: 0, offtz: false });
  check(r2.length === 12 && e.calls.landing === landingBefore, "二次运行全部命中缓存、cd=0 下输出 12 个且 0 落地 HTTP");
  check(e.cacheStore.persistCalls === 1, "二次全命中无新写入时不再 _persist", `persist=${e.cacheStore.persistCalls}`);
  const finalText = JSON.stringify(e.notify.at(-1) || []);
  check(finalText.includes("2小时") && !finalText.includes("4小时"), "剩余过期提示按真实剩余时间显示（2小时，非4小时）", finalText);

  // 部分命中过半且 cd=0
  const e2 = createEnv();
  const seedInfo = Array.from({ length: 7 }, (_, i) => landingOk("日本", "JP", `23.4.7.${i + 1}`));
  const seedNodes = seedInfo.map((info, i) => e2.makeNode({ name: `S${i}`, server: `10.20.0.${i + 1}` }, info));
  await e2.run(seedNodes, { offtz: true });
  const lBefore = e2.calls.landing;
  const extra = Array.from({ length: 5 }, (_, i) => e2.makeNode({ name: `NEW-${i}`, server: `10.21.0.${i + 1}` }, landingOk("德国", "DE", `23.8.0.${i + 1}`)));
  const outMixed = await e2.run([...seedNodes, ...extra], { cd: 0, offtz: true });
  check(outMixed.length === 12, "缓存命中过半且 cd=0 时：7 个缓存命中 + 5 个新节点查询命名 = 12 个全保留");
  check(e2.calls.landing === lBefore + 5, "cd=0 命中过半时未命中节点照常查询不被跳过", `delta=${e2.calls.landing - lBefore}`);
  const namedExtra = outMixed.filter((n) => n.name.startsWith("德国")).length;
  check(namedExtra === 5, "新加入的 5 个未缓存节点被成功命名为德国而非保留原名", JSON.stringify(outMixed.map((n) => n.name)));
  // 回退节点原名不加序号
  const eFallback = createEnv();
  const fbOut = await eFallback.run([eFallback.makeNode({ name: "原名A-特殊", server: "10.50.0.1" }, { exitFail: true }), eFallback.makeNode({ name: "原名B", server: "10.50.0.2" }, landingOk("日本", "JP", "23.4.55.1"))], { offtz: true });
  check(fbOut.length === 1 && fbOut[0].name === "日本 01", "非护栏保护时未查到落地的回退节点被剔除，仅保留干净命名节点", JSON.stringify(fbOut.map((n) => n.name)));
}

// 5. 不传 h/min 时给 set 第三参数传 undefined（沿用官方默认 TTL）
{
  const e = createEnv();
  await e.run([e.makeNode({ name: "A" }, landingOk("美国", "US", "23.4.5.6"))], { offtz: true });
  check(e.cacheStore.lastTtls.length > 0 && e.cacheStore.lastTtls.every((t) => t === undefined), "未传 h/min 时 set 第三参数为 undefined", JSON.stringify(e.cacheStore.lastTtls));
}

// 6. I/O 故障注入不改变节点结果
{
  const baseNodes = () => [
    { name: "A", type: "ss", server: "10.3.0.1", port: 443, cipher: "aes", password: "p", _landingInfo: landingOk("日本", "JP", "23.4.1.1") },
    { name: "B", type: "ss", server: "10.3.0.2", port: 443, cipher: "aes", password: "p", _landingInfo: landingOk("韩国", "KR", "23.4.1.2") },
  ];
  const clean = pick(await createEnv().run(baseNodes(), { timeout: 100, offtz: true }));
  for (const fault of ["getThrow", "gettimeThrow", "persistThrow", "setThrow", "readThrow", "writeThrow", "notifyThrow", "revokeAllCheck"]) {
    const e = createEnv({ faults: fault === "revokeAllCheck" ? {} : { [fault]: true } });
    const out = await e.run(baseNodes(), { timeout: 100, offtz: false });
    check(JSON.stringify(pick(out)) === JSON.stringify(clean), `故障 ${fault} 下输出与干净基线深度一致`);
    check(e.cacheStore.revokeAllCalls === 0, `故障 ${fault} 下从未调用全局 revokeAll`);
  }
  const omit = await createEnv({ omitCache: true }).run(baseNodes(), { timeout: 100, offtz: true });
  check(omit.length === 2, "运行环境无 scriptResourceCache 时降级无缓存运行且仍输出全部节点");
}

// 7. 参数真值/空值/并发上限
{
  const eFlagF = createEnv();
  const rFlagF = await eFlagF.run([eFlagF.makeNode({ name: "A" })], { flag: "false", offtz: true });
  check(rFlagF[0].name === "美国 01", `flag:"false" 不加国旗（实测 ${rFlagF[0].name}）`);
  const eF = createEnv();
  const rF = await eF.run([eF.makeNode({ name: "A" })], { flag: true, iisp: true, fgf: true, offtz: true });
  check(!rF[0].name.includes("true"), "fgf=true（来自 fgf= 空值）不生成字面量 true", rF[0].name);

  const eOff = createEnv();
  await eOff.run([eOff.makeNode({ name: "A" })], { offtz: "false" });
  check(eOff.notify.length >= 1, `offtz:"false" 不关闭通知`);
  await eOff.run([], { offtz: true });
  check(eOff.notify.length === 0, "offtz:true 空订阅也不通知");
  const eU = createEnv({ env: { isLoon: false, isSurge: false } });
  await eU.run([eU.makeNode({ name: "A" })], { offtz: true });
  check(eU.notify.length === 0, "offtz:true 不支持平台也不通知");

  const eS = createEnv();
  const many = Array.from({ length: 30 }, (_, i) => eS.makeNode({ name: `S${i}`, server: `10.4.0.${i + 1}` }, { landing: null, landingDelayMs: 5000 }));
  const outS = await eS.run(many, { bs: 7, timeout: 30, offtz: true });
  check(outS.length === 30 && eS.maxActive() <= 7 && eS.activeNow() === 0, "bs=7 下超时请求并发峰值 <=7 且返回时无遗留模拟 HTTP", `max=${eS.maxActive()}`);
  for (const badBs of ["Infinity", "abc", 0, "0", -5]) {
    const eb = createEnv();
    const ns = Array.from({ length: 20 }, (_, i) => eb.makeNode({ name: `B${i}`, server: `10.8.0.${i + 1}` }, { landing: null, landingDelayMs: 200 }));
    await eb.run(ns, { bs: badBs, timeout: 50, offtz: true });
    check(eb.maxActive() <= 10, `非法 bs=${badBs} 回退默认并发 10 不爆并发`, `max=${eb.maxActive()}`);
  }
}

// 8. 落地失败 10 分钟负缓存：期内不重试、到期自动恢复、TTL 不受 h 参数拉长
{
  const e = createEnv();
  const faults = { dynamicLanding: { "10.90.0.1": { exitFail: true } } };
  const eDyn = createEnv({ faults });
  const n1 = eDyn.makeNode({ name: "DeadNode-1", server: "10.90.0.1" }, landingOk("日本", "JP", "23.99.0.1"));
  await eDyn.run([n1], { h: "48", offtz: true });
  const lAfter1 = eDyn.calls.landing;
  const negEntries = Object.entries(eDyn.cacheStore.resourceCache).filter(([k]) => k.startsWith("ng3-"));
  check(negEntries.length === 1 && lAfter1 === 1, "首次落地失败写入 1 条负缓存并只请求 1 次");
  const negDelta = negEntries[0][1].time - Date.now();
  check(negDelta > 595e3 && negDelta <= 600e3, "负缓存 TTL 为 10 分钟不受 h=48 影响", `deltaMs=${Math.round(negDelta)}`);

  // 节点立刻恢复但仍在 10 分钟负缓存期内：不再请求，保留原名
  faults.dynamicLanding["10.90.0.1"] = null; // 网络层面恢复可达，节点配置完全不变
  const out2 = await eDyn.run([n1], { h: "48", offtz: true });
  check(eDyn.calls.landing === lAfter1 && out2.length === 0, "负缓存期内不重复请求且该查不到节点被剔除（1个节点不触发<15%护栏）");

  // 模拟 10 分钟已过（把过期时间改到过去）：官方 get 判过期自动重查，成功恢复命名
  negEntries[0][1].time = Date.now() - 1000;
  const out3 = await eDyn.run([n1], { h: "48", offtz: true });
  check(eDyn.calls.landing === lAfter1 + 1 && out3[0].name.startsWith("日本"), "负缓存到期后自动重新查询并恢复正常命名", JSON.stringify(out3.map((n) => n.name)));
}

report("v1.4.1 单元与缓存/I/O/并发测试");
