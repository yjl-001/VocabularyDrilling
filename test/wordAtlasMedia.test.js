const assert = require('node:assert/strict')
const test = require('node:test')
const { selectMedia } = require('../scripts/word-atlas/media')

// Original forms and pronunciation data from Word Atlas contributors — CC BY 4.0.
// See docs/B02/README.md for source revision, attribution and changes.
const durable = {
  id: 'durable', w: 'durable', us: '/ˈdʊrəbl/', uk: '/ˈdjʊərəbl/',
  ex: [{ en: 'These durable boots have survived years of muddy walks.' },
    { en: 'Choosing durable products rather than disposable alternatives can reduce household waste and conserve valuable natural resources.' }]
}
const target = {
  form: 'durable', sentence: durable.ex[0].en, ipa: { us: '/ˈdʊrəbl/', uk: '/ˈdjʊərəbl/' }
}
const root = 'public/atlas/audio/'
const files = new Set(['us', 'uk', 'ex'].map(dir => root + dir + '/durable.mp3'))
const empty = { word: null, sentence: null }

test('American word and original British first sentence are independent candidates', () => {
  const { word, sentence } = selectMedia(durable, target, files)
  assert.deepEqual(word, {
    source: 'word-atlas', path: root + 'us/durable.mp3', accent: 'us', ipa: '/ˈdʊrəbl/'
  })
  assert.deepEqual(sentence, {
    source: 'word-atlas', path: root + 'ex/durable.mp3', accent: 'uk', ipa: '/ˈdjʊərəbl/'
  })
  const british = selectMedia(durable, { ...target, wordAccent: 'uk' }, files)
  assert.equal(british.word.path, root + 'uk/durable.mp3')
  assert.deepEqual(british.sentence, sentence)
  const onlyUk = new Set([root + 'uk/durable.mp3'])
  assert.deepEqual(selectMedia(durable, target, onlyUk), { word: british.word, sentence: null })
  assert.deepEqual(selectMedia(durable, { ...target, wordAccent: 'us' }, onlyUk), empty)
  assert.deepEqual(selectMedia(durable, target, new Set()), empty)
})

test('a different example, punctuation edit or missing ex2 cannot use ex', () => {
  for (const sentence of [
    'These durable boots survived five winters.', target.sentence + '!', durable.ex[1].en
  ]) {
    const selected = selectMedia(durable, { ...target, sentence }, files)
    assert.equal(selected.word.accent, 'us')
    assert.equal(selected.sentence, null)
  }
  const ex2 = root + 'ex2/durable.mp3'
  const second = selectMedia(durable, { ...target, sentence: durable.ex[1].en }, new Set([ex2]))
  assert.deepEqual(second.sentence, { source: 'word-atlas', path: ex2, accent: 'us', ipa: '/ˈdʊrəbl/' })
  assert.deepEqual(selectMedia(durable, target, new Set([ex2])), empty)
})

test('require the actual form once and a single IPA for each selected accent', () => {
  for (const sentence of ['durables', 'non-durable', "durable's", 'Durable or durable?', 'a durable2']) {
    assert.deepEqual(selectMedia(durable, { ...target, sentence }, files), empty)
  }
  for (const ipa of [undefined, {}, { us: ' ' }, { uk: '/wrong/' }, { us: '/a/, /b/' }]) {
    assert.deepEqual(selectMedia(durable, { ...target, ipa }, files), empty)
  }
  const unsafe = { ...durable, id: '../durable' }
  assert.deepEqual(selectMedia(unsafe, target, new Set([root + 'us/../durable.mp3'])), empty)
})

test('spelling approval or similar meaning cannot substitute for the spoken form', () => {
  for (const [w, form] of [['coloured', 'colored'], ['box', 'boxes'], ['hesitation', 'hesitated']]) {
    const entry = { id: w, w, us: '/a/', uk: '/a/', ex: [{ en: 'Try ' + w + '.' }] }
    const available = new Set(['us', 'uk', 'ex'].map(dir => root + dir + '/' + w + '.mp3'))
    const request = { form, sentence: 'Try ' + form + '.', ipa: { us: '/a/', uk: '/a/' } }
    assert.deepEqual(selectMedia(entry, request, available), empty)
  }
})

test('read as /red/ never borrows /riːd/ and ambiguous headwords need listening evidence', () => {
  const sentence = 'She read the letter yesterday.'
  const entry = { id: 'read', w: 'read', us: '/riːd/', uk: '/riːd/', ex: [{ en: sentence }] }
  const request = { form: 'read', sentence, ipa: { us: '/red/', uk: '/red/' } }
  const available = new Set(['us', 'uk', 'ex'].map(dir => root + dir + '/read.mp3'))
  assert.deepEqual(selectMedia(entry, request, available), empty)
  const ambiguous = { ...entry, us: '/riːd/, /red/' }
  assert.deepEqual(selectMedia(ambiguous, request, available), empty)
  const review = {
    kind: 'word', form: 'read', sentence, ipa: '/red/', accent: 'us',
    path: root + 'us/read.mp3', sourceId: 'fixture', approvedBy: 'fixture'
  }
  assert.equal(selectMedia(ambiguous, request, available, [review]).word.path, review.path)
  assert.deepEqual(selectMedia(entry, request, available, [review]), empty)
})

test('an inflected sentence needs its own review and cannot validate the headword audio', () => {
  const sentence = 'The dog jumped over a puddle beside the gate.'
  const entry = { id: 'jump', w: 'jump', us: '/dʒʌmp/', uk: '/dʒʌmp/', ex: [{ en: sentence }] }
  const available = new Set(['us', 'uk', 'ex'].map(dir => root + dir + '/jump.mp3'))
  const request = { form: 'jumped', sentence, ipa: { us: '/dʒʌmpt/', uk: '/dʒʌmpt/' } }
  assert.deepEqual(selectMedia(entry, request, available), empty)
  const review = {
    kind: 'sentence', form: 'jumped', sentence, ipa: '/dʒʌmpt/', accent: 'uk',
    path: root + 'ex/jump.mp3', sourceId: 'fixture', approvedBy: 'fixture'
  }
  const selected = selectMedia(entry, request, available, [review,
    { ...review, kind: 'word', path: root + 'uk/jump.mp3' }])
  assert.equal(selected.sentence.path, review.path)
  assert.equal(selected.word, null)
})

test('only explicitly approved, unambiguous and present supplements fill gaps', () => {
  const row = {
    kind: 'sentence', form: target.form, sentence: target.sentence, ipa: target.ipa.us,
    accent: 'us', path: 'supplements/e1.mp3', sourceId: 'fixture', approvedBy: 'fixture'
  }
  const available = new Set([...files, row.path])
  assert.equal(selectMedia(durable, target, available, [row]).sentence.source, 'word-atlas')
  assert.equal(selectMedia(null, target, available, [row]).sentence.path, row.path)
  assert.equal(selectMedia(null, target, available, [{ ...row, kind: 'word' }]).word.source, 'supplement')
  assert.deepEqual(selectMedia(null, target, files, [row]), empty)
  assert.deepEqual(selectMedia(null, target, available, [row, row]), empty)
  for (const patch of [
    { approvedBy: ' ' }, { sourceId: '' }, { accent: 'uk' }, { form: 'durably' },
    { sentence: target.sentence + '!' }, { ipa: '/wrong/' }, { path: root + 'ex/durable.mp3' }
  ]) {
    assert.deepEqual(selectMedia(null, target, available, [{ ...row, ...patch }]), empty)
  }
})

test('quotes delimit a word but an internal apostrophe or hyphen does not', () => {
  for (const quoted of ["'durable'", '‘durable’', '“durable”']) {
    const single = { ...target, sentence: 'Try ' + quoted + '.' }
    assert.equal(selectMedia(durable, single, files).word.accent, 'us')
    const repeated = { ...target, sentence: 'Is ' + quoted + ' the same as durable?' }
    assert.deepEqual(selectMedia(durable, repeated, files), empty)
  }
  for (const sentence of ['durable’s', "durable's", 'not’durable', 'non-durable']) {
    assert.deepEqual(selectMedia(durable, { ...target, sentence }, files), empty)
  }
})

test('a single supplement cannot be a word and a sentence or have conflicting readings', () => {
  const clip = {
    kind: 'sentence', form: target.form, sentence: target.sentence, ipa: target.ipa.us,
    accent: 'us', path: 'supplements/durable.mp3', sourceId: 'fixture', approvedBy: 'fixture'
  }
  const available = new Set([clip.path])
  for (const patch of [
    { kind: 'word' }, { form: 'boots' }, { sentence: 'It is durable.' },
    { accent: 'uk' }, { ipa: '/wrong/' }
  ]) {
    assert.deepEqual(selectMedia(null, target, available, [clip, { ...clip, ...patch }]), empty)
  }
  const word = { ...clip, kind: 'word' }
  const shared = selectMedia(null, target, available, [word, { ...word, sentence: 'It is durable.' }])
  assert.equal(shared.word.path, clip.path)
})

test('a word recording cannot back both pronunciations of use even across sentences', () => {
  const entry = { id: 'use', w: 'use', us: '/juːz/, /juːs/', uk: '/juːz/, /juːs/' }
  for (const accent of ['us', 'uk']) {
    const path = root + accent + '/use.mp3'
    const available = new Set([path])
    const verb = {
      kind: 'word', form: 'use', sentence: 'I use it.', ipa: '/juːz/',
      accent, path, sourceId: 'fixture', approvedBy: 'fixture'
    }
    const noun = { ...verb, sentence: 'What is its use?', ipa: '/juːs/' }
    for (const row of [verb, noun]) {
      const request = { form: row.form, sentence: row.sentence, ipa: { [accent]: row.ipa } }
      assert.equal(selectMedia(entry, request, available, [row]).word.path, path)
      assert.deepEqual(selectMedia(entry, request, available, [verb, noun]), empty)
    }
  }
  const conflict = {
    kind: 'word', form: 'durable', sentence: target.sentence, ipa: '/wrong/',
    accent: 'us', path: root + 'us/durable.mp3', sourceId: 'fixture', approvedBy: 'fixture'
  }
  assert.deepEqual(selectMedia(durable, target, new Set([conflict.path]), [conflict]), empty)
})
