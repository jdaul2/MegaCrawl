#!/bin/bash
# On the server: run the release with this name (see /opt/megacrawl/releases). Goes back to the last one if it doesn't start.
set -euo pipefail
cd /opt/megacrawl
release=${1:?Usage: sudo activate.sh <release>}
[ -d "releases/$release" ] || { echo "There is no release $release. There are: $(ls releases | tr '\n' ' ')"; exit 1; }
before=$(readlink current || true)

[ -d "releases/$release/node_modules" ] || (cd "releases/$release" && npm ci --omit=dev --no-audit --no-fund)

start() {
  ln -sfn "$1" current.new && mv -T current.new current
  systemctl restart megacrawl
  for _ in $(seq 30); do
    sleep 1
    curl -fsS -m 2 http://127.0.0.1:8787/health && echo && return 0
  done 2>/dev/null
  return 1
}

if ! start "releases/$release"; then
  echo "Release $release doesn't start:"
  journalctl -u megacrawl -n 20 --no-pager || true
  if [ -n "$before" ] && [ "$before" != "releases/$release" ]; then echo "Going back to $before."; start "$before"; fi
  exit 1
fi
echo "Release $release is running."
# Keep the last five, and whatever is in use.
ls releases | sort | head -n -5 | while read -r old; do [ "$old" = "$release" ] || rm -rf "releases/$old"; done
