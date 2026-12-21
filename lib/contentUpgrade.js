const { createLearningRecords } = require('./learningRecords')
const { questionRef } = require('./contentIdentity')
const { validateRevision, resolveForm } = require('./contentRevision')
const { cards: legacyCards, LEGACY_VERSION } = require('./legacySample')

const PREFIX = 'english_nativer_content:v1:'
const COMMIT = PREFIX + 'commit:'
const PUBLISHED = PREFIX + 'published:'
const PACKAGE = PREFIX + 'package:'

// Local corruption check only. B07 owns distribution and download integrity.
function checksum(text) {
  let a = 1
  let b = 0
  for (let i = 0; i < text.length; i++) {
    a = (a + text.charCodeAt(i)) % 65521
    b = (b + a) % 65521
  }
  return b * 65536 + a
}

function encode(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
  })
}

function legacyQuestion(ref) {
  const old = legacyCards.find(card => card.cardId === ref.cardId)
  if (!old || ref.questionVersion !== null || ref.wordId !== old.wordId || ref.senseId !== old.senseId ||
      ref.contextId !== old.contextId || ref.kind !== old.legacyKind || ref.dimension !== 'practice' ||
      ref.exampleIds?.length !== 1 || ref.exampleIds[0] !== old.exampleId) {
    throw new Error('Mismatched legacy question')
  }
  const options = old.options.map((label, i) => ({ id: 'ABCD'[i], label }))
  return {
    card: {
      id: old.cardId, questionVersion: null, kind: old.legacyKind, dimension: 'practice',
      senseId: old.senseId, contextId: old.contextId, exampleIds: [old.exampleId],
      question: { options, correctOptionId: options[old.answerIndex].id }
    },
    examples: [{ id: old.exampleId, text: old.sentence }], plans: []
  }
}

// A single synchronous writer. A new commit never overwrites an older one.
// The package is staged and read back before publishing the tiny pointer.
function createContentUpgrades(storage) {
  const records = createLearningRecords(storage)

  function write(key, text) {
    storage.setStorageSync(key, text)
    if (storage.getStorageSync(key) !== text) throw new Error('Content write verification failed')
  }

  function marker(id, version, digest) {
    const entry = [id, version, digest]
    return JSON.stringify([...entry, checksum(JSON.stringify(entry))])
  }

  function readMarker(prefix, id) {
    const value = storage.getStorageSync(prefix + id)
    try {
      const [, version, digest] = JSON.parse(value)
      if (typeof version === 'string' && value === marker(id, version, digest)) {
        return { id, version, digest }
      }
    } catch {
      // A torn marker is never evidence of publication.
    }
    return null
  }

  function journal() {
    const ids = new Set()
    for (const key of storage.getStorageInfoSync().keys) {
      if (!key.startsWith(COMMIT) && !key.startsWith(PUBLISHED)) continue
      const id = Number(key.slice(key.lastIndexOf(':') + 1))
      if (Number.isSafeInteger(id) && id > 0) ids.add(id)
    }
    const ordered = [...ids].sort((a, b) => b - a)
    const entries = []
    const history = []
    const missing = []
    for (const id of ordered) {
      const active = readMarker(COMMIT, id)
      const published = readMarker(PUBLISHED, id)
      if (active) entries.push(active)
      if (active && !published) missing.push(active)
      // Publication survives a lost activation. A staged package on its own
      // must neither enter history nor reserve withdrawn IDs in future packs.
      if (active || published) history.push(active || published)
    }
    return { entries, history, missing, next: (ordered[0] || 0) + 1 }
  }

  function commit({ entries, missing, next }, version, digest) {
    // A previous acknowledgement or archive write may have been interrupted.
    // Repair only from verified commits, including on an idempotent retry.
    for (const entry of missing) {
      write(PUBLISHED + entry.id, marker(entry.id, entry.version, entry.digest))
    }
    if (entries[0]?.version === version) return
    if (!Number.isSafeInteger(next)) throw new Error('Invalid content generation')
    const value = marker(next, version, digest)
    write(COMMIT + next, value)
    write(PUBLISHED + next, value)
  }

  function load({ version, digest }) {
    const stored = storage.getStorageSync(PACKAGE + version)
    if (typeof stored !== 'string') return null
    const boundary = stored.indexOf(':')
    const text = stored.slice(boundary + 1)
    const actual = checksum(text)
    if (String(actual) !== stored.slice(0, boundary) || (digest != null && actual !== digest)) return null
    try {
      const content = JSON.parse(text)
      if (content.contentVersion === version) return content
    } catch {
      // Try the previous commit, never a fresh copy of the user's records.
    }
    return null
  }

  function activePackage(entries) {
    for (const entry of entries) {
      if (entry.version === LEGACY_VERSION) return null
      const content = load(entry)
      if (content) return content
    }
    return null
  }

  function prepareActivation(state) {
    // Any fallback to the legacy page can produce new progress, even if a
    // release was previously committed. Check before repairing package text:
    // the repair itself can make an existing activation usable again.
    records.migrateLegacySample({ beforeActivation: !activePackage(state.entries) })
  }

  function readVersion(version, history = journal().history) {
    const entry = history.find(row => row.version === version)
    const content = entry && load(entry)
    if (!content) throw new Error('Content version unavailable: ' + version)
    return content
  }

  function install(snapshot) {
    // B05 checks the full publication and its linked resources. Only cards
    // with explicit approval and a review reference are eligible here.
    const cards = snapshot.cards.filter(card => card.reviewStatus === 'approved' &&
      typeof card.reviewId === 'string' && card.reviewId.trim())
    if (!cards.length) throw new Error('No approved cards')
    const text = encode({ ...snapshot, cards })
    const content = JSON.parse(text)
    const version = content.contentVersion
    const state = journal()
    const previous = state.history.find(row => row.version === version)
    const digest = checksum(text)
    // A damaged commit could hide a previously exposed package. Even an
    // intact orphan is immutable, and may only be republished byte-for-byte.
    const old = load({ version })
    if ((previous && digest !== previous.digest) || (old && encode(old) !== text)) {
      throw new Error('Conflicting contentVersion: ' + version)
    }
    if (!previous) {
      const versions = new Set(state.history.map(entry => entry.version))
      versions.delete(LEGACY_VERSION)
      validateRevision(content, [...versions].map(id => readVersion(id, state.history)))
    }
    prepareActivation(state)
    if (!old) write(PACKAGE + version, digest + ':' + text)
    commit(state, version, digest)
    return content
  }

  function rollback(version) {
    const state = journal()
    const content = version === LEGACY_VERSION ? null : readVersion(version, state.history)
    if (content) prepareActivation(state)
    commit(state, version, content ? state.history.find(row => row.version === version).digest : null)
    return content
  }

  // The caller passes the immutable question field of an A02/A04 instance.
  // A missing version or stale reference never resolves to a newer question.
  function resolveQuestion(ref) {
    if (ref.contentVersion === LEGACY_VERSION) return legacyQuestion(ref)
    const content = readVersion(ref.contentVersion)
    if (encode(questionRef(content, ref.cardId)) !== encode(ref)) throw new Error('Mismatched question')
    return {
      card: content.cards.find(card => card.id === ref.cardId),
      examples: ref.exampleIds.map(id => content.examples.find(item => item.id === id)),
      plans: ref.plans.map(({ planId }) => content.plans.find(item => item.id === planId))
    }
  }

  return {
    install, current: () => activePackage(journal().entries),
    readVersion: version => readVersion(version), rollback, resolveQuestion
  }
}

module.exports = { createContentUpgrades, resolveForm }
