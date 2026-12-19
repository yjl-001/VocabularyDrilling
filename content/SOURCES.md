# 内容来源记录

## Word Atlas 主资源库

2026-12-19 引入 [Word Atlas 固定提交 a921543](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55)。Word Atlas contributors — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。保留原词条字段，改为逐条 JSON 存储，新增媒体校验清单。插图、缩略图、成品录音保持原文件。见[版本、署名、复现和审校要求](word-atlas/README.md)。

该库用于制作后续内容。当前运行包沿用以下首批样本。

## 首批样本来源记录

核对日期：2026-10-11。

候选词筛选依据：[ECDICT](https://github.com/skywind3000/ECDICT) `ecdict.csv`，master 提交 `bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b`。下列 12 个样本词在该文件中的 `tag` 字段均包含 `cet6` 和 `ielts`：

`durable`、`subtle`、`scarce`、`feasible`、`reluctant`、`coherent`、`ambiguous`、`sustain`、`deteriorate`、`alleviate`、`inevitable`、`concise`。

筛选标签只用于候选词选择，不代表官方考试词表认证。本项目未把 ECDICT 的释义或例句复制到样本卡。24 条英文例句、题目选项、点词释义及反馈解释是为本原型编写的内容，正式发布前需要独立内容编辑复核。

当前样本未使用 Tatoeba 例句或 Open English WordNet 的词条文本。将来如引入外部例句，应逐条记录原文、句子 ID、作者、许可、修改状态及所需署名，并同步更新小程序的“内容来源”页。
