const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { openWordDetail, prepareQuestionImage } = require('../lib/wordDetail')
const { content, memoryRecords } = require('./fixtures/wordDetail')

function setup() {
  const deck = structuredClone(content)
  const storage = memoryRecords()
  const records = createLearningRecords(storage)
  records.expose('test', deck, 'one')
  const open = (source = { tokenIndex: 4 }) => openWordDetail(records, deck, 'test', {
    trigger: 'tap', view: 'current', exampleId: 'night', ...source
  })
  const stored = () => createLearningRecords(storage).getInstance('test')
  return { deck, records, open, stored }
}

test('D02 uses the contextual gloss and C05 counts the first active lookup only', () => {
  const { deck, stored, open, records } = setup()
  deck.senses[1].definition = 'A different dictionary wording.'
  const detail = open()
  assert.equal(detail.text, 'journey')
  assert.equal(detail.gloss, 'A trip from one place to another.')
  assert.equal(detail.simpler, 'A trip, often a long one.')
  assert.equal(detail.pronunciation, 'US /ˈdʒɝːni/')
  assert.deepEqual(detail.example, { before: 'Our train ', word: 'journey', after: ' through the Alps took six hours.' })
  assert.equal(detail.picture.credit, 'Word Atlas contributors — CC BY 4.0')
  assert.equal(detail.picture.alt, deck.images[0].alt)
  open()
  const { queries, attempt } = stored()
  assert.equal(queries.length, 1)
  assert.equal(queries[0].senseId, 'travel-n')
  assert.equal(queries[0].pending, true)
  assert.equal(queries[0].sentence, 'The long journey left us exhausted.')
  assert.equal(attempt, null)
  assert.deepEqual(records.stats(), { exposures: 1, submitted: 0, correct: 0, skipped: 0 })
})

test('D02 keeps automatic explanations and replay taps read-only, including after submission', () => {
  const { stored, open, records } = setup()
  const before = stored()
  assert.equal(open({ trigger: 'automatic', tokenIndex: 4 }).text, 'journey')
  assert.equal(open({ view: 'replay', optionId: 'calm' }).text, 'calm')
  assert.deepEqual(stored(), before)
  records.submit('test', { optionId: 'tired', correct: true })
  const answered = stored()
  assert.equal(open({ view: 'replay', tokenIndex: 4 }).text, 'journey')
  assert.deepEqual(stored(), answered)
})

test('D02 option taps use the actual option ID without selecting or guessing a sense', () => {
  const { open, stored } = setup()
  const detail = open({ optionId: 'proud' })
  assert.equal(detail.fromOption, true)
  assert.equal(detail.gloss, 'Pleased with something you did.')
  assert.equal(detail.example, null)
  assert.equal(detail.picture, null)
  assert.equal(stored().queries[0].optionId, 'proud')
  assert.equal(stored().attempt, null)
})

test('D02 rejects punctuation, hidden forms, conflicting or stale sources and spoofed entries', () => {
  const { deck, open, stored } = setup()
  assert.equal(open({ tokenIndex: 10, entry: { text: 'journey' } }), null)
  assert.equal(open({ tokenIndex: 11 }), null)
  assert.equal(open({ tokenIndex: 4, optionId: 'calm' }), null)
  assert.equal(open({ exampleId: 'window', tokenIndex: 4 }), null)
  const option = deck.cards[0].question.options[0]
  for (const label of ['EXHAUSTS', 'exhaust', 'exhausted']) {
    option.label = label
    assert.equal(open({ optionId: option.id }), null)
  }
  option.label = 'calm'
  option.senseId = 'weary'
  assert.equal(open({ optionId: option.id }), null)
  deck.examples[0].lookups[0].gloss = 'You arrive exhausted.'
  assert.equal(open(), null)
  deck.examples[0].lookups[0].gloss = 'A trip.'
  deck.cards[0].questionVersion++
  assert.equal(open(), null)
  assert.deepEqual(stored().queries, [])
})

test('D02 screens supplemental text, including picture alt text and credit', () => {
  const { deck, open } = setup()
  deck.senses[1].simplerDefinition = 'A trip that EXHAUSTS you.'
  deck.examples[1].text += ' You are exhausted.'
  deck.images[0].alt = 'An exhausted traveler.'
  const detail = open()
  assert.doesNotMatch(JSON.stringify(detail), /exhaust/i)
  assert.equal(detail.picture, null)
  assert.equal(detail.example, null)
  assert.equal(detail.simpler, '')
  deck.images[0].alt = 'A traveler on a train.'
  deck.sources[1].attribution = 'Exhaust'
  assert.equal(open().picture, null)
  deck.examples[0].lookups[0].gloss = 'A trip. 行程'
  assert.equal(open(), null)
})

test('D02 uses word audio metadata only for a single matching form, example and reading', () => {
  const { deck, open } = setup()
  const original = deck.audio[0]
  for (const change of [
    { kind: 'sentence' }, { exampleId: 'night' }, { formId: 'past' }, { reviewStatus: 'rejected' },
    { accent: 'unknown' }, { ipa: '/a/ or /b/' }, { ipa: '/exhausted/' }, { sourceId: 'missing' }
  ]) {
    deck.audio = [{ ...original, ...change }]
    assert.equal(open().pronunciation, '')
  }
  deck.audio = [original, original]
  assert.equal(open().pronunciation, '')
  deck.audio = [{ ...original, accent: 'uk', ipa: '/ˈdʒɜːni/' }]
  assert.equal(open().pronunciation, 'UK /ˈdʒɜːni/')
  deck.cards[0].question.options[0] = { id: 'calm', label: 'journeys', gloss: 'Trips.', senseId: 'travel-n' }
  assert.equal(open({ optionId: 'calm' }).pronunciation, '')
})

test('D02 keeps English available without a suitable licensed image', () => {
  const { deck, open } = setup()
  const image = deck.images[0]
  for (const images of [[], [image, image], [{ ...image, senseId: 'weary' }], [{ ...image, path: '' }],
    [{ ...image, alt: '' }], [{ ...image, sourceId: 'missing' }], [{ ...image, reviewStatus: 'rejected' }]]) {
    deck.images = images
    const detail = open()
    assert.equal(detail.picture, null)
    assert.ok(detail.gloss && detail.simpler && detail.example)
  }
  deck.images = [image]
  deck.sources[1].license = ''
  assert.equal(open().picture, null)
})

test('D02 replaces a missing or failed required image once, with no grade or exposure', () => {
  const deck = structuredClone(content)
  const records = createLearningRecords(memoryRecords())
  const queue = []
  const replace = event => queue.push(event)
  const card = deck.cards[0]
  assert.equal(prepareQuestionImage(deck, card.id, replace), null)
  card.question.requiresImage = true
  const missing = prepareQuestionImage(deck, card.id, replace)
  assert.equal(missing.status, 'replace')
  missing.failed()
  assert.deepEqual(queue, [{ cardId: 'one', reason: 'image-unavailable' }])
  card.senseId = 'travel-n'
  const broken = prepareQuestionImage(deck, card.id, replace)
  assert.equal(broken.picture.src, '/journey.webp')
  assert.equal(broken.status, 'loading')
  broken.failed()
  broken.failed()
  broken.loaded()
  assert.equal(broken.status, 'replace')
  const available = prepareQuestionImage(deck, card.id, replace)
  available.loaded()
  available.failed()
  assert.equal(available.status, 'ready')
  assert.equal(queue.length, 2)
  card.kind = 'listenSpell'
  assert.equal(prepareQuestionImage(deck, card.id, replace).picture, null)
  assert.equal(queue.length, 3)
  assert.deepEqual(records.stats(), { exposures: 0, submitted: 0, correct: 0, skipped: 0 })
})
