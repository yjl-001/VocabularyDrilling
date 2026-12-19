const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildCards, CONTENT_VERSION, validateContent } = require('../lib/feed')
const { createLearningRecords } = require('../lib/learningRecords')
const { LEGACY_VERSION, cards, glosses } = require('../lib/legacySample')
const { content, legacyMappings } = require('./fixtures/identity')

const PROGRESS = 'brush_words_progress_v1'
const EVENTS = 'brush_words_events_v1'

function setup(progress, events) {
  const data = new Map()
  if (progress !== undefined) data.set(PROGRESS, progress)
  if (events !== undefined) data.set(EVENTS, events)
  const storage = {
    getStorageSync: key => data.has(key) ? structuredClone(data.get(key)) : '',
    setStorageSync: (key, value) => data.set(key, structuredClone(value)),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
  const open = () => createLearningRecords(storage)
  return { data, storage, open, store: open() }
}

function event(type, time, extra = {}) {
  return { type, time, contentVersion: LEGACY_VERSION, cardId: 'durable-1', ...extra }
}

const one = { version: LEGACY_VERSION, current: 0, viewed: { 'durable-1': true }, answers: { 'durable-1': 1 } }
const tap = event('gloss_tap', 12, { word: 'the', location: 'sentence' })

test('frozen identities and original questions cover both rounds of the v1 deck and A01', () => {
  assert.deepEqual(validateContent(), [])
  assert.equal(LEGACY_VERSION, CONTENT_VERSION)
  assert.equal(cards.length, 24)
  assert.equal(new Set(cards.map(card => card.senseId)).size, 12)
  assert.equal(new Set(cards.map(card => card.wordId)).size, 12)
  for (const field of ['exampleId', 'cardId', 'contextId']) {
    assert.equal(new Set(cards.map(card => card[field])).size, 24)
  }
  for (const mapping of legacyMappings) {
    const card = cards.find(c => c.cardId === mapping.cardId)
    assert.equal(mapping.senseId, card.senseId)
    assert.equal(mapping.exampleId, card.exampleId)
    assert.equal(mapping.legacyKind, card.legacyKind)
  }
  const deck = buildCards()
  for (const [i, card] of cards.entries()) {
    const source = deck[i]
    const pair = cards[(i + 12) % 24]
    assert.equal(pair.wordId, card.wordId)
    assert.equal(pair.senseId, card.senseId)
    assert.equal(card.cardId, source.id)
    assert.equal(card.word, source.word)
    assert.equal(card.sentence, source.sentence)
    assert.equal(card.legacyKind, source.round === 1 ? 'zhDefinition' : 'enSynonym')
    assert.equal(card.answerIndex, source.answerIndex)
    assert.deepEqual(card.options, source.options.map(option => option.label))
    for (const token of source.tokens.filter(t => t.interactive)) assert.equal(glosses[token.word], token.gloss)
    if (source.round === 2) {
      for (const option of source.options) assert.equal(glosses[option.label], option.gloss)
    }
  }
})

test('progress alone restores 24 historical answers and position without fabricating evidence or times', () => {
  const answers = Object.fromEntries(cards.map((card, i) => [card.cardId, i % 4]))
  const progress = { version: LEGACY_VERSION, answers, current: 23, skipped: { 'durable-1': true } }
  const { store, open, data } = setup(progress)
  assert.equal(store.migrateLegacySample(), 'migrated')
  const after = structuredClone(data)
  assert.equal(open().migrateLegacySample(), 'already-migrated')
  assert.deepEqual(data, after)
  assert.deepEqual(data.get(PROGRESS), progress)
  assert.deepEqual(open().getPosition(), { contentVersion: LEGACY_VERSION, index: 23, cardId: 'concise-2' })
  assert.equal(open().stats().submitted, 24)
  assert.equal(open().stats().skipped, 1)
  for (const [i, record] of open().history().entries()) {
    const { question, attempt } = record
    assert.equal(record.exposedAt, null)
    assert.equal(record.skippedAt, null)
    assert.equal(question.cardId, cards[i].cardId)
    assert.equal(question.contentVersion, LEGACY_VERSION)
    assert.equal(question.questionVersion, null)
    assert.equal(question.dimension, 'practice')
    assert.equal(question.kind, cards[i].legacyKind)
    assert.equal(question.senseId, cards[i].senseId)
    assert.equal(question.contextId, cards[i].contextId)
    assert.deepEqual(question.exampleIds, [cards[i].exampleId])
    assert.deepEqual(question.options, cards[i].options)
    assert.deepEqual(attempt, {
      selected: i % 4, optionId: 'ABCD'[i % 4], correct: i % 4 === cards[i].answerIndex,
      hinted: null, revealed: null, played: null, submittedAt: null
    })
    assert.deepEqual(open().getInstance(record.instanceId), record)
  }
})

test('an actual sample restart keeps two identical submissions, a skip then answer and both lookup locations', () => {
  const { storage, data, store, open } = setup()
  let page
  global.wx = storage
  global.Page = definition => { page = definition }
  require('../pages/feed/feed')
  page.setData = changes => Object.assign(page.data, changes)
  const select = () => page.onAnswer({ currentTarget: { dataset: { card: 'durable-1', option: 1 } } })
  page.onLoad()
  page.onSwiperChange({ detail: { current: 1 } })
  page.onSwiperChange({ detail: { current: 0 } })
  select()
  page.onSwiperChange({ detail: { current: 23 } })
  page.restartSample()
  const dataset = { word: 'the', gloss: glosses.the, card: 'durable-1' }
  page.onTokenTap({ currentTarget: { dataset } })
  page.onTokenTap({ currentTarget: { dataset } })
  select()
  page.onSwiperChange({ detail: { current: 12 } })
  page.onOptionGloss({ currentTarget: { dataset: { word: 'fragile', gloss: glosses.fragile, card: 'durable-2' } } })
  page.onUnload()
  const original = structuredClone(data)
  store.migrateLegacySample()
  for (const [key, value] of original) assert.deepEqual(data.get(key), value)
  const history = open().history()
  const [first, second] = history.filter(row => row.question.cardId === 'durable-1')
  assert.notEqual(first.instanceId, second.instanceId)
  assert.equal(first.attempt.correct, true)
  assert.equal(second.attempt.correct, true)
  assert.ok(first.skippedAt !== null)
  assert.equal(second.skippedAt, null)
  assert.deepEqual(first.queries, [])
  assert.deepEqual(second.queries, [{
    queryId: '0', wordId: null, senseId: null, exampleId: 'e1', optionId: null, form: 'The',
    sentence: cards[0].sentence, gloss: glosses.the, location: 'sentence',
    at: data.get(EVENTS).find(e => e.type === 'gloss_tap').time, count: 1, pending: true
  }])
  const other = history.find(row => row.question.cardId === 'durable-2')
  assert.equal(other.queries[0].location, 'option')
  assert.equal(other.queries[0].exampleId, 'e2')
  assert.equal(other.queries[0].optionId, 'A')
  assert.equal(other.queries[0].form, 'fragile')
  assert.equal(other.queries[0].gloss, glosses.fragile)
  assert.equal(store.submit(other.instanceId, { optionId: 'A', correct: false }).attempt, null)
  assert.equal(open().stats().submitted, 2)
  assert.equal(open().getPosition().index, 12)
})

test('a truncated log cannot supply a previous round’s time for a new answer', () => {
  const events = [event('answer_submit', 11, { selected: 1 }), tap, event('card_view', 13)]
  while (events.length < 500) events.push(event('session_start', events.length + 13))
  const { store } = setup(one, events)
  store.migrateLegacySample()
  const [earlier, current] = store.history()
  assert.equal(earlier.attempt.submittedAt, 11)
  assert.equal(earlier.exposedAt, null)
  assert.equal(earlier.queries.length, 1)
  assert.equal(current.exposedAt, 13)
  assert.equal(current.attempt.submittedAt, null)
  assert.deepEqual(current.queries, [])
})

test('events alone survive alongside newer records, schedules, position and pending overrides', () => {
  const submitted = event('answer_submit', 15, { selected: 0, correct: false })
  const { store, open } = setup(undefined, [tap, submitted, submitted, { ...submitted, contentVersion: 'other' }])
  store.expose('new', content, 'q1')
  const position = store.savePosition({ contentVersion: 'new', index: 4 })
  const schedule = store.saveSchedule({ senseId: 's1', dueAt: 654 })
  store.migrateLegacySample()
  const [old] = open().history()
  assert.equal(old.attempt.submittedAt, 15)
  assert.equal(old.attempt.selected, 0)
  assert.equal(old.attempt.correct, false)
  assert.equal(old.exposedAt, null)
  store.setQueryPending(old.instanceId, '0', false)
  assert.equal(open().migrateLegacySample(), 'already-migrated')
  assert.equal(open().getInstance(old.instanceId).queries[0].pending, false)
  assert.equal(open().history().filter(row => row.instanceId === old.instanceId).length, 1)
  assert.deepEqual(open().stats(), { exposures: 2, submitted: 1, correct: 0, skipped: 0 })
  assert.deepEqual(open().getPosition(), position)
  assert.deepEqual(open().getSchedule('s1'), schedule)
})

test('empty storage is untouched and invalid source data fails before writes', () => {
  const { store, data } = setup()
  assert.equal(store.migrateLegacySample(), 'empty')
  assert.equal(data.size, 0)
  for (const [progress, events] of [
    [{ ...one, version: 'other' }], [{ ...one, current: 24 }], [{ ...one, answers: { unknown: 1 } }],
    [{ ...one, answers: { 'durable-1': 4 } }], [{ ...one, skipped: [] }], [one, {}],
    [one, [{ ...tap, word: 'unknown' }]], [one, [{ ...tap, location: 'option' }]],
    [one, [event('answer_submit', 11, { selected: 0, correct: true })]]
  ]) {
    const attempt = setup(progress, events)
    const before = structuredClone(attempt.data)
    assert.throws(() => attempt.store.migrateLegacySample(), /legacy/)
    assert.deepEqual(attempt.data, before)
  }
})

test('failed writes, readback mismatch and interruption cannot publish partial history or lose source data', () => {
  for (const failure of ['write', 'readback', 'commit', 'afterCommit']) {
    const { data, storage, open, store } = setup(one, [tap])
    const write = storage.setStorageSync
    storage.setStorageSync = (key, value) => {
      if (failure === 'write' || (failure === 'commit' && key.endsWith(':commit'))) throw new Error('disk full')
      if (failure === 'readback') value.data.records = []
      write(key, value)
      if (failure === 'afterCommit' && key.endsWith(':commit')) throw new Error('interrupted')
    }
    assert.throws(() => store.migrateLegacySample(), /disk full|verification failed|interrupted/)
    assert.deepEqual(data.get(PROGRESS), one)
    assert.deepEqual(data.get(EVENTS), [tap])
    if (failure !== 'afterCommit') {
      assert.deepEqual(open().history(), [])
      assert.equal(open().getPosition(), null)
    }
    storage.setStorageSync = write
    open().migrateLegacySample()
    assert.equal(open().migrateLegacySample(), 'already-migrated')
    assert.equal(open().stats().submitted, 1)
    assert.equal(open().history()[0].queries.length, 1)
  }
})

test('read errors, wrong question metadata and a colliding local ID leave both generations untouched', () => {
  const { storage, store, data } = setup(one, [tap])
  const read = storage.getStorageSync
  storage.getStorageSync = key => {
    if (key === EVENTS) throw new Error('read failed')
    return read(key)
  }
  assert.throws(() => store.migrateLegacySample(), /read failed/)
  storage.getStorageSync = read
  assert.equal(data.size, 2)
  data.set(EVENTS, [event('answer_submit', 22, { selected: 1, questionKind: '英文近义词' })])
  assert.throws(() => store.migrateLegacySample(), /Inconsistent legacy/)
  data.set(EVENTS, [tap])
  const existing = store.expose('legacy:' + LEGACY_VERSION + ':0', content, 'q1')
  const before = structuredClone(data)
  assert.throws(() => store.migrateLegacySample(), /conflict/)
  assert.deepEqual(data, before)
  assert.deepEqual(store.history(), [existing])
})

test('distinct earlier and current choices are not merged when the event log has gaps', () => {
  const { store } = setup(one, [tap, event('answer_submit', 13, { selected: 3 })])
  store.migrateLegacySample()
  const [old, latest] = store.history()
  assert.equal(old.attempt.submittedAt, 13)
  assert.equal(old.attempt.selected, 3)
  assert.equal(old.queries.length, 1)
  assert.equal(latest.attempt.submittedAt, null)
  assert.equal(latest.attempt.selected, 1)
  assert.deepEqual(latest.queries, [])
  assert.equal(store.stats().correct, 1)
})
