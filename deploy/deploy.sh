#!/bin/bash
# Builds the game and puts it on the server: bash deploy/deploy.sh ubuntu@203.0.113.7
# Whoever is playing is back in a few seconds; everything is saved first. SSH_KEY: a key file, if it isn't the usual one.
set -euo pipefail
to=${1:?Usage: bash deploy/deploy.sh <user>@<address>}
cd "$(dirname "$0")/.."
ssh=(ssh)
[ -n "${SSH_KEY:-}" ] && ssh+=(-i "$SSH_KEY")

npm run build
npm run build:server
release=$(date -u +%Y%m%d-%H%M%S)
tar -czf - dist server-dist package.json package-lock.json | "${ssh[@]}" "$to" "sudo mkdir -p /opt/megacrawl/releases/$release && sudo tar -xzf - --no-same-owner -C /opt/megacrawl/releases/$release"
"${ssh[@]}" "$to" "sudo /opt/megacrawl/bin/activate.sh $release"
