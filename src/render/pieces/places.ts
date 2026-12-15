// Models for what belongs to a floor's past and to those who live there (game/folk.ts, game/habits.ts): fires, grindstones, pews, mine
// carts, wrapped prey, and the large sights.
import * as THREE from "three";
import { TILE } from "../../constants";
import type { Piece } from "../../game/setpieces";
import { type Build, DARK, IRON, STONE, V, WOOD, along, ball, box, cyl, geo, glow, glowMat, mat, mesh, torus, tube } from "../piecekit";

const rnd = (seed: number) => { let s = (seed * 7919 + 13) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const stoneBit = () => geo("stonebit", () => new THREE.IcosahedronGeometry(0.5, 0));

/** A hole in the floor: worked out for each point of a flat disc, as if one looked down past its edge. */
const pit = (r: number) => new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uR: { value: r } },
  vertexShader: `varying vec3 vP; varying vec3 vE;
void main() { vP = position; vE = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec3 vP; varying vec3 vE; uniform float uT, uR;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vP - vE);
  if (d.y > -0.02) discard;
  vec3 col = vec3(0.0);
  // The side of it: where the line of sight meets the wall of the shaft.
  float a = dot(d.xz, d.xz), b = dot(vP.xz, d.xz), c = dot(vP.xz, vP.xz) - uR * uR;
  float t = (-b + sqrt(max(0.0, b * b - a * c))) / max(a, 1e-5), deep = -d.y * t;
  vec3 w = vP + d * t;
  float seam = h(floor(vec2(atan(w.z, w.x) * 4.0, deep * 1.3)));
  col += vec3(0.16, 0.15, 0.17) * (0.5 + 0.5 * seam) * exp(-deep * 0.55);
  // And if it passes the bottom of that, the dark, with lights at three depths.
  if (deep > 3.2) for (int i = 0; i < 3; i++) {
    float D = 9.0 + float(i) * 9.0;
    vec2 p = (vP + d * (D / -d.y)).xz * (0.42 - float(i) * 0.08), g = floor(p);
    float r = h(g + float(i) * 17.0);
    if (r < 0.42) {
      vec2 at = g + 0.5 + 0.3 * vec2(sin(uT * (0.1 + r) + r * 40.0), cos(uT * (0.13 + r) + r * 70.0));
      float s = length(p - at);
      col += mix(vec3(1.0, 0.62, 0.25), vec3(0.5, 0.8, 1.0), step(0.3, r)) * (exp(-s * s * 160.0) + 0.16 * exp(-s * s * 14.0)) * (1.0 - float(i) * 0.25) * (0.85 + 0.15 * sin(uT * 3.0 + r * 90.0));
    }
  }
  gl_FragColor = vec4(col, 1.0);
}`,
});

const LANDMARK: Record<string, Build> = {
  colossus(pc, _ctx, g) {
    const R = rnd(pc.x * 91 + pc.y), m = mat(0x86837a), d = mat(0x6a675f), dark = mat(0x35332f), moss = mat(0x55663c), head = new THREE.Group();
    const skull = mesh(geo("colossus", () => {
      const s = new THREE.IcosahedronGeometry(1.5, 2), p = s.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = y < -0.3 ? 1 - (-0.3 - y) * 0.22 : 1;
        // A jaw, a flat back, and a piece broken out of the crown.
        p.setXYZ(i, x * 0.82 * k, y * 1.15 + (x > 0.5 && y > 0.7 ? -0.55 : 0), Math.max(-0.9, z) * 0.95);
      }
      return s;
    }), m);
    head.add(skull, mesh(box(1.9, 0.26, 0.4), m, 0, 0.5, 1.2, 0.1), mesh(box(0.34, 0.85, 0.5), m, 0, 0.1, 1.38, -0.18), mesh(box(0.9, 0.12, 0.2), d, 0, -0.62, 1.22), mesh(box(0.8, 0.16, 0.2), m, 0, -0.78, 1.2));
    for (const s of [-1, 1]) {
      head.add(mesh(box(0.52, 0.2, 0.12), dark, s * 0.5, 0.26, 1.24), mesh(box(0.5, 0.1, 0.14), m, s * 0.5, 0.32, 1.27), mesh(box(0.16, 0.6, 0.4), m, s * 1.22, 0.05, 0.1));
      head.add(mesh(box(0.2, 1.1, 0.5), d, s * 1.1, 0.9, 0.3, 0, 0, s * 0.35));
    }
    head.add(mesh(box(2.2, 0.3, 1.9), d, 0, 1.05, 0.1, -0.06));
    for (let i = 0; i < 6; i++) { const b = mesh(stoneBit(), moss, (R() - 0.5) * 2, 0.9 + R() * 0.4, (R() - 0.3) * 1.4); b.scale.set(0.7, 0.2, 0.6); head.add(b); }
    head.position.set(0.2, 1.15, -0.2);
    head.rotation.set(-0.32, 0.25, 0.3);
    g.add(head);
    // Its hand, reaching out of the floor, and what broke off.
    const hand = new THREE.Group();
    hand.add(mesh(box(0.8, 0.8, 0.34), m, 0, 0.35, 0));
    for (let i = 0; i < 4; i++) { const long = i === 1 ? 0.25 : 0.6; hand.add(mesh(cyl(0.085, 0.1, long, 6), m, -0.3 + i * 0.2, 0.74 + long / 2, 0.06, 0.35)); }
    hand.add(mesh(cyl(0.09, 0.11, 0.5, 6), m, 0.5, 0.5, 0.08, 0.2, 0, -0.9));
    hand.position.set(-1.9, 0, 1.6);
    hand.rotation.set(-0.15, 0.7, 0.1);
    g.add(hand);
    for (let i = 0; i < 16; i++) { const a = R() * 6.3, r = 1.7 + R() * 1.1, s = 0.15 + R() ** 2 * 0.55, b = mesh(stoneBit(), i % 3 ? m : d, Math.cos(a) * r, s * 0.25, Math.sin(a) * r, R() * 3, R() * 3, 0); b.scale.set(s, s * 0.7, s * 0.9); g.add(b); }
  },
  titan(pc, _ctx, g) {
    const R = rnd(pc.x * 37 + pc.y), b = mat(0xc4b898), d = mat(0x9a8e70), iron = mat(0x3a3634, { metal: true }), hollow = mat(0x1a1512);
    for (let i = 0; i < 12; i++) g.add(mesh(box(0.3, 0.26, 0.3), i % 2 ? b : d, Math.sin(i * 0.5) * 0.1, 0.22, 2.0 - i * 0.4));
    // Ribs, some of them broken short.
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const z = 1.1 - i * 0.46, w = 1.25 - Math.abs(i - 2) * 0.12, h = 1.95 - Math.abs(i - 2) * 0.2, short = R() < 0.25;
      g.add(tube(short ? [V(0, 0.25, z), V(s * w * 0.8, 0.35, z), V(s * w, h * 0.5, z - 0.06)] : [V(0, 0.25, z), V(s * w * 0.85, 0.35, z), V(s * w * 1.1, h * 0.6, z - 0.08), V(s * w * 0.75, h, z - 0.12), V(s * w * 0.25, h * 1.02, z - 0.1)], 0.075, i % 2 ? b : d, 9));
    }
    const head = new THREE.Group();
    const cran = mesh(ball(0.62, 9), b, 0, 0, 0);
    cran.scale.set(0.85, 0.8, 1.1);
    head.add(cran, mesh(box(0.78, 0.36, 0.8), b, 0, -0.22, 0.62), mesh(box(0.66, 0.14, 0.9), d, 0, -0.55, 0.55, 0.12));
    for (const s of [-1, 1]) {
      head.add(mesh(ball(0.17, 7), hollow, s * 0.27, 0.02, 0.52), along(mesh(cyl(0.02, 0.13, 1.1, 7), d), V(s * 0.4, 0.3, -0.1), V(s * 1.0, 0.85, -0.5)));
      for (let i = 0; i < 4; i++) head.add(mesh(geo("fang", () => new THREE.ConeGeometry(0.05, 0.2, 5)), b, s * 0.33, -0.44, 0.45 + i * 0.16, Math.PI));
    }
    head.position.set(0.1, 0.62, 2.5);
    head.rotation.set(0.1, 0.35, 0.16);
    g.add(head);
    // An iron collar, and chains from it to rings in the floor; one has snapped.
    g.add(mesh(torus(0.5, 0.07), iron, 0, 0.45, 1.75));
    const chain = (a: THREE.Vector3, c: THREE.Vector3, n: number, cut: boolean) => {
      for (let i = 0; i < (cut ? n * 0.55 : n); i++) {
        const k = i / (n - 1), p = a.clone().lerp(c, k);
        p.y = Math.max(0.07, p.y - Math.sin(Math.PI * k) * 0.35);
        const o = mesh(torus(0.11, 0.032), iron, p.x, p.y, p.z, Math.PI / 2, i % 2 ? 0.7 : -0.7, Math.atan2(c.x - a.x, c.z - a.z));
        g.add(o);
      }
      g.add(mesh(torus(0.17, 0.045), iron, c.x, 0.12, c.z), mesh(box(0.42, 0.06, 0.42), iron, c.x, 0.03, c.z));
    };
    chain(V(-0.4, 0.5, 1.8), V(-2.2, 0.1, 2.2), 12, false);
    chain(V(0.5, 0.5, 1.7), V(2.3, 0.1, 1.2), 12, true);
    chain(V(-1.1, 1.0, -0.3), V(-2.3, 0.1, -1.4), 10, false);
    chain(V(1.1, 1.0, -0.6), V(2.2, 0.1, -1.8), 10, false);
  },
  chasm(pc, ctx, g) {
    const R = rnd(pc.x * 53 + pc.y), r = 2.35, m = ctx.track(pit(r)), disc = new THREE.Mesh(ctx.track(new THREE.CircleGeometry(r, 26).rotateX(-Math.PI / 2)), m);
    disc.position.y = 0.05;
    g.add(disc);
    const a1 = mat(0x56524c), a2 = mat(0x3e3b37);
    for (let i = 0; i < 38; i++) {
      const a = (i / 38) * Math.PI * 2 + R() * 0.1, s = 0.35 + R() * 0.4, b = mesh(stoneBit(), i % 2 ? a1 : a2, Math.cos(a) * (r + 0.02 + R() * 0.15), 0.03, Math.sin(a) * (r + 0.02 + R() * 0.15), R() * 0.4, a + R(), R() * 0.4);
      b.scale.set(s, s * 0.45, s * 0.85);
      g.add(b);
    }
    // What was left of a railing.
    const w = mat(WOOD);
    for (const [a, tilt] of [[0.4, 0.1], [0.85, -0.2], [1.3, 0.55]]) g.add(mesh(cyl(0.05, 0.06, 0.95, 5), w, Math.cos(a) * 2.75, 0.45, Math.sin(a) * 2.75, tilt, 0, tilt * 0.6));
    g.add(along(mesh(cyl(0.035, 0.035, 1.2, 5), w), V(Math.cos(0.4) * 2.75, 0.85, Math.sin(0.4) * 2.75), V(Math.cos(0.85) * 2.75, 0.8, Math.sin(0.85) * 2.75)));
    const up = glow(0xffa860, 3.6, 0.1);
    up.position.y = 0.5;
    g.add(up);
    return (t) => { m.uniforms.uT.value = t; };
  },
};

const fire = (g: THREE.Group, size: number): ((t: number) => void) => {
  const flames = [0, 1, 2, 3].map((i) => {
    const f = mesh(geo("campflame", () => new THREE.ConeGeometry(0.12, 0.5, 5).translate(0, 0.25, 0)), glowMat(i % 2 ? 0xff7020 : 0xffc050, 0.75), Math.sin(i * 1.7) * 0.1 * size, 0.1, Math.cos(i * 1.7) * 0.1 * size);
    g.add(f);
    return f;
  });
  const h = glow(0xff9040, 3.4 * size, 0.55);
  h.position.y = 0.4;
  g.add(h);
  return (t) => {
    flames.forEach((f, i) => { const k = Math.sin(t * (9 + i * 2.3) + i * 2) * 0.22; f.scale.set(size * (1 - k * 0.4), size * (1 + k), size * (1 - k * 0.4)); f.rotation.z = Math.sin(t * 5 + i) * 0.12; });
    h.material.opacity = 0.5 + Math.sin(t * 8) * 0.04 + Math.sin(t * 13.7) * 0.05;
  };
};

export const MODELS: Partial<Record<Piece["kind"], Build>> = {
  landmark(pc, ctx, g) { return LANDMARK[String(pc.s.w)]?.(pc, ctx, g); },

  campfire(pc, _ctx, g) {
    const R = rnd(pc.x + pc.y * 5), stone = mat(STONE), log = mat(0x3a2818);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283, s = 0.2 + R() * 0.1, b = mesh(stoneBit(), stone, Math.sin(a) * 0.46, s * 0.3, Math.cos(a) * 0.46, 0, a, 0); b.scale.setScalar(s); g.add(b); }
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + 0.3; g.add(along(mesh(cyl(0.045, 0.055, 0.6, 5), log), V(Math.sin(a) * 0.34, 0.05, Math.cos(a) * 0.34), V(-Math.sin(a) * 0.04, 0.3, -Math.cos(a) * 0.04))); }
    return fire(g, 1);
  },

  grindstone(pc, _ctx, g) {
    const wood = mat(WOOD), stone = mat(0x8a867c), iron = mat(IRON, { metal: true });
    for (const s of [-1, 1]) {
      g.add(along(mesh(box(0.08, 0.8, 0.08), wood), V(s * 0.2, 0, -0.26), V(s * 0.16, 0.6, 0)), along(mesh(box(0.08, 0.8, 0.08), wood), V(s * 0.2, 0, 0.26), V(s * 0.16, 0.6, 0)));
      g.add(mesh(box(0.07, 0.07, 0.5), wood, s * 0.2, 0.18, 0));
    }
    const wheel = mesh(cyl(0.32, 0.32, 0.13, 14), stone, 0, 0.6, 0, 0, 0, Math.PI / 2), crank = new THREE.Group();
    crank.add(mesh(cyl(0.025, 0.025, 0.56, 6), iron, 0, 0, 0, 0, 0, Math.PI / 2), mesh(box(0.03, 0.2, 0.04), iron, 0.28, -0.09, 0), mesh(cyl(0.025, 0.025, 0.14, 6), wood, 0.34, -0.18, 0, 0, 0, Math.PI / 2));
    crank.position.y = 0.6;
    g.add(wheel, crank);
    const sparks = Array.from({ length: 7 }, (_, i) => { const s = mesh(box(0.018, 0.018, 0.05), glowMat(i % 2 ? 0xffd070 : 0xff9030, 0.95), 0, 0, 0); s.visible = false; g.add(s); return s; });
    return (t) => {
      const on = !!Number(pc.s.on), held = on && Math.sin(t * 0.9) > -0.35;
      if (on) { wheel.rotation.x = t * 5; crank.rotation.x = t * 5; }
      // They fly off the top while the blade is held to it.
      sparks.forEach((s, i) => {
        const k = (t * 2.6 + i / sparks.length) % 1, w = Math.sin(i * 12.9 + Math.floor(t * 2.6 + i / sparks.length) * 4.1);
        s.visible = held;
        s.position.set(w * 0.16, 0.9 + k * 0.5 - k * k * 1.2, 0.1 + k * (0.75 + w * 0.2));
        s.rotation.x = k * 1.5 - 0.4;
      });
    };
  },

  pew(pc, _ctx, g) {
    // One in three has fallen on its back.
    const wood = mat(0x4a3220), edge = mat(0x5c402a), p = new THREE.Group();
    p.add(mesh(box(1.7, 0.07, 0.42), edge, 0, 0.46, 0), mesh(box(1.7, 0.62, 0.06), wood, 0, 0.78, -0.2, -0.1), mesh(box(1.74, 0.07, 0.09), edge, 0, 1.1, -0.235));
    for (const s of [-1, 1]) p.add(mesh(box(0.08, 0.9, 0.46), wood, s * 0.85, 0.45, 0));
    if ((pc.x * 3 + pc.y) % 3 === 0) { p.rotation.x = -Math.PI / 2 + 0.06; p.position.set(0.1, 0.24, 0.5); p.rotation.y = 0.12; }
    g.add(p);
  },

  cart(pc, _ctx, g) {
    const iron = mat(IRON, { metal: true }), wood = mat(WOOD), ore = mat(0x5a564e), gold = mat(0xb08a30, { metal: true }), R = rnd(pc.x * 3 + pc.y);
    // Rails, the last of them bent up where the roof came down on it.
    for (const s of [-1, 1]) g.add(mesh(box(0.05, 0.06, TILE * 1.25), iron, s * 0.3, 0.05, 0.1), mesh(box(0.05, 0.06, 0.5), iron, s * 0.3, 0.14, -1.32, 0.45));
    for (let i = 0; i < 5; i++) g.add(mesh(box(0.9, 0.05, 0.14), wood, 0, 0.02, -0.95 + i * 0.5, 0, R() * 0.14));
    const c = new THREE.Group();
    c.add(mesh(box(0.72, 0.05, 1.0), iron, 0, 0.3, 0));
    for (const s of [-1, 1]) c.add(mesh(box(0.05, 0.46, 1.05), wood, s * 0.38, 0.54, 0, 0, 0, s * -0.12), mesh(box(0.8, 0.46, 0.05), wood, 0, 0.54, s * 0.5, s * 0.1), mesh(box(0.86, 0.05, 0.06), iron, 0, 0.76, s * 0.53));
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) c.add(mesh(cyl(0.15, 0.15, 0.06, 10), iron, x * 0.32, 0.17, z * 0.32, 0, 0, Math.PI / 2));
    for (let i = 0; i < 11; i++) { const s = 0.2 + R() * 0.2, b = mesh(stoneBit(), i % 5 === 0 ? gold : ore, (R() - 0.5) * 0.5, 0.66 + R() * 0.12, (R() - 0.5) * 0.75, R() * 3, R() * 3, 0); b.scale.setScalar(s); c.add(b); }
    c.rotation.z = 0.08;
    g.add(c);
    for (let i = 0; i < 7; i++) { const s = 0.3 + R() * 0.5, b = mesh(stoneBit(), ore, (R() - 0.5) * 1.5, s * 0.25, -1.1 - R() * 0.4, R(), R() * 3, R()); b.scale.set(s, s * 0.7, s); g.add(b); }
  },

  /** Tin bowls in rows, so many that they can be counted. */
  dishes(pc, _ctx, g) {
    const tin = mat(0x8a8c90, { metal: true }), dark = mat(0x3a3836), n = Number(pc.s.n ?? 1), across = Math.min(n, n > 6 ? 5 : 3), R = rnd(pc.x * 7 + pc.y);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / across), x = ((i % across) - (Math.min(across, n - row * across) - 1) / 2) * 0.27 + (R() - 0.5) * 0.04, z = (row - (Math.ceil(n / across) - 1) / 2) * 0.27 + (R() - 0.5) * 0.04;
      g.add(mesh(cyl(0.105, 0.06, 0.06, 9), tin, x, 0.035, z), mesh(cyl(0.085, 0.085, 0.008, 9), dark, x, 0.063, z));
    }
  },

  cocoon(pc, _ctx, g) {
    const silk = mat(0xc8c8cc), thread = mat(0xe0e0e6), w = new THREE.Group(), body = mesh(ball(0.3, 8), silk, 0, 0.26, 0);
    body.scale.set(0.95, 0.85, 2.1);
    w.add(body);
    for (let i = 0; i < 7; i++) w.add(mesh(torus(0.29 - Math.abs(i - 3) * 0.035, 0.014), thread, 0, 0.26, -0.48 + i * 0.16, 0, (i % 2 ? 1 : -1) * 0.25, 0));
    w.add(mesh(box(0.1, 0.05, 0.16), mat(DARK), 0.12, 0.32, 0.6));
    for (let i = 0; i < 6; i++) { const a = i * 1.05; w.add(along(mesh(cyl(0.006, 0.006, 1, 3), thread), V(Math.sin(a) * 0.15, 0.3, Math.cos(a) * 0.4), V(Math.sin(a) * 0.95, 0.02, Math.cos(a) * 1.1))); }
    g.add(w);
    // Something in there isn't quite dead yet.
    return (t) => { const k = Math.max(0, Math.sin(t * 0.7 + pc.x) - 0.9) * 10; body.rotation.z = Math.sin(t * 22) * 0.07 * k; body.position.x = Math.sin(t * 19) * 0.015 * k; };
  },
};
