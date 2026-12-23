// Synthetic exam membership and learning history. No external candidate file
// or sample edits. Exercise B04's actual normalization and exclusion rules.
const { sample } = require('../../content/englishSample')
const { createLearningRecords } = require('../../lib/learningRecords')
const { loadCatalog } = require('../../scripts/word-atlas/catalog')
const { compile } = require('../../scripts/book-inventory')

function bookSample() {
  const candidates = {
    cet6: ['durable', 'subtle', 'color', 'colour', 'London', 'Polish'],
    ielts: ['durable', 'scarce', 'feasible', 'London', 'coefficient']
  }
  const rows = Object.entries(candidates).flatMap(([bookId, texts]) =>
    texts.map(text => ({ text, bookId, exchange: '' })))
  const { report, lists } = compile(rows.map((row, i) => ({ ...row, record: i + 1 })), loadCatalog())
  const active = new Set(sample.words.map(word => word.id))
  const memberships = lists.included.filter(row => active.has(row.wordId))
    .map(({ wordId, bookId }) => ({ wordId, bookId }))
  const content = {
    ...sample, contentVersion: 'test-only/books', books: report.books, memberships,
    spellingPolicies: [
      { wordId: 'w1', senseId: 's1', mode: 'exempt', reviewIds: ['test-only'] },
      { wordId: 'w4', senseId: 's5', mode: 'exempt', reviewIds: ['test-only'] }
    ]
  }
  const entries = new Map()
  const storage = {
    getStorageSync: key => entries.get(key),
    setStorageSync: (key, value) => entries.set(key, value),
    getStorageInfoSync: () => ({ keys: [...entries.keys()] })
  }
  let time = 0
  const records = createLearningRecords(storage, () => ++time)
  for (const id of ['u01', 'r01', 'u03', 'r03']) {
    const card = content.cards.find(row => row.id === id)
    records.expose(id, content, id)
    records.submit(id, { optionId: card.question.correctOptionId, correct: true })
  }
  return { storage, records, content, inventory: report, entries }
}

module.exports = { bookSample }
