#!/bin/bash
set -eu
cd -- "$(dirname "$0")"

# Finder may start Terminal without the interactive shell's PATH.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null; then
  for runtime in /opt/homebrew/opt/node@{24,22}/bin /usr/local/opt/node@{24,22}/bin "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin; do
    if [[ -x "$runtime/node" ]]; then
      export PATH="$runtime:$PATH"
      break
    fi
  done
fi
if ! command -v node >/dev/null; then
  echo '找不到 Node.js，请安装 Node.js 22.13+ 或 24+，再双击本文件。' >&2
  exit 1
fi

exec node launch.js
