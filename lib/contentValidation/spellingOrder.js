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

// C02 compares visible texts, not slot IDs. Keep branches that could
// diverge later even if the first few tiles repeat the previous display.
function findOrder(tiles, answers, previous = []) {
  const visited = new Set()
  const stack = [{ rest: tiles, prefixes: startOrder(answers), order: [], repeating: previous.length === tiles.length }]
  while (stack.length) {
    const { rest, prefixes, order, repeating } = stack.pop()
    if (!rest.length) {
      if (!repeating) return order
      continue
    }
    const key = JSON.stringify([rest, prefixes.map(({ offsets }) => [...offsets].sort()), repeating])
    if (visited.has(key)) continue
    if (visited.size >= 4096) return null
    visited.add(key)
    const choices = []
    for (const tile of new Set(rest)) {
      const next = append(prefixes, tile)
      // Prefixes only grow, so an unsafe tile cannot be placed later.
      if (!next) {
        choices.length = 0
        break
      }
      const same = repeating && tile === previous[order.length]
      const neutral = next.every(({ offsets }, i) => offsets.size === prefixes[i].offsets.size)
      const forced = neutral && !same
      if (forced) choices.length = 0
      choices.push({ tile, next, same })
      if (forced) break
    }
    for (const { tile, next, same } of choices.reverse()) {
      const tail = rest.slice()
      tail.splice(tail.indexOf(tile), 1)
      stack.push({ rest: tail, prefixes: next, order: [...order, tile], repeating: same })
    }
  }
  return null
}

function spellingDisplay(pool, answers, listening) {
  const tiles = [...pool].flatMap(([text, count]) => Array(count).fill(text))
  const order = findOrder(tiles, answers)
  if (!order) return null
  const fixed = listening && !findOrder(tiles, answers, order) ? order : null
  return { answers, fixed, signature: JSON.stringify(tiles.sort()) }
}

// If several follow-ups have one order each, two distinct orders between
// them are enough. A different pool cannot repeat the first display at all.
function canChangeOrder(first, followUps) {
  const orders = new Set()
  for (const { display } of followUps) {
    if (!display.fixed || display.signature !== first.signature ||
        revealsAnswer(display.fixed, first.answers)) return true
    orders.add(JSON.stringify(display.fixed))
  }
  return orders.size > 1
}

module.exports = { spellingDisplay, canChangeOrder, revealsAnswer }
