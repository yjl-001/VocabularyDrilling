const { buildWordPool } = require('./wordPool')
const { buildProgressStages } = require('./progressStages')

const KEY = 'english_nativer_preferences:books'
const BOOK_IDS = ['cet6', 'ielts']
const REASONS = [
  ['duplicate', '同表重复'],
  ['proper-name', '纯专名'],
  ['missing-sense', '词义待补'],
  ['form-review', '词形待核'],
  ['case-or-acronym-review', '大小写或缩写待核'],
  ['specialist-review', '专业用法待核']
]

function checkedIds(ids) {
  if (!Array.isArray(ids)) throw new Error('Missing book selection')
  const selected = BOOK_IDS.filter(id => ids.includes(id))
  if (!selected.length || selected.length !== ids.length) throw new Error('Invalid book selection')
  return selected
}

// Only a missing preference means first launch. Never repair an unreadable
// preference by silently writing both books over it.
function readBookIds(storage) {
  const entry = storage.getStorageSync(KEY)
  if (entry === undefined || entry === '') return BOOK_IDS.slice()
  if (entry?.storageVersion !== 1) throw new Error('Unreadable book selection')
  return checkedIds(entry.data?.bookIds)
}

function inventoryStats({ candidates, status, reasons }) {
  const { included = 0, excluded = 0, pending = 0 } = status
  const details = REASONS.map(([key, label]) => ({ key, label, count: reasons[key] ?? 0 }))
  const counts = [candidates, included, excluded, pending, ...details.map(row => row.count)]
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0) ||
      candidates !== included + excluded + pending ||
      excluded !== details[0].count + details[1].count ||
      pending !== details.slice(2).reduce((sum, row) => sum + row.count, 0)) {
    throw new Error('Inconsistent book inventory')
  }
  return { candidates, included, excluded, pending, reasons: details.filter(row => row.count) }
}

// Replay all evidence once per page visit, before filtering to either book.
// C07 saves retry gaps by instance on the original sense schedule.
function currentMastery(records, packages, at) {
  if (!Number.isSafeInteger(at) || at < 0) throw new Error('Invalid selection time')
  // A clock rollback may leave a visible card whose answer is still in the
  // future. Preserve its exposure and all undated legacy history.
  const history = records.history()
    .filter(row => row.exposedAt == null || row.exposedAt <= at)
    .map(row => row.attempt?.submittedAt > at ? { ...row, attempt: null } : row)
  const minCardsByInstance = new Map()
  for (const senseId of new Set(history.map(row => row.question.senseId))) {
    const gaps = records.getSchedule(senseId)?.reviewClock?.gaps ?? []
    for (const [instanceId, gap] of gaps) minCardsByInstance.set(instanceId, gap)
  }
  return buildProgressStages(history, { packages, minCardsByInstance }).masteredSenseIds
}

// B04 describes the candidate inventory. Only A01 memberships in the active
// learning package supply denominators. A lookup is never a membership.
function createBookSelection({ storage, content, records, inventory, previousPackages = [], now = Date.now }) {
  const bookIds = readBookIds(storage)
  checkedIds(inventory.books.map(book => book.id))
  const sources = new Map(inventory.books.map(book => [book.id, book.sourceVersion]))
  for (const book of content.books) {
    if (sources.get(book.id) !== book.sourceVersion) throw new Error('Book version mismatch')
  }
  const masteredSenseIds = currentMastery(records, [...previousPackages, content], now())
  const pool = buildWordPool({ ...content, books: inventory.books }, { masteredSenseIds })
  const books = BOOK_IDS.map(id => {
    const { mastered, total } = pool.perBook.find(book => book.id === id)
    const stats = inventoryStats(inventory.perBook.find(book => book.id === id))
    if (total > stats.included) throw new Error('Book exceeds inventory')
    return { id, name: id === 'cet6' ? '大学英语六级' : '雅思', mastered, total, ...stats }
  })

  function view(ids) {
    const both = ids.length === 2
    const { mastered, total } = both ? pool.combined : books.find(book => book.id === ids[0])
    return {
      bookIds: ids,
      books: books.map(book => ({ ...book, selected: ids.includes(book.id) })),
      combined: { mastered, total, overlap: both ? pool.overlapWordIds.length : 0 }
    }
  }

  return {
    initial: view(bookIds),
    save(ids) {
      const selected = checkedIds(ids)
      storage.setStorageSync(KEY, { storageVersion: 1, data: { bookIds: selected } })
      return view(selected)
    }
  }
}

module.exports = { createBookSelection, readBookIds }
