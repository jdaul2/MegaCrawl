import { formCanDrink, formForTalisman, formName, formOf, formStatus, meldedSlots, shortfall } from "./forms";
import { endAfterlife } from "./respawn";
import { TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { F } from "../dungeon/feature";
import { pickMonster } from "../dungeon/population";
import { oneChanceIn, pick, random2, random2avg, randomRange } from "../rng";
import { addStatus, hasStatus, tileX, tileY } from "./actor";
import { cap } from "./combat";
import { fireDigging } from "./dig";
import type { Game } from "./game";
import { isFragile, onTakenOff } from "./gear";
import { ID, type Item, itemName, makeItem } from "./items";
import { talkNoise, talkSeeUse } from "./talk";
import { cloudArea } from "./magic";
import type { Monster } from "./monster";
import { dipInFountain, fountainNear } from "./fountains";
import { offered } from "./setpieces";
import { EQUIP_SLOTS, type EquipSlot, type Player, armourBlock, slotForArmour } from "./player";
import { doSummon, fireGeneric, fireZap } from "./spells";
import {
  mutCanDrink, mutCanRead, mutEquipBlock, mutLevel, mutOnPotion, mutOnRead, mutOnZap, mutQuadrumanous, mutWandPower, potionOfMutation, tormentFactor,
} from "./mutations";

/** How long the smoke of a scroll of fog hangs around. */
const FOG_SECONDS = 28;

const WAND_ZAPS: Record<string, string[]> = {
  WAND_FLAME: ["ZAP_THROW_FLAME", "ZAP_BOLT_OF_FIRE"],
  WAND_ICEBLAST: ["ZAP_ICEBLAST"],
  WAND_ACID: ["ZAP_CORROSIVE_BOLT", "ZAP_ACID"],
  WAND_LIGHT: ["ZAP_BOLT_OF_LIGHT", "ZAP_LIGHT_BEAM", "ZAP_BOLT_OF_LIGHT"],
  WAND_QUICKSILVER: ["ZAP_QUICKSILVER_BOLT"],
  WAND_PARALYSIS: ["ZAP_PARALYSE"],
  WAND_CHARMING: ["ZAP_CHARMING"],
  WAND_POLYMORPH: ["ZAP_POLYMORPH"],
  WAND_DIGGING: ["ZAP_DIG"],
  WAND_MINDBURST: ["ZAP_MINDBURST"],
  WAND_ROOTS: ["ZAP_ROOTS"],
  WAND_WARPING: ["ZAP_WARPING", "ZAP_BLINKBOLT"],
};

function wandZap(sub: string): string | undefined {
  for (const z of WAND_ZAPS[sub] ?? []) if (DATA.zaps[z]) return z;
  return undefined;
}

function spendAction(g: Game, turns = 1): void {
  g.player.attackCooldown = Math.max(g.player.attackCooldown, TURN_SECONDS * turns);
}

// ---------------------------------------------------------------------------
// Equipment
// ---------------------------------------------------------------------------

/** Equipment slots an item can go in (empty if it can't be equipped). */
export function equipSlotsFor(item: Item, p?: Player): EquipSlot[] {
  // Coglins can wield a one-handed weapon in their off hand.
  if (item.cls === "weapon" && p && mutLevel(p, "MUT_WIELD_OFFHAND") && !p.isTwoHanded(item.sub)) return ["weapon", "offhand"];
  if (item.cls === "weapon" || item.cls === "staff") return ["weapon"];
  if (item.cls === "armour") {
    const s = slotForArmour(item.sub);
    return s ? [s] : [];
  }
  if (item.cls === "jewellery") return DATA.items.jewellery[item.sub]?.kind === "amulet" ? ["amulet"] : ["ring1", "ring2"];
  if (item.cls === "talisman") return ["talisman"];
  return [];
}

/** Changes your equipment, and then sees to what you took off in the process. */
function change(g: Game, f: () => void): void {
  const p = g.player, before = Object.values(p.equip);
  f();
  const now = Object.values(p.equip);
  for (const it of before) if (it && !now.includes(it)) onTakenOff(g, it);
  p.recalc();
}

/** Asks before something is destroyed by taking it off. Returns true if there is nothing to ask. */
function sureAbout(g: Game, it: Item | undefined, go: () => void): boolean {
  if (!it || !isFragile(it) || !g.hooks.choose) return true;
  g.hooks.choose(`Your ${itemName(it)} will crumble to dust if you take it off.`, [{ key: "y", label: "Take it off and destroy it", value: "yes" }, { key: "n", label: "Keep it on", value: "no" }], (v) => { if (v === "yes") go(); });
  return false;
}

/**
 * Equip an item. `want` picks a specific slot (e.g. which ring finger); otherwise
 * the first free valid slot is used. Moving an already-equipped item between
 * valid slots (ring1 <-> ring2) is supported.
 */
export function equipItem(g: Game, item: Item, want?: EquipSlot, sure = false): void {
  change(g, () => putOn(g, item, want, sure));
  if (g.player.isEquipped(item)) item.used = 1;
}

function putOn(g: Game, item: Item, want: EquipSlot | undefined, sure: boolean): void {
  const p = g.player;
  if (hasStatus(p, "berserk")) { g.msg("You are too berserk to change equipment!", "lightred"); return; }
  const block = mutEquipBlock(p, item);
  if (block) { g.msg(block, "lightred"); return; }
  const valid = equipSlotsFor(item, p);
  if (want && !valid.includes(want)) { g.msg("That doesn't go there.", "darkgrey"); return; }
  const prev = p.isEquipped(item);
  if (prev && (prev === want || (!want && valid.length === 1))) return;
  if (prev && item.cursed) { g.msg(`${itemName(item)} is bound to you by Ashenzari's curse.`, "lightred"); return; }
  // An item bound by a curse can't be displaced.
  const target = (item.cls === "weapon" || item.cls === "staff") && want === "offhand" ? "offhand" : item.cls === "weapon" || item.cls === "staff" ? "weapon" : item.cls === "armour" ? slotForArmour(item.sub)
    : item.cls === "jewellery" ? (DATA.items.jewellery[item.sub]?.kind === "amulet" ? "amulet" : want ?? (!p.equip.ring1 ? "ring1" : !p.equip.ring2 ? "ring2" : p.equip.ring1?.cursed ? "ring2" : "ring1")) : item.cls === "talisman" ? "talisman" : undefined;
  if (target && p.equip[target as EquipSlot]?.cursed && p.equip[target as EquipSlot] !== item) {
    g.msg(`Your ${itemName(p.equip[target as EquipSlot]!)} is cursed: you can't remove it.`, "lightred");
    return;
  }
  const gone = target ? p.equip[target as EquipSlot] : undefined;
  if (!sure && gone !== item && !sureAbout(g, gone, () => equipItem(g, item, want, true))) return;
  // What a form has melded can't be put on until you are yourself again.
  const shape = formOf(p);
  if (shape && target && meldedSlots(shape).includes(target as EquipSlot)) { g.msg(`You can't use that as a ${formName(shape).toLowerCase()}.`, "lightred"); return; }
  if (item.cls === "talisman") { takeShape(g, item); return; }
  // Ru's sacrifice of a hand: no shields or two-handed weapons.
  if (mutLevel(p, "MUT_MISSING_HAND") && ((item.cls === "weapon" && p.isTwoHanded(item.sub)) || (item.cls === "armour" && slotForArmour(item.sub) === "offhand" && item.sub !== "ARM_ORB"))) {
    g.msg("You only have one hand left.", "lightred");
    return;
  }
  if (prev) delete p.equip[prev];
  const wieldTurns = mutLevel(p, "MUT_SLOW_WIELD") ? 3 : 1;
  if ((item.cls === "weapon" || item.cls === "staff") && want === "offhand") {
    const main = p.equip.weapon;
    if (main?.cls === "weapon" && p.isTwoHanded(main.sub)) {
      g.msg("You can't hold a second weapon alongside a two-handed one.", "lightred");
      if (prev) p.equip[prev] = item;
      return;
    }
    p.equip.offhand = item;
    g.sfx({ k: "use", what: "wield" });
    g.msg(`${p.letterOf(item)} - ${itemName(item)} (off hand)`, "white");
    spendAction(g, wieldTurns);
    return;
  }
  if (item.cls === "weapon" || item.cls === "staff") {
    const off = p.equip.offhand;
    if (item.cls === "weapon" && p.isTwoHanded(item.sub) && off && off.sub !== "ARM_ORB" && (off.cls === "weapon" || !mutQuadrumanous(p))) {
      g.msg(off.cls === "weapon" ? "You can't wield a two-handed weapon while holding an off-hand weapon." : "You can't wield a two-handed weapon with a shield.", "lightred");
      if (prev) p.equip[prev] = item;
      return;
    }
    p.equip.weapon = item;
    g.sfx({ k: "use", what: "wield" });
    g.msg(`${p.letterOf(item)} - ${itemName(item)} (weapon)`, "white");
    spendAction(g, wieldTurns);
    return;
  }
  if (item.cls === "armour") {
    const slot = slotForArmour(item.sub);
    if (!slot) return;
    const a = DATA.items.armour[item.sub];
    if (slot === "offhand" && p.equip.weapon?.cls === "weapon" && p.isTwoHanded(p.equip.weapon.sub) && item.sub !== "ARM_ORB" && !mutQuadrumanous(p)) {
      g.msg("You can't wear a shield with a two-handed weapon.", "lightred");
      return;
    }
    const why = a && armourBlock(p, item.sub);
    if (why) {
      g.msg(why, "lightred");
      if (prev) p.equip[prev] = item;
      return;
    }
    p.equip[slot] = item;
    g.sfx({ k: "use", what: "wear" });
    g.msg(`${p.letterOf(item)} - ${itemName(item)} (worn)`, "white");
    spendAction(g, slot === "body" ? 5 : 1);
    p.recalc();
    return;
  }
  if (item.cls === "jewellery") {
    const kind = DATA.items.jewellery[item.sub]?.kind;
    let slot: EquipSlot;
    if (kind === "amulet") slot = "amulet";
    else slot = want ?? (!p.equip.ring1 ? "ring1" : !p.equip.ring2 ? "ring2" : "ring1");
    const displaced = p.equip[slot];
    if (prev && displaced && displaced !== item) p.equip[prev] = displaced;
    p.equip[slot] = item;
    g.sfx({ k: "use", what: "wear" });
    const wasKnown = ID.isKnown(item);
    ID.identify(item);
    g.msg(`${p.letterOf(item)} - ${itemName(item)} (${slot === "amulet" ? "around neck" : "on hand"})${wasKnown ? "" : " — identified!"}`, "white");
    if (item.sub === "RING_FLIGHT") g.msg("You feel buoyant.", "lightcyan");
    p.recalc();
    spendAction(g);
    return;
  }
  g.msg("You can't equip that.", "darkgrey");
}

export function unequipItem(g: Game, item: Item, sure = false): void {
  change(g, () => takeOff(g, item, sure));
}

function takeOff(g: Game, item: Item, sure: boolean): void {
  const p = g.player;
  const slot = p.isEquipped(item);
  if (!slot) return;
  if (hasStatus(p, "berserk")) { g.msg("You are too berserk to change equipment!", "lightred"); return; }
  if (item.cursed) { g.msg(`${itemName(item)} is bound to you by Ashenzari's curse.`, "lightred"); return; }
  if (!sure && !sureAbout(g, item, () => unequipItem(g, item, true))) return;
  if (slot === "talisman") { leaveShape(g); return; }
  delete p.equip[slot];
  g.msg(`You ${slot === "weapon" || item.cls === "weapon" ? "unwield" : "remove"} ${itemName(item)}.`, "lightgrey");
  p.recalc();
  spendAction(g, slot === "body" ? 5 : (item.cls === "weapon" || item.cls === "staff") && mutLevel(p, "MUT_SLOW_WIELD") ? 3 : 1);
}

export function dropItem(g: Game, item: Item): void {
  const p = g.player;
  // Into a blessed fountain, if you stand at one: what comes of it, you keep.
  const well = p.inventory.includes(item) ? fountainNear(g, true) : undefined;
  if (well && dipInFountain(g, item, well[0], well[1])) return;
  const worn = !!p.isEquipped(item);
  if (worn) { item.used = 1; unequipItem(g, item); }
  if (p.isEquipped(item) || !p.inventory.includes(item)) return;
  p.inventory = p.inventory.filter((i) => i !== item);
  if (p.quiver === item.uid) p.quiver = null;
  if (offered(g, item, worn)) return;
  item.dropped = true;
  g.level.dropItem(item, tileX(p), tileY(p));
  g.msg(`You drop ${itemName(item, { article: true })}.`, "lightgrey");
}

// ---------------------------------------------------------------------------
// Consumables
// ---------------------------------------------------------------------------

export function quaff(g: Game, item: Item): void {
  const p = g.player;
  if (item.cls !== "potion") return;
  if (!formCanDrink(p)) { g.msg("You can't drink in this form.", "lightred"); return; }
  if (!mutCanDrink(p)) { g.msg(mutLevel(p, "MUT_NO_DRINK") ? "You can't drink." : "You have sacrificed the ability to drink potions (except when badly injured).", "lightred"); return; }
  const wasKnown = ID.isKnown(item);
  const noHeal = mutLevel(p, "MUT_NO_POTION_HEAL") > 0;
  const hp0 = p.hp, mp0 = p.mp;
  const before = new Map(p.status);
  p.removeOne(item);
  g.sfx({ k: "use", what: "quaff", sub: item.sub });
  talkSeeUse(g, "drink");
  g.vfx(`potion:${item.sub}`, p.px, p.py);
  spendAction(g);
  switch (item.sub) {
    case "POT_CURING":
      p.hp = Math.min(p.maxHp, p.hp + 5 + random2(7));
      p.status.delete("poison"); p.status.delete("confused"); p.status.delete("corroded");
      g.msg("You feel better.", "green");
      break;
    case "POT_HEAL_WOUNDS":
      p.hp = Math.min(p.maxHp, p.hp + 10 + random2avg(28, 3));
      g.msg("You feel much better.", "green");
      break;
    case "POT_HASTE": addStatus(p, "hasted", (40 + random2(41)) * TURN_SECONDS); g.msg("You feel yourself speed up.", "yellow"); break;
    case "POT_MIGHT": addStatus(p, "might", (35 + random2(30)) * TURN_SECONDS); g.msg("You feel very mighty all of a sudden.", "yellow"); break;
    case "POT_BRILLIANCE": addStatus(p, "brilliance", (35 + random2(30)) * TURN_SECONDS); g.msg("You feel clever all of a sudden.", "yellow"); break;
    case "POT_ENLIGHTENMENT":
      addStatus(p, "flying", 60 * TURN_SECONDS);
      addStatus(p, "enlightened", 60 * TURN_SECONDS);
      g.msg("You feel enlightened and float into the air.", "lightcyan");
      break;
    case "POT_ATTRACTION":
      for (const m of g.level.monsters) {
        if (m.team !== "hostile" || Math.hypot(m.px - p.px, m.py - p.py) > 7) continue;
        g.alertMonster(m);
        const s = g.freeSpotNear(tileX(p), tileY(p), 2, true);
        if (s) g.moveActorTo(m, s[0], s[1]);
      }
      g.msg("You feel magnetic.", "magenta");
      break;
    case "POT_CANCELLATION":
      for (const k of [...p.status.keys()]) if (k !== "poison") p.status.delete(k);
      g.msg("You feel magically purged.", "lightgrey");
      break;
    case "POT_AMBROSIA":
      addStatus(p, "confused", 6);
      p.hp = Math.min(p.maxHp, p.hp + 10 + random2(15));
      p.mp = Math.min(p.maxMp, p.mp + 5 + random2(10));
      g.msg("You feel divinely restored... and a little confused.", "yellow");
      break;
    case "POT_INVISIBILITY": addStatus(p, "invisible", (30 + random2(20)) * TURN_SECONDS); g.msg("You fade into invisibility!", "lightblue"); break;
    case "POT_MOONSHINE": addStatus(p, "confused", 8); g.msg("You feel very drunk.", "magenta"); break;
    case "POT_EXPERIENCE": {
      const apt = p.apt("xp");
      void apt;
      const need = Math.max(1, Math.floor(p.xp * 0.35) + 10 * p.xl);
      for (const l of p.gainExp(need)) g.msg(l, "yellow");
      g.msg("A flood of memories washes over you.", "yellow");
      break;
    }
    case "POT_MAGIC": p.mp = Math.min(p.maxMp, p.mp + 10 + random2avg(28, 3)); g.msg("Magic courses through your body.", "lightblue"); break;
    case "POT_BERSERK_RAGE":
      if (hasStatus(p, "exhausted")) { g.msg("You are too exhausted to go berserk.", "lightred"); break; }
      addStatus(p, "berserk", (15 + random2(10)) * TURN_SECONDS);
      p.recalc();
      p.hp = Math.min(p.maxHp, Math.floor(p.hp * 1.5));
      g.msg("You feel yourself go berserk!", "lightred");
      break;
    case "POT_MUTATION":
      if (p.worships("Zin", 6)) { g.msg("Zin cleanses the potion of mutation.", "white"); break; }
      g.msg("You feel extremely strange.", "magenta");
      potionOfMutation(g);
      break;
    case "POT_RESISTANCE": addStatus(p, "resistance", (35 + random2(30)) * TURN_SECONDS); g.msg("You feel protected.", "lightcyan"); break;
    case "POT_LIGNIFY":
      addStatus(p, "lignified", 25 * TURN_SECONDS);
      addStatus(p, "ozocubu", 25 * TURN_SECONDS);
      g.msg("Your body becomes as tough and rigid as a tree!", "green");
      break;
    default:
      g.msg("That tasted strange.", "lightgrey");
  }
  if (noHeal && p.hp > hp0) {
    // Vine Stalkers (level 2) get no healing at all; level 1 halves it.
    p.hp = mutLevel(p, "MUT_NO_POTION_HEAL") >= 2 ? hp0 : hp0 + Math.floor((p.hp - hp0) / 2);
    g.msg("Your body rejects the potion's healing.", "darkgrey");
  }
  if (p.hasJewel("AMU_CHEMISTRY") && p.mp < p.maxMp) { p.mp = Math.min(p.maxMp, p.mp + 5); g.msg("Your amulet draws magic from the potion.", "lightblue"); }
  mutOnPotion(g, item.sub, hp0, mp0, before);
  if (!wasKnown) g.identifyMessage(item);
}

/** Armour that no enchantment takes to. */
const UNENCHANTABLE = new Set(["ARM_QUICKSILVER_DRAGON_ARMOUR", "ARM_SCARF", "ARM_ORB"]);

/** How far a kind of armour can be enchanted, as in Crawl (armour_max_enchant). */
export function armourMaxEnchant(sub: string): number {
  const a = DATA.items.armour[sub];
  if (!a || UNENCHANTABLE.has(sub)) return 0;
  if (a.slot === "SLOT_BODY_ARMOUR" || sub === "ARM_BARDING") return a.ac;
  // 3 / 5 / 8 for bucklers, kite shields and tower shields.
  if (a.slot === "SLOT_OFFHAND") return Math.trunc((a.ac - 3) / 2) + 3;
  return 2;
}

/** Whether a scroll of enchant armour would do anything for this. */
export function canEnchantArmour(p: Player, i: Item): boolean {
  return i.cls === "armour" && i.plus < armourMaxEnchant(i.sub) && !(i.art && (i.art.unrand || !mutLevel(p, "MUT_ARTEFACT_ENCHANTING")));
}

export interface ReadResult {
  /** The scroll, if it is only used up once you've chosen. */
  scroll?: Item;
  needsTarget?: "identify" | "enchant_weapon" | "enchant_armour" | "brand_weapon" | "amnesia" | "acquirement";
}

export function read(g: Game, item: Item): ReadResult {
  const p = g.player;
  if (item.cls === "scroll" && !mutCanRead(p)) { g.msg("You have sacrificed the ability to read (except when badly injured).", "lightred"); return {}; }
  if (item.cls === "book") {
    let added = 0;
    for (const s of item.spells ?? []) {
      if (DATA.spells[s] && !p.library.has(s)) { p.library.add(s); added++; }
    }
    p.inventory = p.inventory.filter((i) => i !== item);
    g.sfx({ k: "use", what: "read", sub: "book" });
    g.vfx("scroll:book", p.px, p.py);
    // Djinn learn spells naturally: they're ready to cast at once.
    if (added && mutLevel(p, "MUT_INNATE_CASTER")) {
      for (const s of item.spells ?? []) if (DATA.spells[s] && !p.spells.includes(s) && p.spells.length < 21) p.spells.push(s);
      g.msg(`The knowledge of ${added} spell${added > 1 ? "s" : ""} flows into you.`, "lightblue");
    } else if (added) g.msg(`You add ${added} spell${added > 1 ? "s" : ""} to your library. Memorise them from the spell menu (Z).`, "lightblue");
    else g.msg("You already know all the spells in it.", "lightgrey");
    spendAction(g);
    return {};
  }
  if (item.cls !== "scroll") return {};
  if (hasStatus(p, "berserk")) { g.msg("You are too berserk to read!", "lightred"); return {}; }
  if (hasStatus(p, "confused")) { g.msg("You're too confused to read!", "lightred"); return {}; }
  if (item.sub === "SCR_ACQUIREMENT") {
    // Only used up once something is chosen (see acquire.ts).
    g.identifyMessage(item);
    return { needsTarget: "acquirement", scroll: item };
  }
  const wasKnown = ID.isKnown(item);
  // A known scroll of identify with nothing left to learn stays in the pack (as in Crawl); an unknown one is spent learning what it is.
  if (wasKnown && item.sub === "SCR_IDENTIFY" && !p.inventory.some((i) => i !== item && !ID.isKnown(i))) {
    g.msg("You have nothing to identify.", "darkgrey");
    return {};
  }
  // Nor is a known scroll of enchant armour wasted when nothing you have can take it.
  if (wasKnown && item.sub === "SCR_ENCHANT_ARMOUR" && !p.inventory.some((i) => canEnchantArmour(p, i))) {
    g.msg("You have no armour that can be enchanted further.", "darkgrey");
    return {};
  }
  mutOnRead(g);
  g.sfx({ k: "use", what: "read", sub: item.sub });
  g.vfx(`scroll:${item.sub}`, p.px, p.py);
  // The words of a scroll are spoken as it burns away: whatever is near hears it.
  g.noise(tileX(p), tileY(p), 6);
  talkSeeUse(g, "read");
  spendAction(g);
  const sub = item.sub;
  const targeted: Record<string, ReadResult["needsTarget"]> = {
    SCR_IDENTIFY: "identify", SCR_ENCHANT_WEAPON: "enchant_weapon", SCR_ENCHANT_ARMOUR: "enchant_armour",
    SCR_BRAND_WEAPON: "brand_weapon", SCR_AMNESIA: "amnesia",
  };
  if (targeted[sub]) {
    if (!wasKnown) g.identifyMessage(item);
    p.removeOne(item);
    return { needsTarget: targeted[sub] };
  }
  p.removeOne(item);
  switch (sub) {
    case "SCR_TELEPORTATION": g.scheduleTeleport(3 + random2(3)); break;
    case "SCR_BLINKING": blinkToAim(g); break;
    case "SCR_FEAR":
      for (const m of g.visibleFoes(p, 7.5)) if (!m.isPlayer && !g.willpowerResists(m, 60)) addStatus(m, "afraid", 12);
      g.msg("You assume a fearsome visage.", "lightred");
      break;
    case "SCR_NOISE":
      g.msg("The scroll lets out a deafening blast of trumpets!", "yellow");
      for (const v of g.floor?.games ?? []) if (v !== g && Math.hypot(v.player.px - p.px, v.player.py - p.py) < 30) v.msg("You hear a deafening blast of trumpets!", "yellow");
      g.sfx({ k: "horn", x: p.px, y: p.py });
      g.noise(tileX(p), tileY(p), 30, 14);
      talkNoise(g);
      break;
    case "SCR_SUMMONING":
      doSummon({ g, caster: p, spell: DATA.spells.SPELL_SUMMON_SMALL_MAMMAL ?? Object.values(DATA.spells)[0], power: 50 + g.depthLevel() * 4, dirX: g.aimX, dirY: g.aimY },
        [], 2, 9999);
      break;
    case "SCR_BUTTERFLIES":
      doSummon({ g, caster: p, spell: Object.values(DATA.spells)[0], power: 10, dirX: g.aimX, dirY: g.aimY }, ["butterfly"], randomRange(4, 7), 30);
      break;
    case "SCR_TORMENT":
      for (const a of [p, ...g.visibleFoes(p, 7.5)]) {
        const tf = a.isPlayer ? tormentFactor(p) : 1;
        if (a.resist("neg") >= 3 || !tf) continue;
        const loss = Math.floor(a.hp / 2 * tf);
        if (a.isPlayer) g.damagePlayer(loss, "a scroll of torment");
        else {
          g.msg(`${cap(a.name(true))} writhes in torment!${g.harmNote(a, loss, p)}`, "white");
          g.damageMonster(a as Monster, loss, p, "torment");
        }
      }
      g.msg("Your body is wracked with pain!", "lightred");
      g.flash(0x600000);
      break;
    case "SCR_IMMOLATION":
      g.msg("The scroll explodes in your hands!", "lightred");
      for (const m of g.visibleFoes(p, 7.5)) g.explodeAt(m.px, m.py, p, { n: 3, s: 10 }, "BEAM_FIRE", 1, "fiery explosion");
      break;
    case "SCR_POISON":
      for (const m of g.visibleFoes(p, 7.5)) g.poison(m, 8, p);
      g.poison(p, 3, p);
      cloudArea(g, tileX(p), tileY(p), 3, "poison", 6, p, 20, (x, y) => x === tileX(p) && y === tileY(p));
      g.msg("Noxious fumes pour from the scroll!", "lightgreen");
      break;
    case "SCR_REVELATION": g.revealLevel(); g.msg("You feel aware of your surroundings.", "lightblue"); break;
    case "SCR_FOG":
      // About fifty cells of smoke that nobody can see through, and that take a good while to clear.
      cloudArea(g, tileX(p), tileY(p), 4, "fog", FOG_SECONDS, p, 0);
      addStatus(p, "fogged", 0.6);
      // Whoever can't see you any more loses track of you.
      for (const m of g.level.monsters) {
        if (m.team === "hostile" && m.state === "hunt" && Math.hypot(m.px - p.px, m.py - p.py) < 12 && !g.level.los(m.tx, m.ty, tileX(p), tileY(p))) { m.state = "wander"; m.goalX = -1; }
      }
      g.msg("The scroll dissolves into thick smoke, and it spreads all around you.", "lightgrey");
      g.effectBurst(p.px, p.py, 0x909090, 2.5, "smoke");
      break;
    case "SCR_VULNERABILITY":
      for (const m of g.visibleFoes(p, 7.5)) addStatus(m, "vulnerable", 20);
      addStatus(p, "vulnerable", 20);
      g.msg("You feel your willpower drain away.", "magenta");
      break;
    case "SCR_SILENCE":
      for (const m of g.visibleFoes(p, 7.5)) addStatus(m, "silenced", 15);
      addStatus(p, "silenced", 15);
      g.msg("Everything around you becomes silent.", "lightgrey");
      break;
    default:
      g.msg("Nothing appears to happen.", "darkgrey");
  }
  if (!wasKnown) g.identifyMessage(item);
  return {};
}

export function applyReadTarget(g: Game, kind: Exclude<NonNullable<ReadResult["needsTarget"]>, "acquirement">, target: Item | string | undefined): void {
  const p = g.player;
  switch (kind) {
    case "identify":
      if (target && typeof target !== "string") {
        ID.identify(target);
        g.msg(`${p.letterOf(target)} - ${itemName(target)}`, "lightblue");
      }
      break;
    case "enchant_weapon": {
      const w = (typeof target !== "string" && target) || p.equip.weapon;
      if (!w || w.cls !== "weapon") { g.msg("Your hands tingle.", "lightgrey"); break; }
      if (w.plus >= 9) { g.msg("Your weapon can't be enchanted further.", "lightgrey"); break; }
      if (w.art && (w.art.unrand || !mutLevel(p, "MUT_ARTEFACT_ENCHANTING"))) { g.msg("Your weapon's magic resists the enchantment.", "lightgrey"); break; }
      w.plus++;
      g.vfx("enchant:weapon", p.px, p.py, 0xff3020);
      g.msg(`${cap(itemName(w))} glows red for a moment.`, "lightred");
      break;
    }
    case "enchant_armour": {
      const a = (typeof target !== "string" && target) || [p.equip.body, ...Object.values(p.equip)].find((i) => i && canEnchantArmour(p, i)) || p.equip.body;
      if (!a || a.cls !== "armour") { g.msg("Your skin glows momentarily.", "lightgrey"); break; }
      if (a.art && (a.art.unrand || !mutLevel(p, "MUT_ARTEFACT_ENCHANTING"))) { g.msg(`${cap(itemName(a))}'s magic resists the enchantment.`, "lightgrey"); break; }
      if (!canEnchantArmour(p, a)) { g.msg(`${cap(itemName(a))} can't be enchanted further.`, "lightgrey"); break; }
      a.plus++;
      g.vfx("enchant:armour", p.px, p.py, 0xe0e8ff);
      g.msg(`${cap(itemName(a))} glows silver for a moment.`, "white");
      p.recalc();
      break;
    }
    case "brand_weapon": {
      const w = (typeof target !== "string" && target) || p.equip.weapon;
      if (!w || w.cls !== "weapon") { g.msg("Your hands tingle.", "lightgrey"); break; }
      w.brand = pick(["SPWPN_FLAMING", "SPWPN_FREEZING", "SPWPN_ELECTROCUTION", "SPWPN_VENOM", "SPWPN_DRAINING", "SPWPN_HOLY_WRATH", "SPWPN_PROTECTION", "SPWPN_SPEED", "SPWPN_VAMPIRISM", "SPWPN_HEAVY"]);
      g.vfx("enchant:brand", p.px, p.py, 0xffe060);
      g.msg(`${cap(itemName(w))} is enveloped in power!`, "yellow");
      break;
    }
    case "amnesia":
      if (typeof target === "string") {
        p.spells = p.spells.filter((s) => s !== target);
        g.msg(`You forget ${DATA.spells[target]?.name}.`, "magenta");
      }
      break;
  }
}

function blinkToAim(g: Game): void {
  const p = g.player;
  const l = g.level;
  let tx = tileX(p), ty = tileY(p);
  for (let d = 1; d <= 7; d++) {
    const x = Math.floor(p.px + g.aimX * d), y = Math.floor(p.py + g.aimY * d);
    if (l.solid(x, y) || l.monsterAt(x, y)) break;
    tx = x; ty = y;
  }
  g.effectBurst(p.px, p.py, 0xc080ff, 0.8, "blink");
  g.moveActorTo(p, tx, ty);
  g.effectBurst(p.px, p.py, 0xc080ff, 0.8, "blink");
  g.msg("You blink.", "lightmagenta");
}

export function zapWand(g: Game, item: Item): void {
  const p = g.player;
  if (mutLevel(p, "MUT_NO_ARTIFICE")) { g.msg("You have sacrificed artifice: you can't use wands.", "darkgrey"); return; }
  if ((item.charges ?? 0) <= 0) { g.msg("This wand has no charges left.", "darkgrey"); return; }
  if (p.attackCooldown > 0) return;
  item.charges = (item.charges ?? 1) - 1;
  g.sfx({ k: "use", what: "zap" });
  spendAction(g);
  const power = mutWandPower(p, 15 + Math.floor(p.skill("evocations") * 5));
  p.exercise("evocations", 1);
  mutOnZap(g);
  const wasKnown = ID.isKnown(item);
  const [dx, dy] = g.aimDirTo(g.aimTarget);
  g.hooks.swing?.("cast", 0xffffa0);
  const z = wandZap(item.sub);
  if (item.sub === "WAND_DIGGING") {
    fireDigging(g, 12);
  } else if (z) {
    if (g.aimTarget) endAfterlife(g);
    fireZap(g, p, z, power, { dirX: dx, dirY: dy });
  } else {
    fireGeneric(g, p, { dirX: dx, dirY: dy, name: "bolt", colour: 0xffffff, dice: { n: 3, s: 6 + power / 6 }, flavour: "BEAM_MMISSILE", ac: "half" });
  }
  if (!wasKnown) g.identifyMessage(item);
  if (item.charges <= 0) g.msg("The wand is now empty.", "darkgrey");
}

export function evoke(g: Game, item: Item): void {
  const p = g.player;
  if (item.cls === "wand") { zapWand(g, item); return; }
  // A talisman is put on to change, and taken off to change back.
  if (item.cls === "talisman") { if (p.isEquipped(item)) unequipItem(g, item); else equipItem(g, item); return; }
  if (mutLevel(p, "MUT_NO_ARTIFICE")) { g.msg("You have sacrificed artifice: you can't use evokers.", "darkgrey"); return; }
  if (item.cls !== "misc") return;
  if ((item.charges ?? 0) <= 0) { g.msg("That item needs time to recharge.", "darkgrey"); return; }
  item.charges = (item.charges ?? 1) - 1;
  g.sfx({ k: "use", what: "zap" });
  spendAction(g);
  p.exercise("evocations", 1);
  const power = 15 + Math.floor(p.skill("evocations") * 6);
  const [dx, dy] = g.aimDirTo(g.aimTarget);
  const ctx = { g, caster: p, spell: Object.values(DATA.spells)[0], power, dirX: dx, dirY: dy };
  switch (item.sub) {
    case "MISC_BOX_OF_BEASTS": {
      const d = pickMonster("BRANCH_LAIR", Math.max(1, Math.floor(p.skill("evocations") / 3) + 1), false);
      doSummon(ctx, d ? [d.name] : ["jackal"], 1, 40);
      break;
    }
    case "MISC_SACK_OF_SPIDERS": doSummon(ctx, ["jumping spider", "wolf spider", "redback"], randomRange(2, 3), 30); break;
    case "MISC_LIGHTNING_ROD":
      fireZap(g, p, DATA.zaps.ZAP_LIGHTNING_BOLT ? "ZAP_LIGHTNING_BOLT" : Object.keys(DATA.zaps)[0], power, { dirX: dx, dirY: dy });
      break;
    case "MISC_PHIAL_OF_FLOODS":
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
        const tx = Math.floor(p.px + dx * 3) + x, ty = Math.floor(p.py + dy * 3) + y;
        if (g.level.get(tx, ty) === F.FLOOR) g.level.set(tx, ty, F.SHALLOW_WATER);
      }
      g.hooks.featChanged?.();
      g.msg("Water floods out of the phial!", "lightblue");
      break;
    case "MISC_GRAVITAMBOURINE":
      for (const m of g.visibleFoes(p, 6)) {
        const s = g.freeSpotNear(tileX(p), tileY(p), 2, true);
        if (s && !m.isPlayer) g.moveActorTo(m, s[0], s[1]);
        const d = 2 + random2(power / 6);
        g.msg(`Gravity wrenches ${m.name(true)}.${g.harmNote(m, d, p)}`, "white");
        g.damageMonster(m as Monster, d, p, "gravity");
      }
      g.msg("Gravity warps around you!", "magenta");
      break;
    case "MISC_CONDENSER_VANE":
      for (const m of g.visibleFoes(p, 6)) {
        const d = 3 + random2(power / 5);
        g.msg(`The clouds engulf ${m.name(true)}.${g.harmNote(m, d, p)}`, "white");
        g.damageMonster(m as Monster, d, p, "cloud");
        addStatus(m, "confused", 3);
      }
      g.msg("The vane spins and clouds billow forth.", "lightgrey");
      break;
    case "MISC_TIN_OF_TREMORSTONES":
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: "tremorstone", colour: 0xa08060, dice: { n: 3, s: 8 + power / 10 }, explode: 1, speed: 10, flavour: "BEAM_FRAG" });
      break;
    case "MISC_PHANTOM_MIRROR": {
      const t = g.aimTarget;
      if (t && !t.def.unique) {
        const m = g.summonNear(p, t.def, 25);
        if (m) g.msg(`A reflection of ${t.name(true)} appears!`, "lightcyan");
      } else g.msg("The mirror reflects nothing.", "darkgrey");
      break;
    }
    default:
      g.msg("Nothing happens.", "darkgrey");
  }
}

/** You put on a talisman: what the form suppresses melds into you, and you are that form until you take it off. */
function takeShape(g: Game, item: Item): void {
  const p = g.player, f = formForTalisman(item.sub);
  if (mutLevel(p, "MUT_NO_FORMS")) { g.msg("You cannot change your form.", "lightred"); return; }
  if (!f) { g.msg("Nothing happens.", "darkgrey"); return; }
  if (p.equip.talisman) leaveShape(g, false);
  for (const s of meldedSlots(f)) {
    const it = p.equip[s];
    if (!it) continue;
    p.marks.set(`meld_${s}`, it.uid);
    delete p.equip[s];
  }
  p.equip.talisman = item;
  addStatus(p, formStatus(f), 1e9);
  p.recalc();
  const short = shortfall(p, f);
  g.sfx({ k: "use", what: "wear" });
  g.msg(`${p.letterOf(item)} - ${itemName(item)} (worn). You turn into ${f.description ?? `a ${formName(f).toLowerCase()}.`}`, "lightgreen");
  if (short > 0) {
    // Skills are learnt by the tenth of a level; this is said in plain figures.
    const levels = Math.ceil(short * 10) / 10, cost = Math.round(Math.min(90, short * 10 * (f.hp_skill_penalty_mult ?? 1)));
    g.msg(`You are ${levels.toFixed(levels % 1 ? 1 : 0)} Shapeshifting level${levels === 1 ? "" : "s"} short of this talisman: the form costs you ${cost}% of its health.`, "yellow");
  }
  spendAction(g, 3);
}

/** You take the talisman off, and are yourself again with all you had on. */
export function leaveShape(g: Game, slow = true): void {
  const p = g.player;
  delete p.equip.talisman;
  for (const k of [...p.status.keys()]) if (k.startsWith("form_")) p.status.delete(k);
  for (const s of EQUIP_SLOTS) {
    const uid = p.marks.get(`meld_${s}`);
    if (uid === undefined) continue;
    p.marks.delete(`meld_${s}`);
    const it = p.inventory.find((i) => i.uid === uid);
    if (it && !p.equip[s] && !p.isEquipped(it)) p.equip[s] = it;
  }
  p.recalc();
  g.msg("You return to your normal form.", "lightgrey");
  if (slow) spendAction(g, 2);
}

export function memorise(g: Game, spell: string): boolean {
  const p = g.player;
  const sp = DATA.spells[spell];
  if (!sp) return false;
  if (p.spells.includes(spell)) return false;
  if (p.spells.length >= 21) { g.msg("Your head is full of spells.", "lightred"); return false; }
  if (p.spellLevelsFree() < sp.level) {
    g.msg(`You need ${sp.level} free spell levels to memorise ${sp.name} (you have ${p.spellLevelsFree()}).`, "lightred");
    return false;
  }
  p.spells.push(spell);
  g.msg(`You memorise ${sp.name}.`, "lightblue");
  spendAction(g, sp.level);
  return true;
}

export function isUsable(item: Item): string[] {
  const acts: string[] = [];
  switch (item.cls) {
    case "weapon": case "staff": acts.push("wield"); break;
    case "armour": acts.push("wear"); break;
    case "jewellery": acts.push("put on"); break;
    case "potion": acts.push("quaff"); break;
    case "scroll": case "book": acts.push("read"); break;
    case "wand": case "misc": acts.push("evoke"); break;
    case "talisman": acts.push("put on"); break;
    case "missile": acts.push("quiver"); break;
  }
  return acts;
}
