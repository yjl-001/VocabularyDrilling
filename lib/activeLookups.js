const { buildWordPool } = require('./wordPool')

// The caller passes the token or option allowed by the prompt's lookup guard.
// During replay, taps may open a gloss without requesting practice.
function recordLookup(records, content, instanceId, { trigger, view, entry, exampleId, optionId }) {
  if (trigger !== 'tap' || view !== 'current' || !entry) return null

  const { question } = records.getInstance(instanceId) || {}
  const card = content.cards.find(item => item.id === question?.cardId)
  const example = content.examples.find(item => item.id === exampleId)
  if (!card || question.contentVersion !== content.contentVersion ||
      question.questionVersion !== card.questionVersion || !example ||
      !question.exampleIds.includes(exampleId)) throw new Error('Mismatched lookup source')

  // Resolve only the authored sense in this sentence or option. A surface
  // form alone cannot identify a meaning, even if one meaning is primary.
  const matches = item => item.gloss === entry.gloss && item.senseId === entry.senseId
  const allowed = optionId == null
    ? example.lookups.some(item => matches(item) && example.text.slice(item.start, item.end) === entry.text)
    : card.question.options?.some(item => item.id === optionId && matches(item) && item.label === entry.text)
  if (!allowed) throw new Error('Mismatched lookup entry')
  const senses = entry.senseId == null ? [] : content.senses.filter(item => item.id === entry.senseId)
  if (entry.senseId != null && senses.length !== 1) throw new Error('Invalid lookup sense')
  const [sense] = senses

  return records.query(instanceId, {
    exampleId, optionId, form: entry.text, sentence: example.text, gloss: entry.gloss,
    wordId: sense?.wordId, senseId: sense?.id
  })
}

// The pending bit on the original query is the durable revisit request.
// Derive priority on read so there is no second queue or schedule write
// that can fail, replace a due date or lose a change in mastery.
function buildLookupPool(records, content, options = {}) {
  const owners = new Map()
  for (const { id, wordId } of content.senses) {
    if (owners.has(id)) throw new Error('Duplicate lookup sense')
    owners.set(id, wordId)
  }
  const pending = new Map()
  for (const { instanceId, question, queries } of records.history()) {
    for (const { pending: requested, wordId, senseId, queryId, exampleId } of queries) {
      // Keep unmapped history in storage, including lookups from older packs.
      if (!requested || !wordId || !senseId || owners.get(senseId) !== wordId) continue
      if (!pending.has(senseId)) pending.set(senseId, [])
      pending.get(senseId).push({ instanceId, queryId, exampleId, contextId: question.contextId })
    }
  }

  // Completed outside lookups continue on the ordinary clock, without a boost.
  const querySenseIds = [...pending.keys(), ...(options.continuingSenseIds || [])]
  const pool = buildWordPool(content, { ...options, querySenseIds })
  const mastered = new Set(options.masteredSenseIds)
  for (const sense of pool.senses) {
    sense.lookupPriority = 0
    const sources = pending.get(sense.senseId)
    if (!sources) continue
    const contexts = new Set(sources.map(source => source.contextId).filter(Boolean))
    sense.lookupPriority = Math.max(1, contexts.size)
    sense.revisit = { kind: mastered.has(sense.senseId) ? 'review' : 'meaning', sources }
  }
  // Tie-break only among otherwise eligible peers. Mode, intervals and
  // choosing a different example from the sources belong to the scheduler.
  pool.senses.sort((a, b) => b.lookupPriority - a.lookupPriority)
  return pool
}

// Pass the pool entry selected for this practice. Close only those sources,
// never later lookups. A failed write can be retried with the same entry.
function completeRevisit(records, sense, practiceId) {
  const practice = records.getInstance(practiceId)
  if (!sense.revisit || !practice?.attempt || !Number.isFinite(practice.exposedAt) ||
      practice.question.wordId !== sense.wordId || practice.question.senseId !== sense.senseId) return
  // A clock plan may include rotations or other missing checks while the
  // requested review cannot be dealt. They leave the lookup pending.
  if (sense.cards) {
    const { cardId, kind, dimension } = practice.question
    const selected = sense.cards.find(card => card.cardId === cardId && card.kind === kind &&
      card.dimension === dimension)
    if (!selected || ['rotate', 'practice'].includes(selected.reason) ||
        (sense.revisit.kind === 'meaning' && dimension !== 'meaning')) return
  }
  for (const { instanceId, queryId } of sense.revisit.sources) {
    const source = records.getInstance(instanceId)
    const query = source?.queries.find(item => item.queryId === queryId)
    if (!query?.pending || query.wordId !== sense.wordId || query.senseId !== sense.senseId ||
        !Number.isFinite(query.at) || instanceId === practiceId) continue
    // Keep the timestamp fallback for original records only. An old practice
    // without an exposure counter cannot acknowledge a new ordered request.
    const order = source.queryOrders?.[queryId]
    const unordered = order === undefined && source.lookupOrderAtExposure === undefined
    const eligible = unordered
      ? query.at < practice.exposedAt
      : Number.isSafeInteger(order) && order > 0 && Number.isSafeInteger(practice.lookupOrderAtExposure) &&
        order <= practice.lookupOrderAtExposure
    if (eligible) records.setQueryPending(instanceId, queryId, false)
  }
}

module.exports = { recordLookup, buildLookupPool, completeRevisit }
