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
