import { effectLines } from "./effects";
import { DATA, describe } from "../data";
import {
  coinflip, oneChanceIn, pick, random2, random2avg, randomRange, rollDice, shuffle, weighted, xChanceInY,
} from "../rng";
import { curseLabel } from "./curses";

export type ItemClass =
  | "weapon" | "armour" | "missile" | "potion" | "scroll" | "wand" | "jewellery" | "staff"
  | "book" | "misc" | "talisman" | "gold" | "gem" | "rune" | "orb" | "key";

export interface Artefact {
  name: string;
  props: Record<string, number>;
  bools: string[];
  unrand: boolean;
}

export interface Item {
  uid: number;
  cls: ItemClass;
  sub: string;
  quantity: number;
  plus: number;
  brand?: string;
  charges?: number;
  spells?: string[];
  art?: Artefact;
  /** Display colour override (runes/gems etc.). */
  colour?: number;
  /** Bound by Ashenzari: can't be removed; boosts the curses' skills. */
  cursed?: boolean;
  curses?: string[];
  /** It has been worn or wielded: something you'd miss (see setpieces.ts). */
  used?: 1;
  /** You put it down yourself: it isn't picked up again unless you ask for it. */
  dropped?: boolean;
  /** A bot began with it (see bot.ts). */
  kit?: boolean;
  /** What it is called instead of its kind, without being an artefact: the Forgewright's mace is a "hammer". */
  title?: string;
}

let nextUid = 1;
/** Item uid counter (saved with the game so uids stay unique after loading). */
export const itemUids = { get: (): number => nextUid, set: (n: number): void => { nextUid = n; } };
/** Item generation modifiers set from the player when a level is built (Lucky). */
export const genMods = { artLuck: 1 };

export function newItem(cls: ItemClass, sub: string, quantity = 1, plus = 0): Item {
  return { uid: nextUid++, cls, sub, quantity, plus };
}

// ---------------------------------------------------------------------------
// Unidentified appearances (randomised per game, as in Crawl)
// ---------------------------------------------------------------------------

const POTION_COLOURS = [
  "clear", "blue", "black", "silvery", "cyan", "purple", "orange", "inky", "red", "yellow", "green",
  "brown", "ruby", "white", "emerald", "grey", "pink", "coppery", "golden", "dark", "puce",
  "amethyst", "sapphire",
];
const POTION_ADJ = ["bubbling", "fuming", "fizzy", "viscous", "lumpy", "smoky", "glowing", "sedimented",
  "metallic", "murky", "gluggy", "oily", "slimy", "emulsified", ""];
const WAND_MATERIALS = ["iron", "brass", "bone", "wooden", "copper", "gold", "silver", "bronze", "ivory",
  "glass", "lead", "fluorescent"];
const WAND_ADJ = ["jewelled", "curved", "long", "short", "twisted", "crooked", "forked", "shiny",
  "blackened", "tapered", "glowing", "worn", "encrusted", "runed", "sharpened", ""];
const RING_MATERIALS = ["wooden", "silver", "golden", "iron", "steel", "tourmaline", "brass", "copper",
  "granite", "ivory", "ruby", "marble", "jade", "glass", "agate", "bone", "diamond", "emerald",
  "peridot", "garnet", "opal", "pearl", "coral", "sapphire", "cabochon", "gilded", "onyx", "bronze",
  "moonstone"];
const AMU_MATERIALS = ["zirconium", "sapphire", "golden", "emerald", "garnet", "bronze", "brass",
  "copper", "ruby", "citrine", "bone", "platinum", "jade", "fluorescent", "amethyst", "cameo", "pearl",
  "blue", "peridot", "jasper", "diamond", "malachite", "steel", "cabochon", "silver", "soapstone",
  "lapis lazuli", "filigree", "beryl"];
const SYLLABLES = ["ae", "ag", "an", "ash", "ba", "bel", "ce", "da", "do", "el", "eq", "fo", "gu", "ha",
  "ik", "ja", "ka", "lo", "ma", "ne", "ny", "ox", "pa", "qu", "ri", "sa", "th", "ur", "vo", "xi", "ya",
  "zo", "kyr", "mor", "ulm", "ech", "zar"];

export class IdState {
  known = new Set<string>();
  appearance = new Map<string, string>();

  constructor() {
    const pots = shuffle(Object.keys(DATA.items.potions));
    const cols = shuffle([...POTION_COLOURS]);
    pots.forEach((p, i) => {
      const adj = pick(POTION_ADJ);
      this.appearance.set(p, `${adj ? adj + " " : ""}${cols[i % cols.length]}`);
    });
    for (const s of Object.keys(DATA.items.scrolls)) {
      let w = "";
      const n = 2 + random2(3);
      for (let i = 0; i < n; i++) w += pick(SYLLABLES);
      if (coinflip()) {
        w += " ";
        for (let i = 0; i < 2; i++) w += pick(SYLLABLES);
      }
      this.appearance.set(s, w.toUpperCase());
    }
    const wm = shuffle([...WAND_MATERIALS]);
    Object.keys(DATA.items.wands).forEach((w, i) => {
      const adj = pick(WAND_ADJ);
      this.appearance.set(w, `${adj ? adj + " " : ""}${wm[i % wm.length]}`);
    });
    const rm = shuffle([...RING_MATERIALS]);
    const am = shuffle([...AMU_MATERIALS]);
    let ri = 0, ai = 0;
    for (const j of Object.values(DATA.items.jewellery)) {
      if (j.kind === "ring") this.appearance.set(j.id, rm[ri++ % rm.length]);
      else this.appearance.set(j.id, am[ai++ % am.length]);
    }
  }

  isKnown(item: Item): boolean {
    if (item.art && item.art.unrand) return true;
    switch (item.cls) {
      case "potion": case "scroll": case "wand": case "jewellery":
        return this.known.has(item.sub);
      default:
        return true;
    }
  }

  identify(item: Item): boolean {
    if (this.known.has(item.sub)) return false;
    this.known.add(item.sub);
    return true;
  }
}

export let ID: IdState;
export function setIdentification(s: IdState): void {
  ID = s;
}
export function resetIdentification(): void {
  ID = new IdState();
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

function plural(name: string, n: number): string {
  if (n === 1) return name;
  if (/ of /.test(name)) {
    const [a, b] = name.split(/ of (.*)/s);
    return `${plural(a, n)} of ${b}`;
  }
  if (/(s|x|ch|sh)$/.test(name)) return name + "es";
  if (/[^aeiou]y$/.test(name)) return name.slice(0, -1) + "ies";
  if (name.endsWith("staff")) return name.slice(0, -1) + "ves";
  return name + "s";
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function brandName(brand: string | undefined): string {
  if (!brand || brand === "SPWPN_NORMAL") return "";
  const b = brand.replace("SPWPN_", "").toLowerCase();
  const names: Record<string, string> = {
    flaming: "flaming", freezing: "freezing", holy_wrath: "holy", electrocution: "electric",
    venom: "venomous", protection: "protective", draining: "draining", speed: "speedy",
    heavy: "heavy", vampirism: "vampiric", pain: "painful", antimagic: "antimagic",
    distortion: "distorting", chaos: "chaotic", spectral: "spectral", concussion: "concussive",
    devious: "devious", valour: "valorous", sundering: "sundering", entangling: "entangling",
    rebuke: "rebuking", foul_flame: "foul-flame", acid: "acidic",
  };
  return names[b] ?? b.replace(/_/g, " ");
}

export function egoName(ego: string | undefined): string {
  if (!ego || ego === "SPARM_NORMAL") return "";
  return DATA.items.armourEgoNames[ego] ?? ego.replace("SPARM_", "").toLowerCase().replace(/_/g, " ");
}

export function baseName(item: Item): string {
  if (item.title) return item.title;
  const it = DATA.items;
  switch (item.cls) {
    case "weapon": return it.weapons[item.sub]?.name ?? item.sub;
    case "armour": return it.armour[item.sub]?.name ?? item.sub;
    case "missile": return it.missiles[item.sub]?.name ?? item.sub;
    case "potion": return it.potions[item.sub]?.name ?? "potion";
    case "scroll": return it.scrolls[item.sub]?.name ?? "scroll";
    case "wand": return it.wands[item.sub]?.name ?? "wand";
    case "jewellery": return it.jewellery[item.sub]?.name ?? "ring";
    case "staff": return it.staves[item.sub]?.name ?? "staff";
    case "book": return item.sub === "BOOK_PARCHMENT" ? "parchment" : it.books[item.sub]?.name ?? "book";
    case "misc": return it.misc[item.sub]?.name ?? item.sub;
    case "talisman": return it.talismans[item.sub]?.name ?? "talisman";
    case "gold": return "gold piece";
    case "gem": return `${item.sub} gem`;
    case "key": return KEY_NAMES[item.sub] ?? "key";
    case "rune": return `${item.sub} rune of Zot`;
    case "orb": return "Orb of Zot";
  }
}

export function itemName(item: Item, opts: { article?: boolean; known?: boolean } = {}): string {
  const known = opts.known || (ID ? ID.isKnown(item) : true);
  let name: string;
  const q = item.quantity;
  switch (item.cls) {
    case "weapon": {
      if (item.art) { name = item.art.unrand ? item.art.name : `${signed(item.plus)} ${baseName(item)} ${item.art.name}`; break; }
      const b = brandName(item.brand);
      name = `${signed(item.plus)} ${b ? b + " " : ""}${baseName(item)}`;
      break;
    }
    case "armour": {
      if (item.art) { name = item.art.unrand ? item.art.name : `${signed(item.plus)} ${baseName(item)} ${item.art.name}`; break; }
      const e = egoName(item.brand);
      name = `${signed(item.plus)} ${baseName(item)}${e ? " of " + e : ""}`;
      break;
    }
    case "missile": {
      const b = item.brand && item.brand !== "SPMSL_NORMAL" ? item.brand.replace("SPMSL_", "").toLowerCase() + " " : "";
      name = plural(b + baseName(item), q);
      break;
    }
    case "potion":
      name = known ? plural(baseName(item), q) : plural(`${ID.appearance.get(item.sub)} potion`, q);
      break;
    case "scroll":
      name = known ? plural(baseName(item), q) : `${q === 1 ? "scroll" : "scrolls"} labelled ${ID.appearance.get(item.sub)}`;
      break;
    case "wand":
      name = known ? `${baseName(item)} (${item.charges ?? 0})` : `${ID.appearance.get(item.sub)} wand`;
      break;
    case "jewellery": {
      const kind = DATA.items.jewellery[item.sub]?.kind ?? "ring";
      if (item.art && item.art.unrand) { name = item.art.name; break; }
      if (!known) { name = `${ID.appearance.get(item.sub)} ${kind}`; break; }
      const needsPlus = ["RING_PROTECTION", "RING_STRENGTH", "RING_DEXTERITY", "RING_INTELLIGENCE", "RING_SLAYING", "RING_EVASION"].includes(item.sub);
      name = `${needsPlus ? signed(item.plus) + " " : ""}${baseName(item)}${item.art ? " " + item.art.name : ""}`;
      break;
    }
    case "gold":
      name = `${q} gold piece${q === 1 ? "" : "s"}`;
      return name;
    case "book":
      if (item.sub === "BOOK_PARCHMENT" && item.spells?.length) {
        name = `parchment of ${DATA.spells[item.spells[0]]?.name ?? "?"}`;
      } else name = baseName(item);
      break;
    default:
      name = plural(baseName(item), q);
  }
  if (item.cursed) name += ` {cursed: ${curseLabel(item.curses)}}`;
  if (q > 1) return `${q} ${name}`;
  if (opts.article) return /^[aeiou+-]/i.test(name) && !/^[+-]/.test(name) ? `an ${name}` : `a ${name}`;
  return name;
}

export function itemGlyph(item: Item): string {
  switch (item.cls) {
    case "weapon": return ")";
    case "armour": return "[";
    case "missile": return ")";
    case "potion": return "!";
    case "scroll": return "?";
    case "wand": return "/";
    case "jewellery": return DATA.items.jewellery[item.sub]?.kind === "amulet" ? '"' : "=";
    case "staff": return "|";
    case "book": return ":";
    case "misc": return "}";
    case "talisman": return "%";
    case "gold": return "$";
    case "gem": return "*";
    case "key": return "-";
    case "rune": return "|";
    case "orb": return "0";
  }
}

export function itemDescription(item: Item, forceKnown = false): string {
  const known = forceKnown || ID.isKnown(item);
  const lines: string[] = [];
  if (item.art) lines.push(item.art.unrand ? "This is a legendary artefact: there is only one." : "This is a random artefact, with looks and powers of its own.");
  if (item.art?.unrand) {
    const d = describe(item.art.name.replace(/^the /i, "")) ?? describe(item.art.name);
    if (d) lines.push(d);
  }
  if (item.cls === "key") lines.push("A heavy old key, worn smooth with use. Any key fits any lock: it opens a locked door, a grand treasure chest, or a locked cell, and stays in the lock once turned.");
  else if (item.cls === "talisman") lines.push(...talismanLines(item));
  else if (known || !["potion", "scroll", "wand", "jewellery"].includes(item.cls)) {
    const base = baseName(item);
    const d = describe(base) ?? describe(base.replace(/^(potion|scroll|wand|ring|amulet) of /, ""));
    if (d) lines.push(d);
  } else {
    lines.push("You have not yet identified this item. Use it to find out what it does.");
  }
  const it = DATA.items;
  if (item.cls === "weapon") {
    const w = it.weapons[item.sub];
    if (w) lines.push(`Base damage: ${w.dam}  Base accuracy: ${signed(w.hit)}  Base attack delay: ${(w.speed / 10).toFixed(1)}  Skill: ${skillName(w.skill)}`);
  } else if (item.cls === "armour") {
    const a = it.armour[item.sub];
    if (a) lines.push(`Base armour rating: ${a.ac}  Encumbrance: ${Math.round(-a.ev / 10)}`);
  } else if (item.cls === "book" && item.spells) {
    lines.push("Spells: " + item.spells.map((s) => `${DATA.spells[s]?.name} (L${DATA.spells[s]?.level})`).join(", "));
  }
  lines.push(...effectLines(item, known, (b) => b.startsWith("SPMSL_") ? b.slice(6).toLowerCase().replace(/_/g, " ") : b.startsWith("SPARM_") ? egoName(b) : brandName(b)));
  return lines.join("\n\n");
}

/** The colours keys come in (keys.ts): all of them open the same locks. */
export const KEY_NAMES: Record<string, string> = { KEY_GOLD: "golden key", KEY_SILVER: "silver key", KEY_COPPER: "copper key", KEY_IRON: "black iron key" };

/** Talismans whose description goes by another name than the talisman's own. */
const TALISMAN_DESC: Record<string, string> = {
  TALISMAN_STATUE: "granite talisman", TALISMAN_DRAGON: "dragon-coil talisman", TALISMAN_DEATH: "talisman of death", TALISMAN_VAMPIRE: "sanguine talisman",
  TALISMAN_AQUA: "wellspring talisman", TALISMAN_SPHINX: "riddle talisman", TALISMAN_WEREWOLF: "lupine talisman",
};
/** What Crawl works out in its descriptions as it shows them, said once for everybody. */
const TALISMAN_SAYS: Record<string, string> = {
  TALISMAN_DRAGON: "Transforms the wearer into a mighty golden dragon. The wearer becomes resistant to fire, cold, and poison, and gains a powerful breath attack that inflicts all three types of damage at once, but only recharges as you gain XP. A draconian keeps their own colour instead, and their breath weapon grows far stronger and recharges much faster.",
  TALISMAN_EEL: "Causes the wearer's hands",
  TALISMAN_SPHINX: "capable of wearing a cloak and barding",
};

/** A talisman: what it is, what it turns you into, and the Shapeshifting skill it wants. */
function talismanLines(item: Item): string[] {
  const out: string[] = [], text = describe(TALISMAN_DESC[item.sub] ?? baseName(item));
  // Crawl's own descriptions are wrapped at 80 columns: put the lines of a paragraph back together.
  if (text) out.push(...text.replace(/\{\{[\s\S]*?\}\}/g, TALISMAN_SAYS[item.sub] ?? "").split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim()).filter(Boolean));
  const name = item.sub.replace(/^TALISMAN_/, "").toLowerCase(), f = Object.values(DATA.forms ?? {}).find((x) => x.talisman === name), sk = f?.skill;
  if (sk) out.push(`Shapeshifting skill: minimum ${sk.min}${sk.min ? " (any less and the form costs you health)" : ""}, maximum ${sk.max} (the form is at its strongest).`);
  return out;
}

export function skillName(sk: string): string {
  return sk.replace(/^SK_/, "").toLowerCase().replace(/_/g, " ").replace("maces flails", "maces & flails");
}

// ---------------------------------------------------------------------------
// Generation (port of makeitem.cc logic)
// ---------------------------------------------------------------------------

function weaponSubtype(level: number): string {
  if (oneChanceIn(30) && xChanceInY(level + 3, 100)) {
    return pick(["WPN_LAJATANG", "WPN_HAND_CANNON", "WPN_TRIPLE_CROSSBOW", "WPN_DEMON_WHIP", "WPN_DEMON_BLADE",
      "WPN_DEMON_TRIDENT", "WPN_DOUBLE_SWORD", "WPN_EVENINGSTAR", "WPN_EXECUTIONERS_AXE", "WPN_QUICK_BLADE",
      "WPN_TRIPLE_SWORD"]);
  } else if (xChanceInY(level + 1, 27)) {
    const all = Object.values(DATA.items.weapons).filter((w) => w.commonness > 0);
    return weighted(all.map((w) => [w.id, w.commonness] as const)) ?? "WPN_DAGGER";
  } else if (xChanceInY(level + 1, level + 11)) {
    return pick(["WPN_QUARTERSTAFF", "WPN_FALCHION", "WPN_LONG_SWORD", "WPN_WAR_AXE", "WPN_TRIDENT", "WPN_FLAIL", "WPN_RAPIER"]);
  }
  return pick(["WPN_SLING", "WPN_SPEAR", "WPN_HAND_AXE", "WPN_MACE", "WPN_DAGGER", "WPN_DAGGER", "WPN_CLUB", "WPN_WHIP", "WPN_SHORT_SWORD"]);
}

function nicePlusses(level: number): number {
  // determine_nice_weapon_plusses
  const chance = level >= 50 ? 10 : 10 + level;
  let plus = 0;
  for (let i = 0; i < 4; i++) {
    if (plus < 9 && random2(chance) > 6) plus += random2(3);
    else break;
  }
  return plus;
}

export function makeWeapon(level: number, sub?: string): Item {
  const id = sub && DATA.items.weapons[sub] ? sub : weaponSubtype(level);
  const item = newItem("weapon", id);
  const w = DATA.items.weapons[id];
  if (level >= 0 && (id === "WPN_HAND_CANNON" || id.startsWith("WPN_DEMON") || xChanceInY(51 + level, 200))) {
    if (w?.brands.length) item.brand = weighted(w.brands.map(([b, n]) => [b, n] as const));
    // Crawl's tables give most weapons a small chance of chaos; ours were read without it.
    if (item.brand && item.brand !== "SPWPN_NORMAL" && !id.startsWith("WPN_DEMON") && oneChanceIn(20)) item.brand = "SPWPN_CHAOS";
    item.plus += nicePlusses(level);
    if ((!item.brand || item.brand === "SPWPN_NORMAL") && item.plus < 3) item.plus = 0;
  } else if (oneChanceIn(12)) {
    item.plus -= 1 + random2(3);
  }
  maybeArtefact(item, level);
  return item;
}

function bodyArmourType(level: number): string {
  if (xChanceInY(11 + level, 10000))
    return pick(["ARM_STEAM_DRAGON_ARMOUR", "ARM_ACID_DRAGON_ARMOUR", "ARM_STORM_DRAGON_ARMOUR",
      "ARM_GOLDEN_DRAGON_ARMOUR", "ARM_SWAMP_DRAGON_ARMOUR", "ARM_PEARL_DRAGON_ARMOUR",
      "ARM_SHADOW_DRAGON_ARMOUR", "ARM_QUICKSILVER_DRAGON_ARMOUR"]);
  if (xChanceInY(11 + level, 8000))
    return pick(["ARM_CRYSTAL_PLATE_ARMOUR", "ARM_TROLL_LEATHER_ARMOUR", "ARM_FIRE_DRAGON_ARMOUR", "ARM_ICE_DRAGON_ARMOUR"]);
  if (xChanceInY(11 + level, 60))
    return pick(["ARM_ROBE", "ARM_LEATHER_ARMOUR", "ARM_RING_MAIL", "ARM_SCALE_MAIL", "ARM_CHAIN_MAIL", "ARM_PLATE_ARMOUR"]);
  if (xChanceInY(11 + level, 35))
    return pick(["ARM_ROBE", "ARM_LEATHER_ARMOUR", "ARM_RING_MAIL", "ARM_SCALE_MAIL", "ARM_CHAIN_MAIL"]);
  return pick(["ARM_ROBE", "ARM_LEATHER_ARMOUR", "ARM_RING_MAIL"]);
}

function armourType(level: number): string {
  let t: string;
  if (oneChanceIn(5)) {
    if (xChanceInY(48, 60))
      t = weighted([["ARM_BOOTS", 12], ["ARM_GLOVES", 12], ["ARM_CLOAK", 9], ["ARM_SCARF", 3], ["ARM_HELMET", 10], ["ARM_HAT", 2]])!;
    else if (xChanceInY(7, 11)) t = weighted([["ARM_BUCKLER", 4], ["ARM_KITE_SHIELD", 2], ["ARM_TOWER_SHIELD", 1]])!;
    else t = "ARM_ORB";
  } else t = bodyArmourType(level);
  if ((t === "ARM_ROBE" || t === "ARM_LEATHER_ARMOUR") && oneChanceIn(25)) t = "ARM_ORB";
  if (!DATA.items.armour[t]) t = "ARM_ROBE";
  return t;
}

export function armourSlot(sub: string): string {
  return DATA.items.armour[sub]?.slot ?? "SLOT_BODY_ARMOUR";
}

export function makeArmour(level: number, sub?: string): Item {
  let id = sub && DATA.items.armour[sub] ? sub : armourType(level);
  if (id === "ARM_BOOTS" && !sub && oneChanceIn(8) && DATA.items.armour["ARM_BARDING"]) id = "ARM_BARDING";
  const item = newItem("armour", id);
  const a = DATA.items.armour[id];
  const isHide = id.includes("DRAGON") || id.includes("TROLL");
  if (a && !isHide && (id === "ARM_HAT" || xChanceInY(51 + level, 250)) && a.mundane) {
    item.plus += random2(3);
    if (a.slot === "SLOT_BODY_ARMOUR" && xChanceInY(21 + level, 300)) item.plus += random2(3);
    if (a.egos.length && xChanceInY(31 + level, 350)) {
      item.brand = weighted(a.egos.map(([e, n]) => [e, n] as const));
      if (item.brand === "SPARM_PONDEROUSNESS") item.plus += 3 + random2(8);
    }
  } else if (a && a.slot !== "SLOT_BODY_ARMOUR" && a.egos.length && xChanceInY(level * 3 + 15, 200)) {
    item.brand = weighted(a.egos.map(([e, n]) => [e, n] as const));
  } else if (oneChanceIn(12) && !isHide) {
    item.plus -= 1 + random2(3);
  }
  const threshold = a?.slot === "SLOT_BODY_ARMOUR" ? 3 : a?.slot === "SLOT_OFFHAND" ? 2 : 1;
  if ((!item.brand || item.brand === "SPARM_NORMAL") && item.plus > 0 && item.plus < threshold) item.plus = 0;
  maybeArtefact(item, level);
  return item;
}

export function makeMissile(level: number, sub?: string): Item {
  const id = sub ?? weighted([["MI_DART", 60], ["MI_BOOMERANG", 17], ["MI_JAVELIN", 11], ["MI_THROWING_NET", 6], ["MI_LARGE_ROCK", 6]])!;
  const item = newItem("missile", id);
  if (id === "MI_LARGE_ROCK") item.quantity = 2 + random2avg(5, 2);
  else if (id === "MI_STONE") item.quantity = rollDice(2, 5) - 1;
  else if (id === "MI_THROWING_NET") item.quantity = 1 + (oneChanceIn(4) ? 1 : 0);
  else {
    item.quantity = randomRange(2, 6);
    const pw = random2(Math.max(1, 2000 - 55 * level));
    if (id === "MI_DART") {
      item.brand = xChanceInY(level + 1, 100) && oneChanceIn(3) ? "SPMSL_CURARE"
        : weighted([["SPMSL_BLINDING", 60], ["SPMSL_FRENZY", 20], ["SPMSL_DISJUNCTION", 20], ["SPMSL_POISONED", pw]]);
    } else if (id === "MI_JAVELIN") {
      item.brand = weighted([["SPMSL_SILVER", 90], ["SPMSL_NORMAL", random2(Math.max(1, 2000 - 55 * level))]]);
    }
  }
  return item;
}

export function wandCharges(sub: string, level: number): number {
  // wand_charge_value
  const base: Record<string, number> = { WAND_FLAME: 16, WAND_DIGGING: 9, WAND_POLYMORPH: 9, WAND_MINDBURST: 9 };
  const max = base[sub] ?? 5;
  return 1 + random2avg(Math.max(1, max + Math.floor(level / 4)), 2);
}

const RING_PLUS = new Set(["RING_PROTECTION", "RING_STRENGTH", "RING_DEXTERITY", "RING_INTELLIGENCE", "RING_SLAYING", "RING_EVASION"]);

export function makeJewellery(level: number, sub?: string): Item {
  const all = Object.values(DATA.items.jewellery);
  const id = sub ?? (oneChanceIn(4) ? pick(all.filter((j) => j.kind === "amulet")).id : pick(all.filter((j) => j.kind === "ring")).id);
  const item = newItem("jewellery", id);
  if (RING_PLUS.has(id)) {
    item.plus = id === "RING_EVASION" ? 5 : id === "RING_PROTECTION" || id === "RING_SLAYING" ? 4 : 6;
    if (oneChanceIn(5)) item.plus = -random2(4) - 1;
  }
  if (level > 0 && oneChanceIn(20) && xChanceInY(101 + level * 3, 2000)) maybeArtefact(item, level, true);
  return item;
}

export function makeBook(level: number): Item {
  if (!oneChanceIn(20) || Object.keys(DATA.items.books).length === 0) {
    const item = newItem("book", "BOOK_PARCHMENT");
    item.spells = [chooseParchmentSpell(level)];
    return item;
  }
  const b = pick(Object.values(DATA.items.books).filter((bk) => bk.spells.every((s) => DATA.spells[s])));
  const item = newItem("book", b.id);
  item.spells = [...b.spells];
  return item;
}

function isPlayerBookSpell(id: string): boolean {
  return Object.values(DATA.items.books).some((b) => b.spells.includes(id));
}

let parchmentPool: string[] | null = null;
export function chooseParchmentSpell(level: number): string {
  level = Math.min(30, level);
  if (!parchmentPool) parchmentPool = Object.keys(DATA.spells).filter(isPlayerBookSpell);
  const lw: number[] = [];
  for (let i = 0; i < 9; i++) lw[i] = 100 - Math.min(90, Math.floor(Math.pow(Math.abs(i - level / 5) * 2, 2)) + i * 5);
  const entries = parchmentPool.map((s) => {
    const lvl = DATA.spells[s].level;
    const base = s === "SPELL_BLINK" ? 170 : s === "SPELL_APPORTATION" ? 120 : 100;
    return [s, base * lw[Math.max(0, Math.min(8, lvl - 1))]] as const;
  });
  return weighted(entries) ?? "SPELL_MAGIC_DART";
}

const MISC_GEN = ["MISC_BOX_OF_BEASTS", "MISC_SACK_OF_SPIDERS", "MISC_PHIAL_OF_FLOODS", "MISC_GRAVITAMBOURINE",
  "MISC_CONDENSER_VANE", "MISC_TIN_OF_TREMORSTONES", "MISC_LIGHTNING_ROD", "MISC_PHANTOM_MIRROR"];

export function makeItem(level: number, forceClass?: ItemClass): Item {
  let cls: ItemClass;
  if (forceClass) cls = forceClass;
  else {
    const w = DATA.items.classWeights;
    const c = weighted([
      ["staff", w.OBJ_STAVES], ["talisman", w.OBJ_TALISMANS], ["jewellery", w.OBJ_JEWELLERY],
      ["missile", w.OBJ_MISSILES], ["wand", w.OBJ_WANDS], ["book", w.OBJ_BOOKS], ["armour", w.OBJ_ARMOUR],
      ["weapon", w.OBJ_WEAPONS], ["potion", w.OBJ_POTIONS], ["scroll", w.OBJ_SCROLLS], ["gold", w.OBJ_GOLD],
    ] as const)!;
    cls = c;
    if (level > 7 && xChanceInY(11 + level, 9000)) cls = "misc";
    if (level < 7 && cls === "wand" && random2(7) >= level) cls = coinflip() ? "potion" : "scroll";
  }
  switch (cls) {
    case "weapon": return makeWeapon(level);
    case "armour": return makeArmour(level);
    case "missile": return makeMissile(level);
    case "potion": {
      const p = weighted(Object.values(DATA.items.potions).map((x) => [x.id, x.weight] as const))!;
      const item = newItem("potion", p);
      if (oneChanceIn(18)) item.quantity++;
      if (oneChanceIn(25)) item.quantity++;
      return item;
    }
    case "scroll": {
      const s = weighted(Object.values(DATA.items.scrolls).map((x) => [x.id, x.weight] as const))!;
      const item = newItem("scroll", s);
      item.quantity = weighted([[1, 46], [2, 1], [3, 1]])!;
      return item;
    }
    case "wand": {
      const id = weighted(Object.values(DATA.items.wands).map((x) => [x.id, x.weight] as const))!;
      const item = newItem("wand", id);
      item.charges = wandCharges(id, level);
      return item;
    }
    case "jewellery": return makeJewellery(level);
    case "staff": {
      const item = newItem("staff", pick(Object.keys(DATA.items.staves)));
      return item;
    }
    case "book": return makeBook(level);
    case "talisman": return newItem("talisman", pick(Object.keys(DATA.items.talismans)));
    case "misc": {
      const pool = MISC_GEN.filter((m) => DATA.items.misc[m]);
      const item = newItem("misc", pick(pool.length ? pool : Object.keys(DATA.items.misc)));
      item.charges = 3;
      return item;
    }
    case "gold": {
      const item = newItem("gold", "gold");
      item.quantity = 1 + random2(19) + random2(level + 1) + random2(level + 1);
      return item;
    }
    default:
      return newItem(cls, "unknown");
  }
}

// ---------------------------------------------------------------------------
// Artefacts (unrandarts from art-data.txt + simple randarts)
// ---------------------------------------------------------------------------

const RANDART_NAMES_A = ["Doom", "the Fallen", "Frost", "Flame", "the Wyrm", "Shadows", "Ruin", "the Storm",
  "the Eclipse", "Iron", "Sorrow", "the Serpent", "Glory", "the Abyss", "Dawn", "Dusk", "Bones", "Ash"];

let usedUnrands = new Set<string>();
/** The artefacts that have turned up, for the world being played. */
export function setUnrands(s: Set<string>): void {
  usedUnrands = s;
}

function parseUnrandObj(obj: string | undefined): { cls: ItemClass; sub: string } | undefined {
  if (!obj) return undefined;
  const [c, s] = obj.split("/").map((x) => x.trim());
  const map: Record<string, ItemClass> = { OBJ_WEAPONS: "weapon", OBJ_ARMOUR: "armour", OBJ_JEWELLERY: "jewellery", OBJ_STAVES: "staff" };
  const cls = map[c];
  if (!cls) return undefined;
  return { cls, sub: s };
}

function unrandProps(props: Record<string, string> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!props) return out;
  for (const [k, v] of Object.entries(props)) {
    const n = parseInt(v, 10);
    out[k] = isNaN(n) ? 1 : n;
  }
  return out;
}

/** Fired with powder rather than a string. */
export const isGun = (w: { sub: string } | null | undefined): boolean => w?.sub === "WPN_HAND_CANNON";
/** What a launcher shoots. */
export const shotName = (sub: string): string => (isGun({ sub }) ? "bullet" : sub === "WPN_SLING" ? "sling bullet" : /CROSSBOW|ARBALEST/.test(sub) ? "bolt" : "arrow");

/** What one of Crawl's own artefacts does. */
export const unrandPowers = (name: string): Record<string, number> => unrandProps(DATA.unrands.find((u) => u.name === name)?.props);

/** One of Crawl's own artefacts that hasn't turned up yet, if there is one. */
export function makeUnrand(): Item | undefined {
  const cands = DATA.unrands.filter((u) => {
    const o = parseUnrandObj(u.obj);
    return o && !usedUnrands.has(u.name) && (o.sub in DATA.items.weapons || o.sub in DATA.items.armour || o.sub in DATA.items.jewellery);
  });
  if (!cands.length) return undefined;
  const u = pick(cands), o = parseUnrandObj(u.obj)!, it = newItem(o.cls, o.sub);
  becomeUnrand(it, u);
  return it;
}

function becomeUnrand(item: Item, u: (typeof DATA.unrands)[number]): void {
  usedUnrands.add(u.name);
  item.sub = parseUnrandObj(u.obj)!.sub;
  item.plus = parseInt(u.plus ?? "0", 10) || 0;
  item.brand = u.brand;
  item.art = { name: u.name, props: unrandProps(u.props), bools: (u.bool ?? "").split(",").map((s) => s.trim()).filter(Boolean), unrand: true };
}

/** Make an item an artefact: one of Crawl's own of its kind now and then, if any is left, else one of its own. */
export function artefactFrom(item: Item, level: number): void {
  if (oneChanceIn(3)) {
    const cands = DATA.unrands.filter((u) => { const o = parseUnrandObj(u.obj); return o && o.cls === item.cls && !usedUnrands.has(u.name) && (o.sub in DATA.items.weapons || o.sub in DATA.items.armour || o.sub in DATA.items.jewellery); });
    if (cands.length) { becomeUnrand(item, pick(cands)); return; }
  }
  maybeArtefact(item, level, true);
}

/** Make an item an artefact outright (acquirement). */
export function forceArtefact(item: Item, level: number): void {
  maybeArtefact(item, level, true);
}

function maybeArtefact(item: Item, level: number, force = false): void {
  // Unrand roll (rare; deeper = likelier)
  if (force || (level > 0 && oneChanceIn(Math.max(1, Math.round(80 / genMods.artLuck))) && xChanceInY(level + 5, 60))) {
    if (!force && oneChanceIn(3)) {
      const cands = DATA.unrands.filter((u) => {
        const o = parseUnrandObj(u.obj);
        return o && o.cls === item.cls && !usedUnrands.has(u.name) &&
          (item.cls === "jewellery" ? true : (o.sub in DATA.items.weapons || o.sub in DATA.items.armour));
      });
      if (cands.length) {
        becomeUnrand(item, pick(cands));
        return;
      }
    }
    // Randart
    const props: Record<string, number> = {};
    const pool: [string, () => number][] = [
      ["AC", () => 1 + random2(5)], ["EV", () => 1 + random2(5)], ["STR", () => 1 + random2(4)],
      ["INT", () => 1 + random2(4)], ["DEX", () => 1 + random2(4)], ["SLAY", () => 1 + random2(4)],
      ["FIRE", () => 1], ["COLD", () => 1], ["POISON", () => 1], ["ELEC", () => 1], ["WILL", () => 1],
      ["HP", () => 5 * (1 + random2(3))], ["MP", () => 3 * (1 + random2(3))], ["STEALTH", () => 1],
      ["SEEINV", () => 1], ["REGEN", () => 1],
    ];
    const n = 1 + random2(3);
    for (const [k, f] of shuffle(pool).slice(0, n)) props[k] = f();
    if (oneChanceIn(4)) {
      const [k, f] = pick(pool.slice(0, 6));
      props[k] = -f();
    }
    item.art = { name: `of ${pick(RANDART_NAMES_A)}`, props, bools: [], unrand: false };
    if (item.cls === "weapon" || item.cls === "armour") item.plus += random2(4);
  }
}
