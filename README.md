# Sub-Store 节点重命名脚本

**Keywos 参数体系 + cwbitz 识别引擎 + `01` 序号样式**

一个用于 [Sub-Store](https://github.com/sub-store-org/Sub-Store) 的节点重命名脚本。保留 Keywos/rule 的短参数习惯（`#flag&out=en&name=机场名`），识别与重组能力来自 cwbitz 的引擎（201 条国家表、19 条线路表、四级排序），序号输出为 `01`/`02`/`03` 而非 `#1`。

## 特性

- **Keywos 短参数**：`flag`、`out=`、`one`、`name=`、`blkey=`、`blgd`、`blpx`、`nm` 等全部可用
- **cwbitz 长参数**：`countryLabelType`、`addLineLabel`、`customLabel`、`rateRange` 等同样有效
- **两位补零序号**：`香港 01`、`香港 02`、`香港 10`，可用 `idxPad` 调整
- **繁体与城市名识别**：`臺灣`、`美國`、`洛杉矶`、`圣何塞`、`台北` 均可识别
- **19 条线路表**：CN2 GIA、AS9929、CMI、IPLC、IEPL、BGP、家宽(RES)、商宽(IDC)、专线(DL) 等
- **四级分组排序**：国家 → 倍率 → 线路 → 自定义标签
- **纯本地执行**：无任何网络请求，不上传节点数据

## 使用

在 Sub-Store「订阅管理 → 单条订阅 → 脚本操作」中添加脚本链接：

```
https://raw.githubusercontent.com/<你的用户名>/<仓库名>/main/rename.js
```

带参数时，参数以 `#` 开头，多个用 `&` 连接，拼在脚本 URL 之后：

```
https://raw.githubusercontent.com/<你的用户名>/<仓库名>/main/rename.js#flag&out=en&name=MyAirport&one
```

参数值含特殊字符需 URI 编码：`|` → `%7C`，空格 → `%20`，`>` → `%3E`，`+` → `%2B`。
需要绕过 CDN 缓存时在末尾追加 `#noCache`。

## 参数说明

### Keywos 短参数

| 参数 | 取值 | 说明 |
|---|---|---|
| `out=` | `cn`/`zh`/`us`/`en`/`quan`/`gq`/`flag` | 输出格式。`cn`=中文（默认），`us`/`en`=**两字母代码**，`quan`=英文全名，`gq`/`flag`=只输出国旗 |
| `in=` | `zh`/`en`/`flag`/`quan` | 强制指定输入格式。本版自动识别，一般无需指定 |
| `flag` | 无值 | 节点前加国旗 |
| `one` | 无值 | 单节点地区不显示序号 |
| `name=` | 任意字符串 | 机场名前缀 |
| `nf` | 无值 | 机场名置顶（本版 `head` 已是默认，为兼容保留） |
| `sn=` | 1–2 字符 | 国家标签与序号间的分隔符，默认空格 |
| `fgf=` | 任意字符串 | 国旗与后续内容间的分隔符，默认空格 |
| `blkey=` | `词1+词2` | 保留关键词，支持 `词>新名`；如 `blkey=GPT%3EChatGPT+IPLC` |
| `blgd` | 无值 | 保留倍率与线路标识（走 19 条线路表） |
| `bl` | 无值 | 保留倍率标识，如 `3×` |
| `nx` | 无值 | 只保留 1 倍率与不显示倍率的节点 |
| `blnx` | 无值 | 只保留高倍率节点（等价 `rateRange=2\|`） |
| `clear` | 无值 / `false` | 清理信息节点，**默认开启** |
| `blpx` | 无值 | 按国家表顺序分组排序 |
| `nm` | 无值 | 保留未匹配节点。**本版默认保留**，需写 `nm=false` 才丢弃 |
| `blockquic=` | `on`/`off` | 控制 QUIC 阻止 |

> **`out=en` 的含义与 cwbitz 相反。** 本脚本遵循 Keywos：`out=en` 输出两字母代码。若要英文全名请用 `out=quan`，或用长参数 `countryLabelType=en`。

### cwbitz 长参数

| 参数 | 取值 | 说明 |
|---|---|---|
| `countryLabelType` | `zh`/`en`/`code`/`flag` | 国家标签类型，`en` 为英文全名 |
| `providerLabel` / `providerLabelPos` | 字符串 / `head`\|`tail` | 机场名及其位置 |
| `addFlagLabel` | 布尔 | 是否加国旗 |
| `addRateLabel` | 布尔 | 是否加倍率标签 |
| `addLineLabel` | 布尔 | 是否加线路标签 |
| `customLabel` | `词1\|词2` | 自定义标签，支持 `词>新名` |
| `filterInvalid` | 布尔 | 过滤信息节点 |
| `filterUnmatched` | 布尔 | 过滤未匹配节点 |
| `sortNodes` | 布尔 | 分组排序 |
| `rmSingleIdx` | 布尔 | 单节点去序号 |
| `blockQuic` | 布尔 | 阻止 QUIC |
| `rateRange` | 区间表达式 | `2\|` 表示 ≥2，`\|3` 表示 ≤3，`!1.5\|` 取反，多区间用 `,` |
| `providerLabelSep` | 1–2 字符 | 默认 `\|` |
| `indexLabelSep` | 1–2 字符 | 序号分隔符，默认空格 |
| `attrLabelSep` | 1–2 字符 | 属性标签包裹符，默认 `[]` |
| `attrItemSep` | 1 字符 | 属性标签内部分隔符，默认 `\|` |

### 本版新增

| 参数 | 取值 | 说明 |
|---|---|---|
| `idxPad` | `1`–`4` | 序号补零位数，默认 `2` → `01`/`02`/`10`；设为 `1` 则退回 `1`/`2` |

参数冲突时，**Keywos 短参数优先于 cwbitz 长参数**。

## 示例

```bash
# 国旗 + 两字母代码 + 机场名
#flag&out=en&name=MyAirport

# 保留线路与倍率，按国家排序
#blgd&bl&blpx

# 保留 IPLC/家宽，并把 GPT 改名为 ChatGPT
#blkey=IPLC%2B%E5%AE%B6%E5%AE%BD%2BGPT%3EChatGPT

# 只要 2 倍及以上
#rateRange=2%7C&addRateLabel=true

# 自定义标签：流媒体改名 Streaming
#customLabel=%E6%B5%81%E5%AA%92%E4%BD%93%3EStreaming%7CVLESS

# 序号不补零
#idxPad=1
```

## 效果

输入：

```
🇭🇰 香港 家宽 IPLC 01
🇯🇵 日本 CN2 GIA 家宽 0.5x
台湾 Hinet
剩余流量：100GB
```

`#blgd&bl&blpx` 输出（`blpx` 按国家表顺序，台湾排在日本之前）：

```
🇭🇰 香港 01 [IPLC|家宽]
🇹🇼 台湾 01
🇯🇵 日本 01 [0.5×|CN2 GIA|家宽]
```

信息节点「剩余流量：100GB」被 `clear` 默认清理掉。

## 与两个上游的区别

| 对比项 | Keywos/rule | cwbitz | 本脚本 |
|---|---|---|---|
| 参数风格 | 短参数 | 长参数 | 两者都支持，短参数优先 |
| 序号 | `01` | `#1` | **`01`** |
| 未匹配节点 | 默认丢弃 | 默认保留 | 默认保留（沿用 cwbitz） |
| `out=en` 含义 | 两字母代码 | 英文全名 | 两字母代码（沿用 Keywos） |
| `rateRange` | 无 | 需配 `addRateLabel` | **不配也生效**（改用改名前的 `_rate`） |

## 测试

```bash
node test.js
```

51 项回归用例，覆盖参数兼容、序号样式、分隔符、过滤、排序、繁体识别、字段保留与参数容错。

## 许可证

MIT

## 致谢

- [Keywos/rule](https://github.com/Keywos/rule) —— 原版脚本与参数体系
- [cwbitz/substore-rename-script](https://github.com/cwbitz/substore-rename-script) —— 国家表、线路表与重组引擎
