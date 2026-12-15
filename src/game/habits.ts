// What creatures do while nobody disturbs them: warm themselves at a fire, sharpen a blade, drink, feed, wrap what they caught, pray.
// It is a status whose name tells what and where ("busy:fire:12:30"), so it is saved and sent like any other, and shown by
// render/monsters.ts. Whoever is busy stays there and notices less. And those who come upon a body or a broken thing go and look.
import { F, isSolid } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { DATA } from "../data";
import { oneChanceIn, pick, rand, random2, shuffle } from "../rng";
import { isMerc } from "./actor";
import { chestAt } from "./chests";
import type { Game } from "./game";
import { keepsShop } from "./keepers";
import { addRemains, addStain } from "./marks";
import type { Monster } from "./monster";
import { settlePatrols } from "./patrols";
import { type Piece, type PieceKind, touch } from "./setpieces";
import { talkOn } from "./talk";

export type Habit = "fire" | "grind" | "drink" | "wrap" | "pray" | "feed";
export interface Busy { what: Habit; x: number; y: number }

const PREFIX = "busy:", FOREVER = 1e9;

/** What a creature is busy with, and at which cell. */
export function busyWith(m: Monster): Busy | undefined {
  for (const k of m.status.keys()) if (k.startsWith(PREFIX)) { const [, what, x, y] = k.split(":"); return { what: what as Habit, x: Number(x), y: Number(y) }; }
  return undefined;
}

export function occupy(m: Monster, what: Habit, x: number, y: number): void {
  m.status.set(`${PREFIX}${what}:${x}:${y}`, FOREVER);
  m.state = "wander";
}

/** Who sits by a fire gets its health back, from nothing to all of it in a minute or less. */
export const restsAtFire = (m: Monster): boolean => m.hp < m.maxHp && m.state === "wander" && busyWith(m)?.what === "fire";

/** Something has come up: it leaves what it was doing. */
export function disturb(g: Game, m: Monster): void {
  const b = busyWith(m);
  if (!b) return;
  for (const k of [...m.status.keys()]) if (k.startsWith(PREFIX)) m.status.delete(k);
  const p = b.what === "grind" && g.level.pieces?.find((o) => o.kind === "grindstone" && o.x === b.x && o.y === b.y);
  if (p && p.s.on) { p.s.on = 0; touch(p); }
}

// ------------------------------------------------------------------ on a newly made floor

const free = (l: Level, x: number, y: number) => l.get(x, y) === F.FLOOR && !chestAt(l, x, y) && !l.vault[l.idx(x, y)] && !l.traps.has(l.idx(x, y)) && !l.pieces?.some((p) => p.x === x && p.y === y) && !l.items.some((i) => i.x === x && i.y === y);
const apart = (a: { tx: number; ty: number }, x: number, y: number) => Math.hypot(a.tx - x, a.ty - y);
/** Cells round one, those beside it first. */
const ROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const isWater = (l: Level, x: number, y: number) => l.get(x, y) === F.SHALLOW_WATER || l.get(x, y) === F.DEEP_WATER;

/** Moves one to where it will be found, never close to somebody who has just come. */
function put(g: Game, m: Monster, x: number, y: number): boolean {
  if (m.tx === x && m.ty === y) return true;
  if (g.level.monsterAt(x, y) || Math.hypot(g.player.px - x, g.player.py - y) < 8) return false;
  g.level.moveMonster(m, x, y);
  m.px = x + 0.5;
  m.py = y + 0.5;
  m.moveT = 1;
  return true;
}

function add(l: Level, kind: PieceKind, x: number, y: number, o: Partial<Piece> = {}): void { (l.pieces ??= []).push({ kind, x, y, s: {}, ...o }); }

/** Open floor near a creature with room round it, so that nothing put there is in anybody's way. */
function spotNear(l: Level, m: Monster, far: number): [number, number] | undefined {
  for (let n = 0; n < 60; n++) {
    const x = m.tx + random2(far * 2 + 1) - far, y = m.ty + random2(far * 2 + 1) - far;
    if (!l.inBounds(x - 1, y - 1) || !l.inBounds(x + 1, y + 1) || l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < 4)) continue;
    if (free(l, x, y) && ROUND.every(([a, b]) => free(l, x + a, y + b)) && l.los(m.tx, m.ty, x, y, 14)) return [x, y];
  }
  return undefined;
}

function nearest(l: Level, m: Monster, r: number, ok: (x: number, y: number) => boolean): [number, number] | undefined {
  let best: [number, number] | undefined, bd = Infinity;
  for (let y = m.ty - r; y <= m.ty + r; y++) for (let x = m.tx - r; x <= m.tx + r; x++) {
    const d = apart(m, x, y);
    if (d < bd && l.inBounds(x, y) && ok(x, y) && l.los(m.tx, m.ty, x, y, r + 2)) { best = [x, y]; bd = d; }
  }
  return best;
}

const SITTERS = /goblin|orc|gnoll|kobold|ogre|human|troll/i, SMITHS = /^(orc|orc warrior|orc knight|hobgoblin|gnoll|gnoll sergeant|vault guard)$/, PRAYS = /priest|shaman|deacon|cultist|monk|acolyte/;
const HUNTERS = /jackal|wolf|hound|rat$|crocodile|bear|hyena|warg|panther/, SPINS = /spider|tarantella|redback|recluse/;
const people = (m: Monster) => /^humanoid/.test(m.def.shape) && m.def.intelligence === "human";
const kin = (m: Monster) => m.def.glyph;
const NEVER = new Set(["BRANCH_TEMPLE", "BRANCH_ABYSS", "BRANCH_PANDEMONIUM"]);

export function settleHabits(g: Game): void {
  const l = g.level;
  if (NEVER.has(l.branch)) return;
  // Not those who came here after somebody.
  const idle = shuffle(l.monsters.filter((m) => m.team === "hostile" && m.state !== "hunt" && m.state !== "flee" && !m.def.unique && !m.placedByVault && !m.stationary() && !isMerc(m) && !keepsShop(l, m) && !m.avatarOf && m.summonedFor <= 0
    && l.get(m.tx, m.ty) === F.FLOOR && !l.vault[l.idx(m.tx, m.ty)]));
  const done = new Set<Monster>(), open = (test: (m: Monster) => boolean) => idle.filter((m) => !done.has(m) && test(m));
  const settle = (m: Monster, what: Habit, x: number, y: number) => { occupy(m, what, x, y); done.add(m); };
  const round = (who: Monster[], what: Habit, x: number, y: number, most: number): number => {
    let n = 0;
    for (const m of who) {
      if (n >= most) break;
      if (ROUND.some(([a, b]) => free(l, x + a, y + b) && put(g, m, x + a, y + b))) { settle(m, what, x, y); n++; }
    }
    return n;
  };

  // Round the fires that are there already, and now and then round one of their own.
  const sits = (m: Monster) => people(m) && SITTERS.test(`${kin(m)} ${m.def.name}`);
  for (const f of (l.pieces ?? []).filter((p) => p.kind === "campfire" || p.kind === "pot")) round(open((m) => sits(m) && apart(m, f.x, f.y) < 22).sort((a, b) => apart(a, f.x, f.y) - apart(b, f.x, f.y)), "fire", f.x, f.y, 3);
  let fires = 0;
  for (const m of open(sits)) {
    if (done.has(m) || fires >= 2) continue;
    const band = open((o) => kin(o) === kin(m) && sits(o) && apart(o, m.tx, m.ty) < 9);
    if (band.length < 2 || rand() > 0.4) continue;
    const at = spotNear(l, m, 6);
    if (at && round(band, "fire", at[0], at[1], 4)) { add(l, "campfire", at[0], at[1], { text: "A small fire. Somebody has been sitting here." }); fires++; }
  }
  // At the grindstone.
  for (const m of open((o) => SMITHS.test(o.def.name) && !!o.inv.weapon).slice(0, l.branch === "BRANCH_ORC" ? 2 : 1)) {
    if (l.branch !== "BRANCH_ORC" && !oneChanceIn(3)) continue;
    const at = spotNear(l, m, 7), [dx, dy] = pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
    if (!at || !put(g, m, at[0] + dx, at[1] + dy)) continue;
    add(l, "grindstone", at[0], at[1], { dx, dy, s: { on: 1 }, text: "A grindstone, worn hollow in the middle." });
    settle(m, "grind", at[0], at[1]);
  }
  // Before an altar, or an idol.
  const holy: [number, number][] = (l.pieces ?? []).filter((p) => p.kind === "idol").map((p) => [p.x, p.y]);
  for (let i = 0; i < l.feat.length; i++) if (l.feat[i] === F.ALTAR) holy.push([i % l.w, Math.floor(i / l.w)]);
  for (const [x, y] of holy) {
    const who = open((m) => people(m) && !m.def.holiness.includes("demonic") && !m.flies() && (PRAYS.test(m.def.name) || oneChanceIn(4)) && apart(m, x, y) < 24).sort((a, b) => apart(a, x, y) - apart(b, x, y))[0];
    if (who && ROUND.slice(0, 4).some(([a, b]) => l.get(x + a, y + b) === F.FLOOR && put(g, who, x + a, y + b))) settle(who, "pray", x, y);
  }
  // Beasts at the water's edge.
  let drinks = 0;
  for (const m of open((o) => /^quadruped/.test(o.def.shape) && o.def.habitat === "land" && o.def.holiness.includes("natural") && o.def.intelligence === "animal")) {
    if (drinks >= 3 || !oneChanceIn(2)) continue;
    const at = nearest(l, m, 9, (x, y) => free(l, x, y) && ROUND.slice(0, 4).some(([a, b]) => isWater(l, x + a, y + b)));
    if (!at || !put(g, m, at[0], at[1])) continue;
    const [a, b] = ROUND.find(([p, q]) => isWater(l, at[0] + p, at[1] + q))!;
    settle(m, "drink", at[0] + a, at[1] + b);
    drinks++;
  }
  // Spiders with what they caught.
  for (const m of open((o) => o.def.shape === "arachnid" && SPINS.test(o.def.name)).slice(0, 3)) {
    const at = oneChanceIn(2) ? spotNear(l, m, 5) : undefined;
    if (at && round([m], "wrap", at[0], at[1], 1)) add(l, "cocoon", at[0], at[1], { dx: pick([1, -1]), dy: 0, text: "Something the size of a person, wrapped in silk. It is still warm." });
  }
  // And a pack at its meal.
  const eater = open((o) => HUNTERS.test(o.def.name))[0], meal = eater && oneChanceIn(3) ? spotNear(l, eater, 6) : undefined, prey = DATA.monsterByName.get(pick(["goblin", "kobold", "hobgoblin"]));
  if (meal && prey && round(open((o) => kin(o) === kin(eater) && HUNTERS.test(o.def.name) && apart(o, eater.tx, eater.ty) < 10), "feed", meal[0], meal[1], 3)) {
    addRemains(l, { def: prey.id, x: meal[0] + 0.5, y: meal[1] + 0.5, a: rand() * 6.28, size: 0.8, t: g.time - 40 });
    addStain(l, g.time - 40, "blood", meal[0] + 0.5, meal[1] + 0.5, 0.95, 0x7a0c08);
  }
  // Whoever is left over may be walking their rounds.
  settlePatrols(g, open((m) => people(m) && !m.flies()), (m, x, y) => free(l, x, y) && put(g, m, x, y));
}

// ------------------------------------------------------------------ what is this?

/** For how long somebody who comes by still makes something of it, in seconds; and from how far off they see it. */
const FRESH = 240, SIGHT = 7;

/** Something was broken there. */
export function wrecked(g: Game, x: number, y: number): void {
  const w = (g.level.wrecks ??= []);
  w.push([x, y, Math.round(g.time)]);
  if (w.length > 6) w.shift();
}

const curious = (m: Monster) => m.team === "hostile" && m.def.intelligence !== "brainless" && !m.stationary() && m.def.holiness.includes("natural") && !m.isBatty();

/** Wandering, it comes upon a body, or something broken: it goes there, and has something to say about it. */
export function findsSomething(g: Game, m: Monster): void {
  if (!curious(m)) return;
  const l = g.level, goal = m.marks.get("look_at");
  if (goal !== undefined) {
    const x = goal % l.w, y = Math.floor(goal / l.w), late = g.time >= (m.marks.get("look_until") ?? 0);
    if (!late && Math.max(Math.abs(m.tx - x), Math.abs(m.ty - y)) > 1) { m.wanderX = x; m.wanderY = y; return; }
    m.marks.delete("look_at");
    m.wanderX = -1;
    if (late) return;
    // They stand over it for a moment.
    m.marks.set("chat_until", g.time + 2.5);
    talkOn(g, m, m.marks.get("look_body") ? "body" : "wreck");
    return;
  }
  if (g.time < (m.marks.get("looked") ?? -1) || !oneChanceIn(3)) return;
  const sees = (x: number, y: number) => Math.hypot(x - m.px, y - m.py) < SIGHT && !isSolid(l.get(Math.floor(x), Math.floor(y))) && l.los(m.tx, m.ty, Math.floor(x), Math.floor(y), SIGHT + 1);
  const human = m.def.intelligence === "human";
  const body = l.marks?.remains.find((r) => g.time - r.t < FRESH && (human || kin(m) === DATA.monsters[r.def]?.glyph) && sees(r.x, r.y));
  const w = !body && human ? l.wrecks?.find(([x, y, t]) => g.time - t < FRESH / 2 && sees(x + 0.5, y + 0.5)) : undefined;
  if (!body && !w) return;
  m.marks.set("look_at", body ? l.idx(Math.floor(body.x), Math.floor(body.y)) : l.idx(w![0], w![1]));
  m.marks.set("look_body", body ? 1 : 0);
  m.marks.set("look_until", g.time + 12);
  // Once is enough for a while.
  m.marks.set("looked", g.time + 90);
}
