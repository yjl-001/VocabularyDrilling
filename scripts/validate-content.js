const fs = require('node:fs')
const { validateContentPackage } = require('../lib/contentValidation')

function main([mode, file, ...extra]) {
  if (!['release', 'draft'].includes(mode) || !file || extra.length) {
    throw new Error('Usage: node scripts/validate-content.js <draft|release> <package.json|->')
  }
  const content = JSON.parse(fs.readFileSync(file === '-' ? 0 : file, 'utf8'))
  const { errors, warnings } = validateContentPackage(content, { mode })
  for (const warning of warnings) console.error('WARN ' + warning)
  for (const error of errors) console.error('ERROR ' + error)
  if (errors.length) throw new Error('Content ' + mode + ' blocked (' + errors.length + ' errors)')
  console.log('Content ' + mode + ' check passed: ' + content.contentVersion + ' (' + warnings.length + ' warnings)')
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
