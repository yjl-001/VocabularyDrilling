/* global fetch */
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { promisify } = require('node:util')
const { setTimeout: delay } = require('node:timers/promises')

const source = path.join(__dirname, '../tools/task-graph')
const command = '打开任务管理.command'

// Use the real launcher and HTTP server in a disposable checkout. Never open a
// browser, contact GitHub, or write to the user's graph snapshot during tests.
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'task graph-'))
  const dir = path.join(root, 'tools', 'task-graph')
  fs.mkdirSync(dir, { recursive: true })
  for (const file of [command, 'launch.js', 'index.html', 'model.js', 'serve.js']) {
    fs.copyFileSync(path.join(source, file), path.join(dir, file))
  }
  fs.writeFileSync(path.join(root, 'TASK.md'), '## A · 基础\n- [ ] **A01 · 示例**（依赖 —）')
  const opened = path.join(root, 'opened')
  const pids = path.join(dir, 'pids')
  fs.appendFileSync(path.join(dir, 'serve.js'), "\nfs.appendFileSync('pids', process.pid + '\\n')\n")
  for (const [name, script] of Object.entries({
    git: 'exit 0', gh: 'exit 1', open: 'echo "$1" >> "$OPENED"'
  })) {
    fs.writeFileSync(path.join(root, name), '#!/bin/sh\n' + script + '\n', { mode: 0o755 })
  }
  t.after(() => {
    if (fs.existsSync(pids)) {
      for (const pid of fs.readFileSync(pids, 'utf8').match(/[1-9]\d*/g) || []) {
        try { process.kill(Number(pid)) } catch (err) { if (err.code !== 'ESRCH') throw err }
      }
    }
    fs.rmSync(root, { recursive: true, force: true })
  })
  const launch = port => promisify(execFile)(path.join(dir, command), [], {
    cwd: root, timeout: 10000,
    env: { ...process.env, PORT: String(port), PATH: root + ':' + process.env.PATH, OPENED: opened }
  })
  return { launch, root, opened, pids }
}

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}

async function freePort() {
  const server = http.createServer()
  const port = await listen(server)
  await new Promise(resolve => server.close(resolve))
  return port
}

test('double-click starts a detached task graph, then reuses it from a different working directory', async t => {
  const { launch, opened, pids } = fixture(t)
  const port = await freePort()
  const url = 'http://127.0.0.1:' + port + '/'
  await launch(port)
  const snapshot = await fetch(url + 'dist/snapshot.js')
  assert.match(await snapshot.text(), /"id":"A01"/)
  await launch(port)
  assert.equal(fs.readFileSync(opened, 'utf8'), url + '\n' + url + '\n')
  assert.match(fs.readFileSync(pids, 'utf8'), /^\d+\n$/)
})

test('the launcher refuses unrelated sites and redirects without opening or starting anything', async t => {
  const { launch, opened, pids } = fixture(t)
  let redirect = false
  const server = http.createServer((req, res) => {
    if (redirect) res.writeHead(302, { Location: '/' })
    res.end('unrelated page')
  })
  const port = await listen(server)
  t.after(() => server.close())
  await assert.rejects(launch(port), /其他服务占用/)
  redirect = true
  await assert.rejects(launch(port), /其他服务占用/)
  assert.equal(fs.existsSync(opened), false)
  assert.equal(fs.existsSync(pids), false)
})

test('invalid ports and startup failures never open the browser', async t => {
  const { launch, root, opened } = fixture(t)
  await assert.rejects(launch('invalid'), /PORT/)
  fs.writeFileSync(path.join(root, 'TASK.md'), '')
  await assert.rejects(launch(await freePort()), /启动失败/)
  assert.equal(fs.existsSync(opened), false)
})

test('a second launch during GitHub sync waits for the first server', async t => {
  const { launch, root, opened, pids } = fixture(t)
  const port = await freePort()
  const syncing = opened + '.sync'
  fs.writeFileSync(path.join(root, 'gh'), '#!/bin/sh\ntouch "$OPENED.sync"\nsleep 1\nexit 1\n')
  const first = launch(port)
  for (let i = 0; i < 100 && !fs.existsSync(syncing); i++) await delay(20)
  assert.ok(fs.existsSync(syncing))
  await Promise.all([first, launch(port)])
  assert.match(fs.readFileSync(pids, 'utf8'), /^\d+\n$/)
  assert.equal(fs.readFileSync(opened, 'utf8').trim().split('\n').length, 2)
})
