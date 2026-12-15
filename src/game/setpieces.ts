// Things built into a floor for the player to puzzle over or wonder at: rooms with a door that opens to whoever works out
// the trick, and scenes with a story to them. They are pieces: a kind, a cell, which way it faces if it is on a wall, and a
// little state that changes (kept in step with everybody's screen by its revision, `v`). What is rendered is worked out
// from them alone.
import { F, isSolid, isWallLike } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { absDepth, pickMonster } from "../dungeon/population";
import { spawnMonster } from "../dungeon/builder";
import { DATA } from "../data";
import { balconyCell } from "../dungeon/balcony";
import { coinflip, oneChanceIn, pick, rand, random2, randomRange, shuffle } from "../rng";
import { addStatus, tileX, tileY } from "./actor";
import type { Game } from "./game";
import { type Item, artefactFrom, itemName, makeItem, newItem } from "./items";
import { mysteryHint, useMystery } from "./mysteries";
import { FOLK, type Folk } from "./folk";
import { harmlessMutation, mutate } from "./mutations";
import { banishPlayer } from "../dungeon/special";
import { TURN_SECONDS } from "../constants";
import { chestAt } from "./chests";

export type PieceKind =
  // puzzle rooms
  | "seal" | "plate" | "gauge" | "candle" | "brazier" | "crack" | "mirror" | "altarstone" | "bell" | "pull" | "lantern" | "statue" | "mark"
  | "valve" | "dial"
  // scenes
  | "skeleton" | "corpse" | "lamp" | "bedroll" | "ashes" | "note" | "drag" | "pot" | "board" | "claws" | "bar" | "shelf" | "page" | "victim"
  | "chalk" | "sign" | "bones" | "table" | "barrier" | "shade" | "gear" | "bowl" | "idol" | "rope"
  // mysteries (see mysteries.ts)
  | "mappiece" | "xmark" | "bigbell" | "tablet" | "journal" | "stars"
  // the Temple's table
  | "runetable"
  // what belongs to a floor and those who live there (see folk.ts, habits.ts)
  | "landmark" | "campfire" | "grindstone" | "pew" | "cart" | "cocoon" | "dishes";

export interface Piece {
  kind: PieceKind;
  x: number;
  y: number;
  /** On a wall: the way it faces, into the room. */
  dx?: number;
  dy?: number;
  /** What changes. Change it with `touch`, so that it is sent on. */
  s: Record<string, number | string>;
  /** Words on it, read with E. */
  text?: string;
  /** The puzzle it belongs to (an index into `Level.puzzles`). */
  pz?: number;
  /** Revision. */
  v?: number;
}

export type PuzzleKind = "weights" | "silence" | "darkness" | "mirrors" | "offering" | "echoes" | "twolevers" | "sundial" | "liars" | "drowned" | "observatory";

export interface Puzzle {
  kind: PuzzleKind;
  /** The sealed doors, and what wall each is. */
  doors: number[];
  /** The cells of the room in front of them. */
  room: number[];
  /** The cells behind each door. */
  vaults: number[][];
  done?: number;
  /** What each kind keeps. */
  d: Record<string, unknown>;
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Floors of these can have a puzzle room or a scene. */
const BRANCHES = new Set(["BRANCH_DUNGEON", "BRANCH_LAIR", "BRANCH_ORC", "BRANCH_ELF", "BRANCH_SNAKE", "BRANCH_SHOALS", "BRANCH_SPIDER", "BRANCH_SWAMP",
  "BRANCH_VAULTS", "BRANCH_CRYPT", "BRANCH_DEPTHS"]);
export const PUZZLE_ONE_IN = 3;

export function touch(p: Piece): void { p.v = (p.v ?? 0) + 1; }

function add(l: Level, p: Omit<Piece, "s"> & { s?: Piece["s"] }): Piece {
  const piece: Piece = { s: {}, ...p };
  (l.pieces ??= []).push(piece);
  return piece;
}

export const pieceAt = (l: Level, x: number, y: number, kind?: PieceKind): Piece | undefined => l.pieces?.find((p) => p.x === x && p.y === y && (!kind || p.kind === kind));

const solidWall = (l: Level, x: number, y: number) => {
  if (x < 1 || y < 1 || x >= l.w - 1 || y >= l.h - 1) return false;
  const i = l.idx(x, y), f = l.feat[i] as F;
  return isWallLike(f) && f !== F.PERMAROCK && f !== F.CLEAR_PERMAROCK && !l.vault[i] && !pieceAt(l, x, y);
};
const isFloor = (l: Level, x: number, y: number) => l.get(x, y) === F.FLOOR;

// ------------------------------------------------------------------ building

/**
 * A room cut into the rock behind a wall: entered from the dungeon through `entrance`, `w` wide and `d` deep, with sealed
 * doors in its far wall at the offsets `doors` and a vault `vw` x `vd` behind each (or one vault behind them all).
 * `at(u, v)`: the cell `u` across and `v` in from the entrance (the room is v = 1..d, its doors at v = d + 1).
 */
export interface Suite {
  at(u: number, v: number): [number, number];
  /** From the room out to the dungeon. */
  out: [number, number];
  /** Across the room, u growing. */
  across: [number, number];
  w: number;
  d: number;
  lo: number;
  hi: number;
  entrance: number;
  room: number[];
  doors: number[];
  vaults: number[][];
}

export function carveSuite(l: Level, w: number, d: number, doors: number[], vw: number, vd: number, opts: { shared?: boolean; open?: boolean } = {}): Suite | undefined {
  const walls: [number, number][] = [];
  for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) if (solidWall(l, x, y)) walls.push([x, y]);
  const lo = -Math.floor((w - 1) / 2), hi = lo + w - 1;
  for (const [ex, ey] of shuffle(walls).slice(0, 900)) {
    const open = DIRS.filter(([dx, dy]) => isFloor(l, ex + dx, ey + dy));
    // Not behind a chest: it would stand in the doorway.
    if (open.length !== 1 || chestAt(l, ex + open[0][0], ey + open[0][1])) continue;
    const [fx, fy] = open[0], bx = -fx, by = -fy, sx = by !== 0 ? 1 : 0, sy = by !== 0 ? 0 : 1;
    const at = (u: number, v: number): [number, number] => [ex + bx * v + sx * u, ey + by * v + sy * u];
    const room: [number, number][] = [], doorCells: [number, number][] = [], vaults: [number, number][][] = [];
    for (let v = 1; v <= d; v++) for (let u = lo; u <= hi; u++) room.push(at(u, v));
    for (const u of doors) doorCells.push(at(u, d + 1));
    if (opts.shared) {
      const all: [number, number][] = [];
      const vlo = -Math.floor((vw - 1) / 2);
      for (let v = d + 2; v < d + 2 + vd; v++) for (let u = vlo; u < vlo + vw; u++) all.push(at(u, v));
      vaults.push(all);
    } else for (const u of doors) {
      const one: [number, number][] = [];
      const vlo = u - Math.floor((vw - 1) / 2);
      for (let v = d + 2; v < d + 2 + vd; v++) for (let k = vlo; k < vlo + vw; k++) one.push(at(k, v));
      vaults.push(one);
    }
    const inside = [...room, ...doorCells, ...vaults.flat()];
    if (inside.some(([x, y]) => x < 2 || y < 2 || x >= l.w - 2 || y >= l.h - 2)) continue;
    const mine = new Set(inside.map(([x, y]) => l.idx(x, y)));
    let ok = true;
    for (const [cx, cy] of inside) for (let oy = -1; oy <= 1 && ok; oy++) for (let ox = -1; ox <= 1 && ok; ox++) {
      const nx = cx + ox, ny = cy + oy;
      if (nx === ex && ny === ey) continue;
      if (!mine.has(l.idx(nx, ny)) && !solidWall(l, nx, ny)) ok = false;
      if (mine.has(l.idx(nx, ny)) && !solidWall(l, nx, ny)) ok = false;
    }
    if (!ok) continue;
    for (const [x, y] of [...room, ...vaults.flat()]) l.set(x, y, F.FLOOR);
    if (opts.open !== false) l.set(ex, ey, F.FLOOR);
    for (const [x, y] of [...doorCells, ...vaults.flat()]) l.vault[l.idx(x, y)] = 1;
    for (const [x, y] of doorCells) l.set(x, y, F.STONE);
    l.dirtyCells.clear();
    return {
      at, out: [fx, fy], across: [sx, sy], w, d, lo, hi, entrance: l.idx(ex, ey),
      room: room.map(([x, y]) => l.idx(x, y)), doors: doorCells.map(([x, y]) => l.idx(x, y)), vaults: vaults.map((v) => v.map(([x, y]) => l.idx(x, y))),
    };
  }
  return undefined;
}

/** What is put away behind a sealed door. */
function stockVault(g: Game, cells: number[], extra = 0): void {
  const l = g.level, depth = g.depthLevel(), at = () => { const c = cells[random2(cells.length)]; return [c % l.w, Math.floor(c / l.w)] as const; };
  const gold = newItem("gold", "gold");
  gold.quantity = 30 + random2(40 + depth * 10);
  l.dropItem(gold, ...at());
  for (let i = 0, n = 2 + random2(2) + extra; i < n; i++) l.dropItem(makeItem(depth + 5 + random2(6)), ...at());
}

function startPuzzle(l: Level, kind: PuzzleKind, s: Suite, d: Puzzle["d"] = {}): number {
  (l.puzzles ??= []).push({ kind, doors: s.doors, room: s.room, vaults: s.vaults, d });
  return l.puzzles.length - 1;
}

/** A carved stone door, with what is written on it. */
function seal(l: Level, s: Suite, pz: number, door: number, text: string, glyph: string): Piece {
  return add(l, { kind: "seal", x: door % l.w, y: Math.floor(door / l.w), dx: s.out[0], dy: s.out[1], pz, text, s: { glyph } });
}

/** A piece on the wall at (u, v), facing into the room. */
function onWall(l: Level, s: Suite, u: number, v: number, kind: PieceKind, more: Partial<Piece> = {}): Piece {
  const [x, y] = s.at(u, v);
  let dx = s.out[0], dy = s.out[1];
  if (u < s.lo) [dx, dy] = s.across;
  else if (u > s.hi) [dx, dy] = [-s.across[0], -s.across[1]];
  return add(l, { kind, x, y, dx, dy, ...more });
}
function onFloor(l: Level, s: Suite, u: number, v: number, kind: PieceKind, more: Partial<Piece> = {}): Piece {
  const [x, y] = s.at(u, v);
  return add(l, { kind, x, y, dx: s.out[0], dy: s.out[1], ...more });
}

// ------------------------------------------------------------------ the puzzles

const RIDDLES: [string, number][] = [["a goblin", 35], ["a kobold's hoard", 20], ["a dwarf's armour", 26], ["a halfling's supper", 12], ["a troll's head", 45], ["an ogre's club", 30]];
const WORDS = ["ashes", "umbra", "hush", "ember", "night", "cinder", "shadow", "hollow", "veil", "dusk", "soot", "wick"];
const PITCH = ["lowest", "low", "middle", "high", "highest"];
const SIDE = ["left", "middle", "right"];

/** How heavy something is, in the plate's own measure. */
export function heft(it: Item): number {
  const q = it.quantity || 1;
  switch (it.cls) {
    case "gold": return q * 0.01;
    case "potion": return q;
    case "scroll": return q * 0.3;
    case "missile": return q * (it.sub === "MI_LARGE_ROCK" ? 8 : it.sub === "MI_JAVELIN" ? 2 : 0.5);
    case "jewellery": return 0.5;
    case "wand": return 1;
    case "book": return 3;
    case "staff": return 5;
    case "weapon": { const w = DATA.items.weapons[it.sub]; return w?.dam && w.dam >= 14 || /GREAT|BATTLEAXE|EXECUTIONER|GIANT|LAJATANG|HALBERD|GLAIVE|BARDICHE|TRIDENT/.test(it.sub) ? 12 : /DAGGER|KNIFE|SHORT|RAPIER|WHIP|CLUB/.test(it.sub) ? 3 : 6; }
    case "armour": {
      const s = it.sub;
      if (/PLATE|CRYSTAL/.test(s)) return 30;
      if (/CHAIN|SCALE|SPLINT|BANDED|DRAGON|TROLL/.test(s)) return 20;
      if (/RING/.test(s)) return 14;
      if (/TOWER/.test(s)) return 20;
      if (/KITE/.test(s)) return 12;
      if (/LEATHER|BUCKLER/.test(s)) return 8;
      if (/HELMET/.test(s)) return 4;
      return 2;
    }
    default: return 2;
  }
}

type Maker = (g: Game) => boolean;

const PUZZLES: Record<Exclude<PuzzleKind, "observatory">, Maker> = {
  weights(g) {
    const l = g.level, s = carveSuite(l, 5, 4, [0], 3, 3);
    if (!s) return false;
    const [what, need] = pick(RIDDLES), pz = startPuzzle(l, "weights", s, { need });
    seal(l, s, pz, s.doors[0], `Carved over a pair of scales: “Bring me what ${what} weighs.”`, "scales");
    onFloor(l, s, 0, 2, "plate", { pz, s: { w: 0, need } });
    onWall(l, s, 1, s.d + 1, "gauge", { pz, s: { w: 0, need }, text: "A brass gauge, with a needle and a notch." });
    stockVault(g, s.vaults[0]);
    return true;
  },
  silence(g) {
    const l = g.level, s = carveSuite(l, 5, 5, [0], 3, 3);
    if (!s) return false;
    const pz = startPuzzle(l, "silence", s, { quiet: 0 });
    seal(l, s, pz, s.doors[0], "An ear is carved above the door, and under it: “Only silence is heard here.”", "ear");
    onFloor(l, s, 0, 3, "candle", { pz, s: { q: 0 }, text: "A tall candle. Its flame shivers at every sound." });
    stockVault(g, s.vaults[0]);
    return true;
  },
  darkness(g) {
    const l = g.level, s = carveSuite(l, 5, 5, [0], 3, 3);
    if (!s) return false;
    const word = pick(WORDS), pz = startPuzzle(l, "darkness", s, { word });
    seal(l, s, pz, s.doors[0], "Faint marks cover the door, too fine to read by this light.", "eye");
    for (const [u, v] of [[-2, 1], [2, 1], [-2, 5], [2, 5]]) onFloor(l, s, u, v, "brazier", { pz, s: { lit: 1 } });
    stockVault(g, s.vaults[0]);
    return true;
  },
  mirrors(g) {
    const l = g.level, s = carveSuite(l, 5, 5, [0], 3, 3);
    if (!s) return false;
    const pz = startPuzzle(l, "mirrors", s, {});
    seal(l, s, pz, s.doors[0], "A dark gem is set in the door, and around it a ring of carved sunbeams.", "sun");
    onWall(l, s, -3, 1, "crack", { pz, s: { path: "" }, text: "A crack in the rock, and through it a shaft of daylight, from who knows where." });
    // The beam goes across the first row to the far corner, back along the middle, and up to the door, if they are turned so.
    for (const [u, v] of [[2, 1], [2, 3], [0, 3]]) {
      const [x, y] = s.at(u, v);
      l.set(x, y, F.STATUE);
      onFloor(l, s, u, v, "mirror", { pz, s: { dir: random2(4) } });
    }
    const m = l.pieces!.filter((p) => p.pz === pz && p.kind === "mirror");
    // Never solved from the start.
    if (beam(l, pz).hit) m[2].s.dir = (Number(m[2].s.dir) + 1) % 4;
    l.pieces!.find((p) => p.pz === pz && p.kind === "crack")!.s.path = beam(l, pz).path;
    stockVault(g, s.vaults[0]);
    return true;
  },
  offering(g) {
    const l = g.level, s = carveSuite(l, 5, 4, [0], 3, 3);
    if (!s) return false;
    const pz = startPuzzle(l, "offering", s, {});
    seal(l, s, pz, s.doors[0], "Over the door: “Give me something you will miss.”", "hand");
    const [x, y] = s.at(0, 2);
    l.set(x, y, F.STATUE);
    onFloor(l, s, 0, 2, "altarstone", { pz, text: "A worn altar. Things have been left on it and thrown down again: a rusty spoon, a pebble, a broken arrow." });
    for (const [u, v] of [[-2, 1], [2, 2]]) { const [jx, jy] = s.at(u, v); l.dropItem(makeItem(0, pick(["missile", "potion", "scroll"])), jx, jy); }
    stockVault(g, s.vaults[0], -1);
    return true;
  },
  echoes(g) {
    const l = g.level, s = carveSuite(l, 5, 4, [0], 3, 3);
    if (!s) return false;
    const pitches = shuffle([0, 1, 2, 3, 4]), tune = Array.from({ length: 5 }, () => random2(5));
    const pz = startPuzzle(l, "echoes", s, { tune, at: 0 });
    seal(l, s, pz, s.doors[0], `A tune is carved over the door, a dot for each note: ${tune.map((n) => PITCH[n]).join(", ")}.`, "notes");
    for (let u = -2; u <= 2; u++) onFloor(l, s, u, 2, "bell", { pz, s: { pitch: pitches[u + 2], rung: 0 } });
    stockVault(g, s.vaults[0]);
    return true;
  },
  twolevers(g) {
    const l = g.level, s = carveSuite(l, 7, 4, [0], 3, 3);
    if (!s) return false;
    const pz = startPuzzle(l, "twolevers", s, {});
    seal(l, s, pz, s.doors[0], "Two hands are carved on the door, far apart, each holding a lever.", "hands");
    for (const u of [-4, 4]) onWall(l, s, u, 2, "pull", { pz, s: { at: -99 } });
    onWall(l, s, -1, s.d + 1, "dial", { pz, s: { at: -99 }, text: "A dial between the two levers' carvings." });
    stockVault(g, s.vaults[0]);
    return true;
  },
  sundial(g) {
    const l = g.level, s = carveSuite(l, 5, 5, [0], 3, 3);
    if (!s) return false;
    const [du, dv] = pick([[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1]] as [number, number][]);
    const pz = startPuzzle(l, "sundial", s, { du, dv });
    seal(l, s, pz, s.doors[0], "A sundial is carved on the door, with no sun.", "dial");
    const [sx, sy] = s.at(0, 3);
    l.set(sx, sy, F.STATUE);
    onFloor(l, s, 0, 3, "statue", { pz, s: { pose: "point" }, text: "A statue of a robed figure, one arm out as if to tell the hour." });
    onFloor(l, s, 2 * du, 3 + 2 * dv, "mark", { pz, text: "A groove worn into the floor, the shape of a long shadow's tip." });
    // The lantern starts where its light casts the shadow some other way.
    // The lantern starts off the line that would cast the shadow right.
    const onRay = (u: number, v: number) => [1, 2, 3].some((k) => u === -k * du && v === 3 - k * dv);
    const spots = [[-2, 1], [2, 1], [-2, 5], [2, 5], [0, 5], [-1, 1], [1, 5]].filter(([u, v]) => !onRay(u, v) && !(u === 2 * du && v === 3 + 2 * dv));
    const [lu, lv] = pick(spots);
    onFloor(l, s, lu, lv, "lantern", { pz, text: "A heavy lantern on the floor." });
    stockVault(g, s.vaults[0]);
    return true;
  },
  liars(g) {
    const l = g.level, s = carveSuite(l, 5, 4, [-2, 0, 2], 1, 2);
    if (!s) return false;
    const said = liarsRiddle();
    if (!said) return false;
    const pz = startPuzzle(l, "liars", s, { gold: said.treasure, open: [] });
    s.doors.forEach((door, i) => seal(l, s, pz, door, `The ${SIDE[i]} door.`, "door"));
    said.lines.forEach((line, i) => {
      const [x, y] = s.at(-2 + i * 2, 2);
      l.set(x, y, F.STATUE);
      onFloor(l, s, -2 + i * 2, 2, "statue", { pz, s: { pose: "speak", i }, text: `The ${SIDE[i]} statue says: “${line}”` });
    });
    stockVault(g, s.vaults[said.treasure], 1);
    return true;
  },
  drowned(g) {
    const l = g.level, s = carveSuite(l, 5, 5, [0], 3, 3);
    if (!s) return false;
    // The valve is somewhere out in the dungeon, not far.
    const valve = valveSpot(l, s);
    if (!valve) return false;
    const pz = startPuzzle(l, "drowned", s, {});
    seal(l, s, pz, s.doors[0], "A door half under the water. Pipes run from it into the walls.", "wave");
    // Wading in at the front; then deep.
    s.room.forEach((c, k) => { l.feat[c] = k < s.w ? F.SHALLOW_WATER : F.DEEP_WATER; });
    onWall(l, s, 1, s.d + 1, "pull", { pz, s: { at: -99, under: 1 } });
    add(l, { kind: "valve", x: valve[0], y: valve[1], dx: valve[2], dy: valve[3], pz, s: { t: -99 }, text: "A rusty iron wheel on a pipe that runs off into the rock." });
    l.dirtyCells.clear();
    stockVault(g, s.vaults[0], 1);
    return true;
  },
};

/** Three statements, one of them a lie, that tell which door is the right one, and only one. */
function liarsRiddle(): { lines: string[]; treasure: number } | undefined {
  type St = [kind: "mine" | "notmine" | "at" | "notat", j: number];
  const truth = (st: St, i: number, t: number) => st[0] === "mine" ? t === i : st[0] === "notmine" ? t !== i : st[0] === "at" ? t === st[1] : t !== st[1];
  const say = (st: St) => st[0] === "mine" ? "The treasure is behind my door." : st[0] === "notmine" ? "Nothing waits behind my door." : st[0] === "at" ? `The treasure is behind the ${SIDE[st[1]]} door.` : `The ${SIDE[st[1]]} door hides no treasure.`;
  for (let tries = 0; tries < 500; tries++) {
    const sts: St[] = [0, 1, 2].map(() => [pick(["mine", "notmine", "at", "notat"] as const), random2(3)]);
    const fits: [number, number][] = [];
    for (let t = 0; t < 3; t++) for (let liar = 0; liar < 3; liar++) if (sts.every((st, i) => truth(st, i, t) === (i !== liar))) fits.push([t, liar]);
    if (fits.length === 1) return { lines: sts.map(say), treasure: fits[0][0] };
  }
  return undefined;
}

function valveSpot(l: Level, s: Suite): [number, number, number, number] | undefined {
  const sx = (s.entrance % l.w) + s.out[0], sy = Math.floor(s.entrance / l.w) + s.out[1];
  const dist = new Map<number, number>([[l.idx(sx, sy), 0]]), queue: [number, number][] = [[sx, sy]];
  for (let qi = 0; qi < queue.length; qi++) {
    const [cx, cy] = queue[qi], dd = dist.get(l.idx(cx, cy))!;
    if (dd >= 22) continue;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy, i = l.idx(nx, ny);
      if (dist.has(i) || l.get(nx, ny) !== F.FLOOR || s.room.includes(i)) continue;
      dist.set(i, dd + 1);
      queue.push([nx, ny]);
    }
  }
  const spots: [number, number, number, number][] = [];
  for (const [i, dd] of dist) {
    if (dd < 6) continue;
    const cx = i % l.w, cy = Math.floor(i / l.w);
    for (const [dx, dy] of DIRS) if (solidWall(l, cx + dx, cy + dy)) spots.push([cx + dx, cy + dy, -dx, -dy]);
  }
  return spots.length ? pick(spots) : undefined;
}

/** Where the light from the crack goes, as the mirrors stand: the cells it turns in, and whether it reaches the door's gem. */
export function beam(l: Level, pz: number): { path: string; hit: boolean } {
  const crack = l.pieces?.find((p) => p.pz === pz && p.kind === "crack"), door = l.puzzles?.[pz]?.doors[0];
  if (!crack || door === undefined) return { path: "", hit: false };
  const D: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let x = crack.x, y = crack.y, dx = crack.dx!, dy = crack.dy!;
  const pts = [`${x},${y}`];
  for (let n = 0; n < 40; n++) {
    x += dx; y += dy;
    if (l.idx(x, y) === door) { pts.push(`${x},${y}`); return { path: pts.join(";"), hit: true }; }
    const m = pieceAt(l, x, y, "mirror");
    if (m) { pts.push(`${x},${y}`); [dx, dy] = D[Number(m.s.dir) % 4]; continue; }
    if (l.get(x, y) !== F.FLOOR) { pts.push(`${x},${y}`); break; }
  }
  return { path: pts.join(";"), hit: false };
}

export function placePuzzleRoom(g: Game, force?: PuzzleKind): boolean {
  const l = g.level;
  if (!force && (!BRANCHES.has(l.branch) || !oneChanceIn(PUZZLE_ONE_IN))) return false;
  const kinds = force ? [force] : shuffle(Object.keys(PUZZLES) as (keyof typeof PUZZLES)[]);
  for (const k of kinds.slice(0, 3)) if (k !== "observatory" && PUZZLES[k as keyof typeof PUZZLES](g)) return true;
  return false;
}

/** The puzzle is solved: its door (or the one chosen) goes up. */
export function solve(g: Game, pz: number, door?: number, quiet = false): void {
  const l = g.level, z = l.puzzles?.[pz];
  if (!z || (z.done && door === undefined)) return;
  z.done = 1;
  for (const c of door !== undefined ? [door] : z.doors) liftDoor(g, c);
  if (!quiet) g.msg("With a deep grinding of stone, the sealed door rises into the ceiling!", "yellow");
  for (const p of l.pieces ?? []) if (p.pz === pz) { p.s.done = 1; touch(p); }
}

export function liftDoor(g: Game, cell: number): void {
  const l = g.level, x = cell % l.w, y = Math.floor(cell / l.w);
  if (l.feat[cell] === F.FLOOR) return;
  l.set(x, y, F.FLOOR);
  g.sfx({ k: "lever", x, y, doorX: x, doorY: y });
  g.hooks.featChanged?.();
  g.noise(x, y, 10);
}

// ------------------------------------------------------------------ the scenes

const NAMES = ["Hrolf", "Edda", "Marro", "Selwyn", "Tamsin", "Brick", "Odile", "Fenwick", "Ysolde", "Gorm", "Pell", "Ilse"];
const DISHES = ["roast", "stew", "pie", "on a stick", "with mushrooms", "soup"];
const NOTES = [
  "Day four. The lamp oil is nearly gone. I hear something dragging, always just past the light. Tomorrow I turn back. I",
  "If anybody finds this: I went on alone. The others wanted to rest. Something has been following us since the stairs and I think it",
  "Note to self: do NOT open the barred door on the floor below. Whatever is in there knocks politely. That is the worst",
];
const ESCAPES = [
  "Scratched into the flagstone: “NOT DOWN. THERE IS NO DOWN. ONLY MORE WALL.”",
  "A note, weighted with a stone: “The rope is forty feet. The wall is more than forty feet. I am going anyway.”",
  "A note, folded small: “Saw lights in the windows below. If they are windows I can climb in. If they are eyes,",
  "A note, in two hands. The first: “We go at dusk.” The second, later and shakier: “He went at dusk.”",
];

/** An empty balcony, nothing standing on it yet: its two open floor rows. */
function freeBalcony(l: Level) {
  return shuffle([...l.balconies]).find((b) => [1, 2].every((row) => [-1, 0, 1].every((i) => !pieceAt(l, ...balconyCell(b, row, i)))));
}

const TAVERNS = ["The Merry Rat", "The Gilded Newt", "The Last Drop", "The Drowned Lantern", "The Happy Kobold"];

function openSpot(l: Level, r: number, avoid = 3): [number, number] | undefined {
  for (let n = 0; n < 400; n++) {
    const x = 2 + random2(l.w - 4), y = 2 + random2(l.h - 4);
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r && ok; dx++) if (!isFloor(l, x + dx, y + dy) || pieceAt(l, x + dx, y + dy) || l.vault[l.idx(x + dx, y + dy)]) ok = false;
    if (!ok || l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < avoid + r)) continue;
    if (l.items.some((it) => Math.abs(it.x - x) <= r && Math.abs(it.y - y) <= r)) continue;
    return [x, y];
  }
  return undefined;
}

/** A stretch of `n` wall cells, with open floor two deep in front of it: the first wall cell, along, and facing. */
function wallRun(l: Level, n: number): { x: number; y: number; ax: number; ay: number; dx: number; dy: number } | undefined {
  for (let k = 0; k < 600; k++) {
    const x = 2 + random2(l.w - 4), y = 2 + random2(l.h - 4);
    for (const [dx, dy] of shuffle([...DIRS])) {
      const ax = dy !== 0 ? 1 : 0, ay = dy !== 0 ? 0 : 1;
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        const wx = x + ax * i, wy = y + ay * i;
        if (!solidWall(l, wx, wy) || !isFloor(l, wx + dx, wy + dy) || !isFloor(l, wx + 2 * dx, wy + 2 * dy) || pieceAt(l, wx + dx, wy + dy) || chestAt(l, wx + dx, wy + dy)) ok = false;
      }
      if (ok && !l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < 4)) return { x, y, ax, ay, dx, dy };
    }
  }
  return undefined;
}

type Scene = (g: Game) => boolean;

const SCENES: Record<string, Scene> = {
  laststand(g) {
    const l = g.level, c = openSpot(l, 2);
    if (!c) return false;
    const [x, y] = c;
    add(l, { kind: "skeleton", x, y, dx: pick([-1, 1]), dy: 0, s: { pose: "stand" }, text: "The bones of an adventurer, still on their feet, sword raised against whatever came next." });
    add(l, { kind: "lamp", x: x + 1, y, s: { lit: 1 }, text: "A lantern, somehow still burning." });
    for (const [ox, oy] of [[2, 0], [-2, 1], [0, 2], [-1, -2], [2, -2], [1, 2], [-2, -1]].slice(0, 5 + random2(3))) add(l, { kind: "corpse", x: x + ox, y: y + oy, s: { c: random2(4), r: random2(8) }, text: "The remains of some dead beast, long dried out." });
    return true;
  },
  camp(g) {
    const l = g.level, c = openSpot(l, 1);
    if (!c) return false;
    const [x, y] = c, [dx, dy] = pick(DIRS);
    add(l, { kind: "bedroll", x, y, dx, dy, s: {}, text: "A bedroll, thrown back as if somebody got up in a hurry." });
    add(l, { kind: "ashes", x: x - dy, y: y + dx, s: {}, text: "The ashes of a campfire, long cold." });
    add(l, { kind: "note", x: x + dy, y: y - dx, s: {}, text: `A note, in a shaky hand: “${pick(NOTES)}”` });
    add(l, { kind: "drag", x, y, dx, dy, s: {}, text: "Drag marks, leading off into the dark." });
    return true;
  },
  kitchen(g) {
    const l = g.level, w = wallRun(l, 3);
    if (!w) return false;
    add(l, { kind: "board", x: w.x + w.ax, y: w.y + w.ay, dx: w.dx, dy: w.dy, s: {}, text: `Scrawled on a board in goblin letters: “TODAY: ${pick(NAMES)} ${pick(DISHES)}. YESTERDAY: ${pick(NAMES)}.”` });
    add(l, { kind: "pot", x: w.x + w.ax + w.dx, y: w.y + w.ay + w.dy, s: {}, text: "A big iron pot, still bubbling. You'd rather not look in." });
    add(l, { kind: "bones", x: w.x + w.dx, y: w.y + w.dy, s: { n: 2 }, text: "Gnawed bones, neatly piled." });
    return true;
  },
  barred(g) {
    const l = g.level, s = carveSuite(l, 3, 3, [], 1, 1, { shared: true, open: false });
    if (!s) return false;
    const ex = s.entrance % l.w, ey = Math.floor(s.entrance / l.w);
    l.set(ex, ey, F.SEALED_DOOR);
    l.dirtyCells.clear();
    add(l, { kind: "bar", x: ex, y: ey, dx: s.out[0], dy: s.out[1], s: { up: 0 }, text: "A heavy bar across the door, on this side. Someone wanted whatever is in there kept in." });
    add(l, { kind: "claws", x: ex + s.out[0], y: ey + s.out[1], dx: s.out[0], dy: s.out[1], s: {}, text: "Deep claw marks in the floor, leading to the door." });
    const def = pickMonster(l.branch, Math.min(l.depth + 3, 27));
    const [mx, my] = s.at(0, 2);
    const m = def && spawnMonster(l, def, mx, my, absDepth(l.branch, l.depth) + 3);
    if (m) m.state = "asleep";
    stockVault(g, s.room, -1);
    return true;
  },
  library(g) {
    const l = g.level, w = wallRun(l, 3);
    if (!w) return false;
    for (let i = 0; i < 3; i++) add(l, { kind: "shelf", x: w.x + w.ax * i, y: w.y + w.ay * i, dx: w.dx, dy: w.dy, s: { r: random2(3) }, text: "A bookshelf, its lower shelves rotted by the water." });
    for (let i = -1; i <= 3; i++) for (let d = 1; d <= 2; d++) { const x = w.x + w.ax * i + w.dx * d, y = w.y + w.ay * i + w.dy * d; if (isFloor(l, x, y) && !pieceAt(l, x, y) && !chestAt(l, x, y)) l.feat[l.idx(x, y)] = F.SHALLOW_WATER; }
    add(l, { kind: "page", x: w.x + w.dx, y: w.y + w.dy, s: {}, text: "A soggy page. Only a few words can still be read: “...the bells must sound in their order...”" });
    add(l, { kind: "page", x: w.x + w.ax * 2 + w.dx * 2, y: w.y + w.ay * 2 + w.dy * 2, s: {}, text: "A floating page, the ink run: “...dig where the map's X falls...”" });
    l.dropItem(makeItem(g.depthLevel() + 2, "scroll"), w.x + w.ax + w.dx * 2, w.y + w.ay + w.dy * 2);
    l.dirtyCells.clear();
    return true;
  },
  statues(g) {
    const l = g.level, c = openSpot(l, 2);
    if (!c) return false;
    const [x, y] = c, [dx, dy] = pick(DIRS);
    for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      l.set(x + ox, y + oy, F.STATUE);
      add(l, { kind: "victim", x: x + ox, y: y + oy, dx, dy, s: { p: random2(3) }, text: "A statue of an adventurer, face frozen in terror. Like the others, it stares the same way." });
    }
    l.dirtyCells.clear();
    return true;
  },
  chalk(g) {
    const l = g.level, w = wallRun(l, 1);
    if (!w) return false;
    const stage = Math.min(2, Math.floor(l.depth / 4));
    add(l, { kind: "chalk", x: w.x, y: w.y, dx: w.dx, dy: w.dy, s: { n: stage }, text: ["Chalk drawings, a child's: a family holding hands, a house, a sun.", "Chalk drawings: the family again, but something tall stands behind them.", "Chalk drawings: one huge eye, and many arms, and the family very small."][stage] });
    const w2 = wallRun(l, 1);
    if (w2) add(l, { kind: "chalk", x: w2.x, y: w2.y, dx: w2.dx, dy: w2.dy, s: { n: Math.min(2, stage + 1) }, text: "More chalk drawings, scratched hard into the stone." });
    return true;
  },
  tavern(g) {
    const l = g.level, w = wallRun(l, 3);
    if (!w) return false;
    const name = pick(TAVERNS);
    add(l, { kind: "sign", x: w.x + w.ax, y: w.y + w.ay, dx: w.dx, dy: w.dy, s: { name }, text: `A painted tavern sign: “${name}. Warm beds, cold ale, all welcome.” Far below any town.` });
    add(l, { kind: "table", x: w.x + w.ax + w.dx * 2, y: w.y + w.ay + w.dy * 2, s: {}, text: "A table set for supper. Long ago." });
    for (const [i, d] of [[0, 1], [2, 1], [1, 3]]) add(l, { kind: "bones", x: w.x + w.ax * i + w.dx * d, y: w.y + w.ay * i + w.dy * d, s: { n: random2(3) }, text: "The bones of a guest." });
    return true;
  },
  barrier(g) {
    const l = g.level, s = carveSuite(l, 2, 2, [], 1, 1, { shared: true, open: false });
    if (!s) return false;
    const ex = s.entrance % l.w, ey = Math.floor(s.entrance / l.w);
    l.set(ex, ey, F.CLEAR_STONE);
    l.vault[s.entrance] = 1;
    l.dirtyCells.clear();
    add(l, { kind: "barrier", x: ex, y: ey, dx: s.out[0], dy: s.out[1], s: { knocks: 0 }, text: "A shimmering barrier. Something is shut in behind it." });
    const [mx, my] = s.at(0, 1);
    add(l, { kind: "shade", x: mx, y: my, dx: s.out[0], dy: s.out[1], s: {} });
    return true;
  },
  piles(g) {
    const l = g.level, w = wallRun(l, 4);
    if (!w) return false;
    const rich = random2(4);
    for (let i = 0; i < 4; i++) {
      const x = w.x + w.ax * i + w.dx, y = w.y + w.ay * i + w.dy;
      add(l, { kind: "gear", x, y, dx: w.dx, dy: w.dy, s: { v: i }, text: `A neat pile: a helmet, a shield, a sword. ${["It is folded with care.", "Somebody stacked it straight.", "There are no bodies.", "The owner never came back for it."][i]}` });
      if (i === rich) l.dropItem(makeItem(g.depthLevel() + 3, pick(["armour", "weapon"])), x, y);
    }
    return true;
  },
  /** Somebody tried to climb down the outside. */
  rope(g) {
    const l = g.level, b = freeBalcony(l);
    if (!b) return false;
    const side = pick([-1, 1]), [x, y] = balconyCell(b, 2, side), cut = coinflip();
    add(l, { kind: "rope", x, y, dx: b.dx, dy: b.dy, s: { cut: cut ? 1 : 0 }, text: cut
      ? "A rope, knotted to the stone and run out over the edge. You pull it up: it ends a few feet down, cut clean."
      : "A rope, knotted to the stone and run out over the edge. It hangs straight down into the cloud, quite still. Nothing answers when you tug it." });
    const [nx, ny] = balconyCell(b, 1, -side);
    add(l, { kind: "note", x: nx, y: ny, s: {}, text: pick(ESCAPES) });
    const [px, py] = balconyCell(b, 1, side);
    add(l, { kind: "gear", x: px, y: py, dx: b.dx, dy: b.dy, s: { v: 2 }, text: "A pack, left behind to be lighter. Whoever packed it meant to come back." });
    if (oneChanceIn(2)) l.dropItem(makeItem(g.depthLevel() + 2, pick(["potion", "scroll"] as const)), px, py);
    return true;
  },
  /** Somebody waited out here for help that came from the wrong direction. */
  ledge(g) {
    const l = g.level, b = freeBalcony(l);
    if (!b) return false;
    const [x, y] = balconyCell(b, 2, 0);
    add(l, { kind: "skeleton", x, y, dx: b.dx, dy: b.dy, s: { pose: "sit" }, text: "The bones of an adventurer, sitting at the very edge, looking out. Their hand is still raised, as if waving to something far off." });
    const s = pick([-1, 1]), [nx, ny] = balconyCell(b, 1, s), [ax, ay] = balconyCell(b, 2, -s);
    add(l, { kind: "note", x: nx, y: ny, s: {}, text: pick([
      "A note: “Lit the signal fire three nights running. Something saw it. Not the ones I hoped.”",
      "A note: “The birds come at noon. If I keep still they think I am stone. I have been very still.”",
      "A note: “No stairs down from here that I can find. So I wait. Someone always comes eventually.”",
    ]) });
    add(l, { kind: "ashes", x: ax, y: ay, s: {}, text: "A tiny signal fire, burned down to nothing." });
    return true;
  },
  shrine(g) {
    const l = g.level, w = wallRun(l, 5);
    if (!w) return false;
    add(l, { kind: "idol", x: w.x + w.ax * 2, y: w.y + w.ay * 2, dx: w.dx, dy: w.dy, s: {}, text: "A worn idol in an alcove. Its face has been rubbed smooth by many hands." });
    for (let i = 0; i < 5; i++) add(l, { kind: "bowl", x: w.x + w.ax * i + w.dx, y: w.y + w.ay * i + w.dy, s: { full: i === 2 ? 0 : 1, c: random2(4) }, text: i === 2 ? "An empty offering bowl, the only one." : "An offering bowl, full." });
    return true;
  },
};

/** Scenes of certain floors only (folk.ts). */
const OWN: Record<string, Scene> = {
  fireside(g) {
    const l = g.level, c = openSpot(l, 1);
    if (!c) return false;
    const [x, y] = c;
    add(l, { kind: "campfire", x, y, s: {}, text: "A small fire, fed with chair legs." });
    add(l, { kind: "bones", x: x + 1, y: y + 1, s: { n: 1 }, text: "Gnawed bones, still greasy." });
    return true;
  },
  pews(g) {
    const l = g.level, c = openSpot(l, 2);
    if (!c) return false;
    const [x, y] = c, [dx, dy] = pick(DIRS);
    for (let row = -1; row <= 1; row++) for (const s of [-1, 1]) add(l, { kind: "pew", x: x + dx * row + dy * s, y: y + dy * row + dx * s, dx, dy, s: {}, text: ["A pew. The wood is worn smooth.", "A pew. Somebody has scratched a row of tallies into the seat.", "A pew. The dust on it has been disturbed."][row + 1] });
    return true;
  },
  cart(g) {
    const l = g.level, c = openSpot(l, 1);
    if (!c) return false;
    const [dx, dy] = pick(DIRS);
    add(l, { kind: "cart", x: c[0], y: c[1], dx, dy, s: {}, text: "A mine cart, still loaded. The rails run on under the fallen rock." });
    if (oneChanceIn(2)) { const n = wallRun(l, 1); if (n) add(l, { kind: "board", x: n.x, y: n.y, dx: n.dx, dy: n.dy, s: {}, text: "Chalked on a board: “SHIFT 3. Out: 11. In:” and then nothing." }); }
    return true;
  },
};

export const SCENE_KINDS = Object.keys(SCENES);

export function placeScenes(g: Game, force?: string): number {
  const l = g.level;
  if (!force && !BRANCHES.has(l.branch)) return 0;
  let n = 0;
  if (force) { if (!(SCENES[force] ?? OWN[force])?.(g)) return 0; (l.scenes ??= []).push(force); return 1; }
  // What the floor has been comes first.
  const folk = FOLK[l.folk as Folk];
  if (folk) for (const k of folk.scenes) if (rand() < 0.75 && (SCENES[k] ?? OWN[k])?.(g)) { n++; l.scenes!.push(k); }
  for (const chance of folk ? [0.35] : [0.6, 0.25]) {
    if (rand() >= chance) continue;
    for (const k of shuffle(SCENE_KINDS.filter((s) => !l.scenes?.includes(s))).slice(0, 3)) if (SCENES[k](g)) { n++; (l.scenes ??= []).push(k); break; }
  }
  return n;
}

// ------------------------------------------------------------------ playing with them

/** How far the middle of a piece is from you, as you'd reach for it. */
function spot(p: Piece): [number, number] {
  if (p.dx !== undefined && WALLED.has(p.kind)) return [p.x + 0.5 + p.dx * 0.5, p.y + 0.5 + p.dy! * 0.5];
  return [p.x + 0.5, p.y + 0.5];
}
/** Pieces that sit on the face of a wall. */
export const WALLED = new Set<PieceKind>(["seal", "gauge", "crack", "pull", "dial", "valve", "board", "bar", "shelf", "chalk", "sign", "barrier", "idol", "tablet"]);
/** And those that are only looked at. */
const PLAIN = new Set<PieceKind>(["plate", "mark", "drag", "claws", "shade"]);

/** Whether a piece isn't there yet for this player: the Cartographer's X shows only to whoever has the whole map. */
export function hiddenFrom(g: Game, pc: Piece): boolean {
  return pc.kind === "xmark" && !pc.s.dug && ![0, 1, 2].every((i) => g.player.marks.get(`map_${i}`));
}

/** The piece you face and could reach, if any. */
export function pieceInReach(g: Game): Piece | undefined {
  const l = g.level, p = g.player;
  if (!l.pieces?.length) return undefined;
  let best: Piece | undefined, score = 9;
  for (const pc of l.pieces) {
    if (PLAIN.has(pc.kind) || pc.s.gone || hiddenFrom(g, pc)) continue;
    const [x, y] = spot(pc), dx = x - p.px, dy = y - p.py, d = Math.hypot(dx, dy);
    const reach = pc.kind === "landmark" ? 2.9 : pc.kind === "pull" ? 1.15 : pc.kind === "stars" ? 1.3 : 1.6;
    if (d > reach) continue;
    const off = d < 0.45 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * g.aimX + dy * g.aimY) / d)));
    if (off > 0.8 && pc.kind !== "stars") continue;
    const sc = off + d * 0.3;
    if (sc < score) { score = sc; best = pc; }
  }
  return best;
}

export function piecePrompt(g: Game, pc: Piece): string {
  const z = pc.pz !== undefined ? g.level.puzzles?.[pc.pz] : undefined;
  switch (pc.kind) {
    case "brazier": return pc.s.lit ? "[E] Smother the brazier" : "The brazier is out.";
    case "mirror": return "[E] Turn the mirror";
    case "bell": case "bigbell": return "[E] Ring the bell";
    case "pull": return Number(pc.s.down) ? "The lever is down." : "[E] Pull the lever";
    case "lantern": return "[E] Push the lantern";
    case "valve": return Number(pc.s.t) >= 0 ? "The valve is open." : "[E] Turn the valve";
    case "bar": return Number(pc.s.up) ? "" : "[E] Lift the bar";
    case "barrier": return "[E] Knock on the barrier";
    case "bowl": return pc.s.full ? "[E] Look at the bowl" : "[E] Look at the bowl; drop something here to fill it";
    case "altarstone": return z?.done ? "[E] Look at the altar" : "[E] Look at the altar; drop something here to offer it";
    case "seal": return z?.kind === "liars" && !z.done ? "[E] Read the door, or open it" : "[E] Read the door";
    case "xmark": return "[E] Dig at the X";
    case "pot": return Number(pc.s.empty) ? "[E] Look in the pot" : "[E] Drink from the stew";
    case "stars": return "[E] Look up at the painted stars";
    case "runetable": {
      const p = g.player;
      if (Number(pc.s.orb)) return Number(pc.s.ready) ? "[E] Take the Orb of Zot" : "The Orb of Zot lies in the bowl.";
      return p.hasOrb && !p.marks.get("orb_power") ? "[E] Set the Orb of Zot in the bowl" : "[E] Look at the table";
    }
    case "dial": return z?.kind === "observatory" ? "[E] Turn the dial" : "[E] Look at the dial";
    case "mappiece": case "journal": case "note": case "page": case "tablet": return "[E] Read it";
    default: return "[E] Look";
  }
}

/** E on a piece. */
export function usePiece(g: Game, pc: Piece): void {
  const l = g.level, z = pc.pz !== undefined ? l.puzzles?.[pc.pz] : undefined;
  const say = (t: string, c = "lightgrey") => g.msg(t, c);
  switch (pc.kind) {
    case "brazier":
      if (!pc.s.lit) { say("The brazier is cold."); return; }
      pc.s.lit = 0; touch(pc);
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "snuff" });
      if (z && !l.pieces!.some((o) => o.pz === pc.pz && o.kind === "brazier" && o.s.lit)) {
        const word = String(z.d.word);
        for (const o of l.pieces!) if (o.pz === pc.pz && o.kind === "seal") { o.s.word = word; touch(o); }
        say(`You smother the last brazier. In the dark, letters glow on the door: ${word.toUpperCase()}.`, "lightcyan");
      } else say("You smother the brazier. The room grows darker.");
      return;
    case "mirror": {
      if (z?.done) { say("The mirror won't turn any more."); return; }
      pc.s.dir = (Number(pc.s.dir) + 1) % 4; touch(pc);
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "grind" });
      const b = beam(l, pc.pz!), crack = l.pieces!.find((o) => o.pz === pc.pz && o.kind === "crack");
      if (crack) { crack.s.path = b.path; touch(crack); }
      if (b.hit) { say("The light strikes the gem in the door, and it blazes!", "yellow"); solve(g, pc.pz!); }
      else say("You turn the mirror. The light swings round.");
      return;
    }
    case "bell": ringBell(g, pc); return;
    case "pull": pullPiece(g, pc); return;
    case "lantern": pushLantern(g, pc); return;
    case "valve":
      if (Number(pc.s.t) >= 0) { say("The valve is open as far as it goes."); return; }
      pc.s.t = g.time; touch(pc);
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "valve" });
      say("You heave the wheel round. Somewhere, water gurgles away through the rock.", "lightcyan");
      return;
    case "bar":
      if (Number(pc.s.up)) return;
      pc.s.up = 1; touch(pc);
      l.set(pc.x, pc.y, F.DOOR);
      g.hooks.featChanged?.();
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "bar" });
      g.noise(pc.x, pc.y, 6);
      say("You lift the heavy bar. Behind the door, something stirs.", "yellow");
      return;
    case "barrier": knock(g, pc); return;
    case "bowl": say(pc.text ?? "A bowl."); return;
    case "seal":
      if (z?.kind === "liars" && !z.done) { chooseDoor(g, pc, z); return; }
      say(pc.s.word && !z?.done ? `${pc.text} Now letters glow on it: ${String(pc.s.word).toUpperCase()}.` : pc.text ?? "A sealed door.");
      return;
    case "gauge": say(`${pc.text} It reads ${Math.round(Number(pc.s.w))}; the notch is at ${pc.s.need}.`); return;
    case "candle": say(Number(pc.s.q) > 0.6 ? "The flame stands quite still." : pc.text ?? ""); return;
    case "pot": drinkStew(g, pc); return;
    case "runetable": useTable(g, pc); return;
    default:
      if (pc.kind === "mappiece" || pc.kind === "journal" || pc.kind === "xmark" || pc.kind === "bigbell" || pc.kind === "tablet" || pc.kind === "stars" || (pc.kind === "dial" && z?.kind === "observatory")) { useMystery(g, pc); return; }
      if (pc.text) { if (pc.kind === "note" || pc.kind === "page") g.read(pc.text, "lightgrey"); else say(pc.text); }
  }
}

// ------------------------------------------------------------------ the table in the Temple

/** How many runes the table in the Temple asks for, and how long the Orb lies in its bowl. */
export const TABLE_RUNES = 10, TABLE_SECS = 8;
const TABLE_TEXT = "A low table of black stone, carved all over with runes. A shallow bowl is sunk in its middle, and ten small hollows ring it.";

/** In the Temple, away from the altars and the way in: the table. Once only, however often it is entered. */
export function placeRuneTable(l: Level): void {
  if (l.branch !== "BRANCH_TEMPLE" || l.pieces?.some((p) => p.kind === "runetable")) return;
  const altars: [number, number][] = [];
  for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (l.get(x, y) === F.ALTAR) altars.push([x, y]);
  const cx = altars.length ? altars.reduce((a, [x]) => a + x, 0) / altars.length : l.w / 2, cy = altars.length ? altars.reduce((a, [, y]) => a + y, 0) / altars.length : l.h / 2;
  const clear = (x: number, y: number, r: number, ok: (f: F) => boolean) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (!ok(l.get(x + dx, y + dy) as F)) return false;
    return true;
  };
  let best: [number, number] | undefined, bd = Infinity;
  for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) {
    // Room all round it to walk, and nothing in the way of anything else.
    if (!clear(x, y, 1, (f) => f === F.FLOOR) || !clear(x, y, 2, (f) => f === F.FLOOR || isWallLike(f))) continue;
    if (l.items.some((f) => Math.abs(f.x - x) <= 1 && Math.abs(f.y - y) <= 1) || pieceAt(l, x, y)) continue;
    const d = Math.hypot(x - cx, y - cy);
    if (d < bd) { bd = d; best = [x, y]; }
  }
  // Failing that (a Temple of narrow ways, of trees or water): any floor away from what matters, where standing it doesn't cut
  // one part of the floor off from another.
  if (!best) {
    const open = (f: F) => !isSolid(f);
    const reach = (bx: number, by: number) => {
      const seen = new Uint8Array(l.w * l.h);
      let n = 0;
      const stack = [from];
      while (stack.length) {
        const i = stack.pop()!, x = i % l.w, y = (i / l.w) | 0;
        if (seen[i] || (x === bx && y === by) || !open(l.feat[i] as F)) continue;
        seen[i] = 1; n++;
        for (const [dx, dy] of DIRS) if (x + dx >= 0 && y + dy >= 0 && x + dx < l.w && y + dy < l.h) stack.push(l.idx(x + dx, y + dy));
      }
      return n;
    };
    // From the way in, or anywhere open.
    const up = l.stairs[0], from = up ? l.idx(up.x, up.y) : l.feat.findIndex((f) => open(f as F));
    const all = reach(-1, -1);
    const cands: [number, number, number][] = [];
    for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
      if (l.get(x, y) !== F.FLOOR || l.items.some((f) => f.x === x && f.y === y) || pieceAt(l, x, y)) continue;
      let floors = 0, bad = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const f = l.get(x + dx, y + dy) as F;
        if (f === F.FLOOR) floors++;
        else if (!isWallLike(f) && f !== F.SHALLOW_WATER && f !== F.DEEP_WATER && f !== F.TREE) bad = true;
      }
      // Beside lava or some such only if nothing else will do.
      if (floors >= 4) cands.push([x, y, Math.hypot(x - cx, y - cy) - floors + (bad ? 1000 : 0)]);
    }
    cands.sort((a, b) => a[2] - b[2]);
    for (const [x, y] of cands) if (reach(x, y) === all - 1) { best = [x, y]; break; }
    // And failing that, a niche cut for it in a wall, open to the floor.
    if (!best) {
      let bd2 = Infinity;
      for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
        if (!isWallLike(l.get(x, y) as F) || l.get(x, y) === F.PERMAROCK) continue;
        const floors = DIRS.filter(([dx, dy]) => l.get(x + dx, y + dy) === F.FLOOR).length;
        if (!floors) continue;
        const d = Math.hypot(x - cx, y - cy) - floors * 2;
        if (d < bd2) { bd2 = d; best = [x, y]; }
      }
    }
  }
  if (!best) return;
  const [x, y] = best;
  l.set(x, y, F.STATUE);
  add(l, { kind: "runetable", x, y, s: { orb: 0, ready: 0, t: -1, by: -1 }, text: TABLE_TEXT });
}

const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** E at the table: look at it; or, with the Orb, set it in its bowl with whatever runes you have; or, once it is done,
 *  take it back, charged if every hollow was lit and as it was if not. */
function useTable(g: Game, pc: Piece): void {
  const p = g.player, say = (t: string, c = "lightgrey") => g.msg(t, c);
  if (Number(pc.s.orb)) {
    if (!Number(pc.s.ready)) { say("The Orb of Zot lies in the bowl, its light rising and rising. It is not done.", "lightmagenta"); return; }
    const by = Number(pc.s.by);
    if (by !== p.uid && g.floor.games.some((o) => o.player.uid === by && o.player.hp > 0)) { say("It isn't yours to take."); return; }
    const full = tableFull(pc);
    p.hasOrb = true;
    Object.assign(pc.s, { orb: 0, ready: 0, t: -1, by: -1, n: 0 });
    touch(pc);
    if (!full) {
      p.marks.delete("orb_power");
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "orbback" });
      say("You lift the Orb of Zot out of the bowl. It is just as it was.", "lightmagenta");
      return;
    }
    p.marks.set("orb_power", 1);
    g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "orbtaken" });
    say("You lift the Orb of Zot out of the bowl. It is warm, and heavier than it was, and its light no longer flickers.", "lightmagenta");
    return;
  }
  if (p.hasOrb && p.marks.get("orb_power")) { say("The hollows brighten as you come near, then fade. There is nothing more for them to do.", "lightmagenta"); return; }
  if (p.hasOrb) {
    if (!g.canAct()) return;
    const n = Math.min(TABLE_RUNES, p.runes.length);
    p.hasOrb = false;
    Object.assign(pc.s, { orb: 1, ready: 0, t: g.world.time, by: p.uid, n });
    touch(pc);
    g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "empower" });
    say(n ? `You set the Orb of Zot in the bowl. Your runes blaze, and ${COUNT[n]} point${n > 1 ? "s" : ""} of light leap${n > 1 ? "" : "s"} from them into the hollows round it.`
      : "You set the Orb of Zot in the bowl. Its light stirs, but the hollows round it stay dark.", "lightmagenta");
    return;
  }
  say(`${TABLE_TEXT}${p.runes.length >= TABLE_RUNES ? " The hollows glow faintly as you come near." : ""}`);
}

/** Whether the Orb in the bowl had every hollow lit (an older table, without the count, had). */
export function tableFull(pc: Piece): boolean {
  return pc.s.n === undefined || Number(pc.s.n) >= TABLE_RUNES;
}

/** The table, each step: the Orb in its bowl is done after a while; awakened, if every hollow was lit. */
function tickTable(g: Game): void {
  for (const pc of g.level.pieces ?? []) {
    if (pc.kind !== "runetable" || !Number(pc.s.orb) || Number(pc.s.ready) || g.world.time - Number(pc.s.t) < TABLE_SECS) continue;
    pc.s.ready = 1;
    touch(pc);
    const full = tableFull(pc), n = Number(pc.s.n);
    g.sfx({ k: "piece", x: pc.x, y: pc.y, what: full ? "orbready" : "orbfizzle" });
    const text = full ? "The light in the bowl steadies. The Orb of Zot is ready."
      : `The light in the bowl gutters and sinks back. ${n ? `Only ${COUNT[n]} of the ten hollows ${n > 1 ? "were" : "was"} lit, and it was not enough.` : "None of the ten hollows was lit."}`;
    for (const o of g.floor.games) if (o.player.uid === Number(pc.s.by)) o.msg(text, full ? "lightmagenta" : "lightgrey");
  }
}

/** The goblins' stew: a mouthful, and what it does to you, poison, a change in you, or the Abyss; then the pot is empty. */
function drinkStew(g: Game, pc: Piece): void {
  const p = g.player;
  if (Number(pc.s.empty)) { g.msg(pc.text ?? "The pot is empty.", "lightgrey"); return; }
  if (!g.canAct() || p.attackCooldown > 0) return;
  p.attackCooldown = TURN_SECONDS;
  pc.s.empty = 1;
  pc.text = "A big iron pot, scraped clean. Something is burnt onto the bottom.";
  touch(pc);
  g.sfx({ k: "use", what: "slurp" });
  const r = rand();
  if (r < 0.45) {
    g.msg("You drink down the goblins' stew. Your stomach heaves: there was something in it that should not have been.", "lightgreen");
    g.poison(p, 3 + random2(4), null);
    return;
  }
  const mut = r < 0.85 ? harmlessMutation(p) : undefined;
  if (mut) {
    g.msg("You drink down the goblins' stew. It tastes of nothing you can name, and something in you changes.", "lightmagenta");
    mutate(g, mut);
    return;
  }
  g.msg("You drink down the goblins' stew. The room tilts, and keeps on tilting...", "magenta");
  banishPlayer(g, "The world falls away beneath you.");
}

function ringBell(g: Game, pc: Piece): void {
  const l = g.level, z = l.puzzles?.[pc.pz!];
  pc.s.rung = Number(pc.s.rung) + 1; touch(pc);
  g.sfx({ k: "bell", x: pc.x, y: pc.y, pitch: Number(pc.s.pitch) });
  g.noise(pc.x, pc.y, 8);
  if (!z || z.done) return;
  const tune = z.d.tune as number[], at = Number(z.d.at), p = Number(pc.s.pitch);
  if (tune[at] === p) {
    z.d.at = at + 1;
    if (at + 1 >= tune.length) { g.msg("The last note hangs in the air, and the door answers it.", "yellow"); solve(g, pc.pz!); }
  } else {
    z.d.at = tune[0] === p ? 1 : 0;
    if (at > 0) g.msg("The notes jangle together and die away.", "darkgrey");
  }
}

/** The two levers: each springs back up a moment after it is pulled; both must be down at once. */
const LEVER_HOLD = 1.8;
function pullPiece(g: Game, pc: Piece): void {
  const l = g.level, z = l.puzzles?.[pc.pz!];
  if (!z) return;
  if (z.done || Number(pc.s.down)) { g.msg("The lever is down.", "darkgrey"); return; }
  pc.s.down = 1; pc.s.at = g.time; touch(pc);
  g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "lever" });
  if (z.kind === "drowned") { solve(g, pc.pz!); return; }
  const both = l.pieces!.filter((o) => o.pz === pc.pz && o.kind === "pull");
  if (both.every((o) => Number(o.s.down))) solve(g, pc.pz!);
  else {
    g.msg("You pull the lever. It strains to spring back up.", "lightgrey");
    for (const o of l.pieces!) if (o.pz === pc.pz && o.kind === "dial") { o.s.at = g.time; touch(o); }
  }
}

function pushLantern(g: Game, pc: Piece): void {
  const l = g.level, z = l.puzzles?.[pc.pz!], p = g.player;
  if (!z) return;
  const dx = pc.x + 0.5 - p.px, dy = pc.y + 0.5 - p.py, [sx, sy] = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
  const nx = pc.x + sx, ny = pc.y + sy;
  if (!z.room.includes(l.idx(nx, ny)) || l.get(nx, ny) !== F.FLOOR || l.monsters.some((m) => m.tx === nx && m.ty === ny)) { g.msg("The lantern won't go that way.", "darkgrey"); return; }
  pc.x = nx; pc.y = ny; touch(pc);
  g.sfx({ k: "piece", x: nx, y: ny, what: "scrape" });
  const statue = l.pieces!.find((o) => o.pz === pc.pz && o.kind === "statue")!, mark = l.pieces!.find((o) => o.pz === pc.pz && o.kind === "mark")!;
  // The shadow falls from the statue away from the light, two cells long, if the light is straight or slantwise from it.
  const ax = statue.x - nx, ay = statue.y - ny, k = Math.max(Math.abs(ax), Math.abs(ay));
  const lined = k > 0 && (ax === 0 || ay === 0 || Math.abs(ax) === Math.abs(ay));
  if (lined && statue.x + Math.sign(ax) * 2 === mark.x && statue.y + Math.sign(ay) * 2 === mark.y) { g.msg("The statue's shadow falls exactly into the groove.", "yellow"); solve(g, pc.pz!); }
  else g.msg("You push the lantern. The statue's shadow swings across the floor.");
}

function chooseDoor(g: Game, pc: Piece, z: Puzzle): void {
  const l = g.level, door = l.idx(pc.x, pc.y), i = z.doors.indexOf(door);
  if (l.feat[door] === F.FLOOR) return;
  z.d.open = [...(z.d.open as number[]), i];
  liftDoor(g, door);
  pc.s.done = 1; touch(pc);
  if (i === z.d.gold) {
    z.done = 1;
    g.msg(`The ${SIDE[i]} door grinds up, and gold glints behind it!`, "yellow");
    for (const o of l.pieces!) if (o.pz === pc.pz) { o.s.done = 1; touch(o); }
    return;
  }
  g.msg(`The ${SIDE[i]} door grinds up, and something comes out!`, "lightred");
  const [vx, vy] = [z.vaults[i][0] % l.w, Math.floor(z.vaults[i][0] / l.w)];
  for (let n = 0; n < 2; n++) {
    const def = pickMonster(l.branch, Math.min(l.depth + 2, 27));
    const m = def && spawnMonster(l, def, vx, vy + 0, absDepth(l.branch, l.depth) + 2);
    if (m) { m.state = "hunt"; m.goalX = tileX(g.player); m.goalY = tileY(g.player); }
  }
}

function knock(g: Game, pc: Piece): void {
  const n = Number(pc.s.knocks) + 1;
  pc.s.knocks = n; touch(pc);
  g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "knock" });
  if (n === 1) g.msg("You knock. After a moment, something knocks back.", "lightgrey");
  else if (n === 2) g.msg("You knock again. It knocks back, the same way, a little harder.", "lightgrey");
  else if (n === 3) g.msg(`A voice behind the barrier, close to the glass: “${mysteryHint(g)}”`, "lightmagenta");
  else g.msg("It just knocks back.", "darkgrey");
}

/** Dropping something where a piece wants it. True if it was taken. */
export function offered(g: Game, item: Item, wasWorn: boolean): boolean {
  const l = g.level, p = g.player;
  if (!l.pieces?.length) return false;
  const near = (pc: Piece) => Math.hypot(pc.x + 0.5 - p.px, pc.y + 0.5 - p.py) < 1.7;
  const altar = l.pieces.find((pc) => pc.kind === "altarstone" && near(pc) && !l.puzzles?.[pc.pz!]?.done);
  if (altar) {
    if (!(item.used || wasWorn)) { g.msg(`The altar shudders, and ${itemName(item, { article: true })} is thrown back at your feet. It wants something you will miss.`, "darkgrey"); return false; }
    const z = l.puzzles![altar.pz!];
    g.msg(`You lay ${itemName(item, { article: true })} on the altar. It sinks into the stone.`, "yellow");
    g.sfx({ k: "piece", x: altar.x, y: altar.y, what: "take" });
    // Paid back, better.
    if (item.cls === "weapon" || item.cls === "armour") { if (!item.art && coinflip()) artefactFrom(item, g.depthLevel() + 6); else item.plus += 3; }
    else if (!item.art) artefactFrom(item, g.depthLevel() + 6);
    item.dropped = false;
    const c = z.vaults[0][random2(z.vaults[0].length)];
    l.dropItem(item, c % l.w, Math.floor(c / l.w));
    solve(g, altar.pz!);
    return true;
  }
  const bowl = l.pieces.find((pc) => pc.kind === "bowl" && !pc.s.full && near(pc));
  if (bowl) {
    bowl.s.full = 1; bowl.text = "An offering bowl, full now."; touch(bowl);
    g.msg(`You leave ${itemName(item, { article: true })} in the empty bowl. A warmth runs through you.`, "lightgreen");
    g.sfx({ k: "piece", x: bowl.x, y: bowl.y, what: "take" });
    p.hp = p.maxHp; p.mp = p.maxMp;
    addStatus(p, "hydrated", 120);
    return true;
  }
  return false;
}

/** A swing at nothing in particular: a bell or a lever in front of you. */
export function struck(g: Game, reach: number): boolean {
  const pc = pieceInReach(g);
  if (!pc || Math.hypot(spot(pc)[0] - g.player.px, spot(pc)[1] - g.player.py) > reach) return false;
  if (pc.kind === "bell" || pc.kind === "bigbell") { if (pc.kind === "bell") ringBell(g, pc); else useMystery(g, pc); return true; }
  if (pc.kind === "pull") { pullPiece(g, pc); return true; }
  return false;
}

/** A missile flies into (x, y). True if it struck something there and stops. */
export function shotInto(g: Game, x: number, y: number): boolean {
  const pc = g.level.pieces?.find((p) => p.x === x && p.y === y && (p.kind === "bell" || p.kind === "pull"));
  if (!pc) return false;
  if (pc.kind === "bell") ringBell(g, pc);
  else pullPiece(g, pc);
  return true;
}

/** A noise at (x, y): the silent room hears it. */
export function noiseHeard(g: Game, x: number, y: number, radius: number): void {
  const l = g.level;
  for (const [i, z] of (l.puzzles ?? []).entries()) {
    if (z.kind !== "silence" || z.done) continue;
    const c = z.room[Math.floor(z.room.length / 2)], cx = c % l.w, cy = Math.floor(c / l.w);
    if (Math.max(Math.abs(cx - x), Math.abs(cy - y)) > radius + 3) continue;
    z.d.quiet = g.time;
    const candle = l.pieces!.find((p) => p.pz === i && p.kind === "candle");
    if (candle && Number(candle.s.q) > 0) { candle.s.q = 0; touch(candle); }
  }
}

/** Words said aloud or written: a door that listens for one. True if it heard. */
export function wordsHeard(g: Game, text: string): boolean {
  const l = g.level, p = g.player, said = text.toLowerCase().replace(/[^a-z ]/g, " ");
  for (const [i, z] of (l.puzzles ?? []).entries()) {
    if (z.kind !== "darkness" || z.done || !said.split(/\s+/).includes(String(z.d.word))) continue;
    if (!z.room.includes(l.idx(tileX(p), tileY(p)))) continue;
    if (l.pieces!.some((o) => o.pz === i && o.kind === "brazier" && o.s.lit)) { g.msg("The door hears nothing.", "darkgrey"); return true; }
    g.msg(`You say “${z.d.word}”. The glowing letters flare, and the door answers.`, "yellow");
    solve(g, i);
    return true;
  }
  return false;
}

/** Once a step, for each floor. */
export function tickPieces(g: Game, dt: number): void {
  const l = g.level;
  tickTable(g);
  if (!l.puzzles?.length) return;
  const people = g.floor.games.map((o) => o.player).filter((p) => p.hp > 0);
  for (const [i, z] of l.puzzles.entries()) {
    if (z.done) continue;
    const mine = l.pieces!.filter((p) => p.pz === i);
    switch (z.kind) {
      case "weights": {
        const plate = mine.find((p) => p.kind === "plate")!, cell = l.idx(plate.x, plate.y);
        let w = 0;
        for (const it of l.items) if (l.idx(it.x, it.y) === cell) w += heft(it.item);
        for (const p of people) if (l.idx(tileX(p), tileY(p)) === cell) w += 70;
        for (const m of l.monsters) if (l.idx(m.tx, m.ty) === cell) w += 50;
        w = Math.round(w * 10) / 10;
        for (const p of mine) if ((p.kind === "plate" || p.kind === "gauge") && p.s.w !== w) { p.s.w = w; touch(p); }
        const need = Number(z.d.need);
        if (Math.abs(w - need) <= 3) {
          z.d.held = Number(z.d.held ?? 0) + dt;
          if (Number(z.d.held) > 1) { g.msg("The plate sinks with a click, and the needle settles on its notch.", "yellow"); solve(g, i); }
        } else z.d.held = 0;
        break;
      }
      case "silence": {
        const inside = people.some((p) => z.room.includes(l.idx(tileX(p), tileY(p))));
        const candle = mine.find((p) => p.kind === "candle")!;
        if (!inside) { z.d.quiet = g.time; z.d.inside = 0; if (Number(candle.s.q)) { candle.s.q = 0; touch(candle); } break; }
        if (!z.d.inside) { z.d.inside = 1; z.d.quiet = g.time; g.msg("Your footsteps ring out loudly in here.", "lightgrey"); g.noise(candle.x, candle.y, 14); z.d.quiet = g.time; }
        if (l.monsters.some((m) => m.team === "hostile" && m.alive() && z.room.includes(l.idx(m.tx, m.ty)))) z.d.quiet = g.time;
        const q = Math.min(1, (g.time - Number(z.d.quiet)) / 12), r = Math.round(q * 20) / 20;
        if (r !== candle.s.q) { candle.s.q = r; touch(candle); }
        if (q >= 1) { g.msg("In the perfect hush, the door slides open by itself.", "yellow"); solve(g, i, undefined, true); }
        break;
      }
      case "twolevers":
        for (const p of mine) if (p.kind === "pull" && Number(p.s.down) && g.time - Number(p.s.at) > LEVER_HOLD) { p.s.down = 0; touch(p); g.sfx({ k: "piece", x: p.x, y: p.y, what: "spring" }); }
        break;
      case "drowned": {
        const valve = mine.find((p) => p.kind === "valve")!, t = Number(valve.s.t);
        if (t < 0) break;
        const stage = g.time - t > 5 ? 2 : g.time - t > 2 ? 1 : 0;
        if (stage <= Number(z.d.stage ?? 0)) break;
        z.d.stage = stage;
        for (const c of z.room) {
          const f = l.feat[c];
          if (stage === 1 && f === F.DEEP_WATER) l.set(c % l.w, Math.floor(c / l.w), F.SHALLOW_WATER);
          if (stage === 2 && (f === F.SHALLOW_WATER || f === F.DEEP_WATER)) l.set(c % l.w, Math.floor(c / l.w), F.FLOOR);
        }
        g.hooks.featChanged?.();
        if (stage === 2) g.msg("The water has drained away, leaving a lever bare on the far wall.", "lightcyan");
        break;
      }
    }
  }
}
