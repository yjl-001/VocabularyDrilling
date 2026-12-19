const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { snapshot, freeze, readScope, report, check } = require('../.agents/skills/batch-develop/scripts/batch')

const BASE = '1'.repeat(40)
const HEAD = '2'.repeat(40)
const TASKS = [
  '## A · 样例',
  '- [ ] **A01 · 基础**（依赖 —）',
  '- [ ] **A02 · 当前任务**（依赖 A01）',
  '- [ ] **A03 · 后续**（依赖 A02）',
  '- [ ] **A04 · 已认领**（依赖 —）',
  '- [ ] **A05 · 远程认领**（依赖 —）',
  '- [ ] **A06 · 在审**（依赖 —）',
  '## E · 分批',
  '- [ ] **E02-001 · 样本**（依赖 —）'
].join('\n')

function pr(id, number, overrides = {}) {
  return {
    number, title: id + ' 任务', headRefName: 'feature/' + id.toLowerCase() + '-sample',
    headRefOid: HEAD, baseRefName: 'main', state: 'OPEN', reviewDecision: '', isDraft: true,
    isCrossRepository: false, statusCheckRollup: [{ conclusion: 'SUCCESS' }], ...overrides
  }
}

const PREVIOUS = pr('A01', 5, { state: 'MERGED', isDraft: false })
const CURRENT = pr('A02', 12)
const REF = { name: CURRENT.headRefName, commit: HEAD }

function graph(rows = [], refs = [], prior = PREVIOUS) {
  return snapshot(BASE, TASKS, [prior, pr('A06', 8), ...rows],
    [{ name: 'feature/a04-local' }], [{ name: 'fix/a05-remote' }, ...refs], ['feature/a04-local'])
}

function directory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-batch-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('freeze uses graph dependencies, excludes claims and PRs, and preserves the exact batch on resume', t => {
  const dir = directory(t)
  const scope = freeze(dir, graph())
  assert.deepEqual(scope.ids, ['A02', 'E02-001'])
  fs.writeFileSync(scope.notes, 'review evidence')
  assert.deepEqual(freeze(dir, graph()), scope)
  assert.equal(fs.readFileSync(scope.notes, 'utf8'), 'review evidence')

  const later = graph([{ ...CURRENT, state: 'MERGED' }])
  assert.equal(later.tasks.find(task => task.id === 'A03').status, 'ready')
  const resumed = report(readScope(dir, scope.id), later)
  assert.deepEqual(resumed.tasks.map(t => [t.id, t.status]), [['A02', 'merged'], ['E02-001', 'ready']])
  assert.equal(resumed.tasks[0].matches[0].head, HEAD)
})

test('invalid, empty and incomplete inputs cannot silently create a scope', t => {
  const dir = directory(t)
  assert.throws(() => snapshot(BASE, TASKS, Array(1000).fill(CURRENT), [], [], []), /不完整/)
  assert.throws(() => freeze(dir, { tasks: [] }), /没有可执行/)
  assert.deepEqual(fs.readdirSync(dir), [])
  assert.throws(() => readScope(dir, '../scope'), /编号/)
  const scope = freeze(dir, graph())
  fs.writeFileSync(path.join(dir, scope.id + '.json'), JSON.stringify({ ...scope, ids: ['A01'] }))
  assert.throws(() => readScope(dir, scope.id), /不一致/)
})

test('check requires the original task, a unique matching PR and the exact reviewed remote commit', t => {
  const scope = freeze(directory(t), graph())
  const live = graph([CURRENT], [REF])
  const result = check(scope, live, 'A02', '12', HEAD)
  assert.equal(result.pr.draft, true)
  assert.equal(result.pr.head, HEAD)
  assert.throws(() => check(scope, live, 'A06', '8', HEAD), /不在批次/)
  assert.throws(() => check(scope, live, 'A02', '13', HEAD), /归属/)
  assert.throws(() => check(scope, live, 'A02', '12', HEAD.slice(0, 7)), /受审/)
  assert.throws(() => check(scope, live, 'A02', '12', BASE), /受审/)
  assert.throws(() => check(scope, graph([CURRENT], [{ ...REF, commit: BASE }]), 'A02', '12', HEAD), /受审/)
  const duplicate = graph([CURRENT, pr('A02', 13)], [REF])
  assert.throws(() => check(scope, duplicate, 'A02', '12', HEAD), /不唯一/)
})

test('merge preflight rejects invalid PRs, missing evidence, changed dependencies and unhealthy checks', t => {
  const scope = freeze(directory(t), graph())
  for (const patch of [
    { state: 'MERGED' }, { state: 'CLOSED' }, { baseRefName: 'dev' }, { isCrossRepository: true },
    { reviewDecision: 'CHANGES_REQUESTED' }, { reviewDecision: 'REVIEW_REQUIRED' },
    { statusCheckRollup: [] }, { statusCheckRollup: [{ status: 'IN_PROGRESS' }] },
    { statusCheckRollup: [{ conclusion: 'SUCCESS' }, { conclusion: 'FAILURE' }] }
  ]) {
    const state = graph([{ ...CURRENT, ...patch }], [REF])
    assert.throws(() => check(scope, state, 'A02', '12', HEAD), /归属|未通过/)
  }
  const blocked = graph([CURRENT], [REF], { ...PREVIOUS, state: 'OPEN' })
  assert.throws(() => check(scope, blocked, 'A02', '12', HEAD), /依赖/)
  const noEvidence = snapshot(BASE, TASKS.replace('[ ]', '[x]'), [CURRENT], [], [REF], [])
  assert.deepEqual(report(scope, noEvidence).tasks[0].unverified, ['A01'])
  assert.throws(() => check(scope, noEvidence, 'A02', '12', HEAD), /依赖/)
})
