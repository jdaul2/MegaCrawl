// Which way a staircase faces: the side you step onto it from, and look out of when you arrive.
import { F, isWallLike } from "./feature";
import type { Level } from "./level";

/** A way up with open floor behind it, not against a wall: a rope ladder through a hole in the ceiling rather than a
 * flight of steps, which would stand in the way of what is behind. */
export function ladderUp(l: Level, x: number, y: number): boolean {
  const f = l.get(x, y);
  if (f !== F.STAIRS_UP && f !== F.EXIT_DUNGEON) return false;
  const [dx, dy] = stairFacing(l, x, y);
  return !isWallLike(l.get(x - dx, y - dy));
}

/** Direction from the stairs to the tile in front of them: open floor, with a wall at the stairs' back if there is one. */
export function stairFacing(l: Level, x: number, y: number): [number, number] {
  const open = (a: number, b: number) => { const f = l.get(a, b); return !isWallLike(f) && f !== F.DEEP_WATER && f !== F.LAVA && f !== F.STATUE; };
  let best: [number, number] = [0, 1], score = -1;
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as [number, number][]) {
    if (!open(x + dx, y + dy)) continue;
    let s = 1 + (isWallLike(l.get(x - dx, y - dy)) ? 8 : 0);
    for (let i = 2; i <= 5 && open(x + dx * i, y + dy * i); i++) s++;
    if (s > score) { score = s; best = [dx, dy]; }
  }
  return best;
}
