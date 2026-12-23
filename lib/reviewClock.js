const { buildMastery } = require('./mastery')
const { buildLookupPool } = require('./activeLookups')

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const DEFAULTS = {
  normalCards: 8, errorCards: 5, soundHours: 24, reviewDays: [3, 7, 14, 30], errorDays: 1
}
const OTHER_CHOICE = { meaning: 'usage', usage: 'meaning' }
const DIMENSIONS = {
  definition: 'meaning', synonym: 'meaning', cloze: 'usage',
  listenSpell: 'soundForm', listenChoice: 'practice', spell: 'practice'
}

function settings(config) {
  const result = { ...DEFAULTS, ...config }
  const { normalCards, errorCards, soundHours, reviewDays, errorDays } = result
  if (![normalCards, errorCards, soundHours, errorDays].every(Number.isSafeInteger) ||
      normalCards < 8 || normalCards > 15 || errorCards < 5 || errorCards > 10 ||
      errorCards >= normalCards || soundHours < 24 || errorDays < 1 ||
      !Array.isArray(reviewDays) || !reviewDays.length ||
      !reviewDays.every((d, i) => Number.isSafeInteger(d) && d > (i ? reviewDays[i - 1] : errorDays))) {
    throw new Error('Invalid review intervals')
  }
  return result
}

function groupBySense(rows, key = row => row.senseId) {
  const groups = new Map()
  for (const row of rows) {
    const id = key(row)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(row)
  }
  return groups
}

// Only A02 formal, unaided answers can shorten a gap or move a deadline.
// A04 legacy grades have no bearing on either clock.
function formal({ question, skippedAt, attempt, exposedAt }) {
  return DIMENSIONS[question.kind] === question.dimension &&
    (!['listenSpell', 'listenChoice'].includes(question.kind) || attempt?.played === true) &&
    skippedAt === null && attempt?.hinted === false && attempt.revealed === false &&
    typeof attempt.correct === 'boolean' && Number.isSafeInteger(attempt.submittedAt) &&
    attempt.submittedAt >= exposedAt
}

function reviewDate(state, rows, { reviewDays, errorDays }, eligibleMeaningInstances) {
  if (state?.masteredAt == null) return null
  let step = 0
  let dueAt = state.masteredAt + reviewDays[step] * DAY
  const reviews = rows.filter(row => formal(row) && row.attempt.submittedAt > state.masteredAt)
    .sort((a, b) => a.attempt.submittedAt - b.attempt.submittedAt)
  for (const { attempt, question, exposedAt, instanceId } of reviews) {
    if (!attempt.correct) {
      step = -1
      const shorter = attempt.submittedAt + errorDays * DAY
      dueAt = attempt.submittedAt < dueAt ? Math.min(dueAt, shorter) : shorter
    } else if (exposedAt >= dueAt && question.dimension !== 'practice') {
      if (question.dimension === 'meaning' && !eligibleMeaningInstances.has(instanceId)) continue
      // Extra spot checks and overdue time never skip a step.
      step = Math.min(step + 1, reviewDays.length - 1)
      dueAt = attempt.submittedAt + reviewDays[step] * DAY
    }
  }
  return dueAt
}

function spacing(timeline, last, { wordId, senseId }, now, config, easy) {
  let start = -1
  let minCards = 0
  let afterError = false
  // A tie has no reliable predecessor. Use a single gap large enough for
  // every possible predecessor, as required by C03's minCardsByInstance.
  for (const row of last) {
    const missed = formal(row) && !row.attempt.correct && row.attempt.submittedAt <= now
    // The shorter retry is for the missed sense only. Switching senses
    // of one word still requires the regular intervening words.
    const retry = missed && row.question.senseId === senseId
    if (retry) afterError = true
    start = Math.max(start, missed ? row.attempt.submittedAt : row.exposedAt)
    minCards = Math.max(minCards, retry ? config.errorCards : config.normalCards)
  }
  if (easy && minCards && !afterError) minCards = 15
  let remainingCards = minCards
  for (let i = timeline.length - 1; remainingCards && i >= 0; i--) {
    const row = timeline[i]
    if (row.exposedAt <= start) break
    if (row.exposedAt < now && row.question.wordId !== wordId) remainingCards--
  }
  return { afterError, minCards, remainingCards }
}

// Check the policy for the card to be issued. The displayed policy and
// actual evidence always come from C03, including when a new pack arrives.
function requiresSound(sense, decisions) {
  const [row] = decisions
  return decisions.length !== 1 || row.mode !== 'exempt' || row.wordId !== sense.wordId ||
    !Array.isArray(row.reviewIds) || !row.reviewIds.length ||
    ![...row.reviewIds].every(id => typeof id === 'string' && id.trim())
}

function candidates(plan, state, { cards, contexts, seen, undated, last, now, available, unpaired }) {
  const { missing, soundAt, requiredSound, fastTrack, revisit } = plan
  const sourceExamples = new Set(revisit?.sources.map(item => item.exampleId))
  const exhausted = contexts.length > 0 && contexts.every(({ id }) => seen.has(id))
  const intro = !seen.size
  const firstSound = state?.soundForm[0]
  const fresh = card => !seen.has(card.contextId) && !undated.has(card.contextId)
  const rotated = card => last.every(({ question }) => question.contextId !== card.contextId &&
    !question.exampleIds.some(id => card.exampleIds.includes(id)))
  const usable = cards.filter(card =>
    DIMENSIONS[card.kind] === card.dimension && contexts.some(c => c.id === card.contextId) &&
    (requiredSound || !['listenSpell', 'spell'].includes(card.kind)) &&
    !card.exampleIds.some(id => sourceExamples.has(id)) && available(card))
  const choices = []
  function add(rows, reason) {
    for (const { id, kind, dimension } of rows) choices.push({ cardId: id, kind, dimension, reason })
  }
  const next = usable.filter(rotated)
  const meaning = next.filter(card => card.dimension === 'meaning')
  if (intro) {
    add(meaning.filter(fresh), 'intro')
    if (!choices.length) add(meaning, 'intro')
    return choices
  }
  const eligibleChoice = card => card.dimension !== 'meaning' || fresh(card) || exhausted
  const revisitMeaning = revisit?.kind === 'meaning'
  function rotateUnseen() {
    const unseen = next.filter(card => !seen.has(card.contextId))
    add(unseen.filter(card => ['meaning', 'usage'].includes(card.dimension)), 'rotate')
    // A sparse pack may have only a practice or an already verified
    // exercise here. Never use rotation to bypass a pending sound check.
    if (!choices.length) add(unseen.filter(card => !missing.includes(card.dimension)), 'rotate')
  }

  // Lookup requests are independent of the missing mastery dimensions.
  // Reserve fresh meaning checks for them even while sound is pending.
  if (revisitMeaning || !missing.length) {
    add(meaning.filter(eligibleChoice), 'review')
    if (!revisitMeaning || (!missing.length && !choices.length)) {
      add(next.filter(card => ['usage', 'soundForm'].includes(card.dimension)), 'review')
    }
    if (!choices.length && !exhausted) rotateUnseen()
    if (choices.length || !missing.length) return choices
  }

  // The first proof shown in mastery may share this context, while
  // another valid answer can pair with it. Only C03 certifies that set.
  function conflicts(card) {
    const partners = unpaired?.[OTHER_CHOICE[card.dimension]]
    return partners?.length === 1 && partners[0] === card.contextId
  }
  const checks = usable.filter(card => {
    if (!missing.includes(card.dimension)) return false
    if (OTHER_CHOICE[card.dimension]) return !conflicts(card) && eligibleChoice(card)
    return (soundAt === null || soundAt <= now) && !card.exampleIds.includes(firstSound?.exampleId)
  })
  const order = soundAt !== null && soundAt <= now ? ['soundForm', 'meaning', 'usage'] : missing
  for (const dimension of order) {
    add(checks.filter(card => card.dimension === dimension && rotated(card)), 'verify')
  }
  // A remaining context may offer only a cloze, or have an undated
  // legacy view. Show it before allowing C03 to certify exhaustion.
  const collision = usable.find(card => missing.includes(card.dimension) && eligibleChoice(card) && conflicts(card))
  if (!choices.length && (missing.includes('meaning') || collision) && !exhausted) rotateUnseen()
  // If the only available check conflicts, get a different proof of
  // its partner first. A repeated meaning still needs full exhaustion.
  const alternatives = !choices.length && collision
    ? usable.filter(card => card.dimension === OTHER_CHOICE[collision.dimension] &&
      card.contextId !== collision.contextId && eligibleChoice(card))
    : []
  add(alternatives.filter(rotated), 'rotate')
  // In small packs the only legal verification may be in the last context.
  const blockedRevisit = revisitMeaning && exhausted && usable.some(card => card.dimension === 'meaning')
  if (!choices.length && (checks.length || alternatives.length || blockedRevisit)) {
    add(next.filter(card => ['meaning', 'usage'].includes(card.dimension)), 'rotate')
  }
  if (!fastTrack && missing.includes('soundForm') && !firstSound &&
      !choices.some(card => card.reason === 'rotate')) {
    add(next.filter(card => card.dimension === 'practice'), 'practice')
  }
  return choices
}

// Snapshot is a read-only projection. C08 may select from the eligible
// cards, retaining C05's sources for completeRevisit after submission.
function createReviewClock(records, content, options = {}) {
  const { now = Date.now, previousPackages = [], bookIds, available = () => true } = options
  const config = settings(options.config)
  const packages = [...previousPackages, content]
  // C03 rejects ambiguous catalogs for retries and exemptions. Do not
  // issue a check that its historical release could never substantiate.
  if (previousPackages.some(p => p?.contentVersion === content.contentVersion) ||
      new Set(content.contexts.map(c => c.id)).size !== content.contexts.length) {
    throw new Error('Ambiguous review catalog')
  }
  const contexts = groupBySense(content.contexts)
  const cards = groupBySense(content.cards)
  const policies = groupBySense(Array.isArray(content.spellingPolicies)
    ? content.spellingPolicies : [], row => row?.senseId)

  function snapshot() {
    const at = now()
    if (!Number.isSafeInteger(at) || at < 0) throw new Error('Invalid review time')
    const history = records.history()
    const instances = new Map()
    const undated = new Set()
    const schedules = new Map()
    const minCardsByInstance = new Map()
    for (const row of history) {
      const { instanceId, exposedAt, question } = row
      if (!Number.isSafeInteger(exposedAt) || exposedAt < 0) {
        if (row.legacy) undated.add(question.contextId)
        continue
      }
      if (!instances.get(instanceId)?.attempt) instances.set(instanceId, row)
      if (!schedules.has(question.senseId)) {
        const schedule = records.getSchedule(question.senseId)?.reviewClock || {}
        schedules.set(question.senseId, { ...schedule, gaps: new Map(schedule.gaps) })
      }
      const gap = schedules.get(question.senseId).gaps.get(instanceId)
      if (gap !== undefined) minCardsByInstance.set(instanceId, gap)
    }
    const timeline = [...instances.values()].sort((a, b) => a.exposedAt - b.exposedAt ||
      (a.instanceId < b.instanceId ? -1 : 1))
    const bySense = groupBySense(timeline, row => row.question.senseId)
    const lastByWord = new Map()
    for (const row of timeline) {
      const { wordId } = row.question
      const previous = lastByWord.get(wordId)
      if (previous?.[0].exposedAt === row.exposedAt) previous.push(row)
      else lastByWord.set(wordId, [row])
    }
    const { unpairedContexts, eligibleMeaningInstances, ...mastery } = buildMastery(history, {
      packages, minCardsByInstance, includeUnpairedContexts: true, includeMeaningEligibility: true
    })
    const states = new Map(mastery.senses.map(state => [state.senseId, state]))
    const pool = buildLookupPool({ history: () => history }, content, {
      bookIds, masteredSenseIds: mastery.masteredSenseIds, continuingSenseIds: options.continuingSenseIds
    })
    const plans = pool.senses.map(sense => {
      const { wordId, senseId } = sense
      const state = states.get(senseId)
      if (state && state.wordId !== wordId) throw new Error('Changed review sense owner')
      const { fastTrack = false, tooEasy = false } = schedules.get(senseId) || {}
      const rows = (bySense.get(senseId) || []).filter(row => row.question.wordId === wordId)
      // Keep this sense's last contexts for retries, even if a different
      // sense of the same word was displayed more recently.
      const last = rows.filter(row => row.exposedAt === rows[rows.length - 1].exposedAt)
      for (const row of lastByWord.get(wordId) || []) {
        if (row.question.senseId !== senseId) last.push(row)
      }
      const seen = new Set(rows.map(row => row.question.contextId))
      const requiredSound = requiresSound(sense, policies.get(senseId) || [])
      const missing = []
      if (!state?.meaning) missing.push('meaning')
      if (!state?.usage) missing.push('usage')
      if (requiredSound && state?.soundForm.length !== 2) missing.push('soundForm')
      const soundAt = requiredSound && state?.soundForm.length === 1
        ? state.soundForm[0].submittedAt + config.soundHours * HOUR : null
      // A valid listening miss clears C03's masteredAt and both sound
      // checks. Keep a short deadline until the first new success starts
      // its own full cross-day interval.
      const retryAt = requiredSound && !state?.soundForm.length && state?.lastSoundError
        ? state.lastSoundError.submittedAt + config.errorDays * DAY : null
      const dueAt = soundAt ?? retryAt ?? reviewDate(state, rows, config, eligibleMeaningInstances)
      const due = dueAt !== null && dueAt <= at
      const gap = spacing(timeline, last, sense, at, config, tooEasy && !due && !sense.revisit)
      const plan = { ...sense, ...gap, fastTrack, tooEasy, missing, requiredSound, soundAt, dueAt, due }
      plan.cards = gap.remainingCards ? [] : candidates(plan, state, {
        cards: cards.get(senseId) || [], contexts: contexts.get(senseId) || [],
        seen, undated, last, now: at, available, unpaired: unpairedContexts.get(senseId)
      })
      return plan
    })
    return { mastery, pool, plans, minCardsByInstance }
  }

  function save(senseId, change) {
    const schedule = records.getSchedule(senseId) || { senseId }
    const updated = change(schedule.reviewClock || {})
    records.saveSchedule({ ...schedule, reviewClock: updated })
  }

  function rate(instanceId, rating) {
    const row = records.getInstance(instanceId)
    if (!row || row.legacy || !['fastTrack', 'tooEasy'].includes(rating)) {
      throw new Error('Invalid self-assessment')
    }
    save(row.question.senseId, clock => ({ ...clock, [rating]: true }))
  }

  // Reserve the historical interval before A02 publishes an exposure.
  // Failed reservations block the deal. An interrupted exposure leaves no
  // evidence and retrying the same instance can replace its unused gap.
  function expose(instanceId, cardId, blocks = []) {
    if (records.getInstance(instanceId)) return records.expose(instanceId, content, cardId, blocks)
    const plan = snapshot().plans.find(row => row.cards.some(card => card.cardId === cardId))
    if (!plan) throw new Error('Review card not eligible')
    if (plan.minCards) {
      save(plan.senseId, clock => {
        const gaps = new Map(clock.gaps)
        gaps.set(instanceId, plan.minCards)
        return { ...clock, gaps: [...gaps] }
      })
    }
    return records.expose(instanceId, content, cardId, blocks)
  }

  return { snapshot, rate, expose }
}

module.exports = { createReviewClock }
