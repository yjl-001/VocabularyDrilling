import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { Launcher } from '@weapp-vite/miniprogram-automator'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = path.join(root, 'dist/d02-screenshots')
const { revision } = JSON.parse(fs.readFileSync(path.join(root, 'content/word-atlas/source.json')))
const atlas = path.join(os.homedir(), '.englishnativer/word-atlas', revision)
const route = 'test/fixtures/wordDetailHost/host'
const cliPath = process.env.MINIPROGRAM_CLI_PATH || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
fs.mkdirSync(output, { recursive: true })
const projectPath = fs.mkdtempSync(path.join(root, 'dist/d02-host-'))

async function exercise(program) {
  const page = await program.currentPage()
  assert.equal(page.path, route)
  async function waitFor(check) {
    const deadline = Date.now() + 10000
    await page.waitFor(async () => {
      if (Date.now() > deadline) throw new Error('Timed out waiting for D02 host')
      return check()
    })
  }
  async function capture(name) {
    await page.waitFor(500) // Allow native painting and the sheet transition to finish.
    await program.screenshot({ path: path.join(output, name + '.png') })
  }

  await waitFor(async () => (await page.$$('.answer')).length === 4)
  const sheet = await page.$('#lookup')
  assert.equal((await page.data()).count, 0)
  await (await page.$('.journey')).tap()
  await waitFor(async () => (await page.data()).open && await sheet.$('.illustration'))
  await capture('journey')
  assert.equal((await page.data()).count, 1)
  assert.equal(await (await sheet.$('.pronunciation')).text(), 'US /ˈdʒɝːni/')
  assert.match(await (await sheet.$('.definition')).text(), /one place to another/)
  await (await sheet.$('.toggle')).tap()
  await capture('simpler')
  assert.match(await (await sheet.$('.definition')).text(), /often/)
  await (await sheet.$('.back')).tap()
  await waitFor(async () => !(await page.data()).open)
  await capture('return')
  assert.equal((await page.data()).selected, undefined)
  await (await page.$('.hint')).tap()
  await waitFor(async () => (await page.data()).open && !(await sheet.$('.illustration')))
  await capture('fallback')
  assert.match(await (await sheet.$('.caption')).text(), /train window/)
  await (await sheet.$('.dismiss')).tap()
  await waitFor(async () => !(await page.data()).open)
  assert.equal((await page.data()).count, 1)
  await (await page.$$('.answer'))[1].tap()
  await waitFor(async () => (await page.data()).selected === 'tired')
  assert.equal((await page.data()).correct, true)
  console.log('D02 passed. Lookups 0 → 1 → 1. Answered tired on the original card.', output)
}

try {
  for (const file of ['components/word-detail', 'lib', 'test/fixtures/wordDetail.js', 'test/fixtures/wordDetailHost']) {
    fs.cpSync(path.join(root, file), path.join(projectPath, file), { recursive: true })
  }
  fs.copyFileSync(path.join(atlas, 'public/atlas/img/journey.webp'), path.join(projectPath, 'journey.webp'))
  const config = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json')))
  fs.writeFileSync(path.join(projectPath, 'project.config.json'), JSON.stringify({ ...config, projectname: 'd02-isolated' }))
  fs.writeFileSync(path.join(projectPath, 'app.js'), 'App({})')
  fs.writeFileSync(path.join(projectPath, 'app.json'), JSON.stringify({
    pages: [route],
    window: { navigationBarTextStyle: 'black', navigationBarTitleText: 'Word study', navigationBarBackgroundColor: '#f3f0e8' }
  }))
  const program = await new Launcher().launch({ platform: 'wechat', cliPath, projectPath, timeout: 90000 })
  try {
    await exercise(program)
  } finally {
    await program.close()
  }
} finally {
  fs.rmSync(projectPath, { recursive: true, force: true })
}
