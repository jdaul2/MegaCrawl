// What people wear and carry beyond what `figure` gives them: hair, hats, hoods, sashes, kilts, shields and fire in the hand.
// Everything here is put onto a finished figure.
import * as THREE from "three";
import { type Kit, type V3, box, cone, cyl, dome, lathe, octa, shade, sheet, sph, torus } from "./bodykit";
import { FIRE, type Heat, flame } from "./fire";
import type { Limb } from "./fighter";
import type { Figure } from "./humanoids";

const PI = Math.PI;
export const up = (k: Kit) => k.body.userData.up as THREE.Group;
export const head = (k: Kit) => k.body.userData.head as THREE.Group;

// ------------------------------------------------------------------ measures

/** The torso of a figure, as `figure` builds it. Heights are above the hips; the shoulders are at 0.62. */
export interface Size { tw: number; cw: number; ww: number; td: number; hip: number; bulk: number }
export function sizeOf(o: Figure): Size {
  const bulk = o.bulk ?? 1, tw = 0.5 * bulk, lower = o.lower ?? "legs";
  return { tw, cw: tw * (o.chest ?? 1.14), ww: tw * (o.waist ?? 0.86), td: 0.27 * (0.5 + bulk * 0.5), bulk, hip: lower === "legs" || lower === "goat" ? o.leg ?? 0.82 : lower === "horse" ? 0.95 : lower === "snake" || lower === "fish" ? 0.5 : 0.82 };
}
/** Half the width and depth of somebody dressed, at a height. */
function girth(d: Size, y: number): [number, number] {
  const fat = d.bulk > 1.25 ? 1.3 : 1, deep = 1 + Math.max(0, d.bulk - 1.15) * 0.3;
  const T: [number, number, number][] = [[-0.8, d.tw * 0.66, d.td * 1.12], [-0.22, d.tw * 0.6, d.td * 0.95], [-0.08, d.tw * 0.53, d.td * 0.82 * fat], [0.06, (d.tw + d.ww) * 0.225, d.td * 0.62 * fat], [0.2, d.ww * 0.44, d.td * 0.56 * fat], [0.34, d.cw * 0.44, d.td * 0.66 * deep], [0.46, d.cw * 0.48, d.td * 0.74 * deep], [0.56, d.cw * 0.44, d.td * 0.6 * deep], [0.64, 0.1, d.td * 0.36]];
  for (let i = 0; i < T.length - 1; i++) if (y <= T[i + 1][0]) { const t = Math.max(0, (y - T[i][0]) / (T[i + 1][0] - T[i][0])); return [T[i][1] + (T[i + 1][1] - T[i][1]) * t, T[i][2] + (T[i + 1][2] - T[i][2]) * t]; }
  return [0.1, d.td * 0.36];
}
/** A point on the outside of somebody: `a` is 0 in front, positive to the right. */
function on(d: Size, a: number, y: number, off = 0): V3 { const [x, z] = girth(d, y); return [Math.sin(a) * (x + off), y, -Math.cos(a) * (z + off)]; }

// ------------------------------------------------------------------ cloth

/** A flat band through points, facing away from the middle of the body. */
export function ribbon(k: Kit, p: THREE.Object3D, m: THREE.Material, pts: V3[], w: number, t = 0.014): void {
  k.hard(() => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]), y = b.clone().sub(a), l = y.length(), mid = a.add(b).multiplyScalar(0.5);
      y.normalize();
      const out = new THREE.Vector3(mid.x, 0, mid.z);
      if (out.lengthSq() < 1e-6) out.set(0, 0, -1);
      const x = new THREE.Vector3().crossVectors(y, out.normalize()).normalize(), z = new THREE.Vector3().crossVectors(x, y);
      const q = k.put(p, box(1, 1, 1), m, mid.toArray(), [0, 0, 0], [w, l * 1.06, t]);
      q.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      q.userData.hug = "plate";
    }
  });
}
/** A band over the body: each point an angle and a height. */
export const sash = (k: Kit, d: Size, c: number, pts: [number, number][], w: number, off = 0.008): void => ribbon(k, up(k), k.mat(c, {}, "cloth"), pts.map(([a, y]) => on(d, a, y, off)), w);
/** From one shoulder to the other hip, in front. */
export const baldric = (k: Kit, d: Size, c: number, w = 0.07, s = 1): void => sash(k, d, c, [[-s * 0.75, 0.57], [-s * 0.42, 0.47], [-s * 0.05, 0.34], [s * 0.5, 0.2], [s * 0.95, 0.08]], w);
/** A long cloth that hangs in front, from the chest or the belt. */
export const tabard = (k: Kit, d: Size, c: number, w: number, from = 0.54, to = -0.36): void => { const n = 6; sash(k, d, c, Array.from({ length: n + 1 }, (_, i): [number, number] => [0, from + ((to - from) * i) / n]), w, 0.014); };
/** Squares of a second colour, all round. */
export function checks(k: Kit, d: Size, c: number, rows = 8, cols = 12, y0 = -0.16, y1 = 0.54): void {
  const m = k.mat(c, {}, "cloth"), h = (y1 - y0) / rows;
  k.hard(() => {
    for (let r = 0; r < rows; r++) for (let i = r % 2; i < cols; i += 2) {
      const y = y0 + (r + 0.5) * h, a = ((i + 0.5) / cols) * 2 * PI - PI, [rx, rz] = girth(d, y), w = ((rx + rz) * PI) / cols;
      k.put(up(k), box(1, 1, 1), m, on(d, a, y, y < 0.04 ? 0.014 : 0.002), [0, PI - a, 0], [w * 1.02, h * 1.02, 0.014]).userData.hug = "plate";
    }
  });
}
/** A kilt or a skirt. */
export function kilt(k: Kit, d: Size, c: number, len: number, hem?: number, fit = 1): void {
  const m = k.mat(c, {}, "cloth"), g = k.joint(up(k), [0, 0, 0]), w = girth(d, 0.06), rx = Math.max(w[0], d.tw * 0.565) * fit, rz = Math.max(w[1], d.td * 0.74) * fit, wide = 1 + len * 0.45;
  k.put(g, cyl(1 / wide, 1, 1, 20), m, [0, 0.06 - len / 2, 0.005], [0, 0, 0], [rx * wide * 1.06, len, rz * wide * 1.2]);
  // A cape hangs over it.
  const cape = k.body.userData.cape as THREE.Mesh | undefined;
  if (cape) cape.rotation.x = Math.min(cape.rotation.x, -Math.atan2(rz * wide * 1.2 + 0.11 * cape.scale.z - cape.position.z, 0.62));
  // It closes around the waist.
  const top = girth(d, 0.17);
  k.put(g, cyl(Math.max(top[0] / (rx * 1.06), top[1] / (rz * 1.2)), 1, 1, 20), m, [0, 0.1, 0.005], [0, 0, 0], [rx * 1.06, 0.12, rz * 1.2]);
  k.folds(g, m, 0.04, [rx * 1.02, rz * 1.1], 0.07 - len, [rx * wide * 1.04, rz * wide * 1.18], 13, 0.026);
  if (hem !== undefined) k.hard(() => k.put(g, torus(1, 0.04), k.mat(hem, {}, "cloth"), [0, 0.09 - len, 0.005], [PI / 2, 0, 0], [rx * wide * 1.04, rz * wide * 1.18, 0.5]));
}
export function belt(k: Kit, d: Size, c: number, buckle?: number, w = 0.08): void {
  const [rx, rz] = girth(d, 0.06);
  k.hard(() => {
    k.tight(k.put(up(k), lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), k.mat(c, {}, "leather"), [0, 0.06, 0], [0, 0, 0], [rx * 1.07, w, rz * 1.1]));
    if (buckle !== undefined) k.on(k.put(up(k), sph(1), k.metal(buckle), [0, 0.06, -rz * 1.12], [0, PI, 0], [w * 0.62, w * 0.62, 0.02]), 0.024);
  });
}
/** A jewel on the chest or the belt. */
export const jewel = (k: Kit, d: Size, c: number, y: number, r = 0.035): void => k.hard(() => { k.put(up(k), torus(r, r * 0.22), k.metal(0xe0b040), on(d, 0, y, 0.012)); k.lump(up(k), k.mat(c, { roughness: 0.08, emissive: c, emissiveIntensity: 0.4 }, "glass"), on(d, 0, y, 0.014), [r, r, r * 0.5]); });
/** A waistcoat that doesn't close: `gap` is how much it leaves free. */
export function vest(k: Kit, d: Size, c: number, gap = 0.2, kind: "leather" | "cloth" = "leather"): void {
  const m = k.mat(c, {}, kind), deep = 1 + Math.max(0, d.bulk - 1.15) * 0.4, g = d.cw * gap;
  k.pair((s) => {
    for (const [y, w, z, h] of [[0.47, d.cw * 0.5, d.td * 0.73 * deep, 0.14], [0.32, (d.cw + d.ww) * 0.24, d.td * 0.7 * deep, 0.14], [0.16, d.ww * 0.49, d.td * 0.68 * (d.bulk > 1.25 ? 1.3 : 1), 0.13]]) k.lump(up(k), m, [s * (g * 0.5 + w * 0.5), y, 0], [(w - g * 0.5) * 0.56, h, z]);
    k.bone(up(k), [s * d.cw * 0.16, 0.6, 0.02], [s * d.cw * 0.42, 0.585, 0.01], 0.085 * (0.5 + d.bulk * 0.5), 0.085 * (0.5 + d.bulk * 0.5), m);
  });
}
/** Lumps of fur over the shoulders. */
export function pelt(k: Kit, d: Size, c: number): void {
  const m = k.mat(c, {}, "fur"), n = k.mat(shade(c, 0.65), {}, "fur");
  for (let i = 0; i < 22; i++) {
    const s = i % 2 ? 1 : -1, t = Math.floor(i / 2) / 10, x = s * d.cw * (0.14 + t * 0.44), z = Math.sin(i * 2.3) * d.td * 0.5;
    k.lump(up(k), i % 3 ? m : n, [x, 0.63 - t * 0.08, z], [0.085, 0.065, 0.08]);
    k.bone(up(k), [x, 0.64 - t * 0.08, z], [x + s * 0.06, 0.56 - t * 0.1, z * 1.5 + 0.02 * Math.sin(i)], 0.04, 0.008, i % 3 ? m : n);
  }
}
/** Bracers, or bands, around both forearms or the arms above them. */
export function cuffs(k: Kit, c: number, w = 1, metal = false, upper = false): void {
  for (const a of k.P.arms) { const l = a.userData.limb as Limb, r = 0.073 * w; k.hard(() => k.put(upper ? a : l.fore, cyl(1, 0.86, 1, 14), metal ? k.metal(c) : k.mat(c, {}, "leather"), upper ? [0, -0.17, 0.01] : [l.lower.x * 0.62, l.lower.y * 0.62, l.lower.z * 0.62], upper ? [0, 0, 0] : [-0.36, 0, 0], [r, upper ? 0.05 : 0.13, r])); }
}

// ------------------------------------------------------------------ hair

const hairOf = (k: Kit, c: number) => [k.mat(c, {}, "hair"), k.mat(shade(c, 0.66), {}, "hair")] as const;
/** Covers the skull, with a parting: for those whose own `hair` would be too short at the sides. */
export function cap(k: Kit, c: number): void { const [m] = hairOf(k, c); k.lump(head(k), m, [0, 0.066, 0.036], [0.157, 0.154, 0.168]); }
/** Falls down the back, and over the ears: `len` in heads. */
export function long(k: Kit, c: number, len = 0.5, o: { front?: boolean; wide?: number; /** Under a hood: only what hangs out of it. */ hooded?: boolean } = {}): void {
  const [m, n] = hairOf(k, c), h = head(k), w = o.wide ?? 1;
  if (!o.hooded) for (let i = 0; i < 9; i++) {
    const a = (i - 4) * 0.36, x = Math.sin(a), z = Math.cos(a);
    k.bone(h, [x * 0.06, 0.2, 0.03 + z * 0.04], [x * 0.16 * w, 0.04, 0.045 + z * 0.145], 0.04, 0.05, i % 3 === 1 ? n : m);
    k.chain(h, [x * 0.16 * w, 0.05, 0.045 + z * 0.145], [PI / 2 - 0.2 - 0.12 * z, x * 0.5, 0], len * (1 - 0.18 * Math.abs(x) + 0.05 * Math.sin(i * 2.7)), 0.056, 4, i % 3 === 1 ? n : m, [0.06, 0, 0], 0.3);
  }
  // Two tresses in front of the shoulders.
  if (o.hooded) k.pair((s) => { k.bone(h, [s * 0.02, 0.16, -0.12], [s * 0.12, 0.07, -0.125], 0.03, 0.032, m); k.bone(h, [s * 0.12, 0.07, -0.125], [s * 0.125, -0.08, -0.14], 0.032, 0.03, m); k.chain(h, [s * 0.125, -0.07, -0.14], [PI / 2 + 0.32, s * -0.1, 0], len, 0.036, 4, m, [-0.05, 0, 0], 0.3); });
  else if (o.front) k.pair((s) => k.chain(h, [s * 0.146, 0.05, -0.03], [PI / 2 + 0.3, s * -0.35, 0], len * 0.8, 0.04, 4, m, [-0.06, 0, 0], 0.3));
}
/** Tied together, and hanging from there. */
export function tail(k: Kit, c: number, at: V3, len: number, r = 0.06, rot: V3 = [-0.5, 0, 0], tie = 0xb02030): void {
  const [m, n] = hairOf(k, c), h = head(k);
  k.hard(() => k.put(h, torus(r * 0.8, r * 0.28), k.mat(tie, {}, "cloth"), at, rot));
  for (let i = 0; i < 4; i++) k.chain(h, [at[0] + Math.cos(i * 1.57) * r * 0.35, at[1] + Math.sin(i * 1.57) * r * 0.35, at[2]], [rot[0], rot[1] + Math.cos(i * 1.57) * 0.14, 0], len * (1 - i * 0.07), r * 0.75, 5, i === 2 ? n : m, [0.42, 0, 0], 0.22);
}
/** A cloud of curls: `size` is how far it stands off. */
export function curls(k: Kit, c: number, size = 0.1, low = -0.25): void {
  const [m, n] = hairOf(k, c), h = head(k);
  for (let i = 0; i < 44; i++) {
    const u = 1 - (i / 44) * 1.5, a = i * 2.4, q = Math.sqrt(Math.max(0, 1 - u * u)), x = Math.sin(a) * q, z = Math.cos(a) * q;
    if (z < -0.45 && u < 0.62) continue;
    const y = 0.05 + u * (0.14 + size * 0.7);
    if (y < low) continue;
    k.lump(h, i % 4 === 1 ? n : m, [x * (0.14 + size * 0.75), y, 0.03 + z * (0.14 + size * 0.75)], 0.062 + size * 0.3);
  }
}
/** Combed up and back, and far too much of it, as spriggans like it. `dir`: which way the tips go. */
export function swept(k: Kit, c: number, len = 0.34, dir: V3 = [0, 0.35, 1]): void {
  const [m, n] = hairOf(k, c), h = head(k), l = Math.hypot(...dir);
  for (let i = 0; i < 34; i++) {
    const t = i / 34, a = i * 2.4, q = Math.sqrt(t), x = Math.sin(a) * q, z = Math.cos(a) * q, f = len * (0.6 + 0.5 * Math.abs(Math.sin(i * 1.9))), p: V3 = [x * 0.135, 0.055 + 0.14 * Math.sqrt(1 - t * 0.85), 0.03 + z * 0.135];
    const mid: V3 = [p[0] * 1.2 + (dir[0] / l) * f * 0.4, p[1] + 0.03 + (dir[1] / l) * f * 0.4, p[2] + (dir[2] / l) * f * 0.4];
    k.bone(h, p, mid, 0.05, 0.04, i % 4 === 1 ? n : m);
    k.hard(() => k.bone(h, p.map((v, q) => v + (mid[q] - v) * 0.55) as V3, [mid[0] + x * 0.07 + (dir[0] / l) * f * 0.6, mid[1] - 0.02 + (dir[1] / l) * f * 0.6, mid[2] + (dir[2] / l) * f * 0.6], 0.05, 0.003, i % 4 === 1 ? n : m));
  }
}
/** A beard that hangs over the chest. */
export function beard(k: Kit, c: number, len = 0.35, w = 1): void {
  const [m, n] = hairOf(k, c), h = head(k);
  k.pair((s) => { for (let i = 0; i < 4; i++) k.bone(h, [s * (0.128 - i * 0.02), 0.0 - i * 0.035, -0.03 - i * 0.032], [s * (0.115 - i * 0.022), -0.13 - i * 0.015, -0.06 - i * 0.03], 0.03, 0.03, m); });
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) / 3;
    k.chain(h, [x * 0.08, -0.12 + x * x * 0.03, -0.135 + x * x * 0.06], [PI / 2 + 0.22, -x * 0.12, 0], len * (1 - x * x * 0.4) * (i % 2 ? 1 : 0.92), 0.042 * w, 4, i % 3 === 1 ? n : m, [-0.03, 0, 0], 0.2);
  }
  whiskers(k, c, 0.07);
}
/** A moustache, `len` to each side. */
export function whiskers(k: Kit, c: number, len = 0.1, droop = 0.35): void {
  const m = hairOf(k, c)[0], h = head(k);
  k.pair((s) => { k.bone(h, [s * 0.004, -0.058, -0.182], [s * len * 0.6, -0.066, -0.17], 0.017, 0.018, m); k.bone(h, [s * len * 0.6, -0.066, -0.17], [s * len, -0.066 - len * droop, -0.15], 0.018, 0.004, m); });
}
/** Hair down the back of a beast, from the brow to the tail. */
export function mane(k: Kit, d: Size, c: number, size = 1): void {
  const [m, n] = hairOf(k, c), h = head(k);
  for (let i = 0; i < 20; i++) { const t = (i % 10) / 9, s = i < 10 ? -1 : 1, a = -0.2 + t * 1.9, x = s * 0.04, y = 0.04 + Math.cos(a) * 0.13, z = 0.02 + Math.sin(a) * 0.14, l = 0.14 * size; k.bone(h, [x, y, z], [x * 2, y + Math.cos(a + 0.5) * l, z + Math.sin(a + 0.5) * l], 0.044, 0.006, i % 3 ? m : n); }
  for (let i = 0; i < 24; i++) { const y = 0.62 - Math.floor(i / 3) * 0.075, x = ((i % 3) - 1) * d.cw * 0.2 * (1 - i / 34); k.bone(up(k), [x, y, d.td * 0.42], [x * 1.5, y + 0.04, d.td * 0.42 + 0.17 * size * (1 - i / 60)], 0.052, 0.006, i % 4 === 1 ? n : m); }
}

// ------------------------------------------------------------------ hats

/** A hood that leaves the face free, and lies on the shoulders. */
export function hood(k: Kit, c: number, o: { point?: number; edge?: number } = {}, h: THREE.Object3D = head(k)): void {
  const m = k.mat(c, { side: THREE.DoubleSide }, "cloth");
  k.lump(h, m, [0, 0.046, 0.07], [0.19, 0.196, 0.178]).userData.layer = 0.5;
  k.bone(h, [0, 0.14, 0.07], [0, 0.15 + (o.point ?? 0.04), 0.23], 0.12, 0.024, m);
  // The opening stands free of the face.
  k.put(h, torus(1, 0.17), m, [0, 0.0, -0.075], [0.06, 0, 0], [0.152, 0.185, 0.17]).userData.hug = false;
  if (o.edge !== undefined) k.hard(() => k.put(h, torus(1, 0.06), k.mat(o.edge!, {}, "cloth"), [0, 0.0, -0.105], [0.06, 0, 0], [0.146, 0.18, 0.2]).userData.hug = false);
  k.bone(h, [0, -0.08, 0.07], [0, -0.21, 0.05], 0.14, 0.15, m);
  k.put(h, cyl(0.56, 1, 1, 20), m, [0, -0.25, 0.03], [0, 0, 0], [0.27, 0.12, 0.215]);
  k.folds(h, m, -0.2, [0.15, 0.13], -0.31, [0.262, 0.205], 11, 0.024);
}
/** A hat with a wide brim that turns up at the sides, a ribbon and a feather. */
export function brimmed(k: Kit, c: number, band: number, feather?: number, o: { wide?: number; up?: number } = {}): void {
  const h = head(k), m = k.mat(c, { side: THREE.DoubleSide }, "cloth"), r = o.wide ?? 0.33, lift = o.up ?? 0.07, g = k.joint(h, [0, 0.115, 0.01], [0.06, 0, 0]);
  k.put(g, lathe("crownhat", [[0, 1.02], [0.45, 1], [0.78, 0.9], [0.93, 0.6], [1, 0.1], [1.06, 0]]), m, [0, 0, 0], [0, 0, 0], [0.158, 0.17, 0.168]);
  const n = Math.round(80 * r), t = r / 0.33; for (let i = 0; i < n; i++) { const a = (i / n) * 2 * PI, x = Math.sin(a), z = Math.cos(a), y = lift * x * x - 0.02 * z * z; k.bone(g, [x * 0.14, 0.0, z * 0.15], [x * r * 0.75, y * 0.45, z * r * 0.75], 0.026 * t, 0.03 * t, m); k.bone(g, [x * r * 0.72, y * 0.42, z * r * 0.72], [x * r, y, z * r], 0.03 * t, 0.018 * t, m); }
  k.hard(() => k.put(g, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), k.mat(band, {}, "cloth"), [0, 0.045, 0], [0, 0, 0], [0.165, 0.05, 0.175]));
  if (feather !== undefined) { const f = k.mat(feather, { side: THREE.DoubleSide }, "hair"), j = k.joint(g, [-0.15, 0.05, 0.03], [0.5, 0, 0.3]); for (let i = 0; i < 9; i++) k.bone(j, [-i * 0.002, i * 0.028, i * 0.006], [-0.035 - 0.02 * Math.sin(i * 0.35), 0.03 + i * 0.03, 0.02 + i * 0.012], 0.024, 0.006, f), k.bone(j, [-i * 0.002, i * 0.028, i * 0.006], [0.035, 0.03 + i * 0.03, i * 0.012], 0.02, 0.005, f); k.P.sway.push(j); }
}
/** A workman's cap with a peak. */
export function peaked(k: Kit, c: number): void {
  const h = head(k), m = k.mat(c, {}, "cloth");
  k.put(h, dome(1), m, [0, 0.085, 0.012], [0.04, 0, 0], [0.176, 0.135, 0.186]).userData.hug = "cap";
  k.lump(h, m, [0, 0.092, -0.16], [0.135, 0.016, 0.115], [0.14, 0, 0]);
  k.hard(() => k.put(h, sph(0.018), m, [0, 0.222, 0.012]));
}
/** Pointed and limp, falling to one side. */
export function nightcap(k: Kit, c: number, rim: number): void {
  const h = head(k), m = k.mat(c, {}, "cloth"), w = k.mat(rim, {}, "fur");
  for (let i = 0; i < 14; i++) k.lump(h, w, [Math.sin(i * 0.449) * 0.14, 0.12, 0.03 + Math.cos(i * 0.449) * 0.13], 0.038);
  k.bone(h, [0, 0.12, 0.03], [0.02, 0.25, 0.06], 0.145, 0.1, m);
  const j = k.chain(h, [0.02, 0.25, 0.06], [-0.2, 0.9, 0], 0.34, 0.095, 4, m, [0.5, 0, 0], 0.25);
  k.lump(j, w, [0, 0, 0.1], 0.05);
}
/** The striped cloth of a king of old. */
export function nemes(k: Kit, a: number, b: number): void {
  const h = head(k), A = k.mat(a, {}, "cloth"), B = k.mat(b, {}, "cloth");
  k.lump(h, A, [0, 0.07, 0.045], [0.185, 0.165, 0.175]);
  k.hard(() => {
    for (let i = 0; i < 5; i++) k.put(h, torus(1, 0.055), B, [0, 0.09 + i * 0.027, 0.045], [PI / 2 + 0.1, 0, 0], [0.188 * Math.sqrt(1 - (i * 0.027 + 0.02) ** 2 / 0.0275), 0.178 * Math.sqrt(1 - (i * 0.027 + 0.02) ** 2 / 0.0275), 0.18]);
    k.pair((s) => { for (let i = 0; i < 9; i++) k.put(h, box(1, 1, 1), i % 2 ? B : A, [s * (0.175 + 0.035 * Math.sin((i / 8) * 2.2)), 0.07 - i * 0.047, 0.0 - i * 0.008], [0, 0, s * 0.06], [0.12 + 0.03 * Math.sin((i / 8) * 2), 0.05, 0.16 - i * 0.008]); });
    k.put(h, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), k.metal(0xe0b038), [0, 0.1, 0.02], [0.08, 0, 0], [0.176, 0.04, 0.18]);
    k.bone(h, [0, 0.1, -0.165], [0, 0.18, -0.215], 0.016, 0.02, k.metal(0xe0b038));
    k.put(h, sph(1), k.metal(0xe0b038), [0, 0.19, -0.218], [0, 0, 0], [0.03, 0.034, 0.014]);
  });
}
/** A band round the brow, with leaves or a stone on it. */
export function circlet(k: Kit, c: number, o: { leaves?: boolean; gem?: number; metal?: boolean } = {}): void {
  const h = head(k), m = o.metal === false ? k.mat(c, {}, "cloth") : k.metal(c);
  k.hard(() => {
    k.put(h, lathe("belt", [[0.94, -0.5], [1, -0.46], [1.02, 0], [1, 0.46], [0.94, 0.5]]), m, [0, 0.105, 0.016], [0.1, 0, 0], [0.166, 0.034, 0.178]);
    if (o.leaves) for (let i = 0; i < 18; i++) { const a = -2.6 + i * 0.306; k.put(h, sph(1), m, [Math.sin(a) * 0.172, 0.115 + 0.02 * (i % 2), 0.016 - Math.cos(a) * 0.184], [0.4, -a, a < 0 ? 0.7 : -0.7], [0.014, 0.05, 0.012]); }
    if (o.gem !== undefined) k.put(h, octa(0.024), k.mat(o.gem, { roughness: 0.06, emissive: o.gem, emissiveIntensity: 0.4 }, "glass"), [0, 0.118, -0.166], [0, 0, 0], [0.8, 1.2, 0.5]);
  });
}
/** A plain iron pot, with the ears outside. */
export function pot(k: Kit, c: number, horns?: number): void {
  const h = head(k), m = k.metal(c);
  k.put(h, lathe("pothelm", [[0, 1.05], [0.35, 1], [0.7, 0.78], [0.94, 0.4], [1, 0], [1.06, -0.04], [0.98, -0.08]]), m, [0, 0.075, 0.012], [0.12, 0, 0], [0.178, 0.16, 0.188]);
  k.hard(() => { k.put(h, torus(1, 0.05), k.metal(shade(c, 0.6)), [0, 0.078, 0.012], [PI / 2 + 0.12, 0, 0], [0.184, 0.194, 0.22]); k.put(h, sph(0.022), m, [0, 0.25, 0.0]); if (horns !== undefined) k.pair((s) => { k.bone(h, [s * 0.15, 0.15, 0], [s * 0.25, 0.2, -0.02], 0.034, 0.026, k.mat(horns, {}, "bone")); k.bone(h, [s * 0.25, 0.2, -0.02], [s * 0.28, 0.32, -0.04], 0.026, 0.004, k.mat(horns, {}, "bone")); }); });
}

/** A patch over one eye, and the strap it hangs on. `beast`: the eyes sit at the sides of a muzzle. */
export function eyepatch(k: Kit, s: 1 | -1, beast = false, c = 0x17130f): void {
  const h = head(k), m = k.mat(c, {}, "leather"), [x, y, z] = beast ? [0.088, 0.04, -0.124] : [0.06, 0.026, -0.152];
  k.hard(() => {
    k.put(h, sph(1), m, [s * x, y, z], [0, beast ? -s * 0.55 : -s * 0.3, 0], beast ? [0.05, 0.048, 0.032] : [0.052, 0.048, 0.03]);
    const g = k.joint(h, [0, beast ? 0.068 : 0.06, beast ? 0.0 : 0.005], [0, 0, -s * 0.36]);
    k.put(g, torus(1, 0.05), m, [0, 0, 0], [PI / 2, 0, 0], beast ? [0.146, 0.158, 0.2] : [0.158, 0.172, 0.2]);
  });
}

// ------------------------------------------------------------------ in the hands

/** Those with four arms hold the lower ones away from the body, where they can be counted. */
export function spread(k: Kit, out = 0.6, fore = 0.5): void {
  k.P.arms.slice(2).forEach((a, i) => { const s = i % 2 ? 1 : -1, g = k.joint(a.parent!, a.position.toArray(), [fore, 0, s * out]); g.add(a); a.position.set(0, 0, 0); });
}

/** The palm of the left (0) or right (1) hand. */
export function palm(k: Kit, i: number, rot: V3 = [0, 0, 0]): THREE.Group { const l = k.P.arms[i].userData.limb as Limb; return k.joint(l.fore, [l.lower.x, l.lower.y - 0.06, l.lower.z - 0.04], rot); }
export function burning(k: Kit, i: number, c: Heat = FIRE, size = 1): void {
  const p = palm(k, i);
  for (let n = 0; n < 4; n++) flame(k, p, [Math.sin(n * 1.6) * 0.035 * size, -0.02, Math.cos(n * 1.6) * 0.035 * size], (n ? 0.2 : 0.34) * size, 0.15 * size, c, [Math.cos(n * 1.6) * 0.25, 0, -Math.sin(n * 1.6) * 0.25], n + 1);
}
/** A round shield or a block of one on the arm that has no weapon. */
export function shield(k: Kit, c: number, rim: number, r = 0.2, square = false): void {
  const l = k.P.arms[0].userData.limb as Limb, g = k.joint(l.fore, [l.lower.x * 0.6 - 0.11, l.lower.y * 0.6, l.lower.z * 0.6], [0, PI / 2, 0]);
  k.hard(() => {
    if (square) { k.put(g, box(r * 1.5, r * 2, 0.03), k.metal(c), [0, 0, 0]); for (const s of [-1, 1]) { k.put(g, box(r * 1.6, 0.03, 0.045), k.metal(rim), [0, s * r, 0]); k.put(g, box(0.03, r * 2, 0.045), k.metal(rim), [s * r * 0.78, 0, 0]); } k.put(g, sph(1), k.metal(rim), [0, 0, 0], [0, 0, 0], [0.05, 0.05, 0.05]); }
    else { k.put(g, sph(1), k.metal(c), [0, 0, 0], [0, 0, 0], [r, r, 0.035]); k.put(g, torus(r, 0.014), k.metal(rim), [0, 0, 0]); k.put(g, sph(0.04), k.metal(rim), [0, 0, 0]); }
  });
}
/** A blade like a half moon, on the shaft of whatever pole they hold. */
export function scythe(k: Kit): void {
  const w = (k.P.arms[1]?.userData.grip as THREE.Group | undefined)?.children[0];
  if (!w) return;
  const b = new THREE.Box3();
  w.updateWorldMatrix(true, true);
  const inv = w.matrixWorld.clone().invert();
  w.traverse((c) => { if (c instanceof THREE.Mesh) { (c.geometry as THREE.BufferGeometry).computeBoundingBox(); b.union((c.geometry as THREE.BufferGeometry).boundingBox!.clone().applyMatrix4(c.matrixWorld.clone().premultiply(inv))); } });
  w.clear();
  const L = b.max.z - b.min.z, loose = (m: THREE.Mesh) => { m.userData.detached = true; };
  loose(k.bone(w, [0, 0, b.max.z], [0, 0, b.min.z + L * 0.06], L * 0.008, L * 0.008, k.mat(0xb8b0a0, {}, "wood")));
  loose(k.put(w, torus(L * 0.011, L * 0.006), k.metal(0x8a8a94), [0, 0, b.min.z + L * 0.07]));
  // It lies in the plane the pole cuts in.
  const edge = ((w.userData.hold as { edge?: THREE.Vector3 }).edge ?? new THREE.Vector3(0, -1, 0)).clone().setZ(0).normalize(), tip = new THREE.Vector3(0, 0, -1);
  const blade = k.put(w, sheet("scythe", [[-0.03, 0], [0.03, 0.06], [0.16, 0.13], [0.3, 0.12], [0.44, 0.02], [0.53, -0.16], [0.42, -0.04], [0.3, 0.03], [0.16, 0.03], [0.03, -0.05]]), k.metal(0xd0d0d8), [0, 0, b.min.z + L * 0.07], [0, 0, 0], [L * 0.62, L * 0.62, 0.35]);
  blade.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(edge, tip, new THREE.Vector3().crossVectors(edge, tip)));
  loose(blade);
}
