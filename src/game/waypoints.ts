// Waypoints: old stone platforms on the Dungeon's first floor and on every third floor after it (D:1, D:4, D:7...). Press E at
// one: it wakes for you and lights up, and shows the others you have woken. Choose one, keep still for three seconds with no
// enemy about and without being hurt, and you are there. The Orb of Zot won't be carried that way. Each player wakes their own.
import { F, isWalkable } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { placeName } from "../dungeon/population";
import { rand } from "../rng";
import { tileX, tileY } from "./actor";
import type { Game } from "./game";
import type { Player } from "./player";

/** How long it takes to travel by waypoint, in seconds. */
export const WAYPOINT_SECS = 3;
const BRANCH = "BRANCH_DUNGEON";
const EVERY = 3;
/** On the first floor the waypoint is this close to the way in, in steps. */
const NEAR_ENTRANCE: [number, number] = [2, 6];

/** Travelling by waypoint: to the floor `key`, once `t` (seconds left) runs out. */
export interface WaypointCast { key: string; t: number; dur: number; from: { x: number; y: number; serial: number; hurt: number } }

export function hasWaypoint(branch: string, depth: number): boolean {
  return branch === BRANCH && depth >= 1 && (depth - 1) % EVERY === 0;
}

/** The mark a player has for a waypoint they have woken. */
export const waypointMark = (key: string): string => `wp:${key}`;

/** "D:4" for "BRANCH_DUNGEON:4". */
export function waypointName(key: string): string {
  const [branch, d] = key.split(":");
  return placeName(branch, Number(d));
}

/** Where the waypoint is on this floor, if it has one. */
export function waypointOf(l: Level): [number, number] | undefined {
  const i = l.feat.indexOf(F.WAYPOINT);
  return i < 0 ? undefined : [i % l.w, Math.floor(i / l.w)];
}

/** The floors whose waypoints a player has woken, shallowest first. */
export function wokenWaypoints(p: Player): { key: string; name: string; depth: number }[] {
  const out: { key: string; name: string; depth: number }[] = [];
  for (const k of p.marks.keys()) {
    if (!k.startsWith("wp:")) continue;
    const key = k.slice(3), [branch, d] = key.split(":"), depth = Number(d);
    if (hasWaypoint(branch, depth)) out.push({ key, name: waypointName(key), depth });
  }
  return out.sort((a, b) => a.depth - b.depth);
}

/** Gives a floor that should have a waypoint one, if it hasn't yet (also floors made before there were waypoints). */
export function placeWaypoint(l: Level): void {
  if (!hasWaypoint(l.branch, l.depth) || waypointOf(l)) return;
  const entrance = l.stairs.find((s) => s.feat === F.EXIT_DUNGEON) ?? l.stairs.find((s) => s.feat === F.STAIRS_UP) ?? l.stairs[0];
  if (!entrance) return;
  // Only where it can be walked to from the way in.
  const dist = l.distanceMap(entrance.x, entrance.y, (f) => isWalkable(f), 400);
  const first = l.depth === 1;
  const free = (x: number, y: number) => {
    const i = l.idx(x, y);
    // The way in is often in a vault of its own: on the first floor the waypoint may be in it too.
    return l.get(x, y) === F.FLOOR && !l.mgrid[i] && (first || !l.vault[i]) && !l.props?.has(i) && !l.traps.has(i)
      && !l.items.some((o) => o.x === x && o.y === y) && !l.chests?.some((c) => c.x === x && c.y === y) && !l.pieces?.some((p) => p.x === x && p.y === y);
  };
  const open = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isWalkable(l.get(x + dx, y + dy), false)) return false;
    return true;
  };
  const pick = (ok: (x: number, y: number, d: number) => boolean): [number, number] | undefined => {
    const all: [number, number][] = [];
    for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) {
      const d = dist[l.idx(x, y)];
      if (d >= 0 && free(x, y) && ok(x, y, d)) all.push([x, y]);
    }
    return all.length ? all[Math.floor(rand() * all.length)] : undefined;
  };
  const awayFromStairs = (x: number, y: number) => l.stairs.every((s) => Math.hypot(s.x - x, s.y - y) >= 4);
  const at = first
    ? pick((x, y, d) => d >= NEAR_ENTRANCE[0] && d <= NEAR_ENTRANCE[1] && open(x, y))
      ?? pick((x, y, d) => d >= 2 && d <= NEAR_ENTRANCE[1] + 3)
      ?? pick((_x, _y, d) => d >= 1 && d <= 20)
    : pick((x, y) => open(x, y) && awayFromStairs(x, y)) ?? pick(awayFromStairs) ?? pick(() => true);
  if (at) l.set(at[0], at[1], F.WAYPOINT);
}

/** The waypoint you stand on or face, or failing that one beside you. */
export function waypointNear(g: Game): [number, number] | undefined {
  const p = g.player, l = g.level, x = tileX(p), y = tileY(p);
  if (l.get(x, y) === F.WAYPOINT) return [x, y];
  const fx = Math.floor(p.px + g.aimX * 0.9), fy = Math.floor(p.py + g.aimY * 0.9);
  if (l.get(fx, fy) === F.WAYPOINT) return [fx, fy];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (l.get(x + dx, y + dy) === F.WAYPOINT) return [x + dx, y + dy];
  return undefined;
}

/** E at a waypoint: it wakes for you if it hadn't, and shows where you can go from it. */
export function touchWaypoint(g: Game, x: number, y: number): void {
  const p = g.player, mark = waypointMark(g.level.key);
  if (!p.marks.has(mark)) {
    p.marks.set(mark, 1);
    g.effectBurst(x + 0.5, y + 0.5, 0x60d0ff, 1.2, "teleport");
    g.sfx({ k: "waypoint", x: x + 0.5, y: y + 0.5, wakes: true });
    g.msg(`The waypoint hums and lights up under your hand. You can return to ${g.placeName()} from any other waypoint you have woken.`, "lightcyan");
  }
  if (g.hooks.openWaypoints) g.hooks.openWaypoints();
  else if (!g.bot) g.msg("A waypoint.", "lightcyan");
}

/** Why you can't travel by waypoint now, if you can't. */
export function waypointBlocked(g: Game): string | undefined {
  if (g.player.hasOrb) return "The Orb of Zot holds you here: the waypoint won't carry it.";
  if (g.visibleHostiles().length) return "You can't use a waypoint with enemies nearby!";
  return undefined;
}

const still = (g: Game): WaypointCast["from"] => ({ x: g.player.px, y: g.player.py, serial: g.actSerial, hurt: g.lastHurt });

/** Begin to travel to the waypoint on `key` (or stop, if you are already going). */
export function startWaypoint(g: Game, key: string): void {
  if (g.waypointCast) { endWaypoint(g, "You stop the waypoint."); return; }
  if (!g.canAct() || g.sitting || g.casting || g.recall) return;
  const [branch, d] = key.split(":"), depth = Number(d);
  if (!waypointNear(g)) { g.msg("You need to be at a waypoint.", "darkgrey"); return; }
  if (!hasWaypoint(branch, depth) || !g.player.marks.has(waypointMark(key))) { g.msg("You haven't found that waypoint.", "darkgrey"); return; }
  if (key === g.level.key) { g.msg("You are already there.", "darkgrey"); return; }
  const no = waypointBlocked(g);
  if (no) { g.msg(no, "lightred"); return; }
  g.waypointCast = { key, t: WAYPOINT_SECS, dur: WAYPOINT_SECS, from: still(g) };
  g.sfx({ k: "waypoint", x: g.player.px, y: g.player.py, wakes: false });
  g.msg(`The waypoint begins to carry you to ${waypointName(key)}. Keep still.`, "lightcyan");
}

function endWaypoint(g: Game, why: string): void {
  g.waypointCast = null;
  g.msg(why, "lightred");
}

export function tickWaypoint(g: Game, dt: number): void {
  const c = g.waypointCast, p = g.player;
  if (!c) return;
  if (Math.hypot(p.px - c.from.x, p.py - c.from.y) > 0.15 || g.actSerial !== c.from.serial || !g.canAct()) { endWaypoint(g, "Your journey by waypoint is interrupted."); return; }
  if (g.lastHurt > c.from.hurt) { endWaypoint(g, "You are hurt, and the waypoint lets you go!"); return; }
  const no = waypointBlocked(g);
  if (no) { endWaypoint(g, no); return; }
  c.t -= dt;
  if (c.t > 0) return;
  g.waypointCast = null;
  const [branch, d] = c.key.split(":");
  g.effectBurst(p.px, p.py, 0x60d0ff, 1, "teleport");
  g.enterLevel(branch, Number(d), { kind: "waypoint" });
  g.effectBurst(p.px, p.py, 0x60d0ff, 1, "teleport");
  g.sfx({ k: "teleport", x: p.px, y: p.py });
}
