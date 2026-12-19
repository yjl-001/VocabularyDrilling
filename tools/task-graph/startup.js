const fs = require('node:fs')
const { createHash } = require('node:crypto')

// Identify this checkout without sending its absolute path to the browser.
const workspace = createHash('sha256').update(fs.realpathSync(__dirname)).digest('hex')

function graphPort() {
  const port = process.env.PORT ?? '4178'
  if (!/^[0-9]+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('PORT 必须是 1 到 65535 之间的十进制整数')
  }
  return Number(port)
}

function starting(res) {
  res.writeHead(503, {
    'X-Task-Graph': 'starting', 'X-Task-Graph-Workspace': workspace,
    'Cache-Control': 'no-store', Connection: 'close'
  }).end()
}

module.exports = { workspace, graphPort, starting }
