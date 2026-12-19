const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { snapshot, plan, freeze, readScope, report, record, check } = require('../.agents/skills/batch-develop/scripts/batch')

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

function start(dir, state = graph()) {
  return freeze(dir, state, plan(dir, state).id)
}

function reviewState(scope, patch = {}) {
  return graph([{ ...CURRENT, body: 'Batch: ' + scope.id, ...patch }], [REF])
}

function review(scope, state, result = 'pass') {
  return record(scope, state, 'A02', '12', BASE, HEAD, result, 'Independent review, regression #12')
}

test('freeze uses graph dependencies, excludes claims and PRs, and preserves the exact batch on resume', t => {
  const dir = directory(t)
  const scope = start(dir)
  assert.deepEqual(scope.ids, ['A02', 'E02-001'])
  fs.writeFileSync(scope.notes, 'review evidence')
  assert.throws(() => freeze(dir, graph(), scope.id), /已存在/)
  assert.deepEqual(readScope(dir, scope.id), scope)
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
  assert.throws(() => start(dir, { base: BASE, tasks: [] }), /没有可执行/)
  assert.deepEqual(fs.readdirSync(dir), [])
  assert.throws(() => readScope(dir, '../scope'), /编号/)
  const scope = start(dir)
  fs.writeFileSync(path.join(dir, scope.id + '.json'), JSON.stringify({ ...scope, ids: ['A01'] }))
  assert.throws(() => readScope(dir, scope.id), /不一致/)
})

test('check requires the original task, a unique matching PR and the exact reviewed remote commit', t => {
  const scope = start(directory(t))
  const live = reviewState(scope)
  review(scope, live)
  const result = check(scope, live, 'A02', '12', HEAD)
  assert.equal(result.pr.draft, true)
  assert.equal(result.pr.head, HEAD)
  assert.throws(() => check(scope, live, 'A06', '8', HEAD), /不在批次/)
  assert.throws(() => check(scope, live, 'A02', '13', HEAD), /归属/)
  assert.throws(() => check(scope, live, 'A02', '12', HEAD.slice(0, 7)), /受审/)
  assert.throws(() => check(scope, live, 'A02', '12', BASE), /受审/)
  assert.throws(() => check(scope, { ...live, refs: [{ ...REF, commit: BASE }] }, 'A02', '12', HEAD), /受审/)
  const duplicate = graph([CURRENT, pr('A02', 13)], [REF])
  assert.throws(() => check(scope, duplicate, 'A02', '12', HEAD), /不唯一/)
})

test('merge preflight rejects invalid PRs, missing evidence, changed dependencies and unhealthy checks', t => {
  const scope = start(directory(t))
  review(scope, reviewState(scope))
  for (const patch of [
    { state: 'MERGED' }, { state: 'CLOSED' }, { baseRefName: 'dev' }, { isCrossRepository: true },
    { reviewDecision: 'CHANGES_REQUESTED' }, { reviewDecision: 'REVIEW_REQUIRED' },
    { statusCheckRollup: [] }, { statusCheckRollup: [{ status: 'IN_PROGRESS' }] },
    { statusCheckRollup: [{ conclusion: 'SUCCESS' }, { conclusion: 'FAILURE' }] }
  ]) {
    const state = reviewState(scope, patch)
    assert.throws(() => check(scope, state, 'A02', '12', HEAD), /归属|未通过/)
  }
  const marked = { ...CURRENT, body: 'Batch: ' + scope.id }
  const blocked = graph([marked], [REF], { ...PREVIOUS, state: 'OPEN' })
  assert.throws(() => check(scope, blocked, 'A02', '12', HEAD), /依赖/)
  const noEvidence = snapshot(BASE, TASKS.replace('[ ]', '[x]'), [marked], [], [REF], [])
  assert.deepEqual(report(scope, noEvidence).tasks[0].unverified, ['A01'])
  assert.throws(() => check(scope, noEvidence, 'A02', '12', HEAD), /依赖/)
})

test('checked-only dependencies and ambiguous claims cannot enter a new batch', t => {
  const dir = directory(t)
  const state = snapshot(BASE, TASKS.replace('[ ]', '[x]'), [
    pr('A06', 21, { title: 'A05' })
  ], [{ name: 'feature/a04-e02-001' }], [], [])
  const preview = plan(dir, state)
  assert.deepEqual(preview.ids, [])
  assert.deepEqual(preview.deferred.map(t => t.id).sort(), ['A02', 'A04', 'A05', 'E02-001'])
  assert.throws(() => freeze(dir, state, preview.id), /没有可执行/)
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('start requires the exact plan and prevents overlapping reservations across changed main and partial claims', t => {
  const dir = directory(t)
  const state = graph()
  const preview = plan(dir, state)
  const changed = { ...state, base: HEAD }
  assert.throws(() => freeze(dir, changed, preview.id), /预览/)
  assert.throws(() => freeze(dir, graph([CURRENT]), preview.id), /预览/)
  const scope = freeze(dir, state, preview.id)
  assert.deepEqual(plan(dir, changed).ids, [])
  const next = graph([{ ...CURRENT, state: 'MERGED' }])
  assert.deepEqual(plan(dir, next).ids, ['A03'])
  assert.deepEqual(start(dir, next).ids, ['A03'])
  assert.deepEqual(readScope(dir, scope.id).ids, ['A02', 'E02-001'])
})

test('a caller supplying the live SHA cannot stand in for an independent review or override a newer block', t => {
  const dir = directory(t)
  const scope = start(dir)
  const state = reviewState(scope)
  const preflight = () => check(readScope(dir, scope.id), state, 'A02', '12', HEAD)
  assert.throws(preflight, /审查记录/)
  assert.throws(() => review(scope, { ...state, base: HEAD }), /基线/)
  review(scope, state)
  assert.equal(preflight().pr.head, HEAD)
  assert.equal(report(readScope(dir, scope.id), state).tasks[0].review.result, 'pass')
  assert.throws(() => check(scope, { ...state, base: HEAD }, 'A02', '12', HEAD), /基线/)
  review(scope, state, 'blocked')
  assert.throws(preflight, /审查记录/)
  assert.equal(report(scope, state).tasks[0].review.result, 'blocked')
})

test('review and preflight bind batch, branch, title, PR number and full SHA across sessions', t => {
  const scope = start(directory(t))
  const state = reviewState(scope)
  review(scope, state)
  for (const patch of [
    { body: '' }, { body: 'quoted\nBatch: ' + scope.id }, { body: 'Batch: ffffffffffff' }, { body: 'Batch: ' + scope.id + '\nBatch: ffffffffffff' },
    { title: 'A03' }, { title: 'A02 A03' }, { headRefName: 'feature/unrelated' }
  ]) {
    const wrong = reviewState(scope, patch)
    assert.throws(() => review(scope, wrong), /归属|批次/)
    assert.throws(() => check(scope, wrong, 'A02', '12', HEAD), /归属|批次/)
  }
  const replacement = reviewState(scope, { number: 27 })
  assert.throws(() => check(scope, replacement, 'A02', '27', HEAD), /审查记录/)
  const pushed = graph([{ ...CURRENT, body: 'Batch: ' + scope.id, headRefOid: BASE }], [{ ...REF, commit: BASE }])
  assert.throws(() => check(scope, pushed, 'A02', '12', BASE), /审查记录/)
})

test('a batch marker cannot extend a frozen scope and an occupied start lock cannot be stolen', t => {
  const dir = directory(t)
  const lock = path.join(dir, 'start.lock')
  fs.writeFileSync(lock, 'another coordinator')
  assert.throws(() => start(dir), { code: 'EEXIST' })
  assert.equal(fs.readFileSync(lock, 'utf8'), 'another coordinator')
  fs.unlinkSync(lock)
  const scope = start(dir)
  const state = graph([pr('A04', 42, { body: 'Batch: ' + scope.id })])
  const view = report(scope, state)
  assert.deepEqual(view.outOfScope, [{ id: 'A04', number: 42 }])
  assert.deepEqual(view.tasks.map(t => t.id), scope.ids)
  assert.throws(() => record(scope, state, 'A04', '42', BASE, HEAD, 'pass', 'evidence'), /不在批次/)
  assert.equal(fs.existsSync(scope.reviews), false)
})
