// Which sound belongs to what: how creatures walk, what they are made of, and the sounds of each kind of magic.
import { F } from "../dungeon/feature";
import type { Monster } from "../game/monster";

/** What a blow lands on. */
export type Stuff = "flesh" | "bone" | "slime" | "stone" | "metal" | "wood" | "ice" | "shell" | "spirit";

const SPIRIT = /ghost|phantom|spectral|wraith|spectre|shade$|eidolon|soul$|soul (wisp|eater)|shadow puppet|polter|elemental$|vortex|maelstrom|twister|ball lightning|living spell|will-o|inferno|foxfire|^orb of|battlesphere/;
const METAL = /weapon|blade|armour|iron|platinum|quicksilver|clockwork|machine|alembic|peacekeeper|cannon|mortar|turret|electric golem|phalanx|bomb|spire|dynamo/;
const BONES = /skelet|skull|bone|lich$|halazid|Murray|ancient champion|antique champion/;
const ROTTEN = /zombie|ghoul|necrophage|mummy|bog body|rotting|ghast|Khufu|Menkaure/;

export function stuffOf(m: Monster): Stuff {
  if (m.avatarOf) return "flesh";
  const d = m.def, n = d.name, is = (h: string) => d.holiness.includes(h);
  if (/earth elemental|nargun/.test(n)) return "stone";
  if (/(iron|quicksilver) elemental/.test(n)) return "metal";
  if (/water elemental|wellspring/.test(n)) return "slime";
  if (/ tome$/.test(n)) return "wood";
  if (/ice|rime|frost|simulacrum/.test(n) && (is("nonliving") || /simulacrum/.test(n))) return "ice";
  if (/haunted armour|undying armoury/.test(n)) return "metal";
  if (!/ghost (moth|crab)/.test(n) && (d.glyph === "W" || SPIRIT.test(n))) return "spirit";
  if (d.glyph === "J" || d.shape === "blob" || /ooze|slime|slymdra/.test(n)) return "slime";
  if (is("nonliving")) return METAL.test(n) ? "metal" : /crystal|prism|diamond|glass|tesseract/.test(n) ? "ice" : /tree|dummy/.test(n) ? "wood" : /tentacle|horror|starspawn|starcursed|zyme|wyrmhole/.test(n) ? "flesh" : "stone";
  if (is("plant")) return "wood";
  if (BONES.test(n)) return "bone";
  if (/insect|arachnid|centipede/.test(d.shape) || /crab|scorpion|beetle|turtle|mountainshell/.test(n)) return "shell";
  return "flesh";
}

/** The sounds of a blow on it: events, with their pitch and loudness. `hard`: it was a heavy one. */
export function blowOn(s: Stuff, blade: boolean, hard: boolean): [string, number, number][] {
  switch (s) {
    case "bone": return [["hit_bone", 1, 1], ...(hard ? [["step_bone", 0.8, 0.9] as [string, number, number]] : [])];
    case "slime": return [["hit_slime", 1, 1], ...(hard ? [["hit_gore", 0.9, 0.6] as [string, number, number]] : [])];
    case "stone": return [["hit_stone", 1, 0.9], ...(hard ? [["hit_heavy", 1, 0.5] as [string, number, number]] : [])];
    case "metal": return [["hit_armour", 1, 0.9], ...(hard ? [["hit_heavy", 1, 0.6] as [string, number, number]] : [])];
    case "wood": return [["hit_wood", 0.9, 1], ...(hard ? [["hit_bone", 0.7, 0.8] as [string, number, number]] : [])];
    case "ice": return [["hit_ice", 1, 0.9], ...(hard ? [["ice_break", 1, 0.7] as [string, number, number]] : [])];
    case "shell": return [["hit_bone", 1.3, 0.8], ["hit_flesh", 1.2, 0.5], ...(hard ? [["hit_gore", 1.2, 0.6] as [string, number, number]] : [])];
    case "spirit": return [["hit_spirit", 0.9, 0.8]];
    default: return [[blade ? "hit_blade" : "hit_flesh", 1, 0.9], ...(hard ? [["hit_heavy", 1, 0.7], blade ? ["hit_gore", 1, 0.55] : ["hit_bone", 0.85, 0.6]] as [string, number, number][] : [])];
  }
}

export interface Gait {
  /** The sound of a step, on bare ground and everywhere if `own`; or else the ground's. */
  step: string;
  own?: boolean;
  /** Something that sounds with it. */
  with?: string;
  /** How far it gets with one, in tiles. */
  stride: number;
  rate: number;
  loud: number;
}

/** How it can be heard to move; undefined if it makes no sound, because it floats, flies or stays where it is. */
export function gaitOf(m: Monster): Gait | undefined {
  const d = m.def, n = d.name, big = m.sizeScale(), s = stuffOf(m);
  // Larger ones take longer, deeper and louder steps.
  const gait = (step: string, o: Partial<Gait> = {}): Gait => ({ step, stride: 0.72 * big ** 0.45, rate: Math.max(0.6, Math.min(1.5, big ** -0.4)), loud: Math.min(1, 0.55 * big ** 0.6), ...o });
  if (m.avatarOf) return gait("step_boot", { loud: 0.4 });
  if (m.stationary() || m.flies() || s === "spirit" || d.shape === "orb" || d.shape === "fish" || d.shape === "bat" || /tentacle|eye$/.test(n)) return undefined;
  if (/^naga|^snake/.test(d.shape) || /serpent|salamander|worm/.test(n)) return gait("step_slither", { own: true, stride: 1.5, loud: Math.min(1, 0.6 * big ** 0.5) });
  if (s === "slime" || d.shape === "snail" || /slug|snail/.test(n)) return gait("step_slime", { own: true, stride: 0.9 });
  if (/insect|arachnid|centipede/.test(d.shape) || /crab|scorpion|beetle|spider/.test(n)) return gait("step_tick", { own: true, stride: 0.2, rate: Math.max(0.8, Math.min(1.7, 1.4 * big ** -0.5)), loud: 0.4 });
  if (s === "bone") return gait("step_bone", { own: true, rate: Math.max(0.7, 1.15 * big ** -0.4), ...(big >= 1.45 && { with: "step_heavy" }) });
  if (s === "metal") return gait("step_metal", { own: true, with: big >= 1.45 ? "step_heavy" : "step_stone" });
  if (s === "stone" || s === "ice") return gait("step_rock", { own: true, with: "step_heavy", loud: Math.min(1, 0.7 * big ** 0.5) });
  if (s === "wood") return gait("step_wood", { own: true, with: "step_grass", rate: 0.7 });
  if (ROTTEN.test(n)) return gait("step_drag", { own: true, stride: 0.95, ...(big >= 1.45 && { with: "step_heavy" }) });
  if (/warg|wolf|hound|jackal|\bbear$/.test(n)) return gait("step_soft", { stride: 0.55 * big ** 0.45 });
  if (big >= 1.45 && !/centaur/.test(d.shape)) return gait("step_heavy", { own: true, rate: Math.max(0.65, 1.25 - 0.25 * big), loud: Math.min(1, 0.45 * big) });
  if (/centaur/.test(d.shape) || /minotaur|Asterion|satyr|faun|\byak|sheep|\bhog|horse|goat|\bapis|catoblepas|deer|unicorn/.test(n)) return gait("step_hoof", { own: true, stride: 0.5, loud: 0.6 });
  if (/^humanoid/.test(d.shape) && d.uses !== "nothing") return gait("step_boot", /PLATE|CHAIN|SCALE|RING/.test(m.inv.armour?.sub ?? "") || /knight|warlord/.test(n) ? { with: "step_metal" } : {});
  if (/frog|toad/i.test(n)) return gait("step_soft", { stride: 1.1, rate: 0.8 });
  // Paws.
  return gait("step_soft", { stride: 0.55 });
}

/** What the ground sounds like under a foot; undefined on bare stone. */
export function groundSound(f: number, branch: string): string | undefined {
  return f === F.SHALLOW_WATER || f === F.DEEP_WATER ? "step_water" : f === F.OPEN_DOOR ? "step_wood" : ["BRANCH_LAIR", "BRANCH_SWAMP", "BRANCH_SHOALS"].includes(branch) ? "step_grass" : undefined;
}

/** How a spell sounds as it is cast, by its schools. */
export function castSound(schools: string[]): string {
  const has = (x: string) => schools.some((s) => s.toLowerCase() === x);
  return has("fire") ? "cast_fire" : has("ice") ? "cast_ice" : has("air") ? (has("conjuration") || schools[0] === "Air" ? "cast_air" : "cast_wind") : has("earth") ? "cast_earth" : has("alchemy") ? "cast_poison"
    : has("necromancy") ? "cast_dark" : has("translocation") ? "teleport" : has("summoning") ? "cast_summon" : has("hexes") ? "cast_hex" : has("forgecraft") ? "cast_forge" : "cast";
}

const STRIKES: Record<string, string> = {
  fire: "impact_fire", cold: "impact_cold", elec: "impact_elec", water: "impact_water", poison: "impact_poison", acid: "impact_acid", neg: "impact_neg", holy: "impact_holy", light: "impact_holy", earth: "impact_earth", magic: "impact_magic", chaos: "impact_magic",
};
/** How magic of an element (see vfxpresets.ts) sounds where it strikes. */
export const strikeSound = (element: string): string | undefined => STRIKES[element];

/** The throat of those who have one of their own. */
export function throatOf(m: Monster): string | undefined {
  return m.avatarOf ? undefined : ROTTEN.test(m.def.name) && !/mummy|Khufu|Menkaure/.test(m.def.name) ? "mon_zombie" : /goblin|kobold|Ijyb|Robin/.test(m.def.name) ? "mon_goblin" : undefined;
}
