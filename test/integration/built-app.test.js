const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const built = path.resolve(__dirname, '../../dist/miniprogram')

function loadPage(route, storage, navigation) {
  let definition
  global.wx = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    getStorageInfoSync: () => ({ keys: Array.from(storage.keys()) }),
    navigateTo: ({ url }) => navigation.push(url),
    setClipboardData: ({ data }) => navigation.push(`copied:${data}`)
  }
  global.Page = (page) => { definition = page }
  const pageFile = path.join(built, `${route}.js`)
  delete require.cache[require.resolve(pageFile)]
  require(pageFile)
  return {
    ...definition,
    data: structuredClone(definition.data),
    setData(changes) {
      for (const [key, value] of Object.entries(changes)) {
        const match = key.match(/^cards\[(\d+)\]$/)
        if (match) this.data.cards[Number(match[1])] = value
        else this.data[key] = value
      }
    }
  }
}

test('built project supports answering, resume, navigation, and source attribution', () => {
  assert.ok(fs.existsSync(path.join(built, 'project.config.json')))
  const routes = JSON.parse(fs.readFileSync(path.join(built, 'app.json'), 'utf8')).pages
  assert.deepEqual(routes, ['pages/feed/feed', 'pages/sources/sources'])

  const storage = new Map()
  const navigation = []
  const feed = loadPage(routes[0], storage, navigation)
  feed.onLoad()
  assert.equal(feed.data.cards.length, 24)
  const first = feed.data.cards[0]
  feed.onAnswer({ currentTarget: { dataset: { card: first.id, option: 'B' } } })
  assert.equal(feed.data.cards[0].correct, true)
  feed.onSwiperChange({ detail: { current: 1 } })
  feed.openSources()
  assert.deepEqual(navigation, ['/pages/sources/sources'])

  const sources = loadPage(routes[1], storage, navigation)
  sources.copyLink({ currentTarget: { dataset: { url: 'https://github.com/skywind3000/ECDICT' } } })
  assert.equal(navigation[1], 'copied:https://github.com/skywind3000/ECDICT')

  const resumed = loadPage(routes[0], storage, navigation)
  resumed.onLoad()
  assert.equal(resumed.data.current, 2)
  assert.equal(resumed.data.cards[1].skipped, false)
  assert.equal(resumed.data.cards[2].kind, 'definition')
  assert.equal(resumed.data.cards[0].correct, true)
})

test('a complete v1 round migrates into the built feed before any English record is written', () => {
  const storage = new Map()
  const navigation = []
  const legacy = loadPage('../../test/fixtures/legacyFeedPage', storage, navigation)
  legacy.onLoad()
  for (const [current, card] of legacy.data.cards.entries()) {
    legacy.onSwiperChange({ detail: { current } })
    legacy.onAnswer({ currentTarget: { dataset: { card: card.id, option: card.answerIndex } } })
  }
  legacy.onUnload()
  const originals = structuredClone(storage)
  const page = loadPage('pages/feed/feed', storage, navigation)
  page.onLoad()
  assert.equal(page.data.error, '')
  assert.equal(page.data.current, 23)
  assert.ok(page.data.cards.every(card => !card.answered))
  assert.doesNotMatch(JSON.stringify(page.data), /[\u3400-\u9fff]/)
  const records = require(path.join(built, 'lib/learningRecords')).createLearningRecords(wx)
  assert.deepEqual(records.stats(), { exposures: 25, skipped: 0, submitted: 24, correct: 24 })
  assert.ok(records.history().filter(row => row.legacy).every(row => row.question.dimension === 'practice'))
  page.onAnswer({ currentTarget: { dataset: { card: page.data.cards[23].id, option: 'B' } } })
  const resumed = loadPage('pages/feed/feed', storage, navigation)
  resumed.onLoad()
  assert.equal(resumed.data.cards[23].correct, true)
  assert.equal(records.stats().submitted, 25)
  for (const [key, value] of originals) assert.deepEqual(storage.get(key), value)
})
