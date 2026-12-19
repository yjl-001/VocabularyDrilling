const DAY = 24 * 60 * 60 * 1000
const KINDS = new Set(['definition', 'synonym', 'cloze', 'spell', 'listenChoice', 'listenSpell'])

function validId(id) {
  return typeof id === 'string' && id.trim().length > 0
}

// Keep both answers in history when their contexts collide. A later answer in
// either dimension can free the other one, even if it was submitted earlier.
function addChoice(state, choices, dimension, evidence) {
  if (state.meaning && state.usage) return
  const other = dimension === 'meaning' ? 'usage' : 'meaning'
  for (const match of choices[other].values()) {
    if (match.contextId !== evidence.contextId) {
      state[dimension] = evidence
      state[other] = match
      return
    }
  }
  if (!state.meaning && !state.usage) state[dimension] = evidence
  if (!choices[dimension].has(evidence.contextId)) {
    choices[dimension].set(evidence.contextId, evidence)
  }
}

function addListening(state, { question, attempt, audio, exposedAt }, evidence) {
  if (attempt.played !== true || !Array.isArray(audio) || !Array.isArray(attempt.blockIds) ||
      !attempt.blockIds.length || (attempt.correct && attempt.blockIds.length < 2)) return
  // A card may list two examples. Bind this attempt to the first successful
  // sentence play, never a word play, a failed load or a later feedback replay.
  const played = audio.find(item => item.kind === 'sentence' && item.played === true &&
    Number.isSafeInteger(item.at) && item.at >= exposedAt && item.at <= attempt.submittedAt &&
    question.exampleIds.includes(item.exampleId))
  if (!played) return
  const proof = { ...evidence, exampleId: played.exampleId }
  if (!attempt.correct) {
    state.soundForm = []
    state.lastSoundError = proof
    state.masteredAt = null
    return
  }
  const [first] = state.soundForm
  if (!first || (state.soundForm.length === 1 && proof.exampleId !== first.exampleId &&
      proof.submittedAt - first.submittedAt >= DAY)) {
    state.soundForm.push(proof)
  }
}

function evidenceFor(records) {
  const { wordId, senseId } = records[0].question
  const state = {
    wordId, senseId, meaning: null, usage: null, soundForm: [], lastSoundError: null,
    masteredAt: null, firstMasteredAt: null
  }
  const contexts = new Set()
  const submissions = []
  // An exposure, including a skip, makes this context familiar. Grade in
  // submission order, which need not be the order in which cards were seen.
  for (const record of records.sort((a, b) => a.exposedAt - b.exposedAt)) {
    const { question, attempt, skippedAt, exposedAt } = record
    const newContext = contexts.size > 0 && !contexts.has(question.contextId)
    contexts.add(question.contextId)
    if (skippedAt === null && attempt?.hinted === false && attempt.revealed === false &&
        typeof attempt.correct === 'boolean' && Number.isSafeInteger(attempt.submittedAt) &&
        attempt.submittedAt >= exposedAt) {
      submissions.push({ record, newContext })
    }
  }

  const choices = { meaning: new Map(), usage: new Map() }
  submissions.sort((a, b) => a.record.attempt.submittedAt - b.record.attempt.submittedAt)
  for (const { record, newContext } of submissions) {
    const { instanceId, question, attempt } = record
    const { contextId, kind, dimension } = question
    const evidence = { instanceId, contextId, submittedAt: attempt.submittedAt }
    if (kind === 'listenSpell' && dimension === 'soundForm') {
      addListening(state, record, evidence)
    } else if (attempt.correct && validId(attempt.optionId)) {
      if (dimension === 'meaning' && newContext && (kind === 'definition' || kind === 'synonym')) {
        addChoice(state, choices, dimension, evidence)
      } else if (dimension === 'usage' && kind === 'cloze') {
        addChoice(state, choices, dimension, evidence)
      }
    }
    if (state.meaning && state.usage && state.soundForm.length === 2 && state.masteredAt === null) {
      state.masteredAt = attempt.submittedAt
      if (state.firstMasteredAt === null) state.firstMasteredAt = state.masteredAt
    }
  }
  return state
}

// Project A02 history() without touching storage. Each instanceId points back
// to the single immutable attempt and its original question revision.
function buildMastery(history) {
  const instances = new Map()
  for (const record of history) {
    const question = record?.question
    if (!KINDS.has(question?.kind) || !Number.isSafeInteger(record.exposedAt) ||
        ![record.instanceId, question.wordId, question.senseId, question.contextId].every(validId) ||
        !Array.isArray(question.exampleIds) || !question.exampleIds.length ||
        !question.exampleIds.every(validId)) continue
    if (!instances.get(record.instanceId)?.attempt) instances.set(record.instanceId, record)
  }
  const groups = new Map()
  for (const record of instances.values()) {
    const { senseId } = record.question
    if (!groups.has(senseId)) groups.set(senseId, [])
    groups.get(senseId).push(record)
  }
  const senses = Array.from(groups.values(), evidenceFor)
  return {
    senses,
    masteredSenseIds: senses.filter(s => s.masteredAt !== null).map(s => s.senseId),
    everMasteredSenseIds: senses.filter(s => s.firstMasteredAt !== null).map(s => s.senseId)
  }
}

module.exports = { buildMastery }
