/**
 * 回归测试：在 Node 下模拟 Sub-Store 的 $arguments 注入，直接调用 operator。
 * 运行：node test.js
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, 'rename.js'), 'utf8');

// 仅加载本地脚本源码做测试，不拼接任何外部输入
function load(args) {
  return new Function('$arguments', '$', 'module', 'exports',
    SRC + '\n;return operator;')(args, { arg: {} }, undefined, undefined);
}

function run(args, nodes) {
  return load(args)(JSON.parse(JSON.stringify(nodes))).map(n => n.name);
}

let pass = 0, fail = 0;
const failures = [];

function eq(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('  ok   ' + label); }
  else { fail++; failures.push({ label, a, e }); console.log('  FAIL ' + label + '\n       got: ' + a + '\n       exp: ' + e); }
}

const MIXED = [
  { name: '🇭🇰 香港 家宽 IPLC 01' },
  { name: '🇯🇵 日本 CN2 GIA 家宽 0.5x' },
  { name: '台湾 Hinet' },
  { name: '剩余流量：100GB' },
];

console.log('\n=== 1. 默认行为（无参数）===');
eq('默认输出中文 + 两位补零序号 + 不加国旗',
  run({}, MIXED),
  ['香港 01', '日本 01', '台湾 01']);

console.log('\n=== 2. out= 各取值 ===');
const ONE = [{ name: '香港 01' }, { name: '美国 02' }];
eq('out=cn', run({ out: 'cn' }, ONE), ['香港 01', '美国 01']);
eq('out=zh', run({ out: 'zh' }, ONE), ['香港 01', '美国 01']);
eq('out=us -> 两字母代码', run({ out: 'us' }, ONE), ['HK 01', 'US 01']);
eq('out=en -> 两字母代码（Keywos 语义）', run({ out: 'en' }, ONE), ['HK 01', 'US 01']);
eq('out=quan -> 英文全名', run({ out: 'quan' }, ONE), ['Hong Kong 01', 'United States 01']);
eq('out=gq -> 只有国旗', run({ out: 'gq' }, ONE), ['🇭🇰 01', '🇺🇸 01']);
eq('out=flag -> 只有国旗', run({ out: 'flag' }, ONE), ['🇭🇰 01', '🇺🇸 01']);

console.log('\n=== 3. flag：默认关，显式开 ===');
eq('flag=true 加国旗',
  run({ flag: true }, ONE), ['🇭🇰 香港 01', '🇺🇸 美国 01']);
eq('裸参数 flag（空串）也加国旗',
  run({ flag: '' }, ONE), ['🇭🇰 香港 01', '🇺🇸 美国 01']);
eq('flag=false 不加国旗',
  run({ flag: 'false' }, ONE), ['香港 01', '美国 01']);

console.log('\n=== 4. 序号样式：01 而非 #1 ===');
eq('两位补零 01/02/03',
  run({}, [{ name: '香港 a' }, { name: '香港 b' }, { name: '香港 c' }]),
  ['香港 01', '香港 02', '香港 03']);
eq('超过 9 个仍两位，第 10 个为 10',
  run({}, Array.from({ length: 11 }, (_, i) => ({ name: '香港 n' + i }))).slice(8, 11),
  ['香港 09', '香港 10', '香港 11']);
eq('one 单节点去序号',
  run({ one: true }, [{ name: '香港 01' }]), ['香港']);

console.log('\n=== 5. 分隔符与机场名 ===');
eq('sn=- 序号前用短横线',
  run({ sn: '-' }, [{ name: '香港 01' }]), ['香港-01']);
eq('fgf=_ 国旗后分隔符',
  run({ flag: true, fgf: '_' }, [{ name: '香港 01' }]), ['🇭🇰_香港 01']);
eq('name=A 机场名前置',
  run({ name: 'A' }, [{ name: '香港 01' }]), ['A | 香港 01']);
eq('name=A&nf 仍前置',
  run({ name: 'A', nf: '' }, [{ name: '香港 01' }]), ['A | 香港 01']);

console.log('\n=== 6. 倍率 / 线路 / blkey ===');
eq('bl+blgd 输出倍率与线路',
  run({ bl: true, blgd: true, flag: true }, [{ name: '🇯🇵 日本 CN2 GIA 家宽 0.5x' }]),
  ['🇯🇵 日本 01 [0.5×|CN2 GIA|家宽]']);
eq('blgd 单独只加线路',
  run({ blgd: true }, [{ name: '香港 IPLC 3x' }]), ['香港 01 [IPLC]']);
eq('blkey 关键词保留在名字末尾（+ 分隔）',
  run({ blkey: 'IPLC+家宽' }, [{ name: '🇭🇰 香港 家宽 IPLC 01' }]),
  ['香港 01 IPLC 家宽']);
eq('blkey 带重命名语法 >',
  run({ blkey: 'GPT>ChatGPT' }, [{ name: '美国 GPT 01' }]), ['美国 01 ChatGPT']);
eq('blkey 未命中时不追加',
  run({ blkey: 'IPLC' }, [{ name: '香港 01' }]), ['香港 01']);

console.log('\n=== 7. 过滤行为 ===');
eq('clear 默认删信息节点',
  run({}, [{ name: '剩余流量：100GB' }, { name: '香港 01' }]), ['香港 01']);
eq('clear=false 保留信息节点',
  run({ clear: 'false' }, [{ name: '套餐到期：2026-01-01' }]), ['套餐到期：2026-01-01']);
eq('默认保留未匹配节点',
  run({}, [{ name: 'mystery-node' }]), ['mystery-node']);
eq('nm=false 时才丢弃未匹配节点',
  run({ nm: 'false' }, [{ name: 'mystery-node' }]), []);
eq('nm=true 显式保留',
  run({ nm: 'true' }, [{ name: 'mystery-node' }]), ['mystery-node']);

console.log('\n=== 8. 倍率筛选：blnx / nx / rateRange ===');
const RATES = [
  { name: '香港 0.5x' }, { name: '香港 1x' }, { name: '香港 3x' }, { name: '香港 无倍率' },
];
eq('blnx 只留高倍率（无倍率节点保留）',
  run({ blnx: true, bl: true }, RATES),
  ['香港 01 [3×]', '香港 02']);
eq('blnx 不配 bl 也能筛',
  run({ blnx: true }, RATES),
  ['香港 01', '香港 02']);
eq('nx 只留 1 倍率与无倍率',
  run({ nx: true }, RATES),
  ['香港 01', '香港 02']);

const RR = [
  { name: '香港 0.5x' }, { name: '香港 1x' }, { name: '香港 2x' }, { name: '香港 3x' }, { name: '香港 无倍率' },
];
eq('rateRange=2| 只留 >=2（无倍率节点保留）',
  run({ rateRange: '2|' }, RR), ['香港 01', '香港 02', '香港 03']);
eq('rateRange=2| 配 bl 时显示倍率',
  run({ rateRange: '2|', bl: true }, RR), ['香港 01 [2×]', '香港 02 [3×]', '香港 03']);
eq('rateRange=|1 只留 <=1',
  run({ rateRange: '|1' }, RR), ['香港 01', '香港 02', '香港 03']);
eq('rateRange=1|2 闭区间',
  run({ rateRange: '1|2' }, RR), ['香港 01', '香港 02', '香港 03']);
eq('rateRange=!1| 取反',
  run({ rateRange: '!1|' }, RR), ['香港 01', '香港 02']);
eq('rateRange 多区间用逗号',
  run({ rateRange: '0.5|1,3|3' }, RR), ['香港 01', '香港 02', '香港 03', '香港 04']);
eq('rateRange 值已 URI 编码（%7C）也能用',
  run({ rateRange: '2%7C' }, RR), ['香港 01', '香港 02', '香港 03']);
eq('显式 rateRange 优先于 blnx',
  run({ rateRange: '|1', blnx: true }, RR), ['香港 01', '香港 02', '香港 03']);
eq('rateRange 写错时不筛选',
  run({ rateRange: 'abc' }, RR), ['香港 01', '香港 02', '香港 03', '香港 04', '香港 05']);
eq('nx 与 rateRange 同时写时 nx 优先',
  run({ nx: true, rateRange: '2|' }, RR), ['香港 01', '香港 02']);

console.log('\n=== 9. 倍率解析精度 ===');
eq('上标两位数优先（ˣ²⁰=20、ˣ¹⁰=10、ˣ³⁰=30）',
  run({ bl: true }, ['ˣ²⁰', 'ˣ¹⁰', 'ˣ²', '²ˣ', 'ˣ³⁰', '⁵⁰ˣ'].map(x => ({ name: '香港 ' + x }))),
  ['香港 01 [20×]', '香港 02 [10×]', '香港 03 [2×]', '香港 04 [2×]', '香港 05 [30×]', '香港 06 [50×]']);
eq('倍率后面带序号，不再被读成序号',
  run({ bl: true }, [{ name: '香港 0.5x 04' }, { name: '香港 2x 01' }, { name: '香港 1x 07' }]),
  ['香港 01 [0.5×]', '香港 02 [2×]', '香港 03 [1×]']);
eq('前缀写法、「序号 x 倍率」、中文倍',
  run({ bl: true }, [{ name: '香港 x0.2 03' }, { name: '香港 01 x2' }, { name: '香港 3倍 02' }, { name: '香港 20x 01' }]),
  ['香港 01 [0.2×]', '香港 02 [2×]', '香港 03 [3×]', '香港 04 [20×]']);
eq('孤立的 X 不再被当成倍率',
  run({ bl: true }, [{ name: '日本 X 01' }, { name: '香港 2 X 03' }]),
  ['日本 01', '香港 01']);
eq('rateRange 按真实倍率筛选（名字带序号）',
  run({ rateRange: '2|', bl: true }, [{ name: '香港 0.5x 04' }, { name: '香港 2x 01' }, { name: '香港 1x 07' }]),
  ['香港 01 [2×]']);

console.log('\n=== 10. 排序：sort 按国家表，blpx 特殊节点后置 ===');
const SP = [{ name: '香港 IPLC 01' }, { name: '日本 02' }, { name: '美国 03' }, { name: '新加坡 0.5x 04' }];
eq('sort 按国家表顺序排序',
  run({ sort: 'true' }, [{ name: '日本 01' }, { name: '香港 01' }, { name: '美国 01' }]),
  ['香港 01', '美国 01', '日本 01']);
eq('sort 配合 flag',
  run({ sort: true, flag: true }, [{ name: '日本 01' }, { name: '香港 01' }]),
  ['🇭🇰 香港 01', '🇯🇵 日本 01']);
eq('blpx 带倍率/线路的节点后置，其余保持原顺序',
  run({ blpx: true }, SP), ['日本 01', '美国 01', '香港 01', '新加坡 01']);
eq('blpx 不依赖 bl/blgd 是否显示',
  run({ blpx: true, blgd: true, bl: true }, SP),
  ['日本 01', '美国 01', '香港 01 [IPLC]', '新加坡 01 [0.5×]']);
eq('sort 与 blpx 可叠加：先按国家排，再特殊节点后置',
  run({ sort: true, blpx: true }, SP),
  ['美国 01', '日本 01', '香港 01', '新加坡 01']);

console.log('\n=== 11. 识别控制：abs= ===');
eq('abs=off 允许字母粘连写法',
  run({ abs: 'off' }, [{ name: 'xxHKxx 01' }]), ['香港 01']);
eq('默认 abs=en 不认字母粘连写法',
  run({}, [{ name: 'xxHKxx 01' }]), ['xxHKxx 01']);
eq('abs=all 中文两侧不能是汉字（印度洋不再命中印度）',
  run({ abs: 'all' }, [{ name: '印度洋 01' }]), ['印度洋 01']);
eq('默认 abs=en 中文按子串识别',
  run({}, [{ name: '印度洋 01' }]), ['印度 01']);
eq('abs=all 不影响「香港01」这类数字粘连',
  run({ abs: 'all' }, [{ name: '香港01' }]), ['香港 01']);

console.log('\n=== 12. 识别控制：in= ===');
const SRC_NODES = [
  { name: 'HK 02' }, { name: '美国 US' }, { name: '🇭🇰 03' }, { name: 'Hong Kong 04' }, { name: '日本 05' },
];
eq('不写 in= 时自动识别全部来源',
  run({}, SRC_NODES), ['香港 01', '香港 02', '香港 03', '美国 01', '日本 01']);
eq('in=zh 只认中文',
  run({ in: 'zh' }, SRC_NODES), ['美国 01', '日本 01', 'HK 02', '🇭🇰 03', 'Hong Kong 04']);
eq('in=en 只认两字母代码',
  run({ in: 'en' }, SRC_NODES), ['香港 01', '美国 01', '🇭🇰 03', 'Hong Kong 04', '日本 05']);
eq('in=flag 只认国旗',
  run({ in: 'flag' }, SRC_NODES), ['香港 01', 'HK 02', '美国 US', 'Hong Kong 04', '日本 05']);
eq('in=quan 只认英文全名',
  run({ in: 'quan' }, SRC_NODES), ['香港 01', 'HK 02', '美国 US', '🇭🇰 03', '日本 05']);
eq('in=us 等价 en',
  run({ in: 'us' }, SRC_NODES), ['香港 01', '美国 01', '🇭🇰 03', 'Hong Kong 04', '日本 05']);
eq('in=cn 等价 zh',
  run({ in: 'cn' }, SRC_NODES), ['美国 01', '日本 01', 'HK 02', '🇭🇰 03', 'Hong Kong 04']);
eq('in=gq 等价 flag',
  run({ in: 'gq' }, SRC_NODES), ['香港 01', 'HK 02', '美国 US', 'Hong Kong 04', '日本 05']);

console.log('\n=== 13. 繁体与城市名 ===');
eq('繁体识别',
  run({}, [{ name: '臺灣 01' }, { name: '美國 02' }]), ['台湾 01', '美国 01']);
eq('城市名识别',
  run({}, [{ name: '洛杉矶 01' }, { name: '台北 02' }]), ['美国 01', '台湾 01']);

console.log('\n=== 14. QUIC ===');
{
  const out = load({ blockquic: 'on' })([{ name: '香港 01' }]);
  eq('blockquic=on 写入 block-quic', out[0]['block-quic'], 'on');
}
{
  const out = load({ blockquic: 'off' })([{ name: '香港 01', 'block-quic': 'on' }]);
  eq('blockquic=off 移除 block-quic', out[0]['block-quic'], undefined);
}

console.log('\n=== 15. 字段保留 ===');
{
  const out = load({})([{ name: '香港 01', type: 'vmess', port: 443, uuid: 'x' }]);
  eq('保留 type/port/uuid', [out[0].type, out[0].port, out[0].uuid], ['vmess', 443, 'x']);
  eq('不残留内部字段', Object.keys(out[0]).filter(k => k.startsWith('_')), []);
}

console.log('\n=== 16. 边界 ===');
eq('空数组', run({}, []), []);
eq('单节点', run({}, [{ name: '香港' }]), ['香港 01']);
eq('空 name 不崩（原样透传）', run({}, [{ name: '' }]), ['']);
eq('无 name 字段不崩（原样透传）', run({}, [{ type: 'ss' }]), [undefined]);

console.log('\n=== 17. 裸参数兼容（无值的 #flag 风格）===');
eq('裸参数传空串仍生效', run({ flag: '', one: '' }, [{ name: '香港 01' }]), ['🇭🇰 香港']);
eq('裸参数传布尔 true 等价', run({ flag: true, one: true }, [{ name: '香港 01' }]), ['🇭🇰 香港']);
eq('blgd 裸参数传空串生效',
  run({ blgd: '', bl: '' }, [{ name: '香港 IPLC 3x' }]), ['香港 01 [3×|IPLC]']);
eq('blpx 裸参数传空串生效',
  run({ blpx: '' }, [{ name: '日本 01' }, { name: '香港 IPLC 02' }]), ['日本 01', '香港 01']);
eq('sort 裸参数传空串生效',
  run({ sort: '' }, [{ name: '日本 01' }, { name: '香港 01' }]), ['香港 01', '日本 01']);

console.log('\n=== 18. 参数容错 ===');
eq('未知参数被忽略', run({ foo: 'bar' }, [{ name: '香港 01' }]), ['香港 01']);
eq('flag 写 1', run({ flag: '1' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01']);
eq('flag 写 yes', run({ flag: 'yes' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01']);
eq('abs 写错时按 en 处理', run({ abs: 'xyz' }, [{ name: 'xxHKxx 01' }]), ['xxHKxx 01']);
eq('in 写错时按自动处理', run({ in: 'xyz' }, [{ name: 'HK 02' }]), ['香港 01']);

console.log('\n=== 19. 已移除的长参数（传入应被忽略）===');
eq('countryLabelType 被忽略',
  run({ countryLabelType: 'en' }, ONE), ['香港 01', '美国 01']);
eq('addFlagLabel 被忽略（不再加国旗）',
  run({ addFlagLabel: 'true' }, ONE), ['香港 01', '美国 01']);
eq('customLabel 被忽略（不生成标签）',
  run({ customLabel: 'IPLC|家宽' }, [{ name: '香港 家宽 IPLC 01' }]), ['香港 01']);
eq('sortNodes 被忽略（排序改用 sort）',
  run({ sortNodes: 'true' }, [{ name: '日本 01' }, { name: '香港 01' }]), ['日本 01', '香港 01']);
eq('indexLabelSep 被忽略（不用 cwbitz 的 #1 写法）',
  run({ indexLabelSep: '#' }, [{ name: '香港 a' }, { name: '香港 b' }]), ['香港 01', '香港 02']);

console.log('\n=== 20. 国家表修正：别名里未分组的分支 ===');
eq('IPLC 里的 LC 不再被当成圣卢西亚',
  run({}, [{ name: '南非 IPLC 01' }, { name: '瑞典 IPLC 02' }]), ['南非 01', '瑞典 01']);
eq('单词内部的 lc 不再被当成圣卢西亚',
  run({}, [{ name: 'Circle-01' }]), ['Circle-01']);
eq('SVIP 里的 SV 不再被当成萨尔瓦多',
  run({}, [{ name: '南非 SVIP 01' }]), ['南非 01']);

console.log('\n=== 21. 国家表修正：名字互相包含 ===');
eq('印度尼西亚 不再被判成印度',
  run({}, [{ name: '印度尼西亚 01' }, { name: '印度 02' }]), ['印度尼西亚 01', '印度 01']);
eq('白俄罗斯 不再被判成俄罗斯',
  run({}, [{ name: '白俄罗斯 01' }, { name: '俄罗斯 02' }]), ['白俄罗斯 01', '俄罗斯 01']);
eq('刚果(金) / 刚果(布) / 光写「刚果」',
  run({}, [{ name: '刚果(金) 01' }, { name: '刚果(布) 02' }, { name: '刚果 03' }]),
  ['刚果(金) 01', '刚果(布) 01', '刚果(布) 02']);
eq('巴布亚新几内亚、索马里 不再被判成 几内亚、马里',
  run({}, [{ name: '巴布亚新几内亚 01' }, { name: '索马里 02' }, { name: '几内亚 03' }, { name: '马里 04' }]),
  ['巴布亚新几内亚 01', '索马里 01', '几内亚 01', '马里 01']);

console.log('\n=== 22. 简繁体与英文全名补全 ===');
eq('简体：文莱、冰岛',
  run({}, [{ name: '文莱 01' }, { name: '冰岛 02' }]), ['文莱 01', '冰岛 01']);
eq('繁体：台灣、澳大利亞、秘魯、尼日利亞、坦桑尼亞',
  run({}, ['台灣', '澳大利亞', '秘魯', '尼日利亞', '坦桑尼亞'].map((n, i) => ({ name: n + ' 0' + (i + 1) }))),
  ['台湾 01', '澳大利亚 01', '秘鲁 01', '尼日利亚 01', '坦桑尼亚 01']);
eq('英文全名：Spain、Montenegro、Vatican、Timor-Leste',
  run({}, ['Spain', 'Montenegro', 'Vatican', 'Timor-Leste'].map((n, i) => ({ name: n + ' 0' + (i + 1) }))),
  ['西班牙 01', '黑山 01', '梵蒂冈 01', '东帝汶 01']);
eq('连字符 / 下划线写法：Hong-Kong、United_States、New-York',
  run({}, ['Hong-Kong', 'United_States', 'New-York'].map((n, i) => ({ name: n + ' 0' + (i + 1) }))),
  ['香港 01', '美国 01', '美国 02']);

console.log('\n=== 23. 匹配优先级：中文国名、英文全名优先于两字母代码 ===');
eq('中文国名 + 别国代码',
  run({}, [{ name: '台湾 LA 01' }, { name: '荷兰 LB 02' }, { name: '英国 IN 03' }]),
  ['台湾 01', '荷兰 01', '英国 01']);
eq('英文全名 / 城市 + 别国代码',
  run({}, [{ name: 'Taiwan LA 01' }, { name: 'Frankfurt in Germany 02' }, { name: 'Netherlands Netflix-DE 03' }]),
  ['台湾 01', '德国 01', '荷兰 01']);
eq('只有代码时仍按代码识别',
  run({}, [{ name: 'HK 01' }, { name: 'LA 02' }]), ['香港 01', '美国 01']);

console.log('\n=== 24. 序号位置 ===');
eq('out=en + blgd：序号插在代码后、方括号前',
  run({ out: 'en', blgd: true }, [{ name: '亚美尼亚 家宽 01' }, { name: '波兰 IPLC 02' }, { name: '爱尔兰 IEPL 03' }]),
  ['AM 01 [RES]', 'PL 01 [IPLC]', 'IE 01 [IEPL]']);
eq('机场名前缀里含国家字样',
  run({ name: '香港机场' }, [{ name: '香港 01' }, { name: '香港 02' }]),
  ['香港机场 | 香港 01', '香港机场 | 香港 02']);
eq('out=gq：序号跟在国旗后',
  run({ out: 'gq', blgd: true }, [{ name: '香港 IPLC 01' }]), ['🇭🇰 01 [IPLC]']);

console.log('\n=== 25. 不改动传入节点、不泄漏内部字段 ===');
{
  const input = [{ name: 'mystery-node', type: 'ss' }, { name: '香港 IPLC 01', type: 'vmess', port: 443 }];
  const out = load({ blgd: true })(input);
  eq('未匹配节点不带内部字段', Object.keys(out[1]), ['name', 'type']);
  eq('匹配节点不带内部字段', Object.keys(out[0]).filter(k => k.startsWith('_')), []);
  eq('传入的节点对象未被改动', input,
    [{ name: 'mystery-node', type: 'ss' }, { name: '香港 IPLC 01', type: 'vmess', port: 443 }]);
}

console.log('\n=== 26. 分隔符不敏感 ===');
eq('中英文粘连、常见符号都能识别线路',
  run({ blgd: true }, [{ name: '香港IPLC01' }, { name: '香港 IPLC+家宽' }, { name: '香港｜IEPL｜02' }, { name: '🔥香港 BGP' }]),
  ['香港 01 [IPLC]', '香港 02 [IPLC|家宽]', '香港 03 [IEPL]', '香港 04 [BGP]']);
eq('blkey 同样支持粘连',
  run({ blkey: 'IPLC' }, [{ name: '香港IPLC 01' }]), ['香港 01 IPLC']);
eq('blkey 的「词>」没写新名时按原词保留',
  run({ blkey: 'GPT>' }, [{ name: '美国 GPT 01' }]), ['美国 01 GPT']);

console.log('\n=== 27. clear 不误杀 ===');
eq('含「群岛」的国家名不会被删',
  run({}, [{ name: '开曼群岛 01' }, { name: '英属维京群岛 02' }]), ['开曼群岛 01', '英属维京群岛 01']);
eq('英文关键词按整词匹配：Plane / NextGen 不再被当成 plan / next',
  run({}, [{ name: '香港 Plane 01' }, { name: '香港 NextGen 02' }]), ['香港 01', '香港 02']);
eq('信息节点仍然会被清理',
  run({}, [
    { name: '剩余流量：100GB' }, { name: '套餐到期：2026-01-01' }, { name: 'Expire: 2026-01-01' },
    { name: 'TG群：@abc' }, { name: 'Remaining Traffic: 10GB' }, { name: '香港 01' },
  ]),
  ['香港 01']);

console.log('\n=== 28. 国家表修正：错别字、遗漏与包含关系 ===');
eq('Curaçao 不再被判成安哥拉',
  run({}, [{ name: 'Curaçao 01' }, { name: 'Curacao 02' }]), ['库拉索 01', '库拉索 02']);
eq('刚果(金)的全称不再被判成刚果(布)',
  run({}, [{ name: 'Democratic Republic of the Congo 01' }, { name: '刚果民主共和国 02' }, { name: 'Republic of the Congo 03' }, { name: '刚果共和国 04' }]),
  ['刚果(金) 01', '刚果(金) 02', '刚果(布) 01', '刚果(布) 02']);
eq('毛里塔尼亚（标准译名）',
  run({}, [{ name: '毛里塔尼亚 01' }, { name: '毛里塔尼亞 02' }, { name: 'Mauritania 03' }, { name: '毛利塔尼亚 04' }]),
  ['毛里塔尼亚 01', '毛里塔尼亚 02', '毛里塔尼亚 03', '毛里塔尼亚 04']);
eq('大阪 被识别为日本',
  run({}, [{ name: '大阪 01' }, { name: '大坂 02' }]), ['日本 01', '日本 02']);
eq('补充常用写法：百慕大、汉城、纽西兰、白罗斯、Macau、蒲隆地',
  run({}, ['百慕大', '汉城', '纽西兰', '白罗斯', 'Macau', '蒲隆地'].map((n, i) => ({ name: n + ' 0' + (i + 1) }))),
  ['百慕达 01', '韩国 01', '新西兰 01', '白俄罗斯 01', '澳门 01', '布隆迪 01']);
eq('Guinea-Bissau 不再被判成几内亚（未匹配节点排在最后）',
  run({}, [{ name: 'Guinea-Bissau 01' }, { name: 'Guinea 02' }]), ['几内亚 01', 'Guinea-Bissau 01']);
eq('abs=all 下新增写法同样生效',
  run({ abs: 'all' }, [{ name: '大阪01' }, { name: '毛里塔尼亚02' }, { name: '刚果民主共和国03' }]),
  ['日本 01', '毛里塔尼亚 01', '刚果(金) 01']);

console.log('\n=== 29. 线路表：CN2 与 CN2 GIA 分开 ===');
eq('单独的 CN2 标为 CN2，不再一律标成 CN2 GIA',
  run({ blgd: true }, [{ name: '香港 CN2 01' }, { name: '香港 CN2 GT 02' }, { name: '香港 GIA 03' }, { name: '香港 CN2 GIA 04' }]),
  ['香港 01 [CN2]', '香港 02 [CN2]', '香港 03 [CN2 GIA]', '香港 04 [CN2 GIA]']);

console.log('\n=== 30. blockquic 对未匹配节点同样生效 ===');
{
  eq('blockquic=on：未匹配节点也写入 block-quic',
    load({ blockquic: 'on' })([{ name: 'mystery' }, { name: '香港 01' }]).map(n => n['block-quic']), ['on', 'on']);
  const input = [{ name: 'mystery', 'block-quic': 'on' }, { name: '香港 01', 'block-quic': 'on' }];
  eq('不写 blockquic：未匹配节点上的 block-quic 同样被移除',
    load({})(input).map(n => n['block-quic']), [undefined, undefined]);
  eq('传入的节点对象未被改动', input,
    [{ name: 'mystery', 'block-quic': 'on' }, { name: '香港 01', 'block-quic': 'on' }]);
}

console.log('\n=== 31. sn= 用 emoji 作分隔符 ===');
eq('sn=🔥 不会被切成两半', run({ sn: '\u{1F525}' }, [{ name: '香港 01' }]), ['香港🔥01']);

console.log('\n=== 32. Node.js 下可直接 require ===');
let required = {};
try { required = require(path.join(__dirname, 'rename.js')); } catch (e) { /* 加载失败时保持空对象，由下面的断言报出来 */ }
eq('require 后能拿到 operator', typeof required.operator, 'function');

console.log('\n=== 33. rateRange 组合规则：区间之间取「或」，取反只对单个区间生效 ===');
const ORR = [{ name: '香港 1x' }, { name: '香港 3x' }, { name: '香港 6x' }, { name: '香港 无倍率' }];
eq('!1.5|,2|5 = 小于 1.5 或在 2–5 之间', run({ rateRange: '!1.5|,2|5' }, ORR), ['香港 01', '香港 02', '香港 03']);
eq('两个取反区间同时写等于不筛选', run({ rateRange: '!1|2,!4|5' }, ORR), ['香港 01', '香港 02', '香港 03', '香港 04']);

console.log('\n========================================');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) { failures.forEach(f => console.log(' - ' + f.label)); process.exit(1); }
