// 参数、常量、缓存与四类接口请求。所有接口请求走同一个辅助函数，避免四份重复模板。
const $ = $substore;
const args = $arguments;
const { isLoon, isSurge } = $substore.env;
const TARGET = isLoon ? "Loon" : isSurge ? "Surge" : undefined;

const EXPIRATION_KEY = "#sub-store-csr-expiration-time";
const SUBSTORE_CACHE_KEY = "#sub-store-cached-script-resource";
const NULL_VALUE_KEY = "#SubStoreNullvalue";
const LOON_TTL_KEY = "#节点缓存有效期";
const IPWHO_URL = "https://ipwho.is/";
const SPEEDTEST_URL = "https://api-v3.speedtest.cn/ip?ip=";
const ALI_DNS = ["223.5.5.5", "223.6.6.6"];

const DEFAULT_TIMEOUT_MS = 1000;
const DEFAULT_CONCURRENCY = 10;
const DEFAULT_CACHE_MS = 1728e5;

const LOON_TTL_TABLE = {
  "1分钟": 6e4,
  "5分钟": 3e5,
  "10分钟": 6e5,
  "30分钟": 18e5,
  "1小时": 36e5,
  "2小时": 72e5,
  "3小时": 108e5,
  "6小时": 216e5,
  "12小时": 432e5,
  "24小时": 864e5,
  "48小时": 1728e5,
  "72小时": 2592e5,
  参数传入: "cacheTtlMs",
};

const IPV4_PATTERN = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const IPV6_PATTERN = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
const ISP_ICONS = { 电信: "🅳", 联通: "🅻", 移动: "🆈", 广电: "🅶" };
const GAME_PATTERN = /game|游戏/i;
const RATE_PATTERN = /((倍率|X|x|×)\D?((\d\.)?\d+)\D?)|((\d\.)?\d+)(倍|X|x|×)/;

// 与原脚本保持一致的参数语义：只有显式提供的非空字符串才解码。
const FGF = args.fgf == null ? " " : decodeURI(args.fgf);
const FGFS = FGF;
const XHFGF = args.sn == null ? " " : decodeURI(args.sn);
const FIRST_NAME = args.name ? decodeURI(args.name) : "";
const {
  yw,
  bl,
  iisp,
  xy,
  yisp,
  city,
  flag,
  inflag,
  game,
  yuan,
  sheng,
  offtz,
  snone: numone,
} = args;
const dns = args.dnsjx;
const debug = args.debug;

const minArg = args.min ? decodeURI(args.min) : "";
const hourArg = args.h ? decodeURI(args.h) : "";
let cacheTtlMs = DEFAULT_CACHE_MS;
let ttlCustomized = false;
if (minArg !== "") {
  ttlCustomized = true;
  cacheTtlMs = parseInt(minArg, 10) * 6e4;
} else if (hourArg !== "") {
  ttlCustomized = true;
  cacheTtlMs = parseInt(hourArg, 10) * 36e5;
}
$.write(JSON.stringify(cacheTtlMs), EXPIRATION_KEY);
const cachedExpiration = $.read(EXPIRATION_KEY);

let cd = args.cd ? args.cd : 0;
let timeout = args.timeout ? args.timeout : DEFAULT_TIMEOUT_MS;
let onen = false;

let apiRead = 0;
let apiWrite = 0;

const landingCache = new Map();
const aliCache = new Map();
const specCache = new Map();
const entryCache = new Map();
const md5Memo = new Map();

function memoMD5(input) {
  let digest = md5Memo.get(input);
  if (digest === undefined) {
    digest = MD5(input);
    md5Memo.set(input, digest);
  }
  return digest;
}

function delog(...parts) {
  if (debug) console.log("[节点处理器] :" + parts);
}

function withTimeout(promise, ms, label) {
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// 落地缓存按“完整节点身份”区分，只排除展示名与运行期临时字段，避免同 server:port 的不同线路串数据。
const VOLATILE_NODE_FIELDS = new Set([
  "name",
  "subName",
  "qc",
  "keyrk",
  "keyoutld",
  "keyinsp",
  "keyinipapi",
]);

function stableSerialize(value) {
  if (Array.isArray(value)) return "[" + value.map(stableSerialize).join(",") + "]";
  if (value && typeof value === "object") {
    const keys = Object.keys(value)
      .filter((key) => !VOLATILE_NODE_FIELDS.has(key) && value[key] !== undefined)
      .sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableSerialize(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

const landingKeyCache = new WeakMap();

function getLandingKey(node) {
  let key = landingKeyCache.get(node);
  if (key === undefined) {
    key = memoMD5("ld2-" + stableSerialize(node));
    landingKeyCache.set(node, key);
  }
  return key;
}

function getAliKey(host) {
  return memoMD5("al-" + host);
}

function getSpecKey(ip) {
  return memoMD5("sc-" + ip);
}

function getEntryKey(ip) {
  return memoMD5("ia-" + ip);
}

async function cachedQuery({ cache, cacheKey, timeoutLabel, request, parse }) {
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const cached = scriptResourceCache.get(cacheKey);
  if (cached) {
    apiRead++;
    return cached;
  }
  const pending = (async () => {
    if (cd < 1 && onen) throw new Error("cache-miss");
    const response = await withTimeout($.http.get(request()), timeout, timeoutLabel);
    const data = parse(JSON.parse(response.body));
    scriptResourceCache.set(cacheKey, data);
    apiWrite++;
    return data;
  })();
  cache.set(cacheKey, pending);
  return pending;
}

async function resolveHost(host) {
  if (IPV4_PATTERN.test(host) || IPV6_PATTERN.test(host)) return host;
  return cachedQuery({
    cache: aliCache,
    cacheKey: getAliKey(host),
    timeoutLabel: "timeout-AliD",
    request() {
      const dnsServer = ALI_DNS[Math.random() < 0.5 ? 0 : 1];
      return { url: `https://${dnsServer}/resolve?name=${host}&type=A&short=1` };
    },
    parse(resdata) {
      return resdata.length > 0 ? resdata[0] : "keyn";
    },
  });
}

async function queryLanding(node) {
  return cachedQuery({
    cache: landingCache,
    cacheKey: getLandingKey(node),
    timeoutLabel: "timeout-OUTIA",
    request() {
      const policy = ProxyUtils.produce([node], TARGET);
      return { url: IPWHO_URL + "?lang=zh-CN", node: policy, "policy-descriptor": policy };
    },
    parse(raw) {
      if (!raw.success) throw new Error(raw.message || "ipwho.is error");
      return {
        country: raw.country,
        countryCode: raw.country_code,
        city: raw.city,
        query: raw.ip,
        isp: (raw.connection && raw.connection.isp) || "",
        regionName: raw.region,
      };
    },
  });
}

async function querySpec(ip) {
  return cachedQuery({
    cache: specCache,
    cacheKey: getSpecKey(ip),
    timeoutLabel: "timeout-SPEC",
    request() {
      return { url: SPEEDTEST_URL + ip };
    },
    parse(resdata) {
      delog(resdata);
      if (!resdata.data) throw new Error(resdata.message);
      const { country, province, city, isp, ip: resolvedIp, countryCode } = resdata.data;
      delog("写入");
      return { country, regionName: province, city, isp, ip: resolvedIp, countryCode };
    },
  });
}

async function queryEntry(ip) {
  const url = IPWHO_URL + encodeURIComponent(ip) + "?lang=zh-CN";
  return cachedQuery({
    cache: entryCache,
    cacheKey: getEntryKey(ip),
    timeoutLabel: "timeout-INIA",
    request() {
      return { url };
    },
    parse(raw) {
      if (!raw.success) throw new Error(raw.message || "ipwho.is error");
      return {
        country: raw.country,
        city: raw.city,
        query: raw.ip,
        regionName: raw.region,
        countryCode: raw.country_code,
      };
    },
  });
}
