// What a floor remembers: blood, scorched and frosted ground, and who lies where. The game keeps it with the level, so it is still
// there when you come back, is saved, and is the same for everybody. render/marks.ts draws the stains; the remains are kept for the
// bodies that will be drawn from them.
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { rand } from "../rng";
import type { Actor } from "./actor";
import { type Fate, elementOf } from "./fate";
import type { Game } from "./game";
import { innards } from "./innards";
import type { Monster } from "./monster";

export type StainLook = "blood" | "scorch" | "frost" | "slick" | "pits" | "dust" | "grit" | "burn";

export interface Stain {
  id: number;
  look: StainLook;
  x: number;
  y: number;
  /** Across, in tiles. */
  size: number;
  colour: number;
  /** When, in the game's time. */
  t: number;
  /** Revision: it has grown since it was made. */
  v?: number;
}

export interface Remains {
  id: number;
  def: string;
  fate?: Fate;
  x: number;
  y: number;
  /** The way it fell. */
  a: number;
  size: number;
  t: number;
  burst?: boolean;
  unique?: boolean;
}

export interface Marks { next: number; stains: Stain[]; remains: Remains[] }

export const MAX_STAINS = 150, MAX_REMAINS = 60;
/** No wider than this, in tiles, so that nothing shows on the other side of a wall. */
const WIDEST = 1.7;
/** Stains of a kind nearer than this run together. */
const MERGE = 0.5;

const r2 = (n: number) => Math.round(n * 100) / 100;
export const marksOf = (l: Level): Marks => (l.marks ??= { next: 1, stains: [], remains: [] });
const dry = (l: Level, x: number, y: number): boolean => l.get(Math.floor(x), Math.floor(y)) === F.FLOOR;

export function addStain(l: Level, t: number, look: StainLook, x: number, y: number, size: number, colour: number): void {
  if (!dry(l, x, y)) return;
  const k = marksOf(l), near = k.stains.find((s) => s.look === look && s.colour === colour && Math.hypot(s.x - x, s.y - y) < MERGE);
  if (near) {
    near.size = r2(Math.min(WIDEST, Math.sqrt(near.size ** 2 + size ** 2 * 0.5)));
    near.t = r2(t);
    near.v = (near.v ?? 0) + 1;
    return;
  }
  k.stains.push({ id: k.next++, look, x: r2(x), y: r2(y), size: r2(Math.min(WIDEST, size)), colour, t: r2(t) });
  // Drops go before pools.
  while (k.stains.length > MAX_STAINS) k.stains.splice(Math.max(0, k.stains.findIndex((s) => s.size < DROP)), 1);
}

/** Smaller than this, a stain is only a drop. */
const DROP = 0.3;

/** Somebody badly hurt takes a step: they leave a trail that can be followed. */
export function drip(g: Game, a: Actor, cols: number[]): void {
  if (a.hp <= 0 || a.hp >= a.maxHp / 3 || rand() < 0.35) return;
  const l = g.level, x = a.px + (rand() - 0.5) * 0.3, y = a.py + (rand() - 0.5) * 0.3;
  if (!dry(l, x, y) || l.marks?.stains.some((s) => s.look === "blood" && Math.hypot(s.x - x, s.y - y) < 0.45)) return;
  addStain(l, g.time, "blood", x, y, 0.13 + rand() * 0.13, cols[1 % cols.length]);
}

export function addRemains(l: Level, r: Omit<Remains, "id">): Remains | undefined {
  if (!dry(l, r.x, r.y)) return undefined;
  const k = marksOf(l), it: Remains = { id: k.next++, ...r };
  k.remains.push(it);
  // Those with a name of their own are the last to go.
  while (k.remains.length > MAX_REMAINS) k.remains.splice(Math.max(0, k.remains.findIndex((o) => !o.unique)), 1);
  return it;
}

/** What each end leaves on the floor: how it looks, its colour, how wide it is, and how much wider for each step in size. */
const ENDS: Record<Fate, [StainLook, number, number, number]> = {
  char: ["scorch", 0x0c0908, 0.6, 0.3],
  shock: ["scorch", 0x141216, 0.45, 0.2],
  ice: ["frost", 0xa8cfe0, 0.6, 0.25],
  toxic: ["slick", 0x2f5a14, 0.5, 0.3],
  acid: ["pits", 0x6f7a14, 0.6, 0.4],
  wither: ["dust", 0x2a262c, 0.45, 0.25],
  stone: ["grit", 0x8c8478, 0.5, 0.25],
  light: ["burn", 0xd8c890, 0.5, 0.2],
  arcane: ["burn", 0x241030, 0.5, 0.2],
};

/** Those who were taken away whole leave nothing. */
const TAKEN = /banish|slimify|dismiss|unravel/;

/** Whether a death leaves anything on the floor. */
export const leavesMarks = (l: Level, m: Monster, kind: string): boolean =>
  m.summonedFor <= 0 && !m.avatarOf && !TAKEN.test(kind) && !innards(m).glow && dry(l, m.px, m.py);

/** Marks the floor where somebody died, and returns what is left of them, if anything. */
export function markDeath(g: Game, m: Monster, killer: Actor | null, kind: string, fate: Fate | undefined, burst: boolean): Remains | undefined {
  const l = g.level;
  if (!leavesMarks(l, m, kind)) return undefined;
  const stuff = innards(m), size = Math.max(0.5, Math.min(2.2, m.sizeScale())), struck = killer && killer !== m;
  const dx = struck ? m.px - killer.px : rand() - 0.5, dy = struck ? m.py - killer.py : rand() - 0.5, d = Math.hypot(dx, dy) || 1;
  // It falls away from whoever struck it, if there is room.
  const far = !fate || fate === "char" || fate === "toxic" || fate === "wither" ? 0.25 : 0, fx = m.px + (dx / d) * far, fy = m.py + (dy / d) * far;
  const [x, y] = dry(l, fx, fy) ? [fx, fy] : [m.px, m.py];
  if (fate) {
    const [look, colour, at, per] = ENDS[fate];
    addStain(l, g.time, look, x, y, at + size * per, colour);
  } else if (stuff.wet) {
    addStain(l, g.time, "blood", x, y, (burst ? 0.6 : 0.4) + size * 0.35, stuff.cols[1 % stuff.cols.length]);
    if (burst) for (let i = 0; i < 2; i++) addStain(l, g.time, "blood", x + (rand() - 0.5) * 1.6, y + (rand() - 0.5) * 1.6, 0.2 + rand() * 0.3, stuff.cols[0]);
  } else if (stuff.shatters) addStain(l, g.time, "grit", x, y, 0.4 + size * 0.25, stuff.cols[0]);
  if (fate === "light" || fate === "arcane") return undefined;
  return addRemains(l, { def: m.def.id, fate, x: r2(x), y: r2(y), a: r2(Math.atan2(dy, dx)), size: r2(size), t: r2(g.time), burst: burst || undefined, unique: m.def.unique || undefined });
}

/** What a blast leaves on the ground it went off over, whether or not it struck anybody. */
export function markBlast(g: Game, x: number, y: number, flavour: string, radius: number): void {
  const e = elementOf(flavour), w = 0.8 + radius * 0.35;
  if (e === "fire") addStain(g.level, g.time, "scorch", x, y, w, 0x0c0908);
  else if (e === "cold") addStain(g.level, g.time, "frost", x, y, w, 0xa8cfe0);
  else if (e === "elec") addStain(g.level, g.time, "scorch", x, y, w * 0.75, 0x141216);
  else if (e === "acid") addStain(g.level, g.time, "pits", x, y, w, 0x6f7a14);
}

const STORMS: Record<string, string> = { firestorm: "FIRE", hail: "COLD", frost: "COLD" };

/** And a storm over a wider place: several, scattered over what can be seen from its middle. */
export function markStorm(g: Game, look: string, x: number, y: number, r: number): void {
  const flavour = STORMS[look];
  if (!flavour) return;
  for (let i = 0, n = Math.min(8, 3 + Math.round(r * 1.5)); i < n; i++) {
    const a = ((i + rand()) / n) * Math.PI * 2, d = r * (0.25 + rand() * 0.6), sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d;
    if (g.level.los(Math.floor(x), Math.floor(y), Math.floor(sx), Math.floor(sy), r + 1)) markBlast(g, sx, sy, flavour, 0);
  }
}

/** The ground there is no longer what it was. */
export function dropMarks(l: Level, gone: (x: number, y: number) => boolean): void {
  if (!l.marks) return;
  l.marks.stains = l.marks.stains.filter((s) => !gone(s.x, s.y));
  l.marks.remains = l.marks.remains.filter((s) => !gone(s.x, s.y));
}

/** New inhabitants tidy up: the oldest `n` of each that aren't near anybody. */
export function tidyMarks(l: Level, n: number, near: (x: number, y: number) => boolean): void {
  if (!l.marks) return;
  const less = <T extends { x: number; y: number }>(all: T[]): T[] => {
    let left = n;
    return all.filter((s) => {
      if (left <= 0 || near(s.x, s.y)) return true;
      left--;
      return false;
    });
  };
  l.marks.stains = less(l.marks.stains);
  l.marks.remains = less(l.marks.remains);
}
