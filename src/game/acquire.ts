// Scroll of acquirement (after Crawl's acquire.cc): three finished items from random categories plus a heap of gold. Everything
// on offer is something you can use and your god allows. The offer is kept until you take something, so backing out costs nothing.
import { DATA } from "../data";
import { oneChanceIn, pick, rollDice, shuffle, weighted } from "../rng";
import { skillKey, tileX, tileY } from "./actor";
import { cap } from "./combat";
import type { Game } from "./game";
import { ID, type Item, type ItemClass, forceArtefact, itemName, makeArmour, makeJewellery, makeWeapon, newItem } from "./items";
import { mutEquipBlock, mutLevel, mutOnRead } from "./mutations";
import { type Player, slotForArmour } from "./player";

const CLASSES: ItemClass[] = ["weapon", "armour", "jewellery", "staff", "book", "talisman"];
const GOOD_GODS = ["Zin", "the Shining One", "Elyvilon"];
const EVIL_BRANDS = ["SPWPN_PAIN", "SPWPN_DRAINING", "SPWPN_VAMPIRISM", "SPWPN_REAPING", "SPARM_DEATH"];
const SIZES = ["SIZE_TINY", "SIZE_LITTLE", "SIZE_SMALL", "SIZE_MEDIUM", "SIZE_LARGE", "SIZE_BIG", "SIZE_GIANT"];
/** Item level passed to the generators. */
const QUALITY = 40;

/** Skill level, or -1 if this character can never learn it. */
function talent(p: Player, raw: string): number {
  const sk = skillKey(raw);
  return !sk || p.apt(sk) <= -99 ? -1 : p.skill(sk);
}

/** Whether this character could use the item and their god wouldn't mind. */
export function acquirable(p: Player, it: Item): boolean {
  if (mutEquipBlock(p, it)) return false;
  const brand = it.brand ?? "";
  if (GOOD_GODS.includes(p.god ?? "") && EVIL_BRANDS.includes(brand)) return false;
  if (p.god === "Cheibriados" && brand === "SPWPN_SPEED") return false;
  if (p.god === "Dithmenos" && (brand === "SPWPN_FLAMING" || it.sub === "STAFF_FIRE")) return false;
  if (p.god === "Trog" && (it.cls === "staff" || it.cls === "book")) return false;
  switch (it.cls) {
    case "weapon": {
      const w = DATA.items.weapons[it.sub];
      if (!w || talent(p, w.skill) < 0) return false;
      if (SIZES.indexOf(p.size()) < SIZES.indexOf(w.min2h)) return false;
      return !(mutLevel(p, "MUT_MISSING_HAND") && p.isTwoHanded(it.sub));
    }
    case "armour": {
      const a = DATA.items.armour[it.sub], slot = slotForArmour(it.sub), ps = SIZES.indexOf(p.size());
      if (!a || !slot) return false;
      if (slot === "body" && (ps < SIZES.indexOf(a.fitMin) || ps > SIZES.indexOf(a.fitMax))) return false;
      if (slot === "boots" && (it.sub === "ARM_BARDING") !== ["Naga", "Armataur"].includes(p.species.name)) return false;
      return !(slot === "offhand" && it.sub !== "ARM_ORB" && mutLevel(p, "MUT_MISSING_HAND"));
    }
    case "staff": return talent(p, DATA.items.staves[it.sub]?.skill ?? "") >= 0;
    case "book": return !!it.spells?.some((s) => !p.library.has(s) && !p.spells.includes(s));
    case "talisman": return !mutLevel(p, "MUT_NO_FORMS") && p.apt("shapeshifting") > -99;
    default: return true;
  }
}

const MINOR_ARMOUR = ["ARM_CLOAK", "ARM_SCARF", "ARM_GLOVES", "ARM_HELMET", "ARM_HAT", "ARM_BOOTS", "ARM_BARDING", "ARM_ORB", "ARM_BUCKLER", "ARM_KITE_SHIELD", "ARM_TOWER_SHIELD"];

/** One candidate of a class, leaning towards what the character is good at; undefined if it came out too plain. */
function candidate(p: Player, cls: ItemClass): Item | undefined {
  switch (cls) {
    case "weapon": {
      const sub = weighted(Object.values(DATA.items.weapons).filter((w) => w.acquire > 0)
        .map((w) => [w.id, w.acquire * (1 + Math.max(0, talent(p, w.skill))) ** 2] as const));
      if (!sub) return undefined;
      const it = makeWeapon(QUALITY, sub);
      if (!it.art && oneChanceIn(4)) forceArtefact(it, QUALITY);
      return it.art || it.plus >= 3 || (it.plus >= 0 && it.brand && it.brand !== "SPWPN_NORMAL") ? it : undefined;
    }
    case "armour": {
      // Body armour as heavy as the character's skill can carry; otherwise empty slots first.
      const heavy = 4 + p.skill("armour") * 1.4, shield = p.skill("shields");
      const sub = oneChanceIn(3)
        ? weighted(Object.values(DATA.items.armour).filter((a) => a.slot === "SLOT_BODY_ARMOUR" && a.acquire > 1)
          .map((a) => [a.id, a.acquire / (1 + Math.abs(-a.ev / 10 - heavy) / 3)] as const))
        : weighted(MINOR_ARMOUR.filter((a) => DATA.items.armour[a]).map((a) => {
          const slot = slotForArmour(a)!;
          return [a, (p.equip[slot] ? 3 : 10) * (slot === "offhand" && a !== "ARM_ORB" ? (1 + shield) / 8 : 1)] as const;
        }));
      if (!sub) return undefined;
      const it = makeArmour(QUALITY, sub);
      if (!it.art && oneChanceIn(4)) forceArtefact(it, QUALITY);
      const rare = /DRAGON|TROLL|CRYSTAL/.test(it.sub);
      return it.plus >= 0 && (it.art || rare || it.plus >= 3 || (it.brand && it.brand !== "SPARM_NORMAL")) ? it : undefined;
    }
    case "jewellery": {
      const it = makeJewellery(QUALITY);
      if (!it.art && p.inventory.some((i) => i.sub === it.sub)) return undefined;
      if (!it.art && oneChanceIn(3)) forceArtefact(it, QUALITY);
      return it.plus >= 0 ? it : undefined;
    }
    case "staff": {
      const sub = weighted(Object.values(DATA.items.staves).map((s) => [s.id, (1 + Math.max(0, talent(p, s.skill))) ** 2] as const));
      return sub && !p.inventory.some((i) => i.sub === sub) ? newItem("staff", sub) : undefined;
    }
    case "book": {
      // Weighted by how many new spells it holds that suit the character's schools.
      const books = Object.values(DATA.items.books).filter((b) => b.spells.length > 1 && b.spells.every((s) => DATA.spells[s]));
      const worth = (spells: string[]) => spells.reduce((sum, s) => {
        if (p.library.has(s) || p.spells.includes(s)) return sum;
        const t = DATA.spells[s].schools.map((x) => talent(p, x));
        return t.some((k) => k < 0) ? sum : sum + 1 + t.reduce((a, k) => a + k, 0) / Math.max(1, t.length);
      }, 0);
      const b = weighted(books.map((bk) => [bk, worth(bk.spells)] as const).filter(([, w]) => w > 0));
      if (!b) return undefined;
      const it = newItem("book", b.id);
      it.spells = [...b.spells];
      return it;
    }
    case "talisman": return newItem("talisman", pick(Object.keys(DATA.items.talismans)));
    default: return undefined;
  }
}

/** The current offer, made the first time it's asked for. */
export function acquirementOffer(p: Player): Item[] {
  if (p.acquireOffer?.length) return p.acquireOffer;
  const offer: Item[] = [];
  for (const cls of shuffle([...CLASSES])) {
    if (offer.length === 3) break;
    for (let i = 0; i < 80; i++) {
      const it = candidate(p, cls);
      if (it && acquirable(p, it)) { offer.push(it); break; }
    }
  }
  offer.sort((a, b) => CLASSES.indexOf(a.cls) - CLASSES.indexOf(b.cls));
  const gold = newItem("gold", "gold");
  gold.quantity = 10 * (20 + rollDice(1, 20) + rollDice(1, 8) * rollDice(1, 8) * rollDice(1, 8));
  offer.push(gold);
  p.acquireOffer = offer;
  return offer;
}

/** Take one item of the offer: the scroll is used up and the rest vanishes. */
export function acquire(g: Game, scroll: Item, choice: Item): boolean {
  const p = g.player;
  if (!p.acquireOffer?.includes(choice) || !p.inventory.includes(scroll)) return false;
  mutOnRead(g);
  g.sfx({ k: "use", what: "read", sub: scroll.sub });
  g.vfx(`scroll:${scroll.sub}`, p.px, p.py);
  p.removeOne(scroll);
  p.acquireOffer = undefined;
  if (choice.cls === "jewellery") ID.identify(choice);
  g.level.dropItem(choice, tileX(p), tileY(p));
  g.msg(choice.cls === "gold" ? `${choice.quantity} gold pieces appear at your feet!`
    : `${cap(itemName(choice, { article: true, known: true }))} appears at your feet!`, "yellow");
  return true;
}
