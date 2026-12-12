// Models of set pieces (see ../pieceview.ts): these take the place of the plain ones there.
// The workings of puzzles: seals, plates, gauges, candles, braziers, mirrors, bells, levers, dials, valves and the like.
import * as THREE from "three";
import { TILE, WALL_HEIGHT } from "../../constants";
import { F } from "../../dungeon/feature";
import type { Piece } from "../../game/setpieces";
import { beam } from "../../game/setpieces";
import { CONSTELLATIONS } from "../../game/mysteries";
import { type Build, STONE, WOOD, IRON, BRASS, RUST, LEATHER, ball, box, cyl, drawing, geo, glow, glowMat, mat, mesh, torus, tube, V } from "../piecekit";

// ------------------------------------------------ shapes of our own (keys start "mx" so they don't meet anyone else's)

/** A box with its edges taken off: worn stone, a planed beam. */
function chamf(w: number, h: number, d: number, b = 0.02): THREE.BufferGeometry {
  return geo(`mxch${w},${h},${d},${b}`, () => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + b, -h / 2 + b); s.lineTo(w / 2 - b, -h / 2 + b); s.lineTo(w / 2 - b, h / 2 - b); s.lineTo(-w / 2 + b, h / 2 - b); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -(d - 2 * b) / 2);
    return g;
  });
}
/** A shape turned on a lathe: [radius, height] from the bottom up. */
function lathe(key: string, pts: number[][], n = 10): THREE.BufferGeometry {
  return geo(`mxl${key}`, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n));
}
const rock = (r: number) => geo(`mxrock${r}`, () => new THREE.DodecahedronGeometry(r, 0));
/** A rivet or bolt head. */
const stud = (r: number) => ball(r, 6);
/** A flame's tongue, from its foot up: scaled about its foot. */
const tongue = () => lathe("tongue", [[0, 0], [0.06, 0.07], [0.075, 0.16], [0.05, 0.3], [0.02, 0.42], [0, 0.5]], 5);

/** A bell, hollow, with its bands and a flared lip: the crown at y = r*1.35, the mouth at 0. */
function bellShape(r: number): THREE.BufferGeometry {
  return lathe(`bell${r}`, [
    [0, r * 1.35], [r * 0.42, r * 1.33], [r * 0.52, r * 1.25], [r * 0.56, r * 1.12], [r * 0.6, r * 1.1], [r * 0.6, r * 1.04],
    [r * 0.66, r * 0.8], [r * 0.74, r * 0.52], [r * 0.84, r * 0.3], [r * 0.9, r * 0.24], [r * 0.93, r * 0.18], [r * 1.0, r * 0.12],
    [r * 1.08, r * 0.03], [r * 1.06, 0], [r * 0.9, r * 0.03], [r * 0.78, r * 0.25], [r * 0.6, r * 0.65], [r * 0.5, r * 1.15], [0, r * 1.22],
  ], 14);
}

/** A ring of studs round the z axis, at radius r. */
function studRing(g: THREE.Object3D, n: number, r: number, size: number, m: THREE.Material, y: number, z: number, from = 0): void {
  for (let i = 0; i < n; i++) { const a = from + (i / n) * Math.PI * 2; g.add(mesh(stud(size), m, Math.sin(a) * r, y + Math.cos(a) * r, z)); }
}

let glass: THREE.Material | undefined;

export const MODELS: Partial<Record<Piece["kind"], Build>> = {
  seal(pc, ctx, g) {
    // A carved stone door between stepped jambs, under a lintel with a keystone; the glyph on a raised round boss.
    const slabM = mat(0x7e786e), frameM = mat(0x5e584f), edge = mat(0x6c665c), groove = mat(0x2e2a25), iron = mat(0x3a3632, { metal: true });
    g.add(mesh(chamf(1.62, 2.62, 0.1, 0.03), slabM, 0, 1.31, 0.05));
    // A raised frame round the face of the door, and a lower panel cut with two grooves.
    g.add(mesh(chamf(1.62, 0.14, 0.06, 0.02), edge, 0, 2.55, 0.11), mesh(chamf(1.62, 0.14, 0.06, 0.02), edge, 0, 0.07, 0.11));
    for (const x of [-1, 1]) g.add(mesh(chamf(0.14, 2.4, 0.06, 0.02), edge, x * 0.74, 1.31, 0.11));
    g.add(mesh(chamf(1.34, 0.1, 0.05, 0.02), edge, 0, 1.38, 0.11));
    for (const y of [0.45, 0.85]) g.add(mesh(box(1.2, 0.025, 0.02), groove, 0, y, 0.105));
    // Jambs, stepped, with a foot and a capital each.
    for (const x of [-1, 1]) {
      g.add(mesh(chamf(0.26, 2.72, 0.2, 0.025), frameM, x * 0.93, 1.36, 0.1));
      g.add(mesh(chamf(0.16, 2.5, 0.08, 0.02), edge, x * 0.93, 1.36, 0.22));
      g.add(mesh(chamf(0.34, 0.22, 0.3, 0.03), frameM, x * 0.93, 0.11, 0.15));
      g.add(mesh(chamf(0.34, 0.12, 0.3, 0.03), frameM, x * 0.93, 2.62, 0.15));
    }
    // The lintel, a moulding under it and a keystone standing out of it.
    g.add(mesh(chamf(2.2, 0.26, 0.28, 0.04), frameM, 0, 2.83, 0.14));
    g.add(mesh(chamf(1.9, 0.06, 0.32, 0.02), edge, 0, 2.68, 0.16));
    const key = geo("mxkeystone", () => {
      const s = new THREE.Shape();
      s.moveTo(-0.12, -0.16); s.lineTo(0.12, -0.16); s.lineTo(0.18, 0.16); s.lineTo(-0.18, 0.16); s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
    });
    g.add(mesh(key, edge, 0, 2.8, 0.02));
    // Iron pins along the lintel.
    for (const x of [-0.75, -0.45, 0.45, 0.75]) g.add(mesh(stud(0.025), iron, x, 2.83, 0.29));
    // The round boss the glyph is cut into, with a rim.
    g.add(mesh(cyl(0.5, 0.52, 0.06, 20), edge, 0, 1.9, 0.13, Math.PI / 2));
    g.add(mesh(torus(0.48, 0.028), frameM, 0, 1.9, 0.16));
    // Wear: a crack running up from the foot, chips knocked off the edges and lying below.
    const crackPts = [[0.55, 0.14], [0.48, 0.32], [0.52, 0.5], [0.4, 0.66], [0.43, 0.8]];
    for (let i = 0; i + 1 < crackPts.length; i++) {
      const [ax, ay] = crackPts[i], [bx, by] = crackPts[i + 1];
      g.add(along(mesh(box(0.018, 1, 0.012), groove), V(ax, ay, 0.104), V(bx, by, 0.104), Math.hypot(bx - ax, by - ay)));
    }
    for (const [x, z, r, s] of [[-0.62, 0.35, 0.07, 0.6], [0.78, 0.42, 0.05, 0.7], [-0.3, 0.3, 0.04, 0.5]]) {
      const c = mesh(rock(r), frameM, x, r * s, z, x * 3, x * 5, 0);
      c.scale.y = s;
      g.add(c);
    }
    const emblem = drawing(ctx, 0.9, 0.9, 128, (c, W, H) => {
      c.strokeStyle = "rgba(40,34,28,0.9)"; c.lineWidth = 6;
      c.beginPath(); c.arc(W / 2, H / 2, W * 0.42, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 5;
      const k = String(pc.s.glyph);
      c.beginPath();
      if (k === "scales") { c.moveTo(W / 2, 25); c.lineTo(W / 2, 100); c.moveTo(30, 45); c.lineTo(98, 45); c.moveTo(30, 45); c.lineTo(22, 70); c.lineTo(40, 70); c.closePath(); c.moveTo(98, 45); c.lineTo(88, 70); c.lineTo(106, 70); c.closePath(); }
      else if (k === "ear") { c.arc(68, 60, 22, Math.PI * 0.9, Math.PI * 2.4); c.moveTo(66, 80); c.quadraticCurveTo(60, 98, 74, 96); }
      else if (k === "eye") { c.moveTo(24, 64); c.quadraticCurveTo(64, 26, 104, 64); c.quadraticCurveTo(64, 102, 24, 64); c.moveTo(78, 64); c.arc(64, 64, 14, 0, Math.PI * 2); }
      else if (k === "sun") { c.moveTo(78, 64); c.arc(64, 64, 14, 0, Math.PI * 2); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; c.moveTo(64 + Math.cos(a) * 22, 64 + Math.sin(a) * 22); c.lineTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40); } }
      else if (k === "hand") { c.moveTo(48, 100); c.lineTo(46, 52); c.moveTo(58, 100); c.lineTo(58, 36); c.moveTo(70, 100); c.lineTo(72, 38); c.moveTo(82, 100); c.lineTo(84, 50); c.moveTo(44, 100); c.lineTo(86, 100); }
      else if (k === "notes") { for (const [x, y] of [[36, 76], [54, 52], [72, 66], [90, 44]]) { c.moveTo(x + 7, y); c.arc(x, y, 7, 0, Math.PI * 2); } }
      else if (k === "hands") { c.moveTo(28, 90); c.lineTo(28, 40); c.moveTo(100, 90); c.lineTo(100, 40); c.moveTo(28, 64); c.lineTo(100, 64); }
      else if (k === "dial") { c.moveTo(64, 64); c.lineTo(64, 28); c.moveTo(64, 64); c.lineTo(92, 78); }
      else if (k === "wave") { for (const y of [50, 70, 90]) { c.moveTo(24, y); c.quadraticCurveTo(44, y - 12, 64, y); c.quadraticCurveTo(84, y + 12, 104, y); } }
      else if (k === "stars") { for (const r of [16, 28, 40]) { c.moveTo(64 + r, 64); c.arc(64, 64, r, 0, Math.PI * 2); } }
      else { c.moveTo(44, 100); c.lineTo(44, 40); c.quadraticCurveTo(64, 20, 84, 40); c.lineTo(84, 100); }
      c.stroke();
    });
    emblem.position.set(0, 1.9, 0.165);
    g.add(emblem);
    let word: THREE.Mesh | undefined;
    const cell = ctx.level.idx(pc.x, pc.y);
    return (t) => {
      g.visible = ctx.level.feat[cell] !== F.FLOOR;
      if (pc.s.word && !word && !pc.s.done) {
        word = drawing(ctx, 1.5, 0.45, 256, (c, W, H) => { c.font = "bold 60px serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.shadowColor = "#6fd0ff"; c.shadowBlur = 18; c.fillStyle = "#bfefff"; c.fillText(String(pc.s.word).toUpperCase(), W / 2, H / 2); }, { glow: true });
        word.position.set(0, 1.1, 0.16);
        g.add(word);
      }
      if (word) (word.material as THREE.MeshBasicMaterial).opacity = 0.7 + Math.sin(t * 3) * 0.25;
    };
  },

  plate(pc, ctx, g) {
    // A stone plate sunk in a frame of kerbstones, worn smooth in the middle, iron at its corners.
    const kerb = mat(0x5a544b), dark = mat(0x1e1a16), iron = mat(0x3a3632, { metal: true });
    g.add(mesh(box(1.34, 0.02, 1.34), dark, 0, 0.0, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2, k = mesh(chamf(1.56, 0.07, 0.12, 0.025), kerb, Math.sin(a) * 0.72, 0.025, Math.cos(a) * 0.72, 0, a, 0);
      g.add(k);
    }
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(mesh(chamf(0.14, 0.08, 0.14, 0.025), mat(0x4e4840), x * 0.72, 0.03, z * 0.72));
    const p = new THREE.Group();
    p.add(mesh(chamf(1.28, 1.28, 0.1, 0.03), mat(0x7a7268), 0, 0, 0, Math.PI / 2));
    p.add(mesh(chamf(0.86, 0.86, 0.012, 0.004), mat(0x8a8276), 0, 0.052, 0, Math.PI / 2));
    // A groove cut round the worn middle, and iron angles bolted over the corners.
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; p.add(mesh(box(0.98, 0.006, 0.03), dark, Math.sin(a) * 0.48, 0.051, Math.cos(a) * 0.48, 0, a, 0)); }
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      p.add(mesh(box(0.26, 0.014, 0.07), iron, x * 0.5, 0.053, z * 0.6), mesh(box(0.07, 0.014, 0.26), iron, x * 0.6, 0.053, z * 0.5));
      p.add(mesh(stud(0.024), iron, x * 0.6, 0.06, z * 0.6), mesh(stud(0.018), iron, x * 0.45, 0.06, z * 0.6), mesh(stud(0.018), iron, x * 0.6, 0.06, z * 0.45));
    }
    // A crack or two over its face.
    p.add(mesh(box(0.4, 0.004, 0.015), dark, 0.25, 0.051, -0.3, 0, 0.5, 0), mesh(box(0.25, 0.004, 0.015), dark, -0.35, 0.051, 0.35, 0, -0.9, 0));
    p.position.y = 0.03;
    g.add(p);
    return () => { p.position.y = 0.03 - 0.06 * Math.min(1, Number(pc.s.w) / Math.max(1, Number(pc.s.need))); };
  },

  gauge(pc, ctx, g) {
    // A brass gauge on an iron bracket bolted to the wall: a stepped rim, a pale face, a needle with a weighted tail.
    const brass = mat(BRASS, { metal: true }), darkBrass = mat(0x7a5a2a, { metal: true }), iron = mat(0x34302c, { metal: true });
    g.add(mesh(chamf(0.62, 1.12, 0.04, 0.015), iron, 0, 1.5, 0.02));
    for (const [x, y] of [[-0.25, 1.0], [0.25, 1.0], [-0.25, 2.0], [0.25, 2.0], [0, 0.98], [0, 2.02]]) g.add(mesh(stud(0.025), iron, x, y, 0.045));
    // A pipe from below, into the back of the case.
    g.add(mesh(cyl(0.035, 0.035, 0.36, 6), darkBrass, 0, 1.1, 0.12), mesh(cyl(0.055, 0.055, 0.05, 6), brass, 0, 1.12, 0.12), mesh(cyl(0.05, 0.05, 0.05, 6), brass, 0, 0.94, 0.12));
    g.add(mesh(cyl(0.035, 0.035, 0.12, 6), darkBrass, 0, 0.92, 0.06, Math.PI / 2));
    // The case: a lathe-turned rim, front to back along z.
    const rim = lathe("gaugerim", [[0, 0], [0.4, 0], [0.44, 0.02], [0.44, 0.07], [0.46, 0.09], [0.43, 0.11], [0.38, 0.105], [0.36, 0.09]], 20);
    g.add(mesh(rim, brass, 0, 1.6, 0.04, Math.PI / 2));
    studRing(g, 8, 0.415, 0.016, darkBrass, 1.6, 0.15, Math.PI / 8);
    g.add(mesh(cyl(0.36, 0.36, 0.02, 20), mat(0xe8dfc8), 0, 1.6, 0.07, Math.PI / 2));
    g.add(mesh(torus(0.355, 0.012), darkBrass, 0, 1.6, 0.085));
    const ang = (r: number) => -2.2 + (4.4 * Math.min(1.4, r)) / 1.4;
    const notch = mesh(box(0.04, 0.12, 0.02), mat(0xb03020), 0, 0, 0.09);
    notch.position.set(Math.sin(ang(1)) * 0.3, 1.6 + Math.cos(ang(1)) * 0.3, 0.09);
    notch.rotation.z = -ang(1);
    const needle = new THREE.Group(), black = mat(0x202020);
    const blade = geo("mxneedle", () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0.31); s.lineTo(0.022, 0.06); s.lineTo(0.014, -0.02); s.lineTo(-0.014, -0.02); s.lineTo(-0.022, 0.06); s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false });
    });
    needle.add(mesh(blade, black, 0, 0, -0.004), mesh(box(0.012, 0.1, 0.008), black, 0, -0.06, 0), mesh(ball(0.025, 6), black, 0, -0.11, 0));
    needle.add(mesh(cyl(0.035, 0.04, 0.03, 8), brass, 0, 0, 0.01, Math.PI / 2));
    needle.position.set(0, 1.6, 0.095);
    // A pane of glass over it all.
    const pane = mesh(geo("mxgpane", () => new THREE.CircleGeometry(0.37, 20)), glowMat(0x8fa8b0, 0.08), 0, 1.6, 0.13);
    g.add(notch, needle, pane);
    let a = ang(0);
    return (_t, dt) => { const want = ang(Number(pc.s.w) / Math.max(1, Number(pc.s.need))); a += (want - a) * Math.min(1, dt * 4); needle.rotation.z = -a; };
  },

  candle(pc, ctx, g) {
    // A tall iron pricket stand on three clawed feet, a dish for the drips, and a fat candle run with wax.
    const iron = mat(IRON, { metal: true }), black = mat(0x2a2724, { metal: true }), wax = mat(0xe6d8b4), oldWax = mat(0xc8b48a);
    g.add(mesh(lathe("cstand", [[0, 0.08], [0.25, 0.1], [0.22, 0.15], [0.12, 0.22], [0.08, 0.3], [0.14, 0.36], [0.08, 0.42], [0.07, 0.62], [0.13, 0.68], [0.07, 0.74], [0.08, 0.84], [0.14, 0.86], [0, 0.87]], 8), iron));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3, s = Math.sin(a), c = Math.cos(a);
      g.add(tube([V(s * 0.16, 0.13, c * 0.16), V(s * 0.28, 0.12, c * 0.28), V(s * 0.35, 0.05, c * 0.35), V(s * 0.38, 0.02, c * 0.38)], 0.035, black, 5));
      for (const k of [-1, 0, 1]) {
        const b = a + k * 0.14;
        g.add(mesh(geo("mxclaw", () => new THREE.ConeGeometry(0.014, 0.07, 4)), black, Math.sin(b) * 0.41, 0.012, Math.cos(b) * 0.41, Math.PI / 2, 0, 0).rotateOnWorldAxis(UPV, b));
      }
    }
    // The dish, its rim turned up, and spikes round it.
    g.add(mesh(lathe("cdish", [[0, 0], [0.18, 0.01], [0.23, 0.05], [0.25, 0.07], [0.23, 0.07], [0.17, 0.03], [0, 0.03]], 12), black, 0, 0.84, 0));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(mesh(geo("mxspike", () => new THREE.ConeGeometry(0.012, 0.08, 4)), black, Math.sin(a) * 0.24, 0.94, Math.cos(a) * 0.24)); }
    // A pool of old wax in the dish, the candle, a melted lip round its top, and runs down its side.
    const pool = mesh(cyl(0.16, 0.18, 0.03, 9), oldWax, 0.01, 0.88, 0);
    pool.scale.set(1, 1, 0.85);
    g.add(pool);
    g.add(mesh(lathe("candle", [[0, 0.88], [0.105, 0.88], [0.1, 1.0], [0.095, 1.2], [0.092, 1.36], [0.1, 1.4], [0.075, 1.41], [0.03, 1.4], [0, 1.39]], 9), wax));
    for (const [a, top, len] of [[0.3, 1.39, 0.22], [1.6, 1.38, 0.38], [2.7, 1.4, 0.14], [3.9, 1.37, 0.3], [5.1, 1.39, 0.5]]) {
      const r = 0.098, x = Math.sin(a) * r, z = Math.cos(a) * r;
      g.add(mesh(cyl(0.016, 0.022, len, 5), oldWax, x, top - len / 2, z));
      g.add(mesh(ball(0.026, 5), oldWax, x * 1.05, top - len, z * 1.05));
    }
    g.add(mesh(cyl(0.006, 0.006, 0.05, 4), mat(0x1a1612), 0, 1.42, 0));
    const flame = mesh(geo("mxflame", () => new THREE.ConeGeometry(0.05, 0.16, 6)), glowMat(0xffc060, 0.95), 0, 1.5, 0), light = glow(0xffb050, 0.9, 0.6);
    const core = mesh(geo("mxcore", () => new THREE.ConeGeometry(0.025, 0.08, 5)), glowMat(0xfff0c0, 0.9), 0, -0.03, 0);
    flame.add(core);
    light.position.y = 1.5;
    g.add(flame, light);
    return (t) => {
      const shake = 1 - Number(pc.s.q);
      flame.position.x = Math.sin(t * 23) * 0.03 * shake;
      flame.rotation.z = Math.sin(t * 17) * 0.5 * shake;
      flame.scale.y = 1 + Math.sin(t * 31) * 0.3 * shake;
      if (pc.s.done) flame.visible = light.visible = false;
    };
  },

  brazier(pc, ctx, g) {
    // A deep iron bowl with a rolled lip and spikes round it, banded and riveted, on three bowed legs ending in claws.
    const iron = mat(IRON, { metal: true }), black = mat(0x2c2926, { metal: true });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      g.add(tube([V(s * 0.3, 0.8, c * 0.3), V(s * 0.36, 0.62, c * 0.36), V(s * 0.3, 0.3, c * 0.3), V(s * 0.38, 0.08, c * 0.38), V(s * 0.46, 0.03, c * 0.46)], 0.035, black, 8));
      g.add(mesh(ball(0.06, 6), black, s * 0.36, 0.62, c * 0.36));
      for (const k of [-1, 0, 1]) {
        const b = a + k * 0.16;
        g.add(mesh(geo("mxbclaw", () => new THREE.ConeGeometry(0.02, 0.11, 4)), black, Math.sin(b) * 0.5, 0.02, Math.cos(b) * 0.5, Math.PI / 2, 0, 0).rotateOnWorldAxis(UPV, b));
      }
    }
    // A ring tying the legs together, low down.
    g.add(mesh(torus(0.33, 0.015), black, 0, 0.3, 0, Math.PI / 2, 0, 0));
    g.add(mesh(lathe("bbowl", [[0, 0.72], [0.18, 0.73], [0.3, 0.78], [0.4, 0.87], [0.46, 0.97], [0.5, 1.02], [0.53, 1.03], [0.52, 1.06], [0.47, 1.05], [0.43, 0.98], [0.36, 0.88], [0.25, 0.81], [0, 0.8]], 12), mat(IRON, { metal: true, side: THREE.DoubleSide })));
    g.add(mesh(torus(0.415, 0.022), black, 0, 0.88, 0, Math.PI / 2, 0, 0));
    studRing2(g, 10, 0.43, 0.022, black, 0.88);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      g.add(mesh(geo("mxbspike", () => new THREE.ConeGeometry(0.025, 0.16, 4)), black, Math.sin(a) * 0.52, 1.11, Math.cos(a) * 0.52, Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35));
    }
    // A heap of coals, and the fire on them.
    const live = mat(0x2a1a12, { emissive: 0x401000 }), dead = mat(0x222222), coals: THREE.Mesh[] = [];
    const heap = mesh(cyl(0.38, 0.4, 0.05, 9), live, 0, 0.95, 0);
    coals.push(heap);
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4, r = 0.08 + (i % 3) * 0.1, c = mesh(rock(0.07 + (i % 2) * 0.02), live, Math.sin(a) * r, 0.99 + (i % 3 === 0 ? 0.03 : 0), Math.cos(a) * r, i, i * 2, 0);
      c.scale.y = 0.7;
      coals.push(c);
    }
    g.add(...coals);
    const fire = new THREE.Group(), light = glow(0xff8030, 2.4, 0.6);
    for (let i = 0; i < 6; i++) {
      const big = i === 5, f = mesh(tongue(), glowMat(i % 2 ? 0xff9030 : 0xffd060, 0.85), big ? 0 : Math.sin(i * 2.4) * 0.18, 0.95, big ? 0 : Math.cos(i * 2.4) * 0.18, 0, i, (i % 2 ? 1 : -1) * 0.12);
      f.scale.set(big ? 2.2 : 1.6, big ? 1.3 : 1, big ? 2.2 : 1.6);
      fire.add(f);
    }
    light.position.y = 1.3;
    g.add(fire, light);
    return (t) => {
      const lit = !!Number(pc.s.lit);
      fire.visible = light.visible = lit;
      for (const c of coals) c.material = lit ? live : dead;
      if (lit) fire.children.forEach((f, i) => { f.scale.y = (i === 5 ? 1.3 : 1) * (0.8 + Math.sin(t * 9 + i * 2) * 0.3); });
    };
  },

  crack(pc, ctx, g) {
    // A jagged split in the rock, light pouring through it, broken stone round its edges and fallen below.
    const split = (w: number, k: string) => geo(`mxsplit${k}`, () => {
      const s = new THREE.Shape(), pts = [[0, 0.5], [0.4, 0.32], [0.2, 0.15], [0.6, -0.02], [0.25, -0.2], [0.45, -0.36], [0, -0.5], [-0.3, -0.3], [-0.15, -0.12], [-0.55, 0.06], [-0.2, 0.2], [-0.45, 0.36]];
      pts.forEach(([x, y], i) => (i ? s.lineTo(x * w, y * 0.95) : s.moveTo(x * w, y * 0.95)));
      s.closePath();
      return new THREE.ShapeGeometry(s);
    });
    const rockM = mat(0x5e584f), darkRock = mat(0x2a2622);
    g.add(mesh(split(0.3, "rim"), darkRock, 0, 1.4, 0.012));
    const light = mesh(split(0.12, "light"), glowMat(0xfff3c0, 0.95), 0, 1.4, 0.02);
    light.scale.y = 0.95;
    g.add(light);
    const halo = glow(0xfff0b0, 1.2, 0.8);
    halo.position.set(0, 1.4, 0.1);
    g.add(halo);
    // Lips of broken rock round the split, and pieces of it at the foot of the wall.
    for (const [x, y, r] of [[0.14, 1.88, 0.08], [-0.14, 1.75, 0.07], [0.17, 1.5, 0.06], [-0.18, 1.38, 0.08], [0.16, 1.15, 0.07], [-0.11, 1.0, 0.06], [0.05, 0.92, 0.05]]) {
      const c = mesh(rock(r), rockM, x, y, 0.01, x * 9, y * 3, 0);
      c.scale.z = 0.6;
      g.add(c);
    }
    for (const [x, z, r] of [[0.1, 0.18, 0.06], [-0.2, 0.24, 0.045], [0.25, 0.3, 0.035], [-0.05, 0.4, 0.03]]) {
      const c = mesh(rock(r), rockM, x, r * 0.6, z, x * 7, z * 9, 0);
      c.scale.y = 0.6;
      g.add(c);
    }
    // The beam is drawn in the room, not on the wall: in world space under the level's group.
    const beamGroup = new THREE.Group();
    let drawn = "";
    g.userData.world = beamGroup;
    return (t) => {
      const path = String(pc.s.path || beam(ctx.level, pc.pz!).path);
      if (path !== drawn) {
        drawn = path;
        beamGroup.clear();
        const pts = path.split(";").filter(Boolean).map((p) => p.split(",").map(Number));
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
          const sx = i === 0 ? ax + 0.5 + pc.dx! * 0.5 : ax + 0.5, sy = i === 0 ? ay + 0.5 + pc.dy! * 0.5 : ay + 0.5;
          const ex = bx + 0.5 - (i === pts.length - 2 ? Math.sign(bx - ax) * 0.5 : 0), ey = by + 0.5 - (i === pts.length - 2 ? Math.sign(by - ay) * 0.5 : 0);
          const len = Math.hypot(ex - sx, ey - sy) * TILE;
          const m = new THREE.Mesh(box(0.07, 0.07, 1), glowMat(0xfff3a0, 0.8));
          m.scale.z = len;
          m.position.set(((sx + ex) / 2) * TILE, ctx.gy(ax, ay) + 1.4, ((sy + ey) / 2) * TILE);
          m.rotation.y = Math.atan2(ex - sx, ey - sy);
          beamGroup.add(m);
        }
      }
      for (const m of beamGroup.children) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(t * 5) * 0.15;
    };
  },

  mirror(pc, ctx, g) {
    // A round mirror in a spiked brass frame, held in an iron fork that turns on a stone pillar with a stepped foot.
    const stone = mat(STONE), base = mat(0x6e6a62), brass = mat(BRASS, { metal: true }), darkBrass = mat(0x7a5a2a, { metal: true }), iron = mat(0x34302c, { metal: true });
    g.add(mesh(cyl(0.56, 0.62, 0.12, 8), base, 0, 0.06, 0, 0, Math.PI / 8, 0), mesh(cyl(0.46, 0.52, 0.12, 8), base, 0, 0.18, 0, 0, Math.PI / 8, 0));
    g.add(mesh(lathe("mpillar", [[0, 0.24], [0.3, 0.24], [0.3, 0.3], [0.22, 0.34], [0.2, 0.42], [0.16, 0.5], [0.15, 0.72], [0.17, 0.86], [0.24, 0.9], [0.26, 0.96], [0.22, 1.0], [0, 1.0]], 8), stone));
    for (const [x, z, r] of [[0.5, 0.2, 0.05], [-0.3, -0.48, 0.04]]) g.add(mesh(rock(r), base, x, r * 0.6, z));
    const turn = new THREE.Group();
    // The turntable and the fork: arms up either side, pins through to the frame.
    turn.add(mesh(cyl(0.22, 0.24, 0.06, 10), iron, 0, -0.72, 0));
    turn.add(mesh(chamf(1.38, 0.07, 0.1, 0.02), iron, 0, -0.67, 0));
    for (const x of [-1, 1]) {
      turn.add(mesh(chamf(0.07, 0.7, 0.09, 0.02), iron, x * 0.66, -0.32, 0));
      turn.add(mesh(cyl(0.035, 0.035, 0.2, 6), iron, x * 0.56, 0, 0, 0, 0, Math.PI / 2));
      turn.add(mesh(ball(0.05, 6), iron, x * 0.7, 0, 0));
      turn.add(mesh(geo("mxmspike", () => new THREE.ConeGeometry(0.03, 0.14, 4)), iron, x * 0.66, 0.08, 0));
    }
    turn.add(mesh(geo("mxmframe", () => new THREE.TorusGeometry(0.42, 0.05, 5, 16)), brass, 0, 0, 0));
    turn.add(mesh(torus(0.47, 0.018), darkBrass, 0, 0, -0.01));
    turn.add(mesh(cyl(0.44, 0.44, 0.03, 16), mat(0x3a2e20), 0, 0, -0.035, Math.PI / 2));
    // Points round the frame, like a dark sun.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12, long = i % 2 === 0;
      turn.add(mesh(geo(long ? "mxray1" : "mxray2", () => new THREE.ConeGeometry(0.035, long ? 0.16 : 0.1, 4)), long ? brass : darkBrass, Math.sin(a) * (0.5 + (long ? 0.06 : 0.03)), Math.cos(a) * (0.5 + (long ? 0.06 : 0.03)), -0.01, 0, 0, -a));
    }
    studRing(turn, 8, 0.42, 0.02, darkBrass, 0, 0.045);
    glass ??= new THREE.MeshStandardMaterial({ color: 0xcfe6f2, metalness: 1, roughness: 0.05, side: THREE.DoubleSide });
    turn.add(mesh(geo("mxmglass", () => new THREE.CircleGeometry(0.4, 16)), glass, 0, 0, 0.01));
    turn.position.y = 1.75;
    g.add(turn);
    g.rotation.y = 0;
    // Facing the way it sends the light on: between where light comes from and where it goes.
    const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    let a = 0;
    return (_t, dt) => {
      const [dx, dy] = D[Number(pc.s.dir) % 4], want = Math.atan2(dx, dy) - Math.PI / 4;
      let d = want - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      a += d * Math.min(1, dt * 5);
      turn.rotation.y = a;
    };
  },

  altarstone(pc, ctx, g) {
    // A heavy old altar: a stepped plinth, a body with a sunk panel between corner posts, a thick top worn and stained.
    const body = mat(0x766d61), top = mat(0x8a8274), dark = mat(0x5e574d), stain = mat(0x3e2a22), wax = mat(0xd8cba8);
    g.add(mesh(chamf(1.6, 0.12, 1.2, 0.03), dark, 0, 0.06, 0), mesh(chamf(1.45, 0.1, 1.05, 0.03), mat(0x6e675c), 0, 0.16, 0));
    g.add(mesh(chamf(1.24, 0.72, 0.82, 0.03), body, 0, 0.56, 0));
    for (const s of [-1, 1]) {
      g.add(mesh(chamf(0.86, 0.5, 0.04, 0.012), dark, 0, 0.56, s * 0.41));
      g.add(mesh(chamf(0.78, 0.42, 0.03, 0.012), body, 0, 0.56, s * 0.43));
    }
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(mesh(chamf(0.16, 0.74, 0.16, 0.025), top, x * 0.6, 0.57, z * 0.39));
    g.add(mesh(chamf(1.5, 0.14, 1.08, 0.04), top, 0, 0.98, 0));
    // A channel cut round the top, draining to a lip at the front; one back corner broken away.
    for (const [x, z, w, d] of [[0, 0.44, 1.3, 0.03], [0, -0.44, 1.3, 0.03], [0.65, 0, 0.03, 0.91], [-0.65, 0, 0.03, 0.91]]) g.add(mesh(box(w, 0.006, d), stain, x, 1.051, z));
    g.add(mesh(box(0.08, 0.04, 0.1), top, 0, 1.03, 0.57), mesh(box(0.03, 0.006, 0.12), stain, 0, 1.051, 0.53));
    g.add(mesh(rock(0.1), dark, 0.7, 1.03, -0.5, 0.4, 0.8, 0));
    g.add(mesh(chamf(1.36, 0.04, 0.94, 0.015), mat(0x8e8679), 0, 0.89, 0));
    // A dark stain soaked into the top, and running over its front edge.
    const blot = mesh(geo("mxblot", () => new THREE.CircleGeometry(0.26, 9)), stain, 0.1, 1.052, 0.05, -Math.PI / 2, 0, 0);
    blot.scale.set(1.3, 0.8, 1);
    g.add(blot, mesh(box(0.22, 0.04, 0.01), stain, 0.12, 1.025, 0.545), mesh(box(0.03, 0.12, 0.01), stain, 0.17, 0.97, 0.545), mesh(box(0.022, 0.2, 0.01), stain, 0.06, 0.93, 0.545));
    // Melted stubs of candles at the back corners, and a chip knocked off a front corner, lying by the foot.
    for (const [x, h] of [[-0.6, 0.09], [0.58, 0.05]]) {
      g.add(mesh(cyl(0.07, 0.09, 0.02, 7), wax, x, 1.06, -0.4), mesh(cyl(0.04, 0.045, h, 6), wax, x, 1.05 + h / 2, -0.4));
    }
    g.add(mesh(rock(0.07), dark, 0.85, 0.05, 0.7, 1, 2, 0), mesh(rock(0.04), dark, 0.95, 0.03, -0.62, 2, 1, 0));
    const shine = glow(0xffe08a, 1.6, 0);
    shine.position.y = 1.3;
    g.add(shine);
    return (t) => { shine.material.opacity = pc.s.done ? 0.5 + Math.sin(t * 2) * 0.2 : 0.12 + Math.sin(t * 1.3) * 0.06; };
  },

  bell(pc, ctx, g) {
    // A bronze bell on a chain from an iron plate in the ceiling: a crown of loops, bands round it, a flared lip.
    const r = 0.38 - Number(pc.s.pitch) * 0.05, swing = new THREE.Group(), iron = mat(0x34302c, { metal: true });
    // The plate on the ceiling itself, if that is higher, the chain running on up to it.
    const roof = ctx.ceiling(pc.x, pc.y) - ctx.gy(pc.x, pc.y), top = Number.isFinite(roof) && roof > WALL_HEIGHT ? Math.min(roof, WALL_HEIGHT + 4) : WALL_HEIGHT;
    const link = geo("mxlink", () => { const t = new THREE.TorusGeometry(0.035, 0.01, 4, 8); t.scale(1, 1.5, 1); return t; });
    for (let y = WALL_HEIGHT - 0.03, i = 1; y < top - 0.06; y += 0.085, i++) g.add(mesh(link, iron, 0, y, 0, 0, (i * Math.PI) / 2, 0));
    g.add(mesh(chamf(0.3, 0.04, 0.3, 0.01), iron, 0, top - 0.02, 0));
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(mesh(stud(0.018), iron, x * 0.11, top - 0.045, z * 0.11));
    g.add(mesh(cyl(0.03, 0.04, 0.05, 6), iron, 0, top - 0.06, 0));
    // A chain of links, each across the last.
    for (let i = 0; i < 6; i++) swing.add(mesh(link, iron, 0, -0.05 - i * 0.085, 0, 0, (i * Math.PI) / 2, 0));
    const bronze = mat(0xc99a3e, { metal: true, side: THREE.DoubleSide });
    const b = mesh(bellShape(r), bronze, 0, -0.6 - r * 1.35, 0);
    // The crown: loops standing up from the top, one each way.
    for (let i = 0; i < 2; i++) swing.add(mesh(torus(0.05, 0.014, Math.PI), mat(0x8a6a2a, { metal: true }), 0, -0.6, 0, 0, (i * Math.PI) / 2, 0));
    swing.add(mesh(cyl(0.008, 0.008, r * 1.1, 4), iron, 0, -0.6 - r * 0.7, 0));
    swing.add(b, mesh(ball(0.06, 6), mat(0x7a5a2a), 0, -0.6 - r * 1.25, 0));
    swing.position.y = WALL_HEIGHT - 0.05;
    g.add(swing);
    let seen = Number(pc.s.rung), at = -99;
    return (t) => {
      if (Number(pc.s.rung) !== seen) { seen = Number(pc.s.rung); at = t; }
      const k = t - at;
      swing.rotation.x = k < 3 ? Math.sin(k * 9) * 0.35 * Math.exp(-k * 1.2) : 0;
    };
  },

  pull(pc, ctx, g) {
    // A lever in an iron plate: riveted, its slot lipped, the arm on a pivot between two cheeks, a leather-bound grip.
    const h = pc.s.under ? 0.85 : 1.25;
    const plate = mat(0x77767e, { metal: true }), dark = mat(0x4e4d54, { metal: true }), steel = mat(0x9a99a2, { metal: true });
    g.add(mesh(chamf(0.46, 0.78, 0.05, 0.015), dark, 0, h, 0.025), mesh(chamf(0.4, 0.72, 0.04, 0.012), plate, 0, h, 0.05));
    for (const [x, y] of [[-0.16, -0.31], [0.16, -0.31], [-0.16, 0.31], [0.16, 0.31], [-0.16, 0], [0.16, 0]]) g.add(mesh(stud(0.022), dark, x, h + y, 0.072));
    g.add(mesh(box(0.07, 0.56, 0.02), mat(0x080808), 0, h, 0.065));
    for (const x of [-1, 1]) g.add(mesh(box(0.022, 0.58, 0.022), dark, x * 0.047, h, 0.075));
    for (const y of [-1, 1]) g.add(mesh(box(0.116, 0.022, 0.022), dark, 0, h + y * 0.29, 0.075));
    // Rust run down from the slot.
    g.add(mesh(box(0.04, 0.16, 0.004), mat(0x3e281c), 0.02, h - 0.4, 0.071));
    // The pivot.
    for (const x of [-1, 1]) g.add(mesh(chamf(0.03, 0.14, 0.1, 0.008), dark, x * 0.075, h, 0.1));
    g.add(mesh(cyl(0.025, 0.025, 0.2, 6), steel, 0, h, 0.08, 0, 0, Math.PI / 2));
    for (const x of [-1, 1]) g.add(mesh(cyl(0.035, 0.035, 0.02, 6), dark, x * 0.1, h, 0.08, 0, 0, Math.PI / 2));
    const arm = new THREE.Group();
    arm.add(mesh(cyl(0.05, 0.05, 0.1, 8), steel, 0, 0, 0, 0, 0, Math.PI / 2));
    arm.add(mesh(cyl(0.026, 0.038, 0.44, 6), steel, 0, 0.24, 0));
    arm.add(mesh(cyl(0.045, 0.045, 0.03, 6), dark, 0, 0.46, 0));
    arm.add(mesh(cyl(0.06, 0.06, 0.16, 8), mat(0xa86a34), 0, 0.55, 0));
    for (const y of [0.5, 0.56, 0.62]) arm.add(mesh(torus(0.061, 0.007), mat(LEATHER), 0, y, 0, Math.PI / 2, 0, 0));
    arm.add(mesh(cyl(0.05, 0.062, 0.03, 8), dark, 0, 0.645, 0), mesh(ball(0.045, 6), dark, 0, 0.67, 0));
    arm.position.set(0, h, 0.08);
    g.add(arm);
    let a = 0.55;
    return (_t, dt) => { const want = Number(pc.s.down) || pc.s.done ? Math.PI - 0.55 : 0.55; a += Math.sign(want - a) * Math.min(Math.abs(want - a), dt * 7); arm.rotation.x = a; };
  },

  dial(pc, ctx, g) {
    // A round dial in a square block set into the wall: corner bosses, a stepped rim, and the face that turns.
    const sky = pc.s.ring !== undefined;
    const block = mat(0x4e4941), rimM = sky ? mat(BRASS, { metal: true }) : mat(0x6e685e), studM = sky ? mat(0x7a5a2a, { metal: true }) : mat(0x4e4840);
    g.add(mesh(chamf(1.16, 1.16, 0.06, 0.02), block, 0, 1.5, 0.03));
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(mesh(lathe("dboss", [[0, 0], [0.07, 0], [0.06, 0.03], [0.03, 0.05], [0, 0.05]], 6), studM, x * 0.49, 1.5 + y * 0.49, 0.06, Math.PI / 2));
    g.add(mesh(lathe("drim", [[0.43, 0], [0.54, 0], [0.55, 0.03], [0.52, 0.06], [0.47, 0.07], [0.45, 0.1], [0.43, 0.1]], 24), rimM, 0, 1.5, 0.05, Math.PI / 2));
    studRing(g, 12, 0.5, 0.016, studM, 1.5, 0.12, Math.PI / 12);
    g.add(mesh(cyl(0.45, 0.45, 0.08, 18), mat(sky ? 0x2a3050 : 0x6a645a, { metal: sky }), 0, 1.5, 0.04, Math.PI / 2));
    const face = new THREE.Group();
    face.position.set(0, 1.5, 0.09);
    if (sky) {
      face.add(drawing(ctx, 0.84, 0.84, 128, (c, W) => {
        c.fillStyle = "#e8c070";
        CONSTELLATIONS.forEach((_n, i) => { const a = (i / CONSTELLATIONS.length) * Math.PI * 2; for (let k = 0; k <= i % 3 + 1; k++) { c.beginPath(); c.arc(W / 2 + Math.sin(a) * (40 - k * 9), W / 2 - Math.cos(a) * (40 - k * 9), 4, 0, 6.3); c.fill(); } });
        c.strokeStyle = "#e8c070"; c.lineWidth = 3; c.beginPath(); c.moveTo(W / 2, 6); c.lineTo(W / 2, 20); c.stroke();
      }));
      face.add(mesh(cyl(0.05, 0.06, 0.04, 8), mat(BRASS, { metal: true }), 0, 0, 0.02, Math.PI / 2));
    } else {
      // A hand like a spearhead, on a round hub, with a short weighted tail.
      const black = mat(0x202020), hand = geo("mxdhand", () => {
        const s = new THREE.Shape();
        s.moveTo(0, 0.38); s.lineTo(0.045, 0.27); s.lineTo(0.018, 0.25); s.lineTo(0.016, 0); s.lineTo(-0.016, 0); s.lineTo(-0.018, 0.25); s.lineTo(-0.045, 0.27); s.closePath();
        return new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
      });
      face.add(mesh(hand, black, 0, 0, -0.01), mesh(box(0.03, 0.1, 0.02), black, 0, -0.05, 0), mesh(ball(0.035, 6), black, 0, -0.1, 0));
      face.add(mesh(cyl(0.06, 0.07, 0.04, 8), mat(0x3a3632, { metal: true }), 0, 0, 0.01, Math.PI / 2));
    }
    g.add(face);
    let a = 0;
    return (t, dt) => {
      if (sky) { const want = -(Number(pc.s.c) / CONSTELLATIONS.length) * Math.PI * 2; a += (want - a) * Math.min(1, dt * 6); face.rotation.z = a; }
      else { const k = t - Number(pc.s.at); face.rotation.z = k >= 0 && k < 1.8 ? -(k / 1.8) * Math.PI * 2 : 0; }
    };
  },

  lantern(pc, ctx, g) {
    // A heavy iron lantern: a footed base, corner posts and cross bars over the glowing panes, a peaked roof, a ring.
    const iron = mat(0x34302c, { metal: true }), dark = mat(0x242120, { metal: true });
    g.add(mesh(chamf(0.44, 0.06, 0.44, 0.015), iron, 0, 0.05, 0));
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.add(mesh(ball(0.035, 6), dark, x * 0.18, 0.025, z * 0.18));
      g.add(mesh(chamf(0.04, 0.54, 0.04, 0.008), iron, x * 0.17, 0.35, z * 0.17));
      g.add(mesh(geo("mxlfin", () => new THREE.ConeGeometry(0.025, 0.08, 4)), dark, x * 0.17, 0.66, z * 0.17));
    }
    g.add(mesh(box(0.32, 0.5, 0.32), glowMat(0xffd070, 0.85), 0, 0.33, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2, s = Math.sin(a) * 0.165, c = Math.cos(a) * 0.165;
      g.add(mesh(box(0.32, 0.025, 0.012), iron, s, 0.33, c, 0, a, 0), mesh(box(0.02, 0.5, 0.012), iron, s, 0.33, c, 0, a, 0));
    }
    g.add(mesh(chamf(0.42, 0.05, 0.42, 0.015), iron, 0, 0.6, 0));
    g.add(mesh(geo("mxlroof", () => new THREE.ConeGeometry(0.3, 0.24, 4)), iron, 0, 0.74, 0, 0, Math.PI / 4));
    g.add(mesh(cyl(0.035, 0.05, 0.06, 6), dark, 0, 0.88, 0), mesh(ball(0.03, 6), dark, 0, 0.92, 0), mesh(torus(0.07, 0.014), iron, 0, 1.0, 0));
    const halo = glow(0xffc060, 3, 0.55);
    halo.position.y = 0.4;
    const light = new THREE.PointLight(0xffc070, 6, 9, 1.6);
    light.position.y = 0.6;
    g.add(halo, light);
    return () => { g.position.set((pc.x + 0.5) * TILE, ctx.gy(pc.x, pc.y), (pc.y + 0.5) * TILE); };
  },

  valve(pc, ctx, g) {
    // A rusty valve: a flange bolted to the wall, a squat body, a spoked wheel with knobs; a pipe off along the wall in clamps.
    const iron = mat(IRON, { metal: true }), red = mat(0x8a3a20, { metal: true }), pipeM = mat(0x6a5040, { metal: true }), rust = mat(RUST), dark = mat(0x2e2a26, { metal: true });
    g.add(mesh(cyl(0.18, 0.18, 0.04, 10), iron, 0, 1.1, 0.02, Math.PI / 2));
    studRing(g, 6, 0.14, 0.018, dark, 1.1, 0.045);
    g.add(mesh(cyl(0.08, 0.08, 0.3, 6), iron, 0, 1.1, 0.15, Math.PI / 2));
    g.add(mesh(lathe("vbody", [[0, 0], [0.1, 0], [0.13, 0.03], [0.13, 0.08], [0.09, 0.11], [0.05, 0.12], [0, 0.12]], 8), iron, 0, 1.1, 0.12, Math.PI / 2));
    g.add(mesh(cyl(0.025, 0.025, 0.1, 6), dark, 0, 1.1, 0.27, Math.PI / 2));
    // The pipe down to the main, and the main along the wall.
    g.add(mesh(cyl(0.06, 0.06, 0.2, 6), pipeM, 0, 1.0, 0.1), mesh(ball(0.08, 6), pipeM, 0, 0.9, 0.08));
    g.add(mesh(cyl(0.07, 0.07, 1.4, 6), pipeM, 0.4, 0.9, 0.06, 0, 0, Math.PI / 2));
    for (const x of [-0.25, 0.3, 0.85]) g.add(mesh(cyl(0.095, 0.095, 0.04, 8), iron, x, 0.9, 0.06, 0, 0, Math.PI / 2));
    for (const x of [0.58, 1.02]) {
      g.add(mesh(torus(0.085, 0.016, Math.PI), dark, x, 0.9, 0.06, 0, Math.PI / 2, Math.PI / 2));
      for (const y of [-1, 1]) g.add(mesh(box(0.04, 0.035, 0.07), dark, x, 0.9 + y * 0.085, 0.035));
    }
    for (const [x, w] of [[0.14, 0.12], [0.72, 0.2], [0.98, 0.08]]) g.add(mesh(cyl(0.073, 0.073, w, 6), rust, x, 0.9, 0.06, 0, 0, Math.PI / 2));
    g.add(mesh(box(0.06, 0.25, 0.005), rust, 0.12, 0.72, 0.003));
    const wheel = new THREE.Group();
    wheel.add(mesh(torus(0.35, 0.04), red));
    for (let i = 0; i < 3; i++) wheel.add(mesh(box(0.7, 0.04, 0.04), red, 0, 0, 0, 0, 0, (i * Math.PI) / 3));
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; wheel.add(mesh(ball(0.05, 6), red, Math.cos(a) * 0.37, Math.sin(a) * 0.37, 0)); }
    wheel.add(mesh(cyl(0.07, 0.08, 0.06, 8), red, 0, 0, 0, Math.PI / 2), mesh(cyl(0.04, 0.04, 0.05, 6), dark, 0, 0, 0.04, Math.PI / 2));
    wheel.position.set(0, 1.1, 0.3);
    g.add(wheel);
    return (t) => { const k = t - Number(pc.s.t); wheel.rotation.z = Number(pc.s.t) >= 0 ? -Math.min(1, Math.max(0, k) / 2) * Math.PI * 3 : 0; };
  },

  bar(pc, ctx, g) {
    // A great timber bar, iron-banded and nailed, laid in two iron cradles bolted to the wall.
    const iron = mat(IRON, { metal: true }), dark = mat(0x2e2a26, { metal: true }), grain = mat(0x33220f);
    const bar = new THREE.Group();
    bar.add(mesh(chamf(2.2, 0.22, 0.2, 0.035), mat(0x4a3220)));
    for (const [y, w] of [[0.05, 1.6], [-0.04, 1.2]]) bar.add(mesh(box(w, 0.012, 0.004), grain, 0.1 - w * 0.05, y, 0.101));
    for (const x of [-0.6, 0, 0.6]) {
      bar.add(mesh(box(0.07, 0.24, 0.22), dark, x, 0, 0));
      for (const y of [-0.06, 0.06]) bar.add(mesh(stud(0.018), iron, x, y, 0.112));
    }
    for (const x of [-1.08, 1.08]) bar.add(mesh(box(0.04, 0.23, 0.21), dark, x, 0, 0));
    bar.position.set(0, 1.4, 0.25);
    g.add(bar);
    for (const x of [-0.95, 0.95]) {
      g.add(mesh(chamf(0.24, 0.52, 0.03, 0.01), dark, x, 1.38, 0.015));
      for (const [bx, by] of [[-0.08, 0.2], [0.08, 0.2], [-0.08, -0.2], [0.08, -0.2]]) g.add(mesh(stud(0.022), iron, x + bx, 1.38 + by, 0.035));
      g.add(mesh(box(0.16, 0.05, 0.36), iron, x, 1.265, 0.2));
      g.add(mesh(box(0.16, 0.2, 0.04), iron, x, 1.34, 0.38));
      g.add(mesh(box(0.035, 0.16, 0.34), iron, x - 0.06, 1.33, 0.2), mesh(box(0.035, 0.16, 0.34), iron, x + 0.06, 1.33, 0.2));
    }
    return (_t, dt) => { if (Number(pc.s.up)) { bar.rotation.z = Math.min(1.4, bar.rotation.z + dt * 3); bar.position.x = Math.min(0.9, bar.position.x + dt * 2); } };
  },

  bigbell(pc, ctx, g) {
    // A great bell in a timber frame: posts on stone footings, braced to a heavy beam strapped with iron; the bell
    // hung from a headstock, banded, with a clapper inside.
    const w = mat(WOOD), dw = mat(0x4e3420), iron = mat(0x34302c, { metal: true }), footing = mat(0x6e6a62);
    for (const x of [-1, 1]) {
      g.add(mesh(chamf(0.42, 0.24, 0.42, 0.04), footing, x * 0.85, 0.12, 0));
      g.add(mesh(chamf(0.22, 2.56, 0.22, 0.03), w, x * 0.85, 1.48, 0));
      g.add(mesh(box(0.25, 0.06, 0.25), iron, x * 0.85, 0.3, 0), mesh(box(0.25, 0.06, 0.25), iron, x * 0.85, 2.52, 0));
      g.add(along(mesh(chamf(0.12, 1, 0.12, 0.02), dw), V(x * 0.85, 2.05, 0), V(x * 0.42, 2.64, 0), Math.hypot(0.43, 0.59) + 0.06));
      for (const y of [2.05, 2.64]) g.add(mesh(stud(0.025), iron, x * (y > 2.5 ? 0.45 : 0.85), y, 0.12));
    }
    g.add(mesh(chamf(2.2, 0.26, 0.28, 0.04), w, 0, 2.76, 0));
    for (const x of [-0.85, 0.85, -0.25, 0.25]) {
      g.add(mesh(box(0.08, 0.28, 0.3), iron, x, 2.76, 0));
      for (const y of [2.7, 2.82]) g.add(mesh(stud(0.02), iron, x, y, 0.15));
    }
    const swing = new THREE.Group();
    swing.add(mesh(chamf(0.56, 0.16, 0.24, 0.03), dw, 0, -0.08, 0));
    for (const x of [-0.18, 0.18]) swing.add(mesh(box(0.05, 0.26, 0.26), iron, x, -0.12, 0));
    swing.add(mesh(cyl(0.035, 0.035, 0.86, 6), iron, 0, 0, 0, 0, 0, Math.PI / 2));
    const bronze = mat(0xb8893a, { metal: true, side: THREE.DoubleSide });
    swing.add(mesh(bellShape(0.62), bronze, 0, -0.95, 0));
    for (let i = 0; i < 2; i++) swing.add(mesh(torus(0.08, 0.022, Math.PI), mat(0x8a6a2a, { metal: true }), 0, -0.13, 0, 0, (i * Math.PI) / 2, 0));
    swing.add(mesh(cyl(0.015, 0.015, 0.6, 5), iron, 0, -0.5, 0), mesh(ball(0.09, 7), mat(0x5a4a3a, { metal: true }), 0, -0.82, 0));
    swing.position.y = 2.65;
    const shine = glow(0xffd060, 2.4, 0);
    shine.position.y = 1.9;
    g.add(swing, shine);
    let seen = Number(pc.s.rung), at = -99;
    return (t) => {
      if (Number(pc.s.rung) !== seen) { seen = Number(pc.s.rung); at = t; }
      const k = t - at;
      swing.rotation.x = k < 5 ? Math.sin(k * 5) * 0.3 * Math.exp(-k * 0.7) : 0;
      shine.material.opacity = pc.s.rung ? 0.25 + Math.sin(t * 1.5) * 0.1 : 0;
    };
  },
};

const UPV = new THREE.Vector3(0, 1, 0);

/** A ring of studs round the y axis, at radius r and height y. */
function studRing2(g: THREE.Object3D, n: number, r: number, size: number, m: THREE.Material, y: number): void {
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.add(mesh(stud(size), m, Math.sin(a) * r, y, Math.cos(a) * r)); }
}

/** A shape of unit height laid from a to b, `len` long. */
function along(o: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, len: number): THREE.Mesh {
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(UPV, b.clone().sub(a).normalize());
  o.scale.y = len;
  return o;
}
