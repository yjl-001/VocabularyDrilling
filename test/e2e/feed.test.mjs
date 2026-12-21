import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Launcher } from '@weapp-vite/miniprogram-automator'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const headless = process.env.WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER === 'headless'
const cliPath = process.env.MINIPROGRAM_CLI_PATH || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'

// Isolate the initial load as well as restartSample. This harness is only
// valid for the legacy feed. Never launch a changed storage implementation.
function prepareProject(t) {
  const projectPath = fs.mkdtempSync(path.join(root, 'dist/legacy-e2e-'))
  t.after(() => fs.rmSync(projectPath, { recursive: true, force: true }))
  fs.cpSync(path.join(root, 'dist/miniprogram'), projectPath, { recursive: true })
  const page = path.join(projectPath, 'pages/feed/feed.js')
  const source = fs.readFileSync(page, 'utf8')
  assert.match(source, /restartSample\(\) \{/)
  assert.deepEqual(source.match(/wx\.(?:get|set)StorageSync\(\w+/g), [
    'wx.getStorageSync(STORAGE_KEY', 'wx.setStorageSync(STORAGE_KEY',
    'wx.getStorageSync(EVENTS_KEY', 'wx.setStorageSync(EVENTS_KEY'
  ])
  const isolated = source.replaceAll('wx.getStorageSync(', 'store.get(').replaceAll('wx.setStorageSync(', 'store.set(')
  assert.doesNotMatch(isolated, /wx\.\w*Storage/)
  fs.writeFileSync(page, 'const store = new Map()\n' + isolated)
  if (headless) {
    fs.writeFileSync(path.join(projectPath, 'project.config.json'),
      JSON.stringify({ appid: 'touristappid', miniprogramRoot: './' }))
  }
  return projectPath
}

test('feed renders, accepts an answer, and opens attribution in WeChat DevTools', { timeout: 120_000 }, async t => {
  const projectPath = prepareProject(t)
  if (!headless && !fs.existsSync(cliPath)) {
    throw new Error(`WeChat DevTools CLI not found at ${cliPath}; set MINIPROGRAM_CLI_PATH`)
  }
  let miniProgram
  try {
    miniProgram = await new Launcher().launch({
      platform: 'wechat',
      cliPath,
      projectPath,
      timeout: 90_000
    })
  } catch (error) {
    throw new Error('Unable to start WeChat DevTools automation. Enable Service Port in Settings → Security Settings, then retry.', { cause: error })
  }
  try {
    const page = await miniProgram.reLaunch('/pages/feed/feed')
    // The headless provider only supports numeric waits. Poll the same
    // conditions in both runtimes instead of assuming a render has finished.
    const waitFor = async ready => {
      const deadline = Date.now() + 10000
      while (!await ready()) {
        if (Date.now() >= deadline) throw new Error('Legacy feed did not become ready')
        await page.waitFor(40)
      }
    }
    await waitFor(() => page.$('.option'))
    await page.callMethodWithOptions('restartSample', { routeOnly: true })
    const before = await page.data()
    assert.equal(before.cards.length, 24)
    assert.equal(before.cards[0].answered, false)

    const options = await page.$$('.option-list .option')
    assert.ok(options.length >= 4)
    await options[before.cards[0].answerIndex].tap()
    await waitFor(async () => (await page.data()).cards[0].answered)
    const after = await page.data()
    assert.equal(after.cards[0].answered, true)
    assert.equal(after.cards[0].correct, true)

    const sourceLink = await page.$('.source-link')
    assert.ok(sourceLink)
    await sourceLink.tap()
    await waitFor(async () => (await miniProgram.currentPage()).path === 'pages/sources/sources')
    const sources = await miniProgram.currentPage()
    assert.equal(sources.path, 'pages/sources/sources')
  } finally {
    await miniProgram.close()
  }
})
