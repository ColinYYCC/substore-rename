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
