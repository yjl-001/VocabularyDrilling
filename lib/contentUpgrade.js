const { createLearningRecords } = require('./learningRecords')
const { questionRef } = require('./contentIdentity')
const { validateRevision, resolveForm } = require('./contentRevision')
const { cards: legacyCards, LEGACY_VERSION } = require('./legacySample')

const PREFIX = 'english_nativer_content:v1:'
const COMMIT = PREFIX + 'commit:'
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

  function journal() {
    const ids = storage.getStorageInfoSync().keys.filter(key => key.startsWith(COMMIT))
      .map(key => Number(key.slice(COMMIT.length))).filter(Number.isSafeInteger).sort((a, b) => b - a)
    const entries = []
    for (const id of ids) {
      const value = storage.getStorageSync(COMMIT + id)
      try {
        const [generation, version, digest, check] = JSON.parse(value)
        if (generation === id && typeof version === 'string' &&
            check === checksum(JSON.stringify([generation, version, digest]))) {
          entries.push({ version, digest })
        }
      } catch {
        // An interrupted pointer write cannot publish staged data.
      }
    }
    return { entries, next: (ids[0] || 0) + 1 }
  }

  function commit(next, version, digest) {
    if (!Number.isSafeInteger(next)) throw new Error('Invalid content generation')
    const entry = [next, version, digest]
    write(COMMIT + next, JSON.stringify([...entry, checksum(JSON.stringify(entry))]))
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

  function current() {
    for (const entry of journal().entries) {
      if (entry.version === LEGACY_VERSION) return null
      const content = load(entry)
      if (content) return content
    }
    return null
  }

  function readVersion(version, entries = journal().entries) {
    const entry = entries.find(row => row.version === version)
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
    const { entries, next } = journal()
    const previous = entries.find(row => row.version === version)
    const digest = checksum(text)
    // A damaged commit could hide a previously exposed package. Even an
    // intact orphan is immutable, and may only be republished byte-for-byte.
    const old = load({ version })
    if ((previous && digest !== previous.digest) || (old && encode(old) !== text)) {
      throw new Error('Conflicting contentVersion: ' + version)
    }
    if (!previous) {
      const versions = new Set(entries.map(entry => entry.version))
      versions.delete(LEGACY_VERSION)
      validateRevision(content, [...versions].map(id => readVersion(id, entries)))
    }
    records.migrateLegacySample()
    if (!old) write(PACKAGE + version, digest + ':' + text)
    if (entries[0]?.version !== version) commit(next, version, digest)
    return content
  }

  function rollback(version) {
    const { entries, next } = journal()
    const content = version === LEGACY_VERSION ? null : readVersion(version, entries)
    if (entries[0]?.version !== version) {
      commit(next, version, content ? entries.find(row => row.version === version).digest : null)
    }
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

  return { install, current, readVersion: version => readVersion(version), rollback, resolveQuestion }
}

module.exports = { createContentUpgrades, resolveForm }
