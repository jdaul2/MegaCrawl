import type { Finale } from "../game/finale";
import { GXM, GYM } from "../constants";
import type { Item } from "../game/items";
import type { Chest } from "../game/chests";
import type { Marks } from "../game/marks";
import type { Prop } from "../game/props";
import type { Shop } from "../game/shops";
import type { Stock } from "../game/restock";
import type { Monster } from "../game/monster";
import type { Cloud, Marker } from "../game/magic";
import type { Trap } from "../game/traps";
import type { Lever } from "../game/secrets";
import type { Lock } from "../game/keys";
import type { Piece, Puzzle } from "../game/setpieces";
import { rand } from "../rng";
import type { Balcony } from "./balcony";
import { F, isOpaque, isSolid } from "./feature";

export interface FloorItem {
  item: Item;
  x: number;
  y: number;
  /** render offsets within the tile */
  ox: number;
  oy: number;
  /** Thrown here from (x, y) at this game time (out of a chest or a broken prop). */
  toss?: { x: number; y: number; at: number };
}

export interface StairLink {
  x: number;
  y: number;
  feat: F;
  /** destination branch id & depth (undefined -> leaves the dungeon) */
  destBranch?: string;
  destDepth?: number;
  /** index used to pair up/down stairs between levels */
  idx: number;
  label?: string;
  /** Timed portals: seconds left (counted while you're on this level, and only in Hardcore Mode). */
  expires?: number;
}

export class Level {
  readonly w = GXM;
  readonly h = GYM;
  feat = new Uint8Array(GXM * GYM);
  /** 1 = cell belongs to a vault (don't tunnel through) */
  vault = new Uint8Array(GXM * GYM);
  explored = new Uint8Array(GXM * GYM);
  /** Monster uid occupying each tile (0 = none) */
  mgrid = new Int32Array(GXM * GYM);
  /** door open animation progress (0 closed .. 1 open) keyed by index */
  doorAnim = new Map<number, number>();
  monsters: Monster[] = [];
  items: FloorItem[] = [];
  stairs: StairLink[] = [];
  vaultNames: string[] = [];
  /** Vault shop spec text (e.g. "antique weapon shop") by cell index; stock is generated on first visit. */
  shopSpecs = new Map<number, string>();
  shops = new Map<number, Shop>();
  /** Where you appear when entering the branch (otherwise on its exit); e.g. the edge of a labyrinth. */
  arrival?: [number, number];
  /** Announced on first arrival (ziggurat themes, Pandemonium lords). */
  title?: string;
  /** What this floor has been, and who it belongs to (see game/folk.ts). */
  folk?: string;
  /** Vault altar names (KFEAT, e.g. "altar_trog") by cell index, and the god of every altar. */
  altarSpecs = new Map<number, string>();
  altars = new Map<number, string>();
  spawnTimer = 0;
  /** Set when geometry changed and the renderer must rebuild. */
  dirty = true;
  dirtyCells = new Set<number>();
  wallFeat: F = F.ROCK;
  /** Ledges under the sky (see balcony.ts). Missing in saves from before there were any. */
  balconies: Balcony[] = [];
  /** Traps by cell index (see game/traps.ts). */
  traps = new Map<number, Trap>();
  /** Levers in the walls, by the cell of wall they are in (see game/secrets.ts). */
  levers?: Map<number, Lever>;
  /** Locked doors, by their cell (see game/keys.ts). */
  locks?: Map<number, Lock>;
  /** Pieces of puzzles and scenes, and the puzzles (see game/setpieces.ts). */
  pieces?: Piece[];
  puzzles?: Puzzle[];
  /** How many floors below this one the Cartographer's X is, as cut into the outside wall (see mysteries.ts). */
  cartoBelow?: number;
  /** The scenes laid out here, by name, for whoever has heard of them. */
  scenes?: string[];
  /** Weather blowing in through the windows and balconies, until a time of the game (see game/weather.ts). */
  weather?: { kind: string; until: number };
  /** Fliers on their way in from the sky (see game/arrivals.ts): what, to which balcony, and when they set off and land. */
  incoming?: { id: string; b: number; from: number; at: number }[];
  /** Vault trap names (KFEAT) by cell index, typed when the level is finished. */
  trapSpecs = new Map<number, string>();
  /** Spell clouds by cell index (see game/magic.ts). */
  clouds = new Map<number, Cloud>();
  /** Sigils of binding and Golubria's passages by cell index. */
  markers = new Map<number, Marker>();

  /** Treasure chests. Missing in saves from before there were any. */
  chests?: Chest[];
  /** Scenery that can be broken, by side of a cell (cell index * 4 + direction); kept by the renderer. */
  props?: Map<number, Prop>;
  /** What has happened here and can still be seen: stains and remains (see game/marks.ts). */
  marks?: Marks;
  /** Scenery that has been. */
  broken?: Set<number>;
  /** Where things were broken lately, and when: whoever comes by wonders (see game/habits.ts). */
  wrecks?: [number, number, number][];
  /** When somebody first came here, in the game's time. */
  since?: number;

  /** Public worlds: what there was at first (see restock.ts). */
  stock?: Stock;
  /** When the last player left. */
  leftAt?: number;
  /** The moon's business with whoever brought the Orb up here (game/finale.ts): on the top of a tower only, never saved. */
  finale?: Finale;

  constructor(public branch: string, public depth: number) {
    this.feat.fill(F.ROCK);
  }

  get key(): string {
    return `${this.branch}:${this.depth}`;
  }

  idx(x: number, y: number): number {
    return y * GXM + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < GXM && y < GYM;
  }

  get(x: number, y: number): F {
    if (!this.inBounds(x, y)) return F.PERMAROCK;
    return this.feat[y * GXM + x] as F;
  }

  set(x: number, y: number, f: F): void {
    if (!this.inBounds(x, y)) return;
    const i = y * GXM + x;
    if (this.feat[i] !== f) {
      this.feat[i] = f;
      this.dirtyCells.add(i);
    }
  }

  solid(x: number, y: number): boolean {
    return isSolid(this.get(x, y));
  }

  opaque(x: number, y: number): boolean {
    return isOpaque(this.get(x, y));
  }

  monsterAt(x: number, y: number): Monster | undefined {
    if (!this.inBounds(x, y)) return undefined;
    const uid = this.mgrid[y * GXM + x];
    if (!uid) return undefined;
    return this.monsters.find((m) => m.uid === uid);
  }

  placeMonster(m: Monster, x: number, y: number): void {
    m.tx = x;
    m.ty = y;
    m.px = x + 0.5;
    m.py = y + 0.5;
    this.monsters.push(m);
    this.mgrid[y * GXM + x] = m.uid;
  }

  moveMonster(m: Monster, x: number, y: number): void {
    // Pushed about by what killed it: it is no longer here.
    if (!this.monsters.includes(m)) return;
    if (this.mgrid[m.ty * GXM + m.tx] === m.uid) this.mgrid[m.ty * GXM + m.tx] = 0;
    m.tx = x;
    m.ty = y;
    this.mgrid[y * GXM + x] = m.uid;
  }

  removeMonster(m: Monster): void {
    if (this.mgrid[m.ty * GXM + m.tx] === m.uid) this.mgrid[m.ty * GXM + m.tx] = 0;
    this.monsters = this.monsters.filter((o) => o !== m);
  }

  itemsAt(x: number, y: number): FloorItem[] {
    return this.items.filter((f) => f.x === x && f.y === y);
  }

  dropItem(item: Item, x: number, y: number): FloorItem {
    const fi: FloorItem = { item, x, y, ox: (rand() - 0.5) * 0.5, oy: (rand() - 0.5) * 0.5 };
    this.items.push(fi);
    return fi;
  }

  /**
   * Line of sight between tile centres. Uses a supercover walk so that
   * diagonal gaps between two opaque cells block sight (as in Crawl).
   * Two cells of fog in between block it too.
   */
  los(x0: number, y0: number, x1: number, y1: number, maxDist = 7.5): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    if (dx * dx + dy * dy > maxDist * maxDist) return false;
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    if (n <= 1) return true;
    // Try a few slightly offset rays (approximates Crawl's permissive LOS)
    const offs = [0, 0.3, -0.3];
    for (const o of offs) {
      let ok = true, fog = 0;
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const fx = x0 + 0.5 + dx * t + (Math.abs(dy) > Math.abs(dx) ? o : 0);
        const fy = y0 + 0.5 + dy * t + (Math.abs(dx) >= Math.abs(dy) ? o : 0);
        const cx = Math.floor(fx);
        const cy = Math.floor(fy);
        if ((cx !== x0 || cy !== y0) && (cx !== x1 || cy !== y1) && (this.opaque(cx, cy) || (this.clouds.size && this.clouds.get(this.idx(cx, cy))?.type === "fog" && ++fog > 1))) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  /** Whether nothing stands between two points, in tiles: what the eye sees, where los() goes by whole tiles. */
  clearView(x0: number, y0: number, x1: number, y1: number): boolean {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.12);
    for (let i = 1; i < n; i++) {
      const cx = Math.floor(x0 + ((x1 - x0) * i) / n), cy = Math.floor(y0 + ((y1 - y0) * i) / n);
      if (this.opaque(cx, cy) || this.clouds.size && this.clouds.get(this.idx(cx, cy))?.type === "fog") return false;
    }
    return true;
  }

  /** Bresenham-style path for projectiles; stops at first solid cell. */
  lineCells(x0: number, y0: number, x1: number, y1: number): [number, number][] {
    const out: [number, number][] = [];
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 1; i <= n; i++) {
      const cx = Math.round(x0 + ((x1 - x0) * i) / n);
      const cy = Math.round(y0 + ((y1 - y0) * i) / n);
      out.push([cx, cy]);
    }
    return out;
  }

  randomFloor(pred?: (x: number, y: number) => boolean, tries = 4000): [number, number] | undefined {
    for (let i = 0; i < tries; i++) {
      const x = 1 + Math.floor(rand() * (GXM - 2));
      const y = 1 + Math.floor(rand() * (GYM - 2));
      if (this.get(x, y) === F.FLOOR && !this.mgrid[y * GXM + x] && (!pred || pred(x, y))) return [x, y];
    }
    return undefined;
  }

  /** Breadth-first distance map over walkable cells. */
  distanceMap(sx: number, sy: number, passable: (f: F, x: number, y: number) => boolean, maxDist = 60): Int16Array {
    const dist = new Int16Array(GXM * GYM).fill(-1);
    const qx = new Int16Array(GXM * GYM);
    const qy = new Int16Array(GXM * GYM);
    let head = 0, tail = 0;
    dist[sy * GXM + sx] = 0;
    qx[tail] = sx; qy[tail] = sy; tail++;
    while (head < tail) {
      const x = qx[head], y = qy[head]; head++;
      const d = dist[y * GXM + x];
      if (d >= maxDist) continue;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx = x + ox, ny = y + oy;
          if (!this.inBounds(nx, ny)) continue;
          const ni = ny * GXM + nx;
          if (dist[ni] >= 0) continue;
          if (!passable(this.feat[ni] as F, nx, ny)) continue;
          dist[ni] = d + 1;
          qx[tail] = nx; qy[tail] = ny; tail++;
        }
      }
    }
    return dist;
  }
}
