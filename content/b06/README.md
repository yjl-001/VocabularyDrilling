# B06 · 全英文样本包

`english-six-draft-v2` 供编辑预审和独立验证。2 个词条、3 个词义、10 个语境、99 处点词、21 张题卡。每义有简单释义、另一种解释、六种题型和两道不同原句的听音拼词。共 12 道四选一，每个错误选项各有对比反馈，另有 9 道拼词。正式发布仍受人工审批、听审与来源核权限制。

[编制入口](index.js)从项目固定资源库读取原句与摘要，[逐句题稿](scenes.js)保存场景、点词、题目和解释。ID 随实体保留，题卡和拼块初版均为 1。改题或改拆分须分别提升对应版本。没有路由、词流、版本激活、媒体分发或学习记录写入。

## 草稿修订

2026-12-23 · EnglishNativer / Codex 辅助修订。与上一稿 `english-six-draft-v1` 对照，b6q12、b6q18、b6q19 的题目版本升至 2，其他题号和拆分版本保留。b6q12 更换有歧义的摄影干扰项，b6q18 和 b6q19 统一考查重量。手机壳、教室和夹克场景补充点词或反馈说明。按 A05，仅改反馈的题通过内容版本追溯。Word Atlas 原句、录音、图片与署名未变。两版均为待人工审校的草稿。

## 复验

从项目根目录运行。第一条将可读 JSON 单独保存到本机构建目录，第二条按 B05 校验草稿。正式检查应以 1 退出并列出待审项，禁止将此输出作为分发包。

```sh
mkdir -p dist
node content/b06 > dist/english-six-draft-v2.json
npm run content:draft -- dist/english-six-draft-v2.json
node --test test/englishPack.test.js
npm run build:content -- dist/english-six-draft-v2.json
```

附加实物核对可使用[本机 Atlas 安装目录](../word-atlas/README.md)和 [B04 固定版 ECDICT 原文件](../../docs/B04/README.md)。`B04_ECDICT` 取原 CSV 的完整路径，省略时不做源文件回放。

```sh
npm run atlas:verify
B06_ATLAS_ROOT="$HOME/.englishnativer/word-atlas/a921543afba6b9600030f85617ef0a11c6f4ac55" \
  B04_ECDICT="$csv" node --test test/englishPack.test.js
```

2026-12-23 的实物核对包括本包的 14 个不同媒体文件，共 477,064 字节，逐个匹配 SHA-256。开发机用 FFmpeg 的 atempo 在 1× 和 0.8× 各解码 2 段词音、10 段句音，Codex 对照原文预听两档并查看原图。表中音效意见仅供后续人工听审，微信端播放另验。默认测试只依赖仓库内的固定目录和指纹，未连接付费服务。

## 词义与身份

| 目标 | 稳定 ID | 范围与词表依据 |
| --- | --- | --- |
| durable · 能经常使用且耐久 | w1 / f1 / s1 | 主要义 4 句，沿用旧身份，原卡和例句完整保留在[迁移夹具](../../lib/legacySample.js)。ECDICT 第 217807 条，cet6 和 ielts。 |
| light · 可见的光线 | wb19xhrn2 / b6f1 / sbqn4fu | 主要义 4 句，仅取名词中的光线用法。ECDICT 第 398620 条，ielts。 |
| light · 重量轻 | wb19xhrn2 / b6f1 / sb9ne6o8 | 扩展义 2 句，形容词独立排程。手机壳句中的 light 点查对应该义，查词不增加分母。 |

对照 [B04 身份表](../../docs/B04/identities.tsv)及冻结清单核对上述记录号。双选合计为 2 个样本词，单选 cet6 为 1 个，单选 ielts 为 2 个。词表候选未经官方认证，使用权见[来源记录](../SOURCES.md)。未选入 durable 的抽象持久义或 light 的点燃义。这里不代表任何整词表覆盖率。

- `b6p1` 以 `du + ra + ble` 对照三个音节，`de` 干扰首音，`bel` 干扰尾部字母次序。
- `b6p2` 用 `l + ight` 保留单音节词的词首和韵尾拼写，`iht` 与 `igh` 分别漏掉 g 与 t。两个词义共用词形与拆法，各自核验。
- 三义均缺少完整的逐义免拼签核，按 [B03](../../docs/B03.md) 保留拼写。候选排列交给 C02，每次验证重新打乱。听音选词与释义拼词只练习。正式答题与排程由后续词流接入处理。

## 原句与媒体依据

[Word Atlas contributors](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55) — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。按[上游许可](../word-atlas/CONTENT_LICENSE.md)保留原文及原文件，限维护者可授予的权利。目标标记、场景、配题、解释与替代文字另由项目起草。未使用或复制声音模型。

参考上游[流程](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/docs/pipeline.md)和[制作脚本](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55/scripts/atlas)。依照 gen_text.py 选生活与正式语境，按 gen_images.py 只给可具象展示的主要义选图。参照 gen_word_audio.py、gen_sentence_audio.py 与 build_atlas.py 的媒体布局，按原条目 ID 和句位取文件，另用项目锁定的摘要核实。上游脚本未执行。

词音取 `us/durable` /ˈdʊrəbl/ 和 `us/light` /laɪt/。每个例句独立绑定一份词音与一份句音，词形、口音和读音一致时共享词音文件。下表路径以 `public/atlas/audio/` 为根，后缀为 `.mp3`。第一句 `ex` 按英音，第二句 `ex2` 按美音。方括号从零起算。跨条目只借整句原文和该句原音，目标读音按实际标记的词核对，不沿用宿主词头的音标。7 条跨条目候选仍须独立人工听审，不能自动获得 [B02](../../docs/B02/README.md) 批准。

| 例句 | 原始条目与句位 | 原音 | 两档预听与待核重点 |
| --- | --- | --- | --- |
| b6e1 | durable[0] | ex/durable | 英音 /ˈdjʊərəbl/，核对开头和 muddy walks 尾音。B02 已有本句听审记录，未扩展到其他卡。 |
| b6e2 | clothes[1] | ex2/clothes | 美音 /ˈdʊrəbl/，长句中核对 rather than 与 replacing 的边界。 |
| b6e3 | polymer[0] | ex/polymer | 英音 /ˈdjʊərəbl/ 位于句尾，注意 light and 连读。 |
| b6e4 | jacket[1] | ex2/jacket | 美音 /ˈdʊrəbl/ 紧随冠词，后半句 sustainable 易增加听辨难度。 |
| b6e5 | light[0] | ex/light | /laɪt/ 后接 came，核对词尾。 |
| b6e6 | emit[0] | ex/emit | /laɪt/ 在句末，留意 soft 与 warm 间停顿。 |
| b6e7 | sophisticated[0] | ex/sophisticated | /laɪt/ 位于 low 之后，两个词都以 L 音开头。 |
| b6e8 | light[1] | ex2/light | /laɪt/ 后接 in，核对连读和 students’ concentration。 |
| b6e9 | aluminium[0] | ex/aluminium | /laɪt/ 后接 enough，开头 aluminium 与拼写相符。另一个 aluminum 梯子句预听疑有拼读差异，已舍弃。 |
| b6e10 | unnecessary[0] | ex/unnecessary | /laɪt/ 后接 jacket，与 heavy 对照。 |

`img/durable.webp` 中泥靴与破鞋形成对照，配合行走多年的语境。 `img/light.webp` 中窗边的光束对应光线，不能用于重量义。图片均可省略，英文说明独立成立。听音拼词答前不显示图、替代文字或释义。

## 逐卡预检

2026-12-23 · Codex 初稿和预检，以下各卡均为 `draft`，尚无人工审批人或审核号。题序用于核对，不规定发卡顺序。同一句换题保留同一语境和例句身份。每条对照需人工确认句意、自然度、生词量、提示可见性、反馈、答案唯一、字母块、音文和出处，并按[编辑复核记录](../EDITORIAL_REVIEW.md)留存结果。

| 卡号 | 例句 | 题型与正确答案 | 检查结果和复核重点 |
| --- | --- | --- | --- |
| b6q1 | b6e1 | 释义 C | 多年泥路行走支持耐穿，泥土本身不能推出容易清洗。 |
| b6q2 | b6e1 | 听拼 durable | 英音开头与独立美音不同，拼写相同。 |
| b6q3 | b6e2 | 近义 B | hard-wearing 对应少换衣物，价格和原料都无法保证寿命。 |
| b6q4 | b6e2 | 听选 D | washable 等形近词保留同尾音，核对首音辨识。 |
| b6q5 | b6e3 | 补句 A | 多年保护排除一次性用品。polymer 为额外难词，已给本句释义。 |
| b6q6 | b6e3 | 释义拼 durable | 词性为形容词，句中另一个形容词 light 指重量，需保留分义点词。 |
| b6q7 | b6e4 | 听拼 durable | 与泥靴换句、换口音和换序，复核时按真实间隔发卡。 |
| b6q8 | b6e5 | 释义 D | warm 在这里指偏黄的色调，区别于皮肤感到的热。 |
| b6q9 | b6e5 | 听拼 light | 答前隐藏窗边图与释义，核对词尾 t。 |
| b6q10 | b6e6 | 近义 A | soft 与 warm 支持 glow，火苗和火花是不同事物。 |
| b6q11 | b6e6 | 释义拼 light | 单音节用两块，保留 ight 整体。 |
| b6q12 | b6e7 | 补句 C | 日落后拍照提示光线变弱。用 humidity 替代 noise，避开图像噪点和声音的歧义。 |
| b6q13 | b6e7 | 听选 B | height、sight、night 与目标共用韵尾，反馈只在提交后指出首音。 |
| b6q14 | b6e8 | 听拼 light | 课堂自然采光用 daylight 解释，包含非直射光。长句留作后续复核。 |
| b6q15 | b6e9 | 释义 B | 携带野炊锅的难易提示重量，区分颜色和大小。 |
| b6q16 | b6e9 | 补句 D | 背包重量排除 heavy。可在 b6q18 换语境理解后补应用。 |
| b6q17 | b6e9 | 听拼 light | 与名词读音相同，证据只属于重量义。 |
| b6q18 | b6e10 | 近义 C | 实际题面无额外提示。heavy boots 与 lightweight 形成重量对照，防水、舒适和尺寸均与重量分开。 |
| b6q19 | b6e10 | 听选 A | tight、white、right 共享尾音，听首音区分。释义和反馈均回到重量。 |
| b6q20 | b6e10 | 释义拼 light | 只用重量义释义，干扰块各漏一个字母。 |
| b6q21 | b6e10 | 听拼 light | 与野炊锅换句，重播结果只形成一次提交。 |
