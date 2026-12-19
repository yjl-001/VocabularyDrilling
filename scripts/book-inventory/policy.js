const fs = require('node:fs')
const path = require('node:path')
const { normalizeWord } = require('../../lib/wordPool')
const { cards } = require('../../lib/legacySample')

const ID_FILE = path.resolve(__dirname, '../../docs/B04/identities.tsv')

// The right side is always the catalog ID supplying the planning senses.
// Register spelling variants for pooling only, never as accepted answers.
const SPELLINGS = new Map(Object.entries({
  esthetic: 'aesthetic', catalog: 'catalogue', center: 'centre', checkup: 'check-up',
  'co-operation': 'cooperation', 'co-operative': 'cooperative', color: 'colour',
  despatch: 'dispatch', dialog: 'dialogue', endeavor: 'endeavour', enroll: 'enrol',
  favor: 'favour', fiber: 'fibre', fulfill: 'fulfil', gray: 'grey', harbor: 'harbour',
  'hard-working': 'hardworking', instalment: 'installment', labour: 'labor',
  licence: 'license', loth: 'loath', marvelous: 'marvellous', neighbouring: 'neighboring',
  odor: 'odour', paralyze: 'paralyse', practise: 'practice', reflexion: 'reflection',
  'self-defense': 'self-defence', skeptical: 'sceptical', traveling: 'travelling',
  'water-proof': 'waterproof', 'water-skiing': 'waterskiing', 'world-wide': 'worldwide'
}))
const INFLECTIONS = new Map(Object.entries({
  children: 'child', feet: 'foot', teeth: 'tooth', bacteria: 'bacterium', hypotheses: 'hypothesis',
  criteria: 'criterion', tactics: 'tactic',
  antibiotic: 'antibiotics', better: 'good', best: 'good', worse: 'bad', worst: 'bad',
  cheaper: 'cheap', higher: 'high', stronger: 'strong', purest: 'pure', colored: 'colour'
}))

const names = text => new Set(text.split(/\s+/))
const PROPER = names('Africa Alaska America Asia Athens Australia Berlin Birmingham Bristol Britain Cambridge Christ Easter England Europe France Germany Greece India Italy Jesus Jupiter London Malaysia Mars Melbourne Oceania Oxford Russia Saturn Scotland Spain Venus Bible')
const AMBIGUOUS = names('AIDS CORE PETS Perks Polish Pole States Conservative Odyssey august orthodox bible')
const SPECIALIST = names('ampere axial coefficient metallurgy pneumatic radium slag bushel')
const SECOND_PRIMARY = new Map([['license', 2], ['practice', 3]])
const COMMON = names('bank bill book case charge child colour content credit durable fire foot issue lead leave library light objective paper plant record run ship sound state subtle table')
const THIRD = names('bank bill case charge credit fire foot issue lead leave light paper plant record run sound state')
const DOMAIN = /\b(?:specialized|archaic|technical term|in (?:physics|chemistry|mathematics|geometry|medicine|grammar|linguistics|biology|law|computing|statistics|geology|anatomy))\b/i

function readIdentities(entries) {
  const [header, ...lines] = fs.readFileSync(ID_FILE, 'utf8').trimEnd().split('\n')
  const identities = new Map()
  const used = new Set()
  if (header !== 'atlasId\twordId\tsenseIds' || lines.length !== entries.size) {
    throw new Error('Incomplete identity register')
  }
  for (const line of lines) {
    const [id, wordId, list] = line.split('\t')
    const senseIds = list.split(' ')
    if (identities.has(id) || entries.get(id)?.senses.length !== senseIds.length) {
      throw new Error('Wrong Atlas identity assignment: ' + id)
    }
    for (const key of [wordId, ...senseIds]) {
      if (!key || used.has(key)) throw new Error('Duplicate or empty identity: ' + key)
      used.add(key)
    }
    identities.set(id, { wordId, senseIds })
  }
  return identities
}

// Editorial signal only. A multi-character gloss must appear in the same
// entry's collocation, and it must point to just one of its source senses.
function cueIndices(entry) {
  const glosses = entry.senses.map(s => s.zh.split(/[，；、]/).filter(t => /^\p{Script=Han}{2,}$/u.test(t)))
  const cues = new Map()
  entry.col.forEach((pair, index) => {
    const gloss = pair.split('｜')[1]
    const hits = glosses.flatMap((terms, i) => terms.some(t => gloss?.includes(t)) ? [i] : [])
    if (hits.length === 1 && !cues.has(hits[0])) cues.set(hits[0], index + 1)
  })
  return cues
}

function classify(entry, sense, index, cues) {
  if (!index) return { role: 'primary', reason: 'atlas-first' }
  if (SECOND_PRIMARY.get(entry.id) === index + 1) {
    return { role: 'primary', reason: 'noun-and-verb' }
  }
  if ((index === 1 ? COMMON : THIRD).has(entry.id)) {
    return { role: 'extension', reason: 'common-contrast' }
  }
  if (entry.id === 'tire' && index === 2) return { role: 'deferred', reason: 'covered-by-tyre' }
  if (/过去式|现在分词/.test(sense.zh)) return { role: 'deferred', reason: 'different-lemma' }
  if (DOMAIN.test(sense.en)) return { role: 'deferred', reason: 'domain-review' }
  if (cues.has(index) && /^[AB][12]$/.test(entry.cefr)) {
    return { role: 'extension', reason: 'collocation-cue', collocation: cues.get(index) }
  }
  return { role: 'deferred', reason: 'commonness-unconfirmed' }
}

function indexSources(entries) {
  const identities = readIdentities(entries)
  const byForm = new Map()
  const words = new Map()
  const old = Map.groupBy(cards, card => card.word)
  for (const entry of entries.values()) {
    const { wordId, senseIds } = identities.get(entry.id)
    const cues = cueIndices(entry)
    const senses = entry.senses.map((sense, i) => ({
      id: senseIds[i], slot: i + 1, ...classify(entry, sense, i, cues)
    }))
    // A01's canonical US spelling and Atlas's original lookup spelling differ.
    const lemma = wordId === 'w2' ? 'color' : entry.w
    const word = { wordId, lemma, atlasId: entry.id, senses }
    words.set(wordId, word)
    byForm.set(normalizeWord(entry.w), word)
  }
  for (const [lemma, rows] of old) {
    const { wordId, senseId } = rows[0]
    const word = byForm.get(lemma) ?? {
      wordId, lemma, atlasId: null, senses: [{ id: senseId, role: 'primary', reason: 'legacy-only' }]
    }
    if (rows.some(row => row.wordId !== word.wordId || row.senseId !== word.senses[0].id)) {
      throw new Error('Legacy identity conflict: ' + lemma)
    }
    word.senses[0].legacyCards = rows.map(row => row.cardId)
    words.set(wordId, word)
    byForm.set(lemma, word)
  }
  const nouns = new Set([...entries.values()].filter(entry =>
    entry.senses.some(s => s.pos === 'n.')).map(entry => entry.id))
  return { words, byForm, identities, nouns }
}

function resolveForm({ text, exchange }, { byForm, identities, nouns }) {
  const key = normalizeWord(text)
  const direct = byForm.get(key)
  const atlasMatch = direct?.atlasId ?? null
  if (PROPER.has(text)) return { atlasMatch, exclusionReason: 'proper-name' }
  if (AMBIGUOUS.has(text)) return { atlasMatch, exclusionReason: 'case-or-acronym-review' }
  if (SPECIALIST.has(key)) return { atlasMatch, exclusionReason: 'specialist-review' }

  const alias = SPELLINGS.get(key) ?? INFLECTIONS.get(key)
  if (alias) {
    const target = identities.get(alias)
    if (!target) throw new Error('Invalid canonical Atlas ID: ' + alias)
    return { atlasMatch, wordId: target.wordId, basis: SPELLINGS.has(key) ? 'spelling' : 'inflection' }
  }
  if (direct) return { atlasMatch, wordId: direct.wordId, basis: atlasMatch ? 'atlas' : 'legacy' }

  // Never stem unknown forms by suffix alone. Require the frozen source's
  // plural relation plus a regular spelling and an attested noun.
  const fields = Object.fromEntries(exchange.split('/').map(field => field.split(':')))
  const base = fields[0]
  const noun = byForm.get(base)
  if (nouns.has(noun?.atlasId) && fields[1]?.includes('s') && /^[a-z]+$/.test(text) &&
      [base + 's', base + 'es', base.replace(/([^aeiou])y$/, '$1ies')].includes(key)) {
    return { atlasMatch, wordId: noun.wordId, basis: 'source-plural' }
  }
  return { atlasMatch, exclusionReason: base && base !== key ? 'form-review' : 'missing-sense' }
}

module.exports = { ID_FILE, indexSources, resolveForm }
