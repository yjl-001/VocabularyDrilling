/* global fetch, AbortSignal */
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')

const page = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')

async function probe(url) {
  let response
  try {
    response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) })
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return 'stopped'
    throw new Error('无法确认本地服务，请检查 ' + url, { cause: error })
  }
  if (response.status === 503 && response.headers.get('x-task-graph') === 'starting') return 'starting'
  // Only reuse the task graph. Never open a redirect or an unrelated service.
  if (response.status !== 200 || await response.text() !== page) {
    throw new Error(url + ' 已被其他服务占用。请关闭占用该端口的服务，或按 README 选择其他端口。')
  }
  return 'ready'
}

function startServer(port) {
  const dir = path.join(__dirname, 'dist')
  fs.mkdirSync(dir, { recursive: true })
  const log = fs.openSync(path.join(dir, 'launch.log'), 'w', 0o600)
  try {
    const child = spawn(process.execPath, ['serve.js'], {
      cwd: __dirname, env: { ...process.env, PORT: String(port) },
      detached: true, stdio: ['ignore', log, log]
    })
    child.unref()
    return child
  } finally {
    fs.closeSync(log)
  }
}

async function launch() {
  const port = Number(process.env.PORT || 4178)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是 1 到 65535 之间的整数')
  const url = 'http://127.0.0.1:' + port + '/'
  let state = await probe(url)
  if (state !== 'ready') {
    console.log('正在启动任务图并同步数据…')
    const child = state === 'stopped' ? startServer(port) : null
    // Initial sync can run three commands with individual 30-second timeouts.
    const deadline = Date.now() + 100_000
    do {
      await delay(200)
      state = await probe(url)
      if (state === 'stopped' && (!child || child.exitCode !== null || child.signalCode !== null)) {
        throw new Error('任务图启动失败，请查看 tools/task-graph/dist/launch.log。')
      }
    } while (state !== 'ready' && Date.now() < deadline)
    if (state !== 'ready') {
      child?.kill()
      throw new Error('等待任务图启动超时，请稍后重试。')
    }
  }
  console.log('任务图已就绪', url)
  execFileSync('open', [url])
  console.log('可以关闭此终端窗口。')
}

launch().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
