const { buildProgressStages } = require('./progressStages')
const { createReviewClock } = require('./reviewClock')
const { buildWordPool } = require('./wordPool')

// Local calendar boundaries also work on 23-hour and 25-hour days. The
// listening deadline itself is still the elapsed-time deadline from C07.
function weekEnding(at) {
  const date = new Date(at)
  const midnight = offset => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime()
  return Array.from({ length: 7 }, (_, index) => ({
    start: midnight(index - 6), end: midnight(index - 5),
    added: new Set(), regained: new Set()
  }))
}

// A word has to meet every primary sense at the same time. The latest
// state of each sense alone cannot reconstruct losses or earlier recoveries.
function tallyHistory(days, selected, words, changes) {
  const active = new Set()
  const mastered = new Set()
  const historical = new Set()
  const added = new Set()
  const regained = new Set()
  let cursor = 0
  for (const day of days) {
    while (cursor < changes.length && changes[cursor].at < day.end) {
      const { wordId, senseId, at, mastered: gained } = changes[cursor++]
      const word = words.get(wordId)
      if (!selected.has(wordId) || !word?.senses.some(sense => sense.senseId === senseId)) continue
      if (gained) active.add(senseId)
      else active.delete(senseId)
      if (!word.senses.every(sense => active.has(sense.senseId))) {
        mastered.delete(wordId)
        continue
      }
      if (mastered.has(wordId)) continue
      if (at >= day.start) {
        const recovery = historical.has(wordId)
        const daily = recovery ? day.regained : day.added
        const weekly = recovery ? regained : added
        daily.add(wordId)
        weekly.add(wordId)
      }
      mastered.add(wordId)
      historical.add(wordId)
    }
    day.mastered = mastered.size
    day.historical = historical.size
    day.added = [...day.added]
    day.regained = [...day.regained]
  }
  return { historical: [...historical], added: [...added], regained: [...regained] }
}

function groupWords(content, stages, plans, history) {
  const latest = new Map()
  for (const { question, attempt } of history) {
    const at = attempt?.submittedAt
    if (Number.isSafeInteger(at) && at > (latest.get(question.senseId) ?? -1)) {
      latest.set(question.senseId, at)
    }
  }
  const states = new Map(stages.senses.map(row => [row.senseId, row]))
  const due = new Map(plans.map(plan => [plan.senseId, plan.dueAt]))
  const words = new Map(content.words.map(({ id, lemma }) => [id, { id, lemma, senses: [] }]))
  for (const { id, wordId, primary, definition } of content.senses) {
    if (!primary) continue
    const state = states.get(id)
    if (state.wordId !== wordId) throw new Error('Changed primary sense owner')
    words.get(wordId).senses.push({
      ...state, definition, lastAttemptAt: latest.get(id) ?? null, dueAt: due.get(id) ?? null
    })
  }
  return words
}

// Match F01's two selectable books even when the active release contains
// just one or none. A missing book can contribute zero words only.
function withBookInventory(content, inventory) {
  const books = inventory?.books
  const present = value => typeof value === 'string' && value.trim()
  if (!Array.isArray(books) || books.length !== 2) throw new Error('Invalid book inventory')
  const sources = new Map(books.map(book => [book.id, book]))
  for (const id of ['cet6', 'ielts']) {
    const source = sources.get(id)
    if (!present(source?.sourceId) || !present(source.sourceVersion)) throw new Error('Invalid book inventory')
  }
  const active = new Set()
  for (const book of content.books) {
    const source = sources.get(book.id)
    if (active.has(book.id) || !source || book.sourceId !== source.sourceId ||
        book.sourceVersion !== source.sourceVersion ||
        (book.sha256 !== undefined && book.sha256 !== source.sha256)) {
      throw new Error('Book source mismatch')
    }
    active.add(book.id)
  }
  if (content.memberships.some(row => !active.has(row.bookId) || !present(row.wordId))) {
    throw new Error('Invalid active membership')
  }
  return { ...content, books }
}

// Read one snapshot for both the clock and C04. Project over the current
// membership, retaining the original releases and retry gaps for scoring.
function buildProgressReport({ content, records, bookIds, inventory, previousPackages = [], config, now = Date.now }) {
  if (inventory !== undefined) {
    if (bookIds !== undefined && (!Array.isArray(bookIds) || new Set(bookIds).size !== bookIds.length)) {
      throw new Error('Invalid book selection')
    }
    content = withBookInventory(content, inventory)
  }
  const at = now()
  // If the device clock moved backwards, a future answer must not appear
  // in today's totals while being absent from the chart and history.
  const history = records.history()
    .filter(row => row.exposedAt == null || row.exposedAt <= at)
    .map(row => row.attempt?.submittedAt > at ? { ...row, attempt: null } : row)
  const clock = createReviewClock({
    history: () => history, getSchedule: id => records.getSchedule(id)
  }, content, { previousPackages, config, now: () => at })
  const { plans, minCardsByInstance } = clock.snapshot()
  const stages = buildProgressStages(history, {
    senses: content.senses, packages: [...previousPackages, content],
    minCardsByInstance, includeMasteryTransitions: true
  })
  const words = groupWords(content, stages, plans, history)
  const { perBook, memberships, wordIds, overlapWordIds, exclusions } = buildWordPool(content, {
    bookIds, masteredSenseIds: stages.masteredSenseIds
  })
  if (inventory && exclusions.length) throw new Error('Invalid active membership')
  const days = weekEnding(at)
  const today = days[6]
  const groups = {
    ...tallyHistory(days, new Set(wordIds), words, stages.masteryTransitions),
    total: wordIds, mastered: [], seen: [], meaning: [], usage: [], soundForm: [],
    pendingReview: [], reinforcement: [], dueToday: []
  }
  for (const id of wordIds) {
    const { senses } = words.get(id)
    if (senses.every(row => row.masteredAt !== null)) groups.mastered.push(id)
    if (senses.some(row => row.stage !== 'unseen')) groups.seen.push(id)
    if (senses.every(row => row.meaning)) groups.meaning.push(id)
    if (senses.every(row => row.usage)) groups.usage.push(id)
    const required = senses.filter(row => row.soundFormRequired)
    if (required.length && required.every(row => row.soundForm.length === 2)) groups.soundForm.push(id)
    if (senses.some(row => row.stage === 'pendingReview')) groups.pendingReview.push(id)
    if (senses.some(row => row.needsReinforcement)) groups.reinforcement.push(id)
    if (senses.some(({ dueAt }) => dueAt !== null && dueAt >= today.start && dueAt < today.end)) {
      groups.dueToday.push(id)
    }
  }
  const books = perBook.map(({ id, total, mastered }) => {
    const key = 'book-' + id
    groups[key] = memberships.filter(row => row.bookId === id).map(row => row.wordId)
      .filter(wordId => words.get(wordId).senses.every(row => row.masteredAt !== null))
    return { id, total, mastered, key, selected: !bookIds || bookIds.includes(id) }
  })
  return { groups, books, words, days, overlap: overlapWordIds.length }
}

module.exports = { buildProgressReport }
