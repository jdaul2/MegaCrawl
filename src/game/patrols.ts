// Humanoids on patrol: alone or with a friend or two they stroll from place to place, stop to look about, rest at a campfire
// they pass, and set off again. Those who sit by a fire may get up and walk their rounds too, and come back to it.
// One of them leads; the others have the leader's uid as their "patrol" mark, and keep up.
import { F, isWalkable } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { oneChanceIn, rand, random2, randomRange, shuffle } from "../rng";
import type { Game } from "./game";
import { busyWith, disturb, findsSomething, occupy } from "./habits";
import type { Monster } from "./monster";
import { talkOn } from "./talk";

/** They stroll: this many times slower than they could. */
export const STROLL = 1.8;
/** At most so many patrols walk a floor at once. */
const MOST = 2;
/** One patrol goes no further than this in one go, in steps. */
const FAR = 26;

/** What a patrol needs from ai.ts: whether a cell can be entered now, and a step onto it, at a stroll. */
export interface Feet { can(x: number, y: number): boolean; go(x: number, y: number): number; toward(x: number, y: number): number }

const ROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const apart = (a: Monster, b: Monster) => Math.hypot(a.px - b.px, a.py - b.py);
const fires = (l: Level) => (l.pieces ?? []).filter((p) => p.kind === "campfire" || p.kind === "pot");
/** Where each is going, and how far every cell is from there. Not saved: worked out again. */
const ways = new WeakMap<Monster, { goal: number; map: Int16Array }>();

/** The way to a cell, round the fires. */
function mapTo(l: Level, x: number, y: number): Int16Array {
  const hot = new Set(fires(l).map((p) => l.idx(p.x, p.y)));
  return l.distanceMap(x, y, (f, a, b) => isWalkable(f) && f !== F.DEEP_WATER && f !== F.LAVA && f !== F.TRAP && !hot.has(l.idx(a, b)), FAR * 3);
}
function wayOf(l: Level, m: Monster, goal: number): Int16Array {
  let w = ways.get(m);
  if (w?.goal !== goal) ways.set(m, (w = { goal, map: mapTo(l, goal % l.w, Math.floor(goal / l.w)) }));
  return w.map;
}

export const onPatrol = (m: Monster): boolean => m.marks.has("patrol");
export const patrolsOn = (l: Level): number => new Set(l.monsters.filter((m) => m.alive() && onPatrol(m)).map((m) => m.marks.get("patrol"))).size;

/** They set off together; the first leads. */
export function muster(g: Game, band: Monster[]): void {
  for (const m of band) {
    disturb(g, m);
    m.state = "wander";
    m.wanderX = -1;
    m.marks.set("patrol", band[0].uid);
    m.marks.delete("pat_goal");
    // A while on their feet before they think of a fire again.
    m.marks.set("pat_rest", g.time + randomRange(50, 110));
  }
}

/** Those who are on their feet on a new floor. `idle`: who is free for it. `put`: moves one there. */
export function settlePatrols(g: Game, idle: Monster[], put: (m: Monster, x: number, y: number) => boolean): void {
  const l = g.level;
  if (l.branch === "BRANCH_DUNGEON" && l.depth < 2) return;
  const watched = /VAULTS|ORC|ELF|ZOT|DEPTHS/.test(l.branch);
  let want = (rand() < (watched ? 0.85 : 0.5) ? 1 : 0) + (rand() < (watched ? 0.4 : 0.15) ? 1 : 0);
  const free = new Set(idle);
  // Mostly those who have somebody of their kind about.
  const company = (m: Monster) => idle.filter((o) => o !== m && o.def.glyph === m.def.glyph && apart(o, m) < 30);
  const keen = new Map(shuffle([...idle]).map((m) => [m, rand() + (company(m).length ? 0.7 : 0)]));
  for (const lead of [...idle].sort((p, q) => keen.get(q)! - keen.get(p)!)) {
    if (want <= 0) return;
    if (!free.has(lead)) continue;
    const pals = oneChanceIn(4) ? [] : company(lead).filter((o) => free.has(o)).sort((a, b) => apart(a, lead) - apart(b, lead)).slice(0, oneChanceIn(3) ? 2 : 1);
    const band = [lead, ...pals.filter((o) => ROUND.some(([a, b]) => l.get(lead.tx + a, lead.ty + b) === F.FLOOR && put(o, lead.tx + a, lead.ty + b)))];
    for (const m of band) free.delete(m);
    muster(g, band);
    want--;
  }
}

/** Somebody sitting by a fire: now and then they get up, with whoever comes along. */
function risesNow(g: Game, m: Monster): boolean {
  const b = busyWith(m)!;
  if (!oneChanceIn(600) || patrolsOn(g.level) >= MOST) return false;
  const sit = g.level.monsters.filter((o) => o !== m && o.alive() && o.state === "wander" && !onPatrol(o) && busyWith(o)?.what === "fire" && busyWith(o)!.x === b.x && busyWith(o)!.y === b.y);
  talkOn(g, m, "rise");
  muster(g, [m, ...sit.filter(() => rand() < 0.6).slice(0, 2)]);
  return true;
}

/** Takes a seat if there is a fire beside it. */
function sits(g: Game, m: Monster, x: number, y: number): boolean {
  if (Math.max(Math.abs(m.tx - x), Math.abs(m.ty - y)) !== 1) return false;
  occupy(m, "fire", x, y);
  return true;
}

/** Where to go next: rather on than back, and to a fire if they have walked for long enough. */
function nextGoal(g: Game, m: Monster): number | undefined {
  const l = g.level, here = mapTo(l, m.tx, m.ty), was = m.marks.get("pat_goal") ?? l.idx(m.tx, m.ty), wx = was % l.w, wy = Math.floor(was / l.w);
  m.marks.delete("pat_fire");
  if (g.time > (m.marks.get("pat_rest") ?? 0)) {
    const near = (p: { x: number; y: number }) => Math.min(...ROUND.map(([a, b]) => { const d = here[l.idx(p.x + a, p.y + b)]; return d < 0 ? 999 : d; }));
    const fire = fires(l).filter((p) => near(p) < FAR * 2).sort((a, b) => near(a) - near(b))[0];
    if (fire) { m.marks.set("pat_fire", l.idx(fire.x, fire.y)); return l.idx(fire.x, fire.y); }
    m.marks.set("pat_rest", g.time + 60);
  }
  let best: number | undefined, most = -1;
  for (let n = 0; n < 60; n++) {
    const x = 1 + random2(l.w - 2), y = 1 + random2(l.h - 2), i = l.idx(x, y), d = here[i];
    if (l.get(x, y) !== F.FLOOR || d < 8 || d > FAR) continue;
    const k = Math.hypot(x - wx, y - wy) * (0.5 + rand());
    if (k > most) { most = k; best = i; }
  }
  return best;
}

/** A moment of somebody who is on patrol, or sits by a fire: how long it took, or undefined if it does as others do. */
export function patrol(g: Game, m: Monster, feet: Feet): number | undefined {
  const l = g.level, b = busyWith(m), wait = m.cost("move");
  if (!onPatrol(m)) {
    if (b?.what === "fire") risesNow(g, m);
    return undefined;
  }
  let lead = l.monsters.find((o) => o.uid === m.marks.get("patrol"));
  // Nobody to follow any more: it goes on by itself.
  if (!lead || !lead.alive() || lead.state === "asleep" || lead.team !== m.team || !onPatrol(lead)) { m.marks.set("patrol", m.uid); lead = m; }
  if (b) {
    if (lead === m) {
      if (g.time < (m.marks.get("pat_rest") ?? 0)) return wait;
      const band = l.monsters.filter((o) => o.alive() && o.marks.get("patrol") === m.uid && o !== m && o.state === "wander");
      // Some have had enough of it, and stay.
      if (oneChanceIn(3)) { for (const o of [m, ...band]) o.marks.delete("patrol"); return wait; }
      talkOn(g, m, "rise");
      muster(g, [m, ...band]);
    } else if (!busyWith(lead) && lead.state === "wander") disturb(g, m);
    return wait;
  }
  // A body, or something broken, is more interesting.
  findsSomething(g, m);
  if (m.marks.has("look_at")) return undefined;

  if (lead !== m) {
    if (lead.state !== "wander") return wait;
    const fire = busyWith(lead);
    if (fire) return sits(g, m, fire.x, fire.y) ? wait : feet.toward(fire.x, fire.y) || wait;
    const d = apart(m, lead), goal = lead.marks.get("pat_goal");
    if (d > 7 || goal === undefined) return d > 1.7 ? feet.toward(lead.tx, lead.ty) || wait : wait;
    const map = wayOf(l, lead, goal);
    // Close behind or beside, never ahead.
    return d > 1.7 || map[l.idx(m.tx, m.ty)] > map[l.idx(lead.tx, lead.ty)] ? down(l, m, map, feet, map[l.idx(lead.tx, lead.ty)]) || (d > 2.5 ? feet.toward(lead.tx, lead.ty) : 0) || wait : wait;
  }

  // Not so fast that they lose each other.
  const behind = l.monsters.some((o) => o !== m && o.alive() && o.marks.get("patrol") === m.uid && o.state === "wander" && apart(o, m) > 3.2 && apart(o, m) < 9);
  if (behind && !oneChanceIn(4)) return wait;
  let goal = m.marks.get("pat_goal");
  const fire = m.marks.get("pat_fire");
  if (goal !== undefined && fire !== undefined && sits(g, m, fire % l.w, Math.floor(fire / l.w))) {
    m.marks.delete("pat_goal");
    m.marks.delete("pat_fire");
    m.marks.set("pat_rest", g.time + randomRange(25, 70));
    talkOn(g, m, "settle");
    return wait;
  }
  if (goal !== undefined && goal === l.idx(m.tx, m.ty)) {
    // They stop, and look about.
    m.marks.delete("pat_goal");
    m.marks.set("chat_until", g.time + randomRange(2, 6));
    const next = nextGoal(g, m);
    if (next !== undefined) { m.marks.set("pat_goal", next); m.marks.set("pat_until", g.time + 60); }
    return wait;
  }
  if (goal === undefined || g.time > (m.marks.get("pat_until") ?? 0)) {
    goal = nextGoal(g, m);
    if (goal === undefined) return undefined;
    m.marks.set("pat_goal", goal);
    m.marks.set("pat_until", g.time + 60);
  }
  const went = down(l, m, wayOf(l, m, goal), feet);
  // Somebody in the way: wait a little, and then think of somewhere else.
  if (!went && oneChanceIn(8)) m.marks.delete("pat_goal");
  return went || wait;
}

/** A step along the way, but no nearer to its end than `least`. */
function down(l: Level, m: Monster, map: Int16Array, feet: Feet, least = 0): number {
  const here = map[l.idx(m.tx, m.ty)];
  let best: [number, number] | undefined, bd = here < 0 ? Infinity : here + 0.5;
  for (const [dx, dy] of ROUND) {
    const x = m.tx + dx, y = m.ty + dy;
    if (!l.inBounds(x, y)) continue;
    const v = map[l.idx(x, y)];
    if (v < least || v < 0 || !feet.can(x, y)) continue;
    const k = v + (dx && dy ? 0.1 : 0) + rand() * 0.2;
    if (k < bd) { bd = k; best = [x, y]; }
  }
  return best ? feet.go(best[0], best[1]) : 0;
}
