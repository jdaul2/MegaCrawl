// Doors that stand side by side are one doorway: a gate, which opens and closes as a whole.
import { F, isSolid } from "./feature";
import type { Level } from "./level";

const kind = (f: F): number => f === F.DOOR || f === F.OPEN_DOOR ? 1 : f === F.RUNED_DOOR ? 2 : f === F.SEALED_DOOR ? 3 : 0;
export const isDoor = (f: F): boolean => kind(f) > 0;

export interface Doorway {
  /** The wall it stands in runs along x (otherwise along y). */
  alongX: boolean;
  /** Its tiles from one end to the other. */
  cells: [number, number][];
}

/** Which way the wall runs in which a door stands. It doesn't depend on whether doors are open. */
function alongX(l: Level, x: number, y: number): boolean {
  // Between walls or other doors on both sides; failing that, where there is more wall.
  const side = (a: number, b: number) => { const f = l.get(a, b); return isDoor(f) ? 2 : isSolid(f) ? 3 : 0; };
  const score = (a: number, b: number) => a + b + (a && b ? 10 : 0);
  return score(side(x - 1, y), side(x + 1, y)) >= score(side(x, y - 1), side(x, y + 1));
}

/** The doorway that the door on (x, y) belongs to. */
export function doorwayAt(l: Level, x: number, y: number): Doorway {
  const ax = alongX(l, x, y), k = kind(l.get(x, y)), dx = ax ? 1 : 0, dy = ax ? 0 : 1;
  const same = (a: number, b: number) => kind(l.get(a, b)) === k && alongX(l, a, b) === ax;
  const cells: [number, number][] = [[x, y]];
  for (let a = x - dx, b = y - dy; same(a, b); a -= dx, b -= dy) cells.unshift([a, b]);
  for (let a = x + dx, b = y + dy; same(a, b); a += dx, b += dy) cells.push([a, b]);
  return { alongX: ax, cells };
}

/** Open or close the whole doorway. */
export function setDoorway(l: Level, x: number, y: number, open: boolean): void {
  for (const [a, b] of doorwayAt(l, x, y).cells) l.set(a, b, open ? F.OPEN_DOOR : F.DOOR);
}
