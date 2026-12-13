// Recordings of play (.dem files): /record, /stop and /replay (cheats.ts, ui/demos.ts). What is recorded is what a spectator would
// be sent (view.ts), thirty times a second, so a replay is watching the game again over the player's shoulder (mirror.ts): the
// same view, the same menus opened, the same sounds and messages. A file is gzipped lines: first who and what, then [time, snapshot].
import { idb } from "../game/save";
import type { Game } from "../game/game";
import type { Level } from "../dungeon/level";
import { RULES } from "../game/world";
import { absDepth } from "../dungeon/population";
import { itemName } from "../game/items";
import type { Monster } from "../game/monster";
import { BUILD } from "../version";
import { NetGame } from "./mirror";
import type { Snap, ToClient } from "./protocol";
import { View } from "./view";

const KIND = "megacrawl-demo", VERSION = 1;
/** Snapshots a second. */
const RATE = 30;
/** A gap longer than this (the window was hidden, say) is played as this long. */
const MOST_GAP = 0.25;
/** How many recordings are kept in the browser; each is also downloaded as a file. */
const KEEP = 10;

/** Moments shown on a replay's time track. */
export type MarkKind = "stairs" | "artefact" | "unique" | "rune" | "orb" | "death";
export interface Mark { t: number; k: MarkKind; label: string }

export interface DemoHeader { kind: typeof KIND; v: number; build: string; made: number; title: string; start: Extract<ToClient, { m: "start" }> }
/** A recording kept in the browser. */
export interface DemoRecord { id: string; title: string; made: number; secs: number; size: number; build: string; blob: Blob }

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const HOOKS = ["said", "sfx", "heard", "swing", "pickedUp", "read"] as const;
type Hooked = Pick<Game["hooks"], (typeof HOOKS)[number]>;

/** Lines into a gzipped file, its size known as it grows. */
class Sink {
  private chunks: Uint8Array<ArrayBuffer>[] = [];
  private writer?: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>;
  private drained: Promise<void> = Promise.resolve();
  private enc = new TextEncoder();
  /** Bytes of the file so far; gzip gives them out in bursts, so it runs a little behind. */
  size = 0;

  constructor() {
    if (typeof CompressionStream === "undefined") return;
    const cs = new CompressionStream("gzip"), r = cs.readable.getReader();
    this.writer = cs.writable.getWriter();
    this.drained = (async () => {
      for (;;) {
        const { value, done } = await r.read();
        if (done) return;
        this.chunks.push(value as Uint8Array<ArrayBuffer>);
        this.size += value.byteLength;
      }
    })();
  }

  write(line: string): void {
    const b = this.enc.encode(`${line}\n`);
    if (this.writer) void this.writer.write(b);
    else { this.chunks.push(b); this.size += b.byteLength; }
  }

  async close(): Promise<Blob> {
    if (this.writer) { await this.writer.close(); await this.drained; }
    return new Blob(this.chunks, { type: "application/octet-stream" });
  }
}

/** Recording a game played here. `frame` is called every frame; `stop` gives the file. */
export class Recorder {
  readonly header: DemoHeader;
  private main: View;
  private fan: View;
  private before: Hooked;
  private shopWas: Game["hooks"]["openShop"];
  private sink = new Sink();
  private n = 0;
  private warp = 1;
  private at: [number, number, Level | undefined] = [0, 0, undefined];
  private clock = 0;
  private next = 0;
  private stopped = false;
  /** What is told on the time track: the floor you were on, the artefacts you had, runes, the Orb, whether you were dead. */
  private was: { level: Level; arts: Set<number>; runes: number; orb: boolean; dead: boolean };
  private heardWas: Game["hooks"]["sfx"];

  /** `limit`: bytes the file may grow to. */
  constructor(readonly g: Game, readonly limit: number) {
    const p = g.player, h = g.hooks;
    this.header = {
      kind: KIND, v: VERSION, build: BUILD.version, made: Date.now(), title: `${p.playerName} the ${p.species.name} ${p.job.name}, level ${p.xl}, ${g.placeName()}`,
      start: {
        m: "start", watch: "replay", mode: "coop", code: "", uid: p.uid, rules: { ...RULES.coop, hardcore: !!g.hardcore },
        char: { name: p.playerName, species: p.species.id, job: p.job.id, bar: p.actionBar, sel: p.actionSel, seen: [...p.barSeen] },
      },
    };
    this.sink.write(JSON.stringify(this.header));
    // The view takes the game's hooks to hear what happens; what was there before still hears it too.
    this.before = Object.fromEntries(HOOKS.map((k) => [k, h[k]])) as Hooked;
    this.main = new View(g);
    const mine = Object.fromEntries(HOOKS.map((k) => [k, h[k]])) as Hooked;
    for (const k of HOOKS) {
      const a = mine[k] as ((...x: unknown[]) => void) | undefined, b = this.before[k] as ((...x: unknown[]) => void) | undefined;
      (h as Record<string, unknown>)[k] = (...x: unknown[]) => { a?.(...x); b?.(...x); };
    }
    // A shop opened is shown with what it sells, as the server shows a spectator the shop the player is in (server/member.ts).
    this.shopWas = h.openShop;
    h.openShop = (shop) => { this.main.shop = shop; this.shopWas?.(shop); };
    // Recorded as a spectator sees it: with the menus that are open, and where the player looks up or down.
    this.fan = new View(g, this.main);
    this.was = { level: g.level, arts: new Set(p.inventory.filter((i) => i.art).map((i) => i.uid)), runes: p.runes.length, orb: p.hasOrb, dead: g.over === "dead" };
    // Named monsters killed, by you or those on your side.
    this.heardWas = h.sfx;
    h.sfx = (e) => {
      const d = e as unknown as { k: string; m?: Monster; src?: { team?: string } | null };
      if (d.k === "monDie" && d.m && (d.m.def.unique || d.m.customName) && d.m.team !== "player" && (d.src === p || d.src?.team === "player")) this.mark("unique", `Killed ${d.m.name(true)}`);
      this.heardWas?.(e);
    };
  }

  private mark(k: MarkKind, label: string): void {
    this.sink.write(JSON.stringify(["m", r3(this.clock), k, label]));
  }

  /** Whatever has happened since the last frame that goes on the time track. */
  private moments(): void {
    const g = this.g, p = g.player, w = this.was;
    if (g.level !== w.level) {
      const from = absDepth(w.level.branch, w.level.depth), to = absDepth(g.level.branch, g.level.depth);
      if (g.level.key !== w.level.key) this.mark("stairs", `${to > from ? "Down to" : to < from ? "Up to" : "To"} ${g.placeName()}`);
      w.level = g.level;
    }
    for (const it of p.inventory) if (it.art && !w.arts.has(it.uid)) { w.arts.add(it.uid); this.mark("artefact", itemName(it, { article: true })); }
    if (p.runes.length > w.runes) this.mark("rune", `The ${p.runes[p.runes.length - 1]} rune`);
    w.runes = p.runes.length;
    if (p.hasOrb && !w.orb) this.mark("orb", "The Orb of Zot");
    w.orb = p.hasOrb;
    const dead = g.over === "dead";
    if (dead && !w.dead) this.mark("death", `Died${p.deathCause ? `, killed by ${p.deathCause}` : ""}`);
    w.dead = dead;
  }

  /** Seconds recorded. */
  get secs(): number { return this.clock; }
  get size(): number { return this.sink.size; }
  get full(): boolean { return this.sink.size >= this.limit; }

  /** `dt`: seconds since the last frame. */
  frame(dt: number): void {
    if (this.stopped) return;
    this.clock += Math.min(MOST_GAP, Math.max(0, dt));
    this.moments();
    if (this.clock < this.next) return;
    this.next = Math.max(this.next + 1 / RATE, this.clock);
    const g = this.g, p = g.player;
    // Put somewhere else, not walked there: the replay jumps rather than glides.
    if (this.at[2] !== g.level || Math.hypot(p.px - this.at[0], p.py - this.at[1]) > 1) this.warp++;
    this.at = [p.px, p.py, g.level];
    const s = g.world.run(g, () => this.fan.snap(this.warp, ++this.n));
    this.sink.write(JSON.stringify([r3(this.clock), s]));
  }

  /** The end of it: the game's hooks as they were, and the file. */
  async stop(): Promise<DemoRecord> {
    this.stopped = true;
    this.fan.leave();
    for (const k of HOOKS) (this.g.hooks as Record<string, unknown>)[k] = this.before[k];
    this.g.hooks.openShop = this.shopWas;
    const blob = await this.sink.close();
    return { id: `demo:${this.header.made}`, title: this.header.title, made: this.header.made, secs: r3(this.clock), size: blob.size, build: this.header.build, blob };
  }
}

// ------------------------------------------------------------------ playing back

/** What is in a file: who and what, and the lines of [time, snapshot], each read only when it is played. */
export async function readDemo(blob: Blob): Promise<{ header: DemoHeader; lines: string[] }> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  const text = gz ? await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text() : await blob.text();
  const lines = text.split("\n").filter((l) => l.length);
  let header: DemoHeader | undefined;
  try { header = JSON.parse(lines[0] ?? "") as DemoHeader; } catch { /* not one */ }
  if (header?.kind !== KIND || !header.start) throw new Error("That isn't a MegaCrawl recording.");
  if (header.v > VERSION) throw new Error("That recording was made by a newer version of the game.");
  return { header, lines: lines.slice(1) };
}

/** The hooks that are quiet while a replay goes quickly to another moment: nothing on the way is heard or shown. */
const QUIET = ["sfx", "vfx", "swing", "levelChanged", "featChanged", "pickedUp", "read"] as const;

/** Plays the lines into a game that only looks on; can go to any moment, and faster or slower. */
export class Replayer {
  /** Seconds into the recording. */
  clock = 0;
  paused = false;
  /** How fast it plays: 1 as it was. */
  speed = 1;
  readonly secs: number;
  readonly marks: Mark[] = [];
  private times: number[] = [];
  private snaps: string[] = [];
  private i = 0;

  constructor(readonly g: NetGame, readonly header: DemoHeader, lines: string[]) {
    for (const l of lines) {
      if (l.startsWith('["m"')) { const [, t, k, label] = JSON.parse(l) as [string, number, MarkKind, string]; this.marks.push({ t, k, label }); continue; }
      this.times.push(parseFloat(l.slice(1)));
      this.snaps.push(l);
    }
    this.secs = this.times.length ? this.times[this.times.length - 1] : 0;
  }

  /** The game, already on the first floor of the recording, as a spectator's is when its screen is made. */
  static start(header: DemoHeader, lines: string[]): Replayer {
    const r = new Replayer(NetGame.start(header.start, () => { /* nothing can be done in a replay */ }), header, lines);
    // The first snapshot has the floor in it, and comes a frame after the recording began.
    r.clock = r.times[0] ?? 0;
    r.play();
    if (!r.g.level) throw new Error("it has no floor to begin on");
    return r;
  }

  get done(): boolean { return this.i >= this.snaps.length; }
  /** Where it begins: the first snapshot. */
  get begins(): number { return this.times[0] ?? 0; }

  frame(dt: number): void {
    if (this.paused || this.done) return;
    this.clock += Math.min(MOST_GAP, Math.max(0, dt)) * this.speed;
    this.play();
  }

  private play(): void {
    while (this.i < this.snaps.length && this.times[this.i] <= this.clock) {
      const [, s] = JSON.parse(this.snaps[this.i++]) as [number, Snap];
      this.g.apply(s);
    }
  }

  /** To that moment: forward by playing quickly, back by starting again and playing quickly up to it. */
  seek(t: number): void {
    const g = this.g, h = g.hooks as Record<string, unknown>;
    t = Math.max(this.begins, Math.min(this.secs, t));
    const heard = Object.fromEntries(QUIET.map((k) => [k, h[k]])), menu = g.onMenu, shop = g.onShop, was = g.level;
    for (const k of QUIET) h[k] = undefined;
    g.onMenu = g.onShop = undefined;
    try {
      if (t < this.clock) { g.rewind(this.header.start); this.i = 0; }
      this.clock = t;
      this.play();
      // What was flying or flashing on the way is over; those who were walking are where they were going.
      if (g.floor) g.floor.effects.length = 0;
      g.update(0.5);
    } finally {
      Object.assign(h, heard);
      g.onMenu = menu;
      g.onShop = shop;
    }
    if (g.level !== was) g.hooks.levelChanged?.();
    else g.hooks.featChanged?.();
    g.onMenu?.(g.menu);
  }
}

// ------------------------------------------------------------------ kept in the browser, and as files

export async function keepDemo(d: DemoRecord): Promise<void> {
  await idb("readwrite", (s) => s.put(d, d.id));
  const old = (await listDemos()).slice(KEEP);
  for (const o of old) await idb("readwrite", (s) => s.delete(o.id));
}

/** The newest first. */
export async function listDemos(): Promise<DemoRecord[]> {
  const keys = await idb<IDBValidKey[]>("readonly", (s) => s.getAllKeys());
  const out: DemoRecord[] = [];
  for (const k of keys) if (typeof k === "string" && k.startsWith("demo:")) {
    const d = await idb<DemoRecord | undefined>("readonly", (s) => s.get(k));
    if (d) out.push(d);
  }
  return out.sort((a, b) => b.made - a.made);
}

export async function deleteDemo(id: string): Promise<void> {
  await idb("readwrite", (s) => s.delete(id));
}

export async function getDemo(id: string): Promise<DemoRecord | undefined> {
  return idb<DemoRecord | undefined>("readonly", (s) => s.get(id));
}

/** A name for the file: the character and when. */
export function demoFileName(d: DemoRecord): string {
  const t = new Date(d.made), two = (n: number) => String(n).padStart(2, "0");
  const who = d.title.split(" the ")[0].replace(/[^\w-]+/g, "_").slice(0, 24) || "megacrawl";
  return `megacrawl-${who}-${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}.dem`;
}

/** Which recording the page plays when it is loaded again. */
const PENDING = "megacrawl-replay";
export function setPendingReplay(id: string | null): void {
  try { if (id) sessionStorage.setItem(PENDING, id); else sessionStorage.removeItem(PENDING); } catch { /* can't be kept */ }
}
export function takePendingReplay(): string | null {
  try { const id = sessionStorage.getItem(PENDING); sessionStorage.removeItem(PENDING); return id; } catch { return null; }
}

export const timeText = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
export const sizeText = (bytes: number) => bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
