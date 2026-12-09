// Ordinary weapons: one model for every weapon type in Crawl, the hand that holds them, and the metal they are made of.
// weapons.ts puts them together with their pose. Artefacts have their own heads (legends.ts) on the same hilts and hafts.
import * as THREE from "three";
import { stuff } from "./surface";
import { type P2, axeOutline, bladeOutline, ground, mirror, plate, steps } from "./legends";

type V3 = [number, number, number];
export interface ArmsMats {
  metal: THREE.MeshStandardMaterial;
  /** Blackened iron, for fittings. */
  dark: THREE.Material;
  /** Brass or gold. */
  trim: THREE.Material;
  leather: THREE.Material;
  wood: THREE.Material;
  /** Grooves and engravings; they light up when the weapon is enchanted or branded. */
  inlay: THREE.Material;
  /** The same on dark iron, where a dark groove wouldn't show. */
  engraved?: THREE.Material;
  /** Holy weapons: what the striking end is made of where it would be iron, wood or leather. */
  light?: THREE.Material;
}

/** Weapons of demons and angels, which are never quite ordinary: metal, haft, trim and light. */
export const OTHERWORLDLY: Record<string, { metal: number; haft: number; trim: number; light: number }> = {
  WPN_DEMON_BLADE: { metal: 0x6a3038, haft: 0x1c0c0c, trim: 0x3a2024, light: 0xff4010 },
  WPN_DEMON_WHIP: { metal: 0x6a3038, haft: 0x1c0c0c, trim: 0x3a2024, light: 0xff4010 },
  WPN_DEMON_TRIDENT: { metal: 0x6a3038, haft: 0x1c0c0c, trim: 0x3a2024, light: 0xff4010 },
  WPN_EUDEMON_BLADE: { metal: 0xf0ecdc, haft: 0x3a4a78, trim: 0xe8c050, light: 0xffe890 },
  WPN_SACRED_SCOURGE: { metal: 0xf0ecdc, haft: 0x3a4a78, trim: 0xe8c050, light: 0xffe890 },
  WPN_TRISHULA: { metal: 0xf0ecdc, haft: 0x3a4a78, trim: 0xe8c050, light: 0xffe890 },
};

/** What the crystal of each magical staff looks like. */
export const STAFF_LIGHT: Record<string, number> = {
  STAFF_FIRE: 0xff6020, STAFF_COLD: 0x70c8ff, STAFF_ALCHEMY: 0x60e040, STAFF_NECROMANCY: 0x9040d0, STAFF_CONJURATION: 0xff60d0, STAFF_AIR: 0xa0e0ff, STAFF_EARTH: 0xc89040,
};

/** A body of revolution along -z, from [distance from the grip, radius] points. */
const turned = (pts: P2[], seg = 10) => new THREE.LatheGeometry(pts.map(([a, r]) => new THREE.Vector2(Math.max(0.0001, r), a)), seg).rotateX(-Math.PI / 2);
const tube = (pts: V3[], r: number, n = 14, seg = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, seg);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

function putter(o: THREE.Object3D) {
  return (g: THREE.BufferGeometry, m: THREE.Material, p: V3 = [0, 0, 0], r?: V3) => {
    const x = new THREE.Mesh(g, m);
    x.position.set(...p);
    if (r) x.rotation.set(...r);
    o.add(x);
    return x;
  };
}
type Put = ReturnType<typeof putter>;

/** A cone standing out from `from` in direction `dir`. */
function spike(put: Put, m: THREE.Material, from: THREE.Vector3, dir: THREE.Vector3, r: number, len: number, seg = 5): void {
  const d = dir.clone().normalize(), c = put(new THREE.ConeGeometry(r, len, seg), m, from.clone().addScaledVector(d, len / 2).toArray() as V3);
  c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
}

/** A leather-bound stretch of haft from `a` to `b` (distances from the hand, forwards). */
export function wrap(o: THREE.Object3D, m: ArmsMats, a: number, b: number, r: number): void {
  const n = Math.max(3, Math.round((b - a) / 0.014));
  putter(o)(turned([[a, r * 0.8], ...steps(n * 2, (k) => [a + (b - a) * k, r * (Math.round(k * n * 2) % 2 ? 1.06 : 0.93)]), [b, r * 0.8]], 8), m.leather);
}

/** Wooden haft along -z with a bound grip, a cap at its end and rings. */
export function haft(o: THREE.Object3D, m: ArmsMats, end: number, back: number, r: number): void {
  const put = putter(o);
  put(turned([[-back, r * 1.12], [-back * 0.5, r], [0, r * 1.05], [end * 0.4, r * 0.94], [end, r]], 8), m.wood);
  wrap(o, m, -0.055, 0.085, r * 1.2);
  put(turned([[-back - 0.028, 0], [-back - 0.022, r * 0.9], [-back - 0.004, r * 1.5], [-back + 0.018, r * 1.35], [-back + 0.02, r * 0.9]], 8), m.dark);
  put(turned([[0.083, r], [0.085, r * 1.4], [0.097, r * 1.4], [0.099, r]], 8), m.trim);
}

type Guard = "cross" | "short" | "disc" | "cup" | "bow" | "wings" | "horns" | "lugs";

/** Grip, pommel and guard of a sword whose blade starts at 0.07. */
export function hilt(o: THREE.Object3D, m: ArmsMats, guard: Guard, two = false): void {
  const put = putter(o), back = two ? 0.13 : 0.062;
  wrap(o, m, -back, 0.06, 0.0175);
  put(turned([[-back - 0.05, 0], [-back - 0.046, 0.014], [-back - 0.03, 0.027], [-back - 0.016, 0.024], [-back - 0.004, 0.013], [-back + 0.004, 0.018]], 8), m.trim);
  put(new THREE.OctahedronGeometry(0.011), m.inlay, [0, 0, back + 0.05]);
  // The collar the blade sits in.
  put(box(0.046, 0.026, 0.026), m.trim, [0, 0, -0.074]);
  const bar = (half: number, bend: number, r = 0.0105, mat = m.trim) => {
    put(tube([[-half, 0, -0.07 - bend], [-half * 0.55, 0, -0.068 - bend * 0.2], [0, 0, -0.066], [half * 0.55, 0, -0.068 - bend * 0.2], [half, 0, -0.07 - bend]], r, 16, 7), mat);
    for (const s of [-1, 1]) put(new THREE.IcosahedronGeometry(r * 1.6, 1), mat, [s * half, 0, -0.07 - bend]);
  };
  const knuckle = () => put(tube([[0.05, 0, -0.066], [0.072, 0, -0.03], [0.07, 0, 0.03], [0.02, 0, back + 0.022]], 0.006, 18, 5), m.trim);
  switch (guard) {
    case "short": bar(0.055, 0.008); break;
    case "cross": bar(0.09, 0.016); break;
    case "lugs":
      bar(0.125, 0.02, 0.012);
      put(new THREE.TorusGeometry(0.026, 0.005, 5, 12).rotateX(Math.PI / 2), m.trim, [0, 0.0, -0.07]);
      // Parrying hooks above the guard.
      for (const s of [-1, 1]) put(ground([[0.1, s * 0.018], [0.13, s * 0.062], [0.152, s * 0.05], [0.15, s * 0.015]], 0.006), m.metal);
      break;
    case "disc":
      put(turned([[0.06, 0.012], [0.061, 0.05], [0.07, 0.052], [0.075, 0.012]], 12), m.trim);
      break;
    case "cup":
      put(turned([[0.012, 0.06], [0.04, 0.056], [0.062, 0.036], [0.072, 0.012]], 14), m.trim).scale.y = 0.8;
      put(turned([[0.072, 0.008], [0.06, 0.032], [0.04, 0.05], [0.014, 0.056]], 14), m.dark).scale.y = 0.8;
      put(turned([[0.009, 0.058], [0.009, 0.064], [0.016, 0.064], [0.016, 0.058]], 14), m.trim).scale.y = 0.8;
      bar(0.095, 0, 0.006);
      knuckle();
      break;
    case "bow": bar(0.058, 0.004); knuckle(); break;
    case "wings":
      bar(0.05, 0.01);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
        const g = plate([[0, 0], [0.02, 0.05], [0.07 + i * 0.016, 0.125 - i * 0.026], [0.02, 0.085 - i * 0.01], [-0.014, 0.03]], 0.011);
        put(s < 0 ? g.rotateZ(Math.PI) : g, m.trim, [0, 0, -0.06 - i * 0.012]);
      }
      break;
    case "horns":
      put(new THREE.IcosahedronGeometry(0.03, 0), m.dark, [0, 0, -0.07]);
      for (const s of [-1, 1]) {
        put(tube([[s * 0.01, 0, -0.066], [s * 0.06, 0, -0.06], [s * 0.095, 0, -0.085], [s * 0.1, 0, -0.12]], 0.011, 12, 6), m.dark);
        put(new THREE.ConeGeometry(0.0115, 0.05, 6).rotateX(-Math.PI / 2), m.dark, [s * 0.1, 0, -0.142]);
      }
      put(new THREE.SphereGeometry(0.013, 8, 6), m.inlay, [0, 0.022, -0.07]);
      break;
  }
}

/** A curved, single-edged blade that gets wider towards the point. */
const sabre = (L: number, w: number, curve: number, belly: number): P2[] => [
  ...steps(14, (k) => [k * L * 0.95, w * (0.8 + belly * Math.sin(k * 2.6) ** 2) - curve * k * k] as P2), [L, -curve * 1.06 - w * 0.3],
  ...steps(14, (k) => [(1 - k) * L * 0.93, -w * 0.75 - curve * (1 - k) ** 2] as P2)];
const straight = (L: number, w: number, taper = 0.72, point = 0.16): P2[] => mirror([[0, w], [0.02, w * 1.04], [L * 0.1, w * 0.95], [L * (1 - point), w * taper], [L * (1 - point * 0.4), w * taper * 0.55], [L, 0.0005]]);

interface Sword { L: number; guard: Guard; two?: boolean; blade: (L: number) => P2[]; t?: number; fuller?: [number, number, number] }
/** The groove: how far it runs, how wide it is, and how far off the middle. */
const SWORDS: Record<string, Sword> = {
  WPN_DAGGER: { L: 0.27, guard: "short", blade: (L) => straight(L, 0.021, 0.7, 0.34), fuller: [0.5, 0.006, 0] },
  WPN_QUICK_BLADE: { L: 0.33, guard: "disc", blade: (L) => sabre(L, 0.015, 0.018, 0.3), fuller: [0.75, 0.004, 0] },
  WPN_SHORT_SWORD: { L: 0.36, guard: "short", blade: (L) => bladeOutline("leaf", L, 0.023), fuller: [0.7, 0.007, 0] },
  WPN_RAPIER: { L: 0.6, guard: "cup", blade: (L) => straight(L, 0.0125, 0.5, 0.1), fuller: [0.35, 0.004, 0] },
  WPN_FALCHION: { L: 0.47, guard: "bow", blade: (L) => [[0, 0.02], [L * 0.3, 0.021], [L * 0.6, 0.034], [L * 0.8, 0.046], [L * 0.92, 0.034], [L, -0.014], [L * 0.9, -0.019], [0, -0.019]], fuller: [0.6, 0.006, -0.007] },
  WPN_LONG_SWORD: { L: 0.55, guard: "cross", blade: (L) => straight(L, 0.026), fuller: [0.66, 0.009, 0] },
  WPN_SCIMITAR: { L: 0.55, guard: "bow", blade: (L) => sabre(L, 0.023, 0.085, 0.8) },
  WPN_DEMON_BLADE: { L: 0.57, guard: "horns", blade: (L) => bladeOutline("serrated", L, 0.029), fuller: [0.7, 0.008, 0] },
  WPN_EUDEMON_BLADE: { L: 0.58, guard: "wings", blade: (L) => bladeOutline("leaf", L, 0.026), fuller: [0.7, 0.008, 0] },
  WPN_GREAT_SWORD: { L: 0.74, guard: "lugs", two: true, blade: (L) => straight(L, 0.036, 0.75, 0.13), t: 0.011, fuller: [0.62, 0.013, 0] },
};

export function swordOf(name: string): { L: number } { return { L: SWORDS[name]?.L ?? (name === "WPN_TRIPLE_SWORD" ? 0.7 : name === "WPN_DOUBLE_SWORD" ? 0.6 : 0.5) }; }

/** A whole sword, along -z with its edges along x. */
export function sword(o: THREE.Object3D, m: ArmsMats, name: string): void {
  const put = putter(o);
  const groove = (z0: number, len: number, w: number, x: number, t: number) => { put(box(w, t * 1.72, len), m.inlay, [x, 0, -z0 - len / 2]); };
  if (name === "WPN_DOUBLE_SWORD" || name === "WPN_TRIPLE_SWORD") {
    const three = name === "WPN_TRIPLE_SWORD", { L } = swordOf(name);
    hilt(o, m, "cross", true);
    put(box(three ? 0.17 : 0.12, 0.026, 0.034), m.trim, [0, 0, -0.09]);
    for (const x of three ? [-0.058, 0, 0.058] : [-0.034, 0.034]) {
      const l = three && x ? L * 0.82 : L;
      put(ground(straight(l, 0.021, 0.8, 0.16), 0.008), m.metal, [x, 0, -0.09]);
      groove(0.12, l * 0.55, 0.006, x, 0.008);
    }
    // Bridges that hold the blades together.
    put(box(three ? 0.135 : 0.085, 0.018, 0.016), m.trim, [0, 0, -0.09 - L * 0.3]);
    return;
  }
  const s = SWORDS[name] ?? SWORDS.WPN_LONG_SWORD, t = s.t ?? 0.0085;
  hilt(o, m, s.guard, s.two);
  put(ground(s.blade(s.L), t), m.metal, [0, 0, -0.075]);
  if (s.fuller) groove(0.1, s.L * s.fuller[0], s.fuller[1], s.fuller[2], t);
  if (name === "WPN_SCIMITAR") {
    // The groove follows the curve.
    const pts = steps(8, (k) => [0.05 + k * 0.6, 0]).map(([k]): V3 => [-0.004 - 0.085 * k * k, 0, -0.075 - k * s.L * 0.95]);
    put(tube(pts, 0.0045, 14, 5), m.inlay).scale.y = 1.9;
  }
}

/** An axe's head at the end of a haft that runs along -z to `end`; the edge is towards -y. */
export function axe(o: THREE.Object3D, m: ArmsMats, name: string, end: number): void {
  const put = putter(o), z = -end + 0.07;
  const r = { WPN_HAND_AXE: 0.14, WPN_WAR_AXE: 0.17, WPN_BROAD_AXE: 0.21, WPN_BATTLEAXE: 0.19, WPN_EXECUTIONERS_AXE: 0.25 }[name] ?? 0.17;
  const crescent = name === "WPN_WAR_AXE" || name === "WPN_BROAD_AXE" || name === "WPN_BATTLEAXE";
  const head = () => plate(axeOutline(crescent ? "crescent" : "bearded", r), 0.03, true, 0.017);
  put(head(), m.metal, [0, 0, z]);
  // Blackened cheeks behind the bright, ground edge.
  const cheek = () => plate(axeOutline(crescent ? "crescent" : "bearded", r * 0.76), 0.037, true, 0.012);
  put(cheek(), m.light ?? m.dark, [0, 0, z]);
  // The eye it is hafted through, with strips of iron running down the wood.
  put(turned([[-0.055, 0.025], [-0.05, 0.032], [0.05, 0.032], [0.055, 0.025]], 8), m.dark, [0, 0, z]);
  for (const s of [-1, 1]) {
    put(box(0.006, 0.018, 0.16), m.dark, [s * 0.021, 0, z + 0.12]);
    for (const dz of [0.1, 0.17]) put(new THREE.SphereGeometry(0.006, 6, 4), m.trim, [s * 0.025, 0, z + dz]);
    // Engraving on the cheeks.
    put(box(0.004, r * 0.34, 0.006), (m.engraved ?? m.inlay), [s * 0.0185, -r * 0.42, z - 0.012], [0.25, 0, 0]);
    put(box(0.004, r * 0.34, 0.006), (m.engraved ?? m.inlay), [s * 0.0185, -r * 0.42, z + 0.012], [-0.25, 0, 0]);
  }
  put(turned([[0, 0.024], [0.012, 0.026], [0.05, 0.004], [0.054, 0]], 6), m.dark, [0, 0, -end + 0.004]);
  if (name === "WPN_BATTLEAXE") {
    put(head().rotateZ(Math.PI), m.metal, [0, 0, z]);
    put(cheek().rotateZ(Math.PI), m.light ?? m.dark, [0, 0, z]);
    put(new THREE.ConeGeometry(0.02, 0.12, 4).rotateX(-Math.PI / 2), m.metal, [0, 0, -end - 0.07]);
  } else if (name === "WPN_HAND_AXE") put(box(0.034, 0.04, 0.06), m.dark, [0, 0.036, z]);
  else if (name === "WPN_EXECUTIONERS_AXE") {
    put(box(0.04, 0.05, 0.085), m.dark, [0, 0.045, z]);
    for (const dz of [-0.026, 0, 0.026]) spike(put, m.metal, new THREE.Vector3(0, 0.065, z + dz), new THREE.Vector3(0, 1, 0), 0.013, 0.05, 4);
  } else spike(put, m.metal, new THREE.Vector3(0, 0.02, z), new THREE.Vector3(0, 1, 0.15), 0.02, name === "WPN_BROAD_AXE" ? 0.12 : 0.1, 4);
}

/** Evenly spread directions over a sphere. */
const around = (n: number) => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996; return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), y); });

function spikedBall(put: Put, m: ArmsMats, at: THREE.Vector3, r: number, n: number, len: number): void {
  put(new THREE.IcosahedronGeometry(r, 1), m.metal, at.toArray() as V3);
  for (const d of around(n)) spike(put, m.metal, at.clone().addScaledVector(d, r * 0.85), d, r * 0.24, len);
  put(new THREE.TorusGeometry(r * 1.0, r * 0.09, 5, 18), m.inlay, at.toArray() as V3);
}

function flanged(put: Put, m: ArmsMats, z: number, n: number, r: number, len: number): void {
  put(turned([[-len * 0.62, r * 0.3], [-len * 0.55, r * 0.5], [-len * 0.45, r * 0.36], [len * 0.45, r * 0.36], [len * 0.55, r * 0.46], [len * 0.62, r * 0.2]], 10), m.dark, [0, 0, z]);
  for (let i = 0; i < n; i++) put(plate([[-len * 0.5, r * 0.28], [-len * 0.3, r * 0.82], [len * 0.1, r], [len * 0.36, r * 0.78], [len * 0.52, r * 0.28]], r * 0.17, true, r * 0.1).rotateZ((i * Math.PI * 2) / n), m.metal, [0, 0, z]);
  put(new THREE.TorusGeometry(r * 0.46, r * 0.075, 5, 16), m.inlay, [0, 0, z + len * 0.16]);
  put(turned([[0, r * 0.24], [len * 0.1, r * 0.3], [len * 0.36, 0]], 6), m.metal, [0, 0, z - len * 0.56]);
}

/** A mace, flail, club or whip at the end of a haft to `end`. */
export function mace(o: THREE.Object3D, m: ArmsMats, name: string, end: number): void {
  const put = putter(o);
  // Which way is down when it is held up.
  const down = new THREE.Vector3(0, -0.76, 0.64);
  const cap = () => put(turned([[-0.05, 0.02], [-0.045, 0.028], [-0.01, 0.028], [0.012, 0.018], [0.014, 0]], 8), m.dark, [0, 0, -end]);
  const chain = (from: THREE.Vector3, dir: THREE.Vector3, n: number) => {
    for (let i = 0; i < n; i++) {
      const l = put(new THREE.TorusGeometry(0.0125, 0.0042, 5, 9), m.dark, from.clone().addScaledVector(dir, 0.008 + i * 0.0185).toArray() as V3);
      l.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      l.rotateY(i % 2 ? Math.PI / 2 : 0);
      l.scale.set(0.8, 1.15, 1);
    }
    return from.clone().addScaledVector(dir, n * 0.0185);
  };
  const tip = new THREE.Vector3(0, 0, -end - 0.01);
  switch (name) {
    case "WPN_CLUB": case "WPN_GIANT_CLUB": case "WPN_GIANT_SPIKED_CLUB": {
      const big = name !== "WPN_CLUB", r = big ? 0.085 : 0.052, L = big ? 0.4 : 0.3, z = end - L + 0.07;
      put(turned([[0, 0.02], [L * 0.2, r * 0.6], [L * 0.45, r * 0.82], [L * 0.6, r * 1.02], [L * 0.8, r], [L * 0.94, r * 0.8], [L, 0]], 9), m.light ?? m.wood, [0, 0, -z]);
      // Knots, and bands of iron to keep it from splitting.
      for (const [k, a] of [[0.4, 0.5], [0.62, 2.6], [0.78, 4.4], [0.55, 5.4]]) put(new THREE.DodecahedronGeometry(r * 0.3, 0), m.light ?? m.wood, [Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8, -z - L * k], [a, k, 0]);
      for (const k of big ? [0.42, 0.88] : [0.86]) put(turned([[-0.012, r * 0.8], [-0.011, r * 0.99], [0.011, r * 0.99], [0.012, r * 0.8]], 9), m.dark, [0, 0, -z - L * k]);
      if (name === "WPN_GIANT_SPIKED_CLUB") for (let i = 0; i < 15; i++) {
        const a = i * 2.4, d = new THREE.Vector3(Math.cos(a), Math.sin(a), -0.15);
        spike(put, m.metal, new THREE.Vector3(d.x * r * 0.85, d.y * r * 0.85, -z - L * (0.5 + (i / 15) * 0.42)), d, 0.011, 0.065);
      }
      break;
    }
    case "WPN_WHIP": case "WPN_DEMON_WHIP": case "WPN_SACRED_SCOURGE": {
      const demon = name === "WPN_DEMON_WHIP", holy = name === "WPN_SACRED_SCOURGE";
      cap();
      // The lash curls out of the end of the handle, and gets thinner.
      const lash = (sx: number, k: number) => {
        const pts = ([[0, 0, 0.03], [0, -0.05, -0.12], [0.08, -0.16, -0.2], [0.14, -0.3, -0.12], [0.1, -0.42, 0.02], [0, -0.47, 0.05]] as V3[]).map(([x, y, z]): V3 => [x * sx, y * k, z * (0.6 + 0.4 * k) - end]);
        const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n = 5;
        for (let i = 0; i < n; i++) put(tube(Array.from({ length: 4 }, (_, j) => c.getPoint((i + j / 3) / n).toArray() as V3), 0.0135 - i * 0.002, 6, 6), m.light ?? (demon ? (i % 2 ? m.metal : m.dark) : m.leather));
        for (let i = 1; i < n; i++) put(new THREE.IcosahedronGeometry(0.0155 - i * 0.0016, 0), demon || holy ? m.inlay : m.dark, c.getPoint(i / n).toArray() as V3);
        if (demon) for (let i = 2; i < 13; i++) { const a = i * 2.1; spike(put, m.metal, c.getPoint(i / 13), new THREE.Vector3(Math.cos(a), Math.sin(a), 0.4), 0.007, 0.036, 4); }
        const e = c.getPoint(1), d = c.getTangent(1);
        if (demon || holy) spike(put, m.metal, e.clone().addScaledVector(d, -0.01), d, 0.016, 0.07, 4);
        else put(new THREE.IcosahedronGeometry(0.01, 0), m.dark, e.toArray() as V3);
      };
      if (holy) { lash(1, 0.85); lash(-0.8, 0.7); lash(0.15, 1); } else lash(1, 1);
      break;
    }
    case "WPN_FLAIL": {
      cap();
      const b = chain(tip, down, 7);
      spikedBall(put, m, b.addScaledVector(down, 0.052), 0.055, 14, 0.034);
      break;
    }
    case "WPN_DIRE_FLAIL":
      cap();
      for (const [x, n] of [[-0.42, 8], [0.42, 5]]) {
        const d = down.clone().add(new THREE.Vector3(x, 0, 0)).normalize(), b = chain(tip, d, n);
        spikedBall(put, m, b.addScaledVector(d, 0.05), 0.055, 16, 0.048);
      }
      break;
    case "WPN_MORNINGSTAR": case "WPN_EVENINGSTAR": {
      const eve = name === "WPN_EVENINGSTAR";
      cap();
      spikedBall(put, m, new THREE.Vector3(0, 0, -end - 0.055), eve ? 0.073 : 0.066, eve ? 26 : 18, eve ? 0.07 : 0.048);
      spike(put, m.metal, new THREE.Vector3(0, 0, -end - 0.11), new THREE.Vector3(0, 0, -1), 0.02, eve ? 0.12 : 0.07);
      if (eve) put(new THREE.TorusGeometry(0.074, 0.006, 5, 18).rotateX(Math.PI / 2), m.inlay, [0, 0, -end - 0.055]);
      break;
    }
    case "WPN_GREAT_MACE": flanged(put, m, -end - 0.04, 8, 0.125, 0.2); break;
    case "WPN_HAMMER": {
      // A smith's hammer: a squared iron head across the end of the haft, one face flat and one a little narrower.
      const z = -end + 0.025;
      put(new THREE.BoxGeometry(0.062, 0.15, 0.062), m.metal, [0, 0, z]);
      put(new THREE.BoxGeometry(0.072, 0.03, 0.072), m.metal, [0, -0.085, z]);
      put(new THREE.BoxGeometry(0.056, 0.03, 0.05), m.metal, [0, 0.085, z]);
      // Bands where it is wedged onto the haft.
      for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.068, 0.012, 0.068), m.dark, [0, s * 0.04, z]);
      put(new THREE.BoxGeometry(0.03, 0.03, 0.02), m.dark, [0, 0, z - 0.036]);
      break;
    }
    default: flanged(put, m, -end - 0.02, 6, 0.092, 0.15);
  }
}

/** The head of a pole arm or staff whose shaft runs along -z to `L` and `back` behind the hand; single edges are towards +y. */
export function pole(o: THREE.Object3D, m: ArmsMats, name: string, L: number, back: number): void {
  const put = putter(o), z = -L;
  const socket = (len = 0.12) => {
    put(turned([[-len, 0.021], [-len + 0.006, 0.027], [-0.02, 0.026], [0.01, 0.032], [0.02, 0.018]], 8), m.dark, [0, 0, z]);
    put(turned([[0, 0.022], [0.001, 0.031], [0.014, 0.031], [0.015, 0.022]], 8), m.trim, [0, 0, z + len]);
  };
  const line = (len: number, w = 0.006, t = 0.017, x = 0) => { put(box(w, t, len), m.inlay, [x, 0, z - 0.03 - len / 2]); };
  const tasselled = () => { for (let i = 0; i < 7; i++) { const a = i * 0.9; spike(put, m.leather, new THREE.Vector3(Math.cos(a) * 0.02, Math.sin(a) * 0.02, z + 0.12), new THREE.Vector3(Math.cos(a) * 0.45, Math.sin(a) * 0.45 - 0.3, 1), 0.01, 0.1, 4); } };
  switch (name) {
    case "WPN_TRIDENT": case "WPN_DEMON_TRIDENT": case "WPN_TRISHULA": {
      const demon = name === "WPN_DEMON_TRIDENT", holy = name === "WPN_TRISHULA", w = holy ? 0.13 : 0.115;
      socket();
      // The outer prongs sweep out and up from the socket.
      for (const s of [-1, 1]) put(tube([[0, 0, z + 0.01], [s * w * 0.7, 0, z], [s * w, 0, z - 0.06], [s * w * (holy ? 1.25 : 1), 0, z - 0.13], [s * w * (holy ? 1.05 : 1), 0, z - 0.2]], 0.0125, 16, 6), m.metal);
      for (const x of [-1, 0, 1]) {
        const len = x ? 0.15 : 0.24, at = x ? -0.18 : -0.12;
        if (!x) put(new THREE.CylinderGeometry(0.0125, 0.0155, 0.16, 6).rotateX(Math.PI / 2), m.metal, [0, 0, z - 0.06]);
        put(ground(demon ? [[0, 0.012], [0.02, 0.036], [0.05, 0.016], [0.07, 0.028], [len, 0.0005], [0.07, -0.028], [0.05, -0.016], [0.02, -0.036], [0, -0.012]]
          : mirror([[0, 0.01], [0.025, 0.026], [len * 0.4, 0.018], [len, 0.0005]]), 0.009), m.metal, [x * w * (holy ? 1.05 : 1), 0, z + at]);
      }
      put(new THREE.OctahedronGeometry(0.026), m.inlay, [0, 0.006, z - 0.005]);
      break;
    }
    case "WPN_HALBERD":
      socket(0.16);
      put(plate([[-0.1, -0.005], [-0.12, 0.1], [-0.1, 0.16], [0, 0.175], [0.12, 0.16], [0.15, 0.1], [0.07, 0.06], [0.05, -0.005]], 0.026, true, 0.014).rotateZ(Math.PI), m.metal, [0, 0, z + 0.04]);
      put(ground(mirror([[0, 0.016], [0.05, 0.022], [0.3, 0.0005]]), 0.011), m.metal, [0, 0, z - 0.005]);
      // The hook behind.
      put(plate([[-0.05, -0.005], [-0.03, 0.05], [-0.07, 0.12], [0.01, 0.06], [0.04, -0.005]], 0.018, true), m.metal, [0, 0, z + 0.03]);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) put(new THREE.SphereGeometry(0.0075, 6, 4), m.inlay, [s * 0.013, 0.07 + (i % 2) * 0.03, z + 0.075 - i * 0.035]);
      break;
    case "WPN_GLAIVE":
      socket(0.14);
      put(plate([[0, -0.012], [-0.02, 0.035], [0.08, 0.06], [0.22, 0.085], [0.33, 0.06], [0.42, -0.03], [0.3, -0.022], [0.12, -0.022]], 0.024, true, 0.014).rotateZ(Math.PI), m.metal, [0, 0, z]);
      put(box(0.0255, 0.008, 0.2), m.inlay, [0, 0.008, z - 0.15]);
      spike(put, m.metal, new THREE.Vector3(0, -0.01, z - 0.06), new THREE.Vector3(0, -1, -0.5), 0.013, 0.07, 4);
      tasselled();
      break;
    case "WPN_BARDICHE": {
      socket(0.1);
      // A cleaver of an axe, held on at two places.
      put(plate([[-0.2, 0.005], [-0.17, 0.075], ...steps(10, (k) => [-0.17 + k * 0.5, 0.085 + 0.055 * Math.sin(k * 2.7)] as P2), [0.4, 0.01], [0.22, 0.035], [0.03, 0.038], [0.02, -0.005], [-0.06, -0.005], [-0.07, 0.038], [-0.15, 0.04]], 0.026, true, 0.012).rotateZ(Math.PI), m.metal, [0, 0, z]);
      put(turned([[-0.02, 0.022], [-0.018, 0.031], [0.018, 0.031], [0.02, 0.022]], 8), m.trim, [0, 0, z + 0.18]);
      put(box(0.0275, 0.008, 0.2), m.inlay, [0, 0.065, z - 0.06]);
      break;
    }
    case "WPN_PARTISAN":
      socket(0.14);
      put(ground([[0, 0.02], [0.03, 0.095], [0.07, 0.085], [0.075, 0.046], [0.2, 0.036], [0.42, 0.0005], [0.2, -0.036], [0.075, -0.046], [0.07, -0.085], [0.03, -0.095], [0, -0.02]], 0.011), m.metal, [0, 0, z]);
      line(0.24, 0.009, 0.0195);
      tasselled();
      break;
    case "WPN_LAJATANG":
      for (const [at, s] of [[z, 1], [back, -1]] as const) {
        const g = plate([...steps(14, (k) => [-0.16 * Math.cos(1.9 * (2 * k - 1)) + 0.1, 0.16 * Math.sin(1.9 * (2 * k - 1))] as P2), ...steps(14, (k) => [-0.105 * Math.cos(1.7 * (1 - 2 * k)) + 0.115, 0.105 * Math.sin(1.7 * (1 - 2 * k))] as P2)], 0.02, false, 0.011);
        put(s < 0 ? g.rotateY(Math.PI) : g, m.metal, [0, 0, at]);
        put(turned([[-0.08, 0.02], [-0.075, 0.029], [0.01, 0.027], [0.03, 0.014]], 8).rotateY(s < 0 ? Math.PI : 0), m.dark, [0, 0, at]);
        put(new THREE.OctahedronGeometry(0.018), m.inlay, [0, 0.008, at - s * 0.01]);
      }
      break;
    case "WPN_STAFF":
      // A walking staff with a root for a head.
      put(new THREE.DodecahedronGeometry(0.042, 0), m.wood, [0, 0, z - 0.01], [0.4, 0.2, 0.6]);
      for (const [x, y, d, r] of [[0.02, 0.012, 0.05, 0.026], [-0.022, 0.01, 0.03, 0.028], [0.002, -0.026, 0.02, 0.024]]) put(new THREE.DodecahedronGeometry(r, 0), m.wood, [x, y, z - d], [x * 40, y * 40, 0]);
      wrap(o, m, L - 0.16, L - 0.07, 0.023);
      break;
    case "WPN_QUARTERSTAFF":
      for (const [at, s] of [[z, 1], [back, -1]] as const) {
        put(turned([[-0.13, 0.02], [-0.125, 0.027], [-0.11, 0.025], [-0.01, 0.027], [0.012, 0.032], [0.032, 0.026], [0.038, 0]], 8).rotateY(s < 0 ? Math.PI : 0), m.metal, [0, 0, at]);
        for (const d of [0.04, 0.09]) put(new THREE.TorusGeometry(0.0265, 0.0035, 4, 12), m.inlay, [0, 0, at + s * d]);
      }
      wrap(o, m, 0.36, 0.5, 0.0235);
      break;
    default:
      // A spear.
      socket();
      put(ground(mirror([[0, 0.016], [0.03, 0.024], [0.09, 0.044], [0.17, 0.034], [0.31, 0.0005]]), 0.011), m.metal, [0, 0, z]);
      line(0.19, 0.007, 0.0195);
      wrap(o, m, L - 0.22, L - 0.12, 0.0235);
  }
}

/** A wizard's staff: living wood grown around a crystal. */
export function wizardStaff(o: THREE.Object3D, m: ArmsMats, L: number, light: THREE.Material, live: THREE.Object3D[]): void {
  const outer = o;
  o = new THREE.Group();
  // Larger than life.
  o.scale.setScalar(1.45);
  o.position.z = L * 0.45;
  outer.add(o);
  const put = putter(o), z = -L;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    put(tube(([[0.012, 0.09], [0.036, 0.02], [0.075, -0.05], [0.07, -0.11], [0.034, -0.16]] as P2[]).map(([r, d], j): V3 => [c * r - s * j * 0.011, s * r + c * j * 0.011, z + d]), 0.0105, 12, 6), m.wood);
  }
  put(new THREE.OctahedronGeometry(0.043), light, [0, 0, z - 0.065]).scale.z = 1.5;
  put(turned([[-0.1, 0.013], [-0.095, 0.02], [-0.07, 0.02], [-0.065, 0.013]], 8), m.trim, [0, 0, z]);
  put(tube(Array.from({ length: 16 }, (_, i): V3 => [Math.cos(i * 1.1) * 0.0155, Math.sin(i * 1.1) * 0.0155, z + 0.11 + i * 0.018]), 0.003, 60, 4), m.trim);
  const ring = new THREE.Group();
  ring.position.z = z - 0.065;
  ring.userData.turn = 1.2;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2, s = new THREE.Mesh(new THREE.OctahedronGeometry(0.009), light);
    s.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, (i - 1) * 0.03);
    s.userData.detached = true;
    ring.add(s);
  }
  o.add(ring);
  live.push(ring);
}

/** Turns the forearm of a `gauntlet` towards the elbow, given in world space, so that it always comes from your own shoulder. */
export function reach(hand: THREE.Object3D, elbow: THREE.Vector3): void {
  const wrist = hand.userData.wrist as THREE.Object3D | undefined;
  if (!wrist) return;
  hand.updateWorldMatrix(true, false);
  const to = hand.worldToLocal(elbow.clone()).sub(wrist.position), len = to.length();
  wrist.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.divideScalar(len));
  (wrist.userData.sleeve as THREE.Object3D).scale.y = len;
}

/** Colours a shape from dark to light, as if the light between its neighbours had been painted on. */
function shaded(g: THREE.BufferGeometry, light: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const l = Math.max(0.12, Math.min(1.15, light(p.getX(i), p.getY(i), p.getZ(i)))); c.set([l, l * (0.94 + 0.06 * l), l * (1.06 - 0.06 * l)], i * 3); }
  return g.setAttribute("color", new THREE.BufferAttribute(c, 3));
}

/** A gloved right hand closed around something that runs along -z, with the wrist back towards you (+y, +z). Large, with heavy knuckles. */
export function gauntlet(): THREE.Group {
  const g = new THREE.Group(), all = new THREE.Group(), put = putter(all);
  all.scale.set(1.14, 1.14, 1.08);
  g.add(all);
  const glove = stuff("skin", 0x5e4430, { vertexColors: true }, 5), lining = stuff("skin", 0x33221a, { vertexColors: true }, 5);
  const cuff = stuff("cloth", 0x5c2a24, { vertexColors: true, side: THREE.DoubleSide }, 3), steel = stuff("metal", 0x7c808e, { vertexColors: true, flatShading: true }, 6);
  const brass = stuff("metal", 0xb08a48, { vertexColors: true, flatShading: true }, 6);
  const ball = (x: number, y: number, z: number) => shaded(new THREE.SphereGeometry(1, 8, 6), (_x, v) => 0.82 + 0.25 * v).scale(x, y, z);
  // The back of the hand, the heel of the thumb and the palm.
  put(ball(0.021, 0.035, 0.046), glove, [0.02, 0.016, 0.002], [0, 0, 0.35]);
  put(ball(0.031, 0.021, 0.041), lining, [0.002, 0.032, 0.008]);
  put(ball(0.018, 0.021, 0.034), glove, [-0.02, 0.027, 0.009], [0.5, 0, 0]);
  // A tapering piece of a finger, dark where it lies against the next one and at its joints.
  const piece = (len: number, a: number, b: number) => shaded(new THREE.CylinderGeometry(b, a, len, 7, 2).scale(1, 1, 0.96), (_x, y, z) => 1.08 - 0.75 * Math.min(1, Math.abs(z) / a) ** 2 - 0.35 * (Math.abs(y) / (len / 2)) ** 3);
  for (let i = 0; i < 4; i++) {
    const z = -0.0305 + i * 0.0203, big = [0.96, 1.06, 1.02, 0.88][i];
    put(piece(0.046, 0.0122 * big, 0.0108 * big), glove, [0.031, -0.01, z], [0, 0, 0.1 + Math.PI]);
    put(piece(0.042, 0.0112 * big, 0.0108 * big), glove, [0.008, -0.0325, z], [0, 0, Math.PI / 2]);
    put(piece(0.03, 0.0105 * big, 0.0078 * big), lining, [-0.02, -0.0235, z], [0, 0, 0.5]);
    for (const [x, y, r] of [[0.0335, 0.013, 0.0128], [0.0285, -0.0325, 0.0122], [-0.0125, -0.034, 0.0112]]) put(shaded(new THREE.IcosahedronGeometry(r * big, 1), (_x, _y, w) => 1.1 - 0.6 * (Math.abs(w) / r) ** 2), glove, [x, y, z]);
    // A pointed steel plate over each knuckle and a smaller one over the joint below.
    put(shaded(new THREE.ConeGeometry(0.0125 * big, 0.013, 4, 1).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2).scale(1, 1.25, 0.95), (x) => 0.75 + 45 * x), steel, [0.048, 0.012, z], [0, 0, 0.12]);
    put(shaded(box(0.006, 0.019, 0.0165), (x, y) => 0.8 + 50 * x + 8 * y), steel, [0.0435, -0.011, z], [0, 0, 0.1]);
  }
  put(piece(0.038, 0.0145, 0.0125), glove, [-0.028, 0.013, -0.02], [-0.9, 0, -0.15]);
  put(shaded(new THREE.IcosahedronGeometry(0.0132, 1), () => 1), glove, [-0.0265, 0.0015, -0.036]);
  put(piece(0.022, 0.0125, 0.009), glove, [-0.019, -0.008, -0.04], [2.8, 0, 0.75]);
  // A plate on the back of the hand.
  put(shaded(new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), (_x, y) => 0.6 + 0.5 * y).scale(0.024, 0.017, 0.036), steel, [0.029, 0.026, 0.004], [0, 0, -1.1]);
  const wrist = new THREE.Group();
  wrist.position.set(0.009, 0.045, 0.032);
  wrist.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.05, 0.55, 0.83).normalize());
  g.add(wrist);
  const arm = putter(wrist);
  arm(shaded(new THREE.SphereGeometry(0.033, 8, 6), () => 0.85), glove);
  // A flared cuff of stiff leather with a steel rim and two straps.
  const lathe = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 10);
  arm(shaded(lathe([[0.033, 0], [0.034, 0.018], [0.042, 0.05], [0.052, 0.085], [0.058, 0.1], [0.05, 0.102]]), (_x, y) => 0.6 + 5 * y), glove);
  arm(shaded(lathe([[0.0565, 0.094], [0.062, 0.097], [0.0625, 0.106], [0.05, 0.109]]), () => 1), steel);
  for (const [y, r] of [[0.026, 0.0368], [0.056, 0.0455]]) {
    arm(shaded(lathe([[r - 0.002, y - 0.007], [r + 0.0025, y - 0.005], [r + 0.0045, y + 0.005], [r + 0.001, y + 0.008]]), () => 0.9), lining);
    arm(shaded(box(0.016, 0.019, 0.006), () => 1), brass, [0.006, y, -r - 0.004]);
  }
  // The sleeve is one unit long and is stretched to the elbow; its folds run along it.
  const cloth = new THREE.CylinderGeometry(0.074, 0.045, 1, 14, 1, true).translate(0, 0.5, 0), p = cloth.attributes.position;
  const fold = (x: number, z: number) => Math.cos(Math.atan2(z, x) * 7);
  shaded(cloth, (x, _y, z) => 0.78 + 0.3 * fold(x, z));
  for (let i = 0; i < p.count; i++) { const k = 1 + 0.07 * fold(p.getX(i), p.getZ(i)); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); }
  cloth.computeVertexNormals();
  const sleeve = arm(cloth, cuff, [0, 0.06, 0]);
  sleeve.scale.y = 0.1;
  wrist.userData.sleeve = sleeve;
  g.userData.wrist = wrist;
  return g;
}
