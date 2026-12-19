const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { LEGACY_VERSION } = require('../lib/legacySample')
const { buildProgressStages } = require('../lib/progressStages')
const { buildWordPool } = require('../lib/wordPool')
const { content } = require('./fixtures/identity')

const DAY = 86400000
const DIMENSIONS = {
  definition: 'meaning', synonym: 'meaning', cloze: 'usage',
  spell: 'practice', listenSpell: 'soundForm', listenChoice: 'practice'
}
const ALL = ['meaning', 'usage', 'soundForm']
const BASIC = {
  contentVersion: 'basic',
  contexts: ['a', 'b', 'c', 'd'].map(id => ({ id, senseId: 's2' })),
  spellingPolicies: [{ wordId: 'w2', senseId: 's2', mode: 'exempt', reviewIds: ['test-only'] }]
}

// Go through A01 and A02 with synthetic clocks, releases and grading results.
// Reopen storage on every read, including projections between two reviews.
function session(options = {}) {
  const data = new Map()
  let time = -1
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
  const open = at => createLearningRecords(storage, () => at ?? time)
  const records = open()
  function answer(kind, contextId, {
    senseId = 's2', at = time + 1, version = 'strict', correct = true, action,
    dimension = DIMENSIONS[kind]
  } = {}) {
    time = at
    const spelling = kind === 'spell' || kind === 'listenSpell'
    const example = { id: 'ex-' + contextId, contextId, target: { formId: senseId === 's1' ? 'f1' : 'f2' } }
    const card = {
      ...content.cards[spelling ? 1 : 0], id: kind + '-' + contextId,
      kind, contextId, senseId, dimension, exampleIds: [example.id]
    }
    const deck = {
      ...content, contentVersion: version, contexts: [{ id: contextId, senseId }],
      examples: [example], cards: [card]
    }
    const id = String(data.size)
    const blocks = ['ar', 'col', 'our', 'or'].map(text => ({ id: text, text }))
    records.expose(id, deck, card.id, spelling ? blocks : [])
    if (action === 'skip') return records.skip(id)
    if (action === 'hint' || action === 'reveal') records[action](id)
    if (action === 'word' || action === 'wordFailed') {
      records.audio(id, { playbackId: 'w', kind: 'word', exampleId: example.id, played: action === 'word' })
    }
    if (kind === 'listenChoice' || kind === 'listenSpell') {
      records.audio(id, { playbackId: 'p', kind: 'sentence', exampleId: example.id, played: action !== 'fail' })
      if (action === 'fail') return records.getInstance(id)
    }
    return records.submit(id, spelling
      ? { correct, blockIds: ['col', correct ? 'or' : 'ar'] }
      : { correct, optionId: correct ? 'o1' : 'o2' })
  }
  const project = () => buildProgressStages(open().history(), { senses: content.senses, ...options })
  const state = (id = 's2') => project().senses.find(row => row.senseId === id)
  return { data, open, answer, project, state }
}

test('each confirmed band uses the highest eligible stage and its floor', () => {
  const { answer, state } = session()
  function check(stage, low, high, missing) {
    const row = state()
    assert.equal(row.stage, stage)
    assert.equal(row.score, low)
    assert.deepEqual(row.scoreRange, [low, high])
    assert.deepEqual(row.missing, missing)
  }
  check('unseen', 0, 0, ALL)
  answer('definition', 'a')
  check('seen', 10, 24, ALL)
  answer('cloze', 'b')
  check('learning', 25, 44, ['meaning', 'soundForm'])
  const practice = answer('spell', 'b')
  check('canSpell', 45, 64, ['meaning', 'soundForm'])
  assert.equal(state().spellingPractice.instanceId, practice.instanceId)
  assert.deepEqual(state().progress.soundForm, { completed: 0, required: 2 })
  answer('synonym', 'c')
  answer('listenSpell', 'd', { at: DAY })
  answer('listenSpell', 'b', { at: 2 * DAY - 60000 })
  answer('listenSpell', 'd', { at: 2 * DAY })
  check('pendingReview', 65, 79, ['soundForm'])
  assert.deepEqual(state().progress.soundForm, { completed: 1, required: 2 })
  answer('listenSpell', 'b', { at: 2 * DAY })
  check('mastered', 80, 89, [])
})

test('only correct unassisted formal spell practice with distinct blocks qualifies', () => {
  const { answer, state } = session()
  for (const action of ['hint', 'reveal', 'skip']) answer('spell', 'a', { action })
  answer('spell', 'b', { correct: false })
  answer('spell', 'b', { dimension: 'soundForm' })
  answer('listenChoice', 'b')
  assert.equal(state().stage, 'seen')
  const valid = answer('spell', 'b')
  for (const patch of [
    { blockIds: ['col'] }, { blockIds: ['col', 'col'] }, { blockIds: ['col', 'unknown'] },
    { hinted: null }, { submittedAt: 0 }, { played: true }
  ]) {
    const record = { ...valid, attempt: { ...valid.attempt, ...patch } }
    assert.equal(buildProgressStages([record]).senses[0].stage, 'seen')
  }
  assert.equal(state().stage, 'canSpell')
  assert.deepEqual(state().missing, ALL)
})

test('A02 freezes word assistance on spell at submission, including same-millisecond playback', () => {
  const { answer, state } = session()
  const assisted = answer('spell', 'a', { action: 'word', at: 10 })
  assert.equal(assisted.audio[0].at, assisted.attempt.submittedAt)
  assert.equal(state().stage, 'seen')
  assert.equal(assisted.attempt.wordPlayed, true)
  const failed = answer('spell', 'b', { action: 'wordFailed' })
  assert.equal(failed.attempt.wordPlayed, false)
  assert.equal(state().stage, 'canSpell')
  for (const kind of ['definition', 'synonym', 'cloze', 'listenChoice', 'listenSpell']) {
    assert.equal('wordPlayed' in answer(kind, kind, { action: 'word' }).attempt, false)
  }
})

test('word feedback after clock rollback cannot change a silent submission or an older saved attempt', () => {
  for (const old of [false, true]) {
    const { answer, open, state, data } = session()
    const { instanceId } = answer('spell', 'a', { at: 10 })
    if (old) delete [...data.values()][0].data.attempt.wordPlayed
    const before = open().getInstance(instanceId)
    const earned = state()
    assert.equal(earned.stage, 'canSpell')
    for (const at of [10, 9]) {
      open(at).audio(instanceId, { playbackId: String(at), kind: 'word', exampleId: 'ex-a', played: true })
      assert.deepEqual(state(), earned)
      assert.deepEqual(open().getInstance(instanceId).attempt, before.attempt)
    }
  }
})

test('older spell records without the frozen flag retain their previous playback interpretation', () => {
  const { answer } = session()
  const practice = answer('spell', 'a', { at: 10 })
  const submitted = { ...practice, attempt: { ...practice.attempt, submittedAt: 12 } }
  delete submitted.attempt.wordPlayed
  const missed = { ...practice, attempt: { ...practice.attempt, correct: false } }
  const withWord = at => ({
    ...submitted, audio: [{ kind: 'word', played: true, at, exampleId: practice.question.exampleIds[0] }]
  })
  const stage = history => buildProgressStages(history).senses[0].stage
  assert.equal(stage([missed, submitted]), 'seen')
  assert.equal(stage([submitted, missed]), 'canSpell')
  assert.equal(stage([withWord(11)]), 'seen')
  assert.equal(stage([withWord(12)]), 'canSpell')
  assert.equal(stage([withWord(13)]), 'canSpell')
})

test('A04 undated viewed and answered cards count as seen without giving English evidence', () => {
  const { data, open, state } = session()
  data.set('brush_words_progress_v1', {
    version: LEGACY_VERSION, viewed: { 'subtle-1': true }, answers: { 'durable-1': 1 }
  })
  assert.equal(open().migrateLegacySample(), 'migrated')
  for (const id of ['s1', 's4']) {
    assert.equal(state(id).stage, 'seen')
    assert.deepEqual(state(id).missing, ALL)
  }
  assert.equal(state().stage, 'unseen')
})

test('12 · the same context cannot fill usage after meaning, even with sound 2/2', () => {
  const { answer, state, open, project } = session()
  answer('definition', 'a', { action: 'skip' })
  answer('definition', 'b')
  answer('cloze', 'b')
  answer('listenSpell', 'b', { at: DAY })
  answer('listenSpell', 'a', { at: 2 * DAY })
  assert.deepEqual(state().progress, {
    meaning: { completed: 1, required: 1 }, usage: { completed: 0, required: 1 },
    soundForm: { completed: 2, required: 2 }
  })
  assert.deepEqual(state().missing, ['usage'])
  assert.equal(state().score, 65)
  assert.deepEqual(project().masteredSenseIds, [])
  answer('cloze', 'c')
  const saved = open().history()
  assert.equal(state().stage, 'mastered')
  assert.deepEqual(project().masteredSenseIds, ['s2'])
  assert.deepEqual(buildProgressStages([...saved, ...saved].reverse(), { senses: content.senses }), project())
  assert.deepEqual(open().history(), saved)
})

test('13 · another meaning of the word cannot fill a missing English definition', () => {
  const { answer, state } = session()
  answer('cloze', 'a')
  answer('listenSpell', 'b', { at: DAY })
  answer('listenSpell', 'c', { at: 2 * DAY })
  answer('definition', 'one', { senseId: 's3' })
  answer('definition', 'two', { senseId: 's3' })
  assert.equal(state('s3').stage, 'learning')
  assert.equal(state().stage, 'pendingReview')
  assert.deepEqual(state().missing, ['meaning'])
  answer('definition', 'd')
  assert.equal(state().stage, 'mastered')
})

for (const count of [2, 4]) {
  test('13 · replay uses the original catalog and retry gap for ' + count + ' contexts', () => {
    const release = { ...BASIC, contexts: BASIC.contexts.slice(0, count), contentVersion: 'strict', spellingPolicies: [] }
    const { answer, open } = session()
    answer('definition', 'a')
    answer('cloze', 'b')
    answer('listenSpell', count === 2 ? 'a' : 'c', { at: DAY })
    answer('listenSpell', count === 2 ? 'b' : 'd', { at: 2 * DAY })
    for (let i = 0; i < 9; i++) answer('definition', 'filler', { senseId: 's1', action: 'skip' })
    const retry = answer('definition', 'a')
    const replay = (gap, packages) => buildProgressStages(open().history(), {
      packages, minCardsByInstance: new Map([[retry.instanceId, gap]])
    }).senses.find(row => row.senseId === 's2')
    assert.deepEqual(replay(9, []).missing, ['meaning'])
    assert.deepEqual(replay(10, [release]).missing, ['meaning'])
    assert.equal(replay(9, [release]).stage, 'mastered')
  })
}

test('03 · a listening miss resets current mastery, recovery preserves the first mastery', () => {
  const { answer, state, project, open } = session()
  answer('cloze', 'a')
  answer('synonym', 'b')
  answer('listenSpell', 'c', { at: DAY })
  answer('listenSpell', 'd', { at: 2 * DAY })
  const before = state()
  for (const action of ['skip', 'reveal', 'hint', 'fail']) {
    answer('listenSpell', 'b', { action, correct: false })
  }
  assert.deepEqual(state(), before)
  const miss = answer('listenSpell', 'c', { correct: false })
  assert.equal(state().lastSoundError.instanceId, miss.instanceId)
  assert.equal(state().needsReinforcement, true)
  assert.equal(state().score, 25)
  assert.deepEqual(state().missing, ['soundForm'])
  assert.equal(state().masteredAt, null)
  assert.deepEqual(project().masteredSenseIds, [])
  assert.deepEqual(project().everMasteredSenseIds, ['s2'])
  assert.equal(buildWordPool(content, project()).combined.mastered, 0)
  answer('listenSpell', 'c', { at: 3 * DAY })
  assert.equal(state().score, 65)
  assert.equal(state().needsReinforcement, true)
  answer('listenSpell', 'd', { at: 4 * DAY })
  assert.equal(state().needsReinforcement, false)
  assert.equal(state().masteredAt, 4 * DAY)
  assert.equal(state().firstMasteredAt, 2 * DAY)
  assert.deepEqual(project().everMasteredSenseIds, ['s2'])
  assert.equal(buildWordPool(content, project()).combined.mastered, 1)
  assert.equal(open().getInstance(miss.instanceId).attempt.correct, false)
})

test('16 · exemption is sense-specific and only applies at display, even after a miss', () => {
  const { answer, state, project } = session({ packages: [BASIC] })
  answer('cloze', 'a')
  answer('definition', 'b')
  answer('listenSpell', 'c', { correct: false })
  assert.equal(state().needsReinforcement, true)
  answer('cloze', 'b', { version: 'basic', action: 'skip' })
  assert.equal(state().stage, 'mastered')
  assert.equal(state().needsReinforcement, false)
  assert.equal(state().progress.soundForm, null)
  assert.deepEqual(state().soundForm, [])
  assert.deepEqual(state().missing, [])
  answer('cloze', 'other-1', { senseId: 's3', version: 'basic' })
  answer('synonym', 'other-2', { senseId: 's3', version: 'basic' })
  assert.deepEqual(state('s3').missing, ['soundForm'])
  assert.deepEqual(project().masteredSenseIds, ['s2'])
  answer('cloze', 'c', { action: 'skip' })
  assert.equal(state().needsReinforcement, true)
  assert.deepEqual(state().missing, ['soundForm'])
  assert.deepEqual(project().masteredSenseIds, [])
  assert.deepEqual(project().everMasteredSenseIds, ['s2'])
})

test('16 · an exempt sense retains real sound evidence without counting it as required', () => {
  const { answer, state } = session({ packages: [BASIC] })
  answer('listenSpell', 'a')
  answer('listenSpell', 'b', { at: DAY })
  answer('cloze', 'a', { version: 'basic' })
  assert.equal(state().stage, 'learning')
  assert.deepEqual(state().missing, ['meaning'])
  assert.equal(state().progress.soundForm, null)
  assert.equal(state().soundForm.length, 2)
  answer('definition', 'c', { version: 'basic' })
  assert.equal(state().stage, 'mastered')
  answer('cloze', 'd')
  assert.equal(state().progress.soundForm.completed, 2)
  assert.equal(state().stage, 'mastered')
})

test('longer successful listening reviews never activate unconfirmed scores or decay', () => {
  const { answer, state } = session()
  answer('cloze', 'a')
  answer('definition', 'b')
  answer('listenSpell', 'c', { at: DAY })
  answer('listenSpell', 'd', { at: 2 * DAY })
  const baseline = state()
  for (const day of [3, 10, 24, 54, 365]) {
    answer('listenSpell', 'review-' + day, { at: (2 + day) * DAY })
    assert.deepEqual(state(), baseline)
  }
})
