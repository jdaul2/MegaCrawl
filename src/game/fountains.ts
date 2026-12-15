// Fountains you can drink from. Any fountain leaves you Hydrated: you mend a third faster for two minutes, and the
// fountain is none the worse for it. Now and then one is blessed: a drink from it cures everything and fills you up, and
// it is a plain fountain afterwards. Or drop something into a blessed fountain, and it may be made better, which spends the
// blessing too; if nothing comes of it, the blessing stays.
import { F } from "../dungeon/feature";
import { coinflip, oneChanceIn } from "../rng";
import { addStatus, tileX, tileY } from "./actor";
import { TURN_SECONDS } from "../constants";
import type { Game } from "./game";
import { type Item, artefactFrom, itemName } from "./items";
import { armourMaxEnchant } from "./itemuse";
import { deleteMutation, removableMutation } from "./mutations";

/** How long a drink keeps you Hydrated, in seconds, and how much faster you mend meanwhile. */
export const HYDRATED_SECS = 120;
export const HYDRATED_REGEN = 1.3;
/** One fountain in this many is blessed. */
const BLESSED_ONE_IN = 7;
/** Brands from the dark, that the water washes holy. */
const DEMONIC = ["SPWPN_PAIN", "SPWPN_DRAINING", "SPWPN_VAMPIRISM", "SPWPN_REAPING", "SPWPN_CHAOS", "SPWPN_DISTORTION"];
/** Everything a blessed fountain takes away, besides poison. */
const AILMENTS = ["confused", "slowed", "weak", "corroded", "blind", "dazed", "sticky_flame", "petrified", "exhausted", "silenced", "vulnerable",
  "held", "netted", "afraid", "scorched", "englaciated", "lignified", "sentinel_mark", "entangled", "bound", "pinned", "immotile", "fogged"];

/** On a newly made floor: some of its fountains are blessed. */
export function blessFountains(g: Game): void {
  const l = g.level;
  for (let i = 0; i < l.feat.length; i++) if (l.feat[i] === F.FOUNTAIN && oneChanceIn(BLESSED_ONE_IN)) l.feat[i] = F.BLESSED_FOUNTAIN;
}

const wet = (f: F) => f === F.FOUNTAIN || f === F.BLESSED_FOUNTAIN;

/** The fountain you face, or failing that one beside you. */
export function fountainNear(g: Game, blessedOnly = false): [number, number] | undefined {
  const p = g.player, l = g.level, ok = (f: F) => (blessedOnly ? f === F.BLESSED_FOUNTAIN : wet(f));
  const fx = Math.floor(p.px + g.aimX * 0.9), fy = Math.floor(p.py + g.aimY * 0.9);
  if (ok(l.get(fx, fy))) return [fx, fy];
  const x = tileX(p), y = tileY(p);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && ok(l.get(x + dx, y + dy))) return [x + dx, y + dy];
  return undefined;
}

/** The blessing is spent: a plain fountain from now on. */
function spend(g: Game, x: number, y: number): void {
  g.level.set(x, y, F.FOUNTAIN);
  g.hooks.featChanged?.();
}

export function drinkFountain(g: Game, x: number, y: number): void {
  const p = g.player, l = g.level;
  if (!g.canAct() || p.attackCooldown > 0) return;
  p.attackCooldown = TURN_SECONDS;
  g.sfx({ k: "use", what: "slurp" });
  addStatus(p, "hydrated", HYDRATED_SECS);
  if (l.get(x, y) !== F.BLESSED_FOUNTAIN) {
    g.msg("You drink from the fountain. The cool water refreshes you.", "lightblue");
    return;
  }
  // Blessed: all that ails you, gone.
  let mut: string | undefined;
  while ((mut = removableMutation(p))) deleteMutation(g, mut, true);
  p.status.delete("poison");
  for (const k of AILMENTS) p.status.delete(k);
  p.drainedHp = 0;
  p.recalc();
  p.hp = p.maxHp;
  p.mp = p.maxMp;
  spend(g, x, y);
  g.sfx({ k: "use", what: "heal" });
  g.vfx("divine", x + 0.5, y + 0.5, 0xfff0b0, 1.3);
  g.flash(0xfff0c0);
  g.msg("You drink from the blessed fountain. A holy warmth washes through you: you are whole again! The water's shimmer fades.", "yellow");
}

/**
 * Dropped into a blessed fountain: it may come out enchanted, washed holy, or rarely as an artefact. Then the blessing is spent and
 * you have it back. Returns false when the water does nothing for it: then it is dropped as usual and the blessing stays.
 */
export function dipInFountain(g: Game, item: Item, x: number, y: number): boolean {
  const p = g.player;
  const weapon = item.cls === "weapon", armour = item.cls === "armour";
  const enchantable = (weapon && item.plus < 9 || armour && item.plus < armourMaxEnchant(item.sub)) && !item.art;
  const demonic = weapon && !!item.brand && DEMONIC.includes(item.brand) && !item.art?.unrand;
  if (!enchantable && !demonic) {
    g.msg(`The blessed fountain has nothing to give ${itemName(item, { article: true })}.`, "darkgrey");
    return false;
  }
  const was = itemName(item, { article: true });
  let what: string;
  if (enchantable && oneChanceIn(12)) {
    artefactFrom(item, g.depthLevel());
    what = `It rises from the water transformed: ${itemName(item, { article: true })}!`;
  } else if (demonic && (!enchantable || coinflip())) {
    item.brand = "SPWPN_HOLY_WRATH";
    what = `The darkness in it boils away. It comes out shining with holy wrath: ${itemName(item, { article: true })}.`;
  } else {
    item.plus++;
    what = `It glows ${weapon ? "red" : "silver"} as it comes out: ${itemName(item, { article: true })}.`;
  }
  spend(g, x, y);
  g.sfx({ k: "use", what: "heal" });
  g.vfx(weapon ? "enchant:weapon" : "enchant:armour", x + 0.5, y + 0.5, 0xfff0b0, 1);
  g.flash(0xfff0c0);
  g.msg(`You drop ${was} into the blessed fountain. ${what} The water's shimmer fades.`, "yellow");
  p.recalc();
  return true;
}
