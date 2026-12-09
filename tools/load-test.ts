// How a server copes with many players: starts the built one (npm run build && npm run build:server first) and lets bots
// explore, fight and go deeper. Usage: npx tsx tools/load-test.ts [players] [seconds] [pve|pvp|coop] [address of a server]
// Give an address only for a server of your own; it needs GUESTS_PER_HOUR above the number of players.
import { type ChildProcess, fork, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { tileX, tileY } from "../src/game/actor";
import { act } from "../src/game/commands";
import { AutoExplore } from "../src/game/explore";
import { Connection, type Lobby } from "../src/net/client";
import type { NetGame } from "../src/net/mirror";
import type { Mode } from "../src/net/protocol";
import { pick } from "../src/rng";

/** What one player saw of it. */
interface Report { got: number; sent: number; secs: number; deepest: number; level: number; ping: number; deaths: number; drops: number; warps: number }
/** Players per process: they have work to do as well. */
const HANDS = 8;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Co-op: the rooms, by the number of the bot that opened them. */
const codes = new Map<number, string>();

class Bot {
  private token: string | null = null;
  private explore!: AutoExplore;
  private lobby?: Lobby;
  private last = performance.now();
  private asked = 0;
  private bored = 0;
  private dead = false;
  private warp = -1;
  private since?: { t: number; got: number; sent: number };
  private r: Report = { got: 0, sent: 0, secs: 0, deepest: 1, level: 1, ping: 0, deaths: 0, drops: 0, warps: 0 };
  readonly conn: Connection;

  constructor(url: string, readonly mode: Mode, readonly n: number) {
    const conn = this.conn = new Connection(url, { get: () => this.token, set: (t) => { this.token = t; } }, WebSocket as never);
    conn.on = {
      start: (g) => {
        this.explore = new AutoExplore(g);
        this.since ??= { t: performance.now(), got: this.socket?.bytesRead ?? 0, sent: this.socket?.bytesWritten ?? 0 };
      },
      ask: (m) => conn.send({ m: "say", id: m.id, v: pick(m.opts)?.value }),
      lobby: (m) => { this.lobby = m; },
      end: () => { this.r.deaths++; },
      no: (why) => console.log(`bot ${n}: ${why}`),
      status: (why) => { if (why && this.since) this.r.drops++; },
    };
    setInterval(() => this.frame(), 50);
  }

  private get socket(): Socket | undefined { return (this.conn as unknown as { ws?: { _socket?: Socket } }).ws?._socket; }

  private frame(): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), g = this.conn.game;
    this.last = now;
    if (this.conn.connected && !this.since && now > this.asked) { this.asked = now + 1000; this.enter(); }
    if (g?.level) {
      if (g.warp !== this.warp) { if (this.warp >= 0) this.r.warps++; this.warp = g.warp; }
      const dead = g.over === "dead";
      if (dead && !this.dead && !g.hardcore) this.r.deaths++;
      this.dead = dead;
      if (!g.over) {
        this.play(g, dt);
        this.r.deepest = Math.max(this.r.deepest, g.level.depth);
        this.r.level = g.player.xl;
      }
      g.update(dt);
    }
    this.conn.tick();
  }

  private enter(): void {
    const { conn, mode, lobby, n } = this, host = n % 4 === 0;
    const char = { name: `Bot ${n}`, species: pick(Object.keys(DATA.species)), job: pick(Object.keys(DATA.jobs)) };
    if (mode !== "coop") { this.asked += 5000; conn.send({ m: "play", mode, char }); }
    else if (!lobby) {
      if (host) conn.send({ m: "create", hardcore: false });
      else if (codes.has(n - (n % 4))) conn.send({ m: "enter", code: codes.get(n - (n % 4))! });
    } else {
      if (host) codes.set(n, lobby.code);
      if (!lobby.seats.find((s) => s.you)?.ready) { conn.send({ m: "pick", char }); conn.send({ m: "ready", on: true }); }
      else if (host && lobby.seats.length === 4 && lobby.seats.every((s) => s.ready)) conn.send({ m: "begin" });
    }
  }

  /** Fight what is near, otherwise explore, and go down sooner or later. */
  private play(g: NetGame, dt: number): void {
    const p = g.player, far = (m: { px: number; py: number }) => Math.hypot(m.px - p.px, m.py - p.py);
    const foe = g.visibleHostiles().sort((a, b) => far(a) - far(b))[0];
    if (foe && far(foe) < 9) {
      const d = far(foe) || 1, dx = (foe.px - p.px) / d, dy = (foe.py - p.py) / d;
      this.explore.stop();
      p.yaw = Math.atan2(-dx, -dy);
      g.updateAim(p.yaw);
      if (d > 1.1) g.movePlayer(dx, dy, dt);
      g.playerAttack();
      return;
    }
    if (!this.explore.active && (this.bored -= dt) < 0) {
      this.bored = 1 + Math.random();
      if (g.level.get(tileX(p), tileY(p)) === F.STAIRS_DOWN && Math.random() < 0.8) { act(g, { k: "stairs" }); return; }
      if (Math.random() < 0.6) this.explore.start();
      if (!this.explore.active) this.explore.start("down");
    }
    if (this.explore.active) this.explore.update(dt);
  }

  report(): Report {
    const s = this.since;
    return s ? { ...this.r, ping: this.conn.ping, got: (this.socket?.bytesRead ?? 0) - s.got, sent: (this.socket?.bytesWritten ?? 0) - s.sent, secs: (performance.now() - s.t) / 1000 } : this.r;
  }
}

async function bots(url: string, n: number, secs: number, mode: Mode): Promise<void> {
  const dir = new URL("../public/data/", import.meta.url);
  await loadData(undefined, async (f) => JSON.parse(readFileSync(new URL(`${f}.json`, dir), "utf8")));
  const all = Array.from({ length: n }, (_, i) => new Bot(url, mode, i));
  await sleep(secs * 1000);
  process.send!(all.map((b) => b.report()), () => process.exit(0));
}

async function main(): Promise<void> {
  const n = Number(process.argv[2] ?? 32), secs = Number(process.argv[3] ?? 120), mode = process.argv[4] ?? "pve";
  const keep = mkdtempSync(join(tmpdir(), "megacrawl-load-")), port = "8790", site = process.argv[5] ?? `http://127.0.0.1:${port}`;
  let server: ChildProcess | undefined;
  if (!process.argv[5]) server = spawn(process.execPath, ["server-dist/server.js"], { env: { ...process.env, PORT: port, DATA_DIR: keep, GUESTS_PER_HOUR: "100000", BACKUP_HOURS: "0" }, stdio: ["ignore", "ignore", "inherit"] });
  const health = async () => JSON.stringify(await (await fetch(`${site}/health`)).json());
  for (let i = 0; ; i++) { try { await health(); break; } catch (e) { if (i > 60) throw e; await sleep(250); } }
  const reports: Report[] = [], hands: Promise<void>[] = [];
  for (let i = 0; i < n; i += HANDS) {
    const h = fork(fileURLToPath(import.meta.url), [`${site.replace(/^http/, "ws")}/ws`, String(Math.min(HANDS, n - i)), String(secs), mode]);
    h.on("message", (r) => reports.push(...(r as Report[])));
    hands.push(new Promise((r) => h.on("exit", () => r())));
  }
  const watch = setInterval(() => void health().then(console.log, () => {}), 15_000);
  await Promise.all(hands);
  clearInterval(watch);
  const inside = reports.filter((r) => r.secs > 0), avg = (f: (r: Report) => number) => inside.reduce((s, r) => s + f(r), 0) / (inside.length || 1), sum = (f: (r: Report) => number) => inside.reduce((s, r) => s + f(r), 0);
  console.log(`${inside.length} of ${n} players got in (${mode}). Each, on average: ${(avg((r) => r.got / r.secs) / 1000).toFixed(1)} kB/s down, ${(avg((r) => r.sent / r.secs) / 1000).toFixed(1)} kB/s up, round trip ${avg((r) => r.ping).toFixed(0)} ms, ${avg((r) => r.warps).toFixed(1)} corrections and changes of level.`);
  console.log(`Deepest floor ${Math.max(...inside.map((r) => r.deepest))}, highest level ${Math.max(...inside.map((r) => r.level))}, ${sum((r) => r.deaths)} deaths, ${sum((r) => r.drops)} lost connections.`);
  if (server) { const gone = new Promise((r) => server!.on("exit", r)); server.kill(); await gone; }
  rmSync(keep, { recursive: true, force: true });
  process.exit(inside.length === n ? 0 : 1);
}

if (process.send) await bots(process.argv[2], Number(process.argv[3]), Number(process.argv[4]), process.argv[5] as Mode);
else await main();
