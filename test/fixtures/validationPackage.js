// Synthetic validator input only. Paths, reviews and book membership are mock
// values, with no media bytes, real authorizations or changes to the live deck.
const samples = require('./spellingSamples')

function reviewed(row) {
  return { reviewStatus: 'approved', reviewId: 'mock-review/' + row.id, sourceId: 'test', ...row }
}

function makePackage(sampleId = 'q06') {
  const sample = structuredClone(samples.samples.find(row => row.id === sampleId))
  const { senseId, wordId, candidates, question } = sample
  const forms = structuredClone(samples.forms.filter(form => form.wordId === wordId))
  const [form] = forms
  const plans = structuredClone(samples.plans.filter(plan => forms.some(item => item.id === plan.formId)))
  const content = {
    contentVersion: 'B05-test-only',
    sources: [{ id: 'test', reviewStatus: 'approved', reviewId: 'mock-source', entryId: 'fixture',
      license: 'Test use only', attribution: 'EnglishNativer tests' }],
    words: [{ id: wordId, lemma: form.text }],
    forms,
    books: [{ id: 'cet6', sourceId: 'test', sourceVersion: 'mock' }],
    memberships: [{ wordId, bookId: 'cet6' }],
    senses: [reviewed({ id: senseId, wordId, primary: true, imageId: 'picture',
      definition: 'What makes red different from blue.', simplerDefinition: 'Red is one example.' })],
    images: [reviewed({ id: 'picture', senseId, alt: 'Red and blue paint.', path: 'paint.webp' })],
    spellingPolicies: [{ senseId, wordId, mode: 'required', reviewIds: [] }],
    policy: { senseForms: [{ senseId, wordId, formIds: forms.map(item => item.id) }], reviews: [] },
    contexts: [], examples: [], cards: [], plans: plans.map(reviewed), audio: []
  }

  const prompts = [
    ['Paint shop', 'Pick', 'one'],
    ['Fabric order', 'Show', 'this'],
    ['Phone settings', 'Change', 'the'],
    ['Art class', 'Try', 'that']
  ]
  for (const [i, [scene, verb, determiner]] of prompts.entries()) {
    const contextId = 'b05-c' + i
    const exampleId = 'b05-e' + i
    const prefix = verb + ' ' + determiner + ' '
    const text = prefix + form.text + '.'
    content.contexts.push({ id: contextId, senseId, scene })
    content.examples.push(reviewed({
      id: exampleId, contextId, text,
      target: { formId: form.id, start: prefix.length, end: text.length - 1 },
      lookups: [
        { start: 0, end: verb.length, gloss: 'Perform this action.' },
        { start: verb.length + 1, end: prefix.length - 1, gloss: 'Which one.' }
      ],
      wordAudioId: 'w' + i, sentenceAudioId: 's' + i
    }))
    for (const kind of ['word', 'sentence']) {
      content.audio.push(reviewed({
        id: kind[0] + i, kind, formId: form.id, exampleId, form: form.text, sentence: text,
        path: kind === 'word' ? 'word.mp3' : 'sentence' + i + '.mp3', accent: 'us', ipa: '/test/'
      }))
    }
  }

  const kinds = ['definition', 'synonym', 'cloze', 'listenChoice', 'spell', 'listenSpell', 'listenSpell']
  const dimensions = ['meaning', 'meaning', 'usage', 'practice', 'practice', 'soundForm', 'soundForm']
  for (const [i, kind] of kinds.entries()) {
    const context = [0, 1, 2, 3, 2, 2, 3][i]
    const card = reviewed({
      id: 'b05-q' + i, questionVersion: 1, senseId, kind, dimension: dimensions[i],
      contextId: 'b05-c' + context, exampleIds: ['b05-e' + context],
      question: { explanation: 'Think of the difference between red and blue.' }
    })
    if (kind === 'spell' || kind === 'listenSpell') {
      card.question.acceptedAnswers = structuredClone(question.acceptedAnswers)
      card.candidates = structuredClone(candidates)
    } else {
      const answer = ['What makes red different from blue', 'hue', form.text, form.text][i]
      card.question.correctOptionId = 'o0'
      card.question.options = [answer, 'month', 'fruit', 'number'].map((label, j) => ({
        id: 'o' + j, label,
        gloss: ['Like red or green.', 'Part of the year.', 'Food like apples.', 'Used for counting.'][j]
      }))
    }
    content.cards.push(card)
  }
  return content
}

module.exports = { makePackage }
