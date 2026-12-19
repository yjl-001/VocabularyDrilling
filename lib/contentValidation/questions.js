const { identifier, english, normalized, reveals } = require('./text')

const DIMENSIONS = {
  definition: 'meaning', synonym: 'meaning', cloze: 'usage', listenChoice: 'practice',
  spell: 'practice', listenSpell: 'soundForm'
}

function revision(value) {
  return Number.isSafeInteger(value) && value > 0
}

// A single space, hyphen or apostrophe attaches to letters. Separators
// inside the completed form must have a letter on each side.
function validBlock(text) {
  return typeof text === 'string' && /^[ '’-]?[A-Za-z]+(?:[ '’-][A-Za-z]+)*[ '’-]?$/.test(text)
}

function checkPlan(plan, form, fail) {
  const { planVersion, blocks, distractors } = plan
  if (!revision(planVersion)) fail('invalid planVersion')
  if (!Array.isArray(blocks) || blocks.length < 2 || !blocks.every(validBlock) ||
      blocks.join('') !== form?.text || !/^[A-Za-z]+(?:[ '’-][A-Za-z]+)*$/.test(form.text)) {
    fail('expected at least two blocks spelling the registered form')
    return false
  }
  if (!Array.isArray(distractors) || !distractors.length || !distractors.every(validBlock) ||
      new Set(distractors).size !== distractors.length) {
    fail('missing or invalid distractors')
    return false
  }
  if (distractors.some(text => blocks.includes(text) || normalized(text) === normalized(form.text))) {
    fail('a distractor duplicates a block or reveals the answer')
    return false
  }
  return true
}

// Each answer starts with a fresh pool. A duplicate block requires another
// physical tile, but variants can share their prefix across alternative answers.
function checkPool(plans, candidates, fail) {
  const pool = new Map()
  const extras = new Set()
  for (const plan of plans) {
    const counts = new Map()
    for (const text of plan.blocks) {
      counts.set(text, (counts.get(text) || 0) + 1)
      pool.set(text, Math.max(pool.get(text) || 0, counts.get(text)))
    }
    for (const extra of plan.distractors) extras.add(extra)
  }
  for (const text of extras) {
    if (pool.has(text)) fail('distractor is a correct block in another plan')
    pool.set(text, 1)
  }
  const visible = new Set([...pool.keys()].map(normalized))
  const answers = plans.map(plan => normalized(plan.blocks.join('')))
  if (answers.some(text => visible.has(text))) fail('pool reveals a whole answer')
  // A01 derives this pool at presentation time. Also audit fixed B03 samples.
  if (candidates === undefined) return
  if (!Array.isArray(candidates)) return fail('invalid candidates')
  const ids = new Set()
  for (const tile of candidates) {
    if (!identifier(tile?.id) || ids.has(tile.id) || !pool.get(tile.text) || Object.keys(tile).length !== 2) {
      return fail('unknown, extra or duplicate candidate')
    }
    ids.add(tile.id)
    pool.set(tile.text, pool.get(tile.text) - 1)
  }
  if ([...pool.values()].some(Boolean)) fail('missing candidate copies or distractors')
  // Distractors can expose an alternative split. Advance each prefix only
  // once per slot, including when two slots carry the same letters.
  for (const answer of answers) {
    const offsets = new Set([0])
    for (const tile of candidates) {
      // Preserve the space in a block such as 'post ' when joining a phrase.
      const block = tile.text.toLowerCase()
      for (const start of [...offsets]) {
        if (answer.startsWith(block, start)) offsets.add(start + block.length)
      }
    }
    if (offsets.has(answer.length)) fail('candidate order reveals the answer')
  }
}

function checkSpelling(card, examples, registry, fail) {
  const { acceptedAnswers } = card.question
  if (!Array.isArray(acceptedAnswers) || !acceptedAnswers.length) return fail('missing acceptedAnswers')
  const used = new Set()
  const spellings = new Set()
  const plans = []
  for (const answer of acceptedAnswers) {
    const form = registry.forms.get(answer?.formId)
    const plan = registry.validPlans.get(answer?.planId)
    if (!form || !plan || form.wordId !== registry.wordId || plan.formId !== form.id ||
        answer.planVersion !== plan.planVersion || !registry.formIds.has(form.id)) {
      fail('invalid form or plan revision in acceptedAnswers')
      continue
    }
    if (spellings.has(normalized(form.text))) fail('duplicate accepted spelling')
    used.add(form.id)
    spellings.add(normalized(form.text))
    plans.push(plan)
  }
  for (const example of examples) {
    if (!used.has(example.target?.formId)) fail('missing actual answer for ' + example.id)
  }
  checkPool(plans, card.candidates, fail)
}

function checkOptions(card, examples, registry, fail) {
  const { options, correctOptionId } = card.question
  if (!Array.isArray(options) || options.length !== 4) return fail('expected four options')
  const ids = new Set()
  const labels = new Set()
  const masked = card.kind === 'cloze' || card.kind === 'listenChoice'
  for (const option of options) {
    if (!identifier(option?.id) || ids.has(option.id)) {
      fail('invalid or duplicate option id')
      continue
    }
    const right = option.id === correctOptionId
    const label = normalized(option.label)
    if (!english(option.label) || labels.has(label)) fail('invalid or duplicate option label ' + option.id)
    if (!english(option.gloss) || (option.feedback !== undefined && !english(option.feedback))) {
      fail('invalid English gloss or feedback ' + option.id)
    }
    if (option.senseId !== undefined && !registry.senses.has(option.senseId)) fail('unknown option sense ' + option.id)
    if (masked && right) {
      if (examples.some(example => normalized(registry.forms.get(example.target?.formId)?.text) !== label) ||
          (option.senseId !== undefined && option.senseId !== card.senseId)) {
        fail('answer does not match target ' + option.id)
      }
    } else if (reveals(label, registry.targets) || reveals(option.gloss, registry.targets) ||
        registry.senses.get(option.senseId)?.wordId === registry.wordId) {
      fail('ambiguous or revealing option ' + option.id)
    }
    if ('correct' in option || 'isCorrect' in option) fail('use only correctOptionId')
    labels.add(label)
    ids.add(option.id)
  }
  if (!ids.has(correctOptionId)) fail('expected one correctOptionId')
}

function checkCard(card, examples, registry, fail) {
  if (!revision(card.questionVersion)) fail('invalid questionVersion')
  if (typeof card.kind !== 'string' || !Object.hasOwn(DIMENSIONS, card.kind) ||
      (card.dimension !== DIMENSIONS[card.kind] && card.dimension !== 'practice')) {
    return fail('invalid kind or dimension')
  }
  const { question } = card
  if (!question || typeof question !== 'object' || Array.isArray(question)) return fail('missing question')
  const spelling = card.kind === 'spell' || card.kind === 'listenSpell'
  const fields = spelling ? ['acceptedAnswers'] : ['options', 'correctOptionId']
  if (Object.keys(question).some(key => key !== 'explanation' && !fields.includes(key))) {
    fail('unexpected question field or conflicting answer keys')
  }
  if (!english(question.explanation)) fail('missing English explanation')
  if (spelling) checkSpelling(card, examples, registry, fail)
  else checkOptions(card, examples, registry, fail)
}

module.exports = { checkPlan, checkCard }
