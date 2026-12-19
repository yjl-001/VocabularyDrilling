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
  for (const file of [command, 'launch.js', 'startup.js', 'index.html', 'model.js', 'serve.js']) {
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
  const launch = (port, env = {}) => promisify(execFile)(path.join(dir, command), [], {
    cwd: root, timeout: 10000,
    env: { ...process.env, PORT: String(port), PATH: root + ':' + process.env.PATH, OPENED: opened, ...env }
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

test('simultaneous cold launches create only one service process', async t => {
  const { launch, pids, opened } = fixture(t)
  const port = await freePort()
  await Promise.all(Array.from({ length: 5 }, () => launch(port)))
  assert.match(fs.readFileSync(pids, 'utf8'), /^\d+\n$/)
  assert.equal(fs.readFileSync(opened, 'utf8').trim().split('\n').length, 5)
})

test('the same HTML from a static server or another worktree is not this checkout', async t => {
  const { launch, pids, opened } = fixture(t)
  const server = http.createServer((req, res) => res.end(fs.readFileSync(path.join(source, 'index.html'))))
  const port = await listen(server)
  t.after(() => server.close())
  await assert.rejects(launch(port), /其他服务占用/)
  const other = fixture(t)
  const otherPort = await freePort()
  await other.launch(otherPort)
  await assert.rejects(launch(otherPort), /其他服务占用/)
  assert.equal(fs.existsSync(opened), false)
  assert.equal(fs.existsSync(pids), false)
})

test('only a decimal port is accepted', async t => {
  const { launch, pids, opened } = fixture(t)
  const port = await freePort()
  await assert.rejects(launch('0x' + port.toString(16)), /PORT/)
  assert.equal(fs.existsSync(opened), false)
  assert.equal(fs.existsSync(pids), false)
})

test('a missing snapshot is reported instead of reopening a broken page', async t => {
  const { launch, pids, opened } = fixture(t)
  const port = await freePort()
  await launch(port)
  fs.unlinkSync(path.join(path.dirname(pids), 'dist/snapshot.js'))
  await assert.rejects(launch(port), /快照/)
  assert.equal(fs.readFileSync(opened, 'utf8').trim().split('\n').length, 1)
  assert.match(fs.readFileSync(pids, 'utf8'), /^\d+\n$/)
})

test('Finder skips a stale Node installation and finds a compatible NVM runtime', async t => {
  const { launch, root, opened } = fixture(t)
  const bin = path.join(root, 'nvm', 'versions/node', process.version, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.symlinkSync(process.execPath, path.join(bin, 'node'))
  fs.writeFileSync(path.join(root, 'node'), '#!/bin/sh\nif [ "$1" = "--version" ]; then echo v16.20.2; else exit 19; fi\n', { mode: 0o755 })
  await launch(await freePort(), { NVM_DIR: path.join(root, 'nvm'), PATH: root + ':/usr/bin:/bin' })
  assert.ok(fs.existsSync(opened))
})

test('a browser launch error stops only a newly started server', async t => {
  const { launch, root } = fixture(t)
  const port = await freePort()
  const failOpen = () => fs.writeFileSync(path.join(root, 'open'), '#!/bin/sh\nexit 1\n')
  failOpen()
  await assert.rejects(launch(port), /浏览器/)
  await assert.rejects(fetch('http://127.0.0.1:' + port + '/'))
  fs.writeFileSync(path.join(root, 'open'), '#!/bin/sh\nexit 0\n')
  await launch(port)
  failOpen()
  await assert.rejects(launch(port), /浏览器/)
  assert.equal((await fetch('http://127.0.0.1:' + port + '/')).status, 200)
})
test('closing Terminal during startup stops the new server and its outstanding sync', async t => {
  const { launch, root, opened, pids } = fixture(t)
  const port = await freePort()
  const syncing = opened + '.sync'
  fs.writeFileSync(path.join(root, 'gh'), '#!/bin/sh\necho $$ > "$OPENED.sync"\nexec sleep 6\n')
  const first = launch(port)
  const stopped = assert.rejects(first)
  for (let i = 0; i < 150 && !fs.existsSync(syncing); i++) await delay(20)
  assert.ok(fs.existsSync(syncing))
  first.child.kill('SIGHUP')
  await stopped
  for (const file of [pids, syncing]) {
    const pid = Number(fs.readFileSync(file, 'utf8').trim())
    assert.ok(Number.isInteger(pid) && pid > 1)
    for (let i = 0; i < 50; i++) {
      try { process.kill(pid, 0) } catch { break }
      await delay(20)
    }
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  }
  assert.equal(fs.existsSync(opened), false)
})

test('a previous task graph server needs matching local data as well as HTML', async t => {
  const { launch, opened, pids } = fixture(t)
  const dir = path.join(path.dirname(pids), 'dist')
  fs.mkdirSync(dir)
  const snapshot = 'window.taskGraph = {"tasks":[{"id":"A01"}]}'
  fs.writeFileSync(path.join(dir, 'snapshot.js'), snapshot)
  let data = snapshot
  const server = http.createServer((req, res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.end(req.url === '/' ? fs.readFileSync(path.join(source, 'index.html')) : data)
  })
  const port = await listen(server)
  t.after(() => server.close())
  await launch(port)
  data = snapshot.replace('A01', 'B01')
  await assert.rejects(launch(port), /其他服务占用/)
  assert.equal(fs.readFileSync(opened, 'utf8').trim().split('\n').length, 1)
  assert.equal(fs.existsSync(pids), false)
})

test('an unresponsive listener times out without a second server or a browser', async t => {
  const { launch, opened, pids } = fixture(t)
  const server = http.createServer(() => {})
  const port = await listen(server)
  t.after(() => server.close())
  await assert.rejects(launch(port), /无法确认/)
  assert.ok(server.listening)
  assert.equal(fs.existsSync(opened), false)
  assert.equal(fs.existsSync(pids), false)
})
