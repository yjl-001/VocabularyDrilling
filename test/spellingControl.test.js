const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { deck, memory } = require('./fixtures/spellingHost/deck')
const { createLearningRecords } = require('../lib/learningRecords')
const { createSpelling } = require('../lib/spelling')

let definition
global.Component = options => { definition = options }
require('../components/spelling-control/spelling-control')
delete global.Component

function setup(name = 'fruit', listening = false) {
  const storage = memory()
  const records = createLearningRecords(storage)
  const events = []
  const control = {
    data: structuredClone(definition.data),
    ...definition.methods,
    setData(state) { Object.assign(this.data, state) },
    triggerEvent(type, result) { events.push({ type, result }) }
  }
  const open = (id, source = deck(name, listening)) =>
    createSpelling(source, name, { records, instanceId: id, random: () => 0 })
  const session = open('first')
  control.open(session)
  const event = (action, id) => ({ currentTarget: { dataset: { action, id, sequence: control.data.sequence } } })
  const join = (...labels) => {
    for (const label of labels) {
      const tile = control.data.candidates.find(item => !item.used && item.label === label)
      assert.ok(tile, label)
      control.edit(event('select', tile.id))
    }
  }
  const submit = () => control.submit(event())
  return { control, storage, records, session, open, events, event, join, submit }
}

test('D03 renders the real component and host with C02 and in-memory records', () => {
  execFileSync(process.execPath, [path.resolve(__dirname, '../docs/D03/devtools.mjs')], {
    env: { ...process.env, WEAPP_VITE_AUTOMATOR_RUNTIME_PROVIDER: 'headless' }
  })
})

test('there is no keyboard or blur action, and only a tap on the check button submits', () => {
  const wxml = fs.readFileSync(path.resolve(__dirname, '../components/spelling-control/spelling-control.wxml'), 'utf8')
  assert.doesNotMatch(wxml, /<(?:input|textarea|editor|form)\b|(?:bind|catch):?blur/)
  assert.deepEqual(wxml.match(/\w+="submit"/g), ['class="submit"', 'catchtap="submit"'])
})

test('editing exposes only the chosen text and the original safe pool, with independent duplicates', () => {
  const { control, records, session, event, join, submit, events } = setup()
  submit()
  const { data } = control
  assert.deepEqual(data.candidates.map(item => item.label), session.candidates.map(item => item.text))
  assert.doesNotMatch(JSON.stringify(data), /banana|expected|correct|peel|fruit|distractor/i)
  join('na')
  const first = data.selected[0].id
  control.edit(event('select', first))
  assert.equal(data.draft, 'na')
  assert.equal(data.candidates.filter(item => item.used).length, 1)
  join('ba', 'na')
  control.edit(event('remove', first))
  assert.equal(data.draft, 'bana')
  assert.equal(data.candidates.find(item => item.id === first).used, false)
  join('nu')
  assert.equal(data.comparison, null)
  control.edit(event('undo'))
  join('na')
  assert.equal(data.draft, 'banana')
  assert.equal(records.getInstance('first').attempt, null)
  assert.deepEqual(events, [])
  submit()
  submit()
  control.edit(event('undo'))
  assert.deepEqual(events, [{ type: 'graded', result: session.result }])
  assert.equal(data.comparison.correct, true)
  assert.equal(data.comparison.selected.text, 'banana')
  assert.equal(data.closed, true)
  assert.deepEqual(data.candidates, [])
})

test('a swipe, cancelled touch or stale event never checks an answer', () => {
  const { control, open, session, events, event, join, submit } = setup('send')
  join('sh', 'ip')
  const touch = { clientX: 50, clientY: 120 }
  control.start({ touches: [touch] })
  control.move({ changedTouches: [{ clientX: 50, clientY: 40 }] })
  submit()
  control.start({ touches: [touch] })
  control.cancel()
  submit()
  assert.equal(session.closed, false)
  const stale = event('undo')
  session.skip()
  control.open(session)
  assert.equal(control.data.closed, true)
  assert.equal(control.data.draft, '')
  assert.equal(control.data.comparison, null)
  const next = open('second')
  control.open(next)
  join('sh', 'ip')
  control.start({ touches: [touch] })
  control.edit(stale)
  control.submit(stale)
  assert.equal(next.result, null)
  assert.deepEqual(events, [])
  assert.equal(control.data.draft, 'ship')
  submit()
  assert.equal(next.result.correct, true)
})

test('the recorded UK or US spelling and split are shown on replay without another grade', () => {
  for (const ending of ['or', 'our']) {
    const { control, open, events, join, submit } = setup('shade')
    join('col', ending)
    submit()
    const first = structuredClone(control.data.comparison)
    assert.equal(first.correct, true)
    assert.deepEqual(first.expected.blocks.map(item => item.label), ['col', ending])
    control.open(open('first'))
    submit()
    assert.deepEqual(control.data.comparison, first)
    assert.equal(events.length, 1)
  }
})

test('failed audio and failed writes leave a listening answer editable and retriable', () => {
  const { control, records, events, join, submit, storage } = setup('shade', true)
  join('col', 'our')
  const audio = { kind: 'sentence', exampleId: 'shade' }
  records.audio('first', { ...audio, playbackId: 'failed', played: false })
  submit()
  assert.match(control.data.notice, /Play the full sentence/)
  assert.equal(control.data.comparison, null)
  records.audio('first', { ...audio, playbackId: 'played', played: true })
  const write = storage.setStorageSync
  storage.setStorageSync = () => { throw new Error('storage full') }
  submit()
  assert.match(control.data.notice, /try again/)
  assert.equal(control.data.draft, 'colour')
  assert.equal(control.data.closed, false)
  assert.equal(records.getInstance('first').attempt, null)
  assert.deepEqual(events, [])
  storage.setStorageSync = write
  submit()
  assert.equal(control.data.notice, '')
  assert.equal(events[0].result.kind, 'listenSpell')
  assert.equal(records.getInstance('first').attempt.played, true)
})

test('exact spaces remain distinguishable and an omitted block only marks the matching gap', () => {
  const { control, open, join, submit } = setup('send')
  const content = deck('send')
  content.forms[0].text = 'post office'
  content.plans[0].blocks = ['post ', 'of', 'fice']
  content.plans[0].distractors = ['post', 'g']
  content.examples[0].text = 'Visit the post office.'
  content.examples[0].target = { formId: 'send', start: 10, end: 21 }
  control.open(open('phrase', content))
  join('post␣', 'fice')
  assert.equal(control.data.draft, 'post fice')
  submit()
  const { selected, expected, correct } = control.data.comparison
  assert.equal(correct, false)
  assert.deepEqual(selected.blocks.map(item => item.changed), [false, false])
  assert.deepEqual(expected.blocks.map(item => item.changed), [false, true, false])
  assert.equal(expected.blocks[0].label, 'post␣')
})
