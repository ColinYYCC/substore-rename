/** 
 * 更新日期：2023-07-22 17:41:30 仅支持Surge、Loon 
 * 用法：Sub-Store Version 2.14+ 脚本操作里添加：默认48H缓存超时 可参数自定
 * 符号：🅳电信 🅻联通 🆈移动 🅶广电 🅲公司 🆉直连 🎮游戏
 * 作者：@Key @奶茶姐 @小一 @可莉
 * 接口：入口查询[国内spapi 识别到国外为ip-api] 落地查询[ip-api]
 * 功能：根据接口返回的真实结果，重新对节点命名。添加入口城市、落地国家或地区、国内运营商信息，并对这些数据做持久化缓存（48小时有效期），减少API请求次数，提高运行效率。
 * 
 * 参数必须以"#"开头，多个参数使用"&"连接，例如 https://github.com/Keywos/rule/raw/main/cname.js#city&iisp&name=一元
 * 以下是此脚本支持的参数，必须以"#"开头，多个参数使用"&"连接，需要传入参数的话用 "=" 例如 "name=一元" 参考上述地址为例使用参数。
 * 无参数时的节点命名格式: "美国 01"，如果[入口IP或国家]或[落地IP或国家]一样则为 "直连 德国 01" 
 * 首次运行或者在没有缓存的情况下会通知进度

# 入口参数
[iisp]      增加入口运营商或者直连标识；
[city]      增加入口城市文字标识；
[sheng]     增加入口省份文字标识；
[yuan]      为境外入口添加真实的入口属地标识，当未配置此此参数时，则将境外入口统一标记为[境外]，默认未配置此参数；

# 落地参数
[yisp]      显示落地详细运营商名称；
[yw]        落地归属地使用英文缩写标识，不建议与其他入口参数配合使用，因为其他参数API没有返回英文；

# 图标参数
[game]      增加游戏节点标识；
[flag]      增加国家或地区的旗帜标识，默认无此参数；
[bl]        保留倍率标识（如 0.5×，支持 x0.2、ˣ² 等写法）；
[snone]     清理某地区内只有一个节点的序号；

# 分隔符参数
[fgf=]      设置入口和落地之间的分隔符，默认为空格；
[sn=]       设置国家与序号之间的分隔符，默认为空格；
[name=]     为节点添加机场名称前缀；

# 通知参数
[offtz]     关闭脚本通知；
[tz=]       为推送通知时添加机场名称；

# 解析参数
[dnsjx]     将节点域名解析为IP，普通用户不建议使用；

# 逻辑参数
[clear]     清理信息节点，默认开启；写 clear=false 关闭；
[bs=]       同时处理几个节点（并发数），默认8；并发太高容易出现请求排队超时（实测 16/48 反而几乎全失败），建议保持 8 左右；

# 缓存参数
[h=]        节点缓存有效期，单位小时，时间参数只能二选一，Loon用户不需填写要此参数，请进入Sub-Store插件的配置界面自定义缓存有效期；
[min=]      节点缓存有效期，单位分钟，时间参数只能二选一，Loon用户不需填写要此参数，请进入Sub-Store插件的配置界面自定义缓存有效期；

# 超时参数
[timeout=]  每次接口请求的超时上限，默认2000ms；
[re=]       查询失败后的重试次数，默认2；同步场景建议设0（不重试，避免被慢节点拖到超时）；
[budget=]   总耗时预算（毫秒），默认 7000；用完后剩余节点保留原名、不查也不写缓存，下次再查；传 0 = 不限时；
[cd=]       设成小于1时，有缓存就直接读缓存、不再请求接口；默认460；

# 其他参数
[debug]     调试日志，普通用户不建议使用。

异常：如遇问题，Loon可以进入[配置]→[持久化缓存]→[删除指定数据]→输入Key [sub-store-cached-script-resource]并删除缓存。
Surge需要进入[脚本编辑器]→左下角[设置]→[$persistentStore]  [sub-store-cached-script-resource]删除缓存数据。
查询失败（超时或接口异常）的节点会保留原名并加序号，不再删除。
 */

/**
 * 已更新: 2023-07-22 :https://github.com/sub-store-org/Sub-Store
 * Surge: https://github.com/Keywos/rule/raw/main/Sub-Store/Sub-Store.sgmodule
 * Loon: https://github.com/Keywos/rule/raw/main/Sub-Store/Sub-Store.plugin
 * 可莉版本 Loon: https://gitlab.com/lodepuly/vpn_tool/-/raw/main/Tool/Loon/Plugin/Sub-Store.plugin
 */

const $ = $substore;
const iar = $arguments;
const FGF = iar.fgf == undefined ? " " : decodeURI(iar.fgf),FGFS = FGF,debug = iar.debug;
const { yw, bl, iisp, yisp, yun, city, flag, game, yuan, sheng, offtz, snone: numone} = iar;
// 信息节点过滤：默认开启，clear=false / 0 / off / no 关闭（与 rename.js 一致）
const clear = iar.clear === undefined ? true : !/^(false|0|off|no)$/i.test(String(iar.clear).trim());
const h = iar.h ? decodeURI(iar.h) : "",min = iar.min ? decodeURI(iar.min) : "",tzname = iar.tz ? decodeURI(iar.tz) : "",firstN = iar.name ? decodeURI(iar.name) : "";
const XHFGF = iar.sn == undefined ? " " : decodeURI(iar.sn),{ isLoon: isLoon, isSurge: isSurge } = $substore.env, dns = iar.dnsjx,target = isLoon ? "Loon" : isSurge ? "Surge" : undefined,keypr= "peedtest";
let cd = iar.cd ? iar.cd : 460, timeout = iar.timeout ? iar.timeout : 2000, writet = "", innum = 1728e5, loontrue = false, onen = false, Sue = false
// 重试次数：默认 2 次；同步场景可传 re=0，避免每批被慢节点拖到超过 Loon 的等待上限
const maxRE = (() => {
  if (iar.re === undefined || iar.re === null || String(iar.re).trim() === '') return 2;
  const n = Number(iar.re);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 2;
})();
// 总耗时预算（毫秒）：给同步请求留出在 Loon 放弃脚本（约 20 秒）前返回的余量。
// 预算用完后，剩下没查的节点保留原名（不查询、不写失败缓存），下次运行再接着查。
// 不传默认 7000（Loon 同步场景安全值）；传 0 = 不限时（适合 Surge 或手动预览）。
const budget = (() => {
  if (iar.budget === undefined || iar.budget === null || String(iar.budget).trim() === '') return 7000;
  const n = Number(iar.budget);
  return Number.isFinite(n) && n > 0 ? n : 0;
})();
let deadlineAt = Infinity;
// 每次查询的实际超时必须受剩余预算约束，否则单个慢查询会把总时长拖过预算
const effTimeout = () => Math.max(200, Math.min(timeout, deadlineAt - Date.now()));
// 缓存有效期改用 $substore 自己的持久化接口：key 带 "#" 时，Surge/Loon 仍然落到 $persistentStore，
// Node 后端则落到 root.json。原来直接用 $persistentStore，在 Node 后端上脚本一加载就会因未定义而崩溃。
const keyp = "3.s",EXPIRATION_KEY = "#sub-store-csr-expiration-time";
if (min !== "") {
  Sue = true;
  innum = parseInt(min, 10) * 6e4;
  writet = $.write(JSON.stringify(innum), EXPIRATION_KEY);
} else if (h !== "") {
  Sue = true;
  innum = parseInt(h, 10) * 36e5;
  writet = $.write(JSON.stringify(innum), EXPIRATION_KEY);
} else {
  writet = $.write(JSON.stringify(innum), EXPIRATION_KEY);
}
let TIMEDKEY = $.read(EXPIRATION_KEY);
// 信息节点关键词：与 rename.js 的 INVALID_LABELS 同源，改动时两边对照。
// 这里保留了 cname.js 原来多出来的词（邀请、返利、循环等）；不收容易误判正常节点名的
// next/left/support/group/群，也不收旧版的 \d\s?g（会误删「香港 5G」这类节点）
const INVALID_LABELS = [
  "(?:套餐|到期|过期|已用|剩余|有效|版本|失联|官网|官方|网址|网站|官址|备用|客服|获取|订阅|流量|下次|联系|邮箱|工单|拉取|邀请|返利|循环|禁止|使用|国内|国际|国外|贩卖|倒卖|防止)",
  "(?:\\b(?:plans?|expir\\w*|used|totals?|valid\\w*|official|websites?|backups?|subscription|traffic|contacts?|emails?|use|tickets?)\\b|⏳|📅)",
  "(?:https?://|t\\.me/)"
];
const invalidRegs = INVALID_LABELS.map(pattern => new RegExp(pattern, "i"));

// 倍率解析与 rename.js 同源：支持上标（ˣ²）、前缀（x0.2）、数字在前（0.5x / 3倍）；
// cname 额外保留了旧版就支持的「倍率2」「倍率 2」写法，改动时两边对照
const RATE_LABELS = [
  { num: "1", alias: ["ˣ¹", "¹ˣ"] },
  { num: "2", alias: ["ˣ²", "²ˣ"] },
  { num: "3", alias: ["ˣ³", "³ˣ"] },
  { num: "4", alias: ["ˣ⁴", "⁴ˣ"] },
  { num: "5", alias: ["ˣ⁵", "⁵ˣ"] },
  { num: "6", alias: ["ˣ⁶", "⁶ˣ"] },
  { num: "7", alias: ["ˣ⁷", "⁷ˣ"] },
  { num: "8", alias: ["ˣ⁸", "⁸ˣ"] },
  { num: "9", alias: ["ˣ⁹", "⁹ˣ"] },
  { num: "10", alias: ["ˣ¹⁰", "¹⁰ˣ"] },
  { num: "20", alias: ["ˣ²⁰", "²⁰ˣ"] },
  { num: "30", alias: ["ˣ³⁰", "³⁰ˣ"] },
  { num: "40", alias: ["ˣ⁴⁰", "⁴⁰ˣ"] },
  { num: "50", alias: ["ˣ⁵⁰", "⁵⁰ˣ"] },
];
// 上标写法按别名长度降序匹配，避免「ˣ²⁰」被「ˣ²」抢先读成 2
const RATE_MATCHERS = RATE_LABELS.map(rate => {
  const aliases = rate.alias.filter(Boolean);
  return {
    num: Number(rate.num),
    res: aliases.map(alias => new RegExp(alias, "iu")),
    len: Math.max(...aliases.map(alias => alias.length))
  };
}).sort((a, b) => b.len - a.len);

function matchRateLabel(nodeName) {
  if (nodeName == null) return null;
  nodeName = String(nodeName);
  for (const rate of RATE_MATCHERS) {
    for (const re of rate.res) {
      if (re.test(nodeName)) return rate.num;
    }
  }
  // 数字紧跟倍率符号：0.5x / 2x / 3倍（先于其它写法，避免「0.5x 04」被读成 4）
  let m = nodeName.match(/(\d+(?:\.\d+)?)[×xX倍]/);
  if (m) return Number(m[1]);
  // 倍率符号紧跟数字：x0.2 / ×1.5；符号前不能是字母或数字
  m = nodeName.match(/(?:^|[^A-Za-z0-9])[×xX](\d+(?:\.\d+)?)/);
  if (m) return Number(m[1]);
  // 数字与符号之间有空格：2 x；符号后不能再跟数字，排除「01 x2」
  m = nodeName.match(/(\d+(?:\.\d+)?)\s+[×xX倍](?!\s*\d)/);
  if (m) return Number(m[1]);
  // 旧版 cname 就支持的写法：倍率2 / 倍率:2 / 倍率 2（rename.js 没有这条）
  m = nodeName.match(/倍率\s*[:：]?\s*(\d+(?:\.\d+)?)/);
  if (m) return Number(m[1]);
  return null;
}
// const regexArray = [/\u6e38\u620f|game/i];
// const valueArray = ["Game"];
async function operator(e) {
  if(e.length < 1) {
    $.notify("CNAME","订阅无节点","");
    return e;}
//   let cs = 0;
  const startTime = new Date();
  // 落地查询必须把请求经由节点发出去，才能拿到节点的真实出口 IP。
  // 只有 Surge 和 Loon 支持这个能力；Node 后端会忽略节点参数、从服务器自己发出去，
  // 查到的落地是服务器所在地，节点会被静默改成错误的名字，所以这里直接报错并原样返回节点。
  const support = isLoon || isSurge;
  if (!support) {
    const noSupportMsg = "NCNAME: 落地查询需要经由节点发起请求, 当前 Sub-Store 环境不支持, 已保留节点原名";
    $.error(noSupportMsg);
    if (!offtz) $.notify("NCNAME", "当前环境不支持落地查询", noSupportMsg);
    return e;
  }
  if (typeof scriptResourceCache === "undefined") {
    klog("\nNCNAME: SubStore 未更新 Version 2.14+,\n查看脚本说明\nhttps://github.com/Keywos/rule/raw/main/cname.js");
    if (target == "Surge") {
      $.notify("NCNAME Sub-Store 未更新 Version 2.14+","","请点击或查看klog查看脚本说明安装对应版本",{"open-url": "https://github.com/Keywos/rule/raw/main/Sub-Store/Sub-Store.sgmodule",});
    } else if (target == "Loon") {
      $.notify("NCNAME Sub-Store 未更新 Version 2.14+ ","","请点击安装插件, 或查看klog安装对应版本, 并关闭原本的substore",{"open-url": "loon://import?plugin=https://gitlab.com/lodepuly/vpn_tool/-/raw/main/Tool/Loon/Plugin/Sub-Store.plugin"});
    }
    return e;
  }
  // link 模式下从 URL 解析出的参数都是字符串，直接用会让 i += bs 变成字符串拼接
  // （0 + "16" 得到 "016"，下一批 slice 的终点变成 "01616"），分批数量就乱了
  var bs = parseInt(iar.bs, 10) || 8;
  const ein = e.length;
  deadlineAt = budget > 0 ? Date.now() + budget : Infinity;
/**
 * delog()  debug:boolean  console.log
 * klog()  console.log
 */

  klog(`开始处理节点: ${ein} 个`);
  klog(`批处理节点数: ${bs} 个`);

  klog(`设定api超时: ${zhTime(timeout)}`);
  klog(`有缓api超时: ${zhTime(cd)}`);
  if (clear) e = e.filter((item) => !invalidRegs.some(reg => reg.test(item.name)));
  let o = 0,Pushtd = "",intimed = "",stops = false,rere=false;
  //   do {
    while (o < e.length && !stops) {
      const batchs = e.slice(o, o + 1);
      await Promise.all(
        batchs.map(async (pk) => {
          try {
            const inss = new Map();
            const id = getid(pk);
            if (inss.has(id)) {
              return inss.get(id);
            }
            const cacheds = scriptResourceCache.get(id);
            if (cacheds) {
              if (!onen) {
                // 原来这里会把后续所有请求的超时改成 cd(默认 460ms)，
                // 经节点查询落地本来就慢，超时被压到 460ms 会导致大量节点查询失败、被 removels 删掉
                onen = true;
                stops = true;
              }
              const readt = scriptResourceCache.gettime(id);
              let nt = new Date().getTime();
              let timedPush = "";
              if (target == "Loon") {
                let loontd = "";
                const loonkkk={"1分钟":6e4,"5分钟":3e5,"10分钟":6e5,"30分钟":18e5,"1小时":36e5,"2小时":72e5,"3小时":108e5,"6小时":216e5,"12小时":432e5,"24小时":864e5,"48小时":1728e5,"72小时":2592e5,参数传入:"innums"};
                intimed = $.read("#节点缓存有效期");
                loontd = loonkkk[intimed] || 1728e5;
                if (loontd == "innums") {
                  loontd = innum;
                }
                timedPush = zhTime(
                  parseInt(readt, 10) - nt + parseInt(loontd, 10)
                );
              } else if (target === "Surge" && Sue) {
                timedPush = zhTime(
                  parseInt(readt, 10) - nt + parseInt(innum, 10)
                );
              } else {
                timedPush = zhTime(
                  parseInt(readt, 10) - nt + parseInt(TIMEDKEY, 10)
                );
              }
              Pushtd = `, ${timedPush}后过期 \n`;
            }
          } catch (err) {}
        })
      );
      o += 1;
    }
    if (!onen && !offtz) $.notify("CNAME", `开始处理节点: ${ein} 个 批处理数量: ${bs} 个`, "耐心等待, 请勿重复点击预览...");
    // 并发池：任何节点完成后立刻让下一个节点补位，不再整批等最慢的那个；慢节点不会拖住整批
    let nextIdx = 0;
    let done = 0;
    let budgetSkipped = 0;
    const processNode = async (pk) => {
      try {
        let keyover = [], Yserver = pk.server,luodi = "",inQcip = "",nxx = "",adflag = "",
         OGame="",Oisp="",Oispflag="",Osh="", Oct="",zhi = "",yuanisp ="",
         isCN = false,v4 = false, v6 = false, isNoAli = false;
        // 下面 case "keyn" 分支要重新给 inServer 赋值，声明成 const 会在赋值时抛 TypeError，
        // 错误又被外层 catch 吞掉，导致这类节点拿不到 qc 字段、最后被 removels 悄悄删掉。
        let inServer = await AliD(Yserver);
        delog(inServer)
        switch (inServer) { // 入口 server
          case "keyn":
            isNoAli = true;
            inServer = Yserver;
            break;
          default:
            pk.keyrk = inServer;
            if (!isNoAli) {
              if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(inServer)) {
                v4 = true;
              } else if (/^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/.test(inServer)) {
                v6 = true;
              }
            }
            break;
        }

        const outip = await OUTIA(pk);
        let {country:outUsq, countryCode:outUs, city:outCity, query:outQuery, isp:outisp} = outip;//落地
        if (yisp) {
            yuanisp = FGFS+outisp
        };
        debug && (pk.keyoutld = outip);
        delog("落地信息 " + JSON.stringify(outip))

        luodi = (outUsq === "中国") ? outCity : (yw ? outUs : (COUNTRY_ZH[outUs] || outUsq));
        const isDerived = !!outip._cnameFallback;
        let btip = !isDerived && outQuery !== inServer

        if (btip) {
          if (!isNoAli || v4) {
            const spkey = await SPEC(inServer);//入口国内api查询
            let {country:inSpCn,regionName:inSpSheng,city:inSpCity,isp:inSpIsp,ip:inSpIp} = spkey;//入口speedapi

            debug && (pk.keyinsp = spkey);
            isCN = inSpCn === "中国";

            const keycm = {电信:"🅳", 联通:"🅻", 移动: "🆈",广电:"🅶"};
            if (isCN){
                debug && (pk.keyinsp = spkey)
                delog("国内入口 " + JSON.stringify(spkey));
                inQcip = inSpIp;
                if(iisp && flag){
                    inSpIsp=inSpIsp.replace(/中国/g, "")
                    flag && (Oispflag = keycm.hasOwnProperty(inSpIsp) ? keycm[inSpIsp] : "🅲");
                } else if(iisp){
                    Oisp = /电信|联通|移动|广电/.test(inSpIsp) ? inSpIsp.replace(/中国/g, "") : "企业";
                }
                (inSpSheng === inSpCity) && (inSpCity = "");

                if (sheng && city){
                  Osh = inSpSheng;Oct = inSpCity
                } else if (sheng){
                  Osh = inSpSheng;
                } else if (city){
                  Oct = inSpCity ? inSpCity : inSpSheng;
                }

            }    
          }    

          if (isNoAli || v6 || !isCN) {
                const inip = await INIA(Yserver);//ipapi入口
                let {country: inUsq, city: inCity, query: inQuery, regionName: inIpSh} = inip;
                debug && (pk.keyinipapi = inip);
                delog("ipapi入口 " + JSON.stringify(inip));
                inQcip = inQuery; //去重ip
                if (inUsq === "中国") {
                    // inCity === inUs ? (incity=inCity) 
                    (/[a-zA-Z]/.test(inCity)) && (inCity = inIpSh);
                    (inCity === inIpSh) && (inIpSh="");
                    if (sheng && city){
                      Osh = inIpSh;Oct = inCity;
                    } else if (sheng){
                      Osh = inIpSh;
                    } else if (city){
                      Oct = inCity ? inCity : inIpSh;
                    }
                    // 运营商 未知
                    flag && (Oispflag = "🅲");

                } else {
                    if(inQuery === outQuery){
                        flag && (Oispflag = "🆉");
                        (sheng || city || iisp) && (zhi  = "直连");
                    } else if (yuan){
                        flag && (Oispflag = "🅲");
                        (sheng || city || iisp) && (zhi  = inUsq);
                    } else {
                        flag && (Oispflag = "🆇");
                        (sheng || city || iisp) && (zhi  = "境外");
                    }
                }
          }
        } else if (!isDerived) {
          flag && (Oispflag = "🆉");
          (sheng || city || iisp) && (zhi  = "直连");
        }

        flag && (adflag = getflag(outUs));
        game && (OGame = /game|游戏/i.test(pk.name) ? (flag ? "🎮" : FGF+"Game") : OGame);
        if (bl) {
          const rate = matchRateLabel(pk.name);
          if (rate) {
            nxx = FGF + rate + "×";
          }
        }

        // regexArray.forEach((regex, index) => {if (regex.test(pk.name)) {rename = valueArray[index];}});
        // 原来这里直接改共享的 FGF，多个节点并发处理时会互相覆盖，导致倍率前的空格时有时无；
        // 改成每个节点自己算：没有入口参数时不显示入口那一侧的标识和分隔符
        const hasEntry = !!(iisp || city || sheng);
        if (!hasEntry) Oispflag = "";

        keyover = keyover.concat(
            firstN ? firstN + " " : "", Oispflag,Osh,Oct,Oisp,zhi,hasEntry ? FGF : "",adflag,adflag ? " " : "",luodi,OGame,nxx,yuanisp
            ).filter(ki => ki !== "");
            // delog(keyover)
        const overName = keyover.join("");
        // delog(overName)
        dns && (pk.server = inQcip);
        pk.name = overName;
        pk.qc = inQcip + outQuery;
      } catch (err) {
        // 处理失败（含预算用尽/入口解析失败）的节点：名字里带国家关键词也按关键词改名，避免停留在原名+序号；
        // 名字里没有关键词的才保留原名，避免被 removels 当无效节点静默删掉
        const origName = pk.name;
        const hit = matchCountryByName(origName);
        if (hit) {
          pk.name = hit.zh;
          pk.qc = "derived:" + (pk.server || "") + ":" + (pk.port || "") + "#" + (origName || "");
        } else {
          pk.qc = "keep:" + pk.name + "|" + (pk.server || "") + ":" + (pk.port || "");
        }
        if (Date.now() >= deadlineAt || /budget/i.test(String((err && err.message) || err))) budgetSkipped++;
      }
    };
    const runWorker = async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= e.length) break;
        await processNode(e[idx]);
        done++;
        if (done % bs === 0 || done === e.length) klog(`处理进度${done}/${ein}`);
      }
    };
    await Promise.all(
      Array.from({ length: Math.max(1, Math.min(bs, e.length)) }, runWorker)
    );
    if (budgetSkipped > 0) klog(`时间预算已到，跳过 ${budgetSkipped} 个需要联网查询的节点（保留原名、未写失败缓存）`);
    // cs++;
    e = removels(e);
//     rere = e.length < ein * 0.2 || false;
//     (rere && cs === 1) && (cd = timeout,await sleep(50));
//   } while (rere && cs < 2);
//   cs < 3 && (klog("任务执行次数: " + cs));
  e = removeqc(e);
  e = jxh(e);
  // if (firstN !== "") {e.forEach((pk) => {pk.name = firstN + " " + pk.name;});}
  numone && (e = onee(e));
  let eout = e.length;
  const endTime = new Date();
  const timeDiff = endTime.getTime() - startTime.getTime();
  if (dns) {
    klog(`dns解析后共: ${eout} 个`);
  }
  apiRead > 0 ? klog(`读取api缓存: ${apiRead} 个`) : null;
  apiw > 0 ? klog(`写入api缓存: ${apiw} 个`) : null;
  klog(`处理完后剩余: ${eout} 个`);
  if (target == "Loon") {
    klog("缓存过期时间: " + intimed + ", 还剩" + Pushtd.replace(/,|\n/g, ""));
  } else {
    klog("缓存过期时间: " +zhTime(TIMEDKEY) +", 还剩" +Pushtd.replace(/,|\n/g, ""));
  }
  klog(`此方法总用时: ${zhTime(timeDiff)}\n----For New CNAME----`);
  const readklog = apiRead ? `读取缓存:${apiRead} ` : "";
  const writeklog = apiw ? `写入缓存:${apiw}, ` : "";
  const Push = (eout === ein && eout === 0) ? "" : (eout === ein ? "全部通过测试, " : "去除无效节点后有" + eout + "个, ");
  if (!offtz) {$.notify(
      `${tzname}共${ein}个节点`,
      "",
      `${writeklog}${readklog}${Pushtd}${Push}用时:${zhTime(timeDiff)}`
      );}
  return e;
}

function getflag(e) {
  const t = e
    .toUpperCase()
    .split("")
    .map((e) => 127397 + e.charCodeAt());
  return String.fromCodePoint(...t).replace(/🇹🇼/g, "🇨🇳");
}
function sleep(e) {
  return new Promise((t) => setTimeout(t, e));
}

let apiRead = 0,apiw = 0;
// 查询失败的节点也记一段短期失败缓存（2 小时），过期后会再重试：否则每次生成/同步都会对坏节点重查上百个请求，把 Loon 的脚本请求队列占满，后面的 Gist 上传会被拖到超时
const FAIL_CACHE_TTL = 2 * 60 * 60 * 1000;
// countryCode -> 标准中文名（取自 rename.js 的国家表，保持一致；用于修正 ip-api 偶发的英文/生僻译名，如 South Korea、德意志联邦共和国）
const COUNTRY_ZH = {"HK":"香港","US":"美国","TW":"台湾","JP":"日本","KR":"韩国","SG":"新加坡","IN":"印度","TH":"泰国","AE":"阿联酋","MY":"马来西亚","ID":"印度尼西亚","GB":"英国","DE":"德国","FR":"法国","CH":"瑞士","TR":"土耳其","AU":"澳大利亚","NZ":"新西兰","BY":"白俄罗斯","RU":"俄罗斯","AF":"阿富汗","AX":"奥兰群岛","AL":"阿尔巴尼亚","DZ":"阿尔及利亚","AD":"安道尔","AO":"安哥拉","AR":"阿根廷","AM":"亚美尼亚","AT":"奥地利","AZ":"阿塞拜疆","BH":"巴林","BD":"孟加拉","BB":"巴巴多斯","BE":"比利时","BZ":"伯利兹","BJ":"贝宁","BM":"百慕达","BT":"不丹","BO":"玻利维亚","BA":"波斯尼亚和黑塞哥维那","BW":"博茨瓦纳","BR":"巴西","VG":"英属维京群岛","BN":"文莱","BG":"保加利亚","BF":"布基纳法索","BI":"布隆迪","KH":"柬埔寨","CM":"喀麦隆","CA":"加拿大","CV":"佛得角","KY":"开曼群岛","CF":"中非共和国","TD":"乍得","CL":"智利","CO":"哥伦比亚","KM":"科摩罗","CD":"刚果(金)","CG":"刚果(布)","CR":"哥斯达黎加","CI":"科特迪瓦","HR":"克罗地亚","CU":"古巴","CW":"库拉索","CY":"塞浦路斯","CZ":"捷克","DK":"丹麦","DJ":"吉布提","DO":"多米尼加","EC":"厄瓜多尔","EG":"埃及","SV":"萨尔瓦多","GQ":"赤道几内亚","ER":"厄立特里亚","EE":"爱沙尼亚","SZ":"斯威士兰","ET":"埃塞俄比亚","FO":"法罗群岛","FJ":"斐济","FI":"芬兰","GA":"加蓬","GM":"冈比亚","GE":"格鲁吉亚","GH":"加纳","GI":"直布罗陀","GR":"希腊","GL":"格陵兰","GU":"关岛","GT":"危地马拉","PG":"巴布亚新几内亚","GN":"几内亚","GY":"圭亚那","HT":"海地","HN":"洪都拉斯","HU":"匈牙利","IS":"冰岛","IR":"伊朗","IQ":"伊拉克","IE":"爱尔兰","IM":"马恩岛","IL":"以色列","IT":"意大利","JM":"牙买加","JO":"约旦","KZ":"哈萨克斯坦","KE":"肯尼亚","KW":"科威特","KG":"吉尔吉斯斯坦","LA":"老挝","LV":"拉脱维亚","LB":"黎巴嫩","LS":"莱索托","LR":"利比里亚","LY":"利比亚","LI":"列支敦士登","LT":"立陶宛","LU":"卢森堡","MO":"澳门","MK":"北马其顿","MG":"马达加斯加","MW":"马拉维","MV":"马尔代夫","SO":"索马里","ML":"马里","MT":"马耳他","MH":"马绍尔群岛","MR":"毛里塔尼亚","MU":"毛里求斯","MX":"墨西哥","FM":"密克罗尼西亚","MD":"摩尔多瓦","MC":"摩纳哥","MN":"蒙古","ME":"黑山","MA":"摩洛哥","MZ":"莫桑比克","MM":"缅甸","NA":"纳米比亚","NP":"尼泊尔","NL":"荷兰","NI":"尼加拉瓜","NE":"尼日尔","NG":"尼日利亚","KP":"朝鲜","NO":"挪威","OM":"阿曼","PK":"巴基斯坦","PW":"帕劳","PS":"巴勒斯坦","PA":"巴拿马","PY":"巴拉圭","PE":"秘鲁","PH":"菲律宾","PL":"波兰","PT":"葡萄牙","PR":"波多黎各","QA":"卡塔尔","RE":"留尼汪","RO":"罗马尼亚","RW":"卢旺达","SM":"圣马力诺","KN":"圣基茨和尼维斯","LC":"圣卢西亚","VC":"圣文森特和格林纳丁斯","SA":"沙特阿拉伯","SN":"塞内加尔","RS":"塞尔维亚","SC":"塞舌尔","SL":"塞拉利昂","SK":"斯洛伐克","SI":"斯洛文尼亚","SB":"所罗门群岛","ZA":"南非","SS":"南苏丹","ES":"西班牙","LK":"斯里兰卡","SD":"苏丹","SR":"苏里南","SE":"瑞典","SY":"叙利亚","TJ":"塔吉克斯坦","TZ":"坦桑尼亚","TL":"东帝汶","TG":"多哥","TO":"汤加","TT":"特立尼达和多巴哥","TN":"突尼斯","TM":"土库曼斯坦","VI":"美属维京群岛","UG":"乌干达","UA":"乌克兰","UY":"乌拉圭","UZ":"乌兹别克斯坦","VU":"瓦努阿图","VA":"梵蒂冈","VE":"委内瑞拉","VN":"越南","EH":"西撒哈拉","YE":"也门","ZM":"赞比亚","ZW":"津巴布韦"};
const COUNTRY_KEYWORDS = [["圣文森特和格林纳丁斯","St Vincent and the Grenadines","VC"],["中非共和国","Central African Republic","CF"],["波斯尼亚和黑塞哥维那","Bosnia and Herzegovina","BA"],["英属维京群岛","British Virgin Islands","VG"],["阿联酋","United Arab Emirates","AE"],["特立尼达和多巴哥","Trinidad and Tobago","TT"],["美属维京群岛","U.S. Virgin Islands","VI"],["多米尼加","Dominican Republic","DO"],["圣基茨和尼维斯","St Kitts and Nevis","KN"],["刚果(布)","Congo-Brazzaville","CG"],["赤道几内亚","Equatorial Guinea","GQ"],["巴布亚新几内亚","Papua New Guinea","PG"],["马绍尔群岛","Marshall Islands","MH"],["北马其顿","North Macedonia","MK"],["所罗门群岛","Solomon Islands","SB"],["英国","United Kingdom","GB"],["开曼群岛","Cayman Islands","KY"],["刚果(金)","Congo-Kinshasa","CD"],["捷克","Czech Republic","CZ"],["西撒哈拉","Western Sahara","EH"],["美国","United States","US"],["科特迪瓦","Côte d'Ivoire","CI"],["法罗群岛","Faroe Islands","FO"],["列支敦士登","Liechtenstein","LI"],["布基纳法索","Burkina Faso","BF"],["沙特阿拉伯","Saudi Arabia","SA"],["塞拉利昂","Sierra Leone","SL"],["南非","South Africa","ZA"],["土库曼斯坦","Turkmenistan","TM"],["韩国","South Korea","KR"],["瑞士","Switzerland","CH"],["新西兰","New Zealand","NZ"],["阿富汗","Afghanistan","AF"],["萨尔瓦多","El Salvador","SV"],["马恩岛","Isle of Man","IM"],["荷兰","Netherlands","NL"],["朝鲜","North Korea","KP"],["菲律宾","Philippines","PH"],["波多黎各","Puerto Rico","PR"],["南苏丹","South Sudan","SS"],["东帝汶","Timor-Leste","TL"],["奥兰群岛","Ahvenanmaa","AX"],["阿塞拜疆","Azerbaijan","AZ"],["孟加拉","Bangladesh","BD"],["佛得角","Cabo Verde","CV"],["哥斯达黎加","Costa Rica","CR"],["哈萨克斯坦","Kazakhstan","KZ"],["吉尔吉斯斯坦","Kyrgyzstan","KG"],["卢森堡","Luxembourg","LU"],["马达加斯加","Madagascar","MG"],["毛里塔尼亚","Mauritania","MR"],["密克罗尼西亚","Micronesia","FM"],["黑山","Montenegro","ME"],["莫桑比克","Mozambique","MZ"],["圣马力诺","San Marino","SM"],["塞舌尔","Seychelles","SC"],["塔吉克斯坦","Tajikistan","TJ"],["乌兹别克斯坦","Uzbekistan","UZ"],["香港","Hong Kong","HK"],["新加坡","Singapore","SG"],["印度尼西亚","Indonesia","ID"],["澳大利亚","Australia","AU"],["阿根廷","Argentina","AR"],["直布罗陀","Gibraltar","GI"],["格陵兰","Greenland","GL"],["危地马拉","Guatemala","GT"],["立陶宛","Lithuania","LT"],["毛里求斯","Mauritius","MU"],["尼加拉瓜","Nicaragua","NI"],["巴勒斯坦","Palestine","PS"],["斯里兰卡","Sri Lanka","LK"],["委内瑞拉","Venezuela","VE"],["泰国","Thailand","TH"],["马来西亚","Malaysia","MY"],["巴巴多斯","Barbados","BB"],["博茨瓦纳","Botswana","BW"],["保加利亚","Bulgaria","BG"],["柬埔寨","Cambodia","KH"],["喀麦隆","Cameroon","CM"],["哥伦比亚","Colombia","CO"],["吉布提","Djibouti","DJ"],["斯威士兰","Eswatini","SZ"],["埃塞俄比亚","Ethiopia","ET"],["洪都拉斯","Honduras","HN"],["马尔代夫","Maldives","MV"],["蒙古","Mongolia","MN"],["巴基斯坦","Pakistan","PK"],["巴拉圭","Paraguay","PY"],["葡萄牙","Portugal","PT"],["圣卢西亚","St Lucia","LC"],["斯洛伐克","Slovakia","SK"],["斯洛文尼亚","Slovenia","SI"],["苏里南","Suriname","SR"],["坦桑尼亚","Tanzania","TZ"],["津巴布韦","Zimbabwe","ZW"],["德国","Germany","DE"],["白俄罗斯","Belarus","BY"],["阿尔巴尼亚","Albania","AL"],["阿尔及利亚","Algeria","DZ"],["安道尔","Andorra","AD"],["亚美尼亚","Armenia","AM"],["奥地利","Austria","AT"],["巴林","Bahrain","BH"],["比利时","Belgium","BE"],["百慕达","Bermuda","BM"],["玻利维亚","Bolivia","BO"],["布隆迪","Burundi","BI"],["科摩罗","Comoros","KM"],["克罗地亚","Croatia","HR"],["库拉索","Curacao","CW"],["丹麦","Denmark","DK"],["厄瓜多尔","Ecuador","EC"],["厄立特里亚","Eritrea","ER"],["爱沙尼亚","Estonia","EE"],["芬兰","Finland","FI"],["格鲁吉亚","Georgia","GE"],["匈牙利","Hungary","HU"],["冰岛","Iceland","IS"],["爱尔兰","Ireland","IE"],["牙买加","Jamaica","JM"],["黎巴嫩","Lebanon","LB"],["莱索托","Lesotho","LS"],["利比里亚","Liberia","LR"],["索马里","Somalia","SO"],["摩尔多瓦","Moldova","MD"],["摩洛哥","Morocco","MA"],["缅甸","Myanmar","MM"],["纳米比亚","Namibia","NA"],["尼日利亚","Nigeria","NG"],["留尼汪","Réunion","RE"],["罗马尼亚","Romania","RO"],["塞内加尔","Senegal","SN"],["突尼斯","Tunisia","TN"],["乌克兰","Ukraine","UA"],["乌拉圭","Uruguay","UY"],["瓦努阿图","Vanuatu","VU"],["梵蒂冈","Vatican","VA"],["越南","Vietnam","VN"],["台湾","Taiwan","TW"],["法国","France","FR"],["土耳其","Turkey","TR"],["俄罗斯","Russia","RU"],["安哥拉","Angola","AO"],["伯利兹","Belize","BZ"],["不丹","Bhutan","BT"],["巴西","Brazil","BR"],["文莱","Brunei","BN"],["加拿大","Canada","CA"],["塞浦路斯","Cyprus","CY"],["冈比亚","Gambia","GM"],["希腊","Greece","GR"],["几内亚","Guinea","GN"],["圭亚那","Guyana","GY"],["以色列","Israel","IL"],["约旦","Jordan","JO"],["科威特","Kuwait","KW"],["拉脱维亚","Latvia","LV"],["马拉维","Malawi","MW"],["墨西哥","Mexico","MX"],["摩纳哥","Monaco","MC"],["挪威","Norway","NO"],["巴拿马","Panama","PA"],["波兰","Poland","PL"],["卢旺达","Rwanda","RW"],["塞尔维亚","Serbia","RS"],["瑞典","Sweden","SE"],["乌干达","Uganda","UG"],["赞比亚","Zambia","ZM"],["日本","Japan","JP"],["印度","India","IN"],["贝宁","Benin","BJ"],["智利","Chile","CL"],["埃及","Egypt","EG"],["加蓬","Gabon","GA"],["加纳","Ghana","GH"],["海地","Haiti","HT"],["意大利","Italy","IT"],["肯尼亚","Kenya","KE"],["利比亚","Libya","LY"],["澳门","Macao","MO"],["马耳他","Malta","MT"],["尼泊尔","Nepal","NP"],["尼日尔","Niger","NE"],["帕劳","Palau","PW"],["卡塔尔","Qatar","QA"],["西班牙","Spain","ES"],["苏丹","Sudan","SD"],["叙利亚","Syria","SY"],["汤加","Tonga","TO"],["也门","Yemen","YE"],["乍得","Chad","TD"],["古巴","Cuba","CU"],["斐济","Fiji","FJ"],["关岛","Guam","GU"],["伊朗","Iran","IR"],["伊拉克","Iraq","IQ"],["老挝","Laos","LA"],["马里","Mali","ML"],["阿曼","Oman","OM"],["秘鲁","Peru","PE"],["多哥","Togo","TG"]];
// 名字里带国家/地区关键词时先按名字识别（国家名按长度降序，避免「印度」抢在「印度尼西亚」前）
function matchCountryByName(name) {
  const n = String(name || "");
  if (!n) return null;
  const lo = n.toLowerCase();
  for (const [zh, en, code] of COUNTRY_KEYWORDS) {
    if (zh && n.indexOf(zh) >= 0) return { code: code, zh: zh };
    if (en && lo.indexOf(en.toLowerCase()) >= 0) return { code: code, zh: zh };
  }
  return null;
}
const isFailedCache = (v) => !!(v && v.__cnameFailed);
const markFailedCache = (key, error) => {
  try {
    scriptResourceCache.set(key, { __cnameFailed: true, msg: String((error && error.message) || error || 'failed') }, FAIL_CACHE_TTL);
  } catch (e) {}
};
// 预算耗尽不算真的失败：不写失败缓存，下次运行还能重试
const cacheFailed = (key, error) => {
  // 预算耗尽导致的失败不算真的失败，不写失败缓存，下次运行还能重试
  if (Date.now() >= deadlineAt || /budget/i.test(String((error && error.message) || error))) return;
  markFailedCache(key, error);
};
const outipApi = new Map();
// 兜底命名：节点名带国家/地区关键词优先；否则用入口 IP 归属地（直连 ip-api 按 IP 查，不经节点）
async function deriveCountry(e) {
  const hit = matchCountryByName(e && e.name);
  if (hit) {
    return {
      status: "success", country: hit.zh, countryCode: hit.code, city: "",
      query: `${(e && e.server) || ""}:${(e && e.port) || ""}#${(e && e.name) || ""}`, isp: "", _cnameFallback: true
    };
  }
  if (Date.now() >= deadlineAt) return null;
  try {
    const ip = await AliD(e && e.server);
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(String(ip))) return null;
    if (Date.now() >= deadlineAt) return null;
    const t2 = effTimeout();
    const resp = await Promise.race([
      $.http.get({ url: `http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,message,country,countryCode,city,query,isp`, timeout: t2 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), t2 + 100))
    ]);
    const d = JSON.parse(resp.body);
    if (d && d.status === "success") {
      return {
        status: "success", country: d.country, countryCode: d.countryCode, city: d.city || "",
        query: `${ip}#${(e && e.name) || ""}`, isp: d.isp || "", _cnameFallback: true
      };
    }
  } catch (err) {}
  return null;
}

async function OUTIA(e) {
  const t = getid(e);

  if (outipApi.has(t)) return outipApi.get(t);
  
  const cached = scriptResourceCache.get(t);
  if (cached) {
    if (isFailedCache(cached)) throw new Error(cached.msg || 'cached failure');
    apiRead++;
    return cached;
  }
        const url = `http://ip-api.com/json?lang=zh-CN&fields=status,message,country,countryCode,city,query,isp`;

    // 备用通道：经节点访问 ipify 取出口 IP（不依赖 ip-api 经节点能通），再直连 ip-api 按 IP 查归属（返回字段与主通道一致）
    const fallbackOut = async () => {
      if (Date.now() >= deadlineAt) return null;
      let fr;
      try { fr = ProxyUtils.produce([e], target); } catch (err) { return null; }
      const t1 = Math.max(200, Math.min(1500, effTimeout()));
      let exitIp;
      try {
        const resp = await Promise.race([
          $.http.get({ url: "http://api.ipify.org", node: fr, timeout: t1 }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), t1 + 100))
        ]);
        exitIp = String((resp && resp.body) || "").trim();
      } catch (err) { return null; }
      if (!/^[0-9a-fA-F:.]{3,45}$/.test(exitIp)) return null;
      if (Date.now() >= deadlineAt) return null;
      const t2 = effTimeout();
      try {
        const resp2 = await Promise.race([
          $.http.get({ url: `http://ip-api.com/json/${encodeURIComponent(exitIp)}?lang=zh-CN&fields=status,message,country,countryCode,city,query,isp`, timeout: t2 }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), t2 + 100))
        ]);
        const data2 = JSON.parse(resp2.body);
        if (data2 && data2.status === "success") return data2;
      } catch (err) {}
      return null;
    };

    const getHttp = async (reTry) => {
      try {
        if (Date.now() >= deadlineAt) throw new Error("budget exhausted");
        let r = ProxyUtils.produce([e], target);
        const tmo = effTimeout();
        const response = await Promise.race([
          $.http.get({ url:url, node: r, "policy-descriptor": r, timeout: tmo }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), tmo))
        ]);
        const data = JSON.parse(response.body);
        if (data.status === "success") {
          scriptResourceCache.set(t, data);
          return data;
        } else {
            // 原来写的是 resdata.message，这个变量在本函数里不存在，接口返回失败时会抛 ReferenceError 而不是真实原因
            throw new Error(data.message);
        }
      } catch (error) {
        if (reTry < maxRE && Date.now() < deadlineAt) {
            await sleep(getRandom()); 
            delog(e.name+"-> [outipApi超时查询次数] "+reTry)
            return getHttp(reTry + 1);
        } else {
            try {
              const fb = await fallbackOut();
              if (fb) {
                scriptResourceCache.set(t, fb);
                return fb;
              }
            } catch (err2) {}
            // 实在查不到（节点不可达/长期超时）：按节点名里的国家关键词、再不行按入口 IP 归属地兜底命名，
            // 结果只缓存 20 分钟，节点恢复后下次查询会用真实落地覆盖
            try {
              const derived = await deriveCountry(e);
              if (derived) {
                scriptResourceCache.set(t, derived, 20 * 60 * 1000);
                return derived;
              }
            } catch (err3) {}
            cacheFailed(t, error);
            throw error;
        }
      }
    };
  
    const resGet = new Promise((resolve, reject) => {
      if (cd < 1 && onen) return reject(new Error("cache miss"));

      getHttp(1)
        .then((data) => {
          apiw++;
          resolve(data);
        })
        .catch(reject);  
    });

    outipApi.set(t, resGet);
    return resGet;
  
}

const ali = new Map();
async function AliD(e) {
    const ti =/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$|^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/.test(e);
    if (ti) return e;
    
    const t = getaliid(e);
    if (ali.has(t)) return ali.get(t);

    const cached = scriptResourceCache.get(t);
    if (cached) {
      if (isFailedCache(cached)) throw new Error(cached.msg || 'cached failure');
      return cached;
    }

        const url = `http://223.5.5.5/resolve?name=${e}&type=A&short=1`;

    const getHttp = async (reTry) => {
      try {
          if (Date.now() >= deadlineAt) throw new Error("budget exhausted");
          const tmo = effTimeout();
          const response = await Promise.race([
          $.http.get({ url: url, timeout: tmo }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), tmo))
        ]);
        const resdata = JSON.parse(response.body);
        if (resdata.length > 0) {
          scriptResourceCache.set(t, resdata[0]);
          return(resdata[0]);
        } else {
          return ("keyn");
        }
      } catch (error) {
        if (reTry < maxRE && Date.now() < deadlineAt) {
          await sleep(getRandom());
          delog(e + " [->Ali超时查询次数] " + reTry);
          return getHttp(reTry + 1);
        } else {
          cacheFailed(t, error);
          throw error;
        }
      }
    };
  
    const resGet = new Promise((resolve, reject) => {
      if (cd < 1 && onen) {
        return reject(new Error("cache miss"));
      } else {
        getHttp(1)
          .then((data) => {
            resolve(data);
          })
          .catch(reject);
      }
    });
    ali.set(t, resGet);
    return resGet;
}

const spapi = new Map();
async function SPEC(e) {
  const n = getspcn(e);

  if (spapi.has(n)) return spapi.get(n);


  const cached = scriptResourceCache.get(n);
  if (cached) {
    if (isFailedCache(cached)) throw new Error(cached.msg || 'cached failure');
    return cached;
  }
  
    const url = `https://api-v${keyp}${keypr}.cn/ip?ip=${e}`;
  const getHttp = async (reTry) => {
    try {
      if (Date.now() >= deadlineAt) throw new Error("budget exhausted");
      const tmo = effTimeout();
      const response = await Promise.race([
        $.http.get({ url: url, timeout: tmo }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), tmo))
      ]);
      const resdata = JSON.parse(response.body);
      delog(resdata);
      if (resdata.data) {
        const { country: e, province: o, city: r, isp: i, ip: c } = resdata.data;
        const a = { country: e, regionName: o, city: r, isp: i, ip: c };
        delog("写入");
        scriptResourceCache.set(n, a);
        return a;
      } else {
        throw new Error(resdata.message);
      }
    } catch (error) {
      if (reTry < maxRE && Date.now() < deadlineAt) {
        await sleep(getRandom());
        delog(e + "-> [SP超时查询次数] " + reTry);
        return getHttp(reTry + 1);
      } else {
        cacheFailed(n, error);
        throw error;
      }
    }
  };
  const resGet = new Promise((resolve, reject) => {
    if (cd < 1 && onen) return reject(new Error("cache miss"));
      getHttp(1)
        .then((data) => {
          resolve(data);
        })
        .catch(reject);
  });
  spapi.set(n, resGet);
  return resGet;
}


const inipApi = new Map();
async function INIA(e) {
   const t = getinid(e);
   if (inipApi.has(t)) return inipApi.get(t);
   
   const cached = scriptResourceCache.get(t);
   if (cached) {
     if (isFailedCache(cached)) throw new Error(cached.msg || 'cached failure');
     return cached;
   }
   
      const url = `http://ip-api.com/json/${e}?lang=zh-CN&fields=status,message,country,city,query,regionName`;
   const getHttp = async (reTry) => {
       try {
         if (Date.now() >= deadlineAt) throw new Error("budget exhausted");
         delog(url)
           const tmo = effTimeout();
           const response = await Promise.race([
             $.http.get({ url:url, timeout: tmo }),
             new Promise((_, reject) => setTimeout(() => reject(new Error("message")), tmo))
           ]);
           const data = JSON.parse(response.body);
           if (data.status === "success") {
             scriptResourceCache.set(t, data);
             return data;
           } else {
             // 同 OUTIA：原来写的是 resdata.message，本函数里不存在，会抛 ReferenceError
             throw new Error(data.message);
           }
         } catch (error) {
           if (reTry < maxRE && Date.now() < deadlineAt) {
             await sleep(getRandom());
             delog(e+"-> [inipApi超时查询次数] "+reTry)
             return getHttp(reTry + 1);
           } else {
             cacheFailed(t, error);
             throw error;
           }
         }
       };
       const resGet = new Promise((resolve, reject) => {
         if (cd < 1 && onen) return reject(new Error("cache miss"));
         
         getHttp(1)
           .then((data) => {
             resolve(data);
           })
           .catch(reject);  
       });
    inipApi.set(t, resGet);
    return resGet; 
}


function getRandom() {
    return Math.floor(Math.random() * (500 - 50 + 1) + 50);

}
function delog(...arg) {
    if(debug){
        console.log('[CNAME] '+arg);
    } 
}

function klog(...arg) {
    console.log('[CNAME] '+ arg);
}

function removels(e) {
  const t = new Set();
  const n = [];
  for (const s of e) {
    if (s.qc && !t.has(s.qc)) {
      t.add(s.qc);
      n.push(s);
    }
  }
  return n;
}

function removeqc(e) {
  const t = new Set();
  const n = [];
  for (const s of e) {
    if (!t.has(s.qc)) {
      t.add(s.qc);
      const e = { ...s };
      delete e.qc;
      n.push(e);
    }
  }
  return n;
}

function jxh(e) {
  const t = e.reduce((e, t) => {
    const n = e.find((e) => e.name === t.name);
    if (n) {
      n.count++;
      n.items.push({
        ...t,
        name: `${t.name}${XHFGF}${n.count.toString().padStart(2, "0")}`,
      });
    } else {
      e.push({
        name: t.name,
        count: 1,
        items: [{ ...t, name: `${t.name}${XHFGF}01` }],
      });
    }
    return e;
  }, []);
  const n = t.flatMap((e) => e.items);
  e.splice(0, e.length, ...n);
  return e;
}
function onee(e) {
  const t = e.reduce((e, t) => {
    const n = t.name.replace(/[^A-Za-z0-9\u00C0-\u017F\u4E00-\u9FFF]+\d+$/, "");
    if (!e[n]) {
      e[n] = [];
    }
    e[n].push(t);
    return e;
  }, {});
  for (const e in t) {
    if (t[e].length === 1 && t[e][0].name.endsWith("01")) {
      const n = t[e][0];
      n.name = e;
    }
  }
  return e;
}
function zhTime(e) {
  e = e.toString().replace(/-/g, "");
  if (e < 1e3) {
    return `${Math.round(e)}毫秒`;
  } else if (e < 6e4) {
    return `${Math.round(e / 1e3)}秒`;
  } else if (e < 36e5) {
    return `${Math.round(e / 6e4)}分钟`;
  } else if (e >= 36e5) {
    return `${Math.round(e / 36e5)}小时`;
  }
}

var MD5=function(e){var t=M(V(Y(X(e),8*e.length)));return t.toLowerCase()};function M(e){for(var t,n="0123456789ABCDEF",s="",o=0;o<e.length;o++)t=e.charCodeAt(o),s+=n.charAt(t>>>4&15)+n.charAt(15&t);return s}function X(e){for(var t=Array(e.length>>2),n=0;n<t.length;n++)t[n]=0;for(n=0;n<8*e.length;n+=8)t[n>>5]|=(255&e.charCodeAt(n/8))<<n%32;return t}function V(e){for(var t="",n=0;n<32*e.length;n+=8)t+=String.fromCharCode(e[n>>5]>>>n%32&255);return t}function Y(e,t){e[t>>5]|=128<<t%32,e[14+(t+64>>>9<<4)]=t;for(var n=1732584193,s=-271733879,o=-1732584194,r=271733878,i=0;i<e.length;i+=16){var c=n,a=s,u=o,m=r;s=md5_ii(s=md5_ii(s=md5_ii(s=md5_ii(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_hh(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_gg(s=md5_ff(s=md5_ff(s=md5_ff(s=md5_ff(s,o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+0],7,-680876936),s,o,e[i+1],12,-389564586),n,s,e[i+2],17,606105819),r,n,e[i+3],22,-1044525330),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+4],7,-176418897),s,o,e[i+5],12,1200080426),n,s,e[i+6],17,-1473231341),r,n,e[i+7],22,-45705983),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+8],7,1770035416),s,o,e[i+9],12,-1958414417),n,s,e[i+10],17,-42063),r,n,e[i+11],22,-1990404162),o=md5_ff(o,r=md5_ff(r,n=md5_ff(n,s,o,r,e[i+12],7,1804603682),s,o,e[i+13],12,-40341101),n,s,e[i+14],17,-1502002290),r,n,e[i+15],22,1236535329),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+1],5,-165796510),s,o,e[i+6],9,-1069501632),n,s,e[i+11],14,643717713),r,n,e[i+0],20,-373897302),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+5],5,-701558691),s,o,e[i+10],9,38016083),n,s,e[i+15],14,-660478335),r,n,e[i+4],20,-405537848),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+9],5,568446438),s,o,e[i+14],9,-1019803690),n,s,e[i+3],14,-187363961),r,n,e[i+8],20,1163531501),o=md5_gg(o,r=md5_gg(r,n=md5_gg(n,s,o,r,e[i+13],5,-1444681467),s,o,e[i+2],9,-51403784),n,s,e[i+7],14,1735328473),r,n,e[i+12],20,-1926607734),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+5],4,-378558),s,o,e[i+8],11,-2022574463),n,s,e[i+11],16,1839030562),r,n,e[i+14],23,-35309556),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+1],4,-1530992060),s,o,e[i+4],11,1272893353),n,s,e[i+7],16,-155497632),r,n,e[i+10],23,-1094730640),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+13],4,681279174),s,o,e[i+0],11,-358537222),n,s,e[i+3],16,-722521979),r,n,e[i+6],23,76029189),o=md5_hh(o,r=md5_hh(r,n=md5_hh(n,s,o,r,e[i+9],4,-640364487),s,o,e[i+12],11,-421815835),n,s,e[i+15],16,530742520),r,n,e[i+2],23,-995338651),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+0],6,-198630844),s,o,e[i+7],10,1126891415),n,s,e[i+14],15,-1416354905),r,n,e[i+5],21,-57434055),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+12],6,1700485571),s,o,e[i+3],10,-1894986606),n,s,e[i+10],15,-1051523),r,n,e[i+1],21,-2054922799),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+8],6,1873313359),s,o,e[i+15],10,-30611744),n,s,e[i+6],15,-1560198380),r,n,e[i+13],21,1309151649),o=md5_ii(o,r=md5_ii(r,n=md5_ii(n,s,o,r,e[i+4],6,-145523070),s,o,e[i+11],10,-1120210379),n,s,e[i+2],15,718787259),r,n,e[i+9],21,-343485551),n=safe_add(n,c),s=safe_add(s,a),o=safe_add(o,u),r=safe_add(r,m)}return Array(n,s,o,r)}function md5_cmn(e,t,n,s,o,r){return safe_add(bit_rol(safe_add(safe_add(t,e),safe_add(s,r)),o),n)}function md5_ff(e,t,n,s,o,r,i){return md5_cmn(t&n|~t&s,e,t,o,r,i)}function md5_gg(e,t,n,s,o,r,i){return md5_cmn(t&s|n&~s,e,t,o,r,i)}function md5_hh(e,t,n,s,o,r,i){return md5_cmn(t^n^s,e,t,o,r,i)}function md5_ii(e,t,n,s,o,r,i){return md5_cmn(n^(t|~s),e,t,o,r,i)}function safe_add(e,t){var n=(65535&e)+(65535&t);return(e>>16)+(t>>16)+(n>>16)<<16|65535&n}function bit_rol(e,t){return e<<t|e>>>32-t}function getid(e){let t="ld";return MD5(`${t}-${e.server}-${e.port}`)}function getinid(e){let t="ia";return MD5(`${t}-${e}`)}function getaliid(e){let t="al";return MD5(`${t}-${e}`)}function getspcn(e){let t="sc";return MD5(`${t}-${e}`)}
