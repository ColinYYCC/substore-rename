/**
 * 回归测试：在 Node 下模拟 Sub-Store 的 $arguments 注入，直接调用 operator。
 * 运行：node test.js
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, 'rename.js'), 'utf8');

function run(args, nodes) {
  const op = new Function('$arguments', '$', 'module', 'exports',
    SRC + '\n;return operator;')(args, { arg: {} }, undefined, undefined);
  return op(JSON.parse(JSON.stringify(nodes))).map(n => n.name);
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
eq('默认输出中文 + 两位补零序号',
  run({}, MIXED),
  ['🇭🇰 香港 01', '🇯🇵 日本 01', '🇹🇼 台湾 01']);

console.log('\n=== 2. Keywos 参数：out= 各取值 ===');
const ONE = [{ name: '香港 01' }, { name: '美国 02' }];
eq('out=cn', run({ out: 'cn' }, ONE), ['🇭🇰 香港 01', '🇺🇸 美国 01']);
eq('out=zh', run({ out: 'zh' }, ONE), ['🇭🇰 香港 01', '🇺🇸 美国 01']);
eq('out=us -> 两字母代码', run({ out: 'us' }, ONE), ['🇭🇰 HK 01', '🇺🇸 US 01']);
eq('out=en -> 两字母代码（Keywos 语义）', run({ out: 'en' }, ONE), ['🇭🇰 HK 01', '🇺🇸 US 01']);
eq('out=quan -> 英文全名', run({ out: 'quan' }, ONE), ['🇭🇰 Hong Kong 01', '🇺🇸 United States 01']);
eq('out=gq -> 只有国旗', run({ out: 'gq' }, ONE), ['🇭🇰 01', '🇺🇸 01']);
eq('out=flag -> 只有国旗', run({ out: 'flag' }, ONE), ['🇭🇰 01', '🇺🇸 01']);

console.log('\n=== 3. cwbitz 长参数仍然可用 ===');
eq('countryLabelType=en -> 英文全名',
  run({ countryLabelType: 'en' }, ONE), ['🇭🇰 Hong Kong 01', '🇺🇸 United States 01']);
eq('countryLabelType=code -> 代码',
  run({ countryLabelType: 'code' }, ONE), ['🇭🇰 HK 01', '🇺🇸 US 01']);
eq('addFlagLabel=false 关闭国旗',
  run({ addFlagLabel: 'false' }, ONE), ['香港 01', '美国 01']);

console.log('\n=== 4. 序号样式：01 而非 #1 ===');
eq('两位补零 01/02/03',
  run({}, [{ name: '香港 a' }, { name: '香港 b' }, { name: '香港 c' }]),
  ['🇭🇰 香港 01', '🇭🇰 香港 02', '🇭🇰 香港 03']);
eq('超过 9 个仍两位，第 10 个为 10',
  run({}, Array.from({ length: 11 }, (_, i) => ({ name: '香港 n' + i }))).slice(8, 11),
  ['🇭🇰 香港 09', '🇭🇰 香港 10', '🇭🇰 香港 11']);
eq('one=true 单节点去序号',
  run({ one: true }, [{ name: '香港 01' }]), ['🇭🇰 香港']);
eq('rmSingleIdx=true 同义',
  run({ rmSingleIdx: true }, [{ name: '香港 01' }]), ['🇭🇰 香港']);
eq('idxPad=1 退回不补零',
  run({ idxPad: '1' }, [{ name: '香港 a' }, { name: '香港 b' }]), ['🇭🇰 香港 1', '🇭🇰 香港 2']);

console.log('\n=== 5. Keywos 分隔符参数 ===');
eq('sn=- 序号前用短横线',
  run({ sn: '-' }, [{ name: '香港 01' }]), ['🇭🇰 香港-01']);
eq('fgf=_ 国旗后分隔符',
  run({ fgf: '_' }, [{ name: '香港 01' }]), ['🇭🇰_香港 01']);
eq('name=A 机场名前置',
  run({ name: 'A' }, [{ name: '香港 01' }]), ['A | 🇭🇰 香港 01']);
eq('name=A&nf 仍前置',
  run({ name: 'A', nf: '' }, [{ name: '香港 01' }]), ['A | 🇭🇰 香港 01']);
eq('providerLabelPos=tail 后置',
  run({ name: 'A', providerLabelPos: 'tail' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01 | A']);

console.log('\n=== 6. 倍率 / 线路 / 自定义标签 ===');
eq('bl+blgd 输出倍率与线路',
  run({ bl: true, blgd: true, flag: true }, [{ name: '🇯🇵 日本 CN2 GIA 家宽 0.5x' }]),
  ['🇯🇵 日本 01 [0.5×|CN2 GIA|家宽]']);
eq('addRateLabel 长参数',
  run({ addRateLabel: 'true' }, [{ name: '香港 3x' }]), ['🇭🇰 香港 01 [3×]']);
eq('blkey 中文关键词保留（+ 分隔）',
  run({ blkey: 'IPLC+家宽', flag: true }, [{ name: '🇭🇰 香港 家宽 IPLC 01' }]),
  ['🇭🇰 香港 01 [IPLC|家宽]']);
eq('blkey 带重命名语法 >',
  run({ blkey: 'GPT>ChatGPT' }, [{ name: '美国 GPT 01' }]), ['🇺🇸 美国 01 [ChatGPT]']);
eq('customLabel 长参数（| 分隔）',
  run({ customLabel: 'IPLC|家宽' }, [{ name: '香港 家宽 IPLC 01' }]),
  ['🇭🇰 香港 01 [IPLC|家宽]']);

console.log('\n=== 7. 过滤行为 ===');
eq('clear 默认删信息节点',
  run({}, [{ name: '剩余流量：100GB' }, { name: '香港 01' }]), ['🇭🇰 香港 01']);
eq('clear=false 保留信息节点',
  run({ clear: 'false' }, [{ name: '剩余流量：100GB' }]), ['🇬🇧 英国 01']);
eq('默认保留未匹配节点（沿用 cwbitz 默认）',
  run({}, [{ name: 'mystery-node' }]), ['mystery-node']);
eq('nm=false 时才丢弃未匹配节点',
  run({ nm: 'false' }, [{ name: 'mystery-node' }]), []);
eq('nm=true 显式保留',
  run({ nm: 'true' }, [{ name: 'mystery-node' }]), ['mystery-node']);
eq('filterUnmatched=false 长参数等价',
  run({ filterUnmatched: 'false' }, [{ name: 'mystery-node' }]), ['mystery-node']);

console.log('\n=== 8. 倍率筛选 ===');
const RATES = [
  { name: '香港 0.5x' }, { name: '香港 1x' }, { name: '香港 3x' }, { name: '香港 无倍率' },
];
eq('rateRange=2| 只留 >=2（无倍率节点保留）',
  run({ rateRange: '2|', addRateLabel: 'true' }, RATES),
  ['🇭🇰 香港 01 [3×]', '🇭🇰 香港 02']);
eq('rateRange=2| 不配 addRateLabel 也能生效（本版改进）',
  run({ rateRange: '2|' }, RATES),
  ['🇭🇰 香港 01', '🇭🇰 香港 02']);
eq('blnx=true 等价高倍率',
  run({ blnx: 'true', addRateLabel: 'true' }, RATES),
  ['🇭🇰 香港 01 [3×]', '🇭🇰 香港 02']);
eq('nx=true 只留 1 倍率与无倍率',
  run({ nx: 'true' }, RATES),
  ['🇭🇰 香港 01', '🇭🇰 香港 02']);

console.log('\n=== 9. 排序 ===');
eq('blpx 按国家表顺序排序',
  run({ blpx: 'true', flag: true }, [{ name: '日本 01' }, { name: '香港 01' }, { name: '美国 01' }]),
  ['🇭🇰 香港 01', '🇺🇸 美国 01', '🇯🇵 日本 01']);
eq('sortNodes 长参数等价',
  run({ sortNodes: 'true', flag: true }, [{ name: '日本 01' }, { name: '香港 01' }]),
  ['🇭🇰 香港 01', '🇯🇵 日本 01']);

console.log('\n=== 10. 繁体与城市名（cwbitz 引擎优势）===');
eq('繁体识别',
  run({}, [{ name: '臺灣 01' }, { name: '美國 02' }]), ['🇹🇼 台湾 01', '🇺🇸 美国 01']);
eq('城市名识别',
  run({}, [{ name: '洛杉矶 01' }, { name: '台北 02' }]), ['🇺🇸 美国 01', '🇹🇼 台湾 01']);

console.log('\n=== 11. QUIC ===');
eq('blockquic=on',
  run({ blockquic: 'on' }, [{ name: '香港 01' }]).length, 1);
eq('blockQuic=true',
  run({ blockQuic: 'true' }, [{ name: '香港 01' }]).length, 1);

console.log('\n=== 12. 字段保留 ===');
{
  const op = new Function('$arguments', '$', 'module', 'exports',
    SRC + '\n;return operator;')({}, { arg: {} }, undefined, undefined);
  const out = op([{ name: '香港 01', type: 'vmess', port: 443, uuid: 'x' }]);
  eq('保留 type/port/uuid', [out[0].type, out[0].port, out[0].uuid], ['vmess', 443, 'x']);
  eq('不残留内部字段', Object.keys(out[0]).filter(k => k.startsWith('_')), []);
}

console.log('\n=== 13. 边界 ===');
eq('空数组', run({}, []), []);
eq('单节点', run({}, [{ name: '香港' }]), ['🇭🇰 香港 01']);
eq('无 name 字段不崩（原样透传）', run({}, [{ name: '' }]), ['']);

console.log('\n=== 14. 裸参数兼容（无值的 #flag 风格）===');
eq('裸参数传空串仍生效', run({ flag: '', one: '' }, [{ name: '香港 01' }]), ['🇭🇰 香港']);
eq('裸参数传布尔 true 等价', run({ flag: true, one: true }, [{ name: '香港 01' }]), ['🇭🇰 香港']);
eq('blgd 裸参数传空串生效',
  run({ blgd: '', bl: '' }, [{ name: '香港 IPLC 3x' }]), ['🇭🇰 香港 01 [3×|IPLC]']);
eq('blpx 裸参数传空串生效',
  run({ blpx: '' }, [{ name: '日本 01' }, { name: '香港 01' }]), ['🇭🇰 香港 01', '🇯🇵 日本 01']);

console.log('\n=== 15. 参数容错 ===');
eq('未知参数被忽略', run({ foo: 'bar' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01']);
eq('布尔值写 1', run({ addFlagLabel: '1' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01']);
eq('布尔值写 yes', run({ addFlagLabel: 'yes' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01']);
eq('空字符串走默认', run({ addFlagLabel: '' }, [{ name: '香港 01' }]), ['🇭🇰 香港 01']);

console.log('\n========================================');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) { failures.forEach(f => console.log(' - ' + f.label)); process.exit(1); }
