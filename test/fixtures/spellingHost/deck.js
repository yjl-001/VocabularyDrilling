// Synthetic prompts for UI checks only. Reuse B03 splits for banana and color.
const { forms, plans, samples } = require('../spellingSamples')

const prompts = {
  fruit: {
    sample: 'q04', before: 'She peeled a ', after: ' and sliced it onto her cereal.',
    definition: 'A long, curved fruit with a yellow skin.',
    explanation: 'She takes off the skin before slicing the fruit.'
  },
  shade: {
    sample: 'q06', before: 'The leaves change ', after: ' in autumn.',
    definition: 'What makes red different from green.',
    explanation: 'Green leaves can turn red in autumn.'
  },
  long: {
    before: 'We met at different gates because of a ', after: '.',
    definition: 'A mistake about what someone meant.',
    explanation: 'We each thought the other person meant a different gate.',
    blocks: ['mis', 'un', 'der', 'stand', 'ing'], distractors: ['dis', 'end', 'ter']
  },
  send: {
    before: 'We can ', after: ' the parcel today.',
    definition: 'To send goods to someone.',
    explanation: 'The parcel is ready to leave today.',
    blocks: ['sh', 'ip'], distractors: ['ch', 'eep']
  }
}

function deck(name, listening = false) {
  const { sample, before, after, definition, explanation, blocks, distractors } = prompts[name]
  const data = samples.find(item => item.id === sample)
  const wordId = data ? data.wordId : name
  const acceptedAnswers = data ? data.question.acceptedAnswers : [{ formId: name, planId: name, planVersion: 1 }]
  const wordForms = data ? forms.filter(form => form.wordId === wordId) : [{ id: name, wordId, text: blocks.join('') }]
  const form = wordForms[0]
  return {
    contentVersion: 'control-test', forms: wordForms,
    plans: data ? plans : [{ id: name, formId: name, planVersion: 1, blocks, distractors }],
    words: [{ id: wordId, lemma: form.text }],
    senses: [{ id: name, wordId, definition }],
    contexts: [{ id: name, senseId: name }],
    examples: [{
      id: name, contextId: name, text: before + form.text + after,
      target: { formId: form.id, start: before.length, end: before.length + form.text.length }
    }],
    cards: [{
      id: name, questionVersion: 1, senseId: name, contextId: name, exampleIds: [name],
      kind: listening ? 'listenSpell' : 'spell', dimension: listening ? 'soundForm' : 'practice',
      question: { acceptedAnswers, explanation }
    }]
  }
}

function memory() {
  const data = new Map()
  return {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: [...data.keys()] })
  }
}

module.exports = { deck, memory }
