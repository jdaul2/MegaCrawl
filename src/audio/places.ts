// What there is to hear from a spot in the dungeon: what makes a sound nearby, and how large and how open the place is.
// Positions are in tiles.
import { F, isOpaque } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import type { Air } from "../render/themes";
import type { LoopKind } from "./synth";

export interface Spot {
  kind: LoopKind;
  x: number; y: number;
  /** Height above the floor, in tiles. */
  h: number;
  /** The cell from which it can be heard freely. */
  cx: number; cy: number;
  /** It falls silent when this piece of scenery is broken. */
  prop?: number;
  /** Louder than others of its kind. */
  loud?: number;
  /** Where it seems to come from, if not from where it is heard: the open air out beyond a balcony. */
  from?: { x: number; y: number };
}

/** What only the drawn level knows. */
export interface Surroundings {
  /** Torches, candles, crystals, windows and balconies. */
  spots: Spot[];
  /** What is outside, if there is an outside. */
  air?: Air;
  /** The weather blowing in, if any. */
  weather?: string;
  roofed(x: number, y: number): boolean;
  /** From the floor to the ceiling, in world units. */
  height(x: number, y: number): number;
}

interface Sort { max: number; reach: number; apart: number; volume: number; near: number }
/** How many can be heard at once, from how far, how far apart they must be, how loud they are and at what distance that halves. */
export const SORTS: Record<LoopKind, Sort> = {
  fire: { max: 4, reach: 7, apart: 1.5, volume: 0.2, near: 1.3 },
  candle: { max: 2, reach: 3.5, apart: 1, volume: 0.08, near: 0.8 },
  water: { max: 4, reach: 9, apart: 3.2, volume: 0.3, near: 2 },
  fountain: { max: 2, reach: 10, apart: 2, volume: 0.3, near: 2 },
  lava: { max: 4, reach: 11, apart: 3.5, volume: 0.5, near: 2.6 },
  wind: { max: 2, reach: 5.5, apart: 2.5, volume: 0.2, near: 1.5 },
  rain: { max: 2, reach: 9, apart: 2.5, volume: 0.32, near: 2 },
  leaves: { max: 3, reach: 5, apart: 2.6, volume: 0.1, near: 1.5 },
  altar: { max: 1, reach: 6, apart: 1, volume: 0.14, near: 1.5 },
  crystal: { max: 2, reach: 4.5, apart: 1.5, volume: 0.07, near: 1 },
  portal: { max: 2, reach: 7, apart: 2, volume: 0.2, near: 1.5 },
};

const FEATURES: Partial<Record<F, LoopKind>> = {
  [F.SHALLOW_WATER]: "water", [F.DEEP_WATER]: "water", [F.LAVA]: "lava", [F.FOUNTAIN]: "fountain", [F.BLESSED_FOUNTAIN]: "fountain", [F.TREE]: "leaves", [F.ALTAR]: "altar", [F.BRANCH_DOWN]: "portal", [F.BRANCH_UP]: "portal",
};
const HEIGHT: Partial<Record<LoopKind, number>> = { fountain: 0.5, leaves: 1.1, altar: 0.5, portal: 0.5 };

export const keyOf = (s: Spot): string => `${s.kind}:${s.x.toFixed(2)}:${s.y.toFixed(2)}`;

/** How loud something is at a distance, 0 to 1. */
export function loudness(kind: LoopKind, d: number): number {
  const s = SORTS[kind], edge = Math.max(0, Math.min(1, (s.reach - d) / (s.reach * 0.35)));
  return edge / (1 + (d / s.near) ** 1.6);
}

/**
 * The sounds to play for someone at (px, py): the nearest of every kind, spread out, so that a lake or a burning room is
 * heard from all the sides it is on. Those in `playing` are kept a little longer than they would be chosen afresh.
 */
export function audible(l: Level, around: Surroundings | undefined, px: number, py: number, playing: { has(key: string): boolean }): Spot[] {
  const all = new Map<LoopKind, { s: Spot; d: number }[]>();
  const add = (s: Spot) => {
    let d = Math.hypot(s.x - px, s.y - py);
    if (d > SORTS[s.kind].reach) return;
    if (playing.has(keyOf(s))) d -= 0.8;
    let a = all.get(s.kind);
    if (!a) all.set(s.kind, (a = []));
    a.push({ s, d });
  };
  const R = 11, x0 = Math.floor(px), y0 = Math.floor(py);
  for (let y = y0 - R; y <= y0 + R; y++) for (let x = x0 - R; x <= x0 + R; x++) {
    if (!l.inBounds(x, y)) continue;
    const kind = FEATURES[l.get(x, y)];
    // No wind stirs the trees indoors.
    if (kind === "leaves" && (!around || around.roofed(x, y))) continue;
    if (kind) add({ kind, x: x + 0.5, y: y + 0.5, h: HEIGHT[kind] ?? 0, cx: x, cy: y });
  }
  for (const p of l.pieces ?? []) if (p.kind === "campfire") add({ kind: "fire", x: p.x + 0.5, y: p.y + 0.5, h: 0.2, cx: p.x, cy: p.y, loud: 1.6 });
  for (const [i, c] of l.clouds) if (c.type === "fire") { const x = i % l.w, y = Math.floor(i / l.w); add({ kind: "fire", x: x + 0.5, y: y + 0.5, h: 0.4, cx: x, cy: y, loud: 2.5 }); }
  for (const s of around?.spots ?? []) if (s.prop === undefined || !l.broken?.has(s.prop)) add(s);
  const out: Spot[] = [];
  for (const [kind, a] of all) {
    const { max, apart } = SORTS[kind], taken: Spot[] = [];
    a.sort((p, q) => p.d - q.d);
    for (const { s } of a) {
      if (taken.length >= max) break;
      if (taken.every((t) => Math.hypot(t.x - s.x, t.y - s.y) >= apart)) taken.push(s);
    }
    out.push(...taken);
  }
  return out;
}

export interface Room {
  /** 0 to 1: how much the walls close in, how large a hall it is, and how much of it is open sky. */
  narrow: number;
  hall: number;
  outdoors: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Feels around in all directions. */
export function survey(l: Level, around: Surroundings | undefined, px: number, py: number): Room {
  const d: number[] = [], N = 24, FAR = 12;
  for (let i = 0; i < N; i++) {
    const a = ((i + 0.5) / N) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let t = 0.25;
    while (t < FAR && !isOpaque(l.get(Math.floor(px + dx * t), Math.floor(py + dy * t)))) t += 0.25;
    d.push(t);
  }
  const mean = d.reduce((s, v) => s + v, 0) / N, mid = d.sort((a, b) => a - b)[N / 2];
  const x = Math.floor(px), y = Math.floor(py), outdoors = around && !around.roofed(x, y) ? 1 : 0;
  // High ceilings make a room larger.
  const high = around && !outdoors ? Math.max(0, around.height(x, y) - 3) / 3 : 0;
  return { narrow: outdoors ? 0 : clamp((2.1 - mid) / 1.1), hall: outdoors ? 0 : clamp((mean - 2.4) / 4.5 + (mean > 2.4 ? high * 0.35 : 0)), outdoors };
}
