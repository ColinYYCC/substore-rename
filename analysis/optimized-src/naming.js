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
