/*
V2 节点处理器（基于真实 Loon 2.46.2 生产环境实测修订）：
1. 滚动并发：最多 bs 个节点同时处理，完成一个补下一个；每次 HTTP 请求同时设置原生 timeout，超时由系统断开底层连接。
2. 失败不丢节点：落地、DNS、国内运营商或入口归属接口任何一项超时/失败，只影响名称细化，节点本身保留原名，绝不因查询失败从订阅删除。
3. 数据源实测选型：
   - 落地归属经代理节点访问：http://ip-api.com（精简返回字段，真机实测成功率与速度远优于经节点访问 ipwho.is）。
   - 国内入口运营商/省市：api-v3.speedtest.cn（仅在开启入口参数时查询，用 countryCode==="CN" 判大陆入口）。
   - 非大陆入口与 IPv6 入口归属：ipwho.is（HTTPS 直连查询指定 IP，不经节点）。
   - 域名解析：223.5.5.5 / 223.6.6.6（失败回退原域名继续处理）。
4. 缓存安全：复用官方 scriptResourceCache 读写格式，运行期间在内存累积，结束统一只落盘一次；传 h/min 才指定 TTL，否则沿用官方设置；绝不写全局 TTL 键、绝不自动清空共享缓存。
注意：此脚本仅支持 Surge 和 Loon
符号：🅳电信 🅻联通 🆈移动 🅶广电 🅲公司 🆉直连 🆇境外 🎮游戏
原作者：@Key @奶茶姐 @小一 @可莉🅥
V2 修改：ColinYYCC
用法：Sub-Store 脚本操作中添加，支持链接参数或内联参数。
日期：2026-12-31
参数写法示例：#bs=20&timeout=5000（链接 # 后的键值对按官方规则解析：无值参数为 true，值均为字符串）
----------------
以下是支持的参数：
无参数时节点命名为落地名称加序号，如 "美国 01"、"香港 01"；大陆落地用城市名，台湾统一显示 "台湾"。
同名节点按名称分组加 01/02… 序号；查询失败未改名的节点保留原名且不参与彼此去重（不丢节点）。
首次运行（缓存命中未过半）会通知开始与结束；节点数 >=10 时在约 50% 进度额外通知一次；开启 offtz 后不发任何通知。

# 入口参数
[iisp]      增加入口运营商或直连标识；
[city]      增加入口城市文字标识；
[sheng]     增加入口省份文字标识；
[yuan]      境外入口显示真实入口属地（未开启时统一标为“境外”）；
[inflag]    增加入口国家或地区旗帜（直连节点取落地旗帜）；

# 落地参数
[yisp]      显示落地运营商名称；
[yw]        落地归属地使用英文国家码（如 US、JP）；
[xy]        仅查入口并保留原名拼接；若同时开启 yisp/yw/flag 仍会查落地，但保留节点与拼接原名逻辑仍生效；

# 图标参数
[game]      节点原名含 game/游戏 时增加游戏标识；
[flag]      增加落地旗帜；与入口参数组合时也影响入口图标与游戏图标；
[bl]        保留倍率标识（0 倍或 1 倍不显示）；
[snone]     某组只有 1 个节点时去掉序号；

# 分隔符参数
[fgf=]      入口和落地之间的分隔符，默认空格；传 fgf=（空值）表示空字符串；
[sn=]       名称与序号/倍率之间的分隔符，默认空格；
[name=]     机场名称前缀；

# 通知参数
[offtz]     关闭全部脚本通知（true 开启，false/"false"/"0" 关闭）；

# 解析参数
[dnsjx]     把节点域名解析为 IPv4/IPv6 后写回 server（解析失败保留原 server 不动）；

# 逻辑参数
[bs=]       并发数，默认 10，范围 1～100，非法值回退 10；

# 缓存参数
[h=]        缓存有效期（小时，正数）；与 min 同时传入优先 min；不传则沿用 Sub-Store 官方缓存 TTL；
[min=]      缓存有效期（分钟，正数）；同上；

# 超时参数
[timeout=]  单次接口请求超时（毫秒），默认 5000（真机实测经节点落地查询多在 2～4.5 秒返回），传多少用多少，失败不重试；
[cd=]       缓存命中过半时未命中节点的处理：默认 0 表示仍按正常 timeout 查询；
            设为 >=1（如 460）时，缓存命中过半后未命中节点改用该毫秒值作为单次超时（更快失败但始终保留节点）；

# 其他参数
[debug]     调试日志，默认关闭。
*/
const SUB_STORE_SCHEMA = {
  title: "节点处理器",
  description: "根据接口返回的真实结果重命名节点；查询超时或失败保留原名，不丢节点。",
  scope: ["Surge", "Loon"],
  author: "@Key @奶茶姐 @小一 @可莉, ColinYYCC",
  updateTime: "2026-12-31 16:00:00",
  version: "1.4.0",
  params: {
    flag: { datatype: "boolean", description: "增加落地旗帜；与入口参数组合时也影响部分入口/游戏图标", defaultValue: false },
    inflag: { datatype: "boolean", description: "增加入口国家或地区的旗帜标识", defaultValue: false },
    xy: { datatype: "boolean", description: "默认仅查入口并保留原名拼接；开启 yisp/yw/flag 仍查落地但 xy 拼接保留逻辑仍生效", defaultValue: false },
    iisp: { datatype: "boolean", description: "增加入口运营商或者直连标识", defaultValue: false },
    city: { datatype: "boolean", description: "增加入口城市文字标识", defaultValue: false },
    sheng: { datatype: "boolean", description: "增加入口省份文字标识", defaultValue: false },
    yuan: { datatype: "boolean", description: "为境外入口添加真实的入口属地标识，未配置时统一标记为[境外]", defaultValue: false },
    yisp: { datatype: "boolean", description: "显示落地详细运营商名称", defaultValue: false },
    yw: { datatype: "boolean", description: "落地归属地使用英文国家码标识", defaultValue: false },
    game: { datatype: "boolean", description: "增加游戏节点标识", defaultValue: false },
    bl: { datatype: "boolean", description: "保留倍率标识（0 和 1 除外）", defaultValue: false },
    snone: { datatype: "boolean", description: "清理某地区内只有一个节点的序号", defaultValue: false },
    offtz: { datatype: "boolean", description: "关闭脚本全部通知", defaultValue: false },
    dnsjx: { datatype: "boolean", description: "将节点域名解析为 IP 写回 server，失败保留原 server", defaultValue: false },
    debug: { datatype: "boolean", description: "调试日志，普通用户不建议使用", defaultValue: false },
    fgf: { datatype: "string", description: "入口和落地之间的分隔符，默认空格", defaultValue: " " },
    sn: { datatype: "string", description: "国家与序号之间的分隔符，默认空格", defaultValue: " " },
    name: { datatype: "string", description: "为节点添加机场名称前缀", defaultValue: "" },
    timeout: { datatype: "number", description: "单次接口请求超时（毫秒），默认 5000，传多少用多少，失败不重试不丢节点", defaultValue: 5000 },
    cd: { datatype: "number", description: "缓存命中过半时未命中节点查询超时：默认 0 沿用 timeout；>=1 时按该毫秒值快速查询", defaultValue: 0 },
    bs: { datatype: "number", description: "并发数，默认 10，范围 1～100，非法值回退 10", defaultValue: 10 },
    h: { datatype: "number", description: "节点缓存有效期（小时，正数），与 min 同传优先 min，不传沿用官方设置", defaultValue: "" },
    min: { datatype: "number", description: "节点缓存有效期（分钟，正数），与 h 同传优先 min，不传沿用官方设置", defaultValue: "" },
  },
};

// ===== 实现部分（由 analysis/build-candidate.mjs 从 optimized-src 生成；请改分片后重新生成） =====

// ===== md5.js =====
// 内嵌 MD5 压缩实现（与原脚本同一份，仅作为缓存键哈希使用；长行保持原样）。
var MD5=function(e){var t=M(V(Y(X(e),8*e.length)));return t.toLowerCase()};function M(e){for(var t,n="0123456789ABCDEF",s="",o=0;o<e.length;o++)t=e.charCodeAt(o),s+=n.charAt(t>>>4&15)+n.charAt(15&t);return s}function X(e){for(var t=Array(e.length>>2),n=0;n<t.length;n++)t[n]=0;for(n=0;n<8*e.length;n+=8)t[n>>5]|=(255&e.charCodeAt(n/8))<<n%32;return t}function V(e){for(var t="",n=0;n<32*e.length;n+=8)t+=String.fromCharCode(e[n>>5]>>>n%32&255);return t}function Y(e,t){e[t>>5]|=128<<t%32,e[14+(t+64>>>9<<4)]=t;for(var n=1732584193,s=-271733879,o=-1732584194,r=271733878,i=0;i<e.length;i+=16){var c=n,a=s,u=o,m=r;s=md5_ii(s=md5_ii(s=md5_ii(s=md5_ii(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_ff(s=md5_ff(s=md5_ff(s=md5_ff(s,o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+0],7,-680876936),s,o,e[i+1],12,-389564586),n,s,e[i+2],17,606105819),r,n,e[i+3],22,-1044525330),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+4],7,-176418897),s,o,e[i+5],12,1200080426),n,s,e[i+6],17,-1473231341),r,n,e[i+7],22,-45705983),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+8],7,1770035416),s,o,e[i+9],12,-1958414417),n,s,e[i+10],17,-42063),r,n,e[i+11],22,-1990404162),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+12],7,1804603682),s,o,e[i+13],12,-40341101),n,s,e[i+14],17,-1502002290),r,n,e[i+15],22,1236535329),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+1],5,-165796510),s,o,e[i+6],9,-1069501632),n,s,e[i+11],14,643717713),r,n,e[i+0],20,-373897302),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+5],5,-701558691),s,o,e[i+10],9,38016083),n,s,e[i+15],14,-660478335),r,n,e[i+4],20,-405537848),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+9],5,568446438),s,o,e[i+14],9,-1019803690),n,s,e[i+3],14,-187363961),r,n,e[i+8],20,1163531501),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+13],5,-1444681467),s,o,e[i+2],9,-51403784),n,s,e[i+7],14,1735328473),r,n,e[i+12],20,-1926607734),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+5],4,-378558),s,o,e[i+8],11,-2022574463),n,s,e[i+11],16,1839030562),r,n,e[i+14],23,-35309556),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+1],4,-1530992060),s,o,e[i+4],11,1272893353),n,s,e[i+7],16,-155497632),r,n,e[i+10],23,-1094730640),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+13],4,681279174),s,o,e[i+0],11,-358537222),n,s,e[i+3],16,-722521979),r,n,e[i+6],23,76029189),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+9],4,-640364487),s,o,e[i+12],11,-421815835),n,s,e[i+15],16,530742520),r,n,e[i+2],23,-995338651),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+0],6,-198630844),s,o,e[i+7],10,1126891415),n,s,e[i+14],15,-1416354905),r,n,e[i+5],21,-57434055),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+12],6,1700485571),s,o,e[i+3],10,-1894986606),n,s,e[i+10],15,-1051523),r,n,e[i+1],21,-2054922799),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+8],6,1873313359),s,o,e[i+15],10,-30611744),n,s,e[i+6],15,-1560198380),r,n,e[i+13],21,1309151649),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+4],6,-145523070),s,o,e[i+11],10,-1120210379),n,s,e[i+2],15,718787259),r,n,e[i+9],21,-343485551),n=safe_add(n,c),s=safe_add(s,a),o=safe_add(o,u),r=safe_add(r,m)}return Array(n,s,o,r)}function md5_cmn(e,t,n,s,o,r){return safe_add(bit_rol(safe_add(safe_add(t,e),safe_add(s,r)),o),n)}function md5_ff(e,t,n,s,o,r,i){return md5_cmn(t&n|~t&s,e,t,o,r,i)}function md5_gg(e,t,n,s,o,r,i){return md5_cmn(t&s|n&~s,e,t,o,r,i)}function md5_hh(e,t,n,s,o,r,i){return md5_cmn(t^n^s,e,t,o,r,i)}function md5_ii(e,t,n,s,o,r,i){return md5_cmn(n^(t|~s),e,t,o,r,i)}function safe_add(e,t){var n=(65535&e)+(65535&t);return(e>>16)+(t>>16)+(n>>16)<<16|65535&n}function bit_rol(e,t){return e<<t|e>>>32-t}


// ===== runtime.js =====
// 常量、参数解析与校验、UTF-8 MD5、IP 规范化与每次运行独立的状态。
const $ = $substore;
const args = $arguments || {};
const { isLoon, isSurge } = $substore.env || {};
const TARGET = isLoon ? "Loon" : isSurge ? "Surge" : undefined;

const IPWHO_URL = "https://ipwho.is/";
const SPEEDTEST_URL = "https://api-v3.speedtest.cn/ip?ip=";
const IP_API_LANDING_URL = "http://ip-api.com/json/?lang=zh-CN&fields=status,query,country,countryCode,city,regionName,isp";
const ALI_DNS = ["223.5.5.5", "223.6.6.6"];

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_CONCURRENCY = 10;
const MAX_CONCURRENCY = 100;
const MAX_TIMER_MS = 2147483647;
// 落地失败短期负缓存 10 分钟：防止不可达节点每次刷新都拖满超时；到期自动重试，不受 h/min 影响。
const LANDING_NEG_TTL_MS = 6e5;

const ISP_ICONS = { 电信: "🅳", 联通: "🅻", 移动: "🆈", 广电: "🅶" };
const GAME_PATTERN = /game|游戏/i;
const RATE_PATTERNS = [
  /倍率\s*(\d+(?:\.\d+)?)/,
  /(\d+(?:\.\d+)?)\s*倍/,
  /(?:^|[^A-Za-z0-9])(?:[Xx×])\s*(\d+(?:\.\d+)?)(?![\d.])(?!\s*[GgMmKkTt])/,
  /(\d+(?:\.\d+)?)\s*[Xx×](?![A-Za-z0-9])/,
];

function safeDecodeParam(value) {
  const text = String(value);
  try { return decodeURI(text); } catch { return text; }
}

function toBool(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

// 链接参数里无值写法（如 fgf=）会被官方解析成布尔 true：字符串参数遇 true 视为空字符串。
function toStringParam(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return "";
  return safeDecodeParam(String(value));
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return NaN;
  return Number(value);
}

const paramWarnings = [];
function readBoundedNumber(value, fallback, min, max, label) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = toFiniteNumber(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    paramWarnings.push(`${label} 参数无效，已使用默认值 ${fallback}`);
    return fallback;
  }
  return number;
}

function readDurationMs(value, unitMs, label) {
  if (value === undefined || value === null || value === "") return null;
  const number = toFiniteNumber(value);
  if (!Number.isFinite(number) || number <= 0 || number * unitMs > MAX_TIMER_MS) {
    paramWarnings.push(`${label} 参数无效，已忽略`);
    return null;
  }
  return number * unitMs;
}

function readConcurrency(value) {
  if (value === undefined || value === null || value === "") return DEFAULT_CONCURRENCY;
  const number = toFiniteNumber(value);
  if (!Number.isFinite(number) || number < 1) {
    paramWarnings.push(`bs 参数无效，已使用默认并发 ${DEFAULT_CONCURRENCY}`);
    return DEFAULT_CONCURRENCY;
  }
  const integer = Math.floor(number);
  if (integer > MAX_CONCURRENCY) {
    paramWarnings.push(`bs 超过上限 ${MAX_CONCURRENCY}，已按 ${MAX_CONCURRENCY} 处理`);
    return MAX_CONCURRENCY;
  }
  return integer;
}

const FGF = toStringParam(args.fgf, " ");
const XHFGF = toStringParam(args.sn, " ");
const FIRST_NAME = toStringParam(args.name, "");
const yw = toBool(args.yw), bl = toBool(args.bl), iisp = toBool(args.iisp), xy = toBool(args.xy);
const yisp = toBool(args.yisp), city = toBool(args.city), flag = toBool(args.flag), inflag = toBool(args.inflag);
const game = toBool(args.game), yuan = toBool(args.yuan), sheng = toBool(args.sheng), offtz = toBool(args.offtz);
const numone = toBool(args.snone), dns = toBool(args.dnsjx), debug = toBool(args.debug);

const minRaw = toStringParam(args.min, "");
const hourRaw = toStringParam(args.h, "");
const minMs = readDurationMs(minRaw, 6e4, "min");
const hourMs = readDurationMs(hourRaw, 36e5, "h");
if (minRaw !== "" && hourRaw !== "") paramWarnings.push("h 与 min 同时传入，优先使用 min（若 min 无效则使用 h）");
// 仅在用户显式传入合法 h/min 时指定 TTL；否则传 undefined 让官方 set 使用官方设置。
const customCacheTtlMs = minMs !== null ? minMs : (hourMs !== null ? hourMs : null);

const INITIAL_CD = readBoundedNumber(args.cd, 0, 0, MAX_TIMER_MS, "cd");
const INITIAL_TIMEOUT = readBoundedNumber(args.timeout, DEFAULT_TIMEOUT_MS, 1, MAX_TIMER_MS, "timeout");
const INITIAL_CONCURRENCY = readConcurrency(args.bs);

function hasScriptCache() {
  return typeof scriptResourceCache !== "undefined" && scriptResourceCache !== null;
}

// 每次 operator 调用独立的状态与缓存 Map，避免跨次/并发调用互相污染。
function createRunState() {
  const batchCacheThis = { _persist() {} };
  Object.defineProperty(batchCacheThis, "resourceCache", {
    get() { return hasScriptCache() ? scriptResourceCache.resourceCache : undefined; },
  });
  return {
    cd: INITIAL_CD,
    timeout: INITIAL_TIMEOUT,
    onen: false,
    apiRead: 0,
    apiWrite: 0,
    cacheDirty: false,
    cacheTtlMs: customCacheTtlMs,
    batchCacheThis,
    landingCache: new Map(),
    negLandingMem: new Set(),
    aliCache: new Map(),
    specCache: new Map(),
    entryCache: new Map(),
    landingKeyCache: new WeakMap(),
    md5Memo: new Map(),
  };
}

function utf8ToBinaryString(text) {
  const str = String(text);
  if (typeof TextEncoder !== "undefined") {
    const bytes = new TextEncoder().encode(str);
    let out = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return out;
  }
  let out = "";
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) { code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00); i++; }
    }
    if (code < 0x80) out += String.fromCharCode(code);
    else if (code < 0x800) out += String.fromCharCode(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out += String.fromCharCode(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out += String.fromCharCode(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return out;
}

// 原 MD5 按 charCode & 255 取字节，先转 UTF-8 字节串即可避免非 ASCII 截断碰撞；纯 ASCII 哈希保持不变。
function md5Utf8(text) {
  return MD5(utf8ToBinaryString(text));
}

function memoMD5(state, input) {
  let digest = state.md5Memo.get(input);
  if (digest === undefined) {
    digest = md5Utf8(input);
    state.md5Memo.set(input, digest);
  }
  return digest;
}

function delog(...parts) {
  if (debug) console.log("[节点处理器] :" + parts.join(" "));
}

function withTimeout(promise, ms, label) {
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

function isValidIPv4(value) {
  if (typeof value !== "string") return false;
  const parts = value.split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function parseIPv6Groups(value) {
  if (typeof value !== "string") return null;
  let text = value.trim();
  const bracket = text.match(/^\[(.+)\]$/);
  if (bracket) text = bracket[1];
  if (!text.includes(":")) return null;
  const zoneIdx = text.indexOf("%");
  if (zoneIdx !== -1) {
    if (zoneIdx === text.length - 1) return null;
    text = text.slice(0, zoneIdx);
  }
  text = text.toLowerCase();
  if ((text.match(/::/g) || []).length > 1) return null;
  if (text.includes(".")) {
    const lastColon = text.lastIndexOf(":");
    const tail = lastColon === -1 ? text : text.slice(lastColon + 1);
    if (!isValidIPv4(tail)) return null;
    const o = tail.split(".").map(Number);
    text = (lastColon === -1 ? "" : text.slice(0, lastColon + 1)) + (((o[0] << 8) | o[1]).toString(16)) + ":" + (((o[2] << 8) | o[3]).toString(16));
  }
  const isGroup = (g) => /^[0-9a-f]{1,4}$/.test(g);
  let groups;
  if (text.includes("::")) {
    const [left, right] = text.split("::");
    const leftArr = left ? left.split(":") : [];
    const rightArr = right ? right.split(":") : [];
    if (leftArr.length + rightArr.length > 7) return null;
    groups = [...leftArr, ...new Array(8 - leftArr.length - rightArr.length).fill("0"), ...rightArr];
  } else {
    groups = text.split(":");
    if (groups.length !== 8) return null;
  }
  return groups.every(isGroup) ? groups.map((g) => parseInt(g, 16)) : null;
}

function isValidIPv6(value) {
  return parseIPv6Groups(value) !== null;
}

function canonicalizeIp(value) {
  if (typeof value !== "string") return null;
  if (isValidIPv4(value.trim())) return value.trim();
  const groups = parseIPv6Groups(value);
  return groups ? groups.map((g) => g.toString(16)).join(":") : null;
}

function canonicalIpOrLower(value) {
  const ip = canonicalizeIp(value);
  return ip || (typeof value === "string" ? value.trim().toLowerCase() : "");
}

const VOLATILE_NODE_FIELDS = new Set([
  "name", "id", "subName", "_subName", "_subDisplayName", "_collectionName", "_collectionDisplayName",
  "qc", "keyrk", "keyoutld", "keyinsp", "keyinipapi", "_origIdx",
]);

function stableSerialize(value) {
  if (Array.isArray(value)) return "[" + value.map(stableSerialize).join(",") + "]";
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((key) => !VOLATILE_NODE_FIELDS.has(key) && value[key] !== undefined).sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableSerialize(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function getLandingKey(state, node) {
  let key = state.landingKeyCache.get(node);
  if (key === undefined) {
    const copy = { ...node };
    const canonicalServer = canonicalizeIp(copy.server);
    if (canonicalServer) copy.server = canonicalServer;
    key = md5Utf8("ld3-" + stableSerialize(copy));
    state.landingKeyCache.set(node, key);
  }
  return key;
}


// ===== api.js =====
// 四类接口的缓存读取、批量缓存写入、原生超时请求封装。
function safeGetCacheItem(key) {
  if (!hasScriptCache() || typeof scriptResourceCache.get !== "function") return null;
  try { return scriptResourceCache.get(key); } catch { return null; }
}

function safeGetCacheTime(key) {
  if (!hasScriptCache() || typeof scriptResourceCache.gettime !== "function") return NaN;
  try {
    const value = scriptResourceCache.gettime(key);
    if (value === null || value === undefined) return NaN;
    const num = Number(value);
    return Number.isFinite(num) ? num : NaN;
  } catch { return NaN; }
}

// 运行结束统一调用一次真实 _persist 落盘；任何异常都不影响节点结果返回。
function flushScriptCacheOnce(state) {
  if (!state.cacheDirty) return;
  state.cacheDirty = false;
  if (!hasScriptCache() || typeof scriptResourceCache._persist !== "function") return;
  try { scriptResourceCache._persist(); } catch (error) { delog("缓存统一落盘失败(已忽略): " + (error && error.message)); }
}

async function cachedQuery(state, { cache, cacheKey, timeoutLabel, timeoutMs, request, parse, isCacheable }) {
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const pending = (async () => {
    const cached = safeGetCacheItem(cacheKey);
    if (cached !== null && cached !== undefined && isCacheable(cached)) {
      state.apiRead++;
      return cached;
    }
    const ms = state.onen && state.cd >= 1 ? state.cd : timeoutMs;
    const options = request();
    options.timeout = ms; // 同时交给底层原生超时，让超时请求真正断开，不堆积后台连接
    const response = await withTimeout($.http.get(options), ms + 200, timeoutLabel);
    if (response && typeof response.statusCode === "number" && response.statusCode >= 400) {
      throw new Error(timeoutLabel + "-HTTP-" + response.statusCode);
    }
    const data = parse(JSON.parse(response.body));
    if (isCacheable(data) && hasScriptCache() && typeof scriptResourceCache.set === "function") {
      try {
        // 借用官方 set 写入真实 resourceCache（官方 {time, data} 格式与正确 TTL），跳过每次 set 的整表落盘。
        scriptResourceCache.set.call(
          state.batchCacheThis,
          cacheKey,
          data,
          state.cacheTtlMs === null ? undefined : state.cacheTtlMs
        );
        state.cacheDirty = true;
        state.apiWrite++;
      } catch (error) {
        delog("写入缓存内存失败(不影响命名): " + (error && error.message));
      }
    }
    return data;
  })();
  cache.set(cacheKey, pending);
  pending.catch(() => {}); // 防止共享 Promise 产生未处理拒绝，原 pending 仍原样返回给调用方
  return pending;
}

function isUsableLandingData(data) {
  return Boolean(
    data && typeof data === "object" &&
    typeof data.country === "string" && data.country.trim() !== "" &&
    typeof data.countryCode === "string" && /^[A-Za-z]{2}$/.test(data.countryCode) &&
    typeof data.query === "string" && data.query.trim() !== ""
  );
}

function markLandingFailure(state, cacheKey) {
  state.negLandingMem.add(cacheKey);
  const negKey = "ng3-" + cacheKey;
  if (!hasScriptCache() || typeof scriptResourceCache.set !== "function") return;
  try {
    scriptResourceCache.set.call(state.batchCacheThis, negKey, 1, LANDING_NEG_TTL_MS);
    state.cacheDirty = true;
  } catch (error) { delog("写入负缓存失败(已忽略): " + (error && error.message)); }
}

async function queryLanding(state, node) {
  const landingKey = getLandingKey(state, node);
  const negKey = "ng3-" + landingKey;
  if (state.negLandingMem.has(landingKey) || safeGetCacheItem(negKey)) {
    throw new Error("landing-failed-cached");
  }
  return cachedQuery(state, {
    cache: state.landingCache,
    cacheKey: landingKey,
    timeoutLabel: "timeout-OUTIA",
    timeoutMs: state.timeout,
    isCacheable: isUsableLandingData,
    request() {
      const policy = ProxyUtils.produce([node], TARGET);
      if (typeof policy !== "string" || policy.trim() === "") throw new Error("produce-empty");
      return { url: IP_API_LANDING_URL, node: policy, "policy-descriptor": policy };
    },
    parse(raw) {
      if (!raw || raw.status !== "success") throw new Error((raw && raw.message) || "ip-api fail");
      const cc = typeof raw.countryCode === "string" ? raw.countryCode.toUpperCase() : "";
      if (typeof raw.country !== "string" || raw.country.trim() === "") throw new Error("落地结果缺少 country");
      if (!/^[A-Z]{2}$/.test(cc)) throw new Error("落地结果缺少有效 countryCode");
      if (typeof raw.query !== "string" || raw.query.trim() === "") throw new Error("落地结果缺少 ip");
      return {
        country: normalizeCountryName(raw.country, cc),
        countryCode: cc,
        city: typeof raw.city === "string" ? raw.city : "",
        query: raw.query.trim(),
        isp: typeof raw.isp === "string" ? raw.isp : "",
        regionName: typeof raw.regionName === "string" ? raw.regionName : "",
      };
    },
  }).catch((error) => {
    markLandingFailure(state, landingKey);
    throw error;
  });
}

async function resolveHost(state, host) {
  const literal = canonicalizeIp(host);
  if (literal) return literal;
  try {
    return await cachedQuery(state, {
      cache: state.aliCache,
      cacheKey: memoMD5(state, "al-" + host),
      timeoutLabel: "timeout-AliD",
      timeoutMs: state.timeout,
      isCacheable: (value) => isValidIPv4(value),
      request() {
        const dnsServer = ALI_DNS[Math.random() < 0.5 ? 0 : 1];
        return { url: `https://${dnsServer}/resolve?name=${encodeURIComponent(host)}&type=A&short=1` };
      },
      parse(resdata) {
        return Array.isArray(resdata) && typeof resdata[0] === "string" && isValidIPv4(resdata[0]) ? resdata[0] : "keyn";
      },
    });
  } catch (error) {
    // DNS 失败只回退使用原域名，绝不中断该节点后续落地命名
    delog(host + " DNS解析未成功，回退原地址: " + (error && error.message));
    return host;
  }
}

async function querySpec(state, ip) {
  return cachedQuery(state, {
    cache: state.specCache,
    cacheKey: memoMD5(state, "sc-" + ip),
    timeoutLabel: "timeout-SPEC",
    timeoutMs: state.timeout,
    isCacheable: (data) => Boolean(data && typeof data === "object" && typeof data.countryCode === "string"),
    request() { return { url: SPEEDTEST_URL + encodeURIComponent(ip) }; },
    parse(resdata) {
      if (!resdata || !resdata.data || typeof resdata.data !== "object") throw new Error((resdata && resdata.message) || "SPEC 返回缺少 data");
      const d = resdata.data;
      const cc = typeof d.countryCode === "string" && /^[A-Za-z]{2}$/.test(d.countryCode) ? d.countryCode.toUpperCase() : "";
      return {
        country: typeof d.country === "string" ? d.country : "",
        regionName: typeof d.province === "string" ? d.province : "",
        city: typeof d.city === "string" ? d.city : "",
        isp: typeof d.isp === "string" ? d.isp : "",
        ip: typeof d.ip === "string" ? d.ip : ip,
        countryCode: cc,
      };
    },
  });
}

async function queryEntry(state, ipOrHost) {
  return cachedQuery(state, {
    cache: state.entryCache,
    cacheKey: memoMD5(state, "ia-" + ipOrHost),
    timeoutLabel: "timeout-INIA",
    timeoutMs: state.timeout,
    isCacheable: (data) => Boolean(
      data && typeof data === "object" &&
      typeof data.country === "string" && data.country.trim() !== "" &&
      typeof data.countryCode === "string" && /^[A-Za-z]{2}$/.test(data.countryCode) &&
      typeof data.query === "string" && data.query.trim() !== ""
    ),
    request() { return { url: IPWHO_URL + encodeURIComponent(ipOrHost) + "?lang=zh-CN" }; },
    parse(raw) {
      if (!raw || !raw.success) throw new Error((raw && raw.message) || "ipwho.is error");
      if (typeof raw.country !== "string" || raw.country.trim() === "") throw new Error("入口结果缺少 country");
      const cc = typeof raw.country_code === "string" ? raw.country_code.toUpperCase() : "";
      if (!/^[A-Z]{2}$/.test(cc)) throw new Error("入口结果缺少有效 country_code");
      if (typeof raw.ip !== "string" || raw.ip.trim() === "") throw new Error("入口结果缺少 ip");
      return {
        country: normalizeCountryName(raw.country, cc),
        city: typeof raw.city === "string" ? raw.city : "",
        query: raw.ip,
        regionName: typeof raw.region === "string" ? raw.region : "",
        countryCode: cc,
        isp: (raw.connection && typeof raw.connection.isp === "string") ? raw.connection.isp : "",
      };
    },
  });
}


// ===== naming.js =====
// 国旗、国家名规范化、时间格式化、去重与编号等纯函数。
function getflag(countryCode) {
  if (typeof countryCode !== "string" || !/^[A-Za-z]{2}$/.test(countryCode)) return "";
  const codePoints = countryCode.toUpperCase().split("").map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints).replace(/🇹🇼/g, "🇨🇳");
}

const T2S_COUNTRY_MAP = {
  中華民國: "台湾", 台灣: "台湾", 澳大利亞: "澳大利亚", 俄羅斯: "俄罗斯", 美國: "美国", 德國: "德国",
  英國: "英国", 法國: "法国", 韓國: "韩国", 泰國: "泰国", 馬來西亞: "马来西亚", 印度尼西亞: "印度尼西亚",
  菲律賓: "菲律宾", 荷蘭: "荷兰", 盧森堡: "卢森堡", 奧地利: "奥地利", 比利時: "比利时", 芬蘭: "芬兰",
  波蘭: "波兰", 烏克蘭: "乌克兰", 愛爾蘭: "爱尔兰", 阿聯酋: "阿联酋",
};

function normalizeCountryName(country, countryCode) {
  const code = typeof countryCode === "string" ? countryCode.toUpperCase() : "";
  if (code === "TW") return "台湾";
  const text = String(country || "").trim();
  return T2S_COUNTRY_MAP[text] || text;
}

function zhTime(ms) {
  const value = Math.max(0, Number(ms));
  if (value < 1e3) return `${Math.round(value)}毫秒`;
  if (value < 6e4) return `${Math.round(value / 1e3)}秒`;
  if (value < 36e5) return `${Math.round(value / 6e4)}分钟`;
  return `${Math.round(value / 36e5)}小时`;
}

function formatRemaining(ms) {
  return ms < 0 ? `已过期${zhTime(-ms)}` : `${zhTime(ms)}后过期`;
}

// 只对有 qc（成功查到落地并生成去重键）的节点去重；保留原名的回退节点一律保留，绝不因无 qc 被删。
function dedupNodes(nodes) {
  const seen = new Set();
  const kept = [];
  for (const node of nodes) {
    if (typeof node.qc === "string" && node.qc !== "") {
      if (seen.has(node.qc)) continue;
      seen.add(node.qc);
    }
    kept.push(node);
  }
  return kept;
}

function removeqc(nodes) {
  return nodes.map((node) => {
    const copy = { ...node };
    delete copy.qc;
    return copy;
  });
}

// 与输入下标一一对应返回新名称数组，不重排节点顺序，不修改入参。
function buildNumberedNames(nodes, stripSingle = false) {
  const groups = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const name = nodes[i].name;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i);
  }
  const names = new Array(nodes.length);
  for (const indices of groups.values()) {
    if (stripSingle && indices.length === 1) {
      names[indices[0]] = nodes[indices[0]].name;
    } else {
      for (let k = 0; k < indices.length; k++) {
        const nodeIdx = indices[k];
        names[nodeIdx] = `${nodes[nodeIdx].name}${XHFGF}${String(k + 1).padStart(2, "0")}`;
      }
    }
  }
  return names;
}

function jxh(nodes, stripSingle = false) {
  const names = buildNumberedNames(nodes, stripSingle);
  return nodes.map((node, i) => ({ ...node, name: names[i] }));
}


// ===== node-processor.js =====
// 处理单个节点：各查询环节独立容错，任何接口失败都只影响名称细化，绝不抛出丢弃节点。
async function processNode(pk, context) {
  const { doLanding, recordLanding, state } = context;
  const originalName = pk && typeof pk.name === "string" ? pk.name : "";
  delete pk.qc;

  try {
    let outips = "", outu = "", luodi = "", yuanisp = "", landingOk = false;
    if (doLanding) {
      try {
        const outip = await queryLanding(state, pk);
        outips = canonicalIpOrLower(outip.query);
        outu = outip.countryCode;
        yuanisp = yisp && outip.isp ? FGF + outip.isp : "";
        luodi = outip.countryCode === "CN" ? (outip.city || outip.country) : (yw ? outip.countryCode : outip.country);
        if (debug) pk.keyoutld = outip;
        landingOk = true;
      } catch (error) {
        delog(originalName + " 落地未成功: " + (error && error.message));
      }
    }

    // 非 xy 模式且未查到落地：保留原名、不写 qc（不参与去重，绝不丢节点）。
    if (doLanding && !landingOk && !xy) {
      pk.name = originalName;
      return false;
    }

    const inServer = await resolveHost(state, pk.server);
    const inServerKey = canonicalIpOrLower(inServer);
    let inQcip = inServerKey;
    let Oisp = "", Oispflag = "", Osh = "", Oct = "", zhi = "", iflag = "";
    let isCN = false;

    const applySpecCnIsp = (ispValue) => {
      if (!iisp) return;
      const ispText = typeof ispValue === "string" ? ispValue : "";
      const cleanIsp = ispText.replace(/中国/g, "");
      if (flag) {
        Oispflag = Object.prototype.hasOwnProperty.call(ISP_ICONS, cleanIsp) ? ISP_ICONS[cleanIsp] : "🅲";
      } else {
        Oisp = /电信|联通|移动|广电/.test(ispText) ? cleanIsp : "企业";
      }
    };

    const applyIpWhoEntry = (inip) => {
      const inCountry = inip.country || "";
      let inCity = inip.city || "";
      const inRegion = inip.regionName || "";
      const inQuery = inip.query || "";
      const inCode = inip.countryCode || "";
      if (inflag && inCode) iflag = getflag(inCode);
      if (inQuery) inQcip = canonicalIpOrLower(inQuery);
      const cnEntry = inCode === "CN" || (!inCode && inCountry === "中国");
      if (cnEntry) {
        if (/[a-zA-Z]/.test(inCity)) inCity = inRegion;
        if (inCity === inRegion) inCity = "";
        if (sheng && city) { Osh = inRegion; Oct = inCity; }
        else if (sheng) Osh = inRegion;
        else if (city) Oct = inCity || inRegion;
        if (iisp && inip.isp) {
          const ispText = inip.isp;
          const cleanIsp = ispText.replace(/中国/g, "");
          if (flag) {
            if (!Oispflag || Oispflag === "🅲") {
              const icon = Object.prototype.hasOwnProperty.call(ISP_ICONS, cleanIsp) ? ISP_ICONS[cleanIsp] : "";
              Oispflag = icon || Oispflag || "🅲";
            }
          } else if (!Oisp || Oisp === "企业") {
            Oisp = /电信|联通|移动|广电/.test(ispText) ? cleanIsp : "企业";
          }
        }
      } else if (inQuery && canonicalIpOrLower(inQuery) === outips && doLanding) {
        if (flag) Oispflag = "🆉";
        if (sheng || city || iisp) zhi = "直连";
      } else if (yuan) {
        if (flag) Oispflag = "🅲";
        if (sheng || city || iisp) zhi = inCountry;
      } else {
        if (flag) Oispflag = "🆇";
        if (sheng || city || iisp) zhi = "境外";
      }
    };

    const btip = doLanding ? outips !== inServerKey : true;
    const isDirect = doLanding && !btip && !xy;

    if (isDirect) {
      // 入口 IP 与落地 IP 相同即直连，无需再查 SPEC/INIA
      if (flag) Oispflag = "🆉";
      if (sheng || city || iisp) zhi = "直连";
      if (inflag) iflag = getflag(outu);
    } else if (xy || iisp || city || sheng || inflag || yuan) {
      if (isValidIPv4(inServer)) {
        let spec = null;
        try { spec = await querySpec(state, inServer); } catch (error) { delog("SPEC未成功: " + (error && error.message)); }
        isCN = Boolean(spec && spec.countryCode === "CN");
        if (spec) {
          if (inflag && spec.countryCode) iflag = getflag(spec.countryCode);
          if (isCN) {
            applySpecCnIsp(spec.isp);
            let inCity = spec.city || "";
            if (spec.regionName === inCity) inCity = "";
            if (sheng && city) { Osh = spec.regionName || ""; Oct = inCity; }
            else if (sheng) Osh = spec.regionName || "";
            else if (city) Oct = inCity || spec.regionName || "";
          }
        }
        if (!isCN) {
          try { applyIpWhoEntry(await queryEntry(state, inServer)); } catch (error) { delog("INIA未成功: " + (error && error.message)); }
        }
      } else {
        // IPv6 或域名（DNS 未解出 IPv4）直接走 ipwho.is 查入口归属
        try { applyIpWhoEntry(await queryEntry(state, inServer)); } catch (error) { delog("入口查询未成功: " + (error && error.message)); }
      }
    }

    const adflag = flag && doLanding ? getflag(outu) : "";
    const OGame = game && GAME_PATTERN.test(originalName) ? (flag ? "🎮" : FGF + "Game") : "";
    let nxx = "";
    if (bl) {
      let rate = null;
      for (const pattern of RATE_PATTERNS) {
        const match = originalName.match(pattern);
        if (match) { rate = Number(match[1]); break; }
      }
      if (rate !== null && Number.isFinite(rate) && rate > 0 && rate !== 1) nxx = XHFGF + rate + "X";
    }

    const entryEnabled = Boolean(iisp || city || sheng || xy || inflag);
    if (!entryEnabled) Oispflag = "";
    const joinSeparator = entryEnabled ? FGF : "";
    const entryName = [FIRST_NAME, Oispflag, Osh, Oct, Oisp, zhi].filter((part) => typeof part === "string" && part !== "").join("");
    const landingName = [adflag, luodi, OGame, nxx, yuanisp].filter((part) => typeof part === "string" && part !== "").join("");
    let overName = entryName && landingName ? entryName + joinSeparator + landingName : entryName + landingName;
    if (xy) overName = overName ? overName + FGF + originalName : originalName;
    if (!overName) throw new Error("命名结果为空");

    if (dns && (isValidIPv4(inServer) || isValidIPv6(inServer))) pk.server = inServer;
    pk.name = inflag && iflag ? iflag + overName : overName;
    if (landingOk) {
      pk.qc = JSON.stringify([inQcip || inServerKey, outips]);
      recordLanding(outips);
    }
    return true;
  } catch (error) {
    delog(originalName + " 处理异常已保留原名: " + (error && error.message));
    pk.name = originalName;
    delete pk.qc;
    return false;
  }
}


// ===== operator.js =====
// 主流程：安全通知与存储隔离 → 缓存预扫描 → 滚动并发 → 去重/编号 → 单次落盘缓存。
function safeNotify(...parts) {
  try { if (typeof $.notify === "function") $.notify(...parts); } catch {}
}

function safeErrorLog(message) {
  try { if (typeof $.error === "function") $.error(message); } catch {}
}

function getCacheRemainingMs(key) {
  const t = safeGetCacheTime(key);
  return Number.isFinite(t) ? t - Date.now() : NaN;
}

async function operator(e = [], targetPlatform, env) {
  const state = createRunState();
  let tzname = "", subcoll = "";
  const sourceObj = env && typeof env === "object" ? env.source : null;
  const firstSubName = e && e[0] ? e[0].subName : undefined;
  if (sourceObj && typeof sourceObj === "object" && typeof firstSubName === "string" &&
      Object.prototype.hasOwnProperty.call(sourceObj, firstSubName) &&
      sourceObj[firstSubName] && typeof sourceObj[firstSubName].name === "string") {
    tzname = sourceObj[firstSubName].name;
    subcoll = "单个订阅 ";
  } else if (sourceObj && sourceObj._collection && typeof sourceObj._collection.name === "string") {
    tzname = sourceObj._collection.name;
    subcoll = "组合订阅 ";
  }

  const startTime = Date.now();
  const support = isLoon || isSurge;

  function klog(...parts) {
    try { console.log("[节点处理器] " + subcoll + tzname + " : " + parts.join(" ")); } catch {}
  }
  for (const warning of paramWarnings) klog("参数警告: " + warning);

  if (!Array.isArray(e) || e.length < 1) {
    if (!offtz) safeNotify(subcoll + tzname, "订阅无节点", "");
    return Array.isArray(e) ? e : [];
  }
  if (!support) {
    if (!offtz) safeNotify("No Loon or Surge");
    safeErrorLog("No Loon or Surge");
    return e;
  }

  try {
    const bs = INITIAL_CONCURRENCY;
    const ein = e.length;
    const doLanding = !xy || yisp || yw || flag;

    klog(`开始处理节点: ${ein} 个`);
    klog(`批处理节点数: ${bs} 个`);
    klog(`设定api超时: ${zhTime(state.timeout)}`);
    klog(`有缓api超时: ${zhTime(state.cd)}`);

    let expiryNotice = "", expirySummary = "";
    let cachedCount = 0;
    const cachedRemainingList = [];
    for (const pk of e) {
      try {
        const id = getLandingKey(state, pk);
        const cachedLanding = safeGetCacheItem(id);
        if (cachedLanding && isUsableLandingData(cachedLanding)) {
          cachedCount++;
          const remain = getCacheRemainingMs(id);
          if (Number.isFinite(remain)) cachedRemainingList.push(remain);
        }
      } catch (error) { delog(error && error.message); }
    }
    if (cachedCount > ein / 2) {
      state.onen = true;
      klog(`检查缓存数量: ${cachedCount}/${ein} 个（命中过半）`);
    }
    if (cachedRemainingList.length > 0) {
      const earliest = Math.min(...cachedRemainingList);
      expirySummary = `缓存最早${formatRemaining(earliest)}`;
      expiryNotice = `, ${expirySummary} `;
    }

    if (!state.onen && !offtz) {
      safeNotify(subcoll + tzname, `开始处理节点: ${ein} 个 并发: ${bs} 个`, "请等待处理完毕后再次点击预览");
    }

    const originalNodes = e.slice();
    const namedNodesSet = new Set();
    let nextIndex = 0, doneCount = 0, namedCount = 0;
    const progressLogTargets = new Set([0.25, 0.5, 0.75].map((r) => Math.ceil(ein * r)).filter((n) => n > 0 && n < ein));
    const progressNotifyTarget = ein >= 10 ? Math.ceil(ein / 2) : -1;
    let landingIpCount = 0, firstLandingIp, allLandingSame = true;
    const recordLanding = (ip) => {
      if (landingIpCount === 0) firstLandingIp = ip;
      else if (ip !== firstLandingIp) allLandingSame = false;
      landingIpCount++;
    };

    const worker = async () => {
      while (nextIndex < originalNodes.length) {
        const pk = originalNodes[nextIndex++];
        const ok = await processNode(pk, { doLanding, recordLanding, state });
        if (ok) { namedCount++; namedNodesSet.add(pk); }
        doneCount++;
        if (progressLogTargets.has(doneCount) || debug) klog(`处理进度${doneCount}/${ein}`);
        if (!state.onen && !offtz && doneCount === progressNotifyTarget) {
          safeNotify(subcoll + tzname, `处理进度${doneCount}/${ein}`, "耐心等待, 请勿重复点击预览...");
        }
      }
    };
    const workerCount = Math.min(bs, originalNodes.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    e = xy ? originalNodes : dedupNodes(originalNodes);
    const eout = e.length;

    if (eout > 3 && isSurge && doLanding && landingIpCount === ein && allLandingSame) {
      klog("未使用带指定节点功能的 SubStore, 或所有节点落地IP相同");
      if (!offtz) {
        safeNotify(
          "节点处理器：点击以安装对应版本",
          "未使用带指定节点功能的 SubStore，或所有节点落地IP相同",
          "",
          { url: "https://raw.githubusercontent.com/sub-store-org/Sub-Store/master/config/Surge-ability.sgmodule" }
        );
      }
      return jxh(removeqc(e), numone);
    }

    // 只对成功命名的节点编号；保留原名的回退节点名称逐字不变，整体节点顺序保持原样
    const namedList = e.filter((node) => namedNodesSet.has(node));
    const numberedNames = buildNumberedNames(namedList, numone);
    const nameByNode = new Map();
    const usedNames = new Set(numberedNames);
    for (let i = 0; i < namedList.length; i++) nameByNode.set(namedList[i], numberedNames[i]);
    e = e.map((node) => {
      const copy = { ...node };
      delete copy.qc;
      if (namedNodesSet.has(node)) {
        copy.name = nameByNode.get(node);
      } else {
        // 回退节点不冲突时逐字保留原名；若原名与已有输出撞名，仅对撞名项加序号保证 Loon 内名称唯一
        let candidate = node.name;
        let suffixNum = 1;
        while (usedNames.has(candidate)) {
          candidate = node.name + XHFGF + String(suffixNum++).padStart(2, "0");
        }
        copy.name = candidate;
        usedNames.add(candidate);
      }
      return copy;
    });

    const timeDiff = Date.now() - startTime;
    const keptCount = ein - namedCount;

    if (state.apiRead > 0) klog(`读取api缓存: ${state.apiRead} 个`);
    if (state.apiWrite > 0) klog(`写入api缓存: ${state.apiWrite} 个`);
    klog(`命名成功: ${namedCount} 个, 保留原名: ${keptCount} 个, 输出: ${eout} 个`);
    klog("缓存命中状态: " + (state.onen ? "过半" : "未过半") + (expirySummary ? "，" + expirySummary : ""));
    klog(`此方法总用时: ${zhTime(timeDiff)}\n----节点处理器----\n`);

    const parts = [];
    if (state.apiWrite > 0) parts.push(`写入缓存:${state.apiWrite}, `);
    if (state.apiRead > 0) parts.push(`读取缓存:${state.apiRead}, `);
    if (expiryNotice) parts.push(expiryNotice);
    parts.push(`命名${namedCount}个`);
    if (keptCount > 0) parts.push(`、保留原名${keptCount}个`);
    if (eout !== ein) parts.push(`、去重后剩${eout}个`);
    parts.push(`，用时:${zhTime(timeDiff)}`);
    if (!offtz) safeNotify(`${subcoll}${tzname} 共${ein}个节点`, "", parts.join(""));
    return e;
  } finally {
    // 无论成功、异常还是提前返回，统一最多一次真实落盘；落盘异常绝不向上抛。
    flushScriptCacheOnce(state);
  }
}
