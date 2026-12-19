# Word Atlas 内容资源库

**Word Atlas contributors — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**

来源为 [designfuchen/word-atlas 固定提交 a921543](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55)。保留[上游内容许可](CONTENT_LICENSE.md)。词条由 AI 生成，图片和成品录音随内容授权，未获得声音模型或声音身份。上游未逐条人工审校。原作者及声音提供方未为 EnglishNativer 背书。

## 数据位置

- [source.json](source.json) 固定来源、版本、署名和校验值。逻辑来源键为上游仓库、提交及原条目 `id`。切勿根据拼写重新推导 ID，例如 `o'clock` 对应 `o-clock`。
- [entries.jsonl](entries.jsonl) 保存全部 7,298 个原词条、13,733 条释义、14,596 条双语例句及上游其他字段。仅将 `data/word-atlas.json` 的数组改为逐行 JSON，保持顺序、内容、原音标和大小写。中文字段供编辑核对。上游例句没有义项 ID。
- [media.sha256](media.sha256) 按相对路径排序，记录 22,905 段原音、7,298 张原图和 7,298 张缩略图的 SHA-256。媒体共 650,545,720 字节，按版本保存在制作机，未经转码。仓库保存可核验的清单，避免分发包随历史版本膨胀。
- 每个词条的文件以 `public/atlas/` 为根。原图与缩略图对应 `img/{id}.webp`、`thumb/{id}.webp`。美音和英音词音分别对应 `audio/us/{id}.mp3`、`audio/uk/{id}.mp3`。第一句原音 `audio/ex/{id}.mp3` 共 7,298 段，第二句 `audio/ex2/{id}.mp3` 仅 1,011 段。没有第二句音的条目不能复用第一句音。录音与实际词形、义项、全文一致后才可进入词卡。
- 在制作脚本中调用 `require('./scripts/word-atlas/catalog').loadCatalog()`。按 `entries.get('durable')` 读词条，`media.get('public/atlas/audio/ex/durable.mp3')` 给出该句音预期摘要。清单存在不等于本机已有该文件。制作前运行全量校验，只选用通过校验的文件。

## 在另一台制作机上复现

使用项目要求的 Node 版本，从项目根目录执行。也可以直接将本机已解压的同一提交根目录传给安装命令。默认库在 `~/.englishnativer/word-atlas/<完整提交>`，可在安装与验证时分别追加相同的库根目录参数。安装仅从给定目录读取固定白名单文件，不执行上游程序。下载包与解压副本是临时文件。

```sh
revision=a921543afba6b9600030f85617ef0a11c6f4ac55
staging=$(mktemp -d)
curl --fail --location --retry 2 "https://codeload.github.com/designfuchen/word-atlas/tar.gz/$revision" --output "$staging/atlas.tar.gz"
tar -xzf "$staging/atlas.tar.gz" -C "$staging" "word-atlas-$revision/data/word-atlas.json" "word-atlas-$revision/CONTENT_LICENSE.md" "word-atlas-$revision/public/atlas"
npm run atlas:import -- "$staging/word-atlas-$revision"
npm run atlas:verify
```

安装会比对原始词库、每条 JSON、许可和每份媒体。整版复制、回读校验成功后才启用新目录。重复执行会校验已有副本。发现已安装副本损坏时保留现场并报错，可改用新库根目录安装。校验过程不需要联网，不会更改应用缓存或学习记录。

## 首次入库依据

2026-12-19 从上述固定提交取得归档，并与该提交完整 Git 文件树逐文件核对大小和 Git blob ID。原始词库和索引的 7,298 个 ID、词头、等级和主题逐一相符。73 个词条分片去除媒体位标记后与原始词典各字段一致。每个媒体位均已核对实际文件。

上游同版 `PUBLIC_MANIFEST.json` 内的部分摘要过期，涉及词库、许可、索引、部分分片和 34 份月份或星期图片。这里采用该提交实际文件的 SHA-256。更新来源时须重新比对提交和内容差异，不能用失败文件的现算值覆盖当前锁定值。

本库与运行中的 24 张样卡隔离，不授予考试词表成员身份，不生成历史掌握证据。后续以词光为主要素材及新增资源制作参照，按 [PRD R1](../../docs/PRD/PRD.md) 分义补齐语境、题目、英文替代文字和必要录音。发布时保留逐项来源、许可、变更说明与人工审校状态，并同步可见的来源页。
