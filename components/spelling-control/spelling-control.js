/* global Component */

// Show the exact spaces C02 grades, including ones at either end of a block.
function label(text) {
  return text.replace(/ /g, '␣')
}

function comparison({ correct, feedback }) {
  function side(name) {
    return {
      text: feedback[name].text,
      blocks: feedback[name].blocks.map((text, index) => ({
        index, label: label(text), changed: feedback.differences[name].includes(index)
      }))
    }
  }
  return { correct, selected: side('selected'), expected: side('expected') }
}

function view(session) {
  const closed = session.closed
  const result = closed && session.result
  const selected = closed ? [] : session.selected
  const used = new Set(selected.map(tile => tile.id))
  return {
    closed,
    comparison: result ? comparison(result) : null,
    draft: selected.map(tile => tile.text).join(''),
    selected: selected.map(tile => ({ id: tile.id, label: label(tile.text) })),
    candidates: closed ? [] : session.candidates.map(tile => ({
      id: tile.id, label: label(tile.text), used: used.has(tile.id)
    }))
  }
}

Component({
  data: { sequence: 0, notice: '', candidates: [], selected: [], comparison: null, closed: false, draft: '' },
  methods: {
    // The host owns the C02 session. Never send it or an answer key to WXML.
    open(session) {
      const state = view(session)
      this.session = session
      this.setData({ ...state, notice: '', sequence: this.data.sequence + 1 })
    },
    edit(event) {
      const { action, id, sequence } = event.currentTarget.dataset
      if (Number(sequence) !== this.data.sequence || this.data.closed) return
      if (action === 'select') this.session.select(id)
      else if (action === 'remove') this.session.remove(id)
      else if (action === 'undo') this.session.undo()
      this.setData({ ...view(this.session), notice: '' })
    },
    // Let touch events bubble to the swiper. An interrupted gesture must
    // never count as an explicit tap, even if a delayed tap follows it.
    start(event) {
      this.origin = event.touches[0]
      this.cancelled = event.touches.length > 1
    },
    move(event) {
      const point = event.changedTouches[0]
      if (!point || !this.origin || Math.abs(point.clientY - this.origin.clientY) > 8 ||
          Math.abs(point.clientX - this.origin.clientX) > 8) this.cancelled = true
    },
    cancel() {
      this.cancelled = true
    },
    submit(event) {
      if (this.cancelled || Number(event.currentTarget.dataset.sequence) !== this.data.sequence ||
          this.data.closed || !this.data.selected.length) return
      let result
      try {
        result = this.session.submit()
      } catch {
        this.setData({ notice: 'Could not save your answer. Please try again.' })
        return
      }
      const state = view(this.session)
      this.setData({ ...state, notice: state.closed ? '' : 'Play the full sentence first.' })
      if (result) this.triggerEvent('graded', result)
    }
  }
})
