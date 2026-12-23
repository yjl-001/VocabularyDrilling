# B05 内容包构建检查

提交新的内容包 JSON 前运行正式检查。命令只读给定文件，`-` 表示标准输入。退出码 0 表示机器检查通过，1 表示阻断。后续构建和分发步骤只可接在正式检查成功之后。当前 `npm run build` 继续调用旧样本的 `validateContent()`，不切换运行版本。

```sh
npm run content:draft -- path/to/content.json
npm run build:content -- path/to/content.json
```

也可调用 [validateContentPackage](../../lib/contentValidation/index.js)。返回的 `errors`、`warnings` 均为字符串数组，带可解析到的词条、词义、实体表和对象 ID。记录缺少 ID 时使用表内位置。默认按正式包检查。

```js
const { validateContentPackage } = require('./lib/contentValidation')
const { errors, warnings } = validateContentPackage(content, { mode: 'draft' })
```

## 输入约定

沿用 [A01 身份与版本](../../lib/contentIdentity.js) 的全部表，包括无记录时的空数组。B05 补充以下制作和审核信息。

| 对象 | 检查项 |
| --- | --- |
| 词条、词形、词义 | ID 在表内唯一，按大小写和空格归一后词头不能重名。每个词条至少有一个主要义。保留独立的词表版本和成员关系。 |
| 来源和审核 | `sources` 必须列出 `entryId`、`license`、`attribution`。词义、例句、拆分、题卡、音频及图片均通过 `sourceId` 引用来源。上述六类记录和来源本身在正式包中都需 `reviewStatus: 'approved'` 和可追溯的 `reviewId`。词义审核覆盖场景，例句审核覆盖点词，题卡审核覆盖选项与反馈。词条、词形、词表及成员、语境、目标范围、点词和选项等附加记录若显式标为未审或拒审，也会阻止正式发布。若额外保存 `contentVersion`，须与外层版本一致。 |
| 英文与点词 | 检查 `definition`、可选的 `simplerDefinition`、`scene`、例句、释义、题卡的 `question.explanation`、选项文本及释义、可选的 `feedback`、图片替代文字。按 C01 分词，位置为 UTF-16 起始偏移到不含末位的结束偏移。目标词形仅出现一次。多词词形的目标范围包含中间空格，内部各词不可单独点查，其余可点词逐个绑定英文释义。相邻释义或其他词形不得泄露目标。英文文本禁止零宽格式符、控制符等不可见字符，以免伪装选项或绕过查词限制。 |
| 选择题 | 四个卡内唯一选项 ID、四个不同的非空英文标签和一个 `correctOptionId`。挖空和听音选词的正确标签要匹配实际目标词形。 |
| 拼词 | `acceptedAnswers` 逐项绑定同义词形和拆分版本，必须包含例句的实际词形。每个词形一份拆分，至少两个字母块，拼接时逐字匹配原词形和大小写，并有独立干扰项。词内连字符、直弯撇号和单个普通空格可以附在字母块上，如 `well-` 与 `known`，或 `['post ', 'of', 'fice']`。空格和标点不可单独成块，完整词形禁止首尾空格或连续空格。多个答案共用候选池，同一块的数量按各答案所需份数的最大值取。可省略展示顺序。提供 B03 固定样例 `card.candidates` 时还检查块数量、独立 ID、无额外标记和顺序防泄题。即使忽略大小写、跳过部分块、改用其他拆法，展示顺序也不能直接读出答案。 |
| 语境 | 主要义至少四个、扩展义至少两个有题有句的不同语境。同义重复句、同句改题都不能补数。将目标词形挖空后左右两侧英文相同的句子视为重复，英美变体不能充当两次验证。理解与应用必须可在不同语境达标。非免拼义至少有两张首句不同的听音拼词卡。任一句先播放成功后，须能换到不含该句且有不同安全排列的卡。两张卡若分别只有一种安全排列，但候选池不同，也可满足换序。 |
| 媒体 | 两种音频各有独立 ID，双向核对例句、实际词形和类型。沿用 [B02 听审字段](../B02/README.md) `form`、`sentence`、`accent`（`us` 或 `uk`）、`ipa` 和 `path`。同口音下词音与句音读音应一致。不同句可共用同词形、同口音、同读音的词音路径。图片可选，提供时核对 `senseId`、`imageId`、`alt` 和 `path`。路径相对于素材根目录。 |

按 [B03 校准记录](../B03.md) 独立维护 `policy.senseForms` 与 `policy.reviews`。每个词义必须列全登记词形。缺少审校依据时保留拼写。仅当该义的全部词形通过免拼审核时，才免去两次音形验证。单字母无法拆分本身不会取得免拼资格。正式包另需逐义保存运行时 `spellingPolicies` 数组，每条的 `wordId`、`senseId`、`mode`、按登记顺序排列的 `reviewIds` 要与 [getSenseSpellingPolicy](../../lib/spellingPolicy.js) 一致。未免拼项的 `reviewIds` 为空数组。策略、词形清单、审核记录、审核词形、分义等级、频率来源、运行时快照以及题卡内的题目、选项、答案和例句内的目标、点词若显式声明 `contentVersion`，必须与包版本一致。

草稿可报告覆盖不足、缺审核和待补音频。待补时省略对应的 `wordAudioId` 或 `sentenceAudioId`，并把同一例句的 `wordAudioPending` 或 `sentenceAudioPending` 设为 `true`。补齐后移除标记。无效的资源引用、答案、文本、字母块和审核冲突在两种模式下均会阻断。正式命令固定使用发布规则，不能通过输入 JSON 降级。

## 与发卡及升级的约定

- 正式包拒绝策略、逐义词形清单、审核行、审核词形及运行时快照上的非通过标记。`basic` 还要核对等级引用和两地词频来源版本，拒绝 `TODO`、`pending` 等占位值。机器无法证实人工审核和来源的真实性。
- 发卡维度与题型一一对应。`definition` 和 `synonym` 用 `meaning`，`cloze` 用 `usage`，`listenSpell` 用 `soundForm`，`listenChoice` 和 `spell` 用 `practice`。免拼义不得附带两类拼词卡。可选 `withdrawnCardIds` 仅包含不重复的历史卡号，不能与活动卡重叠。跨版本累计检查由升级流程承担。
- 依照 [B03 q06](../B03.md) 的 `w06/s06` 和 [A01](../../test/fixtures/identity.js) 的 `w2/s2` 逐义核对。`color` 和 `colour` 须保留各自的地区和必拼登记，每张对应拼词卡均需接受两种拼法。其他屈折变化按该句实际词形核对，此决定不扩展到同形动词义。释义拼词的英文定义不能提示答案。动态候选池也要证明存在安全排列，按 C02 的固定顺序回退搜索，最多探索 4,096 个状态。显示检查会考虑词边界、空格及弯直撇号，判分仍区分登记原文。
- `question.requiresImage` 可选，提供时必须是布尔值。必图题须同义配图、英文替代文字和署名。补句、听音选词和释义拼词不得通过替代文字或署名透露目标。听音拼词不能依赖题图。运行时图片加载失败由 D02 换题，不生成答错记录。

## 复验与边界

[测试夹具](../../test/fixtures/validationPackage.js) 的审核号、释义、路径和词表成员仅用于模拟结构，不能用于发布。以下坏样本把第一张卡改为未审核，正式命令应以 1 退出，并输出 `w06/s06/cards/b05-q0`。

```sh
node --test test/contentValidation.test.js
node -e "const p = require('./test/fixtures/validationPackage').makePackage(); p.cards[0].reviewStatus = 'draft'; console.log(JSON.stringify(p))" | npm run build:content -- -
```

检查范围是包内结构和引用。英文检查筛查字符和常见占位符，答案检查核对键与可拼性。自然度、语境是否真正不同、其他合理答案、授权真实性、拆分和音画内容仍须逐条人工审核。这里只核对媒体元数据，实际文件、摘要与分发由后续媒体和静态包流程验证。
