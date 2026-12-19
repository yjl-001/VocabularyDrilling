const fs = require('node:fs')
const { checksum } = require('../word-atlas/catalog')

const SOURCE = {
  sourceId: 'skywind3000/ECDICT/ecdict.csv',
  sourceVersion: 'bc015ed2e24a7abef49fc6dbbb7fe32c1dadaf8b',
  sha256: '1a6947e04785db63613a92e14903cdae7954f7e84860b10e68e5c7cbb3f9c3cf'
}
const BOOKS = ['cet6', 'ielts'].map(id => ({ id, ...SOURCE }))
const HEADER = 'word,phonetic,definition,translation,pos,collins,oxford,tag,bnc,frq,exchange,detail,audio'

// Positions count CSV records, including quoted newlines within a single record.
function * records(text) {
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y
  while (field.lastIndex < text.length) {
    const row = []
    let more
    do {
      const cell = field.exec(text)
      if (!cell) throw new Error('Malformed CSV field')
      row.push(cell[1] === undefined ? cell[2] : cell[1].replace(/""/g, '"'))
      more = cell[3] === ','
    } while (more)
    if (row.length !== 13) throw new Error('Wrong CSV field count')
    yield row
  }
}

function parseCandidates(text) {
  const rows = records(text)
  if (rows.next().value?.join(',') !== HEADER) throw new Error('Unexpected ECDICT header')
  const candidates = []
  let record = 0
  for (const row of rows) {
    record++
    const tags = row[7].split(/\s+/)
    for (const { id } of BOOKS) {
      if (tags.includes(id)) candidates.push({ record, bookId: id, text: row[0], exchange: row[10] })
    }
  }
  return candidates
}

function readCandidates(file) {
  const bytes = fs.readFileSync(file)
  if (checksum(bytes) !== SOURCE.sha256) throw new Error('ECDICT checksum mismatch')
  return parseCandidates(bytes.toString('utf8'))
}

module.exports = { BOOKS, readCandidates, parseCandidates }
