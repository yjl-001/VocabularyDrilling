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

function pictureFor(content, sense) {
  if (!sense?.imageId) return null
  const image = unique(content.images, sense.imageId)
  if (image?.senseId !== sense.id || !image.path?.trim() || !english(image.alt)) return null
  const source = unique(content.sources, image.sourceId)
  if (!source?.license?.trim() || !english(source.attribution)) return null
  return { src: image.path, alt: image.alt, credit: source.attribution }
}

// C01 screens the tapped text and gloss. Extend the same whole-phrase
// protection to material that isn't in the choice prompt.
function supplementalText(content, wordId) {
  const phrase = text => ' ' + text.toLowerCase().split(/[^a-z]+/).filter(Boolean).join(' ') + ' '
  const word = content.words.find(item => item.id === wordId)
  const forms = content.forms.filter(item => item.wordId === wordId)
  const targets = [word.lemma, ...forms.map(form => form.text)].map(phrase)
  return text => english(text) && !targets.some(target => phrase(text).includes(target))
}

function exampleFor(content, sense, safe) {
  const contexts = content.contexts.filter(item => item.senseId === sense.id)
  return content.examples.find(item => {
    if (!contexts.some(context => context.id === item.contextId) || !safe(item.text)) return false
    const { start, end, formId } = item.target
    const form = unique(content.forms, formId)
    return form?.wordId === sense.wordId && start >= 0 && end <= item.text.length &&
      normalizeWord(form.text) === normalizeWord(item.text.slice(start, end))
  })
}

function pronunciationFor(content, example, text) {
  const audio = unique(content.audio, example.wordAudioId)
  const { start, end, formId } = example.target
  if (audio?.kind !== 'word' || audio.formId !== formId || audio.exampleId !== example.id ||
      normalizeWord(example.text.slice(start, end)) !== normalizeWord(text) ||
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
    const example = exampleFor(content, sense, safe)
    if (example) {
      const { text, target: { start, end } } = example
      detail.example = { before: text.slice(0, start), word: text.slice(start, end), after: text.slice(end) }
      const sound = pronunciationFor(content, example, entry.text)
      if (safe(sound)) detail.pronunciation = sound
    }
    const picture = pictureFor(content, sense)
    if (picture && safe(picture.alt) && safe(picture.credit)) detail.picture = picture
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
  const picture = card.kind === 'listenSpell' ? null : pictureFor(content, sense)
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
