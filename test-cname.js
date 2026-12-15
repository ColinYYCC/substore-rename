/**
 * cname.js 回归测试：在 Node 下模拟 Loon 环境、$substore 和接口返回，不联网。
 * 运行：node test-cname.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'cname.js'), 'utf8');

// 每个节点用不同的假服务器 IP，避免按「入口 IP + 落地 IP」去重时被合并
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
      http: {
        get: async req => {
          const ip = req.node.split('|')[1];
          return { body: JSON.stringify({ status: 'success', country: '美国', countryCode: 'US', city: '洛杉矶', query: ip, isp: 'Cloudflare' }) };
        }
      }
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
  const cache = opts.cache || new Map();
  const ctx = {
    $arguments: args,
    $substore: {
      env: { isLoon: true, isSurge: false },
      read: k => store.get(k),
      write: (v, k) => { store.set(k, v); return true; },
      notify: () => {},
      error: () => {},
      http: {
        get: opts.httpGet || (async req => {
          const ip = req.node.split('|')[1];
          return { body: JSON.stringify({ status: 'success', country: '美国', countryCode: 'US', city: '洛杉矶', query: ip, isp: 'Cloudflare' }) };
        })
      }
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
  vm.runInContext(SRC + ';this.__operator = operator;this.__getid = getid;', ctx);
  const out = await ctx.__operator(list.map(n => ({ ...n })));
  return { names: out.map(n => n.name), cache, getid: ctx.__getid };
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

  console.log('\n=== 2. 信息节点过滤（clear）===');
  eq('默认：保留 5G / Next / 群组 / left / support，清掉备用与套餐',
    await run({}, nodes(['香港 5G 01', '香港 Next 01', '香港 群组 01', '香港 left 01', '香港 support 01', '香港 备用', '套餐到期：2026'])),
    ['美国 01', '美国 02', '美国 03', '美国 04', '美国 05']);
  eq('clear=false：全部保留',
    await run({ clear: 'false' }, nodes(['香港 5G 01', '香港 备用', '套餐到期：2026'])),
    ['美国 01', '美国 02', '美国 03']);
  eq('旧关键词仍然拦截（邀请返利）',
    await run({}, nodes(['香港 邀请返利', '香港 5G 01'])),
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
    // 全部请求都不返回：预算到期后应放弃、保留原名、不写失败缓存、并及时返回
    const slow = () => new Promise(() => {});
    const t0 = Date.now();
    const r = await runWith({ budget: '300', bs: '8', timeout: '2000', re: '2' },
      nodes(['香港 01', '日本 01']), { httpGet: slow });
    const elapsed = Date.now() - t0;
    eq('预算耗尽：按节点名关键词兜底命名', r.names, ['香港 01', '日本 01']);
    eq('预算耗尽：不写失败缓存', [...r.cache.values()].filter(v => v && v.__cnameFailed).length, 0);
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
    eq('预算极小：有缓存的节点仍正确重命名', r.names, ['美国 01', '日本 01']);
    eq('预算极小：未查节点不写失败缓存', [...r.cache.values()].filter(v => v && v.__cnameFailed).length, 0);
  }

  console.log('\n=== 5. 落地查询备用通道、国家名规范化、URL 信息节点过滤 ===');
  {
    // 主通道（经节点 ip-api）失败 → 经节点 ipify 拿出口 IP → 直连 ip-api 按 IP 查归属
    const httpGet = async req => {
      if (req.url.includes('api.ipify.org')) {
        if (!req.node) throw new Error('ipify 应该经节点');
        return { body: '10.0.0.1' };
      }
      if (req.url.includes('ip-api.com/json/10.0.0.1')) {
        if (req.node) throw new Error('按 IP 查询应走直连');
        return { body: JSON.stringify({ status: 'success', country: '韩国', countryCode: 'KR', city: '仁川', query: '10.0.0.1', isp: 'X' }) };
      }
      throw new Error('timeout');
    };
    const r = await runWith({ timeout: '150', re: '0', budget: '3000' }, nodes(['香港 01']), { httpGet });
    eq('主通道失败时走备用通道仍能重命名', r.names, ['韩国 01']);
  }
  {
    // 国家名规范化：ip-api 偶发英文/生僻译名时按 countryCode 转标准中文名
    const g1 = async () => ({ body: JSON.stringify({ status: 'success', country: 'South Korea', countryCode: 'KR', city: 'Incheon', query: '10.0.0.1', isp: 'X' }) });
    eq('country=South Korea → 韩国', (await runWith({}, nodes(['香港 01']), { httpGet: g1 })).names, ['韩国 01']);
    const g2 = async () => ({ body: JSON.stringify({ status: 'success', country: '德意志联邦共和国', countryCode: 'DE', city: 'Frankfurt', query: '10.0.0.1', isp: 'X' }) });
    eq('country=德意志联邦共和国 → 德国', (await runWith({}, nodes(['香港 01']), { httpGet: g2 })).names, ['德国 01']);
  }
  {
    // 带 URL 的信息节点（如 tg群组）默认被 clear 过滤
    const r = await runWith({}, nodes(['tg群组: https://t.me/x', '香港 5G 01']));
    eq('URL 信息节点被过滤', r.names, ['美国 01']);
  }

  console.log('\n=== 6. 节点不可达时的兜底命名 ===');
  {
    // 查询全失败（节点连不通）：按节点名里的国家关键词兜底命名，不再显示原名
    const dead = async () => { throw new Error('timeout'); };
    const r = await runWith({ timeout: '150', re: '0', budget: '3000' }, nodes(['🇬🇧 英国-伦敦 01']), { httpGet: dead });
    eq('名字带国家关键词：按关键词命名', r.names, ['英国 01']);
  }
  {
    // 名字里没有国家关键词：按入口 IP 的归属地兜底
    const httpGet = async req => {
      if (req.url.includes('ip-api.com/json/10.0.0.1')) {
        if (req.node) throw new Error('按 IP 查询应走直连');
        return { body: JSON.stringify({ status: 'success', country: '美国', countryCode: 'US', city: '洛杉矶', query: '10.0.0.1', isp: 'X' }) };
      }
      throw new Error('timeout');
    };
    const r = await runWith({ timeout: '150', re: '0', budget: '3000' }, nodes(['random-node']), { httpGet });
    eq('名字无关键词：按入口 IP 归属地命名', r.names, ['美国 01']);
  }

  {
    // 同入口服务器、不同端口（如兔 ft-ss 的多个端口）兜底命名后不能被误合并
    const dead = async () => { throw new Error('timeout'); };
    const list = [
      { name: '日本 01', server: '10.0.0.1', port: 60010 },
      { name: '日本 02', server: '10.0.0.1', port: 60011 },
    ];
    const r = await runWith({ timeout: '150', re: '0', budget: '3000' }, list, { httpGet: dead });
    eq('同服务器不同端口兜底命名后不合并', r.names, ['日本 01', '日本 02']);
  }
  {
    // 入口解析阶段就失败（域名服务器）：catch 里也按关键词兜底，不停留原名
    const dead = async () => { throw new Error('timeout'); };
    const list = [{ name: '香港 01', server: 'abc.example.com', port: 443 }];
    const r = await runWith({ timeout: '150', re: '0', budget: '1' }, list, { httpGet: dead });
    eq('入口解析失败/预算用尽时也按关键词兜底改名', r.names, ['香港 01']);
  }

  console.log('\n========================================');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) process.exitCode = 1;
}

main().catch(err => { console.error(err); process.exitCode = 1; });
