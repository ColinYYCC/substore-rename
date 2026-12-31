import { createEnv, createCheck, landingOk } from "./v140-testkit.mjs";

const { check, report } = createCheck();

// 1. flag:"false" 不加国旗，flag:true 加国旗
{
  const e1 = createEnv();
  const r1 = await e1.run([e1.makeNode({ name: "A" })], { flag: "false", offtz: true });
  check(!r1[0].name.includes("🇺🇸") && r1[0].name.startsWith("美国"), 'flag:"false" 不加国旗', r1[0].name);
  const e2 = createEnv();
  const r2 = await e2.run([e2.makeNode({ name: "A" })], { flag: true, offtz: true });
  check(r2[0].name.includes("🇺🇸"), "flag:true 加落地国旗", r2[0].name);
}

// 2. game 分隔符不被后续节点改变；fgf=- 一致
{
  const e = createEnv();
  const nodes = [e.makeNode({ name: "游戏1", server: "10.5.0.1" }, landingOk("日本", "JP", "23.4.5.1")), e.makeNode({ name: "游戏2", server: "10.5.0.2" }, landingOk("日本", "JP", "23.4.5.2"))];
  const out = await e.run(nodes, { game: true, fgf: "-", offtz: true });
  check(out.map((n) => n.name).join("|") === "日本-Game 01|日本-Game 02", "game 分隔符一致", JSON.stringify(out.map((n) => n.name)));
}

// 3. inflag 直连节点用落地旗帜，不串上一节点；btip 因 IPv6 文本形式不同也不误判
{
  const e = createEnv({ faults: { dnsMap: { "v6-direct.example": ["1.1.1.1"] } } });
  // 构造 IPv6 直连：server 写完整形式，落地返回压缩形式（同一地址）
  const fullV6 = "2001:0db8:0000:0000:0000:0000:0000:0001";
  const compactV6 = "2001:db8::1";
  const n6 = e.makeNode({ name: "D6", server: fullV6 }, landingOk("中国", "CN", compactV6, "深圳"));
  const out6 = await e.run([n6], { flag: true, iisp: true, offtz: true });
  check(out6[0].name.includes("🆉") || out6[0].name.includes("直连"), "同一 IPv6 不同文本写法仍判定为直连", JSON.stringify(out6.map((n) => n.name)));

  const ed = createEnv();
  const f1 = ed.makeNode({ name: "美国节点", server: "10.5.0.3" }, landingOk("美国", "US", "23.4.5.88"));
  const d1 = ed.makeNode({ name: "直连DE", server: "23.4.5.77" }, landingOk("德国", "DE", "23.4.5.77"));
  const outD = await ed.run([f1, d1], { inflag: true, bs: 1, offtz: true });
  check(outD.some((n) => n.name.startsWith("🇩🇪")) && !outD.some((n) => n.name.includes("🇺🇸🇩🇪")), "inflag 直连旗帜正确不串旗", JSON.stringify(outD.map((n) => n.name)));
}

// 4. SPEC 脏国家字段：CloudFlareDNS 不当国家、country=中国但 cc=TW 不当大陆入口
{
  const e = createEnv({
    faults: {
      dnsMap: { "cf.example.test": ["1.1.1.1"], "tw.example.test": ["203.0.113.50"] },
      ipMap: {
        "1.1.1.1": { specCountry: "CloudFlareDNS", cc: "", inCountry: "澳大利亚", inCc: "AU", inCity: "布里斯班", inRegion: "昆士兰" },
        "203.0.113.50": { specCountry: "中国", cc: "TW", inCountry: "台湾", inCc: "TW", inCity: "台中", inRegion: "台湾", inIsp: "Chunghwa Telecom" },
      },
    },
  });
  const n1 = e.makeNode({ name: "CF", server: "cf.example.test" }, landingOk("日本", "JP", "23.4.5.1"));
  const n2 = e.makeNode({ name: "TW", server: "tw.example.test" }, landingOk("日本", "JP", "23.4.5.2"));
  const out = await e.run([n1, n2], { yuan: true, iisp: true, city: true, offtz: true });
  const cfNode = out.find((n) => n.name.includes("澳大利亚"));
  check(Boolean(cfNode) && !out.some((n) => n.name.includes("CloudFlareDNS")), "SPEC country=CloudFlareDNS 时改用 ipwho.is 真实国家", JSON.stringify(out.map((n) => n.name)));
  check(Boolean(out.find((n) => n.name.includes("台湾"))), "SPEC country=中国 但 cc=TW 时按非大陆走 ipwho.is 显示台湾", JSON.stringify(out.map((n) => n.name)));
  void n2;
}

// 5. bl 倍率边界与 snone 空 sn
{
  const eb = createEnv();
  const blNames = ["专线 0倍", "专线 0X", "专线 1.0X", "专线 0.5X", "专线 2倍"];
  const out = await eb.run(blNames.map((nm, i) => eb.makeNode({ name: nm, server: `10.6.0.${i + 1}` }, landingOk("日本", "JP", `23.4.8.${i + 1}`))), { bl: true, sn: "-", offtz: true });
  const t = out.map((n) => n.name);
  check(!t.some((n) => /-0X| 0X/.test(n)) && t.some((n) => n.includes("0.5X")) && t.some((n) => n.includes("2X")), "bl 排除 0/1 保留 0.5/2", JSON.stringify(t));

  const es = createEnv();
  const rs = await es.run([es.makeNode({ name: "单节点" })], { snone: true, sn: "", offtz: true });
  check(!/\d$/.test(rs[0].name), "snone 在 sn 为空时去序号", rs[0].name);
}

// 6. dnsjx 直连与域名 server 均非空；非法 % 参数不抛错
{
  const e = createEnv({ faults: { dnsMap: { "good.example": ["9.9.9.9"] } } });
  const d = e.makeNode({ name: "直连", server: "23.4.5.77" }, landingOk("德国", "DE", "23.4.5.77"));
  const f = e.makeNode({ name: "域名", server: "good.example" }, landingOk("日本", "JP", "23.4.5.88"));
  const out = await e.run([d, f], { dnsjx: true, timeout: 100, offtz: true });
  check(out.every((n) => typeof n.server === "string" && n.server.length > 0), "dnsjx 所有输出节点 server 非空", JSON.stringify(out.map((n) => n.server)));
  const rPct = await e.run([e.makeNode({ name: "A" })], { name: "100%", fgf: "%", h: "%", offtz: true });
  check(rPct.length === 1 && rPct[0].name.length > 0, "非法 % 参数安全回退不抛 URIError");
}

// 7. 原型键防护与同上下文连续/并发重入状态隔离
{
  const ep = createEnv();
  await ep.run([ep.makeNode({ name: "原型", subName: "__proto__" })], { offtz: false }, { isLoon: true, source: {} });
  check(ep.notify.length > 0 && !JSON.stringify(ep.notify).includes("undefined"), "subName=__proto__ 通知无 undefined");

  // 同上下文先跑 8 个全预热缓存（触发 onen=true），紧接着并发/串行跑新节点，确认 state 隔离不被 onen 污染
  const er = createEnv();
  const warm = Array.from({ length: 8 }, (_, i) => er.makeNode({ name: `W${i}`, server: `10.30.0.${i + 1}` }, landingOk("日本", "JP", `23.4.30.${i + 1}`)));
  await er.run(warm, { offtz: true });
  // 在同一 VM 上下文并发执行两次 operator
  const batch1 = warm.map((n) => ({ ...n }));
  const batch2 = Array.from({ length: 4 }, (_, i) => ({ ...er.makeNode({ name: `Fresh${i}`, server: `10.31.0.${i + 1}` }, landingOk("韩国", "KR", `23.4.31.${i + 1}`)) }));
  const [o1, o2] = await Promise.all([
    er.mainApi.operator(batch1, "Loon", { isLoon: true }),
    er.mainApi.operator(batch2, "Loon", { isLoon: true }),
  ]);
  check(o1.length === 8 && o2.length === 4 && o2.some((n) => n.name.startsWith("韩国")), "同上下文并发调用 operator 状态互不污染", JSON.stringify([o1.length, o2.map((n) => n.name)]));
}

// 8. Surge 落地全相同早退输出唯一名称且 offtz 覆盖安装提示；progress 通知不刷屏
{
  const esg = createEnv({ env: { isLoon: false, isSurge: true } });
  const same4 = [1, 2, 3, 4].map((i) => esg.makeNode({ name: `N${i}`, server: `10.7.0.${i}` }, landingOk("美国", "US", "23.4.99.1")));
  const rsg = await esg.run(same4, { offtz: true });
  check(rsg.length === 4 && new Set(rsg.map((n) => n.name)).size === 4 && esg.notify.length === 0, "Surge 落地全相同早退 4 个唯一名且 offtz 下 0 通知");

  const eBig = createEnv();
  const many = Array.from({ length: 600 }, (_, i) => eBig.makeNode({ name: `M${i}`, server: `10.60.${Math.floor(i / 250)}.${(i % 250) + 1}` }, landingOk("美国", "US", `23.4.${Math.floor(i / 250)}.${(i % 250) + 1}`)));
  await eBig.run(many, { bs: 50, offtz: false });
  check(eBig.notify.length <= 5, "600 节点通知数受控不刷屏（<=5）", `notify=${eBig.notify.length}`);
}

// 9. 穿插同名与回退混合时编号与节点对应、顺序不变
{
  const e = createEnv();
  const a1 = e.makeNode({ name: "orig1", server: "10.80.0.1" }, landingOk("美国", "US", "23.9.0.1"));
  const b1 = e.makeNode({ name: "orig2", server: "10.80.0.2" }, landingOk("日本", "JP", "23.9.0.2"));
  const a2 = e.makeNode({ name: "orig3", server: "10.80.0.3" }, landingOk("美国", "US", "23.9.0.3"));
  const f1 = e.makeNode({ name: "保留原名-穿插", server: "10.80.0.4" }, { exitFail: true });
  const a3 = e.makeNode({ name: "orig5", server: "10.80.0.5" }, landingOk("美国", "US", "23.9.0.5"));
  const out = await e.run([a1, b1, a2, f1, a3], { offtz: true });
  const names = out.map((n) => n.name).join("|");
  check(names === "美国 01|日本 01|美国 02|美国 03" && out.length === 4, "穿插同名节点编号归属正确，失败节点被剔除无残留原名", names);
}

// 10. 多个回退节点原名相同时去重保证唯一，不冲突的仍原名
{
  const e = createEnv();
  const f1 = e.makeNode({ name: "同名提示", server: "10.90.1.1" }, { exitFail: true });
  const f2 = e.makeNode({ name: "同名提示", server: "10.90.1.2" }, { exitFail: true });
  const fails = [f1, f2];
  for (let i = 0; i < 10; i++) fails.push(e.makeNode({ name: "其他" + i, server: "10.90.1." + (i + 10) }, { exitFail: true }));
  // 12 个全失败（0% < 15%）触发护栏保留原名 → 同名提示撞名去重
  const out = await e.run(fails, { offtz: true, timeout: 50 });
  const names = out.map((n) => n.name);
  check(new Set(names).size === names.length && names.includes("同名提示") && names.includes("同名提示 01") && out.length === 12, "护栏保留原名时同名撞名也保证全局唯一", JSON.stringify(names));
}

report("v1.4.1 边界与命名回归测试");
