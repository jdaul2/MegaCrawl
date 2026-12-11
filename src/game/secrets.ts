// Hidden rooms: now and then a floor has a room walled up behind a stretch of wall that looks like any other, and a lever
// on a wall not far off. Pull it, and that stretch of wall rises into the ceiling.
import { F, isWallLike } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { oneChanceIn, random2, randomRange, shuffle } from "../rng";
import { tileX, tileY } from "./actor";
import type { Game } from "./game";
import { makeItem, newItem } from "./items";

/** A lever in the wall cell it is keyed by, facing (dx, dy); `door`: the cell of wall it lifts, and what that wall was. */
export interface Lever { door: number; dx: number; dy: number; wall: F }

/** Floors of these can have a hidden room, one in this many. */
const BRANCHES = new Set(["BRANCH_DUNGEON", "BRANCH_LAIR", "BRANCH_ORC", "BRANCH_ELF", "BRANCH_SNAKE", "BRANCH_SHOALS", "BRANCH_SPIDER", "BRANCH_SWAMP",
  "BRANCH_VAULTS", "BRANCH_CRYPT", "BRANCH_DEPTHS"]);
const ONE_IN = 4;
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Whether the lever has been pulled: the wall it lifts is gone. Worked out from the map, which everybody has. */
export const pulled = (l: Level, v: Lever): boolean => l.feat[v.door] !== v.wall;

const solidWall = (l: Level, x: number, y: number) => {
  if (x < 1 || y < 1 || x >= l.w - 1 || y >= l.h - 1) return false;
  const i = l.idx(x, y), f = l.feat[i] as F;
  return isWallLike(f) && f !== F.PERMAROCK && f !== F.CLEAR_PERMAROCK && !l.vault[i];
};
const floor = (l: Level, x: number, y: number) => l.get(x, y) === F.FLOOR;

/** On a newly made floor: perhaps a hidden room, and its lever. */
export function placeSecretRoom(g: Game, force = false): boolean {
  const l = g.level;
  if (!force && (!BRANCHES.has(l.branch) || !oneChanceIn(ONE_IN))) return false;
  const walls: [number, number][] = [];
  for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) if (solidWall(l, x, y)) walls.push([x, y]);
  for (const [x, y] of shuffle(walls).slice(0, 600)) {
    // A wall with floor on just one side, in front of it.
    const open = DIRS.filter(([dx, dy]) => floor(l, x + dx, y + dy));
    if (open.length !== 1) continue;
    const [fx, fy] = open[0], bx = -fx, by = -fy;
    const w = randomRange(3, 5), d = randomRange(3, 5);
    // The room behind it: `d` deep, `w` wide, its middle in line with the door.
    const cells: [number, number][] = [];
    for (let a = 1; a <= d; a++) for (let s = -Math.floor(w / 2); s < w - Math.floor(w / 2); s++) cells.push([x + bx * a + (by !== 0 ? s : 0), y + by * a + (bx !== 0 ? s : 0)]);
    const inRoom = new Set(cells.map(([cx, cy]) => l.idx(cx, cy)));
    // Room and a wall all round it have to be solid rock now, so that nothing else opens onto it.
    let ok = true;
    for (const [cx, cy] of cells) for (let oy = -1; oy <= 1 && ok; oy++) for (let ox = -1; ox <= 1 && ok; ox++) {
      const nx = cx + ox, ny = cy + oy;
      if (nx === x && ny === y) continue;
      if (!solidWall(l, nx, ny)) ok = false;
    }
    if (!ok) continue;
    const lever = leverSpot(l, x, y, x + fx, y + fy, inRoom);
    if (!lever) continue;
    for (const [cx, cy] of cells) l.set(cx, cy, F.FLOOR);
    const door = l.idx(x, y);
    (l.levers ??= new Map()).set(l.idx(lever[0], lever[1]), { door, dx: lever[2], dy: lever[3], wall: l.feat[door] as F });
    stock(g, cells);
    l.dirtyCells.clear();
    return true;
  }
  return false;
}

/** A wall within a few steps' walk of the door, with floor in front of it, for the lever. */
function leverSpot(l: Level, x: number, y: number, sx: number, sy: number, room: Set<number>): [number, number, number, number] | undefined {
  // How far one walks from the floor before the door.
  const dist = new Map<number, number>([[l.idx(sx, sy), 0]]), queue: [number, number][] = [[sx, sy]];
  for (let qi = 0; qi < queue.length; qi++) {
    const [cx, cy] = queue[qi], dd = dist.get(l.idx(cx, cy))!;
    if (dd >= 9) continue;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy, i = l.idx(nx, ny);
      if (!l.inBounds(nx, ny) || dist.has(i) || (l.get(nx, ny) !== F.FLOOR && l.get(nx, ny) !== F.OPEN_DOOR)) continue;
      dist.set(i, dd + 1);
      queue.push([nx, ny]);
    }
  }
  const spots: [number, number, number, number][] = [];
  for (const [i, dd] of dist) {
    if (dd < 2) continue;
    const cx = i % l.w, cy = Math.floor(i / l.w);
    for (const [dx, dy] of DIRS) {
      const wx = cx + dx, wy = cy + dy, wi = l.idx(wx, wy);
      if (wi === l.idx(x, y) || room.has(wi) || !solidWall(l, wx, wy) || Math.hypot(wx - x, wy - y) < 2.5) continue;
      spots.push([wx, wy, -dx, -dy]);
    }
  }
  return spots.length ? spots[random2(spots.length)] : undefined;
}

/** What was hidden away in there. */
function stock(g: Game, cells: [number, number][]): void {
  const l = g.level, depth = g.depthLevel();
  const at = () => cells[random2(cells.length)];
  const gold = newItem("gold", "gold");
  gold.quantity = 20 + random2(30 + depth * 8);
  l.dropItem(gold, ...at());
  for (let i = 0, n = 1 + random2(2); i < n; i++) l.dropItem(makeItem(depth + 4 + random2(5)), ...at());
}

/** The lever you face, or stand in front of. */
export function leverInReach(g: Game): [number, Lever] | undefined {
  const l = g.level, p = g.player;
  if (!l.levers?.size) return undefined;
  const fx = Math.floor(p.px + g.aimX * 0.9), fy = Math.floor(p.py + g.aimY * 0.9), ahead = l.levers.get(l.idx(fx, fy));
  if (ahead) return [l.idx(fx, fy), ahead];
  const x = tileX(p), y = tileY(p);
  for (const [cell, v] of l.levers) if (cell === l.idx(x - v.dx, y - v.dy)) return [cell, v];
  return undefined;
}

export function pullLever(g: Game, cell: number, v: Lever): void {
  const l = g.level;
  if (pulled(l, v)) { g.msg("The lever is down, and won't move back.", "darkgrey"); return; }
  const lx = cell % l.w, ly = Math.floor(cell / l.w), dx = v.door % l.w, dy = Math.floor(v.door / l.w);
  l.set(dx, dy, F.FLOOR);
  g.sfx({ k: "lever", x: lx, y: ly, doorX: dx, doorY: dy });
  g.hooks.featChanged?.();
  g.noise(dx, dy, 12);
  const seen = l.los(tileX(g.player), tileY(g.player), dx, dy);
  g.msg(seen ? "You pull the lever. With a grinding of stone, a stretch of the wall rises into the ceiling!" : "You pull the lever. Somewhere near, stone grinds against stone.", "yellow");
}
