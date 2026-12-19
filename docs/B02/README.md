# B02 · Word Atlas 媒体选择与制作标准

2026-12-19 · [PRD R1、R5](../PRD/PRD.md) · 个人版内容生产

**单词默认美音，例句优先采用 Word Atlas 对应原音，保留各自口音。** 词音和句音独立选择。个人版使用已获确认，样本听审只覆盖指定素材。这里提供离线选材和复测工具，不改变运行样本、学习记录或播放界面。

## 听审结论与适用范围

| 样本 | 已知结果 | 制作时如何处理 |
| --- | --- | --- |
| durable | 原 Samantha 词音两档通过，整句两档因仓促退回。对照 B 组 Word Atlas 第一句 “These durable boots have survived years of muddy walks.” 英音 1×、0.8× 均通过。 | 采用 B 组原句和原音，保留两次验收记录。两版文字、语音和口音均有差异，不能由此认定旧句已修好。 |
| colored / coloured | 旧版 colored 四项通过。新对照偏好 coloured 的音效。 | 参照其清晰度和节奏。原句是给地图涂色的动作，Atlas 的 coloured 指有颜色的玻璃，不能互换。 |
| boxes、hesitated | 旧版两词各四项通过。 | box 缺复数词尾，hesitation 是名词。缺少实际词形对应录音时保留待补。 |
| read | 旧版四项人工通过，技术对照仍提示独立词读音不符。 | Atlas 两句均为习惯性现在时，词头 /riːd/ 可供对应语境复核。过去式 /red/ 仍需另备词音，不能按拼写复用。 |

原始 `b02-v1` 听审为 18/20 通过。新句验收和音色偏好不改变旧版记录，也不代表其他资源已逐条听审。

## 输入与选择

固定来源 [Word Atlas a921543](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55)，按[上游制作流程](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/docs/pipeline.md)对应录音。该版本有 7,298 个词条。词音 `us`、`uk` 和第一句 `ex` 各 7,298 份，第二句 `ex2` 仅 1,011 份。路径中的 `id` 取自原词条，不由拼写推算。

[selectMedia](../../scripts/word-atlas/media.js) 接收 `data/word-atlas.json` 的单条原始记录（无对应词条时传 `null`）、编辑确认的目标、已验证文件的相对路径集合及可选听审记录。文件集合须来自同一固定版本的实存资源，核对大小和校验值后建立，不凭词条数或上游标志位推定。示例假定 `entry` 为 durable 原记录。

```js
const { selectMedia } = require('./scripts/word-atlas/media')
const target = {
  form: 'durable',
  sentence: 'These durable boots have survived years of muddy walks.',
  ipa: { us: '/ˈdʊrəbl/', uk: '/ˈdjʊərəbl/' }
}
const { word, sentence } = selectMedia(entry, target, files)
```

- `form` 必须在完整句中作为独立词形精确出现一次，大小写与原文一致。按本句义项填写对应口音的单一读音，缺少读音时不选该口音。多个音标不能直接当作已确定的读音。
- 词音先查 `public/atlas/audio/us/{id}.mp3`，再查英音 `uk`。每种口音先看原音，再看核准补录。显式传 `wordAccent: 'uk'` 或 `'us'` 时只选该口音。词头必须与目标词形一致。
- 句音只按全文精确匹配。第一句 `ex[0].en` 对应 `ex/{id}.mp3`（默认英音），第二句 `ex[1].en` 对应 `ex2/{id}.mp3`（默认美音）。第二句不是第一句的美音版。两档速度共用同一份正常速度文件。
- 若词头列出多个读音，需听审核实具体文件中的目标读音。若原句含变化后的词形，如 jump 词条中读的是 jumped，必须核准原句中的实际词形和读音，词音另备。第四个参数只传通过校对的记录数组，每项含 `kind`（`word` 或 `sentence`）、`form`、`sentence`、`accent`、`ipa`、`path`、`sourceId` 和 `approvedBy`。记录绑定此版本及文件，改句或换音后重新校对。原音用上游路径，另行获权的补录用 `supplements/<id>.mp3`。同一候选须有唯一对应记录。核验时传入该版本全部相关记录，不能先按句子或读音过滤。同一路径出现类型、词形、口音、读音或整句文本冲突时，停用该文件。同一词音可跨句复用，前提是实际词形、口音和读音均一致。
- 结果的 `word` 和 `sentence` 分别返回来源、相对路径、口音和音标，无法匹配的一项为 `null`。只作候选，不自动生成、采购、批准或上线。完整录音、实际口音、发音与语义仍须人工确认。选材后按[内容身份约定](../../lib/contentIdentity.js)绑定内容版本、例句和词形 ID。

## 后续制作模板

沿用上游[文本编写](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/scripts/atlas/gen_text.py)与[插图设计](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/scripts/atlas/gen_images.py)的风格，按本项目的语境数量和人工审核要求补足。

| 交付项 | 制作与复核要求 |
| --- | --- |
| 词义和例句 | 写明词性、当前义项、实际词形与读音。用常用英文写简短释义，避免同根词循环解释。先给自然生活场景，再给不同情境的应用句，按 R1.3 补足主要义至少四种、扩展义至少两种语境。复核语法、义项、猜义线索和干扰项。 |
| 场景和插图 | 先写一句可画的场景。方形、单焦点、留白，平面色块配轻微纸纹，暖白底、深蓝、陶红、土黄、灰绿或天蓝。无文字、数字、标志或水印。保存 WebP、缩略图与英文替代文字。对照当前义项复查，图片缺失保留英文说明。听音拼词提交前隐藏图片和替代文字。 |
| 发音和整句 | 按词形、词义核对英美音标和时态，避免吞掉复数或过去式词尾。整句逐字核对屏幕文本，保持语义分组、自然停顿和完整尾音。缺音只登记待补，获授权后方可制作。补录记录音源、口音、参数和输入文本。 |
| 双速校对 | 正常速度与 0.8× 分别听词、听句，检查重音、连读、节奏、漏词、失真和音文一致性。记录文件摘要、审核人、日期、逐档结论及退回原因。未复核或不通过的素材不进入正式包。 |
| 许可和版本 | 保存来源链接、固定版本、原条目与文件路径、校验值、授权范围、署名、修改说明和审批记录。补录和新增插图独立核权，不沿用其他素材的许可。 |

配图样例取自 `public/atlas/img/durable.webp`。英文替代文字为 “A muddy hiking boot stands beside a torn sneaker on a rocky trail.” 画面用完好的靴子和破损的鞋对比，结合多年泥路行走的原句表达耐用。`coloured.webp` 可写 “Sunlight through red, blue and green glass falls across a cat and the floor.”

**署名**　[Word Atlas contributors](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55) — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。本文与测试节选、重排了原词条字段，配图说明另写，测量使用原始音频，慢速只在本地解码。依据[内容许可](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/CONTENT_LICENSE.md)，许可限于维护者可授予的内容权利。录音许可只覆盖成品，不含声音模型、声音身份或背书。来源页需保留署名、许可链接与修改说明。

## Word Atlas 原音实测

在有 Node.js 和 FFmpeg 的机器上，把 `ATLAS_ROOT` 指向该版本的本地安装目录或解包目录（含 `data/word-atlas.json` 和 `public/atlas/audio/`）。脚本使用[固定摘要](atlas-sha256.json)核验词库全文和本次使用的十份录音，直接处理通过校验的字节。摘要来自固定提交 `a921543` 的实际文件，独立于被测目录。上游 `PUBLIC_MANIFEST.json` 部分记录过期，复测不依赖该文件。缺失或不一致会中止测量。可加 `--listen` 在装有 `afplay` 的 Mac 上播放。

```sh
node --test test/wordAtlasMedia.test.js test/mediaProbe.test.js
node docs/B02/measure.js --atlas "$ATLAS_ROOT"
```

本机复测 5 对共 198,748 字节。两档时长和载入耗时单位均为毫秒。首次含本机 HTTP 回环、校验和写入，首项有建连开销。再读与停服再读均命中 10/10，删除 durable 词音、截断句音后均拒绝使用。正常和慢速均解码得到非静音数据，未请求云端合成服务。

| 文件 | 字节 | 1× | 0.8× | 首次 | 再读 | 停服再读 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| us/durable | 9447 | 1120 | 1383 | 15.897 | 0.041 | 0.031 |
| ex/durable | 32643 | 4000 | 4988 | 1.192 | 0.059 | 0.092 |
| us/coloured | 7566 | 880 | 1085 | 0.693 | 0.035 | 0.117 |
| ex/coloured | 29300 | 3600 | 4494 | 0.558 | 0.043 | 0.101 |
| us/read | 7566 | 880 | 1084 | 0.521 | 0.028 | 0.133 |
| ex/read | 24284 | 2960 | 3689 | 0.504 | 0.038 | 0.094 |
| us/ship | 6939 | 800 | 985 | 0.455 | 0.029 | 0.105 |
| ex/ship | 27419 | 3360 | 4186 | 0.624 | 0.064 | 0.094 |
| us/colour | 7566 | 880 | 1090 | 0.770 | 0.031 | 0.093 |
| ex2/colour | 46018 | 5680 | 7094 | 0.721 | 0.046 | 0.095 |

微信真机首声、弱网、断网重启、缓存容量、切卡停止、静音与实际变速仍需单独验证。本机回环结果不能外推为手机播放表现。

## 历史对照 · b02-v1

下列合成试测为旧版选型证据，保留成本和发音风险记录。这组音频不用于发布。

### 合成来源与预算

| 方案 | 使用边界与费用 | 建议 |
| --- | --- | --- |
| 本机 Samantha，en_US | [macOS 27 许可第 2.F 条](https://images.apple.com/legal/sla/docs/macOS27.pdf#page=3)允许在个人非商业原创项目中使用系统声音，对公开分享及再分发有限制。本次本机试测未产生按字符费用。 | 仅作为临时样本。禁止把此次音频提交仓库或随包发布。 |
| Amazon Polly，en-US Joanna Neural | [音色表](https://docs.aws.amazon.com/polly/latest/dg/available-voices.html)列出该美音。[FAQ](https://aws.amazon.com/polly/faqs/)说明可保存、复用和反复播放。[公开报价](https://aws.amazon.com/polly/pricing/)为每百万字符 16 美元，缓存和重播无新增合成费。 | 可作为下一次经授权的音质对比候选。未调用、未付费。实际使用前按账户、地区和交付方式核对协议、输入版权、分发及署名条件。 |

本组 5 个词形和 5 条整句共 208 个 ASCII 字符，含空格和标点。按上述公开费率估算，合成一次约 0.003328 美元。若再单独请求同样的文字生成慢速音，约 0.006656 美元。均不计优惠、税费、存储、流量及返工。全量预算应按实际待合成字符数和重制次数计算。

### 词形与整句核对

五句均为本次试测编写的英文草稿。合成输入只取表中词形和完整原句，每个目标词精确出现一次。ID 局限于 `b02-v1` 试测，沿用[内容身份约定](../../lib/contentIdentity.js)的例句、词形和媒体类型关联方式。

| 例句和词形 | 词音输入 | 句音输入 | 听审要点 |
| --- | --- | --- | --- |
| e1 / f1 | durable | These durable boots survived five winters. | 多音节重音及连读 |
| e2 / f2 | colored | Mia colored the map blue. | 过去式词尾，不能漏读成 color |
| e3 / f3 | boxes | The boxes are on the top shelf. | 复数的附加音节 |
| e4 / f4 | hesitated | The driver hesitated before crossing the bridge. | 过去式附加音节与较长句停顿 |
| e5 / f5 | read | She read the letter yesterday. | 过去式应读 /red/ |

**e5 独立词音需重制。** [Cambridge 美音对照](https://dictionary.cambridge.org/pronunciation/english/read)区分原形 /riːd/ 与过去式 /red/。相同声线、参数下，将 `read` 分别替换为 `reed` 和 `red` 做四次对照。孤立词的 MP3 仅与 `reed` 逐字节相同，整句仅与替换成 `red` 的整句相同。脚本的 `readControls` 输出这四次比较。对照文本只用于诊断，不计入预算或样本大小。不同引擎下若文件均不同，无法由此判断读音。正式制作需显式指定对应发音或重录，并逐条听审，不能按拼写直接复用。

一次额外的本机离线转写抽查也说明，仅凭文字匹配会漏检。PocketSphinx 5.0.4 默认英文模型把 e5 两档整句均转为原句，也把 e1 的独立词转成了 “terrible”。本次抽查将两档音频转成 16 kHz 单声道，末尾补 0.5 秒静音，逐条独立识别。转写只提供复核线索，不作为读音正确或错误的判据，也不参与下方脚本和 CI。

### 本机实测与复现

在装有 Samantha 的个人 Mac 上，于仓库根目录运行以下命令。试测环境为 macOS 27.0.1 arm64、Node.js 24.24.0、FFmpeg 7.1.1，需有 `say` 和 `libmp3lame`。默认静默执行，临时文件在结束后清理。若要亲自试听，可在第二条命令末尾加 `--listen`，在本机按顺序播放每项的两档音频。

```sh
node --test test/mediaProbe.test.js
node docs/B02/measure.js --samantha
```

[测量脚本](measure.js)用 Samantha 每分钟 175 词的设置生成 AIFF，再编码成单声道 24 kHz、64 kb/s 的 MP3。逐份首次请求本机回环 HTTP 源站，校验 SHA-256 并写文件，随即从磁盘读回并校验。关闭源站后再次读取并校验，从缓存文件解码两档音频，以 PCM 样本数计算时长。慢速使用 [FFmpeg atempo=0.8](https://ffmpeg.org/ffmpeg-filters.html#atempo)，两档共用同一份 MP3。脚本检查非空、非全零和时长比与 1.25 的差小于 0.05，此容差仅用于本次测量。

下表为一次顺序执行的结果。除 MP3 字节数外，单位均为毫秒。载入耗时包括读取及校验，首次还包括完整下载和写入，不含合成、解码或扬声器出声时间。首项含首次建立连接等开销，回环与热磁盘数字不能外推为手机网络延迟。

| 资源 | 字节 | 1× 时长 | 0.8× 时长 | 首次载入 | 再读 | 停服再读 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| e1-f1-word | 5996 | 656 | 803 | 17.155 | 0.049 | 0.027 |
| e1-f1-sentence | 20588 | 2483 | 3083 | 1.224 | 0.045 | 0.078 |
| e2-f2-word | 5804 | 638 | 783 | 0.613 | 0.033 | 0.063 |
| e2-f2-sentence | 13100 | 1548 | 1914 | 0.529 | 0.041 | 0.086 |
| e3-f3-word | 6956 | 771 | 952 | 0.494 | 0.033 | 0.068 |
| e3-f3-sentence | 16364 | 1951 | 2427 | 0.590 | 0.036 | 0.072 |
| e4-f4-word | 8300 | 949 | 1167 | 0.460 | 0.035 | 0.076 |
| e4-f4-sentence | 23084 | 2798 | 3475 | 0.444 | 0.035 | 0.103 |
| e5-f5-word | 5228 | 564 | 690 | 0.521 | 0.027 | 0.074 |
| e5-f5-sentence | 13868 | 1635 | 2028 | 0.582 | 0.028 | 0.073 |

- 共 10 次 HTTP 请求，缓存再读和停服再读分别命中 10/10。仅存正常速度 MP3 共约 116.5 KiB，不含文件系统开销。正常解码共 13.993 秒，慢速共 17.322 秒。
- 停服后删除 e1 词音、截断 e1 句音，仅保留 8 字节。两项均未作为可用缓存返回，回源失败。独立测试另覆盖下载内容不符时拒绝写入及重试恢复。
- 后续宜按内容版本、例句 ID、词形 ID、媒体类型和资源版本校验缓存。记录来源、音色、合成输入、参数、许可、署名、校验值及人工审核结果。失败时保留英文文本和无声题，不计错或音形证据。
