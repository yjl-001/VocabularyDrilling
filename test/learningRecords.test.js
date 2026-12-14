const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { content } = require('./fixtures/identity')

function setup() {
  const data = new Map()
  let time = 0
  const storage = {
    getStorageSync: key => data.has(key) ? data.get(key) : '',
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
  const open = () => createLearningRecords(storage, () => time++)
  return { data, storage, open, store: open() }
}

function candidates() {
  return ['or', 'ar', 'col', 'our', 'or'].map((text, i) => ({ id: String(i), text }))
}

test('exposure, assistance, skip and submission are idempotent across restarts', () => {
  const { store, open } = setup()
  const first = store.expose('a', content, 'q1')
  assert.equal(first.exposedAt, 0)
  assert.deepEqual(open().expose('a', content, 'q1'), first)
  assert.throws(() => store.expose('a', content, 'q2'), /already bound/)
  const hint = store.hint('a')
  assert.deepEqual(open().hint('a'), hint)
  store.reveal('a')
  const answer = store.submit('a', { optionId: 'o2', correct: false })
  assert.deepEqual(answer.attempt, {
    submittedAt: 3, correct: false, optionId: 'o2', hinted: true, revealed: true, played: false
  })
  assert.deepEqual(open().submit('a', { optionId: 'o1', correct: true }), answer)
  assert.deepEqual(store.skip('a'), answer)
  store.expose('b', content, 'q1')
  const skipped = store.skip('b')
  assert.deepEqual(open().skip('b'), skipped)
  assert.equal(store.reveal('b').revealedAt, 6)
  assert.equal(store.submit('b', { optionId: 'o1', correct: true }).attempt, null)
  assert.deepEqual(open().stats(), { exposures: 2, submitted: 1, skipped: 1, correct: 0 })
})

test('the original question and shuffled candidates survive edits and a later release', () => {
  const { store, open } = setup()
  const deck = structuredClone(content)
  const pool = candidates()
  const first = store.expose('a', deck, 'q2', pool)
  pool.reverse()
  first.candidates.length = 0
  deck.contentVersion = 'fixture-v2'
  deck.cards[1].questionVersion++
  deck.cards[1].question.acceptedAnswers[0].planVersion++
  deck.plans[0].planVersion++
  const saved = open().expose('a', deck, 'q2', pool)
  assert.deepEqual(saved.candidates, candidates())
  assert.equal(saved.question.contentVersion, 'fixture-v1')
  assert.equal(saved.question.questionVersion, 1)
  assert.equal(saved.question.plans[0].planVersion, 3)
  const next = store.expose('b', deck, 'q2', pool)
  assert.equal(next.question.contentVersion, 'fixture-v2')
  assert.equal(next.question.questionVersion, 2)
  assert.equal(next.question.plans[0].planVersion, 4)
  assert.deepEqual(next.candidates, pool)
})

test('audio failures and word playback cannot create listening attempts, replay preserves evidence', () => {
  const { store, open } = setup()
  store.expose('a', content, 'q2', candidates())
  const play = { kind: 'sentence', exampleId: 'e3', played: true, playbackId: 'play' }
  const grade = { blockIds: ['2', '0'], correct: true }
  store.audio('a', { ...play, played: false, playbackId: 'failed' })
  store.audio('a', { ...play, kind: 'word', playbackId: 'word' })
  assert.throws(() => store.submit('a', { ...grade, correct: false }), /not played/)
  assert.equal(open().stats().submitted, 0)
  store.audio('a', play)
  open().audio('a', play)
  store.audio('a', { ...play, playbackId: 'replay' })
  for (const blockIds of [[], ['0', '0'], ['bad']]) {
    assert.throws(() => store.submit('a', { blockIds, correct: false }), /block/)
  }
  const saved = store.submit('a', grade)
  grade.blockIds.reverse()
  assert.equal(saved.audio.length, 4)
  assert.deepEqual(saved.attempt, {
    submittedAt: 5, blockIds: ['2', '0'], correct: true, played: true, hinted: false, revealed: false
  })
  store.audio('a', { ...play, playbackId: 'feedback', played: false })
  assert.deepEqual(open().getInstance('a').attempt, saved.attempt)
})

test('active lookups preserve source, pending status and unresolved context per instance', () => {
  const { open, store } = setup()
  store.expose('a', content, 'q1')
  const lookup = { form: 'Blue', sentence: 'Blue is a color.', exampleId: 'e3', gloss: 'Like the sky.' }
  store.query('a', lookup)
  open().query('a', { ...lookup, form: 'blue' })
  const option = { ...lookup, optionId: 'o2', form: 'month', wordId: 'w9', senseId: 's9', gloss: 'Part of a year.' }
  store.query('a', option)
  store.query('a', option)
  const saved = open().getInstance('a')
  assert.equal(saved.queries.length, 2)
  assert.deepEqual(saved.queries[0], {
    ...lookup, queryId: '0', wordId: null, senseId: null, optionId: null, at: 1, count: 1, pending: true
  })
  assert.deepEqual(saved.queries[1], { ...option, queryId: '1', at: 2, count: 1, pending: true })
  store.setQueryPending('a', saved.queries[1].queryId, false)
  open().query('a', option)
  assert.deepEqual(open().getInstance('a').queries, [saved.queries[0], { ...saved.queries[1], pending: false }])
  assert.equal(saved.question.cardId, 'q1')
  assert.equal(saved.attempt, null)
  assert.throws(() => store.query('a', { ...lookup, exampleId: 'e1' }), /lookup/)
})

test('schedules and cursor persist independently of revisiting an old instance', () => {
  const { store, open } = setup()
  store.expose('a', content, 'q1')
  const position = { index: 2, contentVersion: content.contentVersion, nextInstanceId: 'c' }
  const schedule = { senseId: 's2', dueAt: 100, pending: true }
  store.savePosition(position)
  store.saveSchedule(schedule)
  store.saveSchedule({ senseId: 's3', dueAt: 200 })
  open().expose('a', content, 'q1')
  assert.deepEqual(open().getPosition(), position)
  assert.deepEqual(open().getSchedule('s2'), schedule)
  assert.equal(open().getSchedule('s3').dueAt, 200)
  assert.deepEqual(open().saveSchedule({ ...schedule, pending: false }), open().getSchedule('s2'))
})

test('failed writes leave the durable instance retriable without double counting', () => {
  const { storage, store, open } = setup()
  const first = store.expose('a', content, 'q1')
  const write = storage.setStorageSync
  const grade = { optionId: 'o1', correct: true }
  storage.setStorageSync = () => { throw new Error('disk full') }
  assert.throws(() => store.submit('a', grade), /disk full/)
  assert.deepEqual(open().getInstance('a'), first)
  storage.setStorageSync = write
  assert.throws(() => store.submit('a', { ...grade, optionId: 'bad' }), /option/)
  store.submit('a', grade)
  open().submit('a', grade)
  assert.deepEqual(store.stats(), { exposures: 1, submitted: 1, skipped: 0, correct: 1 })
})

test('statistics retain over 500 attempts without reading or modifying legacy data', () => {
  const { store, open, data } = setup()
  const events = Array(500).fill({ type: 'card_view' })
  data.set('brush_words_events_v1', events)
  data.set('brush_words_progress_v1', { current: 7 })
  for (let i = 0; i < 505; i++) {
    const id = String(i)
    store.expose(id, content, 'q1')
    store.submit(id, { correct: true, optionId: 'o1' })
  }
  assert.deepEqual(open().stats(), { exposures: 505, submitted: 505, skipped: 0, correct: 505 })
  assert.equal(open().history()[0].instanceId, '0')
  assert.equal(data.get('brush_words_events_v1'), events)
  assert.deepEqual(data.get('brush_words_progress_v1'), { current: 7 })
})

test('unreadable versions and read failures do not silently reset progress', () => {
  const { store, storage, data } = setup()
  store.expose('a', content, 'q1')
  const original = [...data.values()][0]
  original.storageVersion++
  assert.throws(() => store.expose('a', content, 'q1'), /Unreadable/)
  storage.getStorageSync = () => { throw new Error('read failed') }
  assert.throws(() => store.expose('a', content, 'q1'), /read failed/)
  assert.equal([...data.values()][0], original)
})
