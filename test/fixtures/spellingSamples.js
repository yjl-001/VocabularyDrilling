// B03 editorial samples only. See docs/B03.md for cues, sources and review status.
// IDs belong to this fixture, independently of the live sample and book lists.
/** @type {import('../../lib/contentIdentity').Form[]} */
const forms = [
  { id: 'f01', wordId: 'w01', text: 'understand', locale: 'en' },
  { id: 'f02', wordId: 'w02', text: 'go', locale: 'en' },
  { id: 'f03', wordId: 'w03', text: 'ship', locale: 'en' },
  { id: 'f04', wordId: 'w04', text: 'banana', locale: 'en' },
  { id: 'f05', wordId: 'w05', text: 'jumped', locale: 'en' },
  { id: 'f06', wordId: 'w06', text: 'color', locale: 'en-US' },
  { id: 'f07', wordId: 'w06', text: 'colour', locale: 'en-GB' },
  { id: 'f08', wordId: 'w07', text: 'a', locale: 'en' },
  { id: 'f09', wordId: 'w08', text: 'I', locale: 'en' }
]

/** @type {import('../../lib/contentIdentity').SpellingPlan[]} */
const plans = [
  { id: 'p01', formId: 'f01', planVersion: 1, blocks: ['un', 'der', 'stand'], distractors: ['an', 'ter'] },
  { id: 'p02', formId: 'f02', planVersion: 1, blocks: ['g', 'o'], distractors: ['ow', 'k'] },
  { id: 'p03', formId: 'f03', planVersion: 1, blocks: ['sh', 'ip'], distractors: ['ch', 'eep'] },
  { id: 'p04', formId: 'f04', planVersion: 1, blocks: ['ba', 'na', 'na'], distractors: ['ma', 'nu'] },
  { id: 'p05', formId: 'f05', planVersion: 1, blocks: ['jump', 'ed'], distractors: ['t', 'ing'] },
  { id: 'p06', formId: 'f06', planVersion: 1, blocks: ['col', 'or'], distractors: ['cul', 'ar'] },
  { id: 'p07', formId: 'f07', planVersion: 1, blocks: ['col', 'our'], distractors: ['cul', 'ar'] }
]

// One fixed display per sample. Slot IDs are presentation-local, including both na tiles.
function tiles(...texts) {
  return texts.map((text, index) => ({ id: 'b' + index, text }))
}

/** @type {{id: string, wordId: string, senseId: string, question: import('../../lib/contentIdentity').Spelling,
 *          candidates: {id: string, text: string}[]}[]} */
const samples = [
  {
    id: 'q01', wordId: 'w01', senseId: 's01', candidates: tiles('der', 'an', 'stand', 'un', 'ter'),
    question: { acceptedAnswers: [{ formId: 'f01', planId: 'p01', planVersion: 1 }] }
  },
  {
    id: 'q02', wordId: 'w02', senseId: 's02', candidates: tiles('o', 'ow', 'g', 'k'),
    question: { acceptedAnswers: [{ formId: 'f02', planId: 'p02', planVersion: 1 }] }
  },
  {
    id: 'q03', wordId: 'w03', senseId: 's03', candidates: tiles('ip', 'ch', 'sh', 'eep'),
    question: { acceptedAnswers: [{ formId: 'f03', planId: 'p03', planVersion: 1 }] }
  },
  {
    id: 'q04', wordId: 'w04', senseId: 's04', candidates: tiles('na', 'ma', 'ba', 'nu', 'na'),
    question: { acceptedAnswers: [{ formId: 'f04', planId: 'p04', planVersion: 1 }] }
  },
  {
    id: 'q05', wordId: 'w05', senseId: 's05', candidates: tiles('ing', 'ed', 'jump', 't'),
    question: { acceptedAnswers: [{ formId: 'f05', planId: 'p05', planVersion: 1 }] }
  },
  {
    id: 'q06', wordId: 'w06', senseId: 's06', candidates: tiles('our', 'cul', 'or', 'col', 'ar'),
    question: {
      acceptedAnswers: [
        { formId: 'f06', planId: 'p06', planVersion: 1 },
        { formId: 'f07', planId: 'p07', planVersion: 1 }
      ]
    }
  }
]

const exceptions = [
  { formId: 'f08', senseId: 's07', reason: 'Single-letter article' },
  { formId: 'f09', senseId: 's08', reason: 'Single-letter pronoun' }
]

// Independent snapshots of the reviewed targets. Reusing an ID after an edit
// must not silently update the decision. See docs/B03.md for the sense cues.
const reviewId = 'e66d31cbaa3c/2026-12-19T20:10:12+08:00'
const exceptionReviewId = 'e66d31cbaa3c/2026-12-19T19:10:18+08:00'
const policy = {
  senseForms: [
    { senseId: 's01', wordId: 'w01', formIds: ['f01'] },
    { senseId: 's02', wordId: 'w02', formIds: ['f02'] },
    { senseId: 's03', wordId: 'w03', formIds: ['f03'] },
    { senseId: 's04', wordId: 'w04', formIds: ['f04'] },
    { senseId: 's05', wordId: 'w05', formIds: ['f05'] },
    { senseId: 's06', wordId: 'w06', formIds: ['f06', 'f07'] },
    { senseId: 's07', wordId: 'w07', formIds: ['f08'] },
    { senseId: 's08', wordId: 'w08', formIds: ['f09'] }
  ],
  reviews: [
    { senseId: 's02', form: { id: 'f02', wordId: 'w02', text: 'go', locale: 'en' },
      reviewId: reviewId + '/q02', decision: 'exempt' },
    { senseId: 's03', form: { id: 'f03', wordId: 'w03', text: 'ship', locale: 'en' },
      reviewId: reviewId + '/q03', decision: 'exempt' },
    { senseId: 's06', form: { id: 'f06', wordId: 'w06', text: 'color', locale: 'en-US' },
      reviewId: reviewId + '/q06', decision: 'required' },
    { senseId: 's06', form: { id: 'f07', wordId: 'w06', text: 'colour', locale: 'en-GB' },
      reviewId: reviewId + '/q06', decision: 'required' },
    {
      ...calibrationRow('s07', { id: 'f08', wordId: 'w07', text: 'a', locale: 'en' },
        'A1', 1951, 7.38, 2, 7.309359959310182),
      reviewId: exceptionReviewId + '/f08', decision: 'basic'
    },
    {
      ...calibrationRow('s08', { id: 'f09', wordId: 'w08', text: 'I', locale: 'en' },
        'A1', 1952, 7.33, 31883, 7.601151249268709),
      reviewId: exceptionReviewId + '/f09', decision: 'basic'
    }
  ]
}

// Observations alone do not confer an exemption. Rows include the header.
function calibrationRow(senseId, form, cefr, ukRow, ukZipf, usRow, usZipf) {
  const text = form.text
  return {
    senseId, form,
    level: {
      scope: 'sense', senseId, cefr,
      reference: 'https://dictionary.cambridge.org/dictionary/learner-english/' + text.toLowerCase()
    },
    frequencies: [
      { corpus: 'SUBTLEX-UK', sourceVersion: 'e40d83af55eb', sourceRow: ukRow, text, zipf: ukZipf },
      { corpus: 'SUBTLEX-US', sourceVersion: '458128f90a28', sourceRow: usRow, text, zipf: usZipf }
    ]
  }
}

const calibration = [
  calibrationRow('s11', { id: 'f11', wordId: 'w11', text: 'water', locale: 'en' },
    'A1', 2226, 5.53, 72157, 5.351738198028865),
  calibrationRow('s01', { ...forms[0] }, 'A1', 2379, 5.32, 69116, 5.682875161815588),
  calibrationRow('s12', { ...forms[0] }, 'A2', 2379, 5.32, 69116, 5.682875161815588)
]

module.exports = { forms, plans, samples, exceptions, policy, calibration }
