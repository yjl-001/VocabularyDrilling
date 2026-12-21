// Match C02's display guard, independently of exact answer grading. Retain
// the original spaces for word boundaries while allowing spaces to disappear
// between visible letters. One physical tile can advance each prefix once.
function startOrder(answers) {
  return answers.map(answer => ({
    word: answer.replace(/ /g, '').replace(/’/g, "'"), offsets: new Set([0])
  }))
}

function append(prefixes, text) {
  const tile = text.toLowerCase().replace(/’/g, "'")
  const next = []
  for (const { word, offsets } of prefixes) {
    const reached = new Set(offsets)
    for (let i = 0; i < tile.length; i++) {
      if (i && /[a-z]/.test(tile[i - 1])) continue
      // Only a new answer may start inside a tile, e.g. "a color".
      for (const from of i ? [0] : offsets) {
        let offset = from
        let j = i
        while (j < tile.length && offset < word.length) {
          if (tile[j] !== ' ') {
            if (tile[j] !== word[offset]) break
            offset++
          }
          j++
        }
        if (offset === word.length && !/[a-z]/.test(tile[j] || '')) return null
        if (j === tile.length) reached.add(offset)
      }
    }
    next.push({ word, offsets: reached })
  }
  return next
}

function revealsAnswer(texts, answers) {
  let prefixes = startOrder(answers)
  for (const text of texts) {
    prefixes = append(prefixes, text)
    if (!prefixes) return true
  }
  return false
}

// The same deterministic fallback as C02's first exposure. Refuse a pack
// when the bounded search cannot prove a safe order, even for dynamic pools.
function hasSafeOrder(pool, answers) {
  const tiles = [...pool].flatMap(([text, count]) => Array(count).fill(text))
  const visited = new Set()
  const stack = [{ rest: tiles, prefixes: startOrder(answers) }]
  while (stack.length) {
    const { rest, prefixes } = stack.pop()
    if (!rest.length) return true
    const key = JSON.stringify([rest, prefixes.map(({ offsets }) => [...offsets].sort())])
    if (visited.has(key)) continue
    if (visited.size >= 4096) return false
    visited.add(key)
    const choices = []
    for (const tile of new Set(rest)) {
      const next = append(prefixes, tile)
      // Prefixes only grow, so an unsafe tile cannot be placed later.
      if (!next) {
        choices.length = 0
        break
      }
      // Taking a tile that adds no prefix first is always safe.
      const neutral = next.every(({ offsets }, i) => offsets.size === prefixes[i].offsets.size)
      if (neutral) choices.length = 0
      choices.push({ tile, next })
      if (neutral) break
    }
    for (const { tile, next } of choices.reverse()) {
      const tail = rest.slice()
      tail.splice(tail.indexOf(tile), 1)
      stack.push({ rest: tail, prefixes: next })
    }
  }
  return false
}

module.exports = { hasSafeOrder, revealsAnswer }
