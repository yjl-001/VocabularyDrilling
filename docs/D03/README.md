# 无键盘拼词控件

[原生组件](../../components/spelling-control/spelling-control.js)在同一张卡上展示所选字母块和当前拼写。点已选块移除，点 Undo 撤回最后一块。重复块按各自的槽位消耗和归还。字母块中的 ␣ 代表一个实际空格，判分保留原始空格、大小写和词内标点。

只有点 Check spelling 才调用 [C02 判分](../C02.md)。空组合不能提交。听音题尚未成功播放本句时给出英文提醒，不记错。写入失败保留组合，可再次提交。答题后并排展示用户拼写和对应的登记拆法，用下划线和颜色区分错块、漏块或多余块。

## 词流接入约定

D05 接入时，在宿主页声明 `spelling-control` 指向 `/components/spelling-control/spelling-control`，使用 `<spelling-control id="spelling" bind:graded="graded" />`。页面持有 C02 实例，调用示例见[内存宿主](../../test/fixtures/spellingHost/host.js)。

```js
const session = createSpelling(content, cardId, { records, instanceId, previousCandidates })
this.selectComponent('#spelling').open(session)
```

- `open(session)` 只同步候选、组合或已结束状态。重开同一实例保留已提交答案，不再触发事件。切卡后旧视图事件按控件序号丢弃。宿主应在切卡或回到旧卡时重新调用 `open`，未提交的编辑只存在当前 C02 实例中。
- `graded` 仅在本控件成功提交时触发一次。`event.detail` 是 C02 已写入正式作答后返回的结果，包括判分、例句、释义和语境解释。宿主据此补全原句、显示解释。回看时用 `session.result` 取得同一份反馈。不要再写一次作答。
- 触摸事件保留冒泡，未答上滑由宿主调用 `session.skip()`。失焦不会提交。提示、音频播放记录、免拼筛选、掌握证据和复习提示均由上层负责。听音题不要把目标词、释义、图片或答案写进提交前的题面。
- 字母块随可用宽度换行。宿主应为长词和较大字体预留纵向空间或允许滚动。本任务不调整运行样本、路由、构建清单或存储格式。

## 验证

2026-12-23 在微信开发者工具使用独立项目和内存数据实测。长词宿主限制为 320 CSS 像素宽，保留模拟器原屏高。完成三题后回看首题仍为三次提交。以下为原生模拟器截图，尚未做手机实测。

| 重复块与可编辑组合 | 长词窄栏 | 错块对照 | 英式拼法 |
| --- | --- | --- | --- |
| ![两块 na 分别可移除](draft.png) | ![候选与已选块换行](narrow.png) | ![ter 与 der 对照](difference.png) | ![colour 按 col 和 our 回显](variant.png) |

```sh
npm ci
node --test test/spellingControl.test.js test/spelling.test.js
npm run check
npm run test:e2e
node docs/D03/devtools.mjs
```

最后两条命令需开启微信开发者工具服务端口。第一条 E2E 验证运行中的英文词流。最后一条[脚本](devtools.mjs)从本地项目配置创建临时宿主，完成后清理副本，保留截图在 `dist/d03-screenshots/`。可用 `MINIPROGRAM_CLI_PATH` 指定 CLI。单元测试还会离线运行同一套宿主交互，检查模板无键盘或失焦绑定，另用模拟输入覆盖上滑、触摸中断、旧卡事件、音频失败与写入重试。音频使用记录夹具，未播放实际录音。

测试例句和释义为本项目新写的演示内容，香蕉和颜色的拆分沿用 [B03 样例](../B03.md)。寄送义与船只义分开。宿主不导入真实学习数据，测试文字未作为正式内容送审。
