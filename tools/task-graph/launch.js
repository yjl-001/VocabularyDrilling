/* global fetch, AbortSignal */
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { fork, execFileSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { workspace, graphPort, starting } = require('./startup')

const dir = path.join(__dirname, 'dist')
const snapshot = path.join(dir, 'snapshot.js')

async function matches(response, filename) {
  const expected = fs.readFileSync(filename)
  let offset = 0
  for await (const chunk of response.body) {
    if (!expected.subarray(offset, offset + chunk.length).equals(chunk)) return false
    offset += chunk.length
  }
  return offset === expected.length
}

async function probe(url) {
  const options = { redirect: 'manual', signal: AbortSignal.timeout(2000) }
  const response = await fetch(url, options)
  const id = response.headers.get('x-task-graph-workspace')
  if (id === workspace && response.status === 503 && response.headers.get('x-task-graph') === 'starting') {
    return 'starting'
  }
  if (response.status === 200 && id === workspace) {
    await response.body.cancel()
    if (!fs.statSync(snapshot, { throwIfNoEntry: false })?.size) {
      throw new Error('找不到任务快照，请运行 npm run graph:refresh 后重试。')
    }
    return 'ready'
  }
  // Pre-upgrade servers have no workspace header. Require the same server
  // policy, HTML and generated local snapshot, not just the same title.
  if (!id && response.status === 200 && response.headers.get('cross-origin-resource-policy') === 'same-origin' &&
      fs.existsSync(snapshot) && await matches(response, path.join(__dirname, 'index.html'))) {
    const legacy = await fetch(url + 'dist/snapshot.js', options)
    if (legacy.status === 200 && await matches(legacy, snapshot)) return 'ready'
  }
  throw new Error(url + ' 已被其他服务占用，请检查端口或工作区。')
}

// Bind before forking. Only the winner starts a process and opens the log.
// The kernel keeps the port reserved throughout the handoff.
async function reserve(port) {
  const gate = http.createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
    starting(res)
  })
  return new Promise((resolve, reject) => {
    gate.once('error', error => {
      if (error.code === 'EADDRINUSE') resolve(null)
      else reject(error)
    })
    gate.listen(port, '127.0.0.1', () => resolve(gate))
  })
}

function startServer(gate, port) {
  fs.mkdirSync(dir, { recursive: true })
  const log = fs.openSync(path.join(dir, 'launch.log'), 'w', 0o600)
  try {
    const child = fork(path.join(__dirname, 'serve.js'), ['--reserved'], {
      cwd: __dirname, detached: true, stdio: ['ignore', log, log, 'ipc']
    })
    child.once('disconnect', () => gate.close())
    child.once('error', error => {
      console.error(error.message)
      gate.close()
    })
    child.send(port, gate)
    child.unref()
    return child
  } finally {
    fs.closeSync(log)
  }
}

async function waitUntilReady(url, child) {
  // Git and gh can run three commands with individual 30-second timeouts.
  const deadline = Date.now() + 100_000
  let waiting = false
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      throw new Error('任务图启动失败，请查看 tools/task-graph/dist/launch.log。')
    }
    let state
    try {
      state = await probe(url)
    } catch (error) {
      if (error.name !== 'TimeoutError' && !(error instanceof TypeError)) throw error
      throw new Error('无法确认 ' + url + ' 上的服务，请检查端口和启动日志。', { cause: error })
    }
    if (state === 'ready') return
    if (!waiting) console.log('正在启动任务图并同步数据…')
    waiting = true
    await delay(200)
  }
  throw new Error('等待任务图启动超时，请稍后重试。')
}

async function launch() {
  const port = graphPort()
  const url = 'http://127.0.0.1:' + port + '/'
  const gate = await reserve(port)
  let child
  function stopStartup() {
    if (gate?.listening) gate.close()
    // Only signal the detached group we started, including its Git / gh calls.
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, 'SIGTERM') } catch (err) { if (err.code !== 'ESRCH') throw err }
    }
  }
  function interrupt() {
    stopStartup()
    process.exit(1)
  }
  const signals = ['SIGHUP', 'SIGINT', 'SIGTERM']
  for (const signal of signals) process.once(signal, interrupt)
  try {
    if (gate) child = startServer(gate, port)
    await waitUntilReady(url, child)
    try {
      execFileSync('open', [url], { timeout: 10000 })
    } catch (error) {
      throw new Error('无法打开默认浏览器，请检查浏览器设置后重试。', { cause: error })
    }
  } catch (error) {
    stopStartup()
    throw error
  } finally {
    for (const signal of signals) process.off(signal, interrupt)
  }
  console.log('任务图已就绪', url)
  console.log('可以关闭此终端窗口。')
}

launch().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
