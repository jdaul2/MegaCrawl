import { DATA, type Calc, type SpellDef, type ZapDef } from "../data";
import { calcDice, oneChanceIn, pick, random2, random2avg, randomRange, rollDice } from "../rng";
import { type Actor, type Team, addStatus, hasStatus, putToSleep, schoolSkill, tileX, tileY } from "./actor";
import type { Game } from "./game";
import { gearSpellFail, gearSpellPower } from "./gear";
import type { Item } from "./items";
import type { Monster } from "./monster";
import type { Player } from "./player";
import { pickMonster } from "../dungeon/population";
import { mutSpellFail, mutSpellPower } from "./mutations";
import { mutArmourSpellPenalty, tormentFactor } from "./mutations";

export interface Projectile {
  id: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  speed: number;
  range: number;
  owner: Actor;
  team: Team;
  name: string;
  colour: number;
  size: number;
  dice?: { n: number; s: number };
  toHit: number;
  flavour: string;
  ench: boolean;
  power: number;
  beam: boolean;
  explode: number;
  ac: "normal" | "half" | "none";
  item?: Item;
  brand?: string;
  hits: Set<number>;
  dead: boolean;
  /** Elapsed time, used for trail rendering */
  age: number;
  launcher?: boolean;
  /** Cells a digging beam has opened and not yet passed. */
  dug?: Set<number>;
  /** Steers towards this actor (Orb of Destruction). */
  homing?: Actor;
  /** Picks a new nearest foe when its quarry dies or none was in sight (foxfire). */
  seek?: boolean;
  /** Turn rate when homing (radians per second). */
  turnRate?: number;
  /** Pushes whatever it hits back this many squares (boulders). */
  knockback?: number;
  /** Extra effect after it damages something (grapnel, mercury, ...). */
  afterHit?: (g: Game, t: Actor, dmg: number) => void;
}

let nextProjId = 1;

export function rollCalc(c: Calc | null | undefined, power: number): { n: number; s: number } | undefined {
  if (!c || (c.k !== "dice" && c.k !== "calc")) return undefined;
  const max = (c.add ?? 0) + Math.floor((power * (c.mn ?? 0)) / Math.max(1, c.md ?? 1));
  if (c.k === "dice") return { n: c.n ?? 1, s: Math.max(1, max) };
  const d = calcDice(c.n ?? 1, max);
  return { n: d.num, s: d.size };
}

export function toHitCalc(c: Calc | null | undefined, power: number): number {
  if (!c || c.k !== "tohit") return 1500;
  if ((c.add ?? 0) >= 1500) return 1500;
  return (c.add ?? 0) + Math.floor((power * (c.mn ?? 0)) / Math.max(1, c.md ?? 1));
}

const COLOUR_HEX: Record<string, number> = {
  red: 0xff4020, lightred: 0xff7060, blue: 0x4060ff, lightblue: 0x80b0ff, white: 0xffffff, cyan: 0x40e0e0,
  lightcyan: 0xa0ffff, magenta: 0xd040d0, lightmagenta: 0xff80ff, green: 0x40c040, lightgreen: 0x80ff80,
  yellow: 0xffff60, brown: 0xb07020, lightgrey: 0xc0c0c0, lightgray: 0xc0c0c0, darkgrey: 0x808080, black: 0x8040a0,
};

export function zapColour(z: ZapDef): number {
  const c = COLOUR_HEX[z.colour.replace(/^etc_/, "")];
  if (c !== undefined) return c;
  const f = z.flavour;
  if (f.includes("FIRE") || f.includes("LAVA")) return 0xff6020;
  if (f.includes("COLD") || f.includes("ICE")) return 0xa0e0ff;
  if (f.includes("ELEC")) return 0xe0f0ff;
  if (f.includes("POISON")) return 0x80ff40;
  if (f.includes("NEG")) return 0x8020a0;
  if (f.includes("ACID")) return 0xd0ff30;
  return 0xff80ff;
}

export interface FireOpts {
  dirX: number;
  dirY: number;
  speed?: number;
  range?: number;
}

/** Launch a zap (bolt / enchantment / explosion) as a moving projectile. */
export function fireZap(g: Game, caster: Actor, zapId: string, power: number, opts: FireOpts): Projectile | undefined {
  const z = DATA.zaps[zapId];
  if (!z) return undefined;
  const dmgCalc = caster.isPlayer ? z.pdam ?? z.mdam : z.mdam ?? z.pdam;
  const hitCalc = caster.isPlayer ? z.phit ?? z.mhit : z.mhit ?? z.phit;
  const flav = z.flavour;
  const phys = flav === "BEAM_MMISSILE" && !/magic dart|mystic|force|orb|crystal spear/i.test(z.name) || flav === "BEAM_FRAG" || flav === "BEAM_MISSILE";
  const p: Projectile = {
    id: nextProjId++,
    x: caster.px, y: caster.py, z: 1.2,
    dx: opts.dirX, dy: opts.dirY,
    speed: opts.speed ?? (z.ench ? 16 : 13),
    range: opts.range ?? 7.5,
    owner: caster, team: caster.team,
    name: z.name || zapId.replace("ZAP_", "").toLowerCase().replace(/_/g, " "),
    colour: zapColour(z),
    size: z.explode ? 0.22 : z.beam ? 0.16 : 0.13,
    dice: rollCalc(dmgCalc, power),
    toHit: toHitCalc(hitCalc, power),
    flavour: flav, ench: z.ench, power,
    beam: z.beam, explode: z.explode ? 1 : 0,
    ac: phys ? "normal" : /magic dart/i.test(z.name) || z.ench ? "none" : "half",
    hits: new Set(), dead: false, age: 0,
  };
  g.projectiles.push(p);
  return p;
}

export function fireGeneric(g: Game, caster: Actor, o: Partial<Projectile> & { dirX: number; dirY: number }): Projectile {
  const p: Projectile = {
    id: nextProjId++, x: caster.px, y: caster.py, z: 1.2, dx: o.dirX, dy: o.dirY,
    speed: o.speed ?? 13, range: o.range ?? 7.5, owner: caster, team: caster.team,
    name: o.name ?? "bolt", colour: o.colour ?? 0xffffff, size: o.size ?? 0.12, dice: o.dice,
    toHit: o.toHit ?? 1500, flavour: o.flavour ?? "BEAM_MMISSILE", ench: o.ench ?? false, power: o.power ?? 10,
    beam: o.beam ?? false, explode: o.explode ?? 0, ac: o.ac ?? "half", item: o.item, brand: o.brand,
    hits: new Set(), dead: false, age: 0, launcher: o.launcher, dug: o.dug,
  };
  g.projectiles.push(p);
  return p;
}

// ---------------------------------------------------------------------------
// Player spellcasting numbers
// ---------------------------------------------------------------------------

function schoolSkills(p: Player, sp: SpellDef): number {
  const sks = sp.schools.map((s) => schoolSkill(s)).filter((x) => !!x);
  if (!sks.length) return 0;
  return sks.reduce((a, s) => a + p.skill(s!), 0) / sks.length;
}

export function spellPower(p: Player, id: string): number {
  const sp = DATA.spells[id];
  if (!sp) return 0;
  let power = (p.skill("spellcasting") * 0.5 + schoolSkills(p, sp) * 2) * (p.int() / 10) * 1.6;
  power *= gearSpellPower(p, sp.schools);
  if (hasStatus(p, "brilliance")) power *= 1.3;
  if (hasStatus(p, "enkindled")) power *= 1.5;
  power *= mutSpellPower(p, sp.schools);
  if (power > 50) power = 50 + (power - 50) / 2;
  return Math.max(1, Math.min(sp.powerCap || 200, Math.floor(power)));
}

const DIFFICULTY = [0, 3, 15, 35, 70, 100, 150, 200, 260, 340];

export function spellFailure(p: Player, id: string): number {
  const sp = DATA.spells[id];
  if (!sp) return 100;
  const raw = (p.skill("spellcasting") * 50 + schoolSkills(p, sp) * 200);
  let chance = 60 - (raw * 6) / 100 - p.int() * 2 + DIFFICULTY[Math.min(9, sp.level)];
  const enc = p.bodyEncumbrance();
  chance += mutArmourSpellPenalty(p, Math.max(0, enc * enc / 2 - p.skill("armour")));
  const off = p.equip.offhand;
  if (off && off.sub !== "ARM_ORB") chance += off.sub === "ARM_TOWER_SHIELD" ? 15 : off.sub === "ARM_KITE_SHIELD" ? 5 : 1;
  if (p.hasJewel("RING_WIZARDRY")) chance -= 10;
  let fail = Math.round(chance + 30 + mutSpellFail(p) + gearSpellFail(p, sp.schools));
  if (hasStatus(p, "berserk")) fail = 100;
  else if (hasStatus(p, "enkindled")) fail = 0;
  return Math.max(0, Math.min(100, fail));
}

// ---------------------------------------------------------------------------
// Spell effects (shared by player and monsters)
// ---------------------------------------------------------------------------

export interface CastCtx {
  g: Game;
  caster: Actor;
  spell: SpellDef;
  power: number;
  target?: Actor;
  dirX: number;
  dirY: number;
}

export type Handler = (c: CastCtx) => boolean;

const SUMMONS: Record<string, string[]> = {
  SPELL_CALL_IMP: ["crimson imp", "white imp", "iron imp", "shadow imp"],
  SPELL_SUMMON_SMALL_MAMMAL: ["rat", "quokka", "bat", "jackal"],
  SPELL_CALL_CANINE_FAMILIAR: ["inugami", "jackal", "hound"],
  SPELL_SUMMON_ICE_BEAST: ["ice beast"],
  SPELL_SURPRISING_CROCODILE: ["crocodile"],
  SPELL_SUMMON_SEISMOSAURUS_EGG: ["seismosaurus egg", "boulder beetle"],
  SPELL_SUMMON_MINOR_DEMON: ["crimson imp", "white imp", "iron imp", "shadow imp", "ufetubus", "quasit"],
  SPELL_SUMMON_DEMON: ["red devil", "rust devil", "ice devil", "orange demon", "hellwing", "smoke demon"],
  SPELL_SUMMON_GREATER_DEMON: ["sun demon", "reaper", "soul eater", "green death", "blizzard demon", "balrug"],
  SPELL_SUMMON_UNDEAD: ["wight", "phantom", "ghoul", "wraith", "mummy"],
  SPELL_SUMMON_DRAGON: ["fire dragon", "ice dragon", "storm dragon"],
  SPELL_ANIMATE_DEAD: ["skeleton", "zombie", "wight"],
  SPELL_SUMMON_EYEBALLS: ["floating eye", "golden eye", "eye of devastation", "shining eye"],
  SPELL_SUMMON_SPIDERS: ["jumping spider", "wolf spider", "redback"],
  SPELL_SUMMON_VERMIN: ["hell rat", "demonic crawler"],
  SPELL_SUMMON_HORRIBLE_THINGS: ["abomination", "tentacled monstrosity"],
  SPELL_SUMMON_FOREST: ["dryad", "wandering mushroom"],
  SPELL_CLOCKWORK_BEE: ["clockwork bee"],
  SPELL_FORGE_BLAZEHEART_GOLEM: ["blazeheart golem"],
  SPELL_FORGE_LIGHTNING_SPIRE: ["lightning spire"],
  SPELL_SPELLSPARK_SERVITOR: ["spellforged servitor"],
  SPELL_MONSTROUS_MENAGERIE: ["manticore", "lindwurm", "sphinx"],
  SPELL_SUMMON_HYDRA: ["hydra"],
  SPELL_SUMMON_MANA_VIPER: ["mana viper"],
  SPELL_SUMMON_LIGHTNING_SPIRE: ["lightning spire"],
  SPELL_SHADOW_CREATURES: [],
};

export function summonNamesFor(sp: SpellDef): string[] | undefined {
  if (SUMMONS[sp.id]) return SUMMONS[sp.id];
  const m = /^(?:summon|call|conjure|create|forge|spawn)\s+(.+)$/i.exec(sp.name);
  if (!m) return undefined;
  const raw = m[1].toLowerCase().replace(/^(an?|the) /, "");
  const singular = raw.replace(/ies$/, "y").replace(/(es|s)$/, (s) => (raw.endsWith("ches") || raw.endsWith("shes") ? "" : s === "es" ? "e" : ""));
  for (const n of [raw, singular, raw.replace(/s$/, "")]) if (DATA.monsterByName.has(n)) return [n];
  return [];
}

export function doSummon(c: CastCtx, names: string[], count: number, duration: number): boolean {
  const { g, caster } = c;
  let made = 0;
  for (let i = 0; i < count; i++) {
    let def = names.length ? names.map((n) => DATA.monsterByName.get(n)).filter((d) => !!d) : [];
    if (!def.length) {
      const d = pickMonster(g.level.branch, Math.max(1, Math.min(27, Math.floor(c.power / 8) + 1)), false);
      if (d) def = [d];
    }
    if (!def.length) continue;
    const m = g.summonNear(caster, pick(def)!, duration);
    if (m) made++;
  }
  if (made) g.msg(caster.isPlayer ? `You summon ${made > 1 ? "some help" : "help"}.` : `${cap(caster.name(true))} summons help!`, caster.isPlayer ? "lightgreen" : "lightred");
  return made > 0;
}

export function directDamage(c: CastCtx, dice: { n: number; s: number }, flavour: string, verb: string): boolean {
  const t = c.target;
  if (!t || !t.alive()) {
    if (c.caster.isPlayer) c.g.msg("You need a visible target for that spell.", "darkgrey");
    return false;
  }
  c.g.effectBurst(t.px, t.py, flavourColour(flavour), 0.6, `strike:${flavour}:${c.spell.id}`, c.caster);
  c.g.applyDamageFrom(c.caster, t, rollDice(dice.n, dice.s), flavour, verb);
  return true;
}

export function flavourColour(f: string): number {
  if (/FIRE|LAVA|FLAME/.test(f)) return 0xff6020;
  if (/COLD|ICE|FREEZ/.test(f)) return 0xa0e0ff;
  if (/ELEC|THUNDER/.test(f)) return 0xf0f0ff;
  if (/POISON|MEPHITIC/.test(f)) return 0x80ff40;
  if (/NEG|PAIN|DRAIN/.test(f)) return 0x9030c0;
  if (/ACID/.test(f)) return 0xd0ff30;
  if (/HOLY/.test(f)) return 0xffffc0;
  return 0xff80ff;
}

function schoolFlavour(sp: SpellDef): string {
  const s = sp.schools;
  if (s.includes("fire")) return "BEAM_FIRE";
  if (s.includes("ice")) return "BEAM_COLD";
  if (s.includes("air")) return "BEAM_ELECTRICITY";
  if (s.includes("alchemy")) return "BEAM_POISON";
  if (s.includes("necromancy")) return "BEAM_NEG";
  if (s.includes("earth")) return "BEAM_FRAG";
  return "BEAM_MMISSILE";
}

export function hexStatus(c: CastCtx, status: string, secs: number, msgSelf: string, msgMon: string): boolean {
  const t = c.target;
  if (!t || !t.alive()) return false;
  if (c.g.willpowerResists(t, c.power)) {
    c.g.msg(`${cap(t.name(true))} ${t.isPlayer ? "resist" : "resists"}.`, "darkgrey");
    return true;
  }
  addStatus(t, status, secs);
  c.g.effectBurst(t.px, t.py, 0xc060ff, 0.5, "hex");
  c.g.msg(t.isPlayer ? msgSelf : `${cap(t.name(true))} ${msgMon}`, t.isPlayer ? "lightred" : "lightgreen");
  return true;
}

export function selfBuff(c: CastCtx, status: string, secs: number, msgSelf: string, msgMon: string): boolean {
  addStatus(c.caster, status, secs);
  c.g.vfx(`buff:${status}`, c.caster.px, c.caster.py);
  c.g.msg(c.caster.isPlayer ? msgSelf : `${cap(c.caster.name(true))} ${msgMon}`, c.caster.isPlayer ? "lightgreen" : "yellow");
  return true;
}

export function healActor(c: CastCtx, who: Actor, amount: number): boolean {
  if (who.hp >= who.maxHp) return false;
  who.hp = Math.min(who.maxHp, who.hp + amount);
  c.g.effectBurst(who.px, who.py, 0x60ff60, 0.5, "heal");
  c.g.msg(who.isPlayer ? "You feel better." : `${cap(who.name(true))} is healed.`, "green");
  return true;
}

function nearestFoes(c: CastCtx, radius: number): Actor[] {
  return c.g.visibleFoes(c.caster, radius);
}

export const BASE_HANDLERS: Record<string, Handler> = {
  SPELL_BLINK: (c) => (c.g.blinkActor(c.caster, 5), true),
  SPELL_BLINK_RANGE: (c) => (c.g.blinkActor(c.caster, 6), true),
  SPELL_BLINK_AWAY: (c) => (c.g.blinkActor(c.caster, 6, c.target), true),
  SPELL_BLINK_CLOSE: (c) => (c.target ? c.g.blinkToward(c.caster, c.target) : false),
  SPELL_INVISIBILITY: (c) => selfBuff(c, "invisible", 15, "You fade into invisibility!", "flickers and vanishes!"),
  SPELL_HASTE: (c) => selfBuff(c, "hasted", 12, "You feel yourself speed up.", "seems to speed up."),
  SPELL_SWIFTNESS: (c) => selfBuff(c, "swift", 10 + c.power / 5, "You feel quick.", "seems quicker."),
  SPELL_MIGHT: (c) => selfBuff(c, "might", 12, "You feel very mighty all of a sudden.", "seems to grow stronger."),
  SPELL_BERSERKER_RAGE: (c) => selfBuff(c, "berserk", 10, "You go berserk!", "goes berserk!"),
  SPELL_FLEETFOOT: (c) => selfBuff(c, "hasted", 8, "You feel fleet of foot.", "seems fleet of foot."),
  SPELL_DEFLECT_MISSILES: (c) => selfBuff(c, "deflect", 20, "You feel protected from missiles.", "is surrounded by a deflecting field."),
  SPELL_OZOCUBUS_ARMOUR: (c) => selfBuff(c, "ozocubu", 20 + c.power / 3, "A film of ice covers your body!", "is covered in ice."),
  // Crawl's Ensnare shoots a sticky web: it holds the target in place but does no damage.
  SPELL_ENSNARE: (c) => {
    fireGeneric(c.g, c.caster, { dirX: c.dirX, dirY: c.dirY, name: "web", colour: 0xe0e0e0, ench: true, flavour: "BEAM_ENSNARE", power: c.power, range: 5.5, speed: 12 });
    return true;
  },
  SPELL_BATTLECRY: (c) => {
    for (const a of c.g.alliesOf(c.caster, 7)) { addStatus(a, "might", 10); c.g.vfx("buff:might", a.px, a.py); }
    c.g.msg(`${cap(c.caster.name(true))} lets out a battlecry!`, "yellow");
    return true;
  },
  SPELL_WARNING_CRY: (c) => (c.g.noise(tileX(c.caster), tileY(c.caster), 12), c.g.msg(`${cap(c.caster.name(true))} lets out a warning cry!`, "yellow"), true),
  SPELL_MINOR_HEALING: (c) => healActor(c, c.caster, 5 + random2(c.power / 3 + 5)),
  SPELL_MAJOR_HEALING: (c) => healActor(c, c.caster, 15 + random2(c.power / 2 + 10)),
  SPELL_HEAL_OTHER: (c) => {
    const a = c.g.alliesOf(c.caster, 7).find((x) => x !== c.caster && x.hp < x.maxHp);
    return a ? healActor(c, a, 10 + random2(c.power / 3 + 5)) : false;
  },
  SPELL_HASTE_OTHER: (c) => {
    const a = c.g.alliesOf(c.caster, 7).find((x) => x !== c.caster && !hasStatus(x, "hasted"));
    if (!a) return false;
    addStatus(a, "hasted", 10);
    c.g.msg(`${cap(a.name(true))} seems to speed up.`, "yellow");
    return true;
  },
  SPELL_MIGHT_OTHER: (c) => {
    const a = c.g.alliesOf(c.caster, 7).find((x) => x !== c.caster && !hasStatus(x, "might"));
    if (!a) return false;
    addStatus(a, "might", 10);
    c.g.msg(`${cap(a.name(true))} seems to grow stronger.`, "yellow");
    return true;
  },
  SPELL_SMITING: (c) => directDamage(c, { n: 1, s: 7 + random2avg(11, 2) }, "BEAM_MMISSILE", "smites"),
  SPELL_AIRSTRIKE: (c) => directDamage(c, { n: 2, s: 6 + Math.floor(c.power / 7) }, "BEAM_ELECTRICITY", "strikes"),
  SPELL_LRD: (c) => directDamage(c, { n: 3, s: 5 + Math.floor(c.power / 8) }, "BEAM_FRAG", "blasts"),
  SPELL_SLEETSTRIKE: (c) => directDamage(c, { n: 3, s: 6 + Math.floor(c.power / 10) }, "BEAM_COLD", "batters"),
  SPELL_BRAIN_BITE: (c) => directDamage(c, { n: 2, s: 4 + Math.floor(c.power / 15) }, "BEAM_MMISSILE", "bites into the mind of"),
  SPELL_RESONANCE_STRIKE: (c) => directDamage(c, { n: 2, s: 6 + Math.floor(c.power / 10) }, "BEAM_MMISSILE", "strikes"),
  SPELL_ERUPTION: (c) => directDamage(c, { n: 3, s: 6 + Math.floor(c.power / 10) }, "BEAM_FIRE", "erupts under"),
  SPELL_FREEZE: (c) => {
    const t = c.target;
    if (!t || c.g.actorDistance(c.caster, t) > 1.9) {
      if (c.caster.isPlayer) c.g.msg("You need to be adjacent to a target to freeze it.", "darkgrey");
      return false;
    }
    return directDamage(c, { n: 1, s: 3 + Math.floor(c.power / 4) }, "BEAM_COLD", "freezes");
  },
  SPELL_SCORCH: (c) => {
    const foes = nearestFoes(c, 3);
    if (!foes.length) { if (c.caster.isPlayer) c.g.msg("There's nothing close enough to scorch.", "darkgrey"); return false; }
    return directDamage({ ...c, target: pick(foes) }, { n: 2, s: 4 + Math.floor(c.power / 10) }, "BEAM_FIRE", "scorches");
  },
  SPELL_DISCHARGE: (c) => {
    const foes = nearestFoes(c, 2.5);
    if (!foes.length) { c.g.msg("The air crackles harmlessly.", "darkgrey"); return true; }
    for (const f of foes.slice(0, 1 + random2(3))) directDamage({ ...c, target: f }, { n: 3, s: 4 + Math.floor(c.power / 15) }, "BEAM_ELECTRICITY", "zaps");
    return true;
  },
  SPELL_FOXFIRE: (c) => {
    for (const off of [-0.25, 0.25]) {
      const a = Math.atan2(c.dirY, c.dirX) + off;
      fireGeneric(c.g, c.caster, { dirX: Math.cos(a), dirY: Math.sin(a), name: "foxfire", colour: 0xff8030, dice: { n: 1, s: 4 + Math.floor(c.power / 10) }, flavour: "BEAM_FIRE", speed: 9, ac: "none" });
    }
    return true;
  },
  SPELL_SYMBOL_OF_TORMENT: (c) => {
    for (const f of nearestFoes(c, 7.5)) {
      const tf = f.isPlayer ? tormentFactor(f as unknown as Player) : 1;
      if (f.resist("neg") >= 3 || !tf) continue;
      const loss = Math.floor(f.hp / 2 * tf);
      c.g.applyDamageFrom(c.caster, f, loss, "BEAM_TORMENT", "torments");
    }
    c.g.flash(0x400040);
    c.g.vfx("torment", c.caster.px, c.caster.py, 0x600080);
    return true;
  },
  SPELL_CAUSE_FEAR: (c) => {
    for (const f of nearestFoes(c, 7.5)) hexStatus({ ...c, target: f }, f.isPlayer ? "slowed" : "afraid", 6, "You are terrified!", "looks frightened!");
    return true;
  },
  SPELL_MESMERISE: (c) => hexStatus(c, "slowed", 3, "You are mesmerised!", "is mesmerised."),
  SPELL_MASS_CONFUSION: (c) => {
    for (const f of nearestFoes(c, 7.5)) hexStatus({ ...c, target: f }, "confused", 5, "You feel confused.", "looks confused.");
    return true;
  },
  SPELL_CONFUSE: (c) => hexStatus(c, "confused", 6, "You feel confused.", "looks confused."),
  SPELL_CONFUSING_TOUCH: (c) => hexStatus(c, "confused", 6, "You feel confused.", "looks confused."),
  SPELL_HIBERNATION: (c) => { const ok = hexStatus(c, "paralysed", 5, "You fall asleep.", "falls asleep."); if (c.target?.isPlayer && c.target.status.has("paralysed")) putToSleep(c.target, c.target.status.get("paralysed")!); return ok; },
  SPELL_PETRIFY: (c) => hexStatus(c, "slowed", 6, "You are slowing down!", "is slowing down."),
  SPELL_DAZZLING_FLASH: (c) => {
    for (const f of nearestFoes(c, 3)) hexStatus({ ...c, target: f }, "confused", 4, "You are dazzled.", "is dazzled.");
    return true;
  },
  SPELL_ANTIMAGIC_GAZE: (c) => {
    if (c.target?.isPlayer) {
      const p = c.target as Player;
      p.mp = Math.max(0, p.mp - 2 - random2(4));
      c.g.msg("You feel your magic drain away.", "magenta");
    }
    return true;
  },
  SPELL_WEAKENING_GAZE: (c) => hexStatus(c, "weak", 8, "You feel weaker.", "looks weaker."),
  SPELL_WIND_BLAST: (c) => {
    c.g.vfx("wind", c.caster.px, c.caster.py, 0xc0f0ff);
    for (const f of nearestFoes(c, 5)) c.g.knockback(f, c.caster, 2);
    c.g.msg(`${cap(c.caster.name(true))} ${c.caster.isPlayer ? "unleash" : "unleashes"} a blast of wind!`, "lightcyan");
    return true;
  },
  SPELL_CANTRIP: (c) => (c.g.msg(`${cap(c.caster.name(true))} casts a cantrip, but nothing happens.`, "darkgrey"), true),
  SPELL_APPORTATION: (c) => c.g.apport(c.caster, c.dirX, c.dirY),
  SPELL_SUBLIMATION_OF_BLOOD: (c) => {
    const p = c.caster as Player;
    if (!p.isPlayer || p.hp <= 5) return false;
    p.hp -= 4;
    p.mp = Math.min(p.maxMp, p.mp + 3 + random2(3));
    c.g.msg("You draw magical energy from your own body!", "red");
    return true;
  },
  SPELL_POISONOUS_VAPOURS: (c) => directDamage(c, { n: 1, s: 4 + Math.floor(c.power / 8) }, "BEAM_POISON", "poisons"),
  SPELL_MEPHITIC_CLOUD: (c) => {
    if (!c.target) return false;
    for (const f of c.g.visibleFoes(c.caster, 7.5).filter((x) => Math.hypot(x.px - c.target!.px, x.py - c.target!.py) < 1.6)) {
      hexStatus({ ...c, target: f }, "confused", 4, "You choke on the stench!", "chokes on the stench!");
      c.g.poison(f, 2, c.caster);
    }
    c.g.effectBurst(c.target.px, c.target.py, 0x80ff40, 1.2, "cloud:poison");
    return true;
  },
  SPELL_FULMINANT_PRISM: (c) => {
    fireGeneric(c.g, c.caster, { dirX: c.dirX, dirY: c.dirY, name: "fulminant prism", colour: 0xff60ff, dice: { n: 3, s: 4 + Math.floor(c.power / 6) }, explode: 1, speed: 7, flavour: "BEAM_MMISSILE", ac: "half" });
    return true;
  },
};

/** Generic effect for spells without a hand-written handler. */
function genericSpell(c: CastCtx): boolean {
  const sp = c.spell;
  const summon = summonNamesFor(sp);
  if (summon !== undefined || sp.flags.includes("mons_abjure")) {
    return doSummon(c, summon ?? [], sp.level >= 6 ? 1 : randomRange(1, 2), 20 + c.power / 4);
  }
  if (sp.flags.includes("selfench") || sp.flags.includes("helpful")) {
    if (sp.flags.includes("recovery")) return healActor(c, c.caster, 8 + random2(c.power / 2 + 4));
    if (sp.flags.includes("escape")) return (c.g.blinkActor(c.caster, 5), true);
    return selfBuff(c, "empowered", 15, `You cast ${sp.name}.`, `casts ${sp.name}.`);
  }
  if (sp.flags.includes("WL_check")) {
    return hexStatus(c, pick(["slowed", "confused", "weak"]), 5, `You are affected by ${sp.name}!`, `is affected by ${sp.name}.`);
  }
  if (sp.flags.includes("dir_or_target") || sp.flags.includes("target") || sp.flags.includes("destructive")) {
    const flav = schoolFlavour(sp);
    if (sp.flags.includes("target") && c.target) {
      return directDamage(c, { n: 2, s: 3 + sp.level * 2 + Math.floor(c.power / 10) }, flav, "blasts");
    }
    fireGeneric(c.g, c.caster, {
      dirX: c.dirX, dirY: c.dirY, name: sp.name.toLowerCase(), colour: flavourColour(flav),
      dice: { n: 2 + Math.floor(sp.level / 3), s: 3 + sp.level * 2 + Math.floor(c.power / 12) },
      flavour: flav, toHit: 20 + c.power / 2, explode: sp.level >= 5 && oneChanceIn(2) ? 1 : 0, ac: "half",
    });
    return true;
  }
  if (c.caster.isPlayer) c.g.msg(`${sp.name} has no effect in this realm (not yet implemented).`, "darkgrey");
  return false;
}

/**
 * Perform a spell's effect. Returns false if nothing happened (so monsters can
 * choose something else and the player keeps their MP).
 */
export function castEffect(c: CastCtx): boolean {
  const sp = c.spell;
  const h = BASE_HANDLERS[sp.id];
  if (h) return h(c);
  if (sp.zap && DATA.zaps[sp.zap]) {
    const z = DATA.zaps[sp.zap];
    if (z.ench && sp.flags.includes("helpful")) {
      const a = c.g.alliesOf(c.caster, 7).find((x) => x !== c.caster) ?? c.caster;
      return c.g.applyEnchantment(c.caster, a, z.flavour, c.power);
    }
    if (!c.target && sp.flags.includes("not_self") && !c.caster.isPlayer) return false;
    fireZap(c.g, c.caster, sp.zap, c.power, { dirX: c.dirX, dirY: c.dirY, range: sp.maxRange + 0.5 });
    return true;
  }
  return genericSpell(c);
}

export function monsterSpellPower(m: Monster): number {
  return Math.min(200, m.def.hd * 12);
}

export function isOffensiveForMonster(sp: SpellDef): boolean {
  if (sp.flags.includes("helpful") || sp.flags.includes("selfench")) return false;
  return true;
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
