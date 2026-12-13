// Recordings of play (.dem files): /record, /stop and /replay (cheats.ts, ui/demos.ts). What is recorded is what a spectator would
// be sent (view.ts), thirty times a second, so a replay is watching the game again over the player's shoulder (mirror.ts): the
// same view, the same menus opened, the same sounds and messages. A file is gzipped lines: first who and what, then [time, snapshot],
// with ["m", time, kind, label] for the time track and, every half minute and on each new floor, ["k", time, save]: the whole game
// as a save file (game/save.ts), from which it can be played on ("Play from here" on the time track).
// Besides those asked for, each game played here is recorded by itself (AutoRecording), kept in pieces as it goes so that leaving
// the page loses little; the last three are kept.
import { type SaveFile, idb, serializeGame } from "../game/save";
import { isRoof } from "../dungeon/roof";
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

const KIND = "megacrawl-demo", VERSION = 2;
/** Snapshots a second. */
const RATE = 30;
/** A gap longer than this (the window was hidden, say) is played as this long. */
const MOST_GAP = 0.25;
/** Seconds between the saves in a recording; and after arriving on a floor, how soon one is made there. */
const KEY_EVERY = 30, KEY_ARRIVED = 1.5;
/** How many automatic recordings are kept. */
const AUTO_KEEP = 3;
/** Seconds between the pieces of an automatic recording kept as it goes. */
const AUTO_PIECE = 10;

/** Moments shown on a replay's time track. */
export type MarkKind = "stairs" | "artefact" | "unique" | "rune" | "orb" | "death";
export interface Mark { t: number; k: MarkKind; label: string }
const MARKS: MarkKind[] = ["stairs", "artefact", "unique", "rune", "orb", "death"];

export interface DemoHeader { kind: typeof KIND; v: number; build: string; made: number; title: string; start: Extract<ToClient, { m: "start" }> }
/** A recording kept in the browser. An automatic one ("auto:...") is kept in pieces, and put together when it is read. */
export interface DemoRecord {
  id: string; title: string; made: number; secs: number; size: number; build: string; blob: Blob;
  /** Made by itself, and not kept for good. */
  auto?: boolean;
  /** Still being recorded, or the page went before it was finished: its file may end mid-line. */
  open?: boolean;
  /** Pieces of an automatic one. */
  parts?: number;
  /** Where it was put on the server (net/share.ts), and when. */
  link?: string;
  linked?: number;
}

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
  /** Without `keep`: the lines not yet taken, as they are, and the bytes of the pieces taken. */
  private waiting: Uint8Array<ArrayBuffer>[] = [];
  private waitingBytes = 0;
  private packed = 0;

  /** `keep`: one gzip stream, every chunk of it held on to for the file at the end. Else the lines wait to be taken in pieces,
   *  each packed by itself (gzip keeps back what it has been given until its stream ends, so what one long stream has given
   *  out at any moment can't be read to its end; a piece by itself can). */
  constructor(private keep = true) {
    if (!keep || typeof CompressionStream === "undefined") return;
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
    if (!this.keep) {
      this.waiting.push(b);
      this.waitingBytes += b.byteLength;
      // Packed, it will be about a sixth.
      this.size = this.packed + Math.round(this.waitingBytes / 6);
    } else if (this.writer) void this.writer.write(b);
    else { this.chunks.push(b); this.size += b.byteLength; }
  }

  /** Without `keep`: the lines since the last time, as a gzip file by itself, or as plain text when there is no time to pack them
   *  (the page is going away). Empty when there were none. */
  async take(plain = false): Promise<Blob> {
    const raw = new Blob(this.waiting);
    this.waiting = [];
    this.waitingBytes = 0;
    if (!raw.size) return raw;
    const b = plain || typeof CompressionStream === "undefined" ? raw : await new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    this.packed += b.size;
    this.size = this.packed + Math.round(this.waitingBytes / 6);
    return b;
  }

  /** The file; when pieces have been taken, the last of them. */
  async close(): Promise<Blob> {
    if (!this.keep) return this.take();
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
  private sink: Sink;
  private n = 0;
  /** The game's hooks as this recorder set them, so that taking them away takes only its own. */
  private mine: Record<string, unknown> = {};
  private nextKey = 0;
  private warp = 1;
  private at: [number, number, Level | undefined] = [0, 0, undefined];
  private clock = 0;
  private next = 0;
  private stopped = false;
  /** What is told on the time track: the floor you were on, the artefacts you had, runes, the Orb, whether you were dead. */
  private was: { level: Level; arts: Set<number>; runes: number; orb: boolean; dead: boolean };
  private heardWas: Game["hooks"]["sfx"];

  /** `limit`: bytes the file may grow to. `keep: false`: the file is taken away in pieces as it goes (take()). */
  constructor(readonly g: Game, readonly limit: number, o: { keep?: boolean; saves?: boolean } = {}) {
    const p = g.player, h = g.hooks;
    this.sink = new Sink(o.keep ?? true);
    if (o.saves === false) this.nextKey = Infinity;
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
    // Once stopped, what this recorder put in only passes things on: another recorder may have put its own in on top since.
    for (const k of HOOKS) {
      const a = mine[k] as ((...x: unknown[]) => void) | undefined, b = this.before[k] as ((...x: unknown[]) => void) | undefined;
      (h as Record<string, unknown>)[k] = this.mine[k] = (...x: unknown[]) => { if (!this.stopped) a?.(...x); b?.(...x); };
    }
    // A shop opened is shown with what it sells, as the server shows a spectator the shop the player is in (server/member.ts).
    this.shopWas = h.openShop;
    h.openShop = (shop) => { if (!this.stopped) this.main.shop = shop; this.shopWas?.(shop); };
    this.mine.openShop = h.openShop;
    // Recorded as a spectator sees it: with the menus that are open, and where the player looks up or down.
    this.fan = new View(g, this.main);
    this.was = { level: g.level, arts: new Set(p.inventory.filter((i) => i.art).map((i) => i.uid)), runes: p.runes.length, orb: p.hasOrb, dead: g.over === "dead" };
    // Named monsters killed, by you or those on your side.
    this.heardWas = h.sfx;
    h.sfx = (e) => {
      const d = e as unknown as { k: string; m?: Monster; src?: { team?: string } | null };
      if (!this.stopped && d.k === "monDie" && d.m && (d.m.def.unique || d.m.customName) && d.m.team !== "player" && (d.src === p || d.src?.team === "player")) this.mark("unique", `Killed ${d.m.name(true)}`);
      this.heardWas?.(e);
    };
    this.mine.sfx = h.sfx;
  }

  private mark(k: MarkKind, label: string): void {
    this.sink.write(JSON.stringify(["m", r3(this.clock), k, label]));
  }

  /** Whatever has happened since the last frame that goes on the time track. */
  private moments(): void {
    const g = this.g, p = g.player, w = this.was;
    if (g.level !== w.level) {
      this.nextKey = Math.min(this.nextKey, this.clock + KEY_ARRIVED);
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
  /** What has been written since the last time, as a file by itself; only for a recorder made with `keep: false`. */
  take(plain = false): Promise<Blob> { return this.sink.take(plain); }

  /** The whole game, to be played on from: not once it is over, nor on the top of the tower, where the game isn't saved either. */
  private save(): void {
    const g = this.g;
    if (this.clock < this.nextKey) return;
    this.nextKey = this.clock + KEY_EVERY;
    if (g.over || isRoof(g.level)) return;
    try { this.sink.write(JSON.stringify(["k", r3(this.clock), serializeGame(g)])); } catch (e) { console.warn("A save for the recording couldn't be made:", e); }
  }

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
    this.save();
  }

  /** The end of it: the game's hooks as they were, and the file. */
  async stop(): Promise<DemoRecord> {
    if (this.stopped) throw new Error("stopped already");
    this.stopped = true;
    this.fan.leave();
    const h = this.g.hooks as Record<string, unknown>;
    for (const k of HOOKS) if (h[k] === this.mine[k]) h[k] = this.before[k];
    if (h.openShop === this.mine.openShop) h.openShop = this.shopWas;
    const blob = await this.sink.close();
    return { id: `demo:${this.header.made}`, title: this.header.title, made: this.header.made, secs: r3(this.clock), size: blob.size, build: this.header.build, blob };
  }
}

// ------------------------------------------------------------------ playing back

/** Text from a recording can be anybody's (a file opened, one fetched by a link): what could end a piece of HTML it is shown in, or
 *  an attribute, is put as something that looks the same and can't. The pieces of a save that aren't text shown (the paths into the
 *  game's data, packed numbers, class names) are left as they are. */
const LOOKALIKE: Record<string, string> = { "<": "‹", ">": "›", '"': "”", "'": "’", "`": "‘" };
const UNSAFE = /[<>"'`]/g, HAS_UNSAFE = /[<>"'`]/;
const NOT_TEXT = new Set(["$d", "$b", "$t", "$c"]);
export function harmless<T>(v: T): T {
  if (typeof v === "string") return (HAS_UNSAFE.test(v) ? v.replace(UNSAFE, (c) => LOOKALIKE[c]) : v) as T;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = harmless(v[i]); return v; }
  if (v && typeof v === "object") { const o = v as Record<string, unknown>; for (const k of Object.keys(o)) if (!NOT_TEXT.has(k)) o[k] = harmless(o[k]); }
  return v;
}

/** The most a recording may come to unpacked: more is not a recording, but something made to fill the memory. */
const MOST_TEXT = 2e9;

/** The text of a file. One that ends early (the page went while it was being recorded) gives what there is, to its last whole line. */
export async function demoText(blob: Blob, most = MOST_TEXT): Promise<string> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (!(head[0] === 0x1f && head[1] === 0x8b)) { if (blob.size > most) throw new Error("it is too big"); return blob.text(); }
  // Fed in small pieces: where the file breaks off, only what came out of the last piece is lost.
  const ds = new DecompressionStream("gzip"), w = ds.writable.getWriter(), r = ds.readable.getReader(), dec = new TextDecoder(), parts: string[] = [];
  const PIECE = 16384;
  void (async () => {
    try { for (let at = 0; at < blob.size; at += PIECE) await w.write(new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer())); await w.close(); }
    catch { /* the reader hears of it */ }
  })();
  let n = 0, cut = false;
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      n += value.byteLength;
      if (n > most) { void r.cancel(); throw new Error("it unpacks to far more than any recording"); }
      parts.push(dec.decode(value, { stream: true }));
    }
  } catch (e) {
    if (n > most) throw e;
    if (!parts.length) throw new Error("it breaks off before anything in it can be read: it was never finished");
    cut = true;
  }
  const text = parts.join("");
  return cut ? text.slice(0, text.lastIndexOf("\n") + 1) : text + dec.decode();
}

/** Seconds a recording lasts: its last snapshot. */
export function demoSecs(lines: string[]): number {
  for (let i = lines.length - 1; i >= 0; i--) if (!lines[i].startsWith('["')) return parseFloat(lines[i].slice(1)) || 0;
  return 0;
}

/** What is in a file: who and what, and the lines of [time, snapshot], each read only when it is played. */
export async function readDemo(blob: Blob, most = MOST_TEXT): Promise<{ header: DemoHeader; lines: string[] }> {
  const text = await demoText(blob, most);
  const lines = text.split("\n").filter((l) => l.length);
  let header: DemoHeader | undefined;
  try { header = harmless(JSON.parse(lines[0] ?? "") as DemoHeader); } catch { /* not one */ }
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
  /** The saves in it, by time; each read only when it is wanted. */
  private keys: { t: number; line: string }[] = [];
  private times: number[] = [];
  private snaps: string[] = [];
  private i = 0;

  constructor(readonly g: NetGame, readonly header: DemoHeader, lines: string[]) {
    for (const l of lines) {
      if (l.startsWith('["m"')) { const [, t, k, label] = harmless(JSON.parse(l) as [string, number, MarkKind, string]); if (MARKS.includes(k) && typeof t === "number" && typeof label === "string") this.marks.push({ t, k, label }); continue; }
      if (l.startsWith('["k"')) { this.keys.push({ t: parseFloat(l.slice(5)), line: l }); continue; }
      if (l.startsWith('["')) continue;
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
  /** Whether it has saves in it at all: those made before there were have none. */
  get hasSaves(): boolean { return this.keys.length > 0; }
  /** The last save made at or before that moment. */
  saveBefore(t: number): { t: number; save: SaveFile } | undefined {
    for (let i = this.keys.length - 1; i >= 0; i--) if (this.keys[i].t <= t + 0.01) return { t: this.keys[i].t, save: harmless((JSON.parse(this.keys[i].line) as [string, number, SaveFile])[2]) };
    return undefined;
  }
  /** Where it begins: the first snapshot. */
  get begins(): number { return this.times[0] ?? 0; }

  frame(dt: number): void {
    if (this.paused || this.done) return;
    this.clock += Math.min(MOST_GAP, Math.max(0, dt)) * this.speed;
    this.play();
  }

  private play(): void {
    while (this.i < this.snaps.length && this.times[this.i] <= this.clock) {
      const [, s] = harmless(JSON.parse(this.snaps[this.i++]) as [number, Snap]);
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

/** Kept for good: until it is deleted. */
export async function keepDemo(d: DemoRecord): Promise<void> {
  await idb("readwrite", (s) => s.put(d, d.id));
}

/** Those kept for good ("demo:"), or the automatic ones ("auto:"), the newest first; an automatic one's file isn't put together. */
export async function listDemos(kind: "demo" | "auto" = "demo"): Promise<DemoRecord[]> {
  const keys = await idb<IDBValidKey[]>("readonly", (s) => s.getAllKeys());
  const out: DemoRecord[] = [];
  for (const k of keys) if (typeof k === "string" && k.startsWith(`${kind}:`)) {
    const d = await idb<DemoRecord | undefined>("readonly", (s) => s.get(k));
    if (d) out.push(d);
  }
  return out.sort((a, b) => b.made - a.made);
}

const partKey = (made: number, i: number) => `autopart:${made}:${i}`;

export async function deleteDemo(id: string): Promise<void> {
  if (id.startsWith("auto:")) {
    const d = await idb<DemoRecord | undefined>("readonly", (s) => s.get(id));
    for (let i = 0; d && i < (d.parts ?? 0) + 1; i++) await idb("readwrite", (s) => s.delete(partKey(d.made, i)));
  }
  await idb("readwrite", (s) => s.delete(id));
}

/** A recording with its file; an automatic one's put together from its pieces. */
export async function getDemo(id: string): Promise<DemoRecord | undefined> {
  const d = await idb<DemoRecord | undefined>("readonly", (s) => s.get(id));
  if (!d || !id.startsWith("auto:")) return d;
  const parts: Blob[] = [];
  for (let i = 0; i < (d.parts ?? 0); i++) { const b = await idb<Blob | undefined>("readonly", (s) => s.get(partKey(d.made, i))); if (b) parts.push(b); }
  return { ...d, blob: await joinPieces(parts), size: parts.reduce((n, b) => n + b.size, 0) };
}
/** The pieces of an automatic recording as one file. Each piece is a file by itself, gzip or plain text: their text, one after
 *  another, as far as they can be read. Those kept before that was so (pieces of one gzip stream, the later ones starting
 *  anywhere): the pieces as they are. */
export async function joinPieces(parts: Blob[]): Promise<Blob> {
  parts = parts.filter((b) => b.size);
  const heads = await Promise.all(parts.map(async (b) => new Uint8Array(await b.slice(0, 2).arrayBuffer())));
  const own = heads.every((h) => (h[0] === 0x1f && h[1] === 0x8b) || h[0] === 0x5b || h[0] === 0x7b);
  if (!own) return new Blob(parts, { type: "application/octet-stream" });
  const texts: string[] = [];
  for (const b of parts) {
    try { texts.push(await demoText(b)); } catch { break; }
  }
  return new Blob(texts, { type: "text/plain" });
}

/** Its file as one whole: an automatic one's pieces, or one cut short, packed again. */
export async function wholeFile(d: DemoRecord): Promise<Blob> {
  if (!d.auto && !d.open) return d.blob;
  const text = await demoText(d.blob);
  if (typeof CompressionStream === "undefined") return new Blob([text]);
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}

/** An automatic recording kept for good. */
export async function keepAuto(id: string): Promise<DemoRecord> {
  const d = await getDemo(id);
  if (!d) throw new Error("it is no longer there");
  const blob = await wholeFile(d);
  const kept: DemoRecord = { id: `demo:${d.made}`, title: d.title, made: d.made, secs: d.secs, size: blob.size, build: d.build, blob, link: d.link, linked: d.linked };
  await keepDemo(kept);
  await deleteDemo(id);
  return kept;
}

/** Where it was put on the server is remembered with it. */
export async function setDemoLink(id: string, link: string): Promise<void> {
  const d = await idb<DemoRecord | undefined>("readonly", (s) => s.get(id));
  if (d) await idb("readwrite", (s) => s.put({ ...d, link, linked: Date.now() }, id));
}

/** A game played here, recorded by itself until it ends or the page goes: kept in pieces as it goes, so that little is lost if the
 *  page is closed. Only the last few are kept, unless one is kept for good from the Replays screen. */
export class AutoRecording {
  readonly rec: Recorder;
  readonly id: string;
  private part = 0;
  private timer: ReturnType<typeof setInterval>;
  private writing: Promise<void>;
  private done = false;

  constructor(g: Game, limit: number) {
    this.rec = new Recorder(g, limit, { keep: false });
    this.id = `auto:${this.rec.header.made}`;
    // Room for this one among those kept.
    this.writing = listDemos("auto").then(async (old) => { for (const o of old.slice(AUTO_KEEP - 1)) await deleteDemo(o.id); }).catch(() => undefined);
    this.timer = setInterval(() => void this.keep(), AUTO_PIECE * 1000);
  }

  frame(dt: number): void { if (!this.done) this.rec.frame(dt); }
  get stopped(): boolean { return this.done; }

  private record(open: boolean): DemoRecord {
    const r = this.rec, h = r.header;
    return { id: this.id, title: h.title, made: h.made, secs: r3(r.secs), size: r.size, build: h.build, blob: new Blob(), auto: true, open, parts: this.part };
  }

  /** What has been recorded since the last piece, kept: packed, or as it is when the page is going away (`plain`). */
  keep(o: { plain?: boolean; last?: Promise<Blob> } = {}): Promise<void> {
    const piece = o.last ?? this.rec.take(o.plain), open = !o.last;
    this.writing = Promise.all([this.writing, piece]).then(async ([, piece]) => {
      if (piece.size) { const i = this.part++; await idb("readwrite", (s) => s.put(piece, partKey(this.rec.header.made, i))); }
      const d = this.record(open), { blob: _, ...meta } = d;
      await idb("readwrite", (s) => s.put(meta, this.id));
    }).catch((e) => console.warn("The automatic recording couldn't be kept:", e));
    return this.writing;
  }

  /** The end of it. One too short to be worth watching isn't kept. */
  async stop(): Promise<void> {
    if (this.done) return;
    this.done = true;
    clearInterval(this.timer);
    await this.keep({ last: this.rec.stop().then((d) => d.blob) });
    if (this.rec.secs < 5) await deleteDemo(this.id).catch(() => undefined);
  }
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
