const test = require('node:test')
const assert = require('node:assert/strict')
const { questionRef } = require('../lib/contentIdentity')
const { CONTENT_VERSION, buildCards, validateContent } = require('../lib/feed')
const { content, legacyMappings } = require('./fixtures/identity')

function byId(items, id) {
  const matches = items.filter(item => item.id === id)
  assert.equal(matches.length, 1, id)
  return matches[0]
}

test('book overlap shares a word while meanings and forms remain distinct', () => {
  const overlap = content.memberships.filter(m => m.wordId === 'w1')
  assert.deepEqual(overlap.map(m => byId(content.books, m.bookId).id), ['cet6', 'ielts'])
  assert.equal(byId(content.words, 'w1').lemma, 'durable')
  const senses = content.senses.filter(s => s.wordId === 'w2')
  assert.deepEqual(senses.map(s => [s.id, s.primary]), [['s2', true], ['s3', false]])
  const forms = content.forms.filter(f => f.wordId === 'w2')
  assert.deepEqual(forms.map(f => f.text), ['color', 'colour', 'colored'])
})

test('changing exercise keeps context and example, with explicit answers per form', () => {
  const choice = byId(content.cards, 'q1')
  const spelling = byId(content.cards, 'q2')
  assert.equal(choice.contextId, spelling.contextId)
  assert.deepEqual(choice.exampleIds, spelling.exampleIds)
  const { options, correctOptionId } = choice.question
  assert.equal(new Set(options.map(o => o.label)).size, 4)
  assert.equal(byId(options, correctOptionId).label, 'color')
  assert.equal(byId(options, correctOptionId).senseId, choice.senseId)
  const answers = spelling.question.acceptedAnswers.map(answer => {
    const plan = byId(content.plans, answer.planId)
    assert.equal(plan.planVersion, answer.planVersion)
    assert.equal(plan.formId, answer.formId)
    const form = byId(content.forms, answer.formId)
    assert.equal(form.wordId, byId(content.senses, spelling.senseId).wordId)
    assert.equal(plan.blocks.join(''), form.text)
    return form.text
  })
  assert.deepEqual(answers, ['color', 'colour'])
})

test('targets, lookups and media resolve in the original context', () => {
  for (const card of content.cards) {
    assert.equal(byId(content.contexts, card.contextId).senseId, card.senseId)
    for (const id of card.exampleIds) assert.equal(byId(content.examples, id).contextId, card.contextId)
  }
  for (const example of content.examples) {
    const { target, text, lookups } = example
    const form = byId(content.forms, target.formId)
    const sense = byId(content.senses, byId(content.contexts, example.contextId).senseId)
    assert.equal(form.wordId, sense.wordId)
    assert.equal(text.slice(target.start, target.end), form.text)
    const words = text.match(/[a-z]+/gi)
    assert.equal(words.filter(word => word === form.text).length, 1)
    assert.deepEqual(lookups.map(l => text.slice(l.start, l.end)), words.filter(w => w !== form.text))
    assert.ok(lookups.every(l => l.gloss))
    byId(content.sources, example.sourceId)
  }
  const example = byId(content.examples, 'e3')
  for (const kind of ['word', 'sentence']) {
    const audio = byId(content.audio, example[`${kind}AudioId`])
    assert.equal(audio.kind, kind)
    assert.equal(audio.exampleId, example.id)
    assert.equal(audio.formId, example.target.formId)
    byId(content.sources, audio.sourceId)
  }
  const sense = byId(content.senses, 's2')
  const image = byId(content.images, sense.imageId)
  assert.equal(image.senseId, sense.id)
  byId(content.sources, image.sourceId)
})

test('edits keep IDs and leave historical question and plan revisions intact', () => {
  const next = structuredClone(content)
  const record = { storageVersion: 4, data: questionRef(next, 'q2') }
  next.contentVersion = 'fixture-v2'
  byId(next.senses, 's2').definition = 'What makes green different from red.'
  byId(next.examples, 'e3').text = 'Blue is a color!'
  const card = byId(next.cards, 'q2')
  card.questionVersion++
  card.question.acceptedAnswers[0].planVersion++
  byId(next.plans, 'p1').planVersion++
  next.cards.reverse()
  next.memberships = []
  assert.deepEqual(questionRef(next, 'q2'), {
    ...record.data, contentVersion: 'fixture-v2', questionVersion: 2,
    plans: [{ formId: 'f2', planId: 'p1', planVersion: 4 }, { formId: 'f3', planId: 'p2', planVersion: 1 }]
  })
  card.exampleIds.push('another')
  assert.deepEqual(record.data, {
    contentVersion: 'fixture-v1', cardId: 'q2', questionVersion: 1,
    kind: 'listenSpell', dimension: 'soundForm', wordId: 'w2',
    senseId: 's2', contextId: 'c3', exampleIds: ['e3'],
    plans: [{ formId: 'f2', planId: 'p1', planVersion: 3 }, { formId: 'f3', planId: 'p2', planVersion: 1 }]
  })
  assert.deepEqual(questionRef(content, 'q1').plans, [])
  assert.throws(() => questionRef(content, 'unknown'), /Unknown card/)
})

test('legacy rounds map to one sense and distinct original examples', () => {
  assert.deepEqual(validateContent(), [])
  const cards = buildCards()
  assert.equal(cards.length, 24)
  assert.deepEqual(legacyMappings.map(m => m.cardId), ['durable-1', 'durable-2'])
  for (const mapping of legacyMappings) {
    assert.equal(mapping.contentVersion, CONTENT_VERSION)
    const old = byId(cards, mapping.cardId)
    const example = byId(content.examples, mapping.exampleId)
    const kinds = { zhDefinition: '中文释义', enSynonym: '英文近义词' }
    assert.equal(kinds[mapping.legacyKind], old.questionKind)
    assert.equal(old.word, byId(content.words, byId(content.senses, mapping.senseId).wordId).lemma)
    assert.equal(example.text, old.sentence)
    assert.equal(byId(content.contexts, example.contextId).senseId, mapping.senseId)
    assert.equal(mapping.senseId, 's1')
  }
})

test('ambiguous IDs and missing revisions cannot become historical references', () => {
  const invalid = [
    [p => p.cards.push({ ...p.cards[1], questionVersion: 9 }), /Duplicate card/],
    [p => { p.contentVersion = ' ' }, /contentVersion/],
    [p => { delete p.cards[1].questionVersion }, /questionVersion/],
    [p => { delete p.cards[1].kind }, /kind/],
    [p => { delete p.cards[1].dimension }, /dimension/],
    [p => { p.cards[1].exampleIds = ['e3', 'e3'] }, /example/],
    [p => { p.cards[1].senseId = 's3' }, /context/],
    [p => { p.cards[1].exampleIds = ['e1'] }, /example/],
    [p => { p.cards[1].exampleIds = [] }, /example/],
    [p => { p.examples[2].target.formId = 'f1' }, /form/]
  ]
  for (const [change, error] of invalid) {
    const copy = structuredClone(content)
    change(copy)
    assert.throws(() => questionRef(copy, 'q2'), error)
  }
})

test('spelling references require the actual plan revision and accepted form', () => {
  for (const change of [
    p => { p.plans[0].planVersion++ },
    p => { p.plans[0].formId = 'f3' },
    p => { p.plans = [] },
    p => { p.cards[1].question.acceptedAnswers = [] },
    p => { p.cards[1].question = p.cards[0].question }
  ]) {
    const copy = structuredClone(content)
    change(copy)
    assert.throws(() => questionRef(copy, 'q2'), /plan|answer/)
  }
})

test('copy, membership and storage changes alone preserve question identity', () => {
  const copy = structuredClone(content)
  const original = questionRef(content, 'q1')
  copy.contentVersion = 'fixture-copy'
  copy.memberships = []
  copy.senses[1].definition = 'What makes red different from green.'
  copy.cards.reverse()
  byId(copy.cards, 'q1').question.options[3].gloss = 'A value used for counting.'
  const stored = { storageVersion: 2, data: questionRef(copy, 'q1') }
  assert.deepEqual(stored.data, { ...original, contentVersion: copy.contentVersion })
  assert.equal(stored.data.wordId, 'w2')
  assert.equal(stored.data.kind, 'cloze')
  assert.equal(stored.data.dimension, 'usage')
})
