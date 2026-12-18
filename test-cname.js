/**
 * cname.js 回归测试：在 Node 下模拟 Loon 环境、$substore 和接口返回，不联网。
 * 运行：node test-cname.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'cname.js'), 'utf8');

// 每个节点用不同的假服务器 IP，避免按「入口 IP + 落地 IP」去重时被合并

// 默认 mock：回显接口返回节点自己的 IP；归属地接口按 IP 返回同一份美国数据
async function defaultHttpGet(req) {
  if (req.url.startsWith('https://api-v3.speedtest.cn/ip?ip=')) {
    const ip = decodeURIComponent(req.url.split('ip=')[1]);
    return { body: JSON.stringify({ code: 0, data: { country: '美国', countryCode: 'US', province: '加利福尼亚', city: '洛杉矶', isp: 'Cloudflare', operator: '', ip: ip.replace(/\.\d+$/, '.*') } }) };
  }
  if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) {
    if (!req.node) throw new Error('回显接口应经节点请求');
    return { body: req.node.split('|')[1] };
  }
  throw new Error('unexpected URL: ' + req.url);
}
function nodes(names) {
  return names.map((name, i) => ({ name, server: '10.0.0.' + (i + 1), port: 443 }));
}

async function run(args, list) {
  const store = new Map();
  const cache = new Map();
  const ctx = {
    $arguments: args,
    $substore: {
      env: { isLoon: true, isSurge: false },
      read: k => store.get(k),
      write: (v, k) => { store.set(k, v); return true; },
      notify: () => {},
      error: () => {},
      http: { get: defaultHttpGet }
    },
    ProxyUtils: { produce: arr => 'node|' + arr[0].server },
    scriptResourceCache: {
      get: k => cache.get(k),
      set: (k, v) => cache.set(k, v),
      gettime: () => Date.now()
    },
    console: { log: () => {} },
    setTimeout, Date, Promise
  };
  vm.createContext(ctx);
  vm.runInContext(SRC + ';this.__operator = operator;', ctx);
  const out = await ctx.__operator(list.map(n => ({ ...n })));
  return out.map(n => n.name);
}

async function runWith(args, list, opts = {}) {
  const store = new Map();
  const logs = [];
  const cache = opts.cache || new Map();
  const ctx = {
    $arguments: args,
    $substore: {
      env: { isLoon: true, isSurge: false },
      read: k => store.get(k),
      write: (v, k) => { store.set(k, v); return true; },
      notify: () => {},
      error: () => {},
      http: { get: opts.httpGet || defaultHttpGet }
    },
    ProxyUtils: { produce: arr => 'node|' + arr[0].server },
    scriptResourceCache: {
      get: k => cache.get(k),
      set: (k, v) => cache.set(k, v),
      gettime: opts.gettime || (() => Date.now())
    },
    console: { log: (...args) => logs.push(args.join(' ')) },
    setTimeout, Date, Promise
  };
  vm.createContext(ctx);
  vm.runInContext(SRC + ';this.__operator = operator;this.__getid = getid;', ctx);
  const out = await ctx.__operator(list.map(n => ({ ...n })));
  return { names: out.map(n => n.name), cache, getid: ctx.__getid, raw: out, logs, store };
}

let pass = 0, fail = 0;
const failures = [];

function eq(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('  ok   ' + label); }
  else { fail++; failures.push({ label, a, e }); console.log('  FAIL ' + label + '\n       got: ' + a + '\n       exp: ' + e); }
}

async function main() {
  console.log('\n=== 1. 倍率标识（bl）===');
  eq('0.5x', await run({ bl: true }, nodes(['香港 0.5x 04'])), ['美国 0.5× 01']);
  eq('前缀写法 x0.2', await run({ bl: true }, nodes(['香港 x0.2 03'])), ['美国 0.2× 01']);
  eq('上标写法 ˣ²', await run({ bl: true }, nodes(['香港 ˣ² 02'])), ['美国 2× 01']);
  eq('旧版写法 倍率2', await run({ bl: true }, nodes(['香港 倍率2 01'])), ['美国 2× 01']);
  eq('旧版写法 倍率 2', await run({ bl: true }, nodes(['香港 倍率 2 01'])), ['美国 2× 01']);
  eq('3倍', await run({ bl: true }, nodes(['香港 3倍 01'])), ['美国 3× 01']);
  eq('显式 1x 显示 1×', await run({ bl: true }, nodes(['香港 1x 07'])), ['美国 1× 01']);
  eq('孤立的 2 X 不算倍率', await run({ bl: true }, nodes(['香港 2 X 03'])), ['美国 01']);
  eq('多节点倍率空格一致', await run({ bl: true }, nodes(['香港 0.5x 04', '日本 0.5x 03'])), ['美国 0.5× 01', '美国 0.5× 02']);

  console.log('\n=== 2. 不再过滤信息节点 ===');
  eq('信息节点也照常处理',
    await run({}, nodes(['剩余流量：100GB', '套餐到期：2026', '香港 5G 01'])),
    ['美国 01', '美国 02', '美国 03']);
  eq('传入 clear=false 也不改变行为',
    await run({ clear: 'false' }, nodes(['香港 备用'])),
    ['美国 01']);

  console.log('\n=== 3. 国旗、机场名前缀与分隔符 ===');
  eq('flag 与国家名之间有空格', await run({ flag: true }, nodes(['香港 0.5x 04'])), ['🇺🇸 美国 01']);
  eq('flag + city + iisp', await run({ flag: true, city: true, iisp: true }, nodes(['香港 0.5x 04'])), ['🆉直连 🇺🇸 美国 01']);
  eq('name 前缀后有空格', await run({ name: '一元' }, nodes(['香港 0.5x 04'])), ['一元 美国 01']);
  eq('name + flag', await run({ name: '一元', flag: true }, nodes(['香港 0.5x 04'])), ['一元 🇺🇸 美国 01']);
  eq('fgf 自定义入口与落地分隔符', await run({ flag: true, city: true, iisp: true, fgf: '-' }, nodes(['香港 0.5x 04'])), ['🆉直连-🇺🇸 美国 01']);
  eq('flag + bl', await run({ flag: true, bl: true }, nodes(['香港 0.5x 04'])), ['🇺🇸 美国 0.5× 01']);

  console.log('\n=== 4. 时间预算（budget）===');
  {
    // 全部请求都不返回：预算到期后应放弃并丢弃、不写缓存、并及时返回
    const slow = () => new Promise(() => {});
    const t0 = Date.now();
    const r = await runWith({ budget: '300', bs: '8', timeout: '2000' },
      nodes(['香港 01', '日本 01']), { httpGet: slow });
    const elapsed = Date.now() - t0;
    eq('预算耗尽：未查询节点被丢弃', r.names, []);
    eq('预算耗尽：不写缓存', r.cache.size, 0);
    if (elapsed < 1500) { pass++; console.log('  ok   预算耗尽：及时返回（' + elapsed + 'ms）'); }
    else { fail++; failures.push({ label: '预算耗尽及时返回', a: elapsed, e: '<1500' }); console.log('  FAIL 预算耗尽及时返回: ' + elapsed + 'ms'); }
  }
  {
    // 预算极小时，已有缓存的节点仍要正常用上缓存结果，不能被预算跳过
    const list = nodes(['香港 01', '日本 01']);
    const probe = await runWith({}, [], {});
    const id0 = probe.getid(list[0]);
    const cache = new Map([[id0, { status: 'success', country: '美国', countryCode: 'US', city: '洛杉矶', query: list[0].server, isp: 'Cloudflare' }]]);
    const slow = () => new Promise(() => {});
    const r = await runWith({ budget: '1' }, list, { httpGet: slow, cache });
    eq('预算极小：有缓存的节点仍正确重命名', r.names, ['美国 01']);
    eq('预算极小：未查节点不写缓存', r.cache.size, 1);
  }

  console.log('\n=== 5. 查询失败、旧失败缓存兼容、国家名规范化、URL 信息节点过滤 ===');
  {
    // 与原版一致：查询失败的节点被移除，不写缓存
    const dead = async () => { throw new Error('timeout'); };
    const r = await runWith({ timeout: '150' }, nodes(['香港 01', '日本 01']), { httpGet: dead });
    eq('查询失败：节点被移除', r.names, []);
    eq('查询失败：不写缓存', r.cache.size, 0);
  }
  {
    // 查询失败不缓存：下次运行重新查询，节点恢复后能正常改名
    const list = nodes(['香港 01']);
    const dead = async () => { throw new Error('timeout'); };
    const cache = new Map();
    await runWith({ timeout: '150', re: '0' }, list, { httpGet: dead, cache });
    const alive = defaultHttpGet;
    const r = await runWith({ timeout: '150' }, list, { httpGet: alive, cache });
    eq('查询失败不缓存：下次运行重新查询并恢复', r.names, ['美国 01']);
  }
  {
    // 旧版本的 __cnameFailed 记录不能被当成成功数据，应按未命中重新查询
    const list = nodes(['香港 01']);
    const probe = await runWith({}, [], {});
    const id0 = probe.getid(list[0]);
    const cache = new Map([[id0, { __cnameFailed: true, msg: 'cached failure' }]]);
    const alive = async req => {
      if (req.url.startsWith('https://api-v3.speedtest.cn/ip?ip=')) {
        return { body: JSON.stringify({ code: 0, data: { country: '韩国', countryCode: 'KR', province: '仁川', city: '仁川', isp: 'X', operator: '', ip: '10.0.0.*' } }) };
      }
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) return { body: '10.0.0.1' };
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, list, { httpGet: alive, cache });
    eq('旧失败缓存记录被忽略并重新查询', r.names, ['韩国 01']);
  }
  {
    // 国家名规范化：接口偶发英文/生僻译名时按 countryCode 转标准中文名
    const geoMock = (country, countryCode, city) => async req => {
      if (req.url.startsWith('https://api-v3.speedtest.cn/ip?ip=')) {
        return { body: JSON.stringify({ code: 0, data: { country, countryCode, province: '', city, isp: 'X', operator: '', ip: '10.0.0.*' } }) };
      }
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) return { body: '10.0.0.1' };
      throw new Error('unexpected URL: ' + req.url);
    };
    eq('country=South Korea → 韩国', (await runWith({}, nodes(['香港 01']), { httpGet: geoMock('South Korea', 'KR', 'Incheon') })).names, ['韩国 01']);
    eq('country=德意志联邦共和国 → 德国', (await runWith({}, nodes(['香港 01']), { httpGet: geoMock('德意志联邦共和国', 'DE', 'Frankfurt') })).names, ['德国 01']);
  }
  {
    // 带 URL 的信息节点也不再被过滤
    const r = await runWith({}, nodes(['tg群组: https://t.me/x', '香港 5G 01']));
    eq('URL 信息节点不再被过滤', r.names, ['美国 01', '美国 02']);
  }

  console.log('\n=== 6. 预算跳过与失败节点区分 ===');
  {
    // 时间预算不够没来得及查的节点直接丢弃，不写入输出/Gist，也不写缓存
    const slow = () => new Promise(() => {});
    const r = await runWith({ budget: '100', timeout: '2000' }, nodes(['香港 01']), { httpGet: slow });
    eq('预算没来得及查的节点直接丢弃', r.names, []);
    eq('预算没来得及查的节点不写缓存', r.cache.size, 0);
  }
  {
    // dropfail 不再是参数：传入任何值都不能恢复“保留原名”
    const slow = () => new Promise(() => {});
    const r = await runWith({ budget: '100', timeout: '2000', dropfail: '0' }, nodes(['香港 01']), { httpGet: slow });
    eq('传入 dropfail=0 也不能恢复保留原名', r.names, []);
  }

  console.log('\n=== 7. 归属地接口可达性：不再依赖 ip-api.com ===');
  {
    const seen = [];
    const httpGet = async req => {
      seen.push({ url: req.url, viaNode: !!req.node });
      if (req.url.startsWith('https://api-v3.speedtest.cn/ip?ip=')) {
        return { body: JSON.stringify({ code: 0, data: { country: '美国', countryCode: 'US', province: '加利福尼亚', city: '洛杉矶', isp: 'Cloudflare', operator: '', ip: '10.0.0.*' } }) };
      }
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) return { body: '10.0.0.1' };
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, nodes(['香港 01']), { httpGet });
    eq('正常查询成功', r.names, ['美国 01']);
    eq('全程不访问 ip-api.com', seen.some(x => x.url.includes('ip-api.com')), false);
    eq('出口回显经节点请求', seen.filter(x => x.url.includes('ipify') || x.url.includes('ipinfo')).every(x => x.viaNode), true);
    eq('归属地查询直连不经过节点', seen.filter(x => x.url.includes('speedtest.cn')).every(x => !x.viaNode), true);
  }
  {
    // 入口 IP 与落地 IP 不同：国外/港澳台入口信息直接复用国内接口
    const list = nodes(['香港 01']);
    const seen = [];
    const httpGet = async req => {
      seen.push(req.url);
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) return { body: '20.0.0.1' };
      if (req.url.startsWith('https://api-v3.speedtest.cn/ip?ip=')) {
        const ip = decodeURIComponent(req.url.split('ip=')[1]);
        if (ip === '10.0.0.1') return { body: JSON.stringify({ code: 0, data: { country: '美国', countryCode: 'US', province: '加利福尼亚', city: '洛杉矶', isp: 'Cloudflare', operator: '', ip: '10.0.0.*' } }) };
        if (ip === '20.0.0.1') return { body: JSON.stringify({ code: 0, data: { country: '台湾', countryCode: 'TW', province: '台湾', city: '台中市', isp: '中华电信', operator: '', ip: '20.0.0.*' } }) };
        throw new Error('unexpected IP: ' + ip);
      }
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({ yuan: true, city: true }, list, { httpGet });
    eq('国外入口与落地都通过国内接口查询且改名成功', r.names, ['美国 台湾 01']);
    eq('入口与落地各查一次归属地', seen.filter(u => u.includes('speedtest.cn')).length, 2);
    eq('入口查询不再访问 ip-api.com', seen.some(u => u.includes('ip-api.com')), false);
  }
  {
    // 每个节点只有一次机会：回显失败就直接丢弃，不切换接口、不重试
    let echoAttempts = 0;
    const httpGet = async req => {
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) {
        echoAttempts++;
        throw new Error('epipe');
      }
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, nodes(['香港 01']), { httpGet });
    eq('回显失败时节点直接丢弃', r.names, []);
    eq('回显失败只请求一次', echoAttempts, 1);
  }
  {
    // re 不再是参数：传入 re=2 也不能触发重试
    let echoAttempts = 0;
    const httpGet = async req => {
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) {
        echoAttempts++;
        throw new Error('epipe');
      }
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({ re: '2' }, nodes(['香港 01']), { httpGet });
    eq('传入 re=2 也不重试', r.names, []);
    eq('传入 re=2 仍只请求一次', echoAttempts, 1);
  }

  {
    // 入口 IP 不同（归属地国家相同）时不能用归属地当去重键，否则会被误合并
    const httpGet = async req => {
      if (req.url.includes('api.ipify.org') || req.url.includes('ipinfo.io')) return { body: '20.0.0.1' };
      if (req.url.startsWith('https://api-v3.speedtest.cn/ip?ip=')) {
        const ip = decodeURIComponent(req.url.split('ip=')[1]);
        if (ip === '20.0.0.1') return { body: JSON.stringify({ code: 0, data: { country: '日本', countryCode: 'JP', province: '', city: '东京', isp: 'X', operator: '', ip: '20.0.0.*' } }) };
        return { body: JSON.stringify({ code: 0, data: { country: '美国', countryCode: 'US', province: '', city: '洛杉矶', isp: 'X', operator: '', ip: ip.replace(/\.\d+$/, '.*') } }) };
      }
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, nodes(['入口一', '入口二']), { httpGet });
    eq('入口 IP 不同的节点不会被误去重', r.names, ['日本 01', '日本 02']);
  }

  console.log('\n=== 8. 异常输入、缓存与输出字段 ===');
  {
    // 入口 DNS 没有结果：直接丢弃，不再继续查出口
    const httpGet = async req => {
      if (req.url.includes('223.5.5.5')) return { body: '[]' };
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, [{ name: '香港 01', server: 'example.invalid', port: 443 }], { httpGet });
    eq('入口 DNS 无结果时节点直接丢弃', r.names, []);
    eq('入口 DNS 无结果时不写缓存', r.cache.size, 0);
    eq('入口 DNS 失败有明确分类', r.logs.some(x => x.includes('失败分类: 入口解析:1')), true);
  }
  {
    // 归属地接口返回坏数据：不能写入成功缓存
    const httpGet = async req => {
      if (req.url.includes('api.ipify.org')) return { body: '20.0.0.1' };
      if (req.url.includes('speedtest.cn')) return { body: JSON.stringify({ code: 500, data: { country: 123 } }) };
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, nodes(['香港 01']), { httpGet });
    eq('坏归属地数据不会生成节点', r.names, []);
    eq('坏归属地数据不会写缓存', r.cache.size, 0);
  }
  {
    // 输出节点不携带内部调试字段
    const r = await runWith({}, nodes(['香港 01']));
    eq('输出不含 keyrk', Object.prototype.hasOwnProperty.call(r.raw[0], 'keyrk'), false);
    eq('输出不含调试字段', ['keyoutld', 'keyinsp', 'keyinipapi'].some(k => Object.prototype.hasOwnProperty.call(r.raw[0], k)), false);
  }
  {
    // 过期提示不再把完整 TTL 重复加到剩余时间上
    const list = nodes(['香港 01']);
    const probe = await runWith({}, [], {});
    const id0 = probe.getid(list[0]);
    const cache = new Map([[id0, { status: 'success', country: '美国', countryCode: 'US', city: '洛杉矶', query: list[0].server, isp: 'X' }]]);
    const r = await runWith({}, list, { cache, gettime: () => Date.now() + 3600000 });
    eq('缓存过期提示按剩余时间计算', r.logs.some(x => x.includes('还剩 1小时后过期')), true);
  }
  {
    // 网络层错误有独立分类，不落到“其他”
    const httpGet = async req => {
      if (req.url.includes('api.ipify.org')) throw new Error('TLS EOF');
      throw new Error('unexpected URL: ' + req.url);
    };
    const r = await runWith({}, nodes(['香港 01']), { httpGet });
    eq('TLS EOF 归类为网络连接', r.logs.some(x => x.includes('失败分类: 网络连接:1')), true);
  }
  {
    // 非法 URL 编码不能让整个脚本加载失败
    const r = await runWith({ name: '100%' }, nodes(['香港 01']));
    eq('非法百分号参数仍可运行', r.names, ['100% 美国 01']);
  }
  {
    // 非法 h 参数回退到默认 48 小时，不写入 null
    const r = await runWith({ h: 'abc' }, nodes(['香港 01']));
    eq('非法 h 参数回退默认有效期', r.store.get('#sub-store-csr-expiration-time'), '172800000');
  }

  console.log('\n========================================');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) process.exitCode = 1;
}

main().catch(err => { console.error(err); process.exitCode = 1; });
