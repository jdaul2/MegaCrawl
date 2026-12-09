#!/bin/bash
# Once, on a new Ubuntu 24.04 machine: sudo bash setup.sh play.example.com
# More sites whose pages may connect (itch.io) can follow the domain. Running it again does no harm.
set -euo pipefail
domain=${1:?Usage: sudo bash setup.sh <domain>}
shift
origins=https://$domain
for o in "$@"; do origins+=",$o"; done
cd "$(dirname "$0")"
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y curl gnupg ca-certificates sqlite3 unattended-upgrades debian-keyring debian-archive-keyring apt-transport-https
if [ ! -f /usr/share/keyrings/nodesource.gpg ]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor -o /usr/share/keyrings/nodesource.gpg
  echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
fi
if [ ! -f /usr/share/keyrings/caddy.gpg ]; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy.gpg
  echo "deb [signed-by=/usr/share/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy.list
fi
apt-get update
apt-get install -y nodejs caddy

# Some room to breathe while packages are installed.
if [ ! -f /swapfile ] && [ -z "${NO_SWAP:-}" ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

id megacrawl >/dev/null 2>&1 || useradd --system --home /var/lib/megacrawl --shell /usr/sbin/nologin megacrawl
install -d /opt/megacrawl/releases /opt/megacrawl/bin
install -d -o megacrawl -g megacrawl -m 750 /var/lib/megacrawl
install -m 755 backup.sh check.sh activate.sh /opt/megacrawl/bin/
[ -f /etc/megacrawl.env ] || { echo "ORIGINS=$origins" > /etc/megacrawl.env; echo "# BACKUP_TO=s3://your-bucket/megacrawl" >> /etc/megacrawl.env; chmod 600 /etc/megacrawl.env; }
install -m 644 megacrawl.service megacrawl-backup.service megacrawl-backup.timer megacrawl-check.service megacrawl-check.timer /etc/systemd/system/
sed "s/^DOMAIN /$domain /" Caddyfile > /etc/caddy/Caddyfile
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=300M\n' > /etc/systemd/journald.conf.d/megacrawl.conf

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable megacrawl.service
  systemctl enable --now megacrawl-backup.timer megacrawl-check.timer
  systemctl restart systemd-journald
  systemctl reload-or-restart caddy
fi
echo "Ready. Now, on your own machine: bash deploy/deploy.sh <user>@<address>"
