#!/bin/bash
set -eu
unset CDPATH
cd -- "$(dirname "$0")"

# Terminal may omit Homebrew or NVM, or default to an older Node.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
for runtime in "$(command -v node || true)" \
  /opt/homebrew/{bin,opt/node@{24,22}/bin}/node \
  /usr/local/{bin,opt/node@{24,22}/bin}/node \
  "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin/node \
  /Applications/ChatGPT.app/Contents/Resources/node; do
  [[ -x "$runtime" ]] || continue
  version=$("$runtime" --version 2>/dev/null) || continue
  [[ "$version" =~ ^v([0-9]+)\.([0-9]+)\. ]] || continue
  major=${BASH_REMATCH[1]}
  minor=${BASH_REMATCH[2]}
  if (( major >= 24 || (major == 22 && minor >= 13) )); then
    exec "$runtime" launch.js
  fi
done

echo '找不到兼容的 Node.js，请安装 Node.js 22.13+ 或 24+，再双击本文件。' >&2
exit 1
