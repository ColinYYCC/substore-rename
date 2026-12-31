/*
V2 节点处理器（基于真实 Loon 2.46.2 生产环境实测修订）：
1. 滚动并发：最多 bs 个节点同时处理，完成一个补下一个；每次 HTTP 请求同时设置原生 timeout，超时由系统断开底层连接。
2. 失败不丢节点：落地、DNS、国内运营商或入口归属接口任何一项超时/失败，只影响名称细化，节点本身保留原名，绝不因查询失败从订阅删除。
3. 数据源实测选型：
   - 落地归属经代理节点访问：http://ip-api.com（精简返回字段，真机实测成功率与速度远优于经节点访问 ipwho.is）。
   - 国内入口运营商/省市：api-v3.speedtest.cn（仅在开启入口参数时查询，用 countryCode==="CN" 判大陆入口）。
   - 非大陆入口与 IPv6 入口归属：ipwho.is（HTTPS 直连查询指定 IP，不经节点）。
   - 域名解析：223.5.5.5 / 223.6.6.6（失败回退原域名继续处理）。
4. 缓存安全：复用官方 scriptResourceCache 读写格式，运行期间在内存累积，结束统一只落盘一次；传 h/min 才指定 TTL，否则沿用官方设置；绝不写全局 TTL 键、绝不自动清空共享缓存。
注意：此脚本仅支持 Surge 和 Loon
符号：🅳电信 🅻联通 🆈移动 🅶广电 🅲公司 🆉直连 🆇境外 🎮游戏
原作者：@Key @奶茶姐 @小一 @可莉🅥
V2 修改：ColinYYCC
用法：Sub-Store 脚本操作中添加，支持链接参数或内联参数。
日期：2026-12-31
参数写法示例：#bs=20&timeout=5000（链接 # 后的键值对按官方规则解析：无值参数为 true，值均为字符串）
----------------
以下是支持的参数：
无参数时节点命名为落地名称加序号，如 "美国 01"、"香港 01"；大陆落地用城市名，台湾统一显示 "台湾"。
同名节点按名称分组加 01/02… 序号；查询失败未改名的节点保留原名且不参与彼此去重（不丢节点）。
首次运行（缓存命中未过半）会通知开始与结束；节点数 >=10 时在约 50% 进度额外通知一次；开启 offtz 后不发任何通知。

# 入口参数
[iisp]      增加入口运营商或直连标识；
[city]      增加入口城市文字标识；
[sheng]     增加入口省份文字标识；
[yuan]      境外入口显示真实入口属地（未开启时统一标为“境外”）；
[inflag]    增加入口国家或地区旗帜（直连节点取落地旗帜）；

# 落地参数
[yisp]      显示落地运营商名称；
[yw]        落地归属地使用英文国家码（如 US、JP）；
[xy]        仅查入口并保留原名拼接；若同时开启 yisp/yw/flag 仍会查落地，但保留节点与拼接原名逻辑仍生效；

# 图标参数
[game]      节点原名含 game/游戏 时增加游戏标识；
[flag]      增加落地旗帜；与入口参数组合时也影响入口图标与游戏图标；
[bl]        保留倍率标识（0 倍或 1 倍不显示）；
[snone]     某组只有 1 个节点时去掉序号；

# 分隔符参数
[fgf=]      入口和落地之间的分隔符，默认空格；传 fgf=（空值）表示空字符串；
[sn=]       名称与序号/倍率之间的分隔符，默认空格；
[name=]     机场名称前缀；

# 通知参数
[offtz]     关闭全部脚本通知（true 开启，false/"false"/"0" 关闭）；

# 解析参数
[dnsjx]     把节点域名解析为 IPv4/IPv6 后写回 server（解析失败保留原 server 不动）；

# 逻辑参数
[bs=]       并发数，默认 10，范围 1～100，非法值回退 10；

# 缓存参数
[h=]        缓存有效期（小时，正数）；与 min 同时传入优先 min；不传则沿用 Sub-Store 官方缓存 TTL；
[min=]      缓存有效期（分钟，正数）；同上；

# 超时参数
[timeout=]  单次接口请求超时（毫秒），默认 5000（真机实测经节点落地查询多在 2～4.5 秒返回），传多少用多少，失败不重试；
[cd=]       缓存命中过半时未命中节点的处理：默认 0 表示仍按正常 timeout 查询；
            设为 >=1（如 460）时，缓存命中过半后未命中节点改用该毫秒值作为单次超时（更快失败但始终保留节点）；

# 其他参数
[debug]     调试日志，默认关闭。
*/
const SUB_STORE_SCHEMA = {
  title: "节点处理器",
  description: "根据接口返回的真实结果重命名节点；查询超时或失败保留原名，不丢节点。",
  scope: ["Surge", "Loon"],
  author: "@Key @奶茶姐 @小一 @可莉, ColinYYCC",
  updateTime: "2026-12-31 16:00:00",
  version: "1.4.0",
  params: {
    flag: { datatype: "boolean", description: "增加落地旗帜；与入口参数组合时也影响部分入口/游戏图标", defaultValue: false },
    inflag: { datatype: "boolean", description: "增加入口国家或地区的旗帜标识", defaultValue: false },
    xy: { datatype: "boolean", description: "默认仅查入口并保留原名拼接；开启 yisp/yw/flag 仍查落地但 xy 拼接保留逻辑仍生效", defaultValue: false },
    iisp: { datatype: "boolean", description: "增加入口运营商或者直连标识", defaultValue: false },
    city: { datatype: "boolean", description: "增加入口城市文字标识", defaultValue: false },
    sheng: { datatype: "boolean", description: "增加入口省份文字标识", defaultValue: false },
    yuan: { datatype: "boolean", description: "为境外入口添加真实的入口属地标识，未配置时统一标记为[境外]", defaultValue: false },
    yisp: { datatype: "boolean", description: "显示落地详细运营商名称", defaultValue: false },
    yw: { datatype: "boolean", description: "落地归属地使用英文国家码标识", defaultValue: false },
    game: { datatype: "boolean", description: "增加游戏节点标识", defaultValue: false },
    bl: { datatype: "boolean", description: "保留倍率标识（0 和 1 除外）", defaultValue: false },
    snone: { datatype: "boolean", description: "清理某地区内只有一个节点的序号", defaultValue: false },
    offtz: { datatype: "boolean", description: "关闭脚本全部通知", defaultValue: false },
    dnsjx: { datatype: "boolean", description: "将节点域名解析为 IP 写回 server，失败保留原 server", defaultValue: false },
    debug: { datatype: "boolean", description: "调试日志，普通用户不建议使用", defaultValue: false },
    fgf: { datatype: "string", description: "入口和落地之间的分隔符，默认空格", defaultValue: " " },
    sn: { datatype: "string", description: "国家与序号之间的分隔符，默认空格", defaultValue: " " },
    name: { datatype: "string", description: "为节点添加机场名称前缀", defaultValue: "" },
    timeout: { datatype: "number", description: "单次接口请求超时（毫秒），默认 5000，传多少用多少，失败不重试不丢节点", defaultValue: 5000 },
    cd: { datatype: "number", description: "缓存命中过半时未命中节点查询超时：默认 0 沿用 timeout；>=1 时按该毫秒值快速查询", defaultValue: 0 },
    bs: { datatype: "number", description: "并发数，默认 10，范围 1～100，非法值回退 10", defaultValue: 10 },
    h: { datatype: "number", description: "节点缓存有效期（小时，正数），与 min 同传优先 min，不传沿用官方设置", defaultValue: "" },
    min: { datatype: "number", description: "节点缓存有效期（分钟，正数），与 h 同传优先 min，不传沿用官方设置", defaultValue: "" },
  },
};
