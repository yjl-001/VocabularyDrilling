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

// The progress key may have stopped updating several restarts ago. Match it
// against every completed run still in the capped log. A different formal
// answer rules out a run. Prefer the newest run on equal evidence.
function progressRound({ completed, current, feedback, unansweredLeaves }, answers, skipped, viewed) {
  let best = current
  let most = 0
  for (const round of [...completed, current]) {
    let matches = 0
    for (const [id, record] of round) {
      if (viewed[id]) matches++
      // The old page logged an upward departure immediately after card_skip.
      if (skipped[id] && (record.legacy.skipped || (round === current && unansweredLeaves.has(id)))) matches++
      if (answers[id] === undefined) continue
      if (record.attempt && record.attempt.selected !== answers[id]) {
        matches = -1
        break
      }
      // Feedback confirms a submission even if answer_submit was dropped.
      if (record.attempt || (round === current && feedback.has(id))) matches++
    }
    if (matches >= most) {
      most = matches
      best = round
    }
  }
  return best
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
  const round = progressRound(rounds, answers, skipped, viewed)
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
  return round === rounds.current ? position : null
}

function collectLegacySample(storage) {
  const progress = storage.getStorageSync('brush_words_progress_v1')
  const log = storage.getStorageSync('brush_words_events_v1')
  const events = log === '' || log === undefined ? [] : log
  if (!Array.isArray(events)) throw new Error('Invalid legacy event log')
  const records = []
  const completed = []
  let current = new Map()
  const feedback = new Set()
  const unansweredLeaves = new Set()
  function startRound() {
    if (!current.size) return
    if (current.has(LAST_ID)) completed.push(current)
    current = new Map()
    feedback.clear()
    unansweredLeaves.clear()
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
    if (card === cards[0] && atEnd && type !== 'session_start') startRound()
    lastEvent = event
    if (type === 'feedback_view') feedback.add(cardId)
    if (type === 'card_leave' && event.direction === 'up' && !current.get(cardId)?.attempt && !feedback.has(cardId)) {
      unansweredLeaves.add(cardId)
    }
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

  // onUnload logs the exit after attempting to persist. A corroborating
  // viewed flag can restore a missing presentation, never its timestamp.
  const exited = lastEvent?.type === 'session_end'
  if (exited && progress?.viewed?.[lastEvent.cardId]) getRecord(lookupCard(lastEvent.cardId))
  // A later session may instead have lost all its events. Keep a saved
  // position backed by a new card absent from this round's event log.
  const savedId = cards[progress?.current]?.cardId
  const beyondLog = savedId && !current.has(savedId) &&
    (progress.viewed?.[savedId] || progress.answers?.[savedId] !== undefined)
  let position = null
  if (progress !== '' && progress !== undefined) {
    position = restoreProgress(progress, { completed, current, feedback, unansweredLeaves }, getRecord)
  }
  if ((exited && !beyondLog) || (!position && lastEvent && !['card_leave', 'card_skip'].includes(lastEvent.type))) {
    position = positionFor(cards.indexOf(lookupCard(lastEvent.cardId)))
  }
  return records.length || position ? { records, position } : null
}

// A fallback or interrupted switch can enable the old page. Event order
// determines the initial IDs, but more events can reorder progress-only
// records. Retain the committed IDs and refuse to discard earlier evidence.
function reconcileLegacySample(previous, snapshot) {
  if (!snapshot) throw new Error('Missing legacy source')
  const remaining = [...snapshot.records]
  const records = previous.records.map(old => {
    const index = remaining.findIndex(row =>
      old.question.cardId === row.question.cardId &&
      (old.exposedAt === null || old.exposedAt === row.exposedAt) &&
      (old.skippedAt === null || old.skippedAt === row.skippedAt) &&
      (!old.legacy.skipped || row.legacy.skipped) &&
      (!old.attempt || (row.attempt?.selected === old.attempt.selected &&
        (old.attempt.submittedAt === null || old.attempt.submittedAt === row.attempt.submittedAt))) &&
      old.queries.every((query, i) => JSON.stringify(query) === JSON.stringify(row.queries[i])))
    if (index < 0) throw new Error('Conflicting legacy history')
    return remaining.splice(index, 1)[0]
  })
  snapshot.records = records.concat(remaining)
  snapshot.records.forEach((row, index) => { row.instanceId = LEGACY_PREFIX + index })
}

module.exports = { LEGACY_PREFIX, collectLegacySample, reconcileLegacySample }
