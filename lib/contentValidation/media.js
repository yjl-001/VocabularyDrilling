const { english, filled } = require('./text')

function relativePath(path) {
  return filled(path) && !/[:\\?#%\s]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
}

function checkMedia(index, location) {
  const bindings = new Map()
  for (const asset of index.audio.values()) {
    const example = index.examples.get(asset.exampleId)
    const form = index.forms.get(asset.formId)
    const { fail } = location(example, 'audio', asset.id)
    if (!example || !form || !['word', 'sentence'].includes(asset.kind) ||
        example.target?.formId !== asset.formId || example[asset.kind + 'AudioId'] !== asset.id) {
      fail('incorrect example, form or audio kind')
      continue
    }
    if (!['us', 'uk'].includes(asset.accent) || !filled(asset.ipa) ||
        !/^\/[^/;,|]+\/$/.test(asset.ipa) || !asset.ipa.slice(1, -1).trim()) {
      fail('missing accent or single pronunciation')
    }
    const { start, end } = example.target
    if (!Number.isInteger(start) || !Number.isInteger(end) || !english(example.text) ||
        asset.form !== example.text.slice(start, end) || asset.sentence !== example.text) {
      fail('recording does not match the actual form and sentence')
    }
    // An identical word recording can serve several examples. A sentence
    // recording cannot move to a different sentence, even with the same form.
    const key = JSON.stringify([asset.kind, asset.form, asset.accent, asset.ipa,
      asset.kind === 'sentence' ? asset.sentence : null])
    if (!relativePath(asset.path) || (bindings.has(asset.path) && bindings.get(asset.path) !== key)) {
      fail('missing or conflicting audio path')
    }
    bindings.set(asset.path, key)
  }

  for (const example of index.examples.values()) {
    const { fail, gap } = location(example, 'examples', example.id)
    const word = index.audio.get(example.wordAudioId)
    const sentence = index.audio.get(example.sentenceAudioId)
    if (word && sentence && word.accent === sentence.accent && word.ipa !== sentence.ipa) {
      fail('conflicting pronunciations for the same accent')
    }
    for (const kind of ['word', 'sentence']) {
      const id = example[kind + 'AudioId']
      const pending = example[kind + 'AudioPending']
      if (id === undefined && pending === true) {
        gap(kind + ' audio pending')
        continue
      }
      const asset = index.audio.get(id)
      if (!asset || asset.kind !== kind || asset.exampleId !== example.id || (pending !== undefined && pending !== false)) {
        fail('missing or mismatched ' + kind + 'AudioId')
      }
    }
  }
  for (const image of index.images.values()) {
    const { fail } = location(image, 'images', image.id)
    if (index.senses.get(image.senseId)?.imageId !== image.id || !english(image.alt) || !relativePath(image.path) ||
        bindings.has(image.path)) {
      fail('invalid image sense, path or English alt text')
    }
  }
  for (const sense of index.senses.values()) {
    if (sense.imageId !== undefined && index.images.get(sense.imageId)?.senseId !== sense.id) {
      location(sense, 'senses', sense.id).fail('unknown or mismatched imageId')
    }
  }
}

module.exports = { checkMedia }
