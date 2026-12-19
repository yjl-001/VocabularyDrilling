const test = require('node:test')
const assert = require('node:assert/strict')
const { createChoice } = require('../lib/choice')
const { createLearningRecords } = require('../lib/learningRecords')
const { buildWordPool } = require('../lib/wordPool')
const { recordLookup, buildLookupPool, completeRevisit } = require('../lib/activeLookups')
const { content } = require('./fixtures/identity')

// Synthetic lookup and option mappings for the exhausted / journey scenario.
function sample() {
  const deck = structuredClone(content)
  deck.words.push({ id: 'w4', lemma: 'exhausted' }, { id: 'w5', lemma: 'journey' })
  deck.forms.push(
    { id: 'f5', wordId: 'w4', text: 'exhausted', locale: 'en' },
    { id: 'f6', wordId: 'w5', text: 'journeys', locale: 'en' }
  )
  deck.senses.push(
    { id: 's4', wordId: 'w4', primary: true, definition: 'Very tired.' },
    { id: 's5', wordId: 'w5', primary: true, definition: 'A trip.' }
  )
  deck.memberships.push({ bookId: 'ielts', wordId: 'w5' })
  deck.contexts.push({ id: 'c4', senseId: 's4', scene: 'After a long trip' })
  deck.examples.push({
    id: 'e4', contextId: 'c4', text: 'The journey left me exhausted.', sourceId: 'draft',
    target: { formId: 'f5', start: 20, end: 29 },
    lookups: [{ start: 4, end: 11, gloss: 'A trip.', senseId: 's5' }]
  })
  const card = structuredClone(deck.cards[0])
  Object.assign(card, { id: 'q4', exampleIds: ['e4'], contextId: 'c4', senseId: 's4' })
  card.question.options = [
    { id: 'o1', label: 'exhausted', gloss: 'Very tired.', senseId: 's4' },
    { id: 'o2', label: 'colour', gloss: 'A shade.', senseId: 's2' },
    { id: 'o3', label: 'colored', gloss: 'Filled in a drawing.', senseId: 's3' },
    { id: 'o4', label: 'journeys', gloss: 'Trips.', senseId: 's5' }
  ]
  deck.cards.push(card)
  deck.cards[0].question.options[1] = { id: 'o2', label: 'journey', gloss: 'A trip.', senseId: 's5' }
  return deck
}

function setup() {
  const deck = sample()
  const data = new Map()
  let clock = 0
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
  const open = () => createLearningRecords(storage, () => clock++)
  const records = open()
  const pool = options => buildLookupPool(open(), deck, options)
  function tap(id, optionId, overrides = {}) {
    const { cardId, exampleIds: [exampleId] } = records.getInstance(id).question
    const choice = createChoice(deck, cardId)
    const entry = optionId ? choice.lookupOption(optionId) : choice.lookupToken(exampleId, 2)
    return recordLookup(records, deck, id, {
      trigger: 'tap', view: 'current', exampleId, optionId, entry, ...overrides
    })
  }
  return { deck, records, storage, open, pool, tap }
}

test('a first tap persists one priority revisit and leaves the original card playable', () => {
  const { deck, records, open, pool, tap } = setup()
  records.expose('a', deck, 'q4')
  const options = { bookIds: ['cet6'] }
  const before = buildWordPool(deck, options)
  tap('a')
  tap('a')
  tap('a', 'o4')
  const saved = open().getInstance('a')
  assert.equal(saved.question.cardId, 'q4')
  assert.deepEqual(saved.queries, [{
    queryId: '0', form: 'journey', wordId: 'w5', senseId: 's5', exampleId: 'e4', optionId: null,
    sentence: 'The journey left me exhausted.', gloss: 'A trip.', at: 1, count: 1, pending: true
  }])
  const after = pool(options)
  assert.deepEqual(after.senses.map(s => [s.senseId, s.lookupPriority]), [['s5', 1], ['s1', 0]])
  assert.equal(after.senses[0].fromBook, false)
  assert.equal(after.senses[0].fromQuery, true)
  assert.deepEqual(after.senses[0].revisit, {
    kind: 'meaning', sources: [{ instanceId: 'a', queryId: '0', exampleId: 'e4', contextId: 'c4' }]
  })
  for (const key of ['combined', 'perBook', 'memberships']) assert.deepEqual(after[key], before[key])
  assert.deepEqual(open().stats(), { exposures: 1, skipped: 0, submitted: 0, correct: 0 })
  assert.equal(open().submit('a', { optionId: 'o1', correct: true }).attempt.correct, true)
})

test('automatic explanations, replays and blocked lookups do not enqueue anything', () => {
  const { deck, records, tap, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a', undefined, { trigger: 'automatic' })
  tap('a', 'o2', { view: 'replay' })
  tap('a', 'o1')
  assert.deepEqual(records.getInstance('a').queries, [])
  assert.ok(pool().senses.every(sense => sense.lookupPriority === 0))
})

test('distinct contexts boost priority, not repeated instances or additional forms in one context', () => {
  const { deck, records, tap, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  tap('a', 'o4')
  records.expose('b', deck, 'q4')
  tap('b')
  assert.equal(pool().senses.find(s => s.senseId === 's5').lookupPriority, 1)
  records.expose('c', deck, 'q1')
  tap('c', 'o2')
  const senses = pool().senses.filter(s => s.fromQuery)
  assert.deepEqual(senses.map(s => [s.senseId, s.lookupPriority]), [['s5', 2], ['s2', 1]])
  assert.deepEqual(senses[0].revisit.sources.map(s => s.instanceId), ['a', 'b', 'c'])
  assert.equal(records.getInstance('a').queries[1].form, 'journeys')
  assert.equal(records.getInstance('c').queries[0].optionId, 'o2')
})

test('sense-specific mastery changes only the revisit type and leaves the existing schedule intact', () => {
  const { deck, records, tap, pool, open } = setup()
  const schedule = { senseId: 's2', dueAt: 500, pending: true }
  records.saveSchedule(schedule)
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  tap('a', 'o3')
  const options = { masteredSenseIds: ['s2'] }
  const result = pool(options)
  assert.deepEqual(result.senses.filter(s => s.fromQuery).map(s => [s.senseId, s.revisit.kind]),
    [['s2', 'review'], ['s3', 'meaning']])
  assert.deepEqual(result.combined, buildWordPool(deck, options).combined)
  assert.deepEqual(open().getSchedule('s2'), schedule)
  assert.equal(pool().senses[0].revisit.kind, 'meaning')
})

test('an unresolved form retains its source without inferring a sense or promoting the word', () => {
  const { deck, records, tap, pool } = setup()
  delete deck.examples[3].lookups[0].senseId
  records.expose('a', deck, 'q4')
  tap('a')
  const [query] = records.getInstance('a').queries
  assert.equal(query.form, 'journey')
  assert.equal(query.senseId, null)
  assert.equal(query.pending, true)
  assert.equal(pool().senses.some(s => s.fromQuery), false)
})

test('foreign examples, mismatched entries and stale question revisions cannot be recorded', () => {
  const { deck, records, tap } = setup()
  records.expose('a', deck, 'q4')
  assert.throws(() => tap('a', 'o2', { exampleId: 'e3' }), /source/)
  assert.throws(() => tap('a', 'o2', { optionId: 'o3' }), /entry/)
  deck.cards[2].questionVersion++
  assert.throws(() => tap('a'), /source/)
  assert.deepEqual(records.getInstance('a').queries, [])
})

test('a conflicting sense ID cannot redirect an active or stored query to another word', () => {
  const { deck, records, tap, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a')
  deck.senses.push({ ...deck.senses.at(-1), wordId: 'w1' })
  assert.throws(() => tap('a'), /sense/)
  assert.throws(() => pool(), /sense/)
  assert.equal(records.getInstance('a').queries[0].wordId, 'w5')
})

test('a failed write is retriable, without a separate queue that can get out of sync', () => {
  const { deck, records, storage, tap, pool } = setup()
  records.expose('a', deck, 'q4')
  const write = storage.setStorageSync
  storage.setStorageSync = () => { throw new Error('disk full') }
  assert.throws(() => tap('a'), /disk full/)
  assert.equal(pool().senses.some(s => s.fromQuery), false)
  storage.setStorageSync = write
  tap('a')
  tap('a')
  assert.equal(pool().senses[0].revisit.sources.length, 1)
})

test('only a matching completed practice clears the selected sources, preserving later queries', () => {
  const { deck, records, open, tap, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  const selected = pool().senses[0]
  records.submit('a', { optionId: 'o1', correct: true })
  completeRevisit(records, selected, 'a')
  records.expose('review', deck, 'q1')
  completeRevisit(records, selected, 'review')
  assert.equal(pool().senses[0].fromQuery, true)
  records.expose('b', deck, 'q4')
  tap('b', 'o2')
  records.submit('review', { optionId: 'o3', correct: false })
  completeRevisit(records, selected, 'review')
  completeRevisit(open(), selected, 'review')
  tap('a', 'o2')
  assert.equal(open().getInstance('a').queries[0].pending, false)
  assert.deepEqual(pool().senses[0].revisit.sources.map(s => s.instanceId), ['b'])
  records.expose('next', deck, 'q1')
  records.submit('next', { optionId: 'o1', correct: true })
  completeRevisit(open(), pool().senses[0], 'next')
  assert.ok(pool().senses.every(s => s.lookupPriority === 0))
})

test('unmapped homographs retain both meanings after repeated taps and a restart', () => {
  const { deck, records, open, pool } = setup()
  const example = deck.examples[3]
  const text = 'The bank built a durable wall along the river bank.'
  Object.assign(example, {
    text, target: { formId: 'f1', start: 17, end: 24 },
    lookups: [
      { start: 4, end: 8, gloss: 'A financial institution.' },
      { start: 46, end: 50, gloss: 'The side of a river.' }
    ]
  })
  Object.assign(deck.cards[2], { senseId: 's1', contextId: 'c1' })
  example.contextId = 'c1'
  const choice = createChoice(deck, 'q4')
  records.expose('a', deck, 'q4')
  for (const index of [2, 18, 2, 18]) {
    const entry = choice.lookupToken('e4', index)
    assert.equal(entry.text, 'bank')
    recordLookup(open(), deck, 'a', { entry, exampleId: 'e4', trigger: 'tap', view: 'current' })
  }
  const { queries } = open().getInstance('a')
  assert.deepEqual(queries.map(q => [q.queryId, q.gloss, q.exampleId, q.sentence, q.count]), [
    ['0', 'A financial institution.', 'e4', text, 1],
    ['1', 'The side of a river.', 'e4', text, 1]
  ])
  assert.ok(queries.every(q => q.senseId === null && q.pending))
  assert.equal(pool().senses.some(s => s.fromQuery), false)
})

test('unmapped entries keep distinct sentence and option sources until a sense is known', () => {
  const { deck, records, open, tap } = setup()
  const first = deck.examples[3]
  delete first.lookups[0].senseId
  deck.examples.push({ ...first, id: 'e5', text: 'The journey left me exhausted again.' })
  deck.cards[2].exampleIds.push('e5')
  deck.cards[2].question.options[3] = { id: 'o4', label: 'journey', gloss: 'A trip.' }
  records.expose('a', deck, 'q4')
  for (let i = 0; i < 2; i++) {
    tap('a')
    tap('a', undefined, { exampleId: 'e5' })
    tap('a', 'o4')
  }
  assert.deepEqual(open().getInstance('a').queries.map(q => [q.exampleId, q.optionId, q.count]),
    [['e4', null, 1], ['e5', null, 1], ['e4', 'o4', 1]])
})

test('a practice started after a clock rollback can close an earlier lookup across restarts', () => {
  const { deck, records, storage, tap, pool, open } = setup()
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  const selected = pool().senses[0]
  const afterReset = createLearningRecords(storage, () => 0)
  afterReset.expose('review', deck, 'q1')
  afterReset.submit('review', { optionId: 'o1', correct: true })
  completeRevisit(open(), selected, 'review')
  assert.equal(open().getInstance('a').queries[0].pending, false)
  assert.equal(open().getInstance('a').queries[0].at, 1)
})

test('replaying an earlier practice never closes newer queries with earlier or equal timestamps', () => {
  for (const time of [1, 500]) {
    const { deck, records, storage, tap, pool, open } = setup()
    createLearningRecords(storage, () => time).expose('old', deck, 'q1')
    records.expose('a', deck, 'q4')
    tap('a', 'o2')
    open().expose('old', deck, 'q1')
    open().submit('old', { optionId: 'o1', correct: true })
    completeRevisit(open(), pool().senses[0], 'old')
    assert.equal(open().getInstance('a').queries[0].pending, true)
  }
})

test('an interrupted lookup cannot be acknowledged by a practice exposed before its retry', () => {
  const { deck, records, storage, tap, open, pool } = setup()
  records.expose('a', deck, 'q4')
  const write = storage.setStorageSync
  let writes = 0
  storage.setStorageSync = (key, value) => {
    if (++writes === 2) throw new Error('disk full')
    write(key, value)
  }
  assert.throws(() => tap('a', 'o2'), /disk full/)
  assert.equal(pool().senses.some(s => s.fromQuery), false)
  storage.setStorageSync = write
  createLearningRecords(storage, () => 500).expose('early', deck, 'q1')
  tap('a', 'o2')
  tap('a', 'o2')
  open().submit('early', { optionId: 'o1', correct: true })
  completeRevisit(open(), pool().senses[0], 'early')
  const selected = pool().senses[0]
  assert.equal(selected.revisit.sources.length, 1)
  open().expose('next', deck, 'q1')
  open().submit('next', { optionId: 'o1', correct: true })
  completeRevisit(open(), selected, 'next')
  assert.equal(pool().senses.some(s => s.fromQuery), false)
})

test('old records use timestamp order and old practices cannot clear newly ordered queries', () => {
  const { deck, records, storage, tap, open, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  records.expose('practice', deck, 'q1')
  records.submit('practice', { optionId: 'o1', correct: true })
  // Simulate version-one instances written before query ordering was added.
  for (const key of storage.getStorageInfoSync().keys) {
    const { data } = storage.getStorageSync(key)
    delete data.lookupOrderAtExposure
    delete data.queryOrders
  }
  records.expose('b', deck, 'q4')
  const reset = createLearningRecords(storage, () => 0)
  reset.query('b', {
    exampleId: 'e4', optionId: 'o2', form: 'colour', sentence: deck.examples[3].text,
    gloss: 'A shade.', wordId: 'w2', senseId: 's2'
  })
  completeRevisit(open(), pool().senses[0], 'practice')
  assert.equal(open().getInstance('a').queries[0].pending, false)
  assert.equal(open().getInstance('b').queries[0].pending, true)
})

test('a timestamp tie or rollback cannot settle an unordered lookup from an older version', () => {
  const { deck, records, storage, tap, open, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  const source = storage.getStorageSync('english_nativer_learning:instance:a').data
  delete source.queryOrders
  delete source.lookupOrderAtExposure
  const selected = pool().senses[0]
  for (const time of [0, 1, 2]) {
    const practice = createLearningRecords(storage, () => time)
    const id = 'practice-' + time
    practice.expose(id, deck, 'q1')
    practice.submit(id, { optionId: 'o1', correct: true })
    completeRevisit(open(), selected, id)
    assert.equal(open().getInstance('a').queries[0].pending, time <= 1)
  }
})

test('missing or invalid order metadata on a new source does not fall back to wall time', () => {
  const { deck, records, storage, tap, open, pool } = setup()
  records.expose('a', deck, 'q4')
  tap('a', 'o2')
  const selected = pool().senses[0]
  records.expose('review', deck, 'q1')
  records.submit('review', { optionId: 'o1', correct: true })
  for (const order of [null, 0, -1, 0.5, '1', undefined]) {
    storage.getStorageSync('english_nativer_learning:instance:a').data.queryOrders = { 0: order }
    completeRevisit(open(), selected, 'review')
    assert.equal(open().getInstance('a').queries[0].pending, true)
  }
})
