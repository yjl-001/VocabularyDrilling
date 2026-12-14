// IDs are assigned once per entity kind, never derived from text, position,
// membership or version. Retire IDs instead of reusing them. Copy edits keep
// IDs. A new meaning, situation or sentence gets its own corresponding ID.
/**
 * @typedef {{id: string, lemma: string}} Word
 * @typedef {{id: string, wordId: string, text: string, locale: string}} Form
 * @typedef {{id: string, sourceId: string, sourceVersion: string}} WordBook
 * @typedef {{bookId: string, wordId: string}} WordBookMembership
 * @typedef {{id: string, wordId: string, primary: boolean, definition: string, imageId?: string}} Sense
 * @typedef {{id: string, senseId: string, scene: string}} Context
 *
 * Offsets are zero-based UTF-16 indices, end exclusive. A context can have
 * several examples. Masking a sentence reuses both its example and context.
 * @typedef {object} Example
 * @property {string} id
 * @property {string} contextId
 * @property {string} text
 * @property {{formId: string, start: number, end: number}} target
 * @property {{start: number, end: number, gloss: string, senseId?: string}[]} lookups
 * @property {string} sourceId
 * @property {string} [wordAudioId]
 * @property {string} [sentenceAudioId]
 *
 * Asset revisions are scoped to the enclosing content version.
 * @typedef {{id: string, entryId: string, license: string, attribution: string}} Source
 * @typedef {{id: string, kind: 'word'|'sentence', formId: string, exampleId: string, sourceId: string}} AudioAsset
 * @typedef {{id: string, senseId: string, alt: string, sourceId: string}} ImageAsset
 *
 * Option IDs are local to a card. Repeated blocks occur once per use.
 * @typedef {{id: string, label: string, gloss: string, senseId?: string}} Option
 * @typedef {{id: string, planVersion: number, formId: string, blocks: string[], distractors: string[]}} SpellingPlan
 * @typedef {{formId: string, planId: string, planVersion: number}} AcceptedAnswer
 * @typedef {{options: Option[], correctOptionId: string}} Choice
 * @typedef {{acceptedAnswers: AcceptedAnswer[]}} Spelling
 *
 * One or two examples in the same context. A different exercise gets a
 * different card ID. Revise questionVersion when the presented question,
 * options or scoring change. A card is shared across presentations.
 * Question and plan revisions are positive integers local to their IDs.
 * Changing the block sequence or distractors requires a new plan revision.
 * @typedef {object} CardIdentity
 * @property {string} id
 * @property {number} questionVersion
 * @property {string} senseId
 * @property {string} contextId
 * @property {[string]|[string, string]} exampleIds
 * @typedef {CardIdentity & (
 *   {kind: 'definition'|'synonym'|'cloze'|'listenChoice', question: Choice} |
 *   {kind: 'spell'|'listenSpell', question: Spelling}
 * ) & {dimension: 'meaning'|'usage'|'soundForm'|'practice'}} Card
 *
 * Legacy keys are scoped to the original package. Mapping alone awards no evidence.
 * @typedef {{contentVersion: string, cardId: string, legacyKind: 'zhDefinition'|'enSynonym', senseId: string, exampleId: string}} LegacyMapping
 * @typedef {object} ContentPackage
 * @property {string} contentVersion
 * @property {Word[]} words
 * @property {Form[]} forms
 * @property {WordBook[]} books
 * @property {WordBookMembership[]} memberships
 * @property {Sense[]} senses
 * @property {Context[]} contexts
 * @property {Example[]} examples
 * @property {Card[]} cards
 * @property {SpellingPlan[]} plans
 * @property {Source[]} sources
 * @property {AudioAsset[]} audio
 * @property {ImageAsset[]} images
 */

// Storage schema belongs to the local record envelope, independent of releases.
/** @typedef {{storageVersion: number, data: object}} StoredData */

// Each release contains one revision per ID. Resolve only the requested
// question's identity chain. Full package and editorial checks belong to B05.
/**
 * @template {{id: string}} T
 * @param {T[]} items
 * @param {string} id
 * @param {string} kind
 */
function resolve(items, id, kind) {
  const matches = items.filter(item => item.id === id)
  if (typeof id !== 'string' || !id.trim() || !matches.length) throw new Error(`Unknown ${kind}: ${id}`)
  if (matches.length > 1) throw new Error(`Duplicate ${kind}: ${id}`)
  return matches[0]
}

/**
 * @param {ContentPackage} content
 * @param {Card} card
 * @param {string} wordId
 */
function planRefs(content, card, wordId) {
  if (card.kind !== 'spell' && card.kind !== 'listenSpell') {
    if ('acceptedAnswers' in card.question) throw new Error(`Unexpected spelling answers: ${card.id}`)
    return []
  }
  const answers = card.question.acceptedAnswers
  if (!answers?.length) throw new Error(`Missing spelling answers: ${card.id}`)
  return answers.map(({ formId, planId, planVersion }) => {
    const plan = resolve(content.plans, planId, 'plan')
    if (!Number.isSafeInteger(planVersion) || planVersion < 1 || plan.planVersion !== planVersion ||
        plan.formId !== formId || resolve(content.forms, formId, 'form').wordId !== wordId) {
      throw new Error(`Mismatched plan: ${planId} on ${card.id}`)
    }
    return { formId, planId, planVersion }
  })
}

/** Capture a question revision, independent of presentation and storage IDs.
 * @param {ContentPackage} content
 * @param {string} cardId
 */
function questionRef(content, cardId) {
  if (typeof content.contentVersion !== 'string' || !content.contentVersion.trim()) {
    throw new Error('Missing contentVersion')
  }
  const card = resolve(content.cards, cardId, 'card')
  if (!Number.isSafeInteger(card.questionVersion) || card.questionVersion < 1) {
    throw new Error(`Invalid questionVersion: ${cardId}`)
  }
  if (!card.kind || !card.dimension) throw new Error(`Missing kind or dimension: ${cardId}`)
  const sense = resolve(content.senses, card.senseId, 'sense')
  const word = resolve(content.words, sense.wordId, 'word')
  const context = resolve(content.contexts, card.contextId, 'context')
  if (context.senseId !== sense.id) throw new Error(`Mismatched context: ${cardId}`)
  const ids = card.exampleIds
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 2 || new Set(ids).size !== ids.length) {
    throw new Error(`Invalid examples: ${cardId}`)
  }
  for (const id of ids) {
    const example = resolve(content.examples, id, 'example')
    if (example.contextId !== context.id) throw new Error(`Mismatched example: ${id}`)
    const form = resolve(content.forms, example.target.formId, 'form')
    if (form.wordId !== word.id) throw new Error(`Mismatched form: ${form.id}`)
  }
  return {
    contentVersion: content.contentVersion,
    cardId,
    questionVersion: card.questionVersion,
    kind: card.kind,
    dimension: card.dimension,
    wordId: word.id,
    senseId: sense.id,
    contextId: context.id,
    exampleIds: [...ids],
    plans: planRefs(content, card, word.id)
  }
}

module.exports = { questionRef }
