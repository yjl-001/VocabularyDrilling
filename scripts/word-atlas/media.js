// Production candidates only. files contains verified, source-relative paths.
const ACCENTS = ['us', 'uk']
const SENTENCES = [
  { dir: 'ex', accent: 'uk' },
  { dir: 'ex2', accent: 'us' }
]

function nonempty(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function singleReading(ipa) {
  return typeof ipa === 'string' && /^\/[^/;,|]+\/$/u.test(ipa) && ipa.slice(1, -1).trim() !== ''
}

function occursOnce(form, sentence) {
  if (!nonempty(form) || form !== form.trim() || !nonempty(sentence)) return false
  const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // An apostrophe joins letters inside a token but may also quote it.
  const part = '[\\p{L}\\p{M}\\p{N}_]'
  const before = '(?<!-|' + part + "['’‘]?)"
  const after = "(?!-|['’‘]?" + part + ')'
  const matches = sentence.match(new RegExp(before + escaped + after, 'giu'))
  return matches?.length === 1 && matches[0] === form
}

/**
 * entry is one unmodified Word Atlas data row, or null for a new entry.
 * target carries the actual form, full sentence and expected IPA by accent.
 * File presence and IPA matches never constitute editorial approval.
 */
function selectMedia(entry, target, files, reviews = []) {
  const { form, sentence, ipa, wordAccent } = target
  if (!occursOnce(form, sentence)) return { word: null, sentence: null }
  const validId = typeof entry?.id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id)

  // Check the whole file history before narrowing to the current sentence.
  // A word recording may serve other examples only with the same reading.
  function conflicts(path, kind, accent) {
    return reviews.some(row => row.path === path && (
      row.kind !== kind || row.form !== form || row.accent !== accent ||
      row.ipa !== ipa[accent] || (kind === 'sentence' && row.sentence !== sentence)
    ))
  }

  function reviewed(kind, accent, originalPath) {
    const approved = reviews.filter(row =>
      row.kind === kind && row.accent === accent && row.form === form &&
      row.sentence === sentence && row.ipa === ipa[accent] &&
      nonempty(row.approvedBy) && nonempty(row.sourceId) && files.has(row.path) &&
      (originalPath ? row.path === originalPath :
        typeof row.path === 'string' && /^supplements\/(?:[\w-]+\/)*[\w-]+\.mp3$/.test(row.path)))
    if (approved.length !== 1) return null
    const { path, sourceId, approvedBy } = approved[0]
    if (conflicts(path, kind, accent)) return null
    return { source: originalPath ? 'word-atlas' : 'supplement', path, accent, ipa: ipa[accent], sourceId, approvedBy }
  }

  function original(kind, accent, dir) {
    if (!validId || !singleReading(ipa?.[accent])) return null
    const path = 'public/atlas/audio/' + dir + '/' + entry.id + '.mp3'
    if (!files.has(path)) return null
    if (entry.w === form && entry[accent] === ipa[accent]) {
      if (conflicts(path, kind, accent)) return null
      return { source: 'word-atlas', path, accent, ipa: ipa[accent] }
    }
    // A headword never supplies an inflected word clip. Its exact sentence
    // may contain that inflection, but needs a separate listening record.
    if (entry.w === form) {
      if (typeof entry[accent] !== 'string' || !entry[accent].includes(ipa[accent])) return null
    } else if (kind === 'word') return null
    return reviewed(kind, accent, path)
  }

  const accents = wordAccent === undefined ? ACCENTS : ACCENTS.filter(a => a === wordAccent)
  let word = null
  for (const accent of accents) {
    if (!singleReading(ipa?.[accent])) continue
    word = original('word', accent, accent) || reviewed('word', accent)
    if (word) break
  }

  let audio = null
  for (const [index, { dir, accent }] of SENTENCES.entries()) {
    if (entry?.ex?.[index]?.en === sentence) {
      audio = original('sentence', accent, dir)
      if (audio) break
    }
  }
  if (!audio) {
    for (const accent of ACCENTS) {
      if (!singleReading(ipa?.[accent])) continue
      audio = reviewed('sentence', accent)
      if (audio) break
    }
  }
  return { word, sentence: audio }
}

module.exports = { selectMedia }
