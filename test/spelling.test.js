const test = require('node:test')
const assert = require('node:assert/strict')
const { createSpelling, createSpellingCandidates } = require('../lib/spelling')
const { createLearningRecords } = require('../lib/learningRecords')
const { buildMastery } = require('../lib/mastery')
const { content } = require('./fixtures/identity')
const { forms, plans, samples } = require('./fixtures/spellingSamples')

function setup() {
  const data = new Map()
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
  let time = 0
  const records = createLearningRecords(storage, () => time)
  function open(deck = content, options = {}) {
    return createSpelling(deck, deck.cards.at(-1).id, {
      records, instanceId: 'first', random: () => 0, ...options
    })
  }
  return { open, records, storage, setTime: value => { time = value } }
}

// Adapt the B03 editorial samples to the A01 identity chain. The exemption
// policy decides which cards to issue upstream, independently of grading.
function sampleDeck(cardId) {
  const { wordId, senseId, question } = samples.find(sample => sample.id === cardId)
  const { formId } = question.acceptedAnswers[0]
  const { text } = forms.find(item => item.id === formId)
  return structuredClone({
    contentVersion: 'spelling-test', forms, plans,
    words: [{ id: wordId, lemma: text }],
    senses: [{ id: senseId, wordId }],
    contexts: [{ id: 'context', senseId }],
    examples: [{ id: 'e', contextId: 'context', text, target: { formId, start: 0, end: text.length } }],
    cards: [{
      id: cardId, questionVersion: 1, kind: 'spell', dimension: 'practice',
      senseId, contextId: 'context', exampleIds: ['e'], question
    }]
  })
}

function formDeck(blocks, distractors = ['ing', 'an']) {
  const text = blocks.join('')
  const deck = sampleDeck('q05')
  deck.forms.find(form => form.id === 'f05').text = text
  deck.examples[0].text = text
  deck.examples[0].target.end = text.length
  const plan = deck.plans.find(item => item.id === 'p05')
  plan.blocks = blocks
  plan.distractors = distractors
  return deck
}

function select(session, ...texts) {
  for (const text of texts) {
    const tile = session.candidates.find(tile =>
      tile.text === text && !session.selected.some(selected => selected.id === tile.id))
    assert.ok(tile, text)
    assert.equal(session.select(tile.id), true)
  }
}

function play(records, instanceId = 'first', changes = {}) {
  records.audio(instanceId, {
    playbackId: 'sentence', kind: 'sentence', exampleId: 'e3', played: true, ...changes
  })
}

function visibleSpellings(candidates) {
  let spellings = ['']
  for (const { text } of candidates) spellings = spellings.concat(spellings.map(prefix => prefix + text))
  return spellings
}

test('each B03 pool covers all variants without revealing any answer in display order', () => {
  for (const { id, candidates, question } of samples) {
    const deck = sampleDeck(id)
    const before = structuredClone(deck)
    const expected = candidates.map(tile => tile.text).sort()
    for (const value of [0, 0.25, 0.5, 0.75, 0.99999]) {
      const random = () => value
      const first = createSpellingCandidates(deck, id, { random })
      assert.deepEqual(first, createSpellingCandidates(deck, id, { random }))
      const next = createSpellingCandidates(deck, id, { random, previousCandidates: first })
      assert.notDeepEqual(first.map(tile => tile.text), next.map(tile => tile.text))
      for (const pool of [first, next]) {
        assert.deepEqual(pool.map(tile => tile.text).sort(), expected)
        pool.forEach((tile, index) => assert.deepEqual(tile, { id: 'b' + index, text: tile.text }))
        for (const { formId } of question.acceptedAnswers) {
          const { text } = forms.find(form => form.id === formId)
          assert.ok(!visibleSpellings(pool).includes(text), text)
        }
      }
    }
    for (const { planId } of question.acceptedAnswers) {
      const session = setup().open(deck)
      const { blocks } = plans.find(plan => plan.id === planId)
      select(session, ...blocks)
      const result = session.submit()
      assert.equal(result.correct, true)
      assert.equal(result.kind, 'spell')
      assert.equal(result.dimension, 'practice')
      assert.deepEqual(result.feedback.expected.blocks, blocks)
      assert.deepEqual(result.feedback.differences, { selected: [], expected: [] })
    }
    assert.deepEqual(deck, before)
  }
})

test('duplicate slots are independent and edits never submit or give hints', () => {
  const { open, records } = setup()
  const session = open(sampleDeck('q04'))
  const [one, two] = session.candidates.filter(tile => tile.text === 'na')
  assert.equal(session.submit(), null)
  assert.equal(session.undo(), false)
  assert.equal(session.select('unknown'), false)
  assert.equal(session.select(two.id), true)
  assert.equal(session.select(two.id), false)
  select(session, 'ba')
  assert.equal(session.select(one.id), true)
  assert.equal(session.remove(two.id), true)
  assert.equal(session.remove(two.id), false)
  select(session, 'nu')
  assert.equal(session.undo(), true)
  assert.equal(session.select(two.id), true)
  session.selected.pop()
  session.candidates[0].text = 'changed'
  assert.deepEqual(session.selected.slice(1), [one, two])
  assert.equal(session.result, null)
  assert.doesNotMatch(JSON.stringify(session), /banana|correct|plan|answer|feedback|distractor/i)
  assert.equal(records.getInstance('first').attempt, null)
  const result = session.submit()
  assert.equal(result.correct, true)
  assert.deepEqual(result.blockIds.slice(1), [one.id, two.id])
  assert.deepEqual(result.feedback.selected, { text: 'banana', blocks: ['ba', 'na', 'na'] })
  assert.equal(session.closed, true)
  assert.equal(session.undo(), false)
  assert.equal(session.remove(one.id), false)
  assert.equal(session.select(session.candidates.find(tile => tile.text === 'nu').id), false)
  assert.equal(session.submit(), null)
  assert.equal(session.skip(), false)
  result.feedback.expected.blocks.pop()
  assert.deepEqual(session.result.feedback.expected.blocks, ['ba', 'na', 'na'])
  assert.equal(records.stats().submitted, 1)
})

test('feedback aligns omissions, extra blocks and substitutions against the reviewed split', () => {
  for (const [blocks, selected, expected] of [
    [['ba', 'na'], [], [2]],
    [['ba', 'ma', 'na', 'na'], [1], []],
    [['ba', 'nu', 'na'], [1], [2]]
  ]) {
    const session = setup().open(sampleDeck('q04'))
    select(session, ...blocks)
    const { correct, feedback } = session.submit()
    assert.equal(correct, false)
    assert.equal(feedback.expected.text, 'banana')
    assert.deepEqual(feedback.expected.blocks, ['ba', 'na', 'na'])
    assert.deepEqual(feedback.selected, { text: blocks.join(''), blocks })
    assert.deepEqual(feedback.differences, { selected, expected })
  }
})

test('only an exact registered spelling counts, including form and case', () => {
  const deck = sampleDeck('q05')
  deck.plans.find(plan => plan.id === 'p05').distractors.push('Ed')
  for (const suffix of ['ing', 't', 'Ed']) {
    const session = setup().open(deck)
    select(session, 'jump', suffix)
    assert.equal(session.submit().correct, false)
  }
  const session = setup().open(sampleDeck('q03'))
  select(session, 'sh', 'eep')
  assert.equal(session.submit().correct, false)
})

test('hyphens and apostrophes stay attached to letters and are matched literally', () => {
  for (const [text, blocks] of [
    ['well-known', ['well-', 'known']],
    ['well-known', ['well', '-known']],
    ["can't", ['can', "'t"]],
    ['can’t', ['can’', 't']]
  ]) {
    const session = setup().open(formDeck(blocks))
    select(session, ...blocks)
    const result = session.submit()
    assert.equal(result.correct, true)
    assert.equal(result.feedback.selected.text, text)
  }
})

test('registered word breaks are literal and may attach to either adjoining block', () => {
  for (const blocks of [['post ', 'of', 'fice'], ['post', ' of', 'fice'], ['post of', 'fice']]) {
    const session = setup().open(formDeck(blocks))
    assert.ok(!visibleSpellings(session.candidates).includes('post office'))
    select(session, ...blocks)
    const result = session.submit()
    assert.equal(result.correct, true)
    assert.equal(result.feedback.selected.text, 'post office')
    assert.deepEqual(result.feedback.expected.blocks, blocks)
  }
  const deck = formDeck(['post ', 'of', 'fice'], ['post', ' of'])
  for (const blocks of [['post', 'of', 'fice'], ['post ', ' of', 'fice']]) {
    const session = setup().open(deck)
    select(session, ...blocks)
    const result = session.submit()
    assert.equal(result.correct, false)
    assert.equal(result.feedback.selected.text, blocks.join(''))
  }
})

test('reject isolated, repeated, nonstandard and outer spaces in spelling plans', () => {
  for (const blocks of [
    ['post', ' ', 'office'], ['post ', ' office'], ['post  ', 'office'],
    [' post', ' office'], ['post ', 'office '], ['post\\t', 'office'], ['post\\u00a0', 'office']
  ]) {
    assert.throws(() => setup().open(formDeck(blocks)), /Invalid spelling plan/)
  }
})

test('alternative splits cannot reveal the spelling and are graded by the final text', () => {
  const deck = sampleDeck('q06')
  deck.plans.find(plan => plan.id === 'p06').distractors.push('c', 'ol')
  const session = setup().open(deck, { random: () => 0.999 })
  assert.ok(!visibleSpellings(session.candidates).includes('color'))
  assert.ok(!visibleSpellings(session.candidates).includes('colour'))
  select(session, 'c', 'ol', 'our')
  const result = session.submit()
  assert.equal(result.correct, true)
  assert.deepEqual(result.feedback.expected.blocks, ['col', 'our'])
})

test('listening waits for this instance’s sentence, tolerates replay and keeps assistance separate', () => {
  const { open, records } = setup()
  const session = open()
  const other = open(content, { instanceId: 'other' })
  play(records, 'other')
  assert.doesNotMatch(JSON.stringify(session), /color|colour|definition|example|image|answer|correct/i)
  select(session, 'col', 'our')
  assert.equal(session.submit(), null)
  play(records, 'first', { kind: 'word', playbackId: 'word' })
  play(records, 'first', { played: false, playbackId: 'failed' })
  assert.equal(session.submit(), null)
  assert.equal(records.stats().submitted, 0)
  assert.equal(session.closed, false)
  play(records)
  play(records, 'first', { playbackId: 'replay' })
  const result = session.submit()
  assert.equal(result.correct, true)
  assert.equal(result.dimension, 'soundForm')
  assert.equal(result.feedback.expected.text, 'colour')
  assert.equal(result.feedback.definition, content.senses[1].definition)
  assert.equal(result.feedback.examples[0].text, 'Blue is a color.')
  assert.deepEqual(records.getInstance('first').attempt.blockIds, result.blockIds)
  assert.equal(records.getInstance('first').attempt.played, true)
  records.hint('other')
  select(other, 'col', 'or')
  assert.equal(other.submit().correct, true)
  assert.equal(records.getInstance('other').attempt.hinted, true)
  assert.deepEqual(buildMastery(records.history()).senses[0].soundForm.map(row => row.instanceId), ['first'])
})

test('a scheduler can predeal a new order and a different sentence at the 24-hour boundary', () => {
  const { open, records, setTime } = setup()
  const first = open()
  play(records)
  select(first, 'col', 'or')
  first.submit()
  const deck = structuredClone(content)
  deck.cards[1].id = 'new'
  deck.cards[1].exampleIds = ['green']
  deck.examples.push({ ...deck.examples[2], id: 'green', text: 'Green is a color.', target: {
    formId: 'f2', start: 11, end: 16
  } })
  const candidates = createSpellingCandidates(deck, 'new', { previousCandidates: first.candidates, random: () => 0 })
  assert.notDeepEqual(candidates, first.candidates)
  const day = 24 * 60 * 60 * 1000
  setTime(day - 60 * 1000)
  const early = open(deck, { instanceId: 'early', previousCandidates: first.candidates })
  play(records, 'early', { exampleId: 'green' })
  select(early, 'col', 'or')
  assert.equal(early.submit().correct, true)
  setTime(day)
  const same = open(content, { instanceId: 'same', previousCandidates: early.candidates })
  play(records, 'same')
  select(same, 'col', 'our')
  assert.equal(same.submit().correct, true)
  assert.equal(buildMastery(records.history()).senses[0].soundForm.length, 1)
  records.expose('later', deck, 'new', candidates)
  const later = open(deck, { instanceId: 'later', random: () => assert.fail('reshuffled on open') })
  assert.deepEqual(later.candidates, candidates)
  play(records, 'later', { exampleId: 'green' })
  select(later, 'col', 'our')
  later.submit()
  assert.deepEqual(buildMastery(records.history()).senses[0].soundForm.map(row => row.exampleId), ['e3', 'green'])
})

test('refuse predealt pools with a visible answer, an extra tile or a missing variant', () => {
  for (const texts of [
    ['our', 'col', 'ar', 'or'],
    ['or', 'our', 'ar', 'ar', 'col'],
    ['or', 'ar', 'col']
  ]) {
    const { open, records } = setup()
    records.expose('first', content, 'q2', texts.map((text, index) => ({ text, id: 'b' + index })))
    assert.throws(() => open(), /Mismatched spelling instance/)
    assert.equal(records.stats().submitted, 0)
  }
})

test('skip seals an unfinished selection across views without creating an attempt', () => {
  const { open, records } = setup()
  const deck = sampleDeck('q01')
  const first = open(deck)
  const second = open(deck)
  select(first, 'un')
  select(second, 'un', 'der', 'stand')
  assert.equal(first.skip(), true)
  assert.equal(second.submit(), null)
  assert.equal(open(deck).closed, true)
  assert.equal(records.stats().submitted, 0)
})

test('a second view cannot overwrite the first submission or show a stale selection', () => {
  const { open, records } = setup()
  const first = open()
  const second = open()
  select(first, 'col', 'our')
  select(second, 'col', 'ar')
  play(records)
  const saved = first.submit()
  assert.equal(second.submit(), null)
  assert.deepEqual(second.selected, first.selected)
  assert.deepEqual(second.result, saved)
  assert.equal(records.stats().submitted, 1)
})

test('every open view observes settlement before reading, editing or skipping, even without a draft', () => {
  for (const skipped of [true, false]) {
    const { open, records } = setup()
    const deck = sampleDeck('q04')
    const active = open(deck)
    const otherViews = Array.from({ length: 8 }, () => open(deck))
    const [status, feedback, selection, add, remove, undo, empty, skip] = otherViews
    for (const view of [selection, remove, undo]) select(view, 'ma')
    const unwanted = remove.selected[0].id
    select(active, 'ba', 'na', 'na')
    if (skipped) assert.equal(active.skip(), true)
    else assert.equal(active.submit().correct, true)
    assert.equal(status.closed, true)
    assert.deepEqual(feedback.result, active.result)
    assert.deepEqual(selection.selected, skipped ? [] : active.selected)
    assert.equal(add.select(unwanted), false)
    assert.equal(remove.remove(unwanted), false)
    assert.equal(undo.undo(), false)
    assert.equal(empty.submit(), null)
    assert.equal(empty.closed, true)
    assert.deepEqual(empty.result, active.result)
    assert.equal(skip.skip(), false)
    assert.equal(records.stats().submitted, skipped ? 0 : 1)
  }
})

test('reopening tolerates reordered object keys but preserves example order, plan order and revision', () => {
  const { open, storage, records } = setup()
  const deck = structuredClone(content)
  deck.examples.push({ ...deck.examples[2], id: 'extra' })
  deck.cards[1].exampleIds.push('extra')
  const first = open(deck)
  play(records)
  select(first, 'col', 'our')
  const result = first.submit()
  const key = storage.getStorageInfoSync().keys[0]
  const row = storage.getStorageSync(key).data
  const reverseKeys = object => Object.fromEntries(Object.entries(object).reverse())
  row.question = reverseKeys(row.question)
  row.question.plans = row.question.plans.map(reverseKeys)
  assert.deepEqual(open(deck).result, result)
  const ref = structuredClone(row.question)
  for (const change of [
    question => question.plans.reverse(),
    question => question.exampleIds.reverse(),
    question => { question.plans[0].planVersion++ },
    question => { question.questionVersion++ }
  ]) {
    row.question = structuredClone(ref)
    change(row.question)
    assert.throws(() => open(deck), /Mismatched spelling instance/)
  }
})

test('failed writes are retriable and a reopened card preserves the first order and grade', () => {
  const { open, records, storage } = setup()
  const first = open()
  select(first, 'col', 'ar')
  play(records)
  const write = storage.setStorageSync
  storage.setStorageSync = () => { throw new Error('disk full') }
  assert.throws(() => first.submit(), /disk full/)
  assert.equal(first.closed, false)
  assert.equal(records.getInstance('first').attempt, null)
  storage.setStorageSync = write
  const result = first.submit()
  assert.equal(result.correct, false)
  assert.deepEqual(result.feedback.differences, { selected: [1], expected: [1] })
  const reopened = open(content, { random: () => assert.fail('reshuffled on reopen') })
  assert.deepEqual(reopened.candidates, first.candidates)
  assert.deepEqual(reopened.selected, first.selected)
  assert.deepEqual(reopened.result, result)
  assert.equal(reopened.submit(), null)
  assert.equal(records.stats().submitted, 1)
  const changed = structuredClone(content)
  changed.contentVersion = 'v2'
  assert.throws(() => open(changed), /Mismatched spelling instance/)
})

test('reject invalid references, impossible displays and pools that expose complete answers', () => {
  assert.throws(() => createSpellingCandidates(content, 'q1'), /Unsupported spelling/)
  for (const change of [
    plan => { plan.planVersion++ },
    plan => { plan.blocks = ['jumped'] },
    plan => { plan.blocks = ['jump', 'ing'] },
    plan => { plan.blocks.push('') },
    plan => { plan.distractors = [] },
    plan => { plan.distractors.push('jump') },
    plan => { plan.distractors.push('jumped') },
    plan => { plan.distractors.push('Jumped') },
    plan => { plan.distractors.push('  ed') },
    plan => { plan.distractors.push(' jumped') },
    plan => { plan.distractors.push('-') },
    plan => { plan.distractors.push('e--d') },
    plan => { plan.distractors.push('e!') }
  ]) {
    const deck = sampleDeck('q05')
    change(deck.plans.find(plan => plan.id === 'p05'))
    assert.throws(() => createSpellingCandidates(deck, 'q05'), /plan|pool/)
  }
  const deck = sampleDeck('q04')
  deck.forms.find(form => form.id === 'f04').text = 'nana'
  deck.plans.find(plan => plan.id === 'p04').blocks = ['na', 'na']
  assert.throws(() => createSpellingCandidates(deck, 'q04', { random: () => 0 }), /No safe/)
  assert.throws(() => createSpellingCandidates(content, 'q2', { random: () => 1 }), /Invalid random/)
})

test('whole answers at word boundaries and invisible tiles fail before exposure', () => {
  for (const distractor of ['a color', 'color-', 'some-COLOUR', 'a Color test', 'co\u200blor', 'c\u2060olour']) {
    const deck = structuredClone(content)
    deck.plans[0].distractors = [distractor]
    const { open, records } = setup()
    assert.throws(() => open(deck), /Invalid spelling (pool|plan)/, distractor)
    assert.equal(records.stats().exposures, 0)
  }
})

test('display checks cover spaced and punctuated subwords without relaxing grading', () => {
  for (const extras of [['co', 'lor '], [' co ', ' lor'], ['a co', 'LOR-'], ['co', 'lour blue']]) {
    const deck = structuredClone(content)
    for (const plan of deck.plans) plan.distractors = extras
    const { open, records } = setup()
    const first = open(deck)
    const order = first.candidates.map(tile => tile.text)
    assert.ok(order.indexOf(extras[1]) < order.indexOf(extras[0]), JSON.stringify(order))
    assert.deepEqual(open(deck).candidates, first.candidates)
    play(records)
    select(first, ...extras)
    const grade = first.submit()
    assert.equal(grade.correct, false)
    assert.equal(grade.feedback.selected.text, extras.join(''))

    const predealt = setup()
    const unsafe = ['or', 'our', ...extras, 'col'].map((text, i) => ({ id: 'b' + i, text }))
    predealt.records.expose('first', deck, 'q2', unsafe)
    assert.throws(() => predealt.open(deck), /Mismatched spelling instance/)
  }
})

test('repair long shuffles deterministically and reject unavoidable repeated answers', () => {
  const deck = formDeck(['gu', 'a', 'r', 'an', 't', 'e', 'e'], ['guarant', 'y', 'ed'])
  for (const value of [0.13, 0, 0.5, 0.999]) {
    const random = () => value
    const first = createSpellingCandidates(deck, 'q05', { random })
    const second = createSpellingCandidates(deck, 'q05', { random, previousCandidates: first })
    assert.notDeepEqual(first, second)
    for (const candidates of [first, second]) {
      assert.ok(!visibleSpellings(candidates).includes('guarantee'))
    }
  }
  const { open, records } = setup()
  assert.throws(() => open(formDeck(['tu', 'tu'], ['to', 'ta'])), /No safe spelling order/)
  assert.equal(records.stats().exposures, 0)
})
