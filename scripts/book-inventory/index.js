const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { buildWordPool, normalizeWord } = require('../../lib/wordPool')
const { LEGACY_VERSION } = require('../../lib/legacySample')
const { loadCatalog, checksum } = require('../word-atlas/catalog')
const { BOOKS, readCandidates } = require('./ecdict')
const { ID_FILE, indexSources, resolveForm } = require('./policy')

function countBy(rows, key) {
  const groups = Map.groupBy(rows, row => row[key])
  return Object.fromEntries([...groups].map(([id, group]) => [id, group.length]))
}

function estimate(word, catalog) {
  const { primary = 0, extension = 0, deferred = 0 } = countBy(word.senses, 'role')
  const examples = primary * 4 + extension * 2
  const entry = catalog.entries.get(word.atlasId)
  const sourceExamples = entry?.ex.length ?? 0
  const media = suffix => Number(Boolean(entry) && catalog.media.has('public/atlas/' + suffix))
  const audio = kind => media('audio/' + kind + '/' + word.atlasId + '.mp3')
  const sourceSentenceAudio = audio('ex') + audio('ex2')
  return {
    primary, extension, deferred, examples,
    wordAudioMin: 1, wordAudioPerSense: primary + extension, sentenceAudio: examples,
    optionalImagesPerSense: primary + extension, sourceExamples, sourceSentenceAudio,
    sourceUsAudio: audio('us'), sourceImages: media('img/' + word.atlasId + '.webp'),
    newExamplesMin: examples - sourceExamples, newSentenceAudioMin: examples - sourceSentenceAudio
  }
}

function summarize(words) {
  const totals = { words: words.length }
  for (const { work } of words) {
    for (const [name, value] of Object.entries(work)) totals[name] = (totals[name] ?? 0) + value
  }
  return totals
}

function compile(candidates, catalog) {
  const sources = indexSources(catalog.entries)
  const rows = candidates.map(({ record, bookId, text, exchange }) => ({
    record, bookId, text, ...resolveForm({ text, exchange }, sources)
  }))
  const words = [...sources.words.values()]
  const pool = buildWordPool({
    books: BOOKS, words: words.map(w => ({ id: w.wordId, lemma: w.lemma })),
    forms: rows.filter(r => r.wordId && normalizeWord(r.text) !== normalizeWord(sources.words.get(r.wordId).lemma)),
    senses: words.flatMap(w => w.senses.filter(s => s.role !== 'deferred')
      .map(s => ({ id: s.id, wordId: w.wordId, primary: s.role === 'primary' })))
  }, { candidates: rows })

  const excluded = new Map(pool.exclusions.map(r => [r.bookId + '/' + r.record, r.reason]))
  const first = new Map()
  for (const row of rows) {
    const reason = excluded.get(row.bookId + '/' + row.record)
    const pair = row.bookId + '/' + row.wordId
    row.reason = reason ?? row.basis
    if (reason === 'duplicate') row.keptRecord = first.get(pair)
    if (!reason) first.set(pair, row.record)
    row.status = !reason ? 'included' : reason === 'duplicate' || reason === 'proper-name' ? 'excluded' : 'pending'
  }
  const included = rows.filter(row => row.status === 'included')
  const exclusions = rows.filter(row => row.status !== 'included')
  const gaps = rows.filter(row => !row.atlasMatch)
  const memberships = Map.groupBy(included, row => row.wordId)
  const union = pool.wordIds.map(id => {
    const word = sources.words.get(id)
    const members = memberships.get(id).map(({ bookId, record }) => ({ bookId, record }))
    return { ...word, members, work: estimate(word, catalog) }
  })
  const overlap = union.filter(w => w.members.length === BOOKS.length)
  assert.equal(pool.overlapWordIds.length, overlap.length)
  assert.equal(pool.memberships.length, included.length)
  assert.equal(included.length, union.length + overlap.length)
  const perBook = pool.perBook.map(({ id, total, candidates }) => {
    const items = rows.filter(r => r.bookId === id)
    const admitted = union.filter(w => w.members.some(m => m.bookId === id))
    assert.equal(admitted.length, total)
    return {
      id, candidates, atlasMatches: items.filter(r => r.atlasMatch).length,
      status: countBy(items, 'status'), reasons: countBy(items, 'reason'), workload: summarize(admitted)
    }
  })
  const uniqueHeads = items => new Set(items.map(r => normalizeWord(r.text))).size
  const byHead = Map.groupBy(rows, r => normalizeWord(r.text))
  const candidateOverlap = [...byHead.values()].filter(group =>
    new Set(group.map(r => r.bookId)).size === BOOKS.length)
  return {
    report: {
      scope: 'personal-unofficial-draft', rights: 'pending', review: 'unreviewed',
      books: BOOKS, atlas: catalog.source, legacy: LEGACY_VERSION,
      identitiesSha256: checksum(fs.readFileSync(ID_FILE)), perBook,
      candidateHeads: byHead.size, candidateOverlapHeads: candidateOverlap.length,
      unmatchedHeads: uniqueHeads(gaps),
      pendingHeads: uniqueHeads(rows.filter(r => r.status === 'pending')),
      overlap: summarize(overlap), union: summarize(union)
    },
    lists: { candidates: rows, candidateOverlap, included, exclusions, gaps, overlap, union }
  }
}

function freeze(file) {
  const { report, lists } = compile(readCandidates(file), loadCatalog())
  const files = {}
  report.lists = {}
  for (const [name, items] of Object.entries(lists)) {
    const filename = name + '.jsonl'
    files[filename] = items.map(item => JSON.stringify(item) + '\n').join('')
    report.lists[filename] = { rows: items.length, sha256: checksum(files[filename]) }
  }
  return { report, files }
}

if (require.main === module) {
  const [, , file, output] = process.argv
  if (!file || !output) throw new Error('Usage: node scripts/book-inventory <ecdict.csv> <new-private-directory>')
  const { report, files } = freeze(file)
  assert.deepEqual(report, require('../../docs/B04/freeze.json'), 'B04 freeze mismatch')
  fs.mkdirSync(output, { mode: 0o700 })
  files['freeze.json'] = JSON.stringify(report, null, 2) + '\n'
  for (const [name, bytes] of Object.entries(files)) {
    fs.writeFileSync(path.join(output, name), bytes, { flag: 'wx', mode: 0o600 })
  }
  console.log(report.union)
}

module.exports = { compile, freeze }
