const { questionRef } = require('./contentIdentity')

// Bound work even if an invalid plan set has no safe permutation.
const MAX_SEARCH_STEPS = 4096
const WORD = /^[A-Za-z]+(?:[ '’-][A-Za-z]+)*$/
const BLOCK = /^[ '’-]?[A-Za-z]+(?:[ '’-][A-Za-z]+)*[ '’-]?$/

function spellingMaterials(content, cardId) {
  const ref = questionRef(content, cardId)
  if (ref.kind !== 'spell' && ref.kind !== 'listenSpell') {
    throw new Error(`Unsupported spelling card: ${cardId}`)
  }
  const copies = new Map()
  const extras = new Set()
  const answers = ref.plans.map(({ formId, planId }) => {
    const { text } = content.forms.find(form => form.id === formId)
    const { blocks, distractors } = content.plans.find(plan => plan.id === planId)
    if (!WORD.test(text) || !Array.isArray(blocks) || blocks.length < 2 || !Array.isArray(distractors) ||
        [...blocks, ...distractors].some(tile => typeof tile !== 'string' || !BLOCK.test(tile)) ||
        blocks.join('') !== text) {
      throw new Error(`Invalid spelling plan: ${planId}`)
    }
    // Each answer must be possible independently. Shared tiles (col in
    // color/colour) need one slot, repeated tiles (na in banana) need two.
    const count = new Map()
    for (const tile of blocks) {
      count.set(tile, (count.get(tile) || 0) + 1)
      copies.set(tile, Math.max(copies.get(tile) || 0, count.get(tile)))
    }
    for (const tile of distractors) extras.add(tile)
    return { formId, text, blocks: [...blocks] }
  })
  const pool = [...copies].flatMap(([text, count]) => Array(count).fill(text)).concat([...extras])
  if (!extras.size || [...extras].some(tile => copies.has(tile)) ||
      pool.some(tile => revealsAnswer([tile], answers))) {
    throw new Error(`Invalid spelling pool: ${cardId}`)
  }
  const examples = ref.exampleIds.map(id => {
    const { text, target } = content.examples.find(example => example.id === id)
    const answer = answers.find(item => item.formId === target.formId)
    if (!answer) throw new Error(`Missing example spelling: ${id}`)
    return { id, text, answer }
  })
  return { ref, answers, pool, examples }
}

// A learner can skip intervening tiles and read a word bounded by spaces or
// punctuation inside the first or last tile. Only the display check folds
// case, spaces and apostrophes. Grading still uses the exact registered text.
function initialPrefixes(answers) {
  return answers.map(({ text }) => ({
    word: text.toLowerCase().replace(/ /g, '').replace(/’/g, "'"),
    offsets: new Set([0])
  }))
}

function appendTile(prefixes, tile) {
  const letters = tile.toLowerCase().replace(/’/g, "'")
  const next = []
  for (const { word, offsets } of prefixes) {
    const reached = new Set(offsets)
    for (let start = 0; start < letters.length; start++) {
      if (start && /[a-z]/.test(letters[start - 1])) continue
      // An internal word boundary starts a new word, never a continuation.
      for (const offset of start ? [0] : offsets) {
        let position = offset
        let i = start
        while (i < letters.length && position < word.length) {
          if (letters[i] !== ' ') {
            if (letters[i] !== word[position]) break
            position++
          }
          i++
        }
        if (position === word.length && !/[a-z]/.test(letters[i] || '')) return null
        if (i === letters.length) reached.add(position)
      }
    }
    next.push({ word, offsets: reached })
  }
  return next
}

function revealsAnswer(order, answers) {
  let prefixes = initialPrefixes(answers)
  for (const tile of order) {
    prefixes = appendTile(prefixes, tile)
    if (!prefixes) return true
  }
  return false
}

function safeOrder(tiles, answers, previousCandidates) {
  const visited = new Set()
  function arrange(rest, prefixes, repeating) {
    if (!rest.length) return repeating ? null : []
    const key = JSON.stringify([rest, prefixes.map(({ offsets }) => [...offsets].sort()), repeating])
    if (visited.has(key) || visited.size >= MAX_SEARCH_STEPS) return null
    visited.add(key)
    const choices = []
    for (const tile of new Set(rest)) {
      const next = appendTile(prefixes, tile)
      // Prefixes only grow: a tile that leaks now cannot be placed later.
      if (!next) return null
      const same = repeating && previousCandidates[tiles.length - rest.length].text === tile
      const neutral = next.every(({ offsets }, i) => offsets.size === prefixes[i].offsets.size)
      // Moving a neutral tile forward never introduces a visible spelling.
      // Keep alternatives if this move might repeat the previous order.
      const forced = neutral && !same
      if (forced) choices.length = 0
      choices.push({ tile, next, same })
      if (forced) break
    }
    for (const { tile, next, same } of choices) {
      const tail = [...rest]
      tail.splice(tail.indexOf(tile), 1)
      const order = arrange(tail, next, same)
      if (order) return [tile, ...order]
    }
    return null
  }
  return arrange(tiles, initialPrefixes(answers), previousCandidates.length === tiles.length)
}

function shuffledCandidates({ pool, answers }, { random = Math.random, previousCandidates = [] }) {
  const tiles = [...pool]
  for (let i = tiles.length - 1; i > 0; i--) {
    const value = random()
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Invalid random value')
    const j = Math.floor(value * (i + 1))
    const temp = tiles[i]
    tiles[i] = tiles[j]
    tiles[j] = temp
  }
  // Prefer a safe random draw. Retry the canonical pool with a fresh budget
  // if the shuffled search fails, so a bad draw cannot strand a valid plan.
  const repeated = previousCandidates.length === tiles.length &&
    previousCandidates.every((tile, i) => tile.text === tiles[i])
  const order = !repeated && !revealsAnswer(tiles, answers) ? tiles
    : safeOrder(tiles, answers, previousCandidates) || safeOrder(pool, answers, previousCandidates)
  if (!order) throw new Error('No safe spelling order')
  return order.map((text, index) => ({ id: 'b' + index, text }))
}

// The scheduler can prepare an order before exposing the instance in A02.
function createSpellingCandidates(content, cardId, options = {}) {
  return shuffledCandidates(spellingMaterials(content, cardId), options)
}

// Align equal blocks in order, so one insertion or omission does not mark
// the entire suffix wrong. These indices are for feedback only.
function differences(selected, expected) {
  const lengths = Array.from({ length: selected.length + 1 }, () => Array(expected.length + 1).fill(0))
  for (let i = selected.length - 1; i >= 0; i--) {
    for (let j = expected.length - 1; j >= 0; j--) {
      lengths[i][j] = selected[i] === expected[j] ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  const diff = { selected: [], expected: [] }
  let i = 0
  let j = 0
  while (i < selected.length || j < expected.length) {
    if (selected[i] === expected[j]) {
      i++
      j++
    } else if (j === expected.length || (i < selected.length && lengths[i + 1][j] >= lengths[i][j + 1])) {
      diff.selected.push(i++)
    } else {
      diff.expected.push(j++)
    }
  }
  return diff
}

// A01 reference fields can be serialized in any key order. Array positions
// still identify the original examples, accepted plans and displayed slots.
function sameReference(saved, expected) {
  if (Array.isArray(expected)) {
    return Array.isArray(saved) && saved.length === expected.length &&
      expected.every((item, index) => sameReference(saved[index], item))
  }
  if (expected && typeof expected === 'object') {
    return saved != null && typeof saved === 'object' && !Array.isArray(saved) &&
      Object.keys(expected).every(key => sameReference(saved[key], expected[key]))
  }
  return saved === expected
}

function createSpelling(content, cardId, options) {
  const { records, instanceId } = options
  const materials = spellingMaterials(content, cardId)
  const { ref, pool, answers, examples } = materials
  const { kind, exampleIds } = ref
  const dimension = kind === 'listenSpell' && ref.dimension === 'soundForm' ? 'soundForm' : 'practice'
  const { definition } = content.senses.find(sense => sense.id === ref.senseId)
  const { explanation = '' } = content.cards.find(card => card.id === cardId).question

  let record = records.getInstance(instanceId)
  if (!record) record = records.expose(instanceId, content, cardId, shuffledCandidates(materials, options))
  // Revisit with the release used on exposure. A newly shuffled pool would
  // reinterpret the saved IDs, including the two copies of a repeated tile.
  const candidates = record.candidates.map(({ id, text }) => ({ id, text }))
  const byId = new Map(candidates.map(tile => [tile.id, tile]))
  const order = candidates.map(tile => tile.text)
  if (!sameReference(record.question, ref) || byId.size !== order.length ||
      !sameReference([...order].sort(), pool.sort()) || revealsAnswer(order, answers)) {
    throw new Error(`Mismatched spelling instance: ${instanceId}`)
  }
  const selected = []

  // Any view can finish the instance. Until then, read the shared A02 state
  // before returning a draft or accepting an edit, skip or submission.
  function closed() {
    if (record.attempt || record.skippedAt !== null) return true
    const latest = records.getInstance(instanceId)
    if (!sameReference(latest?.question, ref) || !sameReference(latest.candidates, candidates)) {
      throw new Error(`Mismatched spelling instance: ${instanceId}`)
    }
    record = latest
    return !!record.attempt || record.skippedAt !== null
  }

  function selectedTiles() {
    const ids = closed() ? record.attempt?.blockIds || [] : selected
    return ids.map(id => ({ ...byId.get(id) }))
  }

  function result() {
    if (!closed() || !record.attempt) return null
    const { correct, blockIds } = record.attempt
    const blocks = blockIds.map(id => byId.get(id).text)
    const text = blocks.join('')
    const answer = answers.find(item => item.text === text) || examples[0].answer
    return {
      blockIds: [...blockIds], correct, kind, dimension,
      feedback: {
        selected: { text, blocks },
        expected: { ...answer, blocks: [...answer.blocks] },
        differences: correct ? { selected: [], expected: [] } : differences(blocks, answer.blocks),
        examples: examples.map(({ id, text }) => ({ id, text })),
        definition, explanation
      }
    }
  }

  return {
    get candidates() { return candidates.map(tile => ({ ...tile })) },
    get selected() { return selectedTiles() },
    get closed() { return closed() },
    get result() { return result() },
    select(id) {
      if (closed() || !byId.has(id) || selected.includes(id)) return false
      selected.push(id)
      return true
    },
    remove(id) {
      const index = selected.indexOf(id)
      if (closed() || index < 0) return false
      selected.splice(index, 1)
      return true
    },
    undo() {
      if (closed() || !selected.length) return false
      selected.pop()
      return true
    },
    skip() {
      if (closed()) return false
      record = records.skip(instanceId)
      return record.skippedAt !== null
    },
    submit() {
      if (closed() || !selected.length) return null
      if (kind === 'listenSpell' && !record.audio.some(play =>
        play.kind === 'sentence' && play.played === true && exampleIds.includes(play.exampleId))) return null
      const text = selected.map(id => byId.get(id).text).join('')
      const correct = answers.some(answer => answer.text === text)
      // A failed synchronous write leaves the combination editable and retriable.
      record = records.submit(instanceId, { blockIds: [...selected], correct })
      return result()
    }
  }
}

module.exports = { createSpelling, createSpellingCandidates }
