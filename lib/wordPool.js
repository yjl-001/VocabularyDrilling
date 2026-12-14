// Normalize lookup text only. Stable IDs and the original source text stay intact.
function normalizeWord(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

function indexWords({ words, forms, senses }) {
  const aliases = new Map()
  const primary = new Map()
  function register(text, wordId) {
    const key = normalizeWord(text)
    if (!aliases.has(key)) aliases.set(key, new Set())
    aliases.get(key).add(wordId)
  }

  for (const { id, lemma } of words) {
    primary.set(id, [])
    register(lemma, id)
  }
  for (const { wordId, text } of forms) register(text, wordId)
  for (const sense of senses) {
    if (sense.primary) primary.get(sense.wordId).push(sense.id)
  }
  return { aliases, primary }
}

// A reviewed ID can disambiguate a shared form, but cannot override a mismatch.
/**
 * @typedef {{bookId: string, text?: string, wordId?: string, exclusionReason?: string}} Candidate
 * @param {Candidate} row
 * @param {ReturnType<typeof indexWords>} index
 */
function resolveCandidate({ wordId, text, exclusionReason }, { aliases, primary }) {
  if (exclusionReason?.trim()) return { reason: exclusionReason }
  if (text !== undefined) {
    const key = normalizeWord(text)
    if (!key) return { reason: 'empty' }
    const matches = aliases.get(key)
    if (!matches) return { reason: 'unknown-form' }
    if (wordId === undefined) {
      if (matches.size !== 1) return { reason: 'ambiguous-form' }
      wordId = matches.values().next().value
    }
    if (!matches.has(wordId)) return { reason: 'form-mismatch' }
  }
  if (!primary.has(wordId)) return { reason: 'unknown-word' }
  if (!primary.get(wordId).length) return { reason: 'missing-primary' }
  return { wordId }
}

/**
 * Use A01 memberships by default. When importing, candidates replace them
 * with source rows {bookId, text, wordId?, exclusionReason?}. Each row
 * counts once before normalization. Denominators count distinct admitted IDs.
 * Pass current mastered IDs and pending queried senses as independent inputs.
 * This projection never owns or removes learning history.
 * @param {import('./contentIdentity').ContentPackage} content
 * @param {{bookIds?: string[], masteredSenseIds?: string[], querySenseIds?: string[],
 * candidates?: Candidate[]}} [options]
 */
function buildWordPool(content, options = {}) {
  const books = new Map(content.books.map(book => [book.id, { book, words: new Set(), candidates: 0 }]))
  const selected = new Set(options.bookIds ?? books.keys())
  if (!selected.size) throw new Error('Select at least one book')
  for (const id of selected) {
    if (!books.has(id)) throw new Error(`Unknown book: ${id}`)
  }

  const index = indexWords(content)
  const memberships = []
  const exclusions = []
  const selectedWords = new Set()
  const overlap = new Set()
  for (const row of options.candidates ?? content.memberships) {
    const { bookId } = row
    const entry = books.get(bookId)
    if (!entry) throw new Error(`Unknown book: ${bookId}`)
    entry.candidates++
    const { wordId, reason } = resolveCandidate(row, index)
    if (reason || entry.words.has(wordId)) {
      exclusions.push({ ...row, reason: reason || 'duplicate' })
      continue
    }
    entry.words.add(wordId)
    memberships.push({ bookId, wordId })
    if (selected.has(bookId)) {
      if (selectedWords.has(wordId)) overlap.add(wordId)
      selectedWords.add(wordId)
    }
  }

  const mastered = new Set(options.masteredSenseIds)
  function counts(words) {
    let masteredCount = 0
    for (const id of words) {
      if (index.primary.get(id).every(senseId => mastered.has(senseId))) masteredCount++
    }
    return { total: words.size, mastered: masteredCount }
  }

  // A query adds only that sense to the learning pool, without enrolling
  // its word or other meanings. Unresolved queries remain with the caller.
  const queries = new Set(options.querySenseIds)
  const senses = []
  for (const { id, wordId, primary } of content.senses) {
    const fromBook = selectedWords.has(wordId)
    const fromQuery = queries.has(id)
    if (fromBook || fromQuery) senses.push({ wordId, senseId: id, primary, fromBook, fromQuery })
  }

  return {
    memberships,
    exclusions,
    wordIds: [...selectedWords],
    overlapWordIds: [...overlap],
    senses,
    perBook: Array.from(books.values(), ({ book, words, candidates }) => ({
      ...book, candidates, ...counts(words)
    })),
    combined: counts(selectedWords)
  }
}

module.exports = { normalizeWord, buildWordPool }
