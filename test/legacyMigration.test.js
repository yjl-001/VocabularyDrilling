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

function samplePage(storage) {
  let page
  global.wx = storage
  global.Page = definition => { page = definition }
  delete require.cache[require.resolve('./fixtures/legacyFeedPage')]
  require('./fixtures/legacyFeedPage')
  page.setData = changes => Object.assign(page.data, changes)
  return page
}

test('an actual sample restart keeps two identical submissions, a skip then answer and both lookup locations', () => {
  const { storage, data, store, open } = setup()
  const page = samplePage(storage)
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

for (const [skipFirst, skipSecond] of [[false, false], [false, true], [true, false], [true, true]]) {
  test(`a missing restart view preserves both rounds once (skip first: ${skipFirst}, second: ${skipSecond})`, () => {
    const { storage, data, store, open } = setup()
    const page = samplePage(storage)
    function play(count, skip, option) {
      for (let i = 0; i < count; i++) {
        page.onSwiperChange({ detail: { current: i } })
        if (i !== 0 || !skip) {
          page.onAnswer({ currentTarget: { dataset: { card: cards[i].cardId, option } } })
        }
      }
    }
    page.onLoad()
    play(24, skipFirst, 1)
    const write = storage.setStorageSync
    storage.setStorageSync = (key, value) => {
      if (key === EVENTS && value.at(-1).type === 'card_view') throw new Error('dropped restart event')
      write(key, value)
    }
    page.restartSample()
    storage.setStorageSync = write
    page.onTokenTap({ currentTarget: { dataset: { word: 'the', gloss: glosses.the, card: 'durable-1' } } })
    play(2, skipSecond, 0)
    const events = data.get(EVENTS)
    assert.equal(events.filter(e => e.type === 'card_view').length, 25)
    assert.equal(events.filter(e => e.type === 'answer_submit').length, 26 - skipFirst - skipSecond)
    store.migrateLegacySample()
    assert.equal(open().stats().submitted, events.filter(e => e.type === 'answer_submit').length)
    assert.equal(open().stats().skipped, events.filter(e => e.type === 'card_skip').length)
    assert.equal(open().stats().exposures, 26)
    const durable = open().history().filter(record => record.question.cardId === 'durable-1')
    assert.equal(durable.length, 2)
    const latest = durable.find(record => record.exposedAt === null)
    assert.equal(latest.queries.length, 1)
    assert.equal(latest.attempt?.selected, skipSecond ? undefined : 0)
    assert.equal(latest.legacy.skipped, skipSecond ? true : null)
  })
}

test('a damaged commit count can only be repaired against the exact preserved source', () => {
  const { storage, data, store, open } = setup(one, [tap])
  const write = storage.setStorageSync
  const newer = store.expose('newer', content, 'q1')
  storage.setStorageSync = (key, value) => {
    if (key.endsWith(':commit')) value.data.count++
    write(key, value)
  }
  assert.throws(() => store.migrateLegacySample(), /Unreadable legacy snapshot/)
  storage.setStorageSync = write
  const damaged = structuredClone(data)
  assert.deepEqual(data.get(PROGRESS), one)
  assert.deepEqual(data.get(EVENTS), [tap])
  assert.deepEqual(open().getInstance('newer'), newer)
  data.set(PROGRESS, { ...one, current: 1 })
  assert.throws(() => open().migrateLegacySample(), /Unreadable legacy snapshot/)
  data.set(PROGRESS, one)
  assert.deepEqual(data, damaged)
  const writes = []
  storage.setStorageSync = (key, value) => {
    writes.push(key)
    write(key, value)
  }
  open().migrateLegacySample()
  assert.equal(writes.length, 1)
  assert.ok(writes[0].endsWith(':commit'))
  assert.equal(open().migrateLegacySample(), 'already-migrated')
  assert.equal(open().stats().submitted, 1)
  const imported = open().history().find(row => row.legacy)
  store.setQueryPending(imported.instanceId, '0', false)
  data.get(writes[0]).data.count++
  open().migrateLegacySample()
  assert.equal(open().getInstance(imported.instanceId).queries[0].pending, false)
  assert.equal(open().stats().submitted, 1)
  assert.deepEqual(open().getInstance('newer'), newer)
})

function completeDeck(storage) {
  const page = samplePage(storage)
  page.onLoad()
  for (const [current, card] of cards.entries()) {
    page.onSwiperChange({ detail: { current } })
    page.onAnswer({ currentTarget: { dataset: { card: card.cardId, option: 1 } } })
  }
  return page
}

test('a restart with stale progress does not publish the previous 24 answers twice', () => {
  const { storage, data, store, open } = setup()
  const page = completeDeck(storage)
  const write = storage.setStorageSync
  storage.setStorageSync = (key, value) => {
    if (key === PROGRESS) throw new Error('progress unavailable')
    write(key, value)
  }
  page.restartSample()
  page.onUnload()
  storage.setStorageSync = write
  assert.equal(data.get(PROGRESS).current, 23)
  assert.equal(data.get(EVENTS).at(-1).cardId, 'durable-1')
  assert.equal(store.migrateLegacySample(), 'migrated')
  assert.equal(open().migrateLegacySample(), 'already-migrated')
  assert.equal(open().stats().submitted, 24)
  assert.equal(open().stats().exposures, 25)
  assert.equal(open().history().at(-1).attempt, null)
  assert.deepEqual(open().getPosition(), { contentVersion: LEGACY_VERSION, index: 0, cardId: 'durable-1' })
})

test('the final session_end restores an exit position without the progress cache', () => {
  const { store, open } = setup(undefined, [
    event('session_end', 10),
    event('session_end', 12, { cardId: 'concise-2' })
  ])
  assert.equal(store.migrateLegacySample(), 'migrated')
  assert.deepEqual(open().getPosition(), { contentVersion: LEGACY_VERSION, index: 23, cardId: 'concise-2' })
  assert.deepEqual(open().history(), [])
})

test('revisiting the last card before a dropped restart view keeps the lookup and skip in the new round', () => {
  const { storage, store, open } = setup()
  const page = completeDeck(storage)
  page.onSwiperChange({ detail: { current: 22 } })
  page.onSwiperChange({ detail: { current: 23 } })
  const write = storage.setStorageSync
  storage.setStorageSync = (key, value) => {
    if (key === EVENTS && value.at(-1).type === 'card_view') throw new Error('view unavailable')
    write(key, value)
  }
  page.restartSample()
  storage.setStorageSync = write
  page.onTokenTap({ currentTarget: { dataset: { word: 'the', gloss: glosses.the, card: 'durable-1' } } })
  page.onSwiperChange({ detail: { current: 1 } })
  page.onUnload()
  store.migrateLegacySample()
  assert.equal(open().stats().skipped, 1)
  assert.equal(open().stats().submitted, 24)
  assert.equal(open().stats().exposures, 26)
  const firstCards = open().history().filter(row => row.question.cardId === 'durable-1')
  assert.deepEqual(firstCards.find(row => row.attempt).queries, [])
  const latest = firstCards.find(row => !row.attempt)
  assert.equal(latest.exposedAt, null)
  assert.ok(latest.skippedAt !== null)
  assert.equal(latest.queries.length, 1)
  assert.equal(open().getPosition().index, 1)
})

test('swiping back to the first card without a restart keeps the original presentation', () => {
  const { storage, store } = setup()
  const page = completeDeck(storage)
  page.onSwiperChange({ detail: { current: 0 } })
  page.onTokenTap({ currentTarget: { dataset: { word: 'the', gloss: glosses.the, card: 'durable-1' } } })
  page.onUnload()
  store.migrateLegacySample()
  assert.equal(store.stats().exposures, 24)
  assert.equal(store.history().find(row => row.question.cardId === 'durable-1').queries.length, 1)
  assert.equal(store.getPosition().index, 0)
})

test('a null marker payload is repaired only for a known version and an exact source match', () => {
  const { data, storage, store, open } = setup(one, [tap])
  const write = storage.setStorageSync
  storage.setStorageSync = (key, value) => {
    if (key.endsWith(':commit')) value.data = null
    write(key, value)
  }
  assert.throws(() => store.migrateLegacySample(), /Unreadable/)
  storage.setStorageSync = write
  const marker = [...data.keys()].find(key => key.endsWith(':commit'))
  assert.throws(() => open().history(), /Unreadable/)
  data.get(marker).storageVersion = 2
  assert.throws(() => open().migrateLegacySample(), /Unreadable/)
  assert.equal(data.get(marker).storageVersion, 2)
  data.get(marker).storageVersion = 1
  data.set(PROGRESS, { ...one, current: 1 })
  assert.throws(() => open().migrateLegacySample(), /Unreadable/)
  assert.equal(data.get(marker).data, null)
  data.set(PROGRESS, one)
  assert.equal(open().migrateLegacySample(), 'already-migrated')
  assert.equal(open().migrateLegacySample(), 'already-migrated')
  assert.equal(open().stats().submitted, 1)
  assert.equal(open().history()[0].queries.length, 1)
  assert.equal(open().getPosition().index, 0)
})

for (const lastAnswer of [false, true]) {
  test(`a complete second deck distinguishes stale progress from missing submission (answered last: ${lastAnswer})`, () => {
    const { storage, data, store, open } = setup()
    const page = completeDeck(storage)
    const write = storage.setStorageSync
    storage.setStorageSync = (key, value) => {
      if (!lastAnswer && key === PROGRESS) throw new Error('progress unavailable')
      if (key === EVENTS && value.at(-1).type === 'answer_submit' &&
          value.at(-1).cardId === 'concise-2') throw new Error('submission event unavailable')
      write(key, value)
    }
    page.restartSample()
    for (const [current, card] of cards.entries()) {
      page.onSwiperChange({ detail: { current } })
      if (current < 23 || lastAnswer) {
        page.onAnswer({ currentTarget: { dataset: { card: card.cardId, option: 1 } } })
      }
    }
    page.onUnload()
    storage.setStorageSync = write
    assert.equal(data.get(EVENTS).filter(row => row.type === 'answer_submit').length, 47)
    assert.equal(data.get(PROGRESS).answers['concise-2'], 1)
    store.migrateLegacySample()
    assert.equal(open().stats().submitted, lastAnswer ? 48 : 47)
    assert.equal(open().stats().exposures, 48)
    const latest = open().history().at(-1)
    if (lastAnswer) {
      assert.equal(latest.attempt.submittedAt, null)
      assert.equal(latest.attempt.selected, 1)
    } else {
      assert.equal(latest.attempt, null)
    }
  })
}

test('a dropped first view followed immediately by exit preserves the new exposure with unknown time', () => {
  const { storage, store } = setup()
  const page = completeDeck(storage)
  const write = storage.setStorageSync
  storage.setStorageSync = (key, value) => {
    if (key === EVENTS && value.at(-1).type === 'card_view') throw new Error('view unavailable')
    write(key, value)
  }
  page.restartSample()
  page.onUnload()
  storage.setStorageSync = write
  store.migrateLegacySample()
  assert.equal(store.stats().exposures, 25)
  assert.equal(store.stats().submitted, 24)
  assert.equal(store.history().find(row => !row.attempt).exposedAt, null)
  assert.equal(store.getPosition().index, 0)
})

for (const fault of ['none', 'stale', 'partial', 'missing']) {
  test(`multi-round migration retains the exit and verifies the saved answers (fault: ${fault})`, () => {
    const { storage, data, store, open } = setup()
    const page = completeDeck(storage)
    const write = storage.setStorageSync
    let finalRound = false
    let rejectProgress = fault === 'stale'
    storage.setStorageSync = (key, value) => {
      if (rejectProgress && key === PROGRESS) throw new Error('progress unavailable')
      if (finalRound && fault === 'missing' && key === EVENTS && value.at(-1).type === 'card_view' &&
          value.at(-1).cardId === cards[2].cardId) {
        throw new Error('third view unavailable')
      }
      write(key, value)
    }
    page.restartSample()
    for (const [current, card] of cards.entries()) {
      page.onSwiperChange({ detail: { current } })
      const option = fault === 'missing' ? 1 : 0
      page.onAnswer({ currentTarget: { dataset: { card: card.cardId, option } } })
    }
    page.restartSample()
    finalRound = true
    if (fault === 'partial') rejectProgress = true
    for (let current = 0; current < 2; current++) {
      page.onAnswer({ currentTarget: { dataset: { card: cards[current].cardId, option: 1 } } })
      page.onSwiperChange({ detail: { current: current + 1 } })
    }
    page.onUnload()
    storage.setStorageSync = write
    const source = structuredClone(data)
    assert.equal(store.migrateLegacySample(), 'migrated')
    assert.equal(open().migrateLegacySample(), 'already-migrated')
    assert.equal(open().stats().submitted, 50)
    assert.equal(open().stats().exposures, 51)
    assert.equal(open().getPosition().index, 2)
    const unanswered = open().history().find(row => !row.attempt)
    assert.equal(unanswered.question.cardId, cards[2].cardId)
    assert.equal(unanswered.exposedAt === null, fault === 'missing')
    for (const [key, value] of source) assert.deepEqual(data.get(key), value)
  })
}

test('stale skips stay in their original round across two more restarts', () => {
  const { storage, store } = setup()
  const page = samplePage(storage)
  page.onLoad()
  const write = storage.setStorageSync
  for (let round = 0; round < 2; round++) {
    for (const [current, card] of cards.entries()) {
      page.onSwiperChange({ detail: { current } })
      if (round || current) page.onAnswer({ currentTarget: { dataset: { card: card.cardId, option: 0 } } })
    }
    storage.setStorageSync = (key, value) => {
      if (key === PROGRESS) throw new Error('progress unavailable')
      write(key, value)
    }
    page.restartSample()
  }
  page.onAnswer({ currentTarget: { dataset: { card: 'durable-1', option: 0 } } })
  page.onUnload()
  storage.setStorageSync = write
  store.migrateLegacySample()
  assert.equal(store.stats().submitted, 48)
  assert.equal(store.stats().skipped, 1)
  assert.equal(store.history().find(row => row.legacy.skipped).attempt, null)
})

test('a lost skip event still matches a new upward departure before answering', () => {
  const progress = {
    version: LEGACY_VERSION, current: 1,
    viewed: { 'durable-1': true, [cards[1].cardId]: true }, skipped: { 'durable-1': true }
  }
  const { store } = setup(progress, [
    event('card_view', 1), event('card_skip', 2),
    event('card_view', 3, { cardId: cards[1].cardId }),
    event('card_view', 4, { cardId: 'concise-2' }),
    event('card_view', 5), event('card_leave', 6, { direction: 'up' }),
    event('card_view', 7, { cardId: cards[1].cardId })
  ])
  store.migrateLegacySample()
  assert.equal(store.stats().skipped, 2)
  assert.equal(store.history().find(row => row.exposedAt === 5).skippedAt, null)
})

test('a newer position backed by progress beyond the last session survives an event outage', () => {
  const { storage, store } = setup()
  const page = samplePage(storage)
  page.onLoad()
  page.onSwiperChange({ detail: { current: 1 } })
  page.onUnload()
  const write = storage.setStorageSync
  storage.setStorageSync = (key, value) => {
    if (key === EVENTS) throw new Error('events unavailable')
    write(key, value)
  }
  const next = samplePage(storage)
  next.onLoad()
  next.onSwiperChange({ detail: { current: 2 } })
  next.onAnswer({ currentTarget: { dataset: { card: cards[2].cardId, option: 1 } } })
  next.onUnload()
  storage.setStorageSync = write
  store.migrateLegacySample()
  assert.equal(store.getPosition().index, 2)
  assert.equal(store.stats().submitted, 1)
  assert.equal(store.history().find(row => row.attempt).attempt.submittedAt, null)
})
