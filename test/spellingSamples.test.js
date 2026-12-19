const test = require('node:test')
const assert = require('node:assert/strict')
const { validateContent } = require('../lib/feed')
const { forms, plans, samples, exceptions } = require('./fixtures/spellingSamples')

function byId(items, id) {
  const matches = items.filter(item => item.id === id)
  assert.equal(matches.length, 1, id)
  return matches[0]
}

test('each sample pins the registered forms and their spelling plan revisions', () => {
  const answers = samples.map(sample => sample.question.acceptedAnswers.map(answer => {
    const form = byId(forms, answer.formId)
    const plan = byId(plans, answer.planId)
    assert.equal(form.wordId, sample.wordId)
    assert.equal(plan.formId, form.id)
    assert.equal(plan.planVersion, answer.planVersion)
    assert.ok(Number.isSafeInteger(plan.planVersion) && plan.planVersion > 0)
    assert.ok(plan.blocks.length >= 2, plan.id)
    assert.equal(plan.blocks.join(''), form.text)
    return form.text
  }))
  assert.deepEqual(answers, [['understand'], ['go'], ['ship'], ['banana'], ['jumped'], ['color', 'colour']])
})

test('one shared pool covers each answer separately with the right repeat counts and distractors', () => {
  for (const sample of samples) {
    const required = new Map()
    const distractors = new Set()
    for (const answer of sample.question.acceptedAnswers) {
      const { blocks, distractors: extras } = byId(plans, answer.planId)
      for (const block of blocks) {
        const copies = blocks.filter(text => text === block).length
        required.set(block, Math.max(required.get(block) || 0, copies))
      }
      for (const extra of extras) distractors.add(extra)
    }
    assert.ok(distractors.size >= 1 && distractors.size <= 2, sample.id)
    for (const extra of distractors) assert.ok(!required.has(extra), sample.id)
    const correct = [...required].flatMap(([text, copies]) => Array(copies).fill(text))
    const pool = sample.candidates.map(tile => tile.text)
    assert.deepEqual(pool.sort(), [...correct, ...distractors].sort(), sample.id)
    assert.equal(new Set(sample.candidates.map(tile => tile.id)).size, pool.length, sample.id)
  }
})

test('no sample reveals a whole answer or gives its order even when other tiles are skipped', () => {
  for (const sample of samples) {
    for (const answer of sample.question.acceptedAnswers) {
      const { blocks } = byId(plans, answer.planId)
      const form = byId(forms, answer.formId)
      let next = 0
      for (const tile of sample.candidates) {
        assert.deepEqual(Object.keys(tile).sort(), ['id', 'text'])
        assert.match(tile.text, /^[a-z]+$/)
        assert.notEqual(tile.text, form.text)
        if (tile.text === blocks[next]) next++
      }
      assert.ok(next < blocks.length, form.text)
    }
  }
})

test('single-letter exceptions stay out of spelling questions and the running sample remains valid', () => {
  assert.deepEqual(exceptions.map(item => byId(forms, item.formId).text), ['a', 'I'])
  for (const { formId, reason } of exceptions) {
    assert.ok(reason.trim())
    assert.ok(!plans.some(plan => plan.formId === formId))
    assert.ok(!samples.some(sample => sample.question.acceptedAnswers.some(answer => answer.formId === formId)))
  }
  assert.deepEqual(validateContent(), [])
})
