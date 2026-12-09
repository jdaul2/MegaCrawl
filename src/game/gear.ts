// What brands, egos, amulets, staves and artefact flags do beyond plain numbers: called from combat.ts, game.ts, ai.ts, spells.ts
// and itemuse.ts. effects.ts says the same in words: change them together.
import { TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { oneChanceIn, random2, rollDice } from "../rng";
import { type Actor, addStatus, hasStatus, skillKey, schoolSkill, tileX, tileY } from "./actor";
import { acReduce, cap, resistAdjust } from "./combat";
import type { Game } from "./game";
import { type Item, itemName } from "./items";
import type { Monster } from "./monster";
import { mutate, randomMutation } from "./mutations";
import type { Player } from "./player";
import { type Projectile, fireGeneric } from "./spells";

const evo = (p: Player) => p.skill("evocations");
const percent = (n: number) => random2(100) < n;
const around = (g: Game, r: number) => g.visibleHostiles().filter((m) => Math.hypot(m.px - g.player.px, m.py - g.player.py) <= r);

// ---------------------------------------------------------------------------------------------------------------- weapons

/** Vines hold it in place for a while, and squeeze (magic.ts). */
export function entangle(g: Game, t: Actor): void {
  if (!t.isPlayer && ((t as Monster).stationary() || (t as Monster).def.flags.includes("insubstantial"))) return;
  if (!hasStatus(t, "entangled")) {
    g.msg(`Vines wrap around ${t.isPlayer ? "you" : t.name(true)}!`, t.isPlayer ? "lightred" : "lightgreen");
    t.marks.set("vines", 0.6);
  }
  addStatus(t, "entangled", 2.2);
}

/** Once a turn for whatever is entangled: 2 to 4 damage a second. */
export function vinesTurn(g: Game, t: Actor): void {
  const n = (t.marks.get("vines") ?? 0) + TURN_SECONDS;
  t.marks.set("vines", n >= 0.99 ? n - 1 : n);
  if (n < 0.99) return;
  const d = 2 + random2(3);
  if (t.isPlayer) { g.msg(`The vines squeeze you.${g.dmgNote(d)}`, "lightred"); g.damagePlayer(d, "strangling vines"); return; }
  if (g.seen.has(t.uid)) g.msg(`The vines squeeze ${t.name(true)}.${g.harmNote(t, d, g.player)}`, "white");
  g.damageMonster(t as Monster, d, g.player, "constrict");
}

/** Devious weapons also stab those who are merely distracted. */
export function deviousStab(_p: Player, t: Monster, w: Item | undefined): boolean {
  return w?.brand === "SPWPN_DEVIOUS" && (t.state === "flee" || ["confused", "blind", "dazed", "netted", "held", "pinned", "bound", "entangled"].some((s) => hasStatus(t, s))) && oneChanceIn(2);
}

/** Slaying and evasion from recent stabs with a devious weapon. */
export function deviousBonus(p: Player): number {
  return hasStatus(p, "devious") ? (p.marks.get("devious") ?? 0) * 3 : 0;
}

/** You swing at somebody: counts the blows of a sundering axe. Returns true for the sixth. Call before actSerial goes up. */
export function startSwing(g: Game, w: Item | undefined): boolean {
  const p = g.player;
  if (hasStatus(p, "devious")) addStatus(p, "devious", 6);
  if (p.hasEgo("SPWPN_REBUKE") || p.hasEgo("SPARM_PARRYING")) addStatus(p, "parrying", p.attackCooldown + 1);
  if (w?.brand !== "SPWPN_SUNDERING") { p.marks.delete("sunder"); p.status.delete("sundering"); return false; }
  const kept = p.marks.get("sunder_act") === g.actSerial && g.time - (p.marks.get("sunder_t") ?? -99) < p.attackCooldown + 4;
  let n = kept ? (p.marks.get("sunder") ?? 0) + 1 : 1;
  const now = n >= 6;
  if (now) { n = 0; g.msg("Your axe sunders!", "yellow"); }
  p.marks.set("sunder", n);
  p.marks.set("sunder_act", g.actSerial + 1);
  p.marks.set("sunder_t", g.time);
  p.status.delete("sundering");
  if (n === 5) addStatus(p, "sundering", p.attackCooldown + 4);
  return now;
}

/** SH that lasts only while you keep attacking. */
export function parrySH(p: Player): number {
  if (!hasStatus(p, "parrying")) return 0;
  const off = p.equip.offhand;
  return (p.hasEgo("SPWPN_REBUKE") ? 10 : 0) + (p.hasEgo("SPARM_PARRYING") ? (off && off.cls !== "weapon" ? 4 : 8) : 0);
}

/** You blocked a blow in melee: rebuke passes it on to somebody else who is near. */
export function afterBlock(g: Game, m: Monster, dmg: number): void {
  const p = g.player;
  if (!p.hasEgo("SPWPN_REBUKE") || dmg <= 0) return;
  const t = around(g, 1.9).find((o) => o !== m);
  if (!t) return;
  const d = acReduce(dmg, t.armourClass());
  g.msg(`You turn the blow against ${t.name(true)}${d > 0 ? "!" : ", but it does no damage."}${g.harmNote(t, d, p)}`, "lightgreen");
  g.damageMonster(t, d, p, "melee");
}

/** Extra damage of your blow, before it lands. */
export function meleeBonus(g: Game, t: Monster, w: Item | undefined): number {
  const p = g.player;
  let extra = 0;
  if (p.hasEgo("SPARM_INFUSION") && p.mp > 0) { p.mp--; extra += 1 + random2(6); }
  if (w?.cls === "staff") {
    const st = DATA.items.staves[w.sub], sk = skillKey(st?.skill ?? ""), school = sk ? p.skill(sk) : 0;
    if (st && random2(3000) < evo(p) * 200 + school * 100) {
      const raw = 1 + random2(1 + Math.floor((school + evo(p) / 2) * 1.25 * st.damMult / 63));
      const d = acReduce(resistAdjust(t, st.flavour, raw).dmg, st.ac === "half" ? Math.floor(t.armourClass() / 2) : t.armourClass());
      if (d > 0) {
        g.msg(`Your staff's power surges through ${t.name(true)}!`, "lightcyan");
        g.effectBurst(t.px, t.py, 0xffffff, 0.5, st.flavour);
        extra += d;
      }
    }
    if (p.hasEgo("SPARM_ATTUNEMENT") && p.mp < p.maxMp) p.mp = Math.min(p.maxMp, p.mp + 1 + random2(2));
  }
  return extra;
}

/** Your blow has landed. */
export function afterMeleeHit(g: Game, t: Monster, w: Item | undefined, stab: boolean): void {
  const p = g.player;
  if (stab && w?.brand === "SPWPN_DEVIOUS") {
    p.marks.set("devious", Math.min(3, (hasStatus(p, "devious") ? p.marks.get("devious") ?? 0 : 0) + 1));
    addStatus(p, "devious", 6);
  }
  if (hasStatus(p, "rampaging") && t.alive()) {
    p.status.delete("rampaging");
    addStatus(t, "dazed", 1);
    g.msg(`Your charge staggers ${t.name(true)}.`, "lightgreen");
  }
  if (w?.brand === "SPWPN_VALOUR" && p.hp >= p.maxHp * 0.8) {
    const d = Math.hypot(t.px - p.px, t.py - p.py) || 1;
    fireGeneric(g, p, {
      dirX: (t.px - p.px) / d, dirY: (t.py - p.py) / d, name: "beam of valour", colour: 0xffe9a0, flavour: "BEAM_MMISSILE", beam: true,
      dice: { n: 2, s: 3 + Math.floor(p.xl / 3) }, range: 4.5, speed: 20, size: 0.16,
    });
  }
}

// ----------------------------------------------------------------------------------------------------------------- ranged

const INCAPACITATED = ["paralysed", "petrified", "confused", "netted"];
/** Factor for what you shoot or throw at it. Ask before it wakes up. */
export function snipeFactor(p: Player, t: Monster): number {
  return p.hasEgo("SPARM_SNIPING") && (t.state === "asleep" || INCAPACITATED.some((s) => hasStatus(t, s))) ? 1.5 : 1;
}

/** Something you blocked goes back to where it came from. Returns false if it doesn't. */
export function reflectProjectile(g: Game, pr: Projectile): boolean {
  const p = g.player, o = pr.owner;
  if (!(p.hasEgo("SPARM_REFLECTION") || p.hasJewel("AMU_REFLECTION")) || o.isPlayer) return false;
  const d = Math.hypot(o.px - pr.x, o.py - pr.y) || 1;
  pr.dx = (o.px - pr.x) / d;
  pr.dy = (o.py - pr.y) / d;
  pr.owner = p;
  pr.team = "player";
  pr.homing = undefined;
  pr.seek = false;
  pr.range = Math.max(pr.range, d + 1.5);
  pr.hits = new Set([p.uid]);
  g.msg(`The ${pr.name} is reflected!`, "lightcyan");
  return true;
}

// ----------------------------------------------------------------------------------------------------------------- spells

const ENHANCERS: Record<string, string[]> = {
  fire_magic: ["SPARM_FIRE", "SPARM_PYROMANIA"], ice_magic: ["SPARM_ICE"], air_magic: ["SPARM_AIR"], earth_magic: ["SPARM_EARTH"], necromancy: ["SPARM_DEATH"],
};

const has = (schools: string[], k: string) => schools.some((s) => schoolSkill(s) === k);

export function gearSpellPower(p: Player, schools: string[]): number {
  let m = 1;
  for (const [k, egos] of Object.entries(ENHANCERS)) if (has(schools, k)) for (const e of egos) if (p.hasEgo(e)) m *= 1.5;
  if (has(schools, "alchemy") && p.hasJewel("AMU_CHEMISTRY")) m *= 1.5;
  if (p.hasEgo("SPARM_ARCHMAGI")) m *= 1.5;
  if (has(schools, "summoning") && p.hasEgo("SPARM_COMMAND")) m *= 1 + p.skill("armour") * 0.03;
  const staff = p.equip.weapon, sk = staff?.cls === "staff" ? skillKey(DATA.items.staves[staff.sub]?.skill ?? "") : undefined;
  if (sk && has(schools, sk)) m *= p.hasEgo("SPARM_ATTUNEMENT") ? 2.25 : 1.5;
  return m;
}

/** Change to the chance that a spell fails, in percentage points. */
export function gearSpellFail(p: Player, schools: string[]): number {
  let f = 0;
  if (p.hasEgo("SPARM_ENERGY")) f += 10;
  if (p.hasEgo("SPARM_DEATH") && has(schools, "necromancy")) f -= 10;
  if (p.hasEgo("SPARM_RESONANCE") && has(schools, "forgecraft")) f -= 10;
  if (p.hasEgo("SPARM_COMMAND") && has(schools, "summoning")) f -= p.skill("armour");
  return f;
}

/** Health that a spell costs on top of its magic. */
export function spellHealthCost(p: Player, schools: string[], cost: number): number {
  return p.hasEgo("SPARM_DEATH") && !has(schools, "necromancy") ? cost : 0;
}

/** Whether an orb of energy gives the magic back. */
export function refunds(p: Player, miscast: boolean): boolean {
  return p.hasEgo("SPARM_ENERGY") && (miscast || percent(15 + evo(p) * 1.5));
}

/** You spent magic on a spell or ability: an orb of stardust answers the first time in each battle. */
export function onSpendMagic(g: Game, mp: number): void {
  const p = g.player;
  if (mp <= 0 || !p.hasEgo("SPARM_STARDUST") || p.marks.get("stardust")) return;
  const foes = g.visibleHostiles();
  if (!foes.length) return;
  p.marks.set("stardust", 1);
  g.msg("Shooting stars burst from your orb!", "lightcyan");
  const n = 3 + Math.floor(evo(p) / 5);
  for (let i = 0; i < n; i++) {
    const t = foes[i % foes.length], a = Math.atan2(t.py - p.py, t.px - p.px) + (i - (n - 1) / 2) * 0.22;
    const s = fireGeneric(g, p, {
      dirX: Math.cos(a), dirY: Math.sin(a), name: "shooting star", colour: 0xc8e0ff, flavour: "BEAM_MMISSILE", dice: { n: 2, s: 3 + Math.floor(evo(p) / 4 + mp / 2) }, range: 10, speed: 13, size: 0.12,
    });
    s.homing = t;
    s.seek = true;
    s.turnRate = 5;
  }
}

// ------------------------------------------------------------------------------------------------------------ hurt and kill

/** Factor for the damage you do to a monster. */
export function dealtFactor(p: Player): number {
  return p.hasEgo("SPARM_HARM") ? 1.3 : 1;
}
/** Factor for the damage you take. */
export function takenFactor(p: Player): number {
  return p.hasEgo("SPARM_HARM") ? 1.2 : 1;
}

/** You hurt a monster, and it lives. */
export function afterHurting(g: Game, m: Monster): void {
  const p = g.player;
  if (!p.hasEgo("SPARM_GLASS") || hasStatus(m, "vitrified") || !percent(15 + evo(p) * 2)) return;
  addStatus(m, "vitrified", 3 + evo(p) / 5);
  if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} turns as brittle as glass!`, "lightcyan");
}

/** It attacks whoever is nearest, friend or foe, until it calms down (magic.ts). */
export function frenzy(g: Game, m: Monster, secs: number): void {
  if (!hasStatus(m, "discord")) m.marks.set("team_hostile", m.team === "hostile" ? 1 : 0);
  m.team = "neutral";
  m.state = "hunt";
  for (const s of ["discord", "hasted", "might"]) addStatus(m, s, secs);
  if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} flies into a frenzy!`, "lightred");
}

/** You killed it. `kind` is that of Game.damageMonster. */
export function onGearKill(g: Game, m: Monster, kind: string): void {
  const p = g.player;
  if (m.isFirewood()) return;
  if (p.hasEgo("SPARM_MAYHEM")) for (const o of g.visibleHostiles()) if (o !== m && !o.def.unique && oneChanceIn(3)) frenzy(g, o, 5);
  const attack = /^(melee|aux|missile)/.test(kind);
  if (p.hasEgo("SPARM_PYROMANIA") && !attack && g.time - (p.marks.get("pyro_t") ?? -99) >= TURN_SECONDS && percent(25 + evo(p) * 2)) {
    p.marks.set("pyro_t", g.time);
    g.msg("Your orb erupts in flames!", "orange");
    g.explodeAt(p.px, p.py, p, { n: 3, s: 4 + Math.floor(evo(p) / 2) }, "BEAM_FIRE", 2, "blast of flames", "player");
  }
}

/** A monster struck you in melee. */
export function onStruck(g: Game): void {
  const p = g.player;
  if (!p.alive() || !p.hasEgo("SPARM_MESMERISM") || !p.marks.get("mesmer_ready")) return;
  const foes = around(g, 2.5 + evo(p) / 9);
  if (!foes.length) return;
  p.marks.set("mesmer_ready", 0);
  p.marks.set("mesmer_still", 0);
  for (const m of foes) { addStatus(m, "dazed", 2 + evo(p) / 7); g.effectBurst(m.px, m.py, 0xff90e0, 0.5, "hex"); }
  g.msg("Your orb flashes, dazing everything near you!", "lightmagenta");
}

/** A monster hurt you, by whatever means. */
export function onWounded(g: Game): void {
  const p = g.player;
  if (!p.alive()) return;
  const unlucky = (flag: string) => p.hasFlag(flag) && oneChanceIn(10);
  if (unlucky("silence") && !hasStatus(p, "silenced")) { addStatus(p, "silenced", 4); g.msg("An unnatural silence falls around you.", "lightred"); }
  if (unlucky("slow") && !hasStatus(p, "slowed")) { addStatus(p, "slowed", 4); g.msg("You feel yourself slow down.", "lightred"); }
  if (unlucky("corrode") && p.resist("acid") <= 0) { addStatus(p, "corroded", 8); g.msg("Your equipment corrodes!", "lightred"); }
}

// --------------------------------------------------------------------------------------------------------------- every turn

/** Once per turn. */
export function gearTurn(g: Game): void {
  const p = g.player;
  if (p.marks.get("stardust") && p.mp >= p.maxMp && !g.visibleHostiles().length) {
    p.marks.delete("stardust");
    if (p.hasEgo("SPARM_STARDUST")) g.msg("Your orb of stardust twinkles again.", "lightcyan");
  }
  if (p.hasEgo("SPARM_MESMERISM") && !p.marks.get("mesmer_ready")) {
    const x = p.marks.get("mesmer_x") ?? p.px, y = p.marks.get("mesmer_y") ?? p.py, still = Math.hypot(p.px - x, p.py - y) < 0.05;
    const n = still ? (p.marks.get("mesmer_still") ?? 0) + TURN_SECONDS : 0;
    p.marks.set("mesmer_x", p.px);
    p.marks.set("mesmer_y", p.py);
    p.marks.set("mesmer_still", n);
    if (n >= 8 - evo(p) / 6) { p.marks.set("mesmer_ready", 1); g.msg("Your orb of mesmerism shimmers, ready again.", "lightmagenta"); }
  }
}

/** Charging at an enemy in sight: factor for your speed when you move along (dx, dy). */
export function rampageFactor(g: Game, dx: number, dy: number): number {
  const p = g.player, len = Math.hypot(dx, dy);
  if (!len || !p.hasEgo("SPARM_RAMPAGING")) return 1;
  for (const m of g.visibleHostiles()) {
    const x = m.px - p.px, y = m.py - p.py, d = Math.hypot(x, y);
    if (d < 1.2 || d > 7.6 || (x * dx + y * dy) / (d * len) < 0.92) continue;
    addStatus(p, "rampaging", 0.8);
    return 1.8;
  }
  return 1;
}

// ------------------------------------------------------------------------------------------------------- putting on and off

export const isFragile = (it: Item | undefined): boolean => !!it?.art?.bools.includes("fragile");

/** You are no longer wearing or wielding it. */
export function onTakenOff(g: Game, it: Item): void {
  const p = g.player, flags = it.art?.bools ?? [];
  if (it.brand === "SPWPN_VALOUR") { addStatus(p, "weak", 4); g.msg("You feel your valour leave you.", "lightred"); }
  if (it.brand === "SPARM_MESMERISM") { p.marks.delete("mesmer_ready"); p.marks.delete("mesmer_still"); }
  if (flags.includes("drain")) g.drainPlayer(3 + Math.floor(p.xl / 2));
  if (flags.includes("mutate")) mutate(g, randomMutation(p, "bad"));
  if (flags.includes("fragile")) {
    p.inventory = p.inventory.filter((i) => i !== it);
    if (p.quiver === it.uid) p.quiver = null;
    g.msg(`${cap(itemName(it))} crumbles to dust!`, "lightred");
  }
}

/** Evoke invisibility, from a scarf or an artefact. */
export function evokeInvisibility(g: Game): boolean {
  const p = g.player;
  if (hasStatus(p, "invisible")) { g.msg("You are already invisible.", "darkgrey"); return false; }
  addStatus(p, "invisible", 12 + evo(p) / 2);
  g.msg("You fade into invisibility!", "lightblue");
  g.drainPlayer(3 + random2(3));
  p.exercise("evocations", 2);
  return true;
}

/** Items that make a racket when you fight with them. */
export function battleNoise(g: Game): void {
  const p = g.player;
  if (!p.hasFlag("noises") || !oneChanceIn(8)) return;
  g.msg("Your gear lets out a piercing shriek!", "yellow");
  g.noise(tileX(p), tileY(p), 15);
}

export const acidSplash = (g: Game, t: Actor): number => {
  const d = resistAdjust(t, "acid", rollDice(2, 4)).dmg;
  if (d > 0) g.msg(`Acid splashes ${t.isPlayer ? "you" : t.name(true)}.`, "yellow");
  if (t.resist("acid") <= 0) addStatus(t, "corroded", 8);
  return d;
};
