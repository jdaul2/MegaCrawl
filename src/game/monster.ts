import { DATA, type MonSpellSlot, type MonsterDef } from "../data";
import { coinflip, oneChanceIn, random2, randomRange } from "../rng";
import { type Actor, type Team, hasStatus } from "./actor";
import type { Game } from "./game";
import { type Item, makeArmour, makeMissile, makeWeapon, newItem } from "./items";

export type MonState = "asleep" | "wander" | "hunt" | "flee";

let nextMonUid = 1000;
export const monsterUids = { get: (): number => nextMonUid, set: (n: number): void => { nextMonUid = n; } };

const SIZE_SCALE: Record<string, number> = {
  tiny: 0.35, little: 0.5, small: 0.7, medium: 1.0, large: 1.45, big: 1.75, giant: 2.2,
};

export class Monster implements Actor {
  readonly isPlayer = false;
  uid = nextMonUid++;
  def: MonsterDef;
  px: number;
  py: number;
  /** Tile the monster logically occupies. */
  tx: number;
  ty: number;
  hp: number;
  maxHp: number;
  team: Team = "hostile";
  status = new Map<string, number>();
  marks = new Map<string, number>();
  state: MonState = "wander";
  energy = 0;
  /** Seconds left in the current move interpolation. */
  moveFromX = 0;
  moveFromY = 0;
  moveT = 1;
  moveDur = 0.0001;
  /** Last place the monster believes its target is. */
  goalX = -1;
  goalY = -1;
  targetUid = -1;
  /** Whose poison is in it. */
  poisoner?: Actor;
  /** Whom it is fighting at the moment. */
  foeUid?: number;
  wanderX = -1;
  wanderY = -1;
  lastSawFoe = -999;
  spells: MonSpellSlot[];
  inv: { weapon?: Item; armour?: Item; missile?: Item } = {};
  summonedFor = 0; // seconds remaining (0 = permanent)
  /** A personal name (Beogh's apostles). */
  customName?: string;
  attackAnim = 0;
  /** What that is, if not a blow (other players). */
  attackHow?: "shoot" | "throw" | "cast";
  /** The colour of the spell another player is getting ready. */
  casting?: number;
  noticeTimer = 0;
  dead = false;
  /** Unique / vault-placed: don't count for random wandering spawns. */
  placedByVault = false;
  experienceGiven = false;
  /** Has shouted since it last started hunting (reset when it loses track). */
  shouted = false;
  slimeSplit = 0;
  /** See Actor. */
  lord?: Actor;
  avatarOf?: Game;
  /** Players: which way they look. */
  yaw?: number;
  /** The player who hurt it first (see World.claim). */
  claimUid?: number;

  constructor(def: MonsterDef, x: number, y: number) {
    this.def = def;
    this.tx = x;
    this.ty = y;
    this.px = x + 0.5;
    this.py = y + 0.5;
    const avg = def.hp10x / 10;
    this.maxHp = Math.max(1, Math.round(avg * (0.85 + random2(31) / 100)));
    this.hp = this.maxHp;
    this.spells = def.spells ? DATA.monSpells[def.spells] ?? [] : [];
    if (!this.neverSleeps()) this.state = coinflip() ? "asleep" : "wander";
  }

  neverSleeps(): boolean {
    return this.def.holiness.includes("nonliving") || this.def.intelligence === "brainless";
  }

  name(definite = true): string {
    if (this.customName) return this.customName;
    const n = this.def.name;
    if (this.def.unique) return n.charAt(0).toUpperCase() + n.slice(1);
    return `${definite ? "the" : /^[aeiou]/i.test(n) ? "an" : "a"} ${n}`;
  }

  hd(): number {
    return this.marks.get("hd") ?? this.def.hd;
  }

  sizeScale(): number {
    return SIZE_SCALE[this.def.size] ?? 1;
  }

  armourClass(): number {
    let ac = this.def.ac;
    if (this.inv.armour) ac += DATA.items.armour[this.inv.armour.sub]?.ac ?? 0;
    if (hasStatus(this, "corroded")) ac -= 4;
    return Math.max(0, ac);
  }

  evasion(): number {
    if (hasStatus(this, "paralysed") || this.state === "asleep" || hasStatus(this, "petrified") || hasStatus(this, "magnetised")) return 0;
    let ev = this.def.ev;
    if (hasStatus(this, "confused")) ev = Math.floor(ev / 2);
    return Math.max(0, ev);
  }

  willpower(): number {
    const w = this.def.will as unknown;
    if (typeof w !== "number") return 5000;
    return this.def.willPerHd ? w * this.def.hd : w;
  }

  resist(kind: string): number {
    const r0 = this.def.resists[kind];
    // Scorch burns away fire resistance for a while.
    const r = typeof r0 === "number" && kind === "fire" && hasStatus(this, "scorched") ? Math.max(0, r0 - 1) : r0;
    if (typeof r === "number") return r;
    if (kind === "poison" && (this.def.holiness.includes("undead") || this.def.holiness.includes("nonliving"))) return 3;
    if (kind === "neg" && (this.def.holiness.includes("undead") || this.def.holiness.includes("demonic"))) return 3;
    return 0;
  }

  shield(): number {
    return 0;
  }

  alive(): boolean {
    return this.hp > 0 && !this.dead;
  }

  weapon(): Item | undefined {
    return this.inv.weapon;
  }

  speed(): number {
    let s = this.def.speed;
    if (hasStatus(this, "hasted")) s = Math.floor(s * 3 / 2);
    if (hasStatus(this, "slowed")) s = Math.floor(s * 2 / 3);
    if (hasStatus(this, "englaciated")) s = Math.floor(s / 2);
    return s;
  }

  /** Energy cost of an action (Crawl mon_energy_usage). */
  cost(kind: "move" | "attack" | "spell" | "missile" | "swim"): number {
    const e = this.def.energy;
    if (kind === "move" && e.move) return e.move;
    if (kind === "swim" && e.swim) return e.swim;
    if (kind === "attack" && e.attack) return e.attack;
    if (kind === "spell" && e.spell) return e.spell;
    if (kind === "missile" && e.missile) return e.missile;
    return 10;
  }

  /**
   * Crawl's "firewood": harmless stationary things (plants, fungi, bushes, toadstools...).
   * They can be attacked, but don't count as enemies for autoexplore, resting or targeting.
   */
  isFirewood(): boolean {
    return this.stationary() && this.def.flags.includes("no_threat") && !this.spells.length
      && !this.def.attacks.some((a) => (a.damage ?? 0) > 0);
  }

  /** Plants and mushrooms that grow where they are: they fill their tile, and don't react to blows. */
  rooted(): boolean {
    return this.stationary() && this.def.holiness.includes("plant") && !this.def.name.includes("vine");
  }

  /** How far from its middle it can be hit, in tiles. */
  girth(): number {
    return this.rooted() ? 0.42 : 0.2 + 0.15 * Math.min(1.5, this.sizeScale());
  }

  stationary(): boolean {
    return this.def.flags.includes("stationary") || this.def.speed === 0;
  }

  canOpenDoors(): boolean {
    return this.def.intelligence === "human" || ["humanoid", "centaur", "naga"].includes(this.def.shape);
  }

  flies(): boolean {
    return this.def.flags.includes("fly") || this.def.flags.includes("flies");
  }

  amphibious(): boolean {
    return this.def.habitat === "amphibious" || this.def.habitat === "water" || this.flies();
  }

  isBatty(): boolean {
    return this.def.flags.includes("batty");
  }

  reach(): number {
    const w = this.inv.weapon;
    if (w && ["WPN_SPEAR", "WPN_TRIDENT", "WPN_HALBERD", "WPN_GLAIVE", "WPN_BARDICHE", "WPN_DEMON_TRIDENT", "WPN_TRISHULA", "WPN_PARTISAN"].includes(w.sub)) return 2;
    if (this.def.attacks.some((a) => a.flavour?.startsWith("reach"))) return 2;
    return 1;
  }

  /** Equip with items as Crawl's give_item() would (simplified). */
  equip(level: number): void {
    const uses = this.def.uses;
    if (uses !== "weapons" && uses !== "weapons_armour" && uses !== "starting_equipment") return;
    const own = UNIQUE_ARMS[this.def.id];
    if (own) {
      const [subs, plus, brands] = own, w = newItem("weapon", randomPick(subs));
      if (plus && random2(plus[0]) === 0) w.plus = randomRange(plus[1], plus[2]);
      if (brands) w.brand = randomPick(brands);
      this.inv.weapon = w;
    }
    if (this.def.shape !== "humanoid" && this.def.shape !== "centaur" && this.def.shape !== "naga") return;
    const name = this.def.name;
    let w: string | undefined;
    if (own) { /* armed already */ } else if (/orc warrior|orc knight|warlord/.test(name)) w = randomPick(["WPN_FLAIL", "WPN_WAR_AXE", "WPN_LONG_SWORD", "WPN_MORNINGSTAR", "WPN_BROAD_AXE"]);
    else if (/kobold|goblin/.test(name)) w = randomPick(["WPN_DAGGER", "WPN_CLUB", "WPN_SHORT_SWORD", "WPN_WHIP"]);
    else if (/gnoll/.test(name)) w = randomPick(["WPN_SPEAR", "WPN_SPEAR", "WPN_HALBERD", "WPN_WHIP"]);
    else if (/centaur|yaktaur/.test(name)) w = randomPick(["WPN_SHORTBOW", "WPN_ARBALEST", "WPN_LONGBOW"]);
    else if (/archer/.test(name)) w = randomPick(["WPN_SHORTBOW", "WPN_LONGBOW"]);
    else if (/ogre|ettin|giant|cyclops|troll/.test(name)) w = randomPick(["WPN_GIANT_CLUB", "WPN_GIANT_SPIKED_CLUB", "WPN_GREAT_MACE"]);
    else if (/orc|hobgoblin|human|elf|naga|merfolk|dwarf|spriggan|tengu|minotaur|draconian/.test(name) || this.def.intelligence === "human") {
      if (!this.spells.length || coinflip())
        w = randomPick(["WPN_DAGGER", "WPN_CLUB", "WPN_HAND_AXE", "WPN_SPEAR", "WPN_MACE", "WPN_SHORT_SWORD", "WPN_FALCHION", "WPN_LONG_SWORD", "WPN_TRIDENT", "WPN_QUARTERSTAFF"]);
    }
    if (w && DATA.items.weapons[w] && random2(10) < 8) {
      this.inv.weapon = makeWeapon(level, w);
    }
    if (uses === "weapons_armour" && random2(10) < 4) {
      this.inv.armour = makeArmour(Math.max(0, level - 3), randomPick(["ARM_LEATHER_ARMOUR", "ARM_RING_MAIL", "ARM_ROBE", "ARM_SCALE_MAIL"]));
    }
    if (/goblin|kobold|orc$|hobgoblin|gnoll|merfolk|centaur warrior/.test(name) && oneChanceIn(5)) {
      this.inv.missile = makeMissile(level, randomPick(["MI_DART", "MI_JAVELIN", "MI_BOOMERANG"]));
    }
  }

  rangedWeapon(): boolean {
    const w = this.inv.weapon;
    return !!w && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS";
  }
}

/** The weapons some uniques always have, as Crawl's mon-gear.cc gives them: the kinds, then the plus (one chance in the
 * first number, from the second to the third), then the brands. */
const UNIQUE_ARMS: Record<string, [string[], [number, number, number]?, string[]?]> = {
  MONS_CRAZY_YIUF: [["WPN_QUARTERSTAFF"], [1, 2, 4], ["SPWPN_CHAOS"]],
  MONS_JOSEPH: [["WPN_QUARTERSTAFF"]],
  MONS_BAI_SUZHEN: [["WPN_QUARTERSTAFF"]],
  MONS_PIKEL: [["WPN_WHIP"], [1, 0, 2], ["SPWPN_FLAMING", "SPWPN_FLAMING", "SPWPN_FREEZING", "SPWPN_FREEZING", "SPWPN_ELECTROCUTION"]],
  MONS_GRUM: [["WPN_SPEAR", "WPN_SPEAR", "WPN_SPEAR", "WPN_HALBERD", "WPN_GLAIVE"], [1, -2, 1]],
  MONS_GRUNN: [["WPN_GLAIVE", "WPN_GLAIVE", "WPN_BARDICHE"], [1, 4, 9], ["SPWPN_DRAINING"]],
  MONS_JEREMIAH: [["WPN_TRIDENT"], [1, 2, 4], [...Array(9).fill("SPWPN_DRAINING"), "SPWPN_VAMPIRISM"]],
  MONS_DUVESSA: [["WPN_SHORT_SWORD", "WPN_SHORT_SWORD", "WPN_SHORT_SWORD", "WPN_RAPIER"]],
  MONS_TERENCE: [["WPN_FLAIL", "WPN_FLAIL", "WPN_FLAIL", "WPN_HAND_AXE", "WPN_HAND_AXE", "WPN_SHORT_SWORD", "WPN_SHORT_SWORD", "WPN_MACE", "WPN_MACE", "WPN_TRIDENT", "WPN_FALCHION"]],
  MONS_ASTERION: [["WPN_DEMON_WHIP", "WPN_DEMON_BLADE", "WPN_DEMON_TRIDENT", "WPN_MORNINGSTAR", "WPN_BROAD_AXE"], undefined, ["SPWPN_SPECTRAL"]],
  MONS_AMAEMON: [["WPN_DEMON_WHIP"], [1, -2, 1], ["SPWPN_VENOM"]],
  MONS_AGNES: [["WPN_LAJATANG"]],
  MONS_SIGMUND: [["WPN_HALBERD"]],
  MONS_EDMUND: [["WPN_DIRE_FLAIL", "WPN_FLAIL", "WPN_FLAIL"]],
  MONS_NESSOS: [["WPN_LONGBOW"], [1, 1, 3], ["SPWPN_FLAMING"]],
  MONS_ILSUIW: [["WPN_TRIDENT"], [1, -1, 6], ["SPWPN_FREEZING"]],
  MONS_IGNACIO: [["WPN_EXECUTIONERS_AXE"], [1, 2, 8], ["SPWPN_PAIN"]],
  MONS_SONJA: [["WPN_DAGGER", "WPN_SHORT_SWORD"], undefined, ["SPWPN_DISTORTION", "SPWPN_DISTORTION", "SPWPN_DISTORTION", "SPWPN_VENOM", "SPWPN_VENOM", "SPWPN_DRAINING"]],
  MONS_VASHNIA: [["WPN_LONGBOW", "WPN_ARBALEST"]],
  MONS_TIAMAT: [["WPN_BARDICHE", "WPN_DEMON_TRIDENT", "WPN_GLAIVE"]],
  MONS_NEKOMATA: [["WPN_DEMON_BLADE"], [4, 2, 4], ["SPWPN_FLAMING", "SPWPN_FLAMING", "SPWPN_FLAMING", "SPWPN_DRAINING", "SPWPN_DRAINING"]],
};

function randomPick<T>(arr: T[]): T {
  return arr[randomRange(0, arr.length - 1)];
}

export function monsterDescription(m: Monster): string {
  const d = DATA.descriptions[m.def.name.toLowerCase()];
  const hpFrac = m.hp / m.maxHp;
  const health = hpFrac >= 1 ? "unharmed" : hpFrac > 0.75 ? "lightly wounded" : hpFrac > 0.5 ? "moderately wounded"
    : hpFrac > 0.25 ? "heavily wounded" : hpFrac > 0.1 ? "severely wounded" : "almost dead";
  const parts = [`${m.name(false)} (${m.def.glyph}) — ${health}${m.state === "asleep" ? ", asleep" : ""}${m.team === "player" ? ", friendly" : ""}`];
  if (m.inv.weapon) parts.push(`Wielding: ${m.inv.weapon.sub.replace("WPN_", "").toLowerCase().replace(/_/g, " ")}`);
  parts.push(`HD ${m.def.hd}  AC ${m.armourClass()}  EV ${m.evasion()}  Speed ${m.def.speed}`);
  const res = Object.entries(m.def.resists).map(([k, v]) => `r${k}${typeof v === "number" ? (v > 0 ? "+".repeat(v) : v < 0 ? "-" : "") : ""}`);
  if (res.length) parts.push(`Resists: ${res.join(" ")}`);
  if (m.spells.length) parts.push(`Spells: ${m.spells.map((s) => DATA.spells[s.spell]?.name ?? s.spell).join(", ")}`);
  if (d) parts.push(d);
  return parts.join("\n");
}
