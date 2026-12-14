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
 * @typedef {{id: string, label: string, gloss: string}} Option
 * @typedef {{id: string, planVersion: number, formId: string, blocks: string[], distractors: string[]}} SpellingPlan
 * @typedef {{formId: string, planId: string, planVersion: number}} AcceptedAnswer
 * @typedef {{options: Option[], correctOptionId: string}} Choice
 * @typedef {{acceptedAnswers: AcceptedAnswer[]}} Spelling
 *
 * One or two examples in the same context. A different exercise gets a
 * different card ID. Revise questionVersion when the presented question,
 * options or scoring change. A card is shared across presentations.
 * @typedef {object} Card
 * @property {string} id
 * @property {number} questionVersion
 * @property {string} senseId
 * @property {string} contextId
 * @property {[string]|[string, string]} exampleIds
 * @property {'definition'|'synonym'|'cloze'|'listenChoice'|'spell'|'listenSpell'} kind
 * @property {'meaning'|'usage'|'soundForm'|'practice'} dimension
 * @property {Choice|Spelling} question
 *
 * Legacy keys are scoped to the original package. Mapping alone awards no evidence.
 * @typedef {{contentVersion: string, cardId: string, senseId: string, exampleId: string}} LegacyMapping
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

/** Capture the original question without retaining mutable package objects.
 * @param {ContentPackage} content
 * @param {string} cardId
 */
function questionRef(content, cardId) {
  const card = content.cards.find(item => item.id === cardId)
  if (!card) throw new Error(`Unknown card: ${cardId} in ${content.contentVersion}`)
  return {
    contentVersion: content.contentVersion,
    cardId,
    questionVersion: card.questionVersion,
    senseId: card.senseId,
    contextId: card.contextId,
    exampleIds: [...card.exampleIds],
    plans: (card.question.acceptedAnswers || []).map(({ planId, planVersion }) => ({ planId, planVersion }))
  }
}

module.exports = { questionRef }
