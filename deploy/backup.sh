#!/bin/bash
# Takes a copy of the database off this machine, while the server runs. BACKUP_TO in /etc/megacrawl.env says where to:
# s3://bucket/folder (needs the aws command line), or user@host:folder (scp, with root's SSH key).
set -euo pipefail
if [ -z "${BACKUP_TO:-}" ]; then echo "BACKUP_TO isn't set in /etc/megacrawl.env: no copy off this machine."; exit 0; fi
db=${DATA_DIR:-/var/lib/megacrawl}/megacrawl.db
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
file=$tmp/megacrawl-$(date -u +%Y%m%d-%H%M).db
sqlite3 "$db" ".timeout 10000" ".backup '$file'"
[ "$(sqlite3 "$file" 'PRAGMA integrity_check')" = ok ] || { echo "The copy is damaged."; exit 1; }
gzip "$file"
case $BACKUP_TO in
  s3://*) aws s3 cp --only-show-errors "$file.gz" "${BACKUP_TO%/}/" ;;
  *) scp -q -o BatchMode=yes "$file.gz" "${BACKUP_TO%/}/" ;;
esac
echo "Copied $(basename "$file.gz") ($(stat -c %s "$file.gz") bytes) to $BACKUP_TO."
