// Demons, after their icons: each of them is wrong in its own way.
import * as THREE from "three";
import type { Item } from "../game/items";
import { type Kit, type Parts, cone, cyl, mix, octa, shade, torus } from "./bodykit";
import * as C from "./creatures";
import { FIRE, ball, blaze, bolts, flame } from "./fire";
import { long, palm } from "./attire";
import { type Figure, figure } from "./humanoids";
import { bigEye, hide, lids, limb, sack } from "./limbs";

const PI = Math.PI;
const EYE = 0xff3010;
/** A back like a hunter's, arms that reach the knees, claws for hands. */
const DEVIL: Figure = { dress: "bare", bulk: 1.1, chest: 1.4, waist: 0.68, hands: 1.8, feet: 1.6, arms: 1.35, fore: 1.3, leg: 0.76, stoop: 0.24, head: 1.15, jaw: 1.45, claws: true, eye: EYE };
const FIEND: Figure = { ...DEVIL, bulk: 1.5, hands: 2, head: 1.05, stoop: 0.3 };
const IMP: Figure = { ...DEVIL, bulk: 0.8, head: 1.6, chest: 1.1, waist: 1.02, leg: 0.45, arms: 1.15, stoop: 0.2, span: 1.5 };
const arms = (sub: string): Item => ({ uid: 0, cls: "weapon", sub, quantity: 1, plus: 0 });
const up = (k: Kit) => k.body.userData.up as THREE.Group;
const head = (k: Kit) => k.body.userData.head as THREE.Group;
/** Fire that licks up from the shoulders and down the back. */
const aflame = (k: Kit, w: number, c = FIRE, size = 1) => { for (let i = 0; i < 7; i++) flame(k, up(k), [(i - 3) * w * 0.3, 0.5 - Math.abs(i - 3) * 0.02, 0.14], (0.42 + 0.12 * (i % 2)) * size, 0.17 * size, c, [0.45, 0, -(i - 3) * 0.16], i); };
/** Arms with no bones, out of the back. */
function writhing(k: Kit, n: number, len: number, r: number, c?: number): void {
  const skin = hide(k, c === undefined ? undefined : { back: c, light: mix(c, 0xffffff, 0.4), deep: shade(c, 0.12), under: mix(c, 0xe0c8a0, 0.6) });
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1, t = Math.floor(i / 2) / Math.max(1, Math.ceil(n / 2) - 1), y = 0.52 - t * 0.35;
    k.P.sway.push(...limb(k, up(k), { pts: [[s * 0.08, y, 0.12], [s * len * 0.5, y + len * (0.45 - t * 0.5), 0.25], [s * len * 0.95, y + len * (0.5 - t * 0.9), 0.02]], r, sides: 5, steps: 6, curl: [-s * 0.4, t > 0.5 ? 1 : -0.7, -0.6], coil: r * 0.9, turns: 0.75, fat: 0.85, joints: 2 }, skin));
  }
}

export const DEMONS: [RegExp, (k: Kit, w?: Item) => Parts][] = [
  // ---- the lords
  [/^Asmodeus$/, (k, w) => {
    k.colour = 0x8a0c08;
    const P = figure(k, { skin: 0x9a94d0, dress: "robe", bulk: 1.25, chest: 1.35, waist: 0.8, hands: 1.6, head: 1.15, jaw: 1.4, horns: "bull", eye: 0xffe040, cape: 0x4a0408, claws: true }, w ?? arms("WPN_QUARTERSTAFF"));
    // A collar as tall as the head.
    k.hard(() => { for (let i = -3; i <= 3; i++) k.put(up(k), cone(0.075, 0.46, 4), k.metal(0xd2a13b), [i * 0.085, 0.76 - Math.abs(i) * 0.03, 0.16 - Math.abs(i) * 0.03], [0.25, 0, -i * 0.16], [1, 1, 0.3]); });
    return P;
  }],
  [/^Cerebov$/, (k, w) => {
    k.colour = 0xb87830;
    const P = figure(k, { skin: 0x7a1008, dress: "armour", bulk: 1.7, chest: 1.35, hands: 1.7, feet: 0.8, head: 0.95, horns: "crown", hat: "helmet", eye: 0xffb020, cape: 0x9a0806 }, w ?? arms("WPN_GREAT_SWORD")), red = k.mat(0x8a0604, {}, "cloth");
    P.stride = 0.16;
    for (const l of P.legs) l.scale.set(0.72, 1, 0.72);
    k.over(() => k.put(k.body, cyl(0.62, 1, 1, 20), red, [0, 0.42, 0.02], [0, 0, 0], [0.56, 0.78, 0.45]));
    k.folds(k.body, red, 0.8, [0.35, 0.28], 0.06, [0.56, 0.45], 13, 0.06);
    aflame(k, 0.42);
    return P;
  }],
  [/^Dispater$/, (k, w) => { k.colour = 0x82828e; const P = figure(k, { skin: 0x5a5a66, dress: "armour", metal: true, bulk: 1.5, chest: 1.4, waist: 0.72, arms: 1.25, hands: 1.8, head: 0.9, face: "blank", horns: "crown", hat: "helmet", eye: 0xff2060, spikes: 0x3c3c48 }, w ?? arms("WPN_QUARTERSTAFF")); ball(k, palm(k, 0), [0, -0.06, -0.1], 0.11, "void", [0xffa0b0, 0xff2050, 0x600418]); return P; }],
  [/^Ereshkigal$/, (k, w) => { k.colour = 0x1c1a22; const P = figure(k, { skin: 0xe4e4ec, dress: "robe", hair: 0xf0f0f4, bulk: 1, waist: 0.66, arms: 1.3, hands: 1.6, claws: true, hat: "crown", eye: 0xffffff, cape: 0x0c0a10 }, w); long(k, 0xf0f0f4, 0.7, { front: true, wide: 1.15 }); writhing(k, 8, 0.75, 0.07, 0x1c1a24); return P; }],
  [/^Geryon$/, (k, w) => { const P = figure(k, { skin: 0xbd745d, hide: 0x4c7a3c, dress: "bare", lower: "snake", bulk: 1.55, chest: 1.35, waist: 0.78, hands: 1.7, arms: 1.2, hair: 0xd8d8dc, beard: 0xd8d8dc, wings: "bat", web: 0x3c6a34, span: 1.4, eye: 0xffc030 }, w); return P; }],
  [/^Gloorx Vloq$/, (k, w) => { k.colour = 0x1e1228; const P = figure(k, { dress: "shroud", bulk: 1.25, arms: 1.5, hands: 1.9, claws: true, horns: "crown", eye: 0xff8a20 }, w); writhing(k, 8, 1, 0.1, 0x8a4a18); return P; }],
  [/^Lom Lobon$/, (k, w) => {
    k.colour = 0x243c8a;
    const P = figure(k, { skin: 0x3e6080, dress: "robe", bulk: 1.35, chest: 1.4, waist: 0.8, hands: 1.6, head: 0.8, cape: 0x14204c, eye: 0xa0e0ff }, w), h = head(k);
    // Its head is inside a ball of what it knows.
    h.clear();
    ball(k, h, [0, 0.06, -0.02], 0.36, "storm", [0xf0ffff, 0x5ab4ff, 0x1c3c98]);
    bolts(k, h, 0.36, 0.3, 0x60c0ff, 8);
    bigEye(k, h, [0, 0.06, -0.14], 0.28, 0x2c8cf0, [0, 0, 0], { round: true, white: true, glow: 0.5 });
    k.hard(() => k.put(up(k), torus(0.34, 0.05), k.metal(0xb0a050), [0, 0.6, 0], [PI / 2, 0, 0]));
    return P;
  }],
  [/^Mnoleg$/, (k) => C.monstrosity(k, { eye: 0xd838ff, skin: { back: 0x0c8a3c, light: 0x8af080, deep: 0x041c14, under: 0xb040d0 } })],
  [/^(pandemonium|hell) lord$/, (k, w) => { k.colour = mix(k.colour, 0x6a6470, 0.4); return figure(k, { ...FIEND, bulk: 1.75, face: "muzzle", horns: "bull", wings: "bat", tail: "thick", spikes: 0xd8ccb0 }, w); }],
  // ---- greater demons
  [/^balrug$/, (k, w) => { k.colour = 0xb02c14; const P = figure(k, { ...FIEND, face: "troll", horns: "bull", wings: "bat", web: 0x4a0a1c, span: 1.45, tail: "devil", tusks: true }, w); aflame(k, 0.45, FIRE, 0.9); return P; }],
  [/^blizzard demon$/, (k, w) => {
    k.colour = 0x1c3c8c;
    const P = figure(k, { ...FIEND, lower: "smoke", hide: 0x3a6ac8, face: "troll", crystal: true, horns: "crown", eye: 0xe0ffff }, w);
    k.hard(() => { for (let i = 0; i < 12; i++) k.put(up(k), octa(1), k.mat(0x9adcff, { emissive: 0x4090e0, emissiveIntensity: 0.4 }, "glass"), [Math.sin(i * 2.4) * 0.36, 0.35 + 0.025 * i, 0.12 + 0.1 * Math.abs(Math.cos(i))], [0.7, 0, -Math.sin(i * 2.4) * 0.7], [0.045, 0.22, 0.045]); });
    bolts(k, up(k), 0.5, 0.35, 0x60b0ff, 6);
    return P;
  }],
  [/^Brimstone Fiend$/, (k, w) => { k.colour = 0xb01408; const P = figure(k, { ...FIEND, face: "dragon", horns: "curled", wings: "bat", web: 0xe07010, span: 1.6, tail: "thick" }, w); aflame(k, 0.35, FIRE, 0.75); return P; }],
  [/^Executioner$/, (k) => {
    // Blades, and something in the middle that likes them.
    const B = k.body, red = k.mat(0x6a0a14, { roughness: 0.25 }, "slime"), steel = k.metal(0xc8c4cc);
    k.lump(B, red, [0, 0, 0], [0.3, 0.32, 0.3]);
    for (let i = 0; i < 9; i++) k.lump(B, red, [Math.sin(i * 2.4) * 0.22, Math.cos(i * 1.9) * 0.22, Math.cos(i * 2.4) * 0.22], 0.13);
    k.eyes(B, 0.06, -0.3, 0.1, 0.055, 0xffe040, red);
    for (let j = 0; j < 3; j++) {
      const ring = k.joint(B, [0, (j - 1) * 0.28, 0], [0, 0, (j - 1) * 0.3]);
      for (let i = 0; i < 5; i++) {
        const a = k.joint(ring, [0, 0, 0], [0, (i / 5) * PI * 2 + j * 0.5, 0]), R = 0.52 + (j === 1 ? 0.16 : 0);
        k.hard(() => {
          k.bone(a, [0, 0, -0.2], [0, 0, -R], 0.026, 0.018, k.mat(0x2c1014, {}, "bone"));
          for (let q = 0; q < 4; q++) k.put(a, cone(1, 1, 4), q ? steel : k.metal(0x8a1420), [0.07 + q * 0.085, 0, -R - 0.02 + q * q * 0.028], [0, -0.18 - q * 0.22, -PI / 2], [0.085 - q * 0.018, 0.17, 0.014]);
        });
      }
      ring.traverse((c) => { c.userData.detached = true; });
      const spin = k.joint(B, [0, 0, 0]);
      spin.add(ring);
      k.P.spin.push(spin);
    }
    B.position.y = 1.05;
    k.P.floats = true;
    return k.finish(1.9);
  }],
  [/^Hell Sentinel$/, (k, w) => { k.colour = 0x3a3444; return figure(k, { dress: "armour", skin: 0x201c28, bulk: 1.75, chest: 1.4, arms: 1.2, hands: 1.8, head: 0.85, face: "blank", horns: "crown", spikes: 0xc89438, eye: 0xffa020, hat: "helmet" }, w); }],
  [/^Ice Fiend$/, (k, w) => { k.colour = 0x58b0e0; const P = figure(k, { ...FIEND, crystal: true, face: "troll", horns: "crown", wings: "bat", web: 0xa8e4ff, span: 1.3, tail: "thick", spikes: 0xd8f6ff, eye: 0xffffff }, w); return P; }],
  [/^tormentor$/, (k, w) => { k.colour = 0x7c34a4; const P = figure(k, { ...DEVIL, face: "troll", horns: "curled", eye: 0x60ffe0, spikes: 0xd8d0e8 }, w); writhing(k, 6, 0.85, 0.085, 0x9a48c8); return P; }],
  // ---- common demons
  [/^cacodemon$/, (k, w) => { k.colour = 0xc89410; return figure(k, { ...FIEND, bulk: 1.45, hands: 2.6, fore: 1.6, waist: 0.85, face: "troll", horns: "small", gloves: 0x6a2c10, oneEye: true, eye: 0xff4010 }, w); }],
  [/^green death$/, (k, w) => {
    k.colour = 0x55803c;
    const P = figure(k, { ...FIEND, bulk: 1.85, waist: 1.5, chest: 1, leg: 0.42, arms: 1, head: 1, stoop: 0.05, face: "troll", horns: "bull", tusks: true, eye: 0xd0ff30 }, w), glow = k.mat(0x9ae030, { emissive: 0x7ac020, emissiveIntensity: 0.55 }, "slime");
    for (let i = 0; i < 9; i++) k.hard(() => k.lump(up(k), glow, [Math.sin(i * 2.4) * 0.07 * (i % 5), 0.17 + Math.cos(i * 2.4) * 0.05 * (i % 5), -0.5 + 0.012 * (i % 5) ** 2], 0.035 + 0.014 * (i % 3)));
    return P;
  }],
  [/^neqoxec$/, (k) => C.aberration(k, { tentacles: 7, eyes: 5, limbs: true, seed: 11 })],
  [/^orange demon$/, (k, w) => {
    k.colour = 0xc8600c;
    const P = figure(k, { ...DEVIL, face: "dragon", horns: "small", eye: 0xffff60, stoop: 0.4 }, w), skin = hide(k, { back: 0xb8500c, light: 0xffc050, deep: 0x3a0c18, under: 0x8f2655 });
    // The tail comes over its head, and that is the end to watch.
    const tail = limb(k, k.body, { pts: [[0, 0.75, 0.1], [0, 0.55, 0.65], [0.1, 1.15, 0.95], [0.06, 1.85, 0.6]], r: 0.15, steps: 9, curl: [0, -0.25, -1], coil: 0.16, turns: 0.32, fat: 0.45, joints: 3 }, skin);
    k.P.sway.push(...tail);
    return P;
  }],
  [/^sin beast$/, (k, w) => { k.colour = 0x38388c; const P = figure(k, { ...FIEND, fourArms: true, face: "muzzle", ears: "dog", horns: "small", eye: 0xffa030 }, w); k.pair((s) => k.lump(up(k), k.mat(0xc06a2c, {}, "fur"), [s * 0.13, 0.46, -0.26], [0.14, 0.1, 0.06])); return P; }],
  [/^sixfirhy$/, (k) => { k.colour = 0x1c5cb0; const P = C.canine(k, { mane: true, eyes: 0xffff60 }); const g = k.joint(k.body, [0, 0.75, 0.35]); g.scale.setScalar(0.8); bolts(k, g, 0.2, 0.35, 0xffe840, 6); return P; }],
  [/^sun demon$/, (k) => C.energyOrb(k, { kind: "eye" })],
  [/^reaper$/, (k, w) => { k.colour = 0x1c2c58; return figure(k, { dress: "robe", skin: 0xe8e0c8, face: "skull", hat: "hood", bulk: 1.1, arms: 1.3, hands: 1.6, waist: 0.7, stoop: 0.18, cape: 0x10183a, eye: 0x60a0ff }, w ?? arms("WPN_SCYTHE")); }],
  [/^smoke demon$/, (k, w) => { k.colour = 0x6a6a70; return figure(k, { ...DEVIL, lower: "smoke", hide: 0xa8a8ae, face: "muzzle", horns: "small", eye: 0xffffff, bulk: 1.3 }, w); }],
  [/^soul eater$/, (k) => { k.colour = 0x3c8a94; return C.wisp(k, { maw: true }); }],
  [/^shadow demon$/, (k, w) => { k.colour = 0x3c2a58; return figure(k, { ...DEVIL, lower: "smoke", face: "troll", arms: 1.6, hands: 2, bulk: 1.15, eye: 0x60ffff }, w); }],
  // ---- lesser ones
  [/^hellwing$/, (k, w) => figure(k, { dress: "bones", face: "skull", horns: "bull", wings: "bat", web: 0x8a1410, span: 1.5, head: 1.3, hands: 1.7, arms: 1.25, stoop: 0.25, tail: "devil", eye: EYE }, w)],
  [/^hellion$/, (k, w) => { k.colour = 0x9c0c34; const P = figure(k, { ...DEVIL, face: "troll", horns: "bull", tail: "devil" }, w); aflame(k, 0.34, [0xffd0ff, 0xe838d8, 0x6a0a70], 0.8); return P; }],
  [/^red devil$/, (k, w) => { k.colour = 0xb01414; return figure(k, { ...DEVIL, face: "troll", horns: "bull", wings: "bat", tail: "devil", tusks: true }, w); }],
  [/^rust devil$/, (k, w) => { k.colour = 0x8a5030; return figure(k, { ...DEVIL, metal: true, face: "troll", horns: "bull", tail: "devil", spikes: 0x5a3018, eye: 0xffb040 }, w); }],
  [/^ice devil$/, (k, w) => { k.colour = 0x3c90c8; return figure(k, { ...DEVIL, crystal: true, face: "troll", horns: "bull", tail: "devil", spikes: 0xd8f6ff, eye: 0xffffff }, w); }],
  [/^drude$/, (k, w) => { k.colour = 0x8a6668; return figure(k, { ...DEVIL, stoop: 0.8, arms: 1.75, head: 1.3, leg: 0.6, face: "muzzle", ears: "long", tail: "thin", eye: 0xff6040 }, w); }],
  [/^Ignacio$/, (k, w) => { k.colour = 0x9a3028; return figure(k, { ...FIEND, stoop: 0.42, face: "troll", horns: "small", tusks: true, beard: 0x2c2220 }, w ?? arms("WPN_EXECUTIONERS_AXE")); }],
  [/^Grinder$/, (k, w) => { k.colour = 0x3048a8; return figure(k, { ...IMP, head: 1.7, face: "troll", horns: "small", ears: "long", tusks: true, spikes: 0xc8c8d8, eye: 0xffe040 }, w); }],
  [/^lemure$/, (k) => {
    // It was someone once, and is still running down.
    k.hide = "skin";
    const m = k.mat(0x94784a, { roughness: 0.35 }), d = k.mat(0x5c4a26, { roughness: 0.35 }), B = k.body, dark = k.mat(0x120c08);
    k.bone(B, [0, 0.05, 0.02], [0, 0.85, 0.04], 0.5, 0.24, m);
    k.lump(B, m, [0, 1.12, -0.04], [0.2, 0.26, 0.2]);
    k.lump(B, m, [0, 0.8, 0.02], [0.34, 0.2, 0.26]);
    for (let i = 0; i < 15; i++) { const a = i * 2.4, y = 0.9 - (i % 4) * 0.13, r = 0.24 + (0.9 - y) * 0.36; k.bone(B, [Math.sin(a) * r * 0.85, y, Math.cos(a) * r * 0.8], [Math.sin(a) * (r + 0.2), Math.max(0.03, y - 0.55), Math.cos(a) * (r + 0.17)], 0.085, 0.05, i % 3 ? m : d); }
    for (let i = 0; i < 9; i++) k.lump(B, d, [Math.sin(i * 0.7) * 0.6, 0.03, Math.cos(i * 0.7) * 0.55], [0.14, 0.05, 0.13]);
    k.pair((s) => {
      const a = k.joint(B, [s * 0.28, 0.82, -0.04]);
      k.bone(a, [0, 0, 0], [s * 0.2, -0.28, -0.14], 0.1, 0.085, m);
      k.bone(a, [s * 0.2, -0.28, -0.14], [s * 0.16, -0.5, -0.3], 0.09, 0.06, m);
      for (let i = -1; i <= 1; i++) k.bone(a, [s * 0.16 + i * 0.035, -0.48, -0.3], [s * 0.16 + i * 0.05, -0.68, -0.34], 0.035, 0.014, m);
      k.P.arms.push(a);
      k.dig(B, [s * 0.075, 1.16, -0.23], [0.05, 0.075, 0.07], [0, 0, s * -0.35]);
      k.hard(() => k.lump(B, dark, [s * 0.075, 1.15, -0.16], [0.05, 0.07, 0.04]));
    });
    k.dig(B, [0, 0.98, -0.22], [0.06, 0.11, 0.09]);
    k.hard(() => k.lump(B, dark, [0, 0.98, -0.14], [0.06, 0.1, 0.04]));
    return k.finish(1.4);
  }],
  [/^chaos spawn$/, (k) => {
    const B = k.body, skin = hide(k, { back: 0xa8281c, light: 0xff9a70, deep: 0x2c0410, under: 0xf0c8a8 });
    sack(k, B, [0, 0.85, 0.1], [0.42, 0.4, 0.42], skin);
    bigEye(k, B, [0, 0.86, -0.14], 0.33, 0xd03020, [0, 0, 0], { white: true });
    lids(k, B, [0, 0.86, -0.14], 0.335, skin);
    for (const [s, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.P.legs.push(limb(k, B, { pts: [[s * 0.2, 0.7, z * 0.15], [s * 0.6, 0.85, z * 0.35], [s * 0.72, 0.12, z * 0.55]], r: 0.13, steps: 7, curl: [s, 0.3, z * 0.4], coil: 0.08, turns: 0.4, back: true }, skin)[0]);
    for (let i = 0; i < 5; i++) { const s = i - 2; k.P.sway.push(...limb(k, B, { pts: [[s * 0.1, 1.1, 0.15], [s * 0.22, 1.4, 0.25], [s * 0.33, 1.6 - Math.abs(s) * 0.12, 0.05]], r: 0.075, sides: 5, steps: 5, curl: [s || 1, -0.4, -0.5], coil: 0.06, turns: 0.6 }, skin)); }
    return k.finish(1.55);
  }],
  // ---- demonspawn
  [/^demonspawn blood saint$/, (k, w) => { k.colour = 0x8c140c; const P = figure(k, { skin: 0xa8442c, dress: "robe", horns: "curled", hair: 0xe08020, tail: "devil", eye: EYE, hands: 1.5 }, w); blaze(k, k.joint(up(k), [0.3, 0.25, -0.5]), [0, 0, 0], 0.32, 0.12, [0xffc0c0, 0xe01c30, 0x5a0414], 4); return P; }],
  [/^demonspawn corrupter$/, (k, w) => { k.colour = 0x5c2c88; return figure(k, { skin: 0xc8c0d8, dress: "robe", hair: 0xf0ecf8, horns: "curled", tail: "devil", eye: 0x60ffe0, hands: 1.6, claws: true, cape: 0x1c1428 }, w); }],
  [/^demonspawn soul scholar$/, (k, w) => { k.colour = 0x2c2c34; return figure(k, { skin: 0x6cc0b4, dress: "robe", horns: "curled", hat: "hood", tail: "devil", eye: 0xffffff }, w); }],
  [/^demonspawn warmonger$/, (k, w) => { k.colour = 0xb88c30; return figure(k, { skin: 0x5a3020, dress: "armour", bulk: 1.25, horns: "bull", hat: "helmet", cape: 0x24449c, tail: "devil", eye: EYE }, w); }],
  [/^demonspawn/, (k, w) => { k.colour = 0x54524e; return figure(k, { skin: 0x7c4030, dress: "tunic", bulk: 1.1, horns: "curled", tail: "devil", eye: EYE, hands: 1.6, claws: true }, w); }],
  // ---- imps
  [/ imp$|^ufetubus$/, (k, w) => figure(k, { ...IMP, face: "troll", horns: "small", ears: "long", wings: "bat", tail: "devil", tusks: true, eye: 0xffe040 }, w)],
];
