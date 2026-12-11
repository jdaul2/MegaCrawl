// One person in a room: their connection, what they have asked for, and the walk between where they are and where their
// browser says they are.
import type { Acoustics, Way } from "../src/audio/acoustics";
import type { Level } from "../src/dungeon/level";
import { acquirementOffer } from "../src/game/acquire";
import { Bot } from "../src/game/bot";
import { type Cmd, TAKES_TIME, runCommand } from "../src/game/commands";
import type { Game } from "../src/game/game";
import { rampageFactor } from "../src/game/gear";
import { inCombat } from "../src/game/social";
import type { NewChar, ToClient } from "../src/net/protocol";
import { View } from "../src/net/view";
import { isBot, newId } from "./db";

export interface Link {
  send(m: ToClient): void;
  /** Whether they want to hear voices, and one of them. */
  hears: boolean;
  voice(d: Uint8Array): void;
  /** Nobody may watch them play. */
  shy: boolean;
}

/** Time to walk that can be saved up: enough to smooth out a bumpy connection. */
const STRIDE = 0.45, HASTE = 1.12;
/** How far apart the two may be, and for how long. */
const ADRIFT = 0.8, ASTRAY = 0.3, ASTRAY_SECS = 0.6;
const QUEUE = 4;
/** Snapshots that may be under way: about two seconds of them. */
const AHEAD = 20;

/** Somebody who looks on. They see what the player sees, but hear and read nothing of what people say to each other. */
export class Watcher {
  readonly g: Game;
  private view: View;
  private sent = 0;
  private got = 0;

  constructor(readonly link: Link, readonly of: Member) {
    this.g = of.g!;
    this.view = new View(this.g, of.view);
  }

  arrived(n: unknown): void { if (typeof n === "number" && n > this.got && n <= this.sent) this.got = n; }

  tell(): void {
    if (this.sent - this.got > AHEAD) return;
    this.link.send({ m: "s", s: this.g.world.run(this.g, () => this.view.snap(this.of.warped, ++this.sent)) });
  }

  stop(): void { this.view.leave(); }
}

export class Member {
  /** For those who want to watch them. */
  readonly tag = newId();
  link?: Link;
  /** Co-op, before the game begins. */
  pick?: NewChar;
  ready = false;
  g?: Game;
  view?: View;
  /** Public modes: the character's record. */
  charId = "";
  /** When the connection was lost, and when they died (world time). */
  awayAt?: number;
  /** They left on purpose. */
  quit = false;
  diedAt?: number;
  /** Their end has been told. */
  ended = false;
  soon = false;
  /** How their voice spreads, as of a moment ago. */
  carries?: { at: number; level: Level; by: Acoustics; to: Map<number, Way> };
  private path: [number, number][] = [];
  private stride = STRIDE;
  private warp = 1;
  private at: [number, number, unknown] = [0, 0, null];
  private astray = 0;
  private queue: { c: Cmd; until: number }[] = [];
  private prompts = new Map<number, { opts: string[]; cb: (v: string | undefined) => void }>();
  private promptId = 0;
  private after: ToClient[] = [];
  /** Snapshots sent, and how many of them have arrived. */
  private sent = 0;
  private got = 0;

  constructor(readonly account: string, public name: string) {}

  send(m: ToClient): void { this.link?.send(m); }
  get warped(): number { return this.warp; }

  /** Their character is in the world. */
  play(g: Game): void {
    this.g = g;
    this.name = g.player.playerName;
    this.diedAt = undefined;
    this.ended = false;
    this.view = new View(g);
    this.path = [];
    this.queue = [];
    this.at = [g.player.px, g.player.py, g.level];
    if (isBot(this.account)) { g.bot = new Bot(g, this.account); return; }
    g.hooks.choose = (title, opts, cb) => {
      const id = ++this.promptId;
      this.prompts.clear();
      this.prompts.set(id, { opts: opts.map((o) => o.value), cb });
      this.after.push({ m: "ask", id, title, opts });
    };
    g.hooks.askTarget = (kind, scroll) => {
      if (kind === "acquirement") acquirementOffer(g.player);
      this.after.push({ m: "target", kind, scroll: scroll?.uid });
    };
    g.hooks.openShop = (shop) => { this.view!.shop = shop; this.after.push({ m: "shop", shop }); };
    g.hooks.openAltar = (god) => this.after.push({ m: "altar", god });
    g.hooks.openWaypoints = () => this.after.push({ m: "waypoints" });
  }

  /** A new page shows the game: tell it everything. */
  show(): void {
    this.view?.reset();
    this.got = this.sent;
    this.path = [];
    this.warp++;
    this.soon = true;
  }

  // ------------------------------------------------------------------ what they ask for

  arrived(n: unknown): void { if (typeof n === "number" && n > this.got && n <= this.sent) this.got = n; }

  moveTo(a: readonly number[]): void {
    const g = this.g;
    if (!g || a.length !== 5 || !a.every(Number.isFinite) || a[4] !== this.warp) return;
    g.player.yaw = Math.atan2(Math.sin(a[2]), Math.cos(a[2]));
    g.player.pitch = Math.max(-1.4, Math.min(1.4, a[3]));
    this.path.push([a[0], a[1]]);
    // Whoever is too far behind cuts the corner.
    if (this.path.length > 12) this.path.splice(0, this.path.length - 12);
  }

  command(c: Cmd, now: number): void {
    if (!this.g || this.g.over) return;
    // Swinging is asked for again and again: once is enough.
    if (c.k === "attack" && this.queue.some((q) => q.c.k === "attack")) return;
    if (TAKES_TIME.has(c.k)) {
      if (this.queue.length < QUEUE) this.queue.push({ c, until: now + (c.k === "attack" ? 0.35 : 2.5) });
    } else this.do(c);
  }

  private do(c: Cmd): void {
    const g = this.g!;
    g.world.run(g, () => runCommand(g, c));
    this.view!.hurry = this.soon = true;
  }

  answer(id: number, v: string | undefined): void {
    const q = this.prompts.get(id), g = this.g;
    this.prompts.delete(id);
    if (!q || !g || g.over || (v !== undefined && !q.opts.includes(v))) return;
    g.world.run(g, () => q.cb(v));
    this.view!.hurry = this.soon = true;
  }

  // ------------------------------------------------------------------ each step

  /** Before the world moves on: walk, and do what has been waiting for its turn. */
  step(dt: number): void {
    const g = this.g;
    if (!g || g.over) { this.queue = []; this.path = []; return; }
    const p = g.player;
    // Blinked, thrown, teleported or on another level: the browser has to follow.
    if (this.at[2] !== g.level || Math.hypot(p.px - this.at[0], p.py - this.at[1]) > 0.45) { this.warp++; this.path = []; this.soon = true; }
    g.world.run(g, () => {
      g.updateAim(p.yaw);
      if (g.bot) g.bot.update(dt);
      else this.walk(g, dt);
    });
    while (this.queue.length) {
      const q = this.queue[0];
      if (p.attackCooldown > 0.001 || g.casting) { if (g.time < q.until) break; this.queue.shift(); continue; }
      this.queue.shift();
      this.do(q.c);
      if (g.over || this.g !== g) break;
    }
    const s = this.view!.shop;
    if (s && Math.hypot(s.x + 0.5 - p.px, s.y + 0.5 - p.py) > 2.2) this.view!.shop = undefined;
    this.at = [p.px, p.py, g.level];
  }

  private walk(g: Game, dt: number): void {
    const p = g.player, level = g.level;
    this.stride = Math.min(STRIDE, this.stride + dt * HASTE);
    let last: [number, number] | undefined;
    while (this.path.length) {
      const to = (last = this.path[0]), dx = to[0] - p.px, dy = to[1] - p.py, d = Math.hypot(dx, dy);
      if (d < 0.002) { this.path.shift(); continue; }
      if (this.stride <= 0.001) break;
      const speed = Math.max(0.1, g.playerSpeedTiles() * rampageFactor(g, dx / d, dy / d)), t = Math.min(this.stride, d / speed), x = p.px, y = p.py;
      if (g.sitting) { this.path = []; break; }
      if (["paralysed", "lignified", "netted", "immotile", "entangled", "bound", "passwall", "fortress_lock"].some((s) => (p.status.get(s) ?? 0) > 0)) { this.path = []; break; }
      g.walk(dx / d, dy / d, t);
      this.stride -= t;
      if (g.level !== level || Math.hypot(p.px - x, p.py - y) > 1.5) { this.warp++; this.path = []; this.soon = true; return; }
      // There, or as near as it gets: something may be in the way here that isn't there.
      if (t >= d / speed - 1e-6 || Math.hypot(p.px - x, p.py - y) < d * 0.1) this.path.shift();
    }
    if (!last) return;
    const off = Math.hypot(last[0] - p.px, last[1] - p.py);
    this.astray = off > ASTRAY && !this.path.length ? this.astray + dt : 0;
    if ((off > ADRIFT && !this.path.length) || off > 3 || this.astray > ASTRAY_SECS) { this.warp++; this.path = []; this.astray = 0; this.soon = true; }
  }

  /** After the world has moved on: tell them. */
  tell(): void {
    const g = this.g, v = this.view;
    // Too much is still on its way: better late news than old news.
    if (!g || !v || !this.link || this.sent - this.got > AHEAD) return;
    const p = g.player;
    if (this.at[2] !== g.level || Math.hypot(p.px - this.at[0], p.py - this.at[1]) > 0.45) { this.warp++; this.path = []; this.at = [p.px, p.py, g.level]; }
    this.soon = false;
    const s = g.world.run(g, () => v.snap(this.warp, ++this.sent));
    this.send({ m: "s", s });
    for (const m of this.after.splice(0)) this.send(m);
  }

  get fighting(): boolean { const g = this.g; return !!g && !g.over && g.world.run(g, () => inCombat(g)); }
}
