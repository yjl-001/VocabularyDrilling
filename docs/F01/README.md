# F01 · 词表选择

[独立选择页](../../features/books/books.wxml)支持同时选择六级和雅思，或只选其中一本。第一次打开时两本都选中。点选立即保存，至少保留一本。下方截图来自微信开发者工具的隔离项目，词表成员和学习记录均为测试数据。

| 双选去重 | 查看排除和暂缓原因 | 保留最后一本 |
| --- | --- | --- |
| ![双选，当前掌握 2 词，共 4 词](both.png) | ![同表重复、纯专名和缩写待核](reasons.png) | ![只选六级，保留最后一本](minimum.png) |

## 统计口径

- 候选、纳入计划、排除和暂缓取自 [B04 汇总](../B04/README.md)。每本的候选数等于后三项之和。排除包含同表重复和纯专名，暂缓项按词义、词形、大小写或缩写、专业用法列出。
- 当前可学数由 [A03](../../lib/wordPool.js) 按当前内容包中正式纳入的成员计算。两表重叠词在各自词表各算一次，双选合计只算一次。点查未选词表中的词不增加成员。
- [C04](../../lib/progressStages.js) 回放本机记录和原发卡版本，只有主要义全部当前达标才计入已掌握。错后待巩固的词退出当前掌握数，历史证据保留。
- [B04 冻结摘要](../B04/freeze.json)仅用于制作预算，D01 样本的成员关系为空。二者直接组合时，两表当前可学数均为 0。测试另用 B04 规则处理一小组模拟候选，生成独立的示例成员。没有打包考试词表原文、上游媒体或真实学习记录。

## 接入约定

F05 负责注册路由、入口和刷新词流。当前页面与依赖保持独立，未进入运行包。装配页的四个同名文件时，宿主在页面脚本中调用 `Page(createBooksPage(load))`。每次 `onShow` 通过 `load()` 获取以下输入。

| 输入 | 来源 |
| --- | --- |
| `storage` | 小程序本机存储，提供 `getStorageSync` 和 `setStorageSync` |
| `records` | A02 记录实例，读取历史和 C07 发卡间隔 |
| `content` | 当前有效内容包，含词条、主要义、实际成员、语境和免拼决定 |
| `inventory` | 与内容包来源版本对应的 B04 汇总，包含 `books` 和 `perBook` |
| `previousPackages` | 以前各发卡版本的语境与免拼快照，按内容版本去重，不含当前版本 |

单独的本机键 `english_nativer_preferences:books` 保存 `{ storageVersion: 1, data: { bookIds } }`。读取 [readBookIds(storage)](../../lib/bookSelection.js) 的结果可直接作为 A03、C07 和进度页的 `bookIds`。缺省为 `['cet6', 'ielts']`。记录无法读取时显示重试，写入失败时保留原选择，可再次点选。切换不重写作答、排程、查询或续刷位置，不上传数据。

## 复测

使用项目支持的 Node.js 版本，在仓库根目录运行。

```sh
npm ci
npm run check
node --test test/bookSelection.test.js
WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER=headless node docs/F01/devtools.mjs
```

微信开发者工具启用服务端口后运行 `npm run test:e2e` 验证现有英文词流，再运行 `node docs/F01/devtools.mjs` 验证独立页面。可用 `MINIPROGRAM_CLI_PATH` 指定开发者工具路径。脚本在 `dist/` 下创建临时项目，复用本地项目配置，页面仅访问内存存储。结束时移除该临时项目，保留模拟器截图到 `dist/f01-screenshots/`。

2026-12-23 用 Node.js 24.24.0 实测。初始六级掌握 1/2，雅思 2/3，重叠 1 词，双选合计 2/4。展开原因后切至六级，尝试取消最后一本，重新打开页面仍保留六级 1/2。恢复双选后只选雅思，显示 2/3。单元测试另重建记录实例验证持久化。未做手机真机或全量包验收。
