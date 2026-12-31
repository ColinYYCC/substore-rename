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
