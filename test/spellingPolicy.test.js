const test = require('node:test')
const assert = require('node:assert/strict')
const { getSpellingPolicy, getSenseSpellingPolicy } = require('../lib/spellingPolicy')
const { forms, samples, exceptions, policy, calibration } = require('./fixtures/spellingSamples')

function target(senseId, formId) {
  return { senseId, form: forms.find(form => form.id === formId) }
}

// Synthetic boundary data only. These values make no corpus or CEFR claims.
function basicReview({ senseId, form }) {
  return {
    senseId, form: { ...form }, reviewId: 'test-review', decision: 'basic',
    level: { scope: 'sense', senseId, cefr: 'A1', reference: 'test-level' },
    frequencies: ['SUBTLEX-UK', 'SUBTLEX-US'].map(corpus => ({
      corpus, text: form.text, sourceVersion: 'test-version', sourceRow: 2, zipf: 5
    }))
  }
}

test('the three sample decisions preserve every plan and both accepted colour spellings', () => {
  const modes = samples.map(({ senseId, question }) => question.acceptedAnswers.map(({ formId }) => {
    return getSpellingPolicy(target(senseId, formId), policy).mode
  }))
  assert.deepEqual(modes, [
    ['required'], ['exempt'], ['exempt'], ['required'], ['required'], ['required', 'required']
  ])
  for (const formId of ['f06', 'f07']) {
    const colour = target('s06', formId)
    const review = policy.reviews.find(row => row.form.id === formId)
    const reviews = [{ ...basicReview(colour), ...review }]
    assert.deepEqual(getSpellingPolicy(colour, { reviews }),
      { mode: 'required', reason: 'manual-decision', reviewId: review.reviewId })
  }
})

test('single letters cannot be split even with a recorded requirement', () => {
  for (const { senseId, formId } of exceptions) {
    const entry = target(senseId, formId)
    assert.equal(getSpellingPolicy(entry, policy).reason, 'reviewed-basic-sense')
    const unknown = { ...entry, senseId: 's99' }
    assert.equal(getSpellingPolicy(unknown, policy).mode, 'unsplittable')
    const senseForms = [{ senseId: unknown.senseId, wordId: entry.form.wordId, formIds: [formId] }]
    const sense = { id: unknown.senseId, wordId: entry.form.wordId }
    assert.equal(getSenseSpellingPolicy(sense, forms, { ...policy, senseForms }).mode, 'required')
    const reviews = [{ ...basicReview(entry), decision: 'required' }]
    assert.deepEqual(getSpellingPolicy(entry, { reviews }), { mode: 'unsplittable', reason: 'single-letter' })
  }
})

test('ship as a verb and other senses, forms and packages do not inherit exemptions', () => {
  const ship = target('s03', 'f03')
  assert.equal(getSpellingPolicy(ship).mode, 'required')
  assert.equal(getSpellingPolicy(target('s09', 'f03'), policy).mode, 'required') // to send goods
  assert.equal(getSpellingPolicy(target('s10', 'f02'), policy).mode, 'required') // to become
  for (const change of [{ id: 'f10', text: 'ships' }, { text: 'shipped' }, { wordId: 'w09' }, { locale: 'en-US' }]) {
    const form = { ...ship.form, ...change }
    assert.equal(getSpellingPolicy({ ...ship, form }, policy).mode, 'required')
  }
  assert.throws(() => getSpellingPolicy({ form: ship.form }, policy), /identity/)
})

test('neither length nor a source label selects an exercise', () => {
  const long = { senseId: 's20', form: { id: 'f20', wordId: 'w20', text: 'something', locale: 'en' } }
  for (const cefr of ['Pre-A1', 'A1']) {
    const review = basicReview(long)
    review.level.cefr = cefr
    assert.deepEqual(getSpellingPolicy(long, { reviews: [review] }),
      { mode: 'exempt', reason: 'reviewed-basic-sense', reviewId: review.reviewId })
  }
  const short = { senseId: 's21', form: { id: 'f21', wordId: 'w21', text: 'ox', locale: 'en' } }
  const raw = { ...short, ...basicReview(short), cefr: 'A1', common: true, decision: 'exempt' }
  assert.equal(getSpellingPolicy(raw, policy).mode, 'required')
})

test('basic everyday use requires a unique, traceable review and a level for this sense', () => {
  const entry = target('s01', 'f01')
  const record = basicReview(entry)
  for (const update of [
    { decision: 'pending' }, { reviewId: ' ' }, { level: undefined },
    { level: { ...record.level, senseId: 's12' } },
    { level: { ...record.level, scope: 'headword' } }, { level: { ...record.level, reference: '' } },
    { level: { ...record.level, cefr: 'A2' } }, { level: { ...record.level, cefr: 'unknown' } }
  ]) {
    assert.equal(getSpellingPolicy(entry, { reviews: [{ ...record, ...update }] }).mode, 'required')
  }
  const reviews = [record, { ...record, decision: 'exempt' }]
  assert.equal(getSpellingPolicy(entry, { reviews }).mode, 'required')
})

test('both corpora must clear the threshold for the exact spelling, without guesses or pooling', () => {
  const entry = target('s06', 'f07')
  const record = basicReview(entry)
  const [uk, us] = record.frequencies
  for (const frequencies of [
    undefined, true, [], [uk], [us], [uk, uk], [uk, us, us],
    [uk, { ...us, text: 'color' }], [{ ...uk, text: 'color' }, us],
    [uk, { ...us, sourceRow: 1 }], [uk, { ...us, sourceVersion: '' }], [uk, { ...us, corpus: 'estimate' }],
    [{ ...uk, zipf: 4.999 }, { ...us, zipf: 6 }],
    ...[4.999, 10, NaN, Infinity, '6', null].map(zipf => [uk, { ...us, zipf }])
  ]) {
    const reviews = [{ ...record, frequencies }]
    assert.deepEqual(getSpellingPolicy(entry, { reviews }),
      { mode: 'required', reason: 'insufficient-frequency' })
  }
})

test('real water and understand observations need separate sense reviews before exemption', () => {
  assert.deepEqual(calibration.map(row => row.form.text), ['water', 'understand', 'understand'])
  assert.deepEqual(calibration.map(row => getSpellingPolicy(row, policy).mode),
    ['required', 'required', 'required'])
  const reviews = calibration.map(row => ({ ...row, reviewId: 'simulated-' + row.senseId, decision: 'basic' }))
  assert.deepEqual(calibration.map(row => getSpellingPolicy(row, { reviews }).mode),
    ['exempt', 'exempt', 'required'])
  const waterPlants = { ...calibration[0], senseId: 's13' }
  assert.equal(getSpellingPolicy(waterPlants, { reviews }).mode, 'required')
})

test('only fully exempt senses export traceable two-dimension requirements to C03', () => {
  const outputs = policy.senseForms.map(({ senseId, wordId }) =>
    getSenseSpellingPolicy({ id: senseId, wordId }, forms, policy))
  const exempt = outputs.filter(row => row.mode === 'exempt')
  assert.deepEqual(exempt.map(row => row.senseId), ['s02', 's03', 's07', 's08'])
  const approvals = policy.reviews.filter(review => review.decision !== 'required')
  assert.deepEqual(exempt, approvals.map(review => ({
    senseId: review.senseId, wordId: review.form.wordId, mode: 'exempt', reviewIds: [review.reviewId]
  })))
  for (const row of outputs.filter(row => row.mode !== 'exempt')) {
    assert.equal(row.mode, 'required')
    assert.deepEqual(row.reviewIds, [])
  }
  assert.equal(getSenseSpellingPolicy({ id: 's09', wordId: 'w03' }, forms, policy).mode, 'required')
})

test('missing, conflicting or incomplete form evidence cannot lower the mastery requirement', () => {
  const sense = { id: 's06', wordId: 'w06' }
  const both = policy.reviews.filter(row => row.senseId === sense.id).map(row => ({ ...row, decision: 'exempt' }))
  const entry = policy.senseForms.find(row => row.senseId === sense.id)
  const options = { reviews: both, senseForms: [entry] }
  const required = { senseId: 's06', wordId: 'w06', mode: 'required', reviewIds: [] }
  assert.deepEqual(getSenseSpellingPolicy(sense, forms, options),
    { ...required, mode: 'exempt', reviewIds: both.map(row => row.reviewId) })
  for (const reviews of [[], [both[0]], [both[0], policy.reviews[3]], [...both, both[0]]]) {
    assert.deepEqual(getSenseSpellingPolicy(sense, forms, { ...options, reviews }), required)
  }
  for (const senseForms of [[], [entry, entry], [{ ...entry, wordId: 'w03' }],
    ...[[], ['f06'], ['f06', 'f06'], ['f06', 'f07', 'f03']].map(formIds => [{ ...entry, formIds }])]) {
    assert.deepEqual(getSenseSpellingPolicy(sense, forms, { ...options, senseForms }), required)
  }
  for (const partial of [[], forms.slice(0, 6), [...forms, forms[5]], [{ ...forms[5], text: '' }, forms[6]]]) {
    assert.deepEqual(getSenseSpellingPolicy(sense, partial, options), required)
  }
  const omittedVariant = { senseForms: [{ ...entry, formIds: ['f06'] }], reviews: [both[0]] }
  assert.deepEqual(getSenseSpellingPolicy(sense, forms, omittedVariant), required)
  assert.deepEqual(getSenseSpellingPolicy(sense, forms), required)
})
