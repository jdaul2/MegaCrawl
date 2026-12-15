// Breaking the scenery. The renderer decides where props stand (decor.ts) and tells the level; the level remembers which ones
// have been broken.
import { pick, rand, random2, weighted } from "../rng";
import { tileX, tileY } from "./actor";
import { toss } from "./chests";
import type { Game } from "./game";
import { wrecked } from "./habits";
import { type Item, itemName, makeArmour, makeItem, makeMissile, makeWeapon, newItem } from "./items";

export interface Prop {
  kind: string;
  /** Its middle, in tiles, and the floor cell it stands in or hangs over. */
  x: number;
  y: number;
  cx: number;
  cy: number;
  /** Blows it has taken. */
  hits?: number;
}

/** Blows it takes to break the sturdier ones. */
const TOUGH: Record<string, number> = { sarcophagus: 3, stalagmite: 2, rocks: 2, bookcase: 2, rack: 2, coffer: 2, crystal: 2, coral: 2, plaque: 2, rubble: 2 };
/** Chance that something was in it. */
const CHANCE: Record<string, number> = { coffer: 0.2, sarcophagus: 0.12, crate: 0.06, barrel: 0.06, urn: 0.06, bookcase: 0.08, rack: 0.08, grass: 0.02, reeds: 0.02, chains: 0.008, rubble: 0.025, rocks: 0.025, vines: 0.02, roots: 0.02 };
const NAMES: Record<string, string> = {
  bones: "pile of bones", skulls: "pile of skulls", rubble: "heap of rubble", rack: "weapon rack", pustule: "pustule", crystal: "crystals",
};

export const propName = (kind: string): string => NAMES[kind] ?? kind;
export const propChance = (kind: string): number => CHANCE[kind] ?? 0.035;

const coins = (lv: number): Item => { const it = newItem("gold", "gold"); it.quantity = 5 + random2(15 + lv * 2); return it; };
const potion = (...subs: string[]) => () => newItem("potion", pick(subs));
const scroll = () => makeItem(1, "scroll");
const any = (cls: Item["cls"]) => (lv: number) => makeItem(lv, cls);
const weapon = (lv: number) => makeWeapon(lv);
const missiles = (sub: string) => (lv: number) => makeMissile(lv, sub);
const armour = (...subs: string[]) => (lv: number) => makeArmour(lv, subs.length ? pick(subs) : undefined);

type Maker = (level: number) => Item;
/** What might be in each, by weight. */
export const LOOT: Record<string, [Maker, number][]> = {
  barrel: [[any("potion"), 6], [potion("POT_MOONSHINE", "POT_CURING"), 3], [coins, 1]],
  crate: [[any("missile"), 4], [any("potion"), 2], [scroll, 2], [armour(), 1], [weapon, 1]],
  urn: [[coins, 6], [any("jewellery"), 1], [any("potion"), 2]],
  coffer: [[coins, 6], [any("jewellery"), 2], [any("wand"), 1]],
  sarcophagus: [[coins, 3], [any("jewellery"), 3], [armour(), 2], [weapon, 2], [any("talisman"), 1]],
  bookcase: [[scroll, 7], [any("book"), 2]],
  rack: [[weapon, 5], [armour("ARM_BUCKLER", "ARM_KITE_SHIELD", "ARM_HELMET"), 3], [missiles("MI_JAVELIN"), 2]],
  bones: [[missiles("MI_DART"), 3], [weapon, 2], [armour(), 2], [coins, 3]],
  skulls: [[armour("ARM_HELMET", "ARM_HAT"), 3], [any("jewellery"), 1], [coins, 4]],
  rubble: [[missiles("MI_STONE"), 5], [coins, 4]],
  rocks: [[missiles("MI_STONE"), 6], [coins, 2]],
  stalagmite: [[missiles("MI_STONE"), 5], [coins, 2]],
  mushrooms: [[potion("POT_MUTATION", "POT_CURING", "POT_HEAL_WOUNDS", "POT_AMBROSIA"), 1]],
  crystal: [[potion("POT_MAGIC", "POT_BRILLIANCE"), 5], [any("wand"), 2]],
  ice: [[potion("POT_RESISTANCE", "POT_MAGIC"), 3], [coins, 2], [weapon, 1]],
  candles: [[scroll, 1]],
  grass: [[missiles("MI_DART"), 2], [missiles("MI_BOOMERANG"), 2], [coins, 2]],
  reeds: [[missiles("MI_THROWING_NET"), 1], [missiles("MI_JAVELIN"), 2], [potion("POT_CURING"), 2]],
  coral: [[coins, 4], [any("jewellery"), 1]],
  eggs: [[missiles("MI_THROWING_NET"), 2], [missiles("MI_DART"), 3]],
  pustule: [[potion("POT_MUTATION", "POT_LIGNIFY", "POT_MIGHT"), 1]],
  banner: [[armour("ARM_CLOAK", "ARM_SCARF"), 1]],
  // A ring or an amulet caught in the links, now and then; nothing else hangs in chains.
  chains: [[any("jewellery"), 1]],
  vines: [[potion("POT_CURING", "POT_HEAL_WOUNDS", "POT_LIGNIFY"), 1]],
  roots: [[potion("POT_CURING", "POT_LIGNIFY"), 1]],
  shield: [[armour("ARM_BUCKLER", "ARM_KITE_SHIELD", "ARM_TOWER_SHIELD"), 1]],
  plaque: [[coins, 2], [scroll, 2]],
};

export const propLoot = (kind: string, level: number): Item | undefined => weighted(LOOT[kind] ?? [])?.(level);

/**
 * Hit a prop from direction (dx, dy). `how` is "melee" for a blow of yours (the renderer waits until it lands), or the
 * flavour of the magic that did it.
 */
export function hitProp(g: Game, id: number, dx: number, dy: number, how: string, force = 1): void {
  const l = g.level, p = l.props?.get(id);
  if (!p) return;
  p.hits = (p.hits ?? 0) + force;
  const broken = p.hits >= (TOUGH[p.kind] ?? 1);
  g.sfx({ k: "prop", id, prop: p, dx, dy, how, broken });
  if (!broken) return;
  l.props!.delete(id);
  (l.broken ??= new Set()).add(id);
  wrecked(g, p.cx, p.cy);
  if (how === "melee") g.noise(p.cx, p.cy, 5);
  if (rand() >= propChance(p.kind)) return;
  const it = propLoot(p.kind, g.depthLevel());
  if (!it) return;
  toss(g, it, p.cx, p.cy, p.x, p.y, how === "melee" ? 0.2 : 0.05);
  if (l.los(tileX(g.player), tileY(g.player), p.cx, p.cy)) g.msg(`Something was hidden in the ${propName(p.kind)}: ${itemName(it, { article: true })}!`, "lightgreen");
}

/** The props you could strike with a swing: the one nearest the middle of your view, or all around you. */
export function propsInReach(g: Game, reach: number, round = false): number[] {
  const p = g.player, l = g.level;
  const out: { id: number; off: number }[] = [];
  for (const [id, pr] of l.props ?? []) {
    const x = pr.x - p.px, y = pr.y - p.py, d = Math.hypot(x, y);
    if (d > reach) continue;
    const off = Math.acos(Math.max(-1, Math.min(1, (x * g.aimX + y * g.aimY) / (d || 1))));
    if ((round || off < Math.max(0.4, Math.atan2(0.45, d))) && l.los(tileX(p), tileY(p), pr.cx, pr.cy)) out.push({ id, off });
  }
  out.sort((a, b) => a.off - b.off);
  return (round ? out : out.slice(0, 1)).map((o) => o.id);
}

/** A blast breaks everything within `radius` tiles. */
export function blastProps(g: Game, x: number, y: number, radius: number, how: string, force = 3): void {
  const l = g.level, cx = Math.floor(x), cy = Math.floor(y);
  for (const [id, p] of [...(l.props ?? [])]) {
    const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
    if (d <= radius + 0.5 && l.los(cx, cy, p.cx, p.cy, radius + 2)) hitProp(g, id, dx / (d || 1), dy / (d || 1), how, force);
  }
}
