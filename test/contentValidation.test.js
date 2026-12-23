const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { questionRef } = require('../lib/contentIdentity')
const { createChoice } = require('../lib/choice')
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

test('explicit placeholder text is rejected without blocking regular English usage', () => {
  const content = makePackage()
  content.senses[0].definition = 'A placeholder marks where the name will appear.'
  content.cards[0].question.explanation = 'The placeholder text shows where to type.'
  passes(content)
  for (const mark of ['[placeholder text]', 'PLACEHOLDER_TEXT', '{{placeholder definition}}']) {
    blocked(c => { c.senses[0].definition = mark }, /w06\/senses\/s06.*definition/)
  }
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

function packageWithForm(text, blocks) {
  const content = makePackage('q03')
  content.forms[0].text = text
  content.words[0].lemma = text
  content.plans[0].blocks = blocks
  for (const example of content.examples) {
    example.text = example.text.replace('ship', text)
    example.target.end = example.target.start + text.length
  }
  for (const asset of content.audio) {
    asset.form = text
    asset.sentence = asset.sentence.replace('ship', text)
  }
  for (const card of content.cards) {
    if (['cloze', 'listenChoice'].includes(card.kind)) card.question.options[0].label = text
    delete card.candidates
  }
  return content
}

test('C02 plans retain case and attached internal hyphens or apostrophes', () => {
  for (const [text, blocks] of [
    ['well-known', ['well-', 'known']],
    ['mother-in-law', ['mother', '-in-', 'law']],
    ['O’Neil', ['O’', 'Neil']],
    ["can't", ['can', "'t"]]
  ]) {
    passes(packageWithForm(text, blocks))
  }
  for (const [text, blocks] of [
    ['Ship', ['sh', 'ip']],
    ['well-known', ['well', '-', 'known']],
    ['-ship', ['-sh', 'ip']],
    ['sh--ip', ['sh-', '-ip']],
    ['sh*ip', ['sh*', 'ip']],
    ["can't", ['can', '’t']]
  ]) {
    const { errors } = validateContentPackage(packageWithForm(text, blocks))
    assert.match(errors.join('\n'), /plans\/p03.*spelling the registered form/, text)
  }
  blocked(c => { c.plans[0].distractors = ['-'] }, /invalid distractors/)
})

test('a multi-word target occupies one span, with lookups outside both ends', () => {
  const content = packageWithForm('post office', ['post ', 'of', 'fice'])
  const example = content.examples[0]
  example.text = 'Visit the post office today.'
  example.target = { formId: 'f03', start: 10, end: 21 }
  example.lookups = [
    { start: 0, end: 5, gloss: 'Go to a place.' },
    { start: 6, end: 9, gloss: 'This one.' },
    { start: 22, end: 27, gloss: 'On this day.' }
  ]
  for (const asset of content.audio.slice(0, 2)) asset.sentence = example.text
  passes(content)
  const choice = createChoice(content, 'b05-q0')
  const tokens = choice.prompt.examples[0].tokens
  assert.deepEqual(tokens.filter(token => token.target).map(token => token.text), ['post office'])
  assert.deepEqual(tokens.filter(token => token.interactive).map(token => token.text), ['Visit', 'the', 'today'])
  for (const [change, message] of [
    [row => { row.target.end = 14 }, /whole target/],
    [row => { row.text += ' Post Office.' }, /whole target/],
    [row => {
      row.text = 'Visit the post  office today.'
      row.target.end++
    }, /whole target/],
    [row => row.lookups.push({ start: 15, end: 21, gloss: 'A building.' }), /target lookup/],
    [row => row.lookups.pop(), /missing lookup at 22/],
    [row => { row.lookups[0].gloss = 'Go to the POST OFFICE.' }, /revealing English gloss/]
  ]) {
    const copy = structuredClone(content)
    change(copy.examples[0])
    const { errors } = validateContentPackage(copy)
    assert.ok(errors.some(error => error.includes('b05-e0') && message.test(error)), String(change))
  }
})

test('ordinary internal spaces attach to adjacent blocks and survive the order check', () => {
  passes(packageWithForm('ZIP code', ['ZIP', ' code']))
  const content = packageWithForm('post office', ['post ', 'of', 'fice'])
  const card = content.cards[4]
  card.candidates = ['fice', 'post ', 'eep', 'of', 'ch'].map((text, i) => ({ id: 't' + i, text }))
  passes(content)
  card.candidates.push(card.candidates.shift())
  assert.match(validateContentPackage(content).errors.join('\n'), /order reveals/)
})

test('reject whitespace-only blocks, extra spaces and whitespace disguising a whole answer', () => {
  for (const [text, blocks] of [
    ['post office', ['post', ' ', 'office']],
    ['post  office', ['post ', ' office']],
    ['post\toffice', ['post\t', 'office']],
    [' post office', [' post ', 'office']],
    ['post office ', ['post ', 'office ']]
  ]) {
    const { errors } = validateContentPackage(packageWithForm(text, blocks))
    assert.match(errors.join('\n'), /plans\/p03.*spelling the registered form/)
  }
  blocked(c => { c.plans[0].distractors = [' SHIP'] }, /reveals/, 'q03')
})

test('the pool cannot reveal the answer in another case or an alternative split', () => {
  blocked(c => { c.plans[0].distractors = ['SHIP'] }, /reveals/, 'q03')
  blocked(c => {
    c.plans[0].distractors = ['S', 'hip']
    for (const card of c.cards.slice(4)) {
      card.candidates = ['S', 'ip', 'hip', 'sh'].map((text, i) => ({ id: 't' + i, text }))
    }
  }, /order reveals/, 'q03')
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

for (const field of ['policy.reviews', 'spellingPolicies', 'policy.senseForms']) {
  test('exemptions reject conflicting contentVersion on ' + field, () => {
    const content = exemptPackage()
    const [row] = field === 'spellingPolicies' ? content.spellingPolicies : content.policy[field.split('.')[1]]
    row.contentVersion = content.contentVersion
    passes(content)
    row.contentVersion = 'stale'
    for (const mode of ['draft', 'release']) {
      const { errors } = validateContentPackage(content, { mode })
      assert.ok(errors.some(message => message.includes(field) && message.includes('contentVersion')))
    }
  })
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

test('explicitly unapproved records cannot inherit parent approval or grant an exemption', () => {
  for (const locate of [
    c => c.spellingPolicies[0], c => c.policy, c => c.policy.senseForms[0],
    c => c.policy.reviews[0], c => c.policy.reviews[0].form,
    c => c.words[0], c => c.forms[0], c => c.contexts[0], c => c.examples[0].target,
    c => c.cards[0].question.options[1], c => c.examples[0].lookups[0]
  ]) {
    const content = exemptPackage()
    const row = locate(content)
    row.reviewStatus = 'approved'
    passes(content)
    row.reviewStatus = 'rejected'
    assert.match(validateContentPackage(content).errors.join('\n'), /approv|reject/, String(locate))
  }
})

test('basic decisions require non-placeholder level and both corpus sources', () => {
  const content = exemptPackage()
  Object.assign(content.policy.reviews[0], {
    decision: 'basic',
    level: { scope: 'sense', senseId: 's03', cefr: 'A1', reference: 'mock-level' },
    frequencies: ['SUBTLEX-UK', 'SUBTLEX-US'].map(corpus =>
      ({ corpus, sourceVersion: 'mock-v1', sourceRow: 2, text: 'ship', zipf: 6 }))
  })
  passes(content)
  for (const change of [
    r => { r.level.reference = 'TODO' },
    r => { r.frequencies[0].sourceVersion = 'pending' },
    r => { r.frequencies[1].sourceVersion = '[TBD]' },
    r => { r.level.contentVersion = 'previous' },
    r => { r.frequencies[0].contentVersion = 'previous' },
    r => { r.level.reviewStatus = 'rejected' },
    r => { r.frequencies[1].reviewStatus = 'draft' }
  ]) {
    const copy = structuredClone(content)
    change(copy.policy.reviews[0])
    assert.match(validateContentPackage(copy).errors.join('\n'), /s03.*policy\.reviews/, String(change))
  }
})

test('cards must use schedulable dimensions, including the only exercise in a context', () => {
  const content = exemptPackage()
  content.cards[1].dimension = 'practice'
  const { errors } = validateContentPackage(content)
  assert.match(errors.join('\n'), /b05-q1.*dimension/)
  assert.match(errors.join('\n'), /expected 4 distinct playable contexts, found 3/)
  const exempt = exemptPackage()
  exempt.cards.push(makePackage('q03').cards[4])
  assert.match(validateContentPackage(exempt).errors.join('\n'), /b05-q4.*exempt/)
})

test('withdrawals cannot contain duplicate, malformed, or active IDs', () => {
  const content = makePackage()
  content.withdrawnCardIds = ['old-card']
  passes(content)
  blocked(c => { c.withdrawnCardIds = ['b05-q1'] }, /withdraw.*b05-q1/)
  blocked(c => { c.withdrawnCardIds = ['old-card', 'old-card'] }, /withdraw/)
  blocked(c => { c.withdrawnCardIds = [''] }, /withdraw/)
  blocked(c => { c.withdrawnCardIds = {} }, /withdraw/)
})

test('zero-width characters cannot disguise labels, lookup leaks or missing copy', () => {
  for (const mark of ['\u200b', '\u2060', '\u00ad', '\ufeff', '\u200e', '\u0001']) {
    blocked(c => { c.cards[2].question.options[1].label = 'co' + mark + 'lor' }, /b05-q2.*label/)
    blocked(c => { c.examples[2].lookups[0].gloss = 'Choose the co' + mark + 'lor.' }, /b05-e2.*gloss/)
  }
  blocked(c => { c.senses[0].definition = 'pending' }, /definition/)
  blocked(c => { c.senses[0].definition = 'The word is colour.' }, /b05-q4.*definition/)
})

test('a second regional spelling alone cannot turn a sentence into a second proof', () => {
  blocked(c => {
    c.contexts[3].scene = c.contexts[2].scene
    const e = c.examples[3]
    e.text = 'Change the colour.'
    e.target = { formId: 'f07', start: 11, end: 17 }
    e.lookups = structuredClone(c.examples[2].lookups)
    c.cards[3].question.options[0].label = 'colour'
    for (const asset of c.audio.slice(-2)) {
      Object.assign(asset, { form: 'colour', formId: 'f07', sentence: e.text, path: 'uk-' + asset.path })
    }
  }, /b05-e3.*repeated example.*b05-e2/)
})

test('each spelling exercise accepts both regional spellings even if other cards cover both', () => {
  for (const i of [4, 5, 6]) {
    blocked(c => {
      c.plans[0].distractors = ['o', 'u', 'r']
      c.cards[i].question.acceptedAnswers.pop()
      for (const card of c.cards) delete card.candidates
    }, new RegExp('b05-q' + i + '.*colour'))
  }
})

test('generated pools need a safe permutation even without a fixed display', () => {
  const content = packageWithForm('tutu', ['tu', 'tu'])
  content.plans[0].distractors = ['to', 'ta']
  const { errors } = validateContentPackage(content)
  for (const i of [4, 5, 6]) assert.match(errors.join('\n'), new RegExp('b05-q' + i + '.*safe spelling order'))
  content.plans[0].blocks = ['t', 'utu']
  passes(content)
})

test('block boundaries and spaces cannot expose an answer while preserving exact spelling', () => {
  for (const label of ['a color', 'color-', 'Colour is']) {
    blocked(c => {
      c.plans[0].distractors = [label]
      for (const card of c.cards) delete card.candidates
    }, /reveal/)
  }
  blocked(c => {
    for (const plan of c.plans) plan.distractors = ['co', 'lor ']
    c.cards[4].candidates = ['or', 'our', 'co', 'lor ', 'col'].map((text, i) => ({ id: 't' + i, text }))
  }, /b05-q4.*order reveals/)
})

test('required images follow D02 rules for supported kinds, bindings and masked labels', () => {
  const content = makePackage()
  for (const card of content.cards) card.question.requiresImage = card.kind !== 'listenSpell'
  passes(content)
  assert.deepEqual(validateContentPackage(content, { mode: 'draft' }), { errors: [], warnings: [] })
  blocked(c => { c.cards[0].question.requiresImage = 1 }, /b05-q0.*requiresImage/)
  blocked(c => { c.cards[5].question.requiresImage = true }, /b05-q5.*image/)
  blocked(c => {
    c.cards[1].question.requiresImage = true
    delete c.senses[0].imageId
    c.images = []
  }, /b05-q1.*image/)
  blocked(c => {
    c.cards[2].question.requiresImage = true
    c.images[0].alt = 'A colour.'
  }, /b05-q2.*image/)
  blocked(c => {
    c.cards[4].question.requiresImage = true
    c.sources[0].attribution = 'The Color Group'
  }, /b05-q4.*image/)
})

test('temporary status labels are checked in copy without banning pending as a study word', () => {
  passes(packageWithForm('pending', ['pend', 'ing']))
})

test('C02 fallback can verify a larger pool with repeated letters and overlapping prefixes', () => {
  const content = packageWithForm('guarantee', ['gu', 'a', 'r', 'an', 't', 'e', 'e'])
  content.plans[0].distractors = ['guarant', 'y', 'ed']
  passes(content)
})

function upsetPackage() {
  const content = packageWithForm('upset', ['up', 'set'])
  content.plans[0].distractors = ['set-up']
  return content
}

test('two listenSpell examples cannot rely on one shared safe display order', () => {
  const content = upsetPackage()
  const { errors } = validateContentPackage(content)
  assert.match(errors.join('\n'), /w03\/s03\/cards\/b05-q5.*different safe spelling order/)
  assert.match(errors.join('\n'), /b05-q6.*different safe spelling order/)
  // IDs differ but C02 compares the visible texts, not the candidate IDs.
  for (const card of content.cards.slice(5)) {
    card.candidates = ['set', 'set-up', 'up'].map((text, i) => ({ id: card.id + i, text }))
  }
  assert.match(validateContentPackage(content).errors.join('\n'), /different safe spelling order/)
  for (const card of content.cards) delete card.candidates
  content.plans[0].distractors.push('sat')
  passes(content)
})

test('different listening pools can support a retest even if each has only one safe order', () => {
  const content = upsetPackage()
  const form = { ...content.forms[0], id: 'plural', text: 'upsets' }
  content.forms.push(form)
  content.policy.senseForms[0].formIds.push(form.id)
  const plan = { ...content.plans[0], id: 'p-plural', formId: form.id, blocks: ['up', 'sets'], distractors: ['sets-up'] }
  content.plans.push(plan)
  const example = content.examples[3]
  example.text = 'Predict the upsets.'
  example.target = { formId: form.id, start: 12, end: 18 }
  example.lookups = [
    { start: 0, end: 7, gloss: 'Say what will happen.' },
    { start: 8, end: 11, gloss: 'Which ones.' }
  ]
  for (const audio of content.audio.slice(-2)) {
    Object.assign(audio, { form: form.text, formId: form.id, sentence: example.text, path: 'plural-' + audio.path })
  }
  content.cards[3].question.options[0].label = form.text
  content.cards[6].question.acceptedAnswers = [{ formId: form.id, planId: plan.id, planVersion: plan.planVersion }]
  passes(content)
})

function colourSense(wordId, senseId) {
  return JSON.parse(JSON.stringify(makePackage()).replaceAll('"w06"', '"' + wordId + '"')
    .replaceAll('"s06"', '"' + senseId + '"').replaceAll('"f06"', '"f2"').replaceAll('"f07"', '"f3"'))
}

function omitBritishForm(content) {
  content.forms.pop()
  content.plans.pop()
  content.policy.senseForms[0].formIds.pop()
  content.plans[0].distractors = ['o', 'u', 'r']
  for (const card of content.cards.slice(4)) {
    card.question.acceptedAnswers.pop()
    delete card.candidates
  }
}

test('the two reviewed colour identities retain both spellings even when omitted throughout a release', () => {
  for (const content of [makePackage(), colourSense('w2', 's2')]) {
    passes(content)
    omitBritishForm(content)
    assert.match(validateContentPackage(content).errors.join('\n'), /missing.*colour/)
  }
  const verb = colourSense('w2', 's3')
  omitBritishForm(verb)
  verb.plans[0].distractors = ['cul', 'ar']
  passes(verb)
})

test('a stale nested content version cannot grant or accompany a spelling exemption', () => {
  for (const locate of [
    c => c.words[0], c => c.forms[0], c => c.contexts[0], c => c.books[0], c => c.memberships[0],
    c => c.policy.reviews[0].form, c => c.cards[0].question, c => c.cards[0].question.options[0],
    c => c.examples[0].target, c => c.examples[0].lookups[0]
  ]) {
    const content = exemptPackage()
    const row = locate(content)
    row.contentVersion = content.contentVersion
    passes(content)
    row.contentVersion = 'previous'
    for (const mode of ['draft', 'release']) {
      assert.match(validateContentPackage(content, { mode }).errors.join('\n'), /mismatched contentVersion/, String(locate))
    }
  }
})
