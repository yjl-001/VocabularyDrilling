// The host and object names are chosen locally. Neither a media source path
// nor any learning data is ever interpolated into a download URL.
function checkFile(file) {
  if (!Number.isSafeInteger(file?.bytes) || file.bytes <= 0 ||
      typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) {
    throw new Error('Invalid static file size or SHA-256')
  }
}

function mediaName(file) {
  checkFile(file)
  const extension = file.path.match(/\.(?:mp3|m4a|aac|wav|ogg|flac|webp|jpe?g|png|gif)$/i)
  if (!extension) throw new Error('Invalid media extension: ' + file.path)
  return file.sha256 + extension[0].toLowerCase()
}

function checkManifest(manifest, version) {
  if (manifest?.format !== 1 || !Array.isArray(manifest.media) ||
      typeof version !== 'string' || !version.trim() || manifest.contentVersion !== version) {
    throw new Error('Invalid static manifest or content version')
  }
  checkFile(manifest.text)
}

// Multiple reviewed examples can refer to the same word recording. Store one
// descriptor per distinct path in the versioned A05 snapshot, alongside text.
function attachMedia(content, manifest) {
  checkManifest(manifest, content.contentVersion)
  if (content.delivery !== undefined) throw new Error('Reserved delivery field')
  const files = new Map()
  const delivery = manifest.media.map(({ path, bytes, sha256 }) => {
    if (files.has(path)) throw new Error('Duplicate media: ' + path)
    const file = { path, bytes, sha256 }
    mediaName(file)
    files.set(path, file)
    return file
  })
  const assets = [...content.audio, ...content.images]
  for (const asset of assets) {
    const file = files.get(asset.path)
    if (!file || (asset.bytes !== undefined && file.bytes !== asset.bytes) ||
        (asset.sha256 !== undefined && file.sha256 !== asset.sha256)) {
      throw new Error('Missing or mismatched media: ' + asset.path)
    }
  }
  if (new Set(assets.map(item => item.path)).size !== files.size) throw new Error('Unbound media')
  return { ...content, delivery }
}

module.exports = { checkFile, mediaName, checkManifest, attachMedia }
