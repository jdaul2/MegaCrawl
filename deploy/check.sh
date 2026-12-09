#!/bin/bash
# Every minute: restarts the server if it has stopped answering.
[ -e /opt/megacrawl/current ] || exit 0
systemctl is-active -q megacrawl || exit 0
for _ in 1 2 3; do
  curl -fsS -m 5 -o /dev/null http://127.0.0.1:8787/health && exit 0
  sleep 5
done
echo "The server doesn't answer: restarting it."
systemctl restart megacrawl
