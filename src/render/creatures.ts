// Models for everything that isn't built like a person. Each function shapes one family of creatures; small differences within a
// family (a crocodile's snout, an iguana's crest) are options. `monsters.ts` decides which creature gets which.
import * as THREE from "three";
import type { Item } from "../game/items";
import { Kit, type Parts, type V3, box, cone, cyl, dome, lathe, ico, leaf, leaflet, mix, octa, patch, plume, prism, rock, shade, sheet, sph, torus } from "./bodykit";
import { Face } from "./face";
import { FIRE, type Heat, ball, blaze, bolts, corona, flame, heat, rays } from "./fire";
import { type Hide, bigEye, hide, lids, limb, sack } from "./limbs";
import { bareWeapon } from "./weapons";

const PI = Math.PI;

// ---------------------------------------------------------------- mammals

interface BeastOpts {
  len?: number; girth?: number; leg?: number; legR?: number;
  /** Head position relative to the shoulders: up and forward. */
  neck?: [number, number]; neckR?: number;
  /** Size of the head, and how much heavier the shoulders are than the loins. */
  head?: number; front?: number;
  coat?: THREE.Material; limbs?: THREE.Material; hump?: number; claws?: THREE.Material;
}

/** Torso, four legs and a neck; returns the joint at the end of the neck for the head. */
function beast(k: Kit, o: BeastOpts): THREE.Group {
  const L = o.len ?? 1, g = o.girth ?? 0.24, leg = o.leg ?? 0.5, coat = o.coat ?? k.main, limbs = o.limbs ?? coat, y = leg + g * 0.7;
  const [ny, nz] = o.neck ?? [0.2, 0.25], r = o.legR ?? 0.07, nr = (o.neckR ?? g * 0.75) * 1.12, f = o.front ?? 1.2, loins = 2 - f;
  k.lump(k.body, coat, [0, y - g * 0.04, -L * 0.28], [g * 0.94 * f, g * 1.1 * f, g * 1.25 * f]);
  k.lump(k.body, coat, [0, y + g * 0.03, L * 0.3], [g * 0.9, g, g * 1.12]);
  k.lump(k.body, coat, [0, y + g * 0.04, 0], [g * 0.88 * loins, g * 0.92 * loins, L * 0.48]);
  // The ridge of the back, and the breast.
  k.bone(k.body, [0, y + g * 0.78 * f, -L * 0.28], [0, y + g * 0.7, L * 0.32], g * 0.34, g * 0.24, coat);
  k.lump(k.body, coat, [0, y - g * 0.25, -L * 0.3 - g * 0.75], [g * 0.66 * f, g * 0.72 * f, g * 0.55]);
  if (o.hump) k.lump(k.body, coat, [0, y + g * 0.6, -L * 0.22], [g * 0.72, g * o.hump, L * 0.3]);
  // Diagonal pairs step together.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.leg(sx * (g * (sz < 0 ? f : 1) - r * 0.9), leg, sz * L * 0.33, leg, r * (sz < 0 ? 0.5 + f * 0.6 : 1), limbs, o.claws ?? k.mat(0x241c16, { roughness: 0.4 }, "bone"));
  k.bone(k.body, [0, y + g * 0.2, -L * 0.3], [0, y + ny, -L * 0.36 - nz], nr * 1.12, nr * 0.8, coat);
  const h = k.joint(k.body, [0, y + ny, -L * 0.36 - nz]);
  h.scale.setScalar(o.head ?? 1.3);
  return h;
}

function rump(o: { len?: number; girth?: number; leg?: number }): V3 {
  const g = o.girth ?? 0.24;
  return [0, (o.leg ?? 0.5) + g, (o.len ?? 1) * 0.3 + g * 0.75];
}

const ivory = (k: Kit) => k.mat(0xf0e6cc, { roughness: 0.3 }, "bone");
const wet = (k: Kit, c = 0x14100e) => k.mat(c, { roughness: 0.18 }, "leather");
/** Teeth along both edges of a jaw, from the front to the back. */
function teeth(k: Kit, p: THREE.Object3D, n: number, a: V3, b: V3, len: number, up = false): void {
  for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0, l = len * 1.35 * (i === 0 ? 1.6 : 0.8 + 0.25 * (i % 2)); k.pair((s) => k.put(p, cone(1, 1, 5), ivory(k), [s * (a[0] + (b[0] - a[0]) * t), a[1] + (b[1] - a[1]) * t + (up ? l : -l) * 0.4, a[2] + (b[2] - a[2]) * t], [up ? 0 : PI, 0, 0], [len * 0.32, l, len * 0.32])); }
}
/** An ear like a leaf, with a hollow. */
function ear(k: Kit, h: THREE.Object3D, at: V3, w: number, len: number, rot: V3, m: THREE.Material = k.main): void {
  k.put(h, cone(w, len, 16), m, at, rot, [1, 1, 0.42]);
  const j = k.joint(h, at);
  j.rotation.set(...rot);
  k.hard(() => k.put(j, cone(w * 0.66, len * 0.75, 12), k.mat(mix(shade(k.colour, 0.7), 0x9a5a50, 0.5), {}, "skin"), [0, -len * 0.05, -w * 0.2], [0, 0, 0], [1, 1, 0.35]));
}
/** Long tufts that lie on one another. */
function tufts(k: Kit, p: THREE.Object3D, m: THREE.Material, n: number, at: (t: number, i: number) => [V3, V3], r: number): void {
  for (let i = 0; i < n; i++) { const [a, b] = at(i / Math.max(1, n - 1), i); k.bone(p, a, b, r, r * 0.22, m); }
}
/** Flames that lick up from a back. */
function flames(k: Kit, p: THREE.Object3D, n: number, at: (t: number) => V3, size: number): void {
  for (let i = 0; i < n * 2; i++) {
    const [x, y, z] = at(i / (n * 2 - 1)), q = size * (1 + 0.5 * Math.sin(i * 2.7)), side = Math.sin(i * 4.1) * size * 0.4, a: V3 = [x + side * 0.5, y - size * 0.15, z], b: V3 = [x + side, y + q * 0.5, z + q * 0.15], c: V3 = [x + side * 0.7, y + q * 1.25, z + q * 0.6];
    k.bone(p, a, b, size * 0.28, size * 0.24, fire(k, 0xff5a14, 0.65));
    k.bone(p, b, c, size * 0.24, 0.006, fire(k, 0xff5a14, 0.65));
    if (i % 2) { k.bone(p, a, b, size * 0.17, size * 0.12, fire(k, 0xffc850, 0.9)); k.bone(p, b, [c[0], (b[1] + c[1]) / 2, (b[2] + c[2]) / 2], size * 0.12, 0.005, fire(k, 0xffc850, 0.9)); }
  }
}
/** Tongues of flame melt into one another. */
const fire = (k: Kit, c: number, opacity: number) => k.mat(c, { emissive: c, emissiveIntensity: 1.2, transparent: true, opacity, depthWrite: false, envMapIntensity: 0.1, roughness: 1 }, "slime");

export function canine(k: Kit, o: { fire?: boolean; mane?: boolean; eyes?: number } = {}): Parts {
  k.hide = "fur";
  k.along = true;
  const b = { len: 1.05, girth: 0.195, leg: 0.5, legR: 0.058, neck: [0.2, 0.2] as [number, number], neckR: 0.15, head: 1.5, front: 1.32 }, h = beast(k, b), y = 0.64;
  h.userData.fine = 1.2;
  const pale = k.mat(mix(k.colour, 0xe8dcc8, 0.4));
  k.lump(h, k.main, [0, 0.03, -0.03], [0.118, 0.108, 0.145]);
  k.lump(h, k.main, [0, -0.015, -0.11], [0.086, 0.074, 0.1]);
  // Cheeks with long hair, a bridge, and lips that don't quite close.
  k.pair((s) => {
    k.bone(h, [s * 0.08, 0.01, -0.06], [s * 0.145, -0.09, 0.07], 0.05, 0.012, k.main);
    k.bone(h, [s * 0.07, 0.05, -0.02], [s * 0.15, -0.02, 0.1], 0.05, 0.012, k.main);
    k.bone(h, [s * 0.025, 0.07, -0.155], [s * 0.08, 0.082, -0.08], 0.018, 0.022, k.main);
    k.dig(h, [s * 0.068, 0.046, -0.15], [0.026, 0.02, 0.026]);
    ear(k, h, [s * 0.078, 0.175, 0.015], 0.052, 0.18, [0.1, -s * 0.25, -s * 0.14]);
  });
  k.bone(h, [0, 0.015, -0.14], [0, -0.028, -0.34], 0.056, 0.036, k.main);
  k.lump(h, pale, [0, -0.045, -0.26], [0.044, 0.026, 0.1]);
  k.hard(() => k.lump(h, wet(k), [0, -0.012, -0.372], [0.026, 0.021, 0.02]));
  k.bone(h, [0, -0.07, -0.12], [0, -0.092, -0.32], 0.036, 0.02, pale);
  k.hard(() => k.lump(h, k.mat(0xa8404a, { roughness: 0.3 }, "skin"), [0, -0.066, -0.27], [0.02, 0.006, 0.07], [0.08, 0, 0]));
  teeth(k, h, 4, [0.024, -0.058, -0.345], [0.036, -0.056, -0.24], 0.026);
  teeth(k, h, 3, [0.018, -0.078, -0.325], [0.027, -0.076, -0.25], 0.02, true);
  k.eyes(h, 0.048, -0.13, 0.062, 0.021, o.eyes ?? 0xd89028);
  // A ruff; wargs and worse have a mane down to the tail.
  const dark = k.mat(shade(k.colour, o.mane ? 0.5 : 0.78));
  tufts(k, k.body, dark, 9, (t) => [[0, y + 0.32 - t * 0.1, -0.5 + t * 0.2], [Math.sin(t * 17) * 0.05, y + 0.36 - t * 0.12, -0.32 + t * 0.22]], 0.045);
  k.pair((s) => tufts(k, k.body, k.main, 4, (t) => [[s * 0.07, y + 0.24 - t * 0.2, -0.56 + t * 0.04], [s * 0.15, y + 0.1 - t * 0.2, -0.42 + t * 0.04]], 0.055));
  if (o.mane) tufts(k, k.body, dark, 12, (t) => [[0, y + 0.18, -0.3 + t * 0.7], [Math.sin(t * 23) * 0.06, y + 0.28 - t * 0.05, -0.16 + t * 0.72]], 0.045);
  const end = k.chain(k.body, rump(b), [0.55, 0, 0], 0.52, 0.062, 4, k.main, [-0.22, 0, 0], 0.75);
  k.bone(end, [0, 0, 0.08], [0, 0.0, 0.24], 0.05, 0.008, dark);
  if (o.fire) flames(k, k.body, 8, (t) => [0, 0.86 - t * 0.04, -0.45 + t * 0.85], 0.17);
  return k.finish(1.15);
}

export function cat(k: Kit, o: { tails?: number; live?: boolean } = {}): Parts {
  k.hide = "fur";
  k.along = true;
  const b = { len: 0.85, girth: 0.145, leg: 0.4, legR: 0.046, neck: [0.2, 0.12] as [number, number], head: o.live ? 1.3 : 1.35 }, h = beast(k, b), pale = k.pale;
  h.userData.fine = 1.2;
  k.lump(h, k.main, [0, 0.025, -0.02], [0.135, 0.125, 0.13]);
  k.pair((s) => {
    k.lump(h, k.main, [s * 0.072, -0.028, -0.06], [0.056, 0.05, 0.06]);
    k.lump(h, pale, [s * 0.024, -0.034, -0.152], [0.034, 0.027, 0.032]);
    k.dig(h, [s * 0.054, 0.045, -0.15], [0.032, 0.026, 0.026]);
    ear(k, h, [s * 0.08, 0.155, -0.01], 0.052, 0.13, [0.05, -s * 0.2, -s * 0.2]);
    k.hard(() => { for (let i = 0; i < 3; i++) k.bone(h, [s * 0.04, -0.028 - i * 0.008, -0.175], [s * 0.2, -0.01 - i * 0.025, -0.15], 0.002, 0.001, k.mat(0xf0f0f0, {}, "bone")); });
  });
  k.bone(h, [0, 0.05, -0.125], [0, -0.005, -0.165], 0.022, 0.018, k.main);
  k.lump(h, pale, [0, -0.064, -0.135], [0.028, 0.02, 0.026]);
  k.hard(() => k.lump(h, k.mat(0xc06868, { roughness: 0.3 }, "skin"), [0, -0.01, -0.184], [0.014, 0.01, 0.009]));
  if (o.live) k.P.face = new Face(k, h, { skin: k.colour, eyes: { y: 0.046, z: -0.12, spread: 0.055, r: 0.034, colour: 0x60d040 }, brows: { colour: shade(k.colour, k.colour < 0x404040 ? 2.4 : 0.5), y: 0.096, z: -0.125, w: 0.06 }, mouth: { y: -0.054, z: -0.182, w: 0.066, bow: 0.02, size: 0.8 } });
  else k.eyes(h, 0.046, -0.12, 0.055, 0.03, 0x80d850);
  for (let i = 0; i < (o.tails ?? 1); i++) k.chain(k.body, rump(b), [-0.9, (i - ((o.tails ?? 1) - 1) / 2) * 0.6, 0], 0.65, 0.034, 6, k.main, [0.15, 0, 0], 0.7);
  return k.finish(0.95);
}

export function hog(k: Kit, o: { fire?: boolean } = {}): Parts {
  k.hide = "fur";
  k.along = true;
  k.foot = "hoof";
  const b = { len: 0.95, girth: 0.3, leg: 0.32, legR: 0.066, neck: [0, 0.2] as [number, number], head: 1.28 }, h = beast(k, b), pink = k.mat(mix(k.colour, 0xd88078, 0.55), { roughness: 0.4 }, "skin"), dark = k.mat(shade(k.colour, 0.5));
  h.userData.fine = 1.1;
  k.lump(h, k.main, [0, 0.02, 0], [0.2, 0.21, 0.23]);
  k.bone(h, [0, 0, -0.1], [0, -0.06, -0.35], 0.145, 0.085, k.main);
  k.lump(h, pink, [0, -0.062, -0.375], [0.082, 0.072, 0.026]);
  k.bone(h, [0, -0.11, -0.08], [0, -0.14, -0.29], 0.085, 0.045, k.main);
  k.pair((s) => {
    k.dig(h, [s * 0.03, -0.06, -0.405], [0.015, 0.02, 0.02]);
    k.dig(h, [s * 0.1, 0.075, -0.175], [0.03, 0.024, 0.03]);
    k.bone(h, [s * 0.06, 0.115, -0.2], [s * 0.15, 0.11, -0.08], 0.026, 0.032, k.main);
    ear(k, h, [s * 0.15, 0.29, -0.09], 0.085, 0.22, [-0.3, -s * 0.35, -s * 0.5], dark);
    k.bone(h, [s * 0.075, -0.1, -0.29], [s * 0.125, -0.06, -0.33], 0.018, 0.015, ivory(k));
    k.bone(h, [s * 0.125, -0.06, -0.33], [s * 0.135, 0.03, -0.325], 0.015, 0.003, ivory(k));
  });
  k.eyes(h, 0.078, -0.172, 0.112, 0.026, o.fire ? 0xff4020 : 0x6a3a18);
  if (o.fire) flames(k, k.body, 9, (t) => [0, 0.86 - t * t * 0.12, -0.5 + t * 0.85], 0.17);
  else tufts(k, k.body, dark, 16, (t) => [[0, 0.82 - t * t * 0.1, -0.5 + t * 0.85], [Math.sin(t * 40) * 0.05, 0.93 - t * t * 0.12, -0.38 + t * 0.86]], 0.035);
  for (let i = 0; i < 7; i++) { const a = i * 0.95, p = (j: number): V3 => [Math.sin(j * 0.95) * 0.04, 0.66 + Math.cos(j * 0.95) * 0.04, 0.55 + j * 0.016]; void a; k.hard(() => k.bone(k.body, p(i), p(i + 1), 0.016 - i * 0.0013, 0.0147 - i * 0.0013, k.main)); }
  return k.finish(1);
}

export function bear(k: Kit, o: { ice?: boolean } = {}): Parts {
  k.hide = "fur";
  k.along = true;
  const claw = k.mat(0x3a322a, { roughness: 0.35 }, "bone"), b = { len: 1.15, girth: 0.36, leg: 0.48, legR: 0.115, neck: [0.18, 0.24] as [number, number], neckR: 0.27, hump: 1, head: 1.2, front: 1.22, claws: o.ice ? k.mat(0xc8f0ff, { roughness: 0.1 }, "glass") : claw };
  const h = beast(k, b), pale = k.mat(mix(k.colour, 0xd8b890, 0.45));
  h.userData.fine = 1.1;
  k.lump(h, k.main, [0, 0.02, 0], [0.205, 0.185, 0.21]);
  k.pair((s) => {
    k.lump(h, k.main, [s * 0.12, -0.05, -0.04], [0.1, 0.11, 0.12]);
    k.lump(h, k.main, [s * 0.155, 0.17, 0.03], [0.066, 0.068, 0.036]);
    k.hard(() => k.lump(h, k.mat(shade(k.colour, 0.45)), [s * 0.155, 0.165, 0.0], [0.04, 0.04, 0.018]));
    k.dig(h, [s * 0.082, 0.062, -0.2], [0.028, 0.022, 0.03]);
    k.bone(h, [s * 0.04, 0.1, -0.19], [s * 0.12, 0.1, -0.12], 0.026, 0.03, k.main);
  });
  k.bone(h, [0, 0.02, -0.14], [0, -0.03, -0.33], 0.1, 0.065, pale);
  k.lump(h, pale, [0, -0.045, -0.32], [0.065, 0.045, 0.05]);
  k.hard(() => k.lump(h, wet(k), [0, 0.0, -0.375], [0.042, 0.03, 0.026]));
  k.bone(h, [0, -0.1, -0.12], [0, -0.125, -0.3], 0.066, 0.036, pale);
  teeth(k, h, 4, [0.036, -0.082, -0.35], [0.056, -0.078, -0.24], 0.034);
  teeth(k, h, 3, [0.027, -0.11, -0.32], [0.042, -0.106, -0.24], 0.028, true);
  k.eyes(h, 0.066, -0.177, 0.08, 0.021, o.ice ? 0x80e0ff : 0x5a3414);
  k.lump(k.body, k.main, [0, 0.85, 0.72], 0.075);
  if (o.ice) for (let i = 0; i < 12; i++) k.hard(() => k.put(k.body, cone(0.06, 0.34 - (i % 3) * 0.07, 5), k.mat(0xc8f0ff, { roughness: 0.06, transparent: true, opacity: 0.85 }, "glass"), [Math.sin(i * 2.4) * 0.16, 1.1 - Math.abs(Math.sin(i * 2.4)) * 0.06, -0.45 + i * 0.085], [0.45, 0, -Math.sin(i * 2.4) * 0.6]));
  else tufts(k, k.body, k.main, 10, (t, i) => [[(i % 2 ? 1 : -1) * 0.07, 1.1 - t * 0.14, -0.42 + t * 0.5], [(i % 2 ? 1 : -1) * 0.1, 1.14 - t * 0.2, -0.28 + t * 0.55]], 0.06);
  return k.finish(1.35);
}

export function rodent(k: Kit, o: { tail?: "bare" | "short"; spines?: boolean; upright?: boolean } = {}): Parts {
  k.hide = "fur";
  k.along = true;
  const b = { len: 0.75, girth: 0.19, leg: 0.16, legR: 0.042, neck: [0.02, 0.12] as [number, number], head: 1.5, front: 0.95 }, h = beast(k, b), pink = k.mat(mix(k.colour, 0xd89090, 0.6), {}, "skin");
  h.userData.fine = 1.2;
  k.lump(k.body, k.main, [0, 0.31, 0.16], [0.2, 0.19, 0.24]);
  k.lump(h, k.main, [0, 0.025, -0.01], [0.115, 0.112, 0.14]);
  k.bone(h, [0, 0.01, -0.1], [0, -0.02, -0.28], 0.078, 0.028, k.main);
  k.bone(h, [0, -0.045, -0.07], [0, -0.052, -0.22], 0.045, 0.02, k.pale);
  k.hard(() => { k.lump(h, pink, [0, -0.018, -0.305], [0.018, 0.015, 0.015]); k.pair((s) => k.put(h, box(0.011, 0.04, 0.008), k.mat(0xf0dc90, {}, "bone"), [s * 0.0065, -0.06, -0.282], [0.15, 0, 0])); });
  const big = o.tail === "short" ? 0.06 : 0.078;
  k.pair((s) => {
    k.lump(h, k.main, [s * 0.105, 0.14, 0.03], [big, big, 0.016], [0.1, s * 0.5, -s * 0.3]);
    k.hard(() => { k.lump(h, pink, [s * 0.103, 0.138, 0.017], [big * 0.8, big * 0.8, 0.009], [0.1, s * 0.5, -s * 0.3]); for (let i = 0; i < 4; i++) k.bone(h, [s * 0.025, -0.02 - i * 0.004, -0.27], [s * 0.17, 0.03 - i * 0.025, -0.24], 0.0018, 0.001, k.mat(0xe0e0e0, {}, "bone")); });
  });
  k.eyes(h, 0.056, -0.108, 0.084, 0.023, 0);
  if (!o.spines) k.chain(k.body, [0, 0.28, 0.38], [0.15, 0, 0], o.tail === "short" ? 0.25 : 0.8, 0.034, o.tail === "short" ? 3 : 7, pink, [-0.03, 0, 0], 0.2);
  else for (let i = 0; i < 46; i++) {
    const a = (((i * 0.618) % 1) * PI - PI / 2) * 1.05, z = -0.2 + (i / 46) * 0.6;
    k.hard(() => k.put(k.body, cone(0.017, 0.26, 8), k.mat(i % 3 ? 0xb0e8ff : 0x70c0d8, { roughness: 0.08 }, "glass"), [Math.sin(a) * 0.22, 0.3 + Math.cos(a) * 0.22, z], [0.65, 0, -a]));
  }
  return k.finish(0.6);
}

export function elephant(k: Kit, o: { fire?: boolean } = {}): Parts {
  k.hide = "leather";
  k.foot = "pad";
  const b = { len: 1.05, girth: 0.42, leg: 0.55, legR: 0.135, neck: [0.2, 0.28] as [number, number], neckR: 0.3, head: 1.1, front: 1.1, claws: k.mat(0xc8c0b0, {}, "bone") }, h = beast(k, b);
  k.lump(h, k.main, [0, 0.07, 0.02], [0.27, 0.29, 0.27]);
  k.lump(h, k.main, [0, -0.06, -0.14], [0.19, 0.2, 0.17]);
  k.lump(h, k.main, [0, -0.2, -0.05], [0.11, 0.09, 0.16]);
  // The trunk hangs down and curls forward.
  k.chain(h, [0, -0.05, -0.22], [1.8, 0, 0], 0.95, 0.11, 7, k.main, [0.17, 0, 0], 0.42);
  k.pair((s) => {
    k.pair((t) => k.lump(h, k.main, [s * 0.08, 0.2, 0.03 * t], [0.14, 0.13, 0.16]));
    // Ears like sails.
    k.put(h, patchEar(), k.mat(shade(k.colour, 0.92), { side: THREE.DoubleSide }), [s * 0.2, 0.17, 0.0], [0, 0, s * 0.1], [s * 0.62, 0.66, 0.62]);
    k.bone(h, [s * 0.13, -0.13, -0.2], [s * 0.18, -0.28, -0.4], 0.045, 0.038, ivory(k));
    k.bone(h, [s * 0.18, -0.28, -0.4], [s * 0.2, -0.29, -0.56], 0.038, 0.026, ivory(k));
    k.bone(h, [s * 0.2, -0.29, -0.56], [s * 0.18, -0.2, -0.7], 0.026, 0.005, ivory(k));
    k.dig(h, [s * 0.17, 0.085, -0.22], [0.03, 0.025, 0.03]);
  });
  k.eyes(h, 0.085, -0.19, 0.165, 0.025, o.fire ? 0xff4020 : 0x6a4420);
  const end = k.chain(k.body, [0, 1, 0.66], [1.2, 0, 0], 0.45, 0.03, 4, k.main, [0.05, 0, 0], 0.6);
  for (let i = 0; i < 4; i++) k.bone(end, [0, 0, 0.1], [Math.sin(i * 1.6) * 0.025, Math.cos(i * 1.6) * 0.025, 0.22], 0.014, 0.004, k.mat(0x201814, {}, "hair"));
  if (o.fire) flames(k, k.body, 10, (t) => [0, 1.24 - (t - 0.4) ** 2 * 0.4, -0.45 + t * 0.95], 0.2);
  return k.finish(1.65);
}
/** Hangs from its front edge, rounded behind, and ripples. */
const patchEar = () => patch("elephantear", 22, 22, (u, v) => {
  const a = v * Math.PI, w = Math.sin(a) ** 0.55 * (1 - 0.22 * v);
  return [u * 0.8 * w, 0.25 - v * 1.05 + 0.12 * u * (0.5 - v), 0.03 + u * u * 0.32 + 0.045 * Math.sin(v * 9 + u * 4) * u];
});

/** What is left of an elephant when flesh is all it is: a hump of raw meat, a mouth, and three eyes. */
export function maw(k: Kit): Parts {
  k.hide = "leather";
  k.foot = "pad";
  const pink = k.mat(0xe07cb0, { roughness: 0.35 }), pale = k.mat(0xc08880, { roughness: 0.4 }), raw = k.mat(0x6c1620, { roughness: 0.25 }), sore = k.mat(0xb8a818, { roughness: 0.3 }), bruise = k.mat(0x4a1c78, { roughness: 0.3 }), lip = k.mat(0xb028a0, { roughness: 0.22 });
  const h = beast(k, { len: 0.95, girth: 0.46, leg: 0.4, legR: 0.15, neck: [-0.02, 0.2], neckR: 0.34, head: 1.45, front: 1.16, limbs: k.mat(0xb04878, { roughness: 0.35 }), claws: k.mat(0x7a2c50, { roughness: 0.4 }, "bone") });
  for (let i = 0; i < 30; i++) { const a = Math.sin(i * 2.4) * 1.3, z = -0.36 + i * 0.033, q = 0.1 + 0.08 * ((i * 0.618) % 1); k.lump(k.body, i % 8 === 3 ? sore : i % 3 === 1 ? pink : i % 3 ? k.main : raw, [Math.sin(a) * 0.42, 0.8 + Math.cos(a) * 0.46, z], [q, q * 0.75, q * 1.2]); }
  // The head is a heap of it.
  k.lump(h, k.main, [0, 0.06, 0.04], [0.31, 0.3, 0.3]);
  k.lump(h, k.main, [0, -0.2, -0.06], [0.25, 0.16, 0.22]);
  for (const [x, y, z, r, m] of [[-0.1, 0.31, -0.02, 0.13, pink], [0.1, 0.33, 0.04, 0.12, pink], [0.02, 0.29, -0.13, 0.08, sore], [0.2, 0.23, -0.04, 0.1, pale], [-0.22, 0.2, 0.02, 0.1, raw], [0.0, 0.36, 0.14, 0.12, sore], [-0.2, 0.08, -0.14, 0.09, pale], [0.22, 0.06, -0.12, 0.09, raw]] as [number, number, number, number, THREE.Material][]) k.lump(h, m, [x, y, z], [r, r * 0.72, r]);
  // Where the ears were.
  k.pair((s) => k.lump(h, pale, [s * 0.31, 0.0, 0.08], [0.04, 0.16, 0.1], [0, 0, s * 0.15]));
  // It can't be shut.
  k.put(h, torus(1, 0.2), lip, [0, -0.13, -0.265], [0.12, 0, 0], [0.175, 0.155, 0.3]);
  k.dig(h, [0, -0.13, -0.3], [0.155, 0.135, 0.2]);
  k.hard(() => {
    k.lump(h, k.mat(0x12060a, { roughness: 0.3 }, "skin"), [0, -0.13, -0.17], [0.165, 0.145, 0.06]);
    k.lump(h, k.mat(0x9c2c50, { roughness: 0.2 }, "skin"), [0.01, -0.215, -0.24], [0.065, 0.02, 0.08], [0.2, 0, 0]);
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2, x = Math.sin(a), y = Math.cos(a), l = 0.075 + 0.035 * Math.abs(Math.sin(i * 2.1));
      k.put(h, cone(0.023, l, 8), ivory(k), [x * 0.148, -0.13 + y * 0.125, -0.29 - 0.01 * (i % 2)], [0, 0, Math.PI - a]);
    }
  });
  // Two of the eyes are where they should be, more or less.
  for (const [x, y, z, r] of [[0.135, 0.115, -0.235, 0.05], [-0.145, 0.085, -0.225, 0.042], [0.005, 0.2, -0.235, 0.036]]) {
    k.lump(h, bruise, [x, y, z + 0.015], [r * 1.65, r * 1.4, r * 1.1]);
    k.hard(() => { k.lump(h, k.mat(0xffc468, { roughness: 0.12, emissive: 0xc07020, emissiveIntensity: 0.35 }, "glass"), [x, y, z - r * 0.55], r); k.lump(h, k.mat(0x100618, { roughness: 0.1 }, "glass"), [x, y - r * 0.05, z - r * 1.4], [r * 0.42, r * 0.5, r * 0.3]); });
  }
  return k.finish(1.6);
}

export function bovine(k: Kit, o: { wool?: boolean; shag?: boolean; droop?: boolean; horn?: number; gold?: boolean } = {}): Parts {
  k.hide = "fur";
  k.along = !o.shag;
  k.foot = "hoof";
  const b = { len: 1.05, girth: 0.34, leg: 0.5, legR: 0.07, neck: [o.droop ? -0.28 : 0.1, 0.28] as [number, number], neckR: o.droop ? 0.15 : 0.22, hump: o.wool ? 0 : 1.05, head: 1.3, front: o.wool ? 1 : 1.28 };
  const h = beast(k, b), face = o.wool ? k.mat(0x3a3230) : k.mat(shade(k.colour, 0.8)), muzzle = o.wool ? face : k.mat(mix(k.colour, 0xc0a090, 0.45), { roughness: 0.45 }, "skin");
  h.userData.fine = 1.1;
  k.lump(h, face, [0, 0.04, -0.02], [0.135, 0.14, 0.15]);
  k.bone(h, [0, 0.03, -0.08], [0, -0.1, -0.3], 0.125, 0.08, face);
  k.lump(h, muzzle, [0, -0.11, -0.315], [0.095, 0.072, 0.062], [0.35, 0, 0]);
  k.bone(h, [0, -0.06, -0.04], [0, -0.16, -0.25], 0.085, 0.05, face);
  const horn = o.gold ? k.metal(0xf0c040) : k.mat(0xd8c8a0, { roughness: 0.35 }, "bone");
  if (!o.wool) k.pair((s) => {
    const w = o.horn ?? 0.36, p: V3[] = [[s * 0.09, 0.13, 0], [s * (0.09 + w * 0.5), 0.16, 0], [s * (0.1 + w), 0.19, -0.03], [s * (0.14 + w), 0.28, -0.07], [s * (0.12 + w), 0.41, -0.11]], R = [0.066, 0.058, 0.046, 0.026, 0.003], g = k.joint(h, [0, 0, 0]);
    for (let i = 0; i < 4; i++) k.bone(g, p[i], p[i + 1], R[i], R[i + 1], horn);
  });
  k.pair((s) => {
    k.lump(h, face, [s * 0.2, 0.06, 0.04], [0.085, 0.04, 0.022], [0, s * 0.3, -s * 0.3]);
    k.lump(h, muzzle, [s * 0.05, -0.095, -0.355], [0.034, 0.032, 0.024]);
    k.dig(h, [s * 0.054, -0.098, -0.385], [0.014, 0.018, 0.02]);
    k.dig(h, [s * 0.108, 0.05, -0.12], [0.026, 0.024, 0.032]);
    k.bone(h, [s * 0.06, 0.1, -0.14], [s * 0.125, 0.09, -0.04], 0.022, 0.026, face);
  });
  k.eyes(h, 0.05, -0.1, 0.104, 0.024, o.droop ? 0xff3030 : 0x4a2c14);
  if (!o.wool) tufts(k, h, k.mat(shade(k.colour, 0.6)), 8, (t) => [[(t - 0.5) * 0.14, 0.17, 0.0], [(t - 0.5) * 0.17, 0.09, -0.15]], 0.032);
  if (o.gold) k.hard(() => { k.put(h, torus(0.13, 0.02), k.glow(0xffd040), [0, 0.36, 0]); k.lump(h, k.glow(0xffe890, 0.7), [0, 0.36, 0], [0.12, 0.12, 0.012]); k.bone(h, [0, 0.1, 0], [0, 0.24, 0], 0.02, 0.02, horn); });
  if (o.wool) for (let i = 0; i < 60; i++) {
    const a = ((i * 0.618) % 1) * PI * 1.5 - PI * 0.75, z = -0.5 + (i / 60) * 1.02, r = 0.33 * Math.sqrt(Math.max(0.25, 1 - (z / 0.62) ** 4));
    k.lump(k.body, k.main, [Math.sin(a) * r, 0.75 + Math.cos(a) * r, z], 0.085 + 0.02 * Math.sin(i * 3));
  }
  if (o.wool) for (let i = 0; i < 9; i++) k.lump(h, k.main, [Math.sin(i * 2.4) * 0.08, 0.16 + 0.02 * (i % 2), 0.02 + Math.cos(i * 2.4) * 0.07], 0.05);
  // A skirt of long hair.
  if (o.shag) k.pair((s) => tufts(k, k.body, k.mat(mix(k.colour, k.palette[1] ?? shade(k.colour, 0.4), 0.45)), 11, (t, i) => [[s * (0.4 - t * 0.12), 0.68, -0.55 + t * 0.98], [s * (0.43 - t * 0.12 + 0.02 * (i % 2)), 0.2 + 0.06 * Math.sin(i * 2.1), -0.52 + t * 0.98]], 0.095));
  const end = k.chain(k.body, rump(b), [1.15, 0, 0], 0.5, 0.034, 4, k.main, [0.08, 0, 0], 0.7);
  for (let i = 0; i < 5; i++) k.bone(end, [0, 0, 0.1], [Math.sin(i * 1.26) * 0.035, Math.cos(i * 1.26) * 0.035, 0.28], 0.018, 0.005, k.mat(shade(k.colour, 0.45), {}, "hair"));
  return k.finish(1.35);
}

/** Lion-bodied: sphinxes, manticores, hippogriffs. */
export function chimera(k: Kit, o: { head: "human" | "eagle" | "lion" | "beast"; wings?: boolean; spikes?: boolean }): Parts {
  k.hide = "fur";
  k.along = true;
  const b = { len: 1.1, girth: 0.25, leg: 0.55, legR: 0.078, neck: [0.34, 0.16] as [number, number], neckR: 0.18, head: 1.45, front: 1.3 }, h = beast(k, b);
  h.userData.fine = 1.2;
  if (o.head === "human") {
    const skin = k.mat(0xc89870, {}, "skin"), cloth = k.mat(0x2c4890, {}, "cloth"), gold = k.metal(0xe8b838), lip = k.mat(0x8a4038, { roughness: 0.4 }, "skin");
    k.lump(h, skin, [0, 0.11, 0.01], [0.135, 0.145, 0.14]);
    k.lump(h, skin, [0, 0.02, -0.04], [0.105, 0.11, 0.105]);
    k.lump(h, skin, [0, 0.13, -0.105], [0.085, 0.02, 0.035]);
    k.lump(h, skin, [0, -0.07, -0.1], [0.034, 0.026, 0.03]);
    k.bone(h, [0, 0.11, -0.135], [0, 0.04, -0.168], 0.013, 0.02, skin);
    k.lump(h, lip, [0, -0.015, -0.138], [0.034, 0.009, 0.014]);
    k.lump(h, lip, [0, -0.031, -0.135], [0.03, 0.0105, 0.014]);
    k.pair((s) => {
      k.dig(h, [s * 0.056, 0.088, -0.146], [0.036, 0.022, 0.028]);
      k.bone(h, [s * 0.15, 0.16, 0.02], [s * 0.185, -0.12, -0.02], 0.055, 0.07, cloth);
      k.bone(h, [s * 0.185, -0.12, -0.02], [s * 0.16, -0.26, -0.06], 0.066, 0.05, cloth);
      k.hard(() => { for (let i = 0; i < 5; i++) k.put(h, torus(1, 0.08), gold, [s * (0.162 + i * 0.005), 0.06 - i * 0.07, 0.006 - i * 0.012], [PI / 2, 0, 0], [0.07, 0.07, 0.08]); });
    });
    k.lump(h, cloth, [0, 0.15, 0.045], [0.17, 0.15, 0.16]);
    k.hard(() => { k.put(h, torus(1, 0.1), gold, [0, 0.175, 0.02], [PI / 2 + 0.15, 0, 0], [0.158, 0.162, 0.13]); k.bone(h, [0, 0.18, -0.15], [0, 0.25, -0.17], 0.014, 0.018, gold); });
    k.eyes(h, 0.09, -0.12, 0.056, 0.026, 0xc08020, skin);
  } else if (o.head === "eagle") {
    const white = k.mat(0xe8e2d0, {}, "hair"), bill = k.mat(0xe0a028, { roughness: 0.35 }, "bone");
    k.lump(h, white, [0, 0.05, 0], [0.13, 0.14, 0.15]);
    k.bone(h, [0, 0.03, 0], [0, -0.14, 0.1], 0.14, 0.18, white);
    k.bone(h, [0, 0.05, -0.1], [0, 0.04, -0.21], 0.065, 0.045, bill);
    k.bone(h, [0, 0.04, -0.21], [0, -0.005, -0.28], 0.045, 0.026, bill);
    k.bone(h, [0, -0.005, -0.28], [0, -0.065, -0.285], 0.026, 0.004, bill);
    k.bone(h, [0, -0.01, -0.1], [0, -0.015, -0.22], 0.042, 0.012, bill);
    k.pair((s) => { k.bone(h, [s * 0.03, 0.115, -0.14], [s * 0.1, 0.12, -0.03], 0.02, 0.026, white); k.dig(h, [s * 0.085, 0.075, -0.115], [0.026, 0.024, 0.03]); tufts(k, h, white, 5, (t) => [[s * 0.1, 0.02 - t * 0.12, 0.02 + t * 0.04], [s * 0.18, -0.08 - t * 0.14, 0.1 + t * 0.05]], 0.045); });
    k.eyes(h, 0.075, -0.09, 0.083, 0.024, 0xffb020, white);
  } else {
    const pale = k.mat(mix(k.colour, 0xf0dcc0, 0.45));
    k.lump(h, k.main, [0, 0.05, -0.05], [0.145, 0.14, 0.16]);
    k.bone(h, [0, 0.05, -0.15], [0, 0.0, -0.31], 0.078, 0.058, k.main);
    k.lump(h, pale, [0, -0.075, -0.24], [0.055, 0.035, 0.08]);
    k.pair((s) => {
      k.lump(h, pale, [s * 0.032, -0.02, -0.31], [0.042, 0.036, 0.042]);
      k.bone(h, [s * 0.035, 0.105, -0.2], [s * 0.11, 0.105, -0.12], 0.024, 0.028, k.main);
      k.dig(h, [s * 0.072, 0.07, -0.195], [0.028, 0.022, 0.03]);
      k.lump(h, k.main, [s * 0.12, 0.17, 0.0], [0.045, 0.05, 0.028]);
    });
    k.hard(() => k.lump(h, wet(k), [0, 0.018, -0.35], [0.03, 0.022, 0.018]));
    teeth(k, h, 4, [0.03, -0.046, -0.33], [0.045, -0.042, -0.23], 0.032);
    teeth(k, h, 3, [0.024, -0.066, -0.31], [0.036, -0.06, -0.24], 0.026, true);
    k.eyes(h, 0.07, -0.17, 0.072, 0.024, 0xe0a030);
    if (o.head === "lion") {
      const mane = k.mat(0x5a2812, {}, "hair");
      k.lump(h, mane, [0, 0.0, 0.11], [0.2, 0.22, 0.14]);
      for (let i = 0; i < 26; i++) { const a = i * 0.483, q = i % 2 ? 1 : 0.8; k.bone(h, [Math.sin(a) * 0.13 * q, 0.03 + Math.cos(a) * 0.13 * q, 0.0], [Math.sin(a) * 0.3 * q, -0.0 + Math.cos(a) * 0.27 * q, 0.13 + 0.06 * (i % 3)], 0.055, 0.012, mane); }
    } else k.pair((s) => { const p: V3[] = [[s * 0.09, 0.16, 0], [s * 0.17, 0.27, 0.02], [s * 0.23, 0.4, 0.08], [s * 0.22, 0.52, 0.17]], g = k.joint(h, [0, 0, 0]); for (let i = 0; i < 3; i++) k.bone(g, p[i], p[i + 1], 0.045 - i * 0.013, 0.032 - i * 0.014, k.mat(0xd0c09c, { roughness: 0.4 }, "bone")); });
  }
  if (o.wings) k.featherWings([0.12, 0.95, -0.15], 1.35, k.mat(k.palette[1] ?? mix(k.colour, 0xffffff, 0.35)), k.dark);
  k.P.flap = [4, 0.25];
  const tip = k.chain(k.body, rump(b), [-0.1, 0, 0], 0.8, 0.042, 6, k.main, [-0.12, 0, 0], 0.75);
  if (o.spikes) {
    k.lump(tip, k.dark, [0, 0, 0.17], 0.085);
    for (let i = 0; i < 24; i++) k.hard(() => k.put(tip, cone(0.013, 0.26, 8), k.mat(0xe0d8c0, { roughness: 0.35 }, "bone"), [Math.sin(i * 2.4) * 0.09, Math.cos(i * 2.4) * 0.09, 0.14 + (i / 24) * 0.12], [PI / 2 - Math.cos(i * 2.4) * (1.2 - i / 30), 0, -Math.sin(i * 2.4) * (1.2 - i / 30)]));
  } else for (let i = 0; i < 7; i++) k.bone(tip, [0, 0, 0.08], [Math.sin(i * 0.9) * 0.05, Math.cos(i * 0.9) * 0.05, 0.26], 0.03, 0.006, k.mat(shade(k.colour, 0.5), {}, "hair"));
  return k.finish(1.45);
}

// ---------------------------------------------------------------- reptiles and amphibians

export function lizard(k: Kit, o: { snout?: number; crest?: boolean; frill?: boolean; crown?: boolean; scutes?: boolean; tongue?: boolean; bulk?: number } = {}): Parts {
  k.hide = "scale";
  k.along = true;
  const w = 0.23 * (o.bulk ?? 1), y = 0.17 + (o.bulk ? 0.04 : 0), belly = k.pale, spike = k.mat(shade(k.colour, 0.5), { roughness: 0.4 }, "bone"), M = k.main;
  k.lump(k.body, M, [0, y, 0], [w * 1.12, w * 0.8, 0.46]);
  k.lump(k.body, M, [0, y + 0.01, -0.24], [w * 0.95, w * 0.74, 0.2]);
  k.lump(k.body, M, [0, y + 0.01, 0.28], [w * 0.92, w * 0.72, 0.2]);
  k.lump(k.body, belly, [0, y - 0.05, 0], [w * 0.95, w * 0.66, 0.42]);
  // Low to the ground, legs splayed out sideways.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const l = k.joint(k.body, [sx * w * 0.7, y, sz * 0.27]), kx = sx * (w * 0.3 + 0.17), fx = sx * (w * 0.3 + 0.22), fy = 0.028 - y, fz = -0.05;
    k.bone(l, [0, 0, 0], [kx, 0.06, 0.07], 0.09, 0.06, M);
    k.bone(l, [kx, 0.06, 0.07], [fx, fy + 0.02, fz + 0.02], 0.06, 0.042, M);
    k.lump(l, M, [fx, fy + 0.008, fz - 0.01], [0.07, 0.036, 0.075]);
    for (let i = -1.5; i <= 1.5; i++) { const t: V3 = [fx + i * 0.052 + sx * 0.012, fy + 0.002, fz - 0.13 + Math.abs(i) * 0.014]; k.bone(l, [fx + i * 0.026, fy + 0.004, fz - 0.03], t, 0.024, 0.018, M); k.hard(() => k.put(l, cone(0.015, 0.075, 5), spike, [t[0] + i * 0.008, t[1], t[2] - 0.04], [-PI / 2 - 0.3, 0, 0])); }
    k.P.legs.push(l);
  }
  k.bone(k.body, [0, y, -0.3], [0, y + 0.1, -0.56], w * 0.78, w * 0.6, M);
  const h = k.joint(k.body, [0, y + 0.14, -0.58]), sn = o.snout ?? 0.2;
  h.scale.setScalar(1.4);
  h.userData.fine = 1.2;
  k.lump(h, M, [0, 0.005, 0], [w * 0.68, w * 0.56, 0.15]);
  k.bone(h, [0, 0.022, -0.06], [0, 0.005, -0.06 - sn], w * 0.48, w * 0.27, M);
  k.lump(h, M, [0, 0.004, -0.055 - sn], [w * 0.3, 0.036, 0.05]);
  k.bone(h, [0, -0.05, -0.02], [0, -0.054, -0.05 - sn], w * 0.36, w * 0.2, belly);
  const n = Math.round(4 + sn * 18);
  for (const up of [false, true]) teeth(k, h, up ? n - 1 : n, [w * 0.2, up ? -0.04 : -0.018, -0.075 - sn + (up ? 0.02 : 0)], [w * 0.4, up ? -0.035 : -0.014, -0.09], sn > 0.28 ? 0.04 : 0.02, up);
  k.pair((s) => {
    k.bone(h, [s * w * 0.28, 0.085, -0.12], [s * w * 0.46, 0.09, 0.0], 0.022, 0.028, M);
    k.dig(h, [s * w * 0.57, 0.062, -0.08], [0.03, 0.026, 0.032]);
    k.lump(h, M, [s * w * 0.14, 0.034, -0.085 - sn], [0.016, 0.014, 0.018]);
    k.dig(h, [s * w * 0.17, 0.04, -0.1 - sn], 0.008);
  });
  k.eyes(h, 0.062, -0.062, w * 0.49, 0.026, 0xffb828);
  k.chain(k.body, [0, y, 0.36], [0.08, 0, 0], 1.2, w * 0.8, 8, M, [0.02, 0, 0], 0.08);
  if (o.crest) {
    for (let i = 0; i < 16; i++) k.hard(() => k.put(k.body, cone(0.034, 0.26 - Math.abs(i - 5) * 0.013, 5), spike, [0, y + w * 0.78 + 0.03 - Math.abs(i - 7) * 0.004, -0.4 + i * 0.054], [0.45, 0, 0], [0.5, 1, 1]));
    k.lump(h, belly, [0, -0.1, -0.03], [0.016, 0.08, 0.085]);
  }
  if (o.frill) {
    const m = k.mat(mix(k.colour, 0xd85a28, 0.6), { side: THREE.DoubleSide }, "leather");
    k.put(h, patch("frill", 40, 8, (u, v) => { const a = u * PI * 2, r = 0.1 + v * (0.3 + 0.03 * Math.cos(a * 14)); return [Math.sin(a) * r, Math.cos(a) * r * (Math.cos(a) < 0 ? 0.85 : 1), 0.05 + v * 0.1 + 0.018 * Math.cos(a * 14) * v]; }), m, [0, 0.02, 0.02]);
    for (let i = 0; i < 14; i++) { const a = i * 0.449; k.hard(() => k.bone(h, [Math.sin(a) * 0.1, 0.02 + Math.cos(a) * 0.1, 0.07], [Math.sin(a) * 0.4, 0.02 + Math.cos(a) * 0.4 * (Math.cos(a) < 0 ? 0.85 : 1), 0.185], 0.01, 0.004, spike)); }
  }
  if (o.crown) for (let i = -2; i <= 2; i++) k.hard(() => k.put(h, cone(0.022, 0.17 - Math.abs(i) * 0.03, 10), k.mat(0xe0c050, { metalness: 0.6, roughness: 0.3 }), [i * 0.042, 0.13, 0.02], [0.2, 0, -i * 0.28]));
  if (o.scutes) for (let i = 0; i < 12; i++) k.pair((s) => { for (const x of [0.28, 0.7]) k.hard(() => k.put(k.body, cone(0.044, 0.12, 5), spike, [s * w * x, y + w * 0.8 * Math.sqrt(1 - (x * 0.85) ** 2) + 0.012 - Math.abs(i - 5.5) ** 2 * 0.0012, -0.38 + i * 0.07 + (x > 0.5 ? 0.03 : 0)], [0.35, 0, -s * x * 0.7], [0.7, 1, 1.2])); });
  if (o.tongue) forked(k, h, [0, -0.03, -0.04 - sn]);
  return k.finish(0.62);
}
function forked(k: Kit, h: THREE.Object3D, at: V3): void {
  const m = k.mat(0xc83050, { roughness: 0.3 }, "skin"), [x, y, z] = at;
  k.hard(() => { k.bone(h, at, [x, y - 0.015, z - 0.14], 0.009, 0.007, m); k.pair((s) => k.bone(h, [x, y - 0.015, z - 0.14], [x + s * 0.028, y + 0.005, z - 0.22], 0.006, 0.002, m)); });
}

/** A long-necked, pillar-legged giant. */
export function sauropod(k: Kit): Parts {
  k.hide = "scale";
  k.along = true;
  k.foot = "pad";
  const b = { len: 1.1, girth: 0.4, leg: 0.5, legR: 0.13, neck: [0.15, 0.2] as [number, number] }, n = beast(k, b);
  const top = k.chain(n, [0, 0, 0], [PI + 1, 0, 0], 1, 0.2, 6, k.main, [-0.085, 0, 0], 0.5), h = k.joint(top, [0, 0, 0.17], [-(PI + 0.6), 0, 0]);
  k.lump(h, k.main, [0, 0.01, -0.02], [0.115, 0.1, 0.14]);
  k.bone(h, [0, 0.0, -0.08], [0, -0.03, -0.24], 0.085, 0.06, k.main);
  k.bone(h, [0, -0.05, -0.04], [0, -0.075, -0.21], 0.06, 0.04, k.pale);
  k.pair((s) => { k.dig(h, [s * 0.035, 0.015, -0.29], 0.012); k.dig(h, [s * 0.1, 0.045, -0.09], 0.026); });
  k.eyes(h, 0.045, -0.075, 0.092, 0.024, 0xe0a030);
  k.chain(k.body, [0, 0.8, 0.6], [0.2, 0, 0], 1.3, 0.24, 8, k.main, [0.02, 0, 0], 0.08);
  for (let i = 0; i < 11; i++) k.hard(() => k.put(k.body, cone(0.06, 0.2 - Math.abs(i - 5) * 0.016, 10), k.mat(shade(k.colour, 0.5), { roughness: 0.4 }, "bone"), [0, 1.2 - (i - 5) ** 2 * 0.006, -0.5 + i * 0.1], [0.25, 0, 0], [0.4, 1, 1]));
  return k.finish(1.7);
}

export function snake(k: Kit, o: { hood?: boolean; worm?: boolean; legs?: boolean; maw?: boolean; fin?: boolean; horns?: boolean; leech?: boolean; spines?: boolean; legged?: boolean } = {}): Parts {
  k.hide = o.legged ? "chitin" : o.worm ? "slime" : "scale";
  k.along = true;
  const n = o.worm ? 13 : 24, r0 = o.leech ? 0.26 : o.worm ? 0.21 : 0.17, belly = k.pale, step = o.worm ? 0.46 : 0.42, patchM = k.palette[1] !== undefined ? k.mat(k.palette[1]) : k.dark;
  // Segments shrink towards the tail; each overlaps the previous one so the body stays continuous.
  let z = -0.5, prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), r = Math.max(0.026, o.worm ? r0 * (1 - t * 0.55) : r0 * (0.75 + Math.sin(Math.min(1, t * 1.6) * PI) * 0.4) * (1 - t * 0.7));
    if (i) z += (prev + r) * step;
    prev = r;
    const seg = k.put(k.body, sph(1), !o.worm && i % 4 === 3 ? patchM : k.main, [0, r * 0.93, z], [0, 0, 0], [r, r * 0.93, r * (1.5 + t * 1.1)]);
    if (o.worm && !o.legged) k.put(seg, torus(0.97, 0.06), k.dark, [0, 0, 0], [0, 0, 0], [1, 1, 0.8]);
    if (o.legged) k.put(seg, torus(0.98, 0.13), k.dark, [0, 0, 0]);
    if (o.spines) for (let j = -1; j <= 1; j++) k.hard(() => k.put(seg, cone(0.13, 0.9, 10), k.metal(), [j * 0.6, 0.95, 0], [0.4, 0, -j * 0.7]));
    if (o.fin) k.lump(seg, belly, [0, 0.95, 0], [0.07, 0.75, 1]);
    if (o.legged) k.pair((s) => {
      k.bone(seg, [s * 0.7, 0, 0], [s * 1.9, 0.5, 0.2], 0.15, 0.1, k.dark);
      k.bone(seg, [s * 1.9, 0.5, 0.2], [s * 2.5, -0.95, 0.3], 0.1, 0.02, k.dark);
    });
    k.P.tail.push(seg);
  }
  if (o.worm) {
    const h = k.P.tail[0];
    if (o.maw || o.leech) {
      k.put(h, torus(0.6, 0.2), k.mat(0x7a2430, { roughness: 0.2 }, "slime"), [0, 0.05, -0.78]);
      k.hard(() => k.put(h, sph(0.55), k.mat(0x200408), [0, 0.05, -0.62]));
      for (const [q, len, at] of [[0.6, 0.42, 14], [0.4, 0.3, 10]]) for (let i = 0; i < at; i++) { const a = (i / at) * PI * 2; k.hard(() => k.put(h, cone(0.07, len, 8), ivory(k), [Math.cos(a) * q, 0.05 + Math.sin(a) * q, q > 0.5 ? -0.98 : -0.86], [-PI / 2 - Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5])); }
    } else k.eyes(h, 0.35, -0.8, 0.3, 0.12, 0);
    if (o.legged) k.pair((s) => k.hard(() => { k.bone(h, [s * 0.4, 0, -0.9], [s * 0.62, -0.05, -1.5], 0.16, 0.11, k.mat(0x8a2c18)); k.bone(h, [s * 0.62, -0.05, -1.5], [s * 0.12, -0.1, -1.95], 0.11, 0.01, k.mat(0x8a2c18)); k.bone(h, [s * 0.3, 0.5, -0.85], [s * 1, 1.5, -2], 0.05, 0.02, k.dark); }));
    return k.finish(0.5);
  }
  // The neck rears up, head forward, ready to strike.
  k.P.tail[0].userData.wave = 0.3;
  const N: V3[] = [[0, r0 * 0.8, -0.5], [0, r0 * 1.1, -0.64], [0, 0.4, -0.74], [0, 0.66, -0.67], [0, 0.88, -0.68]];
  for (let i = 0; i < 4; i++) { k.bone(k.body, N[i], N[i + 1], r0 * (0.8 - i * 0.07), r0 * (0.73 - i * 0.07), k.main); if (i) k.lump(k.body, belly, [0, (N[i][1] + N[i + 1][1]) / 2, (N[i][2] + N[i + 1][2]) / 2 - r0 * 0.2], [r0 * 0.48, 0.12, r0 * 0.52]); }
  const h = k.joint(k.body, [0, 0.88, -0.67]);
  h.scale.setScalar(2.15);
  h.userData.fine = 1.2;
  k.lump(h, k.main, [0, 0.008, -0.03], [0.094, 0.062, 0.115]);
  k.bone(h, [0, 0.004, -0.08], [0, -0.008, -0.2], 0.064, 0.042, k.main);
  k.bone(h, [0, -0.036, -0.02], [0, -0.042, -0.185], 0.05, 0.028, belly);
  k.pair((s) => {
    k.lump(h, k.main, [s * 0.062, -0.006, 0.0], [0.045, 0.038, 0.06]);
    k.bone(h, [s * 0.03, 0.052, -0.15], [s * 0.068, 0.058, -0.06], 0.015, 0.018, k.main);
    k.dig(h, [s * 0.066, 0.03, -0.125], [0.022, 0.02, 0.026]);
    k.dig(h, [s * 0.02, 0.012, -0.244], 0.0075);
    k.hard(() => { k.bone(h, [s * 0.024, -0.02, -0.215], [s * 0.026, -0.1, -0.19], 0.01, 0.001, ivory(k)); });
  });
  k.eyes(h, 0.03, -0.11, 0.062, 0.019, 0xffc020);
  forked(k, h, [0, -0.03, -0.21]);
  if (o.hood) {
    k.lump(k.body, k.main, [0, 0.66, -0.66], [0.43, 0.37, 0.055], [0.08, 0, 0]);
    k.lump(k.body, belly, [0, 0.63, -0.715], [0.25, 0.3, 0.032], [0.08, 0, 0]);
    k.pair((s) => k.hard(() => k.put(k.body, torus(0.07, 0.024), k.mat(shade(k.colour, 0.35)), [s * 0.17, 0.74, -0.608], [0.08, 0, 0])));
  }
  if (o.horns) k.pair((s) => {
    k.bone(h, [s * 0.05, 0.05, 0], [s * 0.09, 0.13, 0.07], 0.022, 0.015, k.mat(0xe0d0a0, { roughness: 0.4 }, "bone"));
    k.bone(h, [s * 0.09, 0.13, 0.07], [s * 0.12, 0.24, 0.12], 0.015, 0.003, k.mat(0xe0d0a0, { roughness: 0.4 }, "bone"));
    k.hard(() => k.bone(h, [s * 0.04, -0.01, -0.2], [s * 0.26, -0.06, -0.06], 0.008, 0.002, belly));
  });
  return k.finish(1.2);
}

const CROWN: [number, number][] = [[0.95, -0.5], [1.03, -0.5], [1.05, -0.36], [1, -0.3], [1.04, 0.3], [1.08, 0.4], [1.07, 0.5], [0.98, 0.5]];

export function frog(k: Kit, o: { warts?: boolean; crown?: boolean } = {}): Parts {
  k.hide = "skin";
  const belly = k.mat(mix(k.colour, 0xe8e4b8, 0.6), { roughness: 0.35 }), M = k.mat(k.colour, { roughness: o.warts ? 0.6 : 0.3 }), dark = k.mat(shade(k.colour, 0.55), { roughness: 0.4 });
  k.lump(k.body, M, [0, 0.3, 0.04], [0.29, 0.22, 0.36], [0.45, 0, 0]);
  k.lump(k.body, belly, [0, 0.24, -0.06], [0.265, 0.205, 0.29], [0.3, 0, 0]);
  const h = k.joint(k.body, [0, 0.45, -0.22]);
  h.scale.setScalar(1.25);
  k.lump(h, M, [0, 0.005, 0.02], [0.255, 0.135, 0.2]);
  k.lump(h, belly, [0, -0.07, 0.01], [0.235, 0.09, 0.19]);
  k.hard(() => k.put(h, torus(1, 0.035), k.mat(shade(k.colour, 0.35)), [0, -0.034, 0.016], [PI / 2 - 0.05, 0, 0], [0.252, 0.2, 0.14]));
  k.pair((s) => {
    k.lump(h, M, [s * 0.145, 0.115, -0.015], 0.083);
    k.lump(h, M, [s * 0.03, 0.03, -0.19], [0.014, 0.01, 0.014]);
    k.hard(() => k.lump(h, dark, [s * 0.225, 0.02, 0.06], [0.014, 0.04, 0.04], [0, s * 0.3, 0]));
    // Folded hind legs, then front legs; long toes with skin between them.
    const l = k.joint(k.body, [s * 0.24, 0.24, 0.2]);
    k.bone(l, [0, 0, 0], [s * 0.2, 0.06, -0.26], 0.115, 0.07, M);
    k.bone(l, [s * 0.2, 0.06, -0.26], [s * 0.16, -0.19, 0.1], 0.07, 0.036, M);
    k.bone(l, [s * 0.16, -0.2, 0.1], [s * 0.2, -0.22, -0.08], 0.036, 0.03, M);
    for (let i = -1.5; i <= 1.5; i++) { const t: V3 = [s * 0.21 + i * 0.065, -0.228, -0.26 + Math.abs(i) * 0.025]; k.bone(l, [s * 0.2 + i * 0.012, -0.222, -0.07], t, 0.018, 0.011, M); k.lump(l, M, t, [0.018, 0.011, 0.02]); }
    k.lump(l, dark, [s * 0.205, -0.232, -0.15], [0.085, 0.006, 0.085]);
    k.P.legs.push(l);
    const f = k.joint(k.body, [s * 0.2, 0.26, -0.2]);
    k.bone(f, [0, 0, 0], [s * 0.1, -0.12, 0.02], 0.066, 0.044, M);
    k.bone(f, [s * 0.1, -0.12, 0.02], [s * 0.08, -0.235, -0.05], 0.044, 0.028, M);
    for (let i = -1.5; i <= 1.5; i++) { const t: V3 = [s * 0.085 + i * 0.042, -0.246, -0.145 + Math.abs(i) * 0.02]; k.bone(f, [s * 0.08, -0.24, -0.05], t, 0.016, 0.01, M); k.lump(f, M, t, [0.016, 0.011, 0.018]); }
    k.P.legs.push(f);
  });
  k.eyes(h, 0.13, -0.05, 0.155, 0.06, 0xe8b020, M);
  for (let i = 0; i < (o.warts ? 34 : 12); i++) { const x = Math.sin(i * 2.4) * 0.2, t = i / (o.warts ? 34 : 12); k.lump(k.body, i % 3 ? M : dark, [x, 0.5 - x * x * 1.6 - t * 0.13, -0.02 + t * 0.34], (o.warts ? 0.026 : 0.018) + 0.006 * (i % 3)); }
  if (o.crown) k.hard(() => { k.put(h, lathe("crown", CROWN), k.metal(0xe8b838), [0, 0.16, 0.02], [0, 0, 0], [0.09, 0.05, 0.09]); for (let i = 0; i < 6; i++) k.put(h, cone(0.02, 0.07, 10), k.metal(0xe8b838), [Math.cos(i * 1.047) * 0.09, 0.215, 0.02 + Math.sin(i * 1.047) * 0.09]); });
  return k.finish(0.75);
}

export function turtle(k: Kit, o: { spiked?: boolean; mountain?: boolean } = {}): Parts {
  k.hide = "leather";
  const c = o.mountain ? 0x6a6258 : shade(mix(k.colour, 0x6a5030, 0.5), 0.8), shell = k.mat(c, { roughness: 0.6 }, o.mountain ? "stone" : "bone"), plate = k.mat(shade(c, 1.35), { roughness: 0.5 }, o.mountain ? "stone" : "bone"), skin = k.main;
  k.put(k.body, lathe("shell", [[0, 1], [0.3, 0.96], [0.6, 0.8], [0.82, 0.55], [0.96, 0.22], [1.04, 0.05], [1.1, -0.03], [1.06, -0.09], [0.9, -0.1], [0, -0.12]], 36), shell, [0, 0.24, 0.05], [0, 0, 0], [0.44, 0.36, 0.52]);
  k.lump(k.body, k.mat(0xc0a868, {}, "bone"), [0, 0.2, 0.05], [0.42, 0.09, 0.5]);
  // Plates on the shell: five along the back, a row on each side, small ones round the edge.
  const on = (x: number, z: number, sx: number, sz: number) => {
    const q = Math.sqrt(Math.max(0.02, 1 - x * x - z * z)), y = 0.24 + 0.36 * q ** 0.8;
    const p = k.joint(k.body, [x * 0.45, y, 0.05 + z * 0.53]);
    p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x / 0.45, q / 0.36, z / 0.53).normalize());
    k.put(p, lathe("scute", [[0, 1], [0.35, 0.85], [0.7, 0.5], [0.92, 0.1], [1, -0.4], [0, -0.4]], 6), plate, [0, 0, 0], [0, PI / 6, 0], [sx, 0.035, sz]);
    if (o.spiked) k.put(p, cone(0.045, 0.17, 10), plate, [0, 0.08, 0.02], [0.35, 0, 0]);
  };
  for (let i = -2; i <= 2; i++) on(0, i * 0.33, 0.1, 0.095);
  k.pair((s) => { for (let i = -1.5; i <= 1.5; i++) on(s * 0.48, i * 0.36, 0.1, 0.1); });
  for (let i = 0; i < 22; i++) { const a = i * 0.2856; k.lump(k.body, plate, [Math.sin(a) * 0.475, 0.245, 0.05 + Math.cos(a) * 0.56], [0.055, 0.03, 0.055]); }
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.leg(sx * 0.36, 0.22, 0.05 + sz * 0.36, 0.22, 0.092, skin, ivory(k));
  k.bone(k.body, [0, 0.22, -0.3], [0, 0.34, -0.66], 0.14, 0.12, skin);
  const h = k.joint(k.body, [0, 0.38, -0.7]), beak = k.mat(0xa89050, { roughness: 0.35 }, "bone");
  h.scale.setScalar(1.5);
  k.lump(h, skin, [0, 0.01, 0], [0.13, 0.11, 0.15]);
  k.bone(h, [0, 0.01, -0.07], [0, -0.015, -0.19], 0.09, 0.055, beak);
  k.bone(h, [0, -0.015, -0.19], [0, -0.075, -0.23], 0.05, 0.008, beak);
  k.bone(h, [0, -0.06, -0.04], [0, -0.07, -0.17], 0.065, 0.035, beak);
  k.pair((s) => { k.bone(h, [s * 0.05, 0.085, -0.12], [s * 0.11, 0.085, -0.03], 0.02, 0.024, skin); k.dig(h, [s * 0.09, 0.05, -0.11], 0.026); });
  k.eyes(h, 0.05, -0.09, 0.086, 0.022, 0xffb820);
  k.chain(k.body, [0, 0.22, 0.52], [0.15, 0, 0], 0.4, 0.07, 4, skin);
  if (o.mountain) for (let i = 0; i < 9; i++) k.put(k.body, cone(0.17, 0.42 + (i % 3) * 0.16, 6), i % 2 ? shell : plate, [Math.cos(i * 2.4) * 0.07 * Math.sqrt(i + 0.3) * 1.2, 0.64 - i * 0.012, 0.05 + Math.sin(i * 2.4) * 0.09 * Math.sqrt(i + 0.3) * 1.2], [Math.sin(i * 2.4) * 0.25, i, -Math.cos(i * 2.4) * 0.25]);
  return k.finish(o.mountain ? 1 : 0.7);
}

export function dragon(k: Kit, o: { heads?: number; wings?: boolean; bones?: boolean; wyvern?: boolean; stout?: boolean; long?: boolean } = {}): Parts {
  k.hide = o.bones ? "bone" : "scale";
  k.along = true;
  const heads = o.heads ?? 1, g = o.wyvern ? 0.22 : 0.33, y = o.wyvern ? 0.72 : 0.66, B = k.body;
  const scale = o.bones ? k.mat(0xd8ceb0) : k.main, belly = o.bones ? scale : k.pale, horn = k.mat(0xd8caa8, { roughness: 0.4 }, "bone"), dark = o.bones ? k.mat(0xa09478) : k.mat(shade(k.colour, 0.5)), spike = k.mat(o.bones ? 0xa09478 : shade(k.colour, 0.45), { roughness: 0.4 }, "bone");
  if (o.bones) {
    for (let i = 0; i < 12; i++) { k.lump(B, scale, [0, y + 0.12, -0.5 + i * 0.09], [0.065, 0.055, 0.055]); k.hard(() => k.put(B, cone(0.028, 0.15, 8), scale, [0, y + 0.22, -0.48 + i * 0.09], [0.4, 0, 0])); }
    for (let i = 0; i < 8; i++) k.pair((s) => {
      const z = -0.42 + i * 0.1, w = g * (0.85 - Math.abs(i - 3) * 0.06), p: V3[] = [[s * 0.03, y + 0.11, z], [s * w * 0.8, y + 0.05, z + 0.02], [s * w, y - 0.12, z + 0.03], [s * w * 0.75, y - 0.3, z], [s * w * 0.2, y - 0.36, z - 0.04]];
      k.hard(() => { for (let j = 0; j < 4; j++) k.bone(B, p[j], p[j + 1], 0.024 - j * 0.003, 0.021 - j * 0.003, scale); });
    });
    k.pair((s) => { k.lump(B, scale, [s * 0.12, y + 0.02, 0.45], [0.13, 0.15, 0.05], [0, s * 0.6, 0]); k.lump(B, scale, [s * g * 0.7, y + 0.06, -0.36], [0.03, 0.17, 0.11], [0.2, 0, s * 0.3]); });
  } else {
    k.lump(B, scale, [0, y + 0.04, -0.22], [g * 1.16, g * 1.25, 0.4]);
    k.lump(B, scale, [0, y, 0.12], [g * 0.82, g * 0.86, 0.48]);
    k.lump(B, belly, [0, y - 0.075, -0.06], [g * 0.8, g * 0.97, 0.52]);
    for (let i = 0; i < 9; i++) k.lump(B, belly, [0, y - 0.05 - g * 0.97 + Math.abs(i - 3.5) ** 2 * 0.0055, -0.42 + i * 0.095], [g * 0.46, 0.028, 0.05]);
  }
  if (o.wyvern) k.pair((s) => k.leg(s * 0.22, 0.66, 0.1, 0.66, 0.1, scale, horn));
  else for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.leg(sx * g * 0.85, 0.55, sz * 0.34, 0.55, o.bones ? 0.07 : sz < 0 ? 0.12 : 0.105, scale, horn);
  for (let i = 0; i < heads; i++) {
    const a = heads > 1 ? (i / (heads - 1) - 0.5) * (heads > 6 ? 2.5 : 2) : 0, up = heads > 1 ? 0.75 + (i % 2) * 0.3 : 0.7, top: V3 = [a * 0.72, y + up, -0.78 + Math.abs(a) * 0.15], r = (heads > 1 ? 0.125 : o.wyvern ? 0.15 : 0.21) * (o.bones ? 0.45 : 1);
    // Necks rise from the shoulders in a curve.
    const N: V3[] = [[a * 0.12, y + 0.04, -0.36], [a * 0.25, y + up * 0.22, -0.56], [a * 0.42, y + up * 0.52, -0.66], [a * 0.58, y + up * 0.8, -0.71], top];
    for (let j = 0; j < 4; j++) {
      k.bone(B, N[j], N[j + 1], r * (1.12 - j * 0.14), r * (0.98 - j * 0.14), scale);
      const mid = N[j].map((v, n) => (v + N[j + 1][n]) / 2) as V3;
      if (!o.bones) k.lump(B, belly, [mid[0], mid[1] - r * 0.12, mid[2] - r * 0.42], [r * 0.62, 0.1, r * 0.55], [0.35, 0, 0]);
      k.hard(() => { for (const t of [0.2, 0.7]) k.put(B, cone(0.2 * r + 0.008, 0.11, 8), spike, [N[j][0] + (N[j + 1][0] - N[j][0]) * t, N[j][1] + (N[j + 1][1] - N[j][1]) * t + r * 0.45, N[j][2] + (N[j + 1][2] - N[j][2]) * t + r * 0.85], [0.95, 0, 0], [0.5, 1, 1]); });
    }
    const h = k.joint(B, top, [0, -a * 0.5, 0]), hg = k.joint(h, [0, 0, 0]);
    hg.scale.setScalar(heads > 6 ? 0.95 : heads > 1 ? 1.15 : o.wyvern ? 1.6 : 1.8);
    hg.userData.fine = 1.2;
    k.lump(hg, scale, [0, 0.035, -0.01], [0.125, 0.112, 0.17]);
    k.bone(hg, [0, 0.035, -0.12], [0, 0.0, -0.4], 0.098, 0.062, scale);
    k.lump(hg, scale, [0, 0.0, -0.41], [0.074, 0.05, 0.055]);
    k.bone(hg, [0, -0.058, -0.04], [0, -0.095, -0.36], 0.072, 0.04, belly);
    k.hard(() => k.lump(hg, k.mat(0x98303c, { roughness: 0.25 }, "skin"), [0, -0.055, -0.27], [0.034, 0.012, 0.11], [-0.12, 0, 0]));
    for (const low of [false, true]) teeth(k, hg, low ? 6 : 7, [0.045, low ? -0.064 : -0.04, low ? -0.37 : -0.43], [0.076, low ? -0.05 : -0.025, -0.18], 0.036, low);
    k.pair((s) => {
      // Horns sweep back from a heavy brow; smaller ones stand along the jaw.
      const H = k.joint(hg, [0, 0, 0]), p: V3[] = [[s * 0.07, 0.11, 0.05], [s * 0.115, 0.17, 0.15], [s * 0.15, 0.2, 0.27], [s * 0.16, 0.27, 0.38]];
      for (let j = 0; j < 3; j++) k.bone(H, p[j], p[j + 1], 0.036 - j * 0.011, 0.025 - j * 0.011, horn);
      k.bone(hg, [s * 0.04, 0.105, -0.21], [s * 0.105, 0.125, -0.05], 0.022, 0.032, scale);
      k.hard(() => { for (let j = 0; j < 3; j++) k.put(hg, cone(0.018, 0.1 - j * 0.015, 8), horn, [s * (0.115 - j * 0.012), -0.02 - j * 0.03, 0.07 - j * 0.045], [PI / 2 + 0.3, 0, -s * 0.6]); });
      k.lump(hg, scale, [s * 0.04, 0.045, -0.415], [0.024, 0.02, 0.03]);
      k.dig(hg, [s * 0.046, 0.052, -0.447], [0.01, 0.01, 0.016]);
      k.dig(hg, [s * 0.1, 0.078, -0.135], [0.03, 0.026, 0.038]);
    });
    k.eyes(hg, 0.076, -0.12, 0.089, 0.027, 0xff9820, scale);
  }
  k.hard(() => { for (let i = 0; i < 12; i++) k.put(B, cone(0.06, 0.3 - Math.abs(i - 5) * 0.02, 5), spike, [0, y + g * (o.bones ? 0.45 : 1.03) + 0.04 - (i - 4) ** 2 * 0.0045, -0.38 + i * 0.078], [0.45, 0, 0], [0.4, 1, 1]); });
  if (o.wings) k.batWings([g * 0.45, y + g * 0.7, -0.15], o.wyvern ? 1.85 : 2.1, k.mat(k.palette[1] !== undefined && !o.bones ? k.palette[1] : mix(dark.color.getHex(), k.colour, 0.4), { transparent: !!o.bones, opacity: o.bones ? 0.5 : 1 }), o.bones ? scale : dark);
  // Held high, like a threat.
  k.P.wings.forEach((w, i) => { w.children[0].rotation.z = (i ? 1 : -1) * 0.75; });
  k.P.flap = [3.2, 0.3];
  const end = k.chain(B, [0, y, 0.42], [0.22, 0, 0], o.long ? 1.8 : 1.4, g * (o.bones ? 0.3 : 0.74), 9, scale, [0.025, 0, 0], 0.1);
  k.P.sway.slice(-9).forEach((j, i) => k.hard(() => k.put(j, cone(0.026, 0.13 - i * 0.008, 8), spike, [0, g * (o.bones ? 0.3 : 0.64) * (1 - i / 10) + 0.03, 0.06], [0.6, 0, 0], [0.4, 1, 1])));
  k.put(end, octa(0.14), spike, [0, 0, 0.22], [0, 0, 0], [0.9, 0.25, 1.8]);
  return k.finish(1.65);
}

// ---------------------------------------------------------------- arthropods

export function spider(k: Kit, o: { hairy?: boolean; rider?: (k: Kit) => void; mark?: number; fat?: number } = {}): Parts {
  k.hide = o.hairy ? "fur" : "chitin";
  const f = o.fat ?? 1, B = k.body;
  k.lump(B, k.main, [0, 0.44, 0.36], [0.33 * f, 0.3 * f, 0.4 * f], [0.2, 0, 0]);
  k.lump(B, k.main, [0, 0.36, 0.58 * f], [0.13, 0.13, 0.14]);
  k.lump(B, k.dark, [0, 0.36, -0.1], [0.185, 0.125, 0.22]);
  k.lump(B, k.dark, [0, 0.38, -0.25], [0.12, 0.095, 0.1]);
  k.bone(B, [0, 0.37, 0.02], [0, 0.38, 0.16], 0.06, 0.07, k.dark);
  // Furrows run out from the middle of the back; the hind part has bands.
  for (let i = 0; i < 6; i++) k.dig(B, [Math.sin(i * 1.047 + 0.5) * 0.11, 0.49, -0.1 + Math.cos(i * 1.047 + 0.5) * 0.13], [0.012, 0.03, 0.07], [0, i * 1.047 + 0.5, 0]);
  if (o.mark === undefined) k.pair((s) => { for (let i = 0; i < 4; i++) k.hard(() => k.lump(B, k.dark, [s * 0.1 * f, 0.4 + (0.225 - i * i * 0.012) * f, 0.18 + i * 0.11 * f], [0.075 * f, 0.012, 0.025 * f], [0.1 + i * 0.12, s * 0.5, -s * 0.42])); });
  k.pair((s) => k.bone(B, [s * 0.04, 0.35, 0.68 * f], [s * 0.06, 0.37, 0.77 * f], 0.026, 0.012, k.dark));
  if (o.mark !== undefined) { const m = k.mat(o.mark, { emissive: o.mark, emissiveIntensity: 0.2 }); k.hard(() => k.pair((s) => k.put(B, cone(0.085, 0.15, 20), m, [0, 0.4 + 0.238 * f, 0.34 + s * 0.055], [s > 0 ? -PI / 2 + 0.1 : PI / 2 + 0.1, 0, 0], [1, 1, 0.25]))); }
  for (let i = 0; i < 4; i++) k.pair((s) => {
    const a = -0.95 + i * 0.6, c = Math.cos(a), d = Math.sin(a), r = o.hairy ? 0.062 : 0.044, m = i % 2 ? k.main : k.dark;
    k.crawler([s * 0.14, 0.36, -0.14 + i * 0.06], [s * (0.14 + c * 0.38), 0.86, -0.12 + d * 0.44], [s * (0.16 + c * 0.78), 0.01, -0.1 + d * 0.85], r, m);
  });
  if (!o.rider) {
    k.pair((s) => {
      k.bone(B, [s * 0.05, 0.36, -0.28], [s * 0.085, 0.23, -0.43], 0.075, 0.066, k.main);
      k.bone(B, [s * 0.085, 0.22, -0.44], [s * 0.04, 0.02, -0.44], 0.04, 0.003, wet(k, 0x1a0606));
      k.bone(B, [s * 0.1, 0.33, -0.24], [s * 0.16, 0.36, -0.42], 0.024, 0.02, k.dark);
      k.bone(B, [s * 0.16, 0.36, -0.42], [s * 0.13, 0.22, -0.52], 0.022, 0.024, k.dark);
    });
    const eye = k.mat(0x380404, { emissive: 0xff2020, emissiveIntensity: 0.55, roughness: 0.06 }, "glass");
    k.hard(() => { for (const [x, y, z, r] of [[0.04, 0.42, -0.34, 0.042], [0.105, 0.42, -0.3, 0.028], [0.055, 0.485, -0.29, 0.024], [0.125, 0.47, -0.235, 0.02]]) k.pair((s) => k.lump(B, eye, [s * x, y, z], r)); });
  }
  o.rider?.(k);
  return k.finish(o.rider ? 1.4 : 0.8);
}

export function scorpion(k: Kit): Parts {
  k.hide = "chitin";
  k.along = true;
  for (let i = 0; i < 4; i++) k.put(k.body, sph(1), i % 2 ? k.dark : k.main, [0, 0.26, -0.22 + i * 0.16], [0, 0, 0], [0.22 - i * 0.02, 0.13, 0.14]);
  for (let i = 0; i < 4; i++) k.pair((s) => k.crawler([s * 0.15, 0.25, -0.18 + i * 0.1], [s * 0.4, 0.36, -0.24 + i * 0.16], [s * 0.6, 0.01, -0.28 + i * 0.22], 0.028, k.dark));
  k.pair((s) => {
    const a = k.joint(k.body, [s * 0.14, 0.27, -0.3]);
    k.bone(a, [0, 0, 0], [s * 0.26, 0.04, -0.14], 0.05, 0.045, k.main);
    k.bone(a, [s * 0.26, 0.04, -0.14], [s * 0.22, 0.03, -0.36], 0.045, 0.05, k.main);
    pincer(k, a, [s * 0.22, 0.03, -0.4], s, 1);
    k.P.arms.push(a);
  });
  // The tail arches over the back, sting forward.
  const pts: V3[] = [[0, 0.28, 0.34], [0, 0.42, 0.6], [0, 0.68, 0.7], [0, 0.94, 0.6], [0, 1.06, 0.36]];
  for (let i = 0; i < 4; i++) {
    k.bone(k.body, pts[i], pts[i + 1], 0.08 - i * 0.009, 0.07 - i * 0.009, i % 2 ? k.dark : k.main);
    k.put(k.body, sph(0.078 - i * 0.008), k.main, pts[i + 1]);
  }
  k.put(k.body, sph(0.085), k.main, [0, 1.06, 0.3]);
  k.bone(k.body, [0, 1.05, 0.26], [0, 0.88, 0.1], 0.045, 0.004, k.mat(0x301010));
  k.eyes(k.body, 0.35, -0.33, 0.05, 0.022, 0xff3030);
  return k.finish(1.15);
}

function pincer(k: Kit, p: THREE.Object3D, at: V3, s: number, q: number): void {
  const c = k.joint(p, at), tip = k.mat(0x241814, { roughness: 0.3 });
  c.scale.setScalar(q);
  k.lump(c, k.main, [0, 0, -0.05], [0.1, 0.07, 0.14]);
  const f: V3[] = [[s * 0.055, 0, -0.14], [s * 0.095, 0, -0.24], [s * 0.065, 0, -0.33], [s * 0.005, 0, -0.39]], g: V3[] = [[-s * 0.05, 0, -0.13], [-s * 0.075, 0, -0.22], [-s * 0.05, 0, -0.3], [0, 0, -0.35]];
  for (let i = 0; i < 3; i++) { k.bone(c, f[i], f[i + 1], [0.05, 0.04, 0.024][i], [0.04, 0.024, 0.005][i], i < 2 ? k.main : tip); k.bone(c, g[i], g[i + 1], [0.04, 0.032, 0.02][i], [0.032, 0.02, 0.005][i], i < 2 ? k.main : tip); }
  k.hard(() => { for (let i = 0; i < 4; i++) k.lump(c, ivory(k), [s * (0.045 + Math.sin(i) * 0.012), 0, -0.2 - i * 0.04], 0.012); });
}

export function crab(k: Kit, o: { fire?: boolean; big?: boolean } = {}): Parts {
  k.hide = "chitin";
  k.put(k.body, sph(1), k.main, [0, 0.4, 0], [0, 0, 0], [0.5, 0.31, 0.4]);
  k.put(k.body, sph(1), k.pale, [0, 0.33, -0.015], [0, 0, 0], [0.45, 0.25, 0.385]);
  // The rim of the shell has points, its back has warts, and the mouth is a pair of shutters.
  for (let i = 0; i < 22; i++) { const a = i * 0.2856; k.lump(k.body, k.main, [Math.sin(a) * 0.495, 0.4, Math.cos(a) * 0.395], [0.045, 0.035, 0.045]); }
  for (let i = 0; i < 24; i++) { const a = i * 2.4, r = Math.sqrt(i / 24) * 0.85; k.lump(k.body, k.main, [Math.sin(a) * r * 0.5, 0.4 + 0.31 * Math.sqrt(1 - r * r), Math.cos(a) * r * 0.4], 0.02 + 0.012 * (i % 3)); }
  k.pair((s) => { k.lump(k.body, k.main, [s * 0.045, 0.33, -0.4], [0.042, 0.08, 0.03]); k.bone(k.body, [s * 0.05, 0.44, -0.3], [s * 0.1, 0.56, -0.46], 0.007, 0.002, k.dark); });
  for (let i = 0; i < 3; i++) k.pair((s) => k.crawler([s * 0.34, 0.33, -0.1 + i * 0.16], [s * 0.64, 0.46, -0.14 + i * 0.22], [s * 0.82, 0.01, -0.18 + i * 0.27], 0.07, k.main));
  k.pair((s) => {
    const a = k.joint(k.body, [s * 0.34, 0.4, -0.26]);
    k.bone(a, [0, 0, 0], [s * 0.22, 0.08, -0.16], 0.085, 0.075, k.main);
    k.bone(a, [s * 0.22, 0.08, -0.16], [s * 0.06, 0.08, -0.32], 0.075, 0.085, k.main);
    pincer(k, a, [s * 0.04, 0.08, -0.38], s, s > 0 || o.big ? 2.2 : 1.6);
    k.P.arms.push(a);
    k.bone(k.body, [s * 0.12, 0.58, -0.28], [s * 0.15, 0.8, -0.36], 0.034, 0.028, k.main);
    k.put(k.body, sph(0.062), k.mat(0x101010, { roughness: 0.1 }), [s * 0.15, 0.83, -0.37]);
  });
  for (let i = 0; i < 5; i++) { const at: V3 = [(i - 2) * 0.16, 0.69 - (i - 2) ** 2 * 0.03, 0.05]; if (o.fire) flame(k, k.body, at, 0.42 - Math.abs(i - 2) * 0.06, 0.16, FIRE, [0.2, 0, -(i - 2) * 0.2], i); else k.put(k.body, cone(0.06, 0.15), k.dark, at); }
  return k.finish(0.95);
}

export function insect(k: Kit, o: { kind: "beetle" | "ant" | "roach" | "bee" | "wasp" | "mosquito" | "moth"; stripes?: boolean; horn?: boolean; metal?: boolean; wing?: number }): Parts {
  k.hide = "chitin";
  k.along = true;
  k.thin = true;
  const fly = ["bee", "wasp", "mosquito", "moth"].includes(o.kind), y = fly ? 0 : 0.28, body = o.metal ? k.metal(0xb08040) : k.main, dark = k.mat(0x201810);
  const narrow = o.kind === "wasp" || o.kind === "mosquito" || o.kind === "ant";
  if (o.kind === "beetle" || o.kind === "roach") {
    const w = o.kind === "roach" ? 0.24 : 0.31, h = o.kind === "roach" ? 0.13 : 0.25;
    k.put(k.body, sph(1), dark, [0, y, 0.12], [0, 0, 0], [w * 0.94, h * 0.7, 0.4]);
    // Wing cases meet along the back.
    k.pair((s) => { const m = o.metal ? body : k.mat(k.colour, { roughness: 0.22, metalness: 0.25 }, "chitin"), g = k.joint(k.body, [s * w * 0.42, y + 0.03, 0.14], [0, s * 0.1, 0]); k.hard(() => { k.lump(g, m, [0, 0, 0], [w * 0.56, h, 0.42]); for (let i = 0; i < 4; i++) k.lump(g, m, [(i - 1.5) * w * 0.22, h * 0.07, 0], [w * 0.07, h * Math.sqrt(1 - ((i - 1.5) * 0.39) ** 2), 0.39]); }); });
    k.put(k.body, sph(1), k.dark, [0, y, -0.26], [0, 0, 0], [w * 0.74, h * 0.8, 0.16]);
  } else {
    // Waisted: abdomen, thorax, head.
    const n = narrow ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const r = (narrow ? 0.165 : 0.31) * [0.8, 1, 0.85, 0.5][i];
      k.put(k.body, sph(1), o.stripes && i % 2 ? dark : body, [0, y - (fly ? i * 0.03 : -0.02), 0.14 + i * (narrow ? 0.15 : 0.16)], [0, 0, 0], [r, r, narrow ? 0.13 : 0.16]);
    }
    k.put(k.body, sph(1), o.stripes ? (o.kind === "bee" ? k.mat(0xc08a30) : dark) : k.dark, [0, y, -0.08], [0, 0, 0], narrow ? [0.17, 0.17, 0.19] : [0.23, 0.22, 0.22]);
    if (o.kind === "bee" || o.kind === "wasp") k.bone(k.body, [0, y - 0.08, narrow ? 0.66 : 0.54], [0, y - 0.2, narrow ? 0.95 : 0.85], 0.05, 0.003, dark);
  }
  const h = k.joint(k.body, [0, y + 0.02, o.kind === "beetle" || o.kind === "roach" ? -0.42 : -0.32]);
  h.scale.setScalar(fly ? 1.4 : 1.25);
  k.put(h, sph(1), k.dark, [0, 0, 0], [0, 0, 0], [0.13, 0.12, 0.12]);
  k.pair((s) => {
    k.put(h, sph(1), k.mat(fly ? 0x802020 : 0x151515, { roughness: 0.15 }), [s * 0.09, 0.03, -0.05], [0, 0, 0], [0.055, 0.075, 0.065]);
    k.bone(h, [s * 0.04, 0.09, -0.06], [s * 0.14, 0.24, -0.24], 0.014, 0.01, dark);
    k.bone(h, [s * 0.14, 0.24, -0.24], [s * 0.2, 0.2, -0.4], o.kind === "moth" ? 0.03 : 0.01, 0.005, dark);
    if (!fly) k.bone(h, [s * 0.06, -0.04, -0.09], [s * 0.015, -0.05, -0.25], 0.026, 0.006, k.mat(0x503020));
    for (let i = 0; i < 3; i++) {
      const z = -0.16 + i * 0.13;
      if (fly) k.crawler([s * 0.08, y - 0.1, z], [s * 0.2, y - 0.16, z + 0.04], [s * 0.17, y - 0.44, z + 0.14], 0.028, dark);
      else k.crawler([s * 0.16, y - 0.03, -0.25 + i * 0.2], [s * 0.4, y + 0.1, -0.34 + i * 0.28], [s * 0.56, 0.01, -0.42 + i * 0.38], 0.044, dark);
    }
  });
  if (o.kind === "mosquito") k.bone(h, [0, -0.04, -0.08], [0, -0.26, -0.42], 0.018, 0.003, dark);
  if (o.horn) k.bone(h, [0, 0.07, -0.06], [0, 0.36, -0.3], 0.05, 0.01, k.dark);
  if (fly) {
    const moth = o.kind === "moth";
    k.pair((s) => {
      const g = k.joint(k.body, [s * 0.07, y + 0.12, -0.08]);
      const m = moth ? k.mat(o.wing ?? k.colour) : k.mat(0xe8f4ff, { transparent: true, opacity: 0.45, roughness: 0.1 });
      const out: [number, number][] = moth ? [[0, 0], [0.75, 0.42], [0.9, 0.2], [0.68, -0.08], [0.6, -0.45], [0.35, -0.5], [0, -0.12]] : [[0, 0], [0.45, 0.12], [0.72, 0.04], [0.68, -0.1], [0.3, -0.14], [0, -0.04]];
      k.put(g, sheet(moth ? "mothR" : "flyR", out, true), m, [0, 0, 0], [-PI / 2, 0, 0], [s, 1, 0.4]);
      const vein = moth ? k.mat(shade(o.wing ?? k.colour, 0.5)) : dark;
      k.hard(() => { for (let i = 0; i < (moth ? 7 : 4); i++) { const a = moth ? 0.5 - i * 0.24 : 0.2 - i * 0.13, l = moth ? 0.8 - Math.abs(i - 1.5) * 0.06 : 0.66 - i * 0.07; k.bone(g, [0, 0.006, 0], [s * l * Math.cos(a), 0.006, -l * Math.sin(a)], 0.009, 0.003, vein); } });
      if (moth) {
        k.hard(() => { [[0.58, -0.12, 1], [0.42, 0.24, 0.7]].forEach(([x, z, q]) => { k.put(g, cyl(0.1, 0.1, 0.03, 24), dark, [s * x, 0.004, z], [0, 0, 0], q); k.put(g, cyl(0.08, 0.08, 0.036, 24), k.pale, [s * x, 0.004, z], [0, 0, 0], q); k.put(g, cyl(0.045, 0.045, 0.042, 24), dark, [s * x, 0.004, z], [0, 0, 0], q); }); });
        for (let i = 0; i < 8; i++) k.lump(k.body, k.mat(mix(k.colour, 0xffffff, 0.3), {}, "fur"), [Math.sin(i * 0.8) * 0.1, y + Math.cos(i * 0.8) * 0.1, -0.16], 0.075);
      } else k.put(g, sheet("flyR", out, true), m, [0, -0.01, 0.1], [-PI / 2, 0, -s * 0.5], [s * 0.7, 0.8, 0.4]);
      k.P.wings.push(g);
    });
    k.P.flap = moth ? [7, 0.6] : [40, 0.35];
    k.body.position.y = 1.1;
    k.P.floats = true;
    return k.finish(1.5);
  }
  return k.finish(0.7);
}

// ---------------------------------------------------------------- air and water

export function bat(k: Kit, o: { fire?: boolean } = {}): Parts {
  k.hide = "fur";
  const B = k.body, pink = k.mat(mix(k.colour, 0x8a5048, 0.6), {}, "skin");
  k.lump(B, k.main, [0, 0, 0], [0.145, 0.2, 0.15], [0.3, 0, 0]);
  k.lump(B, k.pale, [0, 0.05, -0.07], [0.11, 0.13, 0.1]);
  for (let i = 0; i < 10; i++) { const a = i * 0.628; k.bone(B, [Math.sin(a) * 0.1, 0.12, -0.06 + Math.cos(a) * 0.09], [Math.sin(a) * 0.15, 0.04, -0.06 + Math.cos(a) * 0.14], 0.05, 0.012, k.main); }
  const h = k.joint(B, [0, 0.17, -0.13]);
  h.userData.fine = 1.3;
  k.lump(h, k.main, [0, 0.01, 0.01], [0.115, 0.11, 0.115]);
  k.lump(h, k.main, [0, -0.035, -0.09], [0.062, 0.05, 0.06]);
  k.dig(h, [0, -0.068, -0.135], [0.042, 0.02, 0.045]);
  k.lump(h, k.dark, [0, -0.088, -0.095], [0.04, 0.018, 0.045]);
  // A leaf-shaped nose, and enormous ears.
  k.hard(() => { k.lump(h, pink, [0, -0.005, -0.146], [0.026, 0.018, 0.014]); k.put(h, cone(0.018, 0.055, 12), pink, [0, 0.03, -0.14], [0.25, 0, 0], [1, 1, 0.4]); });
  k.pair((s) => {
    ear(k, h, [s * 0.085, 0.165, 0.01], 0.07, 0.24, [-0.05, -s * 0.2, -s * 0.28], k.dark);
    k.hard(() => k.put(h, cone(0.008, 0.045, 8), ivory(k), [s * 0.02, -0.068, -0.138], [PI, 0, 0]));
    k.bone(B, [s * 0.06, -0.14, 0.04], [s * 0.07, -0.28, 0.06], 0.024, 0.014, k.dark);
    for (let i = -1; i <= 1; i++) k.hard(() => k.bone(B, [s * 0.07, -0.28, 0.06], [s * 0.07 + i * 0.018, -0.33, 0.03], 0.008, 0.002, k.dark));
  });
  k.eyes(h, 0.03, -0.088, 0.056, 0.022, 0xff4020);
  k.batWings([0.1, 0.04, 0.02], 0.85, k.dark, k.main);
  k.P.flap = [13, 0.65];
  if (o.fire) flames(k, B, 5, (t) => [0, 0.16 - t * 0.26, 0.1 + t * 0.03], 0.13);
  B.position.y = 1.25;
  k.P.floats = true;
  return k.finish(1.6);
}

export function bird(k: Kit, o: { tail?: number; crest?: boolean; beak?: number; glow?: boolean } = {}): Parts {
  k.hide = "hair";
  k.along = true;
  const B = k.body, horn = k.mat(0xd89a28, { roughness: 0.35 }, "bone"), L = o.tail ?? 0.3, b = o.beak ?? 0.17;
  k.lump(B, k.main, [0, 0, 0.02], [0.155, 0.155, 0.27], [0.15, 0, 0]);
  k.lump(B, k.pale, [0, -0.035, -0.06], [0.14, 0.14, 0.2], [0.25, 0, 0]);
  k.bone(B, [0, 0.0, 0.16], [0, 0.02, 0.36], 0.1, 0.035, k.main);
  k.bone(B, [0, 0.04, -0.17], [0, 0.16, -0.27], 0.1, 0.08, k.main);
  // Rows of breast feathers.
  for (let i = 0; i < 24; i++) { const a = (i % 6 - 2.5) * 0.42, t = Math.floor(i / 6); k.bone(B, [Math.sin(a) * 0.11, 0.07 - Math.cos(a) * 0.08 - t * 0.02, -0.24 + t * 0.07], [Math.sin(a) * 0.15, 0.02 - Math.cos(a) * 0.14 - t * 0.02, -0.15 + t * 0.08], 0.03, 0.008, t % 2 ? k.pale : k.main); }
  const h = k.joint(B, [0, 0.18, -0.29]);
  h.userData.fine = 1.3;
  k.lump(h, k.main, [0, 0, 0], [0.09, 0.092, 0.108]);
  k.pair((s) => k.bone(h, [s * 0.03, 0.055, -0.085], [s * 0.072, 0.056, -0.02], 0.014, 0.017, k.main));
  k.bone(h, [0, 0.005, -0.085], [0, 0.0, -0.085 - b * 0.55], 0.042, 0.026, horn);
  k.bone(h, [0, 0.0, -0.085 - b * 0.55], [0, -0.035, -0.085 - b], 0.026, 0.004, horn);
  k.bone(h, [0, -0.028, -0.075], [0, -0.032, -0.085 - b * 0.7], 0.026, 0.005, k.mat(0xb07818, { roughness: 0.4 }, "bone"));
  k.eyes(h, 0.026, -0.055, 0.073, 0.018, o.glow ? 0xffa020 : 0xd09020);
  if (o.crest) for (let i = 0; i < 5; i++) { const j = k.joint(h, [0, 0.07, 0.01], [-0.35 - i * 0.22 + 0.2, (i - 2) * 0.15, 0]); k.put(j, plume(), k.glow(0xffc040, 0.9, { side: THREE.DoubleSide }), [0, 0, 0], [0, 0, 0], [0.045, 0.05, 0.28 - i * 0.02]); }
  const tail = k.mat(shade(k.colour, 0.55), { side: THREE.DoubleSide });
  for (let i = -3; i <= 3; i++) k.put(B, plume(), o.glow ? k.glow(mix(k.colour, 0xffa020, 0.3), 0.5, { side: THREE.DoubleSide }) : tail, [i * 0.014, 0.02 + (3 - Math.abs(i)) * 0.004, 0.24], [0.06, i * 0.14, 0], [0.085, 0.07, L * (1.15 - Math.abs(i) * 0.06) + 0.08]);
  k.pair((s) => {
    k.bone(B, [s * 0.06, -0.08, 0.06], [s * 0.06, -0.2, 0.1], 0.045, 0.016, k.main);
    k.hard(() => { k.bone(B, [s * 0.06, -0.19, 0.1], [s * 0.06, -0.28, 0.08], 0.011, 0.01, horn); for (let i = 0; i < 4; i++) { const a = [0.5, 0, -0.5, PI][i], x = s * 0.06 - Math.sin(a) * 0.055, z = 0.08 - Math.cos(a) * 0.055; k.bone(B, [s * 0.06, -0.28, 0.08], [x, -0.292, z], 0.01, 0.007, horn); k.bone(B, [x, -0.292, z], [x - Math.sin(a) * 0.02, -0.312, z - Math.cos(a) * 0.02], 0.006, 0.001, k.mat(0x1c1814, {}, "bone")); } });
  });
  k.featherWings([0.1, 0.07, -0.08], 0.75, o.glow ? k.glow(k.colour, 0.6) : k.main, k.dark);
  k.P.flap = [9, 0.6];
  B.position.y = 1.2;
  k.P.floats = true;
  return k.finish(1.6);
}

export function fish(k: Kit, o: { shark?: boolean; bones?: boolean; rock?: boolean } = {}): Parts {
  k.hide = o.shark ? "skin" : "scale";
  k.along = true;
  k.thin = true;
  const belly = k.mat(mix(k.colour, 0xffffff, 0.6));
  k.put(k.body, sph(1), k.main, [0, 0, 0], [0, 0, 0], [0.18, o.shark ? 0.2 : 0.27, 0.52]);
  k.put(k.body, sph(1), belly, [0, -0.04, -0.02], [0, 0, 0], [0.165, o.shark ? 0.18 : 0.24, 0.48]);
  const t = k.joint(k.body, [0, 0, 0.4]);
  k.bone(t, [0, 0, 0], [0, 0, 0.26], 0.11, 0.05, k.main);
  k.put(t, sheet("finR", [[-0.04, 0.03], [0.12, 0.16], [0.3, 0.34], [0.2, 0.02], [0.28, -0.28], [0.12, -0.13], [-0.04, -0.03]], true), k.dark, [-0.01, 0, 0.22], [0, -PI / 2, 0]);
  k.P.sway.push(t);
  k.put(k.body, sheet("dorsalR", [[-0.16, -0.03], [-0.02, 0.14], [0.14, 0.28], [0.12, 0.1], [0.18, -0.03]], true), k.dark, [-0.01, o.shark ? 0.17 : 0.23, 0], [0, -PI / 2, 0]);
  k.pair((s) => {
    k.put(k.body, sheet("dorsalR", [[-0.16, -0.03], [-0.02, 0.14], [0.14, 0.28], [0.12, 0.1], [0.18, -0.03]], true), k.dark, [s * 0.14, -0.05, -0.12], [0, -PI / 2, -s * 1.9]);
    for (let i = 0; i < 6; i++) k.put(k.body, cone(0.016, 0.07), k.mat(0xffffff), [s * (0.03 + i * 0.016), -0.06, -0.49 + i * 0.022], [PI, 0, 0]);
  });
  k.dig(k.body, [0, -0.085, -0.5], [0.11, 0.022, 0.14]);
  k.pair((s) => { for (let i = 0; i < 4; i++) k.dig(k.body, [s * 0.18, 0, -0.2 + i * 0.035], [0.035, 0.085, 0.007], [0.2, 0, 0]); });
  k.eyes(k.body, 0.06, -0.36, o.shark ? 0.115 : 0.12, o.shark ? 0.026 : 0.035, o.shark ? 0 : 0xffe080);
  if (o.bones) for (let i = 0; i < 5; i++) k.put(k.body, torus(0.2, 0.02), k.mat(0xf0e8d0), [0, 0, -0.2 + i * 0.1], [0, 0, 0], [0.95, 1.25, 1]);
  if (o.rock) for (let i = 0; i < 10; i++) k.put(k.body, rock(i % 4), k.mat(0x807868, {}, "stone"), [Math.sin(i * 2.4) * 0.15, Math.cos(i * 2.4) * 0.19, -0.2 + i * 0.05], [i, 0, i], 0.085);
  k.body.position.y = 0.6;
  k.P.floats = true;
  return k.finish(1);
}

export function octopus(k: Kit, o: { arms?: number; eyes?: number; live?: boolean } = {}): Parts {
  k.hide = "slime";
  const B = k.body;
  k.lump(B, k.main, [0, 0.88, 0.14], [0.36, 0.48, 0.4], [-0.45, 0, 0]);
  k.lump(B, k.main, [0, 0.48, 0], [0.25, 0.2, 0.25]);
  for (let i = 0; i < 18; i++) { const u = -0.1 + ((i * 0.618) % 1) * 1.6, a = i * 2.4, r = 0.018 + 0.02 * ((i * 0.37) % 1); if (Math.cos(a) * Math.cos(u) < -0.55 && u < 0.6) continue; k.lump(B, i % 3 ? k.main : k.dark, [Math.sin(a) * Math.cos(u) * 0.3, 0.88 + Math.sin(u) * 0.46, 0.14 + Math.sin(u) * 0.2 + Math.cos(a) * Math.cos(u) * 0.38], r * 1.6); }
  k.pair((s) => k.bone(B, [s * 0.2, 0.42, 0.1], [s * 0.26, 0.38, 0.0], 0.06, 0.035, k.main));
  if (o.live) {
    const h = k.joint(B, [0, 0.6, 0.0]);
    k.P.face = new Face(k, h, { skin: k.colour, eyes: { y: 0.09, z: -0.235, spread: 0.12, r: 0.066, colour: 0xe0b020 }, brows: { colour: shade(k.colour, 0.5), w: 0.14 }, mouth: { y: -0.06, z: -0.272, w: 0.14, bow: 0.02, size: 1.4 } });
  } else { k.pair((s) => { k.lump(B, k.main, [s * 0.17, 0.68, -0.16], 0.125); bigEye(k, B, [s * 0.18, 0.68, -0.22], 0.1, 0xffc840, [0, -s * 0.45, 0]); k.bone(B, [s * 0.06, 0.73, -0.3], [s * 0.29, 0.81, -0.2], 0.035, 0.05, k.main); }); }
  const n = o.arms ?? 8, skin = hide(k);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * PI * 2, x = Math.sin(a), z = Math.cos(a), far = 0.85 + 0.12 * (i % 2), y = i % 3 === 1 ? 0.5 : 0.05;
    k.P.sway.push(...limb(k, B, { pts: [[x * 0.1, 0.38, z * 0.1], [x * 0.36, 0.34 + y * 0.3, z * 0.36], [x * far * 0.75, 0.1 + y * 0.5, z * far * 0.75], [x * far, 0.06 + y, z * far]], r: 0.135, sides: 6, steps: 6, curl: [i % 2 ? z * 0.6 : -z * 0.6, 1, i % 2 ? -x * 0.6 : x * 0.6], coil: 0.1, turns: 0.8, fat: 0.85, back: y < 0.1, joints: 2 }, skin));
  }
  return k.finish(1.3);
}

/** Comes up out of the water: mostly head, and most of that is mouth. */
export function kraken(k: Kit): Parts {
  k.hide = "slime";
  const B = k.body, h = k.joint(B, [0, 0.45, 0]), skin = hide(k), gum = k.mat(0x7a1c24, { roughness: 0.3 }, "skin");
  k.lump(h, k.main, [0, 0.45, 0.12], [0.62, 0.62, 0.6]);
  k.lump(h, k.main, [0, 0.1, 0], [0.6, 0.35, 0.55]);
  k.pair((s) => {
    k.lump(h, k.main, [s * 0.3, 0.8, 0.0], [0.3, 0.28, 0.36]);
    // Brows that meet over the mouth.
    k.bone(h, [s * 0.06, 0.42, -0.56], [s * 0.5, 0.6, -0.34], 0.1, 0.13, k.main);
    k.dig(h, [s * 0.34, 0.4, -0.52], [0.16, 0.13, 0.14]);
    bigEye(k, h, [s * 0.33, 0.4, -0.4], 0.15, 0xff3010, [0, -s * 0.5, 0], { glow: 0.7 });
  });
  k.dig(h, [0, 0.02, -0.56], [0.3, 0.26, 0.3]);
  k.hard(() => k.lump(h, k.mat(0x1c0408), [0, 0.04, -0.3], [0.34, 0.3, 0.16]));
  k.put(h, torus(1, 0.16), gum, [0, 0.02, -0.5], [0, 0, 0], [0.31, 0.27, 0.4]);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * PI * 2, c = Math.cos(a), d = Math.sin(a), l = d > 0 ? 0.3 : 0.2; k.hard(() => k.put(h, cone(0.045, l, 5), ivory(k), [c * 0.26, 0.02 + d * 0.22 - d * l * 0.3, -0.6], [0, 0, a + PI / 2])); }
  for (let i = 0; i < 9; i++) k.lump(h, i % 2 ? k.dark : k.main, [Math.sin(i * 2.4) * 0.42, 0.75 + 0.2 * Math.cos(i * 1.7), 0.15 + 0.3 * Math.cos(i * 2.4)], 0.08);
  for (let i = 0; i < 8; i++) {
    const a = 0.98 + (i / 7) * 4.32, x = -Math.sin(a), z = -Math.cos(a), up = i % 2 ? 0.75 : 0.12;
    k.P.sway.push(...limb(k, B, { pts: [[x * 0.4, 0.35, z * 0.4], [x * 0.85, 0.5, z * 0.85], [x * 1.1, 0.3 + up * 0.7, z * 1.1], [x * 1.25, 0.15 + up * 1.5, z * 1.25]], r: 0.2, steps: 7, curl: [-x, 0.4, -z], coil: 0.16, turns: 0.8, fat: 0.85, joints: 3 }, skin));
  }
  return k.finish(1.75);
}

/**
 * All arms and one eye. It is the one from concepts/tentacled-monstrosity.png, with its arms held closer. `fewer`: smaller kin,
 * without the huge arms or with the eye in the middle of nothing else.
 */
export function monstrosity(k: Kit, o: { eye?: number; arms?: boolean; skin?: Hide } = {}): Parts {
  const g = k.joint(k.body, [0, 0, 0]), skin = hide(k, o.skin ?? (o.eye === undefined ? { back: 0x3f9440, light: 0xc0f070, deep: 0x0d2622, under: 0xb9b56a } : undefined)), E: V3 = [0, 1.6, -0.5], R = 0.74;
  g.scale.setScalar(0.62);
  // Arms that slap and crush: far too big for it.
  if (o.arms !== false) k.pair((s) => k.P.arms.push(limb(k, g, { pts: [[s * 0.55, 1.8, 0.2], [s * 1.1, 2.45, 0.1], [s * 1.75, 2.5 + s * 0.14, -0.35], [s * 2.0, 1.7 + s * 0.2, -0.95], [s * 1.8, 0.95 + s * 0.22, -1.4]], r: 0.5, sides: 7, steps: 10, curl: [-s, 0.25, -0.35], coil: 0.3, turns: 0.85, fat: 0.85, joints: 3 }, skin).map((j, i) => { if (i) k.P.sway.push(j); return j; })[0]));
  // It stands on four more, knees out, the ends bent up off the ground.
  k.pair((s) => {
    k.P.legs.push(limb(k, g, { pts: [[s * 0.5, 1.15, -0.05], [s * 0.95, 1.15, -0.45], [s * 1.25, 0.45, -0.85], [s * 1.4, 0.13, -1.25]], r: 0.38, steps: 8, curl: [s * 0.1, 1, 0.1], coil: 0.22, turns: 0.7, back: true }, skin)[0]);
    k.P.legs.push(limb(k, g, { pts: [[s * 0.45, 1.25, 0.6], [s * 1.05, 1.2, 0.85], [s * 1.4, 0.42, 1.1], [s * 1.65, 0.13, 1.3]], r: 0.38, steps: 8, curl: [0, 1, 0], coil: 0.22, turns: 0.75, back: true }, skin)[0]);
  });
  // A mane that never lies down.
  ([[-0.5, 2.3, 0.3, -1.15, 3.3, 0.35, -1], [0.1, 2.45, 0.35, 0.3, 3.65, 0.4, 1], [0.52, 2.25, 0.4, 1.3, 3.15, 0.6, 1], [-0.22, 2.35, 0.6, -0.5, 3.2, 1.15, -1], [0.3, 2.1, 0.9, 0.75, 2.6, 1.6, 1], [-0.45, 1.95, 0.9, -1.1, 2.2, 1.55, -1]] as const).forEach(([x, y, z, X, Y, Z, s], i) =>
    k.P.sway.push(...limb(k, g, { pts: [[x * 0.8, y - 0.35, z], [x * 1.15 - s * 0.08, y + (Y - y) * 0.4, z + (Z - z) * 0.3], [X, Y, Z]], r: 0.26 + 0.04 * (i % 2), sides: 5, steps: 6, curl: [s, i === 1 ? 0.1 : 0, i > 2 ? 0.5 : -0.35], coil: 0.2, turns: 0.72, joints: 2 }, skin)));
  // The rim of the eye is roots too: they start at its edge, cling to it, and then let go.
  ([[-1.0, 0.55, 1.0], [-0.52, 0.72, 1.25], [0.02, 0.8, 1.0], [0.5, 0.74, 1.35], [0.98, 0.52, 1.05], [-0.95, -0.5, 0.75], [-0.45, -0.75, 1.0], [0.12, -0.86, 0.8], [0.6, -0.68, 1.05], [1.08, -0.42, 0.7]] as const).forEach(([az, el, len], i) => {
    const on = (e: number, q: number, a: number = az): V3 => [E[0] + Math.sin(a) * Math.cos(e) * R * q, E[1] + Math.sin(e) * R * q, E[2] - Math.cos(a) * Math.cos(e) * R * q], up = el > 0, s = Math.sign(az), a = az * 1.12;
    const free = on(el * (up ? 1.75 : 1.8), 1.5, a), out = new THREE.Vector3(Math.sin(a) * 0.9, up ? 0.75 : -0.35, up ? -0.25 : -0.75).normalize().multiplyScalar(0.42 * len);
    k.P.sway.push(...limb(k, g, { pts: [on(up ? el * 0.95 : el * 1.25, 0.84), on(up ? el * 1.3 : el * 1.45, 1.2), free, [free[0] + out.x, free[1] + out.y, free[2] + out.z]], r: 0.17, sides: 5, steps: 6, curl: [s * (up ? 1 : 0.8), up ? -0.5 : 0.7, up ? -0.8 : -0.3], coil: 0.13 * len, turns: 0.75, fat: 0.8, back: i % 3 === 1 }, skin));
  });
  // The body is only what holds the eye and the roots together.
  sack(k, g, [0, 1.66, 0.1], [1, 0.95, 1.05], skin);
  bigEye(k, g, E, R * 0.985, o.eye ?? 0xf2c010, [0, 0, 0], { glow: 0.45 });
  lids(k, g, E, R, skin);
  return k.finish(2.2);
}

export function tentacle(k: Kit, o: { vine?: boolean } = {}): Parts {
  if (!o.vine) {
    const skin = hide(k);
    k.P.sway.push(...limb(k, k.body, { pts: [[0, -0.1, 0.1], [0.06, 0.5, 0.2], [-0.04, 1.1, 0.12], [0, 1.6, -0.12]], r: 0.34, sides: 7, steps: 9, curl: [0, -0.3, -1], coil: 0.24, turns: 0.8, fat: 0.8, joints: 4 }, skin));
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.5, x = Math.sin(a), z = Math.cos(a); limb(k, k.body, { pts: [[x * 0.1, 0.02, z * 0.1], [x * 0.35, 0.12, z * 0.35], [x * 0.55, 0.02, z * 0.55]], r: 0.15, sides: 5, steps: 4, curl: [0, 1, 0], coil: 0.06, turns: 0.4 }, skin); }
    return k.finish(1.8);
  }
  k.hide = "wood";
  k.put(k.body, sph(1), k.dark, [0, 0.05, 0], [0, 0, 0], [0.34, 0.14, 0.34]);
  const n = 8;
  let p = k.joint(k.body, [0, 0.05, 0], [-PI / 2, 0, 0]);
  for (let i = 0; i < n; i++) {
    const ra = 0.17 * (1 - i / (n + 1)), rb = 0.17 * (1 - (i + 1) / (n + 1));
    k.bone(p, [0, 0, 0], [0, 0, 0.23], ra, rb, k.main);
    k.put(p, sph(1), k.main, [0, 0, 0.23], [0, 0, 0], rb);
    k.pair((s) => k.put(p, leaf(), k.mat(0x50b040), [s * ra * 0.8, 0, 0.1], [0, 0, s > 0 ? 0.3 : PI - 0.3]));
    k.P.sway.push(p);
    p = k.joint(p, [0, 0, 0.23], [i < 4 ? -0.1 : 0.42, 0, 0]);
  }
  return k.finish(1.6);
}

// ---------------------------------------------------------------- soft things

export function blob(k: Kit, o: { eyes?: number; bubbles?: boolean; heads?: number; rock?: boolean; crown?: boolean } = {}): Parts {
  k.hide = o.rock ? "stone" : "slime";
  const B = k.body, jelly = o.rock ? k.main : k.mat(k.colour, { transparent: true, opacity: 0.74, roughness: 0.06, envMapIntensity: 1.3 }), b = k.joint(B, [0, 0, 0]);
  if (o.rock) k.put(b, rock(5), jelly, [0, 0.32, 0], [0, 0, 0], [0.56, 0.44, 0.56]);
  else {
    k.lump(b, jelly, [0, 0.3, 0], [0.48, 0.38, 0.48]);
    k.lump(b, jelly, [0, 0.07, 0], [0.63, 0.1, 0.61]);
    for (let i = 0; i < 9; i++) { const a = i * 0.698 + Math.sin(i * 3) * 0.2, q = 0.52 + 0.14 * ((i * 0.618) % 1); k.bone(b, [Math.sin(a) * 0.3, 0.2, Math.cos(a) * 0.3], [Math.sin(a) * q, 0.04, Math.cos(a) * q], 0.15, 0.06, jelly); }
    for (let i = 0; i < 7; i++) k.lump(b, jelly, [Math.sin(i * 2.4) * 0.3, 0.52 + 0.04 * Math.sin(i * 5), Math.cos(i * 2.4) * 0.28], 0.1 + 0.03 * (i % 3));
  }
  // Half-digested things drift inside: a nucleus, bones, bubbles.
  if (!o.rock) k.hard(() => {
    k.lump(B, k.dark, [0.05, 0.3, 0.05], [0.15, 0.13, 0.16]);
    for (let i = 0; i < 3; i++) { const x = Math.sin(i * 2.1) * 0.2, z = Math.cos(i * 2.1) * 0.2, y = 0.26 + i * 0.08, c = [Math.cos(i) * 0.08, 0.03, Math.sin(i) * 0.08]; k.bone(B, [x - c[0], y - c[1], z - c[2]], [x + c[0], y + c[1], z + c[2]], 0.012, 0.012, ivory(k)); k.pair((s) => k.lump(B, ivory(k), [x + s * c[0], y + s * c[1], z + s * c[2]], 0.02)); }
    for (let i = 0; i < 16; i++) k.lump(B, k.mat(mix(k.colour, 0xffffff, 0.6), { roughness: 0.05 }, "glass"), [Math.sin(i * 2.4) * 0.34 * ((i * 0.37) % 1), 0.2 + ((i * 0.618) % 1) * 0.36, Math.cos(i * 2.4) * 0.34], 0.012 + 0.02 * ((i * 0.23) % 1));
  });
  for (let i = 0; i < (o.heads ?? 0); i++) {
    const a = (i - ((o.heads ?? 1) - 1) / 2) * 0.62, x = Math.sin(a), up = 0.55 + 0.15 * (i % 2), skin = hide(k, { back: k.second, light: mix(k.second, 0xffffff, 0.5), deep: shade(k.second, 0.15), under: mix(k.second, 0xe0d8b0, 0.6) });
    const n = limb(k, B, { pts: [[x * 0.15, 0.4, 0], [x * 0.5, 0.5 + up * 0.6, 0], [x * 0.75, 0.5 + up, -0.2]], r: 0.13, steps: 6, curl: [0, -0.5, -1], coil: 0.12, turns: 0.3, fat: 0.35, joints: 2 }, skin);
    k.P.sway.push(...n);
  }
  const n = o.eyes ?? 2;
  if (n === 2) k.eyes(B, 0.46, -0.45, 0.15, 0.065);
  else for (let i = 0; i < n; i++) {
    const a = -PI + (i * 2.4) % (PI * 2), u = 0.3 + ((i * 0.37) % 1) * 0.5;
    eyeball(k, B, [Math.sin(a) * 0.5 * Math.cos(u), 0.3 + 0.4 * Math.sin(u), Math.cos(a) * 0.5 * Math.cos(u)], 0.07, a + PI, k.main);
  }
  if (o.crown) k.hard(() => {
    k.put(B, lathe("crown", CROWN), k.metal(0xe8b838), [0, 0.74, 0], [0, 0, 0], [0.18, 0.1, 0.18]);
    for (let i = 0; i < 8; i++) { const x = Math.cos(i * 0.785) * 0.18, z = Math.sin(i * 0.785) * 0.18; k.put(B, cone(0.034, 0.12, 12), k.metal(0xe8b838), [x, 0.845, z]); k.lump(B, k.metal(0xe8b838), [x, 0.91, z], 0.016); k.lump(B, k.mat(i % 2 ? 0xc01830 : 0x2040c0, { roughness: 0.05 }, "glass"), [x * 1.03, 0.74, z * 1.03], 0.022); }
  });
  k.P.tail.push(b);
  return k.finish(0.85);
}

function eyeball(k: Kit, p: THREE.Object3D, at: V3, r: number, yaw: number, lid?: THREE.Material, pitch = 0): void {
  const e = k.joint(p, at, [pitch, yaw, 0]), was = k.plain;
  k.plain = true;
  bigEye(k, e, [0, 0, 0], r, 0xd89018, [0, 0, 0], { white: true, glow: 0.25 });
  if (lid) { k.put(e, dome(1), lid, [0, 0, 0], [0.5, 0, 0], r * 1.13); k.put(e, dome(1), lid, [0, 0, 0], [PI - 0.6, 0, 0], r * 1.1); }
  k.plain = was;
}

export function slug(k: Kit, o: { shell?: boolean; trunk?: boolean; darts?: boolean } = {}): Parts {
  k.hide = "slime";
  k.put(k.body, sph(1), k.main, [0, 0.17, 0.1], [0, 0, 0], [0.21, 0.18, 0.62]);
  k.put(k.body, sph(1), k.pale, [0, 0.06, 0.1], [0, 0, 0], [0.25, 0.065, 0.7]);
  k.bone(k.body, [0, 0.2, -0.36], [0, 0.42, -0.52], 0.15, 0.12, k.main);
  k.put(k.body, sph(0.13), k.main, [0, 0.43, -0.53]);
  k.pair((s) => {
    const e = k.joint(k.body, [s * 0.06, 0.52, -0.56]);
    k.bone(e, [0, 0, 0], [s * 0.06, 0.2, -0.06], 0.024, 0.018, k.main);
    k.put(e, sph(0.038), k.mat(0x101010, { roughness: 0.1 }), [s * 0.06, 0.22, -0.065]);
    k.P.sway.push(e);
    k.bone(k.body, [s * 0.05, 0.4, -0.63], [s * 0.09, 0.36, -0.74], 0.02, 0.012, k.main);
  });
  // A frill along the foot, wrinkles and warts.
  for (let i = 0; i < 18; i++) k.pair((s) => k.lump(k.body, k.pale, [s * 0.245 * Math.sqrt(1 - ((i - 8.5) / 9.6) ** 2), 0.045, 0.1 + (i - 8.5) * 0.077], [0.045, 0.034, 0.07]));
  if (!o.shell) for (let i = 0; i < 46; i++) { const a = ((i * 0.618) % 1) * 2.6 - 1.3, z = -0.8 + (i / 46) * 1.6, q = Math.sqrt(1 - z * z); k.lump(k.body, i % 4 ? k.main : k.dark, [Math.sin(a) * 0.21 * q, 0.17 + Math.cos(a) * 0.18 * q, 0.1 + z * 0.62], [0.018, 0.014, 0.035]); }
  if (o.shell) {
    // A spiral that winds inwards and swells outwards, with growth ridges.
    const shell = k.mat(mix(shade(k.colour, 0.7), 0x9a6a3a, 0.6), { roughness: 0.35 }, "bone"), band = k.mat(mix(shade(k.colour, 0.5), 0x5a3418, 0.6), { roughness: 0.35 }, "bone"), at = (i: number): [V3, number] => { const t = i / 40, a = i * 0.38 + 2.2, r = 0.25 * (1 - t) ** 0.9 + 0.012; return [[0.02 + t * 0.12, 0.5 - Math.cos(a) * r, 0.14 + Math.sin(a) * r], 0.17 * (1 - t) + 0.02]; };
    for (let i = 0; i < 40; i++) { const [p, r] = at(i); k.lump(k.body, i % 5 === 4 ? band : shell, p, [r * 1.15, r, r]); k.lump(k.body, i % 5 === 4 ? band : shell, [0.04 - p[0], p[1], p[2]], [r * 1.15, r, r]); }
  }
  if (o.trunk) k.chain(k.body, [0, 0.4, -0.6], [2.2, 0, 0], 0.5, 0.06, 4, k.main, [0.2, 0, 0], 0.5);
  if (o.darts) for (let i = 0; i < 8; i++) k.put(k.body, cone(0.018, 0.22, 4), k.mat(0xf0e8d0), [(i % 2 ? 1 : -1) * 0.07, 0.4, -0.2 + i * 0.09], [-0.5, 0, (i % 2 ? -1 : 1) * 0.25]);
  return k.finish(0.85);
}

/** Lumps of wrong flesh with too many eyes, mouths and limbs. */
export function aberration(k: Kit, o: { tentacles?: number; eyes?: number; limbs?: boolean; maw?: boolean; spikes?: boolean; seed?: number } = {}): Parts {
  k.hide = "slime";
  const seed = o.seed ?? 1, R = (i: number) => { const v = Math.sin(i * 12.9 + seed * 78.2) * 43758.5; return v - Math.floor(v); };
  const flesh = k.mat(k.colour, { roughness: 0.3 }), raw = k.mat(mix(k.colour, 0x8a2840, 0.5), { roughness: 0.22 });
  k.lump(k.body, flesh, [0, 0.62, 0], [0.4, 0.38, 0.38]);
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, e = R(i) * 1.9 - 0.7, r = 0.09 + R(i + 20) * 0.12;
    k.lump(k.body, i % 4 === 1 ? raw : flesh, [Math.sin(a) * 0.34 * Math.cos(e), 0.62 + Math.sin(e) * 0.33, Math.cos(a) * 0.34 * Math.cos(e)], [r, r * (0.8 + R(i + 5) * 0.4), r]);
  }
  // Sinews stretch over it.
  for (let i = 0; i < 9; i++) { const a = R(i + 31) * 6.28, b = a + 0.5 + R(i + 32), y = 0.4 + R(i + 33) * 0.45; k.bone(k.body, [Math.sin(a) * 0.4, y, Math.cos(a) * 0.38], [Math.sin(b) * 0.4, y + 0.2 - R(i + 34) * 0.4, Math.cos(b) * 0.38], 0.028, 0.02, raw); }
  for (let i = 0; i < (o.eyes ?? 4); i++) {
    const a = PI + (R(i + 40) - 0.5) * 2, u = (R(i + 60) - 0.3) * 1.1, r = 0.055 + R(i + 80) * 0.045, p: V3 = [Math.sin(a) * 0.44 * Math.cos(u), 0.62 + 0.44 * Math.sin(u), Math.cos(a) * 0.44 * Math.cos(u)];
    k.lump(k.body, flesh, [p[0] * 0.95, 0.62 + (p[1] - 0.62) * 0.95, p[2] * 0.95], r * 1.2);
    eyeball(k, k.body, [p[0] * 1.12, 0.62 + (p[1] - 0.62) * 1.12, p[2] * 1.12], r, a + PI, i % 2 ? raw : flesh);
  }
  if (o.maw !== false) {
    k.dig(k.body, [0, 0.46, -0.44], [0.2, 0.085, 0.14]);
    k.put(k.body, torus(1, 0.16), raw, [0, 0.46, -0.37], [0.15, 0, 0], [0.2, 0.095, 0.22]);
    k.hard(() => { k.lump(k.body, k.mat(0x2a0610, { roughness: 0.2 }), [0, 0.46, -0.3], [0.2, 0.09, 0.1]); });
    for (let i = 0; i < 18; i++) { const a = (i / 18) * PI * 2; k.hard(() => k.put(k.body, cone(0.016, 0.085 + 0.03 * (i % 2), 8), ivory(k), [Math.cos(a) * 0.17, 0.46 + Math.sin(a) * 0.075, -0.44], [(Math.sin(a) > 0 ? PI : 0) - Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.6 * Math.sign(Math.sin(a) || 1) * -1])); }
  }
  const n = o.tentacles ?? 0;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * PI * 2;
    const x = Math.sin(a), z = Math.cos(a), up = i % 2 ? 0 : 1, far = 0.8 + 0.2 * R(i + 90);
    k.P.sway.push(...limb(k, k.body, { pts: [[x * 0.2, 0.55, z * 0.2], [x * 0.55, 0.55 + up * 0.35, z * 0.55], [x * far, 0.08 + up * (0.9 + 0.3 * R(i + 91)), z * far]], r: 0.15, steps: 6, curl: [z * 0.5, up ? -0.6 : 1, -x * 0.5], coil: 0.12, turns: 0.8, fat: 0.9, back: !up, joints: 2 }, hide(k)));
  }
  if (o.limbs ?? n === 0) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.leg(sx * 0.22, 0.42, sz * 0.17, 0.42, 0.072, flesh, ivory(k));
    k.pair((s) => {
      const a = k.joint(k.body, [s * 0.36, 0.68, -0.08]);
      k.bone(a, [0, 0, 0], [s * 0.22, -0.12, -0.12], 0.095, 0.06, flesh);
      k.bone(a, [s * 0.22, -0.12, -0.12], [s * 0.18, -0.2, -0.42], 0.065, 0.045, flesh);
      for (let i = -1; i <= 1; i++) { k.bone(a, [s * 0.18 + i * 0.025, -0.2, -0.42], [s * 0.18 + i * 0.045, -0.21, -0.5], 0.022, 0.018, flesh); k.hard(() => k.put(a, cone(0.016, 0.14, 10), ivory(k), [s * 0.18 + i * 0.05, -0.225, -0.56], [-PI / 2 - 0.2, 0, 0])); }
      k.P.arms.push(a);
    });
  }
  if (o.spikes) for (let i = 0; i < 16; i++) k.hard(() => k.put(k.body, cone(0.03, 0.26, 10), k.mat(0xd0c09c, { roughness: 0.4 }, "bone"), [Math.sin(i * 2.4) * 0.29, 0.98 - (i % 4) * 0.06, Math.cos(i * 2.4) * 0.29], [Math.cos(i * 2.4) * 0.7, 0, -Math.sin(i * 2.4) * 0.7]));
  return k.finish(1.2);
}

// ---------------------------------------------------------------- plants

const CAP: [number, number][] = [[0, 1], [0.25, 0.97], [0.55, 0.8], [0.8, 0.5], [0.95, 0.18], [1, 0.0], [0.98, -0.09], [0.9, -0.1], [0.85, -0.02]];

export function mushroom(k: Kit, o: { walks?: boolean; balloon?: boolean; spots?: boolean } = {}): Parts {
  k.hide = "skin";
  const stalk = k.mat(o.walks ? mix(0xc8bc98, k.palette[2] ?? 0xc8bc98, 0.6) : 0xd8ccb0, { roughness: 0.75 }, "wood"), cap = k.mat(k.colour, { roughness: 0.35 }), gill = k.mat(0xbca880, {}, "paper"), B = k.body;
  k.bone(B, [0, 0.02, 0], [0.01, 0.36, 0.01], 0.17, 0.105, stalk);
  k.bone(B, [0.01, 0.36, 0.01], [0, 0.72, 0], 0.105, 0.115, stalk);
  for (let i = 0; i < 7; i++) k.bone(B, [Math.sin(i * 0.9) * 0.1, 0.06, Math.cos(i * 0.9) * 0.1], [Math.sin(i * 0.9) * 0.21, 0.0, Math.cos(i * 0.9) * 0.21], 0.035, 0.015, stalk);
  if (o.balloon) { k.lump(B, cap, [0, 0.9, 0], [0.38, 0.35, 0.38]); for (let i = 0; i < 9; i++) k.bone(B, [Math.sin(i * 0.698) * 0.33, 0.8, Math.cos(i * 0.698) * 0.33], [Math.sin(i * 0.698) * 0.36, 0.5 - 0.07 * (i % 3), Math.cos(i * 0.698) * 0.36], 0.07, 0.022, cap); }
  else {
    k.put(B, lathe("cap", CAP, 40), cap, [0, 0.62, 0], [0.04, 0, 0.05], [0.5, 0.36, 0.5]);
    k.put(B, lathe("under", [[0.2, -0.28], [0.6, -0.12], [0.93, -0.06]], 40), gill, [0, 0.62, 0], [0.04, 0, 0.05], [0.5, 0.36, 0.5]);
    k.hard(() => { for (let i = 0; i < 28; i++) { const a = i * 0.2244, j = k.joint(B, [0, 0.583, 0], [0, a, 0]); k.put(j, box(0.006, 0.035, 0.34), gill, [0, 0, 0.28], [-0.16, 0, 0]); } });
  }
  if (o.spots !== false) for (let i = 0; i < 15; i++) {
    const a = i * 2.4, u = 0.3 + ((i * 0.618) % 1) * 1.15, x = Math.sin(a) * Math.cos(u), z = Math.cos(a) * Math.cos(u), r = 0.03 + (i % 4) * 0.011, p = k.joint(B, o.balloon ? [x * 0.36, 0.88 + Math.sin(u) * 0.35, z * 0.36] : [x * 0.485, 0.625 + Math.sin(u) * 0.35, z * 0.485]);
    p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, Math.sin(u) * 1.3, z).normalize());
    k.hard(() => k.lump(p, k.mat(o.walks ? k.palette[1] ?? 0xf8f0dc : mix(k.colour, 0xf8f0dc, 0.75), {}, "paper"), [0, 0, 0], o.walks ? [r * 1.7, r * 0.7, r * 1.7] : [r, r * 0.35, r]));
  }
  k.put(B, lathe("skirt", [[0.6, 0.5], [0.85, 0.2], [1.1, -0.35], [1.2, -0.5], [1.12, -0.5], [0.7, 0.1]]), stalk, [0, 0.47, 0], [0, 0, 0], [0.15, 0.1, 0.15]);
  if (o.walks) {
    // It has got up: a scowl under the cap, stumps to walk on and arms to swing.
    k.lump(B, stalk, [0, 0.4, 0], [0.19, 0.2, 0.17]);
    k.eyes(B, 0.46, -0.155, 0.075, 0.045, 0xffd040, stalk);
    k.hard(() => k.lump(B, k.mat(0x281408), [0, 0.33, -0.165], [0.075, 0.022, 0.025]));
    k.pair((s) => {
      k.leg(s * 0.12, 0.16, 0, 0.16, 0.085, stalk);
      const a = k.joint(B, [s * 0.17, 0.44, 0]);
      k.bone(a, [0, 0, 0], [s * 0.13, -0.13, -0.05], 0.05, 0.05, stalk);
      k.bone(a, [s * 0.13, -0.13, -0.05], [s * 0.14, -0.2, -0.2], 0.055, 0.065, stalk);
      for (let i = -1; i <= 1; i++) k.bone(a, [s * 0.14 + i * 0.035, -0.2, -0.2], [s * 0.14 + i * 0.05, -0.24, -0.3], 0.03, 0.014, stalk);
      k.P.arms.push(a);
    });
  } else for (let i = 0; i < 9; i++) {
    // Young ones all around it, up to the edge of the tile.
    const x = Math.sin(i * 0.698 + 1) * (0.34 + 0.05 * (i % 2)), z = Math.cos(i * 0.698 + 1) * (0.34 + 0.05 * (i % 2)), q = [1.5, 0.8, 1.15][i % 3];
    k.bone(B, [x * 0.8, 0.0, z * 0.8], [x, 0.18 * q, z], 0.045 * q, 0.03 * q, stalk);
    k.put(B, lathe("cap", CAP, 40), cap, [x, 0.16 * q, z], [z * 0.5, 0, -x * 0.5], [0.12 * q, 0.12 * q, 0.12 * q]);
  }
  return k.finish(1.15);
}

/** A clump of leaves. They hang on `p` itself, so that all of one colour become one mesh. */
function foliage(k: Kit, p: THREE.Object3D, at: V3, r: number, c: number, n: number): void {
  const thin = k.thin;
  k.thin = true;
  const m = [k.mat(c, {}, "leather"), k.mat(shade(c, 0.75), {}, "leather"), k.mat(shade(c, 1.25), {}, "leather")];
  k.hard(() => k.put(p, ico(1, 1), k.mat(shade(c, 0.2), { roughness: 1, envMapIntensity: 0 }, "fur"), at, [0, 0, 0], r * 0.58));
  for (let i = 0; i < n; i++) {
    const u = Math.asin(1 - (2 * (i + 0.5)) / n), a = i * 2.4 + at[0] * 9, d = new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u));
    const l = k.put(p, leaflet(), m[i % 3], [at[0] + d.x * r * 0.62, at[1] + d.y * r * 0.62, at[2] + d.z * r * 0.62], [i * 1.7, 0, 0], [r * 2.6, r * 3.1, r * 2.6]);
    d.y -= 0.35;
    l.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()));
  }
  k.thin = thin;
}

export function plant(k: Kit, o: { kind: "bush" | "flower" | "briar" | "oklob" | "lotus" | "withered" | "nettle" | "coral" | "coils" | "dry" }): Parts {
  k.hide = "leather";
  if (o.kind === "coils" || o.kind === "briar" || o.kind === "dry") {
    // Vines that feel about for something to hold.
    const b = o.kind === "briar", skin = hide(k, b ? { back: 0x3c5a24, light: 0x9ab048, deep: 0x101c08, under: 0x5a4a28 } : o.kind === "dry" ? { back: 0x6a5230, light: 0xb89a60, deep: 0x20160c, under: 0x8a7048 } : { back: k.colour, light: mix(k.colour, 0xffffff, 0.5), deep: shade(k.colour, 0.12), under: mix(k.colour, 0xe0c0d0, 0.6) }), n = b ? 13 : 9, thorn = k.mat(0xd0b080, {}, "bone");
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, q = Math.sqrt((i + 0.6) / n), x = Math.sin(a), z = Math.cos(a), h = (b ? 0.95 : 1.15) * (1.1 - q * 0.45), r = b ? 0.06 : 0.095;
      const j = limb(k, k.body, { pts: [[x * q * 0.3, 0, z * q * 0.3], [x * (q * 0.5 + 0.08), h * 0.5, z * (q * 0.5 + 0.08)], [x * q * 0.62 - z * 0.12, h, z * q * 0.62 + x * 0.12]], r, sides: 5, steps: 6, curl: [x + z * 0.5, -0.5, z - x * 0.5], coil: b ? 0.07 : 0.12, turns: b ? 0.45 : 0.95, fat: 0.8, joints: 2 }, skin);
      k.P.sway.push(...j);
      if (b) k.hard(() => { for (let t = 1; t < 5; t++) k.put(k.body, cone(0.026, 0.15, 4), thorn, [x * (q * 0.35 + t * 0.03 * (1 + q)), h * t * 0.14, z * (q * 0.35 + t * 0.03 * (1 + q))], [Math.cos(t * 2.4 + i) * 1.3, 0, Math.sin(t * 2.4 + i) * 1.3]); });
    }
    return k.finish(b ? 1.05 : 1.4);
  }
  k.thin = true;
  const green = k.mat(o.kind === "withered" ? 0x7a6840 : mix(0x3a8a30, k.colour, 0.3)), stem = k.mat(o.kind === "withered" ? 0x5a4a30 : 0x4a6a28);
  const fan = (n: number, y: number, len: number, up: number, m: THREE.Material) => {
    for (let i = 0; i < n; i++) {
      const j = k.joint(k.body, [0, y, 0], [0, (i / n) * PI * 2 + y * 3, 0]), q = len / 0.28;
      k.put(j, leaf(), m, [0.02, 0, 0], [-PI / 2, -up, 0], [q, q * 1.15, q * 1.6]);
      k.P.sway.push(j);
    }
  };
  if (o.kind === "bush" || o.kind === "nettle" || o.kind === "withered") {
    for (let i = 0; i < 6; i++) k.bone(k.body, [0, 0, 0], [Math.sin(i * 1.05) * 0.3, 0.6 + (i % 2) * 0.2, Math.cos(i * 1.05) * 0.3], 0.05, 0.02, stem);
    if (o.kind !== "withered") for (let i = 0; i < 9; i++) foliage(k, k.body, [Math.sin(i * 0.9) * 0.27, 0.46 + (i % 3) * 0.19, Math.cos(i * 0.9) * 0.27], 0.25, green.color.getHex(), 26), i < 7 && foliage(k, k.body, [Math.sin(i * 0.898 + 0.4) * 0.33, 0.2, Math.cos(i * 0.898 + 0.4) * 0.33], 0.23, shade(green.color.getHex(), 0.85), 18);
    else fan(6, 0.45, 0.3, -0.5, green);
    if (o.kind === "nettle") for (let i = 0; i < 14; i++) k.put(k.body, cone(0.015, 0.2, 4), k.pale, [Math.sin(i * 2.4) * 0.42, 0.5 + (i % 4) * 0.12, Math.cos(i * 2.4) * 0.42], [Math.cos(i * 2.4) * 1.3, 0, -Math.sin(i * 2.4) * 1.3]);
    return k.finish(1.1);
  }
  if (o.kind === "lotus") {
    k.put(k.body, cyl(0.6, 0.6, 0.03, 14), green, [0, 0.04, 0]);
    k.bone(k.body, [0, 0, 0], [0, 0.22, 0], 0.07, 0.09, stem);
    fan(8, 0.14, 0.5, 0.45, k.main);
    fan(8, 0.2, 0.42, 0.95, k.pale);
    k.put(k.body, sph(0.12), k.glow(0xffe080, 0.6), [0, 0.28, 0]);
    return k.finish(0.7);
  }
  // Stalked: a flower, or an oklob's dripping pitcher.
  k.bone(k.body, [0, 0, 0], [0.04, 0.45, 0.02], 0.085, 0.065, stem);
  k.bone(k.body, [0.04, 0.45, 0.02], [0, 0.88, 0], 0.065, 0.05, stem);
  fan(7, 0.06, 0.5, 0.35, green);
  fan(7, 0.12, 0.5, 0.95, green);
  const h = k.joint(k.body, [0, 0.95, 0]);
  if (o.kind === "oklob") {
    k.put(h, sph(1), k.main, [0, 0.08, 0], [0, 0, 0], [0.24, 0.28, 0.24]);
    k.put(h, torus(0.15, 0.05), k.dark, [0, 0.1, -0.2], [0.1, 0, 0]);
    k.put(h, sph(0.13), k.glow(0xa0ff30, 0.7), [0, 0.1, -0.15]);
    for (let i = 0; i < 6; i++) k.put(h, cone(0.025, 0.14, 4), k.mat(0xf4ecd0), [Math.cos(i * 1.047) * 0.15, 0.1 + Math.sin(i * 1.047) * 0.15, -0.27], [-PI / 2, 0, 0]);
  } else {
    for (let i = 0; i < 8; i++) {
      const j = k.joint(h, [0, 0, -0.05], [0, 0, i * 0.785]);
      k.put(j, leaf(), i % 2 ? k.main : k.mat(shade(k.colour, 0.8)), [0.05, 0, 0], [0, 0.25, 0], [1.25, 1.3, 1]);
    }
    k.put(h, sph(0.12), o.kind === "coral" ? k.dark : k.mat(0xf0c030), [0, 0, -0.07]);
  }
  k.P.sway.push(h);
  return k.finish(1.35);
}

export function tree(k: Kit, o: { leaves?: number; thorns?: boolean; roots?: boolean } = {}): Parts {
  k.hide = "wood";
  const bark = k.mat(0x5a4028), leaves = o.leaves ?? mix(0x3a6a2a, k.colour, 0.25);
  k.bone(k.body, [0, 0.3, 0], [0.03, 1.25, 0], 0.27, 0.2, bark);
  for (let i = 0; i < 6; i++) k.crawler([Math.sin(i * 1.047) * 0.12, 0.4, Math.cos(i * 1.047) * 0.12], [Math.sin(i * 1.047) * 0.36, o.roots ? 0.5 : 0.22, Math.cos(i * 1.047) * 0.36], [Math.sin(i * 1.047) * 0.56, 0.01, Math.cos(i * 1.047) * 0.56], 0.09, bark);
  k.pair((s) => {
    const a = k.joint(k.body, [s * 0.16, 1.02, 0]);
    k.bone(a, [0, 0, 0], [s * 0.36, 0.12, -0.12], 0.09, 0.06, bark);
    k.bone(a, [s * 0.36, 0.12, -0.12], [s * 0.46, -0.14, -0.4], 0.06, 0.04, bark);
    for (let i = -1; i <= 1; i++) k.bone(a, [s * 0.46, -0.14, -0.4], [s * 0.46 + i * 0.1, -0.26, -0.56], 0.028, 0.006, bark);
    k.P.arms.push(a);
  });
  for (let i = 0; i < 10; i++) foliage(k, k.body, [Math.sin(i * 0.9) * 0.36, 1.42 + (i % 3) * 0.16, Math.cos(i * 0.9) * 0.36], 0.29, leaves, 28);
  // Knots and a hollow make a face.
  k.dig(k.body, [0.02, 0.8, -0.25], [0.1, 0.055, 0.1]);
  k.bone(k.body, [0, 1.0, -0.2], [0, 0.88, -0.27], 0.025, 0.04, bark);
  k.pair((s) => { k.bone(k.body, [s * 0.03, 1.06, -0.23], [s * 0.15, 1.1, -0.16], 0.03, 0.03, bark); k.dig(k.body, [s * 0.085, 1.0, -0.25], 0.045); });
  for (let i = 0; i < 12; i++) k.bone(k.body, [Math.sin(i * 0.52) * 0.22, 0.4, Math.cos(i * 0.52) * 0.22], [Math.sin(i * 0.52 + 0.2) * 0.19, 1.2, Math.cos(i * 0.52 + 0.2) * 0.19], 0.045, 0.035, bark);
  k.eyes(k.body, 1, -0.205, 0.082, 0.034, 0xffc020, bark);
  if (o.thorns) for (let i = 0; i < 14; i++) k.put(k.body, cone(0.03, 0.2, 4), k.mat(0xc0a070), [Math.sin(i * 2.4) * 0.26, 0.45 + i * 0.05, Math.cos(i * 2.4) * 0.26], [Math.cos(i * 2.4) * 1.4, 0, -Math.sin(i * 2.4) * 1.4]);
  return k.finish(1.95);
}

// ---------------------------------------------------------------- floating things

export function eye(k: Kit, o: { kind?: "eye" | "brain" | "many" | "wheel" | "glass" | "gold" | "spiked" | "draining" } = {}): Parts {
  k.hide = "slime";
  const kind = o.kind ?? "eye", B = k.body, flesh = k.mat(mix(shade(k.colour, 0.7), 0x8a3838, 0.45), { roughness: 0.28 }), nerve = k.mat(0x9a3a3c, { roughness: 0.25 });
  if (kind === "brain") {
    const pink = k.mat(mix(k.colour, 0xc88078, 0.4), { roughness: 0.3 });
    B.userData.fine = 1.5;
    k.pair((s) => {
      k.lump(B, pink, [s * 0.13, 0, 0], [0.2, 0.23, 0.31]);
      // Winding folds.
      for (let i = 0; i < 26; i++) {
        const u = Math.asin(1 - (2 * (i + 0.5)) / 26), a = i * 2.4, b = a + 0.75, w = u + (i % 2 ? 0.3 : -0.3), p = (t: number, v: number): V3 => [s * 0.13 + Math.sin(t) * Math.cos(v) * 0.21, Math.sin(v) * 0.24, Math.cos(t) * Math.cos(v) * 0.32];
        k.bone(B, p(a, u), p(b, w), 0.041, 0.041, pink);
      }
    });
    k.lump(B, pink, [0, -0.17, 0.2], [0.13, 0.1, 0.12]);
    k.chain(B, [0, -0.2, 0.1], [1.4, 0, 0], 0.55, 0.06, 5, nerve);
    k.pair((s) => k.chain(B, [s * 0.08, -0.2, 0.05], [1.3, s * 0.5, 0], 0.35, 0.025, 4, nerve));
  } else if (kind === "many") {
    k.lump(B, flesh, [0, 0, 0], 0.38);
    for (let i = 0; i < 26; i++) {
      const u = Math.asin(1 - (2 * (i + 0.5)) / 26), a = i * 2.4, r = 0.07 + 0.035 * ((i * 0.618) % 1), p: V3 = [Math.sin(a) * Math.cos(u) * 0.39, Math.sin(u) * 0.39, Math.cos(a) * Math.cos(u) * 0.39];
      k.lump(B, flesh, p.map((v) => v * 0.95) as V3, r * 1.16);
      eyeball(k, B, p.map((v) => v * 1.06) as V3, r, a + PI, flesh, u);
    }
  } else {
    const glass = kind === "glass";
    if (glass) k.hard(() => k.lump(B, k.mat(0xd0f0ff, { transparent: true, opacity: 0.45, roughness: 0.03 }, "glass"), [0, 0, 0], 0.5));
    bigEye(k, B, [0, 0, glass ? -0.06 : 0], glass ? 0.4 : kind === "gold" || kind === "spiked" ? 0.48 : 0.458, k.colour, [0, 0, 0], { white: kind !== "gold" && kind !== "spiked", glow: 0.5 });
    if (kind === "wheel") {
      // Interlocked rings studded with eyes.
      for (let i = 0; i < 2; i++) {
        const r = k.joint(B, [0, 0, 0], [0.35, i * PI / 2, 0]);
        k.hard(() => { k.put(r, torus(0.62, 0.04), k.metal(0xf0c850), [0, 0, 0]); k.pair((s) => k.put(r, torus(0.62, 0.014), k.glow(0xffe080, 1), [0, 0, s * 0.045])); });
        for (let j = 0; j < 10; j++) eyeball(k, r, [Math.cos(j * 0.628) * 0.62, Math.sin(j * 0.628) * 0.62, -0.02], 0.06, 0);
        r.traverse((c) => { c.userData.detached = true; });
        k.P.spin.push(r);
      }
    } else if (kind === "gold" || kind === "spiked") {
      // Nothing but the ball, or one that nobody should touch.
      const m = k.mat(kind === "gold" ? 0xe0a818 : k.colour, kind === "gold" ? { metalness: 0.8, roughness: 0.3 } : {});
      k.lump(B, m, [0, 0, 0.07], 0.475);
      if (kind === "spiked") k.hard(() => { for (let i = 0; i < 26; i++) { const u = Math.asin(1 - (2 * (i + 0.5)) / 26), a = i * 2.4, d = new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)); if (d.z > -0.45) k.put(B, cone(0.075, 0.3, 6), k.dark, [d.x * 0.57, d.y * 0.57, d.z * 0.57 + 0.07]).quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); } });
    } else if (!glass) {
      if (kind === "draining") rays(k, B, 0.44, 0.26, 0.045, 0x20d8d0, 30, 0.7);
      // Lids that scowl, the flesh it was torn from, and trailing nerves.
      const skin = hide(k, { back: flesh.color.getHex(), light: 0xf0a890, deep: 0x2a0810, under: 0xe0b0a0 });
      lids(k, B, [0, 0, 0], 0.49, skin);
      sack(k, B, [0, -0.02, 0.24], [0.42, 0.37, 0.36], skin);
      for (let i = 0; i < 9; i++) { const a = i * 2.4, x = Math.sin(a), y = Math.cos(a), l = 0.5 + 0.12 * (i % 3); k.P.sway.push(...limb(k, B, { pts: [[x * 0.16, -0.12 + y * 0.14, 0.4], [x * 0.26, -0.2 + y * 0.2, 0.4 + l * 0.4], [x * 0.3, -0.38 + y * 0.18 - l * 0.3, 0.4 + l * 0.7]], r: 0.08, sides: 5, steps: 5, curl: [x, -0.4, 0.2], coil: 0.07, turns: 0.7 }, skin)); }
    }
  }
  B.position.y = 1.2;
  k.P.floats = true;
  return k.finish(1.75);
}

export function energyOrb(k: Kit, o: { kind?: "battle" | "bolts" | "flames" | "sun" | "shards" | "prism" | "dark" | "entropy" | "eye" | "comet" | "frost" | "star" | "shooting" } = {}): Parts {
  const B = k.body, kind = o.kind ?? "battle", c = k.colour, own = heat(c), g = k.joint(B, [0, 0, 0]);
  let spins = true;
  switch (kind) {
    case "bolts": ball(k, g, [0, 0, 0], 0.34, "storm", own); bolts(k, g, 0.34, 0.34, c, 10); break;
    case "flames": ball(k, g, [0, 0, 0], 0.3, "sun", FIRE); corona(k, B, 0.3, 0.42, FIRE, 22); break;
    case "sun": ball(k, g, [0, 0, 0], 0.36, "sun", FIRE); corona(k, B, 0.38, 0.2, FIRE, 30, 0); break;
    case "eye":
      spins = false;
      corona(k, B, 0.42, 0.5, FIRE, 30, 0.6, 0.75, true);
      bigEye(k, B, [0, 0, -0.12], 0.36, 0xffb010, [0, 0, 0], { glow: 0.75 });
      lids(k, B, [0, 0, -0.12], 0.365, hide(k, { back: 0xa8300c, light: 0xffc040, deep: 0x3a0a04, under: 0xf09030 }));
      break;
    case "shards": case "frost": {
      const ice = k.mat(kind === "frost" ? 0xc0ecff : c, { roughness: 0.04, emissive: kind === "frost" ? 0x60b0ff : c, emissiveIntensity: 0.45 }, "glass");
      ball(k, g, [0, 0, 0], 0.26, "swirl", kind === "frost" ? [0xffffff, 0x9adcff, 0x2c5cb0] : own);
      k.hard(() => { for (let i = 0; i < 14; i++) { const u = Math.asin(1 - (2 * (i + 0.5)) / 14), a = i * 2.4, d = new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)), l = i % 2 ? 0.2 : 0.3; k.put(g, octa(1), ice, d.clone().multiplyScalar(0.28 + l * 0.6).toArray(), [0, 0, 0], [0.065, l, 0.065]).quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); } });
      break;
    }
    case "star": case "shooting":
      k.hard(() => k.pair((s) => k.put(g, cone(0.42, 0.2, 5), k.mat(c, { emissive: c, emissiveIntensity: 0.5 }, "glass"), [0, 0, s * 0.02], [s * PI / 2, 0, 0], [0.55, 1, 0.55])));
      k.hard(() => { for (let i = 0; i < 5; i++) { const a = i * 1.2566; k.put(g, octa(1), k.mat(mix(c, 0xffffff, 0.25), { emissive: c, emissiveIntensity: 0.7 }, "glass"), [Math.sin(a) * 0.27, Math.cos(a) * 0.27, 0], [0, 0, -a], [0.15, 0.33, 0.12]); } });
      if (kind === "shooting") for (let i = 0; i < 5; i++) flame(k, B, [(i - 2) * 0.09, 0.05 * (i % 2), 0.08], 0.95 - Math.abs(i - 2) * 0.16, 0.2, own, [1.15, (i - 2) * -0.08, 0], i);
      break;
    case "prism":
      k.hard(() => { k.put(g, octa(0.34), k.mat(c, { roughness: 0.04, emissive: c, emissiveIntensity: 0.35 }, "glass"), [0, 0, 0], [0, 0, 0], [0.85, 1.2, 0.85]); });
      bolts(k, g, 0.3, 0.26, 0x4080ff, 9);
      break;
    case "comet":
      ball(k, g, [0, 0, 0], 0.26, "swirl", own);
      for (let i = 0; i < 3; i++) { const j = k.joint(g, [0, (i - 1) * 0.14, 0], [0, i * 2.1, 0.25 * (i - 1)]); ball(k, j, [0, 0, 0.5], 0.075, "swirl", own); flame(k, j, [0.02, 0, 0.5], 0.42, 0.15, own, [0, 0, PI / 2 + 0.2], i); }
      break;
    case "dark": case "entropy":
      ball(k, g, [0, 0, 0], 0.36, "void", kind === "entropy" ? [0xa0fff0, 0x20c0b0, 0x0c6a6a] : heat(mix(c, 0x8048c0, 0.4)));
      corona(k, B, 0.38, kind === "entropy" ? 0.2 : 0.3, kind === "entropy" ? [0xffffb0, 0xf0d820, 0x6a5008] : [mix(c, 0x9060e0, 0.5), shade(mix(c, 0x6030a0, 0.5), 0.35), 0x08060c], 40, 0, 0.3);
      break;
    default: ball(k, g, [0, 0, 0], 0.3, "swirl", own); rays(k, g, 0.27, 0.34, 0.05, mix(c, 0xffffff, 0.5), 14);
  }
  g.traverse((x) => { x.userData.detached = true; });
  if (spins) k.P.spin.push(g);
  B.position.y = 1.15;
  k.P.floats = true;
  return k.finish(1.65);
}

/** A hovering will-o'-the-wisp with a face in the flame. */
export function wisp(k: Kit, o: { face?: boolean; maw?: boolean; fire?: Heat; ground?: boolean } = {}): Parts {
  const B = k.body, c: Heat = o.fire ?? heat(k.colour), black = k.mat(0x06060c, { roughness: 1 });
  if (o.ground) {
    blaze(k, B, [0, 0, 0], 1.05, 0.32, c, 8);
    for (let i = 0; i < 6; i++) k.put(B, rock(i % 4), k.mat(0x2a1a14, {}, "stone"), [Math.sin(i * 1.05) * 0.34, 0.04, Math.cos(i * 1.05) * 0.34], [i, i, 0], 0.1);
    return k.finish(1.15);
  }
  ball(k, B, [0, 0, 0], o.maw ? 0.36 : 0.24, "swirl", o.face || o.maw ? [c[0], c[1], shade(c[1], 0.55)] : c);
  const q = o.maw ? 1.5 : 1;
  for (let i = 0; i < 11; i++) { const a = (i - 5) * 0.52 + PI; if (i < 11) flame(k, B, [-Math.sin(a) * 0.13 * q, 0.06 * q, -Math.cos(a) * 0.1 * q + 0.04], (0.42 + 0.22 * ((i * 0.618) % 1)) * q, 0.2 * q, c, [0.28, a, 0], i & 7); }
  flame(k, B, [0, 0.05, 0.06], 0.78 * q, 0.34 * q, c, [0.2, 0, 0], 3);
  if (o.face) k.hard(() => {
    k.pair((s) => k.lump(B, black, [s * 0.085, 0.03, -0.205], [0.045, 0.065, 0.045], [0, 0, s * 0.3]));
    k.lump(B, black, [0, -0.11, -0.2], [0.045, 0.075, 0.045]);
  });
  if (o.maw) k.hard(() => {
    k.pair((s) => { k.lump(B, black, [s * 0.14, 0.1, -0.29], [0.08, 0.05, 0.07], [0, 0, s * 0.5]); k.lump(B, k.glow(0xffffff, 1.2), [s * 0.13, 0.095, -0.345], 0.02); });
    k.lump(B, black, [0, -0.14, -0.25], [0.2, 0.13, 0.14]);
    for (let i = 0; i < 8; i++) k.pair((s) => k.put(B, cone(0.026, 0.12, 4), ivory(k), [(i - 3.5) * 0.047, -0.14 + s * 0.095 * (1 - ((i - 3.5) / 5) ** 2), -0.37 + Math.abs(i - 3.5) * 0.018], [s > 0 ? PI : 0, 0, 0]));
  });
  B.position.y = 1.1;
  k.P.floats = true;
  return k.finish(1.7);
}

export function skull(k: Kit, o: { red?: boolean; horns?: boolean; ears?: boolean; flesh?: boolean } = {}): Parts {
  k.hide = o.flesh ? "skin" : "bone";
  const B = k.body, m = o.flesh ? k.main : k.mat(mix(0xd8ceb0, k.colour, o.red ? 0.75 : 0.2));
  B.userData.fine = 1.3;
  k.lump(B, m, [0, 0.08, 0.03], [0.25, 0.26, 0.3]);
  k.lump(B, m, [0, 0.11, -0.21], [0.18, 0.04, 0.06]);
  k.lump(B, m, [0, -0.07, -0.16], [0.135, 0.12, 0.12]);
  const jaw = k.joint(B, [0, -0.13, 0.02], [0.22, 0, 0]);
  k.pair((s) => {
    k.bone(B, [s * 0.09, -0.04, -0.25], [s * 0.22, -0.02, -0.05], 0.036, 0.024, m);
    k.dig(B, [s * 0.108, 0.03, -0.28], [0.068, 0.064, 0.12]);
    k.hard(() => k.put(B, sph(0.032), k.glow(o.flesh ? 0xffe060 : 0xff4020, 1.8), [s * 0.108, 0.03, -0.21]));
    k.bone(jaw, [s * 0.185, 0.05, 0], [s * 0.15, -0.09, -0.05], 0.032, 0.036, m);
    k.bone(jaw, [s * 0.15, -0.09, -0.05], [s * 0.035, -0.11, -0.25], 0.036, 0.04, m);
    if (o.horns) { const p: V3[] = [[s * 0.15, 0.24, 0], [s * 0.26, 0.34, 0], [s * 0.34, 0.46, 0.04], [s * 0.32, 0.6, 0.1]], g = k.joint(B, [0, 0, 0]); for (let i = 0; i < 3; i++) k.bone(g, p[i], p[i + 1], 0.055 - i * 0.016, 0.039 - i * 0.017, k.mat(0x3a2c24, { roughness: 0.4 }, "bone")); }
  });
  k.lump(jaw, m, [0, -0.11, -0.26], [0.06, 0.04, 0.035]);
  k.P.sway.push(jaw);
  k.dig(B, [0, -0.06, -0.3], [0.028, 0.045, 0.07]);
  k.hard(() => { for (let i = 0; i < 10; i++) { const a = (i - 4.5) * 0.2, x = Math.sin(a) * 0.145, z = -0.12 - Math.cos(a) * 0.15; k.put(B, box(0.026, 0.05, 0.02), ivory(k), [x, -0.175, z], [0, -a, 0]); k.put(jaw, box(0.024, 0.045, 0.02), ivory(k), [x * 0.94, -0.06, z - 0.005], [0, -a, 0]); } });
  if (o.ears) k.featherWings([0.2, 0.05, 0.04], 0.6, k.main, k.dark);
  B.position.y = 1.2;
  k.P.floats = true;
  return k.finish(1.7);
}

export function tome(k: Kit, o: { glow?: number } = {}): Parts {
  k.hide = "leather";
  // An open book, pages up, flapping its covers.
  const cover = k.mat(shade(k.colour, 0.7)), page = k.mat(0xf0e6c8, { side: THREE.DoubleSide }, "paper"), gold = k.metal(0xe0b040), ink = k.mat(0x3a2c20, {}, "paper"), rune = k.glow(o.glow ?? k.colour, 1);
  k.hard(() => { k.bone(k.body, [0, -0.01, -0.33], [0, -0.01, 0.33], 0.045, 0.045, cover); for (let i = 0; i < 4; i++) k.put(k.body, torus(0.046, 0.01), cover, [0, -0.01, -0.22 + i * 0.147]); });
  k.pair((s) => {
    const g = k.joint(k.body, [s * 0.02, 0.01, 0]), w = k.joint(g, [0, 0, 0], [0, 0, s * 0.35]);
    k.put(w, box(0.48, 0.03, 0.68), cover, [s * 0.25, 0, 0]);
    // Leaves rise from the spine in a curve and fan out at the edge.
    for (let i = 0; i < 9; i++) k.put(w, patch("page", 14, 2, (u, v) => [u, Math.sin(Math.PI * Math.min(1, u * 1.2)) * 0.5 + 0.12 * (1 - u), v - 0.5]), page, [s * 0.008, 0.016 + i * 0.0065, 0], [0, 0, 0], [s * (0.445 - i * 0.004), 0.035 + i * 0.008, 0.61]);
    k.hard(() => {
      for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) if (i > 2 || j === (s > 0 ? 0 : 1)) k.put(w, box(0.13 - 0.02 * ((i * 3 + j) % 3), 0.003, 0.011), ink, [s * (0.15 + j * 0.16), 0.158 - j * 0.028, -0.23 + i * 0.056], [0, 0, -s * (j ? 0.38 : -0.02)]);
      k.put(w, torus(0.055, 0.005), rune, [s * 0.16, 0.157, -0.17], [PI / 2, 0, 0]);
      k.pair((t) => { k.put(w, box(0.07, 0.042, 0.07), gold, [s * 0.46, 0, t * 0.31]); k.lump(w, gold, [s * 0.4, -0.02, t * 0.25], 0.016); });
      k.lump(w, rune, [s * 0.26, -0.016, 0], [0.06, 0.018, 0.06]);
      k.put(w, torus(0.07, 0.01), gold, [s * 0.26, -0.016, 0], [PI / 2, 0, 0]);
    });
    k.P.wings.push(g);
  });
  k.P.flap = [5, 0.25];
  const r = k.joint(k.body, [0, 0.42, 0]);
  for (let i = 0; i < 7; i++) { const p: V3 = [Math.cos(i * 0.8976) * 0.22, (i % 3) * 0.09, Math.sin(i * 0.8976) * 0.22]; k.put(r, i % 2 ? torus(0.035, 0.007) : octa(0.035), k.glow(o.glow ?? k.colour, 1.3), p, [0, -i * 0.8976, 0], [0.7, 1.3, 0.7]).userData.detached = true; }
  k.P.spin.push(r);
  k.body.rotation.x = 0;
  k.body.position.y = 1.05;
  k.P.floats = true;
  return k.finish(1.7);
}

/** A weapon that fights on its own: the very weapon it is, point up, hanging in the air. */
export function weapon(k: Kit, item: Item, o: { count?: number; ghost?: boolean } = {}): Parts {
  const n = o.count ?? 1;
  const ring = n > 1 ? k.joint(k.body, [0, 0, 0]) : k.body;
  for (let i = 0; i < n; i++) {
    const w = bareWeapon(item), size = new THREE.Box3().setFromObject(w), len = size.max.z - size.min.z;
    const j = k.joint(ring, n > 1 ? [Math.sin((i / n) * PI * 2) * 0.5, 0, Math.cos((i / n) * PI * 2) * 0.5] : [0, 0, 0], [0, (i / n) * PI * 2, 0]);
    const tilt = k.joint(j, [0, 0, 0], [PI / 2 - 0.35, 0, 0]);
    // About as tall as a person, whatever the weapon.
    const q = (n > 1 ? 1 : 1.35) / Math.max(0.5, len);
    w.scale.setScalar(q);
    w.position.set(0, 0, -((size.max.z + size.min.z) / 2) * q);
    tilt.add(w);
    w.traverse((c) => {
      if (!(c instanceof THREE.Mesh)) return;
      c.userData.detached = n > 1;
      const m = c.material as THREE.MeshStandardMaterial;
      if (o.ghost) { m.transparent = true; m.opacity = 0.55; m.emissive = new THREE.Color(k.colour); m.emissiveIntensity = 0.7; }
      if (m.isMeshStandardMaterial && !k.P.mats.includes(m)) k.P.mats.push(m);
    });
    // It swings itself.
    if (n === 1) k.P.arms.push(k.joint(k.body, [0, 0, 0]), j);
  }
  if (n > 1) k.P.spin.push(ring);
  k.body.position.y = 1.15;
  k.P.floats = true;
  return k.finish(1.9);
}

// ---------------------------------------------------------------- elements

export function elemental(k: Kit, o: { kind: "earth" | "fire" | "water" | "air" | "iron" | "magic" | "ice" }): Parts {
  k.hide = "stone";
  if (o.kind === "earth" || o.kind === "iron" || o.kind === "ice") {
    const m = o.kind === "iron" ? k.metal(k.colour) : k.mat(k.colour, { roughness: o.kind === "ice" ? 0.1 : 1 }), d = k.mat(shade(k.colour, 0.6));
    k.put(k.body, rock(1), m, [0, 1.06, 0], [0.4, 0.3, 0], [0.46, 0.41, 0.35]);
    for (let i = 0; i < 9; i++) k.put(k.body, rock(i % 4), i % 2 ? d : m, [Math.sin(i * 2.4) * 0.3, 0.82 + i * 0.07, Math.cos(i * 2.4) * 0.22], [i, i * 2, 0], 0.13 + 0.04 * (i % 3));
    k.put(k.body, rock(2), d, [0, 0.66, 0], [0.2, 1, 0], 0.31);
    k.put(k.body, rock(3), m, [0, 1.5, -0.04], [0.5, 0.5, 0], 0.21);
    k.eyes(k.body, 1.53, -0.2, 0.07, 0.035, 0xffa030);
    k.pair((s) => {
      const l = k.joint(k.body, [s * 0.19, 0.55, 0]);
      k.put(l, rock(0), m, [0, -0.1, 0], [s, 0, 0], 0.2);
      k.put(l, rock(1), d, [0, -0.36, 0], [0, s, 0], 0.23);
      k.P.legs.push(l);
      const a = k.joint(k.body, [s * 0.42, 1.2, 0]);
      k.put(a, rock(2), d, [s * 0.04, 0, 0], [0, 1, s], 0.21);
      const f = k.joint(a, [s * 0.1, -0.28, -0.04]), lower = new THREE.Vector3(s * 0.02, -0.28, -0.06);
      k.put(f, rock(3), m, [0, 0, 0], [1, 0, 0], 0.18);
      k.put(f, rock(0), m, lower.toArray(), [0, 1, 1], 0.24);
      a.userData.limb = { fore: f, upper: f.position.clone(), lower };
      k.P.arms.push(a);
    });
    return k.finish(1.75);
  }
  if (o.kind === "fire") {
    // It stands up out of itself, and has arms when it needs them.
    const c: Heat = [0xfff0a0, mix(0xff9a20, k.colour, 0.3), 0xb02008];
    blaze(k, k.body, [0, 0, 0], 1.25, 0.42, c, 9);
    blaze(k, k.body, [0, 0.55, 0], 1.15, 0.3, c, 6);
    k.pair((s) => { const a = k.joint(k.body, [s * 0.3, 1.05, 0]); flame(k, a, [-s * 0.08, 0.06, 0], 0.5, 0.24, c, [0, 0, -s * 2], 2); flame(k, a, [s * 0.32, -0.14, 0], 0.62, 0.22, c, [-1.5, 0, 0], 4); flame(k, a, [s * 0.32, -0.14, 0.06], 0.4, 0.2, c, [-0.7, s * 0.3, 0], 5); k.P.arms.push(a); });
    ball(k, k.body, [0, 1.12, -0.12], 0.2, "sun", c);
    k.hard(() => { const b = k.mat(0x200604, { roughness: 1 }); k.pair((s) => k.lump(k.body, b, [s * 0.08, 1.16, -0.28], [0.055, 0.028, 0.04], [0, 0, s * 0.5])); k.lump(k.body, b, [0, 1.03, -0.28], [0.075, 0.035, 0.05]); });
    k.P.floats = true;
    return k.finish(1.65);
  }
  if (o.kind === "water") {
    k.hide = "slime";
    const w = k.mat(k.colour, { transparent: true, opacity: 0.72, roughness: 0.05, emissive: k.colour, emissiveIntensity: 0.15 }), foam = k.mat(mix(k.colour, 0xe8f8ff, 0.6), { roughness: 0.4 });
    // A wave that has got up: ropes of water wind upwards into shoulders and a breaking crest.
    k.lump(k.body, w, [0, 0.06, 0], [0.56, 0.09, 0.56]);
    k.bone(k.body, [0, 0.05, 0], [0, 0.5, 0], 0.42, 0.25, w);
    k.lump(k.body, w, [0, 0.82, 0], [0.34, 0.42, 0.28]);
    k.lump(k.body, w, [0, 1.3, -0.05], [0.185, 0.22, 0.19], [0.3, 0, 0]);
    for (let i = 0; i < 7; i++) {
      let p: V3 | undefined;
      for (let j = 0; j <= 7; j++) { const t = j / 7, a = i * 0.8976 + t * 2.1, r = 0.5 - 0.6 * t + 0.55 * t * t * (1.6 - t), q: V3 = [Math.sin(a) * r, 0.04 + t * 1.05, Math.cos(a) * r * 0.9]; if (p) k.bone(k.body, p, q, 0.07 - t * 0.025, 0.066 - t * 0.025, w); p = q; }
    }
    for (let i = -2; i <= 2; i++) { k.bone(k.body, [i * 0.06, 1.44, 0.02], [i * 0.09, 1.6 - Math.abs(i) * 0.05, -0.02], 0.06, 0.045, w); k.bone(k.body, [i * 0.09, 1.6 - Math.abs(i) * 0.05, -0.02], [i * 0.11, 1.56 - Math.abs(i) * 0.05, -0.17], 0.045, 0.012, foam); }
    k.hard(() => { for (let i = 0; i < 14; i++) k.lump(k.body, w, [Math.sin(i * 2.4) * (0.42 + 0.15 * (i % 2)), 0.3 + i * 0.09, Math.cos(i * 2.4) * 0.42], 0.016 + 0.012 * (i % 3)); });
    k.pair((s) => k.P.arms.push(k.chain(k.body, [s * 0.28, 0.98, 0], [0.5, s * 0.8 + PI, 0], 0.75, 0.13, 5, w, [0.12, 0, 0], 0.75)));
    k.eyes(k.body, 1.32, -0.23, 0.08, 0.04, 0x80e0ff);
    return k.finish(1.65);
  }
  return vortex(k, { eyes: true, pale: o.kind === "air" });
}

/** A whirlwind: ribbons of air that wind upwards and widen, some turning faster than others. */
export function vortex(k: Kit, o: { eyes?: boolean; fire?: boolean; pale?: boolean; debris?: boolean } = {}): Parts {
  const R = (t: number) => 0.07 + 0.2 * t + 0.32 * t * t;
  for (let i = 0; i < 4; i++) {
    const g = k.joint(k.body, [0, 0, 0]), veil = (c: number, opacity: number, e: number) => k.mat(c, { emissive: c, emissiveIntensity: e, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.2, roughness: 0.8 }, "glass");
    const m = i % 2 ? veil(k.colour, 0.42, o.pale ? 0.3 : 0.6) : veil(mix(k.colour, 0xffffff, 0.5), 0.34, 0.5);
    for (let j = 0; j < 3; j++) {
      const from = 0.02 + j * 0.2 + i * 0.05, q = 1 + i * 0.07;
      const ribbon = patch(`gust${i},${j}`, 70, 5, (u, v) => { const t = Math.min(1, from + u * (0.42 + 0.06 * i)), a = u * 8.5 + i * 1.57 + j * 2.1, w = 0.15 * Math.sin(Math.PI * u) ** 0.6 * (0.5 + t), r = (R(t) + (v - 0.5) * w * 0.35 + 0.012 * Math.sin(a * 3)) * q; return [Math.sin(a) * r, 0.03 + t * 1.62 + (v - 0.5) * w, Math.cos(a) * r]; });
      k.put(g, ribbon, m, [0, 0, 0]);
    }
    if (o.fire) for (let j = 0; j < 7; j++) { const t = 0.1 + j * 0.13, a = j * 2.4 + i, x = Math.sin(a) * R(t), z = Math.cos(a) * R(t), y = t * 1.6; flame(k, g, [x, y, z], 0.34 + t * 0.25, 0.15 + t * 0.08, FIRE, [0.9, a + 1.9, 0], j); }
    if (o.debris) for (let j = 0; j < 4; j++) { const t = 0.15 + j * 0.2 + i * 0.04, a = j * 1.9 + i * 2.4, r = R(t) * 1.1; k.put(g, rock(j), k.mat(0x807060, {}, "stone"), [Math.sin(a) * r, t * 1.6, Math.cos(a) * r], [i, j, 0], 0.04 + 0.02 * (j % 3)); }
    else k.hard(() => { for (let j = 0; j < 8; j++) { const t = j / 8, a = j * 2.4 + i, r = R(t) * 1.15; k.lump(g, k.mat(mix(k.colour, 0xffffff, 0.6), { emissive: k.colour, emissiveIntensity: 0.5 }, "glass"), [Math.sin(a) * r, 0.05 + t * 1.6, Math.cos(a) * r], 0.008 + 0.006 * (j % 3)); } });
    g.traverse((c) => { c.userData.detached = true; });
    k.P.spin.push(g);
  }
  if (o.eyes) k.eyes(k.body, 1.2, -0.3, 0.12, 0.05, 0xc8f0ff);
  if (o.eyes) k.body.children.slice(-2).forEach((c) => { c.traverse((x) => { x.userData.detached = true; }); });
  k.P.floats = true;
  return k.finish(1.75);
}

// ---------------------------------------------------------------- constructs and terrain

export function construct(k: Kit, o: { kind: "spire" | "block" | "cannon" | "saw" | "cubes" | "pile" | "machine" | "obelisk" | "barricade" | "turret" | "egg" | "boulder" | "spore" | "bomb" | "bigbomb" }): Parts {
  k.hide = "stone";
  const stone = k.mat(0x807a70), crystal = k.mat(k.colour, { roughness: 0.08, emissive: k.colour, emissiveIntensity: 0.22 }, "glass");
  switch (o.kind) {
    case "spire":
      for (let i = 0; i < 11; i++) k.put(k.body, rock(i % 5), stone, [Math.sin(i * 0.571) * 0.34, 0.07, Math.cos(i * 0.571) * 0.34], [i, i * 2, 0], 0.13 + 0.03 * (i % 3));
      k.put(k.body, prism(0), crystal, [0, 0, 0], [0.03, 0.3, 0], [0.23, 1.72, 0.23]);
      for (let i = 0; i < 9; i++) k.put(k.body, prism(0), crystal, [Math.sin(i * 0.698 + 0.3) * 0.27, 0.03, Math.cos(i * 0.698 + 0.3) * 0.27], [Math.cos(i * 0.698 + 0.3) * 0.5, i, -Math.sin(i * 0.698 + 0.3) * 0.5], [0.065, 0.36 + 0.12 * (i % 3), 0.065]);
      for (let i = 0; i < 5; i++) k.put(k.body, prism(0), crystal, [Math.sin(i * 1.257) * 0.16, 0.05, Math.cos(i * 1.257) * 0.16], [Math.cos(i * 1.257) * 0.3, i, -Math.sin(i * 1.257) * 0.3], [0.1, 0.75 + 0.2 * (i % 2), 0.1]);
      return k.finish(1.75);
    case "obelisk":
      k.put(k.body, box(0.8, 0.12, 0.8), k.dark, [0, 0.06, 0]);
      k.put(k.body, box(0.66, 0.1, 0.66), k.dark, [0, 0.17, 0]);
      k.put(k.body, cyl(0.24, 0.36, 1.35, 4), k.mat(k.colour, { roughness: 0.25 }), [0, 0.87, 0], [0, PI / 4, 0]);
      k.put(k.body, cone(0.245, 0.3, 4), k.glow(k.colour, 0.6), [0, 1.69, 0], [0, PI / 4, 0]);
      // Signs run down all four sides.
      for (let i = 0; i < 4; i++) { const f = k.joint(k.body, [0, 0, 0], [0, i * PI / 2, 0]), m = k.glow(k.colour, 1.1); for (let j = 0; j < 6; j++) { const y = 0.42 + j * 0.2, z = -(0.246 - j * 0.0125), w = 0.06 - j * 0.004; k.hard(() => { if ((i + j) % 3 === 0) k.put(f, torus(w, 0.009), m, [0, y, z]); else k.put(f, box(0.016, 0.13, 0.016), m, [0, y, z]); k.put(f, box(w * 1.9, 0.015, 0.016), m, [0, y + ((i + j) % 2 ? 0.035 : -0.03), z], [0, 0, (i + j) % 3 === 1 ? 0.6 : (i + j) % 3 === 2 ? -0.6 : 0]); }); } }
      return k.finish(1.85);
    case "block": {
      const ice = [0x9adcf4, 0x5aa8dc, 0xd0f4ff].map((c) => k.mat(c, { roughness: 0.06, emissive: 0x3080c0, emissiveIntensity: 0.2 }, "glass"));
      for (let i = 0; i < 13; i++) { const a = i * 2.4, q = Math.sqrt(i / 13), x = Math.sin(a) * q, z = Math.cos(a) * q; k.put(k.body, prism(i % 3), ice[i % 3], [x * 0.36, -0.04, z * 0.36], [z * 0.5, i, -x * 0.5], [0.2 - q * 0.06, 1.25 - q * 0.6 + 0.1 * (i % 3), 0.2 - q * 0.06]); }
      return k.finish(1.25);
    }
    case "barricade":
      for (let i = 0; i < 9; i++) k.put(k.body, prism(0), i % 2 ? crystal : k.mat(mix(k.colour, 0xffffff, 0.5), { roughness: 0.08 }, "glass"), [(i - 4) * 0.15, -0.02, (i % 2 ? 1 : -1) * 0.1], [(i % 2 ? 1 : -1) * 0.3, i, (i - 4) * -0.08], [0.13, 0.9 + (i % 3) * 0.22, 0.13]);
      return k.finish(1.2);
    case "cannon": case "turret":
      {
        const up = o.kind === "cannon", j = k.joint(k.body, [0, 0.52, 0], [up ? 0.72 : 0, 0, 0]), iron = k.metal(shade(k.colour, 0.6)), bright = k.metal(k.colour);
        k.hard(() => {
          k.put(k.body, lathe("base", [[0, 1], [0.6, 1], [0.66, 0.86], [0.64, 0.75], [0.78, 0.6], [0.8, 0.3], [0.95, 0.2], [1, 0.06], [1, 0], [0, 0]], 36), iron, [0, 0, 0], [0, 0, 0], [0.48, 0.4, 0.48]);
          for (let i = 0; i < 12; i++) k.lump(k.body, bright, [Math.sin(i * 0.5236) * 0.42, 0.085, Math.cos(i * 0.5236) * 0.42], 0.024);
          k.pair((s) => { k.put(k.body, box(0.07, 0.42, 0.26), iron, [s * 0.28, 0.48, 0]); k.put(k.body, cyl(0.085, 0.085, 0.05, 24), bright, [s * 0.33, 0.52, 0], [0, 0, PI / 2]); });
          // The barrel: breech, bands and a flared mouth.
          k.put(j, lathe("barrel", [[0, 0.28], [0.06, 0.27], [0.07, 0.2], [0.16, 0.18], [0.21, 0.1], [0.215, -0.02], [0.2, -0.05], [0.2, -0.3], [0.215, -0.31], [0.215, -0.37], [0.185, -0.38], [0.165, -0.68], [0.18, -0.7], [0.215, -0.76], [0.215, -0.81], [0.14, -0.81], [0.125, -0.6], [0, -0.6]], 36), bright, [0, 0, 0], [PI / 2, 0, 0], 1);
          k.put(j, sph(0.12), k.glow(k.colour, 1.3), [0, 0, -0.66]);
          k.put(j, torus(0.178, 0.016), k.glow(k.colour, 1), [0, 0, -0.815]);
          for (let i = 0; i < 5; i++) k.put(j, torus(0.205, 0.008), k.glow(k.colour, 0.7), [0, 0, -0.08 - i * 0.045]);
        });
      }
      return k.finish(1.2);
    case "saw": {
      const g = k.joint(k.body, [0, 0, 0], [0, 0, 0]);
      k.put(g, cyl(0.46, 0.46, 0.05, 18), k.mat(k.colour, { metalness: 0.6, roughness: 0.15 }), [0, 0, 0]);
      for (let i = 0; i < 14; i++) k.put(g, cone(0.08, 0.2, 3), crystal, [Math.sin(i * 0.449) * 0.52, 0, Math.cos(i * 0.449) * 0.52], [PI / 2, 0, -i * 0.449], [1, 1, 0.4]);
      k.put(g, cyl(0.12, 0.12, 0.12), k.dark, [0, 0, 0]);
      k.P.spin.push(g);
      k.body.position.y = 0.8;
      k.P.floats = true;
      return k.finish(1.2);
    }
    case "cubes": {
      const edge = k.glow(mix(k.colour, 0x8060ff, 0.5), 1.1), a = k.joint(k.body, [0, 0, 0], [0.6, 0, 0.6]), b = k.joint(k.body, [0, 0, 0], [0.6, 0, 0.6]);
      // One cube inside another, and the corners tied together.
      const frame = (g: THREE.Object3D, q: number, w: number) => k.hard(() => { for (let i = 0; i < 4; i++) { const x = i & 1 ? q : -q, y = i & 2 ? q : -q; k.put(g, box(q * 2 + w, w, w), edge, [0, x, y]); k.put(g, box(w, q * 2 + w, w), edge, [x, 0, y]); k.put(g, box(w, w, q * 2 + w), edge, [x, y, 0]); } });
      frame(a, 0.42, 0.06);
      frame(a, 0.2, 0.04);
      k.hard(() => { for (let i = 0; i < 8; i++) { const c = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]; k.bone(a, c.map((v) => v * 0.2) as V3, c.map((v) => v * 0.42) as V3, 0.018, 0.02, edge); } k.put(b, octa(0.2), k.glow(0x3020a0, 0.6), [0, 0, 0]); });
      k.P.spin.push(a, b);
      k.body.position.y = 1.05;
      k.P.floats = true;
      return k.finish(1.75);
    }
    case "pile":
      for (let i = 0; i < 16; i++) {
        const r = Math.sqrt(i / 16) * 0.55;
        k.put(k.body, rock(i % 5), i % 3 ? k.main : k.dark, [Math.sin(i * 2.4) * r, 0.14 + (0.55 - r) * 0.75, Math.cos(i * 2.4) * r], [i, i * 2, 0], 0.2 + 0.05 * (i % 3));
      }
      return k.finish(0.85);
    case "machine":
      k.put(k.body, box(0.85, 0.75, 0.62), k.metal(0x7a7266), [0, 0.47, 0]);
      k.put(k.body, box(0.96, 0.1, 0.74), k.metal(0x604a30), [0, 0.05, 0]);
      k.put(k.body, box(0.93, 0.07, 0.7), k.metal(0x604a30), [0, 0.86, 0]);
      k.hard(() => {
        const brass = k.metal(0xc89838);
        for (let i = 0; i < 9; i++) k.pair((s) => k.lump(k.body, brass, [(i - 4) * 0.105, s > 0 ? 0.86 : 0.05, -0.36], 0.017));
        for (let i = 0; i < 3; i++) {
          const x = (i - 1) * 0.27, y = 0.56 - (i % 2) * 0.2, r = i % 2 ? 0.15 : 0.125, g = k.joint(k.body, [x, y, -0.335 - (i % 2) * 0.03]);
          k.put(g, cyl(r * 0.85, r * 0.85, 0.03, 28), brass, [0, 0, 0], [PI / 2, 0, 0]);
          for (let j = 0; j < 14; j++) k.put(g, box(0.026, 0.032, 0.03), brass, [Math.sin(j * 0.4488) * r * 0.93, Math.cos(j * 0.4488) * r * 0.93, 0], [0, 0, -j * 0.4488]);
          k.lump(g, k.glow(k.colour, 1.1), [0, 0, -0.012], [0.045, 0.045, 0.02]);
          k.put(k.body, lathe("pipe", [[0, 0], [1, 0], [0.8, 0.7], [0.8, 0.82], [1.15, 0.88], [1.15, 1], [0.75, 1], [0.6, 0.5], [0, 0.5]]), k.metal(0x8a5a30), [x, 0.88, 0.14], [0, 0, 0], [0.07, 0.4, 0.07]);
        }
        k.put(k.body, torus(0.09, 0.014), brass, [0.32, 0.33, -0.33]);
        for (let i = 0; i < 4; i++) k.bone(k.body, [0.32, 0.33, -0.33], [0.32 + Math.cos(i * 1.571) * 0.09, 0.33 + Math.sin(i * 1.571) * 0.09, -0.33], 0.008, 0.008, brass);
      });
      return k.finish(1.3);
    case "egg":
      k.put(k.body, sph(1), k.main, [0, 0.46, 0], [0, 0, 0], [0.34, 0.46, 0.34]);
      for (let i = 0; i < 12; i++) k.put(k.body, sph(0.05), k.dark, [Math.sin(i * 2.4) * 0.3, 0.3 + (i % 4) * 0.08, Math.cos(i * 2.4) * 0.3]);
      for (let i = 0; i < 9; i++) k.bone(k.body, [Math.sin(i * 0.7) * 0.3, 0.04, Math.cos(i * 0.7) * 0.3], [Math.sin(i * 0.7 + 0.9) * 0.42, 0.1, Math.cos(i * 0.7 + 0.9) * 0.42], 0.035, 0.03, k.mat(0x7a5a34));
      return k.finish(1);
    case "boulder": {
      k.put(k.body, rock(7), k.main, [0, 0.52, 0], [0.4, 0.2, 0], 0.6);
      return k.finish(1.1);
    }
    case "bomb": case "bigbomb": {
      const big = o.kind === "bigbomb", R = big ? 0.46 : 0.34, iron = k.metal(big ? 0x70747e : 0x3c3a42), brass = k.metal(0xb88430);
      k.hard(() => {
        k.put(k.body, sph(R), iron, [0, 0, 0]);
        k.put(k.body, torus(R, 0.035), brass, [0, 0, 0], [PI / 2, 0, 0]);
        if (big) k.put(k.body, torus(R, 0.035), brass, [0, 0, 0], [0, PI / 2, 0]);
        k.put(k.body, cyl(0.1, 0.12, 0.12), brass, [0, R + 0.03, 0]);
        for (let i = 0; i < 10; i++) k.put(k.body, sph(0.025), brass, [Math.sin(i * 0.628) * (R + 0.03), 0.07 * (i % 2 ? 1 : -1), Math.cos(i * 0.628) * (R + 0.03)]);
      });
      if (big) { bigEye(k, k.body, [0, 0.02, -R * 0.72], R * 0.42, 0xff2810, [0, 0, 0], { glow: 0.8 }); k.hard(() => k.put(k.body, torus(R * 0.4, 0.04), iron, [0, 0.02, -R * 0.94])); }
      k.bone(k.body, [0, R + 0.08, 0], [0.05, R + 0.2, 0], 0.025, 0.022, k.mat(0x8a7040, {}, "wood"));
      k.bone(k.body, [0.05, R + 0.2, 0], [0.16, R + 0.26, 0.02], 0.022, 0.02, k.mat(0x8a7040, {}, "wood"));
      const j = k.joint(k.body, [0.17, R + 0.26, 0.02]);
      rays(k, j, 0.02, 0.14, 0.025, 0xffb040, 9);
      blaze(k, j, [0, -0.02, 0], 0.2, 0.07, FIRE, 3);
      k.body.position.y = big ? 0.95 : 0.8;
      k.P.floats = true;
      return k.finish(1.55);
    }
    case "spore":
      k.put(k.body, sph(0.3), k.main, [0, 0, 0]);
      for (let i = 0; i < 20; i++) {
        const u = Math.asin(1 - (2 * (i + 0.5)) / 20), a = i * 2.4, x = Math.sin(a) * Math.cos(u), y = Math.sin(u), z = Math.cos(a) * Math.cos(u);
        k.bone(k.body, [x * 0.28, y * 0.28, z * 0.28], [x * 0.46, y * 0.46, z * 0.46], 0.025, 0.012, k.dark);
        k.put(k.body, sph(0.035), k.pale, [x * 0.47, y * 0.47, z * 0.47]);
      }
      k.body.position.y = 0.9;
      k.P.floats = true;
      return k.finish(1.4);
  }
}

/** The last resort for things with no body to speak of (markers, sensed monsters). */
export function marker(k: Kit): Parts {
  k.put(k.body, octa(0.35), k.glow(k.colour, 0.6), [0, 0, 0], [0, 0, 0], [0.8, 1.3, 0.8]);
  k.body.position.y = 0.9;
  k.P.floats = true;
  return k.finish(1.5);
}

/** A severed giant toe. Crawl has one. */
export function toe(k: Kit): Parts {
  k.hide = "skin";
  // It points up, and the nail is in front.
  const T = k.joint(k.body, [0, 0, 0], [PI / 2 - 0.2, PI, 0]);
  const skin = k.mat(mix(k.colour, 0xd0a080, 0.5));
  k.bone(T, [0, 0, 0.25], [0, 0, -0.1], 0.17, 0.2, skin);
  k.put(T, sph(1), skin, [0, 0, -0.16], [0, 0, 0], [0.22, 0.2, 0.25]);
  k.hard(() => k.put(T, sph(1), k.mat(0xe0cc90, {}, "bone"), [0, 0.165, -0.27], [-0.42, 0, 0], [0.135, 0.035, 0.15]));
  k.put(T, cyl(0.14, 0.14, 0.04), k.mat(0x901818), [0, 0, 0.26], [PI / 2, 0, 0]);
  k.put(T, cyl(0.05, 0.05, 0.12), k.mat(0xf4ecd8), [0, 0, 0.29], [PI / 2, 0, 0]);
  for (let i = 0; i < 6; i++) k.bone(T, [Math.sin(i * 1.05) * 0.11, Math.cos(i * 1.05) * 0.11, 0.24], [Math.sin(i * 1.05) * 0.12, Math.cos(i * 1.05) * 0.12, 0.34 + 0.07 * (i % 3)], 0.035, 0.012, k.mat(0x901818, {}, "slime"));
  k.body.position.y = 1;
  k.P.floats = true;
  return k.finish(1.4);
}
