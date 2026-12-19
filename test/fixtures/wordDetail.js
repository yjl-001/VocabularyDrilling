// Draft D02 fixture. Journey IPA and illustration from Word Atlas contributors
// — CC BY 4.0. See docs/D02/README.md for revision, license and image path.
const content = {
  contentVersion: 'd02-test-v1',
  words: [{ id: 'tired', lemma: 'exhaust' }, { id: 'travel', lemma: 'journey' }],
  forms: [
    { id: 'past', wordId: 'tired', text: 'exhausted', locale: 'en' },
    { id: 'plural', wordId: 'tired', text: 'exhausts', locale: 'en' },
    { id: 'trip', wordId: 'travel', text: 'journey', locale: 'en' }
  ],
  senses: [
    { id: 'weary', wordId: 'tired', definition: 'Very tired.', primary: true },
    {
      id: 'travel-n', wordId: 'travel', primary: true, definition: 'A trip from one place to another.',
      simplerDefinition: 'A trip, often a long one.', imageId: 'train'
    }
  ],
  contexts: [
    { id: 'arrival', senseId: 'weary', scene: 'A late arrival' },
    { id: 'rail', senseId: 'travel-n', scene: 'Travel by train' }
  ],
  sources: [
    { id: 'original', entryId: 'D02', license: 'test only', attribution: 'Project fixture' },
    {
      id: 'atlas', entryId: 'journey', license: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'Word Atlas contributors — CC BY 4.0'
    }
  ],
  // Metadata only. D02 doesn't supply any playback assets.
  audio: [{
    id: 'word-trip', kind: 'word', formId: 'trip', exampleId: 'window',
    sourceId: 'atlas', accent: 'us', ipa: '/ˈdʒɝːni/'
  }],
  images: [{
    id: 'train', senseId: 'travel-n', path: '/journey.webp', sourceId: 'atlas',
    alt: 'A traveler looks out of a train window at a lake and snow-capped peaks.'
  }],
  examples: [
    {
      id: 'night', contextId: 'arrival', text: 'The long journey left us exhausted.', sourceId: 'original',
      target: { formId: 'past', start: 25, end: 34 },
      lookups: [
        { start: 9, end: 16, gloss: 'A trip from one place to another.', senseId: 'travel-n' },
        { start: 4, end: 8, gloss: 'Lasting a lot of time.' }
      ]
    },
    {
      id: 'window', contextId: 'rail', text: 'Our train journey through the Alps took six hours.', sourceId: 'original',
      wordAudioId: 'word-trip', target: { formId: 'trip', start: 10, end: 17 }, lookups: []
    }
  ],
  cards: [{
    id: 'one', questionVersion: 1, kind: 'synonym', dimension: 'meaning',
    senseId: 'weary', contextId: 'arrival', exampleIds: ['night'],
    question: {
      correctOptionId: 'tired',
      options: [
        { id: 'calm', label: 'calm', gloss: 'Not worried or upset.' },
        { id: 'tired', label: 'tired', gloss: 'In need of rest.' },
        { id: 'proud', label: 'proud', gloss: 'Pleased with something you did.' },
        { id: 'eager', label: 'eager', gloss: 'Ready and excited to start.' }
      ]
    }
  }]
}

function memoryRecords() {
  const values = new Map()
  return {
    getStorageSync: key => values.get(key),
    setStorageSync: (key, value) => values.set(key, value),
    getStorageInfoSync: () => ({ keys: [...values.keys()] })
  }
}

module.exports = { content, memoryRecords }
