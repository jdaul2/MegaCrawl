// Hotbar model: slots hold spells, consumables (by item type) or abilities.
import { DATA } from "../data";
import { ABILITY_BY_ID, playerAbilities } from "./abilities";
import { act } from "./commands";
import type { Game } from "./game";
import { type Item, itemName } from "./items";
import { ACTION_SLOTS, type ActionSlot, type Player } from "./player";
import { spellFailure } from "./spells";

export const BAR_ITEM_CLASSES: Item["cls"][] = ["potion", "scroll", "wand", "misc", ...GEAR_CLASSES()];

/** Gear on the bar is put on, or taken off again, at a key. */
function GEAR_CLASSES(): Item["cls"][] { return ["weapon", "armour", "jewellery", "staff", "talisman"]; }
export function isGear(cls: Item["cls"]): boolean { return GEAR_CLASSES().includes(cls); }

/** What goes on the bar for this item. */
export function slotFor(it: Item): ActionSlot {
  return isGear(it.cls) ? { k: "item", cls: it.cls, sub: it.sub, uid: it.uid } : { k: "item", cls: it.cls, sub: it.sub };
}

export function slotKey(s: ActionSlot): string {
  return s.k === "item" ? `item:${s.cls}:${s.sub}${s.uid !== undefined ? `:${s.uid}` : ""}` : `${s.k}:${s.id}`;
}

export function slotItems(p: Player, s: ActionSlot): Item[] {
  if (s.k !== "item") return [];
  return p.inventory.filter((i) => (s.uid !== undefined ? i.uid === s.uid : i.cls === s.cls && i.sub === s.sub));
}

export function slotCount(p: Player, s: ActionSlot): number {
  return slotItems(p, s).reduce((n, i) => n + (i.cls === "wand" ? i.charges ?? 0 : s.k === "item" && s.uid !== undefined ? 1 : i.quantity), 0);
}

export function slotName(p: Player, s: ActionSlot): string {
  if (s.k === "spell") return DATA.spells[s.id]?.name ?? s.id;
  if (s.k === "ability") return ABILITY_BY_ID.get(s.id)?.name ?? s.id;
  const it = slotItems(p, s)[0];
  return itemName(it ? { ...it, quantity: 1 } : { uid: -1, cls: s.cls, sub: s.sub, quantity: 1, plus: 0 });
}

/** Short status shown under the name when wheeling (fail %, MP, cooldown, count). */
export function slotDetail(p: Player, s: ActionSlot): string {
  if (s.k === "spell") {
    const sp = DATA.spells[s.id];
    return sp ? `${sp.level} MP · ${spellFailure(p, s.id)}% fail` : "";
  }
  if (s.k === "ability") {
    const a = ABILITY_BY_ID.get(s.id);
    const cd = p.abilityCd.get(s.id) ?? 0;
    return `${a?.source ?? ""}${cd > 0 ? ` · ready in ${Math.ceil(cd)}s` : a ? ` · ${a.cooldown}s cooldown` : ""}`;
  }
  if (s.k === "item" && s.uid !== undefined) {
    const it = slotItems(p, s)[0];
    return !it ? "not carried" : p.isEquipped(it) ? "worn: press to take it off" : "press to put it on";
  }
  return `${slotCount(p, s)} left`;
}

/** False when the slot can't be used right now (greys it out). */
export function slotUsable(p: Player, s: ActionSlot): boolean {
  if (s.k === "spell") return p.spells.includes(s.id) && p.mp >= (DATA.spells[s.id]?.level ?? 99);
  if (s.k === "ability") return !!ABILITY_BY_ID.get(s.id)?.has(p) && !p.abilityCd.has(s.id);
  return slotCount(p, s) > 0;
}

function offer(p: Player, s: ActionSlot): void {
  // Renouncing your god is in the abilities menu, but never put on the bar automatically.
  if (s.k === "ability" && s.id === "INV_RENOUNCE") return;
  const key = slotKey(s);
  if (p.barSeen.has(key)) return;
  p.barSeen.add(key);
  if (p.actionBar.some((x) => x && slotKey(x) === key)) return;
  const free = p.actionBar.findIndex((x) => !x);
  if (free >= 0) p.actionBar[free] = s;
}

/** Default layout for a new character: spells, then abilities, then potions and scrolls. */
export function initActionBar(p: Player): void {
  p.actionBar = new Array(ACTION_SLOTS).fill(null);
  for (const id of p.spells) offer(p, { k: "spell", id });
  for (const a of playerAbilities(p)) offer(p, { k: "ability", id: a.id });
  for (const cls of ["potion", "scroll"] as const) {
    for (const it of p.inventory) if (it.cls === cls) offer(p, { k: "item", cls, sub: it.sub });
  }
  p.actionSel = Math.max(0, p.actionBar.findIndex((x) => !!x));
}

/** Put newly learnt spells and newly gained abilities on the bar (once each). */
export function syncActionBar(g: Game): void {
  const p = g.player;
  for (const id of p.spells) offer(p, { k: "spell", id });
  for (const a of playerAbilities(p)) {
    const key = `ability:${a.id}`;
    if (p.barSeen.has(key) || a.id === "INV_RENOUNCE") continue;
    if (a.id.endsWith("_BREATH")) g.msg(`Your scales start taking on a ${p.dracColour} colour.`, "lightcyan");
    g.msg(`You have gained the ability: ${a.name}.`, "lightcyan");
    offer(p, { k: "ability", id: a.id });
  }
}

/** Use slot `i`. */
export function activateSlot(g: Game, i: number): void {
  const p = g.player;
  const s = p.actionBar[i];
  if (!s) return;
  if (s.k === "spell") {
    const idx = p.spells.indexOf(s.id);
    if (idx < 0) { g.msg(`You don't know ${slotName(p, s)} any more.`, "darkgrey"); return; }
    g.castSpell(idx);
    return;
  }
  if (s.k === "ability") { act(g, { k: "ability", id: s.id }); return; }
  const it = slotItems(p, s).find((x) => x.cls !== "wand" || (x.charges ?? 0) > 0) ?? slotItems(p, s)[0];
  if (!it) { g.msg(`You don't have any ${slotName(p, s)} left.`, "darkgrey"); return; }
  if (!g.canAct()) return;
  if (s.uid !== undefined) { act(g, { k: p.isEquipped(it) ? "remove" : "equip", item: it.uid }); return; }
  act(g, { k: it.cls === "potion" ? "quaff" : it.cls === "scroll" ? "read" : "evoke", item: it.uid });
}
