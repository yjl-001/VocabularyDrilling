const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const draft = require('../content/b06')
const { sample } = require('../content/englishSample')
const { validateContent, buildCards } = require('../lib/feed')
const legacy = require('../lib/legacySample')
const { validateContentPackage } = require('../lib/contentValidation')
const { validateRevision } = require('../lib/contentRevision')
const { buildWordPool } = require('../lib/wordPool')
const { createChoice } = require('../lib/choice')
const { createLearningRecords } = require('../lib/learningRecords')
const { createSpelling } = require('../lib/spelling')
const { loadCatalog, checkedBytes } = require('../scripts/word-atlas/catalog')
const { readCandidates } = require('../scripts/book-inventory/ecdict')
const { indexSources } = require('../scripts/book-inventory/policy')

const catalog = loadCatalog()

test('B06 preserves all migration answers and keeps the live exercises independent', () => {
  assert.deepEqual(validateContent(), [])
  assert.equal(legacy.LEGACY_VERSION, 'sample-2026-10-11-v1')
  assert.equal(sample.contentVersion, 'english-choice-v1')
  assert.equal(legacy.cards.length, 24)
  assert.equal(sample.cards.length, 24)
  const old = buildCards()
  for (const card of legacy.cards) {
    const before = old.find(row => row.id === card.cardId)
    assert.equal(before.sentence, card.sentence)
    assert.equal(before.answerIndex, card.answerIndex)
    assert.deepEqual(before.options.map(row => row.label), card.options)
    assert.ok(sample.cards.some(row => row.contextId === card.contextId && row.senseId === card.senseId))
  }
  assert.notEqual(draft.contentVersion, sample.contentVersion)
  assert.ok(draft.cards.every(card => !sample.cards.some(row => row.id === card.id)))
  assert.equal(draft.sources.find(row => row.id === 'project').revision, draft.contentVersion)
  for (const id of ['b6q12', 'b6q18', 'b6q19']) {
    assert.ok(draft.cards.find(row => row.id === id).questionVersion >= 2)
  }
  validateRevision(draft, [])
})

test('B06 has only approval gaps and stays blocked by the release gate', () => {
  const { errors, warnings } = validateContentPackage(draft, { mode: 'draft' })
  assert.deepEqual(errors, [])
  assert.ok(warnings.every(row => /missing approval or reviewId|unapproved|package not approved/.test(row)))
  assert.deepEqual(validateContentPackage(draft).errors, warnings)
  assert.equal(draft.reviewStatus, 'draft')
  for (const table of ['senses', 'sources', 'books', 'memberships', 'cards', 'plans', 'examples', 'images', 'audio']) {
    for (const row of draft[table]) {
      assert.equal(row.reviewStatus, 'draft')
      assert.equal(row.reviewId, undefined)
    }
  }
  for (const card of draft.cards) assert.ok(warnings.some(row => row.includes('/cards/' + card.id + ':')))
})

test('B06 reuses the frozen senses and keeps overlapping membership apart from lookup', () => {
  const { words } = indexSources(catalog.entries)
  for (const word of draft.words) {
    const origin = words.get(word.id)
    assert.equal(origin.atlasId, word.atlasId)
    for (const sense of draft.senses.filter(item => item.wordId === word.id)) {
      const original = origin.senses.find(row => row.id === sense.id)
      assert.equal(original.role, sense.primary ? 'primary' : 'extension')
    }
  }
  const pool = buildWordPool(draft, { masteredSenseIds: ['s1', 'sb9ne6o8'] })
  assert.deepEqual(pool.combined, { total: 2, mastered: 1 })
  assert.deepEqual(pool.overlapWordIds, ['w1'])
  assert.deepEqual(pool.perBook.map(book => [book.id, book.total]), [['cet6', 1], ['ielts', 2]])
  const lookup = draft.examples.find(row => row.id === 'b6e3').lookups.find(row => row.senseId)
  assert.equal(lookup.senseId, 'sb9ne6o8')
  const one = buildWordPool(draft, { bookIds: ['cet6'], querySenseIds: [lookup.senseId] })
  assert.equal(one.combined.total, 1)
  assert.deepEqual(one.senses.map(row => row.senseId), ['s1', 'sb9ne6o8'])
})

test('each sample sense covers six exercise types with distinct meaning, usage and listening contexts', () => {
  assert.equal(draft.cards.length, 21)
  assert.equal(draft.senses.length, 3)
  for (const sense of draft.senses) {
    assert.ok(sense.simplerDefinition && sense.simplerDefinition !== sense.definition)
    const cards = draft.cards.filter(card => card.senseId === sense.id)
    assert.deepEqual(cards.map(card => card.kind).sort(),
      ['cloze', 'definition', 'listenChoice', 'listenSpell', 'listenSpell', 'spell', 'synonym'])
    assert.equal(new Set(cards.map(card => card.contextId)).size, sense.primary ? 4 : 2)
    const context = kind => cards.find(card => card.kind === kind).contextId
    assert.notEqual(context('definition'), context('synonym'))
    assert.notEqual(context('synonym'), context('cloze'))
    const listens = cards.filter(card => card.kind === 'listenSpell')
    assert.notEqual(listens[0].exampleIds[0], listens[1].exampleIds[0])
  }
})

test('all choices keep target lookups private and explain each individual distractor', () => {
  for (const { id, kind, question } of draft.cards.filter(row => row.question.options)) {
    const contrasts = new Set()
    for (const option of question.options) {
      const choice = createChoice(draft, id)
      const example = choice.prompt.examples[0]
      const target = example.tokens.findIndex(row => row.target)
      assert.equal(choice.lookupToken(example.id, target), null)
      if (kind === 'cloze' || kind === 'listenChoice') {
        assert.equal(example.tokens[target].text, '____')
        assert.equal(choice.lookupOption(question.correctOptionId), null)
      }
      if (kind === 'listenChoice') assert.equal(choice.submit(option.id), null)
      const result = choice.submit(option.id, { audioPlayed: true })
      assert.equal(result.correct, option.id === question.correctOptionId)
      if (result.correct) continue
      assert.ok(option.feedback)
      assert.equal(result.feedback.contrast, option.feedback)
      contrasts.add(option.feedback)
    }
    assert.equal(contrasts.size, 3)
  }
})

test('both spelling modes can be played using only the supplied blocks and the exact recorded example', () => {
  const data = new Map()
  const records = createLearningRecords({
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  })
  for (const { id, kind, question, exampleIds } of draft.cards.filter(row => row.question.acceptedAnswers)) {
    const { planId } = question.acceptedAnswers[0]
    const { blocks } = draft.plans.find(row => row.id === planId)
    const game = createSpelling(draft, id, { records, instanceId: id, random: () => 0.5 })
    for (const block of blocks) {
      assert.ok(game.select(game.candidates.find(row => row.text === block).id))
    }
    if (kind === 'listenSpell') {
      assert.equal(game.submit(), null)
      records.audio(id, { kind: 'sentence', playbackId: id, exampleId: exampleIds[0], played: true })
    }
    assert.equal(game.submit().correct, true)
    assert.equal(game.result.feedback.explanation, question.explanation)
  }
})

test('each Atlas sentence keeps its own recording while the word clip and reading follow the actual target', () => {
  const source = id => draft.sources.find(row => row.id === id)
  const clip = id => draft.audio.find(row => row.id === id)
  for (const example of draft.examples) {
    const host = source(example.sourceId).entryId
    const { start, end } = example.target
    const form = example.text.slice(start, end)
    const word = clip(example.wordAudioId)
    const sentence = clip(example.sentenceAudioId)
    const target = catalog.entries.get(source(word.sourceId).entryId)
    assert.equal(target.w, form)
    assert.equal(word.path, 'public/atlas/audio/us/' + target.id + '.mp3')
    assert.equal(word.ipa, target.us)
    assert.equal(catalog.entries.get(host).ex[example.sourceSlot].en, example.text)
    assert.equal(sentence.sourceId, example.sourceId)
    assert.equal(sentence.accent, example.sourceSlot === 0 ? 'uk' : 'us')
    assert.equal(sentence.ipa, target[sentence.accent])
    assert.equal(sentence.path, 'public/atlas/audio/' + ['ex', 'ex2'][example.sourceSlot] + '/' + host + '.mp3')
  }
  const assets = [...draft.audio, ...draft.images]
  assert.equal(new Set(assets.map(row => row.path)).size, 14)
  for (const { path: file, sha256, sourceId } of assets) {
    const row = source(sourceId)
    assert.equal(row.revision, catalog.source.revision)
    assert.equal(row.license, catalog.source.license)
    assert.equal(row.attribution, catalog.source.attribution)
    assert.equal(sha256, catalog.media.get(file))
    if (process.env.B06_ATLAS_ROOT) checkedBytes(path.join(process.env.B06_ATLAS_ROOT, file), sha256)
  }
})

if (process.env.B04_ECDICT) {
  test('B06 candidate references match the checksum-verified original ECDICT records', () => {
    const selected = readCandidates(process.env.B04_ECDICT)
      .filter(row => draft.words.some(word => word.lemma === row.text))
    assert.deepEqual(draft.memberships.map(row => [row.bookId, row.record, draft.words.find(w => w.id === row.wordId).lemma]),
      selected.map(row => [row.bookId, row.record, row.text]))
  })
}

test('the jacket synonym teaches weight even without a scene hint, and listening reinforces the same sense', () => {
  const choice = createChoice(draft, 'b6q18')
  assert.equal(choice.prompt.hint, '')
  const result = choice.submit('C')
  assert.equal(result.correct, true)
  assert.equal(result.feedback.selected.label, 'lightweight')
  const listening = createChoice(draft, 'b6q19').submit('A', { audioPlayed: true })
  assert.equal(listening.correct, true)
  for (const { feedback } of [result, listening]) {
    assert.match(feedback.selected.gloss, /weigh/i)
    assert.match(feedback.explanation, /weigh/i)
    assert.doesNotMatch(feedback.explanation, /\b(thin|thick)\b/i)
  }
  assert.match(draft.contexts.find(row => row.id === 'b6c10').scene, /weigh/i)
})

test('the camera cloze avoids ambiguous noise and the classroom feedback includes indirect daylight', () => {
  const camera = createChoice(draft, 'b6q12')
  assert.ok(camera.prompt.options.every(row => row.label !== 'noise'))
  assert.ok(camera.submit('C').correct)
  const classroom = draft.cards.find(row => row.id === 'b6q14')
  assert.match(classroom.question.explanation, /daylight/i)
})
