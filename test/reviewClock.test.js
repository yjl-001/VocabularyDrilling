const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { buildMastery } = require('../lib/mastery')
const { recordLookup, completeRevisit } = require('../lib/activeLookups')
const { createReviewClock } = require('../lib/reviewClock')
const { content } = require('./fixtures/identity')

const DAY = 86400000
const EXEMPT = { wordId: 'w2', senseId: 's2', mode: 'exempt', reviewIds: ['a', 'b'] }

// Synthetic A01 pack. Keep the real word, form, plan, option and sense IDs.
function pack(ids, spellingPolicies) {
  const deck = structuredClone(content)
  deck.contexts = deck.contexts.slice(0, 2)
  deck.examples = deck.examples.slice(0, 2)
  deck.spellingPolicies = spellingPolicies
  deck.cards = []
  const [choice, spelling] = content.cards
  function card(id, senseId, contextId, exampleId, kind, dimension) {
    const source = ['spell', 'listenSpell'].includes(kind) ? spelling : choice
    deck.cards.push({ ...source, id, senseId, contextId, exampleIds: [exampleId], kind, dimension })
  }
  for (const id of ['1', '2']) card('other' + id, 's1', 'c' + id, 'e' + id, 'definition', 'meaning')
  for (const id of [...ids, 'x']) {
    const sense = id === 'x' ? 's3' : 's2'
    const example = 'ex-' + id
    deck.contexts.push({ id, senseId: sense })
    deck.examples.push({ id: example, contextId: id, target: { formId: 'f2' } })
    card('m' + id, sense, id, example, id === 'b' ? 'synonym' : 'definition', 'meaning')
    card('u' + id, sense, id, example, 'cloze', 'usage')
    card('s' + id, sense, id, example, 'listenSpell', 'soundForm')
    card('p' + id, sense, id, example, 'spell', 'practice')
    card('l' + id, sense, id, example, 'listenChoice', 'practice')
  }
  return deck
}

function setup({ ids = 'abcd', policies = [], config } = {}) {
  const deck = pack(ids, policies)
  let time = 0
  let sequence = 0
  const data = new Map()
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()].reverse() })
  }
  const now = () => time
  const open = () => createLearningRecords(storage, now)
  const clock = (options = {}) => createReviewClock(open(), deck, { config, now, ...options })
  const plan = options => clock(options).snapshot().plans.find(row => row.senseId === 's2')
  const state = () => clock().snapshot().mastery.senses.find(row => row.senseId === 's2')
  const records = open()
  function show(cardId, { direct = false, instanceId = String(++sequence) } = {}) {
    const blocks = /^[sp]/.test(cardId) ? ['or', 'ar', 'col'].map(text => ({ id: text, text })) : []
    if (direct) records.expose(instanceId, deck, cardId, blocks)
    else clock().expose(instanceId, cardId, blocks)
    time++
    return instanceId
  }
  function gap(count = 8, cardId = 'other1') {
    for (let i = 0; i < count; i++) records.skip(show(cardId, { direct: true }))
  }
  function answer(id, correct = true) {
    const { question, candidates } = records.getInstance(id)
    if (question.kind.startsWith('listen')) {
      records.audio(id, { playbackId: 'play', kind: 'sentence', exampleId: question.exampleIds[0], played: true })
    }
    const result = records.submit(id, candidates.length
      ? { blockIds: ['col', correct ? 'or' : 'ar'], correct }
      : { optionId: correct ? 'o1' : 'o2', correct })
    time++
    return result.attempt.submittedAt
  }
  const solve = (cardId, correct, direct = false) => answer(show(cardId, { direct }), correct)
  const set = value => { time = value }
  return { deck, clock, open, plan, state, records, show, gap, answer, solve, now, set, storage }
}

function ids(plan) {
  return plan.cards.map(c => c.cardId)
}

function master(session) {
  const { solve, gap, set } = session
  solve('ma')
  gap()
  solve('mb')
  gap()
  solve('ua')
  gap()
  const first = solve('sb')
  gap()
  set(first + DAY)
  return solve('sa')
}

test('intervals and lower bounds live in configuration, never in content', () => {
  const { clock } = setup()
  for (const config of [
    { normalCards: 7 }, { normalCards: 16 }, { errorCards: 4 }, { normalCards: 12, errorCards: 11 },
    { errorCards: 8 }, { normalCards: 8.5 }, { soundHours: 23 }, { errorDays: 0 },
    { reviewDays: [] }, { reviewDays: [4, 2] }, { reviewDays: [2, 2] }
  ]) assert.throws(() => clock({ config }), /intervals/)
})

test('first gap counts other displayed instances once, excluding the same word and time boundaries', () => {
  const { plan, show, records, gap, set, now, clock } = setup()
  assert.deepEqual(ids(plan()), ['ma', 'mb', 'mc', 'md'])
  const intro = show('ma')
  clock().expose(intro, 'ma')
  set(0)
  gap(1)
  gap(7)
  gap(3, 'mx')
  assert.equal(plan().remainingCards, 8)
  gap(7)
  const current = now()
  gap(1)
  set(current)
  assert.equal(plan().remainingCards, 1)
  assert.deepEqual(ids(plan()), [])
  assert.throws(() => show('mb'), /eligible/)
  set(current + 1)
  assert.ok(ids(plan()).includes('mb'))
  assert.ok(!ids(plan()).some(id => id.endsWith('a')))
  assert.equal(records.stats().exposures, 20)
})

test('miss gap starts at submission, skips and assisted errors keep their normal gap', () => {
  for (const action of ['wrong', 'hint', 'reveal', 'skip']) {
    const { plan, show, records, gap, answer } = setup({ config: { normalCards: 15, errorCards: 10 } })
    const id = show('ma')
    gap(6)
    if (action !== 'wrong') records[action](id)
    if (action !== 'skip') answer(id, false)
    assert.equal(plan().afterError, action === 'wrong')
    assert.equal(plan().minCards, action === 'wrong' ? 10 : 15)
    gap(action === 'wrong' ? 9 : 8)
    assert.equal(plan().remainingCards, 1)
    gap(1)
    assert.ok(ids(plan()).includes('mb'))
    assert.ok(!ids(plan()).includes('ma'))
  }
})

test('tied predecessors must all allow a change of context and disjoint examples', () => {
  const { solve, gap, plan, deck, set } = setup()
  solve('ma', true, true)
  set(0)
  solve('mb', false, true)
  deck.cards.find(c => c.id === 'md').exampleIds.push('ex-a')
  gap(7)
  assert.equal(plan().remainingCards, 1)
  gap(1)
  assert.deepEqual(ids(plan()).filter(id => id.startsWith('m')), ['mc'])
})

for (const idsInPack of ['ab', 'abcd']) {
  test(idsInPack.length + ' contexts: only complete exhaustion permits a configured meaning retry', () => {
    const { plan, deck, solve, gap, clock, open, show, records, answer } =
      setup({ ids: idsInPack, config: { normalCards: 12 } })
    solve('ma')
    gap(12)
    solve('ub')
    gap(12)
    for (const id of idsInPack.slice(2)) {
      assert.ok(!ids(plan()).includes('ma'))
      records.skip(show('m' + id))
      gap(12)
    }
    assert.ok(ids(plan()).includes('ma'))
    assert.ok(!ids(plan()).includes('mb'))
    const id = show('ma')
    answer(id)
    const { minCardsByInstance, mastery } = clock({ config: {} }).snapshot()
    assert.equal(minCardsByInstance.get(id), 12)
    assert.equal(mastery.senses.find(row => row.senseId === 's2').meaning.instanceId, id)
    const shortened = open().history().filter(row => row.exposedAt !== open().getInstance(id).exposedAt - 1)
    const result = buildMastery(shortened, { packages: [deck], minCardsByInstance })
    assert.equal(result.senses.find(row => row.senseId === 's2').meaning, null)
  })
}

test('a failed schedule or instance write can be retried without inventing an exposure', () => {
  const { storage, clock, solve, gap, records } = setup()
  solve('ma')
  gap()
  const write = storage.setStorageSync
  for (const keyType of [':schedule:', ':instance:']) {
    storage.setStorageSync = (key, value) => {
      if (key.includes(keyType)) throw new Error('full')
      write(key, value)
    }
    assert.throws(() => clock().expose('retry', 'mb'), /full/)
    assert.equal(records.getInstance('retry'), null)
    assert.equal(clock().snapshot().minCardsByInstance.has('retry'), false)
  }
  storage.setStorageSync = write
  clock().expose('retry', 'mb')
  clock().expose('retry', 'mb')
  assert.deepEqual([...clock().snapshot().minCardsByInstance], [['retry', 8]])
})

test('I know this removes transition exercises but still requires all three independent checks', () => {
  const { plan, show, gap, clock, solve, set, state, records } = setup()
  const id = show('ma')
  gap()
  assert.ok(ids(plan()).includes('pb'))
  clock().rate(id, 'fastTrack')
  assert.ok(plan().fastTrack)
  assert.deepEqual(plan().missing, ['meaning', 'usage', 'soundForm'])
  assert.ok(plan().cards.every(card => card.reason === 'verify'))
  solve('mb')
  gap()
  solve('ua')
  gap()
  const first = solve('sb')
  gap()
  assert.deepEqual(plan().missing, ['soundForm'])
  assert.equal(state().masteredAt, null)
  set(first + DAY - 60000)
  assert.deepEqual(ids(plan()), [])
  set(first + DAY)
  const silent = () => plan({ available: card => !card.kind.startsWith('listen') })
  assert.deepEqual(ids(silent()), [])
  assert.equal(silent().due, true)
  assert.deepEqual(ids(plan()), ['sa', 'sc', 'sd'])
  const at = solve('sa')
  assert.equal(state().masteredAt, at)
  assert.deepEqual(plan().missing, [])
  assert.equal(plan().dueAt, at + 3 * DAY)
  clock().expose(id, 'ma')
  assert.deepEqual(clock().snapshot().mastery.masteredSenseIds, ['s2'])
  assert.equal(records.stats().submitted, 4)
})

test('second sound check blocks the first played sentence even after a different exercise', () => {
  const { solve, gap, set, plan, deck } = setup({ config: { soundHours: 30 } })
  solve('ma')
  gap()
  const first = solve('sb')
  gap()
  assert.ok(ids(plan()).includes('mc'))
  solve('mc')
  gap()
  assert.ok(!ids(plan()).includes('uc'))
  deck.cards.find(card => card.id === 'sd').exampleIds.push('ex-b')
  set(first + DAY)
  assert.ok(!ids(plan()).some(id => id.startsWith('s')))
  set(first + 30 * 3600000)
  assert.deepEqual(ids(plan()).filter(id => id.startsWith('s')), ['sa'])
})

test('verified sound is retained while a different usage or meaning context is requested', () => {
  for (const initial of ['mb', 'ub']) {
    const { solve, gap, set, plan, state } = setup()
    solve('ma')
    gap()
    solve(initial)
    gap()
    const first = solve('sc')
    gap()
    set(first + DAY)
    solve('sd')
    gap()
    const missing = initial === 'mb' ? 'usage' : 'meaning'
    assert.deepEqual(plan().missing, [missing])
    assert.ok(plan().cards.every(card => card.dimension === missing))
    assert.ok(!ids(plan()).some(id => id.endsWith('b')))
    const sound = state().soundForm
    const at = solve(ids(plan())[0])
    assert.deepEqual(state().soundForm, sound)
    assert.equal(state().masteredAt, at)
  }
})

test('two contexts: rotate before retry when the only useful context was the last one seen', () => {
  const { solve, gap, set, plan, state } = setup({ ids: 'ab' })
  solve('ma')
  gap()
  solve('ub')
  gap()
  const first = solve('sa')
  gap()
  set(first + DAY)
  solve('sb')
  gap()
  solve('ma', false)
  gap(5)
  assert.ok(plan().cards.some(c => c.cardId === 'ub' && c.reason === 'rotate'))
  solve('ub')
  gap()
  const at = solve('ma')
  assert.equal(state().masteredAt, at)
})

test('exemption applies only to the reviewed sense and survives restart and replay', () => {
  const { plan, clock, show, gap, solve, state } = setup({ policies: [EXEMPT] })
  const id = show('ma')
  gap()
  clock().rate(id, 'fastTrack')
  assert.deepEqual(plan().missing, ['meaning', 'usage'])
  assert.ok(plan().cards.every(card => !card.kind.toLowerCase().includes('spell')))
  assert.equal(clock().snapshot().plans.find(p => p.senseId === 's3').requiredSound, true)
  solve('mb')
  gap()
  const at = solve('ua')
  clock().expose(id, 'ma')
  assert.equal(state().firstMasteredAt, at)
  assert.equal(state().masteredAt, at)
  assert.deepEqual(state().soundForm, [])
  assert.deepEqual(plan().missing, [])
  assert.equal(plan().dueAt, at + 3 * DAY)
  for (const policies of [[EXEMPT, EXEMPT], [{ ...EXEMPT, reviewIds: [] }], [{ ...EXEMPT, wordId: 'w1' }]]) {
    assert.equal(setup({ policies }).plan().requiredSound, true)
  }
})

test('switching a package changes the planned gate, never retroactively awards mastery', () => {
  const { deck, solve, gap, clock } = setup()
  solve('ma')
  gap()
  solve('mb')
  gap()
  solve('ua')
  gap()
  const previous = structuredClone(deck)
  deck.contentVersion = 'new'
  deck.spellingPolicies = [EXEMPT]
  const next = clock({ previousPackages: [previous] })
  const snapshot = next.snapshot()
  assert.deepEqual(snapshot.mastery.masteredSenseIds, [])
  const plan = snapshot.plans.find(s => s.senseId === 's2')
  assert.deepEqual(plan.missing, [])
  assert.ok(!ids(plan).includes('sb'))
  assert.throws(() => next.expose('old', 'mb'), /eligible/)
  next.expose('next', 'mc')
  assert.deepEqual(next.snapshot().mastery.masteredSenseIds, ['s2'])
})

test('Too easy extends ordinary spacing without canceling an error retry or a due review', () => {
  const { show, gap, plan, clock, answer, set, solve, state } = setup()
  const intro = show('ma')
  clock().rate(intro, 'tooEasy')
  gap(8)
  assert.equal(plan().remainingCards, 7)
  gap(7)
  answer(show('mb'), false)
  gap(5)
  assert.equal(plan().remainingCards, 0)
  solve('mc')
  gap(15)
  solve('ua')
  gap(15)
  const first = solve('sb')
  gap(8)
  const before = state()
  clock().rate(intro, 'tooEasy')
  assert.deepEqual(state(), before)
  assert.equal(plan().dueAt, first + DAY)
  set(first + DAY)
  assert.ok(ids(plan()).includes('sa'))
  assert.equal(plan().due, true)
})

test('3/7/14/30 days advance from successful due reviews, never from elapsed time alone', () => {
  const session = setup()
  const { plan, state, gap, set, solve, show, records, answer } = session
  const at = master(session)
  gap()
  set(at + DAY)
  solve('mc')
  gap()
  assert.equal(plan().dueAt, at + 3 * DAY)
  set(at + 100 * DAY)
  assert.equal(plan().due, true)
  assert.equal(state().masteredAt, at)
  records.skip(show('md'))
  gap()
  const assisted = show('mb')
  records.hint(assisted)
  answer(assisted)
  gap()
  assert.equal(plan().dueAt, at + 3 * DAY)
  for (const [id, days] of [['sa', 7], ['sb', 14], ['sa', 30], ['sb', 30]]) {
    const review = solve(id)
    gap()
    assert.equal(plan().due, false)
    assert.equal(plan().dueAt, review + days * DAY)
    set(plan().dueAt)
    assert.equal(plan().due, true)
  }
})

test('a non-listening miss shortens a long review while preserving all evidence', () => {
  const session = setup()
  const { plan, state, gap, set, solve } = session
  const at = master(session)
  gap()
  set(at + 3 * DAY)
  solve('mc')
  gap()
  set(plan().dueAt)
  const before = state()
  const wrong = solve('ua', false)
  assert.deepEqual(state(), before)
  assert.equal(plan().dueAt, wrong + DAY)
  gap(5)
  solve('md')
  assert.equal(plan().dueAt, wrong + DAY)
  gap()
  set(plan().dueAt)
  const success = solve('sa')
  assert.equal(plan().dueAt, success + 3 * DAY)
})

for (const mastered of [true, false]) {
  test('a due listening miss schedules a shorter return and two fresh sound checks, mastered=' + mastered, () => {
    const session = setup()
    const { solve, gap, set, plan, state } = session
    if (mastered) {
      master(session)
    } else {
      solve('ma')
      gap()
      solve('mb')
      gap()
      solve('ua')
      gap()
      solve('sb')
    }
    gap()
    set(plan().dueAt)
    const before = state()
    const wrong = solve(mastered ? 'sb' : 'sa', false)
    assert.equal(plan().dueAt, wrong + DAY)
    assert.deepEqual(state().soundForm, [])
    assert.deepEqual(state().meaning, before.meaning)
    assert.deepEqual(state().usage, before.usage)
    assert.equal(state().masteredAt, null)
    gap(4)
    assert.deepEqual(ids(plan()), [])
    gap(1)
    const first = solve('sc')
    gap()
    set(wrong + DAY)
    assert.equal(plan().dueAt, first + DAY)
    assert.deepEqual(ids(plan()), [])
    set(first + DAY)
    const recovered = solve('sd')
    assert.equal(state().masteredAt, recovered)
    assert.equal(state().firstMasteredAt, before.firstMasteredAt ?? recovered)
    assert.equal(plan().dueAt, recovered + 3 * DAY)
  })
}

test('C05 supplies one pending plan, never reuses a source sentence or replaces a due date', () => {
  const session = setup()
  const { records, deck, plan, gap, show, answer } = session
  function tap() {
    const id = show('other1', { direct: true })
    const option = deck.cards[0].question.options[0]
    recordLookup(records, deck, id, {
      trigger: 'tap', view: 'current', entry: { ...option, text: option.label },
      exampleId: 'e1', optionId: option.id
    })
  }
  tap()
  deck.cards.find(c => c.id === 'md').exampleIds.push('e1')
  const initial = plan({ bookIds: ['cet6'] })
  assert.equal(initial.lookupPriority, 1)
  assert.equal(initial.fromBook, false)
  assert.deepEqual(ids(initial), ['ma', 'mb', 'mc'])
  const intro = show('ma')
  answer(intro)
  completeRevisit(records, initial, intro)
  assert.equal(plan().lookupPriority, 0)
  gap()
  answer(show('mb'))
  gap()
  answer(show('ua'))
  gap()
  const first = answer(show('sb'))
  gap()
  session.set(first + DAY)
  const at = answer(show('sa'))
  tap()
  assert.equal(plan().revisit.kind, 'review')
  assert.equal(plan().dueAt, at + 3 * DAY)
  assert.deepEqual(ids(plan()), [])
  gap(7)
  const revisit = plan()
  assert.equal(revisit.cards[0].cardId, 'mc')
  const review = show('mc')
  answer(review)
  completeRevisit(records, revisit, review)
  assert.equal(plan().dueAt, at + 3 * DAY)
  assert.equal(plan().lookupPriority, 0)
})

test('an undated A04 view is displayed again before certifying exhaustion and retrying', () => {
  const { records, storage, deck, show, gap, solve, clock } = setup()
  storage.setStorageSync('brush_words_progress_v1', {
    version: 'sample-2026-10-11-v1', viewed: { 'durable-1': true }
  })
  records.migrateLegacySample()
  deck.cards.push({ ...deck.cards[1], id: 'use2', kind: 'cloze', dimension: 'usage' })
  deck.spellingPolicies = [{ ...EXEMPT, wordId: 'w1', senseId: 's1' }]
  const plan = () => clock().snapshot().plans.find(row => row.senseId === 's1')
  assert.deepEqual(ids(plan()), ['other2'])
  solve('use2', true, true)
  gap(8, 'ma')
  assert.deepEqual(plan().cards.map(c => c.reason), ['rotate'])
  records.skip(show('other1'))
  gap(8, 'ma')
  solve('use2')
  gap(8, 'ma')
  assert.equal(plan().cards[0].reason, 'verify')
  solve('other1')
  assert.deepEqual(clock().snapshot().mastery.masteredSenseIds, ['s1'])
})

test('a release returning to required spelling preserves previous mastery but restores missing checks', () => {
  const { deck, solve, gap, clock } = setup({ policies: [EXEMPT] })
  solve('ma')
  gap()
  solve('mb')
  gap()
  const at = solve('ua')
  gap()
  const previous = structuredClone(deck)
  deck.contentVersion = 'strict'
  deck.spellingPolicies = []
  const next = clock({ previousPackages: [previous] })
  const before = next.snapshot()
  assert.deepEqual(before.mastery.masteredSenseIds, ['s2'])
  assert.deepEqual(before.plans.find(p => p.senseId === 's2').missing, ['soundForm'])
  next.expose('new', 'sb', [{ id: 'one', text: 'col' }, { id: 'two', text: 'or' }])
  const after = next.snapshot()
  assert.deepEqual(after.mastery.masteredSenseIds, [])
  assert.equal(after.mastery.senses.find(row => row.senseId === 's2').firstMasteredAt, at)
  assert.equal(after.plans.find(row => row.senseId === 's2').dueAt, null)
})

test('a due second sound check ranks first, while unavailable audio leaves other checks intact', () => {
  const { solve, gap, plan, set } = setup()
  solve('ma')
  gap()
  const at = solve('sb')
  gap()
  set(at + DAY)
  assert.equal(plan().cards[0].dimension, 'soundForm')
  const silent = plan({ available: card => !card.kind.startsWith('listen') })
  assert.equal(silent.due, true)
  assert.equal(silent.dueAt, at + DAY)
  assert.ok(silent.cards.length)
  assert.ok(silent.cards.every(c => c.dimension === 'meaning' || c.dimension === 'usage'))
})

test('ambiguous catalogs cannot justify an exemption or a retry', () => {
  const { deck, clock } = setup({ policies: [EXEMPT] })
  assert.throws(() => clock({ previousPackages: [deck] }), /Ambiguous/)
  deck.contexts.push({ ...deck.contexts[0] })
  assert.throws(() => clock(), /Ambiguous/)
})

test('an early spot-check error cannot postpone an already closer review', () => {
  const session = setup()
  const { gap, set, plan, solve } = session
  const at = master(session)
  gap()
  set(at + 3 * DAY - 60000)
  solve('mc', false)
  assert.equal(plan().afterError, true)
  assert.equal(plan().dueAt, at + 3 * DAY)
})

test('a second sense of the same word waits for other words, then starts at its own intro', () => {
  const { clock, records, show, gap, plan, state, solve } = setup({ policies: [EXEMPT] })
  const sibling = () => clock().snapshot().plans.find(row => row.senseId === 's3')
  records.skip(show('ma'))
  assert.throws(() => show('mx'), /eligible/)
  gap(7)
  assert.equal(sibling().remainingCards, 1)
  assert.deepEqual(ids(sibling()), [])
  gap(1)
  assert.deepEqual(ids(sibling()), ['mx'])
  assert.equal(sibling().cards[0].reason, 'intro')
  assert.deepEqual(sibling().missing, ['meaning', 'usage', 'soundForm'])
  solve('mx')
  assert.equal(plan().remainingCards, 8)
  assert.throws(() => show('mb'), /eligible/)
  gap()
  assert.equal(state().meaning, null)
  solve('mb')
  assert.equal(state().meaning.contextId, 'b')
  assert.equal(clock().snapshot().mastery.senses.find(row => row.senseId === 's3').meaning, null)
})

test('a wrong answer shortens only that sense and a later sibling restarts the word gap', () => {
  const { clock, records, show, gap, plan, solve } = setup({ config: { normalCards: 12, errorCards: 7 } })
  const sibling = () => clock().snapshot().plans.find(row => row.senseId === 's3')
  solve('ma', false)
  gap(7)
  assert.ok(ids(plan()).includes('mb'))
  assert.equal(sibling().afterError, false)
  assert.equal(sibling().remainingCards, 5)
  gap(5)
  records.skip(show('mx'))
  gap(11)
  assert.equal(plan().remainingCards, 1)
  gap(1)
  assert.ok(ids(plan()).includes('mb'))
  assert.ok(!ids(plan()).includes('ma'))
})

test('several unseen cloze contexts rotate once each even on a fast track', () => {
  const { deck, gap, plan, state, solve, show, records, clock } = setup({ policies: [EXEMPT] })
  deck.cards = deck.cards.filter(card => card.kind === 'cloze' || card.id === 'ma' || card.senseId !== 's2')
  const intro = show('ma')
  clock().rate(intro, 'fastTrack')
  records.skip(intro)
  gap()
  solve('ub')
  gap()
  assert.deepEqual(ids(plan()), ['uc', 'ud'])
  records.skip(show('ud'))
  gap()
  assert.deepEqual(ids(plan()), ['uc'])
  solve('uc')
  gap()
  assert.deepEqual(ids(plan()), ['ma'])
  const at = solve('ma')
  assert.equal(state().masteredAt, at)
})

test('rotation respects availability and never bypasses a pending cross-day sound check', () => {
  const { deck, solve, state, gap, plan, set } = setup()
  deck.cards = deck.cards.filter(card => card.contextId !== 'd' || card.id === 'sd')
  solve('ma')
  gap()
  solve('ub')
  gap()
  const at = solve('sc')
  gap()
  assert.deepEqual(ids(plan()), [])
  set(at + DAY)
  solve('sa')
  gap()
  assert.deepEqual(ids(plan({ available: card => !card.kind.startsWith('listen') })), [])
  assert.deepEqual(ids(plan()), ['sd'])
  assert.equal(plan().cards[0].reason, 'rotate')
  const sound = state().soundForm
  solve('sd')
  gap()
  const mastered = solve('ma')
  assert.equal(state().masteredAt, mastered)
  assert.deepEqual(state().soundForm, sound)
})

test('usage-only unseen contexts allow rotation before a spaced meaning retry', () => {
  const { deck, gap, plan, state, solve, show, clock } = setup({ policies: [EXEMPT] })
  deck.cards = deck.cards.filter(card => !['mc', 'md'].includes(card.id))
  solve('ma')
  gap()
  solve('mb', false)
  gap(5)
  solve('uc')
  gap()
  assert.deepEqual(plan().missing, ['meaning'])
  assert.deepEqual(ids(plan()), ['ud'])
  assert.equal(plan().cards[0].reason, 'rotate')
  assert.deepEqual(ids(plan({ available: card => card.id !== 'ud' })), ['ld'])
  assert.deepEqual(ids(plan({ available: card => card.id !== 'ud' && card.dimension !== 'practice' })), [])
  assert.throws(() => show('ma'), /eligible/)
  solve('ud')
  assert.equal(state().meaning, null)
  assert.equal(state().usage.contextId, 'c')
  gap(7)
  assert.throws(() => show('ma'), /eligible/)
  gap(1)
  assert.ok(plan().cards.some(card => card.cardId === 'ma' && card.reason === 'verify'))
  const at = solve('ma')
  assert.equal(state().masteredAt, at)
  assert.deepEqual(clock().snapshot().mastery.masteredSenseIds, ['s2'])
})

function pairingSession(cardIds, contexts = 'abcd') {
  const session = setup({ ids: contexts, policies: [EXEMPT] })
  session.deck.cards = session.deck.cards.filter(card => card.senseId !== 's2' || cardIds.includes(card.id))
  return session
}

test('a meaning retry may pair with a later cloze even if the first cloze shares its context', () => {
  const { solve, gap, records, show, plan, state, clock } = pairingSession(['ma', 'ua', 'ub', 'uc', 'ud'])
  solve('ma')
  gap()
  records.skip(show('ub'))
  gap()
  solve('ua')
  gap()
  solve('uc')
  gap()
  solve('ud')
  gap()
  assert.equal(state().usage.contextId, 'a')
  assert.deepEqual(plan().missing, ['meaning'])
  assert.deepEqual(ids(plan()), ['ma'])
  const at = solve('ma')
  assert.equal(state().masteredAt, at)
  assert.equal(state().usage.contextId, 'c')
  assert.equal(state().meaning.contextId, 'a')
  assert.deepEqual(clock().snapshot().mastery.masteredSenseIds, ['s2'])
})

test('a lone cloze sharing the first meaning can use a fresh alternative meaning', () => {
  const { solve, gap, plan, state, show } = pairingSession(['ma', 'mb', 'mc', 'md', 'ub'])
  solve('ma')
  gap()
  solve('mb')
  gap()
  assert.deepEqual(plan().missing, ['usage'])
  assert.deepEqual(ids(plan()), ['mc', 'md'])
  assert.throws(() => show('ub'), /eligible/)
  solve('mc')
  gap()
  assert.equal(state().meaning.contextId, 'b')
  assert.deepEqual(ids(plan()), ['ub'])
  const at = solve('ub')
  assert.equal(state().masteredAt, at)
  assert.equal(state().meaning.contextId, 'c')
  assert.equal(state().usage.contextId, 'b')
})

test('skipped and assisted rotations cannot pair a cloze with the same-context meaning', () => {
  const { solve, gap, plan, state, show, answer, records } = pairingSession(['ma', 'ua', 'ub', 'uc', 'ud'])
  solve('ma')
  gap()
  records.skip(show('ub'))
  gap()
  solve('ua')
  gap()
  records.skip(show('uc'))
  gap()
  const assisted = show('ud')
  records.hint(assisted)
  answer(assisted)
  gap()
  assert.ok(!ids(plan()).includes('ma'))
  assert.throws(() => show('ma'), /eligible/)
  assert.deepEqual(ids(plan()), ['ub', 'uc'])
  solve('uc')
  gap()
  const at = solve('ma')
  assert.equal(state().masteredAt, at)
  assert.equal(state().usage.contextId, 'c')
})

test('optional unpaired contexts copy only C03-eligible answers and leave normal projections intact', () => {
  const { solve, gap, plan, state, show, answer, records, deck, clock } =
    pairingSession(['ma', 'mb', 'mc', 'md', 'ub'])
  solve('ma')
  gap()
  solve('mb')
  gap()
  const assisted = show('mc')
  records.reveal(assisted)
  answer(assisted)
  gap()
  records.skip(show('md'))
  gap()
  assert.ok(!ids(plan()).includes('ub'))
  solve('ub', true, true)
  gap()
  assert.equal(state().masteredAt, null)
  const { mastery, minCardsByInstance } = clock().snapshot()
  const options = { packages: [deck], minCardsByInstance }
  const history = records.history()
  assert.deepEqual(mastery, buildMastery(history, options))
  assert.equal('unpairedContexts' in mastery, false)
  const { unpairedContexts, ...projection } = buildMastery([...history].reverse(),
    { ...options, includeUnpairedContexts: true })
  assert.deepEqual(projection, mastery)
  assert.deepEqual(unpairedContexts.get('s2'), { meaning: ['b'], usage: ['b'] })
  unpairedContexts.get('s2').meaning.push('c')
  assert.ok(!ids(plan()).includes('ub'))
  const at = solve('mc')
  assert.equal(state().masteredAt, at)
  assert.equal(state().meaning.contextId, 'c')
  assert.equal(state().usage.contextId, 'b')
})

test('all two- and four-context choice inventories with a valid pair can finish after any intro', () => {
  for (const contexts of ['ab', 'abcd']) {
    let layouts = [[]]
    for (const id of contexts) {
      const meaning = 'm' + id
      const usage = 'u' + id
      layouts = layouts.flatMap(cards => [[...cards, meaning], [...cards, usage], [...cards, meaning, usage]])
    }
    for (const cards of layouts) {
      if (!cards.some(id => id.startsWith('u'))) continue
      for (const intro of cards.filter(id => id.startsWith('m'))) {
        const { solve, gap, plan, state } = pairingSession(cards, contexts)
        const path = [intro]
        solve(intro)
        while (state().masteredAt === null && path.length <= contexts.length + 2) {
          gap()
          const [next] = ids(plan())
          if (!next) break
          solve(next)
          path.push(next)
        }
        assert.notEqual(state().masteredAt, null, JSON.stringify({ cards, path }))
        assert.notEqual(state().meaning.contextId, state().usage.contextId)
      }
    }
  }
})

for (const exempt of [false, true]) {
  test('due meaning reviews exhaust fresh contexts before spaced retries, exempt=' + exempt, () => {
    const session = setup({ policies: exempt ? [EXEMPT] : [] })
    const { solve, gap, plan, set, show } = session
    if (exempt) {
      solve('ma')
      gap()
      solve('mb')
      gap()
      solve('ua')
    } else master(session)
    for (const [cardId, days] of [['mc', 7], ['md', 14], ['ma', 30]]) {
      gap(7)
      set(plan().dueAt)
      assert.deepEqual(ids(plan()), [])
      gap(1)
      const next = plan()
      assert.equal(next.cards[0].cardId, cardId)
      if (cardId !== 'ma') {
        assert.ok(!ids(next).includes('mb'))
        assert.throws(() => show('mb'), /eligible/)
      }
      const at = solve(cardId)
      assert.equal(plan().dueAt, at + days * DAY)
    }
  })
}

test('replay cannot advance a deadline on an ineligible old meaning even after later exhaustion', () => {
  const session = setup()
  const { solve, gap, plan, set, show, records, storage, answer } = session
  const due = master(session) + 3 * DAY
  gap()
  set(due)
  solve('mb', true, true)
  assert.equal(plan().dueAt, due)
  for (const id of ['mc', 'md']) {
    gap()
    records.skip(show(id))
  }
  assert.equal(plan().dueAt, due)
  gap(7)
  solve('ma', true, true)
  assert.equal(plan().dueAt, due)
  gap()
  solve('ma', true, true)
  assert.equal(plan().dueAt, due)
  gap()
  const id = show('mb', { direct: true })
  answer(id)
  // Simulate an older record with a sentence shared across two contexts.
  storage.getStorageSync('english_nativer_learning:instance:' + id).data.question.exampleIds.push('ex-a')
  assert.equal(plan().dueAt, due)
  gap()
  const at = solve('mc')
  assert.equal(plan().dueAt, at + 7 * DAY)
})

function tapThenWait({ deck, show, records, gap }) {
  const source = show('other1', { direct: true })
  const option = deck.cards[0].question.options[0]
  recordLookup(records, deck, source, {
    trigger: 'tap', view: 'current', entry: { ...option, text: option.label },
    exampleId: 'e1', optionId: option.id
  })
  gap(7)
}

test('a pending meaning revisit outranks missing checks even after meaning passed', () => {
  const session = setup()
  const { solve, gap, plan, show, records, answer, state, deck } = session
  solve('ma')
  gap()
  solve('mb')
  const meaning = state().meaning
  tapThenWait(session)
  assert.equal(plan().revisit.kind, 'meaning')
  assert.deepEqual(ids(plan()), ['mc', 'md'])
  assert.throws(() => show('uc'), /eligible/)
  deck.cards.find(c => c.id === 'mc').exampleIds.push('e1')
  const selected = plan()
  assert.deepEqual(ids(selected), ['md'])
  const review = show('md')
  answer(review, false)
  completeRevisit(records, selected, review)
  assert.equal(plan().lookupPriority, 0)
  assert.equal(plan().remainingCards, 5)
  assert.deepEqual(plan().missing, ['usage', 'soundForm'])
  assert.deepEqual(state().meaning, meaning)
})

test('cloze rotation and unplanned answers cannot acknowledge a pending meaning revisit', () => {
  const session = setup()
  const { solve, gap, plan, show, records, answer, deck } = session
  solve('ma')
  gap()
  solve('mb')
  tapThenWait(session)
  const selected = plan()
  const wrongKind = show('uc', { direct: true })
  answer(wrongKind)
  completeRevisit(records, selected, wrongKind)
  assert.equal(plan().lookupPriority, 1)
  gap()
  deck.cards = deck.cards.filter(card => card.id !== 'md')
  const rotation = plan()
  const cloze = show('ud')
  answer(cloze)
  completeRevisit(records, rotation, cloze)
  assert.equal(plan().lookupPriority, 1)
  gap()
  const revisit = plan()
  const retry = show('ma')
  answer(retry)
  completeRevisit(records, revisit, retry)
  assert.equal(plan().lookupPriority, 0)
})

test('a pending sound check retains its deadline through an independent meaning revisit', () => {
  for (const due of [false, true]) {
    const session = setup()
    const { solve, gap, set, plan, show, answer, records } = session
    solve('ma')
    gap()
    solve('mb')
    gap()
    solve('ua')
    gap()
    const first = solve('sb')
    tapThenWait(session)
    if (due) set(first + DAY)
    const selected = plan()
    assert.deepEqual(ids(selected), ['mc', 'md'])
    const review = show('mc')
    answer(review)
    completeRevisit(records, selected, review)
    gap()
    assert.equal(plan().lookupPriority, 0)
    assert.equal(plan().dueAt, first + DAY)
    assert.deepEqual(plan().missing, ['soundForm'])
    assert.deepEqual(ids(plan()), due ? ['sa', 'sd'] : [])
  }
})

test('a blocked two-context revisit rotates without closing the lookup or bypassing the sound delay', () => {
  const session = setup({ ids: 'ab' })
  const { deck, solve, gap, plan, show, answer, records } = session
  deck.cards = deck.cards.filter(card => card.senseId !== 's2' || ['mb', 'ua', 'sa', 'sb'].includes(card.id))
  solve('mb')
  gap()
  solve('ua')
  gap()
  const first = solve('sb')
  gap()
  solve('ua')
  gap()
  solve('mb')
  tapThenWait(session)
  const rotation = plan()
  assert.deepEqual(ids(rotation), ['ua'])
  const practice = show('ua')
  answer(practice)
  completeRevisit(records, rotation, practice)
  assert.equal(plan().lookupPriority, 1)
  gap()
  const selected = plan()
  assert.deepEqual(ids(selected), ['mb'])
  const review = show('mb')
  answer(review)
  completeRevisit(records, selected, review)
  assert.equal(plan().lookupPriority, 0)
  assert.equal(plan().dueAt, first + DAY)
})

test('a later release cannot change which meaning retries advanced the deadline', () => {
  const session = setup({ ids: 'ab' })
  const { gap, set, deck, solve, records, now } = session
  const at = master(session)
  gap()
  set(at + 3 * DAY)
  const checked = solve('mb')
  const next = pack('abcd', [])
  next.contentVersion = 'new'
  const dueAt = previousPackages => createReviewClock(records, next, { previousPackages, now })
    .snapshot().plans.find(row => row.senseId === 's2').dueAt
  assert.equal(dueAt([deck]), checked + 7 * DAY)
  assert.equal(dueAt([]), at + 3 * DAY)
})
