const { createBookSelection } = require('../../lib/bookSelection')

// The host supplies the active release and storage each time the page returns.
function createBooksPage(load) {
  return {
    data: { selection: null, expanded: '', message: '' },

    onShow() {
      try {
        this.model = createBookSelection(load())
        this.setData({ selection: this.model.initial, expanded: '', message: '' })
      } catch {
        this.setData({ selection: null, message: '无法读取词表或学习记录，请重试。' })
      }
    },

    toggleBook(event) {
      const { selection } = this.data
      const { id } = event.currentTarget.dataset
      if (!selection?.books.some(book => book.id === id)) return
      const next = selection.bookIds.includes(id)
        ? selection.bookIds.filter(current => current !== id)
        : [...selection.bookIds, id]
      if (!next.length) {
        this.setData({ message: '请至少保留一本词表。' })
        return
      }
      try {
        this.setData({ selection: this.model.save(next), message: '' })
      } catch {
        this.setData({ message: '选择未保存，请检查本机存储后重新点选。' })
      }
    },

    toggleReasons(event) {
      const { id } = event.currentTarget.dataset
      this.setData({ expanded: this.data.expanded === id ? '' : id })
    }
  }
}

module.exports = { createBooksPage }
