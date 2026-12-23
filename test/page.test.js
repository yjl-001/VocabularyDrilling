const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { sample } = require('../content/englishSample')
const { createChoice } = require('../lib/choice')
const { validateContent } = require('../lib/feed')
const { LEGACY_VERSION, cards } = require('../lib/legacySample')
const { createLearningRecords } = require('../lib/learningRecords')

const progressKey = 'brush_words_progress_v1'
const eventsKey = 'brush_words_events_v1'
const positionKey = 'english_nativer_learning:position'
const chinese = /[\u3400-\u9fff]/

function setup() {
  const data = new Map()
  let definition
  global.wx = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, structuredClone(value)),
    getStorageInfoSync: () => ({ keys: Array.from(data.keys()) })
  }
  global.Page = page => { definition = page }
  delete require.cache[require.resolve('../pages/feed/feed')]
  require('../pages/feed/feed')
  const records = createLearningRecords(wx)
  function start() {
    const page = {
      ...definition, data: structuredClone(definition.data),
      setData(changes) {
        for (const [key, value] of Object.entries(changes)) {
          const match = key.match(/^cards\[(\d+)\]$/)
          if (match) this.data.cards[Number(match[1])] = value
          else this.data[key] = value
        }
      }
    }
    page.onLoad()
    return page
  }
  function failWrite(matches, after = false) {
    const save = wx.setStorageSync
    wx.setStorageSync = (key, value) => {
      if (!matches(key)) return save(key, value)
      if (after) save(key, value)
      wx.setStorageSync = save
      throw new Error('No space')
    }
  }
  return { start, records, data, failWrite }
}

function swipe(page, current) {
  page.onSwiperChange({ detail: { current } })
}

function tap(page, method, dataset = {}) {
  const card = page.data.cards[page.data.current].id
  page[method]({ currentTarget: { dataset: { card, ...dataset } } })
}

test('each new question retains its scene, one target, English lookup coverage and four choices', () => {
  assert.deepEqual(validateContent(), [])
  assert.notEqual(sample.contentVersion, LEGACY_VERSION)
  assert.equal(sample.cards.length, cards.length)
  assert.equal(new Set(sample.forms.map(form => form.id)).size, sample.forms.length)
  assert.doesNotMatch(JSON.stringify(sample), chinese)
  for (const file of ['feed.wxml', 'feed.js', 'feed.json', 'session.js']) {
    assert.doesNotMatch(fs.readFileSync(path.resolve(__dirname, '../pages/feed', file), 'utf8'), chinese)
  }
  for (const [i, card] of sample.cards.entries()) {
    const prior = cards[i]
    assert.equal(card.senseId, prior.senseId)
    assert.equal(card.contextId, prior.contextId)
    assert.deepEqual(card.exampleIds, [prior.exampleId])
    const choice = createChoice(sample, card.id)
    const example = sample.examples.find(item => item.id === prior.exampleId)
    assert.equal(example.text.toLowerCase().match(/[a-z]+/g).filter(t => t === prior.word).length, 1)
    assert.ok(sample.sources.some(item => item.id === example.sourceId))
    for (const [index, token] of choice.prompt.examples[0].tokens.entries()) {
      const entry = choice.lookupToken(example.id, index)
      if (token.target || !/[a-z]/i.test(token.text)) assert.equal(entry, null)
      else assert.ok(entry?.gloss, card.id + ' ' + token.text)
    }
    assert.equal(new Set(card.question.options.map(o => o.label)).size, 4)
    assert.ok(card.question.options.every(o => o.gloss))
    const result = choice.submit(card.question.correctOptionId)
    assert.ok(result.correct && result.feedback.explanation)
    if (card.kind === 'cloze') {
      assert.equal(result.feedback.correctOption.label, prior.word)
      assert.ok(choice.prompt.hint)
    } else assert.ok(choice.prompt.options.every(o => choice.lookupOption(o.id)))
  }
})

test('English prompts, lookups and explicit answers stay separate, including masked cloze choices', () => {
  const { start, records } = setup()
  const page = start()
  assert.equal(page.data.cards.length, 24)
  assert.doesNotMatch(JSON.stringify(page.data), /answerIndex|correctOption|explanation|gloss|[\u3400-\u9fff]/)
  const first = page.data.cards[0]
  for (const token of [first.tokens.findIndex(item => item.target), 1, 999]) {
    tap(page, 'onLookup', { token, word: 'durable', gloss: 'Do not trust dataset text.' })
    assert.equal(page.data.tip, null)
  }
  for (let i = 0; i < 2; i++) {
    tap(page, 'onLookup', { token: 0 })
    assert.equal(page.data.tip.word, 'The')
    tap(page, 'onAnswer', { option: 'A' })
    assert.equal(page.data.cards[0].answered, false)
    page.closeTip()
  }
  assert.equal(records.getInstance(first.id).queries.length, 1)
  tap(page, 'onLookup', { option: 'B' })
  assert.equal(page.data.tip.word, 'Able to last for years')
  page.closeTip()
  tap(page, 'onAnswer', { option: 'missing' })
  assert.equal(records.stats().submitted, 0)
  tap(page, 'onAnswer', { option: 'A' })
  tap(page, 'onAnswer', { option: 'B' })
  assert.equal(records.getInstance(first.id).attempt.optionId, 'A')
  assert.deepEqual(page.data.cards[0].options.map(item => item.state), ['wrong', 'correct', 'dim', 'dim'])
  assert.match(page.data.cards[0].feedback.contrast, /damaged/)
  swipe(page, 1)
  tap(page, 'onLookup', { option: 'D' })
  assert.equal(page.data.tip.word, 'slight')
  page.closeTip()
  tap(page, 'onAnswer', { card: first.id, option: 'D' })
  assert.equal(page.data.cards[1].answered, false)
  tap(page, 'onAnswer', { option: 'D' })
  assert.equal(page.data.cards[1].correct, true)
  swipe(page, 12)
  const cloze = page.data.cards[12]
  assert.equal(cloze.tokens.find(t => t.target).text, '____')
  assert.equal(cloze.canLookUpOptions, false)
  for (const { id } of cloze.options) {
    tap(page, 'onLookup', { option: id })
    assert.equal(page.data.tip, null)
  }
  assert.equal(records.getInstance(cloze.id).queries.length, 0)
  tap(page, 'onAnswer', { option: 'C' })
  assert.equal(page.data.cards[12].tokens.find(t => t.target).text, 'durable')
  tap(page, 'onLookup', { option: 'C' })
  assert.equal(page.data.tip.word, 'durable')
  assert.equal(records.stats().submitted, 3)
})

test('review, skipping and showing the answer never submit again or move the cursor backward', () => {
  const { start, records } = setup()
  const page = start()
  tap(page, 'onAnswer', { option: 'B' })
  for (const index of [1, 2, 1, 2, 1]) swipe(page, index)
  tap(page, 'onAnswer', { option: 'D' })
  assert.equal(page.data.cards[1].skipped, true)
  tap(page, 'showAnswer')
  assert.equal(page.data.cards[1].feedback.word, 'subtle')
  tap(page, 'onLookup', { token: 0 })
  assert.equal(page.data.tip.word, 'A')
  page.closeTip()
  tap(page, 'onLookup', { option: 'D' })
  assert.equal(page.data.tip.word, 'slight')
  page.closeTip()
  assert.equal(records.getInstance(page.data.cards[1].id).queries.length, 0)
  assert.equal(records.getInstance(page.data.cards[1].id).attempt, null)
  swipe(page, 0)
  assert.deepEqual(records.stats(), { exposures: 3, skipped: 1, submitted: 1, correct: 1 })
  const resumed = start()
  assert.equal(resumed.data.current, 3)
  assert.equal(resumed.data.cards[0].correct, true)
  assert.equal(resumed.data.cards[1].revealed, true)
  assert.equal(records.stats().submitted, 1)
})

test('migration commits before switching cards and never renders legacy answers or glosses', () => {
  const { start, records, data, failWrite } = setup()
  const progress = { version: LEGACY_VERSION, current: 5, answers: { 'durable-1': 1 } }
  const events = [{ type: 'gloss_tap', cardId: 'durable-1', time: 12, contentVersion: LEGACY_VERSION,
    word: 'the', location: 'sentence' }]
  data.set(progressKey, structuredClone(progress))
  data.set(eventsKey, structuredClone(events))
  failWrite(key => key.endsWith(':commit'))
  const page = start()
  assert.match(page.data.error, /open your progress/)
  assert.equal(page.data.cards.length, 0)
  assert.equal(records.getPosition(), null)
  assert.deepEqual(records.history(), [])
  page.retry()
  assert.equal(page.data.error, '')
  assert.equal(page.data.current, 5)
  assert.equal(page.data.cards[0].answered, false)
  assert.doesNotMatch(JSON.stringify(page.data), chinese)
  const legacy = records.history().find(record => record.legacy)
  assert.equal(legacy.attempt.selected, 1)
  assert.equal(legacy.question.dimension, 'practice')
  assert.match(legacy.queries[0].gloss, chinese)
  assert.equal(start().data.current, 6)
  assert.equal(records.history().filter(r => r.legacy).length, 1)
  assert.deepEqual(data.get(progressKey), progress)
  assert.deepEqual(data.get(eventsKey), events)
})

test('unreadable or unfamiliar positions are not replaced with a new round', () => {
  const { start, data } = setup()
  for (const value of [{ storageVersion: 2 }, { storageVersion: 1, data: { contentVersion: 'other', index: 7 } }]) {
    data.set(positionKey, structuredClone(value))
    const page = start()
    page.retry()
    assert.ok(page.data.error)
    assert.deepEqual(Array.from(data), [[positionKey, value]])
  }
})

test('retry uses the original choice even if the device wrote it before reporting failure', () => {
  for (const after of [false, true]) {
    const { start, records, failWrite } = setup()
    const page = start()
    const id = page.data.cards[0].id
    failWrite(key => key.endsWith(id), after)
    tap(page, 'onAnswer', { option: 'A' })
    assert.match(page.data.error, /save your progress/)
    tap(page, 'onAnswer', { option: 'B' })
    swipe(page, 1)
    assert.equal(page.data.current, 0)
    page.retry()
    assert.equal(page.data.error, '')
    assert.equal(page.data.cards[0].correct, false)
    assert.equal(records.getInstance(id).attempt.optionId, 'A')
    assert.equal(records.stats().submitted, 1)
  }
})

test('cursor failure, last-card resume and new rounds preserve prior attempts without duplicate exposure', () => {
  const { start, records, failWrite } = setup()
  const page = start()
  tap(page, 'onAnswer', { option: 'B' })
  failWrite(key => key === positionKey)
  swipe(page, 23)
  assert.ok(page.data.error)
  page.retry()
  assert.equal(page.data.current, 23)
  assert.equal(records.stats().exposures, 2)
  const last = start()
  tap(last, 'onAnswer', { option: 'B' })
  failWrite(key => key === positionKey)
  last.restartSample()
  assert.ok(last.data.error)
  last.retry()
  assert.equal(last.data.current, 0)
  assert.equal(last.data.cards[0].answered, false)
  assert.notEqual(last.data.cards[0].id, page.data.cards[0].id)
  assert.deepEqual(records.stats(), { exposures: 3, submitted: 2, correct: 2, skipped: 0 })
  assert.equal(records.getPosition().round, 2)
})

test('a cursor error after writing keeps the first visible card stable on retry', () => {
  const { start, records, failWrite } = setup()
  failWrite(key => key === positionKey, true)
  const page = start()
  assert.ok(page.data.error)
  page.retry()
  assert.equal(page.data.error, '')
  assert.equal(page.data.current, 0)
  assert.equal(records.stats().exposures, 1)
  assert.equal(records.getPosition().index, 1)
})

test('a registered form and its spelling in the gloss are blocked by the page before answering', () => {
  const { start, records } = setup()
  const card = sample.cards[7]
  const [first, second] = card.question.options
  const originals = [first.label, second.gloss]
  try {
    first.label = 'SUSTAINED'
    second.gloss = 'A clue about sustaining something.'
    const page = start()
    swipe(page, 7)
    for (const option of [first.id, second.id]) {
      tap(page, 'onLookup', { option })
      assert.equal(page.data.tip, null)
    }
    assert.equal(records.getInstance(page.data.cards[7].id).queries.length, 0)
  } finally {
    first.label = originals[0]
    second.gloss = originals[1]
  }
})

test('first English exposure behind a migrated cursor saves one lookup, later review saves none', () => {
  const { start, data, records } = setup()
  data.set(progressKey, { version: LEGACY_VERSION, current: 5, answers: { 'durable-1': 1 } })
  const page = start()
  assert.equal(page.data.current, 5)
  const id = page.data.cards[4].id
  assert.equal(records.getInstance(id), null)
  swipe(page, 4)
  const token = page.data.cards[4].tokens.find(t => t.text === 'warm').id
  for (let i = 0; i < 2; i++) {
    tap(page, 'onLookup', { token })
    assert.equal(page.data.tip.word, 'warm')
    page.closeTip()
  }
  tap(page, 'onAnswer', { option: 'D' })
  const resumed = start()
  assert.equal(resumed.data.current, 6)
  swipe(resumed, 4)
  tap(resumed, 'onLookup', { option: 'A' })
  assert.ok(resumed.data.tip)
  assert.deepEqual(records.getInstance(id).queries.map(q => [q.form, q.pending]), [['warm', true]])
  assert.equal(records.getPosition().index, 7)
})

test('retrying an interrupted first visit to an unseen earlier card keeps its active lookup', () => {
  const { start, records, failWrite } = setup()
  const page = start()
  swipe(page, 3)
  const id = page.data.cards[1].id
  failWrite(key => key.endsWith(id), true)
  swipe(page, 1)
  assert.ok(page.data.error)
  page.retry()
  tap(page, 'onLookup', { option: 'D' })
  assert.equal(page.data.tip.word, 'slight')
  assert.equal(records.getInstance(id).queries.length, 1)
  assert.equal(records.getPosition().index, 4)
})

test('an absent or null index in an existing position pauses the feed without overwriting it', () => {
  for (const index of [null, undefined]) {
    const { start, data, records } = setup()
    const value = { storageVersion: 1, data: { contentVersion: sample.contentVersion, round: 1, index } }
    data.set(positionKey, structuredClone(value))
    const page = start()
    page.retry()
    assert.match(page.data.error, /open your progress/)
    assert.deepEqual(data.get(positionKey), value)
    assert.equal(records.stats().exposures, 0)
    data.get(positionKey).data.index = 3
    page.retry()
    assert.equal(page.data.current, 3)
    assert.equal(page.data.error, '')
  }
})

test('skip on the last card allows showing its solution before starting a new round', () => {
  const { start, records, failWrite } = setup()
  const page = start()
  swipe(page, 23)
  const id = page.data.cards[23].id
  page.restartSample()
  assert.equal(page.data.current, 23)
  tap(page, 'skipLast', { card: page.data.cards[0].id })
  assert.equal(page.data.cards[23].skipped, false)
  failWrite(key => key.endsWith(id), true)
  tap(page, 'skipLast')
  assert.ok(page.data.error)
  page.retry()
  assert.equal(page.data.cards[23].skipped, true)
  assert.equal(page.data.cards[23].feedback, null)
  const resumed = start()
  tap(resumed, 'showAnswer')
  tap(resumed, 'onAnswer', { option: 'B' })
  const last = resumed.data.cards[23]
  assert.equal(last.id, id)
  assert.ok(last.feedback.explanation)
  assert.equal(last.answered, false)
  assert.equal(last.correct, null)
  assert.ok(records.getInstance(id).revealedAt)
  resumed.restartSample()
  assert.equal(resumed.data.current, 0)
  assert.equal(records.getPosition().round, 2)
  assert.equal(records.getInstance(id).attempt, null)
  assert.equal(records.stats().submitted, 0)
})
