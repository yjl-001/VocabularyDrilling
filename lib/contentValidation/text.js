const { normalizeWord } = require('../wordPool')

// Invisible format and control characters can make different keys look identical.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u

function approvedIfPresent(row) {
  return row?.reviewStatus === undefined || row.reviewStatus === 'approved'
}

function currentVersion(version, ...records) {
  const matches = item => item?.contentVersion === undefined || item.contentVersion === version
  return records.every(row => Array.isArray(row) ? row.every(matches) : matches(row))
}

function filled(value) {
  return typeof value === 'string' && value.trim() !== '' && !HIDDEN.test(value) &&
    !/^[\s[({<]*(?:todo|tbd|pending|placeholder|lorem ipsum|n\/a|xxx)\b/i.test(value)
}

function identifier(value) {
  return filled(value) && value.trim() === value && !/[\r\n]/.test(value)
}

// This is a script and placeholder check. Editorial review determines meaning.
function english(value) {
  return typeof value === 'string' && !HIDDEN.test(value) && /[a-z]/i.test(value) && !/[^\p{Script=Common}a-z]/iu.test(value) &&
    !/\b(?:todo|tbd|lorem ipsum|xxx)\b/i.test(value) &&
    !/^(?:placeholder(?: (?:text|definition|example|option|answer|gloss|feedback))?|n a)$/.test(phrase(value))
}

function normalized(value) {
  return typeof value === 'string' ? normalizeWord(value) : ''
}

function phrase(value) {
  return normalized(value).split(/[^a-z]+/).filter(Boolean).join(' ')
}

function reveals(text, targets) {
  const words = ' ' + phrase(text) + ' '
  return targets.some(target => words.includes(' ' + target + ' '))
}

// Match C01's interactive tokens, retaining UTF-16 offsets even after emoji.
// Multi-word forms must start and end on token boundaries.
function checkExample(example, form, targets, senses, wordId, fail) {
  const { text, target, lookups } = example
  if (!english(text)) return fail('invalid English text')
  if (!form || !english(form.text)) return fail('unknown target form')
  const tokens = [...text.matchAll(/[a-z]+(?:['’-][a-z]+)*/gi)]
  const size = normalized(form.text).split(' ').length
  const matches = []
  for (const [index, token] of tokens.entries()) {
    const last = tokens[index + size - 1]
    if (!last) break
    const end = last.index + last[0].length
    if (/[\d_-]/.test(text[token.index - 1] || '') || /[\d_-]/.test(text[end] || '')) continue
    if (normalized(text.slice(token.index, end)) === normalized(form.text)) {
      matches.push({ start: token.index, end })
    }
  }
  if (matches.length !== 1 || matches[0].start !== target.start || matches[0].end !== target.end ||
      text.slice(target.start, target.end).toLowerCase() !== form.text.toLowerCase()) {
    return fail('expected one whole target at the declared offsets')
  }
  if (!approvedIfPresent(target)) fail('unapproved target')
  if (!Array.isArray(lookups)) return fail('missing lookups')
  // A registered alternative can itself span several adjacent lookup tokens.
  if (reveals(text.slice(0, target.start), targets) || reveals(text.slice(target.end), targets)) {
    fail('additional target form outside the declared span')
  }
  const uncovered = new Map()
  for (const token of tokens) {
    if (token.index >= target.start && token.index < target.end) continue
    uncovered.set(token.index, token.index + token[0].length)
  }
  for (const [index, lookup] of lookups.entries()) {
    if (!lookup || !uncovered.has(lookup.start) || uncovered.get(lookup.start) !== lookup.end) {
      fail('invalid, duplicate or target lookup #' + index)
      continue
    }
    if (!approvedIfPresent(lookup)) fail('unapproved lookup at ' + lookup.start)
    uncovered.delete(lookup.start)
    if (!english(lookup.gloss) || reveals(lookup.gloss, targets)) {
      fail('missing or revealing English gloss at ' + lookup.start)
    }
    if (lookup.senseId !== undefined && (!senses.has(lookup.senseId) || senses.get(lookup.senseId).wordId === wordId)) {
      fail('invalid or revealing lookup sense at ' + lookup.start)
    }
  }
  for (const start of uncovered.keys()) fail('missing lookup at ' + start)
}

module.exports = { approvedIfPresent, currentVersion, filled, identifier, english, normalized, phrase, reveals, checkExample }
