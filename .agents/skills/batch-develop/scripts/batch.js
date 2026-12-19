// Read the task graph from origin/main. Only "start" writes a local scope.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { parseTasks, project, summarizePRs } = require('../../../../tools/task-graph/model')

const REPO = 'yjl-001/VocabularyDrilling'
const LIMIT = 1000
const FIELDS = 'number,title,headRefName,baseRefName,headRefOid,state,isDraft,reviewDecision,statusCheckRollup,isCrossRepository'
const SHA = /^[a-f0-9]{40}$/

function run(command, ...args) {
  return execFileSync(command, args, {
    cwd: __dirname, encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' }
  }).trim()
}

function live() {
  const origin = run('git', 'remote', 'get-url', 'origin')
  if (!['https://github.com/', 'git@github.com:', 'ssh://git@github.com/']
    .some(prefix => origin.replace(/\.git$/, '').toLowerCase() === (prefix + REPO).toLowerCase())) {
    throw new Error('请核对 origin 所属仓库')
  }
  const base = run('git', 'rev-parse', 'refs/remotes/origin/main')
  const refs = run('git', 'ls-remote', '--heads', 'origin').split('\n').map(line => {
    const [commit, ref] = line.split('\t')
    return { name: ref.slice('refs/heads/'.length), commit }
  })
  if (!SHA.test(base) || !refs.some(r => r.name === 'main' && r.commit === base)) {
    throw new Error('main 已变化，请先 git fetch origin main')
  }
  const local = run('git', 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads/')
  const branches = local.split('\n').map(line => {
    const [name, commit] = line.split(' ')
    return { name, commit }
  })
  const tree = run('git', 'worktree', 'list', '--porcelain')
  const worktrees = Array.from(tree.matchAll(/^branch refs\/heads\/(.+)$/gm), m => m[1])
  const rows = JSON.parse(run('gh', 'pr', 'list', '--repo', REPO, '--state', 'all', '--base', 'main',
    '--limit', String(LIMIT), '--json', FIELDS))
  return snapshot(base, run('git', 'show', base + ':TASK.md'), rows, branches, refs, worktrees)
}

function snapshot(base, markdown, rows, branches, refs, worktrees) {
  if (!Array.isArray(rows) || rows.length >= LIMIT) throw new Error('PR 列表可能不完整')
  const graph = parseTasks(markdown)
  const groups = Object.keys(graph.groups)
  const prs = rows.flatMap(row => summarizePRs([row], groups)
    .map(pr => ({ ...pr, head: row.headRefOid, fork: row.isCrossRepository, state: row.state })))
  // Include remote-only branches so work in another checkout is not claimed twice.
  const { tasks } = project(graph, prs, [...branches, ...refs], worktrees)
  return { base, refs, tasks, prs }
}

function scopeId(base, ids) {
  return createHash('sha256').update(JSON.stringify([REPO, base, ids])).digest('hex').slice(0, 12)
}

function readyIds(state) {
  return state.tasks.filter(t => t.status === 'ready').map(t => t.id)
}

function freeze(dir, state) {
  const ids = readyIds(state)
  if (!ids.length) throw new Error('当前没有可执行任务，未创建批次')
  const id = scopeId(state.base, ids)
  const scope = { id, base: state.base, ids, createdAt: new Date().toISOString() }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, id + '.json')
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(scope) + '\n', { flag: 'wx', mode: 0o600 })
  }
  return readScope(dir, id)
}

function readScope(dir, id) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('批次编号无效')
  const scope = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8'))
  if (scope.id !== id || !SHA.test(scope.base) || !Array.isArray(scope.ids) ||
      !scope.ids.length || scopeId(scope.base, scope.ids) !== id) throw new Error('批次记录不一致')
  return { ...scope, notes: path.join(dir, id + '.md') }
}

function report(scope, state) {
  const tasks = scope.ids.map(id => {
    const task = state.tasks.find(t => t.id === id)
    const matches = state.prs.filter(pr => pr.id === id)
    if (!task) return { id, status: 'missing', matches }
    const { title, status, deps, waiting, branch, worktree } = task
    const unverified = deps.filter(dep => !state.tasks.find(t => t.id === dep).pr?.merged)
    return { id, title, status, deps, waiting, unverified, branch, worktree, matches }
  })
  return { scope, currentMain: state.base, tasks }
}

// A consistency check only. Authorization, review threads and branch rules are checked separately.
function check(scope, state, id, number, reviewedHead) {
  const task = report(scope, state).tasks.find(t => t.id === id)
  if (!task || task.status === 'missing') throw new Error('任务不在批次或已移除')
  const [pr] = task.matches
  if (task.matches.length !== 1 || pr.state !== 'OPEN' || pr.fork !== false || String(pr.number) !== number) {
    throw new Error('PR 不唯一、已合并或归属不符')
  }
  if (!SHA.test(reviewedHead) || pr.head !== reviewedHead ||
      !state.refs.some(r => r.name === pr.branch && r.commit === reviewedHead)) {
    throw new Error('受审提交与当前分支不一致')
  }
  if (task.waiting.length || task.unverified.length || pr.ci !== 'passed' ||
      !['', 'APPROVED'].includes(pr.review)) throw new Error('依赖、CI 或审查未通过')
  return { currentMain: state.base, id, pr }
}

function main([action, ...args]) {
  const dir = path.join(run('git', 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'englishnativer-batches')
  if (action === 'list' && !args.length) {
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json'))
      .map(f => readScope(dir, f.slice(0, -5))) : []
  }
  if (['plan', 'start'].includes(action) && !args.length) {
    const state = live()
    if (action === 'start') return report(freeze(dir, state), state)
    return report({ base: state.base, ids: readyIds(state) }, state)
  }
  if (action === 'show' && args.length === 1) return report(readScope(dir, args[0]), live())
  if (action === 'check' && args.length === 4) return check(readScope(dir, args[0]), live(), ...args.slice(1))
  throw new Error('用法：plan | start | list | show 批次 | check 批次 任务 PR数字 受审完整SHA')
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2)), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { snapshot, freeze, readScope, report, check }
