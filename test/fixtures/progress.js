// Synthetic grading inputs only. No published deck, storage keys or real attempts.
const { createLearningRecords } = require('../../lib/learningRecords')

const DAY = 86400000
const day = (offset, hour = 12) => new Date(2026, 11, 23 + offset, hour).getTime()
const lexicon = [
  ['journey', 'A trip from one place to another.'],
  ['durable', 'Able to last a long time.'],
  ['hesitate', 'To pause because you are unsure.'],
  ['shelter', 'A place that keeps you safe.'],
  ['fragile', 'Easy to break.'],
  ['postpone', 'To move an event to a later time.'],
  ['harvest', 'The crops gathered on a farm.'],
  ['expand', 'To become larger.'],
  ['shallow', 'Not very deep.'],
  ['subtle', 'Hard to notice at first.'],
  ['vivid', 'Very bright or clear.'],
  ['swift', 'Moving very quickly.']
]

function session() {
  const data = new Map()
  let at = 0
  let sequence = 0
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, value) => data.set(key, value),
    getStorageInfoSync: () => ({ keys: Array.from(data.keys()).reverse() })
  }
  const open = () => createLearningRecords(storage, () => at)
  const records = open()
  const content = {
    contentVersion: 'progress-test', books: [{ id: 'cet6' }, { id: 'ielts' }],
    words: [], forms: [], memberships: [], senses: [], contexts: [], plans: [], cards: [], examples: []
  }
  function addSense(wordId, id, definition, primary) {
    content.senses.push({ id, wordId, primary, definition })
    for (const letter of 'abcd') {
      const contextId = id + '-' + letter
      content.contexts.push({ id: contextId, senseId: id })
      content.examples.push({ id: contextId, contextId, target: { formId: wordId } })
    }
  }
  for (const [index, [lemma, definition]] of lexicon.entries()) {
    const id = lemma
    content.words.push({ id, lemma })
    content.forms.push({ id, wordId: id, text: lemma })
    content.plans.push({ id, planVersion: 1, formId: id })
    if (index < 8) content.memberships.push({ bookId: 'cet6', wordId: id })
    if (index % 2 === 0 || index >= 8) content.memberships.push({ bookId: 'ielts', wordId: id })
    addSense(id, id, definition, true)
  }
  addSense('shelter', 'protect', 'To keep someone safe.', false)

  function answer(senseId, kind, letter, time, correct = true, release = content) {
    at = time
    const id = 'instance-' + String(++sequence).padStart(4, '0')
    const contextId = senseId + '-' + letter
    const { wordId } = release.senses.find(row => row.id === senseId)
    const spelling = kind === 'listenSpell'
    const dimension = spelling ? 'soundForm' : kind === 'cloze' ? 'usage' : 'meaning'
    const question = spelling
      ? { acceptedAnswers: [{ formId: wordId, planId: wordId, planVersion: 1 }] }
      : { options: [{ id: 'yes' }, { id: 'no' }] }
    const card = { id, senseId, kind, dimension, contextId, exampleIds: [contextId], question, questionVersion: 1 }
    const blocks = [wordId.slice(0, 2), wordId.slice(2), 'er'].map((text, i) => ({ id: String(i), text }))
    records.expose(id, { ...release, cards: [card] }, id, spelling ? blocks : [])
    if (correct === null) return records.skip(id)
    if (spelling) {
      records.audio(id, { playbackId: id, kind: 'sentence', exampleId: contextId, played: true })
      return records.submit(id, { correct, blockIds: ['0', correct ? '1' : '2'] })
    }
    return records.submit(id, { correct, optionId: correct ? 'yes' : 'no' })
  }
  function choices(id, time) {
    answer(id, 'definition', 'a', time - 2, null)
    answer(id, 'definition', 'b', time - 1)
    answer(id, 'cloze', 'c', time)
  }
  function sounds(id, time) {
    answer(id, 'listenSpell', 'c', time - DAY)
    answer(id, 'listenSpell', 'd', time)
  }
  function master(id, time) {
    choices(id, time - DAY - 1)
    sounds(id, time)
  }
  return { records, content, storage, answer, choices, sounds, master, open, addSense, now: () => day(0, 15) }
}

function preview() {
  const s = session()
  s.master('journey', day(-9))
  s.master('durable', day(-6))
  s.master('hesitate', day(-5))
  s.answer('journey', 'listenSpell', 'a', day(-4, 9), false)
  s.sounds('journey', day(-2))
  s.master('shelter', day(-3))
  s.master('harvest', day(-3))
  s.master('expand', day(-1))
  s.answer('durable', 'listenSpell', 'b', day(-1), false)
  s.master('shallow', day(0))
  s.choices('fragile', day(-2))
  s.answer('fragile', 'listenSpell', 'd', day(-1, 17))
  s.answer('swift', 'definition', 'a', day(-1), null)
  return s
}

module.exports = { session, preview, day, DAY }
