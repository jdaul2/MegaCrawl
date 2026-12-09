// Tentacles: tubes that end in a hook, with folds painted on their backs and suckers underneath. Each is cut into a few joints, so
// that it can writhe. And large eyes, painted too. Unlike everything else these have textures of their own, laid along them.
import * as THREE from "three";
import { type Kit, type V3, mix, shade } from "./bodykit";

const V = (p: V3) => new THREE.Vector3(...p);

// ------------------------------------------------------------------ paint

export const css = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const textures = new Map<string, THREE.Texture | null>();
export function paint(key: string, n: number, f: (x: CanvasRenderingContext2D, R: (a?: number, b?: number) => number) => void): THREE.Texture | null {
  let t = textures.get(key);
  if (t === undefined) {
    if (typeof document === "undefined") t = null;
    else {
      const c = document.createElement("canvas"), x = c.getContext("2d")!;
      c.width = c.height = n;
      let seed = 7;
      f(x, (a = 0, b = 1) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return a + (((seed >>> 8) & 0xffff) / 65536) * (b - a); });
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
    }
    textures.set(key, t);
  }
  return t;
}
const blot = (x: CanvasRenderingContext2D, n: number, cx: number, cy: number, rx: number, ry: number, col: string, a: number) => {
  x.globalAlpha = a;
  x.fillStyle = col;
  for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { if (cx + dx + rx < 0 || cx + dx - rx > n || cy + dy + ry < 0 || cy + dy - ry > n) continue; x.beginPath(); x.ellipse(cx + dx, cy + dy, rx, ry, 0, 0, 7); x.fill(); }
  x.globalAlpha = 1;
};

/** Colours of a hide: its back, what glows on the ridge, the shade of its folds, and the underside. */
export interface Hide { back: number; light: number; deep: number; under: number }
const hideOf = (k: Kit): Hide => {
  const pale = [...k.palette].sort((a, b) => new THREE.Color(b).getHSL({ h: 0, s: 0, l: 0 }).l - new THREE.Color(a).getHSL({ h: 0, s: 0, l: 0 }).l)[0] ?? k.colour;
  return { back: k.colour, light: mix(pale, 0xfff0a0, 0.25), deep: mix(shade(k.colour, 0.18), 0x101828, 0.35), under: mix(pale, 0xd8c890, 0.6) };
};
/** Across: the underside at both edges, the back in the middle. Down: along the limb. */
function hideTexture(h: Hide): THREE.Texture | null {
  return paint(`hide${Object.values(h).join()}`, 256, (x, R) => {
    const { back, light, deep, under } = h, g = x.createLinearGradient(0, 0, 256, 0), dim = mix(back, deep, 0.6), ridge = mix(back, light, 0.55);
    for (const [k, c] of [[0, under], [0.1, mix(under, back, 0.35)], [0.17, dim], [0.3, mix(back, deep, 0.35)], [0.42, back], [0.5, ridge], [0.58, back], [0.7, mix(back, deep, 0.4)], [0.83, dim], [0.9, mix(under, back, 0.35)], [1, under]]) g.addColorStop(k, css(c));
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 24; i++) blot(x, 256, R(50, 206), R(0, 256), R(10, 22), R(8, 16), css([dim, back, ridge][i % 3]), 0.1);
    // Folds across the back: a dark stroke with a light one under it.
    for (let i = 0; i < 8; i++) for (let u = 44; u < 212; u += 3) {
      const y = i * 32 + 10 + 9 * Math.sin(((u - 44) / 168) * Math.PI) + R(-1, 1);
      blot(x, 256, u, y, 3, 2.6, css(deep), 0.32);
      blot(x, 256, u, y + 6, 3, 2, css(light), 0.12);
    }
    for (let i = 0; i < 9; i++) {
      const u = R(70, 186), v = R(0, 256), r = R(3, 6.5);
      blot(x, 256, u + 1, v + 2, r + 1.5, r + 1.5, css(deep), 0.6);
      blot(x, 256, u, v, r, r, css(ridge), 0.9);
      blot(x, 256, u - r * 0.3, v - r * 0.35, r * 0.45, r * 0.4, css(mix(light, 0xffffff, 0.4)), 0.85);
    }
    // Two rows of suckers.
    for (let i = 0; i < 8; i++) for (const u of [11, 245]) {
      const v = i * 32 + 16;
      blot(x, 256, u, v, 11, 12, css(shade(under, 0.2)), 0.75);
      blot(x, 256, u, v - 1, 9, 10, css(mix(under, 0xfff8d0, 0.35)), 1);
      blot(x, 256, u, v + 1, 5, 6, "#5c3426", 0.95);
      blot(x, 256, u, v + 2, 2.6, 3, "#240f10", 1);
    }
  });
}
/** An eye seen from the front, `c` its colour. */
function eyeTexture(c: number, round: boolean, white: boolean): THREE.Texture | null {
  return paint(`eye${c}${round}${white}`, 256, (x, R) => {
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 128), hot = mix(c, 0xffff90, 0.45), low = shade(c, 0.3);
    for (const [k, v] of white ? [[0, hot], [0.3, c], [0.42, low], [0.46, 0x180c08], [0.5, 0xf0e4d0], [0.75, 0xe0c8b0], [0.92, 0xb07058], [1, 0x6a2c20]] : [[0, hot], [0.34, c], [0.55, shade(c, 0.65)], [0.7, low], [0.75, 0x2c1004], [0.8, mix(c, 0xa08060, 0.6)], [0.9, 0x8a3a1c], [1, 0x3a100a]]) g.addColorStop(k, css(v));
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    x.lineCap = "round";
    const q = white ? 0.58 : 1, line = (a: number, r: number, b: number, s: number) => { x.moveTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); x.lineTo(128 + Math.cos(b) * s, 128 + Math.sin(b) * s); };
    for (let i = 0; i < 150; i++) {
      const a = R(0, 6.283), r = R(22, 50) * q;
      x.strokeStyle = css([mix(hot, 0xffffff, 0.3), shade(c, 0.45), hot, low][i % 4]);
      x.globalAlpha = R(0.25, 0.7);
      x.lineWidth = R(1, 3);
      x.beginPath();
      line(a, r, a, Math.min(r + R(16, 40) * q, 90 * q));
      x.stroke();
    }
    x.globalAlpha = 0.8;
    x.strokeStyle = "#8c1c10";
    for (let i = 0; i < 26; i++) {
      let a = i * 0.2417 + R(-0.1, 0.1), r = 128;
      x.lineWidth = R(1.2, 3);
      x.beginPath();
      while (r > (white ? 72 : 99)) { const b = a + R(-0.07, 0.07); line(a, r, b, r - 8); a = b; r -= 8; }
      x.stroke();
    }
    // The light in the eye is painted on, as it was then.
    x.globalAlpha = 1;
    const slit = (col: string, w: number, h: number) => { x.fillStyle = col; x.beginPath(); if (round) x.ellipse(128, 128, h * 0.42, h * 0.42, 0, 0, 7); else { x.moveTo(128, 128 - h); x.quadraticCurveTo(128 + w * 2, 128, 128, 128 + h); x.quadraticCurveTo(128 - w * 2, 128, 128, 128 - h); } x.fill(); };
    slit(css(shade(c, 0.2)), 23 * q, 80 * q);
    slit("#060202", 15 * q, 72 * q);
    x.fillStyle = "#fffdf0";
    x.beginPath();
    for (const [a, b] of [[76, 112], [104, 98], [111, 112], [88, 130]]) x.lineTo(128 + (a - 128) * (white ? 0.75 : 1), 128 + (b - 128) * (white ? 0.9 : 1));
    x.fill();
    x.globalAlpha = 0.45;
    x.beginPath();
    x.ellipse(170, 168, 16, 6, -0.5, 0, 7);
    x.fill();
  });
}

const geos = new Map<string, THREE.BufferGeometry>();
export function keep(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geos.get(key);
  if (!g) { geos.set(key, g = make()); g.userData.shared = true; }
  return g;
}
const own = new WeakMap<Kit, Map<string, THREE.MeshStandardMaterial>>();
export function material(k: Kit, key: string, make: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let l = own.get(k);
  if (!l) own.set(k, l = new Map());
  let m = l.get(key);
  if (!m) { l.set(key, m = make()); k.P.mats.push(m); }
  return m;
}
/** The skin of a creature's limbs. Without `h` it is in the colours of its icon. */
export function hide(k: Kit, h: Hide = hideOf(k)): THREE.MeshStandardMaterial {
  return material(k, JSON.stringify(h), () => new THREE.MeshStandardMaterial({ map: hideTexture(h), color: textures.get(`hide${Object.values(h).join()}`) ? 0xffffff : h.back, vertexColors: true, roughness: 0.85 }));
}
/** A large eye that looks towards -z. `white`: the iris doesn't fill it. */
export function bigEye(k: Kit, p: THREE.Object3D, at: V3, r: number, c: number, rot: V3 = [0, 0, 0], o: { round?: boolean; white?: boolean; glow?: number } = {}): THREE.Mesh {
  const t = eyeTexture(c, !!o.round, !!o.white), m = material(k, `eye${c}${o.round}${o.white}`, () => new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: t ? o.glow ?? 0.4 : 0, roughness: 0.6 }));
  const g = keep("eyeball", () => {
    const b = new THREE.SphereGeometry(1, 14, 9), q = b.attributes.position;
    for (let i = 0; i < q.count; i++) b.attributes.uv.setXY(i, 0.5 - q.getX(i) / 2.05, 0.5 + q.getY(i) / 2.05);
    return b;
  });
  return k.put(p, g, m, at, rot, r);
}

// ------------------------------------------------------------------ shapes

const ROOT = new THREE.Color(0x4a6474), MID = new THREE.Color(0xa8c0bc), TIP = new THREE.Color().setRGB(2.3, 1.75, 1.2);
/** Dark at the root, bright at the tip. */
const tint = (t: number) => (t < 0.5 ? ROOT.clone().lerp(MID, t / 0.5) : MID.clone().lerp(TIP, ((t - 0.5) / 0.5) ** 1.3));
class Skin {
  pos: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  get n(): number { return this.pos.length / 3; }
  add(p: THREE.Vector3, u: number, v: number, c: THREE.Color): void { this.pos.push(p.x, p.y, p.z); this.uv.push(u, v); this.col.push(c.r, c.g, c.b); }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

export interface Arm {
  pts: V3[]; r: number; sides?: number; steps?: number;
  /** It ends in a hook of so many `turns` towards `curl`, whose first step is `coil` long. */
  curl: V3; coil: number; turns: number;
  /** Less: it stays thick for longer. */
  fat?: number;
  /** The hook bends backwards: the suckers are outside it. */
  back?: boolean;
  /** Into how many pieces it is cut. */
  joints?: number;
}
/** A limb through `pts`. Returns its joints, from the root. */
export function limb(k: Kit, parent: THREE.Object3D, a: Arm, m: THREE.Material): THREE.Group[] {
  const sides = a.sides ?? 6, steps = a.steps ?? 7, key = JSON.stringify(a), c = new THREE.CatmullRomCurve3(a.pts.map(V), false, "centripetal"), path = Array.from({ length: steps }, (_, i) => c.getPointAt(i / (steps - 1)));
  const T = c.getTangentAt(1), axis = T.clone().cross(V(a.curl)).normalize(), n = Math.max(4, Math.round(a.turns * 6.5));
  let p = path[path.length - 1].clone(), len = a.coil;
  for (let i = 0; i < n; i++) { T.applyAxisAngle(axis, (a.turns * 6.283) / n); p = p.clone().addScaledVector(T, len); len *= 0.87; path.push(p); }
  const L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + path[i].distanceTo(path[i - 1]));
  const at = (i: number) => path[Math.min(path.length - 1, Math.max(0, i))], dir = (i: number) => at(i + 1).clone().sub(at(i - 1)).normalize();
  // The frame is set at the hook, so that the suckers are inside it, and carried back to the root.
  const side: THREE.Vector3[] = [];
  let b = axis.clone().multiplyScalar(a.back ? -1 : 1);
  for (let i = path.length - 1; i >= 0; i--) { const t = dir(i); b = b.clone().addScaledVector(t, -b.dot(t)).normalize(); side[i] = b; }
  const all = L[L.length - 1], rings = path.length - 1, pieces = a.joints ?? 1, cut = Array.from({ length: pieces + 1 }, (_, j) => (j === pieces ? rings : j === 0 ? 0 : Math.max(1, L.findIndex((l) => l >= (all * 0.82 * j) / pieces))));
  const out: THREE.Group[] = [];
  for (let j = 0; j < pieces; j++) {
    const from = cut[j], to = cut[j + 1], o = path[from], prev = j ? path[cut[j - 1]] : new THREE.Vector3();
    const g = k.joint(out[j - 1] ?? parent, o.clone().sub(prev).toArray());
    out.push(g);
    k.put(g, keep(`${key}/${j}`, () => {
      const s = new Skin(), w = sides + 1;
      let rows = 0;
      // It begins a little inside the piece before it, so that nothing gapes.
      for (let i = Math.max(0, from - 1); i <= to; i++) {
        const t = dir(i), q = L[i] / all, r = a.r * ((1 - q) ** (a.fat ?? 1.15) * 0.93 + 0.07) * (i % 2 && q < 0.7 ? 1.05 : 0.97) * (i < from ? 0.8 : 1), under = t.clone().cross(side[i]).negate(), at = path[i].clone().sub(o);
        if (i === rings) { s.add(at.addScaledVector(t, r), 0.5, L[i] * 0.55, tint(1)); for (let x = 0; x < sides; x++) s.idx.push((rows - 1) * w + x, (rows - 1) * w + x + 1, rows * w); break; }
        for (let x = 0; x <= sides; x++) { const y = (x / sides) * 6.283, d = under.clone().multiplyScalar(Math.cos(y)).addScaledVector(side[i], Math.sin(y) * 1.06); s.add(at.clone().addScaledVector(d, r), x / sides, (L[i] * 0.55 * 0.4) / Math.max(0.12, a.r), tint(q)); }
        if (rows) for (let x = 0; x < sides; x++) { const y = (rows - 1) * w + x; s.idx.push(y, y + 1, y + w, y + 1, y + w + 1, y + w); }
        rows++;
      }
      return s.done();
    }), m, [0, 0, 0]);
  }
  return out;
}

/** A sack in the same skin. */
export function sack(k: Kit, p: THREE.Object3D, at: V3, size: V3, m: THREE.Material, light = 0.25): THREE.Mesh {
  return k.put(p, keep(`sack${size.join()}${light}`, () => {
    const s = new Skin(), W = 12, H = 8;
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
      const u = (0.5 - j / H) * Math.PI, a = (i / W) * 6.283, d = V([Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)]), lump = 1 + 0.06 * Math.sin(a * 4 + j) * Math.cos(u);
      s.add(V([d.x * size[0] * lump, d.y * size[1] * lump, d.z * size[2]]), 0.22 + 0.56 * Math.abs((i / W) * 2 - 1), (j / H) * 1.5, ROOT.clone().lerp(MID, light + 0.5 * Math.max(0, d.y)));
    }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = j * (W + 1) + i; if (j) s.idx.push(x, x + W + 1, x + 1); if (j < H - 1) s.idx.push(x + 1, x + W + 1, x + W + 2); }
    return s.done();
  }), m, at);
}

/** Lids around a large eye of radius `r`: a heavy one that scowls, and a pouch. */
export function lids(k: Kit, p: THREE.Object3D, at: V3, r: number, m: THREE.Material, rot: V3 = [0, 0, 0]): THREE.Mesh {
  return k.put(p, keep("lids", () => {
    const s = new Skin();
    const lid = (edge: (k: number) => number, end: number, lip: number, light: number) => {
      const W = 12, prof: [number, number][] = [[0, 0.97], [0, 1 + lip * 0.75], [0.14, 1 + lip], [0.42, 1 + lip * 0.55], [1, 1]], first = s.n;
      for (const [t, r] of prof) for (let i = 0; i <= W; i++) {
        const k = (i / W) * 2 - 1, az = k * 1.95, shut = edge(Math.min(1, Math.abs(k) * 1.5)), e = shut + (end - shut) * t, q = 1 + (r - 1) * (1 - 0.45 * k * k) * (i % 2 ? 1.12 : 0.88);
        s.add(V([Math.sin(az) * Math.cos(e) * q, Math.sin(e) * q, -Math.cos(az) * Math.cos(e) * q]), 0.28 + 0.3 * t, (i / W) * 1.6 + 0.04, r < 1 ? ROOT.clone().multiplyScalar(0.35) : tint(light * (t < 0.2 ? 1 : 0.45) * (i % 2 ? 1 : 0.7)));
      }
      for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < W; i++) { const x = first + j * (W + 1) + i, y = x + W + 1; if (end > 0) s.idx.push(x, y, x + 1, x + 1, y, y + 1); else s.idx.push(x, x + 1, y, x + 1, y + 1, y); }
    };
    lid((k) => 0.4 * (1 - Math.abs(k) ** 3.2) - 0.2 * (1 - Math.abs(k)) ** 1.3, 1.5, 0.26, 0.5);
    lid((k) => -0.66 * (1 - Math.abs(k) ** 2.4), -1.45, 0.14, 0.4);
    return s.done();
  }), m, at, rot, r);
}
