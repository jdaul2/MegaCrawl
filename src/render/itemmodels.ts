// What lies on the floor: potions, scrolls, books, jewellery, armour, gold and stranger things. (Weapons are in weapons.ts.)
// Shields are also here, for the floor, your own arm and everybody else's. Things rest on y = 0 and are about as big as your hand.
import * as THREE from "three";
import { DATA } from "../data";
import { ball } from "./fire";
import type { Item } from "../game/items";
import { KEY_COLOURS } from "../game/keys";
import { Kit, type V3, box, cone, cyl, dome, gem, lathe, link, mix, octa, patch, plume, prism, rock, shade, sph, torus, tube } from "./bodykit";
import { sculpt } from "./sculpt";
import { floorWeapon } from "./weapons";
import { glow } from "./piecekit";

const PI = Math.PI;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
const hsl = (h: number, s: number, l: number) => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace).getHex();
const pick = <T>(l: readonly T[], s: string): T => l[Math.floor(hash(s) * l.length)];

const GOLD = 0xe8b040, SILVER = 0xc8ccd8, BRASS = 0xb88a40, IRON = 0x70747e, STEEL = 0x8a8e9a;
const glass = (k: Kit, c: number, opacity = 1) => k.mat(c, { roughness: 0.04, ...(opacity < 1 ? { transparent: true, opacity, depthWrite: false } : {}) }, "glass");
/** A cut stone that catches the light. */
const jewel = (k: Kit, c: number) => k.mat(c, { roughness: 0.03, emissive: c, emissiveIntensity: 0.28, envMapIntensity: 2.2 }, "glass");

// ------------------------------------------------------------------ small things

const BOTTLES: { glass: [number, number][]; full: number; neck: number; top: number }[] = [
  { glass: [[0, 0.008], [0.06, 0], [0.11, 0.025], [0.14, 0.08], [0.145, 0.13], [0.125, 0.19], [0.08, 0.235], [0.042, 0.262], [0.036, 0.3], [0.037, 0.335], [0.05, 0.34], [0.05, 0.357], [0.034, 0.36]], full: 0.17, neck: 0.037, top: 0.36 },
  { glass: [[0, 0.006], [0.12, 0], [0.138, 0.014], [0.135, 0.035], [0.1, 0.13], [0.06, 0.215], [0.038, 0.26], [0.035, 0.335], [0.049, 0.342], [0.049, 0.358], [0.033, 0.36]], full: 0.14, neck: 0.036, top: 0.36 },
  { glass: [[0, 0.006], [0.068, 0], [0.08, 0.012], [0.081, 0.2], [0.076, 0.24], [0.05, 0.275], [0.035, 0.29], [0.034, 0.33], [0.048, 0.337], [0.048, 0.355], [0.032, 0.358]], full: 0.2, neck: 0.035, top: 0.358 },
  { glass: [[0, 0.006], [0.07, 0], [0.085, 0.012], [0.11, 0.06], [0.108, 0.1], [0.072, 0.145], [0.068, 0.16], [0.085, 0.19], [0.08, 0.225], [0.045, 0.255], [0.035, 0.28], [0.035, 0.33], [0.05, 0.336], [0.05, 0.354], [0.033, 0.357]], full: 0.19, neck: 0.035, top: 0.357 },
];
function bottle(k: Kit, c: number, n: number): void {
  const b = BOTTLES[n], inner: [number, number][] = [...b.glass.filter(([, y]) => y < b.full).map(([r, y]) => [r * 0.9, y + 0.008] as [number, number])], last = b.glass.findIndex(([, y]) => y >= b.full), [r0, y0] = b.glass[last - 1], [r1, y1] = b.glass[last], r = (r0 + ((r1 - r0) * (b.full - y0)) / (y1 - y0)) * 0.9;
  k.hard(() => {
    k.put(k.body, lathe(`fill${n}`, [...inner, [r, b.full], [r * 0.9, b.full - 0.004], [0, b.full - 0.005]], 36), k.mat(c, { emissive: c, emissiveIntensity: 0.4, roughness: 0.1 }, "glass"), [0, 0, 0]);
    for (let i = 0; i < 9; i++) k.lump(k.body, k.mat(mix(c, 0xffffff, 0.6), { emissive: c, emissiveIntensity: 0.3 }, "glass"), [Math.sin(i * 2.4) * r * 0.6, b.full - 0.002, Math.cos(i * 2.4) * r * 0.6], 0.005 + 0.004 * (i % 3));
    k.put(k.body, lathe(`bottle${n}`, b.glass, 40), glass(k, mix(c, 0xf0fbff, 0.75), 0.36), [0, 0, 0]);
    // A cork under wax, string around the neck and a tag on it.
    k.put(k.body, lathe("cork", [[0, 0], [0.8, 0], [1, 0.95], [0.9, 1], [0, 1]]), k.mat(0xa87a4c, {}, "wood"), [0, b.top - 0.03, 0], [0, 0, 0], [0.036, 0.062, 0.036]);
    for (let i = 0; i < 3; i++) k.put(k.body, torus(1, 0.1), k.mat(0xc8b088, {}, "cloth"), [0, b.top - 0.045 - i * 0.007, 0], [PI / 2 + 0.05 * (i - 1), 0, 0], b.neck + 0.002);
    k.put(k.body, patch("tag", 4, 6, (u, v) => [(u - 0.5) * (v < 0.15 ? 0.6 : 1), -v, 0.12 * v * v + 0.1 * u * v]), k.mat(0xe4d4a8, { side: THREE.DoubleSide }, "paper"), [0.0, b.top - 0.055, -b.neck - 0.006], [-0.75, 0, 0.1], [0.052, 0.08, 0.08]);
  });
}

function scroll(k: Kit, sub: string): void {
  const paper = k.mat(0xe2d2a2, { side: THREE.DoubleSide }, "paper"), old = k.mat(0xc0a873, { side: THREE.DoubleSide }, "paper"), c = hsl(hash(sub), 0.6, 0.36), silk = k.mat(c, {}, "cloth");
  // Rolled up from one end; the last turn has come loose.
  const roll = (u: number): [number, number] => { const a = u * 24, r = 0.016 + a * 0.0017; return [Math.cos(a) * r, Math.sin(a) * r]; };
  k.hard(() => {
    k.put(k.body, patch("roll", 150, 8, (u, v) => { const [x, y] = roll(u), w = v * 2 - 1; return [w * (0.2 + 0.004 * Math.sin(u * 60 + w)), y, x]; }), paper, [0, 0.058, 0]);
    k.put(k.body, patch("loose", 14, 22, (u, v) => { const t = u * 0.16; return [(v * 2 - 1) * (0.2 + 0.003 * Math.sin(u * 23)), 0.003 + 0.05 * u ** 3 + 0.004 * Math.sin(v * 7 + u * 4) * u, -0.02 - t]; }), old, [0, 0, 0]);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) if ((i * 5 + j) % 7) k.put(k.body, box(0.05 - 0.013 * ((i + j) % 3), 0.0015, 0.005), k.mat(0x402c1c, {}, "paper"), [(j - 2) * 0.066, 0.009 + (0.3 + i * 0.16) ** 3 * 0.05, -0.02 - (0.3 + i * 0.16) * 0.16], [0.02 + 0.5 * (0.3 + i * 0.16) ** 2, 0, 0]);
    k.pair((s) => k.put(k.body, torus(0.0585, 0.0035), silk, [s * 0.013, 0.059, 0], [0, PI / 2, 0]));
    k.put(k.body, torus(0.058, 0.0045), silk, [0, 0.059, 0], [0, PI / 2, 0]);
    k.pair((s) => k.put(k.body, tube(`ribbon${s}`, [[0, 0.116, 0.01], [s * 0.03, 0.11, 0.045], [s * 0.05, 0.05, 0.075], [s * 0.045, 0.006, 0.1], [s * 0.07, 0.005, 0.14]], 0.005), silk, [0, 0, 0], [0, 0, 0], 1));
    // Wax, pressed with a sign.
    const wax = k.mat(0x9a1c20, { roughness: 0.3 }, "leather");
    k.put(k.body, lathe("seal", [[0, 0.5], [0.6, 0.5], [0.68, 0.8], [0.85, 0.9], [1, 0.5], [1.05, 0.1], [0.9, 0], [0, 0]]), wax, [0, 0.112, -0.012], [-0.2, 0, 0], [0.028, 0.012, 0.027]);
    k.put(k.body, octa(0.011), wax, [0, 0.12, -0.013], [-0.2, 0.6, 0], [1, 0.3, 1]);
  });
}

const WANDS: Record<string, number> = { FLAME: 0xff5a18, ICEBLAST: 0x80d8ff, ACID: 0xb8e020, DIGGING: 0xc08840, PARALYSIS: 0xe070ff, POLYMORPH: 0x40e0a0, CHARMING: 0xff70b0, MINDBURST: 0xa050ff, LIGHT: 0xfff0a0, QUICKSILVER: 0xd0d8f0, ROOTS: 0x50a030, WARPING: 0x5060ff };
function wand(k: Kit, sub: string): void {
  const c = WANDS[sub.replace("WAND_", "")] ?? 0xffffa0, kind = Math.floor(hash(sub) * 3), w = k.mat([0x5a3820, 0x2c2024, 0xd8ccb0][kind], { roughness: 0.45 }, kind === 2 ? "bone" : "wood"), g = k.metal(kind === 1 ? SILVER : GOLD);
  const j = k.joint(k.body, [0, 0.034, 0]);
  k.put(j, lathe("wand", [[0, 0.5], [0.5, 0.5], [0.55, 0.45], [0.7, 0.2], [0.85, 0], [0.95, -0.15], [1.05, -0.17], [1.1, -0.2], [1, -0.23], [1.15, -0.33], [1.05, -0.43], [1.2, -0.45], [1.1, -0.49], [0, -0.5]]), w, [0, 0, 0], [-PI / 2, 0, 0], [0.021, 0.5, 0.021]);
  k.hard(() => {
    // A vine of metal winds up to four claws that hold the stone.
    k.put(j, tube("twine", Array.from({ length: 40 }, (_, i) => [Math.cos(i * 0.55) * (0.021 - i * 0.00022), Math.sin(i * 0.55) * (0.021 - i * 0.00022), 0.07 - i * 0.008] as V3), 0.003, 160), g, [0, 0, 0]);
    for (const z of [0.085, 0.225, -0.24]) k.put(j, torus(z < 0 ? 0.013 : 0.023, 0.005), g, [0, 0, z]);
    for (let i = 0; i < 4; i++) k.put(k.joint(j, [0, 0, -0.245], [0, 0, i * PI / 2]), tube("claw", [[0.01, 0, 0.004], [0.028, 0, -0.012], [0.034, 0, -0.034], [0.02, 0, -0.056]], 0.0042), g, [0, 0, 0]);
    k.put(j, gem(), jewel(k, c), [0, 0, -0.272], [PI / 2, 0, 0], [0.028, 0.036, 0.028]);
    k.lump(j, g, [0, 0, 0.262], 0.019);
    k.lump(j, jewel(k, c), [0, 0, 0.278], 0.011);
  });
}

const STONES = [0xd01830, 0x2060e0, 0x18a850, 0xa030d0, 0xf0a020, 0x20c0d0, 0xe8f0ff, 0x101828];
function ring(k: Kit, sub: string): void {
  const m = k.metal(pick([GOLD, SILVER, 0xd89070, 0x585c68], sub)), c = pick(STONES, `${sub}r`), j = k.joint(k.body, [0, 0.112, 0], [0.12, 0, 0]), cut = Math.floor(hash(`${sub}c`) * 3);
  k.hard(() => {
    k.put(j, lathe("band", [[0.86, -0.5], [0.95, -0.55], [1.06, -0.4], [1.1, 0], [1.06, 0.4], [0.95, 0.55], [0.86, 0.5], [0.84, 0]], 56), m, [0, 0, 0], [PI / 2, 0, 0], [0.088, 0.034, 0.088]);
    k.pair((s) => { k.put(j, torus(0.093, 0.0035), m, [0, 0, s * 0.013]); k.lump(j, jewel(k, c), [s * 0.052, 0.083, 0], 0.009); k.bone(j, [s * 0.06, 0.068, 0], [s * 0.02, 0.102, 0], 0.014, 0.018, m); });
    // The stone sits in a little crown.
    k.put(j, lathe("setting", [[0, 0], [0.6, 0], [0.7, 0.3], [1, 0.9], [1.05, 1], [0.8, 1], [0, 0.6]]), m, [0, 0.093, 0], [0, 0, 0], [0.028, 0.024, 0.028]);
    for (let i = 0; i < 4; i++) k.bone(j, [Math.cos(i * PI / 2 + 0.785) * 0.028, 0.11, Math.sin(i * PI / 2 + 0.785) * 0.028], [Math.cos(i * PI / 2 + 0.785) * 0.023, 0.132, Math.sin(i * PI / 2 + 0.785) * 0.023], 0.0045, 0.0035, m);
    if (cut === 2) k.lump(j, jewel(k, c), [0, 0.118, 0], [0.029, 0.023, 0.029]); else k.put(j, gem(), jewel(k, c), [0, 0.119, 0], [0, cut, 0], [0.03, 0.026, 0.03]);
  });
}
/** A chain that lies in a loop on the floor, with both its ends at the front. */
function chain(k: Kit, m: THREE.Material, r: number, n = 46): void {
  k.hard(() => { for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, a = t * 2 * PI, q = r * (1 + 0.1 * Math.sin(a * 3 + 1)), x = Math.sin(a) * q, z = -Math.cos(a) * q * 1.15 + r * 0.15; k.put(k.body, link(), m, [x, 0.007, z], [i % 2 ? PI / 2 : PI / 2 - 1.1, 0, a + 0.2 * Math.sin(i * 5)], [0.0135, 0.0085, 0.0085]); } });
}
const PENDANT: [number, number][] = [[0, 0], [0.9, 0], [1, 0.3], [0.98, 0.8], [0.88, 1], [0.8, 0.75], [0, 0.65]];
function amulet(k: Kit, sub: string): void {
  const m = k.metal(pick([GOLD, SILVER, 0xd89070, 0x585c68], sub)), c = pick(STONES, `${sub}a`), j = k.joint(k.body, [0, 0.02, -0.235], [0.1, 0, 0]);
  chain(k, m, 0.15);
  const round = hash(`${sub}s`) < 0.5;
  k.hard(() => {
    k.put(j, lathe("pendant", PENDANT, 40), m, [0, -0.016, 0], [0, 0, 0], [0.062, 0.02, round ? 0.062 : 0.08]);
    k.put(j, gem(), jewel(k, c), [0, 0.008, 0], [0, 0, 0], [0.036, 0.02, round ? 0.036 : 0.05]);
    for (let i = 0; i < 12; i++) k.lump(j, i % 3 ? m : jewel(k, mix(c, 0xffffff, 0.4)), [Math.sin(i * 0.5236) * 0.05, 0.002, Math.cos(i * 0.5236) * (round ? 0.05 : 0.066)], i % 3 ? 0.0055 : 0.0085);
    k.put(j, torus(0.013, 0.004), m, [0, 0, round ? 0.072 : 0.09], [PI / 2, 0, 0]);
    for (let i = -1; i <= 1; i++) k.lump(j, jewel(k, c), [i * 0.026, 0, (round ? -0.076 : -0.094) + Math.abs(i) * 0.008], [0.007, 0.006, 0.012]);
  });
}

function book(k: Kit, sub: string): void {
  const h = hash(sub), c = hsl(h, 0.55, 0.24), hide = k.mat(c, { roughness: 0.55 }, "leather"), dark = k.mat(shade(c, 0.55), {}, "leather"), trim = k.metal(pick([GOLD, SILVER, BRASS], `${sub}t`)), page = k.mat(0xe6d8b0, {}, "paper"), edge = k.mat(0xbca878, {}, "paper"), g = k.mat(hsl((h + 0.45) % 1, 0.8, 0.6), { emissive: hsl((h + 0.45) % 1, 0.8, 0.5), emissiveIntensity: 0.7 }, "glass");
  k.hard(() => {
    k.pair((s) => k.put(k.body, box(0.31, 0.013, 0.42), hide, [0.01, 0.055 + s * 0.0445, 0]));
    // Pages, with the grooves between their gatherings, and a round back with raised cords.
    for (let i = 0; i < 9; i++) k.put(k.body, box(0.284 - (i % 2) * 0.006, 0.0085, 0.396 - (i % 2) * 0.006), i % 2 ? edge : page, [0.004, 0.0195 + i * 0.0088, 0]);
    k.put(k.body, patch("spine", 14, 2, (u, v) => { const a = u * PI; return [-0.145 - Math.sin(a) * 0.026, 0.055 - Math.cos(a) * 0.051, (v - 0.5) * 0.42]; }), k.mat(c, { roughness: 0.55, side: THREE.DoubleSide }, "leather"), [0, 0, 0]);
    for (let i = 0; i < 5; i++) k.put(k.body, patch("cord", 14, 4, (u, v) => { const a = u * PI, r = 0.0035 * Math.sin(v * PI); return [-0.145 - Math.sin(a) * (0.027 + r), 0.055 - Math.cos(a) * (0.052 + r), (v - 0.5) * 0.016]; }), k.mat(shade(c, 0.6), { side: THREE.DoubleSide }, "leather"), [0, 0, -0.15 + i * 0.075]);
    k.pair((s) => {
      for (const x of [0.135]) { k.put(k.body, box(0.05, 0.118, 0.05), trim, [x + 0.012, 0.055, s * 0.192]); k.put(k.body, sph(1), trim, [x + 0.008, 0.112, s * 0.187], [0, 0, 0], [0.012, 0.008, 0.012]); }
      k.put(k.body, box(0.045, 0.004, 0.045), trim, [-0.115, 0.107, s * 0.19]);
      // Straps with clasps.
      k.put(k.body, box(0.06, 0.004, 0.026), dark, [0.14, 0.108, s * 0.085]);
      k.put(k.body, box(0.006, 0.1, 0.026), dark, [0.168, 0.055, s * 0.085]);
      k.put(k.body, box(0.012, 0.03, 0.034), trim, [0.171, 0.062, s * 0.085]);
      k.put(k.body, box(0.24, 0.0025, 0.004), trim, [0.0, 0.1065, s * 0.155]);
      k.put(k.body, box(0.004, 0.0025, 0.31), trim, [0.0 + s * 0.12, 0.1065, 0]);
    });
    // A sign on the cover says what is in it.
    const kind = Math.floor(hash(`${sub}k`) * 4), n = [5, 6, 8, 3][kind];
    k.put(k.body, torus(0.062, 0.0045), trim, [0, 0.107, 0], [PI / 2, 0, 0]);
    k.put(k.body, torus(0.05, 0.002), g, [0, 0.107, 0], [PI / 2, 0, 0]);
    for (let i = 0; i < n; i++) { const a = (i / n) * 2 * PI, b = a + (kind === 1 ? 2 / 6 : kind === 0 ? 2 / 5 : kind === 2 ? 3 / 8 : 1 / 3) * 2 * PI; k.bone(k.body, [Math.sin(a) * 0.048, 0.107, Math.cos(a) * 0.048], [Math.sin(b) * 0.048, 0.107, Math.cos(b) * 0.048], 0.002, 0.002, g); }
    k.lump(k.body, jewel(k, hsl((h + 0.45) % 1, 0.8, 0.5)), [0, 0.107, 0], [0.014, 0.01, 0.014]);
  });
}

const COIN: [number, number][] = [[0, 0.3], [0.2, 0.42], [0.45, 0.3], [0.78, 0.28], [0.82, 0.5], [0.97, 0.5], [1, 0.35], [1, -0.35], [0.97, -0.5], [0.82, -0.5], [0.78, -0.28], [0, -0.3]];
function gold(k: Kit, quantity: number): void {
  const n = Math.min(34, 2 + Math.round(quantity / 2.2)), m = [k.metal(0xf0b838), k.metal(0xd89828), k.metal(0xf8cc58)], spread = 0.05 + 0.022 * Math.sqrt(n) * 1.3;
  k.hard(() => {
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * 2.4, r = Math.sqrt(1 - t) * spread, flat = i < n * 0.45, y = flat ? 0.006 : 0.006 + t * (0.02 + spread * 0.42);
      k.put(k.body, lathe("coin", COIN, 24), m[i % 3], [Math.sin(a) * r, y + (flat ? 0 : 0.008), Math.cos(a) * r], flat ? [0.05 * Math.sin(i), i, 0.05] : [Math.sin(i * 7) * 0.45, i, Math.cos(i * 5) * 0.45], [0.041, 0.011, 0.041]);
    }
    if (n > 20) for (let i = 0; i < 4; i++) k.put(k.body, gem(), jewel(k, STONES[i]), [Math.sin(i * 1.7) * spread * 0.75, 0.035 + 0.01 * i, Math.cos(i * 1.7) * spread * 0.7], [i, i * 2, 0.6], 0.022);
  });
}

// ------------------------------------------------------------------ missiles

function shafts(k: Kit, n: number, len: number, kind: "arrow" | "dart" | "javelin"): void {
  const wood = k.mat(0x8a6840, {}, "wood"), iron = k.metal(0xa8acb8), r = kind === "javelin" ? 0.013 : kind === "dart" ? 0.008 : 0.007;
  for (let i = 0; i < n; i++) {
    const j = k.joint(k.body, [(i - (n - 1) / 2) * r * 5, r * 1.4 + (i % 2) * r * 0.6, (i % 3) * 0.02], [0, (i - (n - 1) / 2) * 0.07 + Math.sin(i * 4) * 0.05, i]);
    k.hard(() => {
      k.bone(j, [0, 0, len / 2], [0, 0, -len / 2], r, r * 0.9, wood);
      // Head with two edges, its socket, and binding behind it.
      const L = kind === "javelin" ? 0.15 : 0.055, W = kind === "javelin" ? 0.026 : 0.017;
      k.put(j, octa(1), iron, [0, 0, -len / 2 - L * 0.4], [0, 0, 0], [W, r * 0.75, L * 0.75]);
      k.bone(j, [0, 0, -len / 2 + 0.03], [0, 0, -len / 2 - 0.01], r * 1.1, r * 1.35, iron);
      for (let b = 0; b < 3; b++) k.put(j, torus(1, 0.16), k.mat(0x3a2a20, {}, "leather"), [0, 0, -len / 2 + 0.036 + b * 0.005], [0, 0, 0], r * 1.1);
      if (kind === "javelin") { for (let b = 0; b < 9; b++) k.put(j, torus(1, 0.2), k.mat(0x5a2c20, {}, "leather"), [0, 0, 0.05 - b * 0.011], [0, 0, 0], r * 1.06); }
      else for (let f = 0; f < 3; f++) { const v = k.joint(j, [0, 0, len / 2 - 0.005], [0, 0, f * 2.094]); k.put(v, plume(), k.mat(f ? 0xd8d0c0 : 0xb03024, { side: THREE.DoubleSide }, "hair"), [0, r + (kind === "dart" ? 0.009 : 0.007), 0], [0, PI, PI / 2], [kind === "dart" ? 0.028 : 0.022, 0.008, kind === "dart" ? 0.06 : 0.075]); }
    });
  }
}
function missile(k: Kit, sub: string, q: number): void {
  const n = Math.min(5, q);
  if (sub === "MI_LARGE_ROCK") k.put(k.body, rock(6), k.mat(0x8a8070, {}, "stone"), [0, 0.2, 0], [0.3, 0, 0.2], [0.26, 0.22, 0.25]);
  else if (sub === "MI_SLING_BULLET") for (let i = 0; i < n; i++) k.lump(k.body, k.metal(0x888c98), [(i % 3) * 0.085 - 0.08, 0.037, Math.floor(i / 3) * 0.08], [0.04, 0.036, 0.048], [0, i, 0]);
  else if (/STONE|ROCK/.test(sub)) for (let i = 0; i < n; i++) k.put(k.body, rock(i), k.mat(i % 2 ? 0x8a8070 : 0x706a64, {}, "stone"), [i < 4 ? Math.sin(i * 1.57) * 0.066 : 0, i < 4 ? 0.048 : 0.115, i < 4 ? Math.cos(i * 1.57) * 0.066 : 0], [i, i * 2, 0], [0.062, 0.05, 0.056]);
  else if (sub === "MI_BOOMERANG") for (let i = 0; i < Math.min(3, n); i++) {
    const j = k.joint(k.body, [i * 0.04, 0.016 + i * 0.026, i * 0.05], [0.06 * i, i * 0.7, 0.03]), at = (t: number): V3 => { const a = (t - 0.5) * 2; return [a * 0.23, 0, -0.16 * Math.cos(a * 1.5) + 0.05]; };
    k.put(j, patch("boomerang", 40, 16, (u, v) => { const [x, , z] = at(0.02 + u * 0.96), b = v * 2 * PI, q = Math.sin(PI * Math.min(0.995, Math.max(0.005, u))) ** 0.35, s = (u - 0.5) * 1.1; return [x + Math.sin(b) * 0.036 * q * Math.sin(s) * -1, Math.cos(b) * 0.011 * q, z + Math.sin(b) * 0.036 * q * Math.cos(s)]; }), k.mat(0x9a6434, { roughness: 0.4, side: THREE.DoubleSide }, "wood"), [0, 0, 0]);
    k.hard(() => k.pair((s) => { for (let b = 0; b < 3; b++) { const [x, , z] = at(0.5 + s * (0.2 + b * 0.05)); k.lump(j, k.mat([0xd8c8a0, 0x9a2c1c, 0x1c1814][b], {}, "wood"), [x, 0.0085, z], [0.011, 0.004, 0.028], [0, -s * (0.35 + b * 0.1), 0]); } }));
  } else if (sub === "MI_THROWING_NET") {
    const rope = k.mat(0xb8a478, {}, "cloth"), P = (i: number, j: number): V3 => { const x = (i - 5) / 5, z = (j - 5) / 5; return [x * 0.27 + 0.03 * Math.sin(j * 1.3), 0.012 + 0.11 * Math.exp(-(x * x + z * z) * 2.2) * (1 + 0.5 * Math.sin(i * 2.1 + j * 1.7)), z * 0.27 + 0.03 * Math.sin(i * 1.9)]; };
    k.hard(() => {
      for (let i = 0; i <= 10; i++) { k.put(k.body, tube(`net${i}`, Array.from({ length: 11 }, (_, j) => P(i, j)), 0.0055, 40, 5), rope, [0, 0, 0]); k.put(k.body, tube(`mesh${i}`, Array.from({ length: 11 }, (_, j) => P(j, i)), 0.0055, 40, 5), rope, [0, 0, 0]); }
      for (let i = 0; i < 40; i++) { const s = i % 10, [x, , z] = P(...([[s, 0], [10, s], [10 - s, 10], [0, 10 - s]][Math.floor(i / 10)] as [number, number])); if (i % 2) k.lump(k.body, k.metal(0x6a6c74), [x, 0.018, z], 0.018); }
    });
  } else shafts(k, n, sub === "MI_JAVELIN" ? 0.85 : sub === "MI_DART" ? 0.2 : 0.5, sub === "MI_JAVELIN" ? "javelin" : sub === "MI_DART" ? "dart" : "arrow");
}

// ------------------------------------------------------------------ armour

const BOSS: [number, number][] = [[0, 1], [0.12, 0.96], [0.2, 0.7], [0.55, 0.55], [0.78, 0.3], [0.85, 0.06], [1.1, 0.05], [1.12, 0], [0, 0]];
/** How wide a shield is from its top (0) to its foot (1). */
const OUTLINE: Record<"kite" | "tower", (v: number) => number> = {
  kite: (v) => (v < 0.22 ? 0.72 + 0.28 * Math.sin((v / 0.22) * PI / 2) : Math.cos(((v - 0.22) / 0.78) ** 1.35 * PI / 2) ** 0.8),
  tower: (v) => 1 - 0.16 * Math.abs(v * 2 - 1) ** 7,
};
export type ShieldLook = { colour?: number; second?: number; metal?: number; glow?: [number, number] };
/** A shield in the xy plane, its face towards -z, with the handle at the origin. `size`: half its width. */
export function shield(k: Kit, p: THREE.Object3D, sub: string, size: number, o: ShieldLook = {}): void {
  const c = o.colour ?? 0x7a2c28, lit = o.glow ? { emissive: o.glow[0], emissiveIntensity: o.glow[1] } : {}, metal = k.mat(o.metal ?? STEEL, { metalness: 0.82, roughness: 0.33, ...lit }), field = k.mat(c, { roughness: 0.5, side: THREE.DoubleSide }, "leather"), second = k.mat(o.second ?? 0xd8b458, { roughness: 0.45, side: THREE.DoubleSide }, "leather"), wood = k.mat(0x6a4828, { side: THREE.DoubleSide }, "wood"), strap = k.mat(0x3a281c, {}, "leather"), j = k.joint(p, [0, 0, 0]);
  j.scale.setScalar(size);
  k.hard(() => {
    if (sub === "ARM_BUCKLER") {
      k.put(j, lathe("bucklerface", [[0, 0.16], [0.4, 0.15], [0.8, 0.09], [0.97, 0.03], [0.97, -0.02], [0.8, 0.04], [0, 0.1]], 48), field, [0, 0, 0], [-PI / 2, 0, 0]);
      k.put(j, lathe("bucklerback", [[0, 0.06], [0.5, 0.03], [0.95, -0.03]], 48), wood, [0, 0, 0], [-PI / 2, 0, 0]);
      k.put(j, torus(0.97, 0.055), metal, [0, 0, -0.01]);
      k.put(j, torus(0.6, 0.028), metal, [0, 0, -0.125]);
      k.put(j, lathe("boss", BOSS, 32), metal, [0, 0, -0.14], [-PI / 2, 0, 0], [0.3, 0.34, 0.3]);
      for (let i = 0; i < 16; i++) { const a = i * 0.3927; k.lump(j, metal, [Math.sin(a) * 0.82, Math.cos(a) * 0.82, -0.09], 0.034); if (i % 2 === 0) k.bone(j, [Math.sin(a) * 0.36, Math.cos(a) * 0.36, -0.155], [Math.sin(a) * 0.6, Math.cos(a) * 0.6, -0.12], 0.026, 0.012, second); }
    } else {
      const kind = sub === "ARM_TOWER_SHIELD" ? "tower" : "kite", W = OUTLINE[kind], H = kind === "tower" ? 1.85 : 1.6, bow = kind === "tower" ? 0.42 : 0.26, off = kind === "tower" ? 0 : -0.18;
      const at = (x: number, v: number, z = 0): V3 => [x * W(v), H * (0.5 - v) * 1 + off, bow * (x * W(v)) ** 2 + 0.1 * (v - 0.5) ** 2 - z - 0.12];
      const part = (name: string, u0: number, u1: number, v0: number, v1: number, z: number) => patch(`${kind}${name}`, 18, 26, (u, v) => at(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v, z));
      k.put(j, part("face", -0.99, 0.99, 0.004, 0.996, 0), field, [0, 0, 0]);
      k.put(j, part("back", -0.97, 0.97, 0.004, 0.99, -0.05), wood, [0, 0, 0]);
      // Painted quarters, and a raised cross of metal bands.
      k.put(j, part("q1", -0.93, -0.09, 0.02, 0.4, 0.008), second, [0, 0, 0]);
      k.put(j, part("q2", 0.09, 0.93, 0.48, 0.97, 0.008), second, [0, 0, 0]);
      k.put(j, part("pale", -0.085, 0.085, 0.01, 0.985, 0.03), k.mat(o.metal ?? STEEL, { metalness: 0.82, roughness: 0.33, side: THREE.DoubleSide, ...lit }), [0, 0, 0]);
      k.put(j, part("bar", -0.97, 0.97, 0.4, 0.475, 0.032), k.mat(o.metal ?? STEEL, { metalness: 0.82, roughness: 0.33, side: THREE.DoubleSide, ...lit }), [0, 0, 0]);
      const rim: V3[] = [];
      for (let i = 0; i <= 30; i++) rim.push(at(1, 0.001 + (i / 30) * 0.997, 0));
      for (let i = 30; i >= 0; i--) rim.push(at(-1, 0.001 + (i / 30) * 0.997, 0));
      for (let i = 1; i < 8; i++) rim.push(at(-1 + i / 4, 0.001, 0));
      k.put(j, tube(`${kind}rim`, rim, 0.045, 170, 8, true), metal, [0, 0, 0]);
      const mid = at(0, 0.437, 0.03);
      k.put(j, lathe("boss", BOSS, 32), metal, mid, [-PI / 2, 0, 0], [0.26, 0.3, 0.26]);
      for (let i = 0; i < 9; i++) k.pair((s) => { const v = 0.06 + i * 0.1; if (W(v) > 0.3) k.lump(j, metal, at(s * 0.89, v, 0.02), 0.03); });
      for (let i = 0; i < 8; i++) if (i !== 3 && i !== 4) k.lump(j, metal, at(0, 0.08 + i * 0.115, 0.045), 0.027);
    }
    // Straps behind.
    k.pair((s) => k.put(j, tube("strap", [[0, -0.28, -0.04], [0, -0.2, 0.12], [0, 0, 0.17], [0, 0.2, 0.12], [0, 0.28, -0.04]], 0.035), strap, [s * 0.3, 0, 0]));
  });
}

const HIDE: [string, number][] = [["FIRE", 0xb8341c], ["ICE", 0xb8dcf0], ["STEAM", 0xc8c8d0], ["ACID", 0xc8b030], ["STORM", 0x4868c8], ["SHADOW", 0x302a40], ["GOLD", 0xe0b038], ["SWAMP", 0x54703c], ["PEARL", 0xe8e0ea], ["QUICKSILVER", 0xb0b8cc], ["TROLL", 0x5a7048]];

/** Body armour, set down as if somebody invisible sat in it. */
function cuirass(k: Kit, sub: string, glow: object): void {
  const dragon = HIDE.find(([s]) => sub.includes(s))?.[1], B = k.body, leather = k.mat(0x5a3a22, {}, "leather"), brass = k.mat(BRASS, { metalness: 0.82, roughness: 0.36, ...glow });
  const hollow = k.mat(0x0c0908, { roughness: 1, envMapIntensity: 0 }, "cloth");
  if (sub === "ARM_ROBE" || sub === "ARM_ANIMAL_SKIN") { folded(k, sub === "ARM_ROBE" ? 0x3c4c8a : 0x7a5a38, sub === "ARM_ROBE"); return; }
  const plateLike = /PLATE/.test(sub), crystal = /CRYSTAL/.test(sub), mail = /RING|CHAIN/.test(sub);
  const m = dragon !== undefined ? k.mat(dragon, { ...glow }, "scale") : crystal ? k.mat(0x98e4ec, { roughness: 0.08, ...glow }, "glass") : plateLike ? k.mat(STEEL, { metalness: 0.82, roughness: 0.3, ...glow }) : mail ? k.mat(0x9094a0, { metalness: 0.7, ...glow }, "mail") : sub === "ARM_SCALE_MAIL" ? k.mat(0x8a8c90, { metalness: 0.6, roughness: 0.4, ...glow }, "scale") : leather;
  const stiff = dragon !== undefined || plateLike || crystal, trim = stiff ? brass : leather;
  // A shell with a chest far wider than its waist, open at the neck.
  const RINGS: V3[] = [[0.2, 0.15, 0.17], [0.165, 0.118, 0.24], [0.195, 0.145, 0.31], [0.235, 0.172, 0.39], [0.238, 0.165, 0.45], [0.19, 0.125, 0.505], [0.1, 0.085, 0.53]];
  const shell = patch("cuirass", 14, 6, (u, v) => {
    const [x, z, y] = RINGS[Math.round(v * 6)], a = -u * 2 * PI, front = Math.max(0, -Math.cos(a)), chest = y > 0.3 && y < 0.48 ? 1 + 0.16 * front * Math.abs(Math.sin(a)) : 1;
    return [Math.sin(a) * x * chest, y - 0.02 * front * (v === 1 ? 1 : 0), Math.cos(a) * z * chest];
  });
  k.hard(() => {
    k.put(B, shell, m, [0, 0, 0]);
    k.lump(B, hollow, [0, 0.5, -0.002], [0.097, 0.026, 0.083]);
    k.put(B, torus(1, 0.13), trim, [0, 0.528, -0.004], [PI / 2 - 0.08, 0, 0], [0.1, 0.086, 0.11]);
    k.put(B, torus(1, 0.14), leather, [0, 0.23, 0], [PI / 2, 0, 0], [0.175, 0.128, 0.2]);
    k.put(B, box(0.075, 0.07, 0.02), brass, [0, 0.23, -0.147]);
    k.put(B, box(0.04, 0.035, 0.026), leather, [0, 0.23, -0.148]);
    k.pair((s) => {
      // Shoulders as broad as the chest, each plate over the next; or short sleeves.
      if (mail) k.bone(B, [s * 0.19, 0.45, 0], [s * 0.33, 0.32, 0], 0.09, 0.105, m);
      else for (let i = 2; i >= 0; i--) {
        const g = k.joint(B, [s * (0.225 + i * 0.035), 0.455 - i * 0.045, 0], [0, 0, -s * (0.5 + i * 0.22)]);
        k.put(g, dome(1), stiff ? m : leather, [0, 0, 0], [0, 0, 0], [0.125 - i * 0.012, 0.095, 0.125 - i * 0.01]);
        k.put(g, torus(1, 0.08), trim, [0, 0.004, 0], [PI / 2, 0, 0], [0.122 - i * 0.012, 0.122 - i * 0.01, 0.12]);
      }
      if (mail) k.put(B, torus(1, 0.12), leather, [s * 0.333, 0.315, 0], [PI / 2, s * 0.82, 0], [0.1, 0.1, 0.12]);
      if (!stiff) { k.bone(B, [s * 0.1, 0.515, -0.095], [s * 0.085, 0.25, -0.15], 0.017, 0.017, leather); k.lump(B, brass, [s * 0.1, 0.4, -0.182], 0.018); }
    });
    // A skirt of plates or tongues; mail hangs in one piece.
    if (mail) k.put(B, lathe("mailskirt", [[0.86, 0.5], [1, -0.5], [0.94, -0.5]], 14), m, [0, 0.12, 0], [0, 0, 0], [0.225, 0.2, 0.17]);
    else for (let i = 0; i < 10; i++) for (const low of [0, 1]) {
      const a = (i + low * 0.5) * 0.6283, x = Math.sin(a), z = Math.cos(a);
      k.put(B, box(0.125, 0.095, 0.018), stiff ? m : leather, [x * (0.192 + low * 0.018), 0.155 - low * 0.075, z * (0.143 + low * 0.018)], [0.2 * z, a, 0]);
      if (!low) k.lump(B, brass, [x * 0.208, 0.17, z * 0.158], 0.011);
    }
  });
  if (dragon !== undefined) k.hard(() => {
    const horn = k.mat(shade(dragon, 0.5), { roughness: 0.4 }, "bone");
    for (let i = 0; i < 5; i++) k.put(B, cone(0.034, 0.15 - i * 0.015, 6), horn, [0, 0.49 - i * 0.065, 0.165 - 0.012 * i], [1.1, 0, 0], [0.6, 1, 1]);
    k.pair((s) => { for (let i = 0; i < 3; i++) k.put(B, cone(0.03, 0.15 - i * 0.025, 6), horn, [s * (0.21 + i * 0.065), 0.585 - i * 0.05, 0], [0, 0, -s * (0.25 + i * 0.4)]); });
  });
  if (crystal) k.hard(() => { for (let i = 0; i < 4; i++) k.pair((s) => k.put(B, prism(0), m, [s * (0.18 + i * 0.045), 0.52 - i * 0.02, (i % 2) * 0.04 - 0.02], [0, i, -s * (0.2 + i * 0.25)], [0.028, 0.17 - i * 0.02, 0.028])); });
  if (plateLike && !crystal) k.hard(() => { k.bone(B, [0, 0.47, -0.172], [0, 0.27, -0.14], 0.012, 0.016, brass); k.pair((s) => k.put(B, tube("fluting", [[0.02, 0.06, 0], [0.07, 0.05, 0.008], [0.12, 0.0, 0.04]], 0.009, 6, 5), brass, [0, 0.36, -0.185], [0, 0, 0], [s, 1, 1])); });
}
/** Cloth folded up, with something to close it. */
function folded(k: Kit, c: number, robe: boolean): void {
  const kind = robe ? "cloth" : "fur", m = k.mat(c, {}, kind), d = k.mat(shade(c, 0.7), {}, kind), trim = k.mat(0xd0a848, {}, "cloth"), B = k.body;
  for (let i = 0; i < 4; i++) {
    const y = 0.026 + i * 0.044, w = 0.2 - i * 0.008, l = 0.15 - i * 0.006;
    k.put(B, box(w * 2, 0.046, l * 2), i % 2 ? d : m, [0.006 * Math.sin(i * 3), y, 0.006 * Math.cos(i * 2)], [0, 0.05 * Math.sin(i * 2), 0]);
    // Each layer turns over at the front.
    k.bone(B, [-w * 0.93, y, -l], [w * 0.93, y, -l], 0.026, 0.026, i % 2 ? d : m);
    k.bone(B, [-w * 0.93, y, l * 0.95], [w * 0.93, y, l * 0.95], 0.02, 0.02, i % 2 ? d : m);
  }
  if (robe) {
    // The hood on top, and the belt.
    k.lump(B, m, [0, 0.19, 0.02], [0.12, 0.05, 0.1]);
    for (let i = 0; i < 5; i++) k.bone(B, [-0.1 + i * 0.02, 0.2, 0.08 - i * 0.03], [0.1 - i * 0.02, 0.215 - 0.01 * i, 0.07 - i * 0.035], 0.022, 0.018, i % 2 ? d : m);
    k.hard(() => { k.put(B, box(0.05, 0.004, 0.31), trim, [0.12, 0.184, 0]); k.put(B, box(0.05, 0.16, 0.004), trim, [0.12, 0.1, -0.176]); k.put(B, tube("cordlong", [[-0.12, 0.185, 0.1], [-0.05, 0.2, -0.02], [-0.12, 0.185, -0.12], [-0.15, 0.1, -0.185], [-0.1, 0.012, -0.2], [-0.02, 0.01, -0.24]], 0.0085), trim, [0, 0, 0]); for (let i = 0; i < 7; i++) k.bone(B, [-0.02, 0.012, -0.24], [0.03 + 0.005 * i, 0.006, -0.275 + i * 0.008], 0.004, 0.003, trim); });
  }
}
function cloak(k: Kit, scarf: boolean, c: number): void {
  const m = k.mat(c, {}, "cloth"), d = k.mat(shade(c, 0.65), {}, "cloth"), B = k.body;
  if (scarf) {
    for (let i = 0; i < 34; i++) { const a = i * 0.42, r = 0.15 - i * 0.0022, y = 0.03 + i * 0.0026, n = (i + 1) * 0.42, q = 0.15 - (i + 1) * 0.0022; k.bone(B, [Math.sin(a) * r, y, Math.cos(a) * r], [Math.sin(n) * q, y + 0.0026, Math.cos(n) * q], 0.036, 0.036, Math.floor(i / 3) % 2 ? m : d); }
    k.put(B, box(0.08, 0.02, 0.2), m, [0.14, 0.015, -0.17], [0, 0.3, 0]);
    k.hard(() => { for (let i = 0; i < 7; i++) k.bone(B, [0.08 + i * 0.013, 0.012, -0.265 + i * 0.004], [0.07 + i * 0.014, 0.005, -0.31 + 0.006 * Math.sin(i * 4)], 0.005, 0.003, d); });
    return;
  }
  folded(k, c, false);
  for (let i = 0; i < 9; i++) k.bone(B, [-0.17 + i * 0.042, 0.19 + 0.008 * Math.sin(i * 2), 0.12], [-0.15 + i * 0.037, 0.19 + 0.01 * Math.cos(i * 3), -0.14], 0.024, 0.02, i % 3 ? m : d);
  k.hard(() => { k.put(B, lathe("pendant", PENDANT, 40), k.metal(GOLD), [0, 0.203, -0.09], [-0.2, 0, 0], [0.04, 0.018, 0.04]); k.put(B, gem(), jewel(k, 0x2060e0), [0, 0.218, -0.093], [-0.2, 0, 0], [0.022, 0.015, 0.022]); });
}
function helmet(k: Kit, glow: object): void {
  const steel = k.mat(STEEL, { metalness: 0.82, roughness: 0.3, ...glow }), brass = k.mat(BRASS, { metalness: 0.82, roughness: 0.36, ...glow }), B = k.body, hollow = k.mat(0x080606, { roughness: 1, envMapIntensity: 0 }, "cloth");
  k.hard(() => {
    k.put(B, lathe("helm", [[0.9, 0], [1.0, 0.0], [1.03, 0.1], [1.0, 0.4], [0.97, 0.62], [0.85, 0.86], [0.6, 1.05], [0.3, 1.15], [0, 1.18]], 48), steel, [0, 0.005, 0], [0, 0, 0], [0.135, 0.22, 0.155]);
    k.put(B, lathe("helmin", [[0, 0.9], [0.6, 0.8], [0.88, 0.4], [0.9, 0.02]], 36), k.mat(0x080606, { roughness: 1, envMapIntensity: 0, side: THREE.BackSide }, "cloth"), [0, 0.005, 0], [0, 0, 0], [0.135, 0.22, 0.155]);
    k.put(B, torus(1, 0.07), brass, [0, 0.02, 0], [PI / 2, 0, 0], [0.14, 0.16, 0.16]);
    k.put(B, torus(1, 0.055), brass, [0, 0.145, 0], [PI / 2, 0, 0], [0.135, 0.154, 0.17]);
    // Eye slits under a brow, a bar over the nose, holes to breathe through.
    k.pair((s) => { k.put(B, box(0.072, 0.02, 0.03), hollow, [s * 0.052, 0.115, -0.138], [0, -s * 0.38, 0]); for (let i = 0; i < 6; i++) k.lump(B, hollow, [s * (0.035 + (i % 3) * 0.022), 0.07 - Math.floor(i / 3) * 0.02, -0.153 + (i % 3) * 0.008], 0.0055); });
    k.bone(B, [0, 0.15, -0.155], [0, 0.03, -0.168], 0.014, 0.019, brass);
    for (let i = 0; i < 16; i++) k.lump(B, steel, [Math.sin(i * 0.3927) * 0.14, 0.145, Math.cos(i * 0.3927) * 0.16], 0.0075);
    k.put(B, tube("ridge", [[0, 0.17, -0.143], [0, 0.235, -0.08], [0, 0.268, 0.0], [0, 0.235, 0.09], [0, 0.14, 0.158]], 0.009), brass, [0, 0, 0]);
  });
}
function hat(k: Kit, c: number): void {
  const m = k.mat(c, {}, "cloth"), B = k.body, P: V3[] = [[0, 0.02, 0], [0, 0.11, 0.005], [0.01, 0.2, 0.02], [0.03, 0.28, 0.05], [0.07, 0.33, 0.1], [0.11, 0.325, 0.16]], r = [0.13, 0.108, 0.08, 0.056, 0.033, 0.012];
  k.put(B, patch("brim", 60, 8, (u, v) => { const a = u * 2 * PI, q = 0.115 + v * 0.13; return [Math.sin(a) * q, 0.014 + v * v * (0.018 + 0.02 * Math.sin(a * 3 + 1)), Math.cos(a) * q]; }), k.mat(c, { side: THREE.DoubleSide }, "cloth"), [0, 0, 0]);
  for (let i = 0; i < 5; i++) k.bone(B, P[i], P[i + 1], r[i], r[i + 1], m);
  for (let i = 0; i < 4; i++) k.bone(B, [P[i + 1][0] - r[i + 1] * 0.8, P[i + 1][1], P[i + 1][2] - 0.03], [P[i + 1][0] + r[i + 1] * 0.7, P[i + 1][1] + 0.015, P[i + 1][2] - 0.03], 0.02, 0.016, m);
  k.hard(() => { k.put(B, lathe("hatband", [[1, 0], [1.05, 0.02], [0.95, 0.98], [0.9, 1]], 40), k.mat(0x3a2418, {}, "leather"), [0, 0.03, 0], [0, 0, 0], [0.135, 0.038, 0.135]); k.put(B, box(0.05, 0.046, 0.01), k.metal(GOLD), [0, 0.05, -0.138]); k.put(B, box(0.028, 0.024, 0.013), k.mat(0x3a2418, {}, "leather"), [0, 0.05, -0.139]); });
}
function boots(k: Kit): void {
  const m = k.mat(0x6a4428, { roughness: 0.5 }, "leather"), d = k.mat(0x2c1c14, {}, "leather");
  k.pair((s) => {
    const j = k.joint(k.body, [s * 0.085, 0, s * 0.02], [0, -s * 0.12, 0]);
    k.bone(j, [0, 0.06, 0.055], [0, 0.23, 0.06], 0.055, 0.064, m);
    k.bone(j, [0, 0.055, 0.06], [0, 0.045, -0.09], 0.052, 0.046, m);
    k.lump(j, m, [0, 0.045, -0.1], [0.05, 0.036, 0.055]);
    for (let i = 0; i < 3; i++) k.bone(j, [-0.045, 0.09 + i * 0.03, 0.02 + i * 0.006], [0.045, 0.095 + i * 0.028, 0.02 + i * 0.006], 0.014, 0.014, m);
    k.dig(j, [0, 0.28, 0.06], [0.047, 0.07, 0.047]);
    k.put(j, box(0.1, 0.016, 0.25), d, [0, 0.008, -0.03]);
    k.put(j, box(0.095, 0.022, 0.075), d, [0, 0.012, 0.07]);
    k.hard(() => { k.put(j, torus(0.06, 0.011), k.mat(0x8a6038, {}, "leather"), [0, 0.243, 0.06], [PI / 2, 0, 0]); k.put(j, torus(0.057, 0.008), d, [0, 0.115, 0.05], [PI / 2 - 0.3, 0, 0]); k.put(j, box(0.028, 0.026, 0.01), k.metal(BRASS), [s * 0.02, 0.1, -0.005], [-0.2, 0, 0]); k.lump(j, k.mat(0x080504, { roughness: 1 }, "cloth"), [0, 0.19, 0.06], [0.048, 0.02, 0.048]); });
  });
}
function gloves(k: Kit): void {
  const m = k.mat(0x6a4020, { roughness: 0.55 }, "leather"), trim = k.metal(BRASS);
  k.pair((s) => {
    const j = k.joint(k.body, [s * 0.09, 0.032, 0], [0, -s * 0.25, 0]);
    j.userData.fine = 1.2;
    k.lump(j, m, [0, 0, 0], [0.048, 0.028, 0.055]);
    k.bone(j, [0, 0, 0.04], [0, 0.006, 0.15], 0.034, 0.056, m);
    for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.025, l = [0.05, 0.062, 0.058, 0.045][i]; k.bone(j, [x, 0.004, -0.04], [x * 1.12, 0.006, -0.04 - l], 0.0135, 0.0125, m); k.bone(j, [x * 1.12, 0.006, -0.04 - l], [x * 1.15, -0.012, -0.065 - l], 0.0125, 0.0105, m); }
    k.bone(j, [-s * 0.035, 0, 0.0], [-s * 0.072, -0.006, -0.035], 0.0165, 0.0125, m);
    k.dig(j, [0, 0.008, 0.19], [0.044, 0.032, 0.055]);
    k.hard(() => { k.put(j, torus(1, 0.14), trim, [0, 0.006, 0.155], [0, 0, 0], [0.054, 0.047, 0.05]); for (let i = 0; i < 3; i++) k.lump(j, trim, [(i - 1) * 0.024, 0.03 - Math.abs(i - 1) * 0.002, -0.02], [0.009, 0.005, 0.009]); });
  });
}
function barding(k: Kit, glow: object): void {
  const steel = k.mat(STEEL, { metalness: 0.82, roughness: 0.32, ...glow });
  k.hard(() => {
    for (let i = 0; i < 7; i++) { const q = 1 - Math.abs(i - 2.5) * 0.05; k.put(k.body, patch("barding", 22, 6, (u, v) => { const a = (u - 0.5) * PI * 0.95, r = 1 + v * 0.07; return [Math.sin(a) * r, Math.cos(a) * r, (v - 0.5) * 0.55 * 0.45]; }), k.mat(STEEL, { metalness: 0.82, roughness: 0.32, side: THREE.DoubleSide, ...glow }), [0, 0.005, -0.27 + i * 0.09], [0, 0, 0], [0.18 * q, 0.2 * q, 0.5]); k.pair((s) => k.lump(k.body, k.metal(BRASS), [s * 0.16 * q, 0.1, -0.27 + i * 0.09], 0.011)); }
    k.bone(k.body, [0, 0.2, -0.32], [0, 0.185, 0.3], 0.012, 0.01, steel);
    k.pair((s) => k.put(k.body, box(0.02, 0.004, 0.5), k.mat(0x4a3020, {}, "leather"), [s * 0.21, 0.004, 0]));
  });
}
/** The colour it is painted in, or dyed. */
export const shieldColour = (i: Item): number => hsl(hash(`${i.sub}${i.art ? i.uid : ""}${i.brand ?? ""}`), 0.45, 0.3);
function armour(k: Kit, item: Item): void {
  const sub = item.sub, c = item.art ? 0xc09030 : 0x5078d0, e = item.art ? 0.2 : item.plus > 0 ? Math.min(0.3, 0.06 + item.plus * 0.03) : 0, glow = e ? { emissive: c, emissiveIntensity: e } : {};
  const dye = shieldColour(item);
  if (/BUCKLER|SHIELD/.test(sub)) shield(k, k.joint(k.body, [0, sub === "ARM_BUCKLER" ? 0.045 : 0.1, 0], [PI / 2 - 0.06, 0, 0]), sub, sub === "ARM_BUCKLER" ? 0.2 : sub === "ARM_TOWER_SHIELD" ? 0.32 : 0.27, { colour: dye, glow: e ? [c, e] : undefined });
  else if (sub === "ARM_ORB") k.hard(() => { orb(k, k.joint(k.body, [0, 0.15, 0]), 0.1, 0x8060ff); for (let i = 0; i < 3; i++) k.put(k.joint(k.body, [0, 0, 0], [0, i * 2.094, 0]), tube("foot", [[0.07, 0.11, 0], [0.085, 0.06, 0], [0.05, 0.035, 0], [0.09, 0.008, 0]], 0.008), k.metal(GOLD), [0, 0, 0]); k.put(k.body, torus(0.075, 0.007), k.metal(GOLD), [0, 0.08, 0], [PI / 2, 0, 0]); });
  else switch (sub) {
    case "ARM_HELMET": helmet(k, glow); break;
    case "ARM_HAT": hat(k, dye); break;
    case "ARM_BOOTS": boots(k); break;
    case "ARM_GLOVES": gloves(k); break;
    case "ARM_BARDING": barding(k, glow); break;
    case "ARM_CLOAK": cloak(k, false, dye); break;
    case "ARM_SCARF": cloak(k, true, dye); break;
    default: cuirass(k, sub, glow);
  }
}

// ------------------------------------------------------------------ wonders

/** A ball with a storm inside it, and a shine on the glass. */
export function orb(k: Kit, p: THREE.Object3D, r: number, c: number): void {
  ball(k, p, [0, 0, 0], r, "storm", [mix(c, 0xffffff, 0.75), mix(c, 0xffffff, 0.15), shade(c, 0.3)]);
  k.hard(() => k.lump(p, glass(k, mix(c, 0xffffff, 0.4), 0.22), [0, 0, 0], r * 1.07));
}

const SIGNS: [RegExp, string, number][] = [
  [/QUILL|SPORE|HIVE/, "spikes", 0x8ab060], [/MAW|WEREWOLF|DRAGON|VAMPIRE/, "fangs", 0xb03028], [/SERPENT|EEL|MEDUSA|AQUA/, "wave", 0x30a0a0], [/BLADE|RIMEHORN/, "blade", 0x90b8e0], [/DEATH|SPHINX/, "skull", 0x8050c0], [/STORM/, "bolt", 0x60a0ff], [/SPIDER|SCARAB/, "bug", 0xc09030],
];
/** A carved token on a cord. */
function talisman(k: Kit, sub: string): void {
  const [, sign, c] = SIGNS.find(([r]) => r.test(sub)) ?? [0, "knot", 0x60b070] as const, bone = k.mat(0xd0c29c, { roughness: 0.45 }, "bone"), stone = k.mat(pick([0x4a5058, 0x5a4434, 0x3a4a3c], sub), { roughness: 0.6 }, sign === "fangs" ? "wood" : "stone"), light = k.mat(c, { emissive: c, emissiveIntensity: 0.9 }, "glass"), cord = k.mat(0x3a2818, {}, "leather"), j = k.joint(k.body, [0, 0.026, 0], [0.04, 0, 0]);
  k.hard(() => {
    k.put(j, lathe("token", [[0, -0.8], [0.85, -0.8], [0.98, -0.5], [1, 0.3], [0.94, 0.75], [0.86, 0.8], [0.8, 0.55], [0, 0.5]], 40), stone, [0, 0, 0], [0, 0, 0], [0.12, 0.024, 0.12]);
    k.put(j, torus(0.102, 0.003), light, [0, 0.0165, 0], [PI / 2, 0, 0]);
    k.put(k.body, tube("thong", [[0.012, 0.03, 0.12], [0.07, 0.008, 0.2], [0.2, 0.007, 0.2], [0.24, 0.007, 0.06], [0.2, 0.007, -0.1], [0.26, 0.007, -0.16]], 0.0055), cord, [0, 0, 0]);
    k.put(k.body, tube("thong2", [[-0.012, 0.03, 0.12], [-0.05, 0.008, 0.21], [-0.16, 0.007, 0.23], [-0.22, 0.007, 0.12], [-0.19, 0.007, 0.02]], 0.0055), cord, [0, 0, 0]);
    for (const [x, z] of [[0.07, 0.2], [-0.05, 0.21], [0.2, -0.1], [-0.22, 0.12]]) k.lump(k.body, x > 0 ? bone : light, [x, 0.013, z], 0.013);
    const y = 0.017;
    if (sign === "fangs") for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.03; k.pair((s) => k.put(j, cone(0.012, 0.055 - Math.abs(i - 2) * 0.009, 10), bone, [x, y, s * 0.032], [s > 0 ? -PI / 2 : PI / 2, 0, 0])); }
    else if (sign === "wave") { k.put(j, tube("serpent", Array.from({ length: 14 }, (_, i) => [Math.sin(i * 0.95) * 0.042, 0, -0.07 + i * 0.0105] as V3), 0.0085), light, [0, y, 0]); k.lump(j, light, [0.0, y, -0.076], [0.013, 0.01, 0.018]); }
    else if (sign === "blade") { k.put(j, octa(1), k.metal(0xc0d0e8), [0, y, -0.015], [0, 0, 0], [0.016, 0.008, 0.075]); k.put(j, box(0.06, 0.01, 0.012), k.metal(GOLD), [0, y, 0.042]); k.bone(j, [0, y, 0.045], [0, y, 0.075], 0.006, 0.007, cord); }
    else if (sign === "skull") { k.lump(j, bone, [0, y, -0.012], [0.042, 0.022, 0.042]); k.put(j, box(0.04, 0.026, 0.035), bone, [0, y - 0.002, 0.034]); k.pair((s) => k.lump(j, light, [s * 0.017, y + 0.014, -0.002], [0.011, 0.01, 0.011])); for (let i = -1; i <= 1; i++) k.put(j, box(0.003, 0.03, 0.02), stone, [i * 0.011, y, 0.044]); }
    else if (sign === "bolt") { const p: V3[] = [[0.03, y, -0.075], [-0.022, y, -0.005], [0.022, y, 0.0], [-0.025, y, 0.078]]; for (let i = 0; i < 3; i++) k.bone(j, p[i], p[i + 1], 0.011 - i * 0.002, 0.009 - i * 0.003, light); }
    else if (sign === "bug") { k.lump(j, light, [0, y, 0.02], [0.03, 0.018, 0.04]); k.lump(j, light, [0, y, -0.03], [0.019, 0.013, 0.018]); for (let i = 0; i < 3; i++) k.pair((s) => k.bone(j, [s * 0.02, y, -0.01 + i * 0.016], [s * 0.065, y - 0.002, -0.045 + i * 0.045], 0.005, 0.002, bone)); }
    else if (sign === "spikes") for (let i = 0; i < 9; i++) k.put(j, cone(0.009, 0.06, 10), i % 2 ? bone : light, [Math.sin(i * 0.698) * 0.045, y + 0.004, Math.cos(i * 0.698) * 0.045], [PI / 2 * Math.cos(i * 0.698), 0, -PI / 2 * Math.sin(i * 0.698)]);
    else for (let i = 0; i < 3; i++) k.put(j, torus(0.034, 0.0055), light, [Math.sin(i * 2.094) * 0.028, y, Math.cos(i * 2.094) * 0.028], [PI / 2, 0, 0]);
  });
}

const STAND: [number, number][] = [[0, 0], [1, 0], [1, 0.15], [0.8, 0.25], [0.5, 0.5], [0.55, 0.75], [0.85, 1], [0.7, 1], [0, 0.6]];
function wonder(k: Kit, sub: string): void {
  const B = k.body, gold = k.metal(GOLD), brass = k.metal(BRASS), wood = k.mat(0x5a3820, { roughness: 0.5 }, "wood"), is = (r: RegExp) => r.test(sub);
  if (is(/PHIAL/)) { bottle(k, 0x2878e0, 0); k.hard(() => k.put(B, torus(0.146, 0.006), gold, [0, 0.12, 0], [PI / 2, 0, 0])); } else if (is(/EFREET/)) { bottle(k, 0xff6a18, 3); k.hard(() => k.put(B, torus(0.075, 0.007), gold, [0, 0.152, 0], [PI / 2, 0, 0])); } else if (is(/CRYSTAL_BALL|RUNE_OF/)) {
    orb(k, k.joint(B, [0, 0.21, 0]), 0.14, 0x50a0ff);
    k.hard(() => { k.put(B, lathe("stand", STAND, 36), gold, [0, 0, 0], [0, 0, 0], [0.12, 0.1, 0.12]); for (let i = 0; i < 6; i++) k.lump(B, jewel(k, STONES[i]), [Math.sin(i * 1.047) * 0.118, 0.014, Math.cos(i * 1.047) * 0.118], 0.012); });
  } else if (is(/LIGHTNING_ROD|VANE/)) {
    const c = is(/VANE/) ? 0x80d0ff : 0xffe060, light = k.mat(c, { emissive: c, emissiveIntensity: 1 }, "glass");
    k.hard(() => { k.bone(B, [0, 0.03, 0.3], [0, 0.03, -0.25], 0.013, 0.011, brass); for (let i = 0; i < 12; i++) k.put(B, torus(0.022, 0.004), i % 3 ? brass : light, [0, 0.03, 0.12 - i * 0.02]); k.lump(B, light, [0, 0.03, -0.28], 0.03); if (is(/VANE/)) k.put(B, box(0.16, 0.005, 0.09), gold, [0.05, 0.03, 0.23]); else k.pair((s) => k.put(B, tube("fork", [[0, 0, 0], [0.04, 0, -0.03], [0.045, 0, -0.09], [0.02, 0, -0.14]], 0.006), gold, [0, 0.03, -0.24], [0, 0, 0], [s, 1, 1])); });
  } else if (is(/BOX|CASKET|TIN/)) {
    const tin = is(/TIN/), m = tin ? k.metal(0x9a8c78) : is(/CASKET/) ? k.mat(0x1c1618, { roughness: 0.25 }, "wood") : wood;
    k.hard(() => {
      k.put(B, box(0.32, 0.15, 0.22), m, [0, 0.085, 0]); k.put(B, box(0.335, 0.05, 0.235), m, [0, 0.19, 0]); k.put(B, box(0.29, 0.02, 0.19), m, [0, 0.222, 0]);
      for (const x of [-1, 1]) for (const z of [-1, 1]) { k.put(B, box(0.035, 0.17, 0.035), gold, [x * 0.152, 0.085, z * 0.102]); k.lump(B, gold, [x * 0.14, 0.012, z * 0.09], 0.02); }
      k.put(B, box(0.06, 0.07, 0.014), gold, [0, 0.165, -0.12]); k.lump(B, k.mat(0x100c08), [0, 0.15, -0.127], [0.007, 0.011, 0.004]);
      if (tin) for (let i = 0; i < 5; i++) k.put(B, rock(i), k.mat(0xa07850, { emissive: 0xff6020, emissiveIntensity: 0.15 }, "stone"), [(i - 2) * 0.055, 0.245, Math.sin(i * 3) * 0.04], [i, i, 0], 0.035);
      else { for (let i = 0; i < 6; i++) k.put(B, cone(0.011, 0.05, 10), k.mat(0xe0d4b0, {}, "bone"), [(i - 2.5) * 0.042, 0.165, -0.121], [i % 2 ? 0 : PI, 0, 0]); k.pair((s) => k.lump(B, jewel(k, 0xff4020), [s * 0.07, 0.205, -0.121], 0.012)); }
    });
  } else if (is(/SACK/)) {
    const m = k.mat(0x8a7450, {}, "cloth");
    k.lump(B, m, [0, 0.1, 0], [0.16, 0.11, 0.15]); k.bone(B, [0, 0.12, 0], [0.01, 0.25, 0], 0.13, 0.04, m); for (let i = 0; i < 9; i++) { const a = i * 0.698; k.bone(B, [0.01, 0.25, 0], [0.01 + Math.sin(a) * 0.06, 0.31, Math.cos(a) * 0.06], 0.022, 0.018, m); k.bone(B, [Math.sin(a) * 0.12, 0.14, Math.cos(a) * 0.12], [0.01 + Math.sin(a) * 0.035, 0.24, Math.cos(a) * 0.035], 0.028, 0.016, m); }
    k.hard(() => { k.put(B, torus(0.048, 0.008), k.mat(0x4a3420, {}, "leather"), [0.01, 0.255, 0], [PI / 2, 0, 0]); for (let s = 0; s < 3; s++) { const x = [0.1, -0.06, 0.02][s], y = [0.17, 0.2, 0.012][s], z = [-0.09, -0.1, -0.22][s]; k.lump(B, k.mat(0x18100c, {}, "chitin"), [x, y, z], [0.016, 0.012, 0.02]); for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.4; k.bone(B, [x, y, z], [x + Math.sin(a) * 0.035, y - 0.006, z + Math.cos(a) * 0.035], 0.0028, 0.001, k.mat(0x18100c, {}, "chitin")); } } });
  } else if (is(/MIRROR/)) k.hard(() => {
    const j = k.joint(B, [0, 0.03, -0.05], [0.05, 0, 0]);
    k.put(j, lathe("pendant", PENDANT, 40), k.metal(SILVER), [0, -0.014, 0], [0, 0, 0], [0.13, 0.028, 0.16]); k.lump(j, k.mat(0xa8c8ff, { metalness: 0.95, roughness: 0.04, emissive: 0x5070d0, emissiveIntensity: 0.25, envMapIntensity: 2 }), [0, 0.004, 0], [0.108, 0.006, 0.134]);
    k.bone(j, [0, 0, 0.15], [0, 0, 0.32], 0.013, 0.018, k.metal(SILVER)); k.lump(j, jewel(k, 0x7040e0), [0, 0, 0.335], 0.022); for (let i = 0; i < 14; i++) k.lump(j, k.metal(SILVER), [Math.sin(i * 0.4488) * 0.128, 0.004, Math.cos(i * 0.4488) * 0.157], 0.014);
  }); else if (is(/HORN/)) {
    const P: V3[] = [[0.2, 0.08, -0.05], [0.1, 0.07, 0.04], [0, 0.055, 0.07], [-0.1, 0.045, 0.05], [-0.17, 0.035, -0.02], [-0.2, 0.03, -0.1]], r = [0.078, 0.06, 0.046, 0.034, 0.024, 0.015], h = k.mat(0xc8b48c, { roughness: 0.3 }, "bone");
    for (let i = 0; i < 5; i++) k.bone(B, P[i], P[i + 1], r[i], r[i + 1], h);
    k.hard(() => { const j = k.joint(B, [0.215, 0.083, -0.065], [0, 0.85 - PI / 2, 0]); j.lookAt(1, 0.083 + 0.1, -0.75); k.put(j, torus(0.08, 0.009), gold, [0, 0, 0]); k.put(j, sph(1), k.mat(0x140c08, { roughness: 1 }, "cloth"), [0, 0, 0], [0, 0, 0], [0.076, 0.076, 0.008]); k.lump(B, gold, P[5], 0.02); k.pair((s) => k.put(B, torus(s > 0 ? 0.052 : 0.037, 0.007), gold, s > 0 ? [0.03, 0.06, 0.064] : [-0.1, 0.045, 0.05], [0, s > 0 ? PI / 2 - 0.3 : PI / 2 + 0.45, 0])); });
  } else if (is(/LAMP|LANTERN/)) k.hard(() => {
    const c = is(/LAMP/) ? 0xff8020 : 0x8040c0;
    k.put(B, lathe("lamp", [[0, 0], [0.6, 0], [0.62, 0.08], [0.25, 0.18], [0.3, 0.25], [0.85, 0.42], [1, 0.6], [0.85, 0.78], [0.4, 0.88], [0.2, 0.96], [0.12, 1.05], [0, 1.1]], 40), gold, [0, 0, 0], [0, 0, 0], [0.12, 0.17, 0.12]);
    k.put(B, tube("spout", [[0.08, 0.09, 0], [0.15, 0.1, 0], [0.2, 0.14, 0], [0.235, 0.15, 0]], 0.018), gold, [0, 0, 0]); k.put(B, tube("handle", [[-0.09, 0.12, 0], [-0.17, 0.16, 0], [-0.19, 0.1, 0], [-0.14, 0.055, 0], [-0.08, 0.075, 0]], 0.009), gold, [0, 0, 0]);
    k.bone(B, [0.24, 0.15, 0], [0.25, 0.195, 0], 0.016, 0.018, k.mat(c, { emissive: c, emissiveIntensity: 1.6 }, "glass")); k.bone(B, [0.25, 0.195, 0], [0.24, 0.26, 0], 0.018, 0.001, k.mat(c, { emissive: c, emissiveIntensity: 1.6 }, "glass"));
  }); else if (is(/FAN/)) k.hard(() => { for (let i = 0; i < 13; i++) { const j = k.joint(B, [0, 0.014 + i * 0.0022, 0.16], [0, (i - 6) * 0.19 + PI, 0]); k.put(j, plume(), k.mat(i % 2 ? 0xb8e4f4 : 0x58a8d0, { side: THREE.DoubleSide }, "hair"), [0, 0, 0.1], [0, 0, 0], [0.09, 0.02, 0.25]); k.bone(j, [0, 0, 0], [0, 0.002, 0.2], 0.006, 0.003, gold); } k.lump(B, jewel(k, 0x40c0ff), [0, 0.035, 0.16], 0.02); });
  else if (is(/TAMBOURINE/)) k.hard(() => { k.put(B, lathe("drum", [[0.93, 0], [1, 0], [1, 1], [0.93, 1]], 48), wood, [0, 0, 0], [0, 0, 0], [0.17, 0.06, 0.17]); k.put(B, cyl(0.162, 0.162, 0.006, 48), k.mat(0xe0d0a8, {}, "leather"), [0, 0.056, 0]); for (let i = 0; i < 8; i++) for (const y of [0.022, 0.034]) k.put(B, cyl(0.024, 0.024, 0.004, 20), gold, [Math.sin(i * 0.785) * 0.17, y, Math.cos(i * 0.785) * 0.17]); k.put(B, torus(0.08, 0.004), k.mat(0x8040ff, { emissive: 0x8040ff, emissiveIntensity: 1 }, "glass"), [0, 0.06, 0], [PI / 2, 0, 0]); });
  else if (is(/VOUCHER/)) scroll(k, sub);
  else if (is(/CHESS/)) k.hard(() => { k.put(B, box(0.36, 0.025, 0.36), wood, [0, 0.013, 0]); for (let i = 0; i < 64; i++) k.put(B, box(0.04, 0.004, 0.04), k.mat((i + Math.floor(i / 8)) % 2 ? 0xe8d8b0 : 0x3a2018, { roughness: 0.3 }, "wood"), [((i % 8) - 3.5) * 0.041, 0.027, (Math.floor(i / 8) - 3.5) * 0.041]); for (let i = 0; i < 9; i++) k.put(B, lathe("pawn", [[0, 0], [1, 0], [1, 0.1], [0.5, 0.25], [0.35, 0.6], [0.6, 0.65], [0.35, 0.7], [0.5, 0.85], [0.3, 0.98], [0, 1]], 20), i % 2 ? k.mat(0xf0e4c8, {}, "bone") : k.mat(0x401818, {}, "bone"), [((i * 5) % 8 - 3.5) * 0.041, 0.029, ((i * 3) % 8 - 3.5) * 0.041], [0, 0, 0], [0.014, 0.05 + 0.02 * (i % 3), 0.014]); });
  else if (is(/STONE/)) { k.put(B, rock(3), k.mat(0x7a6a58, { emissive: 0xff7020, emissiveIntensity: 0.08 }, "stone"), [0, 0.12, 0], [0, 0, 0], [0.16, 0.13, 0.15]); k.hard(() => k.put(B, torus(0.15, 0.006), k.mat(0xff9030, { emissive: 0xff7020, emissiveIntensity: 1 }, "glass"), [0, 0.12, 0], [PI / 2 + 0.2, 0, 0])); } else k.hard(() => {
    // Whatever else there is: a puzzle of rings around a stone.
    k.put(B, gem(), jewel(k, hsl(hash(sub), 0.8, 0.5)), [0, 0.2, 0], [0, 0, 0], 0.09);
    for (let i = 0; i < 3; i++) k.put(B, torus(0.13 + i * 0.016, 0.008), i % 2 ? k.metal(SILVER) : gold, [0, 0.2, 0], [i * 1.1, i * 0.9, 0]);
    k.put(B, lathe("stand", STAND, 36), gold, [0, 0, 0], [0, 0, 0], [0.1, 0.06, 0.1]);
  });
}

function rune(k: Kit, c: number): void {
  const j = k.joint(k.body, [0, 0, 0]), stone = k.mat(mix(c, 0x181420, 0.75), { roughness: 0.3, metalness: 0.5 }), light = k.mat(mix(c, 0xffffff, 0.25), { emissive: c, emissiveIntensity: 1.5 }, "glass"), n = 3 + (c % 4);
  k.hard(() => {
    k.put(j, lathe("runestone", [[0, -0.5], [0.75, -0.5], [0.95, -0.3], [1, 0], [0.95, 0.3], [0.75, 0.5], [0.7, 0.38], [0, 0.38]], 8), stone, [0, 0, 0], [PI / 2, 0, 0], [0.17, 0.06, 0.2]);
    k.put(j, torus(0.2, 0.011), k.metal(GOLD), [0, 0, 0]);
    k.pair((s) => {
      k.put(j, torus(0.108, 0.005), light, [0, 0, s * 0.025]);
      for (let i = 0; i < n; i++) { const a = (i / n) * 2 * PI + 0.3, b = a + PI * 2 * (Math.floor(n / 2) / n); k.bone(j, [Math.sin(a) * 0.104, Math.cos(a) * 0.104, s * 0.025], [Math.sin(b) * 0.104, Math.cos(b) * 0.104, s * 0.025], 0.0065, 0.0065, light); k.put(j, octa(0.014), light, [Math.sin(a) * 0.2, Math.cos(a) * 0.2, 0]); }
      k.lump(j, light, [0, 0, s * 0.022], [0.024, 0.024, 0.012]);
    });
  });
}

/**
 * A big old key: a bow ringed with spikes and a quatrefoil inside it, a collar, a long shank and a heavy toothed bit. Drawn
 * upright along x, then laid on its side. Only the colour tells one from another; the black iron one shines a little more so
 * it still shows in the dark.
 */
function key(k: Kit, sub: string): void {
  const c = KEY_COLOURS[sub] ?? GOLD, iron = sub === "KEY_IRON";
  const m = k.mat(iron ? 0x4a4a58 : c, { metalness: iron ? 0.55 : 0.8, roughness: iron ? 0.32 : 0.3, emissive: c, emissiveIntensity: iron ? 0.18 : 0.1 });
  const deep = k.mat(shade(iron ? 0x4a4a58 : c, 0.6), { metalness: iron ? 0.5 : 0.75, roughness: 0.4, emissive: c, emissiveIntensity: 0.05 });
  const stone = jewel(k, 0xb01828);
  // Lying on its side, resting on the bow and the bit.
  const j = k.joint(k.body, [0, 0.03, 0], [-PI / 2, 0, 0.04]);
  const X = -0.04, bx = X - 0.2, R = 0.1;
  k.hard(() => {
    // The bow: a heavy ring, spikes round its back, and four loops inside it about a red stone.
    k.put(j, torus(R, 0.022), m, [bx, 0, 0]);
    k.put(j, torus(R - 0.026, 0.008), deep, [bx, 0, 0.012]);
    k.put(j, torus(R - 0.026, 0.008), deep, [bx, 0, -0.012]);
    for (let i = 0; i < 4; i++) { const a = i * (PI / 2) + PI / 4; k.put(j, torus(0.033, 0.009), m, [bx + Math.cos(a) * 0.036, Math.sin(a) * 0.036, 0]); }
    k.lump(j, m, [bx, 0, 0], [0.026, 0.026, 0.02]);
    k.lump(j, stone, [bx, 0, 0], [0.017, 0.017, 0.024]);
    for (let i = 0; i < 5; i++) {
      const a = PI * 0.5 + (i - 2) * 0.5 + PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      // pointing outwards from the ring
      k.put(j, cone(0.018, i === 2 ? 0.075 : 0.05, 6), m, [bx + ca * (R + 0.03), sa * (R + 0.03), 0], [0, 0, a - PI / 2]);
    }
    // Where the bow meets the shank: a block, a fat collar between two thin ones.
    k.put(j, box(0.04, 0.05, 0.034), m, [X - 0.09, 0, 0]);
    k.put(j, cyl(0.036, 0.036, 0.026, 8), m, [X - 0.05, 0, 0], [0, 0, PI / 2]);
    k.pair((s) => k.put(j, cyl(0.028, 0.028, 0.01, 8), deep, [X - 0.05 + s * 0.022, 0, 0], [0, 0, PI / 2]));
    // The shank, a ring on it, and a knob at the end.
    k.bone(j, [X - 0.03, 0, 0], [X + 0.3, 0, 0], 0.019, 0.016, m);
    k.put(j, cyl(0.024, 0.024, 0.012, 8), deep, [X + 0.07, 0, 0], [0, 0, PI / 2]);
    k.put(j, cyl(0.022, 0.018, 0.02, 8), m, [X + 0.31, 0, 0], [0, 0, PI / 2]);
    // The bit: a thick plate hanging from the shank, cut into wards and teeth of different lengths.
    const teeth = [0.1, 0.065, 0.11, 0.05, 0.085];
    teeth.forEach((d, i) => k.put(j, box(0.024, d, 0.026), m, [X + 0.19 + i * 0.024, -d / 2 - 0.008, 0]));
    k.put(j, box(0.12, 0.03, 0.03), m, [X + 0.238, -0.018, 0]);
    k.put(j, box(0.13, 0.012, 0.032), deep, [X + 0.238, -0.04, 0]);
  });
}

// ------------------------------------------------------------------ all of them

/** Adds what `make` builds to `g`, worked out finely as soon as there is time. `disposeTree` in renderer.ts gives it back. */
export function finely(g: THREE.Object3D, make: (k: Kit) => void, colour = 0x808080): THREE.Group {
  const k = new Kit(colour);
  make(k);
  const P = k.finish(0.4), release = sculpt(P);
  P.root.userData.release = () => { release(); for (const m of P.mats) m.dispose(); };
  g.add(P.root);
  return P.root;
}

export function itemMesh(item: Item): THREE.Object3D {
  const g = new THREE.Group(), sub = item.sub;
  if (item.cls === "weapon" || item.cls === "staff") { g.add(floorWeapon(item)); return g; }
  const root = finely(g, (k) => {
    switch (item.cls) {
      case "armour": armour(k, item); break;
      case "missile": missile(k, sub, item.quantity); break;
      case "potion": bottle(k, hsl(hash(`${sub}p`), 0.75, 0.45), Math.floor(hash(`${sub}b`) * BOTTLES.length)); break;
      case "scroll": scroll(k, sub); break;
      case "wand": wand(k, sub); break;
      case "jewellery": if (DATA.items.jewellery[sub]?.kind === "amulet") amulet(k, sub); else ring(k, sub); break;
      case "book": book(k, sub); break;
      case "misc": wonder(k, sub); break;
      case "talisman": talisman(k, sub); break;
      case "gold": gold(k, item.quantity); break;
      case "gem": { const c = item.colour ?? 0xffffff; k.hard(() => { k.put(k.body, gem(), k.mat(c, { roughness: 0.02, emissive: c, emissiveIntensity: 0.6, envMapIntensity: 2.4 }, "glass"), [0, 0, 0], [0, 0, 0], [0.16, 0.2, 0.16]); for (let i = 0; i < 6; i++) k.put(k.body, octa(0.016), k.mat(mix(c, 0xffffff, 0.5), { emissive: c, emissiveIntensity: 1.4 }, "glass"), [Math.sin(i * 1.047) * 0.24, 0.05 * Math.sin(i * 2), Math.cos(i * 1.047) * 0.24], [0, i, 0], [0.7, 1.5, 0.7]); }); break; }
      case "rune": rune(k, item.colour ?? 0xffffff); break;
      case "key": key(k, sub); break;
      case "orb": orb(k, k.joint(k.body, [0, 1.3, 0]), 0.3, 0xffb020); k.hard(() => { for (let i = 0; i < 3; i++) k.put(k.body, torus(0.4 + i * 0.045, 0.018), k.mat(0xffe090, { emissive: 0xffb020, emissiveIntensity: 1.4 }, "glass"), [0, 1.3, 0], [1.2 + i * 1.05, i, 0]); }); break;
    }
  });
  if (item.cls === "gem" || item.cls === "rune") { root.userData.spin = true; root.position.y = 0.5; }
  // Keys are drawn a little bigger than life, so that one is seen lying in a corner.
  if (item.cls === "key") root.scale.setScalar(1.02);
  if (item.cls === "orb") {
    // It floats a little over its pedestal, in a glow of its own that breathes (renderer.ts).
    const l = new THREE.PointLight(0xffc040, 3, 10, 1.5);
    l.position.y = 1.4;
    l.userData.orbLight = true;
    g.add(l);
    root.userData.hover = true;
    for (const [size, opacity] of [[2.4, 0.35], [1.1, 0.6]]) { const s = glow(0xffc850, size, opacity); s.position.y = 1.3; s.userData.orbGlow = opacity; root.add(s); }
  }
  return g;
}
