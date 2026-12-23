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

test('D02 checks mandatory picture text for every masked prompt before exposure', () => {
  const { content: identity } = require('./fixtures/identity')
  for (const kind of ['cloze', 'listenChoice', 'spell', 'listenSpell']) {
    for (const field of ['alt', 'credit']) {
      for (const form of ['color', 'colour', 'COLORED']) {
        const deck = structuredClone(identity)
        const card = deck.cards[kind === 'spell' || kind === 'listenSpell' ? 1 : 0]
        card.kind = kind
        card.question.requiresImage = true
        deck.images[0].path = '/swatches.webp'
        const requests = []
        const replace = event => requests.push(event)
        if (kind !== 'listenSpell') {
          const safe = prepareQuestionImage(deck, card.id, replace)
          safe.loaded()
          assert.equal(safe.status, 'ready')
        }
        if (field === 'alt') deck.images[0].alt = 'Red and blue are examples of a ' + form + '.'
        else deck.sources[0].attribution = form + ' Studio'
        const gate = prepareQuestionImage(deck, card.id, replace)
        gate.loaded()
        gate.failed()
        assert.equal(gate.status, 'replace', [kind, field, form].join(' '))
        assert.equal(gate.picture, null)
        assert.deepEqual(requests, [{ cardId: card.id, reason: 'image-unavailable' }])
      }
    }
  }
})

test('D02 chooses a safe example with the tapped form and its own pronunciation regardless of order', () => {
  const { deck, open } = setup()
  const expected = open()
  deck.forms.push({ id: 'trips', wordId: 'travel', text: 'journeys', locale: 'en' })
  const plural = {
    id: 'lifetime', contextId: 'rail', text: 'Two train journeys can feel very different.', sourceId: 'original',
    target: { formId: 'trips', start: 10, end: 18 }, wordAudioId: 'trips-audio', lookups: []
  }
  deck.audio.push({ ...deck.audio[0], id: 'trips-audio', exampleId: 'lifetime', formId: 'trips', ipa: '/ˈdʒɝːniz/' })
  const silent = { ...deck.examples[1], id: 'silent', wordAudioId: null, text: 'Our train journey took a day.' }
  deck.examples.unshift(plural, silent)
  assert.deepEqual(open(), expected)
  deck.examples.reverse()
  assert.deepEqual(open(), expected)
  deck.cards[0].question.options[0] = { id: 'calm', label: 'journeys', gloss: 'Trips.', senseId: 'travel-n' }
  const option = open({ optionId: 'calm' })
  assert.equal(option.example.word, 'journeys')
  assert.equal(option.pronunciation, 'US /ˈdʒɝːniz/')
})

test('D02 excludes rejected examples and their resources and prefers approved examples', () => {
  const { deck, open } = setup()
  const example = deck.examples[1]
  const reviewed = { ...example, id: 'reviewed', reviewStatus: 'approved', wordAudioId: 'reviewed-clip',
    text: 'Our train journey lasted an hour.' }
  deck.examples.push(reviewed)
  deck.audio.push({ ...deck.audio[0], id: reviewed.wordAudioId, exampleId: reviewed.id })
  assert.equal(open().example.after, ' lasted an hour.')
  reviewed.reviewStatus = 'rejected'
  assert.equal(open().example.after, ' through the Alps took six hours.')
  for (const item of [example, deck.sources[0], deck.contexts[1], deck.forms[2]]) {
    item.reviewStatus = 'rejected'
    const detail = open()
    assert.equal(detail.example, null)
    assert.equal(detail.pronunciation, '')
    delete item.reviewStatus
  }
  deck.sources[1].reviewStatus = 'rejected'
  assert.equal(open().picture, null)
  assert.equal(open().pronunciation, '')
})

function homographSetup(sameFormId) {
  const { deck, open, stored } = setup()
  const text = 'Yesterday I read a book until I was exhausted.'
  const start = text.indexOf('exhausted')
  deck.words[1].lemma = deck.forms[2].text = 'read'
  deck.senses[1].simplerDefinition = 'To understand written words.'
  const gloss = 'To look at written words and understand them.'
  deck.examples[0] = {
    ...deck.examples[0], text, target: { formId: 'past', start, end: start + 9 },
    lookups: [{ start: 12, end: 16, senseId: 'travel-n', gloss }]
  }
  if (!sameFormId) deck.forms.push({ ...deck.forms[2], id: 'read-past' })
  for (const [id, sentence, ipa] of [
    ['present', 'I read every day.', '/riːd/'], ['past', 'I read a book last week.', '/red/']
  ]) {
    const formId = sameFormId || id === 'present' ? 'trip' : 'read-past'
    deck.examples.push({
      id, text: sentence, sourceId: 'original', contextId: 'rail', reviewStatus: 'approved',
      target: { start: 2, end: 6, formId }, wordAudioId: id, lookups: []
    })
    deck.audio.push({ id, exampleId: id, kind: 'word', sourceId: 'original', formId, ipa, accent: 'us' })
  }
  deck.cards[0].question.options[0] = { id: 'calm', label: 'read', gloss, senseId: 'travel-n' }
  return { deck, open, stored }
}

test('D02 hides unbound homograph readings even if a conflicting example cannot be shown', () => {
  for (const sameFormId of [true, false]) {
    const { deck, open, stored } = homographSetup(sameFormId)
    for (const order of [0, 1]) {
      assert.equal(open().pronunciation, '', String(order))
      assert.equal(open({ optionId: 'calm' }).pronunciation, '')
      assert.equal(open().gloss, 'To look at written words and understand them.')
      assert.equal(open().example.word, 'read')
      deck.examples.reverse()
    }
    assert.equal(stored().queries.length, 1) // Same sense on the same card.
    deck.examples.find(item => item.id === 'past').text += ' I was exhausted.'
    assert.equal(open().pronunciation, '')
    assert.equal(open().example.after, ' every day.')
  }
})

test('D02 checks sentence readings before choosing among different word accents for read', () => {
  for (const pastAccent of ['us', 'uk']) {
    const { deck, open } = homographSetup(true)
    for (const id of ['present', 'past']) {
      const example = deck.examples.find(item => item.id === id)
      const word = deck.audio.find(item => item.id === id)
      Object.assign(word, { form: 'read', sentence: example.text })
      example.sentenceAudioId = id + '-sentence'
      deck.audio.push({
        ...word, id: example.sentenceAudioId, kind: 'sentence', accent: id === 'past' ? pastAccent : 'us'
      })
      if (id === 'past') word.accent = 'uk'
    }
    for (const order of ['forward', 'reversed']) {
      assert.equal(open().pronunciation, '', pastAccent + ' ' + order)
      assert.equal(open({ optionId: 'calm' }).pronunciation, '')
      deck.examples.reverse()
    }
  }
})

test('D02 uses only bound sentence metadata for conflicts, never for display', () => {
  const { deck, open } = setup()
  const example = deck.examples[1]
  const word = deck.audio[0]
  example.sentenceAudioId = 'clip'
  const sentence = {
    ...word, id: 'clip', form: 'journey', sentence: example.text, kind: 'sentence', ipa: '/other/'
  }
  deck.audio.push(sentence)
  assert.equal(open().pronunciation, '')
  for (const change of [
    { kind: 'word' }, { exampleId: 'night' }, { formId: 'past' }, { form: 'journeys' },
    { sentence: 'Another journey.' }, { reviewStatus: 'pending' }, { sourceId: 'missing' }
  ]) {
    deck.audio[1] = { ...sentence, ...change }
    assert.equal(open().pronunciation, 'US /ˈdʒɝːni/')
  }
  deck.audio[1] = { ...sentence, accent: 'uk', ipa: '/ˈdʒɜːni/' }
  assert.equal(open().pronunciation, 'US /ˈdʒɝːni/')
  deck.examples.push({ ...example, id: 'last', text: 'Our train journey lasted a day.',
    wordAudioId: 'other-clip', sentenceAudioId: null })
  deck.audio.push({ ...word, exampleId: 'last', id: 'other-clip', accent: 'uk', ipa: '/ˈdʒɜːni/' })
  assert.equal(open().pronunciation, 'US /ˈdʒɝːni/')
  deck.audio = [deck.audio[1]]
  assert.equal(open().pronunciation, '')
})

test('D02 prefers matching US word audio to UK audio and ignores malformed metadata', () => {
  const { deck, open } = setup()
  const clip = deck.audio[0]
  deck.examples.unshift({ ...deck.examples[1], id: 'other', wordAudioId: 'other-clip' })
  deck.audio.push({ ...clip, exampleId: 'other', id: 'other-clip', accent: 'uk', ipa: '/ˈdʒɜːni/' })
  assert.equal(open().pronunciation, 'US /ˈdʒɝːni/')
  deck.examples.reverse()
  assert.equal(open().pronunciation, 'US /ˈdʒɝːni/')
  deck.audio.pop()
  for (const ipa of ['/  /', ['/a/'], null]) {
    clip.ipa = ipa
    assert.equal(open().pronunciation, '')
  }
  clip.ipa = '/ˈdʒɝːni/'
  deck.sources[1].license = ''
  assert.equal(open().pronunciation, '')
})

test('D02 suppresses unreviewed lookup targets without creating a C05 revisit', () => {
  for (const status of ['rejected', 'pending']) {
    for (const group of ['words', 'senses']) {
      const { deck, open, stored } = setup()
      deck[group][1].reviewStatus = status
      const detail = open()
      assert.equal(detail.gloss, 'A trip from one place to another.')
      assert.equal(detail.simpler, '')
      assert.equal(detail.example, null)
      assert.equal(detail.pronunciation, '')
      assert.equal(detail.picture, null)
      assert.deepEqual(stored().queries, [])
      deck.cards[0].senseId = 'travel-n'
      deck.cards[0].question.requiresImage = true
      const requests = []
      const gate = prepareQuestionImage(deck, 'one', event => requests.push(event))
      assert.equal(gate.status, 'replace')
      assert.equal(requests.length, 1)
    }
    const { deck, open, stored } = setup()
    deck.examples[0].lookups[0].reviewStatus = status
    deck.cards[0].question.options[0].reviewStatus = status
    assert.equal(open(), null)
    assert.equal(open({ optionId: 'calm' }), null)
    assert.deepEqual(stored().queries, [])
    assert.ok(open({ tokenIndex: 2 }).gloss)
    assert.equal(stored().queries.length, 1)
  }
})

test('D02 invalid image metadata preserves English or replaces a mandatory prompt only once', () => {
  for (const [field, values] of [['path', [42, { uri: 'x' }, null, '  ']], ['license', [42, {}, null]]]) {
    for (const value of values) {
      const { deck, open } = setup()
      const owner = field === 'path' ? deck.images[0] : deck.sources[1]
      owner[field] = value
      const detail = open()
      assert.equal(detail.picture, null)
      assert.ok(detail.example && detail.gloss)
      deck.cards[0].senseId = 'travel-n'
      deck.cards[0].question.requiresImage = true
      const requests = []
      const gate = prepareQuestionImage(deck, 'one', event => requests.push(event))
      gate.loaded()
      gate.failed()
      assert.equal(gate.status, 'replace')
      assert.deepEqual(requests, [{ cardId: 'one', reason: 'image-unavailable' }])
    }
  }
})

test('D02 honors only boolean image flags and never exposes listening spelling images', () => {
  const deck = structuredClone(content)
  const card = deck.cards[0]
  card.senseId = 'travel-n'
  const requests = []
  const gate = () => prepareQuestionImage(deck, card.id, event => requests.push(event))
  card.question.requiresImage = false
  assert.equal(gate(), null)
  for (const invalid of ['false', 1, null]) {
    card.question.requiresImage = invalid
    assert.equal(gate().status, 'replace')
  }
  card.question.requiresImage = true
  card.kind = 'listenSpell'
  assert.equal(gate().status, 'replace')
  assert.equal(requests.length, 4)
})
