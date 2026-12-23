const { deck, memory } = require('./deck')
const { createSpelling } = require('../../../lib/spelling')
const { createLearningRecords } = require('../../../lib/learningRecords')

Page({
  data: { submissions: 0 },
  onReady() {
    this.records = createLearningRecords(memory())
    this.showCard('fruit')
  },
  showCard(name) {
    const content = deck(name)
    const session = createSpelling(content, name, { records: this.records, instanceId: name, random: () => 0.25 })
    const { text, target } = content.examples[0]
    this.setData({
      name, narrow: name === 'long', definition: content.senses[0].definition,
      before: text.slice(0, target.start), after: text.slice(target.end),
      word: session.result ? session.result.feedback.expected.text : '_____',
      reason: session.result ? session.result.feedback.explanation : ''
    })
    this.selectComponent('#spelling').open(session)
  },
  next() {
    this.showCard({ fruit: 'long', long: 'shade', shade: 'fruit' }[this.data.name])
  },
  graded(event) {
    const { feedback } = event.detail
    this.setData({
      submissions: this.data.submissions + 1, word: feedback.expected.text, reason: feedback.explanation
    })
  }
})
