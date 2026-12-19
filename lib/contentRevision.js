const { questionRef } = require('./contentIdentity')
const { createChoice } = require('./choice')
const { normalizeWord } = require('./wordPool')
const { cards: legacyCards, LEGACY_VERSION } = require('./legacySample')

function present(id) {
  return typeof id === 'string' && id.trim().length > 0
}

function index(rows, name, field = 'id') {
  const result = new Map()
  if (!Array.isArray(rows)) throw new Error('Missing ' + name)
  for (const row of rows) {
    const id = row?.[field]
    if (!present(id) || result.has(id)) throw new Error('Invalid or duplicate ' + name + ': ' + id)
    result.set(id, row)
  }
  return result
}

// A04 reserves these IDs even when there are no old answers on this device.
const legacy = {
  words: legacyCards.map(row => ({ id: row.wordId, lemma: row.word })),
  senses: legacyCards.map(row => ({ id: row.senseId, wordId: row.wordId })),
  contexts: legacyCards.map(row => ({ id: row.contextId, senseId: row.senseId })),
  examples: legacyCards.map(row => ({ id: row.exampleId, contextId: row.contextId })),
  withdrawnCardIds: legacyCards.map(row => row.cardId),
  forms: [], plans: [], cards: []
}

// Compare what was presented and graded. Feedback, sources and book edits
// alone do not invalidate a question revision.
function prompt(card, { examples, senses, contexts }) {
  const { correctOptionId, options, acceptedAnswers } = card.question
  return JSON.stringify([
    card.dimension,
    card.kind === 'spell' && senses.get(card.senseId).definition,
    card.kind === 'cloze' && contexts.get(card.contextId).scene,
    card.exampleIds.map(id => {
      const { text, target } = examples.get(id)
      return [id, text, target.formId, target.start, target.end]
    }),
    correctOptionId, options?.map(o => [o.id, o.label]),
    acceptedAnswers?.map(a => [a.formId, a.planId, a.planVersion])
  ])
}

function checkRevision(before, after, field, changed) {
  if (after[field] < before[field] || (changed && after[field] === before[field])) {
    throw new Error('Stale ' + field + ': ' + after.id)
  }
}

// A mapping may identify a form, never a sense inferred from its spelling.
// A02 queries without form IDs use the stored text and any known word ID.
function resolveForm(content, { formId, form, wordId }) {
  const matches = new Set()
  const accepts = (id, text) => (!formId || id === formId) &&
    (!form || normalizeWord(form) === normalizeWord(text))
  if (!formId && !present(form)) return null
  for (const item of content.forms) {
    if (accepts(item.id, item.text)) matches.add(item.id)
  }
  for (const row of content.formMappings || []) {
    if (accepts(row.fromFormId, row.text)) matches.add(row.toFormId)
  }
  const forms = content.forms.filter(item => matches.has(item.id) && (!wordId || item.wordId === wordId))
  return forms.length === 1 ? forms[0] : null
}

// Full snapshots carry cumulative withdrawals and direct mappings to live
// forms. A missing card is not an implicit withdrawal (e.g. truncated input).
function validateRevision(content, previous) {
  if (!present(content.contentVersion) || content.contentVersion === LEGACY_VERSION) {
    throw new Error('Invalid contentVersion')
  }
  const words = index(content.words, 'word')
  const senses = index(content.senses, 'sense')
  const contexts = index(content.contexts, 'context')
  const examples = index(content.examples, 'example')
  const forms = index(content.forms, 'form')
  const plans = index(content.plans, 'plan')
  const cards = index(content.cards, 'card')
  const books = index(content.books, 'book')
  index(content.sources, 'source')
  index(content.audio, 'audio')
  index(content.images, 'image')
  const aliases = index(content.formMappings ?? [], 'mapping', 'fromFormId')
  const retired = new Set(content.withdrawnCardIds ?? [])
  if (!Array.isArray(content.withdrawnCardIds ?? []) || retired.size !== (content.withdrawnCardIds ?? []).length ||
      [...retired].some(id => !present(id) || cards.has(id))) {
    throw new Error('Invalid withdrawn card')
  }

  for (const { id, lemma } of words.values()) {
    if (!present(lemma)) throw new Error('Invalid word: ' + id)
  }
  for (const { id, wordId, text } of forms.values()) {
    if (!words.has(wordId) || !present(text)) throw new Error('Invalid form: ' + id)
  }
  for (const { id, wordId, definition } of senses.values()) {
    if (!words.has(wordId) || !present(definition)) throw new Error('Invalid sense: ' + id)
  }
  for (const { id, senseId } of contexts.values()) {
    if (!senses.has(senseId)) throw new Error('Invalid context: ' + id)
  }
  for (const { id, contextId, text, target, lookups } of examples.values()) {
    const owner = senses.get(contexts.get(contextId)?.senseId)
    const form = forms.get(target?.formId)
    if (!owner || !form || owner.wordId !== form.wordId || !present(text) || !Array.isArray(lookups) ||
        !Number.isInteger(target.start) || !Number.isInteger(target.end) ||
        target.start < 0 || target.end > text.length ||
        normalizeWord(text.slice(target.start, target.end)) !== normalizeWord(form.text)) {
      throw new Error('Invalid example: ' + id)
    }
  }
  if (!Array.isArray(content.memberships)) throw new Error('Invalid memberships')
  for (const { bookId, wordId } of content.memberships) {
    if (!books.has(bookId) || !words.has(wordId)) throw new Error('Invalid membership')
  }
  for (const { fromFormId, text, toFormId } of aliases.values()) {
    if (!present(text) || forms.has(fromFormId) || !forms.has(toFormId)) {
      throw new Error('Invalid form mapping: ' + fromFormId)
    }
  }
  for (const { id, formId, planVersion, blocks, distractors } of plans.values()) {
    if (!Number.isSafeInteger(planVersion) || planVersion < 1 || !Array.isArray(blocks) ||
        blocks.length < 2 || !blocks.every(present) || blocks.join('') !== forms.get(formId)?.text ||
        !Array.isArray(distractors) || !distractors.length || !distractors.every(present)) {
      throw new Error('Invalid plan: ' + id)
    }
  }
  // Resolve a bounded question slice through the same A01/C01 code the
  // learner uses, without scanning the whole package for each reference.
  for (const card of cards.values()) {
    if (!['meaning', 'usage', 'soundForm', 'practice'].includes(card.dimension)) {
      throw new Error('Invalid dimension: ' + card.id)
    }
    const sense = senses.get(card.senseId)
    const pick = (table, ids) => [...new Set(ids)].map(id => table.get(id)).filter(Boolean)
    const sentences = pick(examples, card.exampleIds)
    const answers = card.question.acceptedAnswers ?? []
    const slice = {
      contentVersion: content.contentVersion, cards: [card], examples: sentences,
      senses: pick(senses, [card.senseId]), words: pick(words, [sense?.wordId]),
      contexts: pick(contexts, [card.contextId]),
      forms: pick(forms, [...sentences.map(e => e.target.formId), ...answers.map(a => a.formId)]),
      plans: pick(plans, answers.map(a => a.planId))
    }
    if (card.kind === 'spell' || card.kind === 'listenSpell') questionRef(slice, card.id)
    else createChoice(slice, card.id)
  }

  for (const prior of [legacy, ...previous]) {
    function stable(id, ok) {
      if (!ok) throw new Error('Reassigned identity: ' + id)
    }
    for (const { id, lemma } of prior.words) {
      if (words.has(id)) stable(id, normalizeWord(words.get(id).lemma) === normalizeWord(lemma))
    }
    for (const { id, wordId } of prior.senses) {
      if (senses.has(id)) stable(id, senses.get(id).wordId === wordId)
    }
    for (const { id, senseId } of prior.contexts) {
      if (contexts.has(id)) stable(id, contexts.get(id).senseId === senseId)
    }
    for (const { id, contextId } of prior.examples) {
      if (examples.has(id)) stable(id, examples.get(id).contextId === contextId)
    }
    function sameForm(id, wordId, text) {
      const alias = aliases.get(id)
      const next = forms.get(alias?.toFormId ?? id)
      stable(id, next?.wordId === wordId && normalizeWord(alias?.text ?? next.text) === normalizeWord(text))
    }
    const oldForms = new Map(prior.forms.map(row => [row.id, row]))
    for (const { id, wordId, text } of prior.forms) {
      if (forms.has(id) || aliases.has(id)) sameForm(id, wordId, text)
    }
    for (const { fromFormId, toFormId, text } of prior.formMappings || []) {
      stable(fromFormId, aliases.has(fromFormId))
      sameForm(fromFormId, oldForms.get(toFormId).wordId, text)
    }
    for (const plan of prior.plans) {
      const next = plans.get(plan.id)
      if (!next) continue
      stable(plan.id, next.formId === plan.formId)
      const split = item => JSON.stringify([item.blocks, item.distractors])
      checkRevision(plan, next, 'planVersion', split(plan) !== split(next))
    }
    for (const id of prior.withdrawnCardIds || []) stable(id, !cards.has(id))
    if (!prior.cards.length) continue
    const old = {
      examples: index(prior.examples, 'example'),
      senses: index(prior.senses, 'sense'),
      contexts: index(prior.contexts, 'context')
    }
    for (const card of prior.cards) {
      if (retired.has(card.id)) continue
      const next = cards.get(card.id)
      if (!next) throw new Error('Missing withdrawal: ' + card.id)
      stable(card.id, card.kind === next.kind && card.senseId === next.senseId && card.contextId === next.contextId)
      checkRevision(card, next, 'questionVersion', prompt(card, old) !== prompt(next, { examples, senses, contexts }))
    }
  }
}

module.exports = { validateRevision, resolveForm }
