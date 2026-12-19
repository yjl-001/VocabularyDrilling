const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { parseTasks, project, summarizePRs } = require('./model')

const { workspace, graphPort, starting } = require('./startup')

const root = path.resolve(__dirname, '../..')
const repository = 'yjl-001/VocabularyDrilling'
const output = path.join(__dirname, 'dist')
const snapshot = path.join(output, 'snapshot.js')
const prefix = 'window.taskGraph = '

async function run(command, ...args) {
  const { stdout } = await promisify(execFile)(command, args, {
    cwd: root, timeout: 30000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: '1' }
  })
  return stdout.trim()
}

async function github(groups) {
  const fields = 'number,title,headRefName,baseRefName,headRefOid,state,isDraft,reviewDecision,statusCheckRollup'
  const rows = JSON.parse(await run('gh', 'pr', 'list', '--repo', repository,
    '--state', 'all', '--base', 'main', '--limit', '1000', '--json', fields))
  if (rows.length >= 1000) throw new Error('PR limit')
  return { prs: summarizePRs(rows, groups), syncedAt: new Date().toISOString() }
}

async function collect() {
  const parsed = parseTasks(fs.readFileSync(path.join(root, 'TASK.md'), 'utf8'))
  const local = await run('git', 'for-each-ref', '--format=%(refname:short) %(objectname:short)', 'refs/heads/')
  const branches = local.split('\n').map(row => {
    const [name, commit] = row.split(' ')
    return { name, commit }
  })
  const tree = await run('git', 'worktree', 'list', '--porcelain')
  const worktrees = Array.from(tree.matchAll(/^branch refs\/heads\/(.+)$/gm), m => m[1])
  let remote
  let offline = false
  try {
    remote = await github(Object.keys(parsed.groups))
  } catch {
    offline = true
    const cache = fs.existsSync(snapshot) && JSON.parse(fs.readFileSync(snapshot, 'utf8').slice(prefix.length))
    remote = cache?.remote || { prs: [], syncedAt: null }
  }
  const graph = project(parsed, remote.prs, branches, worktrees)
  const data = { ...graph, repository, remote, offline, generatedAt: new Date().toISOString() }
  fs.mkdirSync(output, { recursive: true })
  const temp = snapshot + '.' + process.pid
  fs.writeFileSync(temp, prefix + JSON.stringify(data).replaceAll('<', '\\u003c'))
  fs.renameSync(temp, snapshot)
  return data
}

function listen(port, handle) {
  const host = '127.0.0.1:' + port
  const files = new Map([
    ['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']],
    ['/theme.js', ['theme.js', 'text/javascript']],
    ['/style.css', ['style.css', 'text/css']], ['/app.js', ['app.js', 'text/javascript']],
    ['/dist/snapshot.js', ['dist/snapshot.js', 'text/javascript']]
  ])
  let refreshing
  // Reserve the port before collecting so a repeated launch waits for this sync.
  let loading = true
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    if (req.headers.host !== host) return res.writeHead(403).end()
    if (loading) return starting(res)
    if (req.url === '/') res.setHeader('X-Task-Graph-Workspace', workspace)
    if (req.url === '/refresh' && req.method === 'POST') {
      if (req.headers.origin !== 'http://' + host || req.headers['x-task-graph'] !== 'refresh') {
        return res.writeHead(403).end()
      }
      res.setHeader('Content-Type', 'application/json')
      try {
        refreshing ||= collect().finally(() => { refreshing = null })
        res.end(JSON.stringify(await refreshing))
      } catch (err) {
        console.error(err.message)
        res.writeHead(500).end(JSON.stringify({ error: '刷新失败，请检查终端与 TASK.md' }))
      }
      return
    }
    const file = files.get(req.url)
    if (req.method !== 'GET' || !file) return res.writeHead(404).end()
    fs.readFile(path.join(__dirname, file[0]), (error, data) => {
      if (error) return res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(data)
    })
  })
  server.on('error', fail)
  server.once('listening', async () => {
    if (handle) process.disconnect()
    try {
      await initialSnapshot()
      loading = false
      console.log('任务依赖图  http://' + host)
    } catch (error) {
      server.close()
      fail(error)
    }
  })
  if (handle) server.listen(handle)
  else server.listen(port, '127.0.0.1')
}

async function initialSnapshot() {
  const data = await collect()
  console.log(data.tasks.length + ' 个任务 · 快照已生成 ' + snapshot)
  if (data.offline) console.warn('GitHub 未连接，请检查 gh 登录和网络。当前使用缓存或本地数据。')
}

function fail(error) {
  console.error(error.message)
  process.exitCode = 1
}

if (process.argv.includes('--snapshot')) initialSnapshot().catch(fail)
else if (process.send && process.argv.includes('--reserved')) {
  process.once('message', (port, handle) => listen(port, handle))
} else listen(graphPort())
