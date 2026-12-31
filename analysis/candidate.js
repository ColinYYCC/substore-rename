/*
V2 试用版（基于 NodeRename.js 修改，原文件未动）：
1. 滚动补位：最多 bs 个节点同时处理，完成一个立刻补下一个，不再整批等待；去掉批与批之间的随机等待。
2. 收敛重试：单次查询默认超时 1000ms，可用 timeout 参数自行调整（传多少用多少）；失败不重试；去掉失败节点整批重跑的轮次。
3. 接口替换：入口/落地查询从只能走 HTTP 的 ip-api.com 换成 HTTPS 的 ipwho.is（支持中文 zh-CN，能查任意 IP 和自己），HTTPS 经节点访问不易被拦；国内入口运营商查询仍用原来的 api-v3.speedtest.cn。
注意：此脚本仅支持Surge和Loon
符号：🅳电信 🅻联通 🆈移动 🅶广电 🅲公司 🆉直连 🆇境外 🎮游戏
接口：入口/落地归属地查询[ipwho.is]，国内入口运营商查询[api-v3.speedtest.cn]，域名解析[223.5.5.5/223.6.6.6]
功能：根据接口返回的真实结果，重新对节点命名。添加入口城市、落地国家或地区、国内运营商信息，并对这些数据做持久化缓存（48小时有效期），减少API请求次数，提高运行效率。
异常：如遇问题，Loon可以进入[配置]→[持久化缓存]→[删除指定数据]→输入Key[sub-store-cached-script-resource][sub-store-nodes][sub-store-proxies]并删除缓存。Surge需要进入[脚本编辑器]→左下角[设置]→[$persistentStore]→[sub-store-cached-script-resource][sub-store-nodes][sub-store-proxies]删除缓存数据。
原作者：@Key @奶茶姐 @小一 @可莉🅥
V2 修改：ColinYYCC
用法：Sub-Store脚本操作里添加，缓存默认48小时。
日期：2026-12-30
示例：https://raw.githubusercontent.com/ColinYYCC/Network-Tool/main/Resource/Scrpit/Sub-Store/NodeRenameV2.js#bs=10&timeout=2000&cd=2000&iisp&flag&city&fgf=→&name=[方括号内填写你的机场名称]
----------------
以下是此脚本支持的参数，必须以"#"开头，多个参数使用"&"连接，参考上述地址为例使用参数；
无参数时的节点命名格式: "美国 01"，如果[入口IP或国家]或[落地IP或国家]一样则为 "直连 德国 01"；
首次运行或者在没有缓存的情况下会通知进度。

# 入口参数
[iisp]      增加入口运营商或者直连标识；
[city]      增加入口城市文字标识；
[sheng]     增加入口省份文字标识；
[yuan]      为境外入口添加真实的入口属地标识，当未配置此此参数时，则将境外入口统一标记为[境外]，默认未配置此参数；
[inflag]    增加入口国家或地区的旗帜标识，默认无此参数；

# 落地参数
[yisp]      显示落地详细运营商名称；
[yw]        落地归属地使用英文缩写标识，当使用此参数时，落地属地的标识将以英文缩写输出；
[xy]        填写此参数将禁用落地查询，仅查询入口。当开启[yisp]、[yw]或[flag]参数后[xy]参数无效;

# 图标参数
[game]      增加游戏节点标识；
[flag]      增加落地国家或地区的旗帜标识，默认无此参数；
[bl]        保留倍率标识；
[snone]     清理某地区内只有一个节点的序号；

# 分隔符参数
[fgf=]      设置入口和落地之间的分隔符，默认为空格；
[sn=]       设置国家与序号之间的分隔符，默认为空格；
[name=]     为节点添加机场名称前缀；

# 通知参数
[offtz]     关闭脚本通知；

# 解析参数
[dnsjx]     将节点域名解析为IP，普通用户不建议使用；

# 逻辑参数
[bs=]       同时处理的节点数（并发数），完成一个立即补下一个；建议 10 左右，并发太高容易请求排队超时；

# 缓存参数
[h=]        节点缓存有效期，单位小时，时间参数只能二选一，Loon用户不需填写要此参数，请进入Sub-Store插件的配置界面自定义缓存有效期；
[min=]      节点缓存有效期，单位分钟，时间参数只能二选一，Loon用户不需填写要此参数，请进入Sub-Store插件的配置界面自定义缓存有效期；

# 超时参数
[timeout=]  单次接口请求超时，默认 1000ms，可用参数自行调整（传多少用多少），失败不重试；
[cd=]       缓存命中过半时的未命中节点处理方式：默认 0 = 只读缓存，未命中的节点直接丢弃不查询；
            设为 >= 1 时（如 460），未命中的节点会继续查询，单次超时用该值（毫秒）；

# 其他参数
[debug]     调试日志，普通用户不建议使用。
*/
const SUB_STORE_SCHEMA = {
  title: "节点处理器",
  description: "根据接口返回的真实结果，重新对节点命名/去重。 如：入口/落地详细地区信息",
  scope: ["Surge", "Loon"],
  author: "@Key @奶茶姐 @小一 @可莉, ColinYYCC",
  updateTime: "2023-11-11 18:26:00",
  version: "1.2.2",
  params: {
    flag: {
      datatype: "boolean",
      description: "增加落地国家或地区的旗帜标识，默认无此参数",
      defaultValue: false,
    },
    inflag:{
      datatype: "boolean",
      description: "增加入口国家或地区的旗帜标识，默认无此参数",
      defaultValue: false,
    },
    xy: {
      datatype: "boolean",
      description: "关闭落地查询，仅查询入口；开启 yisp || yw || flag 参数后 xy 参数无效",
      defaultValue: false,
    },
    iisp: {
      datatype: "boolean",
      description: "增加入口运营商或者直连标识",
      defaultValue: false,
    },
    city: {
      datatype: "boolean",
      description: "增加入口城市文字标识",
      defaultValue: false,
    },
    sheng: {
      datatype: "boolean",
      description: "增加入口省份文字标识",
      defaultValue: false,
    },
    yuan: {
      datatype: "boolean",
      description:
        "为境外入口添加真实的入口属地标识，当未配置此此参数时，则将境外入口统一标记为[境外]，默认未配置此参数",
      defaultValue: false,
    },
    yisp: {
      datatype: "boolean",
      description: "显示落地详细运营商名称",
      defaultValue: false,
    },
    yw: {
      datatype: "boolean",
      description:
        "落地归属地使用英文缩写标识，不建议与其他入口参数配合使用，因为其他参数API没有返回英文",
      defaultValue: false,
    },
    game: {
      datatype: "boolean",
      description: "增加游戏节点标识",
      defaultValue: false,
    },
    bl: {
      datatype: "boolean",
      description: "保留倍率标识",
      defaultValue: false,
    },
    snone: {
      datatype: "boolean",
      description: "清理某地区内只有一个节点的序号",
      defaultValue: false,
    },
    offtz: {
      datatype: "boolean",
      description: "关闭脚本通知",
      defaultValue: false,
    },
    dnsjx: {
      datatype: "boolean",
      description: "将节点域名解析为IP, 普通用户不建议使用",
      defaultValue: false,
    },
    debug: {
      datatype: "boolean",
      description: "调试日志，普通用户不建议使用",
      defaultValue: false,
    },
    fgf: {
      datatype: "string",
      description: "设置入口和落地之间的分隔符，默认为空格",
      defaultValue: " ",
    },
    sn: {
      datatype: "string",
      description: "设置国家与序号之间的分隔符，默认为空格",
      defaultValue: " ",
    },
    name: {
      datatype: "string",
      description: "为节点添加机场名称前缀",
      defaultValue: "",
    },
    timeout: {
      datatype: "number",
      description:
        "单次接口请求超时，默认 1000ms，可用参数自行调整（传多少用多少），失败不重试",
      defaultValue: 1000,
    },
    cd: {
      datatype: "number",
      description:
        "缓存命中过半时未命中节点的处理：默认 0 只读缓存、未命中直接丢弃；设为 >= 1（如 460）则继续查询，单次超时用该值",
      defaultValue: 0,
    },
    bs: {
      datatype: "number",
      description:
        "同时处理的节点数（并发数），完成一个立即补下一个；建议 10 左右，并发太高容易请求排队超时",
      defaultValue: 10,
    },
    h: {
      datatype: "number",
      description:
        "节点缓存有效期，单位小时，时间参数只能二选一，Loon用户不需填写要此参数，请进入Sub-Store插件的配置界面自定义缓存有效期",
      defaultValue: "",
    },
    min: {
      datatype: "number",
      description:
        "节点缓存有效期，单位分钟，时间参数只能二选一，Loon用户不需填写要此参数，请进入Sub-Store插件的配置界面自定义缓存有效期",
      defaultValue: "",
    },
  },
};



// ===== 优化候选实现（由 analysis/build-candidate.mjs 生成，请改 optimized-src 而不是本文件） =====

// ===== md5.js =====
// 内嵌 MD5 压缩实现（与原脚本同一份，仅作为缓存键哈希使用；长行保持原样）。
var MD5=function(e){var t=M(V(Y(X(e),8*e.length)));return t.toLowerCase()};function M(e){for(var t,n="0123456789ABCDEF",s="",o=0;o<e.length;o++)t=e.charCodeAt(o),s+=n.charAt(t>>>4&15)+n.charAt(15&t);return s}function X(e){for(var t=Array(e.length>>2),n=0;n<t.length;n++)t[n]=0;for(n=0;n<8*e.length;n+=8)t[n>>5]|=(255&e.charCodeAt(n/8))<<n%32;return t}function V(e){for(var t="",n=0;n<32*e.length;n+=8)t+=String.fromCharCode(e[n>>5]>>>n%32&255);return t}function Y(e,t){e[t>>5]|=128<<t%32,e[14+(t+64>>>9<<4)]=t;for(var n=1732584193,s=-271733879,o=-1732584194,r=271733878,i=0;i<e.length;i+=16){var c=n,a=s,u=o,m=r;s=md5_ii(s=md5_ii(s=md5_ii(s=md5_ii(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_ff(s=md5_ff(s=md5_ff(s=md5_ff(s,o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+0],7,-680876936),s,o,e[i+1],12,-389564586),n,s,e[i+2],17,606105819),r,n,e[i+3],22,-1044525330),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+4],7,-176418897),s,o,e[i+5],12,1200080426),n,s,e[i+6],17,-1473231341),r,n,e[i+7],22,-45705983),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+8],7,1770035416),s,o,e[i+9],12,-1958414417),n,s,e[i+10],17,-42063),r,n,e[i+11],22,-1990404162),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+12],7,1804603682),s,o,e[i+13],12,-40341101),n,s,e[i+14],17,-1502002290),r,n,e[i+15],22,1236535329),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+1],5,-165796510),s,o,e[i+6],9,-1069501632),n,s,e[i+11],14,643717713),r,n,e[i+0],20,-373897302),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+5],5,-701558691),s,o,e[i+10],9,38016083),n,s,e[i+15],14,-660478335),r,n,e[i+4],20,-405537848),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+9],5,568446438),s,o,e[i+14],9,-1019803690),n,s,e[i+3],14,-187363961),r,n,e[i+8],20,1163531501),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+13],5,-1444681467),s,o,e[i+2],9,-51403784),n,s,e[i+7],14,1735328473),r,n,e[i+12],20,-1926607734),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+5],4,-378558),s,o,e[i+8],11,-2022574463),n,s,e[i+11],16,1839030562),r,n,e[i+14],23,-35309556),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+1],4,-1530992060),s,o,e[i+4],11,1272893353),n,s,e[i+7],16,-155497632),r,n,e[i+10],23,-1094730640),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+13],4,681279174),s,o,e[i+0],11,-358537222),n,s,e[i+3],16,-722521979),r,n,e[i+6],23,76029189),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+9],4,-640364487),s,o,e[i+12],11,-421815835),n,s,e[i+15],16,530742520),r,n,e[i+2],23,-995338651),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+0],6,-198630844),s,o,e[i+7],10,1126891415),n,s,e[i+14],15,-1416354905),r,n,e[i+5],21,-57434055),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+12],6,1700485571),s,o,e[i+3],10,-1894986606),n,s,e[i+10],15,-1051523),r,n,e[i+1],21,-2054922799),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+8],6,1873313359),s,o,e[i+15],10,-30611744),n,s,e[i+6],15,-1560198380),r,n,e[i+13],21,1309151649),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+4],6,-145523070),s,o,e[i+11],10,-1120210379),n,s,e[i+2],15,718787259),r,n,e[i+9],21,-343485551),n=safe_add(n,c),s=safe_add(s,a),o=safe_add(o,u),r=safe_add(r,m)}return Array(n,s,o,r)}function md5_cmn(e,t,n,s,o,r){return safe_add(bit_rol(safe_add(safe_add(t,e),safe_add(s,r)),o),n)}function md5_ff(e,t,n,s,o,r,i){return md5_cmn(t&n|~t&s,e,t,o,r,i)}function md5_gg(e,t,n,s,o,r,i){return md5_cmn(t&s|n&~s,e,t,o,r,i)}function md5_hh(e,t,n,s,o,r,i){return md5_cmn(t^n^s,e,t,o,r,i)}function md5_ii(e,t,n,s,o,r,i){return md5_cmn(n^(t|~s),e,t,o,r,i)}function safe_add(e,t){var n=(65535&e)+(65535&t);return(e>>16)+(t>>16)+(n>>16)<<16|65535&n}function bit_rol(e,t){return e<<t|e>>>32-t}


// ===== runtime.js =====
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


// ===== naming.js =====
// 国旗、时间、节点清理/编号/去序号等纯函数。
function getflag(countryCode) {
  const codePoints = countryCode
    .toUpperCase()
    .split("")
    .map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints).replace(/🇹🇼/g, "🇨🇳");
}

function zhTime(ms) {
  const value = Math.abs(Number(ms));
  if (value < 1e3) return `${Math.round(value)}毫秒`;
  if (value < 6e4) return `${Math.round(value / 1e3)}秒`;
  if (value < 36e5) return `${Math.round(value / 6e4)}分钟`;
  return `${Math.round(value / 36e5)}小时`;
}

// 只保留带 qc 的节点，并按 qc 去重（qc = 入口标识 + 落地 IP）。
function removels(nodes) {
  const seen = new Set();
  const kept = [];
  for (const node of nodes) {
    if (node.qc && !seen.has(node.qc)) {
      seen.add(node.qc);
      kept.push(node);
    }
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

// 同名节点加上 01/02… 序号；分组顺序按首次出现位置保持。
function jxh(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    const group = groups.get(node.name);
    if (group) {
      group.count++;
      group.items.push({ ...node, name: `${node.name}${XHFGF}${String(group.count).padStart(2, "0")}` });
    } else {
      groups.set(node.name, {
        count: 1,
        items: [{ ...node, name: `${node.name}${XHFGF}01` }],
      });
    }
  }
  const numbered = [];
  for (const group of groups.values()) {
    for (const item of group.items) numbered.push(item);
  }
  nodes.splice(0, nodes.length, ...numbered);
  return nodes;
}

// 某地区只有一个节点时，把末尾的 01 去掉。
function onee(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    const baseName = node.name.replace(/[^A-Za-z0-9\u00C0-\u017F\u4E00-\u9FFF]+\d+$/, "");
    if (!groups.has(baseName)) groups.set(baseName, []);
    groups.get(baseName).push(node);
  }
  for (const [baseName, items] of groups) {
    if (items.length === 1 && items[0].name.endsWith("01")) items[0].name = baseName;
  }
  return nodes;
}


// ===== node-processor.js =====
// 处理单个节点：入口/落地归属地查询 + 名称组装。
// 关键改动：
// 1) 落地查询与入口 DNS 并行；IPv6 入口的 SPEC 与 ipwho.is 查询并行。
// 2) inflag 改为节点内局部变量；直连节点用落地国家代码，不再残留上一个节点的旗帜。
// 3) 不再修改共享的 FGF，game 分隔符不再被后续节点清空。
// 4) 直连节点 + dnsjx 时 server 回退到 inServer，不再被写成空字符串。
async function processNode(pk, { doLanding, recordLanding }) {
  try {
    // 落地查询只依赖节点本身，先发起，不等待 DNS 结果。
    const landingRequest = doLanding
      ? queryLanding(pk).then(
          (value) => ({ ok: true, value }),
          (error) => ({ ok: false, error })
        )
      : null;

    const resolved = await resolveHost(pk.server);
    const isNoAli = resolved === "keyn";
    const inServer = isNoAli ? pk.server : resolved;
    const isV6 = !isNoAli && IPV6_PATTERN.test(inServer);

    let btip = true;
    let outu = "";
    let outips = "";
    let luodi = "";
    let yuanisp = "";
    let iflag = "";

    if (doLanding) {
      const landing = await landingRequest;
      if (!landing.ok) throw landing.error;
      const outip = landing.value;
      const {
        country: outCountry,
        countryCode: outCode,
        city: outCity,
        query: outQuery,
        isp: outIsp,
      } = outip;
      if (yisp) yuanisp = FGFS + outIsp;
      if (debug) pk.keyoutld = outip;
      delog("落地信息 " + JSON.stringify(outip));
      outu = outCode;
      outips = outQuery;
      luodi = outCountry === "中国" ? outCity : yw ? outCode : outCountry;
      btip = outQuery !== inServer;
    }

    let inQcip = "";
    let Oisp = "";
    let Oispflag = "";
    let Osh = "";
    let Oct = "";
    let zhi = "";
    let isCN = false;

    // ipwho.is 的入口结果（IPv6、非中国入口、或 DNS 未解析出 IP 时使用）。
    const applyIpWhoEntry = (inip) => {
      let { country: inCountry, city: inCity, query: inQuery, regionName: inRegion, countryCode: inCode } = inip;
      if (inflag) iflag = getflag(inCode);
      if (debug) pk.keyinipapi = inip;
      delog("ipapi入口 " + JSON.stringify(inip));
      inQcip = inQuery;
      if (inCountry === "中国") {
        if (/[a-zA-Z]/.test(inCity)) inCity = inRegion;
        if (inCity === inRegion) inCity = "";
        if (sheng && city) {
          Osh = inRegion;
          Oct = inCity;
        } else if (sheng) {
          Osh = inRegion;
        } else if (city) {
          Oct = inCity ? inCity : inRegion;
        }
        // 只有开启 iisp 才补通用图标，且不覆盖前面已查到的运营商图标。
        if (flag && iisp && !Oispflag) Oispflag = "🅲";
      } else if (inQuery === outips) {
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

    if (btip || xy) {
      if (isNoAli) {
        applyIpWhoEntry(await queryEntry(inServer));
      } else {
        // IPv6 入口必然要查 ipwho.is，可以让它和 SPEC 同时请求；IPv4 仍按 SPEC 结果决定是否要查。
        const entryFallback = isV6 ? queryEntry(inServer) : null;
        if (entryFallback) entryFallback.catch(() => {});

        const spec = await querySpec(inServer);
        let { country: inCountry, regionName: inRegion, city: inCity, isp: inSpIsp, countryCode: inCode } = spec;
        if (inflag) iflag = getflag(inCode);
        if (debug) pk.keyinsp = spec;
        isCN = inCountry === "中国";
        inQcip = inServer;

        if (isCN) {
          if (debug) pk.keyinsp = spec;
          delog("国内入口 " + JSON.stringify(spec));
          if (iisp && flag) {
            const cleanIsp = inSpIsp.replace(/中国/g, "");
            Oispflag = Object.prototype.hasOwnProperty.call(ISP_ICONS, cleanIsp) ? ISP_ICONS[cleanIsp] : "🅲";
          } else if (iisp) {
            Oisp = /电信|联通|移动|广电/.test(inSpIsp) ? inSpIsp.replace(/中国/g, "") : "企业";
          }
          if (inRegion === inCity) inCity = "";
          if (sheng && city) {
            Osh = inRegion;
            Oct = inCity;
          } else if (sheng) {
            Osh = inRegion;
          } else if (city) {
            Oct = inCity ? inCity : inRegion;
          }
        }

        if (isV6 || !isCN) {
          applyIpWhoEntry(await (entryFallback || queryEntry(inServer)));
        }
      }
    } else {
      // 直连：入口 IP 等于落地 IP，不查入口接口；入口旗帜直接取落地国家。
      if (flag) Oispflag = "🆉";
      if (sheng || city || iisp) zhi = "直连";
      if (inflag) iflag = getflag(outu);
    }

    const adflag = flag ? getflag(outu) : "";
    const OGame = game && GAME_PATTERN.test(pk.name) ? (flag ? "🎮" : FGF + "Game") : "";
    let nxx = "";
    if (bl) {
      const match = pk.name.match(RATE_PATTERN);
      if (match) {
        const rate = match[0].match(/(\d[\d.]*)/)[0];
        if (rate !== "1") nxx = XHFGF + rate + "X";
      }
    }

    const entryEnabled = Boolean(iisp || city || sheng || xy || inflag);
    if (!entryEnabled) Oispflag = "";
    // 原脚本在未启用入口字段时清空 FGF；这里改为只在拼接时用局部变量，避免污染 game 标签。
    const joinSeparator = entryEnabled ? FGF : "";
    const entryName = [FIRST_NAME, Oispflag, Osh, Oct, Oisp, zhi].filter((part) => part !== "").join("");
    const landingName = [adflag, luodi, OGame, nxx, yuanisp].filter((part) => part !== "").join("");
    let overName = entryName && landingName ? entryName + joinSeparator + landingName : entryName + landingName;
    if (xy) overName = overName ? overName + FGF + pk.name : pk.name;

    recordLanding(outips);
    if (dns) pk.server = inQcip || inServer;
    pk.name = inflag ? iflag + overName : overName;
    pk.qc = inQcip + outips;
  } catch (error) {
    delog((pk && pk.name ? pk.name + " " : "") + error.message);
  }
}


// ===== operator.js =====
// 主流程：参数检查 → 缓存预扫描 → 滚动并发处理 → 去重/编号 → 通知。
async function operator(e = [], targetPlatform, env) {
  let tzname = "";
  let subcoll = "";
  if (env?.source?.[e?.[0]?.subName]) {
    tzname = env.source[e[0].subName].name;
    subcoll = "单个订阅 ";
  } else if (env?.source?._collection?.name) {
    tzname = env.source._collection.name;
    subcoll = "组合订阅 ";
  }
  const startTime = new Date();
  const support = isLoon || isSurge;

  function klog(...parts) {
    console.log("[节点处理器] " + subcoll + tzname + " : " + parts);
  }

  if (e.length < 1) {
    $.notify(subcoll + tzname, "订阅无节点", "");
    return e;
  }
  // 不支持的环境直接整体返回，避免原先在单个 worker 里 return 导致部分处理。
  if (!support) {
    $.notify("No Loon or Surge");
    $.error("No Loon or Surge");
    return e;
  }
  if (typeof scriptResourceCache === "undefined") return e;

  const bs = args.bs ? args.bs : DEFAULT_CONCURRENCY;
  const ein = e.length;
  const doLanding = !xy || yisp || yw || flag;

  klog(`开始处理节点: ${ein} 个`);
  klog(`批处理节点数: ${bs} 个`);
  klog(`设定api超时: ${zhTime(timeout)}`);
  klog(`有缓api超时: ${zhTime(cd)}`);

  let expiryNotice = "";
  let intimed = "";
  let cachedCount = 0;
  for (const pk of e) {
    try {
      const id = getLandingKey(pk);
      if (scriptResourceCache.get(id)) cachedCount++;
      if (cachedCount > ein / 2) {
        klog(`检查缓存数量: ${cachedCount}/${ein} 个`);
        timeout = cd;
        onen = true;
        if (isLoon) intimed = $.read(LOON_TTL_KEY);
        const cachedAt = scriptResourceCache.gettime(id);
        let ttl;
        if (isLoon) {
          ttl = LOON_TTL_TABLE[intimed] || DEFAULT_CACHE_MS;
          if (ttl === "cacheTtlMs") ttl = cacheTtlMs;
        } else if (targetPlatform === "Surge" && ttlCustomized) {
          ttl = cacheTtlMs;
        } else {
          ttl = Number(cachedExpiration);
        }
        expiryNotice = `, ${zhTime(parseInt(cachedAt, 10) - Date.now() + parseInt(ttl, 10))}后过期 \n`;
        break;
      }
    } catch (error) {
      delog(error.message);
    }
  }

  if (!onen && !offtz) {
    $.notify(subcoll + tzname, `开始处理节点: ${ein} 个 批处理数量: ${bs} 个`, "请等待处理完毕后再次点击预览");
  }

  const originalNodes = e.slice();
  let nextIndex = 0;
  let doneCount = 0;
  let landingIpCount = 0;
  let firstLandingIp;
  let allLandingSame = true;
  const recordLanding = (ip) => {
    if (landingIpCount === 0) firstLandingIp = ip;
    else if (ip !== firstLandingIp) allLandingSame = false;
    landingIpCount++;
  };

  // 滚动补位：最多 bs 个 worker，完成一个立刻补下一个。
  const worker = async () => {
    while (nextIndex < originalNodes.length) {
      const pk = originalNodes[nextIndex++];
      await processNode(pk, { doLanding, recordLanding });
      doneCount++;
      klog(`处理进度${doneCount}/${ein}`);
      if (!onen && !offtz && ein > doneCount * 2) {
        if (doneCount >= ein / 3 && doneCount < (ein * 2) / 3) {
          $.notify(subcoll + tzname, `处理进度${doneCount}/${ein}`, "耐心等待, 请勿重复点击预览...");
        }
      }
    }
  };
  const workerCount = Math.min(Math.max(1, Number(bs) || 1), originalNodes.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  e = xy ? originalNodes : removels(originalNodes);
  const eout = e.length;

  // 只有全部输入节点都拿到落地结果且落地 IP 全部相同，才提示安装支持指定节点的版本；
  // 原先 newnode 为空时 every 也返回 true，xy/flag 场景下全部失败会误报。
  if (eout > 3 && isSurge && doLanding && landingIpCount === ein && allLandingSame) {
    klog(`未使用带指定节点功能的 SubStore, 或所有节点落地IP相同`);
    $.notify(
      "节点处理器：点击以安装对应版本",
      "未使用带指定节点功能的 SubStore，或所有节点落地IP相同",
      "",
      { url: "https://raw.githubusercontent.com/sub-store-org/Sub-Store/master/config/Surge-ability.sgmodule" }
    );
    return removeqc(e);
  }

  e = removeqc(e);
  e = jxh(e);
  if (numone) e = onee(e);

  const endTime = new Date();
  const timeDiff = endTime.getTime() - startTime.getTime();
  if (dns) klog(`dns解析后共: ${eout} 个`);
  if (apiRead > 0) klog(`读取api缓存: ${apiRead} 个`);
  if (apiWrite > 0) klog(`写入api缓存: ${apiWrite} 个`);
  klog(`处理完后剩余: ${eout} 个`);

  if (eout === 0 && ein !== 0) {
    let failureCount = parseInt($.read(NULL_VALUE_KEY), 10);
    if (isNaN(failureCount)) {
      klog(`错误1次, 3次后将清理所有节点缓存`);
      $.write("0", NULL_VALUE_KEY);
    } else {
      failureCount += 1;
      klog(`错误${failureCount}次, 3次后将清理所有节点缓存`);
      $.write(failureCount.toString(), NULL_VALUE_KEY);
      if (failureCount > 3) {
        $.write("{}", SUBSTORE_CACHE_KEY);
        klog(`错误${failureCount}次, 已清理所有节点缓存`);
        failureCount = 0;
        $.write(failureCount.toString(), NULL_VALUE_KEY);
      }
    }
  }

  if (isLoon) {
    klog("缓存过期时间: " + intimed + ", 还剩" + expiryNotice.replace(/,|\n/g, ""));
  } else {
    klog("缓存过期时间: " + zhTime(cachedExpiration) + ", 还剩" + expiryNotice.replace(/,|\n/g, ""));
  }
  klog(`此方法总用时: ${zhTime(timeDiff)}\n----节点处理器----\n\n\n\n\n`);

  const readLog = apiRead ? `读取缓存:${apiRead} ` : "";
  const writeLog = apiWrite ? `写入缓存:${apiWrite}, ` : "";
  const passed = eout === ein && eout === 0 ? "" : eout === ein ? "全部通过测试, " : "去除无效节点后有" + eout + "个, ";
  if (!offtz) {
    $.notify(`${subcoll}${tzname} 共${ein}个节点`, "", `${writeLog}${readLog}${expiryNotice}${passed}用时:${zhTime(timeDiff)}`);
  }
  return e;
}
