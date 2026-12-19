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
