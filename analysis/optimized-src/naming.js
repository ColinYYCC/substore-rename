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
