const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { parseTasks, ciState, summarizePRs, project } = require('../tools/task-graph/model')

const markdown = [
  '## A · 基础',
  '- [ ] **A03 · 汇总**（依赖 A01 A02）',
  '  合并两份结果。',
  '- [ ] **A01 · 原始数据**（依赖 —）',
  '- [ ] **A02 · 格式检查**（依赖 A01）',
  '## B · 交付',
  '- [ ] **B01 · 发布**（依赖 A03）'
].join('\n')

function pull(state, overrides = {}) {
  return {
    headRefName: 'feature/a01-example', headRefOid: '123456789',
    baseRefName: 'main', title: 'A01 · 原始数据', number: 7, state,
    statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }], ...overrides
  }
}

test('real TASK.md parses as a DAG with all references pointing forward by rank', () => {
  const file = path.join(__dirname, '../TASK.md')
  const source = fs.readFileSync(file, 'utf8')
  const { tasks } = parseTasks(source)
  assert.deepEqual(tasks.map(t => t.id), [...source.matchAll(/^\s*- \[[xX ]\] \*\*(\S+) · /gm)].map(row => row[1]))
  for (const t of tasks) {
    assert.ok(t.description, t.id)
    for (const id of t.deps) assert.ok(tasks.find(p => p.id === id).rank < t.rank)
  }
})

test('forward references, CRLF, checkboxes and trailing review links preserve task identity', () => {
  const source = markdown.replace('[ ] **A01', '[x] **A01').replace('（依赖 —）', '（依赖 —） [#7](url)')
  const { groups, tasks } = project(source.replaceAll('\n', '\r\n'), [], [], [])
  assert.deepEqual(groups, { A: '基础', B: '交付' })
  assert.deepEqual(tasks.map(t => t.rank), [2, 0, 1, 3])
  assert.deepEqual(tasks.map(t => t.status), ['blocked', 'merged', 'ready', 'blocked'])
  assert.deepEqual(tasks[0].waiting, ['A02'])
  assert.equal(tasks[0].description, '合并两份结果。')
})

test('malformed input, missing or repeated references and cycles do not produce a partial graph', () => {
  assert.throws(() => parseTasks(''), /没有任务/)
  assert.throws(() => parseTasks(markdown.replace('A01 A02', 'A01 Z99')), /A03.*Z99/)
  assert.throws(() => parseTasks(markdown.replace('A01 A02', 'A01 A01')), /重复依赖/)
  assert.throws(() => parseTasks(markdown.replace('A03 ·', 'A01 ·')), /重复任务/)
  assert.throws(() => parseTasks(markdown.replace('（依赖 —）', '')), /第 4 行/)
  assert.throws(() => parseTasks(markdown.replace('依赖 —', '依赖 A03')), /A03 → A01 → A03/)
  assert.throws(() => parseTasks(markdown.replace('依赖 —', '依赖 A01')), /A01 → A01/)
})

test('GitHub matches complete task tokens, excludes non-main and unmerged closed PRs', () => {
  const prs = summarizePRs([
    pull('CLOSED'), pull('MERGED', { baseRefName: 'experiment' }),
    pull('OPEN', { headRefName: 'feature/a010-name', title: 'related A01' }),
    pull('OPEN', { headRefName: 'feature/name', title: '实现 B01' }),
    pull('OPEN', { headRefName: 'feature/e02-001-batch' }),
    pull('OPEN', { headRefName: 'feature/name', title: 'abcA01xyz' })
  ])
  assert.deepEqual(prs.map(pr => pr.id), ['A010', 'B01', 'E02-001'])
  assert.equal(prs[0].commit, '1234567')
})

test('merged PRs supersede stale boxes and worktrees, unlocking only complete dependency sets', () => {
  const prs = summarizePRs([pull('MERGED'), pull('MERGED', { headRefName: 'feature/a02-check', number: 8 })])
  const { tasks } = project(markdown, prs, [{ name: 'feature/a01-example' }], ['feature/a01-example'])
  assert.equal(tasks[1].mismatch, true)
  assert.equal(tasks[1].worktree, true)
  assert.deepEqual(tasks.map(t => t.status), ['ready', 'merged', 'merged', 'blocked'])
  assert.deepEqual(tasks[3].waiting, ['A03'])
})

test('local progress, review, requested changes and CI failures are distinct and do not unlock tasks', () => {
  const branches = [{ name: 'feature/a01-task', commit: 'abc1234' }]
  const states = [
    [[], 'active'],
    [[pull('OPEN', { isDraft: true })], 'review'],
    [[pull('OPEN', { reviewDecision: 'CHANGES_REQUESTED' })], 'changes'],
    [[pull('OPEN', { statusCheckRollup: [{ state: 'FAILURE' }] })], 'failed'],
    [[pull('MERGED', { statusCheckRollup: [{ status: 'QUEUED' }] })], 'review'],
    [[pull('MERGED', { statusCheckRollup: [] })], 'review'],
    [[pull('MERGED', { statusCheckRollup: [{ conclusion: 'FAILURE' }] })], 'failed']
  ]
  for (const [rows, expected] of states) {
    const { tasks } = project(markdown, summarizePRs(rows), branches, [])
    assert.equal(tasks[1].status, expected)
    assert.equal(tasks[2].status, 'blocked')
  }
})

test('CI handles CheckRun and StatusContext, with failure taking priority over pending', () => {
  assert.equal(ciState([]), 'none')
  assert.equal(ciState([{ conclusion: 'SKIPPED' }]), 'none')
  assert.equal(ciState([{ conclusion: 'SUCCESS' }, { state: 'SUCCESS' }]), 'passed')
  assert.equal(ciState([{ conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS' }]), 'pending')
  assert.equal(ciState([{ state: 'PENDING' }, { conclusion: 'TIMED_OUT' }]), 'failed')
})

test('ignore fenced examples, keep indented tasks and reject ambiguous declarations', () => {
  const sample = ['~~~md', '## X · example', '- [ ] **X01 · sample**（依赖 —）', '~~~'].join('\n')
  const source = markdown.replace('- [ ] **A01', sample + '\n  - [ ] **A01')
  assert.deepEqual(parseTasks(source).tasks.map(t => t.id), ['A03', 'A01', 'A02', 'B01'])
  assert.throws(() => parseTasks(markdown.replace('依赖 A03）', '依赖 A03）（依赖 A01）')), /依赖/)
  assert.throws(() => parseTasks(markdown.replace('- [ ] **B01', '- [ **B01')), /格式/)
  assert.throws(() => parseTasks(markdown + '\n~~~md'), /代码块/)
  assert.throws(() => parseTasks(markdown.replace('- [ ] **B01', '- [xx] **B01')), /格式/)
  assert.equal(parseTasks(markdown + '\n- [参考](link)').tasks.length, 4)
})

test('ambiguous PR titles and version-like branches cannot silently credit another task', () => {
  const prs = summarizePRs([
    pull('MERGED', { headRefName: 'docs/notes', title: '整理 A01 和 A02 的依赖' }),
    pull('MERGED', { headRefName: 'feature/v12', title: 'B01 · 发布' })
  ], ['A', 'B'])
  assert.deepEqual(prs.map(p => p.id), ['B01'])
  assert.equal(project(markdown, prs, [], []).tasks[2].status, 'blocked')
})

test('re-evaluating the same DAG unlocks newly ready tasks without mutating the earlier snapshot', () => {
  const parsed = parseTasks(markdown)
  const before = project(parsed, [], [], [])
  const after = project(parsed, summarizePRs([pull('MERGED')]), [], [])
  assert.equal(after.tasks[2].status, 'ready')
  assert.deepEqual(after.tasks[2].waiting, [])
  assert.equal(before.tasks[2].status, 'blocked')
  assert.equal(parsed.tasks[2].status, undefined)
})

test('a missing check rollup cannot discard successful sync data for other PRs', () => {
  const prs = summarizePRs([
    pull('MERGED'),
    pull('OPEN', { headRefName: 'feature/a02-test', statusCheckRollup: null })
  ])
  assert.deepEqual(prs.map(p => p.ci), ['passed', 'none'])
  assert.equal(project(markdown, prs, [], []).tasks[0].status, 'blocked')
})

test('a follow-up PR never revokes an existing accepted merge or hides its own failed checks', () => {
  const prs = summarizePRs([
    pull('OPEN', { number: 14, statusCheckRollup: [{ state: 'FAILURE' }] }),
    pull('MERGED')
  ])
  for (const rows of [prs, [...prs].reverse()]) {
    const { tasks } = project(markdown, rows, [], [])
    assert.equal(tasks[1].status, 'merged')
    assert.equal(tasks[1].pr.number, 7)
    assert.equal(tasks[1].followUp.number, 14)
    assert.equal(tasks[1].followUp.ci, 'failed')
    assert.equal(tasks[2].status, 'ready')
  }
})

function loadTheme(localStorage) {
  const choices = [{ value: 'light' }, { value: 'dark' }]
  const document = {
    documentElement: { dataset: {} },
    addEventListener(event, handler) { this[event] = handler },
    querySelectorAll: () => choices
  }
  const code = fs.readFileSync(path.join(__dirname, '../tools/task-graph/theme.js'), 'utf8')
  vm.runInNewContext(code, { window: { localStorage }, document })
  const theme = document.documentElement.dataset.theme
  document.DOMContentLoaded()
  assert.equal(choices.find(choice => choice.checked).value, theme)
  return { theme, choices, dataset: document.documentElement.dataset }
}

test('task graph defaults to light and restores the last explicit theme before rendering', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const first = loadTheme(storage)
  assert.equal(first.theme, 'light')
  first.choices[1].onchange()
  assert.equal(first.dataset.theme, 'dark')
  const second = loadTheme(storage)
  assert.equal(second.theme, 'dark')
  second.choices[0].onchange()
  assert.equal(loadTheme(storage).theme, 'light')
  assert.equal(loadTheme({ getItem: () => 'unknown' }).theme, 'light')
})

test('theme changes still work when the browser denies storage', () => {
  function denied() { throw new Error('Storage disabled') }
  const { theme, choices, dataset } = loadTheme({ getItem: denied, setItem: denied })
  assert.equal(theme, 'light')
  choices[1].onchange()
  assert.equal(dataset.theme, 'dark')
  choices[0].onchange()
  assert.equal(dataset.theme, 'light')
})
