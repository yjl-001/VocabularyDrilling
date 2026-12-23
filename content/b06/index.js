// Authoring entry point only. Write the A01/B05 JSON to stdout for review.
// The checked-in Atlas catalog fixes text and digests. Verify actual files
// separately on the production machine before listening or reusing them.
const { loadCatalog } = require('../../scripts/word-atlas/catalog')
const scenes = require('./scenes')
const { books } = require('../../docs/B04/freeze.json')

const { entries, media, source } = loadCatalog()
const CONTENT_VERSION = 'english-six-draft-v2'
const ECDICT_VERSION = 'bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b'
if (source.revision !== 'a921543afba6b9600030f85617ef0a11c6f4ac55' ||
    books.some(book => book.sourceVersion !== ECDICT_VERSION)) {
  throw new Error('Source revision changed. Recheck the B06 sample before using it.')
}
const DIMENSIONS = {
  definition: 'meaning', synonym: 'meaning', cloze: 'usage',
  spell: 'practice', listenChoice: 'practice', listenSpell: 'soundForm'
}

const content = {
  contentVersion: CONTENT_VERSION, reviewStatus: 'draft',
  books: books.map(book => ({ ...book, reviewStatus: 'draft' })),
  memberships: [
    { bookId: 'cet6', wordId: 'w1', record: 217807, reviewStatus: 'draft' },
    { bookId: 'ielts', wordId: 'w1', record: 217807, reviewStatus: 'draft' },
    { bookId: 'ielts', wordId: 'wb19xhrn2', record: 398620, reviewStatus: 'draft' }
  ],
  words: [
    { id: 'w1', lemma: 'durable', atlasId: 'durable' },
    { id: 'wb19xhrn2', lemma: 'light', atlasId: 'light' }
  ],
  forms: [
    { id: 'f1', wordId: 'w1', text: 'durable', locale: 'en' },
    { id: 'b6f1', wordId: 'wb19xhrn2', text: 'light', locale: 'en' }
  ],
  policy: {
    reviews: [],
    senseForms: [
      { senseId: 's1', wordId: 'w1', formIds: ['f1'] },
      { senseId: 'sbqn4fu', wordId: 'wb19xhrn2', formIds: ['b6f1'] },
      { senseId: 'sb9ne6o8', wordId: 'wb19xhrn2', formIds: ['b6f1'] }
    ]
  },
  senses: [
    {
      id: 's1', wordId: 'w1', primary: true, partOfSpeech: 'adjective', imageId: 'b6i1',
      definition: 'Able to take a lot of use without breaking.',
      simplerDefinition: 'You can use it for years and it still works.'
    },
    {
      id: 'sbqn4fu', wordId: 'wb19xhrn2', primary: true, partOfSpeech: 'noun', imageId: 'b6i2',
      definition: 'The brightness that lets you see things.',
      simplerDefinition: 'The sun gives you this by day. A lamp can give you this at night.'
    },
    {
      id: 'sb9ne6o8', wordId: 'wb19xhrn2', primary: false, partOfSpeech: 'adjective',
      definition: 'Low in weight and easy to lift.',
      simplerDefinition: 'You can carry it without much effort.'
    }
  ],
  plans: [
    { id: 'b6p1', planVersion: 1, formId: 'f1', blocks: ['du', 'ra', 'ble'], distractors: ['de', 'bel'] },
    { id: 'b6p2', planVersion: 1, formId: 'b6f1', blocks: ['l', 'ight'], distractors: ['iht', 'igh'] }
  ],
  sources: [{
    id: 'skywind3000/ECDICT/ecdict.csv', entryId: 'ecdict.csv', revision: ECDICT_VERSION,
    url: 'https://github.com/skywind3000/ECDICT/tree/' + ECDICT_VERSION,
    license: 'MIT repository declaration. Upstream tag rights under review.',
    attribution: 'ECDICT, Copyright (c) 2025 Linwei',
    changes: 'Only the membership references for two words in the frozen personal candidate inventory.'
  }, {
    id: 'project', entryId: 'B06', revision: CONTENT_VERSION, license: 'Personal prototype only',
    attribution: 'EnglishNativer / AI-assisted draft',
    changes: 'New definitions, scenes, glosses, image descriptions, exercises, feedback and spelling plans. Revised weight and brightness exercises.'
  }],
  contexts: [], examples: [], cards: [], audio: []
}

function atlas(entryId) {
  const id = 'atlas-' + entryId
  if (!content.sources.some(row => row.id === id)) {
    content.sources.push({
      id, entryId, revision: source.revision, url: source.source + '/tree/' + source.revision,
      license: source.license, attribution: source.attribution,
      changes: 'Original English sentence or media unchanged. Exercise and target annotations added separately.'
    })
  }
  return id
}

function asset(path) {
  const sha256 = media.get(path)
  if (!sha256) throw new Error('Missing Word Atlas asset: ' + path)
  return { path, sha256 }
}

content.images = [
  {
    id: 'b6i1', senseId: 's1', sourceId: atlas('durable'), altSourceId: 'project',
    alt: 'A muddy hiking boot stands beside a torn blue shoe on a rocky trail.',
    ...asset('public/atlas/img/durable.webp')
  },
  {
    id: 'b6i2', senseId: 'sbqn4fu', sourceId: atlas('light'), altSourceId: 'project',
    alt: 'A golden beam through the bedroom curtains falls across a wooden chair.',
    ...asset('public/atlas/img/light.webp')
  }
]

function makeExample({ exampleId, contextId, entry, slot, glosses }, form) {
  const text = entries.get(entry).ex[slot].en
  const lookups = []
  let target
  for (const match of text.matchAll(/[a-z]+(?:['’-][a-z]+)*/gi)) {
    const token = match[0]
    const range = { start: match.index, end: match.index + token.length }
    if (token === form.text) {
      target = { ...range, formId: form.id }
    } else {
      const note = glosses[token.toLowerCase()]
      const lookup = typeof note === 'string' ? { gloss: note } : note
      lookups.push({ ...range, ...lookup, sourceId: 'project' })
    }
  }
  // A sentence can come from a different entry. Use that entry's original
  // file and sentence, but the target's own reading, never the host lemma's.
  const lemma = entries.get(content.words.find(word => word.id === form.wordId).atlasId)
  const { us, uk } = lemma
  const binding = { exampleId, sentence: text, form: form.text, formId: form.id }
  const wordAudioId = 'word-' + exampleId
  const sentenceAudioId = 'sentence-' + exampleId
  content.audio.push({
    ...binding, id: wordAudioId, kind: 'word', accent: 'us', ipa: us,
    sourceId: atlas(lemma.id), ...asset('public/atlas/audio/us/' + lemma.id + '.mp3')
  }, {
    ...binding, id: sentenceAudioId, kind: 'sentence', accent: slot === 0 ? 'uk' : 'us',
    ipa: slot === 0 ? uk : us, sourceId: atlas(entry),
    ...asset('public/atlas/audio/' + (slot === 0 ? 'ex' : 'ex2') + '/' + entry + '.mp3')
  })
  return {
    id: exampleId, contextId, text, target, lookups, sourceId: atlas(entry), sourceSlot: slot,
    wordAudioId, sentenceAudioId
  }
}

function makeQuestion({ kind, answer, options }, explanation, form) {
  if (kind === 'spell' || kind === 'listenSpell') {
    const plan = content.plans.find(row => row.formId === form.id)
    return {
      explanation,
      acceptedAnswers: [{ formId: form.id, planId: plan.id, planVersion: plan.planVersion }]
    }
  }
  return {
    explanation, correctOptionId: answer,
    options: options.map(([label, gloss, feedback], i) => ({
      id: 'ABCD'[i], label, gloss, feedback: 'ABCD'[i] === answer ? explanation : feedback
    }))
  }
}

content.spellingPolicies = content.senses.map(({ id, wordId }) => ({
  senseId: id, wordId, mode: 'required', reviewIds: []
}))
for (const item of scenes) {
  const { contextId, senseId, scene, exampleId, explanation } = item
  const inventory = content.policy.senseForms.find(row => row.senseId === senseId)
  const form = content.forms.find(row => row.id === inventory.formIds[0])
  content.contexts.push({ id: contextId, senseId, scene, sourceId: 'project' })
  content.examples.push(makeExample(item, form))
  for (const card of item.cards) {
    content.cards.push({
      id: card.id, kind: card.kind, dimension: DIMENSIONS[card.kind], questionVersion: card.questionVersion ?? 1,
      senseId, contextId, exampleIds: [exampleId], question: makeQuestion(card, explanation, form)
    })
  }
}

for (const table of ['sources', 'senses', 'plans', 'examples', 'cards', 'audio', 'images']) {
  for (const item of content[table]) {
    if (table !== 'sources' && !item.sourceId) item.sourceId = 'project'
    item.reviewStatus = 'draft'
  }
}

if (require.main === module) console.log(JSON.stringify(content, null, 2))
module.exports = content
