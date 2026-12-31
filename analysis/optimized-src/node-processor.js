// 处理单个节点：各查询环节独立容错，任何接口失败都只影响名称细化，绝不抛出丢弃节点。
async function processNode(pk, context) {
  const { doLanding, recordLanding, state } = context;
  const originalName = pk && typeof pk.name === "string" ? pk.name : "";
  delete pk.qc;

  try {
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

    // 非 xy 模式且未查到落地：保留原名、不写 qc（不参与去重，绝不丢节点）。
    if (doLanding && !landingOk && !xy) {
      pk.name = originalName;
      return false;
    }

    const inServer = await resolveHost(state, pk.server);
    const inServerKey = canonicalIpOrLower(inServer);
    let inQcip = inServerKey;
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
            if (!Oispflag || Oispflag === "🅲") {
              const icon = Object.prototype.hasOwnProperty.call(ISP_ICONS, cleanIsp) ? ISP_ICONS[cleanIsp] : "";
              Oispflag = icon || Oispflag || "🅲";
            }
          } else if (!Oisp || Oisp === "企业") {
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

    const btip = doLanding ? outips !== inServerKey : true;
    const isDirect = doLanding && !btip && !xy;

    if (isDirect) {
      // 入口 IP 与落地 IP 相同即直连，无需再查 SPEC/INIA
      if (flag) Oispflag = "🆉";
      if (sheng || city || iisp) zhi = "直连";
      if (inflag) iflag = getflag(outu);
    } else if (xy || iisp || city || sheng || inflag || yuan) {
      if (isValidIPv4(inServer)) {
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
        // IPv6 或域名（DNS 未解出 IPv4）直接走 ipwho.is 查入口归属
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
      pk.qc = JSON.stringify([inQcip || inServerKey, outips]);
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
