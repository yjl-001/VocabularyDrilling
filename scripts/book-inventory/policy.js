const fs = require('node:fs')
const path = require('node:path')
const { normalizeWord } = require('../../lib/wordPool')
const { cards } = require('../../lib/legacySample')

const ID_FILE = path.resolve(__dirname, '../../docs/B04/identities.tsv')

// The right side is always the catalog ID supplying the planning senses.
// Register spelling variants for pooling only, never as accepted answers.
const SPELLINGS = new Map(Object.entries({
  accessary: 'accessory', cigaret: 'cigarette', cozy: 'cosy', disc: 'disk',
  enquiry: 'inquiry', gaol: 'jail', inquire: 'enquire', jewellery: 'jewelry',
  mould: 'mold', outwards: 'outward', vitamine: 'vitamin', waggon: 'wagon',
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
const SPECIALIST = names('ampere axial coefficient metallurgy pneumatic radium slag bushel neurosis delirium distend')
const SECOND_PRIMARY = new Map([['license', 2], ['practice', 3], ['disk', 2], ['outward', 3]])
const COMMON = names('bank bill book case charge child colour content credit durable fire foot issue lead leave library light objective paper plant human major record run ship sound state subtle table')
const THIRD = names('bank bill case charge credit fire foot issue lead leave light paper plant record run sound state')
const DOMAIN = /\b(?:specialized|archaic|technical term|in (?:physics|chemistry|mathematics|geometry|medicine|grammar|linguistics|biology|law|computing|statistics|geology|anatomy))\b/i

// In mixed-POS entries a Chinese substring match can point at the wrong
// English construction. These overrides refer to the pinned Atlas entry,
// one-based sense slot and one-based collocation, never an ECDICT row.
const POS_CUES = new Map(Object.entries({
  'access:3': 4, 'anchor:2': 3, 'attack:2': 1, 'boast:3': 3, 'bribe:2': 1,
  'call:3': 1, 'camp:2': 2, 'chat:2': 3, 'commercial:2': 4, 'curve:2': 4,
  'dream:3': 3, 'exchange:2': 3, 'extreme:3': 4, 'favour:3': 4, 'fight:3': 4,
  'glare:3': 2, 'graduate:2': 3, 'hit:3': 3, 'ideal:2': 4, 'individual:2': 4,
  'jail:2': 3, 'lack:2': 2, 'manufacture:2': 2, 'meantime:2': 2, 'most:2': 2,
  'parachute:2': 3, 'paraphrase:2': 2, 'post:2': 2, 'puncture:2': 3, 'salute:3': 2,
  'sneeze:2': 3, 'sponsor:2': 3, 'study:2': 2, 'sweat:2': 3, 'travel:2': 3, 'wipe:2': 3
}))
const POS_REVIEW = names(`arabian:2 barbecue:3 blossom:2 bronze:2 ceramic:2 christian:2 comic:2
  comparative:3 crash:3 diet:3 downtown:3 elastic:2 end:2 equal:2 fahrenheit:2 female:2
  folk:3 glimpse:2 gold:2 green:3 headline:2 input:3 knot:2 litter:2 luxury:2 male:2
  mean:3 miniature:2 mobile:3 navy:2 nest:2 oval:2 peel:2 pickle:2 pink:2 pirate:2
  pot:3 regular:3 reign:2 reverse:3 root:3 seed:2 senior:3 shadow:2 shelter:3 silver:3
  smoke:3 solid:3 static:3 tan:2 transition:2 underground:3 value:2 vertical:2 western:3 yellow:3`)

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
  if (/过去式|过去分词|现在分词/.test(sense.zh) ||
      /\b(?:past tense|past participle|present participle|plural) of\b/i.test(sense.en)) {
    return { role: 'deferred', reason: 'different-lemma' }
  }
  if (DOMAIN.test(sense.en) || (!index && SPECIALIST.has(entry.id))) {
    return { role: 'deferred', reason: 'domain-review' }
  }
  if (!index) return { role: 'primary', reason: 'atlas-first' }
  if (SECOND_PRIMARY.get(entry.id) === index + 1) {
    return { role: 'primary', reason: 'variant-coverage' }
  }
  if ((index === 1 ? COMMON : THIRD).has(entry.id)) {
    return { role: 'extension', reason: 'common-contrast' }
  }
  if (entry.id === 'tire' && index === 2) return { role: 'deferred', reason: 'covered-by-tyre' }
  if (entry.id === 'story' && index === 2) return { role: 'deferred', reason: 'covered-by-storey' }
  const key = entry.id + ':' + (index + 1)
  if (POS_REVIEW.has(key)) return { role: 'deferred', reason: 'pos-review' }
  if (POS_CUES.has(key)) {
    if (!entry.col[POS_CUES.get(key) - 1]) throw new Error('Missing Atlas collocation: ' + key)
    return { role: 'extension', reason: 'pos-cue', collocation: POS_CUES.get(key) }
  }
  if (cues.has(index) && /^[AB][12]$/.test(entry.cefr)) {
    return { role: 'extension', reason: 'collocation-cue', collocation: cues.get(index) }
  }
  return { role: 'deferred', reason: 'commonness-unconfirmed' }
}

function indexSources(entries) {
  const identities = readIdentities(entries)
  const byForm = new Map()
  const words = new Map()
  const nouns = new Set()
  const old = Map.groupBy(cards, card => card.word)
  for (const entry of entries.values()) {
    const { wordId, senseIds } = identities.get(entry.id)
    const cues = cueIndices(entry)
    const senses = entry.senses.map((sense, i) => ({
      id: senseIds[i], slot: i + 1, ...classify(entry, sense, i, cues)
    }))
    if (entry.senses.some((s, i) => s.pos === 'n.' && senses[i].role !== 'deferred')) {
      nouns.add(entry.id)
    }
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
  return { words, byForm, identities, nouns }
}

function resolveForm({ text, exchange }, { byForm, identities, words, nouns }) {
  const key = normalizeWord(text)
  const direct = byForm.get(key)
  const atlasMatch = direct?.atlasId ?? null
  if (PROPER.has(text)) return { atlasMatch, exclusionReason: 'proper-name' }
  if (AMBIGUOUS.has(text)) return { atlasMatch, exclusionReason: 'case-or-acronym-review' }

  function canonical(form) {
    const alias = SPELLINGS.get(form) ?? INFLECTIONS.get(form)
    if (!alias) return byForm.get(form)
    const word = words.get(identities.get(alias)?.wordId)
    if (!word) throw new Error('Invalid canonical Atlas ID: ' + alias)
    return word
  }
  function assign(word, basis) {
    if (word.senses[0].reason === 'domain-review') {
      return { atlasMatch, exclusionReason: 'specialist-review' }
    }
    return { atlasMatch, wordId: word.wordId, basis }
  }
  const target = canonical(key)
  if (target) {
    if (SPELLINGS.has(key)) return assign(target, 'spelling')
    if (INFLECTIONS.has(key)) return assign(target, 'inflection')
    return assign(target, atlasMatch ? 'atlas' : 'legacy')
  }

  // Never stem unknown forms by suffix alone. Require the frozen source's
  // plural relation plus a regular spelling and an attested noun.
  const fields = Object.fromEntries(exchange.split('/').map(field => field.split(':')))
  const base = fields[0]
  // A spelling alias may be a plural base. An already inflected form may not.
  const noun = INFLECTIONS.has(base) ? null : canonical(base)
  if (noun && fields[1]?.includes('s') && /^[a-z]+$/.test(text) &&
      [base + 's', base + 'es', base.replace(/([^aeiou])y$/, '$1ies')].includes(key)) {
    const row = assign(noun, 'source-plural')
    if (row.exclusionReason || nouns.has(noun.atlasId)) return row
  }
  return { atlasMatch, exclusionReason: base && base !== key ? 'form-review' : 'missing-sense' }
}

module.exports = { ID_FILE, indexSources, resolveForm }
