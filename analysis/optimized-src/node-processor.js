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
