const test = require('node:test')
const assert = require('node:assert/strict')
const { createContentUpgrades, resolveForm } = require('../lib/contentUpgrade')
const { createLearningRecords } = require('../lib/learningRecords')
const { questionRef } = require('../lib/contentIdentity')
const { buildLookupPool, recordLookup } = require('../lib/activeLookups')
const { buildMastery } = require('../lib/mastery')
const { createChoice } = require('../lib/choice')
const { LEGACY_VERSION, cards: legacy } = require('../lib/legacySample')
const { content } = require('./fixtures/identity')

// Synthetic approval flags exercise the release boundary only. These fixtures
// are not reviewed content and are never used in the runtime sample.
function first() {
  const pack = structuredClone(content)
  for (const card of pack.cards) {
    card.reviewStatus = 'approved'
    card.reviewId = 'mock-' + card.id
  }
  pack.cards[0].question.options[1] = {
    id: 'o2', label: 'durable', gloss: 'Able to last a long time.', senseId: 's1'
  }
  return pack
}

function second() {
  const pack = first()
  pack.contentVersion = 'fixture-v2'
  pack.cards.pop()
  pack.withdrawnCardIds = ['q2']
  pack.cards[0].questionVersion++
  pack.cards[0].question.options[1] = { id: 'o2', label: 'week', gloss: 'Seven days.' }
  pack.forms[3].id = 'f4-new'
  pack.formMappings = [{ fromFormId: 'f4', text: 'colored', toFormId: 'f4-new' }]
  pack.words.push({ id: 'w14', lemma: 'boot' })
  pack.forms.push({ id: 'f5', wordId: 'w14', text: 'boots', locale: 'en' })
  pack.memberships.push({ wordId: 'w14', bookId: 'cet6' })
  pack.senses.push({ id: 's15', wordId: 'w14', primary: true, definition: 'A tall shoe.' })
  pack.contexts.push({ id: 'c26', senseId: 's15', scene: 'Getting ready for rain' })
  pack.examples.push({
    id: 'e26', contextId: 'c26', text: 'The boots are wet.', sourceId: 'draft',
    target: { formId: 'f5', start: 4, end: 9 },
    lookups: [
      { start: 0, end: 3, gloss: 'A specific pair.' },
      { start: 10, end: 13, gloss: 'A form of be.' },
      { start: 14, end: 17, gloss: 'Covered in water.' }
    ]
  })
  const card = structuredClone(pack.cards[0])
  Object.assign(card, {
    id: 'q3', senseId: 's15', contextId: 'c26', exampleIds: ['e26'], questionVersion: 1, reviewId: 'mock-q3'
  })
  card.question.options[0] = { id: 'o1', label: 'boots', senseId: 's15', gloss: 'Tall shoes.' }
  pack.cards.unshift(card)
  return pack
}

function setup() {
  let now = 1000
  const data = new Map()
  const storage = {
    getStorageInfoSync: () => ({ keys: [...data.keys()] }),
    getStorageSync: key => data.get(key) ?? '',
    setStorageSync: (key, value) => data.set(key, value)
  }
  const open = () => createContentUpgrades(storage)
  const records = () => createLearningRecords(storage, () => now++)
  return { data, storage, open, records }
}

function progress({ open, records }) {
  const deck = open().install(first())
  const store = records()
  store.expose('choice', deck, 'q1')
  recordLookup(store, deck, 'choice', {
    entry: createChoice(deck, 'q1').lookupOption('o2'), trigger: 'tap', view: 'current',
    exampleId: 'e3', optionId: 'o2'
  })
  store.submit('choice', { optionId: 'o1', correct: true })
  store.expose('spelling', deck, 'q2', ['or', 'ar', 'col', 'our'].map(text => ({ id: text, text })))
  store.audio('spelling', { playbackId: 'play', kind: 'sentence', exampleId: 'e3', played: true })
  store.submit('spelling', { blockIds: ['col', 'our'], correct: true })
  store.savePosition({ contentVersion: deck.contentVersion, index: 1, cardId: 'q2' })
  store.saveSchedule({ senseId: 's1', dueAt: 2000 })
}

function state({ open, records }) {
  const store = records()
  const pool = buildLookupPool(store, open().current())
  return {
    history: store.history(), stats: store.stats(), position: store.getPosition(),
    schedule: store.getSchedule('s1'), pending: pool.senses.filter(row => row.fromQuery),
    mastery: buildMastery(store.history(), { packages: [open().readVersion('fixture-v1')] })
  }
}

test('all 24 A04 answers migrate before activation and remain traceable alongside new cards', () => {
  const { data, open, records } = setup()
  const old = {
    version: LEGACY_VERSION, current: 23,
    answers: Object.fromEntries(legacy.map(card => [card.cardId, card.answerIndex]))
  }
  data.set('brush_words_progress_v1', old)
  data.set('brush_words_events_v1', [{
    contentVersion: LEGACY_VERSION, type: 'gloss_tap', cardId: 'durable-1',
    time: 10, location: 'sentence', word: 'boots'
  }])
  assert.equal(open().current(), null)
  open().install(first())
  open().install(second())
  const store = records()
  assert.deepEqual(store.stats(), { exposures: 24, submitted: 24, correct: 24, skipped: 0 })
  assert.equal(store.getPosition().index, 23)
  assert.deepEqual(buildMastery(store.history()).masteredSenseIds, [])
  const active = open().current()
  for (const record of store.history()) {
    const { card, examples } = open().resolveQuestion(record.question)
    assert.equal(card.questionVersion, null)
    assert.equal(card.dimension, 'practice')
    assert.deepEqual(card.question.options.map(option => option.label), record.question.options)
    assert.equal(card.question.correctOptionId, record.attempt.optionId)
    assert.equal(examples[0].text, record.question.sentence)
  }
  const query = store.history().find(row => row.queries.length).queries[0]
  assert.equal(resolveForm(active, query).wordId, 'w14')
  assert.equal(query.senseId, null)
  assert.equal(query.pending, true)
  assert.equal(store.expose('new', active, 'q3').question.wordId, 'w14')
  assert.deepEqual(data.get('brush_words_progress_v1'), old)
  assert.equal(store.migrateLegacySample(), 'already-migrated')
})

test('a failed A04 migration blocks the first switch and retries from the original caches', () => {
  const { data, storage, open, records } = setup()
  const key = 'brush_words_progress_v1'
  data.set(key, { version: LEGACY_VERSION, current: 0, answers: { 'durable-1': 0 } })
  const write = storage.setStorageSync
  storage.setStorageSync = (name, value) => {
    if (name.endsWith(':commit')) throw new Error('interrupted migration')
    write(name, value)
  }
  assert.throws(() => open().install(first()), /interrupted migration/)
  assert.equal(open().current(), null)
  assert.equal(data.get(key).answers['durable-1'], 0)
  storage.setStorageSync = write
  open().install(first())
  assert.equal(records().stats().submitted, 1)
})

test('revision, withdrawal, approval and form mappings change the queue without editing A02/C05', () => {
  const app = setup()
  progress(app)
  const before = state(app)
  assert.equal(before.pending[0].senseId, 's1')
  const next = second()
  for (const [id, reviewStatus, reviewId] of [
    ['draft', 'draft', 'mock'], ['missing', undefined, undefined], ['unverified', 'approved', ' ']
  ]) next.cards.push({ ...next.cards[0], id, reviewStatus, reviewId })
  app.open().install(next)
  next.cards[0].id = 'mutated'
  const manager = app.open()
  const deck = manager.current()
  assert.deepEqual(deck.cards.map(card => card.id), ['q3', 'q1'])
  assert.equal(questionRef(deck, 'q1').questionVersion, 3)
  assert.throws(() => questionRef(deck, 'q2'), /Unknown/)
  assert.equal(resolveForm(deck, { formId: 'f4' }).id, 'f4-new')
  assert.equal(resolveForm(deck, { form: ' COLORED ', wordId: 'w2' }).id, 'f4-new')
  assert.equal(resolveForm(deck, { formId: 'f4', wordId: 'w1' }), null)
  assert.equal(resolveForm(deck, { formId: 'f4', form: 'colour' }), null)
  const old = app.records().getInstance('choice').question
  const spelling = app.records().getInstance('spelling').question
  assert.equal(manager.resolveQuestion(old).card.question.options[1].label, 'durable')
  assert.equal(manager.resolveQuestion(questionRef(deck, 'q1')).card.question.options[1].label, 'week')
  assert.deepEqual(manager.resolveQuestion(spelling).plans, first().plans)
  assert.throws(() => manager.resolveQuestion({ ...old, questionVersion: 3 }), /Mismatched/)
  assert.throws(() => manager.resolveQuestion({ ...old, contentVersion: 'absent' }), /unavailable/)
  assert.deepEqual(state(app), before)
  assert.deepEqual(manager.rollback('fixture-v1'), first())
  assert.deepEqual(state(app), before)
  assert.deepEqual(manager.current(), first())
  assert.equal(manager.resolveQuestion(questionRef(deck, 'q3')).card.id, 'q3')
  assert.throws(() => manager.rollback('absent'), /unavailable/)
  assert.equal(manager.rollback(LEGACY_VERSION), null)
  assert.equal(app.open().current(), null)
  assert.deepEqual(manager.install(second()), second())
  assert.deepEqual(state(app), before)
})

test('a malformed candidate, reused ID or stale revision cannot displace a usable package', () => {
  const app = setup()
  progress(app)
  const before = state(app)
  for (const change of [
    p => { p.contentVersion = LEGACY_VERSION },
    p => { p.contentVersion = 'fixture-v1' },
    p => { p.cards.length = 0 },
    p => { p.cards[1].questionVersion-- },
    p => { p.cards[0].question.options.pop() },
    p => { p.cards[0].question.correctOptionId = 'missing' },
    p => { p.cards[0].id = 'durable-1' },
    p => { p.cards[0].exampleIds = ['missing'] },
    p => { p.cards[1].kind = 'definition' },
    p => { p.words[2].id = 'w1' },
    p => { p.words[0].lemma = 'different' },
    p => { p.senses[2].wordId = 'w1' },
    p => { p.contexts[0].senseId = 's2' },
    p => { p.examples[0].contextId = 'c2' },
    p => { p.plans[0].distractors = ['er'] },
    p => { p.formMappings[0].toFormId = 'f1' },
    p => { p.formMappings[0].text = 'colour' },
    p => { p.formMappings.push(p.formMappings[0]) },
    p => { p.withdrawnCardIds = ['q1'] },
    p => { delete p.withdrawnCardIds }
  ]) {
    const candidate = second()
    change(candidate)
    assert.throws(() => app.open().install(candidate), Error, String(change))
    assert.deepEqual(app.open().current(), first())
  }
  assert.deepEqual(state(app), before)
})

test('retired IDs and plan revisions stay protected across an intervening rollback', () => {
  const { open } = setup()
  open().install(first())
  const next = second()
  next.plans[0].distractors = ['er']
  next.plans[0].planVersion++
  open().install(next)
  open().rollback('fixture-v1')
  const third = structuredClone(next)
  third.contentVersion = 'fixture-v3'
  third.withdrawnCardIds = []
  third.cards.push(first().cards[1])
  third.cards[2].questionVersion++
  third.cards[2].question.acceptedAnswers[0].planVersion++
  assert.throws(() => open().install(third), /Reassigned identity: q2/)
  third.cards.pop()
  third.withdrawnCardIds = ['q2']
  third.plans[0].planVersion--
  assert.throws(() => open().install(third), /Stale planVersion/)
})

test('staged packages and torn commits stay invisible on restart, then retry exactly once', () => {
  for (const failure of [1, 2]) {
    for (const torn of [false, true]) {
      const app = setup()
      progress(app)
      const before = state(app)
      let writes = 0
      const write = app.storage.setStorageSync
      app.storage.setStorageSync = (name, value) => {
        if (++writes !== failure) return write(name, value)
        if (!torn) throw new Error('interrupted')
        write(name, value.slice(0, -1))
      }
      assert.throws(() => app.open().install(second()), /interrupted|verification/)
      assert.deepEqual(app.open().current(), first())
      assert.throws(() => app.open().readVersion('fixture-v2'), /unavailable/)
      assert.deepEqual(state(app), before)
      app.storage.setStorageSync = write
      app.open().install(second())
      const committed = structuredClone(app.data)
      app.open().install(second())
      assert.deepEqual(app.data, committed)
      assert.deepEqual(app.open().current(), second())
      assert.deepEqual(state(app), before)
    }
  }
})

test('damaged active text falls back, never substitutes another revision, and repairs from the same release', () => {
  const app = setup()
  progress(app)
  const before = state(app)
  const deck = app.open().install(second())
  const key = [...app.data.keys()].find(key => key.endsWith(':package:fixture-v2'))
  app.data.set(key, app.data.get(key).replace('week', 'year'))
  assert.deepEqual(app.open().current(), first())
  assert.deepEqual(state(app), before)
  assert.throws(() => app.open().resolveQuestion(questionRef(deck, 'q1')), /unavailable/)
  const changed = second()
  changed.cards[0].questionVersion++
  assert.throws(() => app.open().install(changed), /Conflicting/)
  app.open().install(second())
  assert.deepEqual(app.open().current(), second())
  assert.deepEqual(state(app), before)
})

test('unchanged revisions cannot change the presented example or spelling blocks', () => {
  const { open, records } = setup()
  open().install(first())
  const prior = records().expose('spelling', first(), 'q2', [{ id: 'one', text: 'or' }])
  const other = first()
  other.contentVersion = 'fixture-v2'
  other.examples[2].text = 'Blue is a color!'
  assert.throws(() => open().install(other), /Stale questionVersion/)
  other.cards[0].questionVersion++
  other.cards[1].questionVersion++
  other.plans[0].blocks = ['co', 'lor']
  assert.throws(() => open().install(other), /Stale planVersion/)
  other.plans[0].planVersion++
  assert.throws(() => open().install(other), /Mismatched plan/)
  other.cards[1].question.acceptedAnswers[0].planVersion++
  open().install(other)
  const original = open().resolveQuestion(prior.question)
  assert.equal(original.examples[0].text, 'Blue is a color.')
  assert.deepEqual(original.plans[0].blocks, ['col', 'or'])
})

test('ambiguous spellings require a known owner, and mappings survive a second revision', () => {
  const { open } = setup()
  open().install(first())
  open().install(second())
  const third = second()
  third.contentVersion = 'fixture-v3'
  third.forms.push({ id: 'other', wordId: 'w14', text: 'colored', locale: 'en' })
  third.formMappings = []
  assert.throws(() => open().install(third), /Reassigned identity/)
  third.formMappings = second().formMappings
  open().install(third)
  assert.equal(resolveForm(open().current(), { form: 'colored' }), null)
  assert.equal(resolveForm(open().current(), { form: 'colored', wordId: 'w2' }).id, 'f4-new')
})

test('a completed commit can be retried even if its final acknowledgement was lost', () => {
  const app = setup()
  progress(app)
  const before = state(app)
  const write = app.storage.setStorageSync
  app.storage.setStorageSync = (key, value) => {
    write(key, value)
    if (key.includes(':commit:')) throw new Error('acknowledgement lost')
  }
  assert.throws(() => app.open().install(second()), /acknowledgement lost/)
  assert.deepEqual(app.open().current(), second())
  assert.deepEqual(app.open().install(second()), second())
  assert.deepEqual(state(app), before)
})

test('torn activation markers cannot allow a same-version rewrite of a historical question', () => {
  const app = setup()
  progress(app)
  const deck = app.open().install(second())
  const ref = app.records().expose('new', deck, 'q1').question
  damageSecondCommit(app)
  assert.deepEqual(app.open().current(), first())
  const changed = second()
  changed.cards[1].question.options[1].label = 'year'
  assert.throws(() => app.open().install(changed), /Conflicting/)
  app.open().install(second())
  assert.equal(app.open().resolveQuestion(ref).card.question.options[1].label, 'week')
})

function damageSecondCommit(app) {
  const key = [...app.data.keys()].find(name => name.endsWith(':commit:2'))
  assert.ok(key)
  app.data.set(key, 'broken')
}

test('a damaged middle commit keeps the published version available to historical attempts', () => {
  const app = setup()
  progress(app)
  const middle = app.open().install(second())
  const ref = app.records().expose('middle', middle, 'q1').question
  app.records().submit('middle', { optionId: 'o2', correct: false })
  const third = second()
  third.contentVersion = 'fixture-v3'
  third.cards[1].question.options[1].label = 'year'
  third.cards[1].questionVersion++
  app.open().install(third)
  damageSecondCommit(app)
  assert.deepEqual(app.open().current(), third)
  assert.equal(app.open().resolveQuestion(ref).card.question.options[1].label, 'week')
  assert.deepEqual(app.open().readVersion('fixture-v2'), middle)
  assert.deepEqual(app.open().current(), third)
  assert.deepEqual(app.open().install(second()), middle)
  assert.equal(app.records().getInstance('middle').attempt.optionId, 'o2')
})

test('a damaged commit cannot drop published withdrawals or lower question revisions', () => {
  const app = setup()
  progress(app)
  app.open().install(second())
  damageSecondCommit(app)
  assert.deepEqual(app.open().current(), first())
  assert.throws(() => app.open().install({ ...first(), contentVersion: 'fixture-v3' }))
  const revived = second()
  revived.contentVersion = 'fixture-v3'
  revived.withdrawnCardIds = []
  revived.cards.push(first().cards[1])
  assert.throws(() => app.open().install(revived), /Reassigned identity: q2/)
  const stale = second()
  stale.contentVersion = 'fixture-v3'
  stale.cards[1].questionVersion--
  assert.throws(() => app.open().install(stale), /Stale questionVersion: q1/)
  assert.deepEqual(app.open().current(), first())
})

test('an interrupted publication copy is repaired from a verified commit before switching', () => {
  for (const retry of [true, false]) {
    const app = setup()
    progress(app)
    const write = app.storage.setStorageSync
    app.storage.setStorageSync = (key, value) => {
      if (key.endsWith(':published:2')) return write(key, value.slice(0, -1))
      write(key, value)
    }
    assert.throws(() => app.open().install(second()), /verification/)
    assert.deepEqual(app.open().current(), second())
    app.storage.setStorageSync = write
    if (retry) app.open().install(second())
    else app.open().rollback('fixture-v1')
    damageSecondCommit(app)
    assert.deepEqual(app.open().current(), first())
    assert.deepEqual(app.open().readVersion('fixture-v2'), second())
    assert.deepEqual(app.open().rollback('fixture-v2'), second())
    assert.deepEqual(app.open().current(), second())
  }
})

test('staging without a verified commit never contributes withdrawals to release history', () => {
  const app = setup()
  progress(app)
  const write = app.storage.setStorageSync
  app.storage.setStorageSync = (key, value) => {
    if (key.endsWith(':commit:2')) return write(key, 'broken')
    write(key, value)
  }
  assert.throws(() => app.open().install(second()), /verification/)
  app.storage.setStorageSync = write
  const third = { ...first(), contentVersion: 'fixture-v3' }
  assert.deepEqual(app.open().install(third), third)
  assert.throws(() => app.open().readVersion('fixture-v2'), /unavailable/)
  assert.throws(() => app.open().rollback('fixture-v2'), /unavailable/)
  assert.deepEqual(app.open().current(), third)
})

function interruptedInstall(phase) {
  const app = setup()
  const { data, storage, open } = app
  data.set('brush_words_progress_v1', { version: LEGACY_VERSION, current: 0, answers: { 'durable-1': 1 } })
  const write = storage.setStorageSync
  storage.setStorageSync = (name, value) => {
    if (name.includes(phase)) throw new Error('interrupted')
    write(name, value)
  }
  assert.throws(() => open().install(first()), /interrupted/)
  assert.equal(open().current(), null)
  storage.setStorageSync = write
  continueLegacyStudy(data)
  return app
}

function continueLegacyStudy(data) {
  // New events can change the order of A04 records originally reconstructed
  // from progress alone.
  data.set('brush_words_progress_v1', {
    version: LEGACY_VERSION, current: 1, answers: { 'durable-1': 1, 'subtle-1': 1 }
  })
  const event = { contentVersion: LEGACY_VERSION, cardId: 'subtle-1' }
  data.set('brush_words_events_v1', [
    ...(data.get('brush_words_events_v1') || []),
    { ...event, type: 'answer_submit', time: 30, selected: 1, correct: true },
    { ...event, type: 'gloss_tap', time: 40, location: 'sentence', word: 'voice' }
  ])
}

test('an interrupted first activation imports subsequent answers, position and pending lookups exactly once', () => {
  for (const phase of [':package:', ':commit:']) {
    const { open, data, records } = interruptedInstall(phase)
    const original = records().history()[0]
    open().install(first())
    const history = records().history()
    assert.equal(records().stats().submitted, 2)
    assert.equal(records().getPosition().index, 1)
    assert.deepEqual(records().getInstance(original.instanceId), original)
    const updated = history.find(item => item.question.cardId === 'subtle-1')
    assert.equal(updated.attempt.submittedAt, 30)
    assert.equal(updated.queries[0].form, 'voice')
    assert.equal(updated.queries[0].pending, true)
    records().setQueryPending(updated.instanceId, '0', false)
    const saved = structuredClone(data)
    open().install(first())
    assert.deepEqual(data, saved)
    open().install(second())
    assert.equal(records().stats().submitted, 2)
    assert.equal(records().getInstance(updated.instanceId).queries[0].pending, false)
  }
})

test('interruption while refreshing the first migration keeps the committed history readable', () => {
  for (const stage of ['snapshot', 'commit']) {
    const { open, storage, records } = interruptedInstall(':package:')
    const original = records().history()
    const write = storage.setStorageSync
    storage.setStorageSync = (name, value) => {
      if (name.endsWith(':' + stage)) throw new Error('refresh failed')
      write(name, value)
    }
    assert.throws(() => open().install(first()), /refresh failed/)
    assert.equal(open().current(), null)
    assert.deepEqual(records().history(), original)
    storage.setStorageSync = write
    open().install(first())
    assert.equal(records().stats().submitted, 2)
  }
})

test('a stale or conflicting source cannot silently drop a previously migrated answer', () => {
  const { data, open, records } = interruptedInstall(':commit:')
  data.get('brush_words_progress_v1').answers['durable-1'] = 0
  const original = records().history()
  assert.throws(() => open().install(first()), /legacy/i)
  assert.equal(open().current(), null)
  assert.deepEqual(records().history(), original)
})

test('a renamed form retains its owner, spelling and every direct alias through a chain of renames', () => {
  const { open } = setup()
  open().install(first())
  const next = second()
  delete next.formMappings
  assert.throws(() => open().install(next), /form|identity/i)
  open().install(second())
  const third = second()
  third.contentVersion = 'fixture-v3'
  third.formMappings[0].toFormId = 'f3'
  assert.throws(() => open().install(third), /form|identity/i)
  assert.throws(() => setup().open().install(third), /form|identity/i)
  third.forms[3].id = 'f4-next'
  third.formMappings[0].toFormId = 'f4-next'
  third.formMappings.push({ fromFormId: 'f4-new', text: 'colored', toFormId: 'f4-next' })
  const current = open().install(third)
  for (const formId of ['f4', 'f4-new', undefined]) {
    assert.equal(resolveForm(current, { formId, form: 'colored', wordId: 'w2' }).id, 'f4-next')
  }
})

test('every later package carries all withdrawals even if the device never installed the original', () => {
  const { open } = setup()
  open().install(second())
  const third = second()
  third.contentVersion = 'fixture-v3'
  delete third.withdrawnCardIds
  assert.throws(() => open().install(third), /withdrawal|identity/i)
  third.withdrawnCardIds = ['q2']
  const other = setup()
  other.open().install(open().install(third))
  const fourth = { ...third, contentVersion: 'fixture-v4', withdrawnCardIds: [] }
  fourth.cards.push(first().cards[1])
  assert.throws(() => other.open().install(fourth), /identity/i)
})

test('an orphan context cannot block exhaustion after the only card in that context is withdrawn', () => {
  const { open, records } = setup()
  const pack = first()
  pack.contexts.push({ id: 'c26', senseId: 's1', scene: 'Travel' })
  pack.examples.push({ ...pack.examples[0], id: 'e26', contextId: 'c26', text: 'The durable boots lasted many trips.' })
  for (const index of [1, 2, 26]) {
    const card = structuredClone(pack.cards[0])
    const usage = index === 2
    Object.assign(card, {
      id: 'durable' + index, exampleIds: ['e' + index], contextId: 'c' + index, senseId: 's1',
      kind: usage ? 'cloze' : 'definition', dimension: usage ? 'usage' : 'meaning'
    })
    card.question.options[0] = { id: 'o1', label: usage ? 'durable' : 'Able to last.', senseId: 's1', gloss: 'Long-lasting.' }
    card.question.options[1] = content.cards[0].question.options[1]
    pack.cards.push(card)
  }
  open().install(pack)
  const next = structuredClone(pack)
  next.contentVersion = 'fixture-v2'
  next.withdrawnCardIds = [next.cards.pop().id]
  assert.throws(() => open().install(next), /context/i)
  assert.deepEqual(open().current(), pack)
  next.contexts.pop()
  next.examples.pop()
  const current = open().install(next)
  const store = records()
  store.expose('intro', current, 'durable1')
  store.skip('intro')
  store.expose('usage', current, 'durable2')
  store.submit('usage', { optionId: 'o1', correct: true })
  for (let i = 0; i < 8; i++) {
    store.expose('other' + i, current, 'q1')
    store.skip('other' + i)
  }
  store.expose('retry', current, 'durable1')
  store.submit('retry', { optionId: 'o1', correct: true })
  const packages = [open().readVersion(next.contentVersion)]
  const sense = buildMastery(store.history(), { packages }).senses.find(row => row.senseId === 's1')
  assert.equal(sense.meaning.instanceId, 'retry')
})

test('a torn refresh marker can be repaired against the exact source on restart', () => {
  const { open, storage, records } = interruptedInstall(':commit:')
  const write = storage.setStorageSync
  storage.setStorageSync = (name, value) => {
    if (name.endsWith(':commit')) value.data = null
    write(name, value)
  }
  assert.throws(() => open().install(first()), /Unreadable/)
  assert.equal(open().current(), null)
  storage.setStorageSync = write
  open().install(first())
  assert.equal(records().stats().submitted, 2)
  assert.equal(records().history().flatMap(row => row.queries)[0].pending, true)
})

test('a practice-only cloze cannot keep an unreachable context in the replay catalog', () => {
  const pack = first()
  pack.cards[0].dimension = 'practice'
  assert.throws(() => setup().open().install(pack), /dimension/i)
  const exempt = first()
  exempt.spellingPolicies = [{ senseId: 's2', wordId: 'w2', mode: 'exempt', reviewIds: ['mock'] }]
  assert.throws(() => setup().open().install(exempt), /exempt/i)
})

for (const [fallback, activation] of [
  ['rollback', 'install'], ['rollback', 'rollback'], ['package', 'install'],
  ['commit', 'install'], ['commit', 'rollback']
]) {
  test(`${activation} refreshes legacy study after ${fallback} fallback without changing newer records`, () => {
    const app = setup()
    const { data, open, records } = app
    data.set('brush_words_progress_v1', { version: LEGACY_VERSION, current: 0, answers: { 'durable-1': 1 } })
    data.set('brush_words_events_v1', [{
      contentVersion: LEGACY_VERSION, cardId: 'durable-1', type: 'gloss_tap', time: 10, location: 'sentence', word: 'boots'
    }])
    progress(app)
    const old = records().history().find(row => row.legacy)
    records().setQueryPending(old.instanceId, '0', false)
    const previous = state(app)
    if (fallback === 'rollback') open().rollback(LEGACY_VERSION)
    else data.set([...data.keys()].find(key => key.includes(':' + fallback + ':')), 'broken')
    assert.equal(open().current(), null)
    continueLegacyStudy(data)
    const restore = () => activation === 'install' ? open().install(first()) : open().rollback(first().contentVersion)
    restore()
    const after = state(app)
    const addition = after.history.find(row => row.question.cardId === 'subtle-1')
    assert.equal(addition?.attempt?.submittedAt, 30)
    assert.deepEqual(addition.queries.map(row => [row.form, row.pending]), [['voice', true]])
    assert.deepEqual(after.history.filter(row => row !== addition), previous.history)
    for (const field of ['position', 'schedule', 'pending']) assert.deepEqual(after[field], previous[field])
    const saved = structuredClone(data)
    restore()
    assert.deepEqual(data, saved)
  })
}

test('a changed legacy source with a conflicting pending override blocks reactivation and preserves both', () => {
  const { open, data, records } = setup()
  const tap = { contentVersion: LEGACY_VERSION, cardId: 'durable-1', type: 'gloss_tap', time: 10, location: 'sentence', word: 'boots' }
  data.set('brush_words_events_v1', [tap])
  open().install(first())
  const [old] = records().history()
  records().setQueryPending(old.instanceId, '0', false)
  open().rollback(LEGACY_VERSION)
  data.get('brush_words_events_v1').push({ ...tap, time: 20, word: 'winters' })
  const saved = structuredClone(data)
  assert.throws(() => open().rollback(first().contentVersion), /conflict/i)
  assert.throws(() => open().install(first()), /conflict/i)
  assert.deepEqual(data, saved)
  assert.equal(records().getInstance(old.instanceId).queries[0].pending, false)
  assert.equal(open().current(), null)
})

test('a lost refresh commit cannot hide a verified migration or its pending override', () => {
  const { open, records, data } = interruptedInstall(':package:')
  open().install(first())
  const updated = records().history().find(row => row.question.cardId === 'subtle-1')
  records().setQueryPending(updated.instanceId, '0', false)
  const saved = records().history()
  const key = [...data.keys()].find(key => key.endsWith(':refresh:1:commit'))
  assert.ok(data.delete(key))
  assert.equal(records().getPosition().index, 1)
  assert.deepEqual(records().history(), saved)
  open().install(first())
  assert.equal(data.has(key), true)
  assert.deepEqual(records().history(), saved)
})

test('an interrupted refresh receipt stops activation and retry repairs it before leaving the old page', () => {
  const { open, records, storage, data } = interruptedInstall(':package:')
  const write = storage.setStorageSync
  storage.setStorageSync = (name, value) => {
    if (name.endsWith(':refresh:1:verified')) throw new Error('interrupted receipt')
    write(name, value)
  }
  assert.throws(() => open().install(first()), /interrupted receipt/)
  assert.equal(open().current(), null)
  assert.equal(records().stats().submitted, 2)
  storage.setStorageSync = write
  open().install(first())
  const key = [...data.keys()].find(key => key.endsWith(':refresh:1:commit'))
  assert.ok(data.delete(key))
  assert.equal(records().stats().submitted, 2)
  assert.equal(records().getPosition().index, 1)
})

test('a refresh stays reachable when the original A04 commit alone is lost after activation', () => {
  const { open, records, data } = interruptedInstall(':commit:')
  open().install(first())
  const saved = records().history()
  const key = [...data.keys()].find(key => key.endsWith(LEGACY_VERSION + ':commit'))
  assert.ok(data.delete(key))
  assert.deepEqual(records().history(), saved)
  open().install(first())
  assert.deepEqual(records().history(), saved)
  assert.ok(data.has(key))
})
