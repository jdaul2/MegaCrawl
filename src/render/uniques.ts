// Everybody with a name, after their icons: nobody else looks like them. Demons and their lords are in demons.ts.
import * as THREE from "three";
import type { Monster } from "../game/monster";
import { speaks } from "../game/talk";
import { type Kit, type Parts, type V3, box, cone, cyl, lathe, mix, octa, rock, shade, sheet, sph, torus, tube } from "./bodykit";
import * as A from "./attire";
import * as C from "./creatures";
import { FIRE, type Heat, blaze, bolts, corona, flame, heat } from "./fire";
import { type Figure, crown, figure } from "./humanoids";
import { bigEye, hide, limb } from "./limbs";

const PI = Math.PI;
const { up, head } = A;

// ---- builds
const MAN: Figure = {};
const WOMAN: Figure = { bulk: 0.82, chest: 0.96, waist: 0.76, hands: 1.14, feet: 1.12, fore: 1, jaw: 0.85 };
const ELF: Figure = { ears: "pointed", bulk: 0.82, leg: 0.94, waist: 0.76, hands: 1.15, feet: 1.12, fore: 1, arms: 1.1, jaw: 0.9 };
const SPRIGGAN: Figure = { ears: "pointed", bulk: 0.76, head: 1.5, leg: 0.52, hands: 1.5, feet: 1.6 };
const DWARF: Figure = { leg: 0.46, bulk: 1.3, head: 1.25, hands: 1.7, feet: 1.6, fore: 1.35 };
const GOBLIN: Figure = { ears: "long", head: 1.55, bulk: 0.88, leg: 0.5, arms: 1.2, hands: 1.8, feet: 1.75, stoop: 0.28, jaw: 1.45, tusks: true, eye: 0xffe040 };
const KOBOLD: Figure = { face: "snout", ears: "dog", head: 1.5, bulk: 0.82, leg: 0.5, arms: 1.15, hands: 1.7, feet: 1.7, stoop: 0.3, tail: "thin", eye: 0xff4020 };
const GNOLL: Figure = { face: "muzzle", ears: "dog", stoop: 0.32, arms: 1.25, hands: 1.6, feet: 1.5, head: 1.3, chest: 1.25, waist: 0.75, tail: "thin", claws: true };
const ORC: Figure = { tusks: true, bulk: 1.25, chest: 1.22, hands: 1.55, feet: 1.45, leg: 0.64, arms: 1.16, stoop: 0.16, head: 1.1, jaw: 1.6, ears: "pointed", eye: 0xff5030 };
const OGRE: Figure = { rag: false, dress: "bare", bulk: 1.75, arms: 1.22, head: 0.85, hands: 1.6, feet: 1.45, leg: 0.6, chest: 1.08, waist: 1.12, fore: 1.3, stoop: 0.12, face: "troll" };
const TROLL: Figure = { rag: false, dress: "bare", bulk: 1.5, arms: 1.45, head: 1, hands: 1.9, feet: 1.5, leg: 0.62, chest: 1.2, waist: 0.95, stoop: 0.32, face: "troll", claws: true, tusks: true };
const GIANT: Figure = { rag: false, dress: "bare", bulk: 1.5, chest: 1.3, waist: 0.82, arms: 1.2, hands: 1.65, feet: 1.5, fore: 1.3, leg: 0.8 };

/** A figure in clothes of colour `c`; `after` puts on the rest. */
const one = (c: number, o: Figure, after?: (k: Kit, d: A.Size, m: Monster) => void) => (k: Kit, m: Monster): Parts => {
  k.colour = c;
  const P = figure(k, { live: speaks(m), ...o }, m.inv.weapon);
  after?.(k, A.sizeOf(o), m);
  return P;
};

/** Something dragonish on two legs, with as many heads as it likes. */
function wyrm(k: Kit, back: number, belly: number, o: { heads?: number; wings?: number; eye?: number; live?: boolean; tall?: boolean } = {}): Parts {
  k.colour = back;
  const n = o.heads ?? 1, f: Figure = { rag: false, dress: "bare", face: "dragon", bulk: 1.7, chest: 1.12, waist: 1.02, arms: 1.15, hands: 1.8, feet: 1.8, leg: 0.62, head: n > 1 ? 1.4 : 1.45, stoop: 0.2, tail: "thick", claws: true, horns: "small", eye: o.eye ?? 0xffd040, live: o.live && n === 1, wings: o.wings !== undefined ? "bat" : undefined, web: o.wings, span: 1.45 };
  const P = figure(k, f), d = A.sizeOf(f), under = k.mat(belly, {}, "scale"), spike = k.mat(shade(back, 0.45), { roughness: 0.4 }, "bone"), skin = k.mat(back, {}, "scale");
  // Plates down the belly, and spikes down the back.
  for (let i = 0; i < 10; i++) { const y = 0.6 - i * 0.075; k.lump(up(k), under, [0, y, -d.td * (0.5 + 0.34 * Math.sin(Math.min(1, i / 8) * PI))], [d.cw * (0.26 + 0.05 * Math.sin(i / 3)), 0.055, d.td * 0.36]); }
  k.hard(() => { for (let i = 0; i < 8; i++) k.put(up(k), cone(0.05, 0.22 - i * 0.012, 6), spike, [0, 0.64 - i * 0.085, d.td * 0.66], [PI / 2 - 0.5, 0, 0], [0.45, 1, 1]); });
  if (n > 1) {
    const h = head(k), at = h.position.clone();
    h.removeFromParent();
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) / Math.max(1, (n - 1) / 2), top: V3 = [a * 0.52, at.y + (a ? 0.14 : 0.42), -0.3 + Math.abs(a) * 0.02], N: V3[] = [[a * 0.2, 0.52, 0], [a * 0.34, at.y - 0.1 + (a ? 0 : 0.06), 0.03], [a * 0.5, at.y + (a ? 0.08 : 0.3), -0.1], top];
      for (let j = 0; j < 3; j++) { k.bone(up(k), N[j], N[j + 1], 0.17 - j * 0.025, 0.15 - j * 0.025, skin); const mid = N[j].map((v, x) => (v + N[j + 1][x]) / 2) as V3; k.lump(up(k), under, [mid[0], mid[1], mid[2] - 0.075], [0.08, 0.11, 0.07]); k.hard(() => k.put(up(k), cone(0.035, 0.14, 6), spike, [mid[0], mid[1] + 0.05, mid[2] + 0.15], [1, 0, 0], [0.45, 1, 1])); }
      const c = i ? h.clone(true) : h;
      c.position.set(...top);
      c.rotation.set(h.rotation.x + (a ? 0.08 : -0.06), -a * 0.55, -a * 0.12);
      up(k).add(c);
      k.P.sway.push(c);
    }
    return k.finish(2.35);
  }
  return P;
}
/** Something with no shape of its own, from one colour above to another below. */
function heap(k: Kit, top: number, low: number, o: { w: number; h: number; drips: number; holes?: boolean; clear?: number; column?: boolean }): Parts {
  k.hide = "slime";
  const b = k.joint(k.body, [0, 0, 0]), m = (t: number) => k.mat(mix(low, top, t), { transparent: true, opacity: o.clear ?? 0.92, roughness: 0.08, envMapIntensity: 1.3 });
  const wide = (t: number) => (o.column ? o.w * (t < 0.12 ? 1.35 : t < 0.25 ? 1.1 : 0.92 + 0.14 * Math.sin(t * 3)) : o.w * (1 - 0.5 * t ** 2.2) * (t < 0.12 ? 1.15 : 1));
  for (let i = 0; i < 8; i++) { const t = i / 7; k.lump(b, m(t), [0.02 * Math.sin(i * 2), 0.06 + t * (o.h - 0.3), 0.015 * Math.cos(i * 3)], [wide(t), o.h * 0.16, wide(t) * 0.94]); }
  // It runs down its own sides, and spreads where it stands.
  for (let i = 0; i < o.drips; i++) {
    const a = (i / o.drips) * 2 * PI + 0.3 * Math.sin(i * 5), s = Math.sin(a), c = Math.cos(a), y = o.h * (o.column ? 0.2 + 0.1 * (i % 2) : 0.45 + 0.4 * ((i * 0.618) % 1)), far = o.column ? 1.5 : 1.05;
    k.bone(b, [s * wide(y / o.h) * 0.86, y, c * wide(y / o.h) * 0.82], [s * o.w * far * 0.97, 0.1, c * o.w * far * 0.93], o.column ? 0.13 : 0.05, 0.085, m(y / o.h * 0.75));
    k.lump(b, m(0.05), [s * o.w * far * 1.06, 0.05, c * o.w * far * 1.02], [0.13, 0.055, 0.13]);
  }
  if (o.holes) { k.pair((s) => k.dig(b, [s * o.w * 0.24, o.h * 0.66, -wide(0.66) * 0.96], [0.055, 0.13, 0.12])); k.dig(b, [0, o.h * 0.4, -wide(0.4) * 0.98], [0.1, 0.16, 0.12]); }
  for (let i = 0; i < 14; i++) k.hard(() => k.lump(b, k.mat(mix(top, 0xffffff, 0.6), { roughness: 0.05 }, "glass"), [Math.sin(i * 2.4) * o.w * 0.5, o.h * (0.15 + 0.6 * ((i * 0.618) % 1)), Math.cos(i * 2.4) * o.w * 0.45], 0.014 + 0.016 * ((i * 0.37) % 1)));
  k.P.tail.push(b);
  return k.finish(o.h);
}
/** Sparks and flakes that hang in the air around somebody. */
function motes(k: Kit, c: number, n: number, r = 0.55, size = 0.05): void {
  const m = k.glow(c, 1.1);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4, j = k.joint(k.body, [Math.sin(a) * r * (0.85 + 0.3 * ((i * 0.37) % 1)), 0.35 + 1.5 * ((i * 0.618) % 1), Math.cos(a) * r], [0, a, 0]), q = size * (0.6 + 0.8 * ((i * 0.71) % 1));
    for (let x = 0; x < 3; x++) k.put(j, octa(1), m, [0, 0, 0], [0, 0, (x * PI) / 3], [q * 0.22, q * 1.5, q * 0.22]).userData.detached = true;
  }
}
/** Cloth or magic that winds around them without touching. */
function whirl(k: Kit, key: string, m: THREE.Material, r: number, y0: number, y1: number, turns: number, thick: number): void {
  const pts = Array.from({ length: 22 }, (_, i): V3 => { const t = i / 21, a = t * turns * 2 * PI + 0.6; return [Math.sin(a) * r * (1 - 0.2 * t), y0 + (y1 - y0) * t + 0.04 * Math.sin(a * 2), Math.cos(a) * r * (1 - 0.2 * t)]; });
  k.hard(() => k.put(k.body, tube(key, pts, 0.03, 44, 6), m, [0, 0, 0], [0, 0, 0], [1, 1, 1]).userData.detached = true);
  for (let i = 0; i < 2; i++) k.bone(k.body, pts[i ? 21 : 0], pts[i ? 20 : 1], thick * 0.3, thick, m).userData.detached = true;
}
const vines = (k: Kit, p: THREE.Object3D, c: number, n: number, len: number, r: number, at: (i: number, s: number) => V3) => {
  const skin = hide(k, { back: c, light: mix(c, 0xe0f090, 0.4), deep: shade(c, 0.15), under: mix(c, 0xd0d890, 0.5) });
  for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, q = at(i, s), l = len * (0.8 + 0.3 * ((i * 0.618) % 1)); k.P.sway.push(...limb(k, p, { pts: [q, [q[0] + s * l * 0.35, q[1] + l * 0.4, q[2] + 0.12], [q[0] + s * l * 0.6, q[1] + l * 0.8, q[2] + 0.02]], r, sides: 5, steps: 6, curl: [-s * 0.5, 0.4, -0.5], coil: r * 1.6, turns: 0.9, fat: 0.7, joints: 2 }, skin)); }
};

export const UNIQUES: [RegExp, (k: Kit, m: Monster) => Parts][] = [
  // ---------------------------------------------------------------- people
  [/^Sigmund$/, one(0x8a1a12, { ...MAN, skin: 0xd8a47c, hair: 0xe4e0d8, trousers: 0x8a1610, boots: 0xc08a28, trim: 0xd8a838, sleeves: 0x9a1c14, eye: 0xc02818 }, (k, d) => {
    A.beard(k, 0xe8e4dc, 0.34);
    A.checks(k, d, 0xc08a2c, 8, 18, 0.1, 0.54);
    k.pair((s) => { const g = k.metal(0xd0962c); k.put(up(k), sph(1), g, [s * d.cw * 0.52, 0.6, 0], [0, 0, 0], [0.12, 0.085, 0.12]); k.hard(() => k.put(up(k), torus(1, 0.1), k.metal(0xe8c060), [s * d.cw * 0.52, 0.585, 0], [PI / 2, 0, 0], [0.122, 0.122, 0.16])); });
    A.burning(k, 0, FIRE, 1.15);
    A.scythe(k);
  })],
  [/^Donald$/, one(0x2a4c8c, { ...MAN, skin: 0xdcaa84, hair: 0x4a2c1c, trousers: 0xc8ccd4, boots: 0xb8bcc8, trim: 0xd8dce4, gloves: 0xc8ccd4, eye: 0x3c70c0, bulk: 0.95 }, (k, d) => {
    A.baldric(k, d, 0xd8dce4, 0.09);
    A.sash(k, d, 0x8a1c20, [[-0.1, 0.55], [-0.18, 0.4], [-0.2, 0.28]], 0.1, 0.004);
    A.belt(k, d, 0xb8bcc8, 0x90949e);
    A.swept(k, 0x4a2c1c, 0.1, [0.2, 1, -0.7]);
  })],
  [/^Edmund$/, one(0x941a12, { ...MAN, skin: 0xd89a72, bulk: 1.12, trousers: 0x7a5240, sleeves: 0x5a3626, boots: 0xa01a12, trim: 0x6a100c, hair: 0xb84a14, beard: 0xd05c18 }, (k, d) => {
    A.checks(k, d, 0x5c0e0a, 9, 18, -0.16, 0.54);
    A.beard(k, 0xd05c18, 0.16);
    k.pair((s) => k.lump(up(k), k.mat(0xa81c14, {}, "cloth"), [s * d.cw * 0.5, 0.585, 0], [0.12, 0.08, 0.12]));
  })],
  [/^Terence$/, one(0x8a8a90, { ...MAN, skin: 0xd8a47c, dress: "armour", mail: "mail", trousers: 0x55583a, sleeves: 0x5c5a3c, boots: 0x2c9cac, cape: 0x24a0b0, gloves: 0x6a5a3a }, (k, d) => { A.hood(k, 0x2cacbc, { edge: 0x78d8e0 }); A.belt(k, d, 0x5a4420, 0xc0a050); A.sash(k, d, 0x9a1c1c, [[0.9, 0.5], [0.95, 0.36], [0.9, 0.22]], 0.06); })],
  [/^Harold$/, one(0xd8d8d4, { ...MAN, skin: 0xdcaa84, bulk: 0.98, trousers: 0x1c7a44, sleeves: 0x58a01c, boots: 0x8a1c14, cape: 0x3c7a14, trim: 0x58a01c, beard: 0x8a4a1c, eye: 0x3c70c0 }, (k, d) => { A.checks(k, d, 0x2a2a2e, 9, 18, -0.16, 0.54); A.hood(k, 0x5aa81c, { edge: 0x8ad03c }); A.belt(k, d, 0x7a1c14, 0xc8a050); })],
  [/^Joseph$/, one(0x3c7070, { ...MAN, skin: 0xd8a070, hair: 0x6a4424, trousers: 0x3c6c6a, sleeves: 0x447a78, boots: 0x6a4424, gloves: 0xb88060 }, (k, d) => {
    A.vest(k, d, 0x6a4426, 0.16);
    A.brimmed(k, 0xd8b040, 0x7a3c14, 0xc01c14, { wide: 0.34, up: 0.03 });
  })],
  [/^Eustachio$/, one(0x7a2484, { ...MAN, skin: 0xd8a074, bulk: 1.12, waist: 1, trousers: 0xb07a54, sleeves: 0x84288c, boots: 0x8a2890, cape: 0x1c2468, trim: 0xe0c030, gloves: undefined }, (k, d) => {
    A.hood(k, 0x3a4494, { point: 0.1, edge: 0xe0c030 });
    A.whiskers(k, 0xf0ece0, 0.26, 0.25);
    A.whiskers(k, 0xf0ece0, 0.16, 0.7);
    A.sash(k, d, 0xe0c030, [[0, 0.56], [0, 0.36], [0, 0.1]], 0.03);
    A.belt(k, d, 0x4a2050, 0xe0c030);
    const p = A.palm(k, 0, [0.3, 0, 0]);
    k.hard(() => { k.bone(p, [0, -0.22, 0], [0, 0.3, 0], 0.014, 0.018, k.mat(0xa81c20, {}, "wood")); k.put(p, octa(0.035), k.glow(0x30c060, 0.7), [0, 0.33, 0]); });
  })],
  [/^Jessica$/, one(0x9c9cb8, { ...WOMAN, skin: 0xecc8ac, dress: "robe", trim: 0x7c7c9c, sleeves: false, hair: 0x1c181c, eye: 0xc040b0 }, (k) => {
    A.curls(k, 0x1c181c, 0.02, -0.04);
    k.lump(head(k), k.mat(0x1c181c, {}, "hair"), [0.02, 0.225, 0.06], 0.075);
    const p = A.palm(k, 0, [0.5, 0.4, 0]);
    k.hard(() => { k.put(p, box(0.2, 0.25, 0.055), k.mat(0x6a2c74, {}, "leather"), [0.05, 0.04, 0]); k.put(p, box(0.185, 0.235, 0.04), k.mat(0xe8dcc0, {}, "cloth"), [0.06, 0.04, 0]); k.put(p, sph(0.028), k.glow(0xe838a0, 0.7), [0.05, 0.04, -0.028], [0, 0, 0], [1, 1, 0.5]); });
  })],
  [/^Cassandra$/, one(0x54565e, { ...WOMAN, skin: 0xa8683c, dress: "robe", sleeves: 0x6a4428, trim: 0x3a3c44, eye: 0x3c90d0 }, (k) => {
    A.hood(k, 0x4a4c54);
    A.long(k, 0xe8e8ec, 0.2, { hooded: true });
    whirl(k, "cassandra", k.mat(0xa01410, { emissive: 0x7a0804, emissiveIntensity: 0.5 }, "cloth"), 0.5, 0.28, 0.85, 1.15, 0.05);
    const p = A.palm(k, 0);
    for (let i = 0; i < 3; i++) k.hard(() => k.put(p, torus(0.05, 0.012), k.glow(0xd01c14, 0.7), [0.02 * i, 0.05 + i * 0.09, 0], [0.3 + i, i, 0]).userData.detached = true);
  })],
  [/^Josephine$/, one(0x4c2c26, { ...WOMAN, bulk: 0.92, skin: 0xd8ac8c, dress: "robe", trim: 0x6a4430, stoop: 0.12, eye: 0xb02820 }, (k, d) => { A.hood(k, 0x482820, { edge: 0xa08040 }); A.long(k, 0xdcd8d0, 0.26, { hooded: true }); A.jewel(k, d, 0xc08020, 0.5, 0.024); })],
  [/^Josephina$/, one(0x54302a, { ...WOMAN, bulk: 0.95, skin: 0x6c9490, dress: "robe", trim: 0x3c2420, stoop: 0.5, arms: 1.35, hands: 1.7, claws: true, face: "blank", eye: 0xff2018 }, (k, d) => {
    A.hood(k, 0x5c342c, { point: 0.0 });
    const w = k.mat(0xe4e0d4, {}, "hair");
    k.pair((s) => { for (let i = 0; i < 3; i++) k.chain(head(k), [s * (0.045 + i * 0.03), 0.08 - i * 0.02, -0.165 + i * 0.02], [PI / 2 + 0.25, s * 0.1, 0], 0.36 - i * 0.05, 0.02, 4, w, [-0.03, 0, 0], 0.3); });
    for (let i = 0; i < 9; i++) { const a = -1.3 + i * 0.33; k.bone(up(k), [Math.sin(a) * d.cw * 0.5, 0.5, 0.05 + Math.cos(a) * d.td * 0.5], [Math.sin(a) * d.cw * 0.75, 0.22 - 0.1 * Math.abs(Math.sin(i * 2)), 0.08 + Math.cos(a) * d.td * 0.9], 0.07, 0.012, k.mat(i % 2 ? 0x5c342c : 0x40241e, {}, "cloth")); }
  })],
  [/^Kirke$/, one(0xe0dcd0, { ...WOMAN, skin: 0x8a5a30, dress: "robe", sleeves: false, trim: 0xd0a030, eye: 0x30b050, boots: 0xb88c28 }, (k, d) => { A.curls(k, 0x1c1512, 0.07, -0.2); A.cap(k, 0x1c1512); A.long(k, 0x1c1512, 0.24, { wide: 1.25 }); A.belt(k, d, 0xd0a030); A.jewel(k, d, 0x28c058, 0.07, 0.045); A.sash(k, d, 0xd0a030, [[-0.7, 0.56], [0, 0.46], [0.7, 0.56]], 0.04); A.cuffs(k, 0xd8a838, 1, true); })],
  [/^Nikola$/, one(0xdcdce4, { ...MAN, skin: 0xd8ac90, bulk: 0.94, trousers: 0x4a4a54, sleeves: 0xdcdce4, gloves: 0x3040b0, boots: 0xc0c4cc, cape: 0x2c1460, trim: 0xc0c0cc, hair: 0x54545c, eye: 0x50e0ff }, (k, d) => {
    A.kilt(k, d, 0xd8d8e0, 0.5, undefined, 1.1); A.belt(k, d, 0x3a2c20, 0xc8a050);
    A.sash(k, d, 0xb0b0bc, [[0.08, 0.56], [0.08, 0.3], [0.08, 0]], 0.016);
    A.whiskers(k, 0x8a8a94, 0.06);
    const p = A.palm(k, 0); bolts(k, p, 0.08, 0.34, 0x50c8f0, 9);
    k.hard(() => { k.pair((s) => k.put(head(k), torus(0.036, 0.008), k.metal(0x707078), [s * 0.058, 0.026, -0.166])); });
  })],
  [/^Louise$/, one(0x6a3c8c, { ...WOMAN, bulk: 0.9, skin: 0xa87cb8, dress: "armour", trim: 0xb060d8, spikes: undefined, eye: 0xf060ff, sleeves: 0x5a3078 }, (k, d) => {
    A.hood(k, 0x5c2c90, { edge: 0xc050f0 });
    A.long(k, 0xa030e0, 0.4, { hooded: true });
    A.tabard(k, d, 0xa028e0, 0.11, 0.5, -0.5);
    k.hard(() => k.pair((s) => { for (let i = 0; i < 4; i++) k.put(up(k), cone(0.035, 0.26 - i * 0.03, 6), k.metal(0x7c4ca0), [s * (d.cw * 0.5 + 0.02 + i * 0.03), 0.7 - i * 0.045, 0.02], [0.15, 0, -s * (0.45 + i * 0.28)]); }));
  })],
  [/^Maggie$/, one(0xb8bcc8, { ...WOMAN, skin: 0xecc4a0, dress: "armour", gloves: 0xc84c74, boots: 0xd05478, trousers: 0x8a3c50, trim: 0xd0a840, hair: 0xd89a28, eye: 0x4c80c0 }, (k) => {
    k.pair((s) => A.tail(k, 0xe0a028, [s * 0.15, 0.1, 0.05], 0.34, 0.066, [-0.1, s * 1.2, 0], 0xd05478));
    const p = A.palm(k, 0); for (let i = 0; i < 11; i++) { const a = i * 0.571; flame(k, p, [0, 0.14 + Math.cos(a) * 0.17, Math.sin(a) * 0.17], 0.16, 0.08, FIRE, [a, 0, 0], i & 7); }
  })],
  [/^Margery$/, one(0x44688c, { ...WOMAN, bulk: 0.9, skin: 0xecc4a0, dress: "armour", gloves: 0xb0201c, boots: 0xc0241c, trousers: 0xa81c18, trim: 0xb8281c, hair: 0xe0a030, eye: 0x4c80c0 }, (k, d) => {
    A.tail(k, 0xe8ac34, [0, 0.17, 0.16], 0.62, 0.075, [-0.5, 0, 0], 0xb0201c);
    k.pair((s) => k.lump(up(k), k.mat(0xb8241c, {}, "cloth"), [s * d.cw * 0.5, 0.64, 0.01], [0.11, 0.05, 0.11]));
    A.jewel(k, d, 0x30b0d8, 0.07, 0.04);
  })],
  [/^Frances$/, one(0x70747c, { ...WOMAN, bulk: 0.94, skin: 0xd8a074, dress: "armour", sleeves: false, boots: 0x8a7040, trousers: 0xd8a074, trim: 0xb08a48, cape: 0x1c2c84, eye: 0xb040c0 }, (k, d) => { A.cap(k, 0xa83c14); A.long(k, 0xb44418, 0.36, { front: true }); A.sash(k, d, 0x8a7040, [[-1, 0.42], [0, 0.4], [1, 0.42]], 0.16, 0.03); A.cuffs(k, 0x8a7040, 1.1, true); })],
  [/^Frederick$/, one(0xe8a020, { ...MAN, skin: 0xe0b08c, dress: "armour", trim: 0xe0b040, cape: 0x1c5a38, trousers: 0x2c5a3c, hair: 0xc8a860, eye: 0xc040b0, bulk: 1.05 }, (k, d) => {
    A.swept(k, 0xc8a860, 0.13, [-0.9, 0.7, -0.3]);
    A.burning(k, 0, heat(0xe040b0), 1);
    k.hard(() => k.pair((s) => k.put(up(k), box(0.16, 0.05, 0.26), k.metal(0xc88a20), [s * d.cw * 0.56, 0.675, 0], [0, 0, s * 0.12])));
  })],
  [/^Rupert$/, one(0x8a1c1c, { ...MAN, rag: false, dress: "bare", skin: 0xa8644a, bulk: 1.24, chest: 1.35, waist: 0.76, hands: 1.6, fore: 1.35, hair: 0x18151a, eye: 0xd02018, jaw: 1.35 }, (k, d) => { A.long(k, 0x18151a, 0.5); A.kilt(k, d, 0x8a1c1c, 0.26); A.belt(k, d, 0x505c6c, 0x8a94a4); A.baldric(k, d, 0x50607a, 0.06); A.cuffs(k, 0x4c5868, 1.3); })],
  [/^Norris$/, (k, m) => {
    // He stands on his board, and it brings the water with it.
    k.colour = 0xa81c2c;
    const o: Figure = { live: speaks(m), dress: "bare", skin: 0x9a5430, bulk: 1.05, chest: 1.3, waist: 0.74, hair: 0x4a2a1c, seat: 0.3, eye: 0x4c90c0 }, P = figure(k, o, m.inv.weapon), d = A.sizeOf(o);
    A.long(k, 0x4a2a1c, 0.46, { front: true });
    A.kilt(k, d, 0xc02838, 0.3);
    k.hard(() => { for (let i = 0; i < 9; i++) k.lump(up(k), k.mat(0xf0ece0, {}, "bone"), [Math.sin(-1 + i * 0.25) * 0.13, 0.57 - 0.05 * Math.cos(-1 + i * 0.25), -d.td * 0.5 - 0.03 * Math.cos(-1 + i * 0.25)], 0.017); });
    k.P.legs.length = 0;
    const b = k.joint(k.body, [0, 0.27, 0], [0.07, 0, 0]), red = k.mat(0xb02438, { roughness: 0.2 }, "glass"), pale = k.mat(0xe8dcc8, { roughness: 0.2 }, "glass");
    k.hard(() => { k.put(b, sph(1), red, [0, 0, 0], [0, 0, 0], [0.27, 0.035, 0.85]); k.put(b, box(0.05, 0.012, 1.5), pale, [0, 0.032, 0]); k.put(b, cone(0.05, 0.16, 6), red, [0, -0.06, 0.6], [PI, 0, 0], [0.3, 1, 1]); });
    const sea = k.mat(0x2456b0, { transparent: true, opacity: 0.85, roughness: 0.06 }, "slime"), foam = k.mat(0xe8f4ff, { roughness: 0.5 }, "slime");
    for (let i = 0; i < 16; i++) { const z = -0.75 + i * 0.1, s = i % 2 ? 1 : -1, r = 0.1 + 0.05 * Math.sin(i * 1.7); k.lump(k.body, sea, [s * (0.17 + 0.05 * Math.sin(i)), 0.1, z], [0.24, r + 0.03, 0.17]); k.lump(k.body, foam, [s * 0.38, 0.1 + 0.07 * Math.abs(Math.sin(i * 2.1)), z + 0.05], [0.07, 0.06, 0.08]); }
    for (let i = 0; i < 7; i++) k.lump(k.body, foam, [(i - 3) * 0.1, 0.2 + 0.1 * Math.cos((i - 3) * 0.5), -0.88], [0.075, 0.075, 0.07]);
    return P;
  }],
  [/^Zenata$/, one(0x6a4426, { ...WOMAN, skin: 0x6a3a20, leg: 0.9, gloves: 0x90a8c8, boots: 0xa0b4d0, trousers: 0x8a9cbc, trim: 0xd0a838, hair: 0x14110f, sleeves: 0x5a3820, eye: 0x4c90d8 }, (k, d) => { A.tail(k, 0x14110f, [0, 0.19, 0.12], 0.4, 0.1, [-0.9, 0, 0], 0xd0a838); A.curls(k, 0x14110f, 0.0, 0.05); A.belt(k, d, 0xd0a838, 0xf0c850); A.tabard(k, d, 0x9a6c38, 0.2, 0.04, -0.62); A.sash(k, d, 0xd0a838, [[-0.6, 0.57], [0, 0.5], [0.6, 0.57]], 0.04); })],
  // ---------------------------------------------------------------- elves
  [/^Dowan$/, one(0x3c5a44, { ...ELF, skin: 0xe8ccac, hair: 0xd8b858, trousers: 0x3c5a48, sleeves: 0xa02414, cape: 0x8a1410, boots: 0x6a4a28, trim: 0xc08a30, eye: 0x30a050 }, (k, d) => {
    A.long(k, 0xdcbc5c, 0.44, { front: true });
    // The coat is open.
    k.pair((s) => A.sash(k, d, 0x9c2012, [[s * 0.85, 0.57], [s * 0.75, 0.4], [s * 0.7, 0.2], [s * 0.72, 0], [s * 0.8, -0.3], [s * 0.85, -0.6]], 0.13, 0.02));
    A.burning(k, 0, heat(0xd038d8), 0.9);
  })],
  [/^Duvessa$/, one(0x7c84a0, { ...ELF, skin: 0xe8c4a0, dress: "armour", mail: "scale", sleeves: false, trousers: 0x54288a, trim: 0xd0a840, boots: 0x4a4e5c, hair: 0x2c50b0, eye: 0x30a050 }, (k, d) => { A.cap(k, 0x2c54b8); A.long(k, 0x2c54b8, 0.17, { wide: 1.15 }); A.belt(k, d, 0x7c6030, 0x50c0d8); A.cuffs(k, 0xc09a48, 1, true); })],
  [/^Fannar$/, one(0x4c9cc8, { ...ELF, skin: 0xa0c0dc, dress: "robe", trim: 0xe8f4fc, sleeves: 0x5cacd8, hair: 0xe8f2fa, eye: 0xe0ffff }, (k, d) => { A.long(k, 0xe8f2fa, 0.5, { front: true }); A.beard(k, 0xe4f0fa, 0.34); A.sash(k, d, 0x2050b0, [[0, 0.1], [0, -0.1], [0, -0.4], [0, -0.7]], 0.12, 0.02); A.circlet(k, 0x90d8f0, { gem: 0xd0f8ff }); motes(k, 0x80e8f8, 9, 0.62, 0.075); })],
  [/^Agnes$/, one(0x7c1c18, { ...SPRIGGAN, skin: 0x847c6c, trousers: 0x8c8c8c, sleeves: 0x6c6c6c, boots: 0x7a2018, trim: 0x9c9c9c, eye: 0xffd030 }, (k, d) => { A.swept(k, 0x1c7a4c, 0.42, [0.1, 0.32, 1]); A.sash(k, d, 0x9c9c9c, [[-0.9, 0.52], [0, 0.46], [0.9, 0.52]], 0.12); })],
  [/^the Enchantress$|^Enchantress$/, one(0x8a2484, { ...SPRIGGAN, skin: 0x5a4a38, dress: "tunic", trousers: 0x5a4a38, boots: 0xa88820, trim: 0xd8b830, cape: 0x1c4c84, eye: 0xf0f0e0 }, (k, d) => {
    A.swept(k, 0x208c38, 0.55, [0.1, 0.35, 1]);
    // A mask of gold, with blue stones.
    k.hard(() => { const g = k.metal(0xd8b030), h = head(k); k.put(h, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), g, [0, 0.115, 0.014], [0.1, 0, 0], [0.168, 0.075, 0.18]); k.put(h, octa(0.075), g, [0, 0.19, -0.165], [0, 0, 0], [0.5, 1.4, 0.25]); for (let i = 0; i < 5; i++) k.put(h, sph(0.016), k.glow(0x40d0e0, 0.5), [(i - 2) * 0.055, 0.118 + (i === 2 ? 0.06 : 0), -0.178 + Math.abs(i - 2) * 0.014]); });
    A.kilt(k, d, 0x9c2c94, 0.26, 0xd8b830);
    A.baldric(k, d, 0xd8b830, 0.045); A.baldric(k, d, 0xd8b830, 0.045, -1);
  })],
  // ---------------------------------------------------------------- dwarves, goblins, kobolds
  [/^Wiglaf$/, one(0x3c5c84, { ...DWARF, skin: 0xd8a47c, beard: 0xc88a24, hair: 0xb87c20, trousers: 0x34527a, sleeves: 0x40648c, boots: 0x3c5c84, trim: 0x585830 }, (k, d) => {
    A.beard(k, 0xd09428, 0.28, 1.3);
    A.vest(k, d, 0x4c4a24, 0.22, "cloth");
    A.brimmed(k, 0xd0c040, 0x2444c0, 0xc01818, { wide: 0.42, up: 0.14 });
  })],
  [/^Jorgrun$/, one(0x5c4a2c, { ...DWARF, skin: 0xd0a080, trousers: 0x6a5c30, sleeves: 0x4a3c2c, boots: 0x5a2c20, trim: 0x8a7038, gloves: 0x4c3a2c }, (k, d) => {
    A.beard(k, 0xc4c0b4, 0.55, 1.4);
    A.long(k, 0xbab6aa, 0.22);
    A.belt(k, d, 0x5a2420, 0xb8b8c0, 0.11);
    k.pair((s) => k.hard(() => { k.put(up(k), sph(1), k.metal(0x54504c), [s * d.cw * 0.52, 0.6, 0], [0, 0, 0], [0.15, 0.1, 0.15]); for (let i = 0; i < 4; i++) k.put(up(k), sph(0.018), k.metal(0xb0a080), [s * d.cw * 0.52 + Math.sin(i * 1.57) * 0.11, 0.645, Math.cos(i * 1.57) * 0.11]); }));
  })],
  [/^Ijyb$/, one(0x2c5480, { ...GOBLIN, skin: 0x9a3420, sleeves: 0x9a3420, trousers: 0x8a3020, boots: 0x7a2c1c, trim: 0x24466c }, (k, d) => { A.hood(k, 0x2c5c90); A.belt(k, d, 0x8a8a84, 0xb0b0a8, 0.13); A.cuffs(k, 0x9a9a94, 1.1); })],
  [/^Robin$/, one(0xc0a02c, { ...GOBLIN, skin: 0xb8541c, trousers: 0x4a4440, sleeves: false, trim: 0x8a7020 }, (k, d) => { A.pot(k, 0x80848c); A.checks(k, d, 0x7a5c18, 12, 22, -0.14, 0.52); A.belt(k, d, 0x5a3c1c); })],
  [/^Sprozz$/, one(0x54402f, { ...GOBLIN, skin: 0x8c3424, trousers: 0x4a3630, boots: 0x3c3430, sleeves: 0x5c4238, trim: 0x7c7c84, gloves: 0x4c4c54, eye: 0xff4020 }, (k, d) => {
    A.pot(k, 0x6a4034);
    A.baldric(k, d, 0x84848c, 0.07); A.baldric(k, d, 0x84848c, 0.07, -1);
    k.hard(() => { for (let i = 0; i < 7; i++) { const a = -1 + i * 0.34; k.put(up(k), box(0.07, 0.06, 0.016), k.mat(i % 2 ? 0xd0d0cc : 0x8c94a4, {}, "cloth"), [Math.sin(a) * d.tw * 0.62, -0.06 - 0.07 * (i % 2), -Math.cos(a) * d.td * 0.98], [0, -a, i * 0.7]); } });
  })],
  [/^Pikel$/, one(0x5a2820, { ...KOBOLD, skin: 0x68645c, bulk: 1.05, stoop: 0.22, leg: 0.56, trousers: 0x3c403c, sleeves: 0x4a5450, trim: 0x8a6434, ears: "long", eye: 0xd060ff, jaw: 1.2 }, (k, d) => {
    A.mane(k, d, 0x7c5428, 0.75);
    A.belt(k, d, 0x4a3018, 0xc0c0c8);
    A.tabard(k, d, 0x7a4c24, 0.12, 0.05, -0.3);
    k.hard(() => { k.put(up(k), sph(1), k.metal(0x80848c), [-d.cw * 0.54, 0.6, 0], [0, 0, 0], [0.15, 0.12, 0.15]); k.put(up(k), sph(1), k.metal(0x9a9ea8), [-d.cw * 0.62, 0.5, 0], [0, 0, 0], [0.11, 0.1, 0.13]); });
  })],
  [/^Sonja$/, one(0x243a7c, { ...KOBOLD, skin: 0x8c7a70, cape: 0x145450, trousers: 0x2c4c84, sleeves: 0x24386c, trim: 0x2c5c9c, bulk: 0.78 }, (k, d) => {
    A.hood(k, 0x1c6460);
    // Pulled down over the eyes; the nose finds the way.
    k.hard(() => k.lump(head(k), k.mat(0x1c6460, {}, "cloth"), [0, 0.074, -0.085], [0.172, 0.085, 0.112], [0.1, 0, 0]));
    A.belt(k, d, 0x5a2420, 0xc02820);
    k.pair((s) => k.put(head(k), cone(0.06, 0.15, 12), k.mat(0x1c6460, {}, "cloth"), [s * 0.105, 0.24, 0.03], [0, 0, -s * 0.25], [1, 1, 0.5]));
  })],
  // ---------------------------------------------------------------- gnolls
  [/^Grum$/, one(0x4c5230, { ...GNOLL, skin: 0x8a7040, dress: "tunic", sleeves: false, trousers: 0x8a7040, trim: 0x6a6a4c, bulk: 1.12, hide: undefined, eye: 0xff3018 }, (k, d) => {
    // Two wolves who didn't want to come.
    A.pelt(k, d, 0x6c665e);
    A.mane(k, d, 0x5c5048, 0.7);
    k.pair((s) => { const j = k.joint(up(k), [s * d.cw * 0.58, 0.66, -0.06], [0.35, -s * 0.35, 0]), f = k.mat(0x7c766c, {}, "fur"); k.lump(j, f, [0, 0, 0], [0.085, 0.075, 0.1]); k.bone(j, [0, -0.01, -0.06], [0, -0.04, -0.19], 0.05, 0.026, f); k.pair((t) => { k.put(j, cone(0.028, 0.08, 8), f, [t * 0.05, 0.09, 0.01], [0, 0, -t * 0.3]); k.hard(() => k.lump(j, k.mat(0x18130f, {}, "leather"), [t * 0.035, 0.02, -0.095], 0.012)); }); k.hard(() => k.lump(j, k.mat(0x18130f, {}, "leather"), [0, -0.034, -0.2], 0.017)); });
    A.kilt(k, d, 0x5a4c38, 0.3);
    A.tabard(k, d, 0x8c8a80, 0.13, 0.05, -0.24);
    A.eyepatch(k, -1, true);
  })],
  [/^Grunn$/, one(0x4c349c, { ...GNOLL, rag: false, dress: "bare", bulk: 1.3, chest: 1.4, arms: 1.4, hands: 1.9, eye: 0xff2010, horns: "small" }, (k, d) => {
    A.eyepatch(k, -1, true);
    A.mane(k, d, 0x7c54d0, 1.6);
    A.pelt(k, d, 0x6a48bc);
    A.kilt(k, d, 0x4a3018, 0.24); A.belt(k, d, 0x5c3c1c, 0x8a7040);
    for (const a of k.P.arms) for (let i = 0; i < 6; i++) k.bone((a.userData.limb as { fore: THREE.Object3D }).fore, [0, -0.02 - i * 0.04, 0.05], [0.01, -0.07 - i * 0.04, 0.14 + 0.02 * (i % 2)], 0.035, 0.006, k.mat(i % 2 ? 0x7c54d0 : 0x5438a4, {}, "hair"));
  })],
  // ---------------------------------------------------------------- orcs
  [/^Urug$/, one(0x84848e, { ...ORC, skin: 0xb8806c, dress: "armour", trim: 0x8a1c20, trousers: 0x5c5c66, cape: undefined, bulk: 1.15, chest: 1.1 }, (k, d) => {
    A.kilt(k, d, 0x7a1820, 0.3);
    A.eyepatch(k, -1);
    k.pair((s) => k.lump(up(k), k.mat(0x8a1c20, {}, "cloth"), [s * d.cw * 0.5, 0.66, 0.02], [0.1, 0.045, 0.1]));
  })],
  [/^Nergalle$/, one(0xa8742c, { ...ORC, skin: 0x8c8c78, dress: "robe", trim: 0x2c9c74, sleeves: 0xa8742c, bulk: 1.1, waist: 1, chest: 1.1, stoop: 0.24, eye: 0xd8e0a0 }, (k, d) => {
    A.circlet(k, 0x6a6a60, { metal: false });
    A.sash(k, d, 0x2ca87c, [[-0.8, 0.56], [-0.4, 0.4], [0, 0.3], [0.4, 0.4], [0.8, 0.56]], 0.05);
    A.jewel(k, d, 0x40e0a0, 0.27, 0.05);
    A.burning(k, 0, heat(0x30d890), 1.2);
  })],
  [/^Saint Roka$/, one(0xe8bc3c, { ...ORC, skin: 0xb88c7c, dress: "armour", sleeves: false, trim: 0xf0d060, trousers: 0xa8822c, boots: 0xc8ccd0, bulk: 1.32 }, (k, d) => {
    // The hair of the blessed shines.
    for (let i = 0; i < 17; i++) { const a = -1.5 + i * 0.1875; k.bone(head(k), [Math.sin(a) * 0.12, 0.07 + Math.cos(a) * 0.12, 0.03], [Math.sin(a) * 0.24, 0.06 + Math.cos(a) * 0.26, 0.08], 0.036, 0.016, k.mat(i % 2 ? 0xf0d848 : 0xd8b430, { emissive: 0xc89820, emissiveIntensity: 0.3 }, "hair")); }
    k.hard(() => k.pair((s) => { for (let i = 0; i < 2; i++) k.put(up(k), cone(0.04, 0.2, 8), k.mat(0xe8dcb8, {}, "bone"), [s * (d.cw * 0.56 + i * 0.05), 0.75 - i * 0.04, 0], [0, 0, -s * (0.3 + i * 0.4)]); }));
    A.kilt(k, d, 0xc89c30, 0.34, 0xf0d060);
    A.shield(k, 0xb83c5c, 0xe8c050, 0.2, true);
  })],
  [/^Blorkula the orcula$/, one(0x4c4c4c, { ...ORC, rag: false, dress: "bare", skin: 0x98948c, bulk: 1.7, waist: 1.25, chest: 1.05, head: 1, eye: 0xff2010, hands: 1.5 }, (k, d) => {
    const C3 = [0xd8a82c, 0xb82c20, 0x6c3c9c];
    A.vest(k, d, 0x5c5850, 0.46, "cloth");
    k.pair((s) => C3.forEach((c, i) => A.sash(k, d, c, [[s * (0.5 + i * 0.12), 0.59], [s * (0.52 + i * 0.12), 0.46], [s * (0.5 + i * 0.12), 0.3], [s * (0.48 + i * 0.12), 0.12]], 0.065, 0.045)));
    A.kilt(k, d, 0x4c4c46, 0.26);
    // Bits of himself, in all the colours he likes.
    [0x3c90b0, 0x6c3cb0, 0xb0a030, 0xa02c80].forEach((c, i) => { const a = i * 1.57 + 0.7, j = k.joint(k.body, [Math.sin(a) * 0.82, 0.95 + 0.28 * ((i * 2) % 3), Math.cos(a) * 0.6], [0.3, a * 0.5, 0]), m = k.mat(c, { side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.3 }, "leather"); k.hard(() => { k.lump(j, m, [0, 0, 0], [0.03, 0.04, 0.03]); k.pair((s) => k.put(j, sheet("batlet", [[0, 0.02], [0.07, 0.08], [0.16, 0.05], [0.15, -0.02], [0.1, -0.01], [0.08, -0.05], [0.04, -0.015], [0, -0.03]]), m, [0, 0, 0], [0, 0, s * 0.2], [s * 1.1, 1.1, 0.4])); }); j.traverse((x) => { x.userData.detached = true; }); k.P.sway.push(j); });
  })],
  // ---------------------------------------------------------------- ogres, trolls, giants
  [/^Erolcha$/, one(0x4468a4, { ...OGRE, dress: "tunic", sleeves: false, skin: 0xb87c60, trousers: 0xb87c60, boots: 0xb87c60, bulk: 1.55, trim: 0x34548c, tusks: true, eye: 0xf040c0 }, (k, d) => {
    A.cap(k, 0x6a1c28); A.long(k, 0x701e2c, 0.42, { front: true, wide: 1.1 });
    A.kilt(k, d, 0x4064a0, 0.34, undefined, 1.12);
    A.belt(k, d, 0x2c4470, undefined, 0.06);
    A.burning(k, 0, heat(0xd038c8), 1.3);
    A.burning(k, 1, heat(0xd038c8), 1.3);
  })],
  [/^Lodul$/, one(0x8a3c1c, { ...OGRE, skin: 0xc08060, tusks: false, hair: 0x7a3c20, eye: 0xffe060 }, (k, d) => {
    A.kilt(k, d, 0x7a2c14, 0.3); A.belt(k, d, 0x4a4650, 0x9a9aa4, 0.1);
    A.baldric(k, d, 0x5a4a44, 0.12);
    // What he wears on his back, and the plates that keep it off him.
    k.hard(() => { for (let i = 0; i < 3; i++) k.put(k.P.arms[0], torus(1, 0.14), k.metal(i % 2 ? 0x6a6a74 : 0x9a9aa6), [-0.01, -0.02 - i * 0.1, 0], [PI / 2, 0, 0], [0.165, 0.165, 0.2]); k.put(up(k), sph(1), k.metal(0x84848e), [-d.cw * 0.54, 0.6, 0], [0, 0, 0.2], [0.19, 0.13, 0.18]); k.put(up(k), box(0.34, 0.36, 0.1), k.metal(0x5c5c68), [0, 0.4, d.td * 0.82]); k.pair((s) => { k.bone(up(k), [s * 0.12, 0.5, d.td * 0.9], [s * 0.3, 1.02, d.td * 1.05], 0.022, 0.016, k.metal(0x8a8a96)); }); });
    k.pair((s) => { const j = k.joint(up(k), [s * 0.3, 1.06, d.td * 1.05]); k.put(j, sph(0.06), k.glow(0x70d8f0, 1.2), [0, 0, 0]).userData.detached = true; bolts(k, j, 0.05, 0.22, 0x50c0e8, 6); });
  })],
  [/^Snorg$/, one(0x5c9038, { ...TROLL, bulk: 1.65, waist: 1.12, eye: 0xf0e060 }, (k, d) => {
    A.mane(k, d, 0x7a2018, 1.2); A.long(k, 0x7a2018, 0.4);
    // A nose that gets there first.
    const h = head(k), n = k.mat(0x5c9038, {}, "skin");
    k.bone(h, [0, -0.02, -0.17], [0, -0.055, -0.3], 0.044, 0.038, n); k.bone(h, [0, -0.055, -0.3], [0, -0.13, -0.4], 0.038, 0.034, n); k.lump(h, n, [0, -0.14, -0.41], [0.044, 0.042, 0.044]);
    k.lump(up(k), k.mat(0x94b860, {}, "skin"), [0, 0.22, -d.td * 0.62], [d.ww * 0.4, 0.26, d.td * 0.36]);
    A.kilt(k, d, 0xa8a070, 0.22);
  })],
  [/^Parghit$/, one(0xf0b020, { ...TROLL, dress: "armour", skin: 0x3c8448, sleeves: false, bulk: 1.95, chest: 1.28, waist: 0.9, head: 0.66, arms: 1.55, hands: 1.9, stoop: 0.42, trousers: 0x4a3a30, boots: 0x3c8448, trim: 0xe8b838, eye: 0xf04020 }, (k, d) => {
    k.lump(up(k), k.metal(0xe8ac24), [0, 0.5, d.td * 0.2], [d.cw * 0.5, 0.3, d.td * 0.75]);
    k.hard(() => { for (let i = 0; i < 8; i++) { const a = -1.4 + i * 0.4; k.put(up(k), cone(0.045, 0.28, 8), k.mat(0xb8a888, {}, "bone"), [Math.sin(a) * d.cw * 0.48, 0.62 + Math.cos(a) * 0.16, d.td * 0.4], [0.5, 0, -a * 0.8]); } });
    // His necklace.
    k.hard(() => { for (let i = 0; i < 9; i++) { const a = -0.9 + i * 0.225; k.put(up(k), cone(0.026, 0.11, 8), k.mat(0xe0d4b0, {}, "bone"), [Math.sin(a) * d.cw * 0.4, 0.46 - 0.1 * Math.cos(a), -d.td * 0.78 * Math.cos(a * 0.6)], [PI + 0.2, 0, 0]); } });
    A.cuffs(k, 0x5a3c28, 1.5);
  })],
  [/^Pargi$/, one(0x5c9c54, { ...TROLL, bulk: 0.72, arms: 1.3, leg: 1.02, waist: 0.7, hands: 1.4, feet: 1.2, head: 1.05, stoop: 0.3, tusks: false, eye: 0xff7a20 }, (k, d) => { A.swept(k, 0x3c7c48, 0.2, [-0.3, 0.5, 1]); A.kilt(k, d, 0x4c7a3c, 0.18); A.baldric(k, d, 0xb8a838, 0.04); A.sash(k, d, 0xb8a838, [[-0.3, 0.14], [0.2, 0.2], [0.8, 0.22]], 0.04); })],
  [/^Antaeus$/, one(0xd8d8d0, { ...GIANT, skin: 0x6c9cc4, cape: 0x1c2c54, hair: 0xe8ecf0, eye: 0xe0f8ff }, (k, d) => { A.beard(k, 0xe8ecf0, 0.26, 1.1); A.circlet(k, 0xa8b040, { leaves: true }); A.kilt(k, d, 0xdcdcd4, 0.42); A.belt(k, d, 0xc8a040, 0xf0c850); })],
  [/^Chuck$/, one(0x8c8670, { ...GIANT, stone: true, bulk: 1.7, chest: 1.3, waist: 0.95, head: 0.9, arms: 1.25, hands: 1.8, jaw: 1.7, leg: 0.62, eye: 0xc8b880 }, (k, d) => { A.peaked(k, 0x1c50b0); A.kilt(k, d, 0x1c4cb0, 0.34); A.belt(k, d, 0xc07a24, 0xe0a848, 0.1); })],
  [/^Polyphemus$/, one(0x34564c, { ...GIANT, skin: 0xd09a68, bulk: 1.62, oneEye: true, cape: 0x8a1c14, jaw: 1.4, live: false }, (k, d) => { A.kilt(k, d, 0x34564c, 0.42); A.belt(k, d, 0x5a4430, 0xc0c0c0, 0.1); A.cuffs(k, 0x5c9c38, 1.45); A.cuffs(k, 0x5c9c38, 1.5, false, true); })],
  // ---------------------------------------------------------------- beast-headed
  [/^Asterion$/, one(0x34343c, { skin: 0x7a3e1c, bulk: 1.4, chest: 1.45, waist: 0.75, hands: 1.7, arms: 1.2, fore: 1.35, head: 1.25, stoop: 0.2, face: "bull", horns: "curled", lower: "goat", dress: "armour", trim: 0xe0a030, cape: 0x4c1c78, eye: 0xff3010, gloves: 0x50505a }, (k, d) => {
    A.circlet(k, 0xe0a030, { gem: 0xd02020 });
    A.kilt(k, d, 0x4a1c74, 0.4, undefined, 1.02); A.belt(k, d, 0x2c2430, 0xe0a030);
    k.hard(() => { k.put(up(k), torus(0.075, 0.02), k.metal(0xe8a838), [-d.cw * 0.5, 0.68, -0.06], [0.3, 0, 0]); k.put(up(k), sph(0.055), k.glow(0xe02818, 0.5), [-d.cw * 0.5, 0.68, -0.06]); });
  })],
  [/^Sojobo$/, one(0x6a2080, { skin: 0xb85c20, face: "beak", head: 1.2, bulk: 1.1, chest: 1.2, waist: 0.8, claws: true, hands: 1.6, feet: 1.6, sleeves: false, trousers: 0xc06424, boots: 0xd8d4cc, trim: 0xe0b030, eye: 0xd02818 }, (k, d) => {
    const w = k.mat(0xe8e4dc, {}, "hair");
    k.pair((s) => k.lump(head(k), w, [s * 0.05, 0.0, -0.085], [0.07, 0.08, 0.08]));
    k.lump(head(k), w, [0, 0.055, -0.1], [0.075, 0.05, 0.06]);
    A.swept(k, 0xc86820, 0.2, [0, 0.4, 1]);
    for (let i = 0; i < 5; i++) k.chain(head(k), [(i - 2) * 0.04, 0.12 - Math.abs(i - 2) * 0.03, 0.15], [-0.2, (i - 2) * 0.18, 0], 0.6, 0.05, 6, k.mat(i % 2 ? 0xe8b038 : 0xd08428, {}, "hair"), [0.42, 0, 0], 0.25);
    A.sash(k, d, 0xe0b030, [[0, 0.57], [0, 0.4], [0, 0.1]], 0.06);
    A.kilt(k, d, 0x742488, 0.44, 0xe0b030, 1.12);
    A.pelt(k, d, 0xb85c20);
  })],
  [/^Jeremiah$/, one(0x4484c0, { skin: 0x36903c, face: "frog", head: 1.2, trousers: 0x3c74b0, sleeves: 0x508cc8, trim: 0x80b4e0, boots: 0x2c8034, bulk: 0.95, eye: 0xd8e050 }, (k) => A.nightcap(k, 0x4c90d0, 0xe8f0f8))],
  [/^Maurice$/, (k, m) => {
    // What has him wears a face of its own.
    k.colour = 0x1c4434;
    const o: Figure = { skin: 0x7a3020, dress: "tunic", cape: 0x1c5c3c, gloves: 0x8a1814, trousers: 0x2c2c30, sleeves: 0x24503c, boots: 0x6a4020, trim: 0x2c6c48, bulk: 1.02, stoop: 0.14, head: 1.35 }, P = figure(k, o, m.inv.weapon), h = head(k), red = k.mat(0xa8180e, { roughness: 0.35 }, "skin"), dark = k.mat(0x7a100a, { roughness: 0.4 }, "skin"), lit = k.glow(0xf0c030, 0.9);
    h.clear();
    for (let i = 0; i < 10; i++) { const a = i * 0.6283; k.lump(h, i % 2 ? red : dark, [Math.sin(a) * 0.095, 0.02, Math.cos(a) * 0.095], [0.105, 0.172, 0.105]); }
    k.pair((s) => { k.dig(h, [s * 0.08, 0.06, -0.19], [0.048, 0.03, 0.05], [0, 0, s * 0.4]); k.hard(() => k.lump(h, lit, [s * 0.075, 0.056, -0.15], [0.045, 0.026, 0.02], [0, 0, s * 0.4])); });
    for (let i = 0; i < 9; i++) { const x = (i - 4) * 0.032; k.dig(h, [x, -0.075 + x * x * 2.6, -0.195 + x * x], [0.024, 0.026, 0.05]); }
    k.hard(() => { for (let i = 0; i < 8; i++) { const x = (i - 3.5) * 0.034; k.put(h, cone(0.014, 0.042, 6), k.mat(0xe8dcb0, {}, "bone"), [x, -0.075 + x * x * 2.6 + (i % 2 ? 0.016 : -0.016), -0.195 + x * x], [i % 2 ? PI : 0, 0, 0]); } });
    k.bone(h, [0, 0.16, 0], [0.03, 0.26, 0.03], 0.034, 0.02, k.mat(0x3c6424, {}, "wood"));
    vines(k, up(k), 0x4c6820, 6, 0.62, 0.052, (i, s) => [s * 0.09, 0.58 - i * 0.05, 0.16]);
    k.hard(() => A.belt(k, A.sizeOf(o), 0x4a3018, 0xe0c030));
    return P;
  }],
  [/^Xak'krixis$/, one(0x8a4818, { dress: "bare", face: "ant", fourArms: true, bulk: 0.8, waist: 0.6, arms: 1.35, leg: 0.95, head: 1.1, hands: 1.2, cape: 0x24541c, eye: 0xf0d860 }, (k, d) => {
    A.hood(k, 0x2c6420, { point: 0.12 });
    A.spread(k, 0.85, 0.6);
    const m = k.mat(0xa85c20, {}, "chitin");
    k.lump(k.body, m, [0, d.hip - 0.02, 0.26], [0.17, 0.16, 0.3], [0.5, 0, 0]);
    k.lump(k.body, k.mat(0x6a3010, {}, "chitin"), [0, d.hip - 0.12, 0.42], [0.13, 0.12, 0.18], [0.6, 0, 0]);
    for (let i = 0; i < 4; i++) k.hard(() => k.put(up(k), torus(1, 0.06), k.mat(0x5c2c10, {}, "chitin"), [0, 0.12 + i * 0.09, 0], [PI / 2, 0, 0], [d.ww * (0.4 + i * 0.07), d.td * (0.5 + i * 0.05), 0.3]));
  })],
  [/^Tiamat$/, (k, m) => {
    const P = one(0x7c2444, { rag: false, face: "dragon", dress: "bare", bulk: 1.4, chest: 1.2, waist: 0.8, arms: 1.15, hands: 1.8, feet: 1.7, leg: 0.68, head: 1.35, stoop: 0.24, horns: "curled", tail: "thick", wings: "bat", web: 0x6a3414, span: 1.35, claws: true, eye: 0xffe040 }, (kk, d) => {
      const g = kk.mat(0xc08828, {}, "scale");
      for (let i = 0; i < 9; i++) kk.lump(up(kk), g, [0, 0.58 - i * 0.075, -d.td * (0.42 + 0.2 * Math.sin(Math.min(1, i / 7) * PI))], [d.cw * (0.3 - i * 0.012), 0.05, d.td * 0.28]);
      // She has been every colour there is.
      const hues = [0x9c2418, 0x3c8438, 0x3c3444, 0xd0c8b8, 0xc09c2c, 0x7c2c94, 0x2c68a8];
      for (let i = 0; i < 21; i++) { const y = 0.64 - Math.floor(i / 3) * 0.09, x = (i % 3) - 1; kk.hard(() => kk.put(up(kk), cone(0.055, 0.2 - 0.03 * Math.abs(x), 6), kk.mat(hues[i % 7], { roughness: 0.35 }, "scale"), [x * 0.11, y, d.td * 0.6], [PI / 2 - 0.5, 0, 0], [0.8, 1, 0.5])); }
      kk.pair((s) => hues.forEach((c, i) => kk.hard(() => kk.lump(up(kk), kk.mat(c, { roughness: 0.35 }, "scale"), [s * d.cw * (0.4 + 0.05 * Math.sin(i)), 0.64 - i * 0.035, -0.12 + i * 0.045], [0.055, 0.03, 0.04]))));
      A.tabard(kk, d, 0xc08828, 0.12, 0.05, -0.26);
      A.belt(kk, d, 0x4a2818, 0xe0b040);
    })(k, m);
    return P;
  }],
  // ---------------------------------------------------------------- water, snakes, horses, spiders
  [/^Ilsuiw$/, one(0x5c1c44, { ...WOMAN, skin: 0xa85c34, lower: "fish", hide: 0x4c9028, sleeves: false, midriff: true, trim: 0xe8b030, hair: 0x2c7a34, eye: 0x3c60c0 }, (k, d) => {
    A.curls(k, 0x2c7c38, 0.04, 0); A.long(k, 0x3c8c40, 0.72, { wide: 1.15 }); A.circlet(k, 0xe8b038, { gem: 0xe05c20 });
    // Gold down the front of it and along the hem, and a cloth round the hips to go with it.
    A.sash(k, d, 0xe8b030, [[-0.62, 0.57], [-0.3, 0.5], [0, 0.41]], 0.06); A.sash(k, d, 0xe8b030, [[0.62, 0.57], [0.3, 0.5], [0, 0.41]], 0.06); A.sash(k, d, 0xe8b030, [[0, 0.43], [0, 0.3]], 0.055);
    A.sash(k, d, 0xc88820, Array.from({ length: 21 }, (_, i): [number, number] => [-PI + (i / 20) * 2 * PI, 0.29]), 0.04, 0.014);
    A.kilt(k, d, 0x5c1c44, 0.2, 0xe8b030); A.sash(k, d, 0xe8b030, [[-0.7, 0.05], [-0.2, -0.02], [0.35, -0.12]], 0.055, 0.04);
    A.cuffs(k, 0xe8b030, 0.9, true); A.cuffs(k, 0xe8b030, 0.9, true, true);
  })],
  [/^Vashnia$/, one(0x2c5c9c, { ...WOMAN, bulk: 1, skin: 0x7a4824, lower: "snake", hide: 0xb0a890, trim: 0xd8dce4, hair: 0x1c1512, eye: 0xd0e8f0 }, (k, d) => {
    A.circlet(k, 0x2444c0, { metal: false });
    const r = k.mat(0x2444c0, {}, "cloth");
    k.pair((s) => k.chain(head(k), [s * 0.02, 0.1, 0.19], [0.5, s * 0.35, 0], 0.34, 0.026, 4, r, [0.1, 0, 0], 0.5));
    A.baldric(k, d, 0x1c2c6c, 0.06);
    k.pair((s) => k.hard(() => k.put(up(k), sph(1), k.metal(0xc8ccd8), [s * d.cw * 0.52, 0.6, 0], [0, 0, 0], [0.1, 0.07, 0.1])));
    k.P.tail.forEach((t, i) => { if (i < 5) k.lump(t, k.mat(0xb08a2c, {}, "scale"), [0, -0.12, -0.2], [0.9, 0.9, 0.85]); });
  })],
  [/^Nessos$/, one(0x50505a, { skin: 0x2c2a2e, dress: "armour", hat: "helmet", lower: "horse", hide: 0x3c3a40, trim: 0x84848e, plume: 0xb0201c, cape: 0x8a1814, bulk: 1.12, face: "blank", eye: 0xff5020, live: false }, (k) => {
    // Barding, for the rest.
    k.hard(() => { for (let i = 0; i < 5; i++) k.put(k.body, lathe("band", [[0.9, -1], [1.02, -0.85], [1.05, 0.2], [1, 0.95], [0.92, 1]]), k.metal(i % 2 ? 0x54545e : 0x6c6c78), [0, 0.83, 0.16 + i * 0.12], [PI / 2, 0, 0], [0.262, 0.075, 0.28]); });
  })],
  [/^Arachne$/, (k, m) => {
    k.colour = 0x6c4440;
    return C.spider(k, { rider: (kk) => {
      const own = kk.colour;
      kk.colour = 0xa8983c;
      figure(kk, { ...WOMAN, skin: 0xd0c088, lower: "none", seat: -0.22, dress: "tunic", sleeves: 0xb0a040, gloves: 0xd0c020, trim: 0x8c7c30, eye: 0xff3020, live: speaks(m) }, m.inv.weapon);
      if (!m.inv.weapon) { const p = A.palm(kk, 1, [0.35, 0, 0.5]); kk.hard(() => { kk.bone(p, [0, -0.6, 0], [0, 0.85, 0], 0.02, 0.024, kk.mat(0x8c9ca8, {}, "wood")); kk.put(p, octa(0.075), kk.glow(0x30d040, 0.8), [0, 0.93, 0]); }); }
      A.cap(kk, 0x5c3c58); A.long(kk, 0x644460, 0.62, { front: true, wide: 1.2 });
      kk.colour = own;
    } });
  }],
  // ---------------------------------------------------------------- the dead, and those who command them
  [/^Jory$/, one(0x2c2c32, { ...MAN, skin: 0xd8d0c8, trousers: 0x1c4c4c, sleeves: 0x34343c, boots: 0x5a2c1c, cape: 0x7a0c10, trim: 0x6a6a72, hair: 0x14161a, ears: "pointed", eye: 0xff2018, tusks: false, bulk: 0.98 }, (k, d) => {
    // White at the throat; the collar stands up, red inside.
    A.sash(k, d, 0xd8d8d8, [[0, 0.58], [0, 0.44], [0, 0.3]], 0.1);
    A.long(k, 0x14181c, 0.16);
    k.pair((s) => { for (let i = 0; i < 4; i++) k.hard(() => k.put(up(k), cone(0.07, 0.3, 4), k.mat(i % 2 ? 0x7a0c10 : 0x8c1216, { side: THREE.DoubleSide }, "cloth"), [s * (0.08 + i * 0.045), 0.74 - i * 0.015, 0.11 - i * 0.04], [0.12, 0, -s * (0.15 + i * 0.12)], [1, 1, 0.3])); });
    k.hard(() => k.pair((s) => k.put(head(k), cone(0.008, 0.03, 6), k.mat(0xf8f4e8, {}, "bone"), [s * 0.022, -0.105, -0.166], [PI, 0, 0])));
  })],
  [/^Khufu$/, one(0x8a7a5c, { rag: false, skin: 0x44444e, dress: "bare", face: "blank", eye: 0xff2818, bulk: 1.12, chest: 1.2, arms: 1.15, hands: 1.6, claws: true, live: false }, (k, d) => {
    A.nemes(k, 0xd8b030, 0x1c7c6c);
    A.baldric(k, d, 0x6a2498, 0.13); A.baldric(k, d, 0xe0b830, 0.06, -1);
    A.kilt(k, d, 0xd8b848, 0.34, 0x6a2498);
    A.tabard(k, d, 0x6a2498, 0.11, 0.05, -0.44);
    A.belt(k, d, 0xe0b030, 0x3060c0);
    A.cuffs(k, 0xe0b030, 1.15, true);
    // The crook.
    const p = A.palm(k, 0, [0.1, 0, 0]), g = k.metal(0xe8c030);
    k.hard(() => { k.bone(p, [0, -0.75, 0], [0, 0.7, 0], 0.018, 0.018, g); for (let i = 0; i < 5; i++) k.put(p, torus(0.024, 0.01), g, [0, 0.35 + i * 0.07, 0], [PI / 2, 0, 0]); for (let i = 0; i < 8; i++) { const a = i * 0.5, b = a + 0.5; k.bone(p, [0, 0.7 + Math.sin(a) * 0.1, -0.1 + Math.cos(a) * 0.1], [0, 0.7 + Math.sin(b) * 0.1, -0.1 + Math.cos(b) * 0.1], 0.018, 0.016, g); } });
  })],
  [/^Menkaure$/, one(0x8a8468, { rag: false, skin: 0x74746c, dress: "bare", face: "blank", eye: 0xff3020, cape: 0x2430a0, hat: "crown", bulk: 1.05, stoop: 0.08, live: false }, (k, d) => {
    A.kilt(k, d, 0xc8a02c, 0.42, 0x2c3cb0);
    A.tabard(k, d, 0x5c74c8, 0.13, 0.05, -0.5);
    A.sash(k, d, 0xe0b838, [[-1.1, 0.56], [-0.5, 0.44], [0, 0.4], [0.5, 0.44], [1.1, 0.56]], 0.1);
    A.jewel(k, d, 0xc02020, 0.42, 0.035); A.belt(k, d, 0xe0b838);
    const p = A.palm(k, 0), g = k.metal(0xe8c040);
    k.hard(() => k.put(p, lathe("goblet", [[0, -0.5], [0.5, -0.5], [0.42, -0.44], [0.1, -0.38], [0.1, -0.1], [0.3, 0.0], [0.56, 0.22], [0.62, 0.5], [0.56, 0.5], [0.46, 0.2], [0, 0.06]]), g, [0, 0.06, -0.02], [0, 0, 0], [0.13, 0.24, 0.13]));
  })],
  [/^Nobody$/, (k) => {
    k.colour = 0x8c8c80;
    const P = figure(k, { skin: 0x8c8c80, dress: "bones", face: "skull", eye: 0x40b0ff, bulk: 1.1, arms: 1.15 });
    // More bones than one needs, and what is left of everybody they were.
    for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1, y = 0.1 + i * 0.06; k.bone(up(k), [s * 0.1, y, 0.02], [s * (0.26 + 0.05 * (i % 3)), y + 0.1 * Math.sin(i * 2), 0.06 - 0.08 * Math.cos(i * 3)], 0.02, 0.016, k.mat(0x7c7c70, {}, "bone")); }
    for (let i = 0; i < 3; i++) { const s = i - 1, j = k.joint(up(k), [s * 0.24, 0.28 + (i === 1 ? -0.16 : 0.2), 0.14], [0.2, PI + s * 0.5, 0]); k.lump(j, k.mat(0x84847a, {}, "bone"), [0, 0, 0], [0.075, 0.08, 0.085]); k.pair((t) => k.dig(j, [t * 0.03, 0.005, -0.08], 0.02)); }
    const g: Heat = [0x58c098, 0x14684a, 0x041c14], b: Heat = [0x5c9cd0, 0x184488, 0x061430];
    for (let i = 0; i < 14; i++) { const s = i % 2 ? 1 : -1, y = 0.05 + Math.floor(i / 2) * 0.24; flame(k, k.body, [s * (0.16 + 0.16 * Math.abs(Math.sin(i * 1.3))), y, 0.26 + 0.05 * (i % 3)], 0.75, 0.4, i % 4 > 1 ? b : g, [0.15, 0, -s * 0.5], i & 7); }
    blaze(k, k.body, [0, 0, 0.1], 0.4, 0.4, g, 8);
    return P;
  }],
  [/^Murray$/, (k) => { k.colour = 0xc8bca0; const P = C.skull(k), B = k.body; corona(k, B, 0.36, 0.22, heat(0xe81c10), 22, 0.5, 0.6, true); return P; }],
  [/^Mennas$/, one(0xc8c4b8, { skin: 0x100e14, face: "blank", eye: 0xf8f4e0, dress: "armour", wings: "feather", web: 0xe8e8ec, span: 1.7, trim: 0xd0a038, trousers: 0x8a8478, bulk: 1.2, chest: 1.2, live: false }, (k, d) => {
    A.hood(k, 0x24222a);
    A.tabard(k, d, 0xa81c18, 0.22, 0.5, -0.66);
    k.hard(() => { for (const [y, w, t] of [[0.3, 0.14, 0.035], [0.3, 0.035, 0.22]] as const) k.put(up(k), box(w, t, 0.016), k.mat(0xe8e4d8, {}, "cloth"), [0, y, -d.td * 0.74]); k.pair((s) => k.put(up(k), sph(1), k.metal(0xd0a038), [s * d.cw * 0.54, 0.63, 0], [0, 0, 0], [0.16, 0.1, 0.16])); });
    A.belt(k, d, 0x5a3c1c, 0xe0b040);
  })],
  // ---------------------------------------------------------------- things that aren't people
  [/^Azrael$/, one(0xa81c10, { dress: "bare", lower: "none", bulk: 1.28, chest: 1.35, waist: 0.75, arms: 1.15, hands: 1.6, jaw: 1.35, eye: 0xffe040, hair: 0x1c1210 }, (k, d) => {
    k.hide = "skin";
    A.long(k, 0x1c1210, 0.3);
    k.lump(head(k), k.mat(0xe08a20, { emissive: 0xc05010, emissiveIntensity: 0.5 }, "skin"), [0, 0.03, -0.1], [0.085, 0.09, 0.07]);
    k.bone(k.body, [0, 0.84, 0], [0, 0.45, 0.02], d.tw * 0.42, 0.12, k.mat(0xc83010, { emissive: 0xa02008, emissiveIntensity: 0.5 }, "skin"));
    for (let i = 0; i < 14; i++) { const a = i * 0.449, r = 0.2 + 0.06 * (i % 2); flame(k, k.body, [Math.sin(a) * r, 0.25 + 0.12 * (i % 3), Math.cos(a) * r], 0.55, 0.26, FIRE, [Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.25], i & 7); }
    blaze(k, k.body, [0, 0.12, 0], 0.7, 0.28, FIRE, 7);
    A.burning(k, 1, FIRE, 1.7); A.burning(k, 0, heat(0xe8407c), 1.5);
    k.P.floats = true;
  })],
  [/^Mara$/, one(0xeca428, { skin: 0x587c38, dress: "armour", face: "troll", tusks: true, fourArms: true, sleeves: false, hat: "crown", trim: 0xf0c040, boots: 0xa86418, bulk: 1.5, chest: 1.2, waist: 0.95, leg: 0.66, arms: 1.1, hands: 1.7, feet: 1.5, head: 1.05, ears: "pointed", eye: 0xff3018 }, (k, d) => {
    k.hard(() => k.pair((s) => { for (let i = 0; i < 2; i++) k.put(up(k), cone(0.06, 0.24, 8), k.metal(0xe8b038), [s * (d.cw * 0.54 + i * 0.07), 0.74 - i * 0.06, 0], [0, 0, -s * (0.3 + i * 0.45)]); }));
    A.kilt(k, d, 0xa8641c, 0.34, 0xf0c040, 1.02); A.belt(k, d, 0x7a3c14, 0xf0c850, 0.1); A.jewel(k, d, 0xc02018, 0.42, 0.045);
    A.cuffs(k, 0xe0a030, 1.4, true);
    A.spread(k, 0.75, 0.7);
  })],
  [/^Ignacio$/, one(0x18151a, { skin: 0xb03a28, face: "skull", dress: "bare", lower: "snake", hide: 0x7a1c14, bulk: 1.3, chest: 1.35, waist: 0.78, arms: 1.2, hands: 1.7, stoop: 0.2, jaw: 1.4, eye: 0x08c010, claws: true, cape: 0x18151a }, (k) => A.hood(k, 0x1c181e, { point: 0.16 }))],
  [/^Amaemon$/, one(0x7c2458, { rag: false, dress: "bare", bulk: 1.15, chest: 1.4, waist: 0.68, arms: 1.35, fore: 1.3, hands: 1.8, feet: 1.6, leg: 0.76, stoop: 0.22, head: 1.1, jaw: 1.35, claws: true, horns: "bull", eye: 0x70ff30 }, (k, d) => {
    A.belt(k, d, 0x5ca82c, undefined, 0.06); A.tabard(k, d, 0x4c3c10, 0.2, 0.05, -0.42);
    // A scorpion's tail, with what makes it one.
    const m = k.mat(0x7c2458), e = k.chain(k.body, [0, d.hip, 0.14], [0.5, 0, 0], 1.3, 0.1, 8, m, [-0.38, 0, 0], 0.45);
    k.lump(e, k.mat(0x5ca82c, { emissive: 0x408010, emissiveIntensity: 0.4 }, "skin"), [0, 0, 0.16], 0.08);
    k.put(e, cone(0.034, 0.17, 8), k.mat(0xa0e040, { emissive: 0x60a020, emissiveIntensity: 0.5 }, "bone"), [0, 0.02, 0.27], [PI / 2 - 0.4, 0, 0]);
  })],
  [/^Vv$/, (k, m) => {
    k.colour = 0x54605a;
    const P = figure(k, { live: speaks(m), dress: "bare", stone: true, face: "blank", bulk: 1.4, chest: 1.3, waist: 0.85, arms: 1.3, hands: 1.7, feet: 1.5, leg: 0.66, stoop: 0.32, eye: 0x70ff30 }), st = [k.mat(0x606c64, {}, "stone"), k.mat(0x3c4640, {}, "stone")];
    for (let i = 0; i < 12; i++) { const a = i * 2.4; k.put(up(k), rock(i % 4), st[i % 2], [Math.sin(a) * 0.3, 0.3 + 0.035 * i, 0.06 + Math.cos(a) * 0.13], [i, i * 2, 0], 0.1 + 0.04 * (i % 3)); }
    k.hard(() => k.put(head(k), cone(0.07, 0.2, 5), st[0], [0.03, 0.2, 0.03], [0.3, 0, -0.2]));
    const L = (i: number) => k.P.arms[i].userData.limb as { fore: THREE.Object3D; lower: THREE.Vector3 };
    for (let i = 0; i < 9; i++) { const t = i / 8, f = L(1); flame(k, f.fore, [f.lower.x * t * 1.25, f.lower.y * t * 1.25 + 0.04, f.lower.z * t * 1.25], 0.34 + 0.16 * (i % 2), 0.2, FIRE, [0.3 * Math.sin(i * 2), i, 0.3 * Math.cos(i * 2)], i & 7); }
    const ice = k.mat(0x8cd4f0, { emissive: 0x2c80b8, emissiveIntensity: 0.35, roughness: 0.06 }, "glass"), f = L(0);
    k.hard(() => { for (let i = 0; i < 9; i++) { const t = i / 8, a = i * 2.4; k.put(f.fore, octa(1), ice, [f.lower.x * t * 1.5 + Math.sin(a) * 0.05, f.lower.y * t * 1.6, f.lower.z * t * 1.4 + Math.cos(a) * 0.05], [0.3 * Math.sin(a), 0, 0.3 * Math.cos(a)], [0.1, 0.34 - 0.1 * Math.abs(t - 0.6), 0.1]); } });
    return P;
  }],
  [/^Roxanne$/, (k, m) => {
    k.colour = 0x344c9c;
    const P = figure(k, { ...WOMAN, live: speaks(m), dress: "robe", stone: true, skin: 0x4460b4, trim: 0x2c4084, seat: 0.18, arms: 1.1, eye: 0xa8c8ff, bulk: 0.92 });
    A.hood(k, 0x3c58a8);
    k.hard(() => { k.put(k.body, box(1.15, 0.1, 0.85), k.mat(0x6c6c70, {}, "stone"), [0, 0.05, 0]); k.put(k.body, box(0.95, 0.09, 0.68), k.mat(0x84848a, {}, "stone"), [0, 0.14, 0]); });
    return P;
  }],
  [/^Dissolution$/, (k) => heap(k, 0xd8407c, 0x6a3c9c, { w: 0.56, h: 1.05, drips: 17, holes: true })],
  [/^(the )?Royal Jelly$/i, (k) => {
    const P = heap(k, 0xf0a418, 0xd06008, { w: 0.34, h: 1.5, drips: 8, clear: 0.8, column: true });
    k.hard(() => { k.lump(k.body, k.mat(0x8a2c04, { emissive: 0x6a1c00, emissiveIntensity: 0.5 }, "slime"), [0, 0.95, 0.02], [0.14, 0.17, 0.13]); k.lump(k.body, k.mat(0xfff4c0, { roughness: 0.02 }, "glass"), [0.1, 1.12, -0.2], [0.045, 0.13, 0.02], [0.25, -0.3, 0.2]); });
    return P;
  }],
  [/^Prince Ribbit$/, (k) => { k.colour = 0x3a9420; return C.frog(k, { crown: true }); }],
  [/^Natasha$/, (k) => {
    const P = C.cat(k), w = k.mat(0xe8e4e4, {}, "fur");
    k.lump(k.body, w, [0, 0.43, -0.42], [0.085, 0.13, 0.075]);
    for (const l of P.legs) k.lump(l, w, [0, -0.36, -0.03], [0.052, 0.05, 0.075]);
    return P;
  }],
  [/^Aizul$/, (k) => {
    const P = C.snake(k, { hood: true }), red = k.mat(0xa01410, {}, "scale"), gold = k.metal(0xe0a020);
    // Her hood is as wide as a door, and edged with gold.
    k.lump(k.body, red, [0, 0.74, -0.6], [0.56, 0.48, 0.06], [0.08, 0, 0]);
    k.lump(k.body, k.mat(0xc89830, {}, "scale"), [0, 0.6, -0.69], [0.15, 0.42, 0.03], [0.08, 0, 0]);
    k.hard(() => { for (let i = 0; i < 15; i++) { const a = -2.25 + i * 0.3214, x = Math.sin(a), y = Math.cos(a); k.put(k.body, cone(0.03, 0.13, 6), gold, [x * 0.56, 0.74 + y * 0.48, -0.6 + y * 0.03], [0, 0, -a], [1, 1, 0.6]); } for (let i = 0; i < 18; i++) { const s = i % 2 ? 1 : -1, r = Math.floor(i / 2); k.put(k.body, octa(0.022), gold, [s * (0.22 + 0.1 * (r % 3)), 0.56 + Math.floor(r / 3) * 0.16, -0.672 + 0.03 * (r % 3) * 0.6], [0, 0, 0], [1, 1.6, 0.4]); } });
    return P;
  }],
  [/^Erica$/, (k) => {
    const P = C.octopus(k), gold = k.metal(0xe8a830);
    k.hard(() => { const c = k.joint(k.body, [0, 1.2, -0.03], [-0.45, 0, 0]); c.scale.setScalar(1.35); crown(k, c, 0); });
    // Her sword burns, and she holds it up.
    const a = k.joint(k.body, [0.2, 0.45, -0.05]), skin = hide(k);
    P.sway.push(...limb(k, a, { pts: [[0, 0, 0], [0.35, 0.1, -0.1], [0.6, 0.5, -0.15], [0.62, 0.78, -0.2]], r: 0.12, sides: 6, steps: 6, curl: [-1, 0, 0], coil: 0.07, turns: 0.5, fat: 0.4, joints: 2 }, skin));
    const g = k.joint(a, [0.6, 0.8, -0.2], [0.1, 0, -0.22]), steel = k.metal(0xe0d8c8), all = (x: THREE.Object3D) => { x.userData.detached = true; };
    k.hard(() => { all(k.bone(g, [0, -0.14, 0], [0, 0.06, 0], 0.02, 0.02, gold)); all(k.put(g, box(0.2, 0.03, 0.05), gold, [0, 0.07, 0])); all(k.put(g, sheet("sabre", [[-0.035, 0], [0.035, 0], [0.05, 0.3], [0.03, 0.55], [-0.04, 0.74], [-0.02, 0.5], [-0.03, 0.25]]), steel, [0, 0.08, -0.008])); });
    for (let i = 0; i < 6; i++) flame(k, g, [0.02 * Math.sin(i * 2), 0.12 + i * 0.1, 0], 0.24, 0.13, FIRE, [0.2 * Math.sin(i), 0, 0.25 * Math.cos(i * 2)], i);
    return P;
  }],
  [/^Mlioglotl$/, (k) => {
    // Nearly all of it is mouth.
    k.colour = 0x4c2a9c;
    k.hide = "slime";
    const B = k.body, skin = k.mat(0x5430a8, { roughness: 0.3 }), lip = k.mat(0x8c50b8, { roughness: 0.25 }), raw = k.mat(0x1c4858, { roughness: 0.2 }), tooth = k.mat(0xe8e4d4, { roughness: 0.3 }, "bone"), leg = hide(k, { back: 0x6a4434, light: 0xb08868, deep: 0x1c100c, under: 0xa07858 });
    k.lump(B, skin, [0, 0.95, 0.12], [0.6, 0.62, 0.56]); k.lump(B, skin, [0.12, 1.28, -0.06], [0.36, 0.32, 0.38]); k.lump(B, skin, [0, 0.55, 0.0], [0.5, 0.26, 0.46]);
    k.put(B, torus(1, 0.16), lip, [0, 0.8, -0.4], [0.1, 0, 0], [0.42, 0.36, 0.42]);
    k.dig(B, [0, 0.8, -0.52], [0.38, 0.32, 0.4]);
    k.hard(() => { k.lump(B, raw, [0, 0.78, -0.16], [0.34, 0.28, 0.1]); k.lump(B, k.mat(0x9c3458, { roughness: 0.2 }, "slime"), [0, 0.62, -0.34], [0.15, 0.06, 0.2], [0.2, 0, 0]); for (let i = 0; i < 22; i++) { const a = i * 0.2856, x = Math.sin(a), y = Math.cos(a), l = 0.15 + 0.07 * (i % 3); k.put(B, cone(0.038, l, 8), tooth, [x * 0.35, 0.8 + y * 0.3, -0.5 + 0.03 * y], [0, 0, PI - a + (i % 2 ? 0.15 : -0.1)]); } });
    bigEye(k, B, [0.2, 1.36, -0.36], 0.14, 0xe030d8, [-0.1, -0.2, 0], { white: true, glow: 0.4 });
    k.put(B, torus(0.14, 0.04), lip, [0.2, 1.36, -0.37], [-0.1, -0.2, 0]);
    for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, z = -0.28 + Math.floor(i / 2) * 0.32; k.P.legs.push(limb(k, B, { pts: [[s * 0.4, 0.6, z], [s * 0.82, 0.72, z - 0.04], [s * 0.98, 0.3, z - 0.1], [s * 1.02, 0.04, z - 0.16]], r: 0.11, sides: 6, steps: 7, curl: [s, 0.6, -0.3], coil: 0.05, turns: 0.3 }, leg)[0]); }
    k.pair((s) => k.P.sway.push(...limb(k, B, { pts: [[s * 0.4, 1.2, 0.3], [s * 0.85, 1.5, 0.35], [s * 1.05, 1.95, 0.2], [s * 0.8, 2.2, 0.05]], r: 0.13, steps: 8, curl: [-s, -0.5, 0], coil: 0.09, turns: 0.9, joints: 3 }, leg)));
    return k.finish(1.75);
  }],
  [/^Grinder$/, one(0x44305c, { skin: 0x68605a, face: "troll", ears: "pointed", head: 1.7, bulk: 0.8, leg: 0.45, arms: 1.15, stoop: 0.24, hands: 1.7, feet: 1.6, waist: 1.02, dress: "tunic", sleeves: 0x4c3868, trousers: 0x3a2850, boots: 0x4c3064, apron: 0x7a5038, tusks: true, eye: 0xff2010 }, (k, d) => {
    A.hood(k, 0x503870);
    k.hard(() => { for (let i = 0; i < 6; i++) k.lump(up(k), k.mat(0x8a1410, { roughness: 0.2 }, "slime"), [Math.sin(i * 2.4) * 0.07, 0.36 - i * 0.07, -d.td * 0.5 - 0.075], [0.03 + 0.012 * (i % 3), 0.035, 0.012]); });
    // What she works with.
    if (!k.P.arms[1].userData.grip) { const p = A.palm(k, 1, [-1.1, 0, 0]); k.hard(() => { k.bone(p, [0, -0.08, 0], [0, 0.08, 0], 0.022, 0.022, k.mat(0x4a3018, {}, "wood")); k.put(p, sheet("cleaver", [[-0.04, 0], [0.05, 0], [0.07, 0.28], [0.03, 0.36], [-0.04, 0.3]]), k.metal(0xc0d0dc), [0, 0.08, -0.01]); k.lump(p, k.mat(0x9c1410, { roughness: 0.2 }, "slime"), [0.03, 0.32, 0], [0.04, 0.07, 0.016]); }); }
  })],
  [/^Nellie$/, (k) => { k.colour = 0xb4505c; return C.maw(k); }],
  [/^Gastronok$/, (k) => {
    k.colour = 0x74728c;
    const P = C.slug(k), B = k.body, blue = k.mat(0x2058a0, { side: THREE.DoubleSide }, "cloth"), white = k.mat(0xe4e2ea, {}, "hair");
    P.sway.slice(0, 2).forEach((e, i) => { const s = i ? 1 : -1; k.hard(() => { k.lump(e, k.mat(0x28c040, { roughness: 0.08, emissive: 0x107020, emissiveIntensity: 0.4 }, "glass"), [s * 0.06, 0.235, -0.065], 0.062); k.lump(e, k.mat(0x0c0c0c, { roughness: 0.1 }, "glass"), [s * 0.06, 0.24, -0.11], 0.03); }); k.bone(e, [0, 0.02, 0], [s * 0.058, 0.19, -0.062], 0.036, 0.03, k.main); });
    // A hat between the eyes; whiskers, as befits one of his standing.
    const h = k.joint(B, [0, 0.545, -0.5], [0.05, 0, 0.1]);
    k.put(h, lathe("brim", [[0.14, 0.03], [0.17, 0.0], [0.22, -0.012], [0.27, -0.004], [0.31, 0.018], [0.312, 0.026], [0.27, 0.01], [0.2, 0.004], [0.14, 0.04]]), blue, [0, 0, 0], [0, 0, 0], 0.82);
    k.bone(h, [0, 0, 0], [0.01, 0.14, 0.03], 0.13, 0.085, blue); k.bone(h, [0.01, 0.14, 0.03], [0.04, 0.3, 0.1], 0.085, 0.03, blue); k.bone(h, [0.04, 0.3, 0.1], [0.12, 0.33, 0.16], 0.03, 0.01, blue);
    k.pair((s) => { k.bone(B, [s * 0.01, 0.4, -0.665], [s * 0.12, 0.39, -0.64], 0.03, 0.03, white); k.bone(B, [s * 0.12, 0.39, -0.64], [s * 0.2, 0.3, -0.6], 0.03, 0.008, white); });
    for (let i = 0; i < 5; i++) k.chain(B, [(i - 2) * 0.035, 0.37, -0.645], [PI / 2 + 0.1, -(i - 2) * 0.08, 0], 0.27 - Math.abs(i - 2) * 0.04, 0.034, 3, white, [0, 0, 0], 0.25);
    k.lump(B, k.mat(0x9c7c50, {}, "slime"), [0, 0.16, -0.36], [0.15, 0.17, 0.2]);
    return k.finish(1.2);
  }],
  // ---------------------------------------------------------------- dragons
  [/^Xtahua$/, (k, m) => wyrm(k, 0xa82418, 0x6a2070, { wings: 0x3c1c50, eye: 0xffe880, live: speaks(m) })],
  [/^Serpent of Hell$/, (k, m) => {
    const [b, u] = ({ COCYTUS: [0x2c64b0, 0x90c0e0], DIS: [0x6c686a, 0x7a2c20], TARTARUS: [0x44286a, 0x1c7a50] } as Record<string, [number, number]>)[m.def.id?.split("_").pop() ?? ""] ?? [0xb02c10, 0xd09028];
    return wyrm(k, b, u, { heads: 3, wings: shade(b, 0.55), eye: 0xffb030 });
  }],
  [/^Bai Suzhen$/, (k, m) => {
    if (m.def.shape !== "snake") return one(0xdcd4e0, { skin: 0x2c74a4, face: "dragon", dress: "robe", bulk: 0.96, waist: 0.78, sleeves: 0xd89cb8, trim: 0xd08c28, wings: "bat", web: 0x24489c, span: 1.2, claws: true, hands: 1.3, eye: 0x50ff90 }, (kk, d) => {
      const w = kk.mat(0xe8e4dc, {}, "bone"), h = head(kk);
      kk.hard(() => kk.pair((s) => { kk.bone(h, [s * 0.06, 0.12, 0], [s * 0.11, 0.3, 0.05], 0.02, 0.015, w); kk.bone(h, [s * 0.11, 0.3, 0.05], [s * 0.17, 0.42, 0.02], 0.015, 0.005, w); kk.bone(h, [s * 0.1, 0.25, 0.04], [s * 0.2, 0.3, -0.02], 0.014, 0.005, w); }));
      A.sash(kk, d, 0xd08c28, [[-1.4, 0.09], [0, 0.07], [1.4, 0.09]], 0.11);
      kk.pair((s) => A.sash(kk, d, 0xd08c28, [[s * 0.14, 0.05], [s * 0.16, -0.15], [s * 0.2, -0.45]], 0.07, 0.03));
      kk.pair((s) => A.sash(kk, d, 0xd080a8, [[s * 0.75, 0.57], [s * 0.36, 0.42], [0, 0.26]], 0.07, 0.012));
    })(k, m);
    k.colour = 0x2c70b4;
    const P = C.snake(k, { horns: true }), gold = k.mat(0xc8641c, {}, "hair"), claw = k.mat(0xe8e4d8, {}, "bone"), skin = k.mat(0x2c70b4, {}, "scale");
    // Long and wingless, with a burning mane and four short legs.
    P.tail.forEach((g, i) => { if (i < P.tail.length - 1) for (let j = 0; j < 2; j++) k.put(g, cone(0.3, 1.3, 6), gold, [0, 1.1, -0.35 + j * 0.7], [0.7, 0, 0], [0.5, 1, 1]); });
    for (const i of [3, 10]) { const g = P.tail[i], at = g?.position; if (!at) continue; k.pair((s) => { const l = k.joint(k.body, [s * 0.1, at.y, at.z]); k.bone(l, [0, 0, 0], [s * 0.16, 0.04, 0.06], 0.075, 0.055, skin); k.bone(l, [s * 0.16, 0.04, 0.06], [s * 0.2, 0.04 - at.y, -0.06], 0.055, 0.034, skin); for (let j = -1; j <= 1; j++) k.bone(l, [s * 0.2, 0.04 - at.y, -0.06], [s * 0.2 + j * 0.05, 0.015 - at.y, -0.17], 0.022, 0.006, claw); }); }
    return P;
  }],
];

/** Somebody of that name, or nothing if it isn't anybody. */
export const unique = (m: Monster): ((k: Kit, m: Monster) => Parts) | undefined => (m.def.unique ? UNIQUES.find(([re]) => re.test(m.def.name))?.[1] : undefined);
