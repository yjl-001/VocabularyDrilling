const test = require('node:test')
const assert = require('node:assert/strict')
const { readBookIds, createBookSelection } = require('../lib/bookSelection')
const { createLearningRecords } = require('../lib/learningRecords')
const { buildLookupPool } = require('../lib/activeLookups')
const { createBooksPage } = require('../features/books/books')
const { sample } = require('../content/englishSample')
const freeze = require('../docs/B04/freeze.json')
const { bookSample } = require('./fixtures/bookSelection')

const BOTH = ['cet6', 'ielts']
const base = bookSample()

function session() {
  const entries = structuredClone(base.entries)
  const storage = {
    getStorageSync: key => entries.get(key),
    setStorageSync: (key, value) => entries.set(key, value),
    getStorageInfoSync: () => ({ keys: [...entries.keys()] })
  }
  const open = () => createLearningRecords(storage)
  const input = { content: structuredClone(base.content), inventory: structuredClone(base.inventory) }
  const load = () => ({ ...input, storage, records: open() })
  return { input, entries, storage, open, load, start: () => createBookSelection(load()) }
}

test('01 · B04 report, active coverage and current mastery are separate counts', () => {
  const { entries, start, storage } = session()
  assert.deepEqual(readBookIds(storage), BOTH)
  const selection = start()
  const { books, combined } = selection.initial
  assert.deepEqual(combined, { mastered: 2, total: 4, overlap: 1 })
  assert.deepEqual(books.map(book => [
    book.id, book.selected, book.candidates, book.included, book.total, book.mastered,
    book.excluded, book.pending, book.reasons.map(row => [row.key, row.count])
  ]), [
    ['cet6', true, 6, 3, 2, 1, 2, 1, [['duplicate', 1], ['proper-name', 1], ['case-or-acronym-review', 1]]],
    ['ielts', true, 5, 3, 3, 2, 1, 1, [['proper-name', 1], ['specialist-review', 1]]]
  ])
  assert.deepEqual(entries, base.entries)
})

test('01 · changing or reopening the selection preserves every record, schedule and position', () => {
  const { entries, open, start, storage } = session()
  open().saveSchedule({ senseId: 's5', reviewClock: { gaps: [['r03', 12]] } })
  open().savePosition({ contentVersion: 'test-only/books', index: 5 })
  const original = structuredClone(entries)
  for (const [ids, mastered, total, overlap] of [
    [['cet6'], 1, 2, 0], [BOTH, 2, 4, 1], [['ielts'], 2, 3, 0], [BOTH, 2, 4, 1]
  ]) {
    const saved = start().save(ids)
    assert.deepEqual(saved.combined, { mastered, total, overlap })
    assert.deepEqual(readBookIds(storage), ids)
    assert.deepEqual(start().initial, saved)
    assert.deepEqual(saved.books.filter(book => book.selected).map(book => book.id), ids)
    assert.equal(entries.size, original.size + 1)
    for (const [key, value] of original) assert.deepEqual(entries.get(key), value)
  }
})

test('15 · a pending query from the other book adds a revisit without changing any statistic', () => {
  const { start, input, open, storage } = session()
  const before = start().save(['cet6'])
  open().query('r01', {
    form: 'scarce', sentence: 'Clean water was scarce.', gloss: 'In short supply.',
    wordId: 'w4', senseId: 's5', exampleId: 'e1'
  })
  const pool = buildLookupPool(open(), input.content, { bookIds: readBookIds(storage) })
  assert.ok(pool.senses.some(row => row.senseId === 's5' && row.fromQuery && !row.fromBook))
  assert.deepEqual(start().initial, before)
  assert.ok(open().getInstance('r01').queries[0].pending)
})

test('the actual B04 draft budget cannot make the bookless D01 sample learnable', () => {
  const { load } = session()
  const { books, combined } = createBookSelection({ ...load(), content: sample, inventory: freeze }).initial
  assert.deepEqual(combined, { mastered: 0, total: 0, overlap: 0 })
  for (const [i, book] of books.entries()) {
    const source = freeze.perBook[i]
    assert.equal(book.candidates, source.candidates)
    assert.equal(book.included, source.status.included)
    assert.equal(book.total, 0)
    assert.equal(book.mastered, 0)
    assert.equal(book.reasons.reduce((sum, reason) => sum + reason.count, 0), book.candidates - book.included)
  }
})

test('a word needs all primary senses and only current evidence from the original release', () => {
  const { input, load, start } = session()
  const old = structuredClone(input.content)
  input.content.contentVersion = 'test-only/updated'
  input.content.spellingPolicies = []
  assert.equal(start().initial.combined.mastered, 0)
  const reopened = () => createBookSelection({ ...load(), previousPackages: [old] }).initial
  assert.equal(reopened().combined.mastered, 2)
  input.content.senses.push({ id: 'extra', wordId: 'w1', primary: false })
  assert.equal(reopened().combined.mastered, 2)
  input.content.senses.at(-1).primary = true
  assert.equal(reopened().combined.mastered, 1)
  assert.deepEqual(reopened().books.map(book => book.mastered), [0, 1])
})

test('clock rollback hides future attempts and policy changes without editing history', () => {
  const { input, load, storage, entries } = session()
  const previous = input.content
  const content = { ...previous, contentVersion: 'test-only/required', spellingPolicies: [] }
  createLearningRecords(storage, () => 9).expose('later', content, 'r01')
  const before = structuredClone(entries)
  const count = at => createBookSelection({
    ...load(), content, previousPackages: [previous], now: () => at
  }).initial.combined.mastered
  // The second choice for each exempt sense is exposed at 3/7 and submitted
  // at 4/8. At 9 a newer card reintroduces spelling for the first word.
  assert.deepEqual([3, 4, 7, 8, 9, 4].map(count), [0, 1, 1, 2, 1, 1])
  assert.deepEqual(entries, before)
})

test('reject mismatched inventory and invalid selections without overwriting stored values', () => {
  const { entries, start, input, storage } = session()
  const selection = start()
  for (const ids of [[], null, ['other'], ['cet6', 'cet6'], ['ielts', 'other']]) {
    assert.throws(() => selection.save(ids), /book selection/)
  }
  assert.deepEqual(entries, base.entries)
  input.content.books[0].sourceVersion = 'unknown'
  assert.throws(start, /version mismatch/)
  input.content.books[0].sourceVersion = input.inventory.books[0].sourceVersion
  input.inventory.perBook[0].candidates++
  assert.throws(start, /inventory/)
  for (const entry of [null, { storageVersion: 2 }, { storageVersion: 1, data: { bookIds: [] } }]) {
    assert.throws(() => readBookIds({ ...storage, getStorageSync: () => entry }), /book selection/)
  }
})

test('page guards the last book, keeps failed saves retryable and refreshes on return', () => {
  const { load, start, storage, entries } = session()
  const page = createBooksPage(load)
  page.setData = update => Object.assign(page.data, update)
  const select = id => page.toggleBook({ currentTarget: { dataset: { id } } })
  const write = storage.setStorageSync
  storage.setStorageSync = () => { throw new Error('full') }
  page.onShow()
  const initial = page.data.selection
  select('ielts')
  assert.match(page.data.message, /未保存/)
  assert.deepEqual(page.data.selection, initial)
  assert.deepEqual(entries, base.entries)
  storage.setStorageSync = write
  select('ielts')
  assert.equal(page.data.message, '')
  select('cet6')
  assert.match(page.data.message, /至少/)
  assert.deepEqual(page.data.selection.bookIds, ['cet6'])
  assert.deepEqual(readBookIds(storage), ['cet6'])
  start().save(['ielts'])
  page.onShow()
  assert.deepEqual(page.data.selection.bookIds, ['ielts'])
  const read = storage.getStorageSync
  storage.getStorageSync = () => { throw new Error('unavailable') }
  page.onShow()
  assert.equal(page.data.selection, null)
  assert.match(page.data.message, /重试/)
  storage.getStorageSync = read
  page.onShow()
  assert.equal(page.data.message, '')
  assert.deepEqual(page.data.selection.bookIds, ['ielts'])
})

test('a valid listening miss lowers both current book counts without clearing historical mastery', () => {
  const { makePackage } = require('./fixtures/validationPackage')
  const { buildProgressStages } = require('../lib/progressStages')
  const { input, storage, start } = session()
  const content = makePackage()
  const [{ id: wordId }] = content.words
  input.content = {
    ...content, books: input.inventory.books,
    memberships: BOTH.map(bookId => ({ wordId, bookId }))
  }
  let time = 0
  const records = createLearningRecords(storage, () => time++)
  for (const i of [0, 1, 2, 5, 6]) {
    const card = content.cards[i]
    if (i === 6) time += 86400000
    records.expose(card.id, content, card.id, card.candidates)
    if (i < 5) records.submit(card.id, { optionId: 'o0', correct: true })
    else {
      records.audio(card.id, { playbackId: 'p', kind: 'sentence', exampleId: card.exampleIds[0], played: true })
      records.submit(card.id, { blockIds: ['b3', 'b2'], correct: true })
    }
  }
  assert.deepEqual(start().initial.books.map(book => book.mastered), [1, 1])
  assert.equal(start().initial.combined.mastered, 1)
  const review = content.cards[5]
  records.expose('miss', content, review.id, review.candidates)
  records.audio('miss', { playbackId: 'r', kind: 'sentence', exampleId: review.exampleIds[0], played: true })
  records.submit('miss', { blockIds: ['b3', 'b4'], correct: false })
  assert.deepEqual(start().initial.books.map(book => book.mastered), [0, 0])
  assert.equal(start().initial.combined.mastered, 0)
  assert.ok(buildProgressStages(records.history()).everMasteredSenseIds.includes(review.senseId))
})

test('saving both books must read back the preference, even if a missing entry would default to both', () => {
  const { storage, entries, start, load } = session()
  const page = createBooksPage(load)
  page.setData = update => Object.assign(page.data, update)
  const addIelts = () => page.toggleBook({ currentTarget: { dataset: { id: 'ielts' } } })
  const write = storage.setStorageSync
  for (const failedWrite of [
    () => {}, key => entries.delete(key), key => write(key, ''),
    key => write(key, { storageVersion: 2, data: { bookIds: BOTH } }),
    key => write(key, { storageVersion: 1, data: { bookIds: ['ielts'] } })
  ]) {
    start().save(['cet6'])
    page.onShow()
    storage.setStorageSync = failedWrite
    addIelts()
    assert.match(page.data.message, /未保存/)
    assert.deepEqual(page.data.selection.bookIds, ['cet6'])
    storage.setStorageSync = write
    addIelts()
    assert.equal(page.data.message, '')
    assert.deepEqual(page.data.selection.bookIds, BOTH)
    assert.deepEqual(start().initial.bookIds, BOTH)
  }
})

test('members need a unique active book with the exact inventory source and a valid primary word', () => {
  for (const change of [
    pack => { pack.books = [] },
    pack => pack.books.pop(),
    pack => pack.books.push({ ...pack.books[0] }),
    pack => { pack.books[0].sourceId = 'different' },
    pack => { pack.books[0].sha256 = '0'.repeat(64) },
    pack => { pack.memberships[0] = { bookId: 'cet6', text: 'durable' } },
    pack => { pack.memberships[0].wordId = 'missing' },
    pack => pack.memberships.push({ ...pack.memberships[0] }),
    pack => { pack.senses[0].primary = false }
  ]) {
    const { input, start, entries } = session()
    change(input.content)
    assert.throws(start, /book|membership/i)
    assert.deepEqual(entries, base.entries)
  }
  const { input, start } = session()
  input.content.books.pop()
  delete input.content.books[0].sha256
  input.content.memberships = input.content.memberships.filter(row => row.bookId === 'cet6')
  const { books, combined } = start().initial
  assert.deepEqual(books.map(book => book.total), [2, 0])
  assert.deepEqual(combined, { total: 2, mastered: 1, overlap: 0 })
})
