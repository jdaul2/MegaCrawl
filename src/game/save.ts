// Saving and loading. The whole game state is a graph (monsters referenced from levels, clouds and
// statuses; items shared between lists), so it's encoded with object ids that preserve identity and
// cycles, restoring class prototypes and pointing at the static DATA tables by path instead of copying them.
// Saves are gzip-compressed and kept in IndexedDB; as in Crawl, a save is deleted when the game ends.
import { isRoof } from "../dungeon/roof";
import { staffShops } from "./keepers";
import { setDoorway } from "../dungeon/doors";
import { F } from "../dungeon/feature";
import { DATA } from "../data";
import { Level } from "../dungeon/level";
import { Game } from "./game";
import { ID, IdState, itemUids, setIdentification } from "./items";
import { Monster, monsterUids } from "./monster";
import { Player, newFaith } from "./player";
import { assignAltars } from "./religion";
import { planDungeon } from "../dungeon/population";
import { migrateSacrifices } from "./religion_ext";
import { grantInnateMutations } from "./innate";
import { mutLevel } from "./mutations";
import { World } from "./world";
import { DESKTOP } from "../desktop";

const VERSION = 1;
const CLASSES: Record<string, { prototype: object }> = { Player, Monster, Level, IdState };
const TYPED: Record<string, new (b: ArrayBuffer) => ArrayBufferView> = { Uint8Array, Int8Array, Uint16Array, Int16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
/** Game fields that hold transient render / closure state and are rebuilt on load. */
const TRANSIENT = new Set(["hooks", "projectiles", "effects", "ongoing", "casting", "flow", "flowTile", "aimTarget", "paused", "exploreFast", "timeScale", "world", "floor", "known", "sitting", "recall", "lastFight", "invites", "avatarCell", "remote", "reading", "away", "bot", "lastAt"]);

type Enc = unknown;

let dataIndex: Map<object, string[]> | null = null;
function dataRefs(): Map<object, string[]> {
  if (dataIndex) return dataIndex;
  dataIndex = new Map();
  const walk = (o: unknown, path: string[], depth: number) => {
    if (!o || typeof o !== "object" || o instanceof Map || depth > 3) return;
    if (depth >= 2 && !dataIndex!.has(o)) dataIndex!.set(o, path);
    for (const [k, v] of Object.entries(o)) walk(v, [...path, k], depth + 1);
  };
  walk(DATA, [], 0);
  return dataIndex;
}

function b64(v: ArrayBufferView): string {
  const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s: string): ArrayBuffer {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export function encodeGraph(root: unknown, skip?: (owner: object, key: string) => boolean): Enc {
  const ids = new Map<object, number>();
  const refs = dataRefs();
  const enc = (v: unknown): Enc => {
    if (v === null || typeof v !== "object") {
      if (typeof v === "function") return undefined;
      if (typeof v === "number" && !Number.isFinite(v)) return { $n: String(v) };
      return v;
    }
    const d = refs.get(v);
    if (d) return { $d: d };
    const seen = ids.get(v);
    if (seen !== undefined) return { $r: seen };
    const id = ids.size;
    ids.set(v, id);
    if (Array.isArray(v)) return { $i: id, $a: v.map((x) => enc(x) ?? null) };
    if (v instanceof Map) return { $i: id, $m: [...v].map(([k, x]) => [enc(k), enc(x)]) };
    if (v instanceof Set) return { $i: id, $s: [...v].map(enc) };
    if (ArrayBuffer.isView(v)) return { $i: id, $t: v.constructor.name, $b: b64(v) };
    const out: Record<string, Enc> = {};
    for (const [k, x] of Object.entries(v)) {
      if (skip?.(v, k)) continue;
      const e = enc(x);
      if (e !== undefined) out[k] = e;
    }
    const cls = Object.entries(CLASSES).find(([, c]) => Object.getPrototypeOf(v) === c.prototype)?.[0];
    return cls ? { $i: id, $c: cls, $o: out } : { $i: id, $o: out };
  };
  return enc(root);
}

const own = (o: unknown, k: string) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
/** A save may be somebody else's (in a recording played on from, net/demo.ts): it can only point at the game's own data, by its own
 *  keys, and make the game's own classes; no key can reach into what objects are made from. */
function bad(why: string): never { throw new Error(`The save is damaged (${why}).`); }

/** `each` sees every plain object when it is complete. */
export function decodeGraph(e: Enc, each?: (o: Record<string, unknown>) => void): unknown {
  const objs: unknown[] = [];
  const dec = (v: Enc): unknown => {
    if (v === null || typeof v !== "object") return v;
    const o = v as Record<string, unknown>;
    if ("$n" in o) return Number(o.$n);
    if ("$d" in o) return (Array.isArray(o.$d) ? o.$d : bad("data")).reduce<unknown>((a, k) => (typeof k === "string" && own(a, k) ? (a as Record<string, unknown>)[k] : bad("data")), DATA);
    if ("$r" in o) return objs[o.$r as number];
    const id = o.$i as number;
    if ("$a" in o) { const a: unknown[] = []; objs[id] = a; for (const x of o.$a as Enc[]) a.push(dec(x)); return a; }
    if ("$m" in o) { const m = new Map(); objs[id] = m; for (const [k, x] of o.$m as [Enc, Enc][]) m.set(dec(k), dec(x)); return m; }
    if ("$s" in o) { const s = new Set(); objs[id] = s; for (const x of o.$s as Enc[]) s.add(dec(x)); return s; }
    if ("$t" in o) { const T = own(TYPED, String(o.$t)) ? TYPED[String(o.$t)] : bad("array"); const t = new T(unb64(String(o.$b))); objs[id] = t; return t; }
    const proto = o.$c ? (own(CLASSES, String(o.$c)) ? CLASSES[String(o.$c)] : bad("class")).prototype : Object.prototype;
    const obj = Object.create(proto) as Record<string, unknown>;
    objs[id] = obj;
    for (const [k, x] of Object.entries(o.$o as Record<string, Enc>)) if (k !== "__proto__" && k !== "constructor" && k !== "prototype") obj[k] = dec(x);
    each?.(obj);
    return obj;
  };
  return dec(e);
}

export interface SaveSummary {
  name: string;
  title: string;
  place: string;
  xl: number;
  time: number;
  savedAt: number;
  hardcore?: boolean;
}

export interface SaveFile {
  v: number;
  summary: SaveSummary;
  game: Enc;
  id: Enc;
  itemUid: number;
  monUid: number;
}

export function serializeGame(g: Game): SaveFile {
  const p = g.player;
  // The player and their world in one record, as it was before there was a World.
  const flat = {
    ...g, plan: g.plan, ctx: g.ctx, levels: g.levels, time: g.time, hardcore: g.hardcore,
    magicAcc: g.magicAcc, specialT: g.specialT, wanderSpawnTimer: g.floor.wanderT,
  };
  return {
    v: VERSION,
    summary: { name: p.playerName, title: `${p.species.name} ${p.job.name}`, place: g.placeName(), xl: p.xl, time: g.time, savedAt: Date.now(), hardcore: !!g.hardcore },
    // The monster grid is derived from level.monsters, so it's rebuilt on load instead of saved.
    game: encodeGraph(flat, (owner, k) => (owner === flat && TRANSIENT.has(k)) || (owner instanceof Level && (k === "mgrid" || k === "doorAnim"))),
    id: encodeGraph(ID),
    itemUid: itemUids.get(),
    monUid: monsterUids.get(),
  };
}

export function deserializeGame(f: SaveFile): Game {
  if (f.v !== VERSION) throw new Error(`Incompatible save version ${f.v}`);
  setIdentification(decodeGraph(f.id) as IdState);
  itemUids.set(f.itemUid);
  monsterUids.set(f.monUid);
  const { plan, ctx, levels, time, hardcore, magicAcc, specialT, wanderSpawnTimer, ...data } = decodeGraph(f.game) as Game & { wanderSpawnTimer?: number };
  const g = Object.create(Game.prototype) as Game, world = new World(plan);
  Object.assign(world, { levels, time, hardcore, placedUniques: ctx.placedUniques });
  Object.assign(g, data, {
    world, sitting: null, recall: null, lastFight: -99, invites: new Set<number>(), hooks: {}, casting: null, flow: null, flowTile: -1, aimTarget: null,
    paused: false, exploreFast: false, timeScale: 1,
  });
  world.join(g);
  world.enter(g, g.level);
  Object.assign(g.floor, { magicAcc: magicAcc ?? 0, specialT: specialT ?? 60, wanderT: wanderSpawnTimer ?? 120 });
  // Saves from before Hell, Pandemonium, the Abyss and portals: add them where their entrance level is still unbuilt.
  for (const [k, v] of planDungeon()) {
    if (!g.plan.has(k) && v.parent && g.plan.has(v.parent) && !g.levels.has(`${v.parent}:${v.entryDepth}`)) g.plan.set(k, v);
  }
  // Saves from before mutations.
  g.player.mutations ??= {};
  g.player.permMutations ??= {};
  g.player.faith = { ...newFaith(), ...(g.player.faith ?? {}) };
  migrateSacrifices(g.player);
  // Saves from when a starting kit's new name made it an artefact (the Forgewright's hammer).
  for (const it of [...g.player.inventory, ...Object.values(g.player.equip)]) {
    const a = it?.art;
    if (it && a?.unrand && it.cls === "weapon" && !Object.keys(a.props ?? {}).length && !(a.bools ?? []).length && a.name === "hammer") { it.title = a.name; delete it.art; }
  }
  // Saves from before innate mutations: grant what the character should already have, and
  // convert Makhleb's marks (previously stored as one-time blessings).
  const pl = g.player;
  pl.innateXl ??= 0;
  pl.dsSchedule ??= [];
  for (const line of grantInnateMutations(pl)) void line;
  if (mutLevel(pl, "MUT_MULTILIVED") && !pl.marks.has("lives")) pl.marks.set("lives", 1);
  for (const o of pl.faith.once) if (o.startsWith("mark:")) { const id = `MUT_MAKHLEB_MARK_${o.slice(5).toUpperCase()}`; pl.mutations[id] = 1; pl.permMutations[id] = 1; }
  pl.faith.once = pl.faith.once.filter((o) => !o.startsWith("mark:"));
  pl.recalc();
  // Saves from before religion existed.
  g.player.faith = { ...newFaith(), ...(g.player.faith ?? {}) };
  for (const l of g.levels.values()) {
    l.altarSpecs ??= new Map();
    l.altars ??= new Map();
    assignAltars(l);
    l.dirty = true;
    l.dirtyCells = new Set();
    l.doorAnim = new Map();
    l.mgrid = new Int32Array(l.w * l.h);
    for (const m of l.monsters) l.mgrid[l.idx(m.tx, m.ty)] = m.uid;
    // Saves from before gates opened as a whole.
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (l.get(x, y) === F.OPEN_DOOR) setDoorway(l, x, y, true);
  }
  // Portals that closed before they stayed open in Normal Mode.
  if (!g.hardcore) for (const plan of g.plan.values()) {
    const l = plan.portal && g.levels.get(`${plan.parent}:${plan.entryDepth}`), x = plan.returnX, y = plan.returnY;
    if (!l || x === undefined || y === undefined || l.stairs.some((s) => s.destBranch === plan.id) || l.get(x, y) !== F.FLOOR) continue;
    l.set(x, y, F.BRANCH_DOWN);
    l.stairs.push({ x, y, feat: F.BRANCH_DOWN, idx: 0, destBranch: plan.id, destDepth: 1, label: plan.portal!.label, expires: plan.portal!.secs || undefined });
  }
  world.run(g, () => staffShops(g));
  g.player.status.delete("casting"); // from saves before cast bars
  g.player.status.delete("shooting");
  g.player.attackCooldown = 0;
  g.updateVisibility();
  g.msg(`Welcome back, ${g.player.playerName}.`, "white");
  return g;
}

// ---------------------------------------------------------------------------
// Storage (IndexedDB, gzip)
// ---------------------------------------------------------------------------

const DB = "megacrawl", STORE = "saves", KEY = "current";

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => res(r.result as T);
    r.onerror = () => rej(r.error);
  });
}

async function gzip(s: string): Promise<Blob> {
  if (typeof CompressionStream === "undefined") return new Blob([s]);
  return new Response(new Blob([s]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(b: Blob, compressed: boolean): Promise<string> {
  if (!compressed) return b.text();
  return new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

let saving: Promise<void> | null = null;

export async function saveGame(g: Game): Promise<void> {
  // Nor on the top of the tower: the end is played through in one go.
  if (g.over || isRoof(g.level)) return;
  if (saving) await saving;
  saving = writeSave(serializeGame(g));
  try { await saving; } finally { saving = null; }
}

/** The saved game is to be played as soon as the page has loaded again (after "Play from here" in a replay). */
const CONTINUE = "megacrawl-continue";
export function continueAfterLoad(on: boolean): void { try { if (on) sessionStorage.setItem(CONTINUE, "1"); else sessionStorage.removeItem(CONTINUE); } catch { /* from the main menu then */ } }
export function takeContinue(): boolean { try { const on = sessionStorage.getItem(CONTINUE) === "1"; sessionStorage.removeItem(CONTINUE); return on; } catch { return false; } }

/** A recording's save (net/demo.ts) as the saved game, to be played on from. It counts as a game where cheats were used: going back
 *  to an earlier moment undoes what happened after it. */
export async function playOnFrom(f: SaveFile, note: string): Promise<void> {
  const g = deserializeGame(f);
  g.cheats = { on: false, ...(g.cheats ?? {}), used: true };
  g.messages.length = Math.max(0, g.messages.length - 1);
  g.msg(note, "lightcyan");
  await writeSave(serializeGame(g));
}

/** A save file as the saved game: one made now, or one from a recording (net/demo.ts) to play on from. */
export async function writeSave(f: SaveFile): Promise<void> {
  const blob = await gzip(JSON.stringify(f));
  // The desktop build keeps it in a file, for Steam Cloud.
  if (DESKTOP) { await DESKTOP.save.write(JSON.stringify(f.summary), new Uint8Array(await blob.arrayBuffer())); return; }
  await idb("readwrite", (s) => s.put({ summary: f.summary, blob, gz: typeof CompressionStream !== "undefined" }, KEY));
}

export async function loadSave(): Promise<{ summary: SaveSummary; load: () => Promise<Game> } | null> {
  try {
    if (DESKTOP) {
      const file = await DESKTOP.save.read();
      if (!file) return null;
      const blob = new Blob([file.data as Uint8Array<ArrayBuffer>]);
      return { summary: JSON.parse(file.summary) as SaveSummary, load: async () => deserializeGame(JSON.parse(await gunzip(blob, typeof CompressionStream !== "undefined"))) };
    }
    const rec = await idb<{ summary: SaveSummary; blob: Blob; gz: boolean } | undefined>("readonly", (s) => s.get(KEY));
    if (!rec) return null;
    return { summary: rec.summary, load: async () => deserializeGame(JSON.parse(await gunzip(rec.blob, rec.gz))) };
  } catch {
    return null;
  }
}

export async function deleteSave(): Promise<void> {
  if (DESKTOP) { try { await DESKTOP.save.remove(); } catch { /* nothing saved */ } return; }
  try { await idb("readwrite", (s) => s.delete(KEY)); } catch { /* nothing saved */ }
}
