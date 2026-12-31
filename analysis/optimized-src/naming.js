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
