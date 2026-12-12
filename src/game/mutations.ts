// Mutations from Crawl 0.34 (mutation.cc, mutation-data.h), limited to those whose effects map onto
// MegaCrawl's systems. Random mutations (potions of mutation, Jiyva, Ru's purity, Xom) only pick from
// these, so every mutation you get does something. Sacrifices to Ru are permanent mutations.
import { DATA, type MutationDef } from "../data";
import { oneChanceIn, pick, random2, random2avg, rollDice, weighted, xChanceInY } from "../rng";
import { TURN_SECONDS } from "../constants";
import { cap } from "./combat";
import { addStatus, hasStatus, hostileTo, tileX, tileY, friendly } from "./actor";
import type { Game } from "./game";
import type { Item } from "./items";
import { cloudArea, hurtActor, placeCloud } from "./magic";
import type { Monster } from "./monster";
import type { Player } from "./player";

/** Mutations with implemented effects (see the hooks below and in player.ts, combat.ts and game.ts). */
export const IMPLEMENTED = new Set([
  // good
  "MUT_TOUGH_SKIN", "MUT_STRONG", "MUT_CLEVER", "MUT_AGILE", "MUT_POISON_RESISTANCE", "MUT_HEAT_RESISTANCE", "MUT_COLD_RESISTANCE",
  "MUT_SHOCK_RESISTANCE", "MUT_REGENERATION", "MUT_STRONG_WILLED", "MUT_ACUTE_VISION", "MUT_CLARITY", "MUT_ROBUST", "MUT_HORNS",
  "MUT_BEAK", "MUT_CLAWS", "MUT_FANGS", "MUT_HOOVES", "MUT_ANTENNAE", "MUT_TALONS", "MUT_STINGER", "MUT_TENTACLE_SPIKE",
  "MUT_BIG_WINGS", "MUT_SHAGGY_FUR", "MUT_HIGH_MAGIC", "MUT_WILD_MAGIC", "MUT_EFFICIENT_MAGIC", "MUT_EPHEMERAL_SHIELD",
  "MUT_PASSIVE_MAPPING", "MUT_PASSIVE_FREEZE", "MUT_IRIDESCENT_SCALES", "MUT_LARGE_BONE_PLATES", "MUT_THIN_SKELETAL_STRUCTURE",
  "MUT_STURDY_FRAME", "MUT_CAMOUFLAGE", "MUT_MUTATION_RESISTANCE", "MUT_SPIT_POISON",
  // Jiyva
  "MUT_GELATINOUS_BODY", "MUT_EYEBALLS", "MUT_TRANSLUCENT_SKIN", "MUT_PSEUDOPODS", "MUT_ACIDIC_BITE", "MUT_SLIME_SHROUD",
  "MUT_TENDRILS", "MUT_JELLY_MISSILE", "MUT_OOZE_FLOOD",
  // bad
  "MUT_HEAT_VULNERABILITY", "MUT_COLD_VULNERABILITY", "MUT_SHOCK_VULNERABILITY", "MUT_INHIBITED_REGENERATION", "MUT_WEAK",
  "MUT_DOPEY", "MUT_CLUMSY", "MUT_MEEK", "MUT_TELEPORTITIS", "MUT_PERSISTENT_DRAIN", "MUT_DEFORMED", "MUT_SCREAM",
  "MUT_POOR_CONSTITUTION", "MUT_FRAIL", "MUT_LOW_MAGIC", "MUT_SUBDUED_MAGIC", "MUT_NO_POTION_HEAL", "MUT_RECKLESS",
  // Ru's sacrifices
  "MUT_RENOUNCE_SCROLLS", "MUT_RENOUNCE_POTIONS", "MUT_NO_STEALTH", "MUT_NO_ARTIFICE", "MUT_NO_LOVE", "MUT_COWARDICE",
  "MUT_NO_DODGING", "MUT_NO_ARMOUR_SKILL", "MUT_MISSING_HAND", "MUT_INEXPERIENCED", "MUT_UNSKILLED", "MUT_MISSING_EYE",
  "MUT_TEMPERATURE_SENSITIVITY", "MUT_NO_FIRE_MAGIC", "MUT_NO_ICE_MAGIC", "MUT_NO_AIR_MAGIC", "MUT_NO_EARTH_MAGIC",
  "MUT_NO_CONJURATION_MAGIC", "MUT_NO_HEXES_MAGIC", "MUT_NO_NECROMANCY_MAGIC", "MUT_NO_SUMMONING_MAGIC",
  "MUT_NO_TRANSLOCATION_MAGIC", "MUT_NO_ALCHEMY_MAGIC", "MUT_NO_FORGECRAFT_MAGIC",
  // random-pool extras
  "MUT_FEED_OFF_SUFFERING", "MUT_LUCKY", "MUT_EVOLUTION", "MUT_DEVOLUTION", "MUT_PROTEAN_GRACE", "MUT_INITIALLY_ATTRACTIVE",
  "MUT_TIME_WARPED_BLOOD", "MUT_EFFICIENT_METABOLISM", "MUT_SPATIAL_ENTANGLEMENT", "MUT_BOOMING_VOICE", "MUT_POTION_FUNGUS",
  "MUT_MP_WANDS", "MUT_SPITEFUL_BLOOD", "MUT_CONTAMINATION_SUSCEPTIBLE",
  // species innates
  "MUT_FAST", "MUT_SLOW", "MUT_TORMENT_RESISTANCE", "MUT_NEGATIVE_ENERGY_RESISTANCE", "MUT_NECRO_ENHANCER", "MUT_TENGU_FLIGHT",
  "MUT_ACROBATIC", "MUT_WIELD_OFFHAND", "MUT_SLOW_WIELD", "MUT_WARMUP_STRIKES", "MUT_NO_JEWELLERY", "MUT_CONSTRICTING_TAIL",
  "MUT_FROG_LEGS", "MUT_ARMOURED_TAIL", "MUT_ROLLPAGE", "MUT_FORLORN", "MUT_NIGHTSTALKER", "MUT_MANA_REGENERATION",
  "MUT_ANTIMAGIC_BITE", "MUT_STONE_BODY", "MUT_COLD_BLOODED", "MUT_PAWS", "MUT_TREASURE_SENSE", "MUT_ACID_RESISTANCE",
  "MUT_QUADRUMANOUS", "MUT_NO_DRINK", "MUT_FAITH", "MUT_REFLEXIVE_HEADBUTT", "MUT_STEAM_RESISTANCE", "MUT_NO_GRASPING",
  "MUT_NO_ARMOUR", "MUT_MULTILIVED", "MUT_DISTRIBUTED_TRAINING", "MUT_NIMBLE_SWIMMER", "MUT_TENTACLE_ARMS", "MUT_MERTAIL",
  "MUT_FLOAT", "MUT_INNATE_CASTER", "MUT_HP_CASTING", "MUT_FLAT_HP", "MUT_DAYSTALKER", "MUT_DIVINE_ATTRS", "MUT_EXPLORE_REGEN",
  "MUT_DOUBLE_POTION_HEAL", "MUT_DRUNKEN_BRAWLING", "MUT_ARTEFACT_ENCHANTING", "MUT_RUNIC_MAGIC", "MUT_FORMLESS", "MUT_TRICKSTER",
  "MUT_MNEMOPHAGE", "MUT_SPELLCLAWS", "MUT_ACCURSED", "MUT_IRON_FUSED_SCALES", "MUT_INVIOLATE_MAGIC", "MUT_NO_FORMS",
  "MUT_NO_REGENERATION", "MUT_DEVOUR_ON_KILL", "MUT_SHORT_LIFESPAN", "MUT_JELLY_GROWTH", "MUT_FLAME_CLOUD_IMMUNITY",
  "MUT_FREEZING_CLOUD_IMMUNITY", "MUT_PHYSICAL_VULNERABILITY", "MUT_SLOW_REFLEXES", "MUT_WEAK_WILLED", "MUT_ANTI_WIZARDRY",
  // Demonspawn facets
  "MUT_DEMONIC_GUARDIAN", "MUT_HURL_DAMNATION", "MUT_DEMONIC_MAGIC", "MUT_ICEMAIL", "MUT_CONDENSATION_SHIELD", "MUT_SPINY",
  "MUT_POWERED_BY_DEATH", "MUT_POWERED_BY_PAIN", "MUT_AUGMENTATION", "MUT_MANA_SHIELD", "MUT_MANA_LINK", "MUT_DISTORTION_FIELD",
  "MUT_ICY_BLUE_SCALES", "MUT_MOLTEN_SCALES", "MUT_RUGGED_BROWN_SCALES", "MUT_SLIMY_GREEN_SCALES", "MUT_THIN_METALLIC_SCALES",
  "MUT_YELLOW_SCALES", "MUT_SHARP_SCALES", "MUT_SANGUINE_ARMOUR", "MUT_BIG_BRAIN", "MUT_IGNITE_BLOOD", "MUT_FOUL_STENCH",
  "MUT_BLACK_MARK", "MUT_SILENCE_AURA", "MUT_HEX_ENHANCER", "MUT_CORRUPTING_PRESENCE", "MUT_WORD_OF_CHAOS", "MUT_DEMONIC_WILL",
  "MUT_WEAKNESS_STINGER", "MUT_DEMONIC_TOUCH", "MUT_FOUL_SHADOW",
  // Makhleb
  "MUT_MAKHLEB_DESTRUCTION_GEH", "MUT_MAKHLEB_DESTRUCTION_COC", "MUT_MAKHLEB_DESTRUCTION_TAR", "MUT_MAKHLEB_DESTRUCTION_DIS",
  "MUT_MAKHLEB_MARK_HAEMOCLASM", "MUT_MAKHLEB_MARK_LEGION", "MUT_MAKHLEB_MARK_CARNAGE", "MUT_MAKHLEB_MARK_ANNIHILATION",
  "MUT_MAKHLEB_MARK_TYRANT", "MUT_MAKHLEB_MARK_CELEBRANT", "MUT_MAKHLEB_MARK_EXECUTION", "MUT_MAKHLEB_MARK_ATROCITY",
  "MUT_MAKHLEB_MARK_FANATIC",
]);

/** Scale mutations: [mutation, AC per level, resist granted at level 3]. */
const SCALES: [string, number[], string][] = [
  ["MUT_ICY_BLUE_SCALES", [2, 3, 4], "cold"], ["MUT_MOLTEN_SCALES", [2, 3, 4], "fire"], ["MUT_SLIMY_GREEN_SCALES", [2, 3, 4], "poison"],
  ["MUT_THIN_METALLIC_SCALES", [2, 3, 4], "elec"], ["MUT_YELLOW_SCALES", [2, 3, 4], "acid"], ["MUT_RUGGED_BROWN_SCALES", [1, 2, 3], ""],
  ["MUT_SHARP_SCALES", [1, 2, 3], ""],
];

/** Aux attacks: [mutation, verb, damage per level, flavour]. */
const AUX: [string, string, number, string][] = [
  ["MUT_HORNS", "headbutt", 3, ""], ["MUT_BEAK", "peck", 5, ""], ["MUT_FANGS", "bite", 2, "bite"], ["MUT_HOOVES", "kick", 2, ""],
  ["MUT_TALONS", "claw", 2, ""], ["MUT_STINGER", "sting", 2, "poison"], ["MUT_TENTACLE_SPIKE", "impale", 3, ""],
  ["MUT_PSEUDOPODS", "slap", 2, ""], ["MUT_ACIDIC_BITE", "bite", 3, "acid"], ["MUT_TENDRILS", "lash", 2, ""],
  ["MUT_ARMOURED_TAIL", "tail-slap", 3, ""], ["MUT_WEAKNESS_STINGER", "sting", 2, "weakness"],
];

export function mutDef(id: string): MutationDef | undefined {
  return DATA.mutations?.[id];
}

export function mutLevel(p: Player, id: string): number {
  return p.mutations?.[id] ?? 0;
}

/** Mutations of a category that can be gained right now. */
function candidates(p: Player, kind: "good" | "bad" | "any" | "jiyva"): [string, number][] {
  return Object.values(DATA.mutations ?? {})
    .filter((m) => IMPLEMENTED.has(m.id) && mutLevel(p, m.id) < m.levels && !opposed(p, m.id))
    .filter((m) => kind === "jiyva" ? m.flags.includes("jiyva") : m.weight > 0 && (kind === "any" || m.flags.includes(kind)))
    .map((m) => [m.id, kind === "jiyva" ? 10 : m.weight] as [string, number]);
}

/** Opposing pairs: gaining one removes a level of the other. */
const OPPOSITE: Record<string, string> = {
  MUT_STRONG: "MUT_WEAK", MUT_WEAK: "MUT_STRONG", MUT_CLEVER: "MUT_DOPEY", MUT_DOPEY: "MUT_CLEVER", MUT_AGILE: "MUT_CLUMSY", MUT_CLUMSY: "MUT_AGILE",
  MUT_HEAT_RESISTANCE: "MUT_HEAT_VULNERABILITY", MUT_HEAT_VULNERABILITY: "MUT_HEAT_RESISTANCE",
  MUT_COLD_RESISTANCE: "MUT_COLD_VULNERABILITY", MUT_COLD_VULNERABILITY: "MUT_COLD_RESISTANCE",
  MUT_SHOCK_RESISTANCE: "MUT_SHOCK_VULNERABILITY", MUT_SHOCK_VULNERABILITY: "MUT_SHOCK_RESISTANCE",
  MUT_ROBUST: "MUT_FRAIL", MUT_FRAIL: "MUT_ROBUST", MUT_HIGH_MAGIC: "MUT_LOW_MAGIC", MUT_LOW_MAGIC: "MUT_HIGH_MAGIC",
  MUT_WILD_MAGIC: "MUT_SUBDUED_MAGIC", MUT_SUBDUED_MAGIC: "MUT_WILD_MAGIC", MUT_REGENERATION: "MUT_INHIBITED_REGENERATION",
  MUT_INHIBITED_REGENERATION: "MUT_REGENERATION",
};

/** Permanent mutations (Ru's sacrifices) block their opposites. */
function opposed(p: Player, id: string): boolean {
  const o = OPPOSITE[id];
  return !!o && (p.permMutations?.[o] ?? 0) > 0;
}

/** A mutation that does no harm: a good one, or one that is neither good nor bad. */
export function harmlessMutation(p: Player): string | undefined {
  const c = candidates(p, "any").filter(([id]) => !mutDef(id)?.flags.includes("bad"));
  return c.length ? weighted(c) : undefined;
}

export function randomMutation(p: Player, kind: "good" | "bad" | "any" | "jiyva"): string | undefined {
  const c = candidates(p, kind);
  return c.length ? weighted(c) : undefined;
}

/** Gain one level of a mutation. Returns false if nothing happened. */
export function mutate(g: Game, id: string | undefined, opts: { permanent?: boolean; silent?: boolean; force?: boolean } = {}): boolean {
  const p = g.player;
  if (!id) return false;
  const d = mutDef(id);
  if (!d) return false;
  const res = mutLevel(p, "MUT_MUTATION_RESISTANCE");
  if (!opts.force && !opts.permanent && res && random2(3) < res) {
    if (!opts.silent) g.msg("You feel odd for a moment.", "darkgrey");
    return false;
  }
  if (!opts.force && !opts.permanent && p.hasFlag("rMut") && !oneChanceIn(10)) {
    if (!opts.silent) g.msg("You feel odd for a moment.", "darkgrey");
    return false;
  }
  // An opposite mutation is reduced first.
  const opp = OPPOSITE[id];
  if (opp && mutLevel(p, opp) > 0 && !(p.permMutations?.[opp])) return deleteMutation(g, opp, opts.silent);
  const lv = mutLevel(p, id);
  if (lv >= d.levels) return false;
  p.mutations[id] = lv + 1;
  if (opts.permanent) p.permMutations[id] = (p.permMutations[id] ?? 0) + 1;
  if (!opts.silent) g.msg(d.gain[lv] || `You feel ${d.name}.`, d.flags.includes("bad") ? "lightred" : "lightgreen");
  afterChange(g);
  return true;
}

export function deleteMutation(g: Game, id: string, silent = false): boolean {
  const p = g.player;
  const lv = mutLevel(p, id);
  if (lv <= (p.permMutations[id] ?? 0)) return false;
  const d = mutDef(id);
  if (lv <= 1) delete p.mutations[id];
  else p.mutations[id] = lv - 1;
  if (!silent && d) g.msg(d.lose[lv - 1] || `You feel less ${d.name}.`, "lightblue");
  afterChange(g);
  return true;
}

/** A random non-permanent mutation, for removal. */
export function removableMutation(p: Player, badOnly = false): string | undefined {
  const ids = Object.keys(p.mutations).filter((m) => mutLevel(p, m) > (p.permMutations[m] ?? 0) && (!badOnly || mutDef(m)?.flags.includes("bad")));
  return pick(ids);
}

function afterChange(g: Game): void {
  g.player.recalc();
}

/** Potion of mutation: remove a couple, then add a few (biased good), as in Crawl. */
export function potionOfMutation(g: Game): void {
  const p = g.player;
  let changed = false;
  const removals = random2(3);
  for (let i = 0; i < removals; i++) { const m = removableMutation(p); if (m) changed = deleteMutation(g, m) || changed; }
  const adds = 1 + random2(3) + mutLevel(p, "MUT_CONTAMINATION_SUSCEPTIBLE");
  for (let i = 0; i < adds; i++) changed = mutate(g, randomMutation(p, oneChanceIn(2) ? "good" : "any")) || changed;
  if (!changed) g.msg("You feel odd for a moment.", "darkgrey");
}

// ---------------------------------------------------------------------------
// Effects (queried from player.ts / combat.ts / game.ts)
// ---------------------------------------------------------------------------

export function mutStats(p: Player): { str: number; int: number; dex: number } {
  const L = (id: string) => mutLevel(p, id);
  return {
    str: L("MUT_STRONG") * 4 - L("MUT_CLEVER") - L("MUT_AGILE") - L("MUT_WEAK") * 3,
    int: L("MUT_CLEVER") * 4 - L("MUT_STRONG") - L("MUT_AGILE") - L("MUT_DOPEY") * 3 + L("MUT_BIG_BRAIN") * 2,
    dex: L("MUT_AGILE") * 4 - L("MUT_STRONG") - L("MUT_CLEVER") - L("MUT_CLUMSY") * 3 + L("MUT_THIN_SKELETAL_STRUCTURE") * 2,
  };
}

/** Stone body (Gargoyle): max 20 AC. */
function stoneBodyAC(p: Player): number {
  return 2 + Math.floor(p.xl * 2 / 5) + Math.floor(Math.max(0, p.xl - 7) * 2 / 5);
}

export function mutAC(p: Player): number {
  const L = (id: string) => mutLevel(p, id);
  let ac = L("MUT_TOUGH_SKIN") + L("MUT_SHAGGY_FUR") + L("MUT_IRIDESCENT_SCALES") * 2 + L("MUT_GELATINOUS_BODY");
  ac -= [0, 5, 10, 15][L("MUT_PHYSICAL_VULNERABILITY")];
  for (const [id, per] of SCALES) if (L(id)) ac += per[L(id) - 1];
  if (L("MUT_IRON_FUSED_SCALES")) ac += 5;
  if (L("MUT_STONE_BODY")) ac += stoneBodyAC(p);
  if (L("MUT_ICEMAIL") && !hasStatus(p, "icemail_depleted")) ac += L("MUT_ICEMAIL") * 5;
  if (hasStatus(p, "sanguine_armour")) ac += 3 + 3 * L("MUT_SANGUINE_ARMOUR");
  if (hasStatus(p, "trickster")) ac += p.marks.get("trickster") ?? 0;
  if (hasStatus(p, "fanatic")) ac += p.marks.get("fanatic") ?? 0;
  return ac;
}

/** Non-innate mutation levels, for Protean Grace. */
function proteanGrace(p: Player): number {
  if (!mutLevel(p, "MUT_PROTEAN_GRACE")) return 0;
  let n = 0;
  for (const [id, lv] of Object.entries(p.mutations)) if (id !== "MUT_PROTEAN_GRACE") n += Math.max(0, lv - (p.permMutations[id] ?? 0));
  return Math.min(6, Math.floor(n / 2));
}

export function mutEV(p: Player, ev: number): number {
  const L = (id: string) => mutLevel(p, id);
  let bonus = L("MUT_GELATINOUS_BODY") + proteanGrace(p) - L("MUT_SLOW_REFLEXES") * 5;
  if (L("MUT_DISTORTION_FIELD")) bonus += L("MUT_DISTORTION_FIELD") + 1;
  if (L("MUT_TENGU_FLIGHT")) bonus += 4;
  if ((L("MUT_ACROBATIC") || p.hasJewel("AMU_ACROBAT")) && hasStatus(p, "acrobat")) bonus += 15;
  ev += bonus;
  // Merfolk get a 25% evasion bonus in water.
  if (L("MUT_NIMBLE_SWIMMER") >= 2 && p.marks.get("in_water")) ev += Math.max(2, Math.floor(ev / 4));
  return ev;
}

export function mutSH(p: Player): number {
  const cond = mutLevel(p, "MUT_CONDENSATION_SHIELD") && !hasStatus(p, "icemail_depleted") ? 5 : 0;
  return [0, 4, 6, 8][mutLevel(p, "MUT_LARGE_BONE_PLATES")] + (hasStatus(p, "ephemeral_shield") ? 7 : 0) + cond;
}

export function mutResist(p: Player, kind: string): number {
  const L = (id: string) => mutLevel(p, id);
  const temp = L("MUT_TEMPERATURE_SENSITIVITY");
  let r = 0;
  for (const [id, , res] of SCALES) if (res === kind && L(id) >= 3) r++;
  switch (kind) {
    case "fire": return r + L("MUT_HEAT_RESISTANCE") - L("MUT_HEAT_VULNERABILITY") - temp;
    case "cold": return r + L("MUT_COLD_RESISTANCE") - L("MUT_COLD_VULNERABILITY") + (L("MUT_SHAGGY_FUR") ? 1 : 0) - temp;
    case "elec": return r + L("MUT_SHOCK_RESISTANCE") - L("MUT_SHOCK_VULNERABILITY");
    case "poison": return r + L("MUT_POISON_RESISTANCE");
    case "neg": return L("MUT_NEGATIVE_ENERGY_RESISTANCE");
    case "acid": return r + L("MUT_ACID_RESISTANCE");
    case "steam": return L("MUT_STEAM_RESISTANCE") ? 3 : 0;
    case "torment": return L("MUT_TORMENT_RESISTANCE");
    default: return 0;
  }
}

/** How much torment hurts you: 0 immune, 0.5 resistant, 1 normal. */
export function tormentFactor(p: Player): number {
  if (p.resist("neg") >= 3) return 0;
  return [1, 0.5, 0][Math.min(2, mutLevel(p, "MUT_TORMENT_RESISTANCE"))];
}

export function mutPetrifyImmune(p: Player): boolean {
  return mutLevel(p, "MUT_STONE_BODY") > 0;
}

/** Clouds you're immune to. */
export function mutCloudImmune(p: Player, type: string): boolean {
  const L = (id: string) => mutLevel(p, id);
  if (type === "fire") return L("MUT_FLAME_CLOUD_IMMUNITY") > 0 || L("MUT_IGNITE_BLOOD") > 0;
  if (type === "freezing") return L("MUT_FREEZING_CLOUD_IMMUNITY") > 0;
  if (type === "miasma") return L("MUT_FOUL_STENCH") > 0;
  return false;
}

/** Percentage changes to max HP and MP, and flat HP. */
export function mutHPPercent(p: Player): number {
  const rugged = mutLevel(p, "MUT_RUGGED_BROWN_SCALES");
  return (mutLevel(p, "MUT_ROBUST") - mutLevel(p, "MUT_FRAIL")) * 10 + (rugged ? rugged * 2 + 1 : 0);
}
export function mutFlatHP(p: Player): number {
  return mutLevel(p, "MUT_FLAT_HP") * 4;
}
export function mutMPPercent(p: Player): number {
  return (mutLevel(p, "MUT_HIGH_MAGIC") - mutLevel(p, "MUT_LOW_MAGIC")) * 10;
}

export function mutStealth(p: Player, s: number): number {
  const L = (id: string) => mutLevel(p, id);
  s += (L("MUT_CAMOUFLAGE") + L("MUT_THIN_SKELETAL_STRUCTURE") + L("MUT_TRANSLUCENT_SKIN")) * 40;
  s += Math.floor(L("MUT_NIGHTSTALKER") * 40 / 3);
  if (L("MUT_NIMBLE_SWIMMER") && p.marks.get("in_water")) s += 40;
  if (L("MUT_DAYSTALKER")) s -= 40;
  if (L("MUT_NO_STEALTH")) s = 0;
  return s;
}

/** Change to the radius you can see (Nightstalker narrows it, Daystalker widens it). */
export function mutVision(p: Player): number {
  return mutLevel(p, "MUT_DAYSTALKER") - mutLevel(p, "MUT_NIGHTSTALKER") - (p.hasEgo("SPARM_SHADOWS") ? 2 : 0);
}

export function mutSeeInvisible(p: Player): boolean {
  return mutLevel(p, "MUT_ACUTE_VISION") > 0 || mutLevel(p, "MUT_ANTENNAE") >= 3 || mutLevel(p, "MUT_EYEBALLS") >= 3;
}

/** Extra willpower (each level = 40). */
export function mutWill(p: Player): number {
  return (mutLevel(p, "MUT_STRONG_WILLED") + mutLevel(p, "MUT_DEMONIC_WILL") - mutLevel(p, "MUT_WEAK_WILLED")) * 40;
}

export function mutToHit(p: Player): number {
  const L = (id: string) => mutLevel(p, id);
  return [0, 3, 5, 7][L("MUT_EYEBALLS")] - L("MUT_MISSING_EYE") * 5;
}

/** Augmentation: power at high health. */
function augmented(p: Player): number {
  const lv = mutLevel(p, "MUT_AUGMENTATION");
  return lv && p.hp >= p.maxHp * 0.9 ? lv : 0;
}

export function mutSlay(p: Player): number {
  return -[0, 2, 4, 7][mutLevel(p, "MUT_MEEK")] + mutLevel(p, "MUT_SHARP_SCALES") + augmented(p) + Math.floor(proteanGrace(p) / 2);
}

/** Monsters' to-hit against you (translucent skin). */
export function mutDefensePenalty(p: Player): number {
  return mutLevel(p, "MUT_TRANSLUCENT_SKIN") * 2;
}

/** Regeneration rate adjustment (Crawl's player_regen units, 100 = 1 HP per turn). */
export function mutRegen(g: Game, rr: number): number {
  const p = g.player;
  rr += mutLevel(p, "MUT_REGENERATION") * 80;
  if (hasStatus(p, "powered_by_death")) rr += (p.marks.get("powered_by_death") ?? 0) * 100;
  if (mutLevel(p, "MUT_INHIBITED_REGENERATION") && g.visibleHostiles().length) rr = 0;
  if (mutLevel(p, "MUT_NO_REGENERATION")) rr = 0;
  return rr;
}

/** MP regeneration (Crawl's player_mp_regen units). */
export function mutMPRegen(p: Player, mr: number): number {
  if (mutLevel(p, "MUT_HP_CASTING")) return 0;
  if (mutLevel(p, "MUT_MANA_REGENERATION")) mr *= 2;
  return mr;
}

/** Spell power and failure changes. */
export function mutSpellPower(p: Player, schools: string[] = []): number {
  let m = 1 + (mutLevel(p, "MUT_WILD_MAGIC") - mutLevel(p, "MUT_SUBDUED_MAGIC")) * 0.15 + augmented(p) * 0.1;
  const has = (s: string) => schools.some((x) => x.trim().toLowerCase() === s);
  if (has("necromancy")) m *= 1.5 ** mutLevel(p, "MUT_NECRO_ENHANCER");
  if (has("hexes")) m *= 1.5 ** mutLevel(p, "MUT_HEX_ENHANCER");
  return m;
}
export function mutSpellFail(p: Player): number {
  let f = (mutLevel(p, "MUT_WILD_MAGIC") - mutLevel(p, "MUT_SUBDUED_MAGIC")) * 6 + mutLevel(p, "MUT_ANTI_WIZARDRY") * 5;
  if (mutLevel(p, "MUT_BIG_BRAIN") >= 3) f -= 10;
  return f;
}
/** Armour's spell failure penalty (runic magic halves it). */
export function mutArmourSpellPenalty(p: Player, pen: number): number {
  return mutLevel(p, "MUT_RUNIC_MAGIC") ? Math.floor(pen / 2) : pen;
}
export function mutSpellCost(p: Player, level: number): number {
  return Math.max(1, level - mutLevel(p, "MUT_EFFICIENT_MAGIC") * 2);
}

/**
 * Pay for a spell or ability. Djinn spend health; Mana Link pays any shortfall with health.
 * Returns false (without paying) if you can't afford it.
 */
export function payMagic(p: Player, cost: number, check = false): boolean {
  if (mutLevel(p, "MUT_HP_CASTING")) {
    if (p.hp <= cost) return false;
    if (!check) p.hp -= cost;
    return true;
  }
  if (p.mp >= cost) { if (!check) p.mp -= cost; return true; }
  if (mutLevel(p, "MUT_MANA_LINK") && p.hp > cost - p.mp) {
    if (!check) { p.hp -= cost - p.mp; p.mp = 0; }
    return true;
  }
  return false;
}

/** School-forbidding sacrifices (Ru's sacrifice of arcana). */
export function mutForbidsSchool(p: Player, schools: string[]): string | undefined {
  return schools.map((s) => s.trim()).find((s) => mutLevel(p, `MUT_NO_${s.toUpperCase()}_MAGIC`) > 0);
}

/** Armour encumbrance reduction (sturdy frame) and deformed bodies. */
export function mutEncumbrance(p: Player, enc: number): number {
  return Math.max(0, enc - mutLevel(p, "MUT_STURDY_FRAME") * 2);
}
export function mutBodyArmourFactor(p: Player): number {
  return mutLevel(p, "MUT_DEFORMED") || mutLevel(p, "MUT_PSEUDOPODS") ? 0.8 : 1;
}

export function mutFlies(p: Player): boolean {
  return mutLevel(p, "MUT_BIG_WINGS") > 0 || mutLevel(p, "MUT_TENGU_FLIGHT") > 0 || mutLevel(p, "MUT_FLOAT") > 0;
}

/** Movement speed multiplier from mutations (Crawl's player_movement_speed, 10 = normal). */
export function mutMoveSpeed(p: Player, inWater: boolean): number {
  const L = (id: string) => mutLevel(p, id);
  let mv = 10;
  if (inWater && L("MUT_NIMBLE_SWIMMER") >= 2) mv -= 4;
  if (L("MUT_FAST")) mv -= L("MUT_FAST") + 1;
  const slow = L("MUT_SLOW") + (L("MUT_FROG_LEGS") ? 1 : 0) + (L("MUT_CONSTRICTING_TAIL") ? 2 : 0);
  if (slow) mv = mv * (10 + slow * 2) / 10;
  return 10 / Math.max(3, mv);
}

/** Skill penalties from sacrifices. */
export function mutSkillLevel(p: Player, skill: string, lv: number): number {
  if (skill === "dodging" && mutLevel(p, "MUT_NO_DODGING")) return 0;
  if (skill === "armour" && mutLevel(p, "MUT_NO_ARMOUR_SKILL")) return 0;
  if (mutLevel(p, "MUT_UNSKILLED")) lv *= 1 - 0.07 * mutLevel(p, "MUT_UNSKILLED");
  return lv;
}

export function mutCanRead(p: Player): boolean {
  return !mutLevel(p, "MUT_RENOUNCE_SCROLLS") || p.hp < p.maxHp / 3;
}
export function mutCanDrink(p: Player): boolean {
  if (mutLevel(p, "MUT_NO_DRINK")) return false;
  return !mutLevel(p, "MUT_RENOUNCE_POTIONS") || p.hp < p.maxHp / 3;
}

/** Why your body can't use an item (Felids, Mummies, Coglins, Poltergeists...), or undefined. */
export function mutEquipBlock(p: Player, item: Item, slot?: string): string | undefined {
  const L = (id: string) => mutLevel(p, id);
  const grasp = item.cls === "weapon" || item.cls === "staff" || (item.cls === "armour" && DATA.items.armour[item.sub]?.slot === "SLOT_OFFHAND");
  if (L("MUT_NO_GRASPING") && grasp) return "You can't hold anything in your paws.";
  if (L("MUT_NO_ARMOUR") && item.cls === "armour") return "You can't wear armour.";
  if (L("MUT_NO_JEWELLERY") && item.cls === "jewellery") return "You can't wear rings or amulets.";
  if (L("MUT_FORMLESS") && item.cls === "armour" && (slot ?? DATA.items.armour[item.sub]?.slot) === "SLOT_BODY_ARMOUR") return "You have no body to wear that on.";
  return undefined;
}

/** Whether two-handed weapons can be used with a shield (Formicids). */
export function mutQuadrumanous(p: Player): boolean {
  return mutLevel(p, "MUT_QUADRUMANOUS") > 0;
}

/** Statuses that wear off more slowly for the Accursed. */
const BAD_STATUSES = new Set(["slowed", "confused", "weak", "corroded", "vulnerable", "silenced", "blind", "dazed", "exhausted"]);
export function mutStatusRate(p: Player, k: string): number {
  if (!BAD_STATUSES.has(k)) return 1;
  return (mutLevel(p, "MUT_ACCURSED") ? 0.75 : 1) * (p.hasJewel("AMU_DISSIPATION") ? 2 : 1);
}

/** Potion statuses last twice as long with an efficient metabolism. */
export function mutPotionDuration(p: Player): number {
  return mutLevel(p, "MUT_EFFICIENT_METABOLISM") ? 2 : 1;
}

/** Extra power for wands (spending 3 MP). */
export function mutWandPower(p: Player, power: number): number {
  if (!mutLevel(p, "MUT_MP_WANDS") || p.mp < 3) return power;
  p.mp -= 3;
  return Math.floor(power * 1.5);
}

/** Piety multiplier (Mummies' faith, amulet of faith). */
export function mutPietyMult(p: Player): number {
  return mutLevel(p, "MUT_FAITH") || p.hasJewel("AMU_FAITH") ? 4 / 3 : 1;
}

/** Artefact chance multiplier for items you generate (Lucky). */
export function mutLuck(p: Player): number {
  return 1 + mutLevel(p, "MUT_LUCKY");
}

/** Spell levels available (Djinn learn spells innately). */
export function mutSpellLevels(p: Player, n: number): number {
  return mutLevel(p, "MUT_INNATE_CASTER") ? Math.max(n, 99) : n;
}

/** Stat gain on levelling: [frequency, amount]. */
export function mutStatGain(p: Player): [number, number] {
  return mutLevel(p, "MUT_DIVINE_ATTRS") ? [3, 2] : [4, 1];
}

/** Felid lives. */
export function lives(p: Player): number {
  return p.marks.get("lives") ?? 0;
}

// ---------------------------------------------------------------------------
// Event hooks
// ---------------------------------------------------------------------------

const near = (a: { px: number; py: number }, b: { px: number; py: number }, r = 1.9) => Math.hypot(a.px - b.px, a.py - b.py) < r;
const living = (m: Monster) => !m.def.holiness.includes("undead") && !m.def.holiness.includes("nonliving");

/** Melee damage multiplier (Coglins' warmup strikes, Felids' paws when stabbing). */
export function mutMeleeMult(g: Game, stab: boolean): number {
  const p = g.player;
  let m = 1;
  if (mutLevel(p, "MUT_WARMUP_STRIKES")) {
    const last = p.marks.get("warmup_t") ?? -99;
    let n = g.time - last > TURN_SECONDS * 5 ? 0 : p.marks.get("warmup") ?? 0;
    m *= 0.5 + Math.min(4, n) * 0.125;
    n = Math.min(4, n + 1);
    p.marks.set("warmup", n);
    p.marks.set("warmup_t", g.time);
  }
  if (stab && mutLevel(p, "MUT_PAWS")) m *= 1.5;
  return m;
}

/** Applies a debuff and reports it (Black Mark, Word of Chaos, Corrupting Presence). */
function debuff(g: Game, t: Monster, kind: string, secs: number, text: string): void {
  addStatus(t, kind, secs);
  if (g.seen.has(t.uid)) g.msg(`${cap(t.name(true))} ${text}`, "lightmagenta");
}

/** After a melee hit: aux attacks, ooze, constriction and demonic touches. */
export function mutAfterMelee(g: Game, t: Monster): void {
  const p = g.player;
  for (const [id, verb, per, flav] of AUX) {
    const lv = mutLevel(p, id);
    if (!lv || !t.alive() || random2(100) >= 30 + lv * 8) continue;
    if (id === "MUT_WEAKNESS_STINGER" && lv < 2) continue;
    let dmg = rollDice(1, per * lv + 2) + Math.floor(p.skill("unarmed_combat") / 3);
    dmg = Math.max(0, dmg - random2(1 + t.armourClass()));
    g.msg(`You ${verb} ${t.name(true)}${dmg > 0 ? "." : ", but do no damage."}${g.harmNote(t, dmg, p)}`, "white");
    g.damageMonster(t, dmg, p, "aux");
    if (!t.alive()) continue;
    if (flav === "poison") g.poison(t, 2 + lv, p);
    if (flav === "acid" && t.resist("acid") <= 0) addStatus(t, "corroded", 8);
    if (flav === "weakness") { g.poison(t, 2 + lv, p); if (lv >= 3) addStatus(t, "weak", TURN_SECONDS * 5); }
    if (flav === "bite" && mutLevel(p, "MUT_ANTIMAGIC_BITE") && t.def.spells?.length) {
      debuff(g, t, "antimagic", TURN_SECONDS * 4, "'s magic is disrupted.");
      p.mp = Math.min(p.maxMp, p.mp + 1 + random2(Math.max(1, Math.floor(t.def.hd / 2))));
    }
  }
  if (!t.alive()) return;
  if (mutLevel(p, "MUT_OOZE_FLOOD") && oneChanceIn(5)) {
    g.msg(`Ooze floods over ${t.name(true)}!`, "lightgreen");
    g.effectBurst(t.px, t.py, 0x60ff60, 0.5, "BEAM_ACID");
    addStatus(t, "slowed", 4);
    if (t.resist("acid") <= 0) addStatus(t, "corroded", 6);
  }
  // Naga tails and Octopode tentacles constrict.
  if ((mutLevel(p, "MUT_CONSTRICTING_TAIL") >= 2 || mutLevel(p, "MUT_TENTACLE_ARMS")) && !hasStatus(t, "pinned") && oneChanceIn(3)) {
    addStatus(t, "pinned", TURN_SECONDS * 2);
    const d = rollDice(1, 3 + Math.floor(p.str() / 3));
    g.msg(`You constrict ${t.name(true)}.${g.harmNote(t, d, p)}`, "white");
    g.damageMonster(t, d, p, "constrict");
  }
  if (!t.alive()) return;
  const touch = mutLevel(p, "MUT_DEMONIC_TOUCH");
  if (touch && oneChanceIn(3)) {
    const d = rollDice(1, 2 + touch * 3);
    g.msg(`Your touch sears ${t.name(true)}.${g.harmNote(t, d, p)}`, "lightred");
    g.effectBurst(t.px, t.py, 0xff4080, 0.4, "BEAM_NEG");
    g.damageMonster(t, d, p, "demonic touch");
    if (t.alive() && touch >= 3) addStatus(t, "vulnerable", TURN_SECONDS * 4);
  }
  if (!t.alive()) return;
  const ignite = mutLevel(p, "MUT_IGNITE_BLOOD");
  if (ignite && living(t) && random2(3) < ignite) {
    g.msg(`${cap(t.name(true))}'s blood erupts in flames!`, "lightred");
    placeCloud(g, t.tx, t.ty, "fire", TURN_SECONDS * 2, p, 10 + p.xl * 2);
  }
  if (mutLevel(p, "MUT_BLACK_MARK") && oneChanceIn(3)) {
    const k = pick([["weak", "looks weaker."], ["slowed", "seems to slow down."], ["vulnerable", "looks vulnerable."]] as const)!;
    debuff(g, t, k[0], TURN_SECONDS * 4, k[1]);
  }
  const corrupt = mutLevel(p, "MUT_CORRUPTING_PRESENCE");
  if (corrupt && oneChanceIn(5) && t.resist("acid") <= 0) debuff(g, t, "corroded", TURN_SECONDS * 6, "is corroded.");
  if (corrupt >= 2 && oneChanceIn(10)) { debuff(g, t, "slowed", TURN_SECONDS * 4, "is twisted and deformed!"); addStatus(t, "weak", TURN_SECONDS * 4); }
  // Makhleb's Mark of Execution: weakened foes may be slain outright.
  if (mutLevel(p, "MUT_MAKHLEB_MARK_EXECUTION") && t.alive() && !t.def.unique && t.hp < t.maxHp / 4 && oneChanceIn(3)) {
    g.msg(`You execute ${t.name(true)}!${g.harmNote(t, t.hp, p)}`, "lightred");
    g.damageMonster(t, t.hp, p, "execution");
  }
}

/** A monster hit the player in melee (retaliation mutations). */
export function mutOnHurt(g: Game, dmg: number, src: Monster | undefined): void {
  const p = g.player;
  if (dmg <= 0) return;
  if (mutLevel(p, "MUT_SCREAM") && random2(100) < 6 * mutLevel(p, "MUT_SCREAM")) {
    g.msg("You scream in rage!", "lightred");
    g.noise(tileX(p), tileY(p), 18);
  }
  if (mutLevel(p, "MUT_POOR_CONSTITUTION") && random2(100) < 5 * mutLevel(p, "MUT_POOR_CONSTITUTION")) {
    addStatus(p, pick(["slowed", "weak"])!, 4);
    g.msg("Your body falters.", "lightred");
  }
  if (!src || !src.alive() || !near(src, p)) return;
  if (mutLevel(p, "MUT_PASSIVE_FREEZE")) {
    g.effectBurst(src.px, src.py, 0xa0e0ff, 0.5, "BEAM_COLD");
    const d = rollDice(1, 4 + Math.floor(p.xl / 3));
    g.msg(`Your icy skin chills ${src.name(true)}.${g.harmNote(src, d, p)}`, "white");
    g.damageMonster(src, d, p, "freeze");
    if (src.alive()) addStatus(src, "slowed", 2);
  }
  if (src.alive() && mutLevel(p, "MUT_REFLEXIVE_HEADBUTT") && oneChanceIn(3)) {
    const d = Math.max(0, rollDice(1, 3 * mutLevel(p, "MUT_HORNS") + 5) - random2(1 + src.armourClass()));
    g.msg(`You reflexively headbutt ${src.name(true)}${d > 0 ? "!" : ", but do no damage."}${g.harmNote(src, d, p)}`, "white");
    g.damageMonster(src, d, p, "headbutt");
  }
  const spiny = mutLevel(p, "MUT_SPINY");
  if (src.alive() && spiny && oneChanceIn(2)) {
    const d = Math.max(0, rollDice(1, spiny * 5) - random2(1 + Math.floor(src.armourClass() / 2)));
    if (d > 0) { g.msg(`${cap(src.name(true))} is impaled on your spines!${g.harmNote(src, d, p)}`, "white"); g.damageMonster(src, d, p, "spines"); }
  }
  const stench = mutLevel(p, "MUT_FOUL_STENCH");
  if (src.alive() && stench && random2(100) < [0, 10, 20, 40][stench]) {
    g.msg("You emit a cloud of foul miasma!", "lightgreen");
    cloudArea(g, tileX(p), tileY(p), 1, "miasma", TURN_SECONDS * (3 + stench), p, 20 + p.xl * 2);
  }
  const shadow = mutLevel(p, "MUT_FOUL_SHADOW");
  if (src.alive() && shadow && random2(100) < [0, 8, 18, 35][shadow]) {
    g.msg(`Foul flame erupts from your shadow, searing ${src.name(true)}!`, "magenta");
    g.effectBurst(src.px, src.py, 0x8020a0, 0.6, "BEAM_NEG");
    hurtActor(g, p, src, rollDice(2, 4 + Math.floor(p.xl / 3)), "BEAM_NEG", "foul flame");
  }
}

/** Damage about to be dealt to the player: the mana shield takes half (from MP). */
export function mutFilterDamage(g: Game, dmg: number): number {
  const p = g.player;
  if (dmg <= 0 || !mutLevel(p, "MUT_MANA_SHIELD") || p.mp <= 0) return dmg;
  const absorbed = Math.min(p.mp, Math.floor(dmg / 2));
  p.mp -= absorbed;
  return dmg - absorbed;
}

/** The player took damage from any source. */
export function mutPlayerDamaged(g: Game, dmg: number): void {
  const p = g.player;
  if (dmg <= 0 || !p.alive()) return;
  if ((mutLevel(p, "MUT_ICEMAIL") || mutLevel(p, "MUT_CONDENSATION_SHIELD")) && !hasStatus(p, "icemail_depleted")) {
    addStatus(p, "icemail_depleted", TURN_SECONDS * 10);
    g.msg("Your icy envelope dissipates!", "lightblue");
  }
  if (mutLevel(p, "MUT_SANGUINE_ARMOUR") && p.hp <= p.maxHp * 2 / 3) {
    if (!hasStatus(p, "sanguine_armour")) g.msg("Your blood hardens into armour!", "lightred");
    addStatus(p, "sanguine_armour", TURN_SECONDS * 3);
  }
  const pain = mutLevel(p, "MUT_POWERED_BY_PAIN");
  if (pain && random2(100) < [0, 15, 25, 35][pain]) {
    const mp = 1 + random2(pain * 2 + Math.floor(dmg / 4));
    if (p.mp < p.maxMp) { p.mp = Math.min(p.maxMp, p.mp + mp); g.msg("You focus on the pain.", "lightblue"); }
    if (pain >= 3 && oneChanceIn(3)) { addStatus(p, "might", TURN_SECONDS * 5); g.msg("You feel mighty!", "yellow"); }
  }
  const warp = mutLevel(p, "MUT_TIME_WARPED_BLOOD");
  if (warp && p.hp < p.maxHp / 2 && !hasStatus(p, "warp_cd")) {
    const allies = g.level.monsters.filter((m) => m.alive() && friendly(p, m) && g.seen.has(m.uid)).slice(0, warp * 3);
    if (allies.length) {
      for (const m of allies) addStatus(m, "hasted", TURN_SECONDS * 8);
      addStatus(p, "warp_cd", TURN_SECONDS * 20);
      g.msg("Your time-warped blood hastens your allies!", "lightblue");
    }
  }
  const spite = mutLevel(p, "MUT_SPITEFUL_BLOOD");
  if (spite && dmg >= 5 && random2(100) < spite * 6) {
    const def = pick(["vampire mosquito", "jackal"].map((n) => DATA.monsterByName.get(n)).filter((x) => !!x));
    const n = spite >= 2 ? 1 + random2(3) : 1;
    let made = 0;
    for (let i = 0; i < n && def; i++) if (g.summonAt(tileX(p), tileY(p), "hostile", def, TURN_SECONDS * 15, 2)) made++;
    if (made) g.msg("Your shed blood rises up to attack you!", "lightred");
  }
}

/** A missile is about to hit the player: slime shroud, jelly or a repulsion field may stop it. */
export function mutAbsorbsMissile(g: Game): boolean {
  const p = g.player;
  if (mutLevel(p, "MUT_JELLY_MISSILE") && oneChanceIn(5)) { g.msg("Your attached jelly absorbs the missile!", "lightgreen"); return true; }
  if (mutLevel(p, "MUT_DISTORTION_FIELD") >= 3 && oneChanceIn(3)) { g.msg("The missile is repelled by your distortion field.", "lightmagenta"); return true; }
  return false;
}

/** An attack is about to hit: the slime shroud deflects it (then needs time to regrow). */
export function mutShroudBlocks(g: Game): boolean {
  const p = g.player;
  if (!mutLevel(p, "MUT_SLIME_SHROUD") || hasStatus(p, "shroud_broken")) return false;
  addStatus(p, "shroud_broken", 15);
  g.msg("Your slimy shroud deflects the attack, then sloughs away.", "lightgreen");
  return true;
}

/** Demonic guardians by mutation level. */
const GUARDIANS = [[], ["crimson imp", "white imp", "lemure", "ufetubus", "iron imp"], ["hellwing", "red devil", "smoke demon", "orange demon"], ["blizzard demon", "green death", "balrug", "cacodemon"]];

/** Once per turn: teleportitis, passive mapping, auras and guardians. */
export function mutTurn(g: Game): void {
  const p = g.player;
  const tele = mutLevel(p, "MUT_TELEPORTITIS");
  if (tele && random2(1000) < tele * 2 && !g.visibleHostiles().length) {
    const foes = g.level.monsters.filter((m) => hostileTo(p, m) && !m.isFirewood());
    const m = pick(foes);
    const s = m && g.freeSpotNear(m.tx, m.ty, 3, true);
    if (s) { g.msg("You feel strangely unstable... and are pulled through space!", "lightmagenta"); g.effectBurst(p.px, p.py, 0x8080ff, 0.6, "teleport"); g.moveActorTo(p, s[0], s[1]); }
  }
  const map = mutLevel(p, "MUT_PASSIVE_MAPPING");
  if (map && oneChanceIn(4)) {
    const r = 5 + map * 4, l = g.level, px = tileX(p), py = tileY(p);
    for (let y = py - r; y <= py + r; y++) for (let x = px - r; x <= px + r; x++) if (l.inBounds(x, y) && (x - px) ** 2 + (y - py) ** 2 <= r * r) l.explored[l.idx(x, y)] = 1;
  }
  if (mutLevel(p, "MUT_PERSISTENT_DRAIN") && p.drainedHp > 0) p.marks.set("drain_slow", 1);
  // Acrobatics: evasion while moving or waiting (not attacking or casting).
  if (mutLevel(p, "MUT_ACROBATIC") || p.hasJewel("AMU_ACROBAT")) {
    if ((p.marks.get("acro_serial") ?? -1) === g.actSerial) addStatus(p, "acrobat", TURN_SECONDS * 1.2);
    p.marks.set("acro_serial", g.actSerial);
  }
  if (hasStatus(p, "sanguine_armour") && p.hp <= p.maxHp * 2 / 3) addStatus(p, "sanguine_armour", TURN_SECONDS * 3);
  const foes = g.visibleHostiles();
  if (mutLevel(p, "MUT_SILENCE_AURA")) for (const m of foes) if (near(m, p, 2.6)) addStatus(m, "silenced", TURN_SECONDS * 1.5);
  // Demonic guardian: help arrives when you're threatened.
  const guard = mutLevel(p, "MUT_DEMONIC_GUARDIAN");
  if (guard && foes.length && !hasStatus(p, "guardian_cd") && (p.hp < p.maxHp * 0.6 || foes.length >= 3) && oneChanceIn(3)) {
    const def = GUARDIANS[guard].map((n) => DATA.monsterByName.get(n)).find((d) => d);
    const m = def && g.summonAt(tileX(p), tileY(p), "player", def, TURN_SECONDS * (10 + guard * 5), 2);
    if (m) { g.msg(`${cap(m.name(false))} rushes to your aid!`, "lightmagenta"); addStatus(p, "guardian_cd", TURN_SECONDS * 40); }
  }
  // Rolling rampage (Armataur): rolling toward foes restores magic (and health).
  const roll = mutLevel(p, "MUT_ROLLPAGE");
  if (roll && foes.length) {
    const d = Math.min(...foes.map((m) => Math.hypot(m.px - p.px, m.py - p.py)));
    const prev = p.marks.get("roll_d") ?? d;
    if (d < prev - 0.6) {
      p.mp = Math.min(p.maxMp, p.mp + 1);
      if (roll >= 2) p.hp = Math.min(p.maxHp, p.hp + 1 + random2(2));
    }
    p.marks.set("roll_d", d);
  } else p.marks.delete("roll_d");
  // The jelly attached to you senses nearby items.
  if (mutLevel(p, "MUT_JELLY_GROWTH") && oneChanceIn(3)) senseItems(g, 8);
  // Trickster AC decays.
  if (hasStatus(p, "trickster") && oneChanceIn(2)) p.marks.set("trickster", Math.max(0, (p.marks.get("trickster") ?? 0) - 1));
  // Zot finds the short-lived quickly.
  if (mutLevel(p, "MUT_SHORT_LIFESPAN") && oneChanceIn(150)) g.spawnWanderer();
}

/** Reveal the items on the level (within `radius`, or all of them). */
export function senseItems(g: Game, radius = 999): number {
  const l = g.level, px = tileX(g.player), py = tileY(g.player);
  let n = 0;
  for (const i of l.items.keys()) {
    const x = i % l.w, y = Math.floor(i / l.w);
    if (Math.max(Math.abs(x - px), Math.abs(y - py)) > radius || l.explored[i]) continue;
    l.explored[i] = 1;
    n++;
  }
  if (n) l.dirty = true;
  return n;
}

/** Entering a level: Gnolls sense its treasure. */
export function mutOnLevelEnter(g: Game): void {
  if (mutLevel(g.player, "MUT_TREASURE_SENSE")) senseItems(g);
}

/** Exploring new squares: Humans regain HP and MP. */
export function mutOnExplore(g: Game, fresh: number): void {
  const p = g.player;
  if (!mutLevel(p, "MUT_EXPLORE_REGEN")) return;
  for (let i = 0; i < fresh; i++) {
    if (random2(210) < random2(p.maxHp)) p.hp = Math.min(p.maxHp, p.hp + 1);
    if (random2(135) < random2(Math.max(1, p.maxMp))) p.mp = Math.min(p.maxMp, p.mp + 1);
  }
}

/** A monster came into view: the initially attractive pull it in. */
export function mutOnNewMonster(g: Game, m: Monster): void {
  const p = g.player;
  const lv = mutLevel(p, "MUT_INITIALLY_ATTRACTIVE");
  if (!lv || m.team !== "hostile" || m.isFirewood() || m.stationary() || random2(3) >= lv) return;
  const s = g.freeSpotNear(tileX(p), tileY(p), 3, true);
  if (!s || Math.hypot(s[0] - m.tx, s[1] - m.ty) < 2) return;
  g.msg(`${cap(m.name(true))} is pulled toward you!`, "lightmagenta");
  g.moveActorTo(m, s[0], s[1]);
}

/** Casting a spell: ephemeral shield, demonic magic, spellclaws, trickster. */
export function mutOnCast(g: Game, level = 1, offensive = false, schools: string[] = []): void {
  const p = g.player;
  if (mutLevel(p, "MUT_EPHEMERAL_SHIELD")) addStatus(p, "ephemeral_shield", 2);
  const dm = mutLevel(p, "MUT_DEMONIC_MAGIC");
  if (dm) {
    for (const m of g.visibleHostiles()) {
      if (!near(m, p, dm >= 2 ? 3.6 : 1.9) || random2(100) >= 10 + level * 10) continue;
      if (g.willpowerResists(m, 20 + p.xl * 3)) continue;
      debuff(g, m, "paralysed", TURN_SECONDS * (1 + random2(2)), "is paralysed by your demonic magic!");
    }
  }
  if (offensive && mutLevel(p, "MUT_SPELLCLAWS")) {
    const t = g.visibleHostiles().find((m) => near(m, p, 1.8));
    if (t) g.playerMeleeHit(t);
  }
  if (mutLevel(p, "MUT_TRICKSTER") && schools.some((s) => s.trim().toLowerCase() === "hexes") && g.visibleHostiles().length) {
    p.marks.set("trickster", Math.min(4 + Math.floor(p.xl / 3), (p.marks.get("trickster") ?? 0) + 2));
    addStatus(p, "trickster", TURN_SECONDS * 10);
  }
}

/** A wand was zapped (Demonic Magic at level 3 works with wands too). */
export function mutOnZap(g: Game): void {
  if (mutLevel(g.player, "MUT_DEMONIC_MAGIC") >= 3) mutOnCast(g, 3);
}

/** A monster died. */
export function mutOnKill(g: Game, m: Monster, byUs: boolean): void {
  const p = g.player;
  const inView = g.seen.has(m.uid) || g.level.los(tileX(p), tileY(p), m.tx, m.ty);
  if (!inView || m.summonedFor > 0) return;
  const pbd = mutLevel(p, "MUT_POWERED_BY_DEATH");
  if (pbd && byUs) {
    p.marks.set("powered_by_death", Math.min(pbd * 3, (p.marks.get("powered_by_death") ?? 0) + pbd));
    addStatus(p, "powered_by_death", TURN_SECONDS * 5);
  }
  if (!byUs || m.team === "player") return;
  const feed = mutLevel(p, "MUT_FEED_OFF_SUFFERING");
  if (feed && (hasStatus(m, "poison") || hasStatus(m, "weak")) && xChanceInY(1 + feed, 4)) {
    const amt = () => feed + random2(1 + Math.floor(m.def.hd / 3));
    p.hp = Math.min(p.maxHp, p.hp + amt());
    p.mp = Math.min(p.maxMp, p.mp + amt());
    g.msg(`You siphon power from ${m.name(true)}'s fading life.`, "lightgreen");
  }
  if (mutLevel(p, "MUT_DEVOUR_ON_KILL") && living(m) && oneChanceIn(2)) p.hp = Math.min(p.maxHp, p.hp + 1 + random2avg(1 + p.xl, 3));
  if (mutLevel(p, "MUT_MNEMOPHAGE") && m.def.exp > 0 && oneChanceIn(2)) {
    const n = p.marks.get("memories") ?? 0;
    if (n < 3) { p.marks.set("memories", n + 1); g.msg(`You harvest a memory from ${m.name(true)}.`, "lightcyan"); }
  }
  // Hidden genetic potential (or defects) surface as you gain experience.
  const evo = mutLevel(p, "MUT_EVOLUTION"), devo = mutLevel(p, "MUT_DEVOLUTION");
  if (evo && oneChanceIn(40 / evo) && mutate(g, randomMutation(p, "good"))) deleteMutation(g, "MUT_EVOLUTION", true);
  if (devo && oneChanceIn(40 / devo) && mutate(g, randomMutation(p, "bad"))) deleteMutation(g, "MUT_DEVOLUTION", true);
  if (mutLevel(p, "MUT_MAKHLEB_MARK_CELEBRANT") && oneChanceIn(4)) {
    p.hp = Math.min(p.maxHp, p.hp + 2 + random2(1 + Math.floor(m.def.hd / 2)));
    p.mp = Math.min(p.maxMp, p.mp + 1 + random2(3));
  }
  if (mutLevel(p, "MUT_MAKHLEB_MARK_FANATIC")) {
    p.marks.set("fanatic", Math.min(5, (p.marks.get("fanatic") ?? 0) + 1));
    addStatus(p, "fanatic", TURN_SECONDS * 15);
  }
}

/** After drinking a potion: double healing, drunken brawling, efficient metabolism, potion fungus. */
export function mutOnPotion(g: Game, sub: string, hp0: number, mp0: number, before: Map<string, number>): void {
  const p = g.player;
  if (mutLevel(p, "MUT_DOUBLE_POTION_HEAL")) {
    if (p.hp > hp0) p.hp = Math.min(p.maxHp, p.hp + (p.hp - hp0));
    if (p.mp > mp0) p.mp = Math.min(p.maxMp, p.mp + (p.mp - mp0));
  }
  if (mutLevel(p, "MUT_EFFICIENT_METABOLISM")) {
    for (const [k, v] of p.status) if (k !== "poison" && v > (before.get(k) ?? 0) + 0.01) p.status.set(k, v + (v - (before.get(k) ?? 0)));
  }
  if (mutLevel(p, "MUT_DRUNKEN_BRAWLING") && (sub === "POT_HEAL_WOUNDS" || sub === "POT_CURING")) {
    const foes = g.visibleHostiles().filter((m) => near(m, p, 1.8));
    if (foes.length) g.msg("You lash out drunkenly at everything around you!", "yellow");
    for (const m of foes) if (m.alive()) g.playerMeleeHit(m, false, { noStab: true });
  }
  if (mutLevel(p, "MUT_POTION_FUNGUS")) {
    const gained = [...p.status.keys()].filter((k) => k !== "poison" && !before.has(k));
    const others = g.level.monsters.filter((m) => m.alive() && near(m, p, 3) && g.seen.has(m.uid));
    if (others.length && (gained.length || p.hp > hp0)) {
      g.msg("Spores carry the potion's effect to those nearby!", "lightgreen");
      for (const m of others) {
        if (p.hp > hp0) m.hp = Math.min(m.maxHp, m.hp + (p.hp - hp0));
        for (const k of gained) addStatus(m, k, p.status.get(k) ?? TURN_SECONDS * 5);
      }
    }
  }
}

/** Reading a scroll: booming voices carry. */
export function mutOnRead(g: Game): void {
  const p = g.player;
  if (mutLevel(p, "MUT_BOOMING_VOICE") && g.visibleHostiles().length) {
    g.msg("You read the scroll incredibly loudly!", "yellow");
    g.noise(tileX(p), tileY(p), 20);
  }
}

/** The player translocated from (fx, fy): spatial entanglement drags a monster along. */
export function mutOnTranslocate(g: Game, fx: number, fy: number): void {
  const p = g.player;
  if (!mutLevel(p, "MUT_SPATIAL_ENTANGLEMENT") || !oneChanceIn(2)) return;
  const m = pick(g.level.monsters.filter((x) => x.alive() && x.team === "hostile" && !x.stationary() && Math.max(Math.abs(x.tx - fx), Math.abs(x.ty - fy)) <= 2));
  const s = m && g.freeSpotNear(tileX(p), tileY(p), 2, true);
  if (!m || !s) return;
  g.moveActorTo(m, s[0], s[1]);
  g.msg(`${cap(m.name(true))} is pulled along with you!`, "lightmagenta");
}

/** Felid extra lives: returns true if a life was spent and you were restored. */
export function mutCheatDeath(g: Game): boolean {
  const p = g.player;
  if (!mutLevel(p, "MUT_MULTILIVED") || lives(p) <= 0) return false;
  p.marks.set("lives", lives(p) - 1);
  // A Felid loses a level's worth of experience on each death.
  p.xp = Math.floor(p.xp * 0.8);
  p.hp = p.maxHp;
  p.mp = p.maxMp;
  for (const k of [...p.status.keys()]) p.status.delete(k);
  const s = g.level.randomFloor((x, y) => !g.level.monsterAt(x, y) && Math.hypot(x - p.px, y - p.py) > 10);
  if (s) g.moveActorTo(p, s[0], s[1]);
  g.msg(`You die... but your next life begins! (${lives(p)} extra ${lives(p) === 1 ? "life" : "lives"} left)`, "yellow");
  return true;
}

/** Felids gain an extra life every three levels (to a maximum of two). */
export function mutOnLevelUp(p: Player): string[] {
  if (!mutLevel(p, "MUT_MULTILIVED") || p.xl % 3 !== 0 || lives(p) >= 2 || (p.marks.get("life_xl") ?? 0) >= p.xl) return [];
  p.marks.set("lives", lives(p) + 1);
  p.marks.set("life_xl", p.xl);
  return ["Extra life!"];
}

/** Descriptions for the character sheet. */
export function mutationLines(p: Player): string[] {
  const out = Object.entries(p.mutations).filter(([, lv]) => lv > 0).map(([id, lv]) => {
    const d = mutDef(id);
    const text = d?.have[Math.min(lv, d.have.length) - 1] ?? id;
    return (p.permMutations[id] ? "[permanent] " : "") + text;
  });
  if (mutLevel(p, "MUT_MULTILIVED")) out.push(`You have ${lives(p)} extra ${lives(p) === 1 ? "life" : "lives"}.`);
  if (mutLevel(p, "MUT_MNEMOPHAGE")) out.push(`You hold ${p.marks.get("memories") ?? 0} harvested ${(p.marks.get("memories") ?? 0) === 1 ? "memory" : "memories"}.`);
  return out;
}
