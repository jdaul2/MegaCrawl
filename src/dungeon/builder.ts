import { ROOF, buildRoof } from "./roof";
import { clearWays } from "../game/keepers";
import { GXM, GYM } from "../constants";
import { outlooks } from "../render/themes";
import { addBalconies } from "./balcony";
import { DATA, type MonsterDef } from "../data";
import {
  type Item, makeArmour, makeItem, makeJewellery, makeMissile, makeWeapon, newItem,
} from "../game/items";
import { Monster } from "../game/monster";
import { assignAltars, templeGods } from "../game/religion";
import { placeChests } from "../game/chests";
import { placeTraps } from "../game/traps";
import { HELLS, specialLayout } from "./special";
import { coinflip, oneChanceIn, pick, rand, random2, randomRange, rollDice, shuffle } from "../rng";
import { F, isSolid } from "./feature";
import { Level } from "./level";
import {
  type DungeonPlan, GEMS, HELL_LORDS, PAN_LORDS, RUNES, absDepth, bandFor, pickMonster,
} from "./population";
import {
  type ItemSpec, type PreparedVault, arrivalVaults, candidateVaults, chooseMonDef, depthMatches, itemSpecText,
  pickVault, placeVaults, prepareVault, uniquesFor,
} from "./vault";

/** No more monsters are added to a level that has this many already: not for more players, and not as wanderers. */
export const CROWD_CAP = 110;

export interface BuildContext {
  plan: DungeonPlan;
  placedUniques: Set<string>;
  /** The player's runes (shared with Player.runes), so runes you hold aren't generated again. */
  heldRunes?: string[];
  /** How many times the usual number of monsters, for more players (world.ts crowdFor). */
  crowd?: number;
}

interface Theme {
  wall: F;
  layout: "rooms" | "caves" | "city" | "mixed" | "open";
  water: number;
  trees: number;
  lava: number;
}

function themeFor(branch: string, depth: number): Theme {
  switch (branch) {
    case "BRANCH_LAIR": return { wall: F.ROCK, layout: "caves", water: 0.03, trees: 0.03, lava: 0 };
    case "BRANCH_SWAMP": return { wall: F.TREE, layout: "caves", water: 0.25, trees: 0.08, lava: 0 };
    case "BRANCH_SHOALS": return { wall: F.ROCK, layout: "open", water: 0.35, trees: 0.02, lava: 0 };
    case "BRANCH_SNAKE": return { wall: F.ROCK, layout: "caves", water: 0.02, trees: 0, lava: 0 };
    case "BRANCH_SPIDER": return { wall: F.ROCK, layout: "caves", water: 0, trees: 0, lava: 0 };
    case "BRANCH_SLIME": return { wall: F.SLIMY_WALL, layout: "caves", water: 0, trees: 0, lava: 0 };
    case "BRANCH_ORC": return { wall: F.ROCK, layout: "caves", water: 0, trees: 0, lava: 0 };
    case "BRANCH_ELF": return { wall: F.STONE, layout: "rooms", water: 0, trees: 0, lava: 0 };
    case "BRANCH_VAULTS": return { wall: F.STONE, layout: "city", water: 0, trees: 0, lava: 0 };
    case "BRANCH_CRYPT": return { wall: F.STONE, layout: "rooms", water: 0, trees: 0, lava: 0 };
    case "BRANCH_TOMB": return { wall: F.STONE, layout: "city", water: 0, trees: 0, lava: 0 };
    case "BRANCH_DEPTHS": return { wall: F.ROCK, layout: "mixed", water: 0.02, trees: 0, lava: 0.02 };
    case "BRANCH_ZOT": return { wall: F.CRYSTAL, layout: "rooms", water: 0, trees: 0, lava: 0 };
    case "BRANCH_TEMPLE": return { wall: F.STONE, layout: "rooms", water: 0, trees: 0, lava: 0 };
    case "BRANCH_VESTIBULE": return { wall: F.STONE, layout: "open", water: 0, trees: 0, lava: 0.02 };
    case "BRANCH_DIS": return { wall: F.METAL, layout: "city", water: 0, trees: 0, lava: 0 };
    case "BRANCH_GEHENNA": return { wall: F.ROCK, layout: "caves", water: 0, trees: 0, lava: 0.07 };
    case "BRANCH_COCYTUS": return { wall: F.ROCK, layout: "open", water: 0.22, trees: 0, lava: 0 };
    case "BRANCH_TARTARUS": return { wall: F.STONE, layout: "mixed", water: 0.02, trees: 0, lava: 0 };
    case "BRANCH_ABYSS": return { wall: pick([F.ROCK, F.STONE, F.METAL, F.CRYSTAL])!, layout: pick(["caves", "open", "mixed"] as const)!, water: oneChanceIn(3) ? 0.04 : 0, trees: 0, lava: oneChanceIn(4) ? 0.03 : 0 };
    case "BRANCH_PANDEMONIUM": return { wall: pick([F.ROCK, F.STONE, F.METAL, F.CRYSTAL])!, layout: pick(["rooms", "caves", "city", "mixed"] as const)!, water: 0, trees: 0, lava: oneChanceIn(3) ? 0.04 : 0 };
    case "BRANCH_SEWER": case "BRANCH_OSSUARY": case "BRANCH_BAILEY": case "BRANCH_TROVE": case "BRANCH_WIZLAB": case "BRANCH_DESOLATION": case "BRANCH_NECROPOLIS": case "BRANCH_ZIGGURAT":
      return { wall: F.STONE, layout: "rooms", water: 0, trees: 0, lava: 0 };
    case "BRANCH_ARENA": case "BRANCH_CRUCIBLE": return { wall: F.METAL, layout: "rooms", water: 0, trees: 0, lava: 0 };
    case "BRANCH_ICE_CAVE": case "BRANCH_VOLCANO": case "BRANCH_LABYRINTH": case "BRANCH_BAZAAR": case "BRANCH_GAUNTLET":
      return { wall: F.ROCK, layout: "caves", water: 0, trees: 0, lava: 0 };
    default: {
      const r = rand();
      const layout = depth > 2 && r < 0.18 ? "caves" : r < 0.35 ? "city" : r < 0.45 ? "mixed" : "rooms";
      return { wall: F.ROCK, layout, water: depth > 3 && oneChanceIn(4) ? 0.02 : 0, trees: 0, lava: depth > 10 && oneChanceIn(6) ? 0.01 : 0 };
    }
  }
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

interface Room { x: number; y: number; w: number; h: number }

export function carveRect(l: Level, x: number, y: number, w: number, h: number, f = F.FLOOR): void {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i > 0 && j > 0 && i < GXM - 1 && j < GYM - 1) l.set(i, j, f);
}

function carveCorridor(l: Level, x0: number, y0: number, x1: number, y1: number): void {
  let x = x0, y = y0;
  const horizFirst = coinflip();
  const step = (tx: number, ty: number) => {
    while (x !== tx) { x += Math.sign(tx - x); if (l.get(x, y) !== F.PERMAROCK && !l.vault[l.idx(x, y)]) l.set(x, y, F.FLOOR); }
    while (y !== ty) { y += Math.sign(ty - y); if (l.get(x, y) !== F.PERMAROCK && !l.vault[l.idx(x, y)]) l.set(x, y, F.FLOOR); }
  };
  if (horizFirst) { step(x1, y); step(x1, y1); } else { step(x, y1); step(x1, y1); }
}

function layoutRooms(l: Level, count = randomRange(10, 18), area?: Room): Room[] {
  const rooms: Room[] = [];
  const A = area ?? { x: 2, y: 2, w: GXM - 4, h: GYM - 4 };
  for (let tries = 0; tries < 400 && rooms.length < count; tries++) {
    const w = randomRange(4, 13), h = randomRange(3, 9);
    const x = A.x + random2(Math.max(1, A.w - w)), y = A.y + random2(Math.max(1, A.h - h));
    if (rooms.some((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
    let blocked = false;
    for (let j = y - 1; j <= y + h && !blocked; j++) for (let i = x - 1; i <= x + w; i++) if (l.vault[l.idx(i, j)]) { blocked = true; break; }
    if (blocked) continue;
    rooms.push({ x, y, w, h });
    carveRect(l, x, y, w, h);
  }
  const order = [...rooms].sort((a, b) => a.x - b.x);
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1], b = order[i];
    carveCorridor(l, a.x + random2(a.w), a.y + random2(a.h), b.x + random2(b.w), b.y + random2(b.h));
  }
  // Extra loops
  for (let k = 0; k < Math.floor(rooms.length / 3); k++) {
    const a = pick(rooms), b = pick(rooms);
    if (a !== b) carveCorridor(l, a.x + random2(a.w), a.y + random2(a.h), b.x + random2(b.w), b.y + random2(b.h));
  }
  // Doors at room entrances
  for (const r of rooms) {
    for (let i = r.x - 1; i <= r.x + r.w; i++) for (const j of [r.y - 1, r.y + r.h]) maybeDoor(l, i, j, true);
    for (let j = r.y; j < r.y + r.h; j++) for (const i of [r.x - 1, r.x + r.w]) maybeDoor(l, i, j, false);
  }
  return rooms;
}

function maybeDoor(l: Level, x: number, y: number, horizontalWall: boolean): void {
  if (l.get(x, y) !== F.FLOOR || l.vault[l.idx(x, y)]) return;
  const a = horizontalWall ? [l.get(x - 1, y), l.get(x + 1, y)] : [l.get(x, y - 1), l.get(x, y + 1)];
  if (a.every((f) => isSolid(f) && f !== F.DOOR) && rand() < 0.45) l.set(x, y, F.DOOR);
}

export function layoutCaves(l: Level, fill = 0.46): void {
  const g = new Uint8Array(GXM * GYM);
  for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) g[y * GXM + x] = rand() < fill ? 1 : 0;
  for (let it = 0; it < 5; it++) {
    const n = new Uint8Array(g);
    for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) {
      let c = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (g[(y + oy) * GXM + x + ox] || x + ox <= 0 || y + oy <= 0 || x + ox >= GXM - 1 || y + oy >= GYM - 1) c++;
      n[y * GXM + x] = c >= 5 ? 1 : 0;
    }
    g.set(n);
  }
  for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) {
    if (!g[y * GXM + x] && !l.vault[y * GXM + x]) l.set(x, y, F.FLOOR);
  }
}

function layoutCity(l: Level, wall: F): void {
  carveRect(l, 2, 2, GXM - 4, GYM - 4);
  const boxes: Room[] = [];
  for (let tries = 0; tries < 300 && boxes.length < 22; tries++) {
    const w = randomRange(5, 13), h = randomRange(5, 10);
    const x = randomRange(3, GXM - w - 4), y = randomRange(3, GYM - h - 4);
    if (boxes.some((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
    boxes.push({ x, y, w, h });
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (l.vault[l.idx(i, j)]) continue;
      const edge = i === x || j === y || i === x + w - 1 || j === y + h - 1;
      l.set(i, j, edge ? wall : F.FLOOR);
    }
    const doors = 1 + random2(2);
    for (let d = 0; d < doors; d++) {
      const side = random2(4);
      const dx = side < 2 ? x + 1 + random2(w - 2) : side === 2 ? x : x + w - 1;
      const dy = side >= 2 ? y + 1 + random2(h - 2) : side === 0 ? y : y + h - 1;
      if (!l.vault[l.idx(dx, dy)]) l.set(dx, dy, coinflip() ? F.DOOR : F.FLOOR);
    }
  }
  // Scatter pillars / rubble in the streets
  for (let k = 0; k < 60; k++) {
    const x = randomRange(3, GXM - 4), y = randomRange(3, GYM - 4);
    if (l.get(x, y) === F.FLOOR && !l.vault[l.idx(x, y)] && !boxes.some((r) => x >= r.x - 1 && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h)) l.set(x, y, wall);
  }
}

function layoutOpen(l: Level): void {
  layoutCaves(l, 0.38);
}

function sprinkle(l: Level, f: F, frac: number, blob = true): void {
  if (frac <= 0) return;
  const target = Math.floor(GXM * GYM * frac);
  let placed = 0;
  for (let tries = 0; tries < 400 && placed < target; tries++) {
    const p = l.randomFloor((x, y) => !l.vault[l.idx(x, y)]);
    if (!p) break;
    const [cx, cy] = p;
    const r = blob ? randomRange(1, 4) : 0;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r + 1) continue;
      if (l.get(x, y) === F.FLOOR && !l.vault[l.idx(x, y)]) {
        const deep = f === F.SHALLOW_WATER && (x - cx) ** 2 + (y - cy) ** 2 <= (r - 1) * (r - 1) && r >= 3 && coinflip();
        l.set(x, y, deep ? F.DEEP_WATER : f);
        placed++;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Vault stamping
// ---------------------------------------------------------------------------

export interface Spawn { x: number; y: number; kind: "mon" | "item" | "rune" | "orb"; mon?: ReturnType<typeof chooseMonDef>; awake?: boolean; band?: boolean; item?: ItemSpec | string }

export function stampVault(l: Level, v: PreparedVault, ox: number, oy: number, spawns: Spawn[]): { entries: [number, number][] } {
  const entries: [number, number][] = [];
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    const c = v.cells[y][x];
    const gx = ox + x, gy = oy + y;
    if (gx <= 0 || gy <= 0 || gx >= GXM - 1 || gy >= GYM - 1) continue;
    if (c.kind === "keep") continue;
    l.vault[l.idx(gx, gy)] = 1;
    if (c.kind === "feat") {
      l.set(gx, gy, c.f);
      if (c.shop) l.shopSpecs.set(l.idx(gx, gy), c.shop);
      if (c.trap) l.trapSpecs.set(l.idx(gx, gy), c.trap);
      if (c.altar) l.altarSpecs.set(l.idx(gx, gy), c.altar);
      continue;
    }
    l.set(gx, gy, F.FLOOR);
    if (c.entry) entries.push([gx, gy]);
    if (c.mon) {
      const pick = chooseMonDef(c.mon);
      // The obsidian bat is too much for the first floors a vault can come on in the Dungeon: a fire bat instead, until two
      // floors below the shallowest the vault allows.
      if (pick?.def?.id === "MONS_OBSIDIAN_BAT" && l.branch === "BRANCH_DUNGEON" && v.def.depth && !depthMatches(v.def.depth, l.branch, l.depth - 2)) pick.def = DATA.monsters.MONS_FIRE_BAT;
      if (pick) spawns.push({ x: gx, y: gy, kind: "mon", mon: pick, awake: c.mon.awake, band: c.mon.band });
    }
    if (c.item) spawns.push({ x: gx, y: gy, kind: "item", item: c.item });
    if (c.rune) spawns.push({ x: gx, y: gy, kind: "rune" });
    if (c.orb) spawns.push({ x: gx, y: gy, kind: "orb" });
  }
  l.vaultNames.push(v.def.name);
  return { entries };
}

function fitsAt(l: Level, v: PreparedVault, ox: number, oy: number): boolean {
  if (ox < 1 || oy < 1 || ox + v.w >= GXM - 1 || oy + v.h >= GYM - 1) return false;
  for (let y = -1; y <= v.h; y++) for (let x = -1; x <= v.w; x++) {
    if (l.vault[l.idx(ox + x, oy + y)]) return false;
  }
  return true;
}

export function placeVaultAnywhere(l: Level, v: PreparedVault, spawns: Spawn[], near?: [number, number]): [number, number] | undefined {
  const orient = v.def.orient ?? "float";
  for (let tries = 0; tries < 60; tries++) {
    let ox = randomRange(1, GXM - v.w - 2), oy = randomRange(1, GYM - v.h - 2);
    if (near) {
      ox = near[0] - Math.floor(v.w / 2) + randomRange(-4, 4);
      oy = near[1] - Math.floor(v.h / 2) + randomRange(-4, 4);
    }
    if (orient.includes("north")) oy = 1;
    if (orient.includes("south")) oy = GYM - v.h - 2;
    if (orient.includes("west")) ox = 1;
    if (orient.includes("east")) ox = GXM - v.w - 2;
    if (orient === "centre") { ox = Math.floor((GXM - v.w) / 2); oy = Math.floor((GYM - v.h) / 2); }
    if (!fitsAt(l, v, ox, oy)) continue;
    const { entries } = stampVault(l, v, ox, oy, spawns);
    // Tunnel each entry outward so it connects to the level
    for (const [ex, ey] of entries) tunnelOut(l, ex, ey);
    return [ox, oy];
  }
  return undefined;
}

function tunnelOut(l: Level, ex: number, ey: number): void {
  for (const [dx, dy] of shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][])) {
    let x = ex + dx, y = ey + dy;
    if (l.vault[l.idx(x, y)]) continue;
    for (let k = 0; k < 30 && l.inBounds(x, y) && x > 0 && y > 0 && x < GXM - 1 && y < GYM - 1; k++) {
      if (!isSolid(l.get(x, y))) return;
      if (l.vault[l.idx(x, y)]) break;
      l.set(x, y, F.FLOOR);
      x += dx; y += dy;
    }
    return;
  }
}

// ---------------------------------------------------------------------------
// Connectivity
// ---------------------------------------------------------------------------

function passableForConnect(f: F): boolean {
  return !isSolid(f) || f === F.DOOR || f === F.RUNED_DOOR;
}

/**
 * Crawl lets you step diagonally between two walls, but in real-time 3D a player's body
 * can't fit through a corner touch. Wherever two passable cells meet only diagonally
 * (both shared neighbours blocked), carve one of those neighbours into floor.
 */
export function openDiagonalSqueezes(l: Level): number {
  const blockCost = (x: number, y: number): number => {
    if (x <= 0 || y <= 0 || x >= GXM - 1 || y >= GYM - 1) return Infinity;
    const f = l.get(x, y);
    const wall = f <= F.SLIMY_WALL;
    let c = wall ? 1 : 4; // prefer plain walls over statues/fountains/etc.
    if (f === F.PERMAROCK || f === F.CLEAR_PERMAROCK) c += 50;
    if (l.vault[l.idx(x, y)]) c += 10;
    return c;
  };
  let carved = 0;
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let y = 1; y < GYM - 2; y++) for (let x = 1; x < GXM - 2; x++) {
      // 2x2 block: (x,y) (x+1,y) / (x,y+1) (x+1,y+1)
      const p = (dx: number, dy: number) => passableForConnect(l.get(x + dx, y + dy));
      let pair: [number, number][] | null = null;
      if (p(0, 0) && p(1, 1) && !p(1, 0) && !p(0, 1)) pair = [[x + 1, y], [x, y + 1]];
      else if (p(1, 0) && p(0, 1) && !p(0, 0) && !p(1, 1)) pair = [[x, y], [x + 1, y + 1]];
      if (!pair) continue;
      const [a, b] = pair;
      const ca = blockCost(a[0], a[1]), cb = blockCost(b[0], b[1]);
      if (!Number.isFinite(ca) && !Number.isFinite(cb)) continue;
      const [cx, cy] = ca < cb || (ca === cb && (x + y) % 2 === 0) ? a : b;
      const i = l.idx(cx, cy);
      const f = l.feat[i] as F;
      l.feat[i] = f === F.DEEP_WATER ? F.SHALLOW_WATER : F.FLOOR;
      l.dirtyCells.add(i);
      carved++;
      changed = true;
    }
    if (!changed) break;
  }
  return carved;
}

class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size(): number { return this.k.length; }
  push(key: number, val: number): void {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.k, v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      k[0] = lk; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

function components(l: Level): Int32Array {
  const comp = new Int32Array(GXM * GYM).fill(-1);
  let id = 0;
  const stack: number[] = [];
  for (let i = 0; i < GXM * GYM; i++) {
    if (comp[i] >= 0 || !passableForConnect(l.feat[i] as F)) continue;
    comp[i] = id;
    stack.push(i);
    while (stack.length) {
      const c = stack.pop()!;
      const cx = c % GXM, cy = (c / GXM) | 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox, ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= GXM || ny >= GYM) continue;
        const n = ny * GXM + nx;
        if (comp[n] < 0 && passableForConnect(l.feat[n] as F)) { comp[n] = id; stack.push(n); }
      }
    }
    id++;
  }
  return comp;
}

export function ensureConnected(l: Level): void {
  for (let pass = 0; pass < 300; pass++) {
    const comp = components(l);
    const sizes = new Map<number, number>();
    const inVault = new Set<number>();
    for (let i = 0; i < comp.length; i++) {
      if (comp[i] < 0) continue;
      sizes.set(comp[i], (sizes.get(comp[i]) ?? 0) + 1);
      if (l.vault[i]) inVault.add(comp[i]);
    }
    // Fill tiny non-vault pockets instead of connecting them
    let filled = false;
    for (const [id, sz] of sizes) {
      if (sz < 4 && !inVault.has(id) && sizes.size > 1) {
        for (let i = 0; i < comp.length; i++) if (comp[i] === id) { l.feat[i] = l.wallFeat; l.dirtyCells.add(i); }
        sizes.delete(id);
        filled = true;
      }
    }
    if (filled) continue;
    if (sizes.size <= 1) return;
    const main = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const target = [...sizes.keys()].find((id) => id !== main)!;
    const dist = new Float32Array(GXM * GYM).fill(Infinity);
    const prev = new Int32Array(GXM * GYM).fill(-1);
    const heap = new MinHeap();
    for (let i = 0; i < comp.length; i++) if (comp[i] === target) { dist[i] = 0; heap.push(0, i); }
    let found = -1;
    while (heap.size) {
      const [d, c] = heap.pop();
      if (d > dist[c]) continue;
      if (comp[c] === main) { found = c; break; }
      const cx = c % GXM, cy = (c / GXM) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx <= 0 || ny <= 0 || nx >= GXM - 1 || ny >= GYM - 1) continue;
        const n = ny * GXM + nx;
        const f = l.feat[n] as F;
        const cost = passableForConnect(f) ? 0.5 : f === F.DEEP_WATER || f === F.LAVA ? 2 : l.vault[n] ? 30 : f === F.PERMAROCK ? 500 : 1;
        if (d + cost < dist[n]) {
          dist[n] = d + cost;
          prev[n] = c;
          heap.push(dist[n], n);
        }
      }
    }
    if (found < 0) return;
    let c = found;
    while (c >= 0) {
      const f = l.feat[c] as F;
      if (!passableForConnect(f)) {
        l.feat[c] = f === F.DEEP_WATER ? F.SHALLOW_WATER : F.FLOOR;
        l.dirtyCells.add(c);
      }
      c = prev[c];
    }
  }
}

// ---------------------------------------------------------------------------
// Item specs from vaults
// ---------------------------------------------------------------------------

export function itemFromText(text: string, level: number): Item | undefined {
  let t = text.toLowerCase().replace(/\b(q|plus|ego|charges|ident|w):\S+/g, "").trim();
  let lvl = level;
  if (/good_item|acquire|star_item|superb/.test(t)) lvl = level + 8;
  t = t.replace(/\b(good_item|acquire|star_item|superb_item|randart|unrand|mundane|no_uniq|not_cursed|cursed)\b/g, "").trim();
  t = t.replace(/^(any|random)\s+/, "").trim();
  if (!t || t === "nothing") return undefined;
  if (t === "gold" || t.endsWith(" gold")) { const g = newItem("gold", "gold"); g.quantity = 10 + random2(20 + level * 3); return g; }
  const it = DATA.items;
  const exact = <T extends { id: string; name: string }>(rec: Record<string, T>) => Object.values(rec).find((x) => x.name.toLowerCase() === t);
  const w = exact(it.weapons); if (w) return makeWeapon(lvl, w.id);
  const a = exact(it.armour); if (a) return makeArmour(lvl, a.id);
  const p = exact(it.potions); if (p) return newItem("potion", p.id);
  const s = exact(it.scrolls); if (s) return newItem("scroll", s.id);
  const wd = exact(it.wands); if (wd) { const i = newItem("wand", wd.id); i.charges = 3 + random2(5); return i; }
  const j = exact(it.jewellery); if (j) return makeJewellery(lvl, j.id);
  const m = exact(it.missiles); if (m) return makeMissile(lvl, m.id);
  const st = exact(it.staves); if (st) return newItem("staff", st.id);
  if (/weapon/.test(t)) return makeWeapon(lvl);
  if (/armour|shield|cloak|boots|gloves|helmet|hat/.test(t)) return makeArmour(lvl);
  if (/potion/.test(t)) return makeItem(lvl, "potion");
  if (/scroll/.test(t)) return makeItem(lvl, "scroll");
  if (/wand/.test(t)) return makeItem(lvl, "wand");
  if (/ring|amulet|jewellery/.test(t)) return makeItem(lvl, "jewellery");
  if (/book|manual|parchment/.test(t)) return makeItem(lvl, "book");
  if (/staff|stave/.test(t)) return makeItem(lvl, "staff");
  if (/missile|dart|javelin|boomerang|stone|rock|net/.test(t)) return makeMissile(lvl);
  if (/talisman/.test(t)) return makeItem(lvl, "talisman");
  if (/misc|evocable|box|sack|phial|lightning/.test(t)) return makeItem(lvl, "misc");
  return makeItem(lvl);
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function buildLevel(ctx: BuildContext, branch: string, depth: number): Level {
  if (branch === ROOF) return buildRoof(depth);
  const l = new Level(branch, depth);
  const plan = ctx.plan.get(branch)!;
  const theme = themeFor(branch, depth);
  l.wallFeat = theme.wall === F.TREE ? F.ROCK : theme.wall;
  l.feat.fill(l.wallFeat);
  if (theme.wall === F.TREE) l.feat.fill(F.TREE);
  for (let x = 0; x < GXM; x++) { l.feat[x] = F.PERMAROCK; l.feat[(GYM - 1) * GXM + x] = F.PERMAROCK; }
  for (let y = 0; y < GYM; y++) { l.feat[y * GXM] = F.PERMAROCK; l.feat[y * GXM + GXM - 1] = F.PERMAROCK; }

  const spawns: Spawn[] = [];
  const lastLevel = depth === plan.levels;
  const ilevel = absDepth(branch, depth);

  // Branch-end PLACE vaults (rune vaults, Orb chamber, etc.)
  let placed = false;
  let placeList = placeVaults(branch, depth);
  // Every temple god gets an altar in the Temple, so skip Crawl's tiny joke temples (e.g. a single altar in a 5x5 room).
  if (branch === "BRANCH_TEMPLE") placeList = placeList.filter((v) => Math.max(...v.map.map((r) => r.length)) * v.map.length >= 300);
  if (placeList.length) {
    const pv = pickVault(placeList);
    const prep = pv && prepareVault(pv);
    if (prep && prep.w <= GXM - 2 && prep.h <= GYM - 2) {
      if (prep.w >= 60 || pv!.orient === "encompass") {
        const ox = Math.floor((GXM - prep.w) / 2), oy = Math.floor((GYM - prep.h) / 2);
        stampVault(l, prep, ox, oy, spawns);
        placed = true;
      } else {
        placeVaultAnywhere(l, prep, spawns);
      }
    }
  }

  // Arrival vault on D:1
  let arrival: [number, number] | undefined;
  if (branch === "BRANCH_DUNGEON" && depth === 1) {
    const av = pickVault(arrivalVaults());
    const prep = av && prepareVault(av);
    if (prep) {
      const at = placeVaultAnywhere(l, prep, spawns, [Math.floor(GXM / 2), Math.floor(GYM / 2)]);
      if (at) arrival = [at[0] + Math.floor(prep.w / 2), at[1] + Math.floor(prep.h / 2)];
    }
  }

  const special = placed ? undefined : specialLayout(ctx, l, spawns);
  if (special) placed = true;
  // Pandemonium: sometimes a demon lord's domain, holding one of Pandemonium's runes.
  let runeName = plan.rune && lastLevel ? plan.rune : undefined;
  let runeColour = RUNES[branch]?.colour ?? 0xffffff;
  let lord: string | undefined;
  if (branch === "BRANCH_ABYSS") runeName = depth >= 3 && (depth === plan.levels || rand() < 0.5) && !ctx.heldRunes?.includes("abyssal") ? "abyssal" : undefined;
  if (branch === "BRANCH_PANDEMONIUM") {
    const lords = PAN_LORDS.filter((x) => !ctx.placedUniques.has(`domain:${x.id}`) && DATA.monsters[x.id]);
    if (lords.length && rand() < Math.min(0.8, 0.15 + depth * 0.1)) {
      const pl = pick(lords)!;
      lord = pl.id;
      runeName = pl.rune;
      runeColour = pl.colour;
      ctx.placedUniques.add(`domain:${pl.id}`);
      l.title = `You feel a terrible presence: this is the domain of ${DATA.monsters[pl.id].name}.`;
      const v = pickVault(DATA.vaults.filter((x) => x.tags.includes(pl.tag) && x.map.length && Math.max(...x.map.map((r) => r.length)) <= GXM - 2 && x.map.length <= GYM - 2));
      const prep = v && prepareVault(v);
      if (prep) placeVaultAnywhere(l, prep, spawns);
    }
  }
  if (HELL_LORDS[branch] && lastLevel) lord = HELL_LORDS[branch];
  if (!placed) {
    // Regular vaults before the layout so rooms flow around them
    const nMain = branch === "BRANCH_TEMPLE" ? 0 : oneChanceIn(3) ? 0 : 1;
    for (let i = 0; i < nMain; i++) {
      const v = pickVault(candidateVaults(branch, depth, { maxW: 40, maxH: 30, extra: false }));
      const prep = v && prepareVault(v);
      if (prep) placeVaultAnywhere(l, prep, spawns);
    }
    const nExtra = randomRange(1, 4);
    const extras = candidateVaults(branch, depth, { maxW: 24, maxH: 18, extra: true });
    for (let i = 0; i < nExtra; i++) {
      const v = pickVault(extras);
      const prep = v && prepareVault(v);
      if (prep) placeVaultAnywhere(l, prep, spawns);
    }
    if (branch === "BRANCH_TEMPLE") {
      layoutRooms(l, 4, { x: 20, y: 18, w: 40, h: 34 });
      // The Ecumenical Temple has an altar to every god found there in Crawl.
      for (const god of shuffle(templeGods())) {
        const p = l.randomFloor((x, y) => l.get(x - 1, y) !== F.ALTAR && l.get(x + 1, y) !== F.ALTAR && l.get(x, y - 1) !== F.ALTAR && l.get(x, y + 1) !== F.ALTAR);
        if (p) { l.set(p[0], p[1], F.ALTAR); l.altars.set(l.idx(p[0], p[1]), god); }
      }
    } else {
      switch (theme.layout) {
        case "rooms": layoutRooms(l); break;
        case "caves": layoutCaves(l); break;
        case "city": layoutCity(l, theme.wall === F.TREE ? F.ROCK : theme.wall); break;
        case "open": layoutOpen(l); break;
        case "mixed":
          layoutCaves(l, 0.5);
          layoutRooms(l, randomRange(5, 9));
          break;
      }
    }
    sprinkle(l, F.SHALLOW_WATER, theme.water);
    sprinkle(l, F.TREE, theme.trees, false);
    sprinkle(l, F.LAVA, theme.lava);
  }

  openDiagonalSqueezes(l);
  ensureConnected(l);
  openDiagonalSqueezes(l);

  // ------------------------------------------------------------------ stairs
  const existingUp: [number, number][] = [];
  const existingDown: [number, number][] = [];
  for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
    const f = l.get(x, y);
    if (f === F.STAIRS_UP) existingUp.push([x, y]);
    if (f === F.STAIRS_DOWN) existingDown.push([x, y]);
  }
  const farFrom = (pts: [number, number][], d: number) => (x: number, y: number) =>
    pts.every(([px, py]) => Math.abs(px - x) + Math.abs(py - y) >= d) && !l.vault[l.idx(x, y)];

  const ups: [number, number][] = [...existingUp];
  const downs: [number, number][] = [...existingDown];
  const pan = branch === "BRANCH_PANDEMONIUM", abyss = branch === "BRANCH_ABYSS";
  let wantUp = depth === 1 ? 1 : 3;
  let wantDown = lastLevel ? 0 : 3;
  // Pandemonium and the Abyss have no up stairs: only exits back to where you came from, and gates onward.
  if (pan) { wantUp = 0; wantDown = 2; }
  if (abyss) { wantUp = 0; wantDown = lastLevel ? 0 : 1; }
  if (branch === "BRANCH_ZIGGURAT") { wantUp = 1; wantDown = lastLevel ? 0 : 1; }
  // Remove surplus vault stairs
  while (ups.length > wantUp) { const p = ups.pop()!; l.set(p[0], p[1], F.FLOOR); }
  while (downs.length > wantDown) { const p = downs.pop()!; l.set(p[0], p[1], F.FLOOR); }
  if (arrival && depth === 1 && branch === "BRANCH_DUNGEON" && ups.length === 0) {
    const p = nearestFloor(l, arrival[0], arrival[1]);
    if (p) ups.push(p);
  }
  while (ups.length < wantUp) {
    const p = l.randomFloor(farFrom([...ups, ...downs], 18)) ?? l.randomFloor();
    if (!p) break;
    ups.push(p);
  }
  while (downs.length < wantDown) {
    const p = l.randomFloor(farFrom([...ups, ...downs], 18)) ?? l.randomFloor();
    if (!p) break;
    downs.push(p);
  }
  ups.forEach(([x, y], i) => {
    if (depth === 1) {
      if (branch === "BRANCH_DUNGEON") {
        l.set(x, y, F.EXIT_DUNGEON);
        l.stairs.push({ x, y, feat: F.EXIT_DUNGEON, idx: 0, label: "dungeon exit" });
      } else {
        l.set(x, y, F.BRANCH_UP);
        const exitLabel = plan.portal ? `exit from ${DATA.branches[branch]?.longName ?? "here"}` : branch === "BRANCH_VESTIBULE" ? "gate back to the Depths" : `exit to ${DATA.branches[plan.parent!]?.shortName}`;
        l.stairs.push({ x, y, feat: F.BRANCH_UP, idx: 0, destBranch: plan.parent!, destDepth: plan.entryDepth, label: exitLabel });
      }
    } else {
      l.set(x, y, F.STAIRS_UP);
      l.stairs.push({ x, y, feat: F.STAIRS_UP, idx: i, destBranch: branch, destDepth: depth - 1 });
    }
  });
  downs.forEach(([x, y], i) => {
    l.set(x, y, F.STAIRS_DOWN);
    l.stairs.push({ x, y, feat: F.STAIRS_DOWN, idx: i, destBranch: branch, destDepth: depth + 1,
      label: pan ? "gate to another region of Pandemonium" : abyss ? "abyssal staircase" : undefined });
  });
  if (pan || abyss) {
    const n = pan ? 1 : 1 + (oneChanceIn(3) ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const p = l.randomFloor(farFrom([...ups, ...downs], 16)) ?? l.randomFloor();
      if (!p) break;
      ups.push(p);
      l.set(p[0], p[1], F.BRANCH_UP);
      l.stairs.push({ x: p[0], y: p[1], feat: F.BRANCH_UP, idx: 0, destBranch: plan.parent ?? "BRANCH_DEPTHS", destDepth: plan.entryDepth,
        label: pan ? "gate leading out of Pandemonium" : "gateway out of the Abyss" });
    }
  }
  // Branch entrances
  for (const child of ctx.plan.values()) {
    if (child.parent === branch && child.entryDepth === depth) {
      const p = l.randomFloor(farFrom([...ups, ...downs], 10)) ?? l.randomFloor();
      if (!p) continue;
      l.set(p[0], p[1], F.BRANCH_DOWN);
      const label = child.portal?.label ?? child.gate ?? `entrance to ${DATA.branches[child.id]?.longName ?? child.id}`;
      l.stairs.push({ x: p[0], y: p[1], feat: F.BRANCH_DOWN, idx: 0, destBranch: child.id, destDepth: 1, label, expires: child.portal?.secs || undefined });
      child.returnX = p[0];
      child.returnY = p[1];
    }
  }

  // ------------------------------------------------------------------ spawns from vaults
  for (const s of spawns) {
    if (s.kind === "mon" && s.mon) {
      let def: MonsterDef | undefined = s.mon.def;
      if (!def) def = pickMonster(branch, s.mon.random === "ood" ? depth + 4 + random2(4) : depth);
      if (!def) continue;
      if (def.unique) {
        // Lords appear only in their own domain, with its rune.
        if ((PAN_LORDS.some((x) => x.id === def!.id) || Object.values(HELL_LORDS).includes(def.id)) && def.id !== lord) continue;
        if (ctx.placedUniques.has(def.id)) continue;
        ctx.placedUniques.add(def.id);
      }
      const m = spawnMonster(l, def, s.x, s.y, ilevel);
      if (m) {
        m.placedByVault = true;
        if (s.awake) m.state = "wander";
        if (s.band) for (const c of bandFor(def, depth)) spawnNear(l, c, s.x, s.y, ilevel);
      }
    } else if (s.kind === "item") {
      let item: Item | undefined;
      if (s.item === "random") item = makeItem(ilevel);
      else if (s.item === "good") item = makeItem(ilevel + 10);
      else if (s.item === "star") item = makeItem(ilevel + 20);
      else if (s.item === "gold") item = itemFromText("gold", ilevel);
      else if (typeof s.item === "object") {
        const t = itemSpecText(s.item);
        item = t ? itemFromText(t, ilevel) : undefined;
      }
      if (item) l.dropItem(item, s.x, s.y);
    } else if (s.kind === "rune" && runeName) {
      placeRune(l, runeName, runeColour, s.x, s.y);
    } else if (s.kind === "orb" && branch === "BRANCH_ZOT") {
      const orb = newItem("orb", "orb");
      orb.colour = 0xffd700;
      l.set(s.x, s.y, F.ORB_PEDESTAL);
      l.dropItem(orb, s.x, s.y);
    }
  }

  // Branch-end treasures if the vault didn't provide them
  if (lastLevel) {
    if (RUNES[branch] && runeName && !l.items.some((i) => i.item.cls === "rune")) {
      const p = farthestFloor(l, ups);
      if (p) placeRune(l, runeName, runeColour, p[0], p[1]);
    }
    if (GEMS[branch] && !l.items.some((i) => i.item.cls === "gem")) {
      const p = l.randomFloor(farFrom(ups, 20)) ?? l.randomFloor();
      if (p) {
        const g = newItem("gem", GEMS[branch]);
        g.colour = 0xc0e0ff;
        l.dropItem(g, p[0], p[1]);
      }
    }
    if (branch === "BRANCH_ZOT" && !l.items.some((i) => i.item.cls === "orb")) {
      const p = farthestFloor(l, ups);
      if (p) {
        const orb = newItem("orb", "orb");
        orb.colour = 0xffd700;
        l.set(p[0], p[1], F.ORB_PEDESTAL);
        l.dropItem(orb, p[0], p[1]);
      }
    }
  }

  // Runes away from a branch end (the Abyss, Pandemonium's lords), and the lords guarding them.
  if (runeName && !lastLevel && !l.items.some((i) => i.item.cls === "rune")) {
    const p = farthestFloor(l, ups);
    if (p) placeRune(l, runeName, runeColour, p[0], p[1]);
  }
  if (lord && DATA.monsters[lord] && !l.monsters.some((m) => m.def.id === lord)) {
    const r = l.items.find((i) => i.item.cls === "rune");
    const at = r ? [r.x, r.y] : farthestFloor(l, ups);
    if (at) spawnNear(l, DATA.monsters[lord], at[0], at[1], ilevel + 5);
    ctx.placedUniques.add(lord);
  }
  // Portal treasure
  for (let i = 0; i < (special?.loot ?? 0); i++) {
    const p = l.randomFloor(farFrom(ups, 12)) ?? l.randomFloor();
    if (p) l.dropItem(makeItem(ilevel + 8 + random2(8)), p[0], p[1]);
  }

  // ------------------------------------------------------------------ random population
  // Portal maps that fill themselves with Lua (gauntlet arenas, necropolis wings) get a normal population instead.
  const selfPopulated = special?.noMonsters && (l.monsters.length >= 4 || branch === "BRANCH_BAZAAR" || branch === "BRANCH_TROVE" || branch === "BRANCH_ZIGGURAT" || branch === "BRANCH_LABYRINTH"
    || branch === "BRANCH_ARENA" || branch === "BRANCH_CRUCIBLE");
  if (branch === "BRANCH_LABYRINTH") for (let i = 0; i < 4; i++) {
    const def = pickMonster(branch, depth);
    const p = def && l.randomFloor((x, y) => !l.vault[l.idx(x, y)]);
    if (def && p) spawnMonster(l, def, p[0], p[1], ilevel);
  }
  if (branch !== "BRANCH_TEMPLE" && !selfPopulated) {
    let want = rollDice(3, 10);
    if (branch === "BRANCH_DUNGEON" && depth <= 2) want = Math.ceil(want / 2);
    want = Math.max(2, want - Math.floor(l.monsters.length / 2));
    const crowd = ctx.crowd ?? 1;
    if (crowd > 1) want = Math.round(want * crowd);
    const safe = special ? (x: number, y: number) => ups.every(([px, py]) => Math.abs(px - x) + Math.abs(py - y) >= 8) : farFrom(ups, 8);
    for (let i = 0; i < want; i++) {
      if (crowd > 1 && l.monsters.length >= CROWD_CAP) break;
      const def = pickMonster(branch, depth);
      if (!def) continue;
      const p = l.randomFloor(safe);
      if (!p) continue;
      spawnMonster(l, def, p[0], p[1], ilevel);
      for (const c of bandFor(def, depth)) spawnNear(l, c, p[0], p[1], ilevel);
    }
    // Uniques (uniques.des)
    const uniqs = uniquesFor(branch, depth).filter((u) => !ctx.placedUniques.has(u.id));
    if (uniqs.length && rand() < 0.33) {
      const u = pick(uniqs);
      const p = l.randomFloor(safe);
      if (p) {
        ctx.placedUniques.add(u.id);
        spawnMonster(l, u, p[0], p[1], ilevel + 3);
      }
    }
  }

  // ------------------------------------------------------------------ items
  const noItems = DATA.branches[branch]?.flags.includes("no_items") && !HELLS.has(branch);
  if (!noItems) {
    const nItems = (HELLS.has(branch) ? 0 : 3) + rollDice(HELLS.has(branch) ? 2 : 3, 11);
    for (let i = 0; i < nItems; i++) {
      const p = l.randomFloor();
      if (p) l.dropItem(makeItem(ilevel), p[0], p[1]);
    }
  }

  // Keep real-time levels playable: trim excess non-unique monsters.
  const cap = 55 + depth * 2;
  if (l.monsters.length > cap) {
    const extra = shuffle(l.monsters.filter((m) => !m.def.unique)).slice(0, l.monsters.length - cap);
    for (const m of extra) l.removeMonster(m);
  }

  clearWays(l);
  placeTraps(l, absDepth(branch, depth));
  assignAltars(l);
  if (outlooks(branch)) addBalconies(l);
  if (!noItems && branch !== "BRANCH_TEMPLE") placeChests(l, ilevel);
  l.dirty = true;
  return l;
}

function placeRune(l: Level, name: string, colour: number, x: number, y: number): void {
  const r = newItem("rune", name);
  r.colour = colour;
  l.dropItem(r, x, y);
}

function nearestFloor(l: Level, x: number, y: number): [number, number] | undefined {
  for (let r = 0; r < 20; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (l.get(x + dx, y + dy) === F.FLOOR) return [x + dx, y + dy];
  }
  return undefined;
}

function farthestFloor(l: Level, from: [number, number][]): [number, number] | undefined {
  if (!from.length) return l.randomFloor();
  const dist = l.distanceMap(from[0][0], from[0][1], (f) => !isSolid(f) || f === F.DOOR, 300);
  let best = -1, bp: [number, number] | undefined;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > best && l.feat[i] === F.FLOOR) { best = dist[i]; bp = [i % GXM, (i / GXM) | 0]; }
  }
  return bp;
}

export function spawnMonster(l: Level, def: MonsterDef, x: number, y: number, ilevel: number): Monster | undefined {
  if (l.monsterAt(x, y)) return undefined;
  const f = l.get(x, y);
  if (isSolid(f) && !(f === F.DEEP_WATER && (def.habitat === "water" || def.habitat === "amphibious"))) return undefined;
  const m = new Monster(def, x, y);
  m.equip(ilevel);
  l.placeMonster(m, x, y);
  return m;
}

export function spawnNear(l: Level, def: MonsterDef, x: number, y: number, ilevel: number): Monster | undefined {
  for (let r = 1; r < 4; r++) {
    const cands: [number, number][] = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (!isSolid(l.get(nx, ny)) && !l.monsterAt(nx, ny)) cands.push([nx, ny]);
    }
    if (cands.length) {
      const [nx, ny] = pick(cands);
      return spawnMonster(l, def, nx, ny, ilevel);
    }
  }
  return undefined;
}
