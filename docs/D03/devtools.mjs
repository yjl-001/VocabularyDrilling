import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { Launcher } from '@weapp-vite/miniprogram-automator'

const root = fileURLToPath(new URL('../../', import.meta.url))
const route = 'test/fixtures/spellingHost/host'
const cliPath = process.env.MINIPROGRAM_CLI_PATH || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
const headless = process.env.WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER === 'headless'
const output = path.join(root, 'dist/d03-screenshots')
fs.mkdirSync(output, { recursive: true })
const projectPath = fs.mkdtempSync(path.join(root, 'dist/d03-host-'))

async function exercise(program) {
  const page = await program.currentPage()
  assert.equal(page.path, route)
  const control = async () => page.$('#spelling')
  const get = async selector => (await control()).$(selector)
  const tap = async selector => (await get(selector)).tap()
  const wait = async predicate => {
    const deadline = Date.now() + 10000
    while (!await predicate()) {
      if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + predicate)
      await delay(50)
    }
  }
  const capture = async name => {
    if (headless) return
    await delay(350)
    await program.screenshot({ path: path.join(output, name + '.png') })
  }
  const choose = async (label, index = 0) => {
    const blocks = await (await control()).$$('.candidate')
    for (const block of blocks) {
      if (await block.text() === label && index-- === 0) return block.tap()
    }
    throw new Error('Missing tile ' + label)
  }
  const draft = async text => wait(async () => (await (await get('.draft'))?.text()) === text)
  const show = async name => {
    await (await page.$('.next')).tap()
    await wait(async () => (await page.data()).name === name && await get('.submit'))
  }
  await wait(async () => (await page.data()).name === 'fruit' && await get('.submit'))
  assert.equal(await get('input'), null)
  await choose('na')
  await choose('ba')
  await draft('naba')
  await tap('.chosen')
  await draft('ba')
  await choose('na', 1)
  await draft('bana')
  await tap('.undo')
  await draft('ba')
  await choose('na')
  await choose('na', 1)
  await draft('banana')
  assert.equal((await page.data()).submissions, 0)
  assert.equal(await get('.comparison'), null)
  await capture('draft')
  await tap('.submit')
  await wait(async () => (await page.data()).submissions === 1)
  assert.equal(await get('.submit'), null)
  assert.equal(await (await get('.expected .word')).text(), 'banana')

  await show('long')
  for (const block of ['mis', 'un', 'ter', 'stand', 'ing']) await choose(block)
  await draft('misunterstanding')
  await capture('narrow')
  await tap('.submit')
  await wait(async () => (await page.data()).submissions === 2)
  assert.equal(await (await get('.selected .changed')).text(), 'ter')
  assert.equal(await (await get('.expected .changed')).text(), 'der')
  await capture('difference')

  await show('shade')
  await choose('col')
  await choose('our')
  await tap('.submit')
  await wait(async () => (await page.data()).submissions === 3)
  assert.equal(await (await get('.expected .word')).text(), 'colour')
  assert.equal(await (await get('.title')).text(), 'Correct!')
  await capture('variant')
  await (await page.$('.next')).tap()
  await wait(async () => (await (await get('.selected .word'))?.text()) === 'banana')
  assert.equal((await page.data()).submissions, 3)
  console.log('D03 passed. Repeated tiles, undo, removal, narrow layout, differences, UK spelling and replay.')
}

try {
  for (const file of ['components/spelling-control', 'lib', 'test/fixtures/spellingSamples.js', 'test/fixtures/spellingHost']) {
    fs.cpSync(path.join(root, file), path.join(projectPath, file), { recursive: true })
  }
  const config = headless ? { appid: 'touristappid', miniprogramRoot: './' } : JSON.parse(fs.readFileSync(path.join(root, 'project.config.json')))
  fs.writeFileSync(path.join(projectPath, 'project.config.json'), JSON.stringify({ ...config, projectname: 'd03-isolated' }))
  fs.writeFileSync(path.join(projectPath, 'app.js'), 'App({})')
  fs.writeFileSync(path.join(projectPath, 'app.json'), JSON.stringify({
    pages: [route], window: { navigationBarTextStyle: 'black', navigationBarTitleText: 'Word study', navigationBarBackgroundColor: '#f3f0e8' }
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
