// Flames and balls of power, painted like everything else: solid shapes with a hot side and a dark one instead of veils of light.
import * as THREE from "three";
import { type Kit, type V3, cone, mix, octa, shade } from "./bodykit";
import { css, keep, material, paint } from "./limbs";

/** From the root of a flame to its tip. */
export type Heat = [number, number, number];
export const FIRE: Heat = [0xfff0a0, 0xff9a20, 0xc02408];
/** The same in another colour. */
export const heat = (c: number): Heat => [mix(c, 0xffffff, 0.6), c, shade(c, 0.3)];

function burning(k: Kit, h: Heat): THREE.MeshStandardMaterial {
  const t = paint(`flame${h.join()}`, 128, (x, R) => {
    // The root is at the bottom of the picture.
    const g = x.createLinearGradient(0, 128, 0, 0);
    ([[0, h[0]], [0.22, mix(h[0], h[1], 0.5)], [0.45, h[1]], [0.75, mix(h[1], h[2], 0.6)], [1, h[2]]] as const).forEach(([a, c]) => g.addColorStop(a, css(c)));
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 70; i++) {
      // Strokes that lick upwards, hot ones low and dark ones high.
      const cx = R(0, 128), y = R(0, 128), l = R(14, 46), w = R(2, 7), hot = R() < y / 128, bend = R(-6, 6);
      x.globalAlpha = R(0.25, 0.65);
      x.fillStyle = css(hot ? mix(h[0], h[1], R(0, 0.5)) : mix(h[1], h[2], R(0.5, 1)));
      for (const o of [-128, 0, 128]) { x.beginPath(); x.moveTo(cx + o - w, y); x.quadraticCurveTo(cx + o + w * 1.5, y - l * 0.5, cx + o + bend, y - l); x.quadraticCurveTo(cx + o + w * 2, y - l * 0.3, cx + o + w, y); x.fill(); }
    }
  });
  return material(k, `flame${h.join()}`, () => new THREE.MeshStandardMaterial({ map: t, color: t ? 0x909090 : h[1], emissive: t ? 0xffffff : h[1], emissiveMap: t, emissiveIntensity: 0.72, roughness: 1 }));
}

/** A crooked tongue that stands on y = 0, one high and about one wide. */
const tongue = (seed: number) => keep(`tongue${seed}`, () => {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], S = 6, prof = [[0, 0.25], [0.1, 0.42], [0.28, 0.5], [0.48, 0.4], [0.68, 0.25], [0.85, 0.11], [1, 0]];
  prof.forEach(([y, r], j) => {
    const bx = Math.sin(y * 4.2 + seed * 2.1) * 0.16 * y, bz = Math.cos(y * 3.7 + seed) * 0.12 * y, t = y * (seed % 2 ? 1 : -1) * 0.9;
    for (let i = 0; i <= S; i++) { const a = (i / S) * 6.283 + t, q = r * (i % 2 ? 1.12 : 0.88) * (i === S ? 0.88 / (i % 2 ? 1.12 : 0.88) : 1); pos.push(bx + Math.sin(a) * q, y, bz + Math.cos(a) * q); uv.push(i / S + seed * 0.37, 0.02 + y * 0.96); }
    if (j) for (let i = 0; i < S; i++) { const b = j * (S + 1) + i, a = b - S - 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
});

/** One flame of height `h` and width `w`, which flickers. */
export function flame(k: Kit, p: THREE.Object3D, at: V3, h: number, w: number, c: Heat = FIRE, rot: V3 = [0, 0, 0], seed = 1): THREE.Group {
  const j = k.joint(p, at, rot);
  k.put(j, tongue(seed), burning(k, c), [0, 0, 0], [0, seed, 0], [w, h, w]).userData.detached = true;
  k.P.sway.push(j);
  return j;
}

/** A fire: a tall flame, and smaller ones that lean out around it. */
export function blaze(k: Kit, p: THREE.Object3D, at: V3, h: number, r: number, c: Heat = FIRE, n = 6): void {
  flame(k, p, at, h, r * 1.5, c, [0, 0, 0], 1);
  for (let i = 0; i < n; i++) {
    const a = i * (6.283 / n) + 0.5, q = 0.5 + 0.25 * ((i * 0.618) % 1);
    flame(k, p, [at[0] + Math.sin(a) * r * 0.5, at[1], at[2] + Math.cos(a) * r * 0.5], h * q, r * 0.95, c, [0.3, a, 0], i & 7);
  }
}

/** Flames that stand off a ball of radius `r` on all sides and are drawn upwards. `open`: none in front. */
export function corona(k: Kit, p: THREE.Object3D, r: number, len: number, c: Heat = FIRE, n = 18, rise = 0.6, wide = 0.75, open = false): void {
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const u = Math.asin(1 - (2 * (i + 0.5)) / n), a = i * 2.4, d = new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u));
    if (open && d.z < -0.35) continue;
    const j = k.joint(p, [d.x * r * 0.8, d.y * r * 0.8, d.z * r * 0.8]), l = len * (0.7 + 0.5 * ((i * 0.618) % 1)) * (1 + 0.5 * Math.max(0, d.y));
    j.quaternion.setFromUnitVectors(up, d.setY(d.y + rise).normalize());
    k.put(j, tongue(i & 7), burning(k, c), [0, 0, 0], [0, 0, 0], [r * wide, l, r * wide]).userData.detached = true;
    k.P.sway.push(j);
  }
}

export type Power = "swirl" | "storm" | "void" | "sun";
function charged(k: Kit, kind: Power, h: Heat): THREE.MeshStandardMaterial {
  const t = paint(`ball${kind}${h.join()}`, 256, (x, R) => {
    x.fillStyle = css(kind === "void" ? shade(h[2], 0.25) : kind === "storm" ? h[2] : h[1]);
    x.fillRect(0, 0, 256, 256);
    x.lineCap = "round";
    const wrap = (f: (o: number) => void) => { for (const o of [-256, 0, 256]) f(o); };
    for (let i = 0; i < 120; i++) {
      // Clouds of it, drawn out around the ball.
      const cx = R(0, 256), y = R(0, 256), l = R(16, 70), e = R(-8, 8), c = kind === "void" ? (R() < 0.25 ? h[2] : shade(h[2], 0.12)) : R() < 0.35 ? mix(h[0], h[1], R()) : mix(h[1], h[2], R(0.2, 1));
      x.globalAlpha = R(0.2, 0.6);
      x.strokeStyle = css(c);
      x.lineWidth = R(5, 18);
      wrap((o) => { x.beginPath(); x.moveTo(cx + o, y); x.quadraticCurveTo(cx + o + l * 0.5, y - l * 0.35, cx + o + l, y + e); x.stroke(); });
    }
    if (kind === "storm" || kind === "void") for (let i = 0; i < 9; i++) {
      let px = R(0, 256), py = R(20, 236);
      const pts: [number, number][] = [[px, py]];
      for (let j = 0; j < 7; j++) { px += R(-26, 26); py += R(6, 26) * (i % 2 ? 1 : -1); pts.push([px, py]); }
      for (const [w, c] of [[9, h[1]], [3.5, mix(h[0], 0xffffff, 0.5)]] as const) { x.strokeStyle = css(c); x.lineWidth = w; x.globalAlpha = w > 5 ? 0.5 : 1; wrap((o) => { x.beginPath(); pts.forEach(([a, b]) => x.lineTo(a + o, b)); x.stroke(); }); }
    }
  });
  return material(k, `ball${kind}${h.join()}`, () => new THREE.MeshStandardMaterial({ map: t, color: t ? 0xb0b0b0 : h[1], emissive: t ? 0xffffff : h[1], emissiveMap: t, emissiveIntensity: kind === "void" ? 0.55 : 0.7, roughness: 0.7 }));
}
/** A ball of power. */
export function ball(k: Kit, p: THREE.Object3D, at: V3, r: number, kind: Power, h: Heat): THREE.Mesh {
  return k.put(p, keep("ball", () => new THREE.SphereGeometry(1, 14, 9)), charged(k, kind, h), at, [0.4, 0, 0.3], r);
}

/** Rays that stand off in all directions. */
export function rays(k: Kit, p: THREE.Object3D, r: number, len: number, w: number, c: number, n = 12, odd = 0.5): void {
  const m = k.glow(c, 1.1), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const u = Math.asin(1 - (2 * (i + 0.5)) / n), a = i * 2.4, d = new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)), l = len * (i % 2 ? odd : 1);
    const e = k.put(p, cone(1, 1, 4), m, d.clone().multiplyScalar(r + l / 2).toArray(), [0, 0, 0], [w, l, w]);
    e.quaternion.setFromUnitVectors(up, d);
    e.userData.detached = true;
  }
}

/** Lightning that jumps off a ball, as thick, angular bolts. */
export function bolts(k: Kit, p: THREE.Object3D, r: number, len: number, c: number, n = 7): void {
  const m = k.glow(mix(c, 0xffffff, 0.7), 1.4), up = new THREE.Vector3(0, 1, 0);
  k.hard(() => {
    for (let i = 0; i < n; i++) {
      const u = Math.asin(1 - (2 * (i + 0.5)) / n), a = i * 2.4, d: V3 = [Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)];
      let q = d.map((v) => v * r * 0.9) as V3;
      for (let j = 1; j <= 4; j++) {
        const e = d.map((v, x) => v * (r + (len * j) / 4) + (j < 4 ? Math.sin(i * 7 + j * 5 + x * 3) * len * 0.22 : 0)) as V3, mid = q.map((v, x) => (v + e[x]) / 2) as V3, D = new THREE.Vector3(...e).sub(new THREE.Vector3(...q)), L = D.length(), w = 0.032 * (1.15 - j * 0.22);
        const s = k.put(p, octa(1), m, mid, [0, 0, 0], [w, L * 0.62, w * 0.6]);
        s.quaternion.setFromUnitVectors(up, D.normalize());
        s.userData.detached = true;
        q = e;
      }
    }
  });
}
