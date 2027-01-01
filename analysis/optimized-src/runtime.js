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

const DEFAULT_TIMEOUT_MS = 2000;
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
