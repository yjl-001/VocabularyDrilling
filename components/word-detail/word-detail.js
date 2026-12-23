/* global Component */
Component({
  data: { detail: null, simple: false, failed: false, sequence: 0 },
  methods: {
    open(detail) {
      if (!detail) return
      this.setData({ detail, simple: false, failed: false, sequence: this.data.sequence + 1 })
    },
    close() {
      if (!this.data.detail) return
      this.setData({ detail: null })
      this.triggerEvent('close')
    },
    toggle() {
      this.setData({ simple: !this.data.simple })
    },
    imageFailed(event) {
      if (Number(event.currentTarget.dataset.sequence) === this.data.sequence) this.setData({ failed: true })
    },
    stop() {}
  }
})
