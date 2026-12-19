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
