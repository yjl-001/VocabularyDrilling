const { normalizeWord } = require('./wordPool')
const { LEGACY_VERSION, cards, glosses } = require('./legacySample')

const LEGACY_PREFIX = 'legacy:' + LEGACY_VERSION + ':'
const OPTION_IDS = ['A', 'B', 'C', 'D']
const byId = new Map(cards.map(card => [card.cardId, card]))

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

function restoreProgress(progress, current, getRecord) {
  if (progress?.version !== LEGACY_VERSION) throw new Error('Unsupported legacy version')
  const { answers = {}, skipped = {}, viewed = {}, current: index } = progress
  for (const field of [viewed, skipped, answers]) {
    if (!field || typeof field !== 'object' || Array.isArray(field)) throw new Error('Invalid legacy progress')
    for (const id of Object.keys(field)) {
      lookupCard(id)
      if (field !== answers && field[id] !== true) throw new Error('Invalid legacy flag')
    }
  }
  for (const card of cards) {
    const id = card.cardId
    const answered = Object.prototype.hasOwnProperty.call(answers, id)
    if (!answered && !viewed[id] && !skipped[id]) continue
    const previous = current.get(id)
    // A different submitted option cannot belong to the same presentation.
    if (answered && previous?.attempt && previous.attempt.selected !== answers[id]) current.delete(id)
    const record = getRecord(card)
    if (skipped[id]) record.legacy.skipped = true
    if (answered && !record.attempt) record.attempt = answer(card, answers[id], null)
  }
  if (index === undefined) return null
  if (!Number.isInteger(index) || !cards[index]) throw new Error('Invalid legacy position')
  return { contentVersion: LEGACY_VERSION, index, cardId: cards[index].cardId }
}

function collectLegacySample(storage) {
  const progress = storage.getStorageSync('brush_words_progress_v1')
  const log = storage.getStorageSync('brush_words_events_v1')
  const events = log === '' || log === undefined ? [] : log
  if (!Array.isArray(events)) throw new Error('Invalid legacy event log')
  const records = []
  const current = new Map()
  function getRecord(card) {
    if (!current.has(card.cardId)) {
      const record = newRecord(card, records.length)
      current.set(card.cardId, record)
      records.push(record)
    }
    return current.get(card.cardId)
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
    if (card === cards[0] && lastEvent?.cardId === cards[cards.length - 1].cardId &&
        lastEvent.type !== 'card_leave' && lastEvent.type !== 'session_end' && type !== 'session_start') {
      current.clear()
    }
    lastEvent = event
    if (['session_start', 'session_end', 'card_leave', 'feedback_view'].includes(type)) continue
    const first = card.legacyKind === 'zhDefinition'
    if ((event.senseId !== undefined && event.senseId !== card.word) ||
        (event.encounter !== undefined && event.encounter !== (first ? 1 : 2)) ||
        (event.questionKind !== undefined && event.questionKind !== (first ? '中文释义' : '英文近义词'))) {
      throw new Error('Inconsistent legacy event')
    }
    if (type === 'card_view' && (card === cards[0] || current.has(cardId))) current.clear()
    const attempt = type === 'answer_submit' ? answer(card, selected, time, event.correct) : null
    if (attempt && current.get(cardId)?.attempt) {
      const previous = current.get(cardId).attempt
      if (previous.submittedAt === time && previous.selected === selected) continue
      // Only one submission is possible per card in a single round.
      current.clear()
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

  const position = progress === '' || progress === undefined ? null : restoreProgress(progress, current, getRecord)
  return records.length || position ? { records, position } : null
}

module.exports = { LEGACY_PREFIX, collectLegacySample }
