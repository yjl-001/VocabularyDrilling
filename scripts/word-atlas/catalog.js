// Content production only. Source IDs here are not learning or exam membership IDs.
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const source = require('../../content/word-atlas/source.json')

const directory = path.resolve(__dirname, '../../content/word-atlas')
const checksum = data => createHash('sha256').update(data).digest('hex')

function checkedBytes(file, digest) {
  const bytes = fs.readFileSync(file)
  if (checksum(bytes) !== digest) throw new Error('Word Atlas checksum mismatch: ' + file)
  return bytes
}

function encodeEntries(records) {
  return records.map(record => JSON.stringify(record) + '\n').join('')
}

function loadCatalog() {
  checkedBytes(path.join(directory, 'CONTENT_LICENSE.md'), source.contentLicenseSha256)
  const data = checkedBytes(path.join(directory, 'entries.jsonl'), source.entriesSha256)
  const manifest = checkedBytes(path.join(directory, 'media.sha256'), source.mediaListSha256)
  const entries = new Map()
  const media = new Map()
  for (const line of data.toString().trimEnd().split('\n')) {
    const entry = JSON.parse(line)
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(entry.id) || entries.has(entry.id)) {
      throw new Error('Invalid or duplicate Word Atlas ID: ' + entry.id)
    }
    entries.set(entry.id, entry)
  }
  for (const line of manifest.toString().trimEnd().split('\n')) {
    const [digest, file] = line.split('  ')
    const match = /^public\/atlas\/(audio\/(?:us|uk|ex|ex2)|img|thumb)\/([a-z0-9-]+)\.(mp3|webp)$/.exec(file)
    if (!match || !entries.has(match[2]) || media.has(file) || !/^[a-f0-9]{64}$/.test(digest)
      || (match[1].startsWith('audio/') !== (match[3] === 'mp3'))) {
      throw new Error('Invalid Word Atlas asset: ' + file)
    }
    media.set(file, digest)
  }
  if (entries.size !== source.counts.words || media.size !== source.counts.media) {
    throw new Error('Incomplete Word Atlas catalog')
  }
  return { source, entries, media }
}

module.exports = { loadCatalog, encodeEntries, checkedBytes, checksum }
