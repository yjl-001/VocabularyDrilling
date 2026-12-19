// All Git/GitHub operations are read-only. Only start and record write local batch files.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { parseTasks, project, summarizePRs } = require('../../../../tools/task-graph/model')

const REPO = 'yjl-001/VocabularyDrilling'
const LIMIT = 1000
const FIELDS = 'number,title,headRefName,baseRefName,headRefOid,state,isDraft,reviewDecision,statusCheckRollup,isCrossRepository,body'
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
  const current = run('git', 'ls-remote', '--heads', 'origin', 'main').split('\t')[0]
  if (current !== base) throw new Error('读取期间 main 已变化，请重新核实')
  return snapshot(base, run('git', 'show', base + ':TASK.md'), rows, branches, refs, worktrees)
}

// Keep graph status semantics. Additionally detect conflicting / multi-task claims
// which the graph deliberately cannot assign to a single task.
function tokens(text, groups) {
  const all = text.matchAll(/(?:^|[^a-z0-9])([a-z]\d{2,}(?:-\d+)?)(?![a-z0-9])/gi)
  return [...new Set(Array.from(all, m => m[1].toUpperCase()).filter(id => groups.includes(id[0])))]
}

function snapshot(base, markdown, rows, branches, refs, worktrees) {
  if (!Array.isArray(rows) || rows.length >= LIMIT) throw new Error('PR 列表可能不完整')
  const graph = parseTasks(markdown)
  const groups = Object.keys(graph.groups)
  const allBranches = [...branches, ...refs]
  const ambiguous = new Set()
  for (const branch of allBranches) {
    const ids = tokens(branch.name, groups)
    if (ids.length > 1) for (const id of ids) ambiguous.add(id)
  }
  const prs = rows.flatMap(row => {
    const branch = tokens(row.headRefName, groups)
    const title = tokens(row.title, groups)
    const claims = new Set([...branch, ...title])
    if (row.state === 'OPEN' && claims.size > 1) for (const id of claims) ambiguous.add(id)
    const lines = (row.body || '').split(/\r?\n/)
    const markers = lines.filter(line => /^\s*Batch:/i.test(line))
    return summarizePRs([row], groups).map(pr => ({
      ...pr, head: row.headRefOid, fork: row.isCrossRepository, state: row.state,
      identified: claims.size === 1 && title.length === 1 && branch.length === 1,
      batch: markers.length === 1 ? /^Batch: ([a-f0-9]{12})$/.exec(lines[0])?.[1] : undefined
    }))
  })
  const { tasks } = project(graph, prs, allBranches, worktrees)
  const merged = new Set(tasks.filter(t => t.status === 'merged' && t.pr?.merged).map(t => t.id))
  for (const task of tasks) {
    task.unverified = task.deps.filter(dep => !merged.has(dep))
    task.ambiguous = ambiguous.has(task.id)
  }
  return { base, refs, tasks, prs }
}

function scopeId(base, ids) {
  return createHash('sha256').update(JSON.stringify([REPO, base, ids])).digest('hex').slice(0, 12)
}

function readScope(dir, id) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('批次编号无效')
  const prefix = path.join(dir, id)
  const scope = JSON.parse(fs.readFileSync(prefix + '.json', 'utf8'))
  if (scope.id !== id || !SHA.test(scope.base) || !Array.isArray(scope.ids) ||
      !scope.ids.length || scopeId(scope.base, scope.ids) !== id) throw new Error('批次记录不一致')
  return { ...scope, notes: prefix + '.md', reviews: prefix + '.reviews.jsonl' }
}

function list(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    .map(f => readScope(dir, f.slice(0, -5))) : []
}

function plan(dir, state) {
  const reserved = new Map(list(dir).flatMap(scope => scope.ids.map(id => [id, scope.id])))
  const ids = []
  const deferred = []
  for (const task of state.tasks) {
    if (task.status !== 'ready') continue
    const { id, ambiguous, unverified } = task
    const batch = reserved.get(id)
    if (batch || ambiguous || unverified.length) deferred.push({ id, batch, ambiguous, unverified })
    else ids.push(id)
  }
  return { id: scopeId(state.base, ids), base: state.base, ids, deferred }
}

function freeze(dir, state, expected) {
  if (!state.tasks.length) throw new Error('当前没有可执行任务，未创建批次')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  // Serialize reservations across worktrees, including simultaneous different plans.
  const lock = path.join(dir, 'start.lock')
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
  try {
    if (list(dir).some(scope => scope.id === expected)) throw new Error('批次已存在，请用 show 恢复')
    const { id, base, ids } = plan(dir, state)
    if (id !== expected) throw new Error('候选范围或基线有变化，请重新预览')
    if (!ids.length) throw new Error('当前没有可执行任务，未创建批次')
    const scope = { id, base, ids, createdAt: new Date().toISOString() }
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(scope) + '\n', { flag: 'wx', mode: 0o600 })
    return readScope(dir, id)
  } finally {
    fs.unlinkSync(lock)
  }
}

function report(scope, state) {
  const reviews = new Map()
  if (scope.reviews && fs.existsSync(scope.reviews)) {
    for (const line of fs.readFileSync(scope.reviews, 'utf8').trim().split('\n')) {
      const entry = JSON.parse(line)
      if (entry.batch !== scope.id || !scope.ids.includes(entry.id)) throw new Error('审查记录归属不符')
      reviews.set(entry.id, entry)
    }
  }
  const tasks = scope.ids.map(id => {
    const task = state.tasks.find(t => t.id === id)
    const matches = state.prs.filter(pr => pr.id === id)
    if (!task) return { id, status: 'missing', matches }
    const { title, status, deps, waiting, unverified, ambiguous, branch, worktree } = task
    return { id, title, status, deps, waiting, unverified, ambiguous, branch, worktree, matches, review: reviews.get(id) }
  })
  const outOfScope = state.prs.filter(pr => pr.batch === scope.id && !scope.ids.includes(pr.id))
    .map(({ id, number }) => ({ id, number }))
  return { scope, currentMain: state.base, tasks, outOfScope }
}

function candidate(scope, state, id, number, head, requirePassing) {
  const task = report(scope, state).tasks.find(t => t.id === id)
  if (!task || task.status === 'missing') throw new Error('任务不在批次或已移除')
  const [pr] = task.matches
  if (task.ambiguous || task.matches.length !== 1 || pr.state !== 'OPEN' || pr.fork !== false ||
      !pr.identified || pr.batch !== scope.id || String(pr.number) !== number) {
    throw new Error('PR 不唯一、已合并或批次归属不符')
  }
  if (!SHA.test(head) || pr.head !== head ||
      !state.refs.some(r => r.name === pr.branch && r.commit === head)) {
    throw new Error('受审提交与当前分支不一致')
  }
  if (requirePassing) {
    if (task.waiting.length || task.unverified.length) throw new Error('依赖未通过核实')
    if (pr.ci !== 'passed') throw new Error('CI 未通过 · ' + pr.ci)
    if (!['', 'APPROVED'].includes(pr.review)) throw new Error('GitHub 审查未通过 · ' + pr.review)
  }
  return { pr, review: task.review }
}

// The coordinator records the independent review outcome, never a GitHub approval.
function record(scope, state, id, number, base, head, result, evidence) {
  if (!['pass', 'blocked'].includes(result) || !evidence?.trim()) throw new Error('请提供审查结论和证据')
  if (base !== state.base) throw new Error('受审基线已变化')
  const { pr } = candidate(scope, state, id, number, head, result === 'pass')
  const entry = { batch: scope.id, id, number, branch: pr.branch, base, head, result, evidence, at: new Date().toISOString() }
  fs.appendFileSync(scope.reviews, JSON.stringify(entry) + '\n', { mode: 0o600 })
  return entry
}

// Authorization, review threads, required checks and branch rules still need live verification.
function check(scope, state, id, number, reviewedHead) {
  const { pr, review } = candidate(scope, state, id, number, reviewedHead, true)
  if (review?.result !== 'pass' || !review.evidence?.trim() || review.number !== number ||
      review.branch !== pr.branch || review.head !== reviewedHead) throw new Error('缺少匹配且通过的最新审查记录')
  if (review.base !== state.base) throw new Error('受审基线已变化，需复核增量')
  return { currentMain: state.base, id, pr, review }
}

function main([action, ...args]) {
  const dir = path.join(run('git', 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'englishnativer-batches')
  if (action === 'list' && !args.length) return list(dir)
  if (action === 'plan' && !args.length) {
    const state = live()
    return report(plan(dir, state), state)
  }
  if (action === 'start' && args.length === 1) {
    const state = live()
    return report(freeze(dir, state, args[0]), state)
  }
  if (action === 'show' && args.length === 1) return report(readScope(dir, args[0]), live())
  if (action === 'record' && args.length === 7) return record(readScope(dir, args[0]), live(), ...args.slice(1))
  if (action === 'check' && args.length === 4) return check(readScope(dir, args[0]), live(), ...args.slice(1))
  throw new Error('用法：plan | start 预览编号 | list | show 批次 | record 批次 任务 PR数字 baseSHA headSHA pass或blocked 证据 | check 批次 任务 PR数字 受审完整SHA')
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2)), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { snapshot, plan, freeze, readScope, report, record, check }
