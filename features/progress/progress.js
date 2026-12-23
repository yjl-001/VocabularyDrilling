const { buildProgressReport } = require('../../lib/progressReport')

const PAGE_SIZE = 10
const LABELS = {
  total: '总词数', mastered: '当前已掌握', historical: '历史累计', seen: '已接触',
  meaning: '理解达标', usage: '应用达标', soundForm: '音形达标',
  pendingReview: '待复核', reinforcement: '待巩固', dueToday: '今日到期',
  added: '新增掌握', regained: '重新掌握'
}
const STAGES = {
  unseen: '未接触', seen: '已见过', learning: '学习中',
  canSpell: '能拼出', pendingReview: '待复核', mastered: '已掌握'
}
const METRICS = ['meaning', 'usage', 'soundForm', 'pendingReview', 'reinforcement', 'dueToday']

function dateLabel(at, withTime = false) {
  const date = new Date(at)
  const digits = value => String(value).padStart(2, '0')
  const day = (date.getMonth() + 1) + '/' + digits(date.getDate())
  return withTime ? date.getFullYear() + '/' + day + ' ' + digits(date.getHours()) + ':' + digits(date.getMinutes()) : day
}

function summary({ groups, days, books, overlap }) {
  const metric = key => ({ key, label: LABELS[key], count: groups[key].length })
  const scale = Math.max(1, ...days.map(day => day.historical))
  return {
    total: groups.total.length, mastered: groups.mastered.length,
    coverage: groups.total.length ? groups.mastered.length * 100 / groups.total.length : 0,
    secondary: ['total', 'seen', 'historical'].map(metric),
    metrics: METRICS.map(metric),
    books: books.map(book => ({ ...book, name: book.id === 'ielts' ? '雅思' : book.id.toUpperCase() })),
    overlap,
    days: days.map(({ start, mastered, historical }) => ({
      start, label: dateLabel(start), mastered, historical,
      bar: mastered * 100 / scale, peak: historical * 100 / scale
    }))
  }
}

function period(report, index = -1) {
  const day = report.days[index]
  const { added, regained } = day || report.groups
  return {
    index, label: day ? dateLabel(day.start) : '近七天',
    added: added.length, regained: regained.length, historical: day?.historical ?? null
  }
}

// Only pass the visible rows through setData. Keep the evidence, original
// instance IDs and the full word index outside the rendered page data.
function detail({ id, lemma, senses }) {
  return {
    id, lemma,
    senses: senses.map(row => {
      const { meaning, usage, soundForm } = row.progress
      const stage = row.needsReinforcement ? '待巩固' : STAGES[row.stage]
      const sound = soundForm ? soundForm.completed + '/2' : 'Not required'
      const times = [
        ['最近作答', row.lastAttemptAt], ['首次听拼', row.soundForm[0]?.submittedAt],
        ['二次听拼', row.soundForm[1]?.submittedAt], ['下次到期', row.dueAt]
      ]
      return {
        id: row.senseId, definition: row.definition, stage, score: row.score,
        meaning: meaning.completed, usage: usage.completed, sound,
        times: times.filter(([, at]) => at != null).map(([label, at]) => label + '  ' + dateLabel(at, true))
      }
    })
  }
}

function pageOf(report, key, index, page) {
  const book = report.books.find(item => item.key === key)
  const daily = index >= 0 && (key === 'added' || key === 'regained') ? report.days[index] : null
  const ids = (daily || report.groups)[key]
  const label = book ? (book.id === 'ielts' ? '雅思' : book.id.toUpperCase()) + ' · 已掌握' : LABELS[key]
  const start = page * PAGE_SIZE
  return {
    key, label: (daily ? dateLabel(daily.start) + ' · ' : '') + label,
    page, total: ids.length, pages: Math.ceil(ids.length / PAGE_SIZE),
    rows: ids.slice(start, start + PAGE_SIZE).map(id => detail(report.words.get(id)))
  }
}

// F05 supplies the active release, local record reader and current selection
// on each show. Reading the page never deals a card or writes to storage.
function createProgressPage(load) {
  return {
    data: { summary: null, period: null, detail: null, error: false },
    onShow() {
      try {
        this.report = buildProgressReport(load())
        this.setData({ summary: summary(this.report), period: period(this.report), detail: null, error: false })
      } catch {
        this.report = null
        this.setData({ summary: null, period: null, detail: null, error: true })
      }
    },
    selectDay(event) {
      const index = Number(event.currentTarget.dataset.index)
      this.setData({ period: period(this.report, this.data.period.index === index ? -1 : index) })
    },
    showWords(event) {
      const key = event.currentTarget.dataset.key
      this.setData({ detail: pageOf(this.report, key, this.data.period.index, 0) })
    },
    turnPage(event) {
      const { key, page, pages } = this.data.detail
      const next = page + Number(event.currentTarget.dataset.step)
      if (next < 0 || next >= pages) return
      this.setData({ detail: pageOf(this.report, key, this.data.period.index, next) })
    },
    closeWords() {
      this.setData({ detail: null })
    }
  }
}

module.exports = { createProgressPage }
