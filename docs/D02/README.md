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
- 基础释义取自当前例句或选项的 `gloss`。仅用该处给定的词义 ID 查找 `simplerDefinition`、例句和配图。点词位置或选项本身被拒审、待审时不展示，也不写查询。所指词条或词义未通过审校、缺失或不唯一时只显示该处可用的英文释义，不挂接补充材料或写入回访。未指定词义 ID 的有效点查沿用 C05 的原句记录。
- 同义多例句中优先选择所点词形、有安全读音的例句。明确未通过审校的例句、词形、语境及相关资源不参与展示。例句目标词形、`wordAudioId`、读音记录的例句 ID 和词形均匹配时才显示音标，有美音时优先美音。现有点词位置没有逐处读音绑定。核对同义同拼写的词音和句音时，只要同一口音下的有效音标互相冲突（如过去式与现在式的 `read`），就保留英文例句并隐藏音标。英美音标不同时，需要有同一句同一词位的两种口音相互印证，否则也隐藏音标。句音仅用于识别歧义，显示的音标只取自匹配词音。简化解释、例句、读音、替代文字和署名也过滤本题目标词及登记变形。无词义映射仍可读本句英文。此入口只支持 C01 的选择题，拼词题不通过它显示提示。
- 可选配图按 `Sense.imageId` 获取同义项的 `ImageAsset.path`、英文 `alt` 和有许可的来源。缺项不显示图片。加载失败时显示英文替代文字，仍可读释义与例句。D05 传入已核验的本地或缓存路径，正式内容仍需 B05 校验及人工复核。
- 题面本身依赖图片时，在曝光前调用 `prepareQuestionImage(content, cardId, replace)`。`question.requiresImage` 缺省或为 `false` 时返回 `null`，非布尔值按无效题图换题。设为 `true` 后用返回值的 `picture` 渲染题图，将原生加载成功和失败事件分别绑定至该次的 `loaded()`、`failed()`。仅在 `status === 'ready'` 后开放作答。选词补句、听音选词、释义拼词的题图替代文字和署名不能出现目标词及登记变形。该检查失败、缺图、加载失败或听音拼词错误依赖图片时调用一次 `replace({ cardId, reason: 'image-unavailable' })`，宿主直接改取下一道可用题，不记错。切卡时丢弃前一实例的事件。

## 验证记录

2026-12-19 在微信开发者工具内编译独立宿主，全部记录均为内存合成数据。点击 `journey` 时查询从 0 变为 1，简化和关闭后仍为 1。点击测试页下划线提示行故意加载缺失图，关闭后原卡可正常选择 `tired`，查询仍为 1。以下为开发者工具模拟器截图，未做手机实测。

| 本句释义 | 简化解释 | 图片失败 | 关闭返回 |
| --- | --- | --- | --- |
| ![含配图和音标](journey.png) | ![简化后仍保留例句](simpler.png) | ![替代文字和例句](fallback.png) | ![原卡未作答](return.png) |

- 运行 `node --test test/wordDetail*.test.js` 复测点查逻辑和离线组件交互。覆盖四类挖空题、同形异音与乱序、英美音选择、拒审回访隔离、异常资源与重复换题。测试夹具是独立草稿，不代表正式内容已获人工批准。
- 运行 `npm run test:e2e` 复测本分支的旧版学习页。脚本在启动前确认旧页存储调用并在隔离副本中替换为内存。等待首组选项后按路由调用 `restartSample`，验证原有 24 张卡、作答及来源页。离线可设置 `WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER=headless`。D01 更新学习页后由其英文脚本覆盖该入口。

## 复现独立宿主

在项目根目录运行以下命令。原生步骤需要默认位置的已安装 Word Atlas 资源、可用于本地测试的项目 AppID 和已开启服务端口的微信开发者工具。可通过环境变量 `MINIPROGRAM_CLI_PATH` 指定 CLI 路径。只做离线验证时使用上面的专项测试即可。

```sh
npm ci
npm run atlas:verify
node docs/D02/devtools.mjs
```

[复测脚本](devtools.mjs)在 `dist/` 下创建独立项目，沿用本地项目配置。开发者工具可能向微信查询项目身份。宿主只使用内存合成数据，验证释义、简化、关闭、缺图和继续答题。结束时清理临时宿主，将四张截图保留在 `dist/d02-screenshots/`。不上传版本，不修改运行中的词流或学习记录。

## 素材

[Word Atlas contributors](https://github.com/designfuchen/word-atlas/tree/a921543afba6b9600030f85617ef0a11c6f4ac55) — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。按[来源记录](../../content/word-atlas/README.md)运行 `npm run atlas:verify`。使用原条目 `journey` 的美音音标和 [public/atlas/img/journey.webp](https://github.com/designfuchen/word-atlas/blob/a921543afba6b9600030f85617ef0a11c6f4ac55/public/atlas/img/journey.webp)。原图未改动，仅在截图中缩放显示。例句、释义和替代文字为测试新作。未附录音，未将媒体加入运行包。
