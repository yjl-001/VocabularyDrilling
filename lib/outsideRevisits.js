const { completeRevisit } = require('./activeLookups')
const { resolveForm } = require('./contentRevision')
const { approvedIfPresent, currentVersion, english, filled, identifier, phrase } = require('./contentValidation/text')
const { buildMastery } = require('./mastery')
const { createReviewClock } = require('./reviewClock')
const { buildWordPool } = require('./wordPool')

// B04 may name a selectable book absent from the active package. It
// supplies the book identity only, never a missing membership or source.
function withBookInventory(content, { inventory, bookIds }) {
  const books = inventory?.books
  if (!Array.isArray(books) || books.length !== 2) throw new Error('Invalid book inventory')
  const sources = new Map(books.map(book => [book?.id, book]))
  for (const id of ['cet6', 'ielts']) {
    const source = sources.get(id)
    if (!filled(source?.sourceId) || !filled(source.sourceVersion)) throw new Error('Invalid book inventory')
  }
  const active = new Set()
  for (const book of content.books) {
    const source = sources.get(book.id)
    if (!source || active.has(book.id) || source.sourceId !== book.sourceId ||
        source.sourceVersion !== book.sourceVersion ||
        (book.sha256 !== undefined && book.sha256 !== source.sha256)) throw new Error('Book source mismatch')
    active.add(book.id)
  }
  if (bookIds !== undefined && (!Array.isArray(bookIds) || new Set(bookIds).size !== bookIds.length)) {
    throw new Error('Invalid book selection')
  }
  const projected = { ...content, books }
  if (content.memberships.some(row => !active.has(row?.bookId) || !filled(row.wordId)) ||
      buildWordPool(projected, { bookIds }).exclusions.length) throw new Error('Invalid active membership')
  return projected
}

// A05 supplies immutable snapshots. B05 approves lookups with the example
// and option glosses with the card. Never display free text from storage.
function catalog(content) {
  const index = rows => new Map(rows.map(row => [row.id, row]))
  const sources = index(content.sources)
  const examples = index(content.examples)
  const cards = index(content.cards)
  let audio
  const senses = index(content.senses)
  const withdrawn = new Set(content.withdrawnCardIds)
  const approved = row => row?.reviewStatus === 'approved' && identifier(row.reviewId) &&
    currentVersion(content.contentVersion, row)
  function reviewed(row) {
    const source = sources.get(row?.sourceId)
    return approvedIfPresent(content) && approved(row) && approved(source) &&
      [source.entryId, source.license, source.attribution].every(filled)
  }
  function live(card) {
    return reviewed(card) && !withdrawn.has(card.id) && approvedIfPresent(card.question)
  }

  function usable(card) {
    return live(card) && reviewed(senses.get(card.senseId)) && card.exampleIds.every(id => reviewed(examples.get(id)))
  }
  function recorded(id) {
    // Historical packages are needed for their glosses only.
    if (!audio) audio = index(content.audio)
    const example = examples.get(id)
    return ['word', 'sentence'].every(kind => {
      const clip = audio.get(example[kind + 'AudioId'])
      return !example[kind + 'AudioPending'] && reviewed(clip) && clip.kind === kind &&
        clip.exampleId === id && clip.formId === example.target.formId && clip.sentence === example.text
    })
  }

  function lookup({ question, legacy }, query, revised = false) {
    const { form, sentence, gloss, exampleId, optionId } = query
    const example = examples.get(exampleId)
    if (!reviewed(example) || example.text !== sentence || example.contextId !== question.contextId ||
        !question.exampleIds.includes(exampleId) || !english(form) || !english(sentence)) return null
    let entries
    if (optionId == null) {
      entries = example.lookups.filter(item => sentence.slice(item.start, item.end) === form)
    } else {
      // Option IDs are local and a revised question can reuse a position.
      const card = cards.get(question.cardId)
      if (!live(card) || !card.exampleIds.includes(exampleId) ||
          (question.contentVersion === content.contentVersion && card.questionVersion !== question.questionVersion)) return null
      entries = (card.question.options || []).filter(item => item.id === optionId && item.label === form)
    }
    // A04 has only a Chinese gloss. An exact, unambiguous occurrence in a
    // newly reviewed example can supply English, never the legacy string.
    const matches = entries.filter(item => legacy || (revised && entries.length === 1) || item.gloss === gloss)
    const [entry] = matches
    if (matches.length !== 1 || !approvedIfPresent(entry) ||
        !currentVersion(content.contentVersion, entry) || !english(entry.gloss) || !filled(entry.gloss)) return null
    return entry
  }
  return { cards, senses, examples, usable, recorded, lookup }
}

// C03 and C07 keep the complete release catalog for retry eligibility.
// With an unreachable context we need a fresh meaning after the intro,
// or a qualifying answer already in history. Never shrink that catalog.
function partialCoverage(records, history, packages) {
  let evidence
  return function reachable(id, declared, contexts, cards, meanings, usages) {
    const seen = new Set()
    const undated = new Set()
    for (const { question, legacy, exposedAt } of history) {
      if (question.senseId !== id) continue
      if (Number.isSafeInteger(exposedAt) && exposedAt >= 0) seen.add(question.contextId)
      else if (legacy) undated.add(question.contextId)
    }
    if (declared.every(key => contexts.has(key) || seen.has(key))) return cards
    const fresh = meanings.filter(card => !seen.has(card.contextId) && !undated.has(card.contextId))
    const pairs = meaning => usages.some(card => card.contextId !== meaning)
    if (!seen.size) {
      // Do not spend the only compatible verification context on an intro.
      return meanings.filter(card =>
        fresh.some(next => next.contextId !== card.contextId && pairs(next.contextId)))
    }
    if (fresh.some(card => pairs(card.contextId))) return cards
    if (!evidence) {
      const minCardsByInstance = new Map()
      for (const senseId of new Set(history.map(row => row.question.senseId))) {
        const gaps = records.getSchedule(senseId)?.reviewClock?.gaps || []
        for (const [instance, gap] of gaps) minCardsByInstance.set(instance, gap)
      }
      evidence = buildMastery(history, { packages, minCardsByInstance, includeUnpairedContexts: true })
    }
    const previous = evidence.unpairedContexts.get(id)
    // C03 omits paired proofs from unpairedContexts.
    if (!previous) return evidence.senses.some(state => state.senseId === id && state.meaning && state.usage) ? cards : []
    if (previous.meaning.some(pairs) ||
        fresh.some(card => previous.usage.some(other => other !== card.contextId))) return cards
    return []
  }
}

// B05 owns release validation. A05 can also contain lookup-only senses or
// lose exercises through withdrawals. Do not promote a lone matching card.
function practiceCards(content, active) {
  const policies = new Map(content.spellingPolicies?.map(row => [row.senseId, row]))
  const declared = new Map()
  for (const { id, senseId } of content.contexts) {
    if (!declared.has(senseId)) declared.set(senseId, [])
    declared.get(senseId).push(id)
  }
  const groups = new Map()
  for (const card of active.cards.values()) {
    if (!active.usable(card) || !card.exampleIds.every(active.recorded)) continue
    if (!groups.has(card.senseId)) groups.set(card.senseId, [])
    groups.get(card.senseId).push(card)
  }
  return function choicesFor(id, sources, reachable) {
    const approved = groups.get(id) || []
    const cards = approved.filter(card => differentContext(card, active.examples, sources))
    const sense = active.senses.get(id)
    const policy = policies.get(id)
    const exempt = policy?.mode === 'exempt' && policy.wordId === sense.wordId &&
      policy.reviewIds?.length && policy.reviewIds.every(identifier)
    const contexts = new Set(cards.map(card => card.contextId))
    const meanings = cards.filter(card => card.dimension === 'meaning')
    const usages = cards.filter(card => card.dimension === 'usage')
    const listening = cards.filter(card => card.kind === 'listenSpell')
    if (new Set(approved.map(card => card.contextId)).size < (sense.primary ? 4 : 2) ||
        !meanings.some(m => usages.some(u => m.contextId !== u.contextId))) return []
    // C03 binds the first sentence played, including the second on a card.
    const canSwitch = id => listening.some(next => !next.exampleIds.includes(id))
    if (!exempt && (!listening.length || !listening.every(card => card.exampleIds.every(canSwitch)))) return []
    const all = declared.get(id)
    return all.every(key => contexts.has(key)) ? cards : reachable(id, all, contexts, cards, meanings, usages)
  }
}

// Only the reviewed binding of this particular token or option may supply
// a missing sense. An unambiguous spelling (even with one primary sense)
// is not such a binding. Existing stable identities must never be retargeted.
function resolveLookup(content, active, releases, row, query) {
  const archive = releases.get(row.question.contentVersion)
  const original = archive?.lookup(row, query)
  const current = archive === active ? original : active.lookup(row, query, Boolean(original))
  const entry = original || current
  if (!entry) return null
  const recap = { form: query.form, sentence: query.sentence, gloss: entry.gloss }
  const ids = new Set([query.senseId, entry.senseId, current?.senseId].filter(Boolean))
  // Check competing bindings before a deal, independent of its order.
  // History alone can sustain completed work, but cannot promote an
  // unresolved request after rollback to a release without a binding.
  const completed = !query.pending && row.queryOrders?.[query.queryId]
  if (!query.senseId && (ids.size || completed)) {
    for (const release of releases.values()) {
      const id = release.lookup(row, query, Boolean(original))?.senseId
      if (id) ids.add(id)
    }
  }
  const sense = ids.size === 1 && active.senses.get([...ids][0])
  if (!sense || (query.wordId != null && query.wordId !== sense.wordId) ||
      (query.senseId && (query.wordId !== sense.wordId || entry.senseId !== query.senseId)) ||
      (!query.senseId && !resolveForm(content, { form: query.form, wordId: sense.wordId }))) return { recap }
  return { recap, sense }
}

function differentContext(card, examples, sources) {
  // A cloned sentence targeting the tapped word will have a new example
  // and context ID. Compare the actual sentence as well as stable IDs.
  return !sources.some(({ contextId, query }) => card.contextId === contextId || card.exampleIds.some(id => {
    const { text, target } = examples.get(id)
    const original = phrase(query.sentence)
    return id === query.exampleId || phrase(text) === original ||
      (query.optionId == null && phrase(text.slice(0, target.start) + query.form + text.slice(target.end)) === original)
  }))
}

// Project pending requests onto the current release on each read. The
// original records, their lookup times and book membership never change.
function project(history, resolve, active, choicesFor, reachable) {
  const groups = new Map()
  const recaps = new Map()
  const continuingSenseIds = new Set()
  const projected = history.map(row => {
    const copy = { ...row, queries: [] }
    for (const query of row.queries) {
      const match = resolve(row, query)
      if (!match) continue
      const { recap, sense } = match
      if (!sense) {
        if (query.pending) recaps.set(JSON.stringify([query.exampleId, query.optionId, recap]), recap)
        continue
      }
      const key = sense.id
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ copy, query, recap, sense, contextId: row.question.contextId })
    }
    return copy
  })
  const eligible = new Map()
  const promoted = new Set()
  for (const [key, sources] of groups) {
    // Completion removes only the priority boost. All known source
    // sentences remain ineligible, including on later ordinary checks.
    const pending = sources.filter(source => source.query.pending)
    const choices = choicesFor(key, sources, reachable)
    if (!choices.length) {
      if (pending.length) recaps.set(JSON.stringify([key]), pending[0].recap)
      continue
    }
    if (pending.length < sources.length) continuingSenseIds.add(key)
    const { sense } = sources[0]
    promoted.add(key)
    for (const card of choices) eligible.set(card.id, pending)
    for (const { copy, query } of pending) {
      copy.queries.push({ ...query, wordId: sense.wordId, senseId: sense.id })
    }
  }
  function available(card) {
    const sources = groups.get(card.senseId)
    if (promoted.has(card.senseId)) return eligible.has(card.id)
    return active.usable(card) && (!sources || differentContext(card, active.examples, sources))
  }
  return { projected, recaps: [...recaps.values()], eligible, available, continuingSenseIds }
}

// Recreate after an A05 switch, just like C07. Pass the selected plan to
// clock.completeRevisit after submitting. Recaps have no card ID or grade.
function createRevisitClock(records, content, options = {}) {
  if (options.inventory !== undefined) content = withBookInventory(content, options)
  const active = catalog(content)
  const releases = new Map([[content.contentVersion, active]])
  for (const release of options.previousPackages || []) {
    if (releases.has(release.contentVersion)) throw new Error('Ambiguous lookup catalog')
    releases.set(release.contentVersion, catalog(release))
  }
  const choicesFor = practiceCards(content, active)
  const resolve = (row, query) => resolveLookup(content, active, releases, row, query)

  function read() {
    const history = records.history()
    const reachable = partialCoverage(records, history, [...(options.previousPackages || []), content])
    const { projected, recaps, eligible, available, continuingSenseIds } = project(history, resolve, active, choicesFor, reachable)
    const clock = createReviewClock({
      ...records,
      history: () => projected,
      expose(instanceId, pack, cardId, blocks) {
        if (!records.getInstance(instanceId)) {
          for (const { copy, query } of eligible.get(cardId) || []) {
            if (!query.senseId) records.prepareRevisit(copy.instanceId, query.queryId)
          }
        }
        return records.expose(instanceId, pack, cardId, blocks)
      }
    }, content, {
      ...options,
      continuingSenseIds,
      available: card => available(card) && (!options.available || options.available(card))
    })
    return { clock, recaps }
  }

  function complete(plan, instanceId) {
    const practice = records.getInstance(instanceId)
    if (!plan?.cards || practice?.question.contentVersion !== content.contentVersion) return
    // Complete exactly the selected sources. New taps must neither be
    // closed by this answer nor prevent an older request from closing.
    function getInstance(id) {
      const row = records.getInstance(id)
      if (!row || id === instanceId) return row
      const queries = row.queries.map(query => {
        if (query.senseId || !query.pending || !row.queryOrders?.[query.queryId]) return query
        const sense = resolve(row, query)?.sense
        return sense ? { ...query, wordId: sense.wordId, senseId: sense.id } : query
      })
      return { ...row, queries }
    }
    completeRevisit({ ...records, getInstance }, plan, instanceId)
  }

  return {
    snapshot() {
      const { clock, recaps } = read()
      return { ...clock.snapshot(), recaps }
    },
    expose: (...args) => read().clock.expose(...args),
    rate: (...args) => read().clock.rate(...args),
    completeRevisit: complete
  }
}

module.exports = { createRevisitClock }
