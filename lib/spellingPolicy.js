// Editorial screening threshold for each corpus, independent of CEFR.
const MIN_DAILY_ZIPF = 5

function validForm(form) {
  return form && [form.wordId, form.id, form.text, form.locale].every(hasText)
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

// SUBTLEX reports frequencies by spelling, not by sense. A high-frequency
// lemma or regional variant cannot supply a missing observation for this form.
function hasDailyFrequency(observations, text) {
  if (!Array.isArray(observations)) return false
  return ['SUBTLEX-UK', 'SUBTLEX-US'].every(corpus => {
    const rows = observations.filter(row => row?.corpus === corpus && row.text === text)
    if (rows.length !== 1) return false
    const { sourceVersion, sourceRow, zipf } = rows[0]
    return hasText(sourceVersion) && Number.isSafeInteger(sourceRow) && sourceRow > 1 &&
      Number.isFinite(zipf) && zipf >= MIN_DAILY_ZIPF && zipf <= 9
  })
}

/**
 * Pass the approved records for this package separately from source metadata.
 * This selects a default exercise, never a learning result or a spelling plan.
 * @typedef {{corpus: string, sourceVersion: string, sourceRow: number, text: string, zipf: number}} Observation
 * @typedef {{senseId: string, form: import('./contentIdentity').Form,
 *   reviewId: string, decision: 'required'|'exempt'|'basic',
 *   level?: {scope: 'sense', senseId: string, cefr: string, reference: string},
 *   frequencies?: Observation[]}} SpellingReview
 * @param {{senseId: string, form: import('./contentIdentity').Form}} target
 * @param {{reviews: SpellingReview[]}} [policy]
 */
function getSpellingPolicy({ senseId, form }, policy) {
  if (!hasText(senseId) || !validForm(form)) {
    throw new Error('Missing spelling target identity')
  }
  const result = evaluateReview(senseId, form, policy)
  if (/^[a-z]$/i.test(form.text) && result.mode !== 'exempt') {
    return { mode: 'unsplittable', reason: 'single-letter' }
  }
  return result
}

function evaluateReview(senseId, form, policy) {
  const reviews = Array.isArray(policy?.reviews) ? policy.reviews : []
  const matches = reviews.filter(row => row?.senseId === senseId && row.form?.id === form.id)
  const [review] = matches
  if (matches.length !== 1 || !hasText(review.reviewId) ||
      review.form.wordId !== form.wordId || review.form.text !== form.text ||
      review.form.locale !== form.locale) {
    return { mode: 'required', reason: 'unverified-review' }
  }

  // Explicit decisions are local exceptions. Only a reviewed, everyday sense
  // without an explicit exception can qualify through the general rule.
  if (review.decision === 'required' || review.decision === 'exempt') {
    return { mode: review.decision, reason: 'manual-decision', reviewId: review.reviewId }
  }
  const { level, frequencies } = review
  if (review.decision !== 'basic' || level?.scope !== 'sense' || level.senseId !== senseId ||
      !hasText(level.reference) || !['Pre-A1', 'A1'].includes(level.cefr)) {
    return { mode: 'required', reason: 'unverified-basic-sense' }
  }
  if (!hasDailyFrequency(frequencies, form.text)) {
    return { mode: 'required', reason: 'insufficient-frequency' }
  }
  return { mode: 'exempt', reason: 'reviewed-basic-sense', reviewId: review.reviewId }
}

// The complete form inventory belongs to the package. A single card, the
// observed answers or a subset of available forms cannot define that inventory.
/**
 * @param {{id: string, wordId: string}} sense
 * @param {import('./contentIdentity').Form[]} forms
 * @param {{reviews: SpellingReview[], senseForms: {wordId: string, senseId: string, formIds: string[]}[]}} policy
 */
function getSenseSpellingPolicy({ id: senseId, wordId }, forms, policy) {
  if (!hasText(senseId) || !hasText(wordId)) throw new Error('Missing sense identity')
  const required = { senseId, wordId, mode: 'required', reviewIds: [] }
  if (!Array.isArray(forms) || !Array.isArray(policy?.senseForms) || !Array.isArray(policy.reviews)) {
    return required
  }

  const entries = policy.senseForms.filter(row => row?.senseId === senseId)
  if (entries.length !== 1 || entries[0].wordId !== wordId) return required
  const { formIds } = entries[0]
  if (!Array.isArray(formIds) || !formIds.length || new Set(formIds).size !== formIds.length) return required
  if (policy.reviews.some(row => row?.senseId === senseId && !formIds.includes(row.form?.id))) return required

  // A form with no assignment could be an omitted alternative for this sense.
  const assigned = policy.senseForms.filter(row => row?.wordId === wordId && hasText(row.senseId))
  const known = new Set(assigned.flatMap(row => Array.isArray(row.formIds) ? row.formIds : []))
  if (forms.some(form => form?.wordId === wordId && !known.has(form.id))) return required

  const reviewIds = []
  for (const id of formIds) {
    const matches = forms.filter(form => form?.id === id)
    const [form] = matches
    if (matches.length !== 1 || !validForm(form) || form.wordId !== wordId) return required
    const result = getSpellingPolicy({ senseId, form }, policy)
    if (result.mode !== 'exempt') return required
    reviewIds.push(result.reviewId)
  }
  return { senseId, wordId, mode: 'exempt', reviewIds }
}

module.exports = { getSpellingPolicy, getSenseSpellingPolicy }
