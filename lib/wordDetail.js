const { createChoice } = require('./choice')
const { recordLookup } = require('./activeLookups')
const { normalizeWord } = require('./wordPool')

function english(text) {
  return typeof text === 'string' && /[a-z]/i.test(text) && !/[\u3400-\u9fff\u200b-\u200f\u2060\ufeff]/.test(text)
}

function nonblank(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function reviewed(item) {
  return item.reviewStatus === undefined || item.reviewStatus === 'approved'
}

// A draft fixture may omit review metadata. Explicitly rejected or
// ambiguous references must never substitute another source or asset.
function unique(items, id) {
  if (!id) return null
  const matches = items?.filter(item => item.id === id)
  if (matches?.length !== 1) return null
  const [item] = matches
  return reviewed(item) ? item : null
}

function lookupSense(content, senseId) {
  const sense = unique(content.senses, senseId)
  return sense && unique(content.words, sense.wordId) ? sense : null
}

function pictureFor(content, sense, safe = english) {
  if (!sense?.imageId) return null
  const image = unique(content.images, sense.imageId)
  if (image?.senseId !== sense.id || !nonblank(image.path) || !safe(image.alt)) return null
  const source = unique(content.sources, image.sourceId)
  if (!nonblank(source?.license) || !safe(source.attribution)) return null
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
  const contexts = new Set(content.contexts.filter(item =>
    item.senseId === sense.id && reviewed(item)).map(item => item.id))
  const candidates = []
  const readings = new Map()
  const accentsBySentence = new Map()
  let pairedAccents = false
  let ambiguous = false
  for (const item of content.examples) {
    if (!contexts.has(item.contextId) || !reviewed(item) || !nonblank(item.text) ||
        !item.target || !unique(content.sources, item.sourceId)) continue
    const { text, target: { start, end, formId } } = item
    const form = unique(content.forms, formId)
    const word = text.slice(start, end)
    if (form?.wordId !== sense.wordId || start < 0 || end > text.length ||
        normalizeWord(form.text) !== normalizeWord(word)) continue
    const exact = normalizeWord(word) === normalizeWord(tappedText)
    const audio = exact && boundAudio(content, item, 'word')
    // Sentence IPA can contradict the word clip, even on a different example.
    // Check every matching reading before filtering examples for display.
    if (exact) {
      const key = JSON.stringify([formId, text, start, end])
      for (const clip of [audio, boundAudio(content, item, 'sentence')]) {
        if (!clip) continue
        const { accent, ipa } = clip
        if (readings.has(accent) && readings.get(accent) !== ipa) ambiguous = true
        readings.set(accent, ipa)
        if (accentsBySentence.has(key) && accentsBySentence.get(key) !== accent) pairedAccents = true
        accentsBySentence.set(key, accent)
      }
    }
    if (!safe(text)) continue
    const sound = audio ? audio.accent.toUpperCase() + ' ' + audio.ipa : ''
    candidates.push({
      id: item.id, exact, approved: item.reviewStatus === 'approved',
      example: { before: text.slice(0, start), word, after: text.slice(end) },
      pronunciation: safe(sound) ? sound : '',
      us: audio && audio.accent === 'us'
    })
  }
  // A different form can illustrate a sense, but can't supply the tapped word's reading.
  const [chosen] = candidates.sort((a, b) => b.exact - a.exact ||
    Boolean(b.pronunciation) - Boolean(a.pronunciation) ||
    Boolean(b.us) - Boolean(a.us) || b.approved - a.approved || a.id.localeCompare(b.id))
  // Different accents on unrelated sentences cannot establish whether an
  // IPA difference is regional or grammatical. Require a shared occurrence.
  if (!pairedAccents && new Set(readings.values()).size > 1) ambiguous = true
  if (chosen && ambiguous) chosen.pronunciation = ''
  return chosen
}

function boundAudio(content, example, kind) {
  const audio = unique(content.audio, example[kind + 'AudioId'])
  const { formId, start, end } = example.target
  if (audio?.kind !== kind || audio.formId !== formId || audio.exampleId !== example.id ||
      example[kind + 'AudioPending'] ||
      (audio.form !== undefined && audio.form !== example.text.slice(start, end)) ||
      (audio.sentence !== undefined && audio.sentence !== example.text) ||
      !nonblank(unique(content.sources, audio.sourceId)?.license) || !['us', 'uk'].includes(audio.accent) ||
      !nonblank(audio.ipa) || !/^\/[^/;,|\u3400-\u9fff]+\/$/.test(audio.ipa) || !audio.ipa.slice(1, -1).trim()) return null
  return audio
}

// Pass indices/IDs from the card, never a UI-supplied gloss or sense.
// Only this small result belongs in the component's data.
function openWordDetail(records, content, instanceId, { exampleId, tokenIndex, optionId, trigger, view }) {
  const { question } = records.getInstance(instanceId) || {}
  const card = unique(content.cards, question?.cardId)
  if (!card || question.contentVersion !== content.contentVersion || question.questionVersion !== card.questionVersion ||
      !question.exampleIds.includes(exampleId) || !card.exampleIds.includes(exampleId) ||
      question.senseId !== card.senseId || !card.question.options ||
      (optionId == null) === (tokenIndex == null)) return null

  const example = unique(content.examples, exampleId)
  if (!example || (optionId != null && !unique(card.question.options, optionId))) return null
  // Filter before tokenization so a rejected occurrence does not mask another
  // approved occurrence of the same word at a different offset.
  const examples = example.lookups.every(reviewed) ? content.examples :
    content.examples.map(item => item === example ? { ...item, lookups: item.lookups.filter(reviewed) } : item)
  const choice = createChoice({ ...content, examples }, card.id)
  const entry = optionId == null ? choice.lookupToken(exampleId, tokenIndex) : choice.lookupOption(optionId)
  if (!entry || !english(entry.text) || !english(entry.gloss)) return null
  const detail = {
    text: entry.text, gloss: entry.gloss, fromOption: optionId != null,
    simpler: '', example: null, pronunciation: '', picture: null
  }
  const sense = lookupSense(content, entry.senseId)
  // An explicit but unusable mapping is not an unmapped, queueable lookup.
  if (entry.senseId != null && !sense) return detail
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
  const required = card?.question.requiresImage
  if (required === undefined || required === false) return null
  const sense = lookupSense(content, card.senseId)
  const masked = ['cloze', 'listenChoice', 'spell'].includes(card.kind)
  const safe = masked && sense ? supplementalText(content, sense.wordId) : english
  const picture = required === true && reviewed(card) && card.kind !== 'listenSpell'
    ? pictureFor(content, sense, safe) : null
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
