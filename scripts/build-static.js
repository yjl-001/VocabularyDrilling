const fs = require('node:fs')
const { Buffer } = require('node:buffer')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { validateContentPackage } = require('../lib/contentValidation')
const { validateRevision } = require('../lib/contentRevision')
const { mediaName, attachMedia } = require('../lib/staticManifest')

function describe(data) {
  return { bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
}

function buildStatic(input, mediaRoot, output) {
  const text = fs.readFileSync(input)
  const content = JSON.parse(text.toString('utf8'))
  const { errors } = validateContentPackage(content, { mode: 'release' })
  if (errors.length) throw new Error('Release blocked:\n' + errors.join('\n'))
  validateRevision(content, [])

  const root = fs.realpathSync(mediaRoot)
  if (fs.existsSync(output)) throw new Error('Use a new output directory')
  const parent = path.dirname(output)
  fs.mkdirSync(parent, { recursive: true })
  const stage = fs.mkdtempSync(path.join(parent, '.static-'))
  try {
    const media = []
    const paths = new Set([...content.audio, ...content.images].map(asset => asset.path))
    for (const name of paths) {
      const file = fs.realpathSync(path.join(root, name))
      const relative = path.relative(root, file)
      if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative) || !fs.statSync(file).isFile()) {
        throw new Error('Media outside root or not a file: ' + name)
      }
      const data = fs.readFileSync(file)
      const entry = { path: name, ...describe(data) }
      fs.writeFileSync(path.join(stage, mediaName(entry)), data)
      media.push(entry)
    }

    const { contentVersion } = content
    const manifest = { format: 1, contentVersion, text: describe(text), media }
    attachMedia(content, manifest)
    fs.writeFileSync(path.join(stage, manifest.text.sha256 + '.json'), text)
    const json = Buffer.from(JSON.stringify(manifest))
    const release = { contentVersion, ...describe(json) }
    fs.writeFileSync(path.join(stage, release.sha256 + '.manifest.json'), json)
    fs.renameSync(stage, output)
    return release
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true })
    throw error
  }
}

if (require.main === module) {
  try {
    if (process.argv.length !== 5) {
      throw new Error('Usage: node scripts/build-static.js <package.json> <media-root> <new-directory>')
    }
    console.log(JSON.stringify(buildStatic(...process.argv.slice(2))))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { buildStatic }
