import { count } from "./tally";
import { bodyACMult, formAC, formDex, formEV, formHP, formResist, formSize, formStr } from "./forms";
import { FLAG_EGOS, FLAG_PROPS } from "./effects";
import { deviousBonus, parrySH } from "./gear";
import { DATA, type JobDef, type SpeciesDef } from "../data";
import { pick, random2 } from "../rng";
import { type Actor, type Skill, SKILLS, type Team, hasStatus, skillKey } from "./actor";
import { ID, type Item, armourSlot, makeMissile, newItem } from "./items";
import { mutAC, mutBodyArmourFactor, mutEV, mutEncumbrance, mutEquipBlock, mutFlatHP, mutHPPercent, mutLevel, mutMPPercent, mutOnLevelUp, mutResist, mutSH, mutSeeInvisible, mutSkillLevel, mutSpellLevels, mutStatGain, mutStats, mutStealth, mutWill } from "./mutations";
import { grantInnateMutations } from "./innate";
import { curseSkills } from "./curses";

export type EquipSlot = "weapon" | "offhand" | "body" | "cloak" | "helmet" | "gloves" | "boots" | "amulet" | "ring1" | "ring2" | "talisman";
export const EQUIP_SLOTS: EquipSlot[] = ["weapon", "offhand", "body", "cloak", "helmet", "gloves", "boots", "amulet", "ring1", "ring2", "talisman"];

const SIZE_ORDER = ["SIZE_TINY", "SIZE_LITTLE", "SIZE_SMALL", "SIZE_MEDIUM", "SIZE_LARGE", "SIZE_BIG", "SIZE_GIANT"];

/** crawl skill_exp_needed() levels 0..27 */
const SKILL_EXP = [0, 50, 150, 300, 500, 750, 1050, 1400, 1800, 2250, 2800, 3450, 4200, 5050, 6000, 7050,
  8200, 9450, 10800, 12300, 13950, 15750, 17700, 19800, 22050, 24450, 27000, 29750];

export interface SkillState {
  points: number;
  level: number;
  /** 0 = off, 1 = on (auto), 2 = focus */
  train: 0 | 1 | 2;
  exercise: number;
}

/** Crawl exp_needed(): total XP to reach level lev (1-based). */
export function expNeeded(lev: number, xpApt: number): number {
  let level: number;
  if (lev <= 1) return 0;
  if (lev === 2) level = 10;
  else if (lev === 3) level = 30;
  else if (lev === 4) level = 70;
  else if (lev < 13) {
    const l = lev - 4;
    level = 10 + 10 * l + (60 << l);
  } else {
    const l = lev - 12;
    level = 16675 + 5985 * l + 4235 * l * l;
  }
  return Math.floor((level - 1) * aptFactor(xpApt - 1)) + 1;
}

/** apt_to_factor: each aptitude point is ~19% cheaper/more expensive. */
export function aptFactor(apt: number): number {
  return Math.pow(2, -apt / 4);
}

export type ActionSlot =
  | { k: "spell"; id: string }
  /** Gear is the one thing itself (`uid`); what is used up is any of its kind. */
  | { k: "item"; cls: Item["cls"]; sub: string; uid?: number }
  | { k: "ability"; id: string };
export const ACTION_SLOTS = 10;

/** Backgrounds that start worshipping a god (Crawl's zealots). */
const JOB_GODS: Record<string, string> = { JOB_BERSERKER: "Trog", JOB_CHAOS_KNIGHT: "Xom", JOB_CINDER_ACOLYTE: "Ignis" };

export interface Faith {
  /** 0-200 (Gozag and Xom don't use it; Ignis starts high and only goes down). */
  piety: number;
  /** Fractional piety carried between gains. */
  frac: number;
  /** Penance owed to gods you've abandoned. */
  penance: Record<string, number>;
  /** Piety still to gain before the next gift. */
  giftTimer: number;
  gifts: number;
  /** One-time blessings already taken, and other permanent flags. */
  once: string[];
  /** Newly explored squares not yet turned into piety. */
  explore: number;
  /** Seconds until the next divine retribution, and until Xom next acts. */
  wrathT: number;
  xomT: number;
  /** Hepliaklqana's ancestor (monster uid) and its chosen form. */
  ancestor: number;
  ancestorKind: string;
  /** Ru's sacrifices made, progress towards the next offer, and the current offer. */
  sacrifices: string[];
  sacProgress: number;
  ruOffers: string[];
  /** Ashenzari: progress towards the next curse, and the curses on offer (an item can be bound). */
  curseProgress: number;
  curseOffer: string[] | null;
  /** Beogh: progress towards the next apostle challenge, the challenger who yielded, and your apostles. */
  challengeProgress: number;
  recruit: number;
  apostles: Apostle[];
  /** The challenger who may be recruited. */
  pendingApostle: Apostle | null;
  /** Okawaru's duel and Makhleb's Crucible. */
  duel: { target: number; hp: number; mp: number; until: number } | null;
  crucibleDebt: number;
  /** Skills boosted by Ashenzari (old saves). */
  ashSkills: string[];
  /** Nemelex's decks: cards left in each. */
  decks: Record<string, number>;
}

/** Crawl's piety_rank(): 0 (no standing) to 7 (once-only blessings); stars shown are rank - 1. */
export function pietyRank(piety: number): number {
  const bp = [161, 120, 100, 75, 50, 30, 6];
  for (let i = 0; i < bp.length; i++) if (piety >= bp[i]) return bp.length - i;
  return 0;
}

const COMBAT_SKILLS = new Set(["fighting", "short_blades", "long_blades", "axes", "maces_and_flails", "polearms", "staves", "unarmed_combat", "ranged_weapons", "throwing", "armour", "dodging", "shields"]);

export interface Apostle {
  uid: number;
  name: string;
  kind: "warrior" | "wizard" | "priest";
  hd: number;
  /** Piety still to gain before a fallen apostle returns (0 = alive). */
  revive: number;
}

export function newFaith(): Faith {
  return {
    piety: 0, frac: 0, penance: {}, giftTimer: 0, gifts: 0, once: [], explore: 0, wrathT: 60, xomT: 90,
    ancestor: 0, ancestorKind: "knight", sacrifices: [], sacProgress: 0, ruOffers: [], ashSkills: [], decks: {},
    curseProgress: 0, curseOffer: null, challengeProgress: 0, recruit: 0, apostles: [], pendingApostle: null, duel: null, crucibleDebt: 0,
  };
}

export class Player implements Actor {
  readonly isPlayer = true;
  uid = 1;
  /** See Actor. */
  pvp?: boolean;
  party?: number;
  playerName: string;
  species: SpeciesDef;
  job: JobDef;
  px = 0;
  py = 0;
  yaw = 0;
  pitch = 0;
  hp = 10;
  maxHp = 10;
  mp = 0;
  maxMp = 0;
  baseStr: number;
  baseInt: number;
  baseDex: number;
  xl = 1;
  xp = 0;
  gold = 0;
  team: Team = "player";
  status = new Map<string, number>();
  marks = new Map<string, number>();
  skills: Record<Skill, SkillState>;
  /** What a scroll of acquirement is offering, until you take something. */
  acquireOffer?: Item[];
  inventory: Item[] = [];
  equip: Partial<Record<EquipSlot, Item>> = {};
  spells: string[] = [];
  /** Abilities given or taken away by cheats, whatever they would need (cheats.ts). */
  granted?: string[];
  withheld?: string[];
  library = new Set<string>();
  quiver: number | null = null;
  runes: string[] = [];
  gems: string[] = [];
  hasOrb = false;
  attackCooldown = 0;
  actionCooldown = 0;
  regenHp = 0;
  regenMp = 0;
  drainedHp = 0;
  kills = 0;
  turns = 0;
  deathCause = "";
  guardianSpiritUsed = false;
  /** Hotbar (keys 1-9, 0). */
  actionBar: (ActionSlot | null)[] = new Array(ACTION_SLOTS).fill(null);
  /** Slot activated by right-click; changed with the mouse wheel. */
  actionSel = 0;
  /** Bar entries already offered once, so clearing a slot doesn't bring them back. */
  barSeen = new Set<string>();
  /** The god you worship (see religion.ts); zealot backgrounds start with one. */
  god: string | null = null;
  /** The deepest place reached, by name (tally.ts). */
  deepestPlace = "";
  /** Piety, penance, gifts and per-god state. */
  faith: Faith = newFaith();
  /** Mutation levels by id (see mutations.ts), and the permanent part of each (Ru's sacrifices). */
  mutations: Record<string, number> = {};
  permMutations: Record<string, number> = {};
  /** Remaining cooldown (seconds) per ability id. */
  abilityCd = new Map<string, number>();
  /** Draconian scale colour, revealed at XL 7 as in Crawl. */
  dracColour = "";
  /** Highest XL whose innate mutations have been granted, and the Demonspawn facet schedule. */
  innateXl = 0;
  dsSchedule: [number, string][] = [];

  constructor(name: string, species: SpeciesDef, job: JobDef, weaponChoice?: string) {
    this.playerName = name;
    this.species = species;
    this.job = job;
    this.god = JOB_GODS[job.id] ?? null;
    if (this.god) this.faith.piety = this.god === "Ignis" ? 150 : this.god === "Xom" ? 100 : 35;
    if (species.id === "SP_BASE_DRACONIAN") this.dracColour = pick(["red", "white", "green", "yellow", "black", "purple", "pale", "grey"]);
    this.baseStr = species.str + job.str;
    this.baseInt = species.int + job.int;
    this.baseDex = species.dex + job.dex;
    this.skills = Object.fromEntries(SKILLS.map((s) => [s, { points: 0, level: 0, train: 1, exercise: 0 }])) as Record<Skill, SkillState>;
    grantInnateMutations(this);
    if (mutLevel(this, "MUT_MULTILIVED")) this.marks.set("lives", 1);

    // Starting kit
    for (const spec of job.equipment) {
      const it = parseKitItem(spec);
      if (it && !mutEquipBlock(this, it)) {
        if (ID && ["potion", "scroll", "wand", "jewellery"].includes(it.cls)) ID.identify(it);
        this.addItem(it, true);
      }
    }
    if (weaponChoice && weaponChoice !== "unarmed" && DATA.items.weapons[weaponChoice] && !mutLevel(this, "MUT_NO_GRASPING")) {
      this.addItem(newItem("weapon", weaponChoice), true);
    }
    // Everyone starts with a potion of curing (on the action bar) to ease the early game; Mummies can't drink.
    if (!mutLevel(this, "MUT_NO_DRINK")) {
      const cure = newItem("potion", "POT_CURING");
      ID?.identify(cure);
      this.addItem(cure, true);
    }
    // Auto-equip kit. Armour the body can't take is swapped as Crawl does (animal skin for a big torso, barding for a tail), or left out.
    for (const it of [...this.inventory]) {
      if (it.cls === "armour" && armourBlock(this, it.sub)) {
        const slot = slotForArmour(it.sub);
        const swap = slot === "body" ? "ARM_ANIMAL_SKIN" : slot === "boots" ? "ARM_BARDING" : undefined;
        if (swap && !armourBlock(this, swap)) { it.sub = swap; it.brand = undefined; }
        else { this.inventory.splice(this.inventory.indexOf(it), 1); continue; }
      }
      if (it.cls === "weapon" && !this.equip.weapon) this.equip.weapon = it;
      else if (it.cls === "armour") {
        const slot = slotForArmour(it.sub);
        if (slot && !this.equip[slot]) this.equip[slot] = it;
      }
    }
    // Throwing kits: quiver first missile
    const mi = this.inventory.find((i) => i.cls === "missile");
    if (mi) this.quiver = mi.uid;

    // Starting skills
    const weaponSkill = this.weaponSkill();
    for (const [raw, lvl] of Object.entries(job.skills)) {
      const k = raw === "weapon" ? weaponSkill : skillKey(raw);
      if (!k) continue;
      this.skills[k].points = Math.ceil(SKILL_EXP[lvl] * this.skillCostFactor(k));
      this.recalcSkill(k);
    }
    for (const s of job.spells) {
      if (DATA.spells[s]) this.library.add(s);
    }
    // Memorise starting spells that fit
    for (const s of job.spells) {
      if (DATA.spells[s] && this.spellLevelsFree() >= DATA.spells[s].level) this.spells.push(s);
    }
    if (job.spells.length && this.spells.length === 0 && DATA.spells[job.spells[0]]) this.spells.push(job.spells[0]);
    // Non-trained skills start disabled unless they have points (Crawl's default auto-training)
    for (const s of SKILLS) if (this.skills[s].points === 0) this.skills[s].train = 0;
    for (const s of ["fighting", "dodging", "stealth"] as Skill[]) if (this.skills[s].train === 0) this.skills[s].train = 1;
    if (weaponSkill !== "unarmed_combat") this.skills[weaponSkill].train = 1;

    this.recalc();
    this.hp = this.maxHp;
    this.mp = this.maxMp;
  }

  name(): string {
    return "you";
  }

  hd(): number {
    return this.xl;
  }

  alive(): boolean {
    return this.hp > 0;
  }

  weapon(): Item | undefined {
    return this.equip.weapon;
  }

  // ---------------------------------------------------------------------
  // Stats
  // ---------------------------------------------------------------------

  artProp(key: string): number {
    let n = 0;
    for (const it of Object.values(this.equip)) {
      if (it?.art?.props[key]) n += it.art.props[key];
      for (const f of it?.art?.bools ?? []) if (FLAG_PROPS[f] === key) n++;
    }
    return n;
  }

  /** Wearing or wielding something with this brand or ego, or an artefact that has the same power. */
  hasEgo(ego: string): boolean {
    for (const it of Object.values(this.equip)) if (it && (it.brand === ego || it.art?.bools.some((f) => FLAG_EGOS[f] === ego))) return true;
    return false;
  }

  /** Wearing or wielding an artefact with one of Crawl's yes-or-no properties. */
  hasFlag(flag: string): boolean {
    return Object.values(this.equip).some((it) => it?.art?.bools.includes(flag));
  }

  wards(status: string): boolean {
    return status === "confused" && this.hasFlag("clarity");
  }

  /** Accuracy and damage from jewellery, artefacts and devious weapons. */
  slaying(): number {
    return this.ringBonus("RING_SLAYING") + this.artProp("SLAY") + deviousBonus(this);
  }

  ringBonus(sub: string): number {
    let n = 0;
    for (const s of ["ring1", "ring2", "amulet"] as EquipSlot[]) {
      const it = this.equip[s];
      if (it?.sub === sub) n += it.plus || 1;
    }
    return n;
  }

  hasJewel(sub: string): boolean {
    return (["ring1", "ring2", "amulet"] as EquipSlot[]).some((s) => this.equip[s]?.sub === sub);
  }

  /** Rank with your current god (0 if you have none). */
  rank(): number {
    return this.god ? pietyRank(this.faith.piety) : 0;
  }

  worships(god: string, minRank = 1): boolean {
    return this.god === god && this.rank() >= minRank;
  }

  /** Cheibriados's perfection of body and mind. */
  private cheiStats(): number {
    if (this.god !== "Cheibriados") return 0;
    const pt = this.faith.piety;
    return pt < 30 ? 0 : pt >= 120 ? 15 : Math.floor((pt - 10) / 8);
  }

  str(): number {
    let s = this.baseStr + this.ringBonus("RING_STRENGTH") + this.artProp("STR") + this.cheiStats() + mutStats(this).str + formStr(this);
    if (this.hasEgo("SPARM_STRENGTH")) s += 3;
    if (hasStatus(this, "might") || hasStatus(this, "berserk")) s += 5;
    if (hasStatus(this, "divine_vigour")) s += 3;
    return Math.max(0, s);
  }
  int(): number {
    let s = this.baseInt + this.ringBonus("RING_INTELLIGENCE") + this.artProp("INT") + this.cheiStats() + mutStats(this).int;
    if (this.hasEgo("SPARM_INTELLIGENCE")) s += 3;
    if (hasStatus(this, "brilliance")) s += 5;
    return Math.max(0, s);
  }
  dex(): number {
    let s = this.baseDex + this.ringBonus("RING_DEXTERITY") + this.artProp("DEX") + this.cheiStats() + mutStats(this).dex + formDex(this);
    if (this.hasEgo("SPARM_DEXTERITY")) s += 3;
    if (hasStatus(this, "agility")) s += 5;
    return Math.max(0, s);
  }

  apt(skill: Skill | "hp" | "xp" | "mp_mod" | "wl"): number {
    const raw = this.species.aptitudes as Record<string, number | boolean>;
    const key = skill === "ranged_weapons" ? "ranged weapons" : skill;
    const v = raw[key] ?? raw[key.replace(/_/g, " ")];
    if (typeof v === "boolean") return v ? 0 : -99;
    return typeof v === "number" ? v : 0;
  }

  skillCostFactor(s: Skill): number {
    const a = this.apt(s);
    if (a <= -99) return 1e9;
    return aptFactor(a);
  }

  skill(s: Skill): number {
    let lv = this.skills[s].level;
    if (s === "shapeshifting" && this.hasJewel("AMU_WILDSHAPE")) lv += 5;
    // Okawaru's Heroism and Ashenzari's skill boosts.
    if (hasStatus(this, "heroism") && COMBAT_SKILLS.has(s)) lv += this.marks.get("heroism") ?? 5;
    // Ashenzari: each curse on a bound item boosts its skills, more with piety (Crawl's ash_skill_boost).
    if (this.god === "Ashenzari") {
      let boost = 0;
      for (const it of Object.values(this.equip)) if (it?.cursed && it.curses?.some((c) => curseSkills(c).includes(s))) boost++;
      if (boost) lv += Math.max(1, this.skills[s].level) * 0.045 * (boost * 4 / 3 + 1) * (this.rank() + 1);
    }
    return Math.min(27, mutSkillLevel(this, s, lv));
  }

  /** A skill put straight to a level, as if trained there (cheats.ts). */
  setSkill(s: Skill, level: number): void {
    const st = this.skills[s];
    st.points = Math.ceil(SKILL_EXP[Math.max(0, Math.min(27, Math.floor(level)))] * this.skillCostFactor(s));
    this.recalcSkill(s);
    if (st.points > 0 && !st.train) st.train = 1;
    this.recalc();
  }

  recalcSkill(s: Skill): void {
    const st = this.skills[s];
    const f = this.skillCostFactor(s);
    let lvl = 0;
    while (lvl < 27 && st.points >= SKILL_EXP[lvl + 1] * f) lvl++;
    let frac = 0;
    if (lvl < 27) {
      const lo = SKILL_EXP[lvl] * f;
      const hi = SKILL_EXP[lvl + 1] * f;
      frac = (st.points - lo) / (hi - lo);
    }
    st.level = Math.min(27, lvl + Math.max(0, Math.min(0.99, frac)));
  }

  size(): string {
    const shape = formSize(this);
    if (shape) return shape;
    const s = (this.species.size || "medium").toUpperCase();
    return s.startsWith("SIZE_") ? s : `SIZE_${s}`;
  }

  isTwoHanded(sub: string): boolean {
    const w = DATA.items.weapons[sub];
    if (!w) return false;
    if (w.skill === "SK_RANGED_WEAPONS" && sub !== "WPN_HAND_CANNON" && sub !== "WPN_SLING") return true;
    return SIZE_ORDER.indexOf(this.size()) < SIZE_ORDER.indexOf(w.min1h);
  }

  weaponSkill(): Skill {
    const w = this.equip.weapon;
    if (!w) return "unarmed_combat";
    if (w.cls === "staff") return "staves";
    return skillKey(DATA.items.weapons[w.sub]?.skill ?? "") ?? "fighting";
  }

  bodyEncumbrance(): number {
    const b = this.equip.body;
    if (!b) return 0;
    return mutEncumbrance(this, Math.round(-(DATA.items.armour[b.sub]?.ev ?? 0) / 10));
  }

  armourClass(): number {
    let ac = 0;
    for (const s of ["body", "cloak", "helmet", "gloves", "boots", "offhand"] as EquipSlot[]) {
      const it = this.equip[s];
      if (!it || it.cls !== "armour") continue;
      const a = DATA.items.armour[it.sub];
      if (!a || a.slot === "SLOT_OFFHAND") continue;
      const base = a.ac;
      ac += s === "body" ? base * (1 + this.skill("armour") / 22) * mutBodyArmourFactor(this) * (1 + bodyACMult(this) / 100) : base;
      ac += it.plus;
    }
    ac += this.ringBonus("RING_PROTECTION") + this.artProp("AC");
    if (this.hasEgo("SPARM_PROTECTION")) ac += 3;
    if (hasStatus(this, "ozocubu")) ac += 5 + Math.floor(this.skill("ice_magic") / 2);
    if (hasStatus(this, "protected")) ac += 7;
    if (hasStatus(this, "corroded")) ac -= 4;
    if (hasStatus(this, "fiery_armour")) ac += 4 + Math.floor(this.xl / 4);
    if (hasStatus(this, "phalanx")) ac += this.marks.get("phalanx_ac") ?? 4;
    if (hasStatus(this, "passwall")) ac += this.marks.get("passwall_ac") ?? 5;
    // Nagas' natural armour grows with level (Crawl's racial AC); Gargoyles' comes from their stone body.
    if (this.species.id === "SP_NAGA") ac += Math.floor(this.xl / 3);
    if (this.species.id === "SP_BASE_DRACONIAN") ac += 4 + Math.floor(this.xl / 3);
    ac += mutAC(this) + formAC(this);
    return Math.max(0, Math.floor(ac));
  }

  evasion(): number {
    if (hasStatus(this, "paralysed") || hasStatus(this, "sitting")) return 0;
    const sizeAdj: Record<string, number> = { SIZE_TINY: 3, SIZE_LITTLE: 2, SIZE_SMALL: 1, SIZE_MEDIUM: 0, SIZE_LARGE: -1, SIZE_BIG: -2, SIZE_GIANT: -3 };
    let ev = 10 + (sizeAdj[this.size()] ?? 0);
    ev += Math.floor((70 + this.skill("dodging") * 10 * this.dex()) / 200);
    const enc = this.bodyEncumbrance();
    ev -= Math.round((enc * enc) / (2 * (this.str() + 3)) * (1 - this.skill("armour") / 30));
    const off = this.equip.offhand;
    if (off) {
      const a = DATA.items.armour[off.sub];
      if (a && a.ev < 0) ev -= Math.max(0, Math.round(-a.ev / 10 - this.skill("shields") / 3));
    }
    ev += this.ringBonus("RING_EVASION") + this.artProp("EV");
    ev += deviousBonus(this);
    if (hasStatus(this, "agility")) ev += 5;
    ev += formEV(this);
    ev = mutEV(this, ev);
    return Math.max(0, ev);
  }

  shield(): number {
    if (hasStatus(this, "sitting")) return 0;
    const divine = Math.max(0, (hasStatus(this, "divine_shield") ? this.marks.get("divine_shield") ?? 8 : 0) + mutSH(this) + this.artProp("SH") + (this.hasJewel("AMU_REFLECTION") ? 5 : 0) + parrySH(this));
    const off = this.equip.offhand;
    if (!off || off.cls !== "armour") return divine;
    const a = DATA.items.armour[off.sub];
    if (!a || a.slot !== "SLOT_OFFHAND" || off.sub === "ARM_ORB") return divine;
    return Math.floor((a.ac + off.plus) * (1 + this.skill("shields") / 10)) + divine;
  }

  willpower(): number {
    let w = this.xl * Math.max(0, this.apt("wl"));
    for (const it of Object.values(this.equip)) {
      if (!it) continue;
      if (it.brand === "SPARM_WILLPOWER") w += 40;
      if (it.sub === "RING_WILLPOWER") w += 40;
      if (it.art?.props.WILL) w += 40 * it.art.props.WILL;
    }
    if (this.hasEgo("SPARM_GUILE")) w -= 80;
    w += mutWill(this);
    if (hasStatus(this, "resistance")) w += 40;
    if (hasStatus(this, "trogs_hand")) w += 40;
    if (hasStatus(this, "jinxbite")) w = Math.max(0, w - 20);
    return Math.max(0, w);
  }

  resist(kind: string): number {
    let r = 0;
    const egoMap: Record<string, string[]> = {
      fire: ["SPARM_FIRE_RESISTANCE", "SPARM_RESISTANCE"], cold: ["SPARM_COLD_RESISTANCE", "SPARM_RESISTANCE"],
      poison: ["SPARM_POISON_RESISTANCE"], neg: ["SPARM_POSITIVE_ENERGY"], acid: ["SPARM_CORROSION_RESISTANCE"],
    };
    const ringMap: Record<string, string> = {
      fire: "RING_PROTECTION_FROM_FIRE", cold: "RING_PROTECTION_FROM_COLD", poison: "RING_POISON_RESISTANCE",
      neg: "RING_POSITIVE_ENERGY", acid: "RING_RESIST_CORROSION",
    };
    const artMap: Record<string, string> = { fire: "FIRE", cold: "COLD", poison: "POISON", elec: "ELEC", neg: "LIFE", acid: "RCORR" };
    for (const it of Object.values(this.equip)) {
      if (!it) continue;
      if (it.brand && egoMap[kind]?.includes(it.brand)) r++;
      if (it.sub === ringMap[kind]) r++;
      if (it.cls === "armour") {
        const flags = DATA.items.armour[it.sub]?.flags ?? [];
        for (const f of flags) {
          const m = /ARMF_RES_(\w+)(?:,\s*(\d+))?/.exec(f);
          if (m && m[1].toLowerCase() === kind) r += m[2] ? parseInt(m[2], 10) : 1;
          if (f.includes(`ARMF_VUL_${kind.toUpperCase()}`)) r--;
        }
      }
    }
    if (artMap[kind]) r += this.artProp(artMap[kind]);
    const staffMap: Record<string, string> = { fire: "STAFF_FIRE", cold: "STAFF_COLD", poison: "STAFF_ALCHEMY", neg: "STAFF_NECROMANCY", elec: "STAFF_AIR" };
    if (this.equip.weapon?.cls === "staff" && this.equip.weapon.sub === staffMap[kind]) r++;
    if (hasStatus(this, "resistance") && ["fire", "cold", "elec", "poison", "acid"].includes(kind)) r++;
    if (kind === "poison" && ["SP_GARGOYLE", "SP_MUMMY", "SP_REVENANT", "SP_POLTERGEIST"].includes(this.species.id)) r += 1;
    if (kind === "torment") return Math.min(3, mutResist(this, kind) + formResist(this, kind));
    if (kind === "steam") return Math.min(3, mutResist(this, kind) + Math.max(0, Math.floor((this.resist("fire") + 1) / 2)));
    if (kind === "fire" && this.god === "Ignis") r++;
    r += mutResist(this, kind) + formResist(this, kind);
    if (kind === "acid" && this.worships("Jiyva", 3)) r++;
    return Math.max(-1, Math.min(3, r));
  }

  stealth(): number {
    let s = this.dex() * 3 + this.skill("stealth") * 15;
    s += this.apt("stealth") * 10;
    s -= this.bodyEncumbrance() * 3;
    for (const it of Object.values(this.equip)) if (it?.brand === "SPARM_STEALTH") s += 50;
    s += this.artProp("STEALTH") * 50;
    if (this.hasEgo("SPARM_LIGHT")) s -= 50;
    if (this.god === "Dithmenos") s += this.rank() * 40;
    s = mutStealth(this, s);
    if (hasStatus(this, "berserk")) s = 0;
    return Math.max(10, Math.round(s));
  }

  seeInvisible(): boolean {
    return this.hasJewel("RING_SEE_INVISIBLE") || this.artProp("SEEINV") > 0 || this.hasEgo("SPARM_SEE_INVISIBLE") || this.hasEgo("SPARM_LIGHT") || this.worships("Ashenzari", 2) || mutSeeInvisible(this);
  }

  spellLevelsTotal(): number {
    return mutSpellLevels(this, Math.max(0, this.xl - 1 + Math.floor(this.skill("spellcasting") * 2)));
  }

  spellLevelsFree(): number {
    return this.spellLevelsTotal() - this.spells.reduce((s, id) => s + (DATA.spells[id]?.level ?? 0), 0);
  }

  recalc(): void {
    const oldMax = this.maxHp;
    // Ru's sacrifice of experience counts as lower experience levels for health.
    const xl = Math.max(1, this.xl - mutLevel(this, "MUT_INEXPERIENCED"));
    // Crawl adds 8; MegaCrawl adds another 8 to soften the real-time early game.
    let hp = Math.floor(xl * 11 / 2) + 16;
    hp += Math.floor((this.xl * this.skill("fighting") * 5) / 70);
    hp = Math.floor(hp * (10 + this.apt("hp")) / 10);
    hp += mutFlatHP(this);
    hp += this.artProp("HP");
    if (hasStatus(this, "berserk")) hp = Math.floor(hp * 3 / 2);
    if (hasStatus(this, "divine_vigour")) hp = Math.floor(hp * 13 / 10);
    hp = Math.floor(hp * (100 + mutHPPercent(this)) / 100);
    hp = formHP(this, hp);
    hp -= this.drainedHp;
    hp -= this.marks.get("max_hp_loss") ?? 0;
    this.maxHp = Math.max(1, hp);
    if (this.maxHp > oldMax && oldMax > 0) this.hp += this.maxHp - oldMax;
    this.hp = Math.min(this.hp, this.maxHp);

    let mp = Math.min(23, this.xl) + Math.floor(this.skill("spellcasting") * 1.5) + Math.floor(Math.max(this.skill("invocations"), this.skill("evocations")) / 2);
    if (mp > 30) mp = 30 + Math.floor((mp - 30) / 2);
    mp += this.apt("mp_mod") * 2 + this.artProp("MP");
    if (this.hasJewel("RING_MAGICAL_POWER")) mp += 9;
    if (hasStatus(this, "divine_vigour")) mp = Math.floor(mp * 13 / 10);
    mp = Math.floor(mp * (100 + mutMPPercent(this)) / 100);
    // Djinn cast from their health and have no magic reserve.
    if (mutLevel(this, "MUT_HP_CASTING")) mp = 0;
    this.maxMp = Math.max(0, mp);
    this.mp = Math.min(this.mp, this.maxMp);
  }

  // ---------------------------------------------------------------------
  // Experience & skills
  // ---------------------------------------------------------------------

  /** Returns messages describing level-ups. */
  gainExp(amount: number): string[] {
    const msgs: string[] = [];
    if (amount <= 0) return msgs;
    this.xp += amount;
    // Train skills
    const totalPoints = SKILLS.reduce((s, k) => s + this.skills[k].points, 0);
    let pool = amount * 10 / (1 + totalPoints / 2500);
    // Gnolls' experience applies equally to every skill.
    const distributed = mutLevel(this, "MUT_DISTRIBUTED_TRAINING") > 0;
    const active = SKILLS.filter((k) => (distributed || this.skills[k].train > 0) && this.skills[k].level < 27 && this.apt(k) > -99);
    let weightSum = 0;
    const weights = active.map((k) => {
      const st = this.skills[k];
      const w = distributed ? 1 : (st.exercise + 0.01) * (st.train === 2 ? 2 : 1);
      weightSum += w;
      return w;
    });
    if (weightSum > 0 && pool > 0) {
      active.forEach((k, i) => {
        const before = Math.floor(this.skills[k].level);
        this.skills[k].points += pool * weights[i] / weightSum;
        this.recalcSkill(k);
        const after = Math.floor(this.skills[k].level);
        if (after > before) msgs.push(`Your ${k.replace(/_/g, " ")} skill increases to level ${after}!`);
      });
      pool = 0;
    }
    for (const k of SKILLS) this.skills[k].exercise *= 0.85;
    // XL
    const xpApt = this.apt("xp");
    while (this.xl < 27 && this.xp >= expNeeded(this.xl + 1, xpApt)) {
      this.xl++;
      msgs.push(`Welcome to level ${this.xl}!`);
      const [freq, gain] = mutStatGain(this);
      if (this.xl % freq === 0) {
        const stats = this.species.levelupStats ?? ["str", "int", "dex"];
        for (let i = 0; i < gain; i++) {
          const st = pick(stats.length ? stats : ["str", "int", "dex"]);
          if (st === "str") this.baseStr++;
          else if (st === "int") this.baseInt++;
          else this.baseDex++;
          msgs.push(`You feel ${st === "str" ? "stronger" : st === "int" ? "clever" : "agile"}.`);
        }
      }
      msgs.push(...grantInnateMutations(this), ...mutOnLevelUp(this));
      this.recalc();
    }
    this.recalc();
    return msgs;
  }

  exercise(s: Skill, amount = 1): void {
    this.skills[s].exercise += amount;
  }

  xpProgress(): number {
    const apt = this.apt("xp");
    const lo = expNeeded(this.xl, apt);
    const hi = expNeeded(this.xl + 1, apt);
    return Math.max(0, Math.min(1, (this.xp - lo) / Math.max(1, hi - lo)));
  }

  // ---------------------------------------------------------------------
  // Inventory
  // ---------------------------------------------------------------------

  stackable(a: Item, b: Item): boolean {
    if (a.cls !== b.cls || a.sub !== b.sub) return false;
    if (a.art || b.art) return false;
    if (["potion", "scroll", "key"].includes(a.cls)) return true;
    if (a.cls === "missile") return a.brand === b.brand && a.plus === b.plus;
    return false;
  }

  addItem(item: Item, silent = false): boolean {
    void silent;
    if (item.cls === "gold") {
      this.gold += item.quantity;
      count(this, "gold", item.quantity);
      return true;
    }
    if (item.cls === "rune") {
      this.runes.push(item.sub);
      return true;
    }
    if (item.cls === "gem") {
      this.gems.push(item.sub);
      return true;
    }
    if (item.cls === "orb") {
      this.hasOrb = true;
      return true;
    }
    for (const it of this.inventory) {
      if (this.stackable(it, item)) {
        it.quantity += item.quantity;
        return true;
      }
    }
    if (this.inventory.length >= 52) return false;
    this.inventory.push(item);
    return true;
  }

  removeOne(item: Item): Item {
    if (item.quantity > 1) {
      item.quantity--;
      return { ...item, uid: item.uid + 100000 + random2(100000), quantity: 1 };
    }
    this.inventory = this.inventory.filter((i) => i !== item);
    for (const s of EQUIP_SLOTS) if (this.equip[s] === item) delete this.equip[s];
    if (this.quiver === item.uid) this.quiver = null;
    return item;
  }

  isEquipped(item: Item): EquipSlot | undefined {
    return EQUIP_SLOTS.find((s) => this.equip[s] === item);
  }

  letterOf(item: Item): string {
    const i = this.inventory.indexOf(item);
    return i < 26 ? String.fromCharCode(97 + i) : String.fromCharCode(65 + i - 26);
  }

  quivered(): Item | undefined {
    return this.inventory.find((i) => i.uid === this.quiver);
  }
}

export function slotForArmour(sub: string): EquipSlot | undefined {
  switch (armourSlot(sub)) {
    case "SLOT_BODY_ARMOUR": return "body";
    case "SLOT_OFFHAND": return "offhand";
    case "SLOT_CLOAK": return "cloak";
    case "SLOT_HELMET": return "helmet";
    case "SLOT_GLOVES": return "gloves";
    case "SLOT_BOOTS": case "SLOT_BARDING": return "boots";
    default: return undefined;
  }
}

/** Whether a body can wear this armour: torso size, hooves and tails, horns and tentacles. Undefined if it can. */
export function armourBlock(p: Player, sub: string): string | undefined {
  const a = DATA.items.armour[sub], slot = slotForArmour(sub);
  if (!a || !slot) return undefined;
  const ps = SIZE_ORDER.indexOf(p.size());
  if (slot === "body" && (ps < SIZE_ORDER.indexOf(a.fitMin) || ps > SIZE_ORDER.indexOf(a.fitMax))) return "This armour doesn't fit you.";
  const barded = BARDED.has(p.species.id);
  if (slot === "boots" && sub === "ARM_BARDING" && !barded) return "Barding is made for a serpent's or beast's lower body, not yours.";
  if (slot === "boots" && sub !== "ARM_BARDING" && barded) return "Boots won't go on your lower body; you'd need barding.";
  if (p.species.id === "SP_OCTOPODE" && slot !== "helmet" && slot !== "offhand") return "Nothing like that fits around your tentacles.";
  if (sub === "ARM_HELMET" && (mutLevel(p, "MUT_HORNS") >= 3 || mutLevel(p, "MUT_ANTENNAE") >= 3)) return "A helmet won't go over your head.";
  return undefined;
}
/** Species whose lower bodies take barding instead of boots. */
const BARDED = new Set(["SP_NAGA", "SP_ARMATAUR"]);

/** Parse job kit strings like "dart ego:poisoned q:9" or "wand of flame charges:15". */
export function parseKitItem(spec: string): Item | undefined {
  const tokens = spec.split(/\s+/);
  const opts: Record<string, string> = {};
  const nameParts: string[] = [];
  for (const t of tokens) {
    const m = /^(\w+):(.*)$/.exec(t);
    if (m) opts[m[1]] = m[2];
    else if (t !== "no_exclude") nameParts.push(t);
  }
  const name = nameParts.join(" ").toLowerCase();
  const it = DATA.items;
  const find = <T extends { id: string; name: string }>(rec: Record<string, T>, n: string) =>
    Object.values(rec).find((x) => x.name.toLowerCase() === n);
  let item: Item | undefined;
  const w = find(it.weapons, name);
  if (w) item = newItem("weapon", w.id);
  const a = !item ? find(it.armour, name) : undefined;
  if (a) item = newItem("armour", a.id);
  if (!item) {
    const p = find(it.potions, name);
    if (p) item = newItem("potion", p.id);
  }
  if (!item) {
    const s = find(it.scrolls, name);
    if (s) item = newItem("scroll", s.id);
  }
  if (!item) {
    const wd = find(it.wands, name);
    if (wd) {
      item = newItem("wand", wd.id);
      item.charges = 5;
    }
  }
  if (!item) {
    const mi = find(it.missiles, name);
    if (mi) item = makeMissile(1, mi.id);
  }
  if (!item) {
    const t = find(it.talismans, name);
    if (t) item = newItem("talisman", t.id);
  }
  if (!item) return undefined;
  if (opts.q) item.quantity = parseInt(opts.q, 10);
  if (opts.plus) item.plus = parseInt(opts.plus, 10);
  if (opts.charges) item.charges = parseInt(opts.charges, 10);
  if (opts.ego) {
    if (item.cls === "missile") item.brand = `SPMSL_${opts.ego.toUpperCase()}`;
    else if (item.cls === "armour") item.brand = `SPARM_${opts.ego.toUpperCase()}`;
    else item.brand = `SPWPN_${opts.ego.toUpperCase()}`;
  }
  if (opts.itemname) item.title = opts.itemname;
  return item;
}

export function weaponChoices(job: JobDef): string[] {
  if (job.weaponChoice === "good")
    return ["WPN_FALCHION", "WPN_FLAIL", "WPN_WAR_AXE", "WPN_TRIDENT", "WPN_QUARTERSTAFF", "unarmed"];
  if (job.weaponChoice === "plain")
    return ["WPN_SHORT_SWORD", "WPN_MACE", "WPN_HAND_AXE", "WPN_SPEAR", "WPN_QUARTERSTAFF", "unarmed"];
  return [];
}
