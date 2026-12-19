const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { checkedBytes, checksum, encodeEntries, loadCatalog } = require('./catalog')

const defaultRoot = path.join(os.homedir(), '.englishnativer', 'word-atlas')

// Both the source checkout and the installed copy use upstream relative paths.
// Only pinned files are copied. Do not execute any code from the archive.
function scan(root, catalog, destination) {
  const { source, media } = catalog
  function read(file, digest) {
    const input = path.join(root, file)
    const bytes = checkedBytes(input, digest)
    if (destination) {
      const output = path.join(destination, file)
      fs.mkdirSync(path.dirname(output), { recursive: true })
      fs.writeFileSync(output, bytes, { flag: 'wx' })
    }
    return bytes
  }

  const data = read(source.sourcePath, source.upstreamSha256)
  if (checksum(encodeEntries(JSON.parse(data))) !== source.entriesSha256) {
    throw new Error('Catalog differs from the pinned upstream entries')
  }
  read('CONTENT_LICENSE.md', source.contentLicenseSha256)
  let total = 0
  for (const [file, digest] of media) total += read(file, digest).length
  if (total !== source.counts.mediaBytes) throw new Error('Incorrect media size')
  return total
}

function install(upstream, root = defaultRoot, catalog = loadCatalog()) {
  const target = path.join(root, catalog.source.revision)
  if (fs.existsSync(target)) {
    scan(target, catalog)
    return { target, installed: false }
  }
  fs.mkdirSync(root, { recursive: true })
  const staging = fs.mkdtempSync(path.join(root, '.import-'))
  try {
    scan(upstream, catalog, staging)
    // Verify the stored bytes before making the revision available to readers.
    scan(staging, catalog)
    fs.renameSync(staging, target)
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true })
    throw error
  }
  return { target, installed: true }
}

if (require.main === module) {
  const [command, input, root] = process.argv.slice(2)
  const catalog = loadCatalog()
  if (command === 'install' && input) {
    console.log(install(path.resolve(input), root, catalog))
  } else if (command === 'verify' && !root) {
    const target = path.join(input || defaultRoot, catalog.source.revision)
    console.log({ target, verifiedBytes: scan(target, catalog) })
  } else {
    throw new Error('Expected install <extracted-source> [library] or verify [library]')
  }
  console.log(catalog.source.counts)
}

module.exports = { scan, install }
