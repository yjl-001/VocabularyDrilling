const { normalizeWord } = require('./wordPool')
const { LEGACY_VERSION, cards, glosses } = require('./legacySample')

const LEGACY_PREFIX = 'legacy:' + LEGACY_VERSION + ':'
const OPTION_IDS = ['A', 'B', 'C', 'D']
const byId = new Map(cards.map(card => [card.cardId, card]))
const LAST_ID = cards[cards.length - 1].cardId

function lookupCard(id) {
  const card = byId.get(id)
  if (!card) throw new Error('Unknown legacy card')
  return card
}

function newRecord(card, index) {
  const { cardId, wordId, senseId, contextId, exampleId, legacyKind, word, sentence, options } = card
  return {
    instanceId: LEGACY_PREFIX + index,
    question: {
      contentVersion: LEGACY_VERSION, cardId, questionVersion: null,
      kind: legacyKind, dimension: 'practice', wordId, senseId, contextId, exampleIds: [exampleId],
      plans: [], word, sentence, options, correctOptionId: OPTION_IDS[card.answerIndex]
    },
    optionIds: OPTION_IDS, candidates: [], exposedAt: null, skippedAt: null,
    legacy: { skipped: null }, revealedAt: null, hintedAt: null, audio: [], queries: [], attempt: null
  }
}

function answer(card, selected, submittedAt, correct = selected === card.answerIndex) {
  if (!Number.isInteger(selected) || !OPTION_IDS[selected] || correct !== (selected === card.answerIndex)) {
    throw new Error('Invalid legacy answer')
  }
  return {
    selected, optionId: OPTION_IDS[selected], correct, submittedAt,
    hinted: null, revealed: null, played: null
  }
}

// A tap has no reviewed sense mapping. Keep the original (Chinese) gloss
// for history only. It must not become an English review prompt.
function addLookup(record, card, event) {
  const { location, word, time } = event
  if (typeof word !== 'string') throw new Error('Invalid legacy word')
  const key = normalizeWord(word)
  const option = location === 'option'
  const index = card.options.indexOf(key)
  const form = option ? card.options[index] : card.sentence.match(/[a-z]+/gi).find(w => normalizeWord(w) === key)
  if (!form || !glosses[key] || key === card.word || (!option && location !== 'sentence')) {
    throw new Error('Invalid legacy lookup')
  }
  if (record.queries.some(query => normalizeWord(query.form) === key)) return
  record.queries.push({
    queryId: String(record.queries.length), wordId: null, senseId: null,
    exampleId: card.exampleId, optionId: option ? OPTION_IDS[index] : null,
    form, sentence: card.sentence, gloss: glosses[key], location, at: time, count: 1, pending: true
  })
}

function positionFor(index) {
  if (!Number.isInteger(index) || !cards[index]) throw new Error('Invalid legacy position')
  return { contentVersion: LEGACY_VERSION, index, cardId: cards[index].cardId }
}

// Progress and events were saved independently. A restart can leave the
// complete old progress behind while the log already describes the next run.
// Prefer the active round on a tie, including identical, repeated answers.
function isStaleProgress({ previous, current, feedback }, answers, skipped, viewed) {
  if (!previous) return false
  const reachedEnd = previous.has(LAST_ID)
  let priorOnly = false
  for (const { cardId } of cards) {
    const selected = answers[cardId]
    if (selected === undefined && !skipped[cardId] && !viewed[cardId]) continue
    const before = previous.get(cardId)
    const after = current.get(cardId)
    if (after && !before) return false
    if (before && !after) priorOnly = true
    if (skipped[cardId]) {
      if (after?.legacy.skipped && !before?.legacy.skipped) return false
      if (before?.legacy.skipped && !after?.legacy.skipped && after?.attempt && selected === undefined) {
        priorOnly = true
      }
    }
    if (selected === undefined || !before?.attempt) continue
    if (before.attempt.selected !== selected) return false
    // The last card can be open but unanswered in the second run. A feedback
    // event confirms submission even when its answer event did not persist.
    if (after?.attempt?.selected === selected) continue
    if (after?.attempt || (reachedEnd && !feedback.has(cardId))) priorOnly = true
  }
  return priorOnly
}

function restoreProgress(progress, rounds, getRecord) {
  if (progress?.version !== LEGACY_VERSION) throw new Error('Unsupported legacy version')
  const { answers = {}, skipped = {}, viewed = {}, current: index } = progress
  for (const field of [viewed, skipped, answers]) {
    if (!field || typeof field !== 'object' || Array.isArray(field)) throw new Error('Invalid legacy progress')
    for (const id of Object.keys(field)) {
      lookupCard(id)
      if (field !== answers && field[id] !== true) throw new Error('Invalid legacy flag')
    }
  }
  const position = index === undefined ? null : positionFor(index)
  const stale = isStaleProgress(rounds, answers, skipped, viewed)
  const round = stale ? rounds.previous : rounds.current
  for (const card of cards) {
    const id = card.cardId
    const answered = Object.prototype.hasOwnProperty.call(answers, id)
    if (!answered && !viewed[id] && !skipped[id]) continue
    const existing = round.get(id)
    // A different submitted option cannot belong to the same presentation.
    if (answered && existing?.attempt && existing.attempt.selected !== answers[id]) round.delete(id)
    const record = getRecord(card, round)
    if (skipped[id]) record.legacy.skipped = true
    if (answered && !record.attempt) record.attempt = answer(card, answers[id], null)
  }
  return stale ? null : position
}

function collectLegacySample(storage) {
  const progress = storage.getStorageSync('brush_words_progress_v1')
  const log = storage.getStorageSync('brush_words_events_v1')
  const events = log === '' || log === undefined ? [] : log
  if (!Array.isArray(events)) throw new Error('Invalid legacy event log')
  const records = []
  let previous
  let current = new Map()
  const feedback = new Set()
  function startRound() {
    if (!current.size) return
    previous = current
    current = new Map()
    feedback.clear()
  }

  function getRecord(card, round = current) {
    if (!round.has(card.cardId)) {
      const record = newRecord(card, records.length)
      round.set(card.cardId, record)
      records.push(record)
    }
    return round.get(card.cardId)
  }

  // The capped log can begin mid-round. A relaunch keeps viewed flags,
  // whereas restartSample clears them and views the first card again.
  let lastEvent
  for (const event of events) {
    if (!event || typeof event.contentVersion !== 'string') throw new Error('Invalid legacy event')
    if (event.contentVersion !== LEGACY_VERSION) continue
    const { type, cardId, time, selected } = event
    const card = lookupCard(cardId)
    if (!Number.isSafeInteger(time) || time < 0) throw new Error('Invalid legacy time')
    // Restart is available only on the last card and, unlike swiping back,
    // does not log card_leave. Its first card_view can fail independently.
    // Revisiting the last card only logs the upward departure from its
    // predecessor. A back swipe would instead log a downward departure.
    const atEnd = lastEvent?.type === 'card_leave'
      ? lastEvent.direction === 'up' && lastEvent.cardId === cards[cards.length - 2].cardId
      : lastEvent?.cardId === LAST_ID && lastEvent.type !== 'session_end'
    if (card === cards[0] && atEnd && type !== 'session_start') {
      startRound()
      if (type === 'session_end') getRecord(card)
    }
    lastEvent = event
    if (type === 'feedback_view') feedback.add(cardId)
    if (['session_start', 'session_end', 'card_leave', 'feedback_view'].includes(type)) continue
    const first = card.legacyKind === 'zhDefinition'
    if ((event.senseId !== undefined && event.senseId !== card.word) ||
        (event.encounter !== undefined && event.encounter !== (first ? 1 : 2)) ||
        (event.questionKind !== undefined && event.questionKind !== (first ? '中文释义' : '英文近义词'))) {
      throw new Error('Inconsistent legacy event')
    }
    if (type === 'card_view' && (card === cards[0] || current.has(cardId))) startRound()
    const attempt = type === 'answer_submit' ? answer(card, selected, time, event.correct) : null
    if (attempt && current.get(cardId)?.attempt) {
      const existing = current.get(cardId).attempt
      if (existing.submittedAt === time && existing.selected === selected) continue
      // Only one submission is possible per card in a single round.
      startRound()
    }
    const record = getRecord(card)
    if (type === 'card_view') record.exposedAt = time
    else if (type === 'card_skip') {
      record.legacy.skipped = true
      record.skippedAt = time
    } else if (attempt) record.attempt = attempt
    else if (type === 'gloss_tap') addLookup(record, card, event)
    else throw new Error('Unknown legacy event')
  }

  let position = null
  if (progress !== '' && progress !== undefined) {
    position = restoreProgress(progress, { previous, current, feedback }, getRecord)
  }
  if (!position && lastEvent && !['card_leave', 'card_skip'].includes(lastEvent.type)) {
    position = positionFor(cards.indexOf(lookupCard(lastEvent.cardId)))
  }
  return records.length || position ? { records, position } : null
}

module.exports = { LEGACY_PREFIX, collectLegacySample }
