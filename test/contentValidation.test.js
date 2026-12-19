const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { questionRef } = require('../lib/contentIdentity')
const { validateContentPackage } = require('../lib/contentValidation')
const { validateContent } = require('../lib/feed')
const { makePackage } = require('./fixtures/validationPackage')

function blocked(change, pattern, sampleId) {
  const content = makePackage(sampleId)
  change(content)
  const { errors } = validateContentPackage(content)
  assert.match(errors.join('\n'), pattern, String(change) + '\n' + errors.join('\n'))
}

function passes(content) {
  assert.deepEqual(validateContentPackage(content), { errors: [], warnings: [] })
}

test('B05 validates all six A01 kinds and B03 pools without changing the package or live deck', () => {
  for (const id of ['q06', 'q04', 'q03']) {
    const content = makePackage(id)
    const original = structuredClone(content)
    passes(content)
    for (const card of content.cards) questionRef(content, card.id)
    assert.deepEqual(content, original)
  }
  assert.deepEqual(validateContent(), [])
})

test('entity, membership, source and question references are unique and local to the release', () => {
  blocked(c => c.forms.push(c.forms[0]), /forms duplicate id f06/)
  blocked(c => c.words.push({ id: 'other', lemma: ' COLOR ' }), /other.*duplicate lemma with w06/)
  blocked(c => c.memberships.push(c.memberships[0]), /duplicate membership.*w06/)
  blocked(c => { c.books[0].sourceId = 'missing' }, /books\/cet6/)
  blocked(c => { c.cards[0].questionVersion = 0 }, /w06\/s06\/cards\/b05-q0.*questionVersion/)
  blocked(c => { c.cards[2].dimension = 'meaning' }, /b05-q2.*dimension/)
  blocked(c => { c.cards[1].exampleIds = ['b05-e0'] }, /b05-q1.*exampleIds/)
  blocked(c => { c.cards[1].exampleIds.push('b05-e1') }, /b05-q1.*exampleIds/)
  blocked(c => { c.senses[0].primary = false }, /w06.*missing primary/)
  blocked(c => { c.contexts[0].senseId = 'elsewhere' }, /b05-c0.*senseId/)
  blocked(c => { c.examples[0].target.formId = 'f07' }, /b05-e0.*whole target/)
})

test('one whole target at exact UTF-16 offsets, with each other C01 token covered once', () => {
  const content = makePackage()
  const example = content.examples[0]
  example.text = '🔵 Don’t pick “color”.'
  example.target = { formId: 'f06', start: 15, end: 20 }
  example.lookups = [
    { start: 3, end: 8, gloss: 'Do not.' },
    { start: 9, end: 13, gloss: 'Choose.' }
  ]
  for (const asset of content.audio.slice(0, 2)) asset.sentence = example.text
  passes(content)
  blocked(c => { c.examples[0].text += ' COLOR!' }, /w06\/s06\/examples\/b05-e0.*whole target/)
  blocked(c => { c.examples[0].text += ' colour!' }, /b05-e0.*additional target/)
  blocked(c => { c.examples[0].text = 'Pick one color-coded.' }, /b05-e0.*whole target/)
  blocked(c => { c.examples[0].text = 'Pick one color2.' }, /b05-e0.*whole target/)
  blocked(c => { c.examples[0].target.start++ }, /b05-e0.*offsets/)
  blocked(c => c.examples[0].lookups.pop(), /b05-e0.*missing lookup at 5/)
  blocked(c => c.examples[0].lookups.push(c.examples[0].lookups[0]), /duplicate or target lookup/)
  blocked(c => c.examples[0].lookups.push({ start: 9, end: 14, gloss: 'Shade.' }), /target lookup/)
  blocked(c => { c.examples[0].lookups[0].gloss = 'Same as colour.' }, /revealing English gloss/)
  blocked(c => { c.examples[0].lookups[0].senseId = 's06' }, /revealing lookup sense/)
})

test('English fields reject missing text, placeholders and mixed language', () => {
  blocked(c => { c.senses[0].definition = 'TODO' }, /w06.*definition/)
  blocked(c => { c.senses[0].simplerDefinition = 'Blue 蓝色' }, /definition/)
  blocked(c => { c.contexts[0].scene = '场景' }, /scene/)
  blocked(c => { c.cards[0].question.explanation = '' }, /b05-q0.*explanation/)
  blocked(c => { c.cards[1].question.options[0].feedback = '中文' }, /b05-q1.*feedback o0/)
  blocked(c => { c.cards[1].question.options[1].gloss = '⚠️' }, /b05-q1.*gloss/)
})

test('four distinct English options and a single answer key matching each masked target', () => {
  blocked(c => c.cards[0].question.options.pop(), /b05-q0.*four options/)
  blocked(c => { c.cards[1].question.options[0].label = '  MONTH ' }, /duplicate option label/)
  blocked(c => { c.cards[0].question.options[1].id = 'o0' }, /duplicate option id/)
  blocked(c => { c.cards[1].question.correctOptionId = ['o0', 'o1'] }, /one correctOptionId/)
  blocked(c => { c.cards[1].question.options[1].correct = true }, /use only correctOptionId/)
  blocked(c => { c.cards[2].question.correctOptionId = 'o1' }, /does not match target/)
  blocked(c => { c.cards[3].question.options[1].label = 'colour' }, /ambiguous or revealing option/)
  blocked(c => { c.cards[5].question.correctOptionId = 'o0' }, /conflicting answer keys/)
})

test('registered variants, revisions, repeat counts, distractors and display order all reach the same answer set', () => {
  blocked(c => { c.plans[0].blocks = ['color'] }, /w06\/plans\/p06.*two blocks/)
  blocked(c => { c.plans[0].blocks = ['co', 'lorx'] }, /spelling the registered form/)
  blocked(c => { c.plans[0].distractors = [] }, /invalid distractors/)
  blocked(c => { c.plans[0].distractors = ['our'] }, /correct block in another plan/)
  blocked(c => { c.plans[1].planVersion++ }, /b05-q4.*plan revision/)
  blocked(c => c.cards[4].question.acceptedAnswers.shift(), /missing actual answer/)
  blocked(c => c.cards[4].question.acceptedAnswers.push(c.cards[4].question.acceptedAnswers[0]), /duplicate accepted/)
  blocked(c => c.cards[4].candidates.pop(), /missing candidate copies/, 'q04')
  blocked(c => { c.cards[4].candidates[4].id = 'b0' }, /duplicate candidate/, 'q04')
  blocked(c => c.cards[4].candidates.reverse(), /order reveals/)
  const generated = makePackage()
  for (const card of generated.cards) delete card.candidates
  passes(generated)
})

test('count playable contexts, independent dimensions and different listening examples', () => {
  blocked(c => c.cards.splice(0, 1), /expected 4 distinct playable contexts, found 3/)
  blocked(c => c.contexts.push({ id: 'orphan', senseId: 's06', scene: 'At work' }), /orphan.*no card/)
  blocked(c => { c.examples[0].text = c.examples[1].text.toUpperCase() }, /repeated example/)
  blocked(c => { c.cards[2].dimension = 'practice' }, /meaning and usage/)
  blocked(c => {
    c.cards[0].dimension = 'practice'
    c.cards[1].dimension = 'practice'
    const copy = structuredClone(c.cards[0])
    c.cards.push({ ...copy, id: 'copy', contextId: 'b05-c2', exampleIds: ['b05-e2'] })
  }, /meaning and usage in different contexts/)
  blocked(c => c.cards.pop(), /listenSpell on two different examples/)
})

function exemptPackage() {
  const content = makePackage('q03')
  const [snapshot] = content.spellingPolicies
  snapshot.mode = 'exempt'
  snapshot.reviewIds = ['mock-exception']
  content.policy.reviews.push({
    senseId: 's03', form: { ...content.forms[0] }, decision: 'exempt', reviewId: 'mock-exception'
  })
  content.cards.splice(4)
  return content
}

test('approved exemption remains local to the sense, and the runtime snapshot must match B03', () => {
  const content = exemptPackage()
  passes(content)
  const extension = { ...content.senses[0], id: 'shipping', primary: false }
  delete extension.imageId
  content.senses.push(extension)
  content.policy.senseForms.push({ wordId: 'w03', senseId: extension.id, formIds: ['f03'] })
  content.spellingPolicies.push({ wordId: 'w03', senseId: extension.id, mode: 'required', reviewIds: [] })
  const { errors } = validateContentPackage(content)
  assert.match(errors.join('\n'), /w03\/senses\/shipping.*expected 2 distinct/)
  assert.match(errors.join('\n'), /shipping.*need listenSpell/)
  assert.doesNotMatch(errors.join('\n'), /senses\/s03/)
  for (const change of [
    c => { delete c.spellingPolicies },
    c => c.spellingPolicies.push(c.spellingPolicies[0]),
    c => { c.spellingPolicies[0].reviewIds[0] = 'wrong' },
    c => { c.policy.reviews[0].form.text = 'ships' },
    c => { c.policy.reviews[0].decision = 'basic' },
    c => { c.policy.reviews[0].reviewStatus = 'draft' },
    c => { c.cards.push(makePackage('q03').cards[5]) }
  ]) {
    const sample = exemptPackage()
    change(sample)
    assert.ok(validateContentPackage(sample).errors.length, String(change))
  }
  blocked(c => { c.spellingPolicies[0].mode = 'exempt' }, /spellingPolicies contradict/)
  blocked(c => c.policy.senseForms[0].formIds.pop(), /unassigned form/)
  blocked(c => {
    c.policy.reviews.push({ senseId: 's06', form: c.forms[0], decision: 'exempt', reviewId: 'one' })
    c.cards.splice(4)
  }, /missing spelling exercise for f07/)
  blocked(c => { c.forms[0].text = 'x' }, /single-letter.*no approved exemption/, 'q03')
})

test('an extension with two playable contexts and complete evidence is sufficient', () => {
  const content = exemptPackage()
  const { senseId, wordId } = content.spellingPolicies[0]
  const id = 'shipping'
  content.senses.push({ ...content.senses[0], id, primary: false, imageId: undefined })
  content.policy.senseForms.push({ wordId, senseId: id, formIds: ['f03'] })
  content.spellingPolicies.push({ wordId, senseId: id, mode: 'required', reviewIds: [] })
  const second = makePackage('q03')
  for (const i of [2, 3]) {
    const contextId = 'transport-' + i
    const exampleId = 'transport-example-' + i
    content.contexts.push({ ...second.contexts[i], id: contextId, senseId: id })
    content.examples.push({ ...second.examples[i], id: exampleId, contextId,
      wordAudioId: 'word-' + i, sentenceAudioId: 'sentence-' + i })
    for (const asset of second.audio.slice(i * 2, i * 2 + 2)) {
      content.audio.push({ ...asset, id: asset.kind + '-' + i, exampleId })
    }
    for (const card of [second.cards[i === 2 ? 0 : 2], second.cards[i + 3]]) {
      content.cards.push({ ...card, id: 'transport-' + card.id, contextId, senseId: id, exampleIds: [exampleId] })
    }
  }
  passes(content)
  content.cards.pop()
  const { errors } = validateContentPackage(content)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /shipping.*need listenSpell/)
  assert.ok(!errors[0].includes(senseId))
})

test('assets bind both ways to current sentences, actual forms, sources and reviewed pronunciations', () => {
  blocked(c => { c.sources[0].license = 'pending' }, /sources\/test.*license/)
  blocked(c => { c.audio[0].reviewStatus = 'draft' }, /w06\/s06\/audio\/w0.*approval/)
  blocked(c => { c.audio[0].sourceId = 'unknown' }, /audio\/w0.*sourceId/)
  blocked(c => { c.audio[0].formId = 'f07' }, /audio\/w0.*incorrect example/)
  blocked(c => { c.audio[0].contentVersion = 'stale' }, /audio\/w0.*contentVersion/)
  blocked(c => { c.audio[0].path = '../outside.mp3' }, /audio\/w0.*path/)
  blocked(c => { c.audio[0].accent = 'unknown' }, /audio\/w0.*accent/)
  blocked(c => { c.audio[0].ipa = '/else/' }, /conflicting audio path/)
  blocked(c => { c.audio[1].ipa = '/else/' }, /conflicting pronunciations/)
  blocked(c => { c.audio[1].sentence = 'Another example.' }, /audio\/s0.*actual form and sentence/)
  blocked(c => { c.examples[0].wordAudioId = 's0' }, /b05-e0.*wordAudioId/)
  blocked(c => { c.images[0].alt = '蓝色' }, /picture.*alt text/)
  blocked(c => { c.images[0].senseId = 'other' }, /s06.*imageId/)
  const noImage = makePackage()
  noImage.images = []
  delete noImage.senses[0].imageId
  passes(noImage)
})

test('malformed packages report problems without throwing or accepting broken references in draft', () => {
  for (const change of [
    c => { delete c.examples[0].target },
    c => { c.examples[0].target.start = { toString: null } },
    c => { c.examples[0].lookups[0] = null },
    c => { c.senses[0].wordId = '' },
    c => { c.cards[0].question = null },
    c => { c.cards[4].question.acceptedAnswers[0] = null },
    c => { c.policy.senseForms = [null] },
    c => { c.cards[0].exampleIds = [{}] },
    c => { c.examples[0].sentenceAudioId = 'missing' },
    c => { c.audio = {} },
    c => { delete c.forms }
  ]) {
    const content = makePackage()
    change(content)
    assert.ok(validateContentPackage(content, { mode: 'draft' }).errors.length, String(change))
  }
  for (const invalid of [null, 2, {}, []]) assert.ok(validateContentPackage(invalid).errors.length)
})

test('the build command rejects draft audio, unfinished reviews, malformed input and attempts to downgrade mode', () => {
  function run(script, input, ...args) {
    const [, command, mode] = require('../package.json').scripts[script].split(' ')
    return spawnSync(process.execPath, [command, mode, '-', ...args], { input, encoding: 'utf8' })
  }
  const content = makePackage()
  assert.equal(run('build:content', JSON.stringify(content)).status, 0)
  delete content.examples[0].wordAudioId
  content.audio.shift()
  content.examples[0].wordAudioPending = true
  content.cards[0].reviewStatus = 'draft'
  const input = JSON.stringify(content)
  const draft = run('content:draft', input)
  assert.equal(draft.status, 0)
  assert.match(draft.stderr, /WARN w06\/s06\/examples\/b05-e0.*pending/)
  const release = run('build:content', input)
  assert.equal(release.status, 1)
  assert.match(release.stderr, /ERROR w06\/s06\/examples\/b05-e0.*pending/)
  assert.match(release.stderr, /ERROR w06\/s06\/cards\/b05-q0.*approval/)
  assert.match(release.stderr, /release blocked/)
  assert.equal(run('build:content', '{bad').status, 1)
  assert.equal(run('build:content', input, 'draft').status, 1)
})
