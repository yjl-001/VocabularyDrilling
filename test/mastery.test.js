const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { buildMastery } = require('../lib/mastery')
const { content } = require('./fixtures/identity')

const DAY = 86400000
const dimensions = {
  definition: 'meaning', synonym: 'meaning', cloze: 'usage',
  listenSpell: 'soundForm', listenChoice: 'practice', spell: 'practice'
}

// Use real persisted instances, with a synthetic context and clock per exercise.
function setup() {
  const data = new Map()
  let time = 0
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
  const open = () => createLearningRecords(storage, () => time)
  const records = open()
  function answer(kind, contextId, at, {
    correct = true, action, senseId = 's2', dimension = dimensions[kind],
    exampleIds = [contextId + '-example'], plays = [exampleIds[0]], exposedAt = at
  } = {}) {
    time = exposedAt
    const spelling = kind === 'listenSpell' || kind === 'spell'
    const card = { ...content.cards[spelling ? 1 : 0], kind, dimension, senseId, contextId, exampleIds }
    const deck = {
      ...content, cards: [card], contexts: [{ id: contextId, senseId }],
      examples: exampleIds.map(id => ({ id, contextId, target: { formId: 'f2' } }))
    }
    const id = String(data.size)
    const candidates = ['or', 'ar', 'col', 'our'].map(text => ({ id: text, text }))
    if (data.size % 2) candidates.reverse()
    records.expose(id, deck, card.id, spelling ? candidates : [])
    if (action === 'skip') return records.skip(id)
    if (action) records[action](id)
    if (kind === 'listenSpell' || kind === 'listenChoice') {
      plays.forEach((exampleId, i) => records.audio(id, {
        playbackId: String(i), kind: 'sentence', exampleId: exampleId || exampleIds[0], played: !!exampleId
      }))
    }
    time = at
    return records.submit(id, spelling
      ? { correct, blockIds: ['col', correct ? 'or' : 'ar'] }
      : { correct, optionId: correct ? 'o1' : 'o2' })
  }
  const history = () => open().history()
  const state = () => buildMastery(history()).senses.find(s => s.senseId === 's2')
  return { answer, open, history, state }
}

test('initial guesses, reused contexts, hints, answers and mistakes cannot prove meaning', () => {
  const { answer, state } = setup()
  answer('definition', 'first', 0)
  answer('synonym', 'first', 1)
  answer('definition', 'second', 2, { action: 'hint' })
  answer('definition', 'third', 3, { action: 'reveal' })
  answer('definition', 'fourth', 4, { action: 'skip' })
  answer('synonym', 'fourth', 5)
  answer('synonym', 'fifth', 6, { correct: false })
  assert.equal(state().meaning, null)
  const valid = answer('synonym', 'sixth', 7)
  assert.deepEqual(state().meaning, { instanceId: valid.instanceId, contextId: 'sixth', submittedAt: 7 })
  assert.equal(state().usage, null)
  assert.deepEqual(state().soundForm, [])
})

test('23h59, the same sentence and replay do not qualify, a new sentence at 24h does', () => {
  const { answer, state } = setup()
  answer('definition', 'intro', 0)
  answer('synonym', 'meaning', 1)
  answer('cloze', 'usage', 2)
  const first = answer('listenSpell', 'usage', 3, { plays: [null, 'usage-example', 'usage-example'] })
  answer('listenSpell', 'new', 3 + DAY - 60000)
  answer('listenSpell', 'usage', 3 + DAY)
  assert.equal(state().soundForm.length, 1)
  assert.equal(state().masteredAt, null)
  const second = answer('listenSpell', 'new', 3 + DAY)
  assert.notDeepEqual(first.candidates, second.candidates)
  assert.deepEqual(state().soundForm.map(item => item.instanceId), [first.instanceId, second.instanceId])
  assert.equal(state().masteredAt, 3 + DAY)
})

test('usage first, then listening and finally a new meaning context can complete mastery', () => {
  const { answer, state, history } = setup()
  answer('cloze', 'usage', 0)
  answer('definition', 'usage', 1)
  answer('listenSpell', 'a', 2)
  answer('listenSpell', 'b', 2 + DAY)
  answer('definition', 'other-intro', DAY + 3, { senseId: 's3' })
  answer('definition', 'other', DAY + 4, { senseId: 's3' })
  answer('zhDefinition', 'legacy', DAY + 5, { dimension: 'practice' })
  assert.equal(state().meaning, null)
  assert.equal(state().masteredAt, null)
  assert.equal(buildMastery(history()).senses.find(s => s.senseId === 's3').meaning.contextId, 'other')
  answer('definition', 'new', DAY + 6)
  assert.deepEqual(buildMastery(history()).masteredSenseIds, ['s2'])
})

for (const lastKind of ['cloze', 'definition']) {
  test('a context collision can be resolved by a later ' + lastKind, () => {
    const { answer, state } = setup()
    answer('listenSpell', 'a', 0)
    answer('listenSpell', 'b', DAY)
    answer('definition', 'shared', DAY + 1)
    answer('cloze', 'shared', DAY + 2)
    assert.equal(state().usage, null)
    assert.equal(state().masteredAt, null)
    answer(lastKind, 'different', DAY + 3)
    assert.equal(state().meaning.contextId, lastKind === 'cloze' ? 'shared' : 'different')
    assert.equal(state().usage.contextId, lastKind === 'cloze' ? 'different' : 'shared')
    assert.equal(state().masteredAt, DAY + 3)
  })
}

test('a second valid meaning context remains available to match a later cloze', () => {
  const { answer, state } = setup()
  answer('definition', 'intro', 0, { action: 'skip' })
  answer('definition', 'a', 1)
  answer('definition', 'b', 2)
  answer('cloze', 'a', 3)
  assert.equal(state().meaning.contextId, 'b')
  assert.equal(state().usage.contextId, 'a')
})

test('practice, mismatched dimensions, skipped and assisted listening neither add nor reset evidence', () => {
  const { answer, state } = setup()
  answer('listenSpell', 'a', 0)
  const before = state()
  for (const correct of [true, false]) {
    answer('spell', 'b', DAY, { correct })
    answer('listenChoice', 'b', DAY, { correct })
    answer('listenChoice', 'b', DAY, { correct, dimension: 'soundForm' })
    answer('listenSpell', 'b', DAY, { correct, dimension: 'practice' })
    answer('cloze', 'b', DAY, { correct, dimension: 'meaning' })
    for (const action of ['hint', 'reveal', 'skip']) answer('listenSpell', 'b', DAY, { correct, action })
  }
  assert.deepEqual(state(), before)
})

test('only confirmed sentence playback tied to the original example and submission counts', () => {
  const { answer, state, open } = setup()
  const exampleIds = ['one', 'two']
  const first = answer('listenSpell', 'x', 0, { exampleIds, plays: ['two'] })
  answer('listenSpell', 'x', DAY, { exampleIds, plays: ['two', 'one'] })
  open().audio(first.instanceId, { kind: 'sentence', played: true, playbackId: 'feedback', exampleId: 'one' })
  assert.deepEqual(state().soundForm.map(item => item.exampleId), ['two'])
  answer('listenSpell', 'x', DAY + 1, { exampleIds, plays: ['one'] })
  assert.deepEqual(state().soundForm.map(item => item.exampleId), ['two', 'one'])
})

test('missing or inconsistent historical evidence cannot grant or revoke sound verification', () => {
  const { answer, state, history } = setup()
  answer('listenSpell', 'a', 0)
  const before = state()
  for (const correct of [true, false]) {
    const next = answer('listenSpell', 'b', DAY, { correct })
    const play = next.audio[0]
    for (const patch of [
      { audio: [] }, { audio: [{ ...play, played: false }] }, { audio: [{ ...play, kind: 'word' }] },
      { audio: [{ ...play, exampleId: 'unknown' }] }, { audio: [{ ...play, at: DAY + 1 }] },
      { attempt: { ...next.attempt, played: false } }, { attempt: { ...next.attempt, hinted: null } },
      { attempt: { ...next.attempt, submittedAt: null } }, { attempt: { ...next.attempt, blockIds: [] } }
    ]) {
      assert.deepEqual(buildMastery([history()[0], { ...next, ...patch }]).senses[0], before)
    }
  }
})

test('an unassisted listening miss resets sound only, recovery never duplicates historical mastery', () => {
  const { answer, history, state, open } = setup()
  answer('definition', 'intro', 0)
  answer('definition', 'a', 1)
  answer('cloze', 'b', 2)
  answer('listenSpell', 'a', 3)
  const complete = answer('listenSpell', 'b', DAY + 3)
  const mastered = state()
  open().submit(complete.instanceId, { correct: false, blockIds: ['ar'] })
  answer('cloze', 'c', DAY + 4, { correct: false })
  assert.deepEqual(state(), mastered)
  const miss = answer('listenSpell', 'c', DAY + 5, { correct: false })
  const lost = buildMastery(history())
  assert.deepEqual(lost.masteredSenseIds, [])
  assert.deepEqual(lost.everMasteredSenseIds, ['s2'])
  assert.deepEqual(state().meaning, mastered.meaning)
  assert.deepEqual(state().usage, mastered.usage)
  assert.equal(state().lastSoundError.instanceId, miss.instanceId)
  assert.deepEqual(state().soundForm, [])
  answer('listenSpell', 'a', DAY + 6)
  assert.equal(state().masteredAt, null)
  answer('listenSpell', 'b', 2 * DAY + 6)
  const all = history()
  const snapshot = structuredClone(all)
  const restored = buildMastery(all)
  assert.deepEqual(restored.masteredSenseIds, ['s2'])
  assert.deepEqual(restored.everMasteredSenseIds, ['s2'])
  assert.equal(state().masteredAt, 2 * DAY + 6)
  assert.equal(state().firstMasteredAt, DAY + 3)
  assert.deepEqual(buildMastery([...all, miss, ...all].reverse()), restored)
  assert.deepEqual(all, snapshot)
})

test('verification follows submission times even when exposures were out of order', () => {
  const { answer, state } = setup()
  answer('listenSpell', 'later', DAY + 1, { exposedAt: 0 })
  answer('listenSpell', 'earlier', 1)
  assert.deepEqual(state().soundForm.map(item => item.contextId), ['earlier', 'later'])
})
