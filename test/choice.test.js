const test = require('node:test')
const assert = require('node:assert/strict')
const { createChoice } = require('../lib/choice')
const { content } = require('./fixtures/identity')

function sample(kind) {
  const copy = structuredClone(content)
  const card = copy.cards[0]
  card.kind = kind
  card.dimension = kind === 'listenChoice' ? 'practice' : 'usage'
  if (kind === 'definition' || kind === 'synonym') {
    card.dimension = 'meaning'
    const labels = kind === 'definition'
      ? ['A quality like red or green', 'A part of the year', 'Food from a tree', 'A value used to count']
      : ['hue', 'month', 'fruit', 'number']
    card.question.options.forEach((option, i) => {
      option.label = labels[i]
      delete option.senseId
    })
  }
  card.question.explanation = 'Blue names a shade, just as red and green do.'
  card.question.options[1].feedback = 'A month is a period of time. Blue names a shade.'
  return copy
}

function sentence(example) {
  return example.tokens.map(token => token.text).join('')
}

for (const [kind, dimension, masked] of [
  ['definition', 'meaning', false],
  ['synonym', 'meaning', false],
  ['cloze', 'usage', true],
  ['listenChoice', 'practice', true]
]) {
  test(`${kind} uses option IDs, protects the prompt and restores context in feedback`, () => {
    const copy = sample(kind)
    copy.cards[0].question.options.reverse()
    const choice = createChoice(copy, 'q1')
    const { prompt } = choice
    assert.equal(sentence(prompt.examples[0]), masked ? 'Blue is a ____.' : 'Blue is a color.')
    assert.equal(prompt.hint, kind === 'cloze' ? 'Naming a shade' : '')
    assert.doesNotMatch(JSON.stringify(prompt), /correctOption|gloss|feedback|definition":|explanation|senseId/)
    assert.equal(prompt.options.length, 4)
    for (const option of prompt.options) assert.deepEqual(Object.keys(option), ['id', 'label'])
    const result = choice.submit('o1', { audioPlayed: true })
    assert.equal(result.optionId, 'o1')
    assert.equal(result.correct, true)
    assert.equal(result.dimension, dimension)
    assert.equal(result.kind, kind)
    assert.equal(result.feedback.examples[0].text, 'Blue is a color.')
    assert.equal(result.feedback.examples[0].answer, 'color')
    assert.equal(result.feedback.definition, copy.senses[1].definition)
    assert.equal(result.feedback.explanation, copy.cards[0].question.explanation)
    assert.equal(result.feedback.contrast, '')
    assert.equal(choice.submit('o2', { audioPlayed: true }), null)

    const wrong = createChoice(copy, 'q1').submit('o2', { audioPlayed: true })
    assert.equal(wrong.correct, false)
    assert.equal(wrong.feedback.selected.id, 'o2')
    assert.equal(wrong.feedback.correctOption.id, 'o1')
    assert.match(wrong.feedback.contrast, /period of time/)
  })
}

test('reading an option never submits or reveals the answer key', () => {
  const choice = createChoice(sample('synonym'), 'q1')
  assert.equal(choice.lookupOption('o1').text, 'hue')
  assert.equal(choice.lookupOption('o2').gloss, 'One of twelve parts of a year.')
  assert.equal(choice.lookupOption('missing'), null)
  assert.equal(choice.submit('missing'), null)
  assert.equal(choice.submit('o3').correct, false)
  assert.equal(choice.submit('o1'), null)
})

test('target, variants, punctuation, sibling senses and revealing glosses are blocked', () => {
  const copy = sample('cloze')
  const example = copy.examples[2]
  example.text = 'Blue is a color. COLOUR, colored!'
  example.lookups.push(
    { start: 10, end: 15, gloss: 'The answer.' },
    { start: 15, end: 17, gloss: 'Period.' },
    { start: 17, end: 23, gloss: 'A shade.' },
    { start: 25, end: 32, gloss: 'Painted.' }
  )
  example.lookups[1].gloss = 'The word is Colour.'
  example.lookups[2].senseId = 's3'
  const options = copy.cards[0].question.options
  options[1].label = 'COLORED'
  options[2].label = 'a colour!'
  const choice = createChoice(copy, 'q1')
  const { tokens } = choice.prompt.examples[0]
  assert.doesNotMatch(sentence(choice.prompt.examples[0]), /colou?r/i)
  assert.equal(choice.lookupToken('e3', 0).gloss, 'Like the sky on a clear day.')
  assert.equal(choice.lookupToken('absent', 0), null)
  for (let i = 1; i < tokens.length; i++) {
    assert.equal(tokens[i].interactive, false)
    assert.equal(choice.lookupToken('e3', i), null)
  }
  for (const id of ['o1', 'o2', 'o3']) assert.equal(choice.lookupOption(id), null)
  assert.equal(choice.lookupOption('o4').text, 'number')
  assert.equal(choice.submit('o1').correct, true)
})

test('two distinct examples retain independent UTF-16 offsets and lookup locations', () => {
  const copy = sample('cloze')
  copy.cards[0].exampleIds.push('extra')
  copy.examples.push({
    id: 'extra', contextId: 'c3', text: '🔵 A color.',
    target: { start: 5, end: 10, formId: 'f2' },
    lookups: [{ start: 3, end: 4, gloss: 'One.' }]
  })
  const choice = createChoice(copy, 'q1')
  assert.deepEqual(choice.prompt.examples.map(sentence), ['Blue is a ____.', '🔵 A ____.'])
  assert.equal(choice.lookupToken('extra', 1).text, 'A')
  assert.equal(choice.lookupToken('e3', 1), null)
  assert.equal(choice.submit('o1').feedback.examples.length, 2)
})

test('failed playback is retryable and listening never gives sound-form evidence', () => {
  const copy = sample('listenChoice')
  copy.cards[0].dimension = 'soundForm'
  const choice = createChoice(copy, 'q1')
  assert.equal(choice.prompt.examples[0].sentenceAudioId, 'a2')
  assert.equal(choice.submit('o2'), null)
  assert.equal(choice.submit('o2', { audioPlayed: false }), null)
  assert.equal(choice.submit('o1', { audioPlayed: true }).dimension, 'practice')
  const first = sample('definition')
  first.cards[0].dimension = 'practice'
  assert.equal(createChoice(first, 'q1').submit('o1').dimension, 'practice')
})

test('rejects non-choice cards, ambiguous options and bad targets before rendering', () => {
  assert.throws(() => createChoice(content, 'q2'), /Unsupported choice/)
  for (const change of [
    q => q.options.pop(),
    q => { q.options[1].id = 'o1' },
    q => { q.options[1].label = ' COLOR ' },
    q => { q.correctOptionId = 'missing' }
  ]) {
    const copy = sample('cloze')
    change(copy.cards[0].question)
    assert.throws(() => createChoice(copy, 'q1'), /Invalid options/)
  }
  const copy = sample('cloze')
  copy.examples[2].target.start++
  assert.throws(() => createChoice(copy, 'q1'), /Invalid target/)
})

test('a scene naming the target or a variant cannot reveal the blank', () => {
  for (const kind of ['cloze', 'listenChoice']) {
    const copy = sample(kind)
    copy.contexts[2].scene = 'A COLORED drawing.'
    const { prompt } = createChoice(copy, 'q1')
    assert.equal(prompt.hint, '')
    assert.equal(sentence(prompt.examples[0]), 'Blue is a ____.')
    assert.doesNotMatch(JSON.stringify(prompt.examples), /color|colour/i)
  }
})
