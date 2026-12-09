// Balconies: where a wall has nothing but rock between it and the edge of the map, a room can open onto a ledge under the sky.
//
// Seen from the room, row 1 is an archway three cells wide through the wall and row 2 the balcony itself. The cells around
// it are drawn as open air. They become permanent rock, so nothing can be dug or blasted out there.
import { randomRange, shuffle } from "../rng";
import { F, isWallLike } from "./feature";
import type { Level } from "./level";

/** The room's floor cell in front of the middle of the archway, and the direction out. */
export interface Balcony { x: number; y: number; dx: number; dy: number }

/** How far the open air reaches: cells to each side of the middle, and the last row. */
export const AIR_SIDE = 3, AIR_OUT = 4;
/** Cells between two balconies. */
const APART = 14;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/** The cell `row` steps out and `i` to the side. */
export const balconyCell = (b: Balcony, row: number, i: number): [number, number] => [b.x + b.dx * row - b.dy * i, b.y + b.dy * row + b.dx * i];

const rock = (f: F) => isWallLike(f) && f !== F.TREE;

/** Only rock lies straight ahead, all the way to the edge of the map. */
export function facesOut(l: Level, x: number, y: number, dx: number, dy: number): boolean {
  for (let cx = x + dx, cy = y + dy; l.inBounds(cx, cy); cx += dx, cy += dy) if (!rock(l.get(cx, cy))) return false;
  return true;
}

function fits(l: Level, b: Balcony): boolean {
  for (let i = -1; i <= 1; i++) {
    const [x, y] = balconyCell(b, 0, i);
    if (l.get(x, y) !== F.FLOOR || !facesOut(l, x, y, b.dx, b.dy)) return false;
  }
  // The balcony itself must stay off the edge of the map.
  if (!l.inBounds(...balconyCell(b, 3, 0))) return false;
  for (let row = 1; row <= AIR_OUT; row++) for (let i = -AIR_SIDE; i <= AIR_SIDE; i++) {
    const [x, y] = balconyCell(b, row, i);
    if (l.inBounds(x, y) ? !rock(l.get(x, y)) || l.vault[l.idx(x, y)] : row <= 2) return false;
  }
  return true;
}

export function addBalconies(l: Level): void {
  const sites: Balcony[] = [];
  for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) for (const [dx, dy] of DIRS) {
    const b = { x, y, dx, dy };
    if (l.get(x, y) === F.FLOOR && fits(l, b)) sites.push(b);
  }
  const want = randomRange(1, 3);
  for (const b of shuffle(sites)) {
    if (l.balconies.length >= want) break;
    if (l.balconies.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < APART)) continue;
    l.balconies.push(b);
    for (let row = 1; row <= AIR_OUT; row++) for (let i = -AIR_SIDE; i <= AIR_SIDE; i++) {
      const open = row <= 2 && Math.abs(i) <= 1;
      if (open || row >= 2) l.set(...balconyCell(b, row, i), open ? F.FLOOR : F.PERMAROCK);
    }
  }
}
