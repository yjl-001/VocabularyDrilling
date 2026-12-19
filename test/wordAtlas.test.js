const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadCatalog, checksum, encodeEntries } = require('../scripts/word-atlas/catalog')
const { install, scan } = require('../scripts/word-atlas/import')

const { entries, media, source } = loadCatalog()

test('the pinned atlas preserves source identities, senses, examples and attribution', () => {
  assert.equal(source.revision, 'a921543afba6b9600030f85617ef0a11c6f4ac55')
  assert.equal(source.attribution, 'Word Atlas contributors — CC BY 4.0')
  assert.equal(source.license, 'https://creativecommons.org/licenses/by/4.0/')
  assert.equal(entries.size, 7298)
  const words = new Set()
  let senses = 0
  let examples = 0
  for (const entry of entries.values()) {
    words.add(entry.w.trim().toLowerCase().replace(/\s+/g, ' '))
    assert.ok(entry.us && entry.uk && entry.senses.length)
    assert.ok(entry.senses.every(s => s.en && s.pos && s.zh))
    assert.equal(entry.ex.length, 2)
    assert.ok(entry.ex.every(e => e.en && e.zh))
    senses += entry.senses.length
    examples += entry.ex.length
  }
  assert.equal(words.size, 7298)
  assert.equal(senses, 13733)
  assert.equal(examples, 14596)
  assert.equal(senses, source.counts.senses)
  assert.equal(examples, source.counts.examples)
  assert.equal(entries.get('o-clock').w, "o'clock")
  assert.equal(entries.get('post-office').w, 'post office')
  assert.equal(entries.get('colour').w, 'colour')
  assert.equal(entries.has('color'), false)
  assert.equal(entries.has('go'), false)
  assert.ok(entries.get('gym').ex[0].en.includes(' go '))
  for (const word of ['sustain', 'deteriorate', 'boxes', 'hesitated', 'colored']) {
    assert.equal(entries.has(word), false)
  }
})

test('every asset resolves to the correct source entry and recording slot', () => {
  let second = 0
  for (const id of entries.keys()) {
    for (const kind of ['img', 'thumb']) assert.ok(media.has('public/atlas/' + kind + '/' + id + '.webp'))
    for (const accent of ['us', 'uk', 'ex']) assert.ok(media.has('public/atlas/audio/' + accent + '/' + id + '.mp3'))
    if (media.has('public/atlas/audio/ex2/' + id + '.mp3')) second++
  }
  assert.equal(second, 1011)
  assert.equal(media.size, 37501)
  assert.equal(media.has('public/atlas/audio/ex2/durable.mp3'), false)
  assert.equal(entries.get('durable').ex[0].en, 'These durable boots have survived years of muddy walks.')
  assert.equal(media.has('public/atlas/audio/ex2/colour.mp3'), true)
})

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const input = path.join(root, 'input')
  const output = path.join(root, 'library')
  const raw = JSON.stringify([entries.get('durable')])
  const file = 'public/atlas/audio/ex/durable.mp3'
  const catalog = {
    source: {
      revision: 'version-one',
      sourcePath: 'data/word-atlas.json',
      upstreamSha256: checksum(raw),
      entriesSha256: checksum(encodeEntries(JSON.parse(raw))),
      contentLicenseSha256: checksum('license'),
      counts: { mediaBytes: 5 }
    },
    media: new Map([[file, checksum('audio')]])
  }
  for (const [name, value] of [[catalog.source.sourcePath, raw], ['CONTENT_LICENSE.md', 'license'], [file, 'audio'], ['unrelated', 'omit']]) {
    fs.mkdirSync(path.dirname(path.join(input, name)), { recursive: true })
    fs.writeFileSync(path.join(input, name), value)
  }
  return { input, output, file, catalog }
}

test('repeat import verifies the installed revision and never overwrites a damaged or older revision', t => {
  const { input, output, file, catalog } = setup(t)
  const { target, installed } = install(input, output, catalog)
  assert.equal(installed, true)
  assert.equal(scan(target, catalog), 5)
  assert.equal(fs.existsSync(path.join(target, 'unrelated')), false)
  assert.equal(install(input, output, catalog).installed, false)
  fs.writeFileSync(path.join(target, file), 'other')
  assert.throws(() => install(input, output, catalog), /checksum mismatch.*durable\.mp3/)
  assert.equal(fs.readFileSync(path.join(target, file), 'utf8'), 'other')
})

test('missing media, wrong license, swapped catalog and modified upstream data never expose partial content', t => {
  const { input, output, file, catalog } = setup(t)
  const { target } = install(input, output, catalog)
  catalog.source.revision = 'version-two'
  for (const key of ['contentLicenseSha256', 'upstreamSha256', 'entriesSha256']) {
    const original = catalog.source[key]
    catalog.source[key] = 'invalid'
    assert.throws(() => install(input, output, catalog), /checksum|differs/)
    catalog.source[key] = original
  }
  fs.unlinkSync(path.join(input, file))
  assert.throws(() => install(input, output, catalog), /ENOENT/)
  assert.deepEqual(fs.readdirSync(output), ['version-one'])
  assert.equal(scan(target, catalog), 5)
})

test('direct DevTools packaging excludes the source library and its Node utilities', () => {
  const { packOptions } = require('../project.config.json')
  for (const value of ['content/word-atlas', 'scripts/word-atlas']) {
    assert.ok(packOptions.ignore.some(rule => rule.type === 'folder' && rule.value === value))
    assert.ok(!packOptions.include.some(rule => rule.value.startsWith(value)))
  }
})
