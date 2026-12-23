const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { createLearningRecords } = require('../lib/learningRecords')
const { createStaticDelivery } = require('../lib/staticDelivery')
const { attachMedia, mediaName } = require('../lib/staticManifest')
const { buildStatic } = require('../scripts/build-static')
const { makePackage } = require('./fixtures/validationPackage')

const BASE = 'https://static.example.org/english'

function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

// The bytes and approval IDs exercise distribution only. No playable or
// publishable media, credentials, or developer storage are used.
function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'static-delivery-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const input = join(root, 'text.json')
  const media = join(root, 'media')
  const output = join(root, 'output')
  const content = makePackage()
  fs.mkdirSync(media)
  for (const asset of [...content.audio, ...content.images]) {
    const bytes = 'fixture\0' + asset.path + ' ✓'
    fs.writeFileSync(join(media, asset.path), bytes)
    asset.sha256 = sha256(bytes)
  }
  function build(version = 'v1', cli = false) {
    content.contentVersion = version
    fs.writeFileSync(input, JSON.stringify(content))
    const dir = output + version
    const args = [input, media, dir]
    const pin = cli
      ? JSON.parse(execFileSync(process.execPath, [join(__dirname, '../scripts/build-static.js'), ...args]))
      : buildStatic(...args)
    const file = pin.sha256 + '.manifest.json'
    const manifest = JSON.parse(fs.readFileSync(join(dir, file)))
    return { pin, dir, file, manifest }
  }
  return { root, build, media, content, output }
}

// Emulate the callback contract on real files. All outbound requests must
// have empty bodies, no custom headers and a locally chosen object name.
function device(root) {
  const requests = []
  const storage = new Map()
  const files = {
    readFileSync: fs.readFileSync, copyFileSync: fs.copyFileSync, unlinkSync: fs.unlinkSync, renameSync: fs.renameSync,
    getFileInfo({ filePath, digestAlgorithm, success, fail }) {
      assert.equal(digestAlgorithm, 'sha256')
      if (!fs.existsSync(filePath)) return fail(new Error('cache miss'))
      const data = fs.readFileSync(filePath)
      success({ size: data.length, digest: sha256(data) })
    }
  }
  const platform = {
    env: { USER_DATA_PATH: root },
    getFileSystemManager: () => files,
    getStorageSync: key => storage.get(key) ?? '',
    setStorageSync: (key, value) => storage.set(key, value),
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    downloadFile(options) {
      assert.deepEqual(Object.keys(options).sort(), ['fail', 'success', 'url'])
      const { url, success, fail } = options
      assert.ok(url.startsWith(BASE + '/'))
      const name = url.slice(BASE.length + 1)
      assert.match(name, /^[a-f0-9]{64}\.(?:manifest\.json|json|mp3|webp)$/)
      requests.push(name)
      if (!platform.server) return fail(new Error('offline'))
      const source = join(platform.server, name)
      if (!fs.existsSync(source)) return success({ statusCode: 404 })
      const tempFilePath = join(root, 'temp-' + requests.length)
      fs.copyFileSync(source, tempFilePath)
      success({ statusCode: 200, tempFilePath })
    }
  }
  return { platform, files, storage, requests, open: () => createStaticDelivery(platform, BASE) }
}

test('CLI builds the approved text and six distinct media files, downloaded by GET only on demand', async t => {
  const { build, root, content } = fixture(t)
  const { pin, dir, file, manifest } = build('v1', true)
  assert.equal(manifest.media.length, 6)
  assert.equal(fs.readdirSync(dir).length, 8)
  const requests = []
  const server = createServer((req, res) => {
    requests.push([req.method, req.url])
    res.end(fs.readFileSync(join(dir, req.url)))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { if (server.listening) server.close() })
  const { open, platform } = device(root)
  platform.downloadFile = ({ url, success, fail }) => {
    const local = url.replace(BASE, 'http://127.0.0.1:' + server.address().port)
    global.fetch(local).then(async response => {
      const tempFilePath = join(root, 'response-' + requests.length)
      fs.writeFileSync(tempFilePath, new Uint8Array(await response.arrayBuffer()))
      success({ statusCode: response.status, tempFilePath })
    }).catch(fail)
  }
  const app = open()
  assert.equal(app.current(), null)
  const installed = await app.update(pin)
  assert.equal(installed.receiptPending, false)
  assert.deepEqual(installed.content, { ...content, delivery: manifest.media })
  assert.deepEqual(requests, [['GET', '/' + file], ['GET', '/' + manifest.text.sha256 + '.json']])
  const [word, reuse] = await Promise.all(['w0', 'w1'].map(id => app.media('v1', 'audio', id)))
  assert.deepEqual(word, reuse)
  assert.equal(word.cached, true)
  assert.equal(sha256(fs.readFileSync(word.path)), content.audio[0].sha256)
  assert.deepEqual(requests[2], ['GET', '/' + content.audio[0].sha256 + '.mp3'])
  assert.equal(requests.length, 3)
  await new Promise(resolve => server.close(resolve))
  assert.deepEqual(open().current(), installed.content)
  assert.deepEqual(await open().media('v1', 'audio', 'w2'), word)
  await assert.rejects(open().media('v1', 'images', 'picture'))
})

test('unapproved text, missing, empty, changed and escaped sources cannot produce an output', t => {
  const { root, build, media, content, output } = fixture(t)
  content.cards[0].reviewStatus = 'draft'
  assert.throws(() => build(), /b05-q0/)
  content.cards[0].reviewStatus = 'approved'
  const audio = join(media, 'word.mp3')
  fs.writeFileSync(audio, 'changed')
  assert.throws(() => build(), /mismatched media/)
  fs.truncateSync(audio)
  assert.throws(() => build(), /size or SHA-256/)
  fs.unlinkSync(audio)
  assert.throws(() => build(), /ENOENT/)
  fs.symlinkSync(join(root, 'text.json'), audio)
  assert.throws(() => build(), /outside root/)
  assert.equal(fs.existsSync(output + 'v1'), false)
})

test('wrong version, duplicate, missing or unbound descriptors are rejected', t => {
  const { build, content } = fixture(t)
  const { manifest } = build()
  const [first, ...others] = manifest.media
  for (const bad of [
    { contentVersion: 'v2' }, { format: 2 }, { media: [first, ...manifest.media] },
    { media: others }, { media: [...manifest.media, { ...first, path: 'extra.mp3' }] },
    { text: { ...manifest.text, sha256: '../not-a-digest' } }
  ]) assert.throws(() => attachMedia(content, { ...manifest, ...bad }))
  assert.throws(() => createStaticDelivery({}, 'http://static.example.org'), /HTTPS/)
  assert.throws(() => createStaticDelivery({}, BASE + '?session=private'), /HTTPS/)
})

test('download corruption, missing text, switch conflicts and an interrupted write preserve the old package', async t => {
  const { root, build, content } = fixture(t)
  const { platform, storage, open } = device(root)
  const v1 = build()
  platform.server = v1.dir
  const app = open()
  const before = (await app.update(v1.pin)).content
  const records = createLearningRecords(platform)
  records.expose('private-id', before, before.cards[0].id)
  records.submit('private-id', { optionId: 'o0', correct: true })
  const history = records.history()
  const next = build('v2')
  platform.server = next.dir
  const text = join(next.dir, next.manifest.text.sha256 + '.json')
  const manifest = join(next.dir, next.file)
  const original = fs.readFileSync(text)
  fs.appendFileSync(manifest, ' ')
  await assert.rejects(app.update(next.pin), /integrity/)
  fs.writeFileSync(manifest, JSON.stringify(next.manifest))
  await assert.rejects(app.update({ ...next.pin, contentVersion: 'wrong' }), /version/)
  fs.writeFileSync(text, original.toString().replace('v2', 'v3'))
  await assert.rejects(app.update(next.pin), /integrity/)
  fs.unlinkSync(text)
  await assert.rejects(app.update(next.pin), /404/)
  fs.writeFileSync(text, original)
  platform.server = null
  await assert.rejects(app.update(next.pin), /offline/)
  assert.deepEqual(open().current(), before)
  platform.server = next.dir
  const write = platform.setStorageSync
  for (const part of ['package:', 'commit:']) {
    platform.setStorageSync = (key, value) => {
      if (key.includes(part)) throw new Error('quota')
      write(key, value)
    }
    await assert.rejects(app.update(next.pin), /quota/)
    assert.deepEqual(open().current(), before)
  }
  platform.setStorageSync = (key, value) => {
    if (key.includes(':published:')) throw new Error('interrupted receipt')
    write(key, value)
  }
  const pending = await app.update(next.pin)
  assert.equal(pending.receiptPending, true)
  assert.equal(open().current().contentVersion, 'v2')
  platform.setStorageSync = write
  const update = app.update(next.pin)
  assert.throws(() => app.rollback('v1'), /in progress/)
  await assert.rejects(app.update(v1.pin), /in progress/)
  assert.equal((await update).receiptPending, false)
  assert.deepEqual(app.rollback('v1'), { content: before, receiptPending: false })
  assert.equal(app.rollback('v2').content.contentVersion, 'v2')
  content.cards[0].question.options[1].label = 'hour'
  const stale = build('v3')
  platform.server = stale.dir
  await assert.rejects(app.update(stale.pin), /Stale questionVersion/)
  assert.equal(open().current().contentVersion, 'v2')
  storage.set('english_nativer_content:v1:package:v2', 'broken')
  assert.deepEqual(open().current(), before)
  assert.deepEqual(records.history(), history)
})

test('lost and corrupt media retry independently, quota and torn copies return only verified temporary files', async t => {
  const { build, root } = fixture(t)
  const { pin, dir, manifest } = build()
  const { platform, files, requests, open } = device(root)
  platform.server = dir
  const app = open()
  await app.update(pin)
  const image = () => app.media('v1', 'images', 'picture')
  const { path } = await image()
  const good = fs.readFileSync(path)
  fs.unlinkSync(path)
  platform.server = null
  await assert.rejects(image(), /offline/)
  fs.writeFileSync(path, 'X' + good.toString().slice(1))
  await assert.rejects(image(), /offline/)
  assert.notDeepEqual(fs.readFileSync(path), good)
  platform.server = dir
  const remote = join(dir, mediaName(manifest.media.find(item => item.path === 'paint.webp')))
  fs.writeFileSync(remote, 'X' + good.toString().slice(1))
  await assert.rejects(image(), /integrity/)
  assert.notDeepEqual(fs.readFileSync(path), good)
  fs.writeFileSync(remote, good)
  for (const copy of [() => { throw new Error('quota') }, (_, dest) => fs.writeFileSync(dest, 'torn')]) {
    files.copyFileSync = copy
    const temporary = await image()
    assert.equal(temporary.cached, false)
    assert.deepEqual(fs.readFileSync(temporary.path), good)
    assert.notDeepEqual(fs.readFileSync(path), good)
    assert.equal(fs.existsSync(path + '.pending'), false)
  }
  files.copyFileSync = fs.copyFileSync
  assert.deepEqual(await image(), { path, cached: true })
  const count = requests.length
  await assert.rejects(app.media('v1', 'images', 'w0'), /unavailable/)
  await assert.rejects(app.media('v1', 'other', 'picture'), /table/)
  await assert.rejects(app.media('v2', 'audio', 'w0'), /unavailable/)
  assert.equal(requests.length, count)
  assert.equal(open().current().contentVersion, 'v1')
})

test('the same asset ID follows its own content version across replacement, restart and rollback', async t => {
  const { build, root, media, content } = fixture(t)
  const { platform, open, requests } = device(root)
  const v1 = build()
  platform.server = v1.dir
  const app = open()
  await app.update(v1.pin)
  const first = await app.media('v1', 'audio', 's0')
  const audio = content.audio.find(item => item.id === 's0')
  fs.writeFileSync(join(media, audio.path), 'replacement')
  audio.sha256 = sha256('replacement')
  const v2 = build('v2')
  platform.server = v2.dir
  await app.update(v2.pin)
  const second = await app.media('v2', 'audio', 's0')
  assert.notEqual(first.path, second.path)
  assert.equal(fs.readFileSync(second.path, 'utf8'), 'replacement')
  const count = requests.length
  platform.server = null
  assert.deepEqual(await open().media('v1', 'audio', 's0'), first)
  assert.equal(open().rollback('v1').content.contentVersion, 'v1')
  assert.deepEqual(await open().media('v2', 'audio', 's0'), second)
  assert.equal(requests.length, count)
})

test('a transient read error followed by a failed replacement never loses a good offline file', async t => {
  const { root, build } = fixture(t)
  const { platform, files, requests, open } = device(root)
  const { pin, dir } = build()
  platform.server = dir
  const app = open()
  await app.update(pin)
  const get = client => client.media('v1', 'audio', 'w0')
  const cached = await get(app)
  const original = fs.readFileSync(cached.path)
  const { getFileInfo, copyFileSync, renameSync } = files
  for (const failure of ['quota', 'torn', 'rename']) {
    let once = true
    files.getFileInfo = options => {
      if (options.filePath === cached.path && once) {
        once = false
        return options.fail(new Error('temporary read failure'))
      }
      getFileInfo(options)
    }
    files.copyFileSync = (src, dest) => {
      if (failure === 'rename') return copyFileSync(src, dest)
      fs.writeFileSync(dest, 'partial')
      if (failure === 'quota') throw new Error('quota')
    }
    files.renameSync = () => { throw new Error('interrupted rename') }
    platform.server = dir
    const fallback = await get(app)
    assert.equal(fallback.cached, false)
    assert.deepEqual(fs.readFileSync(fallback.path), original)
    assert.deepEqual(fs.readFileSync(cached.path), original)
    assert.deepEqual(fs.readdirSync(root).filter(name => name.endsWith('.pending')), [])
    const count = requests.length
    platform.server = null
    assert.deepEqual(await get(open()), cached)
    assert.equal(requests.length, count)
  }
  Object.assign(files, { getFileInfo, copyFileSync, renameSync })
  fs.writeFileSync(cached.path + '.pending', 'abandoned')
  assert.deepEqual(await get(open()), cached)
  assert.equal(fs.existsSync(cached.path + '.pending'), false)
})
