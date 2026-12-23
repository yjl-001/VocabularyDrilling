# 内容来源记录

## Word Atlas 主资源库

2026-12-19 引入 [Word Atlas 固定提交 a921543](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55)。Word Atlas contributors — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。保留原词条字段，改为逐条 JSON 存储，新增媒体校验清单。插图、缩略图、成品录音保持原文件。见[版本、署名、复现和审校要求](word-atlas/README.md)。

## B06 全英文小样本

2026-12-23 编制的 [english-six-draft-v2](b06/README.md) 使用上述固定版本的 10 条英文原句、2 份美音词音、10 份整句音频与 2 张可选原图。原句与媒体保持不变。目标定位、分义、场景、英文释义与改述、点词、题目、拼块、替代文字和反馈由 EnglishNativer 用 AI 辅助起草。原始条目 ID、句位、版本、素材路径、摘要与署名随草稿导出。第二稿修订摄影补句、夹克重量义和自然采光反馈，详见[修订记录](b06/README.md#草稿修订)。全部待人工确认，仅供个人版本预审。

词表成员参照 [B04 的非官方候选清单](../docs/B04/README.md) 和下方同一版本的 ECDICT，保留两个词的来源记录号与实际标签。该仓库声明 MIT 许可，Copyright (c) 2025 Linwei，标签的上游授权链仍待核。未导入其释义、例句或整份候选文件。

## D01 运行样本与迁移基线

[当前英文练习](englishSample.js) 将首批语境改编为英文选择题。释义、选项、点词和反馈由项目编写，[逐题对照](EDITORIAL_REVIEW.md)列出修订。旧样本继续作为迁移依据。运行页面未使用 B06 资源。

## 首批样本来源记录

核对日期：2026-10-11。

候选词筛选依据：[ECDICT](https://github.com/skywind3000/ECDICT) `ecdict.csv`，master 提交 `bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b`。下列 12 个样本词在该文件中的 `tag` 字段均包含 `cet6` 和 `ielts`：

`durable`、`subtle`、`scarce`、`feasible`、`reluctant`、`coherent`、`ambiguous`、`sustain`、`deteriorate`、`alleviate`、`inevitable`、`concise`。

筛选标签只用于候选词选择，不代表官方考试词表认证。本项目未把 ECDICT 的释义或例句复制到样本卡。24 条英文例句、题目选项、点词释义及反馈解释是为本原型编写的内容，正式发布前需要独立内容编辑复核。

当前样本未使用 Tatoeba 例句或 Open English WordNet 的词条文本。将来如引入外部例句，应逐条记录原文、句子 ID、作者、许可、修改状态及所需署名，并同步更新小程序的“内容来源”页。
