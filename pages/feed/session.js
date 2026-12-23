const { sample } = require('../../content/englishSample')
const { createChoice } = require('../../lib/choice')
const { createLearningRecords } = require('../../lib/learningRecords')
const { LEGACY_VERSION } = require('../../lib/legacySample')

const { cards, contentVersion } = sample
const labels = { definition: 'Meaning', synonym: 'Synonym', cloze: 'In context' }

function displayCard(index, id, record) {
  const card = cards[index]
  const choice = createChoice(sample, card.id)
  const { kind, instruction, hint, options, examples } = choice.prompt
  const skipped = record?.skippedAt != null
  const revealed = skipped && record.revealedAt != null
  const attempt = record?.attempt
  const selected = attempt?.optionId
  // Replay a saved choice (or show a skipped card's solution) for display only.
  const result = attempt || revealed ? choice.submit(selected || card.question.correctOptionId) : null
  const solution = result?.feedback
  const tokens = examples[0].tokens.map((token, i) => ({
    ...token, id: i,
    text: token.target && solution ? solution.examples[0].answer : token.text
  }))
  return {
    id, kind, instruction, hint, tokens, label: labels[kind],
    answered: Boolean(attempt), skipped, revealed, correct: attempt?.correct ?? null,
    feedback: solution ? {
      word: solution.examples[0].answer,
      definition: solution.definition,
      explanation: solution.explanation,
      contrast: solution.contrast
    } : null,
    // A missing lookup on just one cloze option would identify the answer.
    canLookUpOptions: kind !== 'cloze' || Boolean(solution),
    options: options.map(option => ({
      ...option,
      state: !solution ? '' : option.id === solution.correctOption.id ? 'correct'
        : option.id === selected ? 'wrong' : 'dim'
    }))
  }
}

function createFeed(storage) {
  const records = createLearningRecords(storage)
  let round
  let nextIndex
  let visitState
  let initialIndex

  function instance(index) {
    return `${contentVersion}:${round}:${cards[index].id}`
  }

  function visit(index) {
    const id = instance(index)
    // A migrated or fast-forwarded cursor can pass cards never shown in
    // English. Remember the first visit across a write-then-throw retry.
    if (visitState?.id !== id) {
      visitState = { id, reviewing: records.getInstance(id) !== null }
    }
    const record = records.expose(id, sample, cards[index].id)
    // Commit the next unseen position only after the exposure. If the second
    // write fails, retrying this same ID leaves the first record untouched.
    if (index >= nextIndex) {
      records.savePosition({ contentVersion, round, index: index + 1 })
      nextIndex = index + 1
    }
    return displayCard(index, id, record)
  }

  function open() {
    // Retry an interrupted open on the original card even if the cursor
    // write succeeded just before the storage API reported an error.
    if (initialIndex !== undefined) return start(initialIndex)
    records.migrateLegacySample()
    const saved = records.getPosition()
    if (saved && saved.contentVersion !== LEGACY_VERSION && saved.contentVersion !== contentVersion) {
      throw new Error('Unsupported saved position')
    }
    round = saved?.contentVersion === contentVersion ? saved.round : 1
    nextIndex = saved === null ? 0 : saved.index
    if (!Number.isSafeInteger(round) || round < 1 || !Number.isInteger(nextIndex) ||
        nextIndex < 0 || nextIndex > cards.length) throw new Error('Invalid saved position')
    initialIndex = Math.min(nextIndex, cards.length - 1)
    return start(initialIndex)
  }

  function start(current) {
    const views = cards.map((card, i) => {
      const id = instance(i)
      return displayCard(i, id, records.getInstance(id))
    })
    views[current] = visit(current)
    return { current, cards: views }
  }

  function move(previous, next) {
    const changes = {}
    if (next > previous) {
      const id = instance(previous)
      changes[`cards[${previous}]`] = displayCard(previous, id, records.skip(id))
    }
    changes[`cards[${next}]`] = visit(next)
    return changes
  }

  function answer(index, optionId) {
    const id = instance(index)
    const result = createChoice(sample, cards[index].id).submit(optionId)
    if (!result) return
    return displayCard(index, id, records.submit(id, result))
  }

  function reveal(index) {
    const id = instance(index)
    return displayCard(index, id, records.reveal(id))
  }

  function lookup(index, view, { token, option }) {
    const card = cards[index]
    const example = sample.examples.find(item => item.id === card.exampleIds[0])
    const choice = createChoice(sample, card.id)
    let entry
    if (option !== undefined) {
      if (!view.canLookUpOptions) return null
      entry = choice.lookupOption(option)
      if (!entry && view.feedback && option === card.question.correctOptionId) {
        entry = { text: view.feedback.word, gloss: view.feedback.definition }
      }
    } else {
      entry = choice.lookupToken(example.id, token)
    }
    if (!entry) return null
    if (!visitState.reviewing && !view.skipped) records.query(view.id, {
      exampleId: example.id, sentence: example.text, optionId: option,
      form: entry.text, gloss: entry.gloss
    })
    return { word: entry.text, gloss: entry.gloss }
  }

  function skipLast() {
    const index = cards.length - 1
    const id = instance(index)
    return displayCard(index, id, records.skip(id))
  }

  function restart(currentRound) {
    // Retries must reuse the very same round even after a partial write.
    round = currentRound + 1
    nextIndex = 0
    return start(0)
  }

  return { open, move, answer, reveal, lookup, skipLast, restart, getRound: () => round }
}

module.exports = { createFeed }
