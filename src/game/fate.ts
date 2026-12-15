// What kind of end a creature meets, from what killed it. How that looks is in render/fates.ts, what it leaves on the floor in marks.ts.
import { rand } from "../rng";
import { hasStatus } from "./actor";
import { innards } from "./innards";
import type { Item } from "./items";
import type { Monster } from "./monster";

export type Fate = "ice" | "char" | "shock" | "toxic" | "acid" | "wither" | "light" | "arcane" | "stone";

export type Element = "fire" | "cold" | "elec" | "poison" | "neg" | "acid" | "holy" | "earth" | "web" | "water" | "chaos" | "light" | "magic";

export function elementOf(f: string): Element {
  if (/STEAM|WATER|SPLASH/.test(f)) return "water";
  if (/FIRE|LAVA|FLAME|IMMOLAT|STICKY|BOLT_OF_MAGMA/.test(f)) return "fire";
  if (/COLD|ICE|FREEZ|FROST/.test(f)) return "cold";
  if (/ELEC|THUNDER|LIGHTNING/.test(f)) return "elec";
  if (/POISON|MEPHITIC|MIASMA|VENOM/.test(f)) return "poison";
  if (/NEG|PAIN|DRAIN|TORMENT|VAMP|DEVASTAT|NECRO|DEATH/.test(f)) return "neg";
  if (/ACID|CORRO/.test(f)) return "acid";
  if (/HOLY|SMIT|BLESS/.test(f)) return "holy";
  if (/FRAG|^BEAM_MISSILE|STONE|ROCK|CRYSTAL|DIG|PETRIF|EARTH/.test(f)) return "earth";
  if (/ENSNARE|WEB|NET/.test(f)) return "web";
  if (/CHAOS|DISTORT|BANISH|BLINK|TELEPORT/.test(f)) return "chaos";
  if (/LIGHT|DAZZL/.test(f)) return "light";
  return "magic";
}

const BRANDS: Record<string, Fate> = {
  FLAMING: "char", FOUL_FLAME: "char", FREEZING: "ice", ELECTROCUTION: "shock", VENOM: "toxic", ACID: "acid", DRAINING: "wither",
  PAIN: "wither", VAMPIRISM: "wither", REAPING: "wither", DISTORTION: "arcane",
};
const STAVES: Record<string, Fate> = { STAFF_FIRE: "char", STAFF_COLD: "ice", STAFF_AIR: "shock", STAFF_ALCHEMY: "toxic", STAFF_DEATH: "wither", STAFF_CONJURATION: "arcane" };
const ANY: Fate[] = ["ice", "char", "shock", "toxic", "acid", "wither", "arcane"];
/** Kinds of damage that are plain force, however they were caused. */
const FORCE = /^(melee|aux|headbutt|spines|frag|execution|demonic touch|constrict|gravity|finale|overload|explode)$/;

/** `kind` is what damageMonster was told: a sort of damage, then a colon and more about it. */
export function fateOf(m: Monster, kind: string, weapon: Item | undefined): Fate | undefined {
  if (hasStatus(m, "petrified")) return "stone";
  // Spirits, living flames and the like have nothing to burn or freeze.
  if (innards(m).glow) return undefined;
  const [what, more = ""] = kind.split(":");
  const brand = (b: string): Fate | undefined => {
    const n = b.replace(/^SP(WPN|MSL)_/, "");
    if (n === "CHAOS") return ANY[Math.floor(rand() * ANY.length)];
    if (n === "HOLY_WRATH") return m.def.holiness.some((h) => h === "undead" || h === "demonic") ? "light" : undefined;
    if (n === "POISONED" || n === "CURARE") return "toxic";
    return BRANDS[n];
  };
  if (what === "missile") return brand(more);
  if (what === "melee") return weapon?.cls === "staff" ? STAVES[weapon.sub] : brand(weapon?.brand ?? "");
  if (FORCE.test(what)) return undefined;
  const flavour = what === "bolt" || what === "explosion" ? more : what;
  if (/MMISSILE/.test(flavour)) {
    // The flavour Crawl uses for anything without an element of its own.
    if (what === "bolt" || what === "explosion") return "arcane";
    if (/hail|ice/.test(more)) return "ice";
    if (/smit/.test(more)) return "light";
    return /mystic|radiat|sprite|magic|reaction|aura|apocalypse|shadow/.test(more) ? "arcane" : undefined;
  }
  if (/bog/i.test(flavour)) return "toxic";
  if (/agony|anguish/i.test(flavour)) return "wither";
  switch (elementOf(flavour.toUpperCase())) {
    case "fire": return "char";
    case "cold": return "ice";
    case "elec": return "shock";
    case "poison": return "toxic";
    case "acid": return "acid";
    case "neg": return "wither";
    case "holy": case "light": return "light";
    case "chaos": return ANY[Math.floor(rand() * ANY.length)];
    case "magic": return /DESTR|DISINT|ENERGY|CRYSTALLISING|WARP|VIOLET|FORCE/i.test(flavour) ? "arcane" : undefined;
    default: return undefined;
  }
}

/** Whether it comes to pieces instead of falling over. */
export function bursts(m: Monster, kind: string, dmg: number): boolean {
  return innards(m).shatters || dmg / Math.max(1, m.maxHp) > 0.7 || /explo|frag|finale|overload|execution|moonbeam/.test(kind) || rand() < 0.15;
}
