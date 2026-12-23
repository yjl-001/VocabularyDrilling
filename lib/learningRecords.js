const { questionRef } = require('./contentIdentity')
const { LEGACY_PREFIX, collectLegacySample, reconcileLegacySample } = require('./legacyMigration')

const STORAGE_VERSION = 1
const PREFIX = 'english_nativer_learning:'

function hasId(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function copy(value) {
  return JSON.parse(JSON.stringify(value))
}

// One synchronous instance write per operation. No optimistic cache: failures
// propagate and the caller can retry with the same instance/playback ID.
// Each presentation has its own key so history never shares the event log cap.
function createLearningRecords(storage, now = Date.now) {
  function key(type, id) {
    if (!hasId(id)) throw new Error(`Missing ${type} ID`)
    return PREFIX + type + ':' + id
  }

  function read(name) {
    const entry = storage.getStorageSync(name)
    if (entry === undefined || entry === '') return null
    if (entry?.storageVersion !== STORAGE_VERSION || !entry.data || typeof entry.data !== 'object') {
      throw new Error(`Unreadable learning record: ${name}`)
    }
    return copy(entry.data)
  }

  function save(name, data) {
    storage.setStorageSync(name, { storageVersion: STORAGE_VERSION, data: copy(data) })
    return data
  }

  // A verified snapshot becomes visible only after its commit marker.
  // Failed imports can replace uncommitted staging data on the next launch.
  const legacyKey = PREFIX + LEGACY_PREFIX
  function writeLegacyMarker(name, count) {
    save(name, { count })
    if (read(name)?.count !== count) throw new Error('Unreadable legacy snapshot')
  }

  function legacyState(repairMarker = false, beforeActivation = false) {
    // Slot zero is A04. Before leaving the legacy page, also verify a
    // separate receipt for each commit. Staging alone is never visible.
    let snapshot = null
    for (let revision = 0; ; revision++) {
      const next = revision ? legacyKey + 'refresh:' + revision + ':' : legacyKey
      const markers = ['commit', 'verified'].map(name => storage.getStorageSync(next + name))
      const absent = item => item === undefined || item === ''
      if (markers.every(absent)) return { snapshot, next }
      // Never rewrite a future envelope, even when its payload looks torn.
      if (markers.some(item => !absent(item) && item?.storageVersion !== STORAGE_VERSION)) {
        throw new Error('Unreadable legacy snapshot')
      }
      const staged = read(next + 'snapshot')
      if (!Array.isArray(staged?.records)) throw new Error('Unreadable legacy snapshot')
      const count = staged.records.length
      const verified = marker => marker?.data?.count === count
      if (!markers.some(verified)) {
        // Without a valid marker, repair only from an exact source match.
        if (!repairMarker) throw new Error('Unreadable legacy snapshot')
        const source = collectLegacySample(storage)
        if (snapshot) reconcileLegacySample(snapshot, source)
        if (JSON.stringify(source) !== JSON.stringify(staged)) throw new Error('Unreadable legacy snapshot')
      }
      if (repairMarker) {
        if (!verified(markers[0])) writeLegacyMarker(next + 'commit', count)
        if ((revision || beforeActivation) && !verified(markers[1])) writeLegacyMarker(next + 'verified', count)
      }
      snapshot = staged
    }
  }

  function legacySnapshot() {
    return legacyState().snapshot
  }

  function migrateLegacySample({ beforeActivation = false } = {}) {
    const { snapshot: previous, next } = legacyState(true, beforeActivation)
    if (previous && !beforeActivation) return 'already-migrated'
    const snapshot = collectLegacySample(storage)
    if (previous) {
      reconcileLegacySample(previous, snapshot)
      if (JSON.stringify(snapshot) === JSON.stringify(previous)) return 'already-migrated'
    }
    if (!snapshot) return 'empty'
    const keys = new Set(storage.getStorageInfoSync().keys)
    for (const [index, record] of snapshot.records.entries()) {
      if (keys.has(key('instance', record.instanceId)) &&
          JSON.stringify(record) !== JSON.stringify(previous?.records[index])) {
        throw new Error('Legacy instance ID conflict')
      }
    }
    save(next + 'snapshot', snapshot)
    if (JSON.stringify(read(next + 'snapshot')) !== JSON.stringify(snapshot)) {
      throw new Error('Legacy verification failed')
    }
    writeLegacyMarker(next + 'commit', snapshot.records.length)
    if (previous || beforeActivation) writeLegacyMarker(next + 'verified', snapshot.records.length)
    return 'migrated'
  }

  function getInstance(id) {
    let record = read(key('instance', id))
    if (!record && id.startsWith(LEGACY_PREFIX)) {
      record = legacySnapshot()?.records.find(row => row.instanceId === id) ?? null
    }
    if (record && (record.instanceId !== id || !record.question?.cardId ||
        !Array.isArray(record.queries) || !Array.isArray(record.audio))) {
      throw new Error(`Unreadable instance: ${id}`)
    }
    return record
  }

  function expose(instanceId, content, cardId, candidates = []) {
    const previous = getInstance(instanceId)
    if (previous) {
      if (previous.question.cardId !== cardId) throw new Error('Instance already bound to another card')
      return previous
    }
    const question = questionRef(content, cardId)
    const spelling = question.plans.length > 0
    if (!Array.isArray(candidates) || spelling !== (candidates.length > 0) ||
        candidates.some(block => !hasId(block.id) || !hasId(block.text)) ||
        new Set(candidates.map(block => block.id)).size !== candidates.length) {
      throw new Error('Invalid candidate order')
    }
    const optionIds = spelling ? [] : content.cards.find(card => card.id === cardId).question.options.map(o => o.id)
    return save(key('instance', instanceId), {
      instanceId, question, optionIds, candidates: copy(candidates), exposedAt: now(),
      lookupOrderAtExposure: lookupOrder(),
      skippedAt: null, revealedAt: null, hintedAt: null, audio: [], queries: [], attempt: null
    })
  }

  function update(id, change, allowLegacy = false) {
    const record = getInstance(id)
    if (!record) throw new Error(`Unknown instance: ${id}`)
    // Historical presentations are sealed, except for completing a lookup.
    if (record.legacy && !allowLegacy) return record
    if (change(record) === false) return record
    return save(key('instance', id), record)
  }

  function mark(id, field) {
    return update(id, record => {
      if (record.attempt || record[field] !== null) return false
      if (field === 'hintedAt' && record.skippedAt !== null) return false
      record[field] = now()
    })
  }

  // One playback ID per real play, including replays. Only successful
  // sentence playback before submission can support a listening attempt.
  function audio(id, { playbackId, kind, exampleId, played }) {
    return update(id, record => {
      if (!hasId(playbackId) || !['word', 'sentence'].includes(kind) ||
          !record.question.exampleIds.includes(exampleId) || typeof played !== 'boolean') {
        throw new Error('Invalid audio result')
      }
      if (record.audio.some(item => item.playbackId === playbackId)) return false
      const play = { playbackId, kind, exampleId, played, at: now() }
      // Older spell attempts lack a frozen word flag. Mark new feedback on
      // the play itself so a clock rollback cannot change an old answer.
      if (kind === 'word' && record.question.kind === 'spell' &&
          record.attempt && record.attempt.wordPlayed === undefined) play.feedback = true
      record.audio.push(play)
    })
  }

  // The grader supplies correct. Keep first formal answers immutable and
  // freeze assistance at submission, independent of later feedback playback.
  function submit(id, { optionId, blockIds, correct }) {
    return update(id, record => {
      if (record.attempt || record.skippedAt !== null) return false
      if (typeof correct !== 'boolean') throw new Error('Missing grading result')
      const spelling = record.question.plans.length > 0
      if (spelling) {
        const available = new Set(record.candidates.map(block => block.id))
        if (optionId !== undefined || !Array.isArray(blockIds) || !blockIds.length ||
            blockIds.some(blockId => !available.delete(blockId))) throw new Error('Invalid block selection')
      } else if (blockIds !== undefined || !record.optionIds.includes(optionId)) {
        throw new Error('Invalid option')
      }
      const played = record.audio.some(item => item.kind === 'sentence' && item.played)
      if (['listenSpell', 'listenChoice'].includes(record.question.kind) && !played) {
        throw new Error('Sentence audio not played')
      }
      record.attempt = {
        submittedAt: now(), correct, played,
        hinted: record.hintedAt !== null, revealed: record.revealedAt !== null,
        ...(spelling ? { blockIds: [...blockIds] } : { optionId })
      }
      if (record.question.kind === 'spell') {
        record.attempt.wordPlayed = record.audio.some(item => item.kind === 'word' && item.played)
      }
    })
  }

  // A device clock can move backwards. Reserve an order before saving each
  // mapped lookup. A failed instance write leaves a harmless gap, never a
  // published request. New practices capture this counter once, on exposure.
  const lookupKey = PREFIX + 'lookupOrder'
  function lookupOrder() {
    const value = read(lookupKey)
    if (!value) return 0
    if (!Number.isSafeInteger(value.order) || value.order < 1) throw new Error('Invalid lookup order')
    return value.order
  }

  function orderQuery(record, queryId) {
    const order = lookupOrder() + 1
    if (!Number.isSafeInteger(order)) throw new Error('Invalid lookup order')
    save(lookupKey, { order })
    if (lookupOrder() !== order) throw new Error('Lookup order not saved')
    record.queryOrders = { ...record.queryOrders, [queryId]: order }
  }

  // Unmapped taps (including v1 history) have no counter. Reserve it just
  // before the first eligible practice, never on a read or a text recap.
  function prepareRevisit(id, queryId) {
    return update(id, record => {
      const query = record.queries.find(item => item.queryId === queryId)
      if (!query?.pending || query.senseId || record.queryOrders?.[queryId] !== undefined) return false
      orderQuery(record, queryId)
    }, true)
  }

  // Call for active lookups only. Keep unresolved forms and original context
  // until a later package can supply word/sense IDs. C05 owns prioritization.
  function query(id, lookup) {
    return update(id, record => {
      const { exampleId, optionId, wordId, senseId, form, sentence, gloss } = lookup
      if (!record.question.exampleIds.includes(exampleId) || !hasId(form) ||
          !hasId(sentence) || !hasId(gloss) || (wordId != null && !hasId(wordId)) || (optionId != null && !record.optionIds.includes(optionId)) ||
          (senseId != null && (!hasId(senseId) || !hasId(wordId)))) throw new Error('Invalid lookup')
      // Without a sense ID, collapse only repeated taps on the same gloss
      // and source. Two occurrences of "bank" may have different meanings.
      const duplicate = record.queries.some(item => senseId
        ? item.senseId === senseId
        : !item.senseId && item.wordId === (wordId ?? null) && item.exampleId === exampleId &&
          item.optionId === (optionId ?? null) && item.gloss === gloss &&
          item.form.trim().toLowerCase() === form.trim().toLowerCase())
      if (duplicate) return false
      const queryId = String(record.queries.length)
      if (senseId) orderQuery(record, queryId)
      record.queries.push({
        queryId, wordId: wordId ?? null, senseId: senseId ?? null,
        exampleId, optionId: optionId ?? null,
        form, sentence, gloss, at: now(), count: 1, pending: true
      })
    })
  }

  // Query IDs are local to an instance. Revisits change only the pending
  // flag, never the original lookup time or the source sentence.
  function setQueryPending(id, queryId, pending) {
    return update(id, record => {
      const item = record.queries.find(entry => entry.queryId === queryId)
      if (!item || typeof pending !== 'boolean') throw new Error('Invalid query update')
      if (item.pending === pending) return false
      item.pending = pending
    }, true)
  }

  function history() {
    const records = storage.getStorageInfoSync().keys
      .filter(name => name.startsWith(PREFIX + 'instance:'))
      .map(read)
    // A pending-status change writes an ordinary per-instance override.
    const ids = new Set(records.map(record => record.instanceId))
    const legacy = legacySnapshot()?.records || []
    return records.concat(legacy.filter(record => !ids.has(record.instanceId)))
      .sort((a, b) => a.exposedAt - b.exposedAt)
  }

  function stats() {
    const records = history()
    const attempts = records.filter(record => record.attempt)
    return {
      exposures: records.length,
      skipped: records.filter(record => record.skippedAt !== null || record.legacy?.skipped).length,
      submitted: attempts.length,
      correct: attempts.filter(record => record.attempt.correct).length
    }
  }

  // Callers supply the next unseen position. Replaying an old instance never
  // moves this cursor. Schedules are keyed by sense, independent of book choice.
  function savePosition(position) {
    if (!hasId(position.contentVersion) || !Number.isSafeInteger(position.index) || position.index < 0) {
      throw new Error('Invalid resume position')
    }
    return save(PREFIX + 'position', position)
  }

  return {
    expose, getInstance, submit, audio, query, prepareRevisit, setQueryPending, history, stats,
    hint: id => mark(id, 'hintedAt'),
    reveal: id => mark(id, 'revealedAt'),
    skip: id => mark(id, 'skippedAt'),
    savePosition, migrateLegacySample,
    getPosition: () => read(PREFIX + 'position') ?? legacySnapshot()?.position ?? null,
    saveSchedule: schedule => save(key('schedule', schedule.senseId), schedule),
    getSchedule: senseId => read(key('schedule', senseId))
  }
}

module.exports = { createLearningRecords }
