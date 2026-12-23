const test = require('node:test')
const assert = require('node:assert/strict')
const { buildProgressReport } = require('../lib/progressReport')
const { buildMastery } = require('../lib/mastery')
const { createProgressPage } = require('../features/progress/progress')
const { session, preview, day, DAY } = require('./fixtures/progress')

test('01 · selected denominators, per-book numerators and every progress group deduplicate by word', () => {
  const s = preview()
  const first = s.records.history()[0]
  s.records.query(first.instanceId, {
    exampleId: first.question.exampleIds[0], wordId: 'shallow', senseId: 'shallow',
    form: 'shallow', sentence: 'The water is shallow.', gloss: 'Not very deep.'
  })
  const before = structuredClone(s.records.history())
  const { groups, books, overlap, days } = buildProgressReport(s)
  assert.equal(overlap, 4)
  assert.deepEqual(books.map(book => [book.mastered, book.total]), [[5, 8], [4, 8]])
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([key, ids]) => [key, ids.length])), {
    total: 12, seen: 9, meaning: 8, usage: 8, soundForm: 6, pendingReview: 1, reinforcement: 1,
    mastered: 6, historical: 7, added: 6, regained: 1, dueToday: 4, 'book-cet6': 5, 'book-ielts': 4
  })
  assert.deepEqual(days.map(d => d.mastered), [2, 3, 2, 4, 5, 5, 6])
  assert.deepEqual(days.map(d => d.historical), [2, 3, 3, 5, 5, 6, 7])
  assert.deepEqual(days[4].regained, ['journey'])
  for (const book of books) {
    const single = buildProgressReport({ ...s, records: s.open(), bookIds: [book.id] })
    assert.deepEqual(single.groups.mastered, groups[book.key])
    assert.equal(single.groups.total.length, 8)
    assert.equal(single.overlap, 0)
    assert.equal(single.groups.added.includes('shallow'), book.id === 'ielts')
    assert.equal(single.days[6].mastered, book.mastered)
  }
  assert.deepEqual(s.records.history(), before)
})

test('03 · a loss keeps first mastery, multiple recoveries survive another loss and count once per week', () => {
  const s = session()
  s.master('journey', day(-8))
  for (const offset of [-6, -4, -2]) {
    s.answer('journey', 'listenSpell', 'a', day(offset, 8), false)
    s.sounds('journey', day(offset + 1))
  }
  s.answer('journey', 'listenSpell', 'b', day(0, 11), false)
  const report = buildProgressReport({ ...s, records: s.open() })
  assert.deepEqual(report.groups.added, [])
  assert.deepEqual(report.groups.regained, ['journey'])
  assert.deepEqual(report.groups.reinforcement, ['journey'])
  assert.deepEqual(report.groups.historical, ['journey'])
  assert.deepEqual(report.groups.mastered, [])
  assert.deepEqual(report.days.map(d => d.regained.length), [0, 1, 0, 1, 0, 1, 0])
  assert.deepEqual(report.days.map(d => d.mastered), [0, 1, 0, 1, 0, 1, 0])
  const row = report.words.get('journey').senses[0]
  assert.equal(row.firstMasteredAt, day(-8))
  assert.equal(row.lastAttemptAt, day(0, 11))
  assert.deepEqual(row.missing, ['soundForm'])
  assert.equal(row.dueAt, day(1, 11))
  assert.ok(row.meaning.instanceId && row.usage.instanceId)
  const history = s.records.history()
  const { masteryTransitions, ...base } = buildMastery(history, { includeMasteryTransitions: true })
  assert.deepEqual(base, buildMastery(history))
  assert.equal(masteryTransitions.length, 8)
})

test('12 · correct same-context usage leaves a gap, a new context completes it without duplicate credit', () => {
  const s = session()
  s.answer('shelter', 'definition', 'a', day(-4))
  s.answer('shelter', 'definition', 'b', day(-3))
  s.answer('shelter', 'cloze', 'b', day(-2))
  s.sounds('shelter', day(-1))
  s.master('protect', day(-1))
  const first = buildProgressReport(s)
  assert.deepEqual(first.groups.pendingReview, ['shelter'])
  assert.deepEqual(first.groups.soundForm, ['shelter'])
  assert.deepEqual(first.groups.usage, [])
  assert.deepEqual(first.groups.mastered, [])
  assert.deepEqual(first.groups.historical, [])
  const [row] = first.words.get('shelter').senses
  assert.equal(row.progress.usage.completed, 0)
  assert.equal(row.progress.soundForm.completed, 2)
  assert.ok(row.score < 80)
  const final = s.answer('shelter', 'cloze', 'c', day(0))
  s.records.submit(final.instanceId, { correct: false, optionId: 'no' })
  const saved = buildProgressReport({ ...s, records: s.open() })
  assert.deepEqual(saved.groups.mastered, ['shelter'])
  assert.deepEqual(saved.groups.added, ['shelter'])
  assert.deepEqual(saved.groups.regained, [])
  assert.equal(saved.days[6].mastered, 1)
})

test('two primary senses must be mastered concurrently, extension progress alone never counts', () => {
  const s = session()
  s.master('protect', day(-7))
  assert.deepEqual(buildProgressReport(s).groups.seen, [])
  s.content.senses.find(row => row.id === 'protect').primary = true
  s.answer('protect', 'listenSpell', 'a', day(-5), false)
  s.master('shelter', day(-4))
  const separate = buildProgressReport(s)
  assert.deepEqual(separate.groups.historical, [])
  assert.deepEqual(separate.groups.soundForm, [])
  assert.deepEqual(separate.groups.meaning, ['shelter'])
  s.sounds('protect', day(-2))
  s.answer('shelter', 'listenSpell', 'b', day(-2, 13), false)
  s.sounds('shelter', day(0))
  const together = buildProgressReport(s)
  assert.deepEqual(together.days[4].added, ['shelter'])
  assert.equal(together.days[4].mastered, 0)
  assert.deepEqual(together.days[6].regained, ['shelter'])
  assert.equal(together.words.get('shelter').senses.length, 2)
})

test('policy displays preserve actual history and multiple same-day recoveries deduplicate', () => {
  const s = session()
  s.choices('journey', day(-3))
  const exempt = {
    ...s.content, contentVersion: 'basic',
    spellingPolicies: [{ wordId: 'journey', senseId: 'journey', mode: 'exempt', reviewIds: ['test'] }]
  }
  const strict = s.content
  for (const [hour, release] of [[8, exempt], [9, strict], [10, exempt], [11, strict], [12, exempt]]) {
    s.answer('journey', 'definition', 'a', day(0, hour), null, release)
  }
  const report = buildProgressReport({ ...s, content: exempt, previousPackages: [strict] })
  for (const key of ['mastered', 'added', 'regained', 'historical']) assert.deepEqual(report.groups[key], ['journey'])
  assert.deepEqual(report.days[6].regained, ['journey'])
  assert.deepEqual(report.groups.soundForm, [])
  assert.equal(report.words.get('journey').senses[0].progress.soundForm, null)
})

test('simultaneous opposing spelling policies never create a transient historical word', () => {
  const s = session()
  s.content.senses.find(row => row.id === 'protect').primary = true
  const exempt = {
    ...s.content, contentVersion: 'easy',
    spellingPolicies: ['shelter', 'protect'].map(senseId => ({
      wordId: 'shelter', senseId, mode: 'exempt', reviewIds: ['test']
    }))
  }
  s.choices('shelter', day(-6))
  s.choices('protect', day(-5))
  s.answer('protect', 'definition', 'a', day(-3), null, exempt)
  s.answer('shelter', 'definition', 'a', day(-2), null, exempt)
  s.answer('protect', 'definition', 'a', day(-2), null)
  assert.deepEqual(buildProgressReport({ ...s, previousPackages: [exempt] }).groups.historical, [])
})

test('recorded spacing controls repeated context meaning in both the clock and report', () => {
  const s = session()
  for (const id of 'abcd') s.answer('journey', 'definition', id, day(-4) + id.charCodeAt(0), null)
  for (let i = 0; i < 8; i++) s.answer('swift', 'definition', 'a', day(-2) + i, null)
  const retry = s.answer('journey', 'definition', 'a', day(-1))
  assert.deepEqual(buildProgressReport(s).groups.meaning, ['journey'])
  s.records.saveSchedule({ senseId: 'journey', reviewClock: { gaps: [[retry.instanceId, 10]] } })
  assert.deepEqual(buildProgressReport(s).groups.meaning, [])
})

test('today includes upcoming local deadlines, excludes overdue and tomorrow, and week starts at midnight', () => {
  const s = session()
  s.master('journey', day(-6, 0) - 1)
  s.master('durable', day(-6, 0))
  s.answer('swift', 'listenSpell', 'a', day(0, 0) - DAY)
  s.answer('fragile', 'listenSpell', 'a', day(1, 0) - DAY - 1)
  s.answer('vivid', 'listenSpell', 'a', day(1, 0) - DAY)
  const { days, groups } = buildProgressReport(s)
  assert.deepEqual(days[0].added, ['durable'])
  assert.deepEqual(groups.dueToday, ['fragile', 'swift'])
  assert.equal(days[0].start, day(-6, 0))
  assert.equal(days[6].end, day(1, 0))
})

test('page reads on show, filters days, paginates, retries and keeps source history out of setData', () => {
  let current = preview()
  const page = createProgressPage(() => current)
  page.setData = updates => Object.assign(page.data, updates)
  const event = dataset => ({ currentTarget: { dataset } })
  const show = key => page.showWords(event({ key }))
  page.onShow()
  assert.equal(page.data.summary.total, 12)
  page.selectDay(event({ index: 4 }))
  show('regained')
  assert.equal(page.data.detail.rows[0].lemma, 'journey')
  assert.doesNotMatch(JSON.stringify(page.data), /instance-|exposedAt|submittedAt|queries/)
  page.closeWords()
  assert.equal(page.data.period.added, 0)
  show('total')
  assert.equal(page.data.detail.rows.length, 10)
  page.turnPage(event({ step: 1 }))
  assert.equal(page.data.detail.rows.length, 2)
  page.closeWords()
  current = null
  page.onShow()
  assert.equal(page.data.summary, null)
  assert.ok(page.data.error)
  current = { ...session(), bookIds: ['cet6'] }
  page.onShow()
  assert.equal(page.data.summary.total, 8)
  assert.equal(page.data.summary.mastered, 0)
  show('added')
  assert.deepEqual(page.data.detail.rows, [])
})

test('displays and attempts after the read clock do not leak into any metric', () => {
  const s = session()
  s.master('journey', day(1))
  s.master('durable', day(0))
  s.answer('durable', 'listenSpell', 'a', day(0, 13), false)
  const history = s.records.history()
  const delayed = history.find(row => row.attempt?.correct === false)
  delayed.attempt.submittedAt = day(0, 16)
  const report = buildProgressReport({ ...s, records: { ...s.records, history: () => history } })
  assert.deepEqual(report.groups.mastered, ['durable'])
  assert.deepEqual(report.groups.historical, ['durable'])
  assert.deepEqual(report.groups.regained, [])
  assert.equal(report.days[6].mastered, 1)
  assert.equal(delayed.attempt.submittedAt, day(0, 16))
})

test('a tied correct listening submission before a loss counts as a first mastery only', () => {
  const s = session()
  s.master('journey', day(0))
  s.answer('journey', 'listenSpell', 'b', day(0), false)
  const report = buildProgressReport(s)
  assert.deepEqual(report.groups.historical, ['journey'])
  assert.deepEqual(report.groups.added, ['journey'])
  assert.deepEqual(report.groups.regained, [])
  assert.deepEqual(report.groups.mastered, [])
  assert.equal(report.days[6].mastered, 0)
})

test('the D01 sample accepts the frozen book selection without adding B04 candidate memberships', () => {
  const { sample } = require('../content/englishSample')
  const inventory = require('../docs/B04/freeze.json')
  const { records } = session()
  records.expose('sample', sample, 'r01')
  const before = structuredClone(sample)
  for (const bookIds of [['cet6', 'ielts'], ['cet6'], ['ielts']]) {
    const page = createProgressPage(() => ({ content: sample, records, inventory, bookIds }))
    page.setData = changes => Object.assign(page.data, changes)
    page.onShow()
    assert.equal(page.data.error, false)
    assert.deepEqual(page.data.summary.books.map(book => [book.id, book.total, book.mastered]), [
      ['cet6', 0, 0], ['ielts', 0, 0]
    ])
    assert.deepEqual(page.data.summary.books.filter(book => book.selected).map(book => book.id), bookIds)
    assert.deepEqual(page.report.groups.total, [])
    assert.deepEqual(page.report.groups.seen, [])
    assert.ok(page.report.days.every(row => !row.mastered && !row.historical))
  }
  assert.deepEqual(sample, before)
})

test('a single active book keeps only its members when either or both books are selected', () => {
  const inventory = require('../docs/B04/freeze.json')
  const s = session()
  s.master('journey', day(-2))
  for (const book of inventory.books) {
    const content = {
      ...s.content, books: [book], memberships: [{ bookId: book.id, wordId: 'journey' }]
    }
    for (const bookIds of [['cet6', 'ielts'], ['cet6'], ['ielts']]) {
      const report = buildProgressReport({ ...s, content, inventory, bookIds })
      const expected = bookIds.includes(book.id) ? ['journey'] : []
      for (const key of ['total', 'mastered', 'historical', 'added']) assert.deepEqual(report.groups[key], expected)
      assert.equal(report.books.length, 2)
      for (const row of report.books) {
        assert.equal(row.total, Number(row.id === book.id))
        assert.equal(row.mastered, row.total)
      }
    }
  }
})

test('supplementing book metadata rejects selection, source and membership errors', () => {
  const inventory = require('../docs/B04/freeze.json')
  const { content, records } = session()
  const [book] = inventory.books
  const member = { bookId: book.id, wordId: 'journey' }
  const active = { ...content, books: [book], memberships: [member] }
  const read = (changes = {}, options = {}) =>
    buildProgressReport({ records, inventory, content: { ...active, ...changes }, ...options })
  for (const bookIds of [[], ['other'], ['cet6', 'cet6']]) {
    assert.throws(() => read({}, { bookIds }))
  }
  for (const patch of [{ id: 'other' }, { sourceId: 'other' }, { sourceVersion: 'old' }, { sha256: 'wrong' }]) {
    assert.throws(() => read({ books: [{ ...book, ...patch }] }))
  }
  for (const books of [[book], [book, book], [book, { ...book, id: 'other' }]]) {
    assert.throws(() => read({}, { inventory: { books } }))
  }
  assert.throws(() => read({ books: [book, book] }))
  for (const memberships of [
    [{ ...member, bookId: 'ielts' }], [{ ...member, wordId: 'missing' }], [member, member],
    [{ bookId: book.id, text: 'journey' }]
  ]) assert.throws(() => read({ memberships }))
  assert.throws(() => read({ senses: content.senses.filter(row => row.wordId !== 'journey') }))
  assert.throws(() => read({}, { inventory: { books: [book, { ...inventory.books[1], sourceId: ' ' }] } }))
})
