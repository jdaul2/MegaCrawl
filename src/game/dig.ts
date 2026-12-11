// Tunnelling with a digging beam.
import { F, featProps, isWallLike } from "../dungeon/feature";
import type { Game } from "./game";
import { fireGeneric } from "./spells";

/** A cell of wall (of `was`) has given way: stone falls and dust rises there, and it is heard. */
export function crumble(g: Game, x: number, y: number, was: F): void {
  g.sfx({ k: "crumble", x, y, f: was });
}

/** Rock gives way anywhere, even in a vault's walls. A vault's dressed stone doesn't, and nothing opens the edge of the map. */
function diggable(g: Game, x: number, y: number): boolean {
  const l = g.level, f = l.get(x, y);
  if (x <= 0 || y <= 0 || x >= l.w - 1 || y >= l.h - 1) return false;
  if (f === F.ROCK || f === F.CLEAR_ROCK || f === F.SLIMY_WALL || f === F.GRATE || f === F.TREE) return true;
  return (f === F.STONE || f === F.CLEAR_STONE) && !l.vault[l.idx(x, y)];
}

/**
 * Digs along where you look. Every cell the line touches is opened, so that the tunnel never has a corner you can't get
 * past. It opens at once (one rebuild of the level's geometry); the beam then raises dust as it passes through.
 */
export function fireDigging(g: Game, range: number): void {
  const p = g.player, l = g.level, dx = g.aimX, dy = g.aimY;
  let x = Math.floor(p.px), y = Math.floor(p.py), at = 0;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  // Distance along the line to the next vertical and horizontal cell border, and between them.
  const gapX = sx ? 1 / Math.abs(dx) : Infinity, gapY = sy ? 1 / Math.abs(dy) : Infinity;
  let nextX = sx ? (sx > 0 ? x + 1 - p.px : p.px - x) * gapX : Infinity, nextY = sy ? (sy > 0 ? y + 1 - p.py : p.py - y) * gapY : Infinity;
  const dug = new Set<number>();
  let blocker: F | undefined;
  for (;;) {
    at = Math.min(nextX, nextY);
    if (at >= range) { at = range; break; }
    if (nextX < nextY) { x += sx; nextX += gapX; } else { y += sy; nextY += gapY; }
    const f = l.get(x, y);
    if (diggable(g, x, y)) {
      l.set(x, y, F.FLOOR);
      dug.add(l.idx(x, y));
    } else if (isWallLike(f) || f === F.RUNED_DOOR || f === F.SEALED_DOOR || f === F.STATUE) { blocker = f; break; }
  }
  fireGeneric(g, p, { dirX: dx, dirY: dy, name: "digging beam", colour: 0xa08060, flavour: "BEAM_DIGGING", speed: 25, range: at, size: 0.05, dug });
  if (dug.size) {
    g.hooks.featChanged?.();
    g.noise(Math.floor(p.px), Math.floor(p.py), 6);
    g.msg("The beam bores a tunnel through the wall.", "lightgrey");
  } else if (l.balconies?.some((b) => Math.max(Math.abs(x - b.x), Math.abs(y - b.y)) <= 4) && blocker === F.PERMAROCK) g.msg("The beam vanishes into the open air.", "darkgrey");
  else if (blocker !== undefined) g.msg(`The ${featProps(blocker).name} is too hard to dig through.`, "darkgrey");
  else g.msg("The beam finds nothing to dig through.", "darkgrey");
}
