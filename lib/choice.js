const { questionRef } = require('./contentIdentity')

const PROMPTS = {
  definition: 'What does the highlighted word mean here?',
  synonym: 'Which word is closest in meaning here?',
  cloze: 'Which word fits the blank?',
  listenChoice: 'Listen. Which word did you hear?'
}

function normalize(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

// Block all registered forms, even when the lookup refers to another sense.
// Check the gloss too, so an adjacent word cannot reveal the hidden form.
function phrase(text) {
  return ' ' + text.toLowerCase().split(/[^a-z]+/).filter(Boolean).join(' ') + ' '
}

function lookupGuard(content, wordId) {
  const word = content.words.find(item => item.id === wordId)
  const forms = content.forms.filter(form => form.wordId === wordId).map(form => form.text)
  const targets = [word.lemma, ...forms].map(phrase)
  const senses = new Set(content.senses.filter(s => s.wordId === wordId).map(s => s.id))
  function reveals(text) {
    const words = phrase(text)
    return targets.some(target => words.includes(target))
  }
  function allowLookup(text, entry) {
    if (!entry?.gloss || senses.has(entry.senseId) || !/[a-z]/i.test(text)) return null
    if (reveals(text) || reveals(entry.gloss)) return null
    return { text, gloss: entry.gloss, senseId: entry.senseId }
  }
  return { allowLookup, reveals }
}

function prepareExample(example, form, masked, { allowLookup, reveals }) {
  const { text, target, id, lookups } = example
  const answer = text.slice(target.start, target.end)
  if (normalize(answer) !== normalize(form.text) || target.start < 0 || target.end > text.length) {
    throw new Error(`Invalid target: ${id}`)
  }
  const tokens = []
  const definitions = new Map()
  function append(start, end) {
    const pieces = text.slice(start, end).match(/[a-z]+(?:['’-][a-z]+)*|[^a-z]+/gi) || []
    for (const piece of pieces) {
      const stop = start + piece.length
      const lookup = lookups.find(item => item.start === start && item.end === stop)
      const entry = allowLookup(piece, lookup)
      if (entry) definitions.set(tokens.length, entry)
      tokens.push({ text: masked && reveals(piece) ? '____' : piece, interactive: Boolean(entry) })
      start = stop
    }
  }
  append(0, target.start)
  tokens.push({ text: masked ? '____' : answer, target: true, interactive: false })
  append(target.end, text.length)
  return {
    prompt: { id, tokens, sentenceAudioId: example.sentenceAudioId },
    full: { id, text, answer },
    definitions
  }
}

// One instance per presentation. Only prompt is intended for pre-answer rendering.
// The caller supplies successful audio playback and persists the first result.
function createChoice(content, cardId) {
  const ref = questionRef(content, cardId)
  const { kind, wordId, senseId, contextId, exampleIds } = ref
  if (!Object.hasOwn(PROMPTS, kind)) throw new Error(`Unsupported choice: ${kind}`)
  const { question } = content.cards.find(card => card.id === cardId)
  const { correctOptionId } = question
  const options = question.options.map(option => ({ ...option }))
  const byId = new Map(options.map(option => [option.id, option]))
  const right = byId.get(correctOptionId)
  if (!right || options.length !== 4 || byId.size !== 4 ||
      options.some(o => !o.id?.trim() || !o.label?.trim()) ||
      new Set(options.map(o => normalize(o.label))).size !== 4) {
    throw new Error(`Invalid options: ${cardId}`)
  }

  const guard = lookupGuard(content, wordId)
  const listening = kind === 'listenChoice'
  const masked = listening || kind === 'cloze'
  const examples = exampleIds.map(id => {
    const example = content.examples.find(item => item.id === id)
    const form = content.forms.find(item => item.id === example.target.formId)
    return prepareExample(example, form, masked, guard)
  })
  const { definition } = content.senses.find(sense => sense.id === senseId)
  const { scene } = content.contexts.find(context => context.id === contextId)
  // Authored sentence rationale and distractor feedback take precedence over
  // the basic glosses in the original A01 fixture.
  const explanation = question.explanation || right.gloss
  const dimension = listening || ref.dimension === 'practice' ? 'practice' : masked ? 'usage' : 'meaning'
  let submitted = false
  return {
    prompt: {
      kind,
      instruction: PROMPTS[kind],
      hint: kind === 'cloze' && !guard.reveals(scene) ? scene : '',
      examples: examples.map(example => example.prompt),
      options: options.map(({ id, label }) => ({ id, label }))
    },
    lookupToken(exampleId, index) {
      const example = examples.find(item => item.full.id === exampleId)
      const entry = example?.definitions.get(index)
      return entry ? { ...entry } : null
    },
    lookupOption(optionId) {
      const option = byId.get(optionId)
      return option ? guard.allowLookup(option.label, option) : null
    },
    submit(optionId, { audioPlayed = false } = {}) {
      const selected = byId.get(optionId)
      if (submitted || !selected || (listening && audioPlayed !== true)) return null
      submitted = true
      return {
        optionId,
        correct: optionId === correctOptionId,
        kind,
        dimension,
        feedback: {
          selected,
          correctOption: right,
          definition,
          explanation,
          contrast: selected === right ? '' : selected.feedback || selected.gloss,
          examples: examples.map(example => example.full)
        }
      }
    }
  }
}

module.exports = { createChoice }
