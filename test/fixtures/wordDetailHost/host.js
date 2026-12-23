const { content, memoryRecords } = require('../wordDetail')
const { createLearningRecords } = require('../../../lib/learningRecords')
const { openWordDetail } = require('../../../lib/wordDetail')
const { createChoice } = require('../../../lib/choice')

Page({
  data: { count: 0, open: false },
  onLoad() {
    this.records = createLearningRecords(memoryRecords())
    this.records.expose('demo', content, 'one')
    this.choice = createChoice(content, 'one')
    this.setData({ options: this.choice.prompt.options })
  },
  show(trigger = 'tap', view = 'current', tokenIndex = 4) {
    const detail = openWordDetail(this.records, content, 'demo', { exampleId: 'night', trigger, view, tokenIndex })
    if (!detail) return
    this.setData({ open: true, count: this.records.getInstance('demo').queries.length })
    this.selectComponent('#lookup').open(detail)
  },
  lookup() { this.show() },
  unavailable() {
    const path = content.images[0].path
    content.images[0].path = '/unavailable.webp'
    this.show()
    content.images[0].path = path
  },
  close() { this.setData({ open: false }) },
  answer(event) {
    if (this.data.open) return
    const result = this.choice.submit(event.currentTarget.dataset.id)
    if (!result) return
    this.records.submit('demo', result)
    this.setData({ selected: result.optionId, correct: result.correct })
  }
})
