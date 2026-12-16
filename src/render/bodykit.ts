// Building blocks for monster models: shared low-poly geometry, materials that can flash, and jointed parts that the monster
// view animates. Models face -Z and stand on y = 0; a medium humanoid is about two units tall.
import * as THREE from "three";
import type { Face } from "./face";
import type { Prim } from "./sculpt";
import { type Surface, roughnessOf, surface } from "./surface";

export interface Parts {
  root: THREE.Group;
  body: THREE.Group;
  /** Swing back and forth while walking, alternately. */
  legs: THREE.Object3D[];
  /** How far they swing, 1 being free: under a long robe there is little room. */
  stride: number;
  /** The same, gentler; the second one also strikes. */
  arms: THREE.Object3D[];
  /** Flap around Z, alternating sides. */
  wings: THREE.Object3D[];
  /** Body segments of a slithering creature: they wave sideways. */
  tail: THREE.Object3D[];
  /** Joints that sway gently around their resting angle (tails, tentacles, leaves). */
  sway: THREE.Object3D[];
  /** Turn steadily around Y. */
  spin: THREE.Object3D[];
  mats: THREE.MeshStandardMaterial[];
  /** Players have one that moves. */
  face?: Face;
  height: number;
  floats: boolean;
  /** Wing beats: radians per second and amplitude. */
  flap: [number, number];
}

const geoCache = new Map<string, THREE.BufferGeometry>();
/** `prim` tells `sculpt` what shape it is, if it can be blended with its neighbours. */
function geo(key: string, make: () => THREE.BufferGeometry, prim?: Prim): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    Object.assign(g.userData, { shared: true, key, prim });
    geoCache.set(key, g);
  }
  return g;
}
export const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d), { t: "box", x: w, y: h, z: d });
export const sph = (r: number) => geo(`s${r}`, () => new THREE.SphereGeometry(r, 10, 7), { t: "ball", r });
export const dome = (r: number) => geo(`d${r}`, () => new THREE.SphereGeometry(r, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2));
/** With fewer than seven sides it is meant to have edges. */
export const cyl = (r1: number, r2: number, h: number, n = 8) => geo(`c${r1},${r2},${h},${n}`, () => new THREE.CylinderGeometry(r1, r2, h, n < 7 ? n : 9), n < 7 ? undefined : { t: "cyl", a: r1, b: r2, h });
export const cone = (r: number, h: number, n = 8) => geo(`k${r},${h},${n}`, () => new THREE.ConeGeometry(r, h, n < 7 ? n : 7, 1), n < 7 ? undefined : { t: "cyl", a: r * 0.02, b: r, h });
export const ico = (r: number, d = 0) => geo(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d));
export const octa = (r: number) => geo(`o${r}`, () => new THREE.OctahedronGeometry(r));
export const torus = (r: number, t: number) => geo(`t${r},${t}`, () => new THREE.TorusGeometry(r, t, 5, 16));
/** The terminal's colours, as something alive or woven would have them. */
export const natural = (c: number): number => {
  const k = new THREE.Color(c), o = { h: 0, s: 0, l: 0 };
  k.getHSL(o, THREE.SRGBColorSpace);
  return k.setHSL(o.h, o.s * (o.l > 0.6 ? 0.55 : 0.66), o.l * 0.82 + 0.02, THREE.SRGBColorSpace).getHex();
};
/** Turned around an upright axis, from [radius, height] points: hats, helmets, hooves. */
export const lathe = (key: string, pts: [number, number][], n = 14) => geo(`l${key}`, () => {
  // Outside is out only if the outline runs upwards.
  const area = pts.reduce((a, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return a + x * v - u * y; }, 0);
  return new THREE.LatheGeometry((area < 0 ? [...pts].reverse() : pts).map(([r, y]) => new THREE.Vector2(r, y)), n);
});
/** A curved surface: `f` gives the place for each u and v from 0 to 1. */
export const patch = (key: string, nu: number, nv: number, f: (u: number, v: number) => [number, number, number]) => geo(`p${key}`, () => {
  const g = new THREE.BufferGeometry(), pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    pos.push(...f(i / nu, j / nv));
    if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
});
/** Cloth that hangs from y = 0 to -1 and widens from half a unit; folds run down it. */
const drape = () => patch("drape", 36, 14, (u, v) => {
  const x = u * 2 - 1, w = 0.24 + 0.17 * v ** 0.8, fold = Math.sin(x * 11 + 0.6) * (0.012 + 0.038 * v) + Math.sin(x * 5 + v * 2) * 0.02 * v;
  return [x * w, -v + 0.03 * v * Math.sin(x * 9 + 1), fold - x * x * (0.13 - 0.05 * v) + 0.05 * v * v];
});
/** A feather along z, its tip at 1. */
export const plume = () => patch("feather", 4, 9, (u, v) => {
  const x = u * 2 - 1, w = 0.5 * Math.min(1, v * 5 + 0.25) * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.72) / 0.28) ** 2)) * (1 - 0.15 * v);
  return [x * w, 0.12 * (1 - x * x) - 0.12 * v * v, v];
});
/** The skin of a bat's wing, between the wrist and what it is stretched to. Forward is -z. */
const WRIST: [number, number] = [0.46, -0.12], TIPS: [number, number][] = [[1, 0.06], [0.86, 0.42], [0.52, 0.56], [0.1, 0.44]];
const membrane = () => patch("membrane", 40, 10, (u, v) => {
  const all: [number, number][] = [...TIPS, [0, -0.02]], k = Math.min(3.999, u * 4), i = Math.floor(k), t = k - i, r = v * (1 - 0.2 * Math.sin(Math.PI * t) * (i < 3 ? 1 : 0));
  const ex = all[i][0] + (all[i + 1][0] - all[i][0]) * t, ez = all[i][1] + (all[i + 1][1] - all[i][1]) * t;
  return [WRIST[0] + (ex - WRIST[0]) * r, 0.085 * Math.sin(Math.PI * t) * Math.sin(Math.PI * Math.min(1, v * 0.8)), WRIST[1] + (ez - WRIST[1]) * r];
});
/** A flat sheet through the given outline (x, y), visible from both sides. */
export const sheet = (key: string, pts: [number, number][], round = false) => geo(`f${key}`, () => {
  const p = pts.map(([x, y]) => new THREE.Vector2(x, y)), s = new THREE.Shape(round ? new THREE.SplineCurve([...p, p[0]]).getPoints(72).slice(0, -1) : p);
  return new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
});
/** A round rope through the points. */
export const tube = (key: string, pts: V3[], r: number, n = 24, sides = 8, closed = false) => geo(`u${key}`, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n, r, sides, closed));
/** A link of a chain. */
export const link = () => geo("link", () => new THREE.TorusGeometry(0.78, 0.24, 6, 12));
/** A stone with many facets, flat on top, its girdle at y = 0.3 and radius one. */
export const gem = () => geo("gem", () => {
  const ring = (r: number, y: number, turn: number) => Array.from({ length: 8 }, (_, i) => new THREE.Vector3(Math.sin((i + turn) * Math.PI / 4) * r, y, Math.cos((i + turn) * Math.PI / 4) * r));
  const a = ring(0.56, 0.72, 0), b = ring(0.84, 0.55, 0.5), c = ring(1, 0.3, 0), d = ring(0.62, -0.3, 0.5), top = new THREE.Vector3(0, 0.72, 0), tip = new THREE.Vector3(0, -1, 0), pos: number[] = [];
  const t = (...v: THREE.Vector3[]) => v.forEach((x) => pos.push(x.x, x.y, x.z));
  for (let i = 0; i < 8; i++) { const n = (i + 1) % 8; t(top, a[i], a[n]); t(a[i], b[i], a[n]); t(a[n], b[i], c[n]); t(a[n], c[n], b[n]); t(b[i], c[i], c[n]); t(c[i], d[i], c[n]); t(c[n], d[i], d[n]); t(d[i], tip, d[n]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
});
/** A leaf along x, 0.28 long, that curls a little. */
export const leaf = () => patch("leaf", 8, 4, (u, v) => { const x = v * 2 - 1, w = 0.078 * Math.sin(Math.PI * u ** 0.75) ** 0.8; return [0.28 * u, x * w, 0.028 * Math.abs(x) * (1 - u) + 0.02 * Math.sin(u * 3) - 0.05 * u * u]; });
/** The same for where there are hundreds: ten facets, folded along the middle. */
export const leaflet = () => patch("leaflet", 3, 2, (u, v) => { const x = v * 2 - 1, i = Math.round(u * 3); return [0.28 * [0, 0.3, 0.66, 1][i], x * [0.008, 0.078, 0.056, 0][i], 0.024 * Math.abs(x) * (1 - u) - 0.045 * u * u]; });
/** A crystal of radius one that stands on y = 0 and ends in a crooked point at 1. */
export const prism = (seed: number) => geo(`x${seed}`, () => {
  const g = new THREE.CylinderGeometry(1, 0.82, 1, 6, 3).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 0.5, t = y > 0.9 ? 0.06 : 1; p.setXYZ(i, p.getX(i) * t + (y > 0.9 ? 0.18 : 0), y > 0.9 ? 1 : y > 0.5 ? 0.8 + 0.05 * p.getX(i) : y, p.getZ(i) * t); }
  g.computeVertexNormals();
  return g;
});
/** A broken stone of radius one. */
export const rock = (seed = 0) => geo(`r${seed}`, () => {
  const g = new THREE.IcosahedronGeometry(1, 5), p = g.attributes.position, v = new THREE.Vector3(), R = (i: number) => { const x = Math.sin(i * 12.9898 + seed * 37.719) * 43758.5453; return x - Math.floor(x); };
  const cuts = Array.from({ length: 22 }, (_, i) => { const z = R(i) * 2 - 1, a = R(i + 50) * 6.283, q = Math.sqrt(1 - z * z); return { n: new THREE.Vector3(Math.cos(a) * q, z, Math.sin(a) * q), d: 0.7 + R(i + 100) * 0.24 }; });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const c of cuts) { const d = v.dot(c.n); if (d > 0.1) r = Math.min(r, c.d / d); }
    v.multiplyScalar(r * (1 + 0.012 * Math.sin(v.x * 23 + seed) * Math.sin(v.y * 19) * Math.sin(v.z * 21)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
});

export type V3 = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);

export const shade = (c: number, f: number): number => {
  const k = new THREE.Color(c).multiplyScalar(f);
  return k.setRGB(Math.min(1, k.r), Math.min(1, k.g), Math.min(1, k.b)).getHex();
};
export const mix = (a: number, b: number, t: number): number => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

const bright = (c: number): number => { const k = new THREE.Color(c); return 0.3 * k.r + 0.6 * k.g + 0.1 * k.b; };
/** How different two colours look, from 0 to about 1. */
export const apart = (a: number, b: number): number => { const p = new THREE.Color(a).convertLinearToSRGB(), q = new THREE.Color(b).convertLinearToSRGB(); return Math.hypot(p.r - q.r, p.g - q.g, p.b - q.b); };

export class Kit {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly P: Parts;
  private readonly cache = new Map<string, THREE.MeshStandardMaterial>();
  /** What the creature is made of where nothing else is said, and whether its hair or scales run along z. */
  hide: Surface = "skin";
  along = false;
  /** Parts that are put on now keep their exact shape. */
  plain = false;
  /** Materials made now are seen from both sides: leaves, wings, fins. */
  thin = false;
  /** The same for things worn on soft bodies, like belts; and the other way round: metal that is beaten into one shape. */
  crisp = false;
  melt = false;

  /** `colour` may be changed midway, to build a mount in its own colour. `palette`: the icon's colours, the most common first. */
  constructor(public colour: number, readonly palette: number[] = []) {
    this.root.add(this.body);
    this.P = { root: this.root, body: this.body, legs: [], stride: 1, arms: [], wings: [], tail: [], sway: [], spin: [], mats: [], height: 1.8, floats: false, flap: [14, 0.5] };
  }

  /** One material per colour, finish and kind of surface. */
  mat(c: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}, kind: Surface = extra.metalness ? "metal" : this.hide): THREE.MeshStandardMaterial {
    if (this.thin) extra = { side: THREE.DoubleSide, ...extra };
    const key = `${c}:${kind}${this.along}:${JSON.stringify(extra)}`;
    let m = this.cache.get(key);
    if (!m) {
      m = surface(new THREE.MeshStandardMaterial({ color: c, roughness: roughnessOf(kind), ...extra }), kind, { along: this.along });
      this.cache.set(key, m);
      this.P.mats.push(m);
    }
    return m;
  }
  glow(c: number, intensity = 0.8, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
    return this.mat(c, { emissive: c, emissiveIntensity: intensity, roughness: 0.6, envMapIntensity: 0.3, ...extra }, "glass");
  }
  metal(c = 0xb0b0bc): THREE.MeshStandardMaterial {
    return this.mat(c, { metalness: 0.82, roughness: 0.36 });
  }
  get main(): THREE.MeshStandardMaterial { return this.mat(this.colour); }
  /** Backs, fins and claws; and bellies: in the icon's own colours, if it has any for them. */
  get dark(): THREE.MeshStandardMaterial { return this.mat(this.other((l, own) => l < own * 0.62) ?? shade(this.colour, 0.5)); }
  get pale(): THREE.MeshStandardMaterial { return this.mat(this.other((l, own) => l > own * 1.3) ?? mix(this.colour, 0xfff0d8, 0.45)); }
  /** The second most common colour of the icon. */
  get second(): number { return this.palette[1] ?? shade(this.colour, 0.6); }
  private other(fits: (l: number, own: number) => boolean): number | undefined { const own = bright(this.colour); return this.palette[0] === this.colour ? this.palette.slice(1).find((c) => fits(bright(c), own)) : undefined; }

  put(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, at: V3, rot: V3 = [0, 0, 0], scale: V3 | number = 1): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...at);
    mesh.rotation.set(...rot);
    if (typeof scale === "number") mesh.scale.setScalar(scale);
    else mesh.scale.set(...scale);
    if (this.plain) mesh.userData.plain = true;
    if (this.crisp) mesh.userData.crisp = true;
    if (this.melt) mesh.userData.melt = true;
    parent.add(mesh);
    return mesh;
  }

  joint(parent: THREE.Object3D, at: V3, rot: V3 = [0, 0, 0]): THREE.Group {
    const g = new THREE.Group();
    g.position.set(...at);
    // Turn first, then pitch, so limbs around a body spread evenly.
    g.rotation.set(...rot, "YXZ");
    parent.add(g);
    return g;
  }

  /** A tapered limb from a (radius ra) to b (radius rb). */
  bone(parent: THREE.Object3D, a: V3, b: V3, ra: number, rb: number, m: THREE.Material): THREE.Mesh {
    const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), len = d.length();
    const mesh = this.put(parent, cyl(rb, ra, 1), m, [p.x + d.x / 2, p.y + d.y / 2, p.z + d.z / 2], [0, 0, 0], [1, len, 1]);
    mesh.quaternion.setFromUnitVectors(UP, d.normalize());
    mesh.userData.limb = true;
    return mesh;
  }

  /** A lump of clay. */
  lump(parent: THREE.Object3D, m: THREE.Material, at: V3, r: V3 | number, rot: V3 = [0, 0, 0]): THREE.Mesh { return this.put(parent, sph(1), m, at, rot, r); }

  /** Takes away from everything soft: an eye socket, an open mouth. */
  dig(parent: THREE.Object3D, at: V3, r: V3 | number, rot: V3 = [0, 0, 0]): void { this.lump(parent, this.main, at, r, rot).userData.dig = true; }

  /** What `f` puts on keeps its shape, like a buckle. */
  hard(f: () => void): void {
    const was = this.crisp;
    this.crisp = true;
    f();
    this.crisp = was;
  }

  /** A hard part that lies on the body, its z pointing away from it, and doesn't sink in. */
  on(m: THREE.Mesh, gap = 0.016): THREE.Mesh { return Object.assign(m.userData, { hug: "plate", gap }), m; }

  /** A hard band that is pulled tight around what it lies on. */
  tight(m: THREE.Mesh): THREE.Mesh { m.userData.hug = "belt"; return m; }

  /** What is put on by `f` lies over all other clothes. */
  over(f: () => THREE.Mesh): void { f().userData.layer = 3; }

  /** Both sides at once. */
  pair(f: (s: -1 | 1) => void): void {
    f(-1);
    f(1);
  }

  /** `c`: what colour they are, 0 for black beads. `lid`: the skin around them. */
  eyes(parent: THREE.Object3D, y: number, z: number, spread: number, r = 0.035, c = 0xffee88, lid: THREE.Material = this.main): void {
    // People have white in theirs; the others burn in one colour.
    const wild = bright(c) > 0.16;
    const ball = this.mat(c === 0 ? 0x0c0a0a : wild ? c : mix(c, 0xfff8ec, 0.85), { ...(c ? { emissive: c, emissiveIntensity: wild ? 0.55 : 0.05 } : {}) }, "glass");
    const iris = this.mat(shade(c, 0.8), { roughness: 0.15, emissive: c, emissiveIntensity: 0.45 }, "glass"), pupil = this.mat(0x080606, { roughness: 0.08, envMapIntensity: 1.6 }, "glass"), was = this.plain;
    this.plain = true;
    this.pair((s) => {
      const turn = s * Math.min(0.9, spread * 3.5), e = this.joint(parent, [s * spread, y, z], [0, -turn, 0]);
      e.userData.eye = { r: r * 1.21, lid };
      this.put(e, sph(r), ball, [0, 0, 0]);
      if (c !== 0) {
        if (!wild) this.put(e, sph(1), iris, [0, 0, -r * 0.62], [0, 0, 0], [r * 0.62, r * 0.62, r * 0.42]);
        this.put(e, sph(1), pupil, [0, 0, -r * 0.8], [0, 0, 0], wild ? [r * 0.2, r * 0.62, r * 0.3] : [r * 0.3, r * 0.4, r * 0.3]);
      }
      this.put(e, dome(1), lid, [0, 0, 0], [0.72, 0, s * 0.3], r * 1.2);
      this.put(e, dome(1), lid, [0, 0, 0], [Math.PI - 0.72, 0, 0], r * 1.1);
    });
    this.plain = was;
  }

  /** How feet end. */
  foot: "paw" | "hoof" | "pad" = "paw";
  /**
   * A walking leg hanging from a hip. Its foot rests on the ground when `y` equals `h`. Hind legs (`z` > 0) bend the other way, as
   * they do in everything that walks on its toes.
   */
  leg(x: number, y: number, z: number, h: number, r: number, m: THREE.Material, foot: THREE.Material | null = m, parent: THREE.Object3D = this.body): THREE.Group {
    const g = this.joint(parent, [x, y, z]), hind = z > 0, s = Math.sign(x) || 1, pillar = this.foot === "pad";
    const knee: V3 = [0, -h * 0.47, pillar ? 0 : hind ? -r * 0.9 : r * 0.35], hock: V3 = [0, -h * 0.76, pillar ? 0 : hind ? r * 1.1 : r * 0.1], end: V3 = [0, -h + Math.min(h * 0.16, r * 0.8), pillar ? 0 : hind ? r * 0.35 : -r * 0.1];
    // The haunch or shoulder, which lies against the body.
    this.lump(g, m, [-s * r * 0.25, -h * 0.1, hind ? -r * 0.1 : r * 0.15], [r * 1.4, Math.max(r * 1.6, h * 0.3), r * (hind ? 2.2 : 1.85)], [hind ? 0.3 : -0.2, 0, 0]);
    this.bone(g, [0, 0, 0], knee, r * 1.2, r * (pillar ? 1.05 : 0.82), m);
    this.bone(g, knee, hock, r * (pillar ? 1.05 : 0.8), r * (pillar ? 0.95 : 0.56), m);
    this.bone(g, hock, end, r * (pillar ? 0.95 : 0.56), r * (pillar ? 1.2 : 0.58), m);
    if (foot && this.foot === "hoof") this.put(g, lathe("hoof", [[0, 1], [0.72, 1], [0.8, 0.9], [1, 0.05], [0.97, 0], [0, 0]]), foot, [0, -h, end[2] - r * 0.12], [0, 0, 0], [r * 1.1, r * 1.35, r * 1.3]);
    else if (foot && pillar) for (let i = -1; i <= 1; i++) this.lump(g, foot, [i * r * 0.6, -h + r * 0.28, -r * (1.02 - Math.abs(i) * 0.22)], [r * 0.26, r * 0.28, r * 0.16]);
    else if (foot) {
      this.lump(g, m, [0, -h + r * 0.55, end[2] - r * 0.55], [r * 1.3, r * 0.58, r * 1.4]);
      for (let i = 0; i < 4; i++) {
        const tx = (i - 1.5) * r * 0.66, tz = end[2] - r * (1.85 - Math.abs(i - 1.5) * 0.25);
        this.lump(g, m, [tx, -h + r * 0.42, tz], [r * 0.39, r * 0.42, r * 0.6]);
        this.put(g, cone(1, 1, 8), foot, [tx, -h + r * 0.32, tz - r * 0.75], [-Math.PI / 2 - 0.35, 0, 0], [r * 0.17, r * 0.75, r * 0.2]);
      }
    }
    this.P.legs.push(g);
    return g;
  }

  /** A splayed, jointed leg: out to a knee, then down to the ground. */
  crawler(hip: V3, knee: V3, foot: V3, r: number, m: THREE.Material): THREE.Group {
    const g = this.joint(this.body, hip);
    const k: V3 = [knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]], f: V3 = [foot[0] - hip[0], foot[1] - hip[1], foot[2] - hip[2]];
    this.bone(g, [0, 0, 0], k, r, r * 0.8, m);
    this.put(g, sph(r * 0.95), m, k);
    this.bone(g, k, f, r * 0.8, r * 0.35, m);
    this.P.legs.push(g);
    return g;
  }

  /** A chain of swaying segments that tapers away from `at`. Each bends by `bend` relative to the last; it starts along +Z. */
  chain(parent: THREE.Object3D, at: V3, rot: V3, len: number, r: number, n: number, m: THREE.Material, bend: V3 = [0, 0, 0], tip = 0.15): THREE.Group {
    const seg = len / n;
    let p = this.joint(parent, at, rot);
    for (let i = 0; i < n; i++) {
      const ra = r * (1 - (i / n) * (1 - tip)), rb = r * (1 - ((i + 1) / n) * (1 - tip));
      this.bone(p, [0, 0, 0], [0, 0, seg], ra, rb, m);
      this.put(p, sph(1), m, [0, 0, seg], [0, 0, 0], rb);
      this.P.sway.push(p);
      if (i < n - 1) p = this.joint(p, [0, 0, seg], bend);
    }
    return p;
  }

  /** Wings of those who stand are raised behind them, spread for all to see. */
  private upright(g: THREE.Object3D, s: number): THREE.Group {
    const swept = this.joint(g, [0, 0, 0], [0, s * -0.38, 0]), raised = this.joint(swept, [0, 0, 0], [0, 0, s * 0.62]);
    return this.joint(raised, [0, 0, 0], [Math.PI / 2, 0, 0]);
  }

  /** A bat or dragon wing on each side: an arm, long fingers, and skin between them. */
  batWings(at: V3, span: number, m: THREE.MeshStandardMaterial, bone: THREE.Material, upright = false): void {
    const skin = this.mat(m.color.getHex(), { side: THREE.DoubleSide, roughness: 0.55, transparent: m.transparent, opacity: m.opacity }, "leather"), r = 0.03 * Math.max(0.6, span);
    this.pair((s) => {
      const g = this.joint(this.body, [s * at[0], at[1], at[2]]), w = upright ? this.upright(g, s) : this.joint(g, [0, 0, 0], [0, 0, s * 0.35]);
      const p = (q: [number, number], y = 0): V3 => [s * span * q[0], y, span * q[1]];
      // The shoulder blade it grows from.
      this.bone(g, [0, 0, 0], [-s * at[0] * 0.7, -0.07, -at[2] * 0.75], r * 1.7, r * 2.2, bone);
      this.bone(w, [0, 0, 0], p([0.24, 0.05]), r * 1.5, r, bone);
      this.bone(w, p([0.24, 0.05]), p(WRIST), r * 1.15, r * 0.75, bone);
      TIPS.slice(0, 3).forEach((t) => {
        const mid: [number, number] = [(WRIST[0] + t[0]) / 2 + (t[0] - 0.5) * 0.06, (WRIST[1] + t[1]) / 2 - 0.03];
        this.bone(w, p(WRIST), p(mid), r * 0.6, r * 0.42, bone);
        this.bone(w, p(mid), p(t), r * 0.42, r * 0.14, bone);
      });
      // The thumb is a claw.
      this.put(w, cone(1, 1, 8), bone, p([WRIST[0] + 0.02, WRIST[1] - 0.05], r), [-Math.PI / 2 - 0.5, 0, 0], [r * 0.45, span * 0.1, r * 0.45]);
      this.put(w, membrane(), skin, [0, 0, 0], [0, 0, 0], [s * span, span, span]);
      this.P.wings.push(g);
    });
  }

  /** Rows of feathers: birds, angels, hippogriffs. */
  featherWings(at: V3, span: number, m: THREE.MeshStandardMaterial, tips: THREE.MeshStandardMaterial, upright = false): void {
    const two = (x: THREE.MeshStandardMaterial) => this.mat(x.color.getHex(), { side: THREE.DoubleSide, roughness: 0.8 }, "hair"), a = two(m), b = two(tips);
    this.pair((s) => {
      const g = this.joint(this.body, [s * at[0], at[1], at[2]]), w = upright ? this.upright(g, s) : this.joint(g, [0, 0, 0], [0, 0, s * 0.25]);
      this.bone(w, [0, 0, 0], [s * span * 0.3, span * 0.06, span * 0.02], 0.055 * span, 0.04 * span, m);
      this.bone(w, [s * span * 0.3, span * 0.06, span * 0.02], [s * span * 0.62, span * 0.06, -span * 0.04], 0.042 * span, 0.018 * span, m);
      const row = (n: number, x0: number, x1: number, l0: number, l1: number, width: number, y: number, mat: THREE.Material, spread: number) => {
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1), l = span * (l0 + (l1 - l0) * t);
          this.put(w, plume(), mat, [s * span * (x0 + (x1 - x0) * t), span * 0.05 + y - i * 0.0015, -span * 0.03 * t], [0, s * spread * t * t, 0], [span * width, span * 0.16, l]);
        }
      };
      row(10, 0.4, 0.62, 0.5, 0.62, 0.085, -0.004, b, 1.25);
      row(8, 0.04, 0.42, 0.4, 0.5, 0.09, 0, b, 0.12);
      row(12, 0.03, 0.6, 0.27, 0.34, 0.085, 0.012, a, 0.85);
      row(12, 0.02, 0.58, 0.15, 0.17, 0.08, 0.026, a, 0.6);
      this.P.wings.push(g);
    });
  }

  /** A cloak from the shoulders down. */
  cloak(parent: THREE.Object3D, c: number, at: V3, rot: V3, size: V3): void { this.body.userData.cape = this.put(parent, drape(), this.mat(c, { side: THREE.DoubleSide }, "cloth"), at, rot, size); }

  /** Ridges around something that hangs, from an upper ellipse to a lower one: cloth falls into folds. */
  folds(parent: THREE.Object3D, m: THREE.Material, y0: number, r0: [number, number], y1: number, r1: [number, number], n: number, r: number, turn = 0): void {
    for (let i = 0; i < n; i++) {
      const a = ((i + turn + 0.25 * Math.sin(i * 7.3)) / n) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
      this.bone(parent, [x * r0[0], y0, z * r0[1]], [x * r1[0], y1, z * r1[1]], r * 0.75, r * (1.05 + 0.25 * Math.sin(i * 3.1)), m).userData.fold = true;
    }
  }

  finish(height: number): Parts {
    this.P.height = height;
    this.body.userData.baseY = this.body.position.y;
    for (const o of this.P.sway) o.userData.rest = o.rotation.clone();
    return this.P;
  }
}
