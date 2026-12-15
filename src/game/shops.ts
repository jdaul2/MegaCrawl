// Shops: a port of DCSS 0.34 shop generation (dungeon.cc place_spec_shop) and
// pricing (shopping.cc item_value / item_price).
import { DATA } from "../data";
import { absDepth } from "../dungeon/population";
import { oneChanceIn, pick, random2, random2avg } from "../rng";
import type { Game } from "./game";
import { ID, type Item, type ItemClass, baseName, itemName, makeItem } from "./items";

export type ShopType =
  | "weapon" | "armour" | "antique weapon" | "antique armour" | "antiques"
  | "jewellery" | "book" | "distillery" | "scroll" | "general";

const RANDOM_TYPES: ShopType[] = ["weapon", "armour", "antique weapon", "antique armour", "antiques", "jewellery", "book", "distillery", "scroll", "general"];

const TYPE_NAMES: Record<ShopType, string> = {
  "antique weapon": "Antique Weapon", "antique armour": "Antique Armour", weapon: "Weapon", armour: "Armour",
  jewellery: "Jewellery", book: "Book", scroll: "Magic Scroll", antiques: "Assorted Antiques",
  distillery: "Distillery", general: "General Store",
};

export interface Shop {
  x: number;
  y: number;
  type: ShopType;
  name: string;
  keeper: string;
  greed: number;
  stock: Item[];
  /** Who stands behind the counter (see keepers.ts). Missing until somebody has come to the level. */
  seller?: number;
  /** What can be seen of the stock, for whoever only gets a picture of the game. */
  shown?: Item[];
}

/** Antique shops don't identify their stock (shoptype_identifies_stock). */
export function shopIdentifies(t: ShopType): boolean {
  return t !== "antique weapon" && t !== "antique armour" && t !== "antiques";
}

// --- names (in the spirit of Crawl's make_name) -------------------------------------
const ONSETS = ["b", "br", "c", "ch", "d", "dr", "f", "g", "gr", "h", "j", "k", "kr", "l", "m", "n", "p", "pr", "qu", "r", "s", "sh", "st", "t", "th", "tr", "v", "w", "x", "y", "z", "zh"];
const VOWELS = ["a", "e", "i", "o", "u", "ae", "ai", "ia", "io", "ou", "y"];
const CODAS = ["", "", "", "n", "r", "l", "s", "th", "x", "m", "k", "nd", "rk"];
function makeName(): string {
  const syl = 2 + random2(2);
  let s = "";
  for (let i = 0; i < syl; i++) s += pick(ONSETS) + pick(VOWELS) + (i === syl - 1 ? pick(CODAS) : "");
  return s[0].toUpperCase() + s.slice(1);
}
const apostrophise = (n: string) => (n.endsWith("s") ? `${n}'` : `${n}'s`);

// --- vault shop specs ("any shop", "antique weapon shop name:X type:Y suffix:Z count:N greed:G") ---
interface ShopSpec { type: ShopType | null; name?: string; typeName?: string; suffix?: string; count?: number; greed?: number }

export function parseShopSpec(raw: string): ShopSpec {
  const first = raw.split(";")[0];
  const opt = (k: string) => new RegExp(`(?:^|\\s)${k}:(\\S+)`).exec(first)?.[1]?.replace(/_/g, " ");
  const head = first.toLowerCase().replace(/\w+:\S+/g, "").trim();
  let type: ShopType | null = null;
  for (const t of ["antique weapon", "antique armour", "antiques", "weapon", "armour", "jewellery", "book", "distillery", "scroll", "general"] as ShopType[]) {
    if (head.includes(t)) { type = t; break; }
  }
  const num = (k: string) => { const v = opt(k); return v && /^\d+$/.test(v) ? Number(v) : undefined; };
  return { type, name: opt("name"), typeName: opt("type"), suffix: opt("suffix"), count: num("count"), greed: num("greed") };
}

// --- generation -------------------------------------------------------------------------
function itemClassForShop(t: ShopType): ItemClass | undefined {
  switch (t) {
    case "weapon": return oneChanceIn(5) ? "missile" : "weapon";
    case "antique weapon": return "weapon";
    case "armour": case "antique armour": return "armour";
    case "general": return oneChanceIn(10) ? "book" : undefined;
    case "antiques": return oneChanceIn(10) ? "misc" : undefined;
    case "jewellery": return oneChanceIn(10) ? "talisman" : "jewellery";
    case "book": return "book";
    case "distillery": return "potion";
    case "scroll": return oneChanceIn(10) ? "book" : "scroll";
  }
}

function validForShop(it: Item, t: ShopType): boolean {
  if (it.cls === "gold" || it.cls === "rune" || it.cls === "orb" || it.cls === "gem") return false;
  if (t === "antiques" && (it.cls === "missile" || it.cls === "book")) return false;
  return true;
}

export function generateShop(g: Game, x: number, y: number, raw: string | undefined): Shop {
  const spec = raw ? parseShopSpec(raw) : { type: null } as ShopSpec;
  const type = spec.type ?? pick(RANDOM_TYPES);
  const lvl = Math.max(0, absDepth(g.level.branch, g.level.depth) - 1); // Crawl's absdepth0
  const ident = shopIdentifies(type);
  const levelGreed = Math.floor(lvl / 6) + random2(Math.floor((lvl * 2) / 3));
  const greed = spec.greed ?? (ident ? 10 + random2(5) + levelGreed : 15 + random2avg(19, 2) + levelGreed);
  const count = spec.count ?? (type === "book" ? 7 + random2avg(13, 3) : 5 + random2avg(8, 3));
  const stock: Item[] = [];
  const seenParchments = new Set<string>();
  for (let j = 0; j < count; j++) {
    for (let tries = 0; tries < 50; tries++) {
      const itemLevel = lvl + random2((lvl + 1) * (ident ? 2 : 3));
      const level = oneChanceIn(4) ? Math.min(50, itemLevel * 2 + 10) : itemLevel; // 1 in 4 "good" items
      const it = makeItem(level, itemClassForShop(type));
      if (!validForShop(it, type)) continue;
      if (it.sub === "BOOK_PARCHMENT" && it.spells?.[0]) {
        if (seenParchments.has(it.spells[0])) continue;
        seenParchments.add(it.spells[0]);
      }
      stock.push(it);
      break;
    }
  }
  const keeper = makeName();
  const suffix = spec.suffix ?? (["general", "antiques", "distillery"].includes(type) ? "" : ["Shoppe", "Boutique", "Emporium", "Shop"][(x + y) % 4]);
  const name = `${apostrophise(spec.name ?? keeper)} ${spec.typeName ?? TYPE_NAMES[type]}${suffix ? " " + suffix : ""}`;
  return { x, y, type, name, keeper: spec.name ?? keeper, greed, stock };
}

// --- pricing (shopping.cc item_value) ------------------------------------------------------
const WEAPON_BRAND_MULT: Record<string, number> = {
  SPWPN_SPEED: 30, SPWPN_VAMPIRISM: 30, SPWPN_ANTIMAGIC: 30,
  SPWPN_DISTORTION: 25, SPWPN_ELECTROCUTION: 25, SPWPN_PAIN: 25, SPWPN_ACID: 25, SPWPN_FOUL_FLAME: 25, SPWPN_PENETRATION: 25, SPWPN_SPECTRAL: 25,
  SPWPN_CHAOS: 18, SPWPN_DRAINING: 18, SPWPN_FLAMING: 18, SPWPN_FREEZING: 18, SPWPN_HEAVY: 18, SPWPN_HOLY_WRATH: 18,
  SPWPN_PROTECTION: 12, SPWPN_VENOM: 12,
};
const ARMOUR_EGO_VALUE: Record<string, number> = {
  SPARM_ARCHMAGI: 250, SPARM_RESISTANCE: 250,
  SPARM_GLASS: 200, SPARM_PYROMANIA: 200, SPARM_STARDUST: 200, SPARM_MESMERISM: 200, SPARM_GUILE: 200, SPARM_ATTUNEMENT: 200,
  SPARM_ICE: 150, SPARM_FIRE: 150, SPARM_AIR: 150, SPARM_EARTH: 150,
  SPARM_POSITIVE_ENERGY: 20, SPARM_POISON_RESISTANCE: 20, SPARM_ARCHERY: 20, SPARM_REFLECTION: 20, SPARM_SPIRIT_SHIELD: 20, SPARM_HARM: 20, SPARM_RAGE: 20,
  SPARM_PONDEROUSNESS: -250,
};
const WAND_VALUE: Record<string, number> = {
  WAND_ACID: 42, WAND_LIGHT: 42, WAND_QUICKSILVER: 42, WAND_DIGGING: 42,
  WAND_ICEBLAST: 24, WAND_ROOTS: 24, WAND_WARPING: 24, WAND_CHARMING: 24, WAND_PARALYSIS: 24,
  WAND_POLYMORPH: 14, WAND_MINDBURST: 14, WAND_FLAME: 7,
};
const POTION_VALUE: Record<string, number> = {
  POT_EXPERIENCE: 500, POT_RESISTANCE: 100, POT_HASTE: 100,
  POT_MAGIC: 80, POT_INVISIBILITY: 80, POT_CANCELLATION: 80, POT_HEAL_WOUNDS: 80, POT_AMBROSIA: 80, POT_MUTATION: 80,
  POT_BERSERK_RAGE: 50, POT_ENLIGHTENMENT: 50, POT_MIGHT: 40, POT_BRILLIANCE: 40,
  POT_CURING: 30, POT_LIGNIFY: 30, POT_ATTRACTION: 30, POT_MOONSHINE: 10,
};
const SCROLL_VALUE: Record<string, number> = {
  SCR_ACQUIREMENT: 520,
  SCR_SUMMONING: 95, SCR_TORMENT: 95, SCR_SILENCE: 95, SCR_BRAND_WEAPON: 95, SCR_BLINKING: 95, SCR_BUTTERFLIES: 95,
  SCR_ENCHANT_ARMOUR: 75, SCR_ENCHANT_WEAPON: 75, SCR_REVELATION: 75,
  SCR_AMNESIA: 40, SCR_FEAR: 40, SCR_IMMOLATION: 40, SCR_POISON: 40, SCR_VULNERABILITY: 40, SCR_FOG: 40,
  SCR_TELEPORTATION: 30, SCR_IDENTIFY: 20, SCR_NOISE: 10,
};
const JEWEL_VALUE: Record<string, number> = {
  AMU_FAITH: 400,
  RING_WIZARDRY: 300, AMU_REGENERATION: 300, AMU_GUARDIAN_SPIRIT: 300, AMU_MANA_REGENERATION: 300, AMU_ACROBAT: 300,
  AMU_REFLECTION: 300, AMU_WILDSHAPE: 300, AMU_CHEMISTRY: 300, AMU_DISSIPATION: 300,
  RING_PROTECTION_FROM_COLD: 250, RING_PROTECTION_FROM_FIRE: 250, RING_WILLPOWER: 250,
  RING_MAGICAL_POWER: 200, RING_POSITIVE_ENERGY: 200, RING_POISON_RESISTANCE: 200, RING_RESIST_CORROSION: 200,
  RING_STEALTH: 175, RING_FLIGHT: 175, RING_SEE_INVISIBLE: 150, AMU_NOTHING: 75,
};
const TALISMAN_VALUE: Record<string, number> = {
  TALISMAN_DEATH: 400, TALISMAN_STORM: 400,
  TALISMAN_DRAGON: 300, TALISMAN_STATUE: 300, TALISMAN_VAMPIRE: 300, TALISMAN_HIVE: 300, TALISMAN_SPHINX: 300, TALISMAN_BLADE: 300,
  TALISMAN_MAW: 150, TALISMAN_SERPENT: 150, TALISMAN_EEL: 150, TALISMAN_WEREWOLF: 150, TALISMAN_FORTRESS: 150,
  TALISMAN_RIMEHORN: 125, TALISMAN_SPIDER: 125, TALISMAN_AQUA: 125, TALISMAN_SCARAB: 125, TALISMAN_MEDUSA: 125, TALISMAN_SPORE: 125,
};

function artefactValue(it: Item): number {
  const p = it.art?.props ?? {};
  const v = (k: string) => p[k] ?? 0;
  let ret = 10 + 6 * v("AC") + 6 * v("EV") + 5 * v("SH") + 6 * v("SLAY") + 3 * (v("STR") + v("INT") + v("DEX")) + 4 * v("HP") + 3 * v("MP");
  for (const [k, a] of [["FIRE", 5], ["COLD", 5], ["WILL", 4], ["LIFE", 3]] as const) {
    const r = v(k);
    if (r > 0) ret += a + a * r * r;
    else if (r < 0) ret -= 2 * a;
  }
  for (const k of ["ELEC", "POISON", "SEEINV", "FLY", "RCORR", "REGEN"]) if (v(k) > 0) ret += 15;
  return ret;
}

/** Crawl's stepdown_value(v, 1000, 1000, 10000, 10000): linear to 1000, logarithmic above, capped at 10000. */
function stepdown(v: number): number {
  if (v <= 1000) return v;
  return Math.min(10000, Math.round(1000 + 1000 * Math.log2(1 + (v - 1000) / 1000)));
}

export function itemValue(it: Item, ident: boolean): number {
  let v = 0;
  const known = ident || ID.isKnown(it);
  switch (it.cls) {
    case "weapon":
      v = DATA.items.weapons[it.sub]?.price ?? 20;
      if (ident) {
        v = Math.floor((v * (it.art ? 10 : WEAPON_BRAND_MULT[it.brand ?? ""] ?? 10)) / 10);
        v += 50 * it.plus;
      }
      if (it.art) v += ident ? 7 * artefactValue(it) : 50;
      else if (it.brand && it.brand !== "SPWPN_NORMAL") v += ident ? 20 : 30;
      break;
    case "missile":
      v = DATA.items.missiles[it.sub]?.price ?? 2;
      if (ident && it.brand) {
        const b = it.brand;
        v *= ["SPMSL_CHAOS", "SPMSL_CURARE"].includes(b) ? 4 : b === "SPMSL_POISONED" ? 2
          : ["SPMSL_BLINDING", "SPMSL_FRENZY", "SPMSL_SILVER", "SPMSL_DISPERSAL", "SPMSL_DISJUNCTION"].includes(b) ? 3 : 1;
      }
      break;
    case "armour":
      v = DATA.items.armour[it.sub]?.price ?? 20;
      if (ident) {
        if (it.brand && it.brand !== "SPARM_NORMAL") v += ARMOUR_EGO_VALUE[it.brand] ?? 50;
        v += 50 * it.plus;
      }
      if (it.art) v += ident ? 7 * artefactValue(it) : 50;
      else if (it.brand && it.brand !== "SPARM_NORMAL") v += ident ? 20 : 30;
      break;
    case "wand":
      v = known ? (WAND_VALUE[it.sub] ?? 4) * (it.charges ?? 0) : 40;
      break;
    case "potion":
      v = known ? POTION_VALUE[it.sub] ?? 0 : 9;
      break;
    case "scroll":
      v = known ? SCROLL_VALUE[it.sub] ?? 0 : 10;
      break;
    case "jewellery": {
      if (!known) { v = 50; break; }
      const per: Record<string, number> = { RING_SLAYING: 2, RING_PROTECTION: 2, RING_EVASION: 1.6, RING_STRENGTH: 4 / 3, RING_DEXTERITY: 4 / 3, RING_INTELLIGENCE: 4 / 3 };
      if (per[it.sub] !== undefined) {
        const base = Math.trunc(it.plus * per[it.sub]);
        v = base <= 0 ? 25 * base : 5 * base * (base + 1);
      } else v = JEWEL_VALUE[it.sub] ?? 0;
      if (it.art) v = v < 0 ? (artefactValue(it) - 5) * 7 : v + artefactValue(it) * 7;
      v = Math.max(20, v);
      break;
    }
    case "misc":
      v = ["MISC_HORN_OF_GERYON", "MISC_ZIGGURAT", "MISC_SHOP_VOUCHER"].includes(it.sub) ? 5000 : 400;
      break;
    case "talisman":
      v = TALISMAN_VALUE[it.sub] ?? 100;
      break;
    case "book":
      if (it.sub === "BOOK_MANUAL") return 800;
      if (it.sub === "BOOK_PARCHMENT") {
        const l = DATA.spells[it.spells?.[0] ?? ""]?.level ?? 1;
        v = l * l * 6 + 34;
      } else v = (it.spells ?? []).reduce((a, s) => a + Math.floor(Math.pow(DATA.spells[s]?.level ?? 1, 1.75) * 6 + 30), 0);
      break;
    case "staff":
      v = ident ? 250 : 120;
      break;
    default:
      v = 1;
  }
  return it.quantity * stepdown(Math.max(1, v));
}

/** shopping.cc _shop_get_item_value: greed multiplier, consumables scale harder with greed. */
export function itemPrice(it: Item, shop: Shop): number {
  const ident = shopIdentifies(shop.type);
  let r = Math.floor((shop.greed * itemValue(it, ident)) / 10);
  if (ident && ["potion", "scroll", "wand"].includes(it.cls)) r = Math.max(r, Math.floor((r * (15 + shop.greed)) / 30));
  return Math.max(1, r);
}

/** Whether a shop sells something without saying what it is: in antique shops, gear, and kinds of things you don't know yet. */
export function soldUnidentified(it: Item, shop: Shop): boolean {
  if (shopIdentifies(shop.type) || it.art?.unrand) return false;
  return it.cls === "weapon" || it.cls === "armour" || !ID.isKnown(it);
}

/** Name as shown in the shop: identifying shops reveal the item type; antique shops hide enchantments and brands. */
export function shopItemName(it: Item, shop: Shop): string {
  if (shopIdentifies(shop.type)) return itemName(it, { known: true });
  if ((it.cls === "weapon" || it.cls === "armour") && !it.art?.unrand) {
    const ego = it.brand && !["SPWPN_NORMAL", "SPARM_NORMAL"].includes(it.brand);
    return `${ego || it.art ? "runed " : it.plus > 0 ? "glowing " : ""}${baseName(it)}`;
  }
  return itemName(it);
}
