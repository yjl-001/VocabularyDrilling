const DAY = 24 * 60 * 60 * 1000
const MIN_CARDS = { afterError: 5, normal: 8 }
const LEGACY_KINDS = new Set(['zhDefinition', 'enSynonym'])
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
    return
  }
  const [first] = state.soundForm
  if (!first || (state.soundForm.length === 1 && proof.exampleId !== first.exampleId &&
      proof.submittedAt - first.submittedAt >= DAY)) {
    state.soundForm.push(proof)
  }
}

function indexReleases(packages) {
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
      if (!bySense.has(senseId)) bySense.set(senseId, { ids: [] })
      bySense.get(senseId).ids.push(id)
    }
    // The package editor aggregates decisions for all accepted forms. A
    // question, an individual form or a missing review cannot waive a sense.
    if (Array.isArray(release.spellingPolicies)) {
      for (const row of release.spellingPolicies) {
        const sense = bySense.get(row?.senseId)
        if (!sense) continue
        const reviewed = row.mode === 'exempt' && validId(row.wordId) &&
          Array.isArray(row.reviewIds) && row.reviewIds.length > 0 && [...row.reviewIds].every(validId)
        // A second decision for this sense invalidates the exemption.
        sense.exemptWordId = reviewed && !('exemptWordId' in sense) ? row.wordId : null
      }
    }
    versions.set(contentVersion, bySense)
  }
  return versions
}

// Storage key order is not chronological. Break exact ties by stable instance ID.
function byExposure(a, b) {
  if (a.exposedAt !== b.exposedAt) return a.exposedAt - b.exposedAt
  if (a.instanceId === b.instanceId) return 0
  return a.instanceId < b.instanceId ? -1 : 1
}

function unassisted({ question, skippedAt, attempt, exposedAt }) {
  // A04 presentations are exposure history only, even if an old answer was wrong.
  return KINDS.has(question.kind) && skippedAt === null &&
    attempt?.hinted === false && attempt.revealed === false &&
    typeof attempt.correct === 'boolean' && Number.isSafeInteger(attempt.submittedAt) &&
    attempt.submittedAt >= exposedAt
}

function enoughOtherCards(timeline, index, start, required) {
  const { exposedAt, question } = timeline[index]
  // Count distinct instances of other words strictly inside the interval.
  let count = 0
  for (let i = index - 1; i >= 0; i--) {
    const other = timeline[i]
    if (other.exposedAt <= start) break
    if (other.exposedAt < exposedAt && other.question.wordId !== question.wordId) count++
    if (count >= required) return true
  }
  return false
}

function canRetry(timeline, index, group, versions, minCardsByInstance) {
  const { instanceId, question, exposedAt } = timeline[index]
  const available = versions.get(question.contentVersion)?.get(question.senseId)?.ids
  if (!available?.includes(question.contextId) || !available.every(id => group.seen.has(id))) return false
  if (group.last[0].exposedAt === exposedAt) return false

  // Tied exposures are all possible predecessors. Check each context but
  // only the latest start per interval rule (at most two gap checks).
  const starts = new Map()
  for (const previous of group.last) {
    if (previous.question.contextId === question.contextId ||
        previous.question.exampleIds.some(id => question.exampleIds.includes(id))) return false

    // A submission at the retry timestamp may be a late answer after the deal.
    const missed = unassisted(previous) && !previous.attempt.correct &&
      previous.attempt.submittedAt < exposedAt
    const start = missed ? previous.attempt.submittedAt : previous.exposedAt
    const floor = missed ? MIN_CARDS.afterError : MIN_CARDS.normal
    starts.set(floor, Math.max(start, starts.get(floor) ?? 0))
  }
  for (const [floor, start] of starts) {
    const required = minCardsByInstance.get(instanceId) ?? floor
    if (!Number.isSafeInteger(required) || required < floor ||
        !enoughOtherCards(timeline, index, start, required)) return false
  }
  return true
}

// Policy changes take effect on display, before any answer at the same time.
// A delayed answer still carries the spelling policy of the card that issued it.
function notePolicy(group, { question, exposedAt }, versions) {
  const sense = versions.get(question.contentVersion)?.get(question.senseId)
  const exempt = sense?.exemptWordId === question.wordId && sense.ids.includes(question.contextId)
  if (group.policy?.at === exposedAt) {
    // Simultaneous displays must agree before the gate can be relaxed.
    if (!exempt) group.policy.exempt = false
  } else {
    group.policy = { at: exposedAt, exempt }
    group.events.push(group.policy)
  }
  return exempt
}

function applyAttempt(state, choices, { record, meaningEligible, exempt }) {
  const { instanceId, question, attempt } = record
  const { contextId, kind, dimension } = question
  const evidence = { instanceId, contextId, submittedAt: attempt.submittedAt }
  if (kind === 'listenSpell' && dimension === 'soundForm' && !exempt) {
    addListening(state, record, evidence)
  } else if (attempt.correct && validId(attempt.optionId)) {
    if (dimension === 'meaning' && meaningEligible && (kind === 'definition' || kind === 'synonym')) {
      addChoice(state, choices, dimension, evidence)
    } else if (dimension === 'usage' && kind === 'cloze') {
      addChoice(state, choices, dimension, evidence)
    }
  }
}

function byEvent(a, b) {
  return a.at - b.at ||
    (a.record && b.record ? byExposure(a.record, b.record) : Number(!!a.record) - Number(!!b.record))
}

function evidenceFor({ wordId, senseId, events }, unpairedContexts, transitions) {
  const state = {
    wordId, senseId, meaning: null, usage: null, soundForm: [], lastSoundError: null,
    soundFormRequired: true, masteredAt: null, firstMasteredAt: null
  }
  const choices = { meaning: new Map(), usage: new Map() }
  events.sort(byEvent)
  for (const event of events) {
    const wasMastered = state.masteredAt !== null
    if (event.record) applyAttempt(state, choices, event)
    else state.soundFormRequired = !event.exempt

    if (!state.meaning || !state.usage || (state.soundFormRequired && state.soundForm.length < 2)) {
      state.masteredAt = null
    } else if (state.masteredAt === null) {
      state.masteredAt = event.at
      if (state.firstMasteredAt === null) state.firstMasteredAt = event.at
    }
    const mastered = state.masteredAt !== null
    if (transitions && wasMastered !== mastered) {
      transitions.push({ event, wordId, senseId, mastered })
    }
  }
  // A single displayed proof can have other eligible partners. Export
  // copies of those context IDs only while the two choices remain unpaired.
  if (unpairedContexts && !(state.meaning && state.usage)) {
    unpairedContexts.set(senseId, { meaning: [...choices.meaning.keys()], usage: [...choices.usage.keys()] })
  }
  return state
}

// Project A02 history() without touching storage. Each instanceId points back
// to the single immutable attempt and its original question revision.
// For reproducible retries supply the complete available A01 contexts for
// each historical contentVersion, its spellingPolicies snapshot (wordId,
// senseId, mode, reviewIds), and the original spacing for each instance
// when scheduled above the R4 minimum. Never substitute today's schedule.
function buildMastery(history, {
  packages = [], minCardsByInstance = new Map(), includeUnpairedContexts = false,
  includeMeaningEligibility = false, includeMasteryTransitions = false
} = {}) {
  const instances = new Map()
  const undated = new Set()
  for (const record of history) {
    const question = record?.question
    const legacy = LEGACY_KINDS.has(question?.kind)
    if ((!legacy && !KINDS.has(question?.kind)) ||
        ![record.instanceId, question.wordId, question.senseId, question.contextId].every(validId) ||
        !Array.isArray(question.exampleIds) || !question.exampleIds.length ||
        !question.exampleIds.every(validId)) continue
    if (!Number.isSafeInteger(record.exposedAt) || record.exposedAt < 0) {
      // A progress-only import rules out novelty but cannot prove timing,
      // first exposure, spacing or exhaustion. Context IDs are stable across releases.
      if (legacy) undated.add(question.contextId)
      continue
    }
    if (!instances.get(record.instanceId)?.attempt) instances.set(record.instanceId, record)
  }
  // Due reviews must obey the same historical eligibility as initial proofs,
  // even after a sense has enough evidence and addChoice stops collecting it.
  const eligibleMeaningInstances = includeMeaningEligibility ? new Set() : null
  const versions = indexReleases(packages)
  const timeline = [...instances.values()].sort(byExposure)
  const groups = new Map()
  // Check eligibility at exposure, before any subsequent context can be seen.
  // The formal attempts themselves are evaluated in submission order.
  for (const [index, record] of timeline.entries()) {
    const { wordId, senseId, contextId, dimension } = record.question
    if (!groups.has(senseId)) {
      groups.set(senseId, { wordId, senseId, firstAt: record.exposedAt, last: [], seen: new Set(), events: [] })
    }
    const group = groups.get(senseId)
    // A stable A01 sense belongs to one word. Never combine mismatched identities.
    if (group.wordId !== wordId) continue
    const exempt = KINDS.has(record.question.kind) && notePolicy(group, record, versions)
    if (unassisted(record)) {
      const fresh = !group.seen.has(contextId) && !undated.has(contextId)
      const meaningEligible = dimension === 'meaning' && group.firstAt < record.exposedAt &&
        (fresh || canRetry(timeline, index, group, versions, minCardsByInstance))
      if (meaningEligible) eligibleMeaningInstances?.add(record.instanceId)
      group.events.push({ at: record.attempt.submittedAt, record, meaningEligible, exempt })
    }
    group.seen.add(contextId)
    if (group.last[0]?.exposedAt !== record.exposedAt) group.last.length = 0
    group.last.push(record)
  }
  const unpairedContexts = includeUnpairedContexts ? new Map() : null
  const transitions = includeMasteryTransitions ? [] : null
  const senses = Array.from(groups.values(), group => evidenceFor(group, unpairedContexts, transitions))
  // Simultaneous policy changes are one display boundary across senses.
  // Apply losses before gains so a word never briefly meets both policies.
  const masteryTransitions = transitions?.sort((a, b) =>
    byEvent(a.event, b.event) || Number(a.mastered) - Number(b.mastered))
    .map(({ event, ...change }) => ({ ...change, at: event.at }))
  return {
    ...(masteryTransitions ? { masteryTransitions } : {}),
    ...(unpairedContexts ? { unpairedContexts } : {}),
    ...(eligibleMeaningInstances ? { eligibleMeaningInstances } : {}),
    senses,
    masteredSenseIds: senses.filter(s => s.masteredAt !== null).map(s => s.senseId),
    everMasteredSenseIds: senses.filter(s => s.firstMasteredAt !== null).map(s => s.senseId)
  }
}

module.exports = { buildMastery }
