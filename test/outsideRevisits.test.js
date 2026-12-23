const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { createContentUpgrades } = require('../lib/contentUpgrade')
const { createReviewClock } = require('../lib/reviewClock')
const { createRevisitClock } = require('../lib/outsideRevisits')
const { validateContentPackage } = require('../lib/contentValidation')
const { recordLookup } = require('../lib/activeLookups')
const { createChoice } = require('../lib/choice')
const { buildWordPool } = require('../lib/wordPool')
const { makePackage } = require('./fixtures/validationPackage')

const DAY = 86400000
const OPTIONS = { bookIds: ['cet6'] }
const SHIP = { form: 'ship', sentence: 'Pick ship color.', gloss: 'A large boat.' }

// Two synthetic B05 fixtures with mock approvals. The source is in CET6,
// the other word only in IELTS. Start with or without a reviewed binding.
function pack({ target = true, bound = target, version = 'initial' } = {}) {
  const deck = makePackage()
  deck.contentVersion = version
  deck.books.push({ ...deck.books[0], id: 'ielts' })
  const example = deck.examples[0]
  example.text = SHIP.sentence
  const mapping = bound ? { senseId: 's03' } : {}
  Object.assign(example.lookups[1], { end: 9, gloss: SHIP.gloss, ...mapping })
  Object.assign(example.target, { start: 10, end: 15 })
  for (const audio of deck.audio.slice(0, 2)) audio.sentence = example.text
  Object.assign(deck.cards[1].question.options[1], { label: 'ship', gloss: SHIP.gloss, ...mapping })
  if (!target) return deck

  const original = makePackage('q03')
  const tables = ['contexts', 'examples', 'images', 'audio', 'cards']
  const rename = new Map(tables.flatMap(key => original[key].map(item => [item.id, 'ship-' + item.id])))
  const extra = JSON.parse(JSON.stringify(original, (_, value) => rename.get(value) || value))
  extra.memberships[0].bookId = 'ielts'
  for (const item of [...extra.audio, ...extra.images]) item.path = 'ship/' + item.path
  for (const key of [...tables, 'words', 'forms', 'senses', 'plans', 'memberships', 'spellingPolicies']) {
    deck[key].push(...extra[key])
  }
  deck.policy.senseForms.push(...extra.policy.senseForms)
  return deck
}

function setup() {
  const data = new Map()
  let time = 1
  const now = () => time++
  const storage = {
    getStorageInfoSync: () => ({ keys: [...data.keys()] }),
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value)
  }
  const open = () => createLearningRecords(storage, now)
  const upgrades = createContentUpgrades(storage)
  const releases = new Set()
  function install(content) {
    const installed = upgrades.install(content)
    releases.add(installed.contentVersion)
    return installed
  }
  const clock = (options = {}) => {
    const current = upgrades.current()
    const previousPackages = [...releases].filter(id => id !== current.contentVersion).map(id => upgrades.readVersion(id))
    return createRevisitClock(open(), current, { now, ...OPTIONS, previousPackages, ...options })
  }
  const target = options => clock(options).snapshot().plans.find(plan => plan.senseId === 's03')
  const tap = (id, option = false) => {
    const content = upgrades.current()
    const card = content.cards[option ? 1 : 0]
    const [exampleId] = card.exampleIds
    const choice = createChoice(content, card.id)
    const optionId = option ? 'o1' : null
    const entry = option ? choice.lookupOption(optionId) : choice.lookupToken(exampleId, 2)
    assert.equal(entry.text, SHIP.form)
    open().expose(id, content, card.id)
    return recordLookup(open(), content, id, { trigger: 'tap', view: 'current', entry, exampleId, optionId })
  }
  const submit = id => open().submit(id, { optionId: 'o0', correct: true })
  const gap = () => {
    for (let i = 0; i < 8; i++) open().expose('gap-' + now(), upgrades.current(), 'b05-q0')
  }
  return { clock, target, tap, open, upgrades, install, submit, gap, data, storage, advance: n => { time += n } }
}

test('approved original sentence and option are read-only recaps, never C03 evidence or membership', () => {
  const { install, open, tap, clock, target, data } = setup()
  const initial = install(pack({ target: false }))
  assert.deepEqual(validateContentPackage(initial).errors, [])
  tap('a')
  tap('a')
  tap('b', true)
  const before = structuredClone(data)
  const { recaps, plans, mastery, pool } = clock().snapshot()
  assert.deepEqual(recaps, [SHIP, { ...SHIP, sentence: 'Show this color.' }])
  assert.equal(target(), undefined)
  assert.deepEqual(plans.map(plan => plan.senseId), ['s06'])
  assert.deepEqual(mastery.senses.map(state => state.senseId), ['s06'])
  assert.deepEqual(pool.combined, { total: 1, mastered: 0 })
  assert.throws(() => clock().expose('recap', recaps[0].cardId), /not eligible/)
  clock().completeRevisit(recaps[0], 'a')
  assert.equal(open().getInstance('a').queries[0].pending, true)
  assert.deepEqual(clock().snapshot().recaps, recaps)
  assert.deepEqual(data, before)
})

test('an explicit mapping promotes the correct sense once across upgrades and rollback', () => {
  const { install, open, tap, clock, target, submit, upgrades, gap } = setup()
  install(pack({ target: false }))
  tap('a')
  tap('b', true)
  const saved = open().getInstance('a')
  const next = install(pack({ version: 'expanded' }))
  assert.deepEqual(validateContentPackage(next).errors, [])
  assert.deepEqual(clock().snapshot().recaps, [])
  const plan = target()
  assert.equal(plan.fromBook, false)
  assert.equal(plan.fromQuery, true)
  assert.equal(plan.lookupPriority, 2)
  assert.equal(plan.revisit.kind, 'meaning')
  assert.equal(plan.revisit.sources.length, 2)
  assert.deepEqual(plan.cards.map(card => card.cardId), ['ship-b05-q0', 'ship-b05-q1'])
  const pool = clock().snapshot().pool
  const original = buildWordPool(next, OPTIONS)
  for (const key of ['memberships', 'combined', 'perBook', 'wordIds']) assert.deepEqual(pool[key], original[key])
  const both = clock({ bookIds: ['ielts', 'cet6'] }).snapshot()
  assert.equal(both.plans.filter(p => p.senseId === plan.senseId).length, 1)
  assert.equal(both.pool.combined.total, 2)
  assert.deepEqual(open().getInstance('a'), saved)
  upgrades.rollback('initial')
  assert.equal(target(), undefined)
  assert.equal(clock().snapshot().recaps.length, 2)
  upgrades.rollback('expanded')
  assert.deepEqual(target(), plan)
  clock().expose('practice', plan.cards[0].cardId)
  clock().completeRevisit(plan, 'practice')
  assert.equal(target().lookupPriority, 2)
  submit('practice')
  clock().completeRevisit(plan, 'practice')
  clock().completeRevisit(plan, 'practice')
  for (const source of ['a', 'b']) assert.equal(open().getInstance(source).queries[0].pending, false)
  assert.deepEqual(open().getInstance('a').queries[0], { ...saved.queries[0], pending: false })
  assert.equal(target().lookupPriority, 0)
  assert.equal(target().revisit, undefined)
  assert.equal(target().remainingCards, 8)
  gap()
  assert.ok(target().cards.some(card => card.cardId === 'ship-b05-q1'))
  assert.deepEqual(clock().snapshot().pool.combined, original.combined)
})

test('no spelling-only inference, alternative meaning, unreviewed text or withdrawn exercise', () => {
  const { install, tap, clock, target, open } = setup()
  const initial = install(pack({ bound: false }))
  tap('a')
  assert.equal(target(), undefined)
  assert.deepEqual(clock().snapshot().recaps, [SHIP])
  const inBook = target({ bookIds: ['ielts'] })
  assert.equal(inBook.lookupPriority, 0)
  assert.ok(inBook.cards.length)
  for (const change of [
    deck => { deck.examples[0].reviewId = '' },
    deck => { deck.examples[0].lookups[1].reviewStatus = 'rejected' },
    deck => { deck.examples[0].lookups[1].gloss = '未审' },
    deck => { deck.sources[0].reviewStatus = 'draft' },
    deck => { deck.examples[0].lookups.push({ ...deck.examples[0].lookups[1], senseId: 's03' }) }
  ]) {
    const candidate = structuredClone(initial)
    change(candidate)
    const snapshot = createRevisitClock(open(), candidate, OPTIONS).snapshot()
    assert.deepEqual(snapshot.recaps, [])
    assert.ok(snapshot.plans.every(p => !p.fromQuery))
  }
  const partial = pack({ version: 'withdrawn' })
  partial.withdrawnCardIds = ['ship-b05-q0', 'ship-b05-q1']
  partial.cards = partial.cards.filter(c => !partial.withdrawnCardIds.includes(c.id))
  partial.contexts = partial.contexts.filter(c => !['ship-b05-c0', 'ship-b05-c1'].includes(c.id))
  partial.examples = partial.examples.filter(e => !['ship-b05-c0', 'ship-b05-c1'].includes(e.contextId))
  install(partial)
  assert.equal(target(), undefined)
  assert.deepEqual(clock().snapshot().recaps, [SHIP])
  assert.equal(open().getInstance('a').queries[0].pending, true)
})

// Replace one exercise with a different target in the original lookup
// sentence. Other exercises can still use their original example.
function clonedSource(index, withAlternative = false) {
  const deck = pack({ version: 'edited' })
  deck.examples[0].lookups[1].gloss = 'A boat for the open sea.'
  const card = deck.cards.find(c => c.id === 'ship-b05-q' + index)
  const original = deck.examples.find(e => e.id === card.exampleIds[0])
  if (withAlternative) deck.cards.push({ ...card, id: card.id + '-alt' })
  const clone = {
    ...original, id: 'clone', text: 'Pick ship color!', target: { formId: 'f03', start: 5, end: 9 },
    lookups: [{ start: 0, end: 4, gloss: 'Select.' }, { start: 10, end: 15, gloss: 'A shade like blue.' }]
  }
  deck.examples.push(clone)
  for (const audio of deck.audio.filter(a => a.exampleId === original.id)) {
    const id = audio.id + '-clone'
    clone[audio.kind + 'AudioId'] = id
    deck.audio.push({ ...audio, id, exampleId: clone.id, sentence: clone.text, path: id + '.mp3' })
  }
  card.exampleIds = [clone.id]
  card.questionVersion++
  assert.deepEqual(validateContentPackage(deck).errors, [])
  return deck
}

for (const [index, missing] of [[0, 'intro context'], [2, 'usage'], [5, 'second listening example']]) {
  test('a source clone that removes ' + missing + ' leaves a pending text recap until repaired', () => {
    const { install, tap, clock, target, open } = setup()
    install(pack())
    tap('a')
    const before = open().history()
    const edited = install(clonedSource(index))
    assert.equal(target(), undefined)
    assert.deepEqual(clock().snapshot().recaps, [SHIP])
    assert.throws(() => clock().expose('intro', 'ship-b05-q1'), /not eligible/)
    assert.deepEqual(open().history(), before)
    assert.equal(open().getInstance('a').queries[0].pending, true)

    const repaired = structuredClone(edited)
    repaired.contentVersion = 'repaired'
    const replacement = pack().cards.find(c => c.id === 'ship-b05-q' + index)
    repaired.cards.push({ ...replacement, id: replacement.id + '-new' })
    assert.deepEqual(validateContentPackage(repaired).errors, [])
    install(repaired)
    assert.deepEqual(clock().snapshot().recaps, [])
    assert.equal(target().lookupPriority, 1)
    assert.ok(target().cards.some(c => c.cardId === 'ship-b05-q1'))
  })
}

function fifthContext(index) {
  const deck = clonedSource(0)
  const example = deck.examples.find(item => item.id === 'ship-b05-e2')
  const extra = {
    ...example, id: 'extra', contextId: 'extra-scene', text: 'Paint a ship.',
    target: { formId: 'f03', start: 8, end: 12 },
    lookups: [{ start: 0, end: 5, gloss: 'Make a picture.' }, { start: 6, end: 7, gloss: 'One.' }]
  }
  deck.examples.push(extra)
  deck.contexts.push({ id: extra.contextId, senseId: 's03', scene: 'Drawing class' })
  for (const clip of deck.audio.filter(a => a.exampleId === example.id)) {
    const id = clip.id + '-extra'
    extra[clip.kind + 'AudioId'] = id
    deck.audio.push({ ...clip, id, exampleId: extra.id, sentence: extra.text, path: id + '.mp3' })
  }
  deck.cards.push({
    ...deck.cards.find(c => c.id === 'ship-b05-q' + index), id: 'extra-card',
    contextId: extra.contextId, exampleIds: [extra.id]
  })
  assert.deepEqual(validateContentPackage(deck).errors, [])
  return deck
}

test('four remaining contexts do not certify exhaustion if the release still declares a fifth', () => {
  const { install, tap, clock, target } = setup()
  const deck = install(fifthContext(2))
  tap('a')
  assert.equal(target(), undefined)
  assert.deepEqual(clock().snapshot().recaps, [{ ...SHIP, gloss: deck.examples[0].lookups[1].gloss }])
})

function answerShip({ target, clock, open, submit, gap, advance }, deck, cardId, id, options) {
  const plan = target(options)
  const card = deck.cards.find(c => c.id === cardId)
  clock(options).expose(id, card.id, card.candidates || [])
  if (card.candidates) {
    open().audio(id, { playbackId: 'play', kind: 'sentence', exampleId: card.exampleIds[0], played: true })
    const blockIds = ['sh', 'ip'].map(text => card.candidates.find(b => b.text === text).id)
    open().submit(id, { blockIds, correct: true })
  } else submit(id)
  clock(options).completeRevisit(plan, id)
  gap()
  advance(DAY)
}

for (const before of [true, false]) {
  test('two distinct meanings permit ' + (before ? 'new practice' : 'mastered review') + ' without the clone', () => {
    const context = setup()
    const { install, tap, clock, target } = context
    const deck = install(fifthContext(0))
    const all = { bookIds: ['cet6', 'ielts'] }
    if (before) {
      tap('before')
      assert.deepEqual(clock().snapshot().recaps, [])
      assert.equal(target().lookupPriority, 1)
    }
    for (const suffix of ['1', 'extra-card', '2', '6', '5']) {
      const cardId = suffix === 'extra-card' ? suffix : 'ship-b05-q' + suffix
      answerShip(context, deck, cardId, 'answer-' + suffix, before ? OPTIONS : all)
    }
    const due = target(all).dueAt
    const { mastery, pool } = clock().snapshot()
    assert.deepEqual(mastery.masteredSenseIds, ['s03'])
    assert.equal(mastery.senses.find(s => s.senseId === 's03').meaning.instanceId, 'answer-extra-card')
    if (before) assert.equal(target().lookupPriority, 0)
    else assert.equal(target(), undefined)
    tap('after')
    assert.deepEqual(clock().snapshot().recaps, [])
    assert.deepEqual(clock().snapshot().pool.combined, pool.combined)
    for (const options of [OPTIONS, all]) {
      const plan = target(options)
      assert.equal(plan.revisit.kind, 'review')
      assert.equal(plan.lookupPriority, 1)
      assert.equal(plan.fromQuery, true)
      assert.equal(plan.dueAt, due)
      assert.ok(plan.cards.some(card => card.cardId === 'ship-b05-q6' && card.reason === 'review'))
      assert.throws(() => clock(options).expose('clone', 'ship-b05-q0'), /not eligible/)
    }
  })
}

test('skipped meaning exposures cannot replace a proof when a clone prevents retries', () => {
  const { install, tap, clock, open, target, gap } = setup()
  const deck = install(fifthContext(0))
  for (const id of ['ship-b05-q1', 'extra-card']) {
    clock({ bookIds: ['ielts'] }).expose(id, id)
    open().skip(id)
    gap()
  }
  tap('after')
  assert.deepEqual(clock().snapshot().recaps, [{ ...SHIP, gloss: deck.examples[0].lookups[1].gloss }])
  assert.equal(open().getInstance('after').queries[0].pending, true)
  assert.equal(target(), undefined)
  assert.equal(clock().snapshot().mastery.senses.find(s => s.senseId === 's03').meaning, null)
})

test('a mapped request survives a gloss edit and a temporarily unavailable clock without recycling its sentence', () => {
  const context = setup()
  const { install, tap, clock, target, open, submit, gap } = context
  install(pack())
  tap('a')
  const revised = install(clonedSource(0, true))
  assert.deepEqual(target().cards.map(c => c.cardId), ['ship-b05-q1', 'ship-b05-q0-alt'])
  assert.throws(() => clock().expose('same', 'ship-b05-q0'), /not eligible/)
  const unavailable = clock({ available: () => false }).snapshot()
  assert.deepEqual(unavailable.recaps, [])
  assert.ok(unavailable.plans.every(p => !p.cards.length))
  assert.equal(open().getInstance('a').queries[0].pending, true)

  const plan = target()
  clock().expose('first', 'ship-b05-q1')
  submit('first')
  clock().completeRevisit(plan, 'first')
  gap()
  for (const options of [OPTIONS, { bookIds: ['ielts'] }]) {
    const next = target(options)
    assert.equal(next.lookupPriority, 0)
    assert.equal(next.revisit, undefined)
    assert.ok(next.cards.some(c => c.cardId === 'ship-b05-q2'))
    assert.ok(!next.cards.some(c => c.cardId === 'ship-b05-q0'))
    assert.throws(() => clock(options).expose('clone', 'ship-b05-q0'), /not eligible/)
  }
  assert.deepEqual(clock().snapshot().recaps, [])
  assert.equal(open().getInstance('clone'), null)
  assert.equal(clock().snapshot().mastery.senses.find(s => s.senseId === 's03').meaning, null)

  // Another tap boosts only the new source, but cannot revive the old copy.
  tap('new', true)
  const again = target()
  assert.equal(again.lookupPriority, 1)
  assert.deepEqual(again.revisit.sources.map(row => row.instanceId), ['new'])
  assert.ok(!again.cards.some(c => c.cardId === 'ship-b05-q0'))

  // The other example in the blocked card's context is still reachable.
  // Only the fresh answer, never the cloned sentence, can prove meaning.
  for (const suffix of ['0-alt', '2', '6', '5']) {
    answerShip(context, revised, 'ship-b05-q' + suffix, 'verify-' + suffix)
  }
  assert.deepEqual(target().missing, [])
  assert.equal(target().lookupPriority, 0)
  const { mastery } = clock().snapshot()
  assert.deepEqual(mastery.masteredSenseIds, ['s03'])
  assert.equal(mastery.senses.find(s => s.senseId === 's03').meaning.instanceId, 'verify-0-alt')
})

test('newly bound taps use the exposure counter even after interrupted writes and a clock rollback', () => {
  const { install, tap, clock, target, open, storage, advance, submit } = setup()
  install(pack({ target: false }))
  tap('a')
  const latest = install(pack({ version: 'expanded' }))
  const plan = target()
  const [choice] = plan.cards
  open().expose('early', latest, choice.cardId)
  submit('early')
  clock().completeRevisit(plan, 'early')
  assert.equal(target().lookupPriority, 1)
  const write = storage.setStorageSync
  storage.setStorageSync = (key, value) => {
    if (key.endsWith(':instance:a')) throw new Error('disk full')
    write(key, value)
  }
  advance(100)
  const options = { previousPackages: [latest] }
  assert.throws(() => clock(options), /Ambiguous/)
  // Different cards must separate the early exposure and the real visit.
  for (let i = 0; i < 8; i++) open().expose('gap-' + i, latest, 'b05-q0')
  const retry = target()
  assert.throws(() => clock().expose('retry', retry.cards[0].cardId), /disk full/)
  assert.equal(open().getInstance('retry'), null)
  storage.setStorageSync = write
  clock().expose('retry', retry.cards[0].cardId)
  tap('late', true)
  advance(-50)
  submit('retry')
  clock().completeRevisit(target(), 'early')
  assert.ok(open().getInstance('a').queries[0].pending)
  clock().completeRevisit(retry, 'retry')
  assert.equal(open().getInstance('a').queries[0].pending, false)
  assert.equal(open().getInstance('late').queries[0].pending, true)
})

test('a mastered outside lookup only increases review priority and preserves the scheduled due date', () => {
  const context = setup()
  const { install, tap, clock, target } = context
  const current = install(pack())
  const all = { bookIds: ['cet6', 'ielts'] }
  for (const index of [0, 1, 2, 6, 5]) {
    answerShip(context, current, 'ship-b05-q' + index, 'p' + index, all)
  }
  const due = target(all).dueAt
  const before = clock().snapshot()
  assert.deepEqual(before.mastery.masteredSenseIds, ['s03'])
  assert.equal(target(), undefined)
  tap('after')
  const after = clock().snapshot()
  assert.deepEqual(after.mastery.masteredSenseIds, before.mastery.masteredSenseIds)
  assert.deepEqual(after.pool.combined, before.pool.combined)
  assert.equal(target().revisit.kind, 'review')
  assert.equal(target().lookupPriority, 1)
  assert.equal(target().dueAt, due)
  assert.ok(target().cards.every(c => c.reason === 'review'))
})

test('A04 Chinese history stays sealed until the same occurrence has a reviewed English gloss', () => {
  const { install, clock, open, data } = setup()
  const { LEGACY_VERSION, cards } = require('../lib/legacySample')
  const { content } = require('./fixtures/identity')
  const event = {
    contentVersion: LEGACY_VERSION, type: 'gloss_tap', cardId: 'durable-1',
    time: 1, location: 'sentence', word: 'boots'
  }
  data.set('brush_words_events_v1', [event])
  install(pack())
  assert.deepEqual(clock().snapshot().recaps, [])
  const saved = open().history()[0]
  assert.equal(saved.queries[0].pending, true)
  const revision = pack({ version: 'reviewed' })
  for (const key of ['words', 'senses', 'contexts', 'forms']) revision[key].push(content[key][0])
  const sentence = cards[0].sentence
  const gloss = 'Shoes that also cover your ankles.'
  revision.examples.push({
    ...content.examples[0], sourceId: 'test', reviewStatus: 'approved', reviewId: 'mock-boots',
    lookups: [{ start: 12, end: 17, gloss }]
  })
  install(revision)
  assert.deepEqual(clock().snapshot().recaps, [{ form: 'boots', sentence, gloss }])
  assert.deepEqual(open().history()[0], saved)
  assert.deepEqual(data.get('brush_words_events_v1'), [event])
})

test('a missing reviewed recording holds back outside practice without disabling the selected book', () => {
  const { install, tap, clock, target, open } = setup()
  const payload = pack()
  payload.audio.find(clip => clip.id === 'ship-s0').reviewStatus = 'draft'
  const installed = install(payload)
  tap('a')
  assert.equal(target(), undefined)
  const snapshot = clock().snapshot()
  assert.deepEqual(snapshot.recaps, [SHIP])
  assert.equal(snapshot.plans.length, 1)
  assert.equal(snapshot.plans[0].senseId, 's06')
  assert.deepEqual(snapshot.plans, createReviewClock(open(), installed, OPTIONS).snapshot().plans.filter(p => p.fromBook))
  const selected = target({ bookIds: ['ielts'] })
  assert.ok(selected.cards.length)
  assert.equal(selected.lookupPriority, 0)
})

test('a completed request keeps its identity after its original gloss changes and the mapping is removed', () => {
  const { install, tap, clock, target, submit, open } = setup()
  install(pack({ target: false }))
  tap('a')
  const expanded = pack({ version: 'expanded' })
  expanded.examples[0].lookups[1].gloss = 'A boat for the open sea.'
  install(expanded)
  const selected = target()
  clock().expose('new', selected.cards[0].cardId)
  submit('new')
  clock().completeRevisit(selected, 'new')
  const next = structuredClone(expanded)
  next.contentVersion = 'newest'
  next.examples[0].lookups[1] = { start: 5, end: 9, gloss: 'A boat for the open sea.' }
  install(next)
  assert.equal(target().lookupPriority, 0)
  assert.equal(target().senseId, 's03')
  assert.equal(open().getInstance('a').queries[0].gloss, SHIP.gloss)
  assert.deepEqual(clock().snapshot().recaps, [])
})

test('a conflicting binding cannot move a stored pending request into a different approved sense', () => {
  const { open, tap, install } = setup()
  const initial = install(pack())
  tap('a')
  const next = pack({ version: 'wrong' })
  next.examples[0].lookups[1].senseId = 's06'
  const snapshot = createRevisitClock(open(), next, { ...OPTIONS, previousPackages: [initial] }).snapshot()
  assert.deepEqual(snapshot.recaps, [SHIP])
  assert.equal(snapshot.plans.length, 1)
  assert.equal(snapshot.plans[0].lookupPriority, 0)
  assert.ok(open().getInstance('a').queries[0].pending)
})

test('a reserved lookup order cannot import the newer binding after rollback without a submission', () => {
  const { install, tap, clock, target, open, upgrades } = setup()
  const initial = install(pack({ bound: false }))
  assert.deepEqual(validateContentPackage(initial).errors, [])
  tap('a')
  const latest = install(pack({ version: 'expanded' }))
  assert.deepEqual(validateContentPackage(latest).errors, [])
  clock().expose('practice', target().cards[0].cardId)
  open().skip('practice')
  assert.ok(open().getInstance('a').queryOrders['0'])
  upgrades.rollback('initial')
  assert.equal(target(), undefined)
  assert.deepEqual(clock().snapshot().recaps, [SHIP])
  assert.equal(open().getInstance('a').queries[0].pending, true)
  upgrades.rollback('expanded')
  assert.equal(target().lookupPriority, 1)
})

test('conflicting approved upgrades are detected before exposure, independently of the order counter', () => {
  const { clock, open, install, tap } = setup()
  install(pack({ target: false }))
  tap('a')
  const middle = install(pack({ version: 'middle' }))
  assert.deepEqual(validateContentPackage(middle).errors, [])

  // Another approved sense shares the same word, forms and spelling plans.
  const latest = pack({ version: 'latest' })
  const tables = ['contexts', 'examples', 'images', 'audio', 'cards']
  const extra = JSON.parse(JSON.stringify(latest, (_, value) => {
    if (value === 's03') return 's04'
    return typeof value === 'string' && value.startsWith('ship-') ? 'other-' + value : value
  }))
  for (const key of tables) {
    for (const item of extra[key].filter(row => row.id.startsWith('other-ship-'))) {
      if (item.path) item.path = 'other/' + item.path
      latest[key].push(item)
    }
  }
  latest.senses.push({ ...extra.senses[1], primary: false })
  latest.spellingPolicies.push(extra.spellingPolicies[1])
  latest.policy.senseForms.push(extra.policy.senseForms[1])
  latest.examples[0].lookups[1].senseId = 's04'
  assert.deepEqual(validateContentPackage(install(latest)).errors, [])

  const snapshot = clock().snapshot()
  assert.deepEqual(snapshot.recaps, [SHIP])
  assert.ok(snapshot.plans.every(p => !p.fromQuery))
  assert.throws(() => clock().expose('wrong', 'other-ship-b05-q0'), /not eligible/)
  assert.equal(open().getInstance('a').queryOrders, undefined)
  assert.equal(open().getInstance('a').queries[0].pending, true)
})

test('B04 inventory makes empty and single-book releases selectable without adding members', () => {
  const { open } = setup()
  const { sample } = require('../content/englishSample')
  const inventory = require('../docs/B04/freeze.json')
  const both = ['cet6', 'ielts']
  const snapshot = (content, bookIds, data = inventory) =>
    createRevisitClock(open(), content, { inventory: data, bookIds }).snapshot()
  assert.throws(() => createRevisitClock(open(), sample, OPTIONS).snapshot(), /Unknown book/)
  for (const ids of [both, ['cet6'], ['ielts']]) {
    const empty = snapshot(sample, ids)
    assert.deepEqual(empty.plans, [])
    assert.deepEqual(empty.pool.memberships, [])
    assert.deepEqual(empty.pool.combined, { total: 0, mastered: 0 })
    assert.deepEqual(empty.pool.perBook.map(b => b.total), [0, 0])
  }
  assert.deepEqual(sample.books, [])
  const single = makePackage()
  single.books = [inventory.books[0]]
  assert.equal(snapshot(single, both).pool.combined.total, 1)
  assert.equal(snapshot(single, ['ielts']).pool.combined.total, 0)
  assert.deepEqual(snapshot(single, both).pool.perBook.map(b => b.total), [1, 0])
  assert.equal(single.books.length, 1)
  for (const ids of [[], ['cet6', 'cet6'], ['other'], null]) {
    assert.throws(() => snapshot(single, ids), /book/i)
  }
  assert.throws(() => snapshot(single, both, { books: single.books }), /inventory/)
  for (const entry of [{ sourceId: 'other' }, { sourceVersion: 'other' }, { sha256: 'other' }]) {
    assert.throws(() => snapshot({ ...single, books: [{ ...single.books[0], ...entry }] }, both), /source/)
  }
  for (const entry of [{ bookId: 'ielts' }, { wordId: '' }, { wordId: 'unknown' }]) {
    const memberships = [{ ...single.memberships[0], ...entry }]
    assert.throws(() => snapshot({ ...single, memberships }, both), /membership/)
  }
})

test('a single active book can supply an outside lookup without enrolling it in either B04 book', () => {
  const { install, tap, clock, target } = setup()
  const inventory = require('../docs/B04/freeze.json')
  const payload = pack()
  payload.books = [inventory.books[0]]
  payload.memberships = payload.memberships.filter(row => row.bookId === 'cet6')
  install(payload)
  const options = { inventory, bookIds: ['ielts', 'cet6'] }
  const before = clock(options).snapshot().pool
  tap('outside')
  const plan = target(options)
  assert.equal(plan.fromBook, false)
  assert.equal(plan.lookupPriority, 1)
  const { pool } = clock(options).snapshot()
  assert.deepEqual(pool.memberships, before.memberships)
  assert.deepEqual(pool.combined, { total: 1, mastered: 0 })
  assert.deepEqual(pool.perBook.map(b => b.total), [1, 0])
})
