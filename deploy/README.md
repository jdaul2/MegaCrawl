# Putting MegaCrawl on the internet

One small Linux machine does everything: [Caddy](https://caddyserver.com) takes care of HTTPS, the game server behind it serves the website and runs the games, and everything worth keeping is in one SQLite file. These steps are for AWS Lightsail; any Ubuntu 24.04 machine will do.

## Once

1. **Machine.** In the [Lightsail console](https://lightsail.aws.amazon.com) create an instance: Linux, *OS only*, Ubuntu 24.04, the plan with 2 GB of memory (about $12 a month; check the current price). Pick the region nearest to your players. Under *Networking* attach a static IP (free while attached) and allow HTTPS (port 443) beside SSH and HTTP. Turn on automatic snapshots if you like; they cost a little extra.
2. **Domain.** At your registrar, add an `A` record for, say, `play.example.com` that points to the static IP. If the machine has an IPv6 address too, add an `AAAA` record and open the ports for IPv6 as well. HTTPS needs a domain. For a start, `203-0-113-7.sslip.io` is one for that address, free and without registering.
3. **Set up.** Download the SSH key from Lightsail, then:

   ```bash
   scp -i key.pem -r deploy ubuntu@203.0.113.7:
   ssh -i key.pem ubuntu@203.0.113.7 "sudo bash deploy/setup.sh play.example.com"
   ```

4. **First release**, from this folder on your own machine (in Git Bash on Windows):

   ```bash
   SSH_KEY=key.pem bash deploy/deploy.sh ubuntu@203.0.113.7
   ```

   Open `https://play.example.com`.

5. **Backups.** The server keeps a week of copies in `/var/lib/megacrawl/backups`, on the same disk. To have them elsewhere too, every six hours, set `BACKUP_TO` in `/etc/megacrawl.env`:
   * `BACKUP_TO=s3://bucket/megacrawl`: create a private bucket with a rule that deletes files after, say, 30 days, and an access key that may only `s3:PutObject` there. On the machine: `sudo snap install aws-cli --classic`, `sudo aws configure`.
   * `BACKUP_TO=user@host:folder`: any machine that accepts root's SSH key (and has been connected to once).

   Try it with `sudo systemctl start megacrawl-backup` and `journalctl -u megacrawl-backup`.

6. **Monitoring.** The machine restarts the server when it crashes or stops answering. To hear about it when the whole machine is gone, let a free service such as UptimeRobot look at `https://play.example.com/health`.

## On itch.io

itch.io can show the game, while this server runs the multiplayer modes:

```bash
python tools/build_itch.py wss://play.example.com/ws
```

Upload `megacrawl-itch.zip` to the project (kind *HTML*) and tick *This file will be played in the browser*. The server lets only its own page in unless told otherwise: give the site of itch.io's frame to `setup.sh` after the domain (`https://html-classic.itch.zone`), or add it to `ORIGINS` in `/etc/megacrawl.env` later, separated by a comma, and restart. After a release that changes what server and browser tell each other (`PROTOCOL`), upload a new build too.

## Later

| | |
|---|---|
| New version | `bash deploy/deploy.sh ubuntu@203.0.113.7`. Everything is saved, and players are back after a few seconds. Public dungeons begin anew; characters and private rooms are kept. |
| Back to an older one | `sudo /opt/megacrawl/bin/activate.sh <name>`, with a name from `ls /opt/megacrawl/releases` (the last five are kept) |
| What is going on | `journalctl -u megacrawl -f`: a line a minute while anybody is there. `curl localhost:8787/health` shows the same. |
| Is it fast enough? | `stepMs` in there: each step must stay well below 50. `late` counts the times the game had to wait. |
| Settings | `/etc/megacrawl.env`, see the top of `server/index.ts`; then `sudo systemctl restart megacrawl` |

**Restoring a backup:** `sudo systemctl stop megacrawl`, unpack the copy with `gunzip`, put it in place of `/var/lib/megacrawl/megacrawl.db`, delete `megacrawl.db-wal` and `megacrawl.db-shm` beside it, `sudo chown megacrawl: /var/lib/megacrawl/megacrawl.db`, `sudo systemctl start megacrawl`.

## Good to know

* **Players are guests.** A secret in the browser says who they are: whoever clears the browser's data loses their online characters, and they can't move to another browser yet. The `accounts` table has room for a login.
* **The licence.** Dungeon Crawl is GPL, and so is this game. Sending it to people's browsers is distributing it, so you have to offer them the source, for example with a link to a public repository.
* **Growing.** A Lightsail machine may use only part of its processor all the time (see its *Metrics* tab for the share of the plan) and saves up the rest for busy moments. When it sits above that line for hours, take the next plan: make a snapshot, create a bigger instance from it, and attach the static IP to that. One machine holds one world of rooms; more machines would need a common place to find rooms, which isn't there.
