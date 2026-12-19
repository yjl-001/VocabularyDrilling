const { createChoice } = require('./choice')
const { recordLookup } = require('./activeLookups')
const { normalizeWord } = require('./wordPool')

function english(text) {
  return typeof text === 'string' && /[a-z]/i.test(text) && !/[\u3400-\u9fff]/.test(text)
}

// A draft fixture may omit review metadata. Explicitly rejected or
// ambiguous references must never substitute another source or asset.
function unique(items, id) {
  if (!id) return null
  const matches = items?.filter(item => item.id === id)
  if (matches?.length !== 1) return null
  const [item] = matches
  return item.reviewStatus && item.reviewStatus !== 'approved' ? null : item
}

function pictureFor(content, sense, safe = english) {
  if (!sense?.imageId) return null
  const image = unique(content.images, sense.imageId)
  if (image?.senseId !== sense.id || !image.path?.trim() || !safe(image.alt)) return null
  const source = unique(content.sources, image.sourceId)
  if (!source?.license?.trim() || !safe(source.attribution)) return null
  return { src: image.path, alt: image.alt, credit: source.attribution }
}

// C01 screens the tapped text and gloss. Extend the same whole-phrase
// protection to material that isn't in the choice prompt.
function supplementalText(content, wordId) {
  const phrase = text => ' ' + text.toLowerCase().split(/[^a-z]+/).filter(Boolean).join(' ') + ' '
  const word = unique(content.words, wordId)
  if (!word) return () => false
  const forms = content.forms.filter(item => item.wordId === wordId)
  const targets = [word.lemma, ...forms.map(form => form.text)].map(phrase)
  return text => {
    if (!english(text)) return false
    const words = phrase(text)
    return !targets.some(target => words.includes(target))
  }
}

function exampleFor(content, sense, tappedText, safe) {
  const contexts = new Set(content.contexts.filter(item => item.senseId === sense.id &&
    (!item.reviewStatus || item.reviewStatus === 'approved')).map(item => item.id))
  const candidates = []
  for (const item of content.examples) {
    if (!contexts.has(item.contextId) || !safe(item.text) || !item.target ||
        (item.reviewStatus && item.reviewStatus !== 'approved') || !unique(content.sources, item.sourceId)) continue
    const { text, target: { start, end, formId } } = item
    const form = unique(content.forms, formId)
    const word = text.slice(start, end)
    if (form?.wordId !== sense.wordId || start < 0 || end > text.length ||
        normalizeWord(form.text) !== normalizeWord(word)) continue
    const exact = normalizeWord(word) === normalizeWord(tappedText)
    const sound = exact ? pronunciationFor(content, item) : ''
    candidates.push({
      exact, approved: item.reviewStatus === 'approved',
      example: { before: text.slice(0, start), word, after: text.slice(end) },
      pronunciation: safe(sound) ? sound : ''
    })
  }
  // A different form can illustrate a sense, but can't supply the tapped word's reading.
  return candidates.sort((a, b) => b.exact - a.exact ||
    Boolean(b.pronunciation) - Boolean(a.pronunciation) || b.approved - a.approved)[0]
}

function pronunciationFor(content, example) {
  const audio = unique(content.audio, example.wordAudioId)
  const { formId } = example.target
  if (audio?.kind !== 'word' || audio.formId !== formId || audio.exampleId !== example.id ||
      !unique(content.sources, audio.sourceId) || !['us', 'uk'].includes(audio.accent) ||
      !/^\/[^/;,|\u3400-\u9fff]+\/$/.test(audio.ipa)) return ''
  return audio.accent.toUpperCase() + ' ' + audio.ipa
}

// Pass indices/IDs from the card, never a UI-supplied gloss or sense.
// Only this small result belongs in the component's data.
function openWordDetail(records, content, instanceId, { exampleId, tokenIndex, optionId, trigger, view }) {
  const { question } = records.getInstance(instanceId) || {}
  const card = content.cards.find(item => item.id === question?.cardId)
  if (!card || question.contentVersion !== content.contentVersion || question.questionVersion !== card.questionVersion ||
      !question.exampleIds.includes(exampleId) || !card.exampleIds.includes(exampleId) ||
      question.senseId !== card.senseId || !card.question.options ||
      (optionId == null) === (tokenIndex == null)) return null

  const choice = createChoice(content, card.id)
  const entry = optionId == null ? choice.lookupToken(exampleId, tokenIndex) : choice.lookupOption(optionId)
  if (!entry || !english(entry.text) || !english(entry.gloss)) return null
  const detail = {
    text: entry.text, gloss: entry.gloss, fromOption: optionId != null,
    simpler: '', example: null, pronunciation: '', picture: null
  }
  const sense = unique(content.senses, entry.senseId)
  if (sense) {
    const safe = supplementalText(content, question.wordId)
    if (safe(sense.simplerDefinition)) detail.simpler = sense.simplerDefinition
    const candidate = exampleFor(content, sense, entry.text, safe)
    if (candidate) {
      detail.example = candidate.example
      detail.pronunciation = candidate.pronunciation
    }
    detail.picture = pictureFor(content, sense, safe)
  }
  recordLookup(records, content, instanceId, { trigger, view, entry, exampleId, optionId })
  return detail
}

// Required prompt images are independent from optional lookup illustrations.
// Gate exposure/answers until load, and ask the host for a replacement only once.
function prepareQuestionImage(content, cardId, replace) {
  const card = content.cards.find(item => item.id === cardId)
  if (!card?.question.requiresImage) return null
  const sense = unique(content.senses, card.senseId)
  const masked = ['cloze', 'listenChoice', 'spell'].includes(card.kind)
  const safe = masked && sense ? supplementalText(content, sense.wordId) : english
  const picture = card.kind === 'listenSpell' ? null : pictureFor(content, sense, safe)
  let status = 'loading'
  function failed() {
    if (status !== 'loading') return
    status = 'replace'
    replace({ cardId, reason: 'image-unavailable' })
  }
  if (!picture) failed()
  return {
    picture,
    get status() { return status },
    loaded() { if (status === 'loading') status = 'ready' },
    failed
  }
}

module.exports = { openWordDetail, prepareQuestionImage }
