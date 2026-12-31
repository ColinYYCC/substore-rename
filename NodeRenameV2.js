/*
V2 节点处理器（Loon 2.46.2 实测）：按真实落地归属地重命名，默认如 "美国 01"（大陆用城市名，台湾统一 "台湾"）。
支持 Surge / Loon。用法：Sub-Store 脚本操作添加，参数拼在链接 # 后（如 #bs=12&timeout=5000&flag）或用内联参数。

删节点规则（非 xy 模式）：查不到落地的节点会被剔除，内置三重防误删：
1. 默认 timeout=5000ms：经节点落地常需 2～4.5 秒，设 2000 易误删慢节点。
2. 遇 429/限流自动改用 Cloudflare trace 经同一节点补查，补回结果写入主缓存。
3. 节点数 >=10 且落地成功率 <15% 判定接口整体故障，本轮不按查不到剔除（未查到的保留原名，成功节点仍去重）。
落地失败另记 10 分钟负缓存（ng3- 前缀，不受 h/min 影响）。入口查询（DNS/SPEC/ipwho.is）失败只影响前缀，绝不删节点。

数据源：落地经节点访问 ip-api.com（备用 CF trace）；入口本机直连查 speedtest.cn（国内 IPv4）和 ipwho.is；DNS 用 223.5.5.5/223.6.6.6。
缓存：复用官方 scriptResourceCache 格式，运行中只写内存、结束统一落盘一次；不传 h/min 沿用官方 TTL；从不清共享缓存。
链接注意：布尔写 flag 或 flag=true（"false" 为关）；fgf= 会被解析为 true，脚本已按空字符串处理；值含 =、&、# 需 URL 编码。
通知：缓存未过半发开始/结束通知（>=10 节点加发 50% 进度），过半只发结束；offtz 全关。
符号：🅳电信 🅻联通 🆈移动 🅶广电 🅲公司 🆉直连 🆇境外 🎮游戏
作者：@Key @奶茶姐 @小一 @可莉🅥 / V2: ColinYYCC    日期：2026-12-31
----------------
参数说明：
[bs=]       并发数，默认 10，范围 1～100（小数取整），非法回退 10。
[timeout=]  单次请求超时（毫秒），默认 5000；非 xy 下设太短会把慢节点当查不到剔除。
[cd=]       缓存命中过半后未命中节点的超时（毫秒）：默认 0 沿用 timeout；>=1 改用该值（太小同样会超时剔除，并非保留）。
[h=]/[min=] 缓存有效期（小时/分钟，正数），同传优先 min；不传沿用官方设置。
[xy]        保留模式：不剔除、不去重，名字末尾拼原名；开 yisp/yw/flag 仍查落地并把落地信息拼在原名前。
[flag]      加落地旗帜；开启后运营商/游戏/直连等标识优先用图标。
[inflag]    名字最前加入口旗帜（直连取落地旗帜）。
[iisp]      入口运营商或直连/境外文字。
[city]      入口城市文字（大陆入口）。
[sheng]     入口省份文字（大陆入口）。
[yuan]      境外入口显示国家名（需配合 iisp/city/sheng 才拼入；不开统一标"境外"）。
[yisp]      落地名后显示落地运营商。
[yw]        落地用两位英文国家码（大陆仍优先城市名）。
[game]      原名含 game/游戏 时加游戏标识（有 flag 用 🎮，否则 "Game"）。
[bl]        保留原名倍率（如 2X；0、1 倍不显示）。
[snone]     完全相同的名字只有 1 个时不加序号。
[fgf=]      入口与落地间分隔符，默认空格；fgf= 表示空字符串。
[sn=]       名字与序号/倍率间分隔符，默认空格。
[name=]     前缀（在入口图标前、inflag 旗帜后）。
[dnsjx]     把域名解析出的合法 IP 写回 server（失败不改）。
[offtz]     关闭全部通知。
[debug]     输出调试日志，默认关。
*/

// ===== 实现部分（由 analysis/build-candidate.mjs 从 optimized-src 生成；请改分片后重新生成） =====

// ===== md5.js =====
// 内嵌 MD5 压缩实现（与原脚本同一份，仅作为缓存键哈希使用；长行保持原样）。
var MD5=function(e){var t=M(V(Y(X(e),8*e.length)));return t.toLowerCase()};function M(e){for(var t,n="0123456789ABCDEF",s="",o=0;o<e.length;o++)t=e.charCodeAt(o),s+=n.charAt(t>>>4&15)+n.charAt(15&t);return s}function X(e){for(var t=Array(e.length>>2),n=0;n<t.length;n++)t[n]=0;for(n=0;n<8*e.length;n+=8)t[n>>5]|=(255&e.charCodeAt(n/8))<<n%32;return t}function V(e){for(var t="",n=0;n<32*e.length;n+=8)t+=String.fromCharCode(e[n>>5]>>>n%32&255);return t}function Y(e,t){e[t>>5]|=128<<t%32,e[14+(t+64>>>9<<4)]=t;for(var n=1732584193,s=-271733879,o=-1732584194,r=271733878,i=0;i<e.length;i+=16){var c=n,a=s,u=o,m=r;s=md5_ii(s=md5_ii(s=md5_ii(s=md5_ii(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_ff(s=md5_ff(s=md5_ff(s=md5_ff(s,o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+0],7,-680876936),s,o,e[i+1],12,-389564586),n,s,e[i+2],17,606105819),r,n,e[i+3],22,-1044525330),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+4],7,-176418897),s,o,e[i+5],12,1200080426),n,s,e[i+6],17,-1473231341),r,n,e[i+7],22,-45705983),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+8],7,1770035416),s,o,e[i+9],12,-1958414417),n,s,e[i+10],17,-42063),r,n,e[i+11],22,-1990404162),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+12],7,1804603682),s,o,e[i+13],12,-40341101),n,s,e[i+14],17,-1502002290),r,n,e[i+15],22,1236535329),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+1],5,-165796510),s,o,e[i+6],9,-1069501632),n,s,e[i+11],14,643717713),r,n,e[i+0],20,-373897302),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+5],5,-701558691),s,o,e[i+10],9,38016083),n,s,e[i+15],14,-660478335),r,n,e[i+4],20,-405537848),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+9],5,568446438),s,o,e[i+14],9,-1019803690),n,s,e[i+3],14,-187363961),r,n,e[i+8],20,1163531501),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+13],5,-1444681467),s,o,e[i+2],9,-51403784),n,s,e[i+7],14,1735328473),r,n,e[i+12],20,-1926607734),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+5],4,-378558),s,o,e[i+8],11,-2022574463),n,s,e[i+11],16,1839030562),r,n,e[i+14],23,-35309556),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+1],4,-1530992060),s,o,e[i+4],11,1272893353),n,s,e[i+7],16,-155497632),r,n,e[i+10],23,-1094730640),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+13],4,681279174),s,o,e[i+0],11,-358537222),n,s,e[i+3],16,-722521979),r,n,e[i+6],23,76029189),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+9],4,-640364487),s,o,e[i+12],11,-421815835),n,s,e[i+15],16,530742520),r,n,e[i+2],23,-995338651),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+0],6,-198630844),s,o,e[i+7],10,1126891415),n,s,e[i+14],15,-1416354905),r,n,e[i+5],21,-57434055),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+12],6,1700485571),s,o,e[i+3],10,-1894986606),n,s,e[i+10],15,-1051523),r,n,e[i+1],21,-2054922799),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+8],6,1873313359),s,o,e[i+15],10,-30611744),n,s,e[i+6],15,-1560198380),r,n,e[i+13],21,1309151649),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+4],6,-145523070),s,o,e[i+11],10,-1120210379),n,s,e[i+2],15,718787259),r,n,e[i+9],21,-343485551),n=safe_add(n,c),s=safe_add(s,a),o=safe_add(o,u),r=safe_add(r,m)}return Array(n,s,o,r)}function md5_cmn(e,t,n,s,o,r){return safe_add(bit_rol(safe_add(safe_add(t,e),safe_add(s,r)),o),n)}function md5_ff(e,t,n,s,o,r,i){return md5_cmn(t&n|~t&s,e,t,o,r,i)}function md5_gg(e,t,n,s,o,r,i){return md5_cmn(t&s|n&~s,e,t,o,r,i)}function md5_hh(e,t,n,s,o,r,i){return md5_cmn(t^n^s,e,t,o,r,i)}function md5_ii(e,t,n,s,o,r,i){return md5_cmn(n^(t|~s),e,t,o,r,i)}function safe_add(e,t){var n=(65535&e)+(65535&t);return(e>>16)+(t>>16)+(n>>16)<<16|65535&n}function bit_rol(e,t){return e<<t|e>>>32-t}


// ===== runtime.js =====
// 常量、参数解析、MD5、IP 规范化与单轮运行状态。
const $ = $substore;
const args = $arguments || {};
const { isLoon, isSurge } = $substore.env || {};
const TARGET = isLoon ? "Loon" : isSurge ? "Surge" : undefined;

const IPWHO_URL = "https://ipwho.is/";
const SPEEDTEST_URL = "https://api-v3.speedtest.cn/ip?ip=";
const IP_API_LANDING_URL = "http://ip-api.com/json/?lang=zh-CN&fields=status,query,country,countryCode,city,isp";
const CF_TRACE_URL = "https://www.cloudflare.com/cdn-cgi/trace";
const ALI_DNS = ["223.5.5.5", "223.6.6.6"];

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_CONCURRENCY = 10;
const MAX_CONCURRENCY = 100;
const MAX_TIMER_MS = 2147483647; // setTimeout 最大安全毫秒数（2^31-1），超过会溢出立刻触发
const LANDING_NEG_TTL_MS = 6e5; // 落地失败负缓存固定 10 分钟，不受 h/min 影响

const ISP_ICONS = { 电信: "🅳", 联通: "🅻", 移动: "🆈", 广电: "🅶" };
const GAME_PATTERN = /game|游戏/i;
// 倍率匹配顺序："倍率2" → "2倍" → 独立 "x2"（排除 x100M 等单位写法）→ "2x"。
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

// 链接里 fgf= 会被官方解析成布尔 true：字符串参数遇 true 视为空字符串。
function toStringParam(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return "";
  return safeDecodeParam(String(value));
}

function toFiniteNumber(value) {
  // 排除布尔与空串，避免 Number(false)=0 被当成 0ms 超时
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

// FGF=fgf 分隔符，XHFGF=sn 序号分隔符，FIRST_NAME=name 前缀，numone=snone，dns=dnsjx。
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
// 仅在显式传入合法 h/min 时指定 TTL，否则传 undefined 让官方 set 用官方默认。
const customCacheTtlMs = minMs !== null ? minMs : (hourMs !== null ? hourMs : null);

const INITIAL_CD = readBoundedNumber(args.cd, 0, 0, MAX_TIMER_MS, "cd");
const INITIAL_TIMEOUT = readBoundedNumber(args.timeout, DEFAULT_TIMEOUT_MS, 1, MAX_TIMER_MS, "timeout");
const INITIAL_CONCURRENCY = readConcurrency(args.bs);

function hasScriptCache() {
  return typeof scriptResourceCache !== "undefined" && scriptResourceCache !== null;
}

function createRunState() {
  // 顶包 this：resourceCache 指向官方真实缓存表，_persist 换成空函数，实现只写内存、结束统一落盘一次。
  const batchCacheThis = { _persist() {} };
  Object.defineProperty(batchCacheThis, "resourceCache", {
    get() { return hasScriptCache() ? scriptResourceCache.resourceCache : undefined; },
  });
  return {
    cd: INITIAL_CD,
    timeout: INITIAL_TIMEOUT,
    onen: false, // 落地缓存是否命中过半
    apiRead: 0,
    apiWrite: 0,
    cacheDirty: false,
    cacheTtlMs: customCacheTtlMs,
    batchCacheThis,
    landingCache: new Map(),
    negLandingMem: new Set(),
    rl429Count: 0,
    rlRescuedCount: 0,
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
    // 分 8192 字节一块转，防止 fromCharCode 参数过多栈溢出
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

// 先转 UTF-8 字节串再算 MD5，避免中文按 charCode&255 截断碰撞；纯 ASCII 结果不变。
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
  // 只让 Promise 超时 reject，不能断开底层网络（断连靠 options.timeout）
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

// IPv6 展开为 8 个整数（兼容 []、%网卡、::、尾嵌 IPv4），非法返回 null。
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

// 排除 name 等易变字段：否则脚本改完节点名后，下一轮缓存键全变、缓存全失效。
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

// 落地缓存键前缀 ld3- 用于与旧版缓存隔离。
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
// 接口查询与缓存：只缓存校验通过的数据；失败不写长期缓存（落地失败另记 10 分钟负缓存）。
function safeGetCacheItem(key) {
  if (!hasScriptCache() || typeof scriptResourceCache.get !== "function") return null;
  try { return scriptResourceCache.get(key); } catch { return null; }
}

function safeGetCacheTime(key) {
  // 官方 gettime 返回绝对过期时间戳（非剩余时间）
  if (!hasScriptCache() || typeof scriptResourceCache.gettime !== "function") return NaN;
  try {
    const value = scriptResourceCache.gettime(key);
    if (value === null || value === undefined) return NaN;
    const num = Number(value);
    return Number.isFinite(num) ? num : NaN;
  } catch { return NaN; }
}

function flushScriptCacheOnce(state) {
  if (!state.cacheDirty) return;
  state.cacheDirty = false;
  if (!hasScriptCache() || typeof scriptResourceCache._persist !== "function") return;
  try { scriptResourceCache._persist(); } catch (error) { delog("缓存统一落盘失败(已忽略): " + (error && error.message)); }
}

// memKey 默认等于 cacheKey，供备用补查传不同内存键绕开本轮已失败的 Promise。
async function cachedQuery(state, { cache, cacheKey, memKey = cacheKey, timeoutLabel, timeoutMs, request, parse, isCacheable, rawText = false }) {
  if (cache.has(memKey)) return cache.get(memKey);
  const pending = (async () => {
    const cached = safeGetCacheItem(cacheKey);
    if (cached !== null && cached !== undefined && isCacheable(cached)) {
      state.apiRead++;
      return cached;
    }
    const ms = state.onen && state.cd >= 1 ? state.cd : timeoutMs;
    const options = request();
    // options.timeout 让原生层超时断开 socket；外层计时器 ms+200 只兜底防 Promise 挂死
    options.timeout = ms;
    const response = await withTimeout($.http.get(options), ms + 200, timeoutLabel);
    if (response && typeof response.statusCode === "number" && response.statusCode >= 400) {
      throw new Error(timeoutLabel + "-HTTP-" + response.statusCode);
    }
    const data = parse(rawText ? String(response && response.body || "") : JSON.parse(response.body));
    if (isCacheable(data) && hasScriptCache() && typeof scriptResourceCache.set === "function") {
      try {
        // 借用官方 set 写官方 {time,data} 格式与 TTL，但跳过每次落盘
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
  cache.set(memKey, pending);
  pending.catch(() => {}); // 防未处理拒绝告警，原 pending 照常抛给调用方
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
  // 独立 ng3- 键存 10 分钟负缓存，不占用主缓存键，也不受 h/min 影响
  state.negLandingMem.add(cacheKey);
  const negKey = "ng3-" + cacheKey;
  if (!hasScriptCache() || typeof scriptResourceCache.set !== "function") return;
  try {
    scriptResourceCache.set.call(state.batchCacheThis, negKey, 1, LANDING_NEG_TTL_MS);
    state.cacheDirty = true;
  } catch (error) { delog("写入负缓存失败(已忽略): " + (error && error.message)); }
}

function isRateLimitError(error) {
  // ip-api 限流除了 HTTP 429，也可能是 HTTP 200 且 message 含 quota / too many requests
  const msg = String((error && error.message) || error || "");
  return /HTTP-429|HTTP-403.*rate|rate\s*limit|quota|too\s+many\s+requests/i.test(msg);
}

function buildLandingRequestOptions(node, url) {
  const policy = ProxyUtils.produce([node], TARGET);
  if (typeof policy !== "string" || policy.trim() === "") throw new Error("produce-empty");
  return { url, node: policy, "policy-descriptor": policy };
}

// 429/限流备用源：Cloudflare trace 只有 ip 和两位国家码 loc（无城市/ISP）。
function queryLandingCfFallback(state, landingKey, node) {
  return cachedQuery(state, {
    cache: state.landingCache,
    cacheKey: landingKey,
    // memKey 必须加后缀：主查询刚失败，landingCache[landingKey] 已是 rejected Promise，不换键会直接返回失败结果
    memKey: landingKey + "#cf-fallback",
    timeoutLabel: "timeout-CF-OUTIA",
    timeoutMs: state.timeout,
    rawText: true,
    isCacheable: isUsableLandingData,
    request() { return buildLandingRequestOptions(node, CF_TRACE_URL); },
    parse(text) {
      const mIp = text.match(/(?:^|\n)\s*ip\s*=\s*([^\r\n]+)/);
      const mLoc = text.match(/(?:^|\n)\s*loc\s*=\s*([A-Za-z]{2})\s*(?:\r?\n|$)/);
      if (!mIp || !mLoc) throw new Error("CF trace 缺少 ip 或 loc");
      const ip = mIp[1].trim();
      const cc = mLoc[1].trim().toUpperCase();
      if (!cc || !ip) throw new Error("CF trace 字段无效");
      return {
        country: countryNameFromCode(cc),
        countryCode: cc,
        city: "",
        query: ip,
        isp: "",
      };
    },
  });
}

// 落地查询：先查负缓存 → 经节点查 ip-api → 限流则 CF trace 补查 → 仍失败记负缓存并抛错。
async function queryLanding(state, node) {
  const landingKey = getLandingKey(state, node);
  const negKey = "ng3-" + landingKey;
  if (state.negLandingMem.has(landingKey) || safeGetCacheItem(negKey)) {
    throw new Error("landing-failed-cached");
  }
  try {
    return await cachedQuery(state, {
      cache: state.landingCache,
      cacheKey: landingKey,
      timeoutLabel: "timeout-OUTIA",
      timeoutMs: state.timeout,
      isCacheable: isUsableLandingData,
      request() { return buildLandingRequestOptions(node, IP_API_LANDING_URL); },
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
        };
      },
    });
  } catch (primaryError) {
    if (isRateLimitError(primaryError)) {
      state.rl429Count++;
      try {
        const rescued = await queryLandingCfFallback(state, landingKey, node);
        state.rlRescuedCount++;
        return rescued;
      } catch (fallbackError) {
        delog("429限流备用补查也未成功: " + (fallbackError && fallbackError.message));
      }
    }
    markLandingFailure(state, landingKey);
    throw primaryError;
  }
}

// 域名解析为 IPv4（本机直连阿里 DoH，不经节点）。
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
        // "keyn" 不是合法 IPv4 故不会写入持久缓存；仅当请求本身抛错时才走 catch 回退原域名
        return Array.isArray(resdata) && typeof resdata[0] === "string" && isValidIPv4(resdata[0]) ? resdata[0] : "keyn";
      },
    });
  } catch (error) {
    delog(host + " DNS解析未成功，回退原地址: " + (error && error.message));
    return host;
  }
}

// 国内 IPv4 入口归属（speedtest 接口，直连查指定 IP）。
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
        regionName: typeof d.province === "string" ? d.province : "",
        city: typeof d.city === "string" ? d.city : "",
        isp: typeof d.isp === "string" ? d.isp : "",
        countryCode: cc,
      };
    },
  });
}

// 入口归属兜底（ipwho.is，本机直连查指定地址，支持 IPv4/IPv6/域名）。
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
// 纯函数工具：国旗、国家名规范化、格式化、去重与编号。
function getflag(countryCode) {
  if (typeof countryCode !== "string" || !/^[A-Za-z]{2}$/.test(countryCode)) return "";
  const codePoints = countryCode.toUpperCase().split("").map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints).replace(/🇹🇼/g, "🇨🇳");
}

// 繁体/别名国家名统一为固定简体叫法，避免同一地区拆成两组编号。
const T2S_COUNTRY_MAP = {
  中華民國: "台湾", 台灣: "台湾", 澳大利亞: "澳大利亚", 俄羅斯: "俄罗斯", 美國: "美国", 德國: "德国",
  英國: "英国", 法國: "法国", 韓國: "韩国", 泰國: "泰国", 馬來西亞: "马来西亚", 印度尼西亞: "印度尼西亚",
  菲律賓: "菲律宾", 荷蘭: "荷兰", 盧森堡: "卢森堡", 奧地利: "奥地利", 比利時: "比利时", 芬蘭: "芬兰",
  波蘭: "波兰", 烏克蘭: "乌克兰", 愛爾蘭: "爱尔兰", 阿聯酋: "阿联酋",
};

// CF trace 只给两位国家码 loc，按此表转中文名。
const COUNTRY_CODE_CN_MAP = {
  CN: "中国", HK: "香港", TW: "台湾", MO: "澳门", JP: "日本", US: "美国", SG: "新加坡", KR: "韩国",
  GB: "英国", DE: "德国", FR: "法国", CA: "加拿大", AU: "澳大利亚", NL: "荷兰", RU: "俄罗斯",
  TR: "土耳其", VN: "越南", TH: "泰国", MY: "马来西亚", ID: "印度尼西亚", PH: "菲律宾", IN: "印度",
  LU: "卢森堡", CH: "瑞士", SE: "瑞典", NO: "挪威", FI: "芬兰", PL: "波兰", IT: "意大利", ES: "西班牙",
  PT: "葡萄牙", BR: "巴西", AR: "阿根廷", MX: "墨西哥", IE: "爱尔兰", AT: "奥地利", BE: "比利时",
  DK: "丹麦", CZ: "捷克", RO: "罗马尼亚", HU: "匈牙利", GR: "希腊", UA: "乌克兰", IL: "以色列",
  AE: "阿联酋", SA: "沙特", KZ: "哈萨克斯坦", PK: "巴基斯坦", BD: "孟加拉", NP: "尼泊尔", MM: "缅甸",
  KH: "柬埔寨", LA: "老挝", NZ: "新西兰", CL: "智利", CO: "哥伦比亚", PE: "秘鲁", EG: "埃及", ZA: "南非",
};

function countryNameFromCode(code) {
  const cc = String(code || "").toUpperCase();
  return COUNTRY_CODE_CN_MAP[cc] || cc;
}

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

// 只按 qc（[入口标识, 落地IP]）去重；无 qc 的节点在此原样保留（删不删由外层决定）。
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

// 按 name 分组编 01、02 序号，返回与输入下标对应的名字数组，不改顺序。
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
// 处理单个节点：返回 true=成功命名，false=保留原名。入口查询失败只影响前缀，不影响返回值。
async function processNode(pk, context) {
  const { doLanding, recordLanding, state } = context;
  const originalName = pk && typeof pk.name === "string" ? pk.name : "";
  delete pk.qc;

  try {
    // outips=落地IP, outu=落地国家码, luodi=落地地名, yuanisp=落地运营商后缀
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

    // 非 xy 查不到落地：返回 false 交给外层剔除（仅护栏触发时外层会保留原名）。
    if (doLanding && !landingOk && !xy) {
      pk.name = originalName;
      return false;
    }

    const inServer = await resolveHost(state, pk.server);
    const inServerKey = canonicalIpOrLower(inServer);
    let inQcip = inServerKey; // 去重键用的入口标识，查到入口详情后更新为接口返回 IP
    // Oisp=运营商文字, Oispflag=入口图标, Osh=省, Oct=市, zhi=直连/境外/国家, iflag=入口旗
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

    // 填 ipwho.is 入口信息：大陆填省市运营商，非大陆区分直连 / yuan 国家名 / 统一"境外"。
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
            const icon = Object.prototype.hasOwnProperty.call(ISP_ICONS, cleanIsp) ? ISP_ICONS[cleanIsp] : "";
            Oispflag = icon || "🅲";
          } else {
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

    // 入口 IP 等于落地 IP 即直连，直连不再查 SPEC/ipwho.is。
    const btip = doLanding ? outips !== inServerKey : true;
    const isDirect = doLanding && !btip && !xy;

    if (isDirect) {
      if (flag) Oispflag = "🆉";
      if (sheng || city || iisp) zhi = "直连";
      if (inflag) iflag = getflag(outu);
    } else if (xy || iisp || city || sheng || inflag || yuan) {
      if (isValidIPv4(inServer)) {
        // IPv4 先查 speedtest，非 CN 再用 ipwho.is；两者失败都只记 debug 不删节点。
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

    // 拼接顺序：入口图标/省/市/运营商/前缀 → fgf → 落地旗/地名/游戏/倍率/落地ISP；xy 末尾再接原名。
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
      pk.qc = JSON.stringify([inQcip || inServerKey, outips]); // 临时去重键，返回前由外层删除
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
// 主流程：缓存预扫描 → 滚动并发处理 → 剔除/去重 → 编号去重名 → 统一落盘。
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

    // 统计落地缓存命中数与最早过期时间；命中过半（onen=true）时改用 cd 超时（若 cd>=1）且不发开始/进度通知。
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

    // 滚动并发：起 min(bs, 节点数) 个 worker 共享 nextIndex 游标（自增在 await 前同步完成，不会重复领任务），完成一个补一个。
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

    const failedLandingCount = ein - namedCount;
    // xy 不剔除不去重；非 xy 触发 <15% 护栏时不按查不到剔除（无 qc 的保留原名，有 qc 的仍去重）；其余只留命名成功节点并去重。
    const guardTripped = !xy && doLanding && ein >= 10 && (namedCount / ein) < 0.15;
    if (!xy) {
      if (guardTripped) e = dedupNodes(originalNodes);
      else e = dedupNodes(originalNodes.filter((node) => namedNodesSet.has(node)));
    }
    const eout = e.length;
    const removedLandingFailCount = (!xy && !guardTripped) ? failedLandingCount : 0;

    // Surge 下全部节点落地 IP 相同：多半是 Sub-Store 不支持指定节点发请求（全从本机出去了），提示后提前返回。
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

    // 成功节点编号；未成功节点（xy 或护栏下）保留原名，撞名时追加序号保证唯一。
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
    const dedupRemovedCount = (ein - removedLandingFailCount) - eout;

    if (state.apiRead > 0) klog(`读取api缓存: ${state.apiRead} 个`);
    if (state.apiWrite > 0) klog(`写入api缓存: ${state.apiWrite} 个`);
    klog(`落地命名: ${namedCount} 个, 剔除未查到: ${removedLandingFailCount} 个, 去重减少: ${dedupRemovedCount} 个, 输出: ${eout} 个`);
    if (guardTripped) klog(`防误删护栏触发: 本轮落地成功率仅 ${Math.round((namedCount / ein) * 100)}% (<15%)，判定接口异常，保留原名未剔除`);
    if (state.rl429Count > 0) klog(`429限流兜底: 触发 ${state.rl429Count} 次, 备用源补查成功 ${state.rlRescuedCount} 个`);
    klog("缓存命中状态: " + (state.onen ? "过半" : "未过半") + (expirySummary ? "，" + expirySummary : ""));
    klog(`此方法总用时: ${zhTime(timeDiff)}\n----节点处理器----\n`);

    const parts = [];
    if (state.apiWrite > 0) parts.push(`写入缓存:${state.apiWrite}, `);
    if (state.apiRead > 0) parts.push(`读取缓存:${state.apiRead}, `);
    if (expiryNotice) parts.push(expiryNotice);
    parts.push(`输出${eout}个`);
    if (removedLandingFailCount > 0) parts.push(`、剔除查不到${removedLandingFailCount}个`);
    if (dedupRemovedCount > 0) parts.push(`、去重${dedupRemovedCount}个`);
    if (guardTripped) parts.push(`、接口异常保护未剔除`);
    if (state.rlRescuedCount > 0) parts.push(`、429补回${state.rlRescuedCount}个`);
    parts.push(`，用时:${zhTime(timeDiff)}`);
    if (!offtz) safeNotify(`${subcoll}${tzname} 共${ein}个节点`, "", parts.join(""));
    return e;
  } finally {
    // 无论成功、异常还是提前返回，统一最多一次真实落盘；落盘异常绝不向上抛。
    flushScriptCacheOnce(state);
  }
}
