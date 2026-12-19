const DAY = 24 * 60 * 60 * 1000
const MIN_CARDS = { afterError: 5, normal: 8 }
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

function indexContexts(packages) {
  const versions = new Map()
  for (const release of packages) {
    if (!release) continue
    const { contentVersion, contexts } = release
    // Missing, malformed or ambiguous releases cannot prove exhaustion.
    if (!validId(contentVersion) || versions.has(contentVersion) || !Array.isArray(contexts) ||
        !contexts.every(c => validId(c?.id) && validId(c.senseId)) ||
        new Set(contexts.map(c => c.id)).size !== contexts.length) {
      versions.set(contentVersion, null)
      continue
    }
    const bySense = new Map()
    for (const { id, senseId } of contexts) {
      if (!bySense.has(senseId)) bySense.set(senseId, [])
      bySense.get(senseId).push(id)
    }
    versions.set(contentVersion, bySense)
  }
  return versions
}

function unassisted({ skippedAt, attempt, exposedAt }) {
  return skippedAt === null && attempt?.hinted === false && attempt.revealed === false &&
    typeof attempt.correct === 'boolean' && Number.isSafeInteger(attempt.submittedAt) &&
    attempt.submittedAt >= exposedAt
}

function canRetry(timeline, index, group, versions, minCardsByInstance) {
  const { instanceId, question, exposedAt } = timeline[index]
  const available = versions.get(question.contentVersion)?.get(question.senseId)
  if (!available?.includes(question.contextId) || !available.every(id => group.seen.has(id))) return false
  const previous = timeline[group.lastIndex]
  if (previous.question.contextId === question.contextId ||
      previous.question.exampleIds.some(id => question.exampleIds.includes(id))) return false

  const missed = unassisted(previous) && !previous.attempt.correct &&
    previous.attempt.submittedAt <= exposedAt
  const start = missed ? previous.attempt.submittedAt : previous.exposedAt
  const floor = missed ? MIN_CARDS.afterError : MIN_CARDS.normal
  const required = minCardsByInstance.get(instanceId) ?? floor
  if (!Number.isSafeInteger(required) || required < floor) return false
  // Timeline contains one entry per instance, including skipped cards.
  // Only other words strictly between the two events count toward the gap.
  let count = 0
  for (let i = index - 1; i > group.lastIndex; i--) {
    const other = timeline[i]
    if (other.exposedAt <= start) break
    if (other.exposedAt < exposedAt && other.question.wordId !== question.wordId) count++
    if (count >= required) return true
  }
  return false
}

function evidenceFor({ wordId, senseId, submissions }) {
  const state = {
    wordId, senseId, meaning: null, usage: null, soundForm: [], lastSoundError: null,
    masteredAt: null, firstMasteredAt: null
  }
  const choices = { meaning: new Map(), usage: new Map() }
  submissions.sort((a, b) => a.record.attempt.submittedAt - b.record.attempt.submittedAt)
  for (const { record, meaningEligible } of submissions) {
    const { instanceId, question, attempt } = record
    const { contextId, kind, dimension } = question
    const evidence = { instanceId, contextId, submittedAt: attempt.submittedAt }
    if (kind === 'listenSpell' && dimension === 'soundForm') {
      addListening(state, record, evidence)
    } else if (attempt.correct && validId(attempt.optionId)) {
      if (dimension === 'meaning' && meaningEligible && (kind === 'definition' || kind === 'synonym')) {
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
// For reproducible retries supply the complete available A01 contexts for
// each historical contentVersion, and the original spacing for each instance
// when scheduled above the R4 minimum. Never substitute today's schedule.
function buildMastery(history, { packages = [], minCardsByInstance = new Map() } = {}) {
  const instances = new Map()
  for (const record of history) {
    const question = record?.question
    if (!KINDS.has(question?.kind) || !Number.isSafeInteger(record.exposedAt) ||
        ![record.instanceId, question.wordId, question.senseId, question.contextId].every(validId) ||
        !Array.isArray(question.exampleIds) || !question.exampleIds.length ||
        !question.exampleIds.every(validId)) continue
    if (!instances.get(record.instanceId)?.attempt) instances.set(record.instanceId, record)
  }
  const versions = indexContexts(packages)
  const timeline = [...instances.values()].sort((a, b) => a.exposedAt - b.exposedAt)
  const groups = new Map()
  // Check eligibility at exposure, before any subsequent context can be seen.
  // The formal attempts themselves are evaluated in submission order.
  for (const [index, record] of timeline.entries()) {
    const { wordId, senseId, contextId, dimension } = record.question
    if (!groups.has(senseId)) {
      groups.set(senseId, { wordId, senseId, seen: new Set(), submissions: [] })
    }
    const group = groups.get(senseId)
    if (unassisted(record)) {
      const meaningEligible = dimension === 'meaning' && group.seen.size > 0 &&
        (!group.seen.has(contextId) || canRetry(timeline, index, group, versions, minCardsByInstance))
      group.submissions.push({ record, meaningEligible })
    }
    group.seen.add(contextId)
    group.lastIndex = index
  }
  const senses = Array.from(groups.values(), evidenceFor)
  return {
    senses,
    masteredSenseIds: senses.filter(s => s.masteredAt !== null).map(s => s.senseId),
    everMasteredSenseIds: senses.filter(s => s.firstMasteredAt !== null).map(s => s.senseId)
  }
}

module.exports = { buildMastery }
