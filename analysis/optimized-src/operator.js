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
