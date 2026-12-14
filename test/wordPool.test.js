const test = require('node:test')
const assert = require('node:assert/strict')
const { buildWordPool, normalizeWord } = require('../lib/wordPool')
const { content } = require('./fixtures/identity')

test('forms, case and spacing resolve only through registered aliases', () => {
  const data = structuredClone(content)
  data.words.push({ id: 'w3', lemma: 'take off' })
  data.senses.push({ id: 's4', wordId: 'w3', primary: true })
  const rows = [' Color ', 'COLOUR', 'colored', '  Take\t OFF ', 'colors', '  ']
  const pool = buildWordPool(data, {
    candidates: rows.map(text => ({ bookId: 'cet6', text }))
  })
  assert.equal(normalizeWord('  TaKe\n off '), 'take off')
  assert.deepEqual(pool.wordIds, ['w2', 'w3'])
  assert.deepEqual(pool.exclusions.map(x => [x.text, x.reason]), [
    ['COLOUR', 'duplicate'], ['colored', 'duplicate'], ['colors', 'unknown-form'], ['  ', 'empty']
  ])
  assert.deepEqual(pool.perBook[0], { ...content.books[0], candidates: 6, total: 2, mastered: 0 })
})

test('review exclusions, ambiguous forms and missing primary senses are traceable', () => {
  const data = structuredClone(content)
  data.forms.push({ id: 'f5', wordId: 'w1', text: 'colored', locale: 'en' })
  data.words.push({ id: 'w3', lemma: 'other' })
  data.senses.push({ id: 's4', wordId: 'w3', primary: false })
  const candidates = [
    { text: 'London', exclusionReason: 'proper noun' },
    { text: 'colored' }, { text: 'colored', wordId: 'w2' },
    { text: 'durable', wordId: 'w2' }, { wordId: 'unknown' }, { text: 'other' }
  ].map(row => ({ ...row, bookId: 'ielts' }))
  const pool = buildWordPool(data, { candidates })
  assert.deepEqual(pool.memberships, [{ bookId: 'ielts', wordId: 'w2' }])
  assert.deepEqual(pool.exclusions.map(x => x.reason), [
    'proper noun', 'ambiguous-form', 'form-mismatch', 'unknown-word', 'missing-primary'
  ])
  assert.deepEqual(pool.exclusions[0], { ...candidates[0], reason: 'proper noun' })
})

test('one word per selected union, with independent book numerators and denominators', () => {
  const pool = buildWordPool(content, { masteredSenseIds: ['s1', 's3'] })
  assert.deepEqual(pool.memberships, content.memberships)
  assert.deepEqual(pool.perBook, [
    { ...content.books[0], candidates: 1, total: 1, mastered: 1 },
    { ...content.books[1], candidates: 2, total: 2, mastered: 1 }
  ])
  assert.deepEqual(pool.combined, { total: 2, mastered: 1 })
  assert.deepEqual(pool.wordIds, ['w1', 'w2'])
  assert.deepEqual(pool.overlapWordIds, ['w1'])
  assert.deepEqual(pool.senses.map(s => s.senseId), ['s1', 's2', 's3'])
  assert.deepEqual(buildWordPool(content, {
    bookIds: ['ielts', 'cet6', 'cet6'], masteredSenseIds: ['s1', 's3']
  }), pool)
})

test('switching books changes only the selection and preserves historical evidence', () => {
  const data = structuredClone(content)
  const history = { masteredSenseIds: ['s2'], attempts: [{ senseId: 's2', correct: true }] }
  const before = structuredClone(history)
  const choose = id => buildWordPool(data, { bookIds: [id], masteredSenseIds: history.masteredSenseIds })
  const initial = choose('ielts')
  assert.deepEqual(initial.combined, { total: 2, mastered: 1 })
  const other = choose('cet6')
  assert.deepEqual(other.combined, { total: 1, mastered: 0 })
  assert.deepEqual(other.wordIds, ['w1'])
  assert.deepEqual(other.overlapWordIds, [])
  assert.deepEqual(other.perBook, initial.perBook)
  assert.deepEqual(choose('ielts'), initial)
  assert.deepEqual(history, before)
  assert.deepEqual(data, content)
})

test('all primary senses are required, optional senses do not count toward mastery', () => {
  const data = structuredClone(content)
  data.senses.push({ id: 's4', wordId: 'w2', primary: true })
  const mastered = ids => buildWordPool(data, { masteredSenseIds: ids }).combined.mastered
  assert.equal(mastered(['s2', 's3']), 0)
  assert.equal(mastered(['s2', 's4']), 1)
})

test('query origin merges by sense without adding a word to the selected denominator', () => {
  const options = { bookIds: ['cet6'], masteredSenseIds: ['s1', 's2'] }
  const before = buildWordPool(content, options)
  const after = buildWordPool(content, { ...options, querySenseIds: ['s1', 's3', 's3'] })
  assert.deepEqual(after.senses, [
    { wordId: 'w1', senseId: 's1', primary: true, fromBook: true, fromQuery: true },
    { wordId: 'w2', senseId: 's3', primary: false, fromBook: false, fromQuery: true }
  ])
  for (const key of ['memberships', 'wordIds', 'overlapWordIds', 'perBook', 'combined']) {
    assert.deepEqual(after[key], before[key])
  }
})

test('book selection must include at least one known book and no unknown books', () => {
  assert.throws(() => buildWordPool(content, { bookIds: [] }), /at least one/)
  assert.throws(() => buildWordPool(content, { bookIds: ['ielts', 'unknown'] }), /Unknown book/)
  assert.throws(() => buildWordPool(content, { candidates: [{ bookId: 'unknown' }] }), /Unknown book/)
})
