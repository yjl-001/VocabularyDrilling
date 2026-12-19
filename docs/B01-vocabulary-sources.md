# B01 · CET6 与雅思候选词表来源核对

获取与核对日期为 2026-12-19。以下建议供 [B04](../TASK.md) 冻结词表时审核，依据 [PRD 的 R1、第 4 节和第 7 节](PRD/PRD.md)。本次只核对来源，未录入词表、改动样本或确认分发授权。

| 词表 | 推荐候选基准 | 范围与取舍 |
| --- | --- | --- |
| CET6 | 中国教育考试网《全国大学英语四、六级考试大纲（2016 年修订版）》词表中标 ★ 的主词目 | 按大纲明确的六级标记划界。未标星的四级基础词和右栏相关词不自动计入。ECDICT 的 `cet6` 仅用于核对差异。 |
| 雅思 | 与[首批样本](../content/SOURCES.md)同一提交的 ECDICT 中带 `ielts` 标签的词头 | 建议定位为项目自选的雅思备考词表。标签可以复查，但未区分 Academic、General Training、单项或目标分数，无从据此保证考试覆盖率。 |

## CET6 的依据与使用权

- **原件。** 2026-12-19 从[考试大纲目录](https://cet.neea.edu.cn/html1/folder/16113/1588-1.htm)核对版本并获取 [2016 年修订版 PDF](https://cet.neea.edu.cn/res/Home/1704/55b02330ac17274664f06d9d3db8249d.pdf#page=20)。原始文件 12,070,155 字节，SHA-256 为 `9166d3c03b7bc43abd9d9df91bd2ef8085b4419286f1e5ca100dea68f3cfd1f1`。
- **边界。** 印刷页 15（PDF 第 20 页）说明了星标、异形拼写和同形词分列规则。六级候选按星标主词目逐行追溯，保留页码、行序、同形词序号和原始拼写。斜线和括号标记的变体需按原版核对。同形词先保留各自来源，再审定词条和词义。大纲未给出本项目所需的词义、读音或语境。
- **许可待核。** 在上述目录与词表说明中未见允许整表提取、改编或再分发的开放许可。建议先向编制方或出版方核实能否把选编结果用于个人版、仓库和静态包，以及所需署名。当前只作边界核对，不随项目提供 PDF 或转录表。

## 雅思的依据与使用权

- **原件。** 2026-12-19 获取 skywind3000/ECDICT 的 [ecdict.csv](https://raw.githubusercontent.com/skywind3000/ECDICT/bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b/ecdict.csv)，提交 `bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b`。原始文件 65,933,428 字节，SHA-256 为 `1a6947e04785db63613a92e14903cdae7954f7e84860b10e68e5c7cbb3f9c3cf`。两本词表核对标签均用此版本。
- **边界。** 按[同版字段说明](https://raw.githubusercontent.com/skywind3000/ECDICT/bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b/README.md)解析 UTF-8 CSV，将 `tag` 按空白分词并精确匹配 `ielts`，取 `word` 作为候选。只带 `cet6` 或其他考试标签的记录不纳入雅思候选。无需两种标签同时出现。标签无法证明某个具体词义、派生词或例句属于考试范围。
- **外部对照。** [IELTS 官方写作说明的 Lexical resource 部分](https://ielts.org/take-a-test/preparation-resources/writing-test-resources)关注词汇范围、准确性和语境适切性，该页未提供可据以穷举词目的清单。剑桥大学出版社的 [IELTS Vocabulary Up to Band 6.0](https://shop.cambridge.org/english/product/2700215301)（Pauline Cullen，2021-03-15，ISBN 9781108900607）面向两类考试的特定分数段。2026-12-19 仅查阅产品页，未获取书后词表或再利用许可，故不将其并入基准。
- **许可待核。** ECDICT [同版 MIT 许可](https://github.com/skywind3000/ECDICT/blob/bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b/LICENSE)标注 `Copyright (c) 2025 Linwei`，复制其适用的软件或实质性部分需保留版权及许可声明。README 记载了多种上游来源，未逐项交代两个标签的原始清单、版本和授权链。仍需核实按标签提取、保存和分发词头与成员关系的权利。该许可不能单独证明每项第三方释义、音标或例句均可复用。
- [IELTS Partners 的版权和商标声明](https://ielts.org/legal/ielts-copyright-and-trade-mark-statement)对官网材料的个人非商业使用有署名及附加条件，对修改、再发布等另要求书面许可。商标使用另行处理。本文只引用说明页，不复制官网试题或标识，也不声明官方背书。

## 抽查结果与后续排除依据

复核时先对照以上原始文件的字节数和摘要。按 CSV 解析后的数据记录从 1 编号，不计表头。对照[大纲印刷页 16（PDF 第 21 页）](https://cet.neea.edu.cn/res/Home/1704/55b02330ac17274664f06d9d3db8249d.pdf#page=21)可复现两种差异。

| ECDICT 记录 | 词头 | 大纲六级星标 | `cet6` | `ielts` |
| --- | --- | --- | --- | --- |
| 2689 | abandon | 无 | 有 | 无 |
| 3737 | abort | 有 | 无 | 有 |

若只看 `cet6`，前者会多收、后者会漏收。另逐一核对了首批样本的 12 个词头，均有 `cet6` 和 `ielts` 两个标签。这仅验证了旧样本的筛选记录，后续词表成员变动不应改写旧卡身份或学习历史。

两本词表都应保留候选的来源版本和原始定位。按[现有词池规则](../lib/wordPool.js)规范大小写和空白，再按登记词形及稳定词条 ID 归并。同表重复保留来源并记录重复原因，跨表重叠保留两份成员关系。明显拼写错误、纯专名、无法消歧或无法审校的候选逐条记录原因，同一词条含专业义或冷僻义时，仍保留其可审校的常用义。使用权未清的材料单列待核，不进入正式包。实际纳入、排除、交集和数量留待 B04 生成。
