// Shared helpers and the handler registry for the player-spell overhaul (see spellbook*.ts).
import { markStorm } from "./marks";
import { EYE_HEIGHT, FLY_LIFT, TILE, TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { isSolid } from "../dungeon/feature";
import { rollDice } from "../rng";
import { type Actor, tileX, tileY, mine } from "./actor";
import type { Monster } from "./monster";
import { type CastCtx, type Handler, flavourColour } from "./spells";

export const T = TURN_SECONDS;
/** Spell id -> handler; consulted before the original handlers in spells.ts. */
export const BOOK: Record<string, Handler> = {};

export const isP = (c: CastCtx): boolean => c.caster.isPlayer;

export function fail(c: CastCtx, msg: string): false {
  if (c.caster.isPlayer) c.g.msg(msg, "darkgrey");
  return false;
}

export function say(c: CastCtx, msg: string, colour = "lightgrey"): void {
  if (c.caster.isPlayer || c.g.seen.has(c.caster.uid)) c.g.msg(msg, colour);
}

/** Crawl "calc" damage: n dice whose maximum total is add + power*mn/md. */
export function calc(c: CastCtx, n: number, add: number, mn: number, md: number): number {
  const max = add + Math.floor((c.power * mn) / md);
  return rollDice(n, Math.max(1, Math.ceil(max / n)));
}

export function foes(c: CastCtx, r = 7.5): Actor[] {
  return c.g.visibleFoes(c.caster, r);
}

/** Everyone except the caster within radius and line of sight of the caster. */
export function everyoneNear(c: CastCtx, r: number): Actor[] {
  const g = c.g, cx = tileX(c.caster), cy = tileY(c.caster);
  const out: Actor[] = [];
  for (const a of [g.player as Actor, ...g.level.monsters]) {
    if (a === c.caster || !a.alive()) continue;
    if (Math.max(Math.abs(tileX(a) - cx), Math.abs(tileY(a) - cy)) > r) continue;
    if (!g.level.los(cx, cy, tileX(a), tileY(a), r + 1)) continue;
    if (!a.isPlayer && c.caster.isPlayer && !g.seen.has(a.uid)) continue;
    out.push(a);
  }
  return out;
}

export function needTarget(c: CastCtx, range = 8): Actor | undefined {
  const t = c.target;
  if (!t || !t.alive() || Math.hypot(t.px - c.caster.px, t.py - c.caster.py) > range + 0.6) {
    fail(c, "You need a visible target in range for that spell.");
    return undefined;
  }
  return t;
}

/** Show an area spell over the ground it covers (looks are in render/fields.ts). `follow` keeps it on the player. */
export function area(c: CastCtx, look: string, x: number, y: number, r: number, secs: number, follow = false): void {
  c.g.vfx(`area:${look}:${r}:${secs.toFixed(2)}${follow ? ":follow" : ""}`, x, y);
  markStorm(c.g, look, x, y, r);
}

/** A wave rolling out from the caster. */
export function wave(c: CastCtx, look: string, r: number, secs = 0.25 + r * 0.09): void {
  area(c, `wave-${look}`, c.caster.px, c.caster.py, r, secs);
}

/** The cell aimed at: the target, else the spot of floor you look at, or the last open cell along the aim line. */
export function aimPoint(c: CastCtx, range: number): [number, number] {
  if (c.target && Math.hypot(c.target.px - c.caster.px, c.target.py - c.caster.py) <= range + 0.6) return [tileX(c.target), tileY(c.target)];
  const l = c.g.level;
  if (c.caster.isPlayer) {
    const { pitch } = c.g.player;
    if (pitch < -0.02) range = Math.min(range, Math.max(1, (EYE_HEIGHT + (c.g.playerFlies() ? FLY_LIFT : 0)) / Math.tan(-pitch) / TILE));
  }
  let x = tileX(c.caster), y = tileY(c.caster);
  for (let d = 0.5; d <= range; d += 0.5) {
    const nx = Math.floor(c.caster.px + c.dirX * d), ny = Math.floor(c.caster.py + c.dirY * d);
    if (isSolid(l.get(nx, ny))) break;
    x = nx; y = ny;
  }
  return [x, y];
}

/** Aim direction snapped to one of the 8 compass directions. */
export function dir8(c: CastCtx): [number, number] {
  const m = Math.max(Math.abs(c.dirX), Math.abs(c.dirY)) || 1;
  const sx = Math.abs(c.dirX / m) > 0.41 ? Math.sign(c.dirX) : 0;
  const sy = Math.abs(c.dirY / m) > 0.41 ? Math.sign(c.dirY) : 0;
  return sx || sy ? [sx, sy] : [0, -1];
}

/** Visual for an instant spell hitting t (arcs from the caster for electricity). */
export function strike(c: CastCtx, t: Actor | { px: number; py: number }, flavour: string, spell = "", size = 0.6): void {
  c.g.effectBurst(t.px, t.py, flavourColour(flavour), size, `strike:${flavour}:${spell}`, c.caster);
}

export function summonMons(c: CastCtx, name: string, n: number, turns: number, at?: [number, number], radius = 3): Monster[] {
  const def = DATA.monsterByName.get(name);
  if (!def) return [];
  const out: Monster[] = [];
  for (let i = 0; i < n; i++) {
    const m = c.g.summonAt(at?.[0] ?? tileX(c.caster), at?.[1] ?? tileY(c.caster), c.caster.team, def, turns * T, radius);
    if (!m) continue;
    m.marks.set("power", c.power);
    out.push(m);
  }
  return out;
}

export function myMonsters(c: CastCtx, names: string[]): Monster[] {
  return c.g.level.monsters.filter((m) => m.alive() && m.team === c.caster.team && (m.team !== "player" || mine(c.g.player, m)) && names.includes(m.def.name));
}

export function isBrainless(a: Actor): boolean {
  return !a.isPlayer && (a as Monster).def.intelligence === "brainless";
}

export function holiness(a: Actor): string[] {
  return a.isPlayer ? ["natural"] : (a as Monster).def.holiness;
}

export function coldBlooded(a: Actor): boolean {
  return !a.isPlayer && (a as Monster).def.flags.includes("cold_blood");
}
