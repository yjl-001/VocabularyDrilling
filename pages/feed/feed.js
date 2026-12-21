const { createFeed } = require('./session')

function position(current) {
  return { current, currentDisplay: String(current + 1).padStart(2, '0'), tip: null }
}

Page({
  data: {
    cards: [],
    current: 0,
    currentDisplay: '',
    tip: null,
    error: ''
  },

  onLoad() {
    this.feed = createFeed(wx)
    this.run(() => {
      const { current, cards } = this.feed.open()
      this.setData({ cards, ...position(current) })
    }, 'Could not open your progress. Check your device storage and try again.')
  },

  // Keep a failed operation and its original arguments. Never replace an
  // unreadable history with empty progress, or accept a second tap on failure.
  run(action, message = 'Could not save your progress. Check your device storage and try again.') {
    if (this.pending) return
    try {
      action()
      if (this.data.error) this.setData({ error: '' })
    } catch (error) {
      this.pending = { action, message }
      this.setData({ error: message, tip: null })
    }
  },

  retry() {
    if (!this.pending) return
    const { action, message } = this.pending
    this.pending = null
    this.run(action, message)
  },

  onSwiperChange(event) {
    const next = event.detail.current
    const previous = this.data.current
    if (!Number.isInteger(next) || !this.data.cards[next] || next === previous || this.data.tip) return
    this.run(() => this.setData({ ...this.feed.move(previous, next), ...position(next) }))
  },

  onAnswer(event) {
    const { current, cards, tip } = this.data
    const view = cards[current]
    const { card, option } = event.currentTarget.dataset
    if (tip || view?.id !== card || view.answered || view.skipped) return
    this.run(() => {
      const result = this.feed.answer(current, option)
      if (result) this.setData({ [`cards[${current}]`]: result })
    })
  },

  showAnswer(event) {
    const { current, cards } = this.data
    const view = cards[current]
    if (!view?.skipped || view.revealed || view.id !== event.currentTarget.dataset.card) return
    this.run(() => this.setData({ [`cards[${current}]`]: this.feed.reveal(current) }))
  },

  onLookup(event) {
    const { current, cards, tip } = this.data
    const { card, token, option } = event.currentTarget.dataset
    const view = cards[current]
    if (tip || view?.id !== card) return
    this.run(() => {
      const entry = this.feed.lookup(current, view, { token, option })
      if (entry) this.setData({ tip: entry })
    })
  },

  closeTip() { this.setData({ tip: null }) },
  noOp() {},
  openSources() { wx.navigateTo({ url: '/pages/sources/sources' }) },

  skipLast(event) {
    const { current, cards, tip } = this.data
    const view = cards[current]
    if (tip || current !== cards.length - 1 || view?.id !== event.currentTarget.dataset.card ||
        view.answered || view.skipped) return
    this.run(() => this.setData({ [`cards[${current}]`]: this.feed.skipLast() }))
  },

  restartSample() {
    const { current, cards } = this.data
    const last = cards[current]
    if (this.data.tip || current !== cards.length - 1 || !(last?.answered || last?.skipped)) return
    const round = this.feed.getRound()
    this.run(() => this.setData({ ...this.feed.restart(round), ...position(0) }))
  }
})
