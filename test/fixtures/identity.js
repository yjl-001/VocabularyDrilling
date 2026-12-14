// Synthetic draft only. No real media, verified book claims or editorial approval.
const { tokenize } = require('../../lib/feed')

function sampleLookups(sentence) {
  let end = 0
  return tokenize(sentence, 'durable').flatMap(token => {
    const start = end
    end += token.text.length
    return token.interactive ? [{ start, end, gloss: token.gloss }] : []
  })
}

// Freeze the two original sentences independently of the live deck.
const boots = 'The durable boots lasted through many winters.'
const bag = 'A durable bag can carry heavy books for years.'

/** @type {import('../../lib/contentIdentity').ContentPackage} */
const content = {
  contentVersion: 'fixture-v1',
  sources: [
    { id: 'draft', entryId: 'A01', license: 'test only', attribution: 'Project fixture' },
    { id: 'sample', entryId: 'durable', license: 'prototype', attribution: 'content/SOURCES.md' }
  ],
  books: [
    { id: 'cet6', sourceId: 'draft', sourceVersion: 'mock-a' },
    { id: 'ielts', sourceId: 'draft', sourceVersion: 'mock-b' }
  ],
  memberships: [
    { bookId: 'cet6', wordId: 'w1' },
    { bookId: 'ielts', wordId: 'w1' },
    { bookId: 'ielts', wordId: 'w2' }
  ],
  words: [{ id: 'w1', lemma: 'durable' }, { id: 'w2', lemma: 'color' }],
  forms: [
    { id: 'f1', wordId: 'w1', text: 'durable', locale: 'en' },
    { id: 'f2', wordId: 'w2', text: 'color', locale: 'en-US' },
    { id: 'f3', wordId: 'w2', text: 'colour', locale: 'en-GB' },
    { id: 'f4', wordId: 'w2', text: 'colored', locale: 'en-US' }
  ],
  senses: [
    { id: 's1', wordId: 'w1', primary: true, definition: 'Able to last a long time.' },
    { id: 's2', wordId: 'w2', primary: true, definition: 'What makes red different from blue.', imageId: 'i1' },
    { id: 's3', wordId: 'w2', primary: false, definition: 'To fill a drawing with paint or crayons.' }
  ],
  contexts: [
    { id: 'c1', senseId: 's1', scene: 'Winter boots' },
    { id: 'c2', senseId: 's1', scene: 'Carrying books' },
    { id: 'c3', senseId: 's2', scene: 'Naming a shade' }
  ],
  examples: [
    {
      id: 'e1', contextId: 'c1', text: boots, sourceId: 'sample',
      target: { formId: 'f1', start: 4, end: 11 }, lookups: sampleLookups(boots)
    },
    {
      id: 'e2', contextId: 'c2', text: bag, sourceId: 'sample',
      target: { formId: 'f1', start: 2, end: 9 }, lookups: sampleLookups(bag)
    },
    {
      id: 'e3', contextId: 'c3', text: 'Blue is a color.', sourceId: 'draft',
      target: { formId: 'f2', start: 10, end: 15 },
      lookups: [
        { start: 0, end: 4, gloss: 'Like the sky on a clear day.' },
        { start: 5, end: 7, gloss: 'A form of be.' },
        { start: 8, end: 9, gloss: 'One, without saying which one.' }
      ],
      wordAudioId: 'a1', sentenceAudioId: 'a2'
    }
  ],
  audio: [
    { id: 'a1', kind: 'word', exampleId: 'e3', formId: 'f2', sourceId: 'draft' },
    { id: 'a2', kind: 'sentence', exampleId: 'e3', formId: 'f2', sourceId: 'draft' }
  ],
  images: [{ id: 'i1', senseId: 's2', alt: 'Red and blue paint side by side.', sourceId: 'draft' }],
  plans: [
    { id: 'p1', formId: 'f2', planVersion: 3, blocks: ['col', 'or'], distractors: ['ar'] },
    { id: 'p2', formId: 'f3', planVersion: 1, blocks: ['col', 'our'], distractors: ['ar'] }
  ],
  cards: [
    {
      id: 'q1', questionVersion: 2, senseId: 's2', contextId: 'c3', exampleIds: ['e3'],
      kind: 'cloze', dimension: 'usage',
      question: {
        correctOptionId: 'o1',
        options: [
          { id: 'o1', label: 'color', senseId: 's2', gloss: 'Something like red or green.' },
          { id: 'o2', label: 'month', gloss: 'One of twelve parts of a year.' },
          { id: 'o3', label: 'fruit', gloss: 'Food like an apple.' },
          { id: 'o4', label: 'number', gloss: 'Something used to count.' }
        ]
      }
    },
    {
      id: 'q2', questionVersion: 1, senseId: 's2', contextId: 'c3', exampleIds: ['e3'],
      kind: 'listenSpell', dimension: 'soundForm',
      question: {
        acceptedAnswers: [
          { formId: 'f2', planId: 'p1', planVersion: 3 },
          { formId: 'f3', planId: 'p2', planVersion: 1 }
        ]
      }
    }
  ]
}

/** @type {import('../../lib/contentIdentity').LegacyMapping[]} */
const legacyMappings = [
  { contentVersion: 'sample-2026-10-11-v1', cardId: 'durable-1', legacyKind: 'zhDefinition', senseId: 's1', exampleId: 'e1' },
  { contentVersion: 'sample-2026-10-11-v1', cardId: 'durable-2', legacyKind: 'enSynonym', senseId: 's1', exampleId: 'e2' }
]

module.exports = { content, legacyMappings }
