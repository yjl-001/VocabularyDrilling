import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { Launcher } from '@weapp-vite/miniprogram-automator'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = path.join(root, 'dist/f02-screenshots')
const cliPath = process.env.MINIPROGRAM_CLI_PATH || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
const headless = process.env.WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER === 'headless'
const route = 'pages/progress/progress'
fs.mkdirSync(output, { recursive: true })
const projectPath = fs.mkdtempSync(path.join(root, 'dist/f02-host-'))

async function exercise(program) {
  const page = await program.currentPage()
  assert.equal(page.path, route)
  async function wait(check) {
    const deadline = Date.now() + 10000
    while (!check(await page.data())) {
      if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + check)
      await delay(50)
    }
  }
  async function capture(name) {
    if (headless) return
    await delay(500)
    await program.screenshot({ path: path.join(output, name + '.png') })
  }
  async function tap(selector) {
    await (await page.$(selector)).tap()
  }
  await wait(data => data.summary || data.error)
  const { summary, period } = await page.data()
  assert.deepEqual([summary.mastered, summary.total, period.added, period.regained], [6, 12, 6, 1])
  assert.deepEqual(summary.books.map(book => book.mastered), [5, 4])
  await capture('overview')
  await (await page.$$('.day'))[4].tap()
  await wait(data => data.period.index === 4)
  assert.equal((await page.data()).period.added, 0)
  await tap('.regained')
  await wait(data => data.detail?.total === 1)
  assert.equal((await page.data()).detail.rows[0].lemma, 'journey')
  await tap('.back')
  await wait(data => !data.detail && data.period.index === 4)
  await tap('.reset')
  await wait(data => data.period.index === -1)
  await tap('.dueToday')
  await wait(data => data.detail?.total === 4)
  assert.equal((await page.data()).detail.rows[0].senses[0].stage, '待巩固')
  await capture('due')
  await tap('.back')
  await wait(data => !data.detail)
  await tap('.hero')
  await wait(data => data.detail?.total === 6)
  assert.equal((await page.data()).detail.rows[0].senses[0].sound, '2/2')
  console.log('F02 passed: 6/12 mastered, 6 new, 1 regained, 4 due today.', headless ? 'Headless' : output)
}

try {
  for (const file of ['lib', 'app.wxss', 'test/fixtures/progress.js']) {
    fs.cpSync(path.join(root, file), path.join(projectPath, file), { recursive: true })
  }
  fs.cpSync(path.join(root, 'features/progress'), path.join(projectPath, 'pages/progress'), { recursive: true })
  fs.appendFileSync(path.join(projectPath, route + '.js'), "\nPage(createProgressPage(require('../../test/fixtures/progress').preview))\n")
  const config = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json')))
  if (headless) Object.assign(config, { appid: 'touristappid', miniprogramRoot: './' })
  fs.writeFileSync(path.join(projectPath, 'project.config.json'), JSON.stringify({ ...config, projectname: 'f02-isolated' }))
  fs.writeFileSync(path.join(projectPath, 'app.js'), 'App({})')
  const { window, style } = JSON.parse(fs.readFileSync(path.join(root, 'app.json')))
  fs.writeFileSync(path.join(projectPath, 'app.json'), JSON.stringify({ pages: [route], window, style }))
  const program = await new Launcher().launch({ platform: 'wechat', cliPath, projectPath, timeout: 90000 })
  try {
    await exercise(program)
  } finally {
    await program.close()
  }
} finally {
  fs.rmSync(projectPath, { recursive: true, force: true })
}
