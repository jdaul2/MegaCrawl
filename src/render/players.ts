// How other players look: a figure for each species, dressed in what they wear.
import * as THREE from "three";
import type { Item } from "../game/items";
import type { Monster } from "../game/monster";
import { Kit, type Parts, mix } from "./bodykit";
import * as C from "./creatures";
import type { Limb } from "./fighter";
import { orb as glassOrb, shield } from "./itemmodels";
import { type Figure, figure, inHand, wield } from "./humanoids";
import type { Pose } from "./weapons";

export interface PlayerLook { name: string; species: string; job: string; helmet: string; offhand?: Item; cloak?: string; gloves?: string; boots?: string }

const HAIR = [0x3a2414, 0x6a3c18, 0xc89a48, 0x1c1814, 0x8a2c14, 0xa8a8a8];
/** Plain clothes, so that people can be told apart from afar. */
const CLOTH = [0x3c5a9a, 0x9a3c3c, 0x3c8a50, 0x8a6a2c, 0x6a3c8a, 0x2c8a8a, 0xa05a28, 0x586070, 0x9a3c78, 0x6a7a2c];
const pickBy = <T>(s: string, l: readonly T[]): T => l[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % l.length];

const BODY: Record<string, Figure> = {
  SP_ARMATAUR: { skin: 0xb08a68, lower: "armadillo", face: "snout", ears: "round" },
  SP_BARACHI: { skin: 0x5c9a48, face: "frog", leg: 0.68, head: 1.25, hands: 1.6, feet: 1.9, waist: 1.05 },
  SP_COGLIN: { skin: 0xa0a858, ears: "long", bulk: 1.2, arms: 1.3, leg: 0.56, hands: 1.8, fore: 1.4, head: 1.25 },
  SP_DEEP_ELF: { skin: 0xd8ccd8, ears: "pointed", hair: 0xe8e4f0, bulk: 0.82, leg: 0.94, waist: 0.76, hands: 1.15, feet: 1.12, fore: 1, arms: 1.1, jaw: 0.95 },
  SP_DEMIGOD: { skin: 0xe0b078, hair: 0xf0c840, bulk: 1.15, chest: 1.25, waist: 0.8, jaw: 1.35, fore: 1.25 },
  SP_DEMONSPAWN: { skin: 0xa04a58, horns: "small", tail: "devil", eye: 0xffc040 },
  SP_DJINNI: { skin: 0x4888d0, lower: "smoke", eye: 0xffffa0 },
  SP_BASE_DRACONIAN: { skin: 0x5a8a58, face: "dragon", tail: "thick", horns: "small" },
  SP_FORMICID: { skin: 0x8a4a2c, face: "ant", fourArms: true },
  SP_GARGOYLE: { skin: 0x80848c, horns: "small", stone: true, wings: "bat", tail: "thin", bulk: 1.2, chest: 1.3, waist: 0.78, hands: 1.65, feet: 1.6 },
  SP_GNOLL: { skin: 0xa8844c, face: "muzzle", ears: "dog", stoop: 0.24, arms: 1.2, hands: 1.5, head: 1.25, chest: 1.22, waist: 0.76 },
  SP_HUMAN: { skin: 0xd8a47c, chest: 1.18, waist: 0.82 },
  SP_KOBOLD: { skin: 0x6a7470, face: "snout", ears: "dog", tail: "thin", head: 1.45, bulk: 0.85, leg: 0.54, hands: 1.65, feet: 1.65, stoop: 0.2 },
  SP_MERFOLK: { skin: 0x80b0a8, ears: "pointed", hair: 0x208060 },
  SP_MINOTAUR: { skin: 0x8a5a38, face: "bull", horns: "bull", bulk: 1.3, chest: 1.35, waist: 0.76, hands: 1.6, fore: 1.3, head: 1.15, stoop: 0.12 },
  SP_MOUNTAIN_DWARF: { skin: 0xc89070, bulk: 1.32, leg: 0.48, beard: 0x8a3c18, head: 1.25, hands: 1.7, feet: 1.55, fore: 1.35 },
  SP_MUMMY: { skin: 0xd8c8a0, dress: "wraps", face: "blank", eye: 0xffa030 },
  SP_NAGA: { skin: 0x6a9a58, lower: "snake", face: "dragon" },
  SP_ONI: { skin: 0xb04838, bulk: 1.5, chest: 1.2, hands: 1.6, feet: 1.45, leg: 0.7, arms: 1.2, fore: 1.3, head: 0.95, horns: "small", tusks: true, face: "troll", hair: 0x181418 },
  SP_POLTERGEIST: { dress: "shroud", eye: 0xa0f0ff },
  SP_REVENANT: { skin: 0x9aa890, face: "skull", eye: 0x80ffb0 },
  SP_SPRIGGAN: { skin: 0x9ac078, ears: "pointed", head: 1.5, bulk: 0.78, leg: 0.54, hands: 1.5, feet: 1.55, hair: 0x6a3c18 },
  SP_TENGU: { skin: 0x34343e, face: "beak", wings: "feather", claws: true },
  SP_TROLL: { skin: 0x4c8a3c, bulk: 1.35, arms: 1.6, stoop: 0.42, chest: 1.35, waist: 0.74, hands: 1.9, feet: 1.65, fore: 1.4, leg: 0.68, face: "troll", claws: true, tusks: true },
  SP_VINE_STALKER: { skin: 0x6a9a50, hair: 0x2c6a24 },
};
const BALD = ["bull", "dragon", "frog", "snout", "muzzle", "beak", "ant", "skull", "blank", "troll"];
const METAL: Record<string, number> = { ARM_RING_MAIL: 0x8a8a90, ARM_SCALE_MAIL: 0x8a8a78, ARM_CHAIN_MAIL: 0x9a9aa4, ARM_PLATE_ARMOUR: 0xc0c4d0, ARM_CRYSTAL_PLATE_ARMOUR: 0xa0f0f0 };
const SCALES: [string, number][] = [
  ["FIRE", 0xd04020], ["ICE", 0xc8ecff], ["STEAM", 0xd8d8e0], ["ACID", 0xe0c830], ["STORM", 0x5078e0], ["SHADOW", 0x383048], ["GOLD", 0xf0c840], ["SWAMP", 0x5a7a40], ["PEARL", 0xf4ecf4], ["QUICKSILVER", 0xc0c8d8],
];

export function playerParts(look: PlayerLook, m: Monster): Parts {
  const own = pickBy(look.name + look.job, CLOTH), armour = m.inv.armour?.sub ?? "", scales = SCALES.find(([s]) => armour.includes(s))?.[1];
  if (look.species === "SP_FELID") return C.cat(new Kit(pickBy(look.name, [0x2c2830, 0xc08040, 0x8a8078, 0xe8e0d0])), { live: true });
  if (look.species === "SP_OCTOPODE") return C.octopus(new Kit(mix(own, 0xc06080, 0.5)), { live: true });
  const k = new Kit(scales ?? METAL[armour] ?? (armour === "ARM_LEATHER_ARMOUR" || armour === "ARM_ANIMAL_SKIN" ? mix(own, 0x6a4424, 0.7) : own));
  const b = BODY[look.species] ?? BODY.SP_HUMAN, f: Figure = { ...b, live: true };
  // Bandages go under whatever else a mummy puts on.
  if (f.dress === "wraps" && armour) f.dress = undefined;
  f.dress ??= scales || METAL[armour] ? "armour" : armour === "ARM_ROBE" ? "robe" : "tunic";
  f.mail = scales ? "dragon" : armour === "ARM_SCALE_MAIL" ? "scale" : armour === "ARM_RING_MAIL" || armour === "ARM_CHAIN_MAIL" ? "mail" : armour === "ARM_CRYSTAL_PLATE_ARMOUR" ? "crystal" : "plate";
  if (!BALD.includes(f.face ?? "")) f.hair ??= pickBy(look.name, HAIR);
  if (look.helmet === "ARM_HELMET") f.hat = "helmet";
  else if (look.helmet) f.hat = "wizard";
  f.hide = b.skin;
  const second = pickBy(look.job + look.name, CLOTH.filter((c) => c !== own));
  if (look.cloak === "ARM_SCARF") f.scarf = second;
  else if (look.cloak) f.cape = second;
  if (look.gloves) f.gloves = 0x6a4020;
  if (look.boots === "ARM_BARDING") f.barding = true;
  else if (look.boots) f.boots = 0x6a4424;
  const P = figure(k, f, m.inv.weapon);
  if (look.species === "SP_POLTERGEIST") for (const x of P.mats) if (x.emissiveIntensity < 1.2 || !x.emissive.getHex()) { x.transparent = true; x.opacity = 0.6; }
  const off = look.offhand, arm = P.arms[0];
  if (off && arm && off.cls !== "armour") wield(k, arm, off, f.bulk);
  else if (off && arm) {
    const small = off.sub === "ARM_BUCKLER", tall = off.sub === "ARM_TOWER_SHIELD", orb = off.sub === "ARM_ORB";
    // As in Renderer.offhandArmourModel.
    const pose: Pose = orb ? { pos: [-0.28, -0.28, -0.55], rot: [0.1, 0, 0] } : small ? { pos: [-0.33, -0.26, -0.55], rot: [0.05, 0.35, 0.1] } : tall ? { pos: [-0.46, -0.3, -0.6], rot: [0.05, 0.45, 0.05] } : { pos: [-0.4, -0.28, -0.58], rot: [0.05, 0.4, 0.08] };
    const up = new THREE.Vector3(0, 1, 0), g = inHand(k, arm.userData.limb as Limb, arm, { pose, thrust: false, left: true, edge: up, blade: { axis: new THREE.Vector3(0, 0, -1), edge: up, len: 0.1 } });
    if (orb) glassOrb(k, k.joint(g, [0, 0.16, -0.02]), 0.1, 0x8060ff);
    else shield(k, k.joint(g, [0, 0, -0.08]), off.sub, small ? 0.2 : tall ? 0.28 : 0.24, { colour: own, second: second });
  }
  return P;
}
