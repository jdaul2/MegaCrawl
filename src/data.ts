import type { Clips } from "./game/voiced";
// Typed access to the JSON extracted from DCSS 0.34 by tools/extract.py.

export interface MonAttack { type: string; damage: number; flavour: string | null }
export interface MonsterDef {
  id: string; name: string; glyph: string; colour: string;
  hd: number; hp10x: number; ac: number; ev: number; will: number; willPerHd: boolean;
  exp: number; speed: number; energy: Record<string, number>;
  attacks: MonAttack[]; flags: string[]; resists: Record<string, number>;
  holiness: string[]; intelligence: string; size: string; shape: string;
  uses: string; spells: string | null; habitat: string; genus: string | null;
  shout: string | null; unique: boolean;
}
export interface SpellDef {
  id: string; name: string; schools: string[]; flags: string[]; level: number;
  powerCap: number; minRange: number; maxRange: number; zap?: string;
  /** How loud casting it is, where that isn't the usual (game.ts finishCast). */
  noise?: number;
}
export interface Calc { k: string; n?: number; add?: number; mn?: number; md?: number }
export interface ZapDef {
  id: string; name: string; pdam: Calc | null; phit: Calc | null; mdam: Calc | null; mhit: Calc | null;
  colour: string; ench: boolean; flavour: string; beam: boolean; explode: boolean;
}
export interface MonSpellSlot { spell: string; freq: number; flags: string[] }
export interface PopEntry { min: number; max: number; rarity: number; shape: string; mon: string }
export interface BranchDef {
  id: string; parent: string; minDepth: number; maxDepth: number; depth: number; absDepth: number;
  flags: string[]; shortName: string; longName: string; abbrev: string;
  floorColour: string; rockColour: string; population?: PopEntry[];
}
export interface WeaponDef {
  id: string; name: string; dam: number; hit: number; speed: number; skill: string;
  min2h: string; min1h: string; damType: string; commonness: number; acquire: number; price: number;
  brands: [string, number][];
}
export interface ArmourDef {
  id: string; name: string; ac: number; ev: number; price: number; slot: string;
  fitMin: string; fitMax: string; mundane: boolean; acquire: number; egos: [string, number][]; flags: string[];
}
export interface ItemsData {
  classWeights: Record<string, number>;
  weapons: Record<string, WeaponDef>;
  armour: Record<string, ArmourDef>;
  staves: Record<string, { id: string; name: string; skill: string; damMult: number; ac: string; flavour: string }>;
  missiles: Record<string, { id: string; name: string; dam: number; mulch: number; price: number }>;
  potions: Record<string, { id: string; name: string; weight: number }>;
  scrolls: Record<string, { id: string; name: string; weight: number }>;
  wands: Record<string, { id: string; name: string; weight: number }>;
  jewellery: Record<string, { id: string; name: string; kind: "ring" | "amulet" }>;
  misc: Record<string, { id: string; name: string }>;
  talismans: Record<string, { id: string; name: string }>;
  books: Record<string, { id: string; name: string; spells: string[] }>;
  armourEgoNames: Record<string, string>;
}
/** How a value of a form grows with Shapeshifting skill, from its minimum to its maximum (Crawl's FormScaling). */
export type FormScaling = number | { base?: number; scaling?: number; xl_based?: boolean };
/** A shape you take, from Crawl's dat/forms (tools/extract_forms.py). */
export interface FormDef {
  enum: string; short_name?: string; long_name?: string; description?: string; talisman?: string;
  skill?: { min: number; max: number }; melds?: string[]; resists?: Record<string, number>; str?: number; dex?: number; size?: string;
  hp_mod?: number; hp_skill_penalty_mult?: number; ac?: FormScaling; ev?: FormScaling; body_ac_mult?: FormScaling; unarmed?: FormScaling;
  unarmed_name?: string; unarmed_verbs?: string[]; unarmed_brand?: string; unarmed_colour?: string; offhand_punch?: boolean;
  can_fly?: boolean; can_swim?: boolean; can_cast?: boolean; move_speed?: number; equivalent_mons?: string; holiness?: string;
  fakemuts?: string[]; badmuts?: string[]; special_damage?: unknown; special_damage_name?: string; hand_name?: string;
}
export interface SpeciesDef {
  id: string; name: string; difficulty: string; aptitudes: Record<string, number | boolean>;
  str: number; int: number; dex: number; size: string; levelupStats: string[] | null; recommendedJobs: string[];
  /** Innate mutations by XL ({"1": {"MUT_CLAWS": 1}}), and per Draconian colour. */
  mutations?: Record<string, Record<string, number>>;
  draconianMutations?: Record<string, Record<string, Record<string, number>>>;
}
export interface JobDef {
  id: string; name: string; category: string; str: number; int: number; dex: number;
  equipment: string[]; weaponChoice: string; skills: Record<string, number>; spells: string[];
}
export interface UnrandDef {
  name: string; obj?: string; plus?: string; colour?: string; brand?: string; bool?: string; type?: string;
  inscrip?: string; props?: Record<string, string>;
}
export interface VaultDef {
  name: string; map: string[]; depth: string | null; file: string; tags: string[];
  orient?: string; weight?: string; chance?: string; place?: string; lua?: boolean;
  mons?: string[]; item?: string[]; subst?: string[]; nsubst?: string[]; shuffle?: string[];
  kfeat?: string[]; kmons?: string[]; kitem?: string[]; kmask?: string[]; clear?: string[];
}

export interface GameData {
  monsters: Record<string, MonsterDef>;
  monsterByName: Map<string, MonsterDef>;
  spells: Record<string, SpellDef>;
  spellByName: Map<string, SpellDef>;
  zaps: Record<string, ZapDef>;
  monSpells: Record<string, MonSpellSlot[]>;
  branchOrder: string[];
  branches: Record<string, BranchDef>;
  items: ItemsData;
  species: Record<string, SpeciesDef>;
  jobs: Record<string, JobDef>;
  unrands: UnrandDef[];
  descriptions: Record<string, string>;
  vaults: VaultDef[];
  mutations: Record<string, MutationDef>;
  /** What named characters say, by situation ("" for any), from Crawl. */
  speech: Record<string, Record<string, string[]>>;
  /** What has been recorded of what creatures say. */
  voices: Clips;
  forms: Record<string, FormDef>;
}

/** A mutation from Crawl's mutation-data.h. */
export interface MutationDef {
  id: string;
  /** Random-pick weight (0 = never picked at random). */
  weight: number;
  levels: number;
  flags: string[];
  name: string;
  /** Description at each level, and messages on gaining / losing each level. */
  have: string[];
  gain: string[];
  lose: string[];
}

export let DATA: GameData;

type Fetcher = (name: string) => Promise<unknown>;

const browserFetch: Fetcher = async (name) => {
  const res = await fetch(`./data/${name}.json`);
  if (!res.ok) throw new Error(`Failed to load data/${name}.json (${res.status}). Run "npm run extract".`);
  return res.json();
};

export async function loadData(progress?: (msg: string) => void, fetcher: Fetcher = browserFetch): Promise<GameData> {
  const step = async <T>(n: string) => {
    progress?.(`Loading ${n}...`);
    return (await fetcher(n)) as T;
  };
  const [monsters, spells, zaps, monSpells, branches, items, species, jobs, unrands, descriptions, vaults, mutations, speech, voices, forms] =
    await Promise.all([
      step<Record<string, MonsterDef>>("monsters"),
      step<Record<string, SpellDef>>("spells"),
      step<Record<string, ZapDef>>("zaps"),
      step<Record<string, MonSpellSlot[]>>("monspells"),
      step<{ order: string[]; branches: Record<string, BranchDef> }>("branches"),
      step<ItemsData>("items"),
      step<Record<string, SpeciesDef>>("species"),
      step<Record<string, JobDef>>("jobs"),
      step<UnrandDef[]>("unrands"),
      step<Record<string, string>>("descriptions"),
      step<VaultDef[]>("vaults"),
      step<Record<string, MutationDef>>("mutations"),
      step<GameData["speech"]>("speech"),
      step<GameData["voices"]>("voices"),
      step<Record<string, FormDef>>("forms"),
    ]);
  // Not one of Crawl's: the graveyard's word opens it up (ui/graves.ts), but it is the same for everybody once chosen.
  jobs.JOB_GRAVEDIGGER ??= {
    id: "JOB_GRAVEDIGGER", name: "Gravedigger", category: "Adventurer", str: 5, int: 3, dex: 4,
    equipment: ["leather armour", "cloak", "wand of digging charges:4", "scroll of revelation"], weaponChoice: "plain",
    skills: { fighting: 2, armour: 1, weapon: 2, spellcasting: 1, necromancy: 2 }, spells: ["SPELL_GRAVE_CLAW", "SPELL_ANIMATE_DEAD"],
  };
  // Not one of Crawl's either: the top of a tower, where those who escape with the Orb find themselves (game/finale.ts).
  branches.branches.BRANCH_ROOF ??= {
    id: "BRANCH_ROOF", parent: "NUM_BRANCHES", minDepth: -1, maxDepth: -1, depth: 1, absDepth: 0, flags: ["no_x_level_travel", "no_items", "fully_map"],
    shortName: "Tower", longName: "the top of a tower", abbrev: "Tower", floorColour: "lightgrey", rockColour: "darkgrey", population: [],
  } as BranchDef;
  // Not one of Crawl's: a lock opened without its key (spellbook_b.ts), in two books.
  spells.SPELL_PICK_LOCK ??= {
    id: "SPELL_PICK_LOCK", name: "Pick Lock", schools: ["forgecraft", "translocation"], flags: ["not_self"], level: 5, powerCap: 100, minRange: 2, maxRange: 2, noise: 1,
  };
  for (const b of ["BOOK_METALWORKING", "BOOK_BURGLARY"]) {
    const book = items.books[b];
    if (book && !book.spells.includes("SPELL_PICK_LOCK")) book.spells.push("SPELL_PICK_LOCK");
  }
  descriptions["pick lock spell"] ??= "Coaxes the workings of a nearby lock to turn as though the right key were in it. A locked door or chest within a couple of paces of the caster falls open at once, with barely a click.";
  const monsterByName = new Map<string, MonsterDef>();
  for (const m of Object.values(monsters)) monsterByName.set(m.name.toLowerCase(), m);
  const spellByName = new Map<string, SpellDef>();
  for (const s of Object.values(spells)) spellByName.set(s.name.toLowerCase(), s);
  DATA = {
    monsters, monsterByName, spells, spellByName, zaps, monSpells,
    branchOrder: branches.order, branches: branches.branches, items, species, jobs, unrands, descriptions, vaults, mutations, speech, voices, forms,
  };
  return DATA;
}

export function describe(key: string): string | undefined {
  return DATA.descriptions[key.toLowerCase()];
}
