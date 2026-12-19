// Local, personal evaluation only. No external service, app storage or shipped audio.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { performance } = require('node:perf_hooks')

const { selectMedia } = require('../../scripts/word-atlas/media')

const ATLAS_SHA256 = Object.freeze(require('./atlas-sha256.json'))

const SAMPLES = [
  ['e1', 'f1', 'durable', 'These durable boots survived five winters.'],
  ['e2', 'f2', 'colored', 'Mia colored the map blue.'],
  ['e3', 'f3', 'boxes', 'The boxes are on the top shelf.'],
  ['e4', 'f4', 'hesitated', 'The driver hesitated before crossing the bridge.'],
  ['e5', 'f5', 'read', 'She read the letter yesterday.']
]

function clips(samples) {
  return samples.flatMap(([exampleId, formId, word, sentence]) => {
    assert.equal(sentence.match(/[A-Za-z]+/g).filter(token => token === word).length, 1)
    const key = `b02-v1-${exampleId}-${formId}`
    return [[`${key}-word`, word], [`${key}-sentence`, sentence]]
  })
}

function synthesize(dir, id, text) {
  const input = join(dir, id + '.aiff')
  const output = join(dir, id + '.mp3')
  execFileSync('say', ['-v', 'Samantha', '-r', '175', '-o', input, text])
  execFileSync('ffmpeg', ['-v', 'error', '-i', input, '-ac', '1', '-ar', '24000',
    '-c:a', 'libmp3lame', '-b:a', '64k', output])
  return fs.readFileSync(output)
}

function duration(file, slow) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file,
    ...(slow ? ['-af', 'atempo=0.8'] : []), '-ac', '1', '-ar', '24000', '-f', 's16le', '-'])
  assert.ok(pcm.length && pcm.some(byte => byte !== 0), 'empty or silent audio')
  if (process.argv.includes('--listen')) {
    if (slow) execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-af', 'atempo=0.8', file + '.wav'])
    execFileSync('afplay', [slow ? file + '.wav' : file])
  }
  return pcm.length / (2 * 24000)
}

function hash(data) {
  return createHash('sha256').update(data).digest('hex')
}

// Measure full download + verification + write, or local read + verification.
async function load(file, digest, download) {
  const start = performance.now()
  const hit = fs.existsSync(file) && hash(fs.readFileSync(file)) === digest
  if (!hit) {
    const data = await download()
    assert.equal(hash(data), digest, 'unexpected audio')
    fs.writeFileSync(file, data)
  }
  return { hit, ms: +(performance.now() - start).toFixed(3) }
}

// Pin the inputs outside the directory being measured, and consume the same
// bytes that passed verification. An upstream manifest is neither needed nor trusted.
function readAtlasFile(root, path) {
  assert.ok(Object.hasOwn(ATLAS_SHA256, path), 'Unpinned atlas path: ' + path)
  const data = fs.readFileSync(join(root, path))
  assert.equal(hash(data), ATLAS_SHA256[path], 'Atlas checksum mismatch: ' + path)
  return data
}

function atlasClips(root) {
  const files = new Map(Object.keys(ATLAS_SHA256).map(path => [path, readAtlasFile(root, path)]))
  const entries = JSON.parse(files.get('data/word-atlas.json'))
  const rows = []
  for (const id of ['durable', 'coloured', 'read', 'ship', 'colour']) {
    const entry = entries.find(row => row.id === id)
    const sentence = entry.ex[id === 'colour' ? 1 : 0].en
    const ipa = { us: entry.us, uk: entry.uk }
    const selected = selectMedia(entry, { form: entry.w, sentence, ipa }, files)
    for (const [kind, clip] of Object.entries(selected)) {
      assert.ok(clip, `No matching ${kind} for ${id}`)
      const text = kind === 'word' ? entry.w : sentence
      rows.push([`${id}-${kind}-${clip.accent}`, text, files.get(clip.path)])
    }
  }
  return rows
}

async function measure(dir, atlasRoot) {
  const sources = new Map()
  const inputs = atlasRoot ? atlasClips(atlasRoot) :
    clips(SAMPLES).map(([id, text]) => [id, text, synthesize(dir, id, text)])
  const rows = inputs.map(([id, text, audio]) => {
    sources.set('/' + id, audio)
    return { id, chars: text.length, bytes: audio.length, digest: hash(audio) }
  })
  let requests = 0
  const server = createServer((request, response) => {
    requests++
    const data = sources.get(request.url)
    response.writeHead(data ? 200 : 404, { 'Cache-Control': 'no-store' }).end(data)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const cache = id => join(dir, id + '.cache.mp3')
  const retrieve = ({ id, digest }) => load(cache(id), digest, async () => {
    const response = await global.fetch(origin + '/' + id)
    assert.equal(response.status, 200)
    return new Uint8Array(await response.arrayBuffer())
  })
  try {
    for (const row of rows) {
      const first = await retrieve(row)
      const replay = await retrieve(row)
      assert.equal(first.hit, false)
      assert.equal(replay.hit, true)
      row.firstMs = first.ms
      row.replayMs = replay.ms
    }
    assert.equal(requests, rows.length)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
  for (const row of rows) {
    const offline = await retrieve(row)
    assert.ok(offline.hit)
    row.offlineMs = offline.ms
    const normal = duration(cache(row.id), false)
    const slow = duration(cache(row.id), true)
    assert.ok(Math.abs(slow / normal - 1.25) < 0.05, row.id)
    row.normalMs = Math.round(normal * 1000)
    row.slowMs = Math.round(slow * 1000)
  }
  const [missing, broken] = rows
  fs.unlinkSync(cache(missing.id))
  fs.truncateSync(cache(broken.id), 8)
  for (const row of [missing, broken]) {
    await assert.rejects(retrieve(row), error => ['ECONNREFUSED', 'ECONNRESET'].includes(error.cause?.code))
  }
  const readControls = atlasRoot ? undefined : compareRead(dir, sources)
  console.log(JSON.stringify({ requests, offlineRejected: [missing.id, broken.id], readControls, rows }, null, 2))
}

// Detect a heteronym without relying on a transcript that spells both readings alike.
function compareRead(dir, sources) {
  const readControls = {}
  for (const alternate of ['reed', 'red']) {
    for (const kind of ['word', 'sentence']) {
      const text = kind === 'word' ? alternate : `She ${alternate} the letter yesterday.`
      const id = alternate + '-' + kind
      readControls[id] = synthesize(dir, id, text).equals(sources.get('/b02-v1-e5-f5-' + kind))
    }
  }
  return readControls
}

if (require.main === module) {
  const [, , mode, root] = process.argv
  assert.ok(mode === '--samantha' || (mode === '--atlas' && root && !root.startsWith('--')),
    'Choose --atlas <source-directory> or --samantha')
  const dir = fs.mkdtempSync(join(tmpdir(), 'b02-'))
  measure(dir, mode === '--atlas' ? root : null).finally(() => fs.rmSync(dir, { recursive: true, force: true }))
}

module.exports = { clips, hash, load, readAtlasFile }
