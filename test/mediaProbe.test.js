const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { clips, hash, load } = require('../docs/B02/measure')

test('probe uses the exact inflection once and the complete sentence', () => {
  const text = 'She colored a map.'
  assert.deepEqual(clips([['e2', 'f2', 'colored', text]]), [
    ['b02-v1-e2-f2-word', 'colored'], ['b02-v1-e2-f2-sentence', text]
  ])
  for (const sentence of ['She colors a map.', 'She colored a colored map.']) {
    assert.throws(() => clips([['e2', 'f2', 'colored', sentence]]))
  }
})

test('probe replays verified files offline and rejects missing or corrupt audio', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'b02-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test')
  const data = 'test bytes'
  const digest = hash(data)
  const offline = () => { throw new Error('offline') }
  await assert.rejects(load(file, digest, offline), /offline/)
  await assert.rejects(load(file, digest, () => 'wrong bytes'), /unexpected audio/)
  assert.equal(fs.existsSync(file), false)
  assert.equal((await load(file, digest, () => data)).hit, false)
  assert.equal((await load(file, digest, offline)).hit, true)
  fs.truncateSync(file, 1)
  await assert.rejects(load(file, digest, offline), /offline/)
  assert.equal((await load(file, digest, () => data)).hit, false)
})
