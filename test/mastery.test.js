const test = require('node:test')
const assert = require('node:assert/strict')
const { createLearningRecords } = require('../lib/learningRecords')
const { buildMastery } = require('../lib/mastery')
const { content, legacyMappings } = require('./fixtures/identity')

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
    correct = true, action, senseId = 's2', dimension = dimensions[kind], contentVersion = content.contentVersion,
    exampleIds = [contextId + '-example'], plays = [exampleIds[0]], exposedAt = at
  } = {}) {
    time = exposedAt
    const spelling = kind === 'listenSpell' || kind === 'spell'
    const card = { ...content.cards[spelling ? 1 : 0], kind, dimension, senseId, contextId, exampleIds }
    const deck = {
      ...content, contentVersion, cards: [card], contexts: [{ id: contextId, senseId }],
      examples: exampleIds.map(id => ({ id, contextId, target: { formId: senseId === 's1' ? 'f1' : 'f2' } }))
    }
    const id = String(data.size)
    const candidates = ['or', 'ar', 'col', 'our'].map(text => ({ id: text, text }))
    if (data.size % 2) candidates.reverse()
    records.expose(id, deck, card.id, spelling ? candidates : [])
    if (action === 'defer') return records.getInstance(id)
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

// The catalog comes from the release, independently of the recorded exposures.
function release(ids, contentVersion = content.contentVersion) {
  return { contentVersion, contexts: ids.map(id => ({ id, senseId: 's2' })) }
}

function intervening(answer, count, start = 2, senseId = 's1') {
  for (let i = 0; i < count; i++) {
    answer('definition', 'filler', start + i, { senseId, action: 'skip' })
  }
}

function replay(history, packages, minCardsByInstance) {
  return buildMastery(history, { packages, minCardsByInstance }).senses.find(s => s.senseId === 's2')
}

test('two exhausted contexts allow a spaced retry after a skip, with a separate usage context', () => {
  const { answer, history } = setup()
  const packages = [release(['a', 'b'])]
  answer('definition', 'a', 0, { action: 'skip' })
  answer('cloze', 'b', 1)
  intervening(answer, 8)
  const retry = answer('synonym', 'a', 10)
  const saved = history()
  const result = replay(saved, packages)
  assert.equal(result.meaning.instanceId, retry.instanceId)
  assert.equal(result.usage.contextId, 'b')
  assert.deepEqual(replay([...saved, ...saved].reverse(), packages), result)
  assert.equal(replay(saved, packages, new Map([[retry.instanceId, 9]])).meaning, null)
  assert.equal(replay(saved, []).meaning, null)
  assert.equal(replay(saved, [release(['a', 'b'], 'another-release')]).meaning, null)
  assert.equal(replay(saved, [...packages, release(['a', 'b', 'c'])]).meaning, null)
  assert.equal(replay(saved, [release(['b', 'c'])]).meaning, null)
})

test('four contexts, two successful sound checks and usage can be completed by a spaced meaning retry', () => {
  const { answer, history } = setup()
  const packages = [release(['intro', 'usage', 'audio', 'last'])]
  answer('definition', 'intro', 0)
  answer('cloze', 'usage', 1)
  answer('listenSpell', 'audio', 2)
  answer('listenSpell', 'last', DAY + 2)
  intervening(answer, 10, DAY + 3)
  const retry = answer('definition', 'intro', DAY + 13)
  const gap = new Map([[retry.instanceId, 10]])
  const result = replay(history(), packages, gap)
  assert.equal(result.masteredAt, DAY + 13)
  assert.equal(result.firstMasteredAt, DAY + 13)
  assert.equal(result.soundForm.length, 2)
  // An added context in a later package does not revoke this historical answer.
  const newer = release(['intro', 'usage', 'audio', 'last', 'more'], 'v2')
  assert.deepEqual(replay(history(), [...packages, newer], gap), result)
  const changed = history()
  changed.at(-1).question.contentVersion = 'v2'
  assert.equal(replay(changed, [...packages, newer], gap).meaning, null)
})

test('after a miss, five other cards must follow submission, not merely exposure', () => {
  const { answer, history } = setup()
  const packages = [release(['a', 'b'])]
  answer('definition', 'a', 0)
  answer('definition', 'b', 5, { correct: false, exposedAt: 1 })
  intervening(answer, 3)
  intervening(answer, 5, 6)
  const retry = answer('definition', 'a', 11)
  const saved = history()
  assert.equal(replay(saved, packages).meaning.instanceId, retry.instanceId)
  assert.equal(replay(saved, packages, new Map([[retry.instanceId, 6]])).meaning, null)
  const early = saved.filter(record => record.exposedAt !== 10)
  assert.equal(replay([...early, ...early], packages, new Map([[retry.instanceId, 1]])).meaning, null)
})

test('a different sense cannot exhaust this catalog or pad a same-word interval', () => {
  const { answer, history } = setup()
  answer('definition', 'a', 0)
  answer('synonym', 'b', 1, { action: 'skip' })
  intervening(answer, 7)
  answer('cloze', 'c', 9, { senseId: 's3' })
  const retry = answer('definition', 'a', 11)
  assert.equal(replay(history(), [release(['a', 'b'])], new Map([[retry.instanceId, 1]])).meaning, null)
  intervening(answer, 1, 10)
  assert.equal(replay(history(), [release(['a', 'b', 'c'])]).meaning, null)
  assert.equal(replay(history(), [release(['a', 'b'])]).meaning.instanceId, retry.instanceId)
})

test('retries require a different context and different examples, without extra assistance', () => {
  for (const [context, options] of [
    ['b', { exampleIds: ['another-sentence'] }], ['a', { exampleIds: ['other', 'b-example'] }],
    ['a', { action: 'hint' }], ['a', { action: 'reveal' }], ['a', { action: 'skip' }], ['a', { correct: false }]
  ]) {
    const { answer, history } = setup()
    answer('definition', 'a', 0)
    answer('cloze', 'b', 1)
    intervening(answer, 8)
    answer('synonym', context, 10, options)
    assert.equal(replay(history(), [release(['a', 'b'])]).meaning, null)
  }
})

test('after missing all four contexts, four intervening cards are too few but five allow a retry', () => {
  const ids = ['a', 'b', 'c', 'd']
  const packages = [release(ids)]
  for (const count of [4, 5]) {
    const { answer, history } = setup()
    ids.forEach((id, i) => answer('definition', id, i, { correct: false }))
    intervening(answer, count, 4)
    const retry = answer('definition', 'a', 4 + count)
    const result = replay(history(), packages)
    assert.equal(result.meaning?.instanceId, count === 5 ? retry.instanceId : undefined)
    assert.equal(result.usage, null)
    assert.equal(result.masteredAt, null)
  }
})

test('a late miss on a previous card cannot retroactively invalidate a spaced retry', () => {
  const { answer, history, open } = setup()
  const packages = [release(['a', 'b'])]
  answer('definition', 'a', 0, { correct: false })
  const pending = answer('definition', 'b', 1, { action: 'defer' })
  intervening(answer, 8)
  const retry = answer('definition', 'a', 10)
  const before = replay(history(), packages)
  assert.equal(before.meaning.instanceId, retry.instanceId)
  intervening(answer, 1, 11)
  open().submit(pending.instanceId, { correct: false, optionId: 'o2' })
  assert.deepEqual(replay(history(), packages), before)
})

// Shape of a migrated A04 presentation, using the stable A01 sample mappings.
function legacyExposure(index, exposedAt) {
  const { contentVersion, cardId, legacyKind, senseId, exampleId } = legacyMappings[index]
  const { contextId } = content.examples.find(example => example.id === exampleId)
  return {
    instanceId: 'legacy:' + contentVersion + ':' + index,
    question: {
      contentVersion, cardId, questionVersion: null, kind: legacyKind, dimension: 'practice',
      wordId: 'w1', senseId, contextId, exampleIds: [exampleId]
    },
    exposedAt, skippedAt: null, legacy: { skipped: null }, attempt: null
  }
}

test('a skipped legacy sentence cannot be reused as new or bypass the normal retry gap', () => {
  const old = legacyExposure(0, 0)
  old.skippedAt = 1
  old.legacy.skipped = true
  const options = { packages: [content] }
  const expanded = {
    ...content, contexts: [...content.contexts, { id: 'c101', senseId: 's1' }, { id: 'c102', senseId: 's1' }]
  }
  for (const count of [0, 7, 8]) {
    const { answer, history } = setup()
    intervening(answer, 8, 2, 's2')
    answer('cloze', 'c2', 10, { senseId: 's1', exampleIds: ['e2'] })
    intervening(answer, count, 11, 's2')
    const retry = answer('definition', 'c1', 19, { senseId: 's1', exampleIds: ['e1'] })
    const records = [old, ...history()]
    for (const packages of [[], [expanded]]) {
      const result = buildMastery(records, { packages })
      const durable = result.senses.find(s => s.senseId === 's1')
      assert.equal(durable.usage.contextId, 'c2')
      assert.equal(durable.meaning, null)
    }
    const result = buildMastery(records, options)
    const durable = result.senses.find(s => s.senseId === 's1')
    assert.equal(durable.meaning?.instanceId, count === 8 ? retry.instanceId : undefined)
    assert.deepEqual(buildMastery([...records, old].reverse(), options), result)
  }
})

test('both legacy question kinds count as exposures, never as verification or miss discounts', () => {
  const first = legacyExposure(0, 0)
  const second = legacyExposure(1, 1)
  first.attempt = { submittedAt: 0, correct: true, optionId: 'B', hinted: null, revealed: null }
  second.attempt = { submittedAt: 1, correct: false, optionId: 'A', hinted: false, revealed: false }
  const { answer, history } = setup()
  intervening(answer, 7, 2, 's2')
  const retry = answer('definition', 'c1', 10, { senseId: 's1', exampleIds: ['e1'] })
  const state = records => buildMastery(records, { packages: [content] }).senses.find(s => s.senseId === 's1')
  assert.equal(state([first, second, ...history()]).meaning, null)
  intervening(answer, 1, 9, 's2')
  assert.equal(state([first, second, ...history()]).meaning.instanceId, retry.instanceId)
  assert.equal(state([second, ...history()]).meaning.instanceId, retry.instanceId)
  assert.equal(state([first, second]).meaning, null)
})

test('undated legacy history cannot prove first exposure, newness, exhaustion or spacing', () => {
  const { answer, history } = setup()
  const old = legacyExposure(0, null)
  answer('cloze', 'c2', 1, { senseId: 's1' })
  intervening(answer, 8, 2, 's2')
  answer('definition', 'c1', 10, { senseId: 's1' })
  const state = records => buildMastery(records, { packages: [content] }).senses.find(s => s.senseId === 's1')
  assert.equal(state([old, ...history()]).meaning, null)
  const fresh = answer('definition', 'c2', 11, { senseId: 's1' })
  assert.equal(state([old, fresh]).meaning, null)
  const { answer: other, history: saved } = setup()
  other('definition', 'a', 0)
  other('cloze', 'b', 1)
  intervening(other, 7)
  other('synonym', 'a', 10)
  const packages = [release(['a', 'b'])]
  assert.equal(replay([...saved(), old], packages).meaning, null)
  assert.equal(replay([...saved(), legacyExposure(0, 9)], packages).meaning.contextId, 'a')
})

test('a previous miss submitted in the retry exposure millisecond cannot revoke evidence', () => {
  const { answer, history, open } = setup()
  const packages = [release(['a', 'b'])]
  answer('definition', 'a', 0, { action: 'skip' })
  const pending = answer('definition', 'b', 1, { action: 'defer' })
  intervening(answer, 8)
  const retry = answer('synonym', 'a', 10)
  const before = replay(history(), packages)
  assert.equal(before.meaning.instanceId, retry.instanceId)
  open().submit(pending.instanceId, { correct: false, optionId: 'o2' })
  assert.deepEqual(replay(history().reverse(), packages), before)
})

test('simultaneous first exposures do not introduce each other, regardless of storage order', () => {
  const { answer, history } = setup()
  answer('cloze', 'a', 0)
  answer('definition', 'b', 0)
  const records = history()
  assert.equal(replay(records, []).meaning, null)
  assert.deepEqual(buildMastery(records), buildMastery(records.reverse()))
})

test('simultaneous submissions replay identically after a storage key reorder', () => {
  const { answer, history } = setup()
  answer('listenSpell', 'a', 0)
  answer('listenSpell', 'b', DAY)
  answer('listenSpell', 'c', DAY, { correct: false })
  const records = history()
  assert.deepEqual(buildMastery(records), buildMastery(records.reverse()))
})

test('tied last exposures must all allow a retry, with no arbitrary ID-based gap discount', () => {
  const { answer, history } = setup()
  answer('definition', 'a', 0, { action: 'skip' })
  answer('definition', 'b', 1, { action: 'skip' })
  answer('definition', 'c', 1, { correct: false })
  intervening(answer, 7)
  const packages = [release(['a', 'b', 'c'])]
  const base = history()
  const retry = answer('definition', 'a', 10)
  assert.equal(replay([...base, retry], packages).meaning, null)
  const eighth = answer('cloze', 'filler', 9, { senseId: 's1' })
  const same = answer('synonym', 'b', 10)
  const overlapping = answer('synonym', 'a', 10, { exampleIds: ['b-example'] })
  for (const records of [base, [...base].reverse()]) {
    assert.equal(replay([...records, eighth, same], packages).meaning, null)
    assert.equal(replay([...records, eighth, overlapping], packages).meaning, null)
    assert.equal(replay([...records, eighth, retry], packages).meaning.instanceId, retry.instanceId)
  }
})

// These synthetic IDs exercise versioned policy snapshots, not decisions for
// the sample vocabulary. The reviewed forms are aggregated before packaging.
const exemption = { wordId: 'w2', senseId: 's2', mode: 'exempt', reviewIds: ['review-a', 'review-b'] }
function basicRelease(contentVersion = content.contentVersion, spellingPolicies = [exemption]) {
  return { ...release(['intro', 'usage', 'meaning', 'later'], contentVersion), spellingPolicies }
}

test('reviewed basic senses need exactly meaning and usage, in either order, without synthetic spelling', () => {
  for (const usageFirst of [false, true]) {
    const { answer, history } = setup()
    answer('definition', 'intro', 0)
    if (usageFirst) answer('cloze', 'usage', 1)
    else answer('synonym', 'meaning', 1)
    const options = { packages: [basicRelease()] }
    assert.deepEqual(buildMastery(history(), options).masteredSenseIds, [])
    if (usageFirst) answer('definition', 'meaning', 2)
    else answer('cloze', 'usage', 2)
    const after = buildMastery(history(), options)
    assert.deepEqual(after.masteredSenseIds, ['s2'])
    assert.deepEqual(after.everMasteredSenseIds, ['s2'])
    const [state] = after.senses
    assert.equal(state.soundFormRequired, false)
    assert.equal(state.masteredAt, 2)
    assert.equal(state.firstMasteredAt, 2)
    assert.deepEqual(state.soundForm, [])
    answer('listenSpell', 'later', 3)
    answer('listenSpell', 'intro', DAY + 3, { correct: false })
    assert.deepEqual(buildMastery(history(), options), after)
    assert.deepEqual(buildMastery([...history().reverse(), ...history()], options), after)
  }
})

test('exemption cannot bypass different contexts, assistance checks or exhausted-context spacing', () => {
  const { answer, history } = setup()
  const packages = [{ ...release(['a', 'b']), spellingPolicies: [exemption] }]
  answer('definition', 'a', 0)
  answer('synonym', 'b', 1)
  answer('cloze', 'b', 2)
  intervening(answer, 7, 3)
  const retry = answer('definition', 'a', 11)
  assert.equal(replay(history(), packages).masteredAt, null)
  intervening(answer, 1, 10)
  const records = history()
  assert.equal(replay(records, packages).masteredAt, 11)
  for (const flag of ['revealed', 'hinted']) {
    const changed = structuredClone(records)
    changed.find(row => row.instanceId === retry.instanceId).attempt[flag] = true
    assert.equal(replay(changed, packages).masteredAt, null)
  }
})

test('unreviewed, malformed, conflicting or unrelated policies keep all three requirements', () => {
  const { answer, history } = setup()
  answer('definition', 'intro', 0)
  answer('synonym', 'meaning', 1)
  answer('cloze', 'usage', 2)
  const records = history()
  for (const row of records) row.question.spellingPolicy = exemption
  const expected = replay(records, [])
  assert.equal(expected.soundFormRequired, true)
  assert.equal(expected.masteredAt, null)
  for (const packages of [
    [basicRelease('newer')], [basicRelease(), basicRelease()],
    [basicRelease(undefined, [exemption, { ...exemption, mode: 'required' }])],
    [basicRelease(undefined, [exemption, exemption])],
    [{ ...basicRelease(), contexts: null }],
    ...[null, { mode: 'basic' }, { mode: 'unsplittable' }, { wordId: 'w1' }, { senseId: 's3' },
      { reviewIds: [] }, { reviewIds: null }, { reviewIds: ['  '] }, { reviewIds: ['r', 3] }]
      .map(patch => [basicRelease(undefined, [patch && { ...exemption, ...patch }])])
  ]) assert.deepEqual(replay(records, packages), expected)
  const mismatched = structuredClone(records)
  mismatched.at(-1).question.wordId = 'w1'
  assert.deepEqual(buildMastery(mismatched, { packages: [basicRelease()] }).masteredSenseIds, [])
})

test('only the displayed version changes the requirement, preserving evidence and the first mastery time', () => {
  const { answer, history } = setup()
  const packages = [basicRelease('basic'), basicRelease('strict', [])]
  answer('definition', 'intro', 0)
  answer('synonym', 'meaning', 1)
  answer('cloze', 'usage', 2)
  const original = replay(history(), packages)
  assert.equal(original.masteredAt, null)
  assert.equal(original.firstMasteredAt, null)
  answer('cloze', 'later', 3, { contentVersion: 'basic', action: 'skip' })
  const relaxed = replay(history(), packages)
  assert.equal(relaxed.masteredAt, 3)
  assert.equal(relaxed.firstMasteredAt, 3)
  assert.deepEqual(relaxed.meaning, original.meaning)
  assert.deepEqual(relaxed.usage, original.usage)
  answer('definition', 'later', 4, { contentVersion: 'strict', action: 'defer' })
  const strict = buildMastery(history(), { packages })
  assert.deepEqual(strict.masteredSenseIds, [])
  assert.deepEqual(strict.everMasteredSenseIds, ['s2'])
  assert.equal(strict.senses[0].soundFormRequired, true)
  answer('listenSpell', 'intro', 5, { contentVersion: 'strict' })
  answer('listenSpell', 'usage', DAY + 5, { contentVersion: 'strict' })
  const recovered = replay(history(), packages)
  assert.equal(recovered.masteredAt, DAY + 5)
  assert.equal(recovered.firstMasteredAt, 3)
  assert.equal(recovered.soundForm.length, 2)
  assert.deepEqual(replay(history().reverse(), packages), recovered)
})

test('late answers use their actual evidence without rolling back the current requirement', () => {
  const { answer, history } = setup()
  const packages = [basicRelease('basic'), basicRelease('strict', [])]
  answer('definition', 'intro', 0)
  answer('synonym', 'meaning', 1, { contentVersion: 'basic' })
  answer('cloze', 'usage', 4, { contentVersion: 'basic', exposedAt: 2 })
  answer('definition', 'later', 3, { contentVersion: 'strict', action: 'skip' })
  assert.equal(replay(history(), packages).firstMasteredAt, null)
  answer('listenSpell', 'intro', 7, { contentVersion: 'strict', exposedAt: 5, correct: false })
  answer('definition', 'later', 6, { contentVersion: 'basic', action: 'skip' })
  const result = replay(history(), packages)
  assert.equal(result.masteredAt, 6)
  assert.equal(result.firstMasteredAt, 6)
  assert.equal(result.lastSoundError.submittedAt, 7)
  assert.deepEqual(replay(history().reverse(), packages), result)
})

test('simultaneous cards with different requirements cannot relax the gate by key order', () => {
  const { answer, history } = setup()
  const packages = [basicRelease('basic')]
  answer('definition', 'intro', 0)
  answer('synonym', 'meaning', 1)
  answer('cloze', 'usage', 2)
  answer('definition', 'later', 3, { action: 'skip', contentVersion: 'basic' })
  answer('definition', 'later', 3, { action: 'skip', contentVersion: 'other' })
  const result = replay(history(), packages)
  assert.equal(result.soundFormRequired, true)
  assert.equal(result.firstMasteredAt, null)
  assert.deepEqual(replay(history().reverse(), packages), result)
})
