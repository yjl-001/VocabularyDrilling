import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { URL, fileURLToPath } from 'node:url'
import { Launcher } from '@weapp-vite/miniprogram-automator'
import { bookSample } from '../../test/fixtures/bookSelection.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = path.join(root, 'dist/f01-screenshots')
const route = 'pages/books/books'
const headless = process.env.WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER === 'headless'
const cliPath = process.env.MINIPROGRAM_CLI_PATH || '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
fs.mkdirSync(output, { recursive: true })
const projectPath = fs.mkdtempSync(path.join(root, 'dist/f01-host-'))

function prepare() {
  fs.cpSync(path.join(root, 'features/books'), path.join(projectPath, 'pages/books'), { recursive: true })
  fs.cpSync(path.join(root, 'lib'), path.join(projectPath, 'lib'), { recursive: true })
  fs.copyFileSync(path.join(root, 'app.wxss'), path.join(projectPath, 'app.wxss'))
  const config = headless ? { appid: 'touristappid', miniprogramRoot: './' }
    : JSON.parse(fs.readFileSync(path.join(root, 'project.config.json')))
  fs.writeFileSync(path.join(projectPath, 'project.config.json'), JSON.stringify({ ...config, projectname: 'f01-isolated' }))
  fs.writeFileSync(path.join(projectPath, 'app.js'), 'App({})')
  fs.writeFileSync(path.join(projectPath, 'app.json'), JSON.stringify({ pages: [route], style: 'v2' }))

  // Only the copied page gets a host. The in-memory store survives reLaunch
  // but cannot read or write real preferences, even during initial startup.
  const { content, inventory, entries } = bookSample()
  fs.appendFileSync(path.join(projectPath, route + '.js'), `
    const { createLearningRecords } = require('../../lib/learningRecords')
    const entries = new Map(${JSON.stringify([...entries])})
    const storage = {
      getStorageSync: key => entries.get(key),
      setStorageSync: (key, value) => entries.set(key, value),
      getStorageInfoSync: () => ({ keys: [...entries.keys()] })
    }
    Page(createBooksPage(() => ({
      storage, records: createLearningRecords(storage), content: ${JSON.stringify(content)},
      inventory: ${JSON.stringify(inventory)}
    })))
  `)
}

async function exercise(program) {
  let page = await program.currentPage()
  assert.equal(page.path, route)
  const wait = async predicate => {
    const deadline = Date.now() + 10000
    while (!predicate(await page.data())) {
      if (Date.now() > deadline) throw new Error('Timeout waiting for ' + predicate)
      await delay(50)
    }
  }
  const tap = async selector => (await page.$(selector)).tap()
  const capture = async name => {
    if (headless) return
    await delay(450)
    await program.screenshot({ path: path.join(output, name + '.png') })
  }
  await wait(data => data.selection?.combined.total === 4)
  assert.equal((await page.data()).selection.combined.mastered, 2)
  await capture('both')
  await tap('.details')
  await wait(data => data.expanded === 'cet6')
  assert.equal((await page.$$('.reason')).length, 3)
  await capture('reasons')
  await tap('.details')
  await tap('.ielts')
  await wait(data => data.selection.combined.total === 2)
  await tap('.cet6')
  await wait(data => data.message.includes('至少'))
  await capture('minimum')
  page = await program.reLaunch('/' + route)
  await wait(data => data.selection?.combined.total === 2)
  assert.deepEqual((await page.data()).selection.bookIds, ['cet6'])
  await tap('.ielts')
  await wait(data => data.selection.combined.total === 4)
  await tap('.cet6')
  await wait(data => data.selection.combined.total === 3)
  assert.equal((await page.data()).selection.combined.mastered, 2)
  await capture('ielts')
  console.log('F01 passed: both 2/4, CET6 1/2 retained after reLaunch, IELTS 2/3.')
}

try {
  prepare()
  const program = await new Launcher().launch({ platform: 'wechat', cliPath, projectPath, timeout: 90000 })
  try {
    await exercise(program)
  } finally {
    await program.close()
  }
} finally {
  fs.rmSync(projectPath, { recursive: true, force: true })
}
