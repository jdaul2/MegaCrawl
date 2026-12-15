// What brands, egos and artefact properties do, in words. The numbers are those of this game (gear.ts, combat.ts, player.ts,
// game.ts), not Crawl's: change them together. What isn't in these tables has no effect yet, and the description says so.
import { DATA } from "../data";
import type { Item } from "./items";

export const NOT_YET = "has no effect in MegaCrawl yet.";

/** Weapons and launchers. */
export const BRANDS: Record<string, string> = {
  SPWPN_FLAMING: "every hit burns for extra fire damage, up to half of the blow's own. Creatures that resist fire take less.",
  SPWPN_FREEZING: "every hit freezes for extra cold damage, up to half of the blow's own. Creatures that resist cold take less.",
  SPWPN_ELECTROCUTION: "one hit in four discharges lightning for 8 to 20 extra damage, unless the target resists electricity.",
  SPWPN_VENOM: "half of your hits poison the target, unless it resists poison. Poison builds up with every dose.",
  SPWPN_DRAINING: "one hit in three drains life for extra damage, up to half of the blow's own plus 2. It doesn't work on creatures that resist negative energy, such as the undead.",
  SPWPN_VAMPIRISM: "half of your hits heal you by up to half of the damage done. It doesn't work on creatures that resist negative energy, such as the undead.",
  SPWPN_HOLY_WRATH: "hits on demons and the undead do 75% more damage.",
  SPWPN_PAIN: "hits can cause agony for extra damage. Both the chance and the damage grow with your Necromancy skill, and without that skill it does nothing.",
  SPWPN_PROTECTION: "every hit gives you +7 AC for 6 seconds.",
  SPWPN_ANTIMAGIC: "every hit keeps the target from casting spells for 8 seconds. In a monster's hands it drains your magic.",
  SPWPN_DISTORTION: "one hit in three makes the target blink a short way off. Some of the others tear at it for at least 4 extra damage.",
  SPWPN_CHAOS: "every hit acts at random like a flaming, freezing, electric, venomous, draining or distorting weapon.",
  SPWPN_CONCUSSION: "one hit in three knocks the target back.",
  SPWPN_SPECTRAL: "half of your hits are echoed by a spectral weapon for 50% more damage.",
  SPWPN_FOUL_FLAME: "every hit sears for extra damage, up to a third of the blow's own.",
  SPWPN_SPEED: "attacks take a third less time.",
  SPWPN_HEAVY: "attacks do 80% more damage but take 50% longer.",
  SPWPN_ACID: "every hit splashes the target with acid for 2 to 8 extra damage and corrodes it for 8 seconds (-4 AC). Creatures that resist acid take less and don't corrode.",
  SPWPN_ENTANGLING: "half of your hits wrap the target in vines for 2 seconds. It can't move, though it can still fight, and the vines do 2 to 4 damage every second.",
  SPWPN_VALOUR: "while you have at least 80% of your health, every hit also fires a short beam of energy that goes through everyone in its way. Putting the weapon away weakens you for 4 seconds.",
  SPWPN_SUNDERING: "every sixth blow in a row is more accurate, does three times the damage and reaches enemies an extra step away. Doing anything but attacking, or waiting too long, starts the count again.",
  SPWPN_DEVIOUS: "half of your attacks on enemies that are confused, dazed, blind, held or fleeing are stabs. Every stab gives you +3 evasion and +3 slaying, up to +9, for 6 seconds or as long as you keep attacking.",
  SPWPN_REBUKE: "+10 SH as long as you keep attacking in melee, and blows you block hit another enemy next to you instead.",
};

export const MISSILE_BRANDS: Record<string, string> = {
  SPMSL_POISONED: "poisons what it hits, unless the target resists poison.",
  SPMSL_CURARE: "poisons what it hits heavily and slows it for 3 seconds, unless the target resists poison.",
  SPMSL_BLINDING: "confuses what it hits for 4 seconds, unless the target's willpower resists.",
  SPMSL_FRENZY: "drives a monster into a frenzy in which it attacks anything near it, unless its willpower resists.",
  SPMSL_SILVER: "does 50% more damage to demons and the undead.",
  SPMSL_DISJUNCTION: "makes what it hits blink away.",
};

export const EGOS: Record<string, string> = {
  SPARM_FIRE_RESISTANCE: "one level of fire resistance.",
  SPARM_COLD_RESISTANCE: "one level of cold resistance.",
  SPARM_POISON_RESISTANCE: "resistance to poison.",
  SPARM_RESISTANCE: "one level each of fire and cold resistance.",
  SPARM_POSITIVE_ENERGY: "one level of resistance to negative energy, which drains life.",
  SPARM_CORROSION_RESISTANCE: "resistance to acid and corrosion.",
  SPARM_WILLPOWER: "+40 willpower, to resist hexes such as paralysis, confusion and banishment.",
  SPARM_STEALTH: "+50 stealth, so monsters notice you less easily.",
  SPARM_SEE_INVISIBLE: "lets you see invisible creatures.",
  SPARM_STRENGTH: "+3 strength.",
  SPARM_INTELLIGENCE: "+3 intelligence.",
  SPARM_DEXTERITY: "+3 dexterity.",
  SPARM_PROTECTION: "+3 AC.",
  SPARM_FLYING: "you fly: you cross water, lava and traps unharmed.",
  SPARM_FIRE: "your fire spells have 50% more power.",
  SPARM_ICE: "your ice spells have 50% more power.",
  SPARM_AIR: "your air spells have 50% more power.",
  SPARM_EARTH: "your earth spells have 50% more power.",
  SPARM_ARCHMAGI: "all your spells have 50% more power.",
  SPARM_ARCHERY: "you shoot bows, crossbows and slings 15% faster.",
  SPARM_COMMAND: "every level of your Armour skill gives your summoning spells 3% more power and lowers their chance to fail by 1 percentage point.",
  SPARM_DEATH: "your necromancy spells have 50% more power and fail less often, by 10 percentage points. Your other spells cost as much health as they cost magic.",
  SPARM_RESONANCE: "your forgecraft spells fail less often, by 10 percentage points, and every level of Forgecraft adds 3% to your melee damage.",
  SPARM_PONDEROUSNESS: "you move 10% slower.",
  SPARM_REPULSION: "+15 EV against missiles and bolts.",
  SPARM_INVISIBILITY: "gives you the ability to turn invisible for 12 seconds or more, depending on your Evocations skill. Each use drains 3 to 5 of your maximum health for a while.",
  SPARM_HARM: "you do 30% more damage, but also take 20% more.",
  SPARM_SHADOWS: "monsters can't see you from more than 5 steps away, but you see 2 steps less far too.",
  SPARM_PARRYING: "+8 SH as long as you keep attacking in melee, or +4 if you hold anything but a weapon in your other hand.",
  SPARM_HURLING: "+4 accuracy and up to 4 extra damage with what you throw.",
  SPARM_INFUSION: "every melee hit uses 1 MP, if you have any, to do 1 to 6 extra damage.",
  SPARM_LIGHT: "shows you invisible creatures and gives you +5 accuracy, but costs you 50 stealth.",
  SPARM_SNIPING: "you do 50% more damage with missiles to targets that are asleep, paralysed, petrified, confused or caught in a net.",
  SPARM_RAMPAGING: "you move 80% faster when you charge at an enemy in sight, and your first hit after a charge dazes it for a second.",
  SPARM_REFLECTION: "missiles and bolts you block fly back at whoever sent them.",
  SPARM_SPIRIT_SHIELD: "half of the damage you take comes out of your MP, as long as you have any.",
  SPARM_GLASS: "when you hurt an enemy, it may turn as brittle as glass and take 50% more damage for 3 seconds or more. Evocations skill raises the chance (from 15%) and the duration.",
  SPARM_MAYHEM: "when you kill something, every enemy that sees it has a 1 in 3 chance to go into a frenzy for 5 seconds and attack whoever is nearest, including you. Unique monsters don't.",
  SPARM_GUILE: "enemies have at least 40 less willpower, and more with Evocations skill, but you have 80 less yourself.",
  SPARM_ENERGY: "spells have at least a 15% chance to cost nothing, more with Evocations skill, and miscasts never cost anything. But your spells fail more often, by 10 percentage points.",
  SPARM_PYROMANIA: "your fire spells have 50% more power. When you kill an enemy other than with a weapon or your body, flames may burst out around you, which don't harm you. Evocations skill raises the chance (from 25%) and the damage.",
  SPARM_STARDUST: "the first magic you spend in each battle sends 3 or more shooting stars at your enemies. It recharges once your MP are full and no enemies are in sight. Evocations skill gives more and stronger stars.",
  SPARM_MESMERISM: "when you are struck in melee, it dazes all enemies near you for 2 seconds or more. Then, and after you first put it on, it has to charge while you stand still for up to 8 seconds. Evocations skill improves all of this.",
  SPARM_ATTUNEMENT: "the bonus of a magical staff to your spells counts twice (125% more power instead of 50%), and every hit with the staff restores 1 or 2 MP.",
};

const JEWELS: Record<string, string> = {
  RING_PROTECTION: "{+} AC, which reduces the damage you take.",
  RING_EVASION: "{+} EV, which makes you harder to hit.",
  RING_STRENGTH: "{+} strength.",
  RING_INTELLIGENCE: "{+} intelligence.",
  RING_DEXTERITY: "{+} dexterity.",
  RING_SLAYING: "{+} to your accuracy and damage with weapons and bare hands.",
  RING_PROTECTION_FROM_FIRE: EGOS.SPARM_FIRE_RESISTANCE,
  RING_PROTECTION_FROM_COLD: EGOS.SPARM_COLD_RESISTANCE,
  RING_POISON_RESISTANCE: EGOS.SPARM_POISON_RESISTANCE,
  RING_POSITIVE_ENERGY: EGOS.SPARM_POSITIVE_ENERGY,
  RING_RESIST_CORROSION: EGOS.SPARM_CORROSION_RESISTANCE,
  RING_WILLPOWER: EGOS.SPARM_WILLPOWER,
  RING_SEE_INVISIBLE: EGOS.SPARM_SEE_INVISIBLE,
  RING_WIZARDRY: "lowers the chance that your spells fail by 10 percentage points.",
  RING_MAGICAL_POWER: "+9 maximum MP.",
  RING_FLIGHT: "you fly: you cross water, lava and traps unharmed.",
  AMU_ACROBAT: "+15 EV as long as you don't attack, cast or use anything.",
  AMU_MANA_REGENERATION: "you regain 1 extra MP per second.",
  AMU_GUARDIAN_SPIRIT: "half of the damage you take comes out of your MP, as long as you have any.",
  AMU_FAITH: "you gain piety a third faster.",
  AMU_REGENERATION: "you regain 2.5 extra HP per second.",
  AMU_REFLECTION: "+5 SH, and missiles and bolts you block fly back at whoever sent them.",
  AMU_WILDSHAPE: "+5 Shapeshifting skill. Every level makes the forms you take with talismans last 8 seconds longer.",
  AMU_CHEMISTRY: "your alchemy spells have 50% more power, and every potion you drink restores 5 MP.",
  AMU_DISSIPATION: "slowness, confusion, weakness, corrosion, blindness and the like wear off twice as fast.",
};

/** Properties of artefacts. {+} stands for the number, {40} for 40 times the number. */
export const PROPS: Record<string, string> = {
  AC: "{+} AC", EV: "{+} EV", SH: "{+} SH", STR: "{+} strength", INT: "{+} intelligence", DEX: "{+} dexterity",
  SLAY: "{+} to accuracy and damage with weapons and bare hands",
  FIRE: "fire resistance {+}", COLD: "cold resistance {+}", POISON: "poison resistance {+}", ELEC: "electricity resistance {+}",
  LIFE: "negative energy resistance {+}", RCORR: "resistance to acid and corrosion",
  WILL: "{40} willpower", HP: "{+} maximum HP", MP: "{+} maximum MP", STEALTH: "{50} stealth",
  SEEINV: "you see invisible creatures", FLY: "you fly", REGEN: "you regain 2.5 extra HP per second",
};
/** Crawl's yes-or-no properties that are the same as one of the above. */
export const FLAG_PROPS: Record<string, string> = { elec: "ELEC", poison: "POISON", seeinv: "SEEINV", fly: "FLY", rCorr: "RCORR", rcorr: "RCORR" };
/** And those that are the same as an ego. */
export const FLAG_EGOS: Record<string, string> = {
  rampage: "SPARM_RAMPAGING", harm: "SPARM_HARM", enh_fire: "SPARM_FIRE", enh_air: "SPARM_AIR", rmsl: "SPARM_REPULSION", inv: "SPARM_INVISIBILITY", archmagi: "SPARM_ARCHMAGI",
};
/** The others. Those not listed are notes to Crawl's item generator. */
export const FLAGS: Record<string, string> = {
  clarity: "you can't be confused", rMut: "9 out of 10 mutations don't affect you",
  notelep: "you can't teleport or blink", nospell: "you can't cast spells", noises: "it sometimes makes a loud noise when you attack",
  silence: "when an enemy hurts you, it silences you 1 time in 10", slow: "when an enemy hurts you, it slows you 1 time in 10",
  corrode: "when an enemy hurts you, it corrodes you 1 time in 10", drain: "taking it off drains your maximum health for a while",
  mutate: "taking it off gives you a bad mutation", fragile: "it is destroyed when you take it off",
};

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const fill = (s: string, n: number) => s.replace(/\{(\+|\d+)\}/, (_, k: string) => signed(k === "+" ? n : n * Number(k)));
const real = (b: string | undefined): b is string => !!b && !b.endsWith("_NORMAL");

/** One line for each thing an item does beyond its ordinary use. `name` turns a brand or ego into words. */
export function effectLines(item: Item, known: boolean, name: (brand: string) => string): string[] {
  const out: string[] = [], b = item.brand;
  if (real(b)) {
    const what = BRANDS[b] ?? MISSILE_BRANDS[b] ?? EGOS[b];
    out.push(`${b.startsWith("SPARM") ? "Effect" : "Brand"} (${name(b)}): ${what ?? NOT_YET}`);
  }
  if (item.cls === "jewellery" && known) {
    const what = JEWELS[item.sub];
    // Crawl's own artefacts have nothing but their own properties.
    if (what) out.push(`Effect: ${fill(what, item.plus || 1)}`);
    else if (DATA.items.jewellery[item.sub]) out.push(`Effect: ${NOT_YET}`);
  }
  if (item.cls === "staff") {
    const school = (DATA.items.staves[item.sub]?.skill ?? "").replace(/^SK_/, "").toLowerCase().replace(/_/g, " ").replace(/ magic$/, "");
    const resist: Record<string, string> = { STAFF_FIRE: "fire", STAFF_COLD: "cold", STAFF_ALCHEMY: "poison", STAFF_NECROMANCY: "negative energy", STAFF_AIR: "electricity" };
    const title = school.replace(/^./, (c) => c.toUpperCase());
    out.push(`Effect: your ${school} spells have 50% more power while you wield it${resist[item.sub] ? `, and you resist ${resist[item.sub]}` : ""}. Its blows may do extra damage, more often and more of it the higher your Evocations and ${title} skills are. Without those skills they don't.`);
  }
  if (item.art) {
    const props: [string, number][] = [...Object.entries(item.art.props), ...item.art.bools.filter((f) => FLAG_PROPS[f]).map((f): [string, number] => [FLAG_PROPS[f], 1])];
    const lines = props.filter(([k, v]) => PROPS[k] && v).map(([k, v]) => fill(PROPS[k], v));
    for (const f of item.art.bools) if (FLAG_EGOS[f] || FLAGS[f]) lines.push(FLAGS[f] ?? EGOS[FLAG_EGOS[f]].replace(/\.$/, ""));
    if (lines.length) out.push(`Artefact properties:\n${lines.map((l) => `* ${l}`).join("\n")}`);
  }
  return out;
}

/** The same in short, for lists: one entry for each effect, without what has none yet. */
export function effectWords(item: Item, known: boolean): string[] {
  return effectLines(item, known, (b) => b).flatMap((l) => l.startsWith("Artefact properties:") ? l.split("\n* ").slice(1) : [l.slice(l.indexOf(": ") + 2)])
    .filter((t) => t !== NOT_YET).map((t) => t.split(/\.\s/)[0].replace(/\.$/, ""));
}
