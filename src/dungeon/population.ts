import { DATA, type MonsterDef, type PopEntry } from "../data";
import { coinflip, oneChanceIn, rand, random2, randomRange, weighted, xChanceInY } from "../rng";

// ---------------------------------------------------------------------------
// Dungeon layout plan
// ---------------------------------------------------------------------------

export interface BranchPlan {
  id: string;
  parent: string | null;
  entryDepth: number;
  levels: number;
  rune?: string;
  gem?: string;
  runesToEnter: number;
  /** Timed portal branches (Crawl's portal vaults): in Hardcore Mode the entrance closes after `secs` seconds spent on its level. */
  portal?: { secs: number; label: string; colour: number; noise: string; toll?: number };
  /** The dungeon's mysteries (game/mysteries.ts), kept on the Dungeon's plan. */
  lore?: unknown;
  /** Label of the gate leading here (Hell, Pandemonium, the Abyss). */
  gate?: string;
  /** Where you return to when leaving (set when the entrance is placed, or when you're banished). */
  returnX?: number;
  returnY?: number;
}

export interface PortalDef {
  branch: string;
  where: [string, number, number][];
  chance: number;
  /** Seconds the portal stays open in Hardcore Mode while you're on its level (0 = permanent). */
  secs: number;
  label: string;
  noise: string;
  colour: number;
}

/** Portal branches with Crawl 0.34's entry depths (des/portals/*.des), approximately. */
export const PORTALS: PortalDef[] = [
  { branch: "BRANCH_SEWER", where: [["BRANCH_DUNGEON", 3, 6]], chance: 0.6, secs: 200, label: "glowing drain", noise: "You hear the sound of rushing water.", colour: 0x60c0a0 },
  { branch: "BRANCH_OSSUARY", where: [["BRANCH_DUNGEON", 4, 8]], chance: 0.5, secs: 220, label: "sand-covered staircase", noise: "You hear the hiss of flowing sand.", colour: 0xd0c080 },
  { branch: "BRANCH_BAZAAR", where: [["BRANCH_DUNGEON", 5, 13]], chance: 0.5, secs: 180, label: "gateway to a bazaar", noise: "You hear coins being counted.", colour: 0xffd700 },
  { branch: "BRANCH_BAILEY", where: [["BRANCH_DUNGEON", 7, 11]], chance: 0.5, secs: 220, label: "flagged portal", noise: "You hear the distant clang of armour.", colour: 0xff6040 },
  { branch: "BRANCH_GAUNTLET", where: [["BRANCH_DUNGEON", 7, 12], ["BRANCH_LAIR", 1, 4]], chance: 0.4, secs: 240, label: "gate leading to a gauntlet", noise: "You hear the clanging of chains.", colour: 0x80b0b0 },
  { branch: "BRANCH_ICE_CAVE", where: [["BRANCH_DUNGEON", 10, 14]], chance: 0.45, secs: 220, label: "frozen archway", noise: "You feel a wave of frost pass over you.", colour: 0x80e0ff },
  { branch: "BRANCH_VOLCANO", where: [["BRANCH_DUNGEON", 10, 14], ["BRANCH_LAIR", 2, 5]], chance: 0.45, secs: 220, label: "dark tunnel", noise: "You smell sulphur.", colour: 0xff5010 },
  { branch: "BRANCH_LABYRINTH", where: [["BRANCH_DUNGEON", 10, 14]], chance: 0.4, secs: 240, label: "labyrinth entrance", noise: "You hear a distant bellow.", colour: 0xc0a060 },
  { branch: "BRANCH_TROVE", where: [["BRANCH_DUNGEON", 9, 14], ["BRANCH_DEPTHS", 1, 3]], chance: 0.35, secs: 220, label: "portal to a secret trove of treasure", noise: "You hear a distant chime.", colour: 0x6080ff },
  { branch: "BRANCH_WIZLAB", where: [["BRANCH_DUNGEON", 11, 14], ["BRANCH_DEPTHS", 1, 3]], chance: 0.35, secs: 240, label: "magical portal", noise: "You hear a strange sound of power.", colour: 0xc060ff },
  { branch: "BRANCH_DESOLATION", where: [["BRANCH_ELF", 1, 2], ["BRANCH_DEPTHS", 1, 3]], chance: 0.35, secs: 240, label: "crumbling gateway", noise: "You hear a lonely wind.", colour: 0xe0e0e0 },
  { branch: "BRANCH_NECROPOLIS", where: [["BRANCH_CRYPT", 1, 2], ["BRANCH_DEPTHS", 1, 3]], chance: 0.4, secs: 240, label: "phantasmal passage", noise: "You hear distant wailing.", colour: 0xa080ff },
  { branch: "BRANCH_ZIGGURAT", where: [["BRANCH_DEPTHS", 1, 4]], chance: 0.8, secs: 0, label: "gateway to a ziggurat", noise: "", colour: 0xff60ff },
];

/** Pandemonium's demon lords and their runes. */
export const PAN_LORDS: { id: string; tag: string; rune: string; colour: number }[] = [
  { id: "MONS_MNOLEG", tag: "uniq_mnoleg", rune: "glowing", colour: 0xc0ff60 },
  { id: "MONS_LOM_LOBON", tag: "uniq_lom_lobon", rune: "magical", colour: 0x60a0ff },
  { id: "MONS_CEREBOV", tag: "uniq_cerebov", rune: "fiery", colour: 0xff4010 },
  { id: "MONS_GLOORX_VLOQ", tag: "uniq_gloorx_vloq", rune: "dark", colour: 0x404060 },
];

/** Lords guarding the runes at the bottom of each Hell. */
export const HELL_LORDS: Record<string, string> = {
  BRANCH_DIS: "MONS_DISPATER", BRANCH_GEHENNA: "MONS_ASMODEUS", BRANCH_COCYTUS: "MONS_ANTAEUS", BRANCH_TARTARUS: "MONS_ERESHKIGAL",
};

export const RUNES: Record<string, { name: string; colour: number }> = {
  BRANCH_SWAMP: { name: "decaying", colour: 0x8b6914 },
  BRANCH_SHOALS: { name: "barnacled", colour: 0x30a0a0 },
  BRANCH_SNAKE: { name: "serpentine", colour: 0x60f060 },
  BRANCH_SPIDER: { name: "gossamer", colour: 0xd0d0d0 },
  BRANCH_SLIME: { name: "slimy", colour: 0x30a030 },
  BRANCH_VAULTS: { name: "silver", colour: 0xe0e0ff },
  BRANCH_TOMB: { name: "golden", colour: 0xffd700 },
  BRANCH_DIS: { name: "iron", colour: 0x8090a8 },
  BRANCH_GEHENNA: { name: "obsidian", colour: 0x502020 },
  BRANCH_COCYTUS: { name: "icy", colour: 0x90e0ff },
  BRANCH_TARTARUS: { name: "bone", colour: 0xe8e0c8 },
  BRANCH_ABYSS: { name: "abyssal", colour: 0x9040ff },
};

export const GEMS: Record<string, string> = {
  BRANCH_DUNGEON: "smoky", BRANCH_ELF: "shimmering", BRANCH_LAIR: "earthy", BRANCH_SWAMP: "mossy",
  BRANCH_SHOALS: "azure", BRANCH_SNAKE: "jade", BRANCH_SPIDER: "milky-white", BRANCH_SLIME: "starry",
  BRANCH_VAULTS: "shining", BRANCH_CRYPT: "ivory", BRANCH_TOMB: "sanguine", BRANCH_DEPTHS: "midnight",
  BRANCH_ZOT: "prismatic",
};

const PLAYABLE = ["BRANCH_DUNGEON", "BRANCH_TEMPLE", "BRANCH_ORC", "BRANCH_ELF", "BRANCH_LAIR", "BRANCH_SWAMP",
  "BRANCH_SHOALS", "BRANCH_SNAKE", "BRANCH_SPIDER", "BRANCH_SLIME", "BRANCH_VAULTS", "BRANCH_CRYPT",
  "BRANCH_TOMB", "BRANCH_DEPTHS", "BRANCH_ZOT"];

export type DungeonPlan = Map<string, BranchPlan>;

export function planDungeon(): DungeonPlan {
  const plan: DungeonPlan = new Map();
  const lairPair = coinflip() ? "BRANCH_SWAMP" : "BRANCH_SHOALS";
  const lairPair2 = coinflip() ? "BRANCH_SNAKE" : "BRANCH_SPIDER";
  for (const id of PLAYABLE) {
    const b = DATA.branches[id];
    if (!b) continue;
    if ((id === "BRANCH_SWAMP" || id === "BRANCH_SHOALS") && id !== lairPair) continue;
    if ((id === "BRANCH_SNAKE" || id === "BRANCH_SPIDER") && id !== lairPair2) continue;
    const parent = id === "BRANCH_DUNGEON" ? null : b.parent;
    let entry = 0;
    if (parent) {
      const pb = DATA.branches[parent];
      const maxD = Math.min(b.maxDepth, pb?.depth ?? b.maxDepth);
      entry = randomRange(Math.max(1, b.minDepth), Math.max(1, maxD));
    }
    plan.set(id, {
      id, parent, entryDepth: entry, levels: Math.max(1, b.depth),
      rune: RUNES[id]?.name, gem: GEMS[id], runesToEnter: id === "BRANCH_ZOT" ? 3 : 0,
    });
  }
  // Hell, Pandemonium and the Abyss all open from the Depths.
  const depths = plan.get("BRANCH_DEPTHS");
  if (depths) {
    const gates: [string, number, string][] = [
      ["BRANCH_VESTIBULE", depths.levels, "gateway to Hell"],
      ["BRANCH_PANDEMONIUM", randomRange(1, depths.levels), "gate to Pandemonium"],
      ["BRANCH_ABYSS", randomRange(1, depths.levels), "one-way gate to the infinite horrors of the Abyss"],
    ];
    for (const [id, entry, gate] of gates) {
      if (!DATA.branches[id]) continue;
      plan.set(id, { id, parent: "BRANCH_DEPTHS", entryDepth: entry, levels: id === "BRANCH_PANDEMONIUM" ? 99 : Math.max(1, DATA.branches[id].depth), runesToEnter: 0, gate, rune: RUNES[id]?.name });
    }
    for (const id of ["BRANCH_DIS", "BRANCH_GEHENNA", "BRANCH_COCYTUS", "BRANCH_TARTARUS"]) {
      if (DATA.branches[id]) plan.set(id, { id, parent: "BRANCH_VESTIBULE", entryDepth: 1, levels: 7, rune: RUNES[id]?.name, runesToEnter: 0, gate: `gateway to ${DATA.branches[id].longName}` });
    }
  }
  // Timed portals
  for (const p of PORTALS) {
    if (!DATA.branches[p.branch] || rand() >= p.chance) continue;
    const opts = p.where.filter(([b]) => plan.has(b));
    if (!opts.length) continue;
    const [parent, lo, hi] = opts[random2(opts.length)];
    const maxD = plan.get(parent)!.levels;
    plan.set(p.branch, {
      id: p.branch, parent, entryDepth: Math.min(maxD, randomRange(lo, hi)), levels: p.branch === "BRANCH_ZIGGURAT" ? 27 : 1, runesToEnter: 0,
      portal: { secs: p.secs, label: p.label, colour: p.colour, noise: p.noise, toll: p.branch === "BRANCH_TROVE" ? 300 + random2(5) * 100 : undefined },
    });
  }
  return plan;
}

/** Hell, Pandemonium, the Abyss and the portal branches. */
export function isExtendedBranch(id: string): boolean {
  return !PLAYABLE.includes(id);
}

export function branchName(id: string): string {
  return DATA.branches[id]?.shortName ?? id;
}

export function placeName(branch: string, depth: number): string {
  const b = DATA.branches[branch];
  if (!b) return `${branch}:${depth}`;
  return b.depth > 1 ? `${b.abbrev}:${depth}` : b.abbrev;
}

export function absDepth(branch: string, depth: number): number {
  const b = DATA.branches[branch];
  return (b?.absDepth ?? 0) + depth - 1;
}

// ---------------------------------------------------------------------------
// Monster population (mon-pick-data.h + random-pick.h)
// ---------------------------------------------------------------------------

/** random_picker::rarity_at */
export function rarityAt(p: PopEntry, depth: number): number {
  if (depth < p.min || depth > p.max) return 0;
  const rar = p.rarity * 2520;
  let len = p.max - p.min;
  switch (p.shape) {
    case "FLAT": return rar;
    case "SEMI":
      len = len ? len * 2 : 2;
      return Math.floor((rar * (len - Math.abs(p.min + p.max - 2 * depth))) / len);
    case "PEAK":
      len += 2;
      return Math.floor((rar * (len - Math.abs(p.min + p.max - 2 * depth))) / len);
    case "RISE": return Math.floor((rar * (depth - p.min + 1)) / (len + 1));
    case "FALL": return Math.floor((rar * (p.max - depth + 1)) / (len + 1));
    default: return rar;
  }
}

export function pickMonster(branch: string, depth: number, allowOod = true): MonsterDef | undefined {
  const b = DATA.branches[branch];
  let pop = b?.population ?? [];
  let d = depth;
  // Branches without their own monsters (bazaars, troves, ziggurats...) use the Dungeon or Depths at the same absolute depth.
  if (!pop.length) {
    const abs = absDepth(branch, depth) + 1;
    const deep = abs > 15 && (DATA.branches.BRANCH_DEPTHS?.population?.length ?? 0) > 0;
    pop = (deep ? DATA.branches.BRANCH_DEPTHS.population : DATA.branches.BRANCH_DUNGEON.population) ?? [];
    d = deep ? Math.min(4, abs - 15) : Math.min(15, abs);
  }
  // Out-of-depth roll (crawl: _get_monster_level fuzz)
  if (allowOod && oneChanceIn(20)) d += 1 + random2(3);
  const maxD = Math.max(...pop.map((p) => p.max));
  d = Math.min(d, maxD);
  const entries = pop
    .map((p) => [p.mon, rarityAt(p, d)] as const)
    .filter(([m, r]) => r > 0 && DATA.monsters[m] && !DATA.monsters[m].unique);
  if (!entries.length) {
    const fallback = pop.filter((p) => DATA.monsters[p.mon]);
    return fallback.length ? DATA.monsters[fallback[random2(fallback.length)].mon] : undefined;
  }
  const id = weighted(entries);
  return id ? DATA.monsters[id] : undefined;
}

/** Simplified band table (mon-place.cc BAND_*). Returns companions. */
export function bandFor(def: MonsterDef, depth: number): MonsterDef[] {
  const n = def.name;
  const M = (name: string) => DATA.monsterByName.get(name);
  const out: (MonsterDef | undefined)[] = [];
  const many = (name: string, lo: number, hi: number) => {
    const c = randomRange(lo, hi);
    for (let i = 0; i < c; i++) out.push(M(name));
  };
  if (n === "jackal") many("jackal", 1, 3);
  else if (n === "gnoll" && xChanceInY(depth + 2, 10)) many("gnoll", 1, 2);
  else if (n === "gnoll sergeant") { many("gnoll", 2, 3); if (coinflip()) out.push(M("gnoll shaman")); }
  else if (n === "orc warrior" || n === "orc knight") { many("orc", 2, 4); if (coinflip()) out.push(M("orc priest")); }
  else if (n === "orc priest" || n === "orc wizard") many("orc", 1, 3);
  else if (n === "orc warlord") { many("orc warrior", 2, 3); many("orc", 2, 4); out.push(M("orc high priest")); }
  else if (n === "kobold" && coinflip()) many("kobold", 1, 2);
  else if (n === "kobold brigand") many("kobold", 1, 3);
  else if (n === "hell hound" || n === "wolf" || n === "warg" || n === "hound") many(n, 1, 3);
  else if (n === "killer bee" || n === "hornet") many(n, 2, 4);
  else if (n === "ugly thing" || n === "very ugly thing") many("ugly thing", 0, 2);
  else if (n === "centaur warrior" || n === "yaktaur") many(n, 0, 2);
  else if (n.startsWith("deep elf") && n !== "deep elf annihilator") { if (coinflip()) out.push(M("deep elf knight")); if (coinflip()) out.push(M("deep elf archer")); }
  else if (n === "goblin" && oneChanceIn(3)) many("goblin", 1, 2);
  else if (n === "rat" && oneChanceIn(3)) many("rat", 1, 2);
  else if (n === "vampire mosquito") many(n, 1, 2);
  else if (n === "salamander" || n === "salamander mystic") many("salamander", 1, 2);
  else if (n === "naga warrior" || n === "naga mage") many("naga", 1, 2);
  else if (n === "merfolk impaler" || n === "merfolk javelineer") many("merfolk", 1, 2);
  else if (n === "spider" || n === "jumping spider") many(n, 0, 2);
  else if (n === "draconian knight" || n === "draconian scorcher" || n === "draconian stormcaller") many("draconian", 1, 3);
  return out.filter((x): x is MonsterDef => !!x);
}
