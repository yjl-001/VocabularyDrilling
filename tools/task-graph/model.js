const ID = /^[A-Z]\d{2,}(?:-\d+)?$/

// Markdown checkboxes belong to the coordinator. Never write status back.
function parseTasks(markdown) {
  const groups = {}
  const tasks = []
  let group
  let current
  for (const [index, line] of markdown.split(/\r?\n/).entries()) {
    if (/^## /.test(line)) {
      const header = line.match(/^## ([A-Z]) · (.+)$/)
      group = header?.[1]
      if (group) groups[group] = header[2].trim()
      current = null
    } else if (/^- \[[^\]]*\]/.test(line)) {
      const row = line.match(/^- \[([ xX])\]\s+\*\*(\S+) · (.+?)\*\*.*?（依赖\s+([^）]+)）/)
      if (!row || !group || !ID.test(row[2]) || row[2][0] !== group) {
        throw new Error('TASK.md 第 ' + (index + 1) + ' 行的编号、分组或依赖格式有误')
      }
      const [, check, id, title, refs] = row
      const deps = refs.trim() === '—' ? [] : refs.trim().split(/\s+/)
      if (tasks.some(t => t.id === id)) throw new Error('重复任务 ' + id)
      if (deps.length !== new Set(deps).size) throw new Error(id + ' 存在重复依赖')
      current = { id, title, group, deps, checked: check !== ' ', description: '' }
      tasks.push(current)
    } else if (current && /^ {2}\S/.test(line)) {
      current.description += (current.description ? '\n' : '') + line.trim()
    }
  }
  if (!tasks.length) throw new Error('TASK.md 中没有任务')
  const byId = new Map(tasks.map(t => [t.id, t]))
  const path = []
  function rank(id) {
    const task = byId.get(id)
    if (!task) throw new Error(path.at(-1) + ' 引用未知任务 ' + id)
    if (path.includes(id)) throw new Error('循环依赖 ' + [...path, id].join(' → '))
    if (task.rank === undefined) {
      path.push(id)
      task.rank = Math.max(-1, ...task.deps.map(rank)) + 1
      path.pop()
    }
    return task.rank
  }
  for (const task of tasks) rank(task.id)
  return { groups, tasks }
}

function ciState(checks = []) {
  const states = checks.map(check => check.conclusion || check.state || check.status)
  if (states.some(s => ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'].includes(s))) return 'failed'
  if (states.some(s => !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(s))) return 'pending'
  return states.includes('SUCCESS') ? 'passed' : 'none'
}

// Match a task token in the branch first, then the title. A mention in
// a PR body (for example a prerequisite) is never evidence of completion.
function taskId(text) {
  return text.match(/(?:^|[^a-z0-9])([a-z]\d{2,}(?:-\d+)?)(?![a-z0-9])/i)?.[1].toUpperCase()
}

function summarizePRs(rows) {
  return rows.filter(pr => pr.baseRefName === 'main' && pr.state !== 'CLOSED').map(pr => ({
    id: taskId(pr.headRefName) || taskId(pr.title),
    number: pr.number, branch: pr.headRefName, commit: pr.headRefOid.slice(0, 7),
    merged: pr.state === 'MERGED', draft: pr.isDraft, review: pr.reviewDecision,
    ci: ciState(pr.statusCheckRollup)
  })).filter(pr => pr.id)
}

function project(markdown, prs, branches, worktrees) {
  const { tasks, groups } = parseTasks(markdown)
  const done = new Set()
  for (const task of tasks) {
    const matches = prs.filter(pr => pr.id === task.id)
    const pr = matches.find(p => !p.merged) || matches[0]
    const branch = branches.find(b => taskId(b.name) === task.id)
    task.pr = pr
    task.branch = pr?.branch || branch?.name
    task.commit = pr?.commit || branch?.commit
    task.worktree = worktrees.includes(task.branch)
    if (pr?.ci === 'failed') task.status = 'failed'
    else if (pr && !pr.merged) task.status = pr.review === 'CHANGES_REQUESTED' ? 'changes' : 'review'
    else if (pr?.ci === 'pending' || (pr && pr.ci === 'none' && !task.checked)) task.status = 'review'
    else if (pr?.merged || task.checked) task.status = 'merged'
    else if (branch) task.status = 'active'
    if (task.status === 'merged') done.add(task.id)
    task.mismatch = Boolean(pr && pr.merged !== task.checked)
  }
  for (const task of tasks) {
    task.waiting = task.deps.filter(id => !done.has(id))
    task.status ||= task.waiting.length ? 'blocked' : 'ready'
  }
  return { tasks, groups }
}

module.exports = { parseTasks, ciState, taskId, summarizePRs, project }
