const { getSenseSpellingPolicy, getSpellingPolicy } = require('../spellingPolicy')
const { approvedIfPresent, currentVersion, identifier, english, filled } = require('./text')

// These two identity namespaces describe the same reviewed colour use
// (B03 q06 and A01). The verb w2/s3 must not inherit this decision.
// Resolve by spelling and locale so a valid A05 form-ID migration survives.
const COLOUR_SENSES = new Map([['w06', 's06'], ['w2', 's2']])

function reviewedVariants({ wordId, id }, forms, required, fail) {
  if (COLOUR_SENSES.get(wordId) !== id) return []
  const variants = [['color', 'en-US'], ['colour', 'en-GB']]
  for (const [text, locale] of variants) {
    if (!forms.some(form => form.text === text && form.locale === locale && required.has(form.id))) {
      fail('missing required regional spelling ' + text)
    }
  }
  return variants.map(([text]) => text)
}

// Keep the independent B03 inventory. Inferring an inventory from cards
// would silently exempt senses whose required variants have no cards yet.
function checkPolicy({ contentVersion, policy, spellingPolicies }, index, location, root) {
  if (!Array.isArray(policy?.senseForms) || !Array.isArray(policy?.reviews)) {
    root.fail('expected policy.senseForms and policy.reviews')
    return new Map()
  }
  function checkMetadata(row, table) {
    if (!approvedIfPresent(row)) {
      location(row, table, row.reviewId || row.senseId).fail('unapproved spelling policy')
    }
    if (!currentVersion(contentVersion, row, row?.form, row?.level, row?.frequencies)) {
      location(row, table, row.reviewId || row.senseId).fail('mismatched contentVersion')
    }
  }
  checkMetadata(policy, 'policy')
  const snapshots = new Map()
  if (spellingPolicies !== undefined && !Array.isArray(spellingPolicies)) root.fail('invalid spellingPolicies')
  for (const row of Array.isArray(spellingPolicies) ? spellingPolicies : []) {
    checkMetadata(row, 'spellingPolicies')
    if (!index.senses.has(row?.senseId) || snapshots.has(row.senseId)) {
      location(row, 'spellingPolicies', row?.senseId).fail('unknown or duplicate spelling policy')
      continue
    }
    snapshots.set(row.senseId, row)
  }
  const byWord = Map.groupBy(index.forms.values(), form => form.wordId)
  const assignments = Map.groupBy(policy.senseForms, item => item?.wordId)
  const reviews = Map.groupBy(policy.reviews, item => item?.senseId)
  const result = new Map()
  const assigned = new Set()
  for (const item of policy.senseForms) {
    checkMetadata(item, 'policy.senseForms')
    const sense = index.senses.get(item?.senseId)
    const { fail } = location(sense, 'policy.senseForms', sense?.id)
    if (!sense || !index.words.has(sense.wordId) || sense.wordId !== item.wordId || result.has(sense.id) ||
        !Array.isArray(item.formIds) || !item.formIds.length || new Set(item.formIds).size !== item.formIds.length ||
        item.formIds.some(id => index.forms.get(id)?.wordId !== sense.wordId)) {
      fail('invalid or duplicate sense-form inventory')
      continue
    }
    const scoped = { senseForms: assignments.get(item.wordId), reviews: reviews.get(item.senseId) || [] }
    const forms = byWord.get(item.wordId)
    const { mode, reviewIds } = getSenseSpellingPolicy(sense, forms, scoped)
    const snapshot = snapshots.get(sense.id)
    if (!snapshot) {
      location(sense, 'spellingPolicies', sense.id).gap('missing runtime spelling policy')
    } else if (snapshot.wordId !== sense.wordId || snapshot.mode !== mode ||
        !Array.isArray(snapshot.reviewIds) || snapshot.reviewIds.length !== reviewIds.length ||
        reviewIds.some((id, i) => id !== snapshot.reviewIds[i])) {
      fail('runtime spellingPolicies contradict the reviewed inventory')
    }
    const required = new Set()
    for (const id of item.formIds) {
      assigned.add(id)
      const form = index.forms.get(id)
      if (!identifier(form.locale) || !english(form.text)) continue
      const decision = getSpellingPolicy({ senseId: item.senseId, form }, scoped)
      if (decision.mode === 'required') required.add(id)
      if (decision.mode === 'unsplittable') {
        location(sense, 'forms', id).gap('single-letter form cannot be split and has no approved exemption')
      }
      if (scoped.reviews.some(row => row.form?.id === id) && !identifier(decision.reviewId)) {
        fail('invalid or conflicting spelling review for ' + id)
      }
    }
    const variants = reviewedVariants(sense, forms, required, fail)
    result.set(sense.id, { mode, required, variants, formIds: new Set(item.formIds) })
  }
  for (const row of policy.reviews) {
    checkMetadata(row, 'policy.reviews')
    const { fail } = location(row, 'policy.reviews', row?.reviewId)
    if (!result.get(row?.senseId)?.formIds.has(row?.form?.id) || !approvedIfPresent(row.form)) {
      fail('unbound or unapproved spelling review')
    }
    // B03 checks scope, CEFR, spelling, row numbers and frequency thresholds.
    // A placeholder still counts as non-empty there, but cannot identify a source.
    if (row?.decision === 'basic' && (!filled(row.level?.reference) || !approvedIfPresent(row.level) ||
        !Array.isArray(row.frequencies) ||
        row.frequencies.some(item => !filled(item?.sourceVersion) || !approvedIfPresent(item)))) {
      fail('missing or unapproved basic exemption source')
    }
  }
  for (const form of index.forms.values()) {
    if (!assigned.has(form.id)) location(form, 'forms', form.id).fail('unassigned form')
  }
  for (const sense of index.senses.values()) {
    if (!result.has(sense.id)) location(sense, 'senses', sense.id).fail('missing sense-form inventory')
  }
  return result
}

module.exports = { checkPolicy }
