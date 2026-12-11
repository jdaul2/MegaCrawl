// The colour an item's name is written in, as Crawl's own menus colour them (dat/defaults/menu_colours.txt): the first rule that fits wins.
import { ID, type Item, itemName } from "../game/items";
import { mutCanDrink, mutEquipBlock } from "../game/mutations";
import { type Player, armourBlock } from "../game/player";

/** Crawl's sixteen colours, as they look on the web. */
export const CRAWL = {
  lightgrey: "#c0c0c0", darkgrey: "#6e6e6e", white: "#ffffff", red: "#d03a3a", lightred: "#ff6262", green: "#3cba3c", lightgreen: "#62ff62",
  cyan: "#30b8b8", lightcyan: "#62ffff", blue: "#4060ff", lightblue: "#7c96ff", magenta: "#c040c0", lightmagenta: "#ff62ff", yellow: "#ffff62", brown: "#b8862e",
};

/** Items to reach for when things go wrong. */
const EMERGENCY = new Set(["SCR_TELEPORTATION", "SCR_BLINKING", "SCR_FEAR", "SCR_FOG", "POT_HEAL_WOUNDS", "POT_HASTE", "POT_CURING", "POT_MAGIC"]);
/** Good to have, always. */
const GOOD = new Set(["SCR_ACQUIREMENT", "SCR_ENCHANT_WEAPON", "SCR_ENCHANT_ARMOUR", "SCR_BRAND_WEAPON", "SCR_REVELATION", "POT_EXPERIENCE", "POT_MIGHT", "POT_BRILLIANCE", "POT_RESISTANCE", "POT_ENLIGHTENMENT"]);
/** Useful, but they can hurt you too. */
const DANGEROUS = new Set(["SCR_IMMOLATION", "SCR_TORMENT", "SCR_NOISE", "SCR_POISON", "SCR_VULNERABILITY", "SCR_SUMMONING", "POT_BERSERK_RAGE"]);
const MUTAGENIC = new Set(["POT_MUTATION"]);
const BAD = new Set(["POT_DEGENERATION", "POT_DECAY", "POT_LIGNIFY"]);

/** Of no use to this character. */
function useless(it: Item, p: Player): boolean {
  if (it.cls === "potion") return !mutCanDrink(p);
  if (it.cls === "weapon" || it.cls === "armour" || it.cls === "jewellery" || it.cls === "staff") {
    if (mutEquipBlock(p, it)) return true;
    if (it.cls === "armour" && armourBlock(p, it.sub)) return true;
  }
  return false;
}

export function itemColour(it: Item, p?: Player, opts: { inPack?: boolean } = {}): string {
  const C = CRAWL, known = ID.isKnown(it);
  if (it.cls === "gold") return "#ffd700";
  if (p && useless(it, p)) return C.darkgrey;
  if (known && BAD.has(it.sub)) return C.lightred;
  const worn = !!p && opts.inPack !== false && !!p.isEquipped(it);
  if (it.cursed) return worn ? C.lightred : C.red;
  if (worn) return C.lightgreen;
  if (it.cls === "rune" || it.cls === "orb") return C.lightmagenta;
  if (it.art?.unrand) return C.lightcyan;
  if (it.art) return C.white;
  if (!known && (it.cls === "weapon" || it.cls === "armour") && /\b(runed|glowing|embroidered|shiny|dyed)\b/.test(itemName(it))) return C.lightblue;
  if ((it.cls === "weapon" || it.cls === "armour") && known && (it.brand || it.plus > 0)) return C.green;
  if (it.cls === "staff") return known ? C.green : C.lightblue;
  if (known && EMERGENCY.has(it.sub)) return C.yellow;
  if (known && GOOD.has(it.sub)) return C.cyan;
  if (known && MUTAGENIC.has(it.sub)) return C.lightmagenta;
  if (known && DANGEROUS.has(it.sub)) return C.magenta;
  if (it.cls === "misc") return C.lightcyan;
  if (!known && (it.cls === "potion" || it.cls === "scroll" || it.cls === "wand" || it.cls === "jewellery")) return C.lightblue;
  return C.lightgrey;
}
