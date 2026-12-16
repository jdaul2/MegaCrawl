// Everything that stands upright with arms: one jointed figure with options for build, race, dress and gear. The creature's own
// colour goes on its clothes when it wears any, so people have skin; trolls, demons and golems are that colour all over.
import * as THREE from "three";
import type { Item } from "../game/items";
import { Kit, type Parts, type V3, apart, box, cone, cyl, dome, lathe, mix, shade, sheet, sph, torus } from "./bodykit";
import { Face, type FaceSpec } from "./face";
import { hood } from "./attire";
import type { Limb } from "./fighter";
import type { Surface } from "./surface";
import { type Hold, bareWeapon } from "./weapons";

const PI = Math.PI;

export interface Figure {
  /** Skin colour; clothes take the creature's own colour. Without it the whole body is the creature's colour. */
  skin?: number;
  /** Chest and limb thickness, arm length, head size, stoop (radians). */
  bulk?: number; arms?: number; head?: number; stoop?: number; leg?: number;
  /** How much wider the chest is and how much narrower the waist, the size of hands, forearms and feet: everything is a little larger than life. */
  chest?: number; waist?: number; hands?: number; fore?: number; feet?: number; jaw?: number;
  face?: "human" | "snout" | "muzzle" | "beak" | "bull" | "skull" | "frog" | "fish" | "blank" | "cob" | "ant" | "cat" | "dragon" | "troll";
  heads?: 1 | 2; oneEye?: boolean; eye?: number;
  ears?: "pointed" | "long" | "round" | "dog";
  horns?: "small" | "bull" | "curled" | "crown";
  tusks?: boolean; beard?: number; hair?: number; redNose?: boolean; halo?: boolean;
  hat?: "wizard" | "helmet" | "hood" | "crown" | "mitre";
  dress?: "bare" | "tunic" | "robe" | "armour" | "wraps" | "shroud" | "bones";
  cape?: number; scarf?: number; apron?: number; gloves?: number; boots?: number;
  /** Colours of their own for trousers, borders and the plume of a helmet, and for long sleeves; `false` leaves the arms bare. */
  /** `rag: false`: no loincloth of their own, for large ones who wear something else. */
  rag?: false; trousers?: number; trim?: number; plume?: number; sleeves?: number | false;
  /** Colour of a snake's or armadillo's body, or of smoke, if not the clothes' own; and whether it is armoured. */
  hide?: number; barding?: boolean;
  lower?: "legs" | "goat" | "snake" | "fish" | "horse" | "smoke" | "none" | "armadillo";
  wings?: "bat" | "feather" | "insect";
  /** How long each of them is, and their colour. */
  span?: number; web?: number;
  tail?: "thin" | "thick" | "devil" | "monkey";
  fourArms?: boolean; claws?: boolean; spikes?: number; stone?: boolean; metal?: boolean; glow?: boolean; crystal?: boolean;
  /** Flat amount the whole figure is raised, for riders. */
  seat?: number;
  /** The tunic ends under the chest. */
  midriff?: boolean;
  /** What their armour is, if not plate. */
  mail?: "plate" | "mail" | "scale" | "dragon" | "crystal";
  /** A hermit gone to seed: a mane that stands on end, a beard to the ground, the tongue out, one eye larger than the other, and a rag round the hips. */
  wild?: { mane: number; rag: number };
  /** A face that moves; see face.ts. */
  live?: boolean;
}

const PELT: Partial<Record<NonNullable<Figure["face"]>, Surface>> = { dragon: "scale", fish: "scale", muzzle: "fur", cat: "fur", bull: "fur", snout: "skin", beak: "hair", ant: "chitin", skull: "bone" };

export function figure(k: Kit, o: Figure, weapon?: Item): Parts {
  // Clothes have the colour that isn't skin.
  if (o.skin !== undefined && k.palette[0] === k.colour) k.colour = k.palette.find((c) => apart(c, o.skin!) > 0.22) ?? (apart(k.colour, o.skin) > 0.2 ? k.colour : 0x5e4a34);
  const chest = o.chest ?? 1.14, waist = o.waist ?? 0.86, feet = o.dress === "robe" ? Math.min(1.05, o.feet ?? 1.3) : o.feet ?? 1.3, fist = o.hands ?? 1.35, fore1 = o.fore ?? 1.16;
  const bulk = o.bulk ?? 1, dress = o.dress ?? (o.skin === undefined ? "bare" : "tunic"), bones = dress === "bones", shroud = dress === "shroud", bare = dress === "bare", plate = dress === "armour";
  const kind: Surface = o.metal ? "metal" : o.stone ? "stone" : o.crystal ? "chitin" : bones ? "bone" : dress === "wraps" ? "cloth" : PELT[o.face ?? "human"] ?? "skin";
  const finish = o.metal ? { metalness: 0.8, roughness: 0.4 } : o.crystal ? { roughness: 0.08, emissive: k.colour, emissiveIntensity: 0.25, envMapIntensity: 1.5 } : {};
  const was = k.melt, hide = k.hide;
  k.hide = kind;
  // A golem's plates are one piece with it.
  k.melt = !!o.metal;
  const bone = k.mat(0xe0d6b8, {}, "bone"), leather = (c: number): THREE.MeshStandardMaterial => (o.stone ? skin : k.mat(c, {}, "leather")), mail = o.mail ?? "plate";
  const tone = o.skin ?? k.colour, skin = bones ? bone : k.mat(tone, finish);
  const steelC = mail === "plate" ? mix(k.colour, 0x70707c, 0.25) : k.colour;
  const steel = mail === "dragon" ? k.mat(k.colour, { roughness: 0.42 }, "scale") : mail === "scale" ? k.mat(steelC, { metalness: 0.75, roughness: 0.42 }, "scale") : mail === "mail" ? k.mat(steelC, { metalness: 0.8, roughness: 0.42 }, "mail") : mail === "crystal" ? k.mat(steelC, { metalness: 0.3, roughness: 0.06, emissive: steelC, emissiveIntensity: 0.15, envMapIntensity: 2 }, "chitin") : k.metal(steelC);
  const trim = o.trim !== undefined ? (plate ? k.metal(o.trim) : k.mat(o.trim, {}, "cloth")) : plate ? k.metal(mail === "dragon" ? shade(k.colour, 0.55) : 0xc8a050) : k.mat(mix(k.colour, 0xe8c878, 0.55), {}, "cloth");
  const cloth = plate ? steel : bare || bones ? skin : dress === "wraps" ? k.mat(0xd8c8a0, {}, "cloth") : k.mat(k.colour, finish, "cloth");
  const trousers = o.trousers !== undefined ? (o.trousers === o.skin ? skin : k.mat(o.trousers, {}, "cloth")) : bare ? skin : dress === "robe" ? cloth : plate ? (mail === "plate" || mail === "crystal" ? steel : leather(0x4a3826)) : dress === "wraps" ? cloth : bones ? bone : k.mat(shade(mix(k.colour, 0x4a3a2a, 0.6), 0.62), {}, "cloth");
  const bootC = o.boots ?? 0x3c291a, shod = !(bare || bones || dress === "wraps"), boots = !shod ? trousers : plate && mail === "plate" && o.boots === undefined ? k.metal(0x6a6a76) : leather(bootC), belt = leather(0x4a3018), brass = o.stone ? skin : k.metal(0xc8a050), sole = leather(0x1c130c);
  const lower = o.lower ?? (shroud ? "none" : "legs"), root = k.joint(k.body, [0, o.seat ?? 0, 0]);

  // ---- below the waist
  const legH = (o.leg ?? 0.82) * (lower === "legs" || lower === "goat" ? 1 : 0.82);
  let hip = legH;
  if (lower === "legs" || lower === "goat") k.pair((s) => {
    const l = k.joint(root, [s * (dress === "robe" ? 0.1 : 0.135) * bulk * (bulk > 1.15 ? 1.12 : 1), legH, 0]), r = 0.092 * bulk, H = legH, long = (0.6 + bulk * 0.4) * (0.3 + feet * 0.7);
    if (lower === "goat") {
      const fur = k.mat(0x5a3c24, {}, "fur");
      k.lump(l, fur, [0, -H * 0.16, 0], [0.12, H * 0.25, 0.14]);
      k.bone(l, [0, 0.03, 0], [0, -H * 0.48, -0.1], 0.12, 0.08, fur);
      k.bone(l, [0, -H * 0.48, -0.1], [0, -H * 0.78, 0.09], 0.085, 0.05, fur);
      k.bone(l, [0, -H * 0.78, 0.09], [0, -H + 0.08, 0], 0.05, 0.05, fur);
      for (let i = 0; i < 6; i++) k.bone(l, [Math.sin(i * 1.05) * 0.035, -H + 0.16, Math.cos(i * 1.05) * 0.035], [Math.sin(i * 1.05) * 0.065, -H + 0.06, Math.cos(i * 1.05) * 0.065], 0.02, 0.008, fur);
      k.pair((t) => k.put(l, lathe("hoof", [[0, 1], [0.72, 1], [0.8, 0.9], [1, 0.05], [0.97, 0], [0, 0]]), k.mat(0x241a12, { roughness: 0.4 }, "bone"), [t * 0.027, -H, -0.02], [0, 0, 0], [0.032, 0.085, 0.06]));
    } else if (bones) {
      k.bone(l, [0, 0.02, 0], [0, -H * 0.49, -0.02], 0.034, 0.026, bone);
      k.lump(l, bone, [-s * 0.02, 0.015, 0], 0.038);
      k.pair((t) => k.lump(l, bone, [t * 0.02, -H * 0.49, -0.018], [0.026, 0.026, 0.032]));
      k.lump(l, bone, [0, -H * 0.49, -0.055], [0.022, 0.026, 0.014]);
      k.bone(l, [-s * 0.008, -H * 0.51, -0.015], [0, -H + 0.07, 0.015], 0.026, 0.02, bone);
      k.bone(l, [s * 0.034, -H * 0.53, 0.005], [s * 0.024, -H + 0.07, 0.02], 0.011, 0.012, bone);
      k.lump(l, bone, [0, -H + 0.045, 0.045], [0.026, 0.032, 0.036]);
      for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.023; k.bone(l, [x * 0.6, -H + 0.055, 0], [x * 1.2, -H + 0.022, -0.12], 0.014, 0.011, bone); k.bone(l, [x * 1.2, -H + 0.022, -0.125], [x * 1.3, -H + 0.014, -0.175], 0.012, 0.009, bone); }
    } else {
      const knee: V3 = [0, -H * 0.5, -0.025], ankle: V3 = [0, -H + 0.09, 0.018];
      k.bone(l, [0, 0.03, 0], knee, r * 1.2, r * 0.8, trousers);
      k.lump(l, trousers, [s * r * 0.1, -H * 0.2, -r * 0.18], [r * 1.12, H * 0.22, r * 1.14]);
      k.lump(l, trousers, [0, -H * 0.5, -0.035], [r * 0.72, r * 0.85, r * 0.72]);
      const shin = shod ? boots : trousers, thick = shod ? 1.1 : 1;
      if (shod) k.bone(l, knee, [0, -H * 0.66, 0], r * 0.82, r * 0.74, trousers);
      k.bone(l, shod ? [0, -H * 0.6, -0.018] : knee, ankle, r * 0.8 * thick, r * 0.5 * thick, shin);
      k.lump(l, shin, [0, -H * 0.66, r * 0.3], [r * 0.7 * thick, H * 0.14, r * 0.66 * thick]);
      // The foot: heel, instep, ball and toes.
      k.lump(l, shin, [0, -H + 0.05 * feet, 0.035], [r * 0.6 * feet, 0.05 * feet, r * 0.66 * feet]);
      k.bone(l, [0, -H + 0.1 * feet, 0], [0, -H + 0.045 * feet, -0.13 * long], r * 0.58 * feet, r * 0.46 * feet, shin);
      k.lump(l, shin, [s * r * 0.06, -H + 0.04 * feet, -0.125 * long], [r * 0.78 * feet, 0.04 * feet, 0.08 * long]);
      if (shod) {
        k.hard(() => {
          k.lump(l, sole, [s * r * 0.06, -H + 0.018, -0.11 * long], [r * 0.9 * feet, 0.018, 0.112 * long]);
          k.lump(l, sole, [0, -H + 0.02, 0.04], [r * 0.7 * feet, 0.02, r * 0.76 * feet]);
          // Turned down at the top.
          k.put(l, lathe("cuff", [[0.86, -0.5], [1.02, -0.46], [1.1, 0.3], [1.06, 0.5], [0.94, 0.5]]), plate ? trim : leather(shade(bootC, o.boots !== undefined ? 1.5 : 1.25)), [0, -H * 0.6, -0.016], [0, 0, 0], [r * 1.12, 0.1, r * 1.15]);
          if (!plate) k.put(l, torus(1, 0.13), belt, [0, -H + 0.12, 0.005], [PI / 2 + 0.35, 0, 0], [r * 0.62, r * 0.7, r * 0.6]);
        });
      } else for (let i = 0; i < 3; i++) {
        const x = (i - 1) * r * 0.5 * feet + s * r * 0.06, z = -0.125 * long - 0.06 * long + Math.abs(i - 0.8) * 0.012;
        k.lump(l, shin, [x, -H + 0.032 * feet, z], [r * 0.32 * feet, 0.032 * feet, 0.045 * long]);
        if (o.claws) k.put(l, cone(1, 1, 8), k.mat(0xd8ccb0, { roughness: 0.35 }, "bone"), [x, -H + 0.026 * feet, z - 0.065 * long], [-PI / 2 - 0.3, 0, 0], [r * 0.16 * feet, 0.09 * feet, r * 0.16 * feet]);
      }
      if (plate && (mail === "plate" || mail === "crystal")) k.hard(() => {
        // Knee and shin.
        k.put(l, dome(1), steel, [0, -H * 0.49, -0.04], [-PI / 2 + 0.25, 0, 0], [r * 1.05, r * 0.95, r * 1.2]);
        k.lump(l, trim, [0, -H * 0.5, -0.05 - r * 0.58], [r * 0.2, r * 0.2, r * 0.1]);
        k.lump(l, steel, [s * r * 0.8, -H * 0.5, -0.02], [r * 0.12, r * 0.55, r * 0.5]);
        k.put(l, torus(1, 0.09), trim, [0, -H * 0.2, -r * 0.15], [PI / 2, 0, 0], [r * 1.2, r * 1.25, r]);
      });
    }
    k.P.legs.push(l);
  });
  else if (lower === "snake" || lower === "fish") {
    hip = 0.5;
    const hideC = o.hide ?? k.colour, scale = k.mat(hideC, {}, "scale"), band = o.barding ? k.metal() : k.mat(shade(hideC, 0.62), {}, "scale"), n = lower === "snake" ? 12 : 8;
    k.bone(root, [0, hip + (dress === "robe" ? -0.1 : 0.06), 0], [0, 0.2, 0.06], 0.18, 0.2, scale);
    let z = 0.06;
    for (let i = 0; i < n; i++) {
      const r = 0.2 * (1 - i / (n + 1.2));
      if (i) z += r * 1.05;
      k.P.tail.push(k.put(root, sph(1), i % 3 === 2 ? band : scale, [0, r, z], [0, 0, 0], [r, r, r * 1.5]));
    }
    if (lower === "fish") k.put(k.P.tail[n - 1], sheet("fluke", [[-0.5, 0], [-2.4, 1.2], [-5, 4], [-3, 3.5], [-1.5, 3], [0, 4.6], [1.5, 3], [3, 3.5], [5, 4], [2.4, 1.2], [0.5, 0]]), k.dark, [0, 0, 0.3], [PI / 2, 0, 0], [1, 1, 8]);
  } else if (lower === "horse" || lower === "armadillo") {
    hip = 0.95;
    const horse = lower === "horse", coat = k.mat(horse ? o.hide ?? shade(mix(k.colour, 0x7a4a2a, 0.65), 0.8) : shade(o.hide ?? k.colour, 0.8), {}, horse ? "fur" : "leather"), hoofM = k.mat(0x241a12, { roughness: 0.4 }, "bone");
    k.lump(root, coat, [0, 0.8, 0.02], [0.22, 0.27, 0.26]);
    k.lump(root, coat, [0, 0.77, 0.35], [0.225, 0.235, 0.48]);
    k.lump(root, coat, [0, 0.81, 0.68], [0.235, 0.255, 0.26]);
    k.pair((s) => k.lump(root, coat, [s * 0.11, 0.8, 0.72], [0.14, 0.2, 0.2]));
    const foot = k.foot;
    k.foot = horse ? "hoof" : "paw";
    for (const [sx, z] of [[-1, 0], [1, 0], [1, 0.72], [-1, 0.72]]) k.leg(sx * 0.14, 0.68, z, 0.68, horse ? 0.066 : 0.075, coat, hoofM, root);
    k.foot = foot;
    if (horse) {
      const mane = k.mat(0x2a1c10, {}, "hair");
      k.chain(root, [0, 0.95, 0.9], [0.95, 0, 0], 0.62, 0.07, 4, mane, [0.1, 0, 0], 0.5);
    } else for (let i = 0; i < 7; i++) k.hard(() => k.put(root, lathe("band", [[0.9, -1], [1.02, -0.85], [1.05, 0.2], [1, 0.95], [0.92, 1]]), o.barding ? k.metal(i % 2 ? 0x80808c : 0xb0b0bc) : k.mat(shade(o.hide ?? k.colour, i % 2 ? 0.6 : 0.9), {}, "scale"), [0, 0.815, 0.06 + i * 0.115], [PI / 2, 0, 0], [0.255 + 0.01 * Math.sin(i / 2), 0.07, 0.275 + 0.015 * Math.sin(i / 2)]));
  } else if (lower === "smoke") {
    hip = 0.8;
    const m = k.mat(o.hide ?? k.colour, { emissive: o.hide ?? k.colour, emissiveIntensity: 0.5, transparent: true, opacity: 0.7 }, "slime");
    for (let i = 0; i < 9; i++) k.lump(root, m, [Math.sin(i * 0.8) * 0.065, 0.78 - i * 0.082, i * 0.028], 0.2 - i * 0.019);
    for (let i = 0; i < 5; i++) k.lump(root, m, [Math.sin(i * 2.6) * 0.17, 0.7 - i * 0.09, Math.cos(i * 2.6) * 0.14], 0.07 - i * 0.008);
    k.P.floats = true;
  } else if (shroud) hip = 0.82;

  // ---- torso
  const up = k.joint(root, [0, hip, 0], [-(o.stoop ?? 0), 0, 0]);
  const tw = 0.5 * bulk, cw = tw * chest, ww = tw * waist, td = 0.27 * (0.5 + bulk * 0.5), th = 0.62, fat = bulk > 1.25, plates = plate && (mail === "plate" || mail === "crystal"), loose = !bare && !plate && dress !== "wraps";
  if (bones) {
    for (let i = 0; i < 9; i++) k.lump(up, bone, [0, -0.02 + i * 0.077, 0.075 + 0.02 * Math.sin(i * 0.7)], [0.036, 0.04, 0.034]);
    for (let i = 0; i < 9; i++) k.put(up, cone(0.014, 0.05, 8), bone, [0, -0.02 + i * 0.077, 0.12 + 0.02 * Math.sin(i * 0.7)], [PI / 2 + 0.5, 0, 0]);
    // Ribs, from the back round to the breastbone.
    for (let i = 0; i < 6; i++) k.pair((s) => {
      const y = th - 0.07 - i * 0.062, w = 0.15 + Math.sin(((i + 1) / 7) * PI) * 0.05, f = i < 5 ? 0.02 : 0.1;
      k.bone(up, [s * 0.02, y, 0.08], [s * w * 0.75, y + 0.012, 0.09], 0.014, 0.015, bone);
      k.bone(up, [s * w * 0.75, y + 0.012, 0.09], [s * w, y - 0.02, 0], 0.015, 0.015, bone);
      k.bone(up, [s * w, y - 0.02, 0], [s * w * 0.72, y - 0.045, -0.1], 0.015, 0.014, bone);
      k.bone(up, [s * w * 0.72, y - 0.045, -0.1], [s * f, y - 0.035, -0.13], 0.014, 0.012, bone);
    });
    k.bone(up, [0, th - 0.06, -0.12], [0, 0.28, -0.135], 0.026, 0.016, bone);
    k.pair((s) => {
      k.bone(up, [s * 0.02, th - 0.04, -0.11], [s * 0.26, th - 0.045, -0.01], 0.018, 0.022, bone);
      k.lump(up, bone, [s * 0.15, th - 0.14, 0.11], [0.065, 0.09, 0.014], [0.1, s * 0.3, s * 0.2]);
      k.lump(up, bone, [s * 0.085, 0.015, 0.03], [0.075, 0.07, 0.028], [0.3, s * 0.5, 0]);
      k.bone(up, [s * 0.1, -0.03, -0.01], [s * 0.015, -0.055, -0.07], 0.024, 0.02, bone);
    });
  } else {
    const z = td, waistM = o.midriff ? skin : cloth;
    k.lump(up, cloth, [0, 0.43, 0], [cw * 0.45, 0.2, z * 0.6]);
    k.lump(up, waistM, [0, 0.2, 0], [ww * (fat ? 0.46 : 0.37), 0.2, z * (fat ? 0.6 : 0.46)]);
    k.lump(up, loose ? cloth : trousers, [0, 0, 0.005], [(ww + tw) * 0.2, 0.12, z * 0.52]);
    k.bone(up, [-cw * 0.5, th - 0.075, 0], [cw * 0.5, th - 0.075, 0], 0.085 * (0.5 + bulk * 0.5), 0.085 * (0.5 + bulk * 0.5), cloth);
    if (fat) k.lump(up, cloth, [0, 0.15, -z * (0.1 + 0.2 * waist)], [ww * 0.44, 0.21, z * 0.62 * waist]);
    k.pair((s) => {
      const c = plates ? steel : cloth;
      k.bone(up, [s * 0.035, th + 0.05, 0.015], [s * cw * 0.42, th - 0.03, 0.01], 0.055 * (0.4 + bulk * 0.6), 0.06 * (0.4 + bulk * 0.6), bare ? skin : cloth);
      if (!plates) k.lump(up, c, [s * cw * 0.2, 0.465, -z * (bare ? 0.38 : 0.29)], [cw * 0.23, 0.095, z * 0.27]);
      k.lump(up, c, [s * cw * 0.22, 0.45, z * 0.38], [cw * 0.2, 0.12, z * 0.22]);
      k.lump(up, loose ? cloth : trousers, [s * tw * 0.18, -0.05, z * 0.3], [tw * 0.2, 0.1, z * 0.3]);
      // Muscles show on those who wear nothing over them.
      if (bare && !o.stone) {
        k.lump(up, skin, [s * cw * 0.3, 0.34, z * 0.05], [cw * 0.13, 0.13, z * 0.4]);
        if (!fat && o.face !== "dragon") for (let i = 0; i < 3; i++) k.lump(up, skin, [s * tw * 0.085, 0.31 - i * 0.075, -z * 0.43], [tw * 0.09, 0.037, z * 0.11]);
        k.bone(up, [s * 0.025, th - 0.02, -z * 0.34], [s * cw * 0.42, th - 0.015, -z * 0.12], 0.016, 0.018, skin);
      }
    });
    if (bare && waist > 0.8 && !o.stone && !o.metal) k.put(up, cone(0.008, 0.01, 8), k.dark, [0, 0.14, -z * (fat ? 0.83 : 0.5)], [PI / 2, 0, 0]);
    if (bare && bulk > 1.1 && o.rag !== false && !o.stone && !o.metal && !o.crystal && (lower === "legs" || lower === "goat")) {
      // A loincloth is enough for ogres and trolls.
      const rag = leather(k.palette.find((c) => k.palette[0] === k.colour && apart(c, k.colour) > 0.3) ?? 0x6a4a2c), rx = (fat ? ww * 0.55 : (tw + ww) * 0.225) * (waist > 1 ? 1 : 1.04), rz = z * (fat ? 0.82 : 0.62);
      k.over(() => k.put(up, cyl(0.94, 1.04, 1, 20), rag, [0, -0.06, 0], [0, 0, 0], [rx, 0.16, rz]));
      k.folds(up, rag, 0.0, [rx * 0.97, rz * 0.97], -0.2, [rx * 1.06, rz * 1.06], 14, 0.032 * bulk);
      k.hard(() => k.tight(k.put(up, torus(1, 0.06), k.mat(0x8a7048, {}, "wood"), [0, 0.03, 0], [PI / 2, 0, 0], [rx * 1.0, rz * 1.0, 0.4])));
    }
    if (loose && !shroud) {
      if (dress === "tunic" && lower !== "snake" && lower !== "fish") {
        const len = lower === "legs" || lower === "goat" ? 0.21 : 0.12, rx = tw * 0.59, rz = z * 0.88;
        const skirt = k.joint(up, [0, 0, 0]);
        k.put(skirt, cyl(0.86, 1, 1, 20), cloth, [0, -len / 2 + 0.03, 0.005], [0, 0, 0], [rx, len + 0.02, rz]);
        k.folds(skirt, cloth, 0.01, [rx * 0.82, rz * 0.82], -len + 0.035, [rx * 0.985, rz * 0.985], 11, 0.03);
      }
      k.hard(() => { k.put(up, torus(1, 0.2), trim, [0, th + 0.018 + 0.055 * (0.4 + bulk * 0.6), -0.004], [PI / 2 - 0.12, 0, 0], [0.092 * (0.5 + bulk * 0.5), 0.089 * (0.5 + bulk * 0.5), 0.08]); });
      if (dress === "tunic") k.hard(() => {
        // Laced at the chest.
        for (let i = 0; i < 3; i++) k.pair((s) => k.bone(up, [-s * 0.018, th - 0.07 - i * 0.04, -z * 0.5 - 0.02 - i * 0.014], [s * 0.018, th - 0.09 - i * 0.04, -z * 0.5 - 0.028 - i * 0.014], 0.005, 0.005, belt));
      });
    }
    if (loose && !shroud || plate) k.hard(() => {
      // A belt with a buckle, and something to keep things in.
      const robe = dress === "robe", rx = Math.max((tw + ww) * 0.2175, robe ? 0.21 * bulk : 0), rz = Math.max(z * (fat ? 0.8 : 0.6), robe ? 0.18 * bulk : 0), y = 0.055, f = fat ? -0.02 : 0;
      k.tight(k.put(up, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), belt, [0, y, f], [0, 0, 0], [rx, 0.078, rz]));
      k.on(k.put(up, box(0.095, 0.085, 0.016), brass, [0, y, f - rz * 1.02 - 0.004], [0, PI, 0])); k.on(k.put(up, box(0.05, 0.045, 0.02), belt, [0, y, f - rz * 1.02 - 0.006], [0, PI, 0]), 0.019);
      if (!plate) {
        const a = 0.95, px = Math.sin(a) * rx * 1.1, pz = f - Math.cos(a) * rz * 1.14;
        k.put(up, box(0.11, 0.105, 0.055), leather(0x5c3c20), [px, y - 0.05, pz], [0, -a, 0]);
        k.put(up, box(0.118, 0.055, 0.064), leather(0x4a3018), [px, y - 0.022, pz], [0, -a, 0]);
        k.put(up, sph(0.008), brass, [px + Math.sin(a) * 0.03, y - 0.038, pz - Math.cos(a) * 0.03]);
      }
    });
  }
  if (plate) {
    const z = td;
    if (plates) {
      k.melt = true;
      k.lump(up, steel, [0, 0.43, -z * 0.04], [cw * 0.48, 0.21, z * 0.66]);
      k.pair((s) => k.lump(up, steel, [s * cw * 0.2, 0.46, -z * 0.4], [cw * 0.24, 0.11, z * 0.28]));
      // A ridge down the middle, so that points slide off.
      k.lump(up, steel, [0, 0.38, -z * 0.6], [0.028, 0.18, z * 0.14]);
      k.melt = !!o.metal;
      k.hard(() => {
        k.put(up, lathe("gorget", [[0.74, 0.5], [0.8, 0.52], [0.84, 0.3], [0.98, -0.1], [1.25, -0.42], [1.28, -0.5], [1.1, -0.5]]), steel, [0, th + 0.025, -0.003], [0, 0, 0], [0.115 * (0.5 + bulk * 0.5), 0.1, 0.105 * (0.5 + bulk * 0.5)]);
        k.put(up, torus(1, 0.07), trim, [0, th + 0.073, -0.003], [PI / 2, 0, 0], [0.092 * (0.5 + bulk * 0.5), 0.085 * (0.5 + bulk * 0.5), 0.1]);
        // Hoops below the waist, each over the next, and plates for the thighs.
        for (let i = 0; i < 4; i++) k.put(up, lathe("hoop", [[0.9, 0.5], [0.97, 0.5], [1.03, -0.42], [1.05, -0.5], [0.98, -0.5]]), steel, [0, -0.005 - i * 0.05, 0], [0, 0, 0], [tw * (0.47 + i * 0.037), 0.066, z * (0.68 + i * 0.06)]);
        if (lower === "legs") k.put(up, torus(1, 0.06), trim, [0, -0.185, 0], [PI / 2, 0, 0], [tw * 0.615, z * 0.91, 0.45]);
      });
    } else {
      // Mail hangs to the middle of the thigh.
      if (lower === "legs") {
        k.melt = true;
        k.put(up, cyl(0.88, 1, 1, 20), steel, [0, -0.1, 0.005], [0, 0, 0], [tw * 0.58, 0.28, z * 0.87]);
        k.folds(up, steel, 0.0, [tw * 0.5, z * 0.75], -0.22, [tw * 0.58, z * 0.87], 9, 0.024);
        k.lump(up, steel, [0, 0.0, 0.005], [tw * 0.43, 0.13, z * 0.56]);
        k.melt = !!o.metal;
      }
      k.hard(() => {
        k.put(up, torus(1, 0.2), mail === "dragon" ? k.mat(shade(k.colour, 0.6), {}, "scale") : leather(0x4a3018), [0, th + 0.02, -0.004], [PI / 2 - 0.12, 0, 0], [0.095 * (0.5 + bulk * 0.5), 0.092 * (0.5 + bulk * 0.5), 0.09]);
        if (mail !== "dragon") k.pair((s) => k.bone(up, [s * tw * 0.3, th - 0.01, -z * 0.3], [s * tw * 0.12, 0.08, -z * 0.6], 0.014, 0.014, belt));
        if (mail === "dragon") for (let i = 0; i < 6; i++) k.put(up, cone(0.024, 0.085, 8), k.mat(shade(k.colour, 0.5), { roughness: 0.35 }, "bone"), [0, 0.56 - i * 0.085, z * 0.6], [PI / 2 + 0.5, 0, 0]);
      });
    }
  }
  if (dress === "robe" || shroud) {
    k.P.stride = 0.16;
    const m = shroud ? k.mat(k.colour, { side: THREE.DoubleSide }, "cloth") : cloth, low = shroud ? 0.14 : 0.035, a: [number, number] = [0.205 * bulk, 0.165 * bulk], b: [number, number] = [(shroud ? 0.33 : 0.31) * bulk, (shroud ? 0.29 : 0.27) * bulk];
    k.over(() => k.put(root, cyl(a[0] / b[0], 1, 1, 20), m, [0, (hip + 0.04 + low) / 2, 0], [0, 0, 0], [b[0], hip + 0.04 - low, b[1]]));
    k.folds(root, m, hip, [a[0] * 0.95, a[1] * 0.95], low + 0.012, b, 15, 0.036 * bulk);
    if (shroud) {
      // Tattered hem, no feet.
      for (let i = 0; i < 13; i++) { const t = i * 0.483; k.bone(root, [Math.sin(t) * 0.3 * bulk, 0.2, Math.cos(t) * 0.26 * bulk], [Math.sin(t) * 0.33 * bulk, 0.0 + 0.06 * Math.sin(i * 2.3), Math.cos(t) * 0.3 * bulk], 0.045, 0.01, m); }
      k.P.floats = true;
    } else k.hard(() => {
      k.put(root, torus(1, 0.055), trim, [0, low + 0.035, 0], [PI / 2, 0, 0], [b[0] + 0.002, b[1] + 0.002, 0.4]);
      // A broad border down the front.
      k.bone(root, [0, hip - 0.02, -a[1] - 0.012], [0, low + 0.02, -b[1] - 0.026], 0.022, 0.026, trim);
      k.bone(up, [0, 0.1, -td * 0.49], [0, 0.45, -td * 0.57], 0.02, 0.02, trim);
      // The ends of a cord.
      k.pair((s) => { k.bone(up, [s * 0.015, 0.05, -td * 0.62], [s * 0.035, -0.25, -td * 0.62 - 0.1], 0.008, 0.008, brass); k.lump(up, brass, [s * 0.035, -0.265, -td * 0.62 - 0.105], [0.014, 0.024, 0.014]); });
    });
  }
  const wrap = k.mat(0xc4b184, {}, "cloth"), wrap2 = k.mat(0xe8dcb8, {}, "cloth");
  if (dress === "wraps") k.hard(() => { for (let i = 0; i < 11; i++) { const w = [0.43, 0.42, 0.4, 0.385, 0.39, 0.41, 0.43, 0.45, 0.455, 0.45, 0.43][i]; k.put(up, lathe("wrap", [[0.96, -0.5], [1, -0.4], [1.01, 0.4], [0.96, 0.5]]), i % 3 ? wrap2 : wrap, [0, -0.02 + i * 0.054, 0], [(i % 2 ? 0.16 : -0.13), 0, (i % 3 - 1) * 0.12], [tw * w + 0.008, 0.07, td * (w * 1.28) + 0.01]); } });
  if (o.cape !== undefined) {
    const len = o.skin === undefined ? 1.2 : lower === "legs" || lower === "goat" || lower === "none" ? hip + th - 0.1 : lower === "smoke" ? 1.1 : 0.64;
    k.cloak(up, o.cape, [0, th + 0.01, td * 0.6 + 0.045], [-0.07, 0, 0], [bulk * 1.06, len, 1.1]);
    // Over the shoulders, and held together at the neck.
    const c = k.mat(o.cape, {}, "cloth");
    k.over(() => k.put(up, cyl(0.42, 1, 1, 20), c, [0, th - 0.015, 0.012], [0, 0, 0], [0.38 * bulk * chest, 0.2, (plates ? 0.285 : 0.26) * (0.5 + bulk * 0.5)]));
    k.pair((s) => k.over(() => k.lump(up, c, [s * cw * 0.46, th - 0.055, 0.004], [0.125 * (0.5 + bulk * 0.5), 0.085, 0.115 * (0.5 + bulk * 0.5)])));
    k.put(up, torus(1, 0.28), c, [0, th + 0.05, 0.004], [PI / 2 - 0.15, 0, 0], [0.1 * (0.5 + bulk * 0.5), 0.098 * (0.5 + bulk * 0.5), 0.09]);
    k.hard(() => { k.put(up, torus(0.024, 0.007), brass, [0, th - 0.012, -td * 0.66 - 0.018], [0.3, 0, 0]); k.lump(up, k.mat(0xa02030, { roughness: 0.1 }, "glass"), [0, th - 0.012, -td * 0.66 - 0.018], [0.018, 0.018, 0.012]); });
  }
  if (o.wild) {
    // A rag, torn along the hem, longer at one side.
    const c = k.mat(o.wild.rag, { side: THREE.DoubleSide }, "cloth"), c2 = k.mat(shade(o.wild.rag, 0.66), { side: THREE.DoubleSide }, "cloth"), rx = (tw + ww) * 0.25, rz = td * 0.62;
    k.put(root, cyl(0.94, 1.08, 1, 20), c, [0, hip - 0.03, 0], [0, 0, 0], [rx, 0.2, rz]);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * PI * 2, x = Math.sin(a), z = Math.cos(a), l = 0.15 + 0.07 * Math.abs(Math.sin(i * 2.3)) + x * 0.04; k.bone(root, [x * rx, hip + 0.05, z * rz], [x * rx * 1.14, hip - l, z * rz * 1.16], 0.034, 0.016, i % 3 ? c : c2); }
    k.hard(() => k.put(root, torus(1, 0.07), leather(0x5a4428), [0, hip + 0.06, 0], [PI / 2, 0, 0], [rx, rz, 0.35]));
  }
  if (o.apron !== undefined) {
    const c = k.mat(o.apron, {}, "cloth"), z = -td * 0.5 - 0.02;
    k.lump(up, c, [0, th * 0.52, z], [tw * 0.44, th * 0.4, 0.055 * (0.5 + bulk * 0.5)]);
    k.lump(root, c, [0, hip - 0.12, z - 0.02], [tw * 0.6, 0.27, 0.075 * (0.5 + bulk * 0.5)]);
    k.pair((s) => k.bone(up, [s * tw * 0.3, th * 0.85, z + 0.01], [s * tw * 0.26, th + 0.02, 0.02], 0.02, 0.02, c));
    k.hard(() => k.put(up, torus(1, 0.07), leather(0x4a3018), [0, 0.04, 0], [PI / 2, 0, 0], [tw * 0.56, td * 0.66, 0.5]));
  }
  if (o.scarf !== undefined) {
    const c = k.mat(o.scarf, {}, "cloth");
    for (let i = 0; i < 2; i++) k.put(up, torus(0.112 - i * 0.012, 0.034), c, [0, th + 0.03 + i * 0.045, 0], [PI / 2 + (i ? 0.2 : -0.15), 0, i ? 0.1 : -0.1]);
    k.bone(up, [0.08, th + 0.02, -td * 0.5], [0.11, th - 0.16, -td * 0.68], 0.03, 0.04, c);
    k.bone(up, [0.11, th - 0.16, -td * 0.68], [0.1, th - 0.34, -td * 0.66], 0.04, 0.045, c);
    for (let i = 0; i < 4; i++) k.bone(up, [0.07 + i * 0.02, th - 0.33, -td * 0.66], [0.065 + i * 0.024, th - 0.41, -td * 0.66], 0.008, 0.006, c);
  }

  // ---- arms
  const aw = 0.073 * (0.3 + bulk * 0.7), al = 0.3 * (o.arms ?? 1);
  const arm = (s: number, y: number, z: number, held: boolean) => {
    const a = k.joint(up, [s * (cw * 0.5 + aw * 0.7), y, z], [0, 0, s * (bulk > 1.2 ? 0.16 : 0.1)]);
    const e: V3 = [s * 0.03, -al, 0.03], f = k.joint(a, e), hand = new THREE.Vector3(s * 0.02, -al * 2.06, -0.11);
    // From here on, from the elbow.
    const at = (x: number, y: number, z: number): V3 => [x - e[0], y - e[1], z - e[2]], wrist = at(s * 0.022, -al * 1.9, -0.085);
    const p = k.joint(f, at(hand.x, hand.y, hand.z), [0.2, 0, 0]);
    p.scale.setScalar(fist);
    if (bones) {
      k.lump(a, bone, [0, 0, 0], 0.034);
      k.bone(a, [0, 0, 0], e, 0.026, 0.022, bone);
      k.lump(a, bone, e, [0.032, 0.024, 0.026]);
      k.bone(f, [s * 0.012, 0, 0], [wrist[0] + s * 0.012, wrist[1], wrist[2]], 0.017, 0.015, bone);
      k.bone(f, [-s * 0.014, 0, 0.008], [wrist[0] - s * 0.014, wrist[1], wrist[2]], 0.016, 0.013, bone);
      k.lump(p, bone, [s * 0.008, 0.03, 0.005], [0.018, 0.02, 0.028]);
      for (let i = 0; i < 4; i++) {
        const z = (i - 1.5) * 0.023;
        k.bone(p, [s * 0.01, 0.015, z * 0.7], [s * 0.016, -0.045, z], 0.01, 0.01, bone);
        k.bone(p, [s * 0.016, -0.05, z], [s * 0.002, -0.095, z * 1.05], 0.0105, 0.009, bone);
        k.bone(p, [s * 0.002, -0.1, z * 1.05], [-s * 0.028, -0.13, z * 1.05], 0.0095, 0.006, bone);
      }
      k.bone(p, [0, 0.01, -0.025], [-s * 0.02, -0.05, -0.065], 0.011, 0.008, bone);
    } else {
      const own = typeof o.sleeves === "number" ? k.mat(o.sleeves, {}, "cloth") : undefined, naked = o.sleeves === false, tunic = dress === "tunic" && o.sleeves === undefined, sleeve = own ?? (tunic || bare || naked ? skin : cloth), fore = own ?? (bare || tunic || naked) ? own ?? skin : mail === "plate" || mail === "crystal" || !plate ? cloth : leather(0x4a3826);
      k.melt = plates || !!o.metal || (plate && mail !== "dragon");
      const cover = own ?? (bare ? skin : cloth), big = loose ? 1.03 : 1;
      k.lump(a, cover, [0, -0.008, 0], [aw * 1.22 * big, aw * 1.45, aw * 1.28 * big]);
      k.bone(a, [0, 0, 0], e, aw * (tunic ? 0.9 : 1.02), aw * 0.78, sleeve);
      k.lump(a, sleeve, [s * 0.014, -al * 0.5, -0.008], [aw * (tunic ? 0.76 : 0.9), al * 0.3, aw * (tunic ? 0.8 : 0.95)]);
      if (tunic) {
        k.bone(a, [0, -0.01, 0], [s * 0.024, -al * 0.66, 0.018], aw * 1.1, aw * 1.22, cloth);
        for (let i = 0; i < 5; i++) { const t = i * 1.26; k.bone(a, [Math.sin(t) * aw * 0.7, -al * 0.15, Math.cos(t) * aw * 0.7], [s * 0.022 + Math.sin(t) * aw * 1.0, -al * 0.64, 0.018 + Math.cos(t) * aw * 1.0], 0.014, 0.02, cloth); }
        k.hard(() => k.put(a, torus(1, 0.1), trim, [s * 0.024, -al * 0.67, 0.018], [PI / 2 + 0.06, s * 0.05, 0], [aw * 1.2, aw * 1.2, aw * 1.1]));
      }
      // Forearm: thick below the elbow, thin at the wrist.
      k.lump(f, fore, [0, 0, 0.004], aw * 0.8);
      k.bone(f, [0, 0, 0], wrist, aw * 0.82, aw * 0.56 * fore1, fore);
      k.lump(f, fore, [wrist[0] * 0.36, wrist[1] * 0.36, wrist[2] * 0.36], [aw * 0.92 * fore1, al * 0.3, aw * 0.92 * fore1], [-0.38, 0, 0]);
      if (dress === "robe" && !naked) {
        const c: V3 = [wrist[0] * 0.95, wrist[1] * 0.95, wrist[2] * 0.95];
        k.bone(f, [0, 0.01, 0], c, aw * 1.0, aw * 1.55, own ?? cloth);
        k.lump(f, own ?? cloth, [c[0], c[1] * 1.02, c[2] + aw * 1.2], [aw * 0.9, aw * 0.9, aw * 1.1]);
        k.hard(() => k.put(f, torus(1, 0.09), trim, c, [PI / 2 - 0.38, 0, 0], [aw * 1.52, aw * 1.52, aw * 1.2]));
      }
      const gloveC = o.gloves, palm = gloveC !== undefined ? leather(gloveC) : plates && !naked ? k.metal(0x8a8a96) : skin;
      k.melt = !!o.metal || plates;
      if (gloveC !== undefined) {
        const c: V3 = [wrist[0] * 0.6, wrist[1] * 0.6, wrist[2] * 0.6];
        k.bone(f, c, wrist, aw * 1.2 * fore1, aw * 0.72 * fore1, palm);
        k.hard(() => { k.put(f, torus(1, 0.12), leather(shade(gloveC, 1.5)), c, [PI / 2 - 0.38, 0, 0], [aw * 1.18 * fore1, aw * 1.18 * fore1, aw * 1.1]); });
      } else if (tunic) k.hard(() => {
        // A bracer, laced.
        const c: V3 = [wrist[0] * 0.5, wrist[1] * 0.5, wrist[2] * 0.5], d: V3 = [wrist[0] * 0.93, wrist[1] * 0.93, wrist[2] * 0.93];
        k.bone(f, c, d, aw * 1.04 * fore1, aw * 0.76 * fore1, leather(0x553820));
        for (const [q, r] of [[c, 1.03 * fore1], [d, 0.77 * fore1]] as [V3, number][]) k.put(f, torus(1, 0.1), belt, q, [PI / 2 - 0.38, 0, 0], [aw * r, aw * r, aw * 0.8]);
      });
      // The hand, half closed: something may be put into it.
      const w = aw, q = palm, fr = w * 0.19;
      k.bone(p, [s * w * 0.12, w * 0.75, w * 0.05], [s * w * 0.28, -w * 0.1, 0], w * 0.5, w * 0.5, q);
      k.lump(p, q, [s * w * 0.3, -w * 0.1, 0], [w * 0.36, w * 0.66, w * 0.8]);
      for (let i = 0; i < 4; i++) {
        const z = (i - 1.5) * w * 0.41, l = i === 3 ? 0.82 : i === 0 ? 0.92 : 1;
        k.bone(p, [s * w * 0.36, -w * 0.5, z], [s * w * 0.26, -w * 1.12 * l, z], fr * 1.08, fr, q);
        k.bone(p, [s * w * 0.26, -w * 1.12 * l, z], [-s * w * 0.3, -w * 1.38 * l, z], fr, fr * 0.85, q);
        if (o.claws) k.put(p, cone(1, 1, 8), k.mat(0xd8ccb0, { roughness: 0.35 }, "bone"), [-s * w * 0.52, -w * 1.5 * l, z], [0, 0, -s * (PI / 2 + 0.75)], [fr * 0.75, w * 0.85, fr * 0.75]);
      }
      k.bone(p, [s * w * 0.2, w * 0.2, -w * 0.5], [-s * w * 0.1, -w * 0.4, -w * 0.98], fr * 1.35, fr * 1.15, q);
      k.bone(p, [-s * w * 0.1, -w * 0.4, -w * 0.98], [-s * w * 0.32, -w * 0.85, -w * 0.85], fr * 1.12, fr * 0.85, q);
      k.melt = !!o.metal;
      if (plates) k.hard(() => {
        // Shoulder plates overlap downwards; the elbow has its own.
        for (let i = 2; i >= 0; i--) k.put(a, dome(1), i ? steel : steel, [s * (0.02 + i * 0.006), 0.035 - i * 0.06, 0], [0, 0, -s * (0.36 + i * 0.07)], [aw * (2.25 - i * 0.26), aw * 1.75, aw * (2.2 - i * 0.22)]);
        k.put(a, torus(1, 0.1), trim, [s * 0.02, 0.035, 0], [PI / 2, s * 0.36, 0], [aw * 2.2, aw * 2.15, aw * 2.4]);
        if (naked) return;
        k.lump(f, steel, [s * 0.006, 0, 0.012], [aw * 1.0, aw * 0.95, aw * 1.05]);
        k.put(f, cone(aw * 0.6, aw * 1.2, 8), steel, [s * 0.006, 0, aw * 1.25], [PI / 2, 0, 0]);
        k.put(f, lathe("flare", [[0.8, 0.5], [0.9, 0.5], [1.3, -0.4], [1.32, -0.5], [1.22, -0.5]]), steel, [wrist[0] * 0.66, wrist[1] * 0.66, wrist[2] * 0.66], [PI - 0.38, 0, 0], [aw * 1.05, al * 0.46, aw * 1.05]);
      });
      else if (plate) k.hard(() => k.put(a, dome(1), mail === "dragon" ? k.mat(shade(k.colour, 0.7), {}, "scale") : leather(0x4a3018), [s * 0.014, 0.02, 0], [0, 0, -s * 0.36], [aw * 1.95, aw * 1.55, aw * 1.95]));
      if (dress === "wraps") k.hard(() => { for (let i = 0; i < 4; i++) { k.put(a, lathe("wrap", [[0.96, -0.5], [1, -0.4], [1.01, 0.4], [0.96, 0.5]]), i % 2 ? wrap : wrap2, [s * 0.03 * i / 4, -0.04 - i * al * 0.22, 0.006 * i], [0.2, 0, i % 2 ? 0.2 : -0.2], [aw * 1.16, 0.05, aw * 1.16]); k.put(f, lathe("wrap", [[0.96, -0.5], [1, -0.4], [1.01, 0.4], [0.96, 0.5]]), i % 2 ? wrap2 : wrap, [wrist[0] * (i + 0.6) / 4.2, wrist[1] * (i + 0.6) / 4.2, wrist[2] * (i + 0.6) / 4.2], [-0.2, 0, i % 2 ? 0.2 : -0.2], [aw * (0.98 - i * 0.1), 0.05, aw * (0.98 - i * 0.1)]); } });
    }
    const upper = new THREE.Vector3(...e);
    a.userData.limb = { fore: f, upper, lower: hand.sub(upper) } satisfies Limb;
    if (held) k.P.arms.push(a);
    return a;
  };
  arm(-1, th - 0.07, 0, true);
  const right = arm(1, th - 0.07, 0, true);
  if (o.fourArms) k.pair((s) => arm(s, th - 0.3, -0.03, true));
  if (weapon) wield(k, right, weapon, bulk);

  // ---- head(s)
  const hs = (o.head ?? 1) * (0.75 + bulk * 0.25) * 1.06, heads = o.heads ?? 1;
  for (let n = 0; n < heads; n++) {
    const x = heads === 2 ? (n ? 1 : -1) * 0.2 * bulk : 0, nr = 0.5 + bulk * 0.5;
    if (bones) for (let i = 0; i < 3; i++) k.lump(up, bone, [0, th + i * 0.045, 0.06 - i * 0.018], [0.03, 0.022, 0.03]);
    else if (!shroud) {
      k.bone(up, [x * 0.6, th - 0.04, 0.01], [x, th + 0.13, -0.005], 0.09 * nr, 0.074 * nr, skin);
      k.pair((s) => k.bone(up, [x * 0.6 + s * 0.02, th - 0.01, -0.055 * nr], [x + s * 0.06 * nr, th + 0.13, 0.01], 0.015, 0.02, skin));
    }
    const h = k.joint(up, [x, th + 0.085 + 0.15 * hs, -0.02], [o.stoop ?? 0, 0, heads === 2 ? (n ? -0.12 : 0.12) : 0]);
    h.scale.setScalar(hs);
    Object.assign(h.userData, { fine: 1.5, depth: 0.75 });
    Object.assign(k.body.userData, { up, head: h });
    head(k, h, o, skin, shroud);
    if (o.wild) {
      const m = k.mat(o.wild.mane, {}, "hair"), d = k.mat(shade(o.wild.mane, 0.62), {}, "hair");
      // The mane stands up from the brow to the nape, and runs on down the back.
      for (let i = 0; i < 26; i++) {
        const t = (i % 13) / 12, side = i < 13 ? -1 : 1, a = -0.35 + t * 2.1, x = side * (0.03 + 0.035 * (i % 3)), y = 0.04 + Math.cos(a) * 0.13, z = 0.02 + Math.sin(a) * 0.14, l = 0.13 + 0.07 * Math.abs(Math.sin(i * 2.7));
        k.bone(h, [x * 0.8, y, z], [x * 1.9 + 0.02 * Math.sin(i * 5), y + Math.cos(a * 0.8 + 0.35) * l - 0.02 * (i % 2), z + Math.sin(a * 0.8 + 0.35) * l + 0.03 + 0.03 * (i % 2)], 0.036, 0.007, i % 3 === 1 ? d : m);
      }
      for (let i = 0; i < 12; i++) { const y = th * (1.0 - i * 0.06), x = (i % 3 - 1) * 0.05; k.bone(up, [x, y, td * 0.42], [x * 1.8, y + 0.03, td * 0.42 + 0.15 - i * 0.006], 0.04, 0.006, i % 2 ? d : m); }
      // Whiskers along the jaw, into a beard that sweeps the floor.
      k.pair((s) => { for (let i = 0; i < 5; i++) k.bone(h, [s * (0.13 - i * 0.014), -0.01 - i * 0.02, -0.02 - i * 0.035], [s * (0.12 - i * 0.02), -0.19 - i * 0.02, -0.04 - i * 0.03], 0.036, 0.012, i % 2 ? d : m); });
      for (let i = 0; i < 9; i++) { const a = i * 0.7; k.bone(h, [Math.sin(a) * 0.05, -0.1, -0.15 + Math.cos(a) * 0.05], [Math.sin(a) * 0.06, -0.26, -0.15 + Math.cos(a) * 0.05], 0.034, 0.022, i % 3 ? m : d); }
      // It hangs straight, however the head is held, and swings.
      k.root.updateWorldMatrix(true, true);
      const chin = k.root.worldToLocal(h.localToWorld(new THREE.Vector3(0, -0.15, -0.15))), q = new THREE.Euler().setFromQuaternion(h.getWorldQuaternion(new THREE.Quaternion())), long = (chin.y - 0.03) / hs;
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9, r = i ? 0.048 : 0, l = long * (i ? 0.99 - 0.07 * i : 1);
        k.chain(h, [Math.sin(a) * r, -0.15, -0.15 + Math.cos(a) * r], [PI / 2 - q.x, Math.sin(a) * 0.04, 0], l, i ? 0.034 : 0.05, 5, i % 3 === 2 ? d : m, [0, 0, 0], 0.22);
      }
    }
  }

  // ---- extras
  const wingY = (o.seat ?? 0) + hip + th * 0.78;
  if (o.wings === "bat") k.batWings([0.08, wingY, td * 0.5], (o.span ?? 1.3) * (0.4 + bulk * 0.6), o.web !== undefined ? k.mat(o.web) : k.dark, o.web !== undefined ? k.mat(shade(o.web, 0.55)) : skin, true);
  else if (o.wings === "feather") k.featherWings([0.08, wingY, td * 0.5], o.span ?? 1.2, k.mat(o.web ?? (o.skin !== undefined ? 0xf8f4e8 : mix(k.colour, 0xffffff, 0.3)), {}, "fur"), k.mat(o.web !== undefined ? shade(o.web, 0.6) : o.skin !== undefined ? 0xe0d8c0 : shade(k.colour, 0.6), {}, "fur"), true);
  else if (o.wings === "insect") k.pair((s) => {
    const g = k.joint(k.body, [s * 0.05, wingY, td * 0.5]);
    k.put(g, sheet("fly", [[0, 0], [0.2, 0.09], [0.45, 0.12], [0.62, 0.1], [0.72, 0.04], [0.72, -0.04], [0.66, -0.1], [0.5, -0.14], [0.3, -0.14], [0, -0.04]]), k.mat(0xe8f4ff, { transparent: true, opacity: 0.5, side: THREE.DoubleSide }, "glass"), [0, 0, 0], [0, 0, s * 0.4], [s, 1.5, 0.3]);
    for (let i = 0; i < 3; i++) k.bone(g, [0, 0, 0], [s * 0.6, 0.35 - i * 0.16, 0], 0.006, 0.003, k.dark);
    k.P.wings.push(g);
  });
  if (o.wings) k.P.flap = o.wings === "insect" ? [40, 0.3] : [3.5, 0.28];
  if (o.tail) {
    const t: V3 = [0, hip + 0.02 + (o.seat ?? 0), td * 0.32], thick = o.tail === "thick";
    const end = k.chain(k.body, t, [o.tail === "monkey" ? -0.2 : 0.65, 0, 0], thick ? 0.95 : 0.85, thick ? 0.13 * (0.5 + bulk * 0.5) : 0.036, 6, skin, [o.tail === "monkey" ? -0.28 : -0.1, 0, 0], thick ? 0.12 : 0.6);
    if (o.tail === "devil") k.put(end, cone(0.07, 0.16, 3), k.dark, [0, 0, 0.2], [PI / 2, 0, 0], [1, 1, 0.4]);
  }
  if (o.spikes !== undefined) for (let i = 0; i < 22; i++) {
    const a = i * 2.4, sy = 0.05 + (i / 22) * 0.6;
    k.put(up, cone(0.02, 0.17, 8), k.mat(o.spikes, { roughness: 0.4 }, "bone"), [Math.sin(a) * tw * 0.46, sy, Math.cos(a) * td * 0.56], [Math.cos(a) * 1.4, 0, -Math.sin(a) * 1.4]);
  }
  k.melt = was;
  k.hide = hide;
  return k.finish((o.seat ?? 0) + hip + th * Math.cos(o.stoop ?? 0) + 0.08 + 0.36 * hs + (o.hat === "wizard" ? 0.3 : 0));
}

/** Puts a weapon into the hand at the end of an arm. */
export function wield(k: Kit, arm: THREE.Object3D, item: Item, bulk = 1): void {
  const w = bareWeapon(item), limb = arm.userData.limb as Limb;
  // Dropped when they die: the body lets go of it.
  w.userData.wielded = true;
  w.scale.multiplyScalar(2.5 / Math.max(1, 0.35 + bulk * 0.65));
  inHand(k, limb, arm, w.userData.hold as Hold).add(w);
  w.traverse((c) => { if (c instanceof THREE.Mesh && !k.P.mats.includes(c.material as THREE.MeshStandardMaterial) && (c.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) k.P.mats.push(c.material as THREE.MeshStandardMaterial); });
}

/** Something for a hand to hold things with. */
export function inHand(k: Kit, limb: Limb, arm: THREE.Object3D, hold: Hold): THREE.Group {
  const grip = k.joint(limb.fore, limb.lower.toArray(), [0.75, 0.15, 0.6]);
  grip.userData.hold = hold;
  arm.userData.grip = grip;
  return grip;
}

function head(k: Kit, h: THREE.Group, o: Figure, skin: THREE.MeshStandardMaterial, shroud: boolean): void {
  const face = o.face ?? (shroud ? "blank" : "human"), eye = o.eye ?? (o.skin === undefined ? 0xffc040 : 0x7a5a38), hornM = k.mat(0xd0c09c, { roughness: 0.42 }, "bone"), black = k.mat(0x14100c, { roughness: 0.3 }, "leather");
  const ivory = k.mat(0xf0e6cc, { roughness: 0.3 }, "bone"), tongue = k.mat(0xa8404a, { roughness: 0.35 }, "skin");
  if (shroud) {
    // A hood with eyes burning in the dark.
    const m = k.mat(k.colour, { side: THREE.DoubleSide }, "cloth");
    k.lump(h, m, [0, 0.01, 0.04], [0.19, 0.225, 0.2]);
    k.bone(h, [0, 0.16, 0.06], [0, 0.22, 0.21], 0.1, 0.02, m);
    k.put(h, torus(1, 0.16), m, [0, -0.005, -0.1], [0.1, 0, 0], [0.148, 0.19, 0.16]).userData.hug = false;
    k.hard(() => k.lump(h, k.mat(0x050508, {}, "cloth"), [0, -0.01, -0.075], [0.14, 0.18, 0.09]));
    k.put(h, cyl(0.5, 1, 1, 20), m, [0, -0.23, 0.02], [0, 0, 0], [0.29, 0.2, 0.22]);
    k.folds(h, m, -0.16, [0.15, 0.13], -0.32, [0.28, 0.21], 11, 0.025);
    if (o.live) k.P.face = new Face(k, h, { skin: 0, eyes: { y: 0.03, z: -0.17, spread: 0.06, r: 0.034, glow: o.eye ?? 0xc0f0ff }, mouth: { y: -0.08, z: -0.18, w: 0.12, bow: 0.02, size: 1.1, glow: o.eye ?? 0xc0f0ff } });
    else k.pair((s) => k.put(h, sph(1), k.glow(o.eye ?? 0xc0f0ff, 1.8), [s * 0.055, 0.02, -0.162], [0, 0, s * 0.3], [0.03, 0.018, 0.014]));
    if (o.hat === "crown") crown(k, h, 0.2);
    return;
  }
  const live = o.live && face !== "cob", tone = skin.color.getHex(), helm = o.hat === "helmet";
  // What the face is made of that moves, unless the kind of face says otherwise.
  const spec: FaceSpec = {
    skin: tone, eyes: { y: 0.026, z: -0.126, spread: 0.058, r: 0.031, colour: eye },
    brows: { colour: o.hair !== undefined ? shade(o.hair, 0.5) : o.beard !== undefined ? shade(o.beard, 0.6) : shade(tone, 0.4), y: 0.07, z: -0.146, w: 0.07 },
    mouth: { y: o.beard !== undefined ? -0.08 : -0.088, z: -0.168, w: 0.084, bow: 0.018, size: 0.85 },
  };
  /** The lower jaw: things put into it are placed as if it were the head. */
  const jaw = (y: number, z: number, open: number): THREE.Object3D => {
    if (!live) return h;
    const j = k.joint(h, [0, y, z]), g = k.joint(j, [0, -y, -z]);
    spec.jaw = { joint: j, open };
    Object.assign(g.userData, { fine: 1.3, depth: 0.6 });
    return g;
  };
  const light = k.mat(mix(tone, 0xffe8c8, o.wild ? 0.1 : 0.35)), lump = (at: V3, r: V3 | number, rot?: V3) => k.lump(h, skin, at, r, rot), tooth = (p: THREE.Object3D, at: V3, len: number, up = false, r = 0.009) => k.put(p, cone(1, 1, 8), ivory, at, [up ? 0 : PI, 0, 0], [r, len, r]);
  const sockets = (y: number, z: number, spread: number, r: number) => k.pair((s) => k.dig(h, [s * spread, y, z], [r * 1.15, r * 0.85, r]));
  /** Eyes that don't move, for those without a face of their own. */
  const eyes = (y: number, z: number, spread: number, r: number, c = eye) => { if (!live) k.eyes(h, y, z, spread, r, c, skin); };
  switch (face) {
    case "skull": {
      lump([0, 0.05, 0.02], [0.142, 0.148, 0.168]);
      lump([0, 0.065, -0.115], [0.1, 0.022, 0.035]);
      lump([0, -0.035, -0.085], [0.075, 0.065, 0.065]);
      k.pair((s) => {
        k.bone(h, [s * 0.05, -0.03, -0.14], [s * 0.125, -0.015, -0.03], 0.02, 0.013, skin);
        k.dig(h, [s * 0.06, 0.02, -0.15], [0.037, 0.035, 0.065]);
      });
      k.dig(h, [0, -0.035, -0.16], [0.016, 0.026, 0.04]);
      const j = jaw(-0.07, 0.01, 0.5);
      k.pair((s) => { k.bone(j, [s * 0.105, -0.04, 0.01], [s * 0.085, -0.13, -0.02], 0.018, 0.02, skin); k.bone(j, [s * 0.085, -0.13, -0.02], [s * 0.02, -0.15, -0.12], 0.02, 0.022, skin); });
      k.lump(j, skin, [0, -0.15, -0.125], [0.035, 0.022, 0.022]);
      for (let i = 0; i < 8; i++) {
        const a = (i - 3.5) * 0.2, x = Math.sin(a) * 0.078, z = -0.06 - Math.cos(a) * 0.085;
        k.put(h, box(0.015, 0.026, 0.011), ivory, [x, -0.092, z], [0, -a, 0]);
        k.put(j, box(0.014, 0.024, 0.011), ivory, [x * 0.94, -0.12, z + 0.003], [0, -a, 0]);
      }
      spec.eyes = { y: 0.02, z: -0.118, spread: 0.06, r: 0.024, glow: o.eye ?? 0xff5020 };
      spec.brows = undefined;
      spec.mouth = undefined;
      if (!live) k.pair((s) => k.put(h, sph(0.017), k.glow(o.eye ?? 0xff5020, 1.8), [s * 0.06, 0.02, -0.118]));
      break;
    }
    case "cob":
      // A vengeful corn cob.
      k.put(h, sph(1), k.mat(0xf0d040), [0, 0.12, 0], [0, 0, 0], [0.14, 0.32, 0.14]);
      for (let i = 0; i < 104; i++) { const r = i >> 3, c = Math.cos((r - 4) * 0.3), a = i * 0.785 + (r % 2) * 0.39; k.hard(() => k.put(h, sph(1), k.mat(i % 3 ? 0xffe060 : 0xe0b830, { roughness: 0.35 }, "skin"), [Math.sin(a) * 0.14 * c, 0.12 + Math.sin((r - 4) * 0.3) * 0.28 , Math.cos(a) * 0.14 * c], [0, 0, 0], [0.045 * c + 0.006, 0.026, 0.045 * c + 0.006])); }
      k.pair((s) => k.lump(h, k.mat(0x60a038, {}, "hair"), [s * 0.12, -0.06, 0.02], [0.05, 0.22, 0.12], [0, 0, -s * 0.3]));
      k.eyes(h, 0.12, -0.155, 0.055, 0.035, 0xff3020);
      return;
    case "human": case "blank": {
      lump([0, 0.045, 0.015], [0.142, 0.15, 0.162]);
      lump([0, -0.045, -0.035], [0.11, 0.11, 0.114]);
      lump([0, 0.068, -0.112], [0.092, 0.024, 0.04]);
      k.pair((s) => {
        lump([s * 0.074, -0.024, -0.1], [0.036, 0.03, 0.036]);
        if (!o.ears) { k.lump(h, skin, [s * 0.146, -0.002, 0.018], [0.014, 0.036, 0.024], [0, s * 0.3, s * -0.1]); k.lump(h, skin, [s * 0.14, -0.036, 0.012], [0.012, 0.014, 0.012]); }
      });
      if (face === "human") {
        const j = jaw(-0.06, 0.02, 0.22);
        const q = o.jaw ?? 1.15;
        k.pair((s) => k.bone(j, [s * 0.092, -0.065, 0.0], [s * 0.036 * q, -0.144, -0.088], 0.034 * q, 0.034 * q, skin));
        k.lump(j, skin, [0, -0.147, -0.104], [0.042 * q, 0.03 * q, 0.036 * q]);
        sockets(0.024, -0.152, 0.058, 0.034);
        if (!o.redNose) {
          k.bone(h, [0, 0.055, -0.143], [0, -0.022, -0.188], 0.015, 0.022, skin);
          lump([0, -0.03, -0.188], [0.024, 0.02, 0.026]);
          k.pair((s) => lump([s * 0.019, -0.036, -0.163], [0.013, 0.012, 0.016]));
        }
        if (!live) {
          const lip = k.mat(mix(shade(tone, 0.72), 0x8a3038, 0.35), { roughness: 0.45 }, "skin");
          k.lump(h, lip, [0, -0.081, -0.148], [0.036, 0.009, 0.015]);
          k.lump(h, lip, [0, -0.097, -0.144], [0.031, 0.0105, 0.015]);
        }
        if (o.oneEye) { k.dig(h, [0, 0.045, -0.16], [0.066, 0.05, 0.05]); k.hard(() => { k.lump(h, k.mat(0xf8f0e4, { roughness: 0.12 }, "glass"), [0, 0.045, -0.122], 0.055); k.lump(h, k.mat(0x5a7a3a, { roughness: 0.15 }, "glass"), [0, 0.045, -0.159], [0.031, 0.031, 0.021]); k.lump(h, black, [0, 0.045, -0.172], [0.015, 0.017, 0.011]); k.put(h, dome(1), skin, [0, 0.045, -0.122], [0.6, 0, 0], 0.061); k.put(h, dome(1), skin, [0, 0.045, -0.122], [PI - 0.75, 0, 0], 0.06); }); }
        else eyes(0.026, -0.126, 0.058, 0.028);
        if (!live && !o.oneEye) k.hard(() => k.pair((s) => k.bone(h, [s * 0.016, 0.062, -0.158], [s * 0.1, 0.088, -0.126], 0.016, 0.009, k.mat(spec.brows!.colour, {}, "hair"))));
      } else {
        k.lump(h, skin, [0, -0.13, -0.075], [0.06, 0.035, 0.055]);
        k.pair((s) => k.dig(h, [s * 0.06, 0.02, -0.155], [0.034, 0.02, 0.03]));
        if (o.dress === "wraps" || (o.live && !o.stone)) k.hard(() => { const a = k.mat(0xc4b184, {}, "cloth"), b = k.mat(0xe8dcb8, {}, "cloth"); [0.14, 0.1, 0.065, -0.045, -0.085, -0.12].forEach((y, i) => { const r = Math.sqrt(Math.max(0.1, 1 - ((y - 0.01) / 0.185) ** 2)); k.put(h, lathe("wrap", [[0.96, -0.5], [1, -0.4], [1.01, 0.4], [0.96, 0.5]]), i % 2 ? a : b, [0, y, y > 0 ? 0.01 : -0.01], [i % 2 ? 0.14 : -0.1, 0, i % 3 ? 0.14 : -0.16], [0.148 * r + 0.004, 0.056, 0.17 * r + 0.004]).userData.hug = false; }); });
        spec.eyes = { y: 0.02, z: -0.138, spread: 0.06, r: 0.026, glow: eye };
        spec.brows = undefined;
        spec.mouth = { y: -0.085, z: -0.172, w: 0.1, bow: 0.02 };
        if (!live) k.pair((s) => k.put(h, sph(1), k.glow(o.eye ?? 0xffc040, 1.6), [s * 0.06, 0.02, -0.14], [0, 0, s * 0.15], [0.026, 0.013, 0.014]));
      }
      break;
    }
    case "troll": {
      lump([0, 0.05, 0.02], [0.145, 0.14, 0.165]);
      lump([0, -0.06, -0.04], [0.128, 0.12, 0.12]);
      lump([0, 0.072, -0.12], [0.112, 0.032, 0.05]);
      k.pair((s) => { lump([s * 0.088, -0.02, -0.105], [0.042, 0.034, 0.04]); k.lump(h, skin, [s * 0.15, 0, 0.02], [0.016, 0.045, 0.03]); });
      const j = jaw(-0.08, 0.02, 0.2);
      k.lump(j, skin, [0, -0.145, -0.09], [0.098, 0.048, 0.085]);
      k.lump(j, skin, [0, -0.15, -0.15], [0.05, 0.03, 0.03]);
      sockets(0.024, -0.162, 0.062, 0.034);
      const n = live ? 0.85 : 1.1;
      k.bone(h, [0, 0.045, -0.145], [0, -0.04 * n, -0.145 - 0.075 * n], 0.024, 0.034, skin);
      lump([0, -0.052 * n, -0.145 - 0.072 * n], [0.038, 0.032, 0.034]);
      k.pair((s) => { lump([s * 0.033, -0.055 * n, -0.145 - 0.045 * n], [0.02, 0.018, 0.022]); k.dig(h, [s * 0.016, -0.075 * n - 0.006, -0.145 - 0.062 * n], 0.011); });
      for (let i = 0; i < 4; i++) lump([[0.09, -0.07, 0.04, -0.1][i], [0.03, -0.06, 0.15, 0.1][i] - 0.02, [-0.12, -0.13, -0.09, -0.06][i]], 0.012);
      if (!live) k.hard(() => k.lump(h, k.mat(0x2a1210, {}, "skin"), [0, -0.113, -0.15], [0.07, 0.007, 0.02]));
      spec.mouth = { y: -0.112, z: -0.182, w: 0.14, bow: 0.03, size: 1.15 };
      spec.brows = { colour: shade(tone, 0.45), y: 0.083, z: -0.172, w: 0.09 };
      spec.eyes = { ...spec.eyes, z: -0.132, spread: 0.062 };
      eyes(0.024, -0.132, 0.062, 0.027);
      break;
    }
    case "snout": case "muzzle": case "dragon": {
      const dog = face === "muzzle", drake = face === "dragon", L = drake ? 0.35 : 0.3, up = dog ? light : skin;
      lump([0, 0.03, 0.02], drake ? [0.128, 0.115, 0.155] : [0.138, 0.135, 0.15]);
      lump([0, -0.02, -0.06], [0.11, 0.085, 0.1]);
      k.bone(h, [0, -0.005, -0.08], [0, -0.035, -L + 0.035], 0.078, drake ? 0.05 : 0.04, up);
      k.lump(h, up, [0, -0.04, -L + 0.03], drake ? [0.056, 0.036, 0.045] : [0.042, 0.034, 0.04]);
      k.pair((s) => {
        // A ridge over each eye.
        k.bone(h, [s * 0.04, 0.062, -0.15], [s * 0.105, 0.08, -0.04], 0.02, 0.026, skin);
        k.dig(h, [s * 0.084, 0.035, -0.125], [0.03, 0.026, 0.034]);
        if (drake) { k.lump(h, skin, [s * 0.034, 0.0, -L + 0.025], [0.02, 0.018, 0.026]); k.dig(h, [s * 0.04, 0.003, -L - 0.002], [0.008, 0.008, 0.014]); }
        if (dog) for (let i = 0; i < 3; i++) k.bone(h, [s * 0.1, -0.02 - i * 0.03, -0.02], [s * 0.15, -0.06 - i * 0.04, 0.05], 0.035, 0.008, skin);
      });
      if (!drake) { k.hard(() => k.lump(h, black, [0, -0.014, -L + 0.004], [0.026, 0.02, 0.018])); }
      const j = jaw(-0.07, -0.05, 0.5);
      k.bone(j, [0, -0.07, -0.05], [0, -0.098, -L + 0.06], 0.056, 0.03, light);
      k.hard(() => k.lump(j, tongue, [0, -0.075, -L * 0.62], [0.026, 0.009, 0.075], [-0.12, 0, 0]));
      k.pair((s) => { for (let i = 0; i < 5; i++) { const z = -L + 0.035 + i * 0.034; tooth(h, [s * (0.03 + i * 0.006), -0.075 + i * 0.002, z], i ? 0.026 : 0.042); tooth(j, [s * (0.026 + i * 0.005), -0.078 + i * 0.004, z + 0.03], 0.024, true, 0.007); } });
      if (drake) for (let i = 0; i < 5; i++) k.put(h, cone(0.024, 0.11 - i * 0.01, 8), k.mat(shade(k.colour, 0.5), { roughness: 0.4 }, "bone"), [0, 0.15 - i * 0.045, 0.02 + i * 0.045], [0.6 + i * 0.3, 0, 0], [0.6, 1, 1.2]);
      spec.eyes = { ...spec.eyes, y: 0.036, z: -0.1, spread: 0.08, r: 0.029, colour: o.eye ?? (drake ? 0xe0a020 : 0x8a5a20) };
      spec.brows = { colour: shade(tone, 0.6), y: 0.078, z: -0.135, w: 0.06 };
      spec.mouth = undefined;
      if (o.wild) {
        // The tongue lolls out at one side, and the eyes burn, one of them wide open.
        k.hard(() => { const pink = k.mat(0xd8486c, { roughness: 0.35 }, "skin"); k.bone(j, [0.012, -0.074, -L + 0.06], [0.02, -0.08, -L + 0.012], 0.018, 0.018, pink); k.lump(j, pink, [0.022, -0.1, -L + 0.002], [0.019, 0.034, 0.009], [0.25, 0, 0.1]); });
        spec.eyes = { ...spec.eyes, glow: eye, r: 0.026 };
        k.hard(() => k.put(h, sph(1), k.glow(eye, 0.9), [0.084, 0.044, -0.108], [0, 0, 0], [0.034, 0.042, 0.026]));
      }
      eyes(0.036, -0.1, 0.08, 0.026, o.eye ?? 0xe0a020);
      break;
    }
    case "cat": {
      lump([0, 0.02, 0.01], [0.145, 0.14, 0.145]);
      k.pair((s) => { k.lump(h, light, [s * 0.026, -0.062, -0.14], [0.036, 0.03, 0.036]); lump([s * 0.08, -0.045, -0.07], [0.06, 0.05, 0.06]); sockets(0.028, -0.148, 0.06, 0.032); for (let i = 0; i < 3; i++) k.hard(() => k.bone(h, [s * 0.05, -0.055 - i * 0.01, -0.165], [s * 0.19, -0.04 - i * 0.025, -0.14], 0.002, 0.001, ivory)); });
      k.bone(h, [0, 0.03, -0.125], [0, -0.03, -0.162], 0.026, 0.02, skin);
      k.hard(() => k.lump(h, k.mat(0xc06060, {}, "skin"), [0, -0.036, -0.176], [0.016, 0.011, 0.01]));
      k.lump(h, light, [0, -0.095, -0.125], [0.032, 0.022, 0.028]);
      eyes(0.028, -0.122, 0.06, 0.029, o.eye ?? 0x80d050);
      break;
    }
    case "bull": {
      // A long face with a broad, soft nose.
      lump([0, 0.035, 0.01], [0.145, 0.14, 0.15]);
      k.bone(h, [0, 0.02, -0.06], [0, -0.075, -0.25], 0.12, 0.076, skin);
      k.lump(h, light, [0, -0.082, -0.265], [0.094, 0.066, 0.062], [0.3, 0, 0]);
      const j = jaw(-0.08, -0.08, 0.45);
      k.bone(j, [0, -0.085, -0.05], [0, -0.15, -0.235], 0.08, 0.05, skin);
      k.lump(j, light, [0, -0.155, -0.25], [0.056, 0.03, 0.045]);
      k.pair((s) => {
        k.lump(h, light, [s * 0.052, -0.07, -0.3], [0.034, 0.032, 0.028]);
        k.dig(h, [s * 0.056, -0.072, -0.33], [0.015, 0.018, 0.022]);
        k.bone(h, [s * 0.13, 0.03, 0.03], [s * 0.26, 0.0, 0.05], 0.03, 0.012, skin);
        k.lump(h, skin, [s * 0.2, 0.012, 0.04], [0.06, 0.032, 0.018], [0, 0, -s * 0.25]);
        k.bone(h, [s * 0.05, 0.078, -0.135], [s * 0.115, 0.07, -0.05], 0.022, 0.026, skin);
        k.dig(h, [s * 0.096, 0.03, -0.135], [0.03, 0.024, 0.034]);
      });
      // Curls between the horns.
      for (let i = 0; i < 9; i++) k.lump(h, k.mat(shade(tone, 0.55), {}, "fur"), [Math.sin(i * 2.4) * 0.07, 0.15 - (i % 3) * 0.02, -0.06 - Math.cos(i * 2.4) * 0.04], 0.035);
      k.hard(() => k.put(h, torus(0.036, 0.008), k.metal(0xe0b040), [0, -0.12, -0.34]));
      spec.eyes = { ...spec.eyes, y: 0.032, z: -0.108, spread: 0.093, r: 0.03 };
      spec.brows = { colour: shade(tone, 0.45), y: 0.085, z: -0.142, w: 0.06 };
      spec.mouth = undefined;
      eyes(0.032, -0.108, 0.093, 0.027);
      break;
    }
    case "beak": {
      const m = k.mat(0xd8a030, { roughness: 0.4 }, "bone"), m2 = k.mat(0xb88020, { roughness: 0.4 }, "bone");
      lump([0, 0.02, 0.01], [0.135, 0.145, 0.15]);
      lump([0, -0.03, -0.06], [0.09, 0.08, 0.09]);
      k.bone(h, [0, 0.005, -0.1], [0, 0.0, -0.22], 0.056, 0.036, m);
      k.bone(h, [0, 0.0, -0.22], [0, -0.035, -0.32], 0.036, 0.02, m);
      k.bone(h, [0, -0.035, -0.32], [0, -0.09, -0.36], 0.02, 0.005, m);
      k.pair((s) => { k.dig(h, [s * 0.03, 0.022, -0.19], [0.01, 0.008, 0.018]); k.bone(h, [s * 0.03, 0.085, -0.14], [s * 0.1, 0.085, -0.03], 0.018, 0.024, skin); k.dig(h, [s * 0.082, 0.04, -0.12], [0.03, 0.025, 0.032]); });
      const j = jaw(-0.045, -0.09, 0.5);
      k.bone(j, [0, -0.045, -0.09], [0, -0.055, -0.28], 0.04, 0.01, m2);
      // Feathers stand up behind.
      for (let i = 0; i < 6; i++) k.bone(h, [(i % 2 ? 1 : -1) * 0.03, 0.14 - i * 0.035, 0.05 + i * 0.02], [(i % 2 ? 1 : -1) * 0.05, 0.22 - i * 0.04, 0.17 + i * 0.015], 0.03, 0.006, skin);
      spec.eyes = { ...spec.eyes, y: 0.04, z: -0.096, spread: 0.079, r: 0.029, colour: 0xe0a020 };
      spec.brows = undefined;
      spec.mouth = undefined;
      eyes(0.04, -0.096, 0.079, 0.026, 0xe0a020);
      break;
    }
    case "frog": {
      lump([0, 0, 0.01], [0.185, 0.115, 0.165]);
      k.lump(h, light, [0, -0.07, -0.02], [0.165, 0.07, 0.15]);
      const low = !!o.hat, y = low ? 0.05 : 0.105, z = low ? -0.115 : -0.08;
      k.pair((s) => { lump([s * 0.11, y, z + 0.018], low ? 0.05 : 0.064); k.lump(h, skin, [s * 0.025, 0.02, -0.165], [0.012, 0.01, 0.012]); k.hard(() => k.lump(h, k.mat(shade(tone, 0.75)), [s * 0.172, 0, 0.02], [0.012, 0.034, 0.034])); });
      if (!live) k.hard(() => k.put(h, torus(1, 0.04), black, [0, -0.04, 0.012], [PI / 2, 0, 0], [0.186, 0.165, 0.1]));
      for (let i = 0; i < 7; i++) lump([Math.sin(i * 2.4) * 0.1, 0.09, 0.05 + Math.cos(i * 2.4) * 0.07], 0.014);
      spec.mouth = { y: -0.038, z: -0.178, w: 0.27, bow: 0.06, size: 1.5 };
      spec.eyes = { y, z, spread: 0.11, r: low ? 0.046 : 0.052, colour: 0xe0b020 };
      spec.brows = { colour: shade(tone, 0.6), w: 0.11 };
      eyes(y, z, 0.11, 0.048, 0xe0b020);
      break;
    }
    case "fish": {
      lump([0, 0, 0], [0.13, 0.165, 0.175]);
      k.lump(h, light, [0, -0.07, -0.09], [0.08, 0.06, 0.09]);
      k.hard(() => k.lump(h, k.mat(0x401820, {}, "skin"), [0, -0.055, -0.168], [0.05, 0.012, 0.02]));
      k.put(h, sheet("dorsal", [[-0.16, 0], [-0.04, 0.1], [0.12, 0.28], [0.13, 0.12], [0.16, 0]]), k.mat(shade(tone, 0.6), { side: THREE.DoubleSide }, "leather"), [-0.01, 0.13, 0.03], [0, -PI / 2, 0], [0.9, 0.6, 1]);
      k.pair((s) => { for (let i = 0; i < 3; i++) k.bone(h, [s * 0.12, 0.03 - i * 0.01, 0.03 + i * 0.03], [s * 0.115, -0.07, 0.01 + i * 0.03], 0.009, 0.006, k.dark); });
      eyes(0.04, -0.09, 0.1, 0.045, 0xffe060);
      break;
    }
    case "ant": {
      lump([0, 0.02, 0.0], [0.15, 0.15, 0.15]);
      lump([0, -0.06, -0.07], [0.1, 0.08, 0.09]);
      k.pair((s) => {
        k.bone(h, [s * 0.045, 0.13, -0.08], [s * 0.1, 0.25, -0.1], 0.012, 0.01, black);
        k.bone(h, [s * 0.1, 0.25, -0.1], [s * 0.19, 0.31, -0.24], 0.01, 0.006, black);
        k.bone(h, [s * 0.07, -0.09, -0.11], [s * 0.07, -0.12, -0.2], 0.026, 0.02, black);
        k.bone(h, [s * 0.07, -0.12, -0.2], [s * 0.01, -0.135, -0.26], 0.02, 0.005, black);
      });
      spec.mouth = { y: -0.085, z: -0.17, w: 0.07, bow: 0.015 };
      spec.eyes = { y: 0.04, z: -0.085, spread: 0.1, r: 0.055, colour: 0xc07020 };
      spec.brows = { colour: shade(tone, 0.5), w: 0.1 };
      eyes(0.04, -0.07, 0.105, 0.056, 0);
      break;
    }
  }
  if (live) k.P.face = new Face(k, h, spec);
  if (o.ears) k.pair((s) => {
    const inner = k.mat(mix(shade(tone, 0.75), 0xb06060, 0.3));
    if (o.ears === "pointed") { k.bone(h, [s * 0.132, -0.015, 0.02], [s * 0.175, 0.04, 0.035], 0.026, 0.022, skin); k.bone(h, [s * 0.17, 0.035, 0.035], [s * 0.285, 0.185, 0.11], 0.026, 0.004, skin); }
    else if (o.ears === "long") {
      k.bone(h, [s * 0.12, 0.0, 0.015], [s * 0.25, 0.045, 0.03], 0.036, 0.05, skin);
      k.bone(h, [s * 0.25, 0.045, 0.03], [s * 0.46, 0.12, 0.08], 0.048, 0.005, skin);
      k.lump(h, skin, [s * 0.235, 0.005, 0.03], [0.075, 0.036, 0.014], [0, 0, s * 0.3]);
      k.hard(() => k.lump(h, inner, [s * 0.235, 0.03, -0.003], [0.085, 0.02, 0.01], [0, s * 0.18, s * 0.28]));
    } else if (o.ears === "round") { k.lump(h, skin, [s * 0.14, 0.12, 0.02], [0.062, 0.062, 0.02], [0, s * 0.3, 0]); k.hard(() => k.lump(h, inner, [s * 0.142, 0.12, 0.004], [0.042, 0.042, 0.01], [0, s * 0.3, 0])); }
    else {
      const c = k.mat(shade(tone, 0.7));
      k.put(h, cone(0.062, 0.19, 16), c, [s * 0.1, 0.19, 0.025], [0.05, 0, -s * 0.28], [1, 1, 0.45]);
      k.hard(() => k.put(h, cone(0.04, 0.14, 16), inner, [s * 0.1, 0.18, 0.008], [0.0, 0, -s * 0.28], [1, 1, 0.35]));
    }
  });
  const horn = (from: V3[], r0: number) => { const r = r0 * 1.3, pts = from.map((p): V3 => [from[0][0] + (p[0] - from[0][0]) * 1.35, from[0][1] + (p[1] - from[0][1]) * 1.35, from[0][2] + (p[2] - from[0][2]) * 1.35]); const g = k.joint(h, [0, 0, 0]); for (let i = 0; i < pts.length - 1; i++) { const t = (q: number) => r * (1 - q / (pts.length - 1)) ** 0.8 + 0.003; k.bone(g, pts[i], pts[i + 1], t(i), t(i + 1), hornM); } };
  if (o.horns === "crown") for (let i = 0; i < 6; i++) { const c = Math.cos(i * 1.047), z = Math.sin(i * 1.047); horn([[c * 0.1, 0.1, z * 0.1], [c * 0.16, 0.2, z * 0.16], [c * 0.2, 0.38, z * 0.2]], 0.032); }
  else if (o.horns) k.pair((s) => {
    if (o.horns === "small") horn([[s * 0.075, 0.13, -0.06], [s * 0.115, 0.2, -0.075], [s * 0.13, 0.26, -0.06], [s * 0.125, 0.31, -0.03]], 0.028);
    else if (o.horns === "bull") horn([[s * 0.1, 0.1, 0], [s * 0.2, 0.125, -0.005], [s * 0.3, 0.14, -0.02], [s * 0.355, 0.22, -0.05], [s * 0.36, 0.35, -0.09]], 0.05);
    else horn([[s * 0.08, 0.13, -0.03], [s * 0.15, 0.21, 0.04], [s * 0.21, 0.2, 0.13], [s * 0.245, 0.1, 0.18], [s * 0.25, 0.0, 0.15], [s * 0.23, -0.05, 0.06], [s * 0.21, -0.04, -0.03]], 0.05);
  });
  if (o.tusks) k.pair((s) => { const y = face === "troll" ? -0.115 : -0.095, z = face === "troll" ? -0.178 : -0.148, x = face === "troll" ? 0.06 : 0.04; k.bone(h, [s * x, y, z], [s * (x + 0.012), y + 0.04, z - 0.016], 0.011, 0.008, ivory); k.bone(h, [s * (x + 0.012), y + 0.04, z - 0.016], [s * (x + 0.01), y + 0.075, z - 0.008], 0.008, 0.002, ivory); });
  if (o.hair !== undefined && !helm && o.hat !== "hood") {
    const m = k.mat(o.hair, {}, "hair"), hat = o.hat === "wizard";
    k.lump(h, m, [0, 0.06, 0.034], hat ? [0.15, 0.135, 0.158] : [0.153, 0.152, 0.166]);
    // Locks, from the parting to the nape.
    for (let i = 0; i < 13; i++) {
      const a = -2.0 + i * 0.333, x = Math.sin(a), z = Math.cos(a), len = -0.1 - 0.1 * Math.max(0, z) - 0.02 * Math.sin(i * 2.3);
      if (!hat) k.bone(h, [x * 0.06 + 0.01, 0.195, 0.02 + z * 0.05], [x * 0.146, 0.09, 0.03 + z * 0.15], 0.03, 0.032, m);
      k.bone(h, [x * 0.146, 0.09, 0.03 + z * 0.15], [x * 0.15, len, 0.035 + z * 0.14], 0.032, 0.014, m);
    }
    if (!hat) for (let i = 0; i < 5; i++) k.bone(h, [0.02, 0.2, -0.02], [(i - 2) * 0.045, 0.135, -0.135 + Math.abs(i - 2) * 0.012], 0.026, 0.014, m);
    if (o.redNose) k.pair((s) => { for (let i = 0; i < 7; i++) k.lump(h, m, [s * (0.17 + 0.05 * Math.sin(i * 2)), 0.05 + 0.07 * Math.cos(i * 1.9), 0.02 + 0.06 * Math.sin(i * 3.1)], 0.06); });
  }
  if (o.redNose) k.hard(() => k.put(h, sph(0.045), k.mat(0xe02020, { roughness: 0.25 }, "skin"), [0, -0.015, -0.19]));
  if (o.beard !== undefined) {
    const m = k.mat(o.beard, {}, "hair");
    for (let i = 0; i < 9; i++) {
      const x = (i - 4) / 4, z = -0.145 + x * x * 0.1, l = -0.36 + Math.abs(x) * 0.16 + 0.015 * Math.sin(i * 4);
      k.bone(h, [x * 0.095, -0.125 + x * x * 0.06, z], [x * 0.085, -0.22, z - 0.012], 0.032, 0.034, m);
      k.bone(h, [x * 0.085, -0.22, z - 0.012], [x * 0.045, l, z + 0.012], 0.033, 0.007, m);
    }
    k.pair((s) => { k.bone(h, [s * 0.115, 0.0, -0.05], [s * 0.095, -0.12, -0.07], 0.022, 0.034, m); k.bone(h, [s * 0.006, -0.06, -0.17], [s * 0.06, -0.085, -0.152], 0.013, 0.007, m); });
  }
  if (o.hat === "wizard") {
    const c = shade(k.colour, 0.6), m = k.mat(c, { side: THREE.DoubleSide }, "cloth");
    k.put(h, lathe("brim", [[0.14, 0.03], [0.17, 0.0], [0.22, -0.012], [0.27, -0.004], [0.31, 0.018], [0.312, 0.026], [0.27, 0.01], [0.2, 0.004], [0.14, 0.04]]), m, [0, 0.095, 0.01], [0.08, 0, 0.03]);
    k.bone(h, [0, 0.09, 0.012], [0.005, 0.26, 0.03], 0.17, 0.105, m);
    k.bone(h, [0.005, 0.25, 0.03], [0.02, 0.4, 0.065], 0.107, 0.055, m);
    k.bone(h, [0.02, 0.4, 0.065], [0.05, 0.5, 0.14], 0.055, 0.016, m);
    k.put(h, torus(0.112, 0.014), m, [0.004, 0.245, 0.028], [PI / 2 + 0.2, 0.15, 0]);
    k.hard(() => { k.put(h, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), k.mat(0x4a3018, {}, "leather"), [0, 0.135, 0.014], [0.08, 0, 0], [0.163, 0.04, 0.163]); k.put(h, torus(0.022, 0.005), k.metal(0xe8c050), [0, 0.12, -0.152], [0.1, 0, 0]); });
  } else if (helm) {
    // Players' helmets leave the face free.
    const t = live ? 0.42 : 0.04, steel = k.metal(0x888c9a), edge = k.metal(0xb08c48), g = k.joint(h, [0, 0.02, 0.005], [t, 0, 0]);
    k.put(g, lathe("helm", [[0, 1.12], [0.12, 1.08], [0.4, 0.95], [0.7, 0.7], [0.9, 0.4], [0.98, 0.12], [1.0, 0], [1.05, -0.05], [1.05, -0.1], [0.97, -0.1]]), steel, [0, 0, 0], [0, 0, 0], [0.178, 0.19, 0.19]);
    k.hard(() => {
      k.put(g, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), edge, [0, 0.006, 0], [0, 0, 0], [0.181, 0.034, 0.193]);
      for (let i = 0; i < 12; i++) k.lump(g, steel, [Math.sin(i * 0.524) * 0.186, 0.006, Math.cos(i * 0.524) * 0.198], 0.0065);
      // A comb from front to back.
      for (let i = 0; i < 8; i++) { const a = -1.15 + i * 0.33; k.put(g, box(0.014, 0.03, 0.07), edge, [0, Math.cos(a) * 0.2 * (1 + 0.03 * Math.cos(a)), Math.sin(a) * 0.193], [a, 0, 0]); }
      if (!live) { k.put(h, box(0.026, 0.15, 0.014), edge, [0, -0.005, -0.196], [0.04, 0, 0]); k.pair((s) => k.put(h, box(0.014, 0.16, 0.12), steel, [s * 0.162, -0.08, -0.05], [0, s * 0.2, s * 0.1])); }
    });
    // Horsehair on top.
    const plume = k.mat(o.plume ?? k.colour, {}, "hair");
    for (let i = 0; i < 7; i++) { const a = -0.8 + i * 0.36; k.lump(g, plume, [0, Math.cos(a) * 0.25, Math.sin(a) * 0.23 + 0.02], [0.03, 0.06, 0.055], [a, 0, 0]); }
  } else if (o.hat === "hood") {
    hood(k, shade(k.colour, 0.55), { edge: shade(k.colour, 0.8) }, h);
  } else if (o.hat === "mitre") {
    const m = k.mat(0xf4ecd8, { side: THREE.DoubleSide }, "cloth"), g = k.metal(0xffd040);
    k.put(h, lathe("mitre", [[0.9, 0], [1, 0.02], [1.1, 0.35], [0.95, 0.65], [0.5, 0.9], [0.0, 1.02]]), m, [0, 0.09, 0.005], [0, 0, 0], [0.165, 0.36, 0.15]);
    k.hard(() => { k.put(h, torus(1, 0.08), g, [0, 0.1, 0.005], [PI / 2, 0, 0], [0.16, 0.14, 0.16]); k.put(h, box(0.028, 0.2, 0.01), g, [0, 0.25, -0.166], [0.06, 0, 0]); k.put(h, box(0.12, 0.028, 0.01), g, [0, 0.27, -0.166], [0.06, 0, 0]); });
  } else if (o.hat === "crown") crown(k, h, 0.13);
  if (o.halo) {
    const r = k.put(h, torus(0.2, 0.014), k.glow(0xfff0a0, 1.6), [0, 0.32, 0.03], [PI / 2, 0, 0]);
    r.userData.detached = true;
  }
}

export function crown(k: Kit, h: THREE.Object3D, y: number): void {
  const gold = k.metal(0xe8b838);
  k.hard(() => {
    k.put(h, lathe("crown", [[0.95, -0.5], [1.03, -0.5], [1.05, -0.36], [1, -0.3], [1.04, 0.3], [1.08, 0.4], [1.07, 0.5], [0.98, 0.5]]), gold, [0, y, 0.01], [0, 0, 0], [0.152, 0.07, 0.16]);
    for (let i = 0; i < 8; i++) {
      const a = i * 0.785, x = Math.sin(a) * 0.16, z = 0.01 - Math.cos(a) * 0.168;
      k.put(h, cone(0.022, i % 2 ? 0.06 : 0.1, 12), gold, [x, y + (i % 2 ? 0.06 : 0.08), z], [Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1], [1, 1, 1]);
      k.put(h, sph(0.011), gold, [x * 1.03, y + (i % 2 ? 0.09 : 0.132), z * 1.03]);
      k.put(h, sph(1), k.mat([0xd01830, 0x2050d0, 0x20a050, 0xd01830][i % 4], { roughness: 0.06, emissive: [0xd01830, 0x2050d0, 0x20a050, 0xd01830][i % 4], emissiveIntensity: 0.3 }, "glass"), [x * 1.02, y, z * 1.02], [0, 0, 0], i % 2 ? 0.011 : 0.016);
    }
  });
}

/** An empty suit of armour that stands, or drifts, by itself. */
export function emptyArmour(k: Kit, weapon?: Item): Parts {
  // The helm is dark inside, but for two lights.
  k.colour = mix(k.colour, 0x8a8a98, 0.4);
  const P = figure(k, { skin: 0x08080c, dress: "armour", hat: "helmet", face: "blank", eye: 0x80ffb0, bulk: 1.2, chest: 1.35, waist: 0.62, hands: 1.6, head: 1.1 }, weapon);
  k.body.position.y = 0.05;
  P.floats = true;
  return k.finish(1.95);
}
