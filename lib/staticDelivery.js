const { createContentUpgrades } = require('./contentUpgrade')
const { LEGACY_VERSION } = require('./legacySample')
const { checkFile, mediaName, checkManifest, attachMedia } = require('./staticManifest')

// One delivery instance per local content store, as for A05. Supply the
// configured static HTTPS root and a release pin from the trusted build.
function createStaticDelivery(platform, baseUrl) {
  if (typeof baseUrl !== 'string' || !/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9_-]+)*\/?$/i.test(baseUrl)) {
    throw new Error('Expected a static HTTPS root')
  }
  const root = baseUrl.replace(/\/$/, '')
  const upgrades = createContentUpgrades(platform)
  const fs = platform.getFileSystemManager()
  const pendingMedia = new Map()
  let switching = false

  function remove(filePath) {
    // WeChat manages download temporaries outside the writable user directory.
    if (!filePath.startsWith(platform.env.USER_DATA_PATH + '/')) return
    try {
      fs.unlinkSync(filePath)
    } catch {
      // A missing file is harmless. Always verify again before use.
    }
  }

  async function matches(filePath, expected) {
    const { size, digest } = await new Promise((resolve, reject) => {
      fs.getFileInfo({ filePath, digestAlgorithm: 'sha256', success: resolve, fail: reject })
    })
    return expected.bytes === size && expected.sha256 === digest
  }

  async function verify(filePath, expected) {
    if (!await matches(filePath, expected)) throw new Error('Static file integrity failed')
  }

  async function download(name, expected) {
    const { statusCode, tempFilePath } = await new Promise((resolve, reject) => {
      platform.downloadFile({ url: root + '/' + name, success: resolve, fail: reject })
    })
    try {
      if (statusCode !== 200 || !tempFilePath) throw new Error('Static download failed: ' + statusCode)
      await verify(tempFilePath, expected)
      return tempFilePath
    } catch (error) {
      if (tempFilePath) remove(tempFilePath)
      throw error
    }
  }

  async function readJson(name, expected) {
    const path = await download(name, expected)
    try {
      return JSON.parse(fs.readFileSync(path, 'utf8'))
    } finally {
      remove(path)
    }
  }

  function activate(version, commit) {
    const previous = upgrades.current()?.contentVersion || LEGACY_VERSION
    try {
      return { content: commit(), receiptPending: false }
    } catch (error) {
      // A05 may already have committed when the independent publication
      // receipt failed. Never report the previous version as active then.
      const content = upgrades.current()
      if (previous !== version && (content?.contentVersion || LEGACY_VERSION) === version) {
        return { content, receiptPending: true }
      }
      throw error
    }
  }

  async function update(release) {
    if (switching) throw new Error('Content switch already in progress')
    switching = true
    try {
      // Take a copy before the first await. The manifest, including the text
      // hash and every media hash, is pinned independently of the server.
      const pin = { ...release }
      checkFile(pin)
      const manifest = await readJson(pin.sha256 + '.manifest.json', pin)
      checkManifest(manifest, pin.contentVersion)
      const content = await readJson(manifest.text.sha256 + '.json', manifest.text)
      const snapshot = attachMedia(content, manifest)
      return activate(pin.contentVersion, () => upgrades.install(snapshot))
    } finally {
      switching = false
    }
  }

  function rollback(version) {
    if (switching) throw new Error('Content switch already in progress')
    return activate(version, () => upgrades.rollback(version))
  }

  async function loadMedia(name, file) {
    const path = platform.env.USER_DATA_PATH + '/english_nativer_media_v1_' + name
    const stage = path + '.pending'
    remove(stage) // Discard an interrupted copy from a previous session.
    let corrupt = false
    try {
      if (await matches(path, file)) return { path, cached: true }
      corrupt = true
    } catch {
      // A read failure alone does not prove the old file is corrupt.
    }
    const temporary = await download(name, file)
    try {
      fs.copyFileSync(temporary, stage)
      await verify(stage, file)
      if (corrupt) remove(path)
      fs.renameSync(stage, path)
      remove(temporary)
      return { path, cached: true }
    } catch {
      // Discard only our copy. The verified download remains usable now,
      // even when the user file directory is full.
      remove(stage)
      return { path: temporary, cached: false }
    }
  }

  async function media(version, table, id) {
    if (!['audio', 'images'].includes(table)) throw new Error('Invalid media table')
    const content = upgrades.readVersion(version)
    const asset = content[table].find(item => item.id === id)
    const file = asset && content.delivery?.find(row => row.path === asset.path)
    if (!file) throw new Error('Media unavailable for this version')
    const name = mediaName(file)
    if (!pendingMedia.has(name)) {
      pendingMedia.set(name, loadMedia(name, file).finally(() => pendingMedia.delete(name)))
    }
    return pendingMedia.get(name)
  }

  return { update, current: upgrades.current, rollback, media }
}

module.exports = { createStaticDelivery }
