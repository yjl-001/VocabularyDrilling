# D02 · 语境点词与图片

D02 只交付原生组件和查询逻辑。运行中的 24 张卡、构建入口、学习存储及内容版本不变。D05 负责在词流接入组件，D04 负责音频播放。这里的读音展示为口音和音标。

## 在宿主页使用

在页面 JSON 中把 `word-detail` 指向 `/components/word-detail/word-detail`，在滑动容器外放置 `<word-detail id="lookup" bind:close="closeLookup" />`。参考[内存宿主](../../test/fixtures/wordDetailHost/host.js)。

```js
const detail = openWordDetail(records, content, instanceId, {
  exampleId, tokenIndex, trigger: 'tap', view: 'current'
})
if (detail) this.selectComponent('#lookup').open(detail)
```

- 例句定位使用 C01 的 `exampleId` 和分词下标。选项查询将 `tokenIndex` 换成 `optionId`，保留对应例句 ID。选项的正式提交另走原答题流程。C01 不允许查询时返回 `null`。
- 只有当前卡主动点击才会通过 C05 保存查询。自动展示传 `trigger: 'automatic'`，回看传 `view: 'replay'`。同一实例重复开关不会重复排队。宿主在切卡前关闭浮层。关闭事件只恢复原卡操作，不调用曝光、判分、跳过或切卡。
- 基础释义取自当前例句或选项的 `gloss`。仅用该处给定的词义 ID 查找 `simplerDefinition`、例句和配图。例句目标词形、`wordAudioId`、读音记录的例句 ID 和词形均匹配时才显示 `us` 或 `uk` 音标。简化解释、例句、读音、替代文字和署名也过滤本题目标词及登记变形。无词义映射仍可读本句英文。此入口只支持 C01 的选择题，拼词题不通过它显示提示。
- 可选配图按 `Sense.imageId` 获取同义项的 `ImageAsset.path`、英文 `alt` 和有许可的来源。缺项不显示图片。加载失败时显示英文替代文字，仍可读释义与例句。D05 传入已核验的本地或缓存路径，正式内容仍需 B05 校验及人工复核。
- 题面本身依赖图片时，在曝光前调用 `prepareQuestionImage(content, cardId, replace)`。未声明 `question.requiresImage` 时返回 `null`。声明后用返回值的 `picture` 渲染题图，将原生加载成功和失败事件分别绑定至该次的 `loaded()`、`failed()`。仅在 `status === 'ready'` 后开放作答。缺图、加载失败或听音拼词错误依赖图片时调用一次 `replace({ cardId, reason: 'image-unavailable' })`，宿主直接改取下一道可用题，不记错。切卡时丢弃前一实例的事件。

## 验证记录

2026-12-19 在微信开发者工具内编译独立宿主，全部记录均为内存合成数据。点击 `journey` 时查询从 0 变为 1，简化和关闭后仍为 1。点击测试页下划线提示行故意加载缺失图，关闭后原卡可正常选择 `tired`，查询仍为 1。以下为开发者工具模拟器截图，未做手机实测。

| 本句释义 | 简化解释 | 图片失败 | 关闭返回 |
| --- | --- | --- | --- |
| ![含配图和音标](journey.png) | ![简化后仍保留例句](simpler.png) | ![替代文字和例句](fallback.png) | ![原卡未作答](return.png) |

- 用 `node --test test/wordDetail*.test.js` 复测 9 项，包括无账号的离线 WXML 组件交互。复现原生宿主时，按[宿主测试](../../test/wordDetailHost.test.js)把组件、依赖和夹具复制到独立临时项目，入口为 `test/fixtures/wordDetailHost/host`，把已核验的原图放在项目根目录命名为 `journey.webp`。
- 基线 E2E 单独用临时项目运行，学习记录改接内存。原脚本在开发者工具中调用 `restartSample` 时报告 `this.restartSample is not a function`。在临时测试副本中先 `await page.waitFor('.option')`，再 `await page.callMethodWithOptions('restartSample', { routeOnly: true })`，原有断言通过 1/1。仓库原 E2E 保持不变。离线模拟器也跑通原脚本。
- `npm run check` 通过 190 项单测和 1 项构建集成测试。原运行内容的 `validateContent()` 返回空数组。测试夹具是独立草稿，不代表正式内容已获人工批准。

## 素材

[Word Atlas contributors](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55) — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。按[来源记录](../../content/word-atlas/README.md)运行 `npm run atlas:verify`。使用原条目 `journey` 的美音音标和 [public/atlas/img/journey.webp](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/public/atlas/img/journey.webp)。原图未改动，仅在截图中缩放显示。例句、释义和替代文字为测试新作。未附录音，未将媒体加入运行包。
