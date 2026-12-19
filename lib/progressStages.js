const { buildMastery } = require('./mastery')

// Only the floors are confirmed scores. Later reviews cannot unlock the
// uncalibrated 90–100 band or reduce a score just because time passed.
function band(stage, score, upper) {
  return { stage, score, scoreRange: [score, upper] }
}

function stageFor(state, seen, spellingPractice) {
  if (state.masteredAt !== null) return band('mastered', 80, 89)
  if (state.soundFormRequired && state.soundForm.length) return band('pendingReview', 65, 79)
  if (state.soundFormRequired && spellingPractice) return band('canSpell', 45, 64)
  if (state.meaning || state.usage) return band('learning', 25, 44)
  return seen ? band('seen', 10, 24) : band('unseen', 0, 0)
}

function describe(state, seen, spellingPractice) {
  const { soundFormRequired, soundForm, lastSoundError } = state
  const progress = {
    meaning: { completed: Number(!!state.meaning), required: 1 },
    usage: { completed: Number(!!state.usage), required: 1 },
    // Preserve real historical evidence on state even when it no longer
    // contributes to the active score, missing list or sound completion count.
    soundForm: soundFormRequired ? { completed: soundForm.length, required: 2 } : null
  }
  const missing = Object.keys(progress).filter(key =>
    progress[key] && progress[key].completed < progress[key].required)
  return {
    ...state, ...stageFor(state, seen, spellingPractice),
    spellingPractice, progress, missing,
    needsReinforcement: lastSoundError !== null && missing.includes('soundForm')
  }
}

// A02 freezes assistance and the grading result at submission. A successful
// silent spelling exercise is practice only, never sound verification.
function validPractice({ instanceId, question, skippedAt, exposedAt, attempt, candidates, audio }) {
  if (question.kind !== 'spell' || question.dimension !== 'practice' || skippedAt !== null ||
      !Number.isSafeInteger(exposedAt) || exposedAt < 0 || attempt?.correct !== true ||
      attempt.hinted !== false || attempt.revealed !== false || attempt.played !== false ||
      !Number.isSafeInteger(attempt.submittedAt) || attempt.submittedAt < exposedAt ||
      !Array.isArray(attempt.blockIds) || attempt.blockIds.length < 2 ||
      !Array.isArray(candidates) || !Array.isArray(question.plans) || !question.plans.length ||
      !Array.isArray(question.exampleIds) || !question.exampleIds.length) return false
  // Only older attempts lack the submission snapshot. Keep their previous
  // interpretation of existing audio, excluding feedback added since upgrade.
  if (attempt.wordPlayed === undefined) {
    if (audio?.some(play => play.kind === 'word' && play.played &&
        !play.feedback && play.at < attempt.submittedAt)) return false
  } else if (attempt.wordPlayed !== false) return false
  const ids = [instanceId, question.contextId, ...question.exampleIds, ...attempt.blockIds]
  if (!ids.every(id => typeof id === 'string' && id.trim())) return false
  const available = new Set(candidates.map(block => block?.id))
  return attempt.blockIds.every(id => available.delete(id))
}

// No policy takes effect before a dated display of a versioned card.
function emptyState(wordId, senseId) {
  return {
    wordId, senseId, meaning: null, usage: null, soundForm: [], lastSoundError: null,
    soundFormRequired: true, masteredAt: null, firstMasteredAt: null
  }
}

// Pass A02 history() and the same version snapshots and retry gaps as C03.
// Optional A01 senses add unseen rows without filtering out earlier learning.
function buildProgressStages(history, { senses = [], ...replay } = {}) {
  const mastery = buildMastery(history, replay)
  const rows = new Map(mastery.senses.map(state => [state.senseId, {
    state, seen: true, spellingPractice: null
  }]))
  function ensureRow(wordId, senseId) {
    if (!rows.has(senseId)) {
      rows.set(senseId, { state: emptyState(wordId, senseId), seen: false, spellingPractice: null })
    }
    return rows.get(senseId)
  }
  for (const { id, wordId } of senses) ensureRow(wordId, id)
  const submitted = new Set()
  for (const record of history) {
    if (!record?.question) continue
    const { instanceId, question, attempt } = record
    const { wordId, senseId, contextId } = question
    // A04 can restore a viewed flag with no time. It proves contact only.
    if (record.legacy && record.exposedAt === null &&
        (question.kind === 'zhDefinition' || question.kind === 'enSynonym')) {
      const row = ensureRow(wordId, senseId)
      if (row.state.wordId === wordId) row.seen = true
    }
    // Reopening an instance cannot change its first submitted answer.
    if (!attempt || submitted.has(instanceId)) continue
    submitted.add(instanceId)
    const row = rows.get(senseId)
    if (!row?.seen || row.state.wordId !== wordId || !validPractice(record)) continue
    const previous = row.spellingPractice
    const { submittedAt } = attempt
    if (!previous || submittedAt < previous.submittedAt ||
        (submittedAt === previous.submittedAt && instanceId < previous.instanceId)) {
      row.spellingPractice = { instanceId, contextId, submittedAt }
    }
  }
  return {
    ...mastery,
    senses: Array.from(rows.values(), ({ state, seen, spellingPractice }) =>
      describe(state, seen, spellingPractice))
  }
}

module.exports = { buildProgressStages }
