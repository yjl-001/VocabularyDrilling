// B03 editorial drafts only. See docs/B03.md for cues, sources and review status.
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

/** @type {{id: string, wordId: string, question: import('../../lib/contentIdentity').Spelling,
 *          candidates: {id: string, text: string}[]}[]} */
const samples = [
  {
    id: 'q01', wordId: 'w01', candidates: tiles('der', 'an', 'stand', 'un', 'ter'),
    question: { acceptedAnswers: [{ formId: 'f01', planId: 'p01', planVersion: 1 }] }
  },
  {
    id: 'q02', wordId: 'w02', candidates: tiles('o', 'ow', 'g', 'k'),
    question: { acceptedAnswers: [{ formId: 'f02', planId: 'p02', planVersion: 1 }] }
  },
  {
    id: 'q03', wordId: 'w03', candidates: tiles('ip', 'ch', 'sh', 'eep'),
    question: { acceptedAnswers: [{ formId: 'f03', planId: 'p03', planVersion: 1 }] }
  },
  {
    id: 'q04', wordId: 'w04', candidates: tiles('na', 'ma', 'ba', 'nu', 'na'),
    question: { acceptedAnswers: [{ formId: 'f04', planId: 'p04', planVersion: 1 }] }
  },
  {
    id: 'q05', wordId: 'w05', candidates: tiles('ing', 'ed', 'jump', 't'),
    question: { acceptedAnswers: [{ formId: 'f05', planId: 'p05', planVersion: 1 }] }
  },
  {
    id: 'q06', wordId: 'w06', candidates: tiles('our', 'cul', 'or', 'col', 'ar'),
    question: {
      acceptedAnswers: [
        { formId: 'f06', planId: 'p06', planVersion: 1 },
        { formId: 'f07', planId: 'p07', planVersion: 1 }
      ]
    }
  }
]

const exceptions = [
  { formId: 'f08', reason: 'Single-letter article' },
  { formId: 'f09', reason: 'Single-letter pronoun' }
]

module.exports = { forms, plans, samples, exceptions }
