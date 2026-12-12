// The third dimension: floor elevation and ceiling (or cliff) height for a level.
//
// The game itself is flat. This only decides how high things are drawn, so slopes stay gentle enough that nothing you
// could see on the flat map is hidden behind a rise. Floor heights are stored at cell corners and interpolated, so the
// ground has no gaps. They are worked out from the level's original layout and kept, so digging doesn't move the world.
import { ROOF_X, ROOF_Y, isRoof, onRoof, roofAir } from "../dungeon/roof";
import { ladderUp, stairFacing } from "../dungeon/stairs";
import { stepHeight } from "./stairs";
import { GXM, GYM, TILE, WALL_HEIGHT } from "../constants";
import { AIR_OUT, AIR_SIDE, balconyCell } from "../dungeon/balcony";
import { F, isWallLike } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { type Theme, themeOf } from "./themes";

const CW = GXM + 1, CH = GYM + 1;
/** Rooms larger than this are landscapes: they roll instead of having one level. */
const HALL = 260;

export function hash2(x: number, y: number): number {
  let h = (x * 73856093) ^ (y * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise in 0..1 with features about `cell` tiles across. */
function noise(x: number, y: number, cell: number, seed: number): number {
  const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(x / cell - gx), fy = s(y / cell - gy);
  const h = (a: number, b: number) => hash2(a * 7 + seed, b * 13 + seed * 3);
  return (h(gx, gy) * (1 - fx) + h(gx + 1, gy) * fx) * (1 - fy) + (h(gx, gy + 1) * (1 - fx) + h(gx + 1, gy + 1) * fx) * fy;
}

const isDoor = (f: F) => f === F.DOOR || f === F.OPEN_DOOR || f === F.RUNED_DOOR || f === F.SEALED_DOOR;
const isLiquid = (f: F) => f === F.SHALLOW_WATER || f === F.DEEP_WATER || f === F.LAVA;
/** Corner offsets in the order north-west, north-east, south-west, south-east. */
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;

/** How far the open air beside a balcony is drawn above and below its floor. */
export const AIR_UP = 9, AIR_DOWN = 7;
const enum Out { NONE, ARCH, FACADE, DECK, AIR }

export class Terrain {
  /** Cells that belong to a balcony. */
  private readonly out = new Uint8Array(GXM * GYM);
  /** Floor height at every cell corner. */
  private readonly floor = new Float32Array(CW * CH);
  /** Ceiling (under an open sky: cliff top) at every corner; used by rough rock. */
  private readonly topCorner = new Float32Array(CW * CH);
  /** The same per cell, for flat masonry ceilings and the lintels over doors. NaN = use the corners. */
  private readonly topCell = new Float32Array(GXM * GYM).fill(NaN);
  /** Surface height of water and lava cells. */
  private readonly surface = new Float32Array(GXM * GYM).fill(NaN);
  readonly theme: Theme;
  readonly sky: boolean;

  constructor(private readonly level: Level) {
    this.theme = themeOf(level.branch);
    this.sky = !!this.theme.sky;
    const seed = [...level.key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
    for (const b of level.balconies ?? []) for (let row = 1; row <= AIR_OUT; row++) for (let i = -AIR_SIDE; i <= AIR_SIDE; i++) {
      const [x, y] = balconyCell(b, row, i), side = Math.abs(i) > 1;
      if (level.inBounds(x, y)) this.out[y * GXM + x] = row === 1 ? (side ? Out.FACADE : Out.ARCH) : row === 2 && !side ? Out.DECK : Out.AIR;
    }
    // The top of the tower at the end: its nine cells are a ledge, and all round it is air.
    if (isRoof(level)) for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (onRoof(x, y)) this.out[y * GXM + x] = Out.DECK;
      else if (roofAir(x, y)) this.out[y * GXM + x] = Out.AIR;
    }
    const region = this.findRooms();
    this.raiseFloor(region, seed);
    this.raiseCeiling(region, seed);
  }

  private open(x: number, y: number): boolean {
    return !isWallLike(this.level.get(x, y));
  }

  /** Cells that are part of a space at least three tiles wide, grouped into rooms (index into `size`), or -1. */
  private findRooms(): { id: Int16Array; size: number[] } {
    const wide = new Uint8Array(GXM * GYM);
    const free = (x: number, y: number) => this.open(x, y) && !isDoor(this.level.get(x, y));
    for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) {
      let ok = true;
      for (let oy = -1; oy <= 1 && ok; oy++) for (let ox = -1; ox <= 1; ox++) if (!free(x + ox, y + oy)) { ok = false; break; }
      if (ok) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) wide[(y + oy) * GXM + x + ox] = 1;
    }
    const id = new Int16Array(GXM * GYM).fill(-1);
    const size: number[] = [];
    for (let s = 0; s < id.length; s++) {
      if (!wide[s] || id[s] >= 0) continue;
      const r = size.length, stack = [s];
      id[s] = r;
      let n = 0;
      while (stack.length) {
        const i = stack.pop()!;
        n++;
        for (const j of [i - 1, i + 1, i - GXM, i + GXM]) if (wide[j] && id[j] < 0) { id[j] = r; stack.push(j); }
      }
      size.push(n);
    }
    return { id, size };
  }

  private raiseFloor({ id, size }: { id: Int16Array; size: number[] }, seed: number): void {
    const l = this.level, amp = this.theme.relief ?? (this.theme.built ? 0.6 : 0.8);
    const rolling = (cx: number, cy: number) => (noise(cx, cy, 9, seed) * 0.75 + noise(cx, cy, 4.5, seed + 5) * 0.25 - 0.5) * 2.4 * amp;
    // Rooms are raised, sunken or level with the corridors.
    const step = size.map((n, r) => (n > HALL ? NaN : [-amp, 0, 0, amp][Math.floor(hash2(r * 5 + seed, n) * 4)]));
    const fixed = new Uint8Array(CW * CH), target = new Float32Array(CW * CH), pull = new Float32Array(CW * CH);
    for (let cy = 0; cy < CH; cy++) for (let cx = 0; cx < CW; cx++) {
      const c = cy * CW + cx;
      let room = -1, inside = true;
      for (const [ox, oy] of CORNERS) {
        const x = cx - ox, y = cy - oy;
        if (!l.inBounds(x, y) || !this.open(x, y)) continue;
        const r = id[y * GXM + x];
        if (r < 0 || (room >= 0 && r !== room)) inside = false;
        else room = r;
      }
      if (this.theme.built && (room < 0 || !Number.isNaN(step[room]))) {
        if (room >= 0 && inside) { fixed[c] = 1; target[c] = step[room]; }
      } else { target[c] = rolling(cx, cy); pull[c] = 0.35; }
      this.floor[c] = target[c];
    }
    this.sinkLiquids(fixed, target, rolling);
    // A pool can join rooms of different levels: let the floor beside it ramp instead of dropping off an edge.
    const wet = (cx: number, cy: number) => CORNERS.some(([ox, oy]) => isLiquid(l.get(cx - ox, cy - oy)));
    const steep: number[] = [];
    for (let cy = 1; cy < CH - 1; cy++) for (let cx = 1; cx < CW - 1; cx++) {
      const c = cy * CW + cx;
      if (fixed[c] && !wet(cx, cy) && [c - 1, c + 1, c - CW, c + CW].some((j) => fixed[j] && Math.abs(target[j] - target[c]) > 0.5)) steep.push(c);
    }
    for (const c of steep) for (const j of [c, c - 1, c + 1, c - CW, c + CW]) if (!wet(j % CW, (j / CW) | 0)) fixed[j] = 0;
    for (let c = 0; c < target.length; c++) if (fixed[c]) this.floor[c] = target[c];
    // Let everything in between settle into ramps. Cells holding a feature (door, stairs, altar...) are kept level, and
    // neighbouring ones share corners, so each touching group gets one height.
    const group = new Map<number, number[]>();
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const f = l.get(x, y), c = y * CW + x;
      if ((f <= F.FLOOR && !this.deck(x, y)) || isLiquid(f)) continue;
      const all = new Set([c, c + 1, c + CW, c + CW + 1]);
      for (const i of [...all]) for (const j of group.get(i) ?? []) all.add(j);
      const merged = [...all];
      for (const i of merged) group.set(i, merged);
    }
    const flat = [...new Set(group.values())];
    const h = this.floor;
    const mean = (cs: number[]) => cs.reduce((a, i) => a + h[i], 0) / cs.length;
    for (const g of flat) {
      const held = g.filter((i) => fixed[i]);
      if (!held.length) continue;
      const v = mean(held);
      for (const i of g) { h[i] = v; fixed[i] = 1; }
    }
    const level = () => {
      for (const g of flat) {
        if (fixed[g[0]]) continue;
        const v = mean(g);
        for (const i of g) h[i] = v;
      }
    };
    for (let it = 0; it < 120; it++) {
      for (let cy = 1; cy < CH - 1; cy++) for (let cx = 1; cx < CW - 1; cx++) {
        const c = cy * CW + cx;
        if (fixed[c]) continue;
        const avg = (h[c - 1] + h[c + 1] + h[c - CW] + h[c + CW]) / 4;
        h[c] = avg + (target[c] - avg) * pull[c];
      }
      level();
    }
  }

  /** Each pool gets one water level; its bed falls away from the shore. */
  private sinkLiquids(fixed: Uint8Array, target: Float32Array, rolling: (cx: number, cy: number) => number): void {
    const l = this.level, seen = new Uint8Array(GXM * GYM);
    for (let s = 0; s < seen.length; s++) {
      if (seen[s] || !isLiquid(l.feat[s] as F)) continue;
      const cells = [s];
      seen[s] = 1;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k], x = i % GXM;
        // Diagonals count: pools that touch at a corner share its height, so they must be one pool.
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const j = x + ox < 0 || x + ox >= GXM ? -1 : i + oy * GXM + ox;
          if (j >= 0 && j < seen.length && !seen[j] && isLiquid(l.feat[j] as F)) { seen[j] = 1; cells.push(j); }
        }
      }
      // Beside a room with its own level the water matches it; in the open it lies low.
      let sum = 0, n = 0, low = Infinity;
      for (const i of cells) for (const [ox, oy] of CORNERS) {
        const cx = (i % GXM) + ox, cy = ((i / GXM) | 0) + oy, c = cy * CW + cx;
        if (fixed[c]) { sum += target[c]; n++; }
        low = Math.min(low, rolling(cx, cy));
      }
      const shore = (n ? sum / n : Math.max(-0.5, low)) - 0.12;
      for (const i of cells) {
        this.surface[i] = shore + 0.05;
        const x = i % GXM, y = (i / GXM) | 0;
        for (const [ox, oy] of CORNERS) {
          const cx = x + ox, cy = y + oy, c = cy * CW + cx;
          let bank = false, deep = true;
          for (const [ax, ay] of CORNERS) {
            const f = l.get(cx - ax, cy - ay);
            if (!isWallLike(f) && !isLiquid(f)) bank = true;
            if (f === F.SHALLOW_WATER) deep = false;
          }
          fixed[c] = 1;
          target[c] = bank ? shore : shore - (deep ? 0.7 : 0.28);
        }
      }
    }
  }

  private raiseCeiling({ id, size }: { id: Int16Array; size: number[] }, seed: number): void {
    const l = this.level;
    // Steps from the nearest wall, for open cells.
    const dist = new Uint8Array(GXM * GYM);
    for (let pass = 1; pass <= 6; pass++) for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const i = y * GXM + x;
      if (dist[i] || !this.open(x, y)) continue;
      let edge = pass === 6;
      for (let oy = -1; oy <= 1 && !edge; oy++) for (let ox = -1; ox <= 1; ox++) {
        const n = l.inBounds(x + ox, y + oy) ? dist[(y + oy) * GXM + x + ox] : 0;
        if ((ox || oy) && (pass === 1 ? !this.open(x + ox, y + oy) : n === pass - 1)) { edge = true; break; }
      }
      if (edge) dist[i] = pass;
    }
    for (let cy = 0; cy < CH; cy++) for (let cx = 0; cx < CW; cx++) {
      const c = cy * CW + cx;
      if (this.sky) this.topCorner[c] = this.floor[c] + 3.3 + noise(cx, cy, 5, seed + 11) * 2.2 + noise(cx, cy, 2, seed + 23) * 0.8 + this.depth(cx, cy) * 0.8;
      else {
        let d = 6;
        for (const [ox, oy] of CORNERS) if (l.inBounds(cx - ox, cy - oy) && this.open(cx - ox, cy - oy)) d = Math.min(d, dist[(cy - oy) * GXM + cx - ox]);
        if (d === 6) d = 1;
        // Caverns open up away from their walls.
        this.topCorner[c] = this.floor[c] + WALL_HEIGHT + (d - 1) * 0.75 + noise(cx, cy, 4, seed + 11) * 1.1;
      }
    }
    const roomTop = size.map((n, r) => {
      const h = hash2(r * 11 + seed, n + 3);
      return n < 20 ? (h < 0.6 ? 0 : 0.8) : n < 60 ? [0, 1, 1, 2][Math.floor(h * 4)] : [1, 1.6, 2.4, 3][Math.floor(h * 4)];
    });
    // Some larger rooms have a raised centre.
    const coffer = size.map((n, r) => n >= 45 && hash2(r * 3 + 1, seed + n) < 0.45);
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const i = y * GXM + x, f = l.get(x, y);
      const base = Math.max(...CORNERS.map(([ox, oy]) => this.floor[(y + oy) * CW + x + ox]));
      if (isDoor(f) || f === F.GRATE) { this.topCell[i] = base + WALL_HEIGHT; continue; }
      if (!this.theme.built) continue;
      if (this.sky) { this.topCell[i] = 4.4; continue; }
      const r = id[i];
      // Measured from the room's own level, so the ceiling is flat even where its floor ramps.
      const rolls = r >= 0 && size[r] > HALL;
      const up = r < 0 ? 0 : roomTop[r] + (coffer[r] && dist[i] >= 3 ? 0.9 : 0);
      this.topCell[i] = (rolls ? 0.8 : Math.round(base / 0.3) * 0.3) + WALL_HEIGHT + up;
      if (this.topCell[i] < base + WALL_HEIGHT - 0.1) this.topCell[i] = base + WALL_HEIGHT;
    }
    if (isRoof(l)) {
      const deck = this.ground(ROOF_X + 0.5, ROOF_Y + 0.5);
      for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) if (this.out[y * GXM + x] === Out.AIR) this.topCell[y * GXM + x] = deck + AIR_UP;
    }
    // A balcony's archway has one lintel, and the air around the ledge one height.
    for (const b of l.balconies ?? []) {
      const [dx, dy] = balconyCell(b, 2, 0), deck = this.ground(dx + 0.5, dy + 0.5);
      const arch = [-1, 0, 1].map((i) => balconyCell(b, 1, i));
      const lintel = Math.max(...arch.flatMap(([x, y]) => CORNERS.map(([ox, oy]) => this.floor[(y + oy) * CW + x + ox]))) + WALL_HEIGHT;
      for (let row = 1; row <= AIR_OUT; row++) for (let i = -AIR_SIDE; i <= AIR_SIDE; i++) {
        const [x, y] = balconyCell(b, row, i);
        if (l.inBounds(x, y) && this.out[y * GXM + x] !== Out.FACADE) this.topCell[y * GXM + x] = row === 1 ? lintel : deck + AIR_UP;
      }
    }
  }

  /** How far (up to 4 tiles) a corner lies inside solid rock: cliffs climb away from open ground. */
  private depth(cx: number, cy: number): number {
    for (let r = 0; r < 4; r++) for (let y = cy - 1 - r; y <= cy + r; y++) for (let x = cx - 1 - r; x <= cx + r; x++) if (this.open(x, y)) return r;
    return 4;
  }

  // ---------------------------------------------------------------- queries

  /** Floor height (world units) at a position in tile coordinates. */
  ground(x: number, y: number): number {
    const gx = Math.max(0, Math.min(GXM - 1, Math.floor(x))), gy = Math.max(0, Math.min(GYM - 1, Math.floor(y)));
    const fx = Math.max(0, Math.min(1, x - gx)), fy = Math.max(0, Math.min(1, y - gy)), c = gy * CW + gx, h = this.floor;
    return (h[c] * (1 - fx) + h[c + 1] * fx) * (1 - fy) + (h[c + CW] * (1 - fx) + h[c + CW + 1] * fx) * fy;
  }

  /** The same at world coordinates. */
  readonly groundAt = (wx: number, wz: number): number => this.ground(wx / TILE, wz / TILE);

  /** Where creatures, missiles and effects are drawn from: the ground, or wading depth where the bed lies deeper. */
  stand(x: number, y: number): number {
    const g = this.ground(x, y), s = this.surface[Math.floor(y) * GXM + Math.floor(x)];
    return s - 0.3 > g ? s - 0.3 : g;
  }

  /** Like stand(), but on the steps of a staircase. Creatures don't sink into a stairwell, though things lie in it. */
  rest(x: number, y: number, thing: boolean): number {
    const cx = Math.floor(x), cy = Math.floor(y), f = this.level.get(cx, cy), down = f === F.STAIRS_DOWN;
    if (!(down ? thing : f === F.STAIRS_UP || f === F.EXIT_DUNGEON) || ladderUp(this.level, cx, cy)) return this.stand(x, y);
    const [dx, dy] = stairFacing(this.level, cx, cy);
    return this.stand(x, y) + stepHeight(down ? "down" : "up", ((x - cx - 0.5) * dx + (y - cy - 0.5) * dy) * TILE);
  }

  /** The same at world coordinates. */
  readonly standAt = (wx: number, wz: number): number => this.stand(wx / TILE, wz / TILE);

  cornerFloor(cx: number, cy: number): number {
    return this.floor[cy * CW + cx];
  }

  /** Ceiling or cliff height over the corner (cx, cy) of cell (x, y). */
  top(x: number, y: number, cx: number, cy: number): number {
    const i = y * GXM + x, v = this.topCell[i];
    return Number.isNaN(v) ? this.topCorner[cy * CW + cx] : v;
  }

  /** Lowest ceiling of a cell, for things that hang from it. */
  ceiling(x: number, y: number): number {
    return Math.min(...CORNERS.map(([ox, oy]) => this.top(x, y, x + ox, y + oy)));
  }

  /** Doorways keep a lintel even under an open sky. */
  roofed(x: number, y: number): boolean {
    const f = this.level.get(x, y);
    return (!this.sky || isDoor(f) || f === F.GRATE) && !this.deck(x, y);
  }

  /** The walkable ledge of a balcony. */
  deck(x: number, y: number): boolean {
    return this.level.inBounds(x, y) && this.out[y * GXM + x] === Out.DECK;
  }

  /** Wall beside a balcony's archway, seen from outside as well. */
  facade(x: number, y: number): boolean {
    return this.level.inBounds(x, y) && this.out[y * GXM + x] === Out.FACADE;
  }

  /** Solid to the game, but drawn as the open air around a balcony. */
  air(x: number, y: number): boolean {
    return this.level.inBounds(x, y) && this.out[y * GXM + x] === Out.AIR;
  }

  /** Surface of the water or lava in a cell (pools that appeared later lie on the ground). */
  surfaceAt(x: number, y: number): number {
    const s = this.surface[y * GXM + x];
    return Number.isNaN(s) ? this.ground(x + 0.5, y + 0.5) + 0.05 : s;
  }
}

const cache = new WeakMap<Level, { t: Terrain; feat: Uint8Array }>();

/** A level's terrain, worked out once. Only a wholesale change of the map (the Abyss shifting) makes a new one. */
export function terrainOf(level: Level): Terrain {
  const hit = cache.get(level);
  if (hit) {
    let changed = 0;
    for (let i = 0; i < hit.feat.length; i++) if (isWallLike(hit.feat[i] as F) !== isWallLike(level.feat[i] as F)) changed++;
    if (changed < 400) return hit.t;
  }
  const t = new Terrain(level);
  cache.set(level, { t, feat: level.feat.slice() });
  return t;
}
