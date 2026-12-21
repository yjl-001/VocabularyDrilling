import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Launcher } from '@weapp-vite/miniprogram-automator'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const projectPath = path.join(root, 'dist/feed-e2e')
const cliPath = process.env.MINIPROGRAM_CLI_PATH || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
const headless = process.env.WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER === 'headless'

// Isolate even the initial page load, before the automator can send commands.
// Never clear or modify a developer's saved progress or DevTools settings.
function prepareProject() {
  fs.cpSync(path.join(root, 'dist/miniprogram'), projectPath, { recursive: true })
  const source = path.join(projectPath, 'pages/feed/feed.js')
  const code = fs.readFileSync(source, 'utf8')
  assert.match(code, /createFeed\(wx\)/)
  fs.writeFileSync(source, code.replace('createFeed(wx)', "createFeed(require('./memory'))"))
  fs.writeFileSync(path.join(projectPath, 'pages/feed/memory.js'), `
    const data = new Map()
    module.exports = {
      getStorageSync: key => data.get(key),
      setStorageSync: (key, value) => data.set(key, value),
      getStorageInfoSync: () => ({ keys: Array.from(data.keys()) })
    }
  `)
  if (headless) {
    fs.writeFileSync(path.join(projectPath, 'project.config.json'),
      JSON.stringify({ appid: 'touristappid', miniprogramRoot: './' }))
  }
}

// The headless provider only accepts a duration in page.waitFor.
// Evaluate the predicate here so both providers check the same state.
async function until(predicate) {
  const deadline = Date.now() + 10000
  while (!await predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + predicate)
    await delay(40)
  }
}

test('English choices, lookups, review and resume in the built feed', { timeout: 150_000 }, async () => {
  if (!headless && !fs.existsSync(cliPath)) throw new Error('Set MINIPROGRAM_CLI_PATH to the WeChat DevTools CLI.')
  prepareProject()
  const miniProgram = await new Launcher().launch({
    platform: 'wechat', cliPath, projectPath, timeout: 90_000
  })
  try {
    const page = await miniProgram.currentPage()
    const snapshot = async name => {
      if (process.env.D01_SCREENSHOTS !== '1' || headless) return
      const dir = path.join(root, 'docs/D01')
      fs.mkdirSync(dir, { recursive: true })
      await miniProgram.screenshot({ path: path.join(dir, name + '.png') })
    }
    const wait = predicate => until(async () => predicate(await page.data()))
    const swipe = async current => {
      if (headless) await page.callMethod('onSwiperChange', { detail: { current } })
      else await (await page.$('swiper')).swipeTo(current)
      await wait(data => data.current === current)
    }
    await wait(data => data.cards?.length === 24 || data.error)
    const before = await page.data()
    assert.equal(before.error, '')
    assert.equal(before.current, 0)
    assert.equal(before.cards[0].kind, 'definition')
    await snapshot('meaning')
    await (await page.$$('.active .word'))[1].tap()
    await wait(data => data.tip?.word === 'boots')
    await snapshot('lookup')
    await (await page.$('.tip-close')).tap()
    await wait(data => data.tip === null)

    const answers = await page.$$('.active .answer')
    assert.equal(answers.length, 4)
    await answers[0].tap()
    await wait(data => data.cards[0].answered)
    assert.equal((await page.data()).cards[0].correct, false)
    await snapshot('feedback')

    await swipe(1)
    await snapshot('synonym')
    await (await page.$('.active .lookup')).tap()
    await wait(data => data.tip?.word === 'obvious')
    await (await page.$('.tip-close')).tap()
    await wait(data => data.tip === null)
    assert.equal((await page.data()).cards[1].answered, false)
    await swipe(2)
    await swipe(1)
    assert.equal((await page.data()).cards[1].skipped, true)
    await (await page.$('.active .reveal')).tap()
    await wait(data => data.cards[1].revealed)
    await swipe(0)
    assert.equal((await page.data()).cards[0].options[0].state, 'wrong')
    await swipe(12)
    assert.equal((await page.data()).cards[12].kind, 'cloze')
    assert.equal((await page.$$('.active .lookup')).length, 0)
    await snapshot('cloze')
    await (await page.$$('.active .answer'))[2].tap()
    await wait(data => data.cards[12].correct === true)
    assert.equal((await page.data()).cards[12].feedback.word, 'durable')
    await snapshot('completed')
    const resumed = await miniProgram.reLaunch('/pages/feed/feed')
    await until(async () => (await resumed.data()).current === 13)
    assert.equal((await resumed.data()).cards[0].correct, false)
    if (headless) await resumed.callMethod('onSwiperChange', { detail: { current: 23 } })
    else await (await resumed.$('swiper')).swipeTo(23)
    await until(async () => (await resumed.data()).current === 23)
    const finalId = (await resumed.data()).cards[23].id
    await (await resumed.$('.skip-last')).tap()
    await until(async () => (await resumed.data()).cards[23].skipped)
    await (await resumed.$('.active .reveal')).tap()
    await until(async () => (await resumed.data()).cards[23].revealed)
    const last = (await resumed.data()).cards[23]
    assert.equal(last.id, finalId)
    assert.equal(last.answered, false)
    assert.ok(last.feedback.explanation)
    await snapshot('skipped')
    await (await resumed.$('.restart')).tap()
    await until(async () => (await resumed.data()).current === 0)
    assert.notEqual((await resumed.data()).cards[23].id, finalId)
    await (await resumed.$('.source-link')).tap()
    await until(async () => (await miniProgram.currentPage()).path === 'pages/sources/sources')
  } finally {
    await miniProgram.close()
  }
})
