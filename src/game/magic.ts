// Shared spell machinery: clouds, ongoing / channelled effects, floor markers (sigils, portals),
// per-turn damage-over-time statuses, and hooks the spell handlers rely on (kills, melee, casts).
import { TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { F, isSolid } from "../dungeon/feature";
import { oneChanceIn, pick, random2, rollDice } from "../rng";
import { type Actor, addStatus, hasStatus, hostileTo, mine, tileX, tileY } from "./actor";
import { acReduce, cap, resistAdjust } from "./combat";
import type { Game } from "./game";
import { vinesTurn } from "./gear";
import type { Monster } from "./monster";
import { mutCloudImmune } from "./mutations";

// ---------------------------------------------------------------------------
// Clouds
// ---------------------------------------------------------------------------

export type CloudType = "freezing" | "mephitic" | "miasma" | "fire" | "blastmote" | "bog" | "poison" | "fog";
export interface Cloud {
  type: CloudType;
  t: number;
  owner: Actor | null;
  power: number;
}
export const CLOUD_COLOUR: Record<CloudType, number> = {
  freezing: 0xc0e8ff, mephitic: 0x90c040, miasma: 0x506030, fire: 0xff6020, blastmote: 0xffb060, bog: 0x405a20, poison: 0x60ff30, fog: 0x78787e,
};

export function placeCloud(g: Game, x: number, y: number, type: CloudType, secs: number, owner: Actor | null, power: number): void {
  const l = g.level;
  if (!l.inBounds(x, y) || isSolid(l.get(x, y))) return;
  const i = l.idx(x, y);
  const cur = l.clouds.get(i);
  if (cur && cur.type === type) { cur.t = Math.max(cur.t, secs); cur.power = Math.max(cur.power, power); return; }
  l.clouds.set(i, { type, t: secs, owner, power });
}

/** Fill a disc of cells (within line of sight of the centre) with a cloud. */
export function cloudArea(g: Game, cx: number, cy: number, radius: number, type: CloudType, secs: number, owner: Actor | null, power: number, skip?: (x: number, y: number) => boolean): number {
  let n = 0;
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (Math.hypot(x - cx, y - cy) > radius + 0.3 || skip?.(x, y)) continue;
    if (!g.level.inBounds(x, y) || isSolid(g.level.get(x, y)) || !g.level.los(cx, cy, x, y, radius + 1)) continue;
    placeCloud(g, x, y, type, secs * (0.8 + Math.random() * 0.4), owner, power);
    n++;
  }
  return n;
}

function hurt(g: Game, a: Actor, dmg: number, src: Actor | null, cause: string, flavour?: string): void {
  if (dmg <= 0 || !a.alive()) return;
  if (a.isPlayer) g.damagePlayer(dmg, cause);
  else g.damageMonster(a as Monster, dmg, src, flavour ?? cause);
}

function cloudTurn(g: Game, a: Actor, c: Cloud): void {
  const other = a.avatarOf, w = g.world;
  if (other) { if (c.type === "fog" || w.mayHarm(c.owner, other.player)) w.run(other, () => cloudTurn(other, other.player, { ...c, owner: w.seenBy(other, c.owner) ?? null }), c.owner); return; }
  if (a.isPlayer && c.type !== "fog" && !w.mayHarm(c.owner, a)) return;
  // Qazlal grants immunity to clouds.
  if (a.isPlayer && g.player.god === "Qazlal" && c.type !== "fog") return;
  if (a.isPlayer && mutCloudImmune(g.player, c.type)) return;
  const name = a.isPlayer ? "You" : cap(a.name(true));
  const seen = a.isPlayer || g.seen.has(a.uid);
  const say = (s: string, col = a.isPlayer ? "lightred" : "lightgrey") => { if (seen) g.msg(s, col); };
  const living = a.isPlayer || !(a as Monster).def.holiness.some((h) => h === "undead" || h === "nonliving");
  switch (c.type) {
    case "freezing": {
      const d = resistAdjust(a, "BEAM_COLD", rollDice(3, 4 + Math.floor(c.power / 12))).dmg;
      say(`${name} ${a.isPlayer ? "are" : "is"} engulfed in freezing vapours!${g.harmNote(a, d, c.owner)}`);
      hurt(g, a, d, c.owner, "a freezing cloud", "BEAM_COLD");
      break;
    }
    case "fire": {
      const d = resistAdjust(a, "BEAM_FIRE", rollDice(3, 4 + Math.floor(c.power / 12))).dmg;
      say(`${name} ${a.isPlayer ? "are" : "is"} engulfed in roaring flames!${g.harmNote(a, d, c.owner)}`);
      hurt(g, a, d, c.owner, "a cloud of flame", "BEAM_FIRE");
      break;
    }
    case "mephitic":
      if (a.resist("poison") > 0 || !living) break;
      if (random2(3 * Math.max(1, a.hd())) < 20 + c.power / 3 && !hasStatus(a, "confused")) {
        addStatus(a, "confused", TURN_SECONDS * (2 + random2(3)));
        say(`${name} ${a.isPlayer ? "choke" : "chokes"} on the stench!`, a.isPlayer ? "lightred" : "lightgreen");
      }
      g.poison(a, 1, c.owner);
      break;
    case "poison":
      if (a.resist("poison") <= 0) g.poison(a, 2 + random2(3), c.owner);
      break;
    case "miasma":
      if (!living) break;
      if (a.resist("poison") <= 0) g.poison(a, 3 + random2(4), c.owner);
      hurt(g, a, resistAdjust(a, "BEAM_NEG", 1 + random2(4)).dmg, c.owner, "miasma", "BEAM_MIASMA");
      if (oneChanceIn(3)) addStatus(a, "slowed", TURN_SECONDS * 3);
      break;
    case "bog":
      // The caster's sludge only harms monsters, and ignores poison resistance.
      if (a.isPlayer || (c.owner && !hostileTo(c.owner, a))) break;
      hurt(g, a, 1 + random2(3 + Math.floor(c.power / 15)), c.owner, "toxic bog", "bog");
      a.status.set("poison", (a.status.get("poison") ?? 0) + 4 * (1 + random2(2)));
      if (c.owner) (a as Monster).poisoner = c.owner;
      addStatus(a, "slowed", TURN_SECONDS * 1.5);
      break;
    case "fog": addStatus(a, "fogged", TURN_SECONDS * 1.5); break;
    case "blastmote": break;
  }
}

function blastmotes(g: Game): void {
  const l = g.level;
  const fire = new Set<number>();
  for (const [i, c] of l.clouds) if (c.type === "fire") fire.add(i);
  for (const [i, c] of [...l.clouds]) {
    if (c.type !== "blastmote") continue;
    const x = i % l.w, y = Math.floor(i / l.w);
    const who = actorAt(g, x, y);
    let lit = false;
    for (let dy = -1; dy <= 1 && !lit; dy++) for (let dx = -1; dx <= 1; dx++) if (fire.has(l.idx(x + dx, y + dy))) { lit = true; break; }
    if (!who && !lit) continue;
    l.clouds.delete(i);
    const owner = c.owner ?? g.player;
    g.explodeAt(x + 0.5, y + 0.5, owner, { n: 2, s: Math.max(3, Math.floor((20 + c.power / 3) / 2)) }, "BEAM_FIRE", 1, "blastmote explosion");
    for (const a of actorsNear(g, x, y, 1.5)) if (a !== who) g.knockback(a, { px: x + 0.5, py: y + 0.5 } as Actor, 1);
  }
}

// ---------------------------------------------------------------------------
// Ongoing effects
// ---------------------------------------------------------------------------

export interface Ongoing {
  id: string;
  owner: Actor;
  dur: number;
  t: number;
  acc: number;
  /** Player channels end when they move or take any other action. */
  channel?: boolean;
  mpPerTurn?: number;
  turn?: (g: Game, o: Ongoing) => void;
  tick?: (g: Game, o: Ongoing, dt: number) => void;
  end?: (g: Game, o: Ongoing, cancelled: boolean) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  done?: boolean;
  startX: number;
  startY: number;
  serial: number;
  level: string;
}

export function startOngoing(g: Game, o: Partial<Ongoing> & { id: string; owner: Actor; dur: number }): Ongoing {
  const full: Ongoing = { t: 0, acc: 0, data: {}, startX: o.owner.px, startY: o.owner.py, serial: g.actSerial + 1, level: g.level.key, ...o } as Ongoing;
  g.ongoing.push(full);
  return full;
}

export function findOngoing(g: Game, id: string, owner?: Actor): Ongoing | undefined {
  return g.ongoing.find((o) => o.id === id && !o.done && (!owner || o.owner === owner));
}

export function endOngoing(g: Game, o: Ongoing, cancelled = false): void {
  if (o.done) return;
  o.done = true;
  o.end?.(g, o, cancelled);
}

// ---------------------------------------------------------------------------
// Floor markers: sigils of binding, Golubria's passages
// ---------------------------------------------------------------------------

export interface Marker {
  kind: "sigil" | "portal";
  t: number;
  owner: Actor;
  power: number;
  pair?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function actorAt(g: Game, x: number, y: number): Actor | undefined {
  const p = g.player;
  if (tileX(p) === x && tileY(p) === y) return p;
  return g.level.monsterAt(x, y);
}

/** Living actors (player and monsters) within radius of (x, y) and in line of fire from it. */
export function actorsNear(g: Game, x: number, y: number, radius: number, los = true): Actor[] {
  const out: Actor[] = [];
  const cx = Math.floor(x), cy = Math.floor(y);
  const consider = (a: Actor) => {
    if (!a.alive()) return;
    const d = Math.max(Math.abs(tileX(a) - cx), Math.abs(tileY(a) - cy));
    if (d > radius) return;
    if (los && !g.level.los(cx, cy, tileX(a), tileY(a), radius + 1)) return;
    out.push(a);
  };
  consider(g.player);
  for (const m of g.level.monsters) consider(m);
  return out;
}

export function isLiving(a: Actor): boolean {
  if (a.isPlayer) return !["SP_MUMMY", "SP_REVENANT", "SP_POLTERGEIST"].includes((a as unknown as { species: { id: string } }).species.id);
  const h = (a as Monster).def.holiness;
  return !h.includes("undead") && !h.includes("nonliving");
}

export function isSummoned(a: Actor): boolean {
  return !a.isPlayer && (a as Monster).summonedFor > 0;
}

export function hurtActor(g: Game, src: Actor | null, a: Actor, dmg: number, flavour: string, what: string, ac: "none" | "half" | "full" = "none"): number {
  const other = a.avatarOf, w = g.world;
  if (other) return w.mayHarm(src, other.player) ? w.run(other, () => hurtActor(other, w.seenBy(other, src) ?? null, other.player, dmg, flavour, what, ac), src) : 0;
  let d = resistAdjust(a, flavour, dmg).dmg;
  if (ac === "half") d = acReduce(d, Math.floor(a.armourClass() / 2));
  else if (ac === "full") d = acReduce(d, a.armourClass());
  if (a.isPlayer || g.seen.has(a.uid)) {
    const head = what.split(" of ")[0];
    const plural = /[^s]s$/.test(head.split(" ").pop() ?? "");
    g.msg(`The ${what} ${d > 0 ? (plural ? "hit" : "hits") : plural ? "do not harm" : "does not harm"} ${a.isPlayer ? "you" : a.name(true)}${d >= 10 ? "!" : "."}${g.harmNote(a, d, src)}`, a.isPlayer ? "lightred" : "white");
  }
  if (d > 0) {
    g.sideEffects(src ?? g.player, a, flavour);
    if (a.isPlayer && src && !src.isPlayer && src.lord) g.damagePlayer(d, src.name(false), false, src);
    else hurt(g, a, d, src, src && !src.isPlayer ? src.name(false) : `your own ${what}`, `${flavour}:${what}`);
  }
  return d;
}

// ---------------------------------------------------------------------------
// Per-turn processing
// ---------------------------------------------------------------------------

/** Who set whom on fire (players themselves, not their avatars). It only matters while the fire burns, so it isn't saved. */
const burners = new WeakMap<Actor, Actor>();
const self = (a: Actor): Actor => a.avatarOf?.player ?? a;

/** What the fire of `setAlight` does is called, as opposed to being hit by the spell. */
export const BURNING = "liquid fire";

/** Covers somebody in sticky flame. */
export function setAlight(a: Actor, src: Actor | null, secs: number, power = 20): void {
  if (a.wards?.("sticky_flame")) return;
  addStatus(a, "sticky_flame", secs);
  a.marks.set("dot_power", power);
  if (src) burners.set(self(a), self(src));
  else burners.delete(self(a));
}

/** Whose fire is burning somebody, as `g` sees them, if they are still around. */
function burner(g: Game, a: Actor): Actor | null {
  const by = burners.get(self(a)), w = g.world;
  if (!by?.alive() || !w.mayHarm(by, self(a))) return null;
  if (by.isPlayer && w.gameOf(by)?.level !== g.level) return null;
  return w.seenBy(g, by) ?? null;
}

function magicTurn(g: Game): void {
  const l = g.level;
  const p = g.player;
  // Clouds
  for (const [i, c] of l.clouds) {
    const a = actorAt(g, i % l.w, Math.floor(i / l.w));
    if (a) cloudTurn(g, a, c);
  }
  blastmotes(g);
  // Damage-over-time statuses
  for (const a of [p as Actor, ...l.monsters]) {
    if (!a.alive()) continue;
    const pw = a.marks.get("dot_power") ?? 20;
    if (hasStatus(a, "sticky_flame")) hurtActor(g, burner(g, a), a, rollDice(1, 4 + Math.floor(pw / 12)), "BEAM_FIRE", BURNING);
    if (hasStatus(a, "held") && a.alive()) hurtActor(g, a.avatarOf ? null : p, a, rollDice(1, 3 + Math.floor((a.marks.get("held_power") ?? 20) / 12)), "BEAM_MMISSILE", "vile clutch");
    if (hasStatus(a, "entangled") && a.alive()) vinesTurn(g, a);
    if (hasStatus(a, "rimeblight") && a.alive()) rimeblightTurn(g, a as Monster);
  }
  for (const m of [...l.monsters]) if (m.alive() && !m.avatarOf) {
    const v = g.world.behind(m, l) ?? g;
    g.world.run(v, () => constructTurn(v, m), m);
  }
  // Markers
  for (const [i, mk] of [...l.markers]) {
    const x = i % l.w, y = Math.floor(i / l.w);
    const a = actorAt(g, x, y);
    if (!a) continue;
    if (mk.kind === "sigil" && hostileTo(mk.owner, a) && !hasStatus(a, "swift") && !hasStatus(a, "bound")) {
      addStatus(a, "bound", TURN_SECONDS * (3 + random2(3) + Math.floor(mk.power / 20)));
      if (g.seen.has(a.uid) || a.isPlayer) g.msg(`${cap(a.isPlayer ? "you" : a.name(true))} ${a.isPlayer ? "are" : "is"} bound by the sigil!`, "lightmagenta");
      g.effectBurst(x + 0.5, y + 0.5, 0xc060ff, 0.5, "hex");
    }
    if (mk.kind === "portal" && mk.pair !== undefined && l.markers.get(mk.pair)) {
      const dest = mk.pair;
      const dx = dest % l.w, dy = Math.floor(dest / l.w);
      if (!actorAt(g, dx, dy)) {
        l.markers.delete(i);
        l.markers.delete(dest);
        g.effectBurst(a.px, a.py, 0x80a0ff, 0.6, "blink");
        g.moveActorTo(a, dx, dy);
        g.effectBurst(a.px, a.py, 0x80a0ff, 0.6, "blink");
        if (a.isPlayer || g.seen.has(a.uid)) g.msg(`${cap(a.isPlayer ? "you" : a.name(true))} ${a.isPlayer ? "step" : "steps"} through the passage.`, "lightblue");
      }
    }
  }
  // Phalanx beetle: AC while adjacent
  const beetle = l.monsters.find((m) => m.def.name === "phalanx beetle" && mine(p, m) && Math.max(Math.abs(m.tx - tileX(p)), Math.abs(m.ty - tileY(p))) <= 1);
  if (beetle) addStatus(p, "phalanx", TURN_SECONDS * 1.5);
}

function rimeblightTurn(g: Game, m: Monster): void {
  const pw = m.marks.get("rime_power") ?? 30;
  const t = (m.marks.get("rime_turns") ?? 0) + 1;
  m.marks.set("rime_turns", t);
  const virulent = isLiving(m) || m.def.holiness.includes("holy") || m.def.holiness.includes("demonic");
  let d = rollDice(1, 3 + Math.floor(pw / 15)) + Math.floor(t / 4);
  if (virulent && m.hp < m.maxHp / 4) d *= 2;
  hurtActor(g, g.player, m, d, "BEAM_COLD", "rimeblight");
  if (m.alive() && t >= 3 && oneChanceIn(3)) {
    // Shards of ice erupt, striking nearby enemies of the caster.
    g.effectBurst(m.px, m.py, 0xa0e0ff, 0.6, "BEAM_COLD");
    for (const a of actorsNear(g, m.tx, m.ty, 1)) if (a !== m && hostileTo(g.player, a)) hurtActor(g, g.player, a, rollDice(2, 4 + Math.floor(pw / 20)), "BEAM_COLD", "shards of ice", "half");
  }
}

/** Whether an effect is run with this level: a player's goes where they go, others stay put (and end once everybody has left). */
function runsHere(view: Game, o: Ongoing): boolean {
  const owner = view.world.gameOf(o.owner);
  if (owner) return owner.level === view.level;
  return o.level === view.level.key || ![...view.world.floors.keys()].some((l) => l.key === o.level);
}

/** Called every step for each level with players on it (dt already time-scaled). */
export function updateMagic(view: Game, dt: number): void {
  const l = view.level;
  // Ongoing effects
  for (const o of view.ongoing) {
    if (o.done || !runsHere(view, o)) continue;
    const g = view.world.gameOf(o.owner) ?? view;
    view.world.run(g, () => runOngoing(g, o, dt), o.owner);
  }
  view.ongoing = view.ongoing.filter((o) => !o.done);
  // Clouds and markers decay
  for (const [i, c] of l.clouds) {
    c.t -= dt;
    if (c.t <= 0) l.clouds.delete(i);
  }
  for (const [i, mk] of l.markers) {
    mk.t -= dt;
    if (mk.t <= 0) l.markers.delete(i);
  }
  view.magicAcc += dt;
  while (view.magicAcc >= TURN_SECONDS) {
    view.magicAcc -= TURN_SECONDS;
    magicTurn(view);
  }
}

function runOngoing(g: Game, o: Ongoing, dt: number): void {
  const p = g.player, l = g.level;
  {
    if (o.level !== l.key || !o.owner.alive()) { endOngoing(g, o, true); return; }
    if (o.channel && o.owner.isPlayer) {
      if (g.actSerial > o.serial || Math.hypot(p.px - o.startX, p.py - o.startY) > 0.35) {
        g.msg(`You stop ${o.data.verb ?? "channelling"}.`, "lightgrey");
        endOngoing(g, o, true);
        return;
      }
    }
    o.t += dt;
    o.tick?.(g, o, dt);
    o.acc += dt;
    while (o.acc >= TURN_SECONDS && !o.done) {
      o.acc -= TURN_SECONDS;
      if (o.mpPerTurn && o.owner.isPlayer) {
        if (p.mp < o.mpPerTurn) { g.msg("You run out of magic.", "lightred"); endOngoing(g, o, true); break; }
        p.mp -= o.mpPerTurn;
      }
      o.turn?.(g, o);
    }
    if (!o.done && o.t >= o.dur) endOngoing(g, o, false);
  }
}

/** The part of it that is about one player. */
export function playerMagic(g: Game): void {
  const p = g.player, l = g.level;
  // Ozocubu's Armour and Frozen Ramparts crack when you move to a new square.
  const here = l.idx(tileX(p), tileY(p));
  if (g.lastPlayerCell !== here) {
    if (g.lastPlayerCell >= 0) {
      if (hasStatus(p, "ozocubu")) { p.status.delete("ozocubu"); g.msg("Your icy armour cracks and falls away as you move.", "lightgrey"); }
      if (hasStatus(p, "sticky_flame")) p.status.delete("sticky_flame");
    }
    g.lastPlayerCell = here;
  }
  // Death's Door: you can't fall below 1 HP, and healing does nothing.
  if (hasStatus(p, "deaths_door")) {
    const cap = p.marks.get("dd_hp") ?? 1;
    if (p.hp > cap) p.hp = cap;
  }
}

/** Extra damage filtering for the player (Death's Door). */
export function filterPlayerDamage(g: Game, dmg: number): number {
  const p = g.player;
  if (hasStatus(p, "deaths_door")) return Math.min(dmg, Math.max(0, p.hp - 1));
  return dmg;
}

// ---------------------------------------------------------------------------
// Event hooks
// ---------------------------------------------------------------------------

/** Status ran out on a monster. */
export function monsterStatusExpired(g: Game, m: Monster, k: string): void {
  if (k === "discord" && m.alive()) {
    m.team = (m.marks.get("team_hostile") ?? 1) ? "hostile" : "player";
    if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} calms down.`, "lightgrey");
  }
  if (k === "bound" && m.alive()) addStatus(m, "swift", TURN_SECONDS * 3);
  if (k === "soul_split" && m.alive()) m.marks.delete("soul_split");
}

export function onMonsterKilled(g: Game, m: Monster, killer: Actor | null): void {
  const p = g.player;
  const byUs = killer === p || killer?.team === "player";
  const living = isLiving(m) || m.def.holiness.includes("holy") || m.def.holiness.includes("demonic");
  if (byUs && m.team !== "player" && m.summonedFor <= 0) {
    if (isLiving(m)) p.marks.set("grave_claw", Math.min(3, (p.marks.get("grave_claw") ?? 0) + 0.5));
    if (hasStatus(p, "fugue")) {
      const n = Math.min(7, (p.marks.get("fugue") ?? 0) + 1);
      p.marks.set("fugue", n);
      if (n === 7) g.msg("The souls of the fallen howl around your weapon!", "lightmagenta");
    }
  }
  if (byUs && hasStatus(p, "animate_dead") && isLiving(m) && m.team !== "player" && random2(100) < 40 + (p.marks.get("animate_power") ?? 0) / 2) {
    raise(g, m, "zombie", 0);
  } else if (byUs && hasStatus(p, "death_channel") && living && m.team !== "player") {
    raise(g, m, "spectral thing", TURN_SECONDS * 30);
  }
  if (hasStatus(m, "infested")) {
    const n = Math.max(1, Math.round(m.def.hd / 5));
    const def = DATA.monsterByName.get("death scarab");
    for (let i = 0; i < n && def; i++) g.summonAt(m.tx, m.ty, "player", def, TURN_SECONDS * 20);
    if (g.seen.has(m.uid)) g.msg(`Scarabs burst from ${m.name(true)}!`, "lightgreen");
  }
  if (hasStatus(m, "rimeblight")) {
    for (const a of actorsNear(g, m.tx, m.ty, 1)) {
      if (a === m || a.isPlayer || !hostileTo(p, a) || hasStatus(a, "rimeblight") || !oneChanceIn(2)) continue;
      addStatus(a, "rimeblight", TURN_SECONDS * 12);
      a.marks.set("rime_power", m.marks.get("rime_power") ?? 30);
      if (g.seen.has(a.uid)) g.msg(`The rimeblight spreads to ${a.name(true)}!`, "lightblue");
    }
  }
  if (m.def.name === "fulminant prism" && m.team === "player") {
    // Destroyed early: a much weaker blast.
    if (!m.marks.get("detonated")) g.explodeAt(m.px, m.py, p, { n: 2, s: 4 + Math.floor((m.marks.get("power") ?? 20) / 12) }, "BEAM_MMISSILE", 1, "prism shard blast", "player");
  }
  // A destroyed blazeheart golem's exposed core detonates.
  if (m.def.name === "blazeheart golem" && !m.marks.get("detonated")) {
    m.marks.set("detonated", 1);
    g.explodeAt(m.px, m.py, m.team === "player" ? g.player : m, { n: 3, s: 6 + Math.floor((m.marks.get("power") ?? 20) / 8) }, "BEAM_FIRE", 1, "blazeheart core explosion");
  }
  // A shattered splinterfrost barricade fires icicles back at whatever broke it.
  if (m.def.name === "splinterfrost barricade" && killer && killer.alive() && hostileTo(m, killer)) {
    g.effectBurst(killer.px, killer.py, 0xa0e0ff, 0.6, "strike:BEAM_ICE:SPELL_SLEETSTRIKE", m);
    hurtActor(g, g.player, killer, rollDice(3, 6 + Math.floor((m.marks.get("power") ?? 20) / 8)), "BEAM_ICE", "salvo of icicles", "half");
  }
  // Haunting spectres dissipate once their quarry dies.
  for (const o of g.level.monsters) if (o.marks.get("only_target") === m.uid && o.marks.get("haunt")) o.summonedFor = Math.min(o.summonedFor, 1);
}

function raise(g: Game, m: Monster, name: string, dur: number): void {
  const def = DATA.monsterByName.get(name);
  if (!def) return;
  const z = g.summonAt(m.tx, m.ty, "player", def, dur);
  if (!z) return;
  if (dur === 0) z.summonedFor = 0;
  z.marks.set("raised", 1);
  if (g.seen.has(z.uid)) g.msg(`${cap(m.name(true))} rises as ${z.name(false)}!`, "lightmagenta");
}

/** Before a player melee attack: confusing touch, grapnel, etc. */
export function beforePlayerMelee(g: Game, target: Monster): { forceHit: boolean; noDamage: boolean; slay: number } {
  const p = g.player;
  const r = { forceHit: false, noDamage: false, slay: 0 };
  if (target.marks.get("grapnel")) { r.forceHit = true; r.slay = 3; target.marks.delete("grapnel"); }
  if (hasStatus(p, "confusing_touch")) r.noDamage = true;
  const fugue = hasStatus(p, "fugue") ? p.marks.get("fugue") ?? 0 : 0;
  r.slay += fugue;
  return r;
}

/** After the player's melee attack connects. */
export function afterPlayerMelee(g: Game, target: Monster, dmg: number): void {
  const p = g.player;
  if (hasStatus(p, "confusing_touch")) {
    p.status.delete("confusing_touch");
    const pw = p.marks.get("touch_power") ?? 20;
    if (g.willpowerResists(target, pw)) g.msg(`${cap(target.name(true))} resists your confusing touch.`, "darkgrey");
    else { addStatus(target, "confused", TURN_SECONDS * (3 + random2(Math.max(1, pw / 10)))); g.msg(`${cap(target.name(true))} looks confused.`, "lightgreen"); g.effectBurst(target.px, target.py, 0xc060ff, 0.5, "hex"); }
    return;
  }
  const agony = target.marks.get("agony") ?? 0;
  if (agony > 0 && target.alive()) {
    target.marks.set("agony", agony - 1);
    const loss = Math.floor(target.hp / 2);
    g.effectBurst(target.px, target.py, 0x9030c0, 0.6, "BEAM_NEG");
    g.msg(`${cap(target.name(true))} convulses in agony!${g.harmNote(target, loss, p)}`, "lightmagenta");
    g.damageMonster(target, loss, p, "agony");
  }
  if (hasStatus(p, "detonation_catalyst")) {
    const pw = p.marks.get("catalyst_power") ?? 20;
    g.explodeAt(target.px, target.py, p, { n: 2, s: 4 + Math.floor(pw / 10) + Math.floor(dmg / 3) }, "BEAM_FIRE", 1, "catalytic explosion", "player");
    addStatus(p, "detonation_catalyst", TURN_SECONDS * 8);
  }
  if (hasStatus(p, "fugue") && (p.marks.get("fugue") ?? 0) >= 7) {
    for (const a of actorsNear(g, target.tx, target.ty, 1)) if (a !== target && hostileTo(p, a)) hurtActor(g, p, a, rollDice(2, 6), "BEAM_NEG", "wail of the fallen");
  }
  if (hasStatus(p, "jinxbite")) jinxbite(g, target);
  if (hasStatus(p, "rending_blade")) {
    const mp = p.marks.get("rending_mp") ?? 0;
    const foes = g.visibleFoes(p, 3).filter((f) => f !== target).slice(0, 3);
    for (const f of [target, ...foes]) if (f.alive()) hurtActor(g, p, f, rollDice(1, 4 + mp), "BEAM_MMISSILE", "rending blade");
    g.effectBurst(target.px, target.py, 0xff60ff, 0.6, "BEAM_MMISSILE");
  }
}

function jinxbite(g: Game, t: Actor): void {
  if (!t.alive() || g.willpowerResists(t, g.player.marks.get("jinx_power") ?? 20)) return;
  g.effectBurst(t.px, t.py, 0xff80ff, 0.4, "hex");
  hurtActor(g, g.player, t, 1 + random2(4), "BEAM_MMISSILE", "jinxing sprites");
  if (t.alive() && !t.isPlayer) { t.maxHp = Math.max(1, t.maxHp - 1); t.hp = Math.min(t.hp, t.maxHp); }
}

/** After the player shoots or throws at something: Dimensional Bullseye, Jinxbite. */
export function afterPlayerRanged(g: Game, target: Monster | null, fire: (dx: number, dy: number, fromX: number, fromY: number) => void): void {
  const p = g.player;
  const uid = p.marks.get("bullseye");
  if (uid && hasStatus(p, "dimensional_bullseye")) {
    const b = g.level.monsters.find((m) => m.uid === uid && m.alive());
    if (!b) { p.status.delete("dimensional_bullseye"); return; }
    if (b !== target && g.seen.has(b.uid)) {
      // A matching projectile is teleported in right next to the bullseye.
      const a = Math.random() * Math.PI * 2;
      const fx = b.px + Math.cos(a) * 1.2, fy = b.py + Math.sin(a) * 1.2;
      const d = Math.hypot(b.px - fx, b.py - fy) || 1;
      g.effectBurst(fx, fy, 0xa080ff, 0.4, "blink");
      fire((b.px - fx) / d, (b.py - fy) / d, fx, fy);
    }
  }
  if (target && hasStatus(p, "jinxbite")) jinxbite(g, target);
}

/** After the player successfully casts a spell: battlesphere volleys. */
export function afterPlayerCast(g: Game, offensive: boolean): void {
  if (!offensive) return;
  const p = g.player;
  for (const s of g.level.monsters) {
    if (s.def.name !== "battlesphere" || !mine(p, s) || !s.alive()) continue;
    const foes = g.visibleFoes(s, 7).filter((f) => !f.isPlayer && g.level.los(s.tx, s.ty, tileX(f), tileY(f)));
    if (!foes.length) continue;
    foes.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    const n = 1 + random2(3);
    for (let i = 0; i < n; i++) {
      const t = foes[i % foes.length];
      const d = Math.hypot(t.px - s.px, t.py - s.py) || 1;
      g.projectiles.push({
        id: 900000 + Math.floor(Math.random() * 1e6), x: s.px, y: s.py, z: 1.2, dx: (t.px - s.px) / d, dy: (t.py - s.py) / d,
        speed: 14, range: 8, owner: p, team: "player", name: "battlesphere bolt", colour: 0xff80ff, size: 0.1,
        dice: { n: 2, s: 4 + Math.floor((s.marks.get("power") ?? 20) / 10) }, toHit: 1500, flavour: "BEAM_MMISSILE", ench: false, power: 10,
        beam: false, explode: 0, ac: "half", hits: new Set([s.uid]), dead: false, age: 0,
      });
    }
  }
  void pick;
}

/** Special per-act behaviour for summoned constructs; returns energy used, or 0 to act normally. */
export function monsterSpecial(g: Game, m: Monster, foe: Actor | undefined): number {
  const pw = m.marks.get("power") ?? 20;
  if (m.def.name === "ball lightning" && foe && Math.max(Math.abs(m.tx - tileX(foe)), Math.abs(m.ty - tileY(foe))) <= 1) {
    m.marks.set("detonated", 1);
    g.explodeAt(m.px, m.py, m.team === "player" ? g.player : m, { n: 3, s: 8 + Math.floor(pw / 10) }, "BEAM_ELECTRICITY", 2, "blast of lightning");
    g.killMonster(m, null, "explode");
    return 10;
  }
  return 0;
}

/** Time-driven constructs (they're stationary, so they never get an AI turn). */
function constructTurn(g: Game, m: Monster): void {
  const name = m.def.name;
  const pw = m.marks.get("power") ?? 20;
  if (name === "fulminant prism") {
    const t = (m.marks.get("fuse") ?? 0) + 1;
    m.marks.set("fuse", t);
    if (t >= 4) {
      m.marks.set("detonated", 1);
      g.explodeAt(m.px, m.py, m.team === "player" ? g.player : m, { n: 3, s: 6 + Math.floor(pw / 6) }, "BEAM_MMISSILE", pw >= 75 ? 2 : 1, "prism explosion");
      g.killMonster(m, null, "explode");
    }
  } else if (name === "seismosaurus egg") {
    const t = (m.marks.get("fuse") ?? 0) + 1;
    m.marks.set("fuse", t);
    const p = g.player;
    const foes = g.visibleFoes(m, 7).length > 0;
    if (t >= 6 && foes && (m.team !== "player" || Math.max(Math.abs(m.tx - tileX(p)), Math.abs(m.ty - tileY(p))) <= 1)) {
      const def = DATA.monsterByName.get("seismosaurus");
      if (def) {
        const x = m.tx, y = m.ty, team = m.team;
        g.removeMonster(m);
        if (g.summonAt(x, y, team, def, TURN_SECONDS * (20 + pw / 3))) g.msg("The egg hatches into a seismosaurus!", "lightgreen");
      }
    }
  }
}

export function cloudAt(g: Game, x: number, y: number): Cloud | undefined {
  return g.level.clouds.get(g.level.idx(x, y));
}

export function isWallFeat(f: F): boolean {
  return f <= F.SLIMY_WALL;
}
