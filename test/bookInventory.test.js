const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { cards } = require('../lib/legacySample')
const { content } = require('./fixtures/identity')
const { validateContent } = require('../lib/feed')
const { checksum, loadCatalog } = require('../scripts/word-atlas/catalog')
const { compile, freeze } = require('../scripts/book-inventory')
const { parseCandidates, readCandidates } = require('../scripts/book-inventory/ecdict')
const { ID_FILE } = require('../scripts/book-inventory/policy')
const lock = require('../docs/B04/freeze.json')

const catalog = loadCatalog()
const header = 'word,phonetic,definition,translation,pos,collins,oxford,tag,bnc,frq,exchange,detail,audio'
function generate(...rows) {
  return compile(rows.map(([text, bookId = 'cet6', exchange = ''], i) =>
    ({ text, bookId, record: i + 1, exchange })), catalog)
}

test('B04 counts CSV records, exact tags and quoted fields without importing definitions', () => {
  const csv = [header,
    'outside,,,,,,,cet60 xielts,,,,,',
    '"test, ""one""",,"two\nlines",,,,,ielts  cet6 ielts,,,,,',
    'next,,,,,,,ielts,,,0:next/1:s,,'
  ].join('\r\n')
  assert.deepEqual(parseCandidates(csv), [
    { text: 'test, "one"', record: 2, bookId: 'cet6', exchange: '' },
    { text: 'test, "one"', record: 2, bookId: 'ielts', exchange: '' },
    { text: 'next', record: 3, bookId: 'ielts', exchange: '0:next/1:s' }
  ])
  assert.throws(() => parseCandidates(header + '\nx,y'), /field count/)
  assert.throws(() => parseCandidates(header + '\n"unclosed'), /Malformed/)
  assert.throws(() => parseCandidates(header.replace('tag', 'tags')), /header/)
  assert.throws(() => readCandidates(ID_FILE), /checksum/)
})

test('B04 keeps A01 spelling and sense identities independently of source spelling and order', () => {
  const { lists, report } = generate(['COLOR'], [' colour '], ['colored', 'ielts'])
  const [color] = lists.union
  assert.equal(color.wordId, content.words[1].id)
  assert.equal(color.lemma, content.words[1].lemma)
  assert.equal(color.atlasId, 'colour')
  assert.deepEqual(color.senses.map(s => [s.id, s.role]), [['s2', 'primary'], ['s3', 'extension']])
  assert.deepEqual(lists.candidates.map(r => r.atlasMatch), [null, 'colour', null])
  assert.equal(lists.exclusions[0].reason, 'duplicate')
  assert.equal(lists.exclusions[0].keptRecord, 1)
  assert.deepEqual(color.members, [{ bookId: 'cet6', record: 1 }, { bookId: 'ielts', record: 3 }])
  assert.equal(report.candidateOverlapHeads, 0)
  assert.equal(report.overlap.words, 1)
  assert.equal(report.union.examples, 6)
})

test('B04 preserves all A04 references and never assigns the real Atlas null entry to a gap', () => {
  const { lists } = generate(...cards.map(card => [card.word]))
  for (const card of cards) {
    const word = lists.union.find(w => w.wordId === card.wordId)
    assert.equal(word.lemma, card.word)
    assert.ok(word.senses.find(s => s.id === card.senseId).legacyCards.includes(card.cardId))
  }
  assert.ok(catalog.entries.has('null'))
  const gaps = lists.union.filter(w => !w.atlasId)
  assert.deepEqual(gaps.map(w => w.lemma), ['sustain', 'deteriorate'])
  for (const { work } of gaps) {
    assert.equal(work.sourceImages + work.sourceUsAudio + work.sourceSentenceAudio + work.sourceExamples, 0)
    assert.equal(work.newSentenceAudioMin, 4)
  }
  assert.deepEqual(validateContent(), [])
})

test('B04 retains direct hits, pending and excluded reasons and avoids suffix-only merges', () => {
  const { lists, report } = generate(
    ['books', 'cet6', '0:book/1:s3'], ['Book'], ['book', 'ielts'],
    ['children'], ['child'], ['books', 'ielts'], ['Polish'], ['London'], ['coefficient'],
    ['missingform', 'ielts', '0:book/1:s'], ['chapterzzz'], ['  united   kingdom  ']
  )
  assert.deepEqual(lists.candidates.map(r => r.reason), [
    'source-plural', 'duplicate', 'atlas', 'inflection', 'duplicate', 'missing-sense',
    'case-or-acronym-review', 'proper-name', 'specialist-review', 'form-review', 'missing-sense', 'atlas'
  ])
  assert.equal(lists.candidates[3].atlasMatch, 'children')
  assert.equal(lists.candidates[3].wordId, lists.candidates[4].wordId)
  assert.equal(lists.candidates[6].status, 'pending')
  assert.equal(lists.candidates[7].status, 'excluded')
  assert.equal(report.pendingHeads, 5)
  assert.equal(report.union.words, 3)
  assert.equal(report.overlap.words, 1)
  assert.equal(report.candidateOverlapHeads, 2)
})

test('B04 budgets primary and extension contexts from distinct slots and leaves deferred slots out', () => {
  const { lists, report } = generate(['abandon'], ['practice'], ['practise', 'ielts'], ['ship'], ['rose'])
  const [abandon, practice, ship, rose] = lists.union
  assert.deepEqual(abandon.senses.map(s => s.role), ['primary', 'extension', 'deferred'])
  assert.equal(abandon.senses[1].collocation, 2)
  assert.equal(abandon.work.examples, 6)
  assert.equal(abandon.work.newSentenceAudioMin, 5)
  assert.equal(practice.work.primary, 2)
  assert.equal(practice.members.length, 2)
  assert.equal(ship.work.extension, 1)
  assert.equal(rose.senses[1].reason, 'different-lemma')
  assert.equal(report.union.examples, report.union.primary * 4 + report.union.extension * 2)
  assert.equal(report.union.sentenceAudio, report.union.examples)
  assert.equal(report.union.optionalImagesPerSense, report.union.primary + report.union.extension)
  assert.equal(report.union.wordAudioMin, lists.union.length)
})

test('B04 shares variant IDs across books and retains original hits and duplicate record links', () => {
  const rows = [
    ['jewellery'], ['jewelry', 'ielts'], ['gaol'], ['jail'], ['gaol', 'ielts'], ['jail', 'ielts'],
    ['inquiry'], ['enquiry', 'ielts'], ['inquiries', 'ielts', '0:inquiry/1:s']
  ]
  const { lists, report } = generate(...rows)
  assert.deepEqual(lists.union.map(w => w.atlasId), ['jewelry', 'jail', 'inquiry'])
  assert.equal(report.overlap.words, 3)
  assert.deepEqual(lists.exclusions.map(r => [r.record, r.keptRecord]), [[4, 3], [6, 5], [9, 8]])
  assert.deepEqual(lists.candidates.map(r => r.atlasMatch), rows.map(([w]) => w === 'inquiries' ? null : w))
  const ids = lists.union.map(w => w.wordId).sort()
  assert.deepEqual(generate(...rows.reverse()).lists.union.map(w => w.wordId).sort(), ids)
})

test('B04 follows plural sources to canonical spellings without erasing source gaps', () => {
  const pairs = [
    ['inquire', 'enquire'], ['cozy', 'cosy'], ['mould', 'mold'], ['waggon', 'wagon'],
    ['vitamine', 'vitamin'], ['cigaret', 'cigarette'], ['disc', 'disk'], ['accessary', 'accessory']
  ]
  const { lists, report } = generate(...pairs.flatMap(([alias, id]) => [[alias], [id, 'ielts']]),
    ['enquiries', 'cet6', '0:enquiry/1:s'], ['inquiry', 'ielts'], ['outwards'], ['outward', 'ielts'])
  assert.equal(report.overlap.words, pairs.length + 2)
  assert.equal(report.union.words, report.overlap.words)
  assert.equal(report.unmatchedHeads, pairs.length + 1)
  assert.deepEqual(lists.union.map(w => w.atlasId), [...pairs.map(([, id]) => id), 'inquiry', 'outward'])
  assert.equal(lists.union.find(w => w.atlasId === 'disk').senses[1].role, 'primary')
  assert.equal(lists.union.find(w => w.atlasId === 'outward').senses[2].role, 'primary')
})

test('B04 budgets an actual noun for source plurals and rejects chained inflections', () => {
  const bases = ['commercial', 'hit', 'human', 'major', 'study']
  const { lists } = generate(...bases.map(base => [
    base === 'study' ? 'studies' : base + 's', 'ielts', '0:' + base + '/1:s'
  ]), ['coloreds', 'ielts', '0:colored/1:s'], ['females', 'ielts', '0:female/1:s'])
  assert.deepEqual(lists.union.map(w => w.atlasId), bases)
  for (const word of lists.union) {
    const entry = catalog.entries.get(word.atlasId)
    assert.ok(word.senses.some((s, i) => s.role !== 'deferred' && entry.senses[i].pos === 'n.'))
  }
  assert.deepEqual(lists.exclusions.map(row => row.reason), ['form-review', 'form-review'])
})

test('B04 retains the conjunction provided and excludes the participle from the production budget', () => {
  const { lists } = generate(['provided'], ['provide'])
  const [provided] = lists.union
  assert.deepEqual(provided.senses.map(s => [s.role, s.reason]),
    [['primary', 'atlas-first'], ['deferred', 'different-lemma']])
  assert.equal(provided.work.examples, 4)
  assert.equal(provided.work.wordAudioPerSense, 1)
})

test('B04 screens specialist first senses before admission, including plural references', () => {
  const { lists, report } = generate(['neurosis'], ['delirium'], ['velocity'], ['distend'],
    ['coefficients', 'ielts', '0:coefficient/1:s'], ['medicine'])
  assert.deepEqual(lists.union.map(w => w.atlasId), ['medicine'])
  assert.equal(report.pendingHeads, 5)
  assert.ok(lists.exclusions.every(row => row.reason === 'specialist-review' && row.status === 'pending'))
})

test('B04 uses verb-specific collocations and defers unresolved part-of-speech matches', () => {
  const { lists } = generate(['graduate'], ['sponsor'], ['transition'], ['access'], ['jail'], ['anchor'])
  for (const [i, slot, example] of [
    [0, 2, 'graduate from university'], [1, 2, 'sponsor an event'],
    [3, 3, 'access information'], [4, 2, 'be jailed for fraud'], [5, 2, 'anchor a boat']
  ]) {
    const word = lists.union[i]
    const sense = word.senses[slot - 1]
    assert.equal(sense.role, 'extension')
    assert.equal(catalog.entries.get(word.atlasId).col[sense.collocation - 1].split('｜')[0], example)
  }
  const transition = lists.union[2].senses[1]
  assert.equal(transition.role, 'deferred')
  assert.equal(transition.reason, 'pos-review')
  assert.equal(transition.collocation, undefined)
})

test('B04 frozen counts reconcile without a network or a copy of the candidate source', () => {
  assert.equal(lock.review, 'unreviewed')
  assert.equal(lock.rights, 'pending')
  assert.deepEqual(lock.atlas, catalog.source)
  assert.equal(lock.identitiesSha256, checksum(fs.readFileSync(ID_FILE)))
  const [a, b] = lock.perBook
  assert.equal(lock.candidateHeads + lock.candidateOverlapHeads, a.candidates + b.candidates)
  for (const book of lock.perBook) {
    assert.equal(book.status.included, book.workload.words)
    assert.equal(book.status.included + book.status.pending + book.status.excluded, book.candidates)
  }
  for (const [key, value] of Object.entries(lock.union)) {
    assert.equal(value + lock.overlap[key], a.workload[key] + b.workload[key], key)
  }
  assert.equal(lock.lists['union.jsonl'].rows, lock.union.words)
  assert.equal(lock.lists['overlap.jsonl'].rows, lock.overlap.words)
  assert.equal(lock.lists['exclusions.jsonl'].rows + lock.lists['included.jsonl'].rows, a.candidates + b.candidates)
})

if (process.env.B04_ECDICT) {
  test('B04 full local replay reproduces every locked byte', () => {
    assert.deepEqual(freeze(process.env.B04_ECDICT).report, lock)
  })
}
