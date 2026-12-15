// Models of set pieces (see ../pieceview.ts): these take the place of the plain ones there.
// The props of story scenes and mysteries: camps, kitchens, libraries, the inn, and the things left lying about.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Piece } from "../../game/setpieces";
import { SEEN, type Build, type PieceCtx, BRASS, IRON, LEATHER, OLD_BONE, STONE, UP, V, WOOD, along, ball, box, cyl, drawing, geo, glow, glowMat, longBone, mat, mesh, torus, tube } from "../piecekit";

// ------------------------------------------------------------------ helpers

const hash = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
const P = (pts: number[][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));
/** A turned shape: the outline (radius, height) spun round the y axis. */
const lathe = (k: string, pts: number[][], n = 10) => geo(`scn:${k}`, () => new THREE.LatheGeometry(P(pts), n));
/** A flat outline in its own xy, pushed out d deep along z (centred on z = 0). */
const slab = (k: string, pts: number[][], d: number, bevel = 0) => geo(`scn:${k}`, () => {
  const e = new THREE.ExtrudeGeometry(new THREE.Shape(P(pts)), { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  e.translate(0, 0, -d / 2);
  return e;
});
/** A lumpy stone about 1 across, flatter than it is wide. */
const rock = (k: number) => geo(`scn:rock${k}`, () => {
  const g = new THREE.IcosahedronGeometry(0.5, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 0.75 + 0.4 * hash(Math.round(x * 9) * 3.1 + Math.round(y * 9) * 5.7 + Math.round(z * 9) * 1.3 + k * 9.7);
    p.setXYZ(i, x * n, y * n * 0.7, z * n);
  }
  g.computeVertexNormals();
  return g;
});
/** A chain of links of radius r from a to b. */
function chain(g: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material): void {
  const n = Math.max(1, Math.round(a.distanceTo(b) / (r * 2.6))), d = b.clone().sub(a).normalize();
  const link = geo(`scn:link${r}`, () => { const t = new THREE.TorusGeometry(r, r * 0.28, 4, 8); t.scale(1, 1.5, 1); return t; });
  for (let i = 0; i < n; i++) {
    const l = mesh(link, m);
    l.position.copy(a).lerp(b, (i + 0.5) / n);
    l.quaternion.setFromUnitVectors(UP, d);
    l.rotateY((i % 2) * Math.PI / 2);
    g.add(l);
  }
}
/** A sheet of paper lying on the floor, w across and h deep, its drawing on top: bent up by `lift` (x, z). */
function sheet(ctx: PieceCtx, w: number, h: number, seg: number, lift: (x: number, z: number) => number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, px = 128): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = px;
  c.height = Math.round((px * h) / w);
  draw(c.getContext("2d")!, c.width, c.height);
  const tex = ctx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  const g = ctx.track(new THREE.PlaneGeometry(w, h, seg, Math.max(1, Math.round((seg * h) / w))));
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, lift(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  return new THREE.Mesh(g, ctx.track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, flatShading: true, side: THREE.DoubleSide, alphaTest: 0.5 })));
}
/** Lines of handwriting nobody could read from where you stand: wobbly strokes with gaps for words. */
function scrawl(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, gap: number, seed: number, colour: string, lw: number): void {
  c.strokeStyle = colour; c.lineWidth = lw; c.lineCap = "round"; c.lineJoin = "round";
  let s = seed;
  for (let y = y0; y < y1; y += gap) {
    const end = x1 - hash(s++) * (x1 - x0) * 0.35;
    let x = x0;
    c.beginPath(); c.moveTo(x, y);
    while (x < end) {
      x += 2 + hash(s++) * 4;
      if (hash(s++) < 0.12) c.moveTo(x + 3, y); else c.lineTo(x, y + (hash(s++) - 0.5) * gap * 0.4);
    }
    c.stroke();
  }
}
/** What people write with a lump of chalk, where they have a font for it. */
const HAND = '"Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive';
/**
 * Lines scrawled by hand into a box, each broken where it must be, as large as they fit: every letter a little crooked, the
 * lines running uphill, and the chalk skipping over the grain of the wood.
 */
function chalked(c: CanvasRenderingContext2D, lines: string[], x: number, y: number, w: number, h: number, seed: number): void {
  let size = h / 2, rows: string[] = [];
  c.textAlign = "left";
  c.textBaseline = "middle";
  for (; size > 10; size *= 0.94) {
    c.font = `700 ${size}px ${HAND}`;
    rows = [];
    for (const l of lines) {
      let row = "";
      for (const word of l.split(" ")) {
        if (row && c.measureText(`${row} ${word}`).width > w * 0.94) { rows.push(row); row = word; } else row = row ? `${row} ${word}` : word;
      }
      if (row) rows.push(row);
    }
    if (rows.length * size * 1.25 <= h && rows.every((r) => c.measureText(r).width <= w * 0.94)) break;
  }
  const step = Math.min(size * 1.5, h / rows.length);
  rows.forEach((r, i) => {
    const wide = c.measureText(r).width, left = x + (w - wide) * (0.3 + 0.4 * hash(seed + i)), mid = y + (h - step * rows.length) / 2 + step * (i + 0.5), tilt = -0.02 + (hash(seed + i * 3) - 0.5) * 0.03;
    [...r].forEach((ch, n) => {
      const at = c.measureText(r.slice(0, n)).width, j = (k: number) => hash(seed + i * 31 + n * 7 + k) - 0.5;
      c.save();
      c.translate(left + at, mid + (at - wide / 2) * tilt + j(1) * size * 0.1);
      c.rotate(j(2) * 0.14);
      c.globalAlpha = 0.82 + j(3) * 0.3;
      c.fillStyle = "#ece4d0";
      c.fillText(ch, 0, 0);
      c.restore();
    });
  });
  // Where the chalk has skipped.
  c.save();
  c.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 260; i++) { c.globalAlpha = 0.35 + 0.4 * hash(seed + i * 2.3); c.fillRect(x + hash(seed + i) * w, y + hash(seed + i * 1.7) * h, 2 + hash(i) * 9, 1.2); }
  c.restore();
}

/** An outline of a torn sheet: the rectangle's edges, ragged. */
function torn(c: CanvasRenderingContext2D, W: number, H: number, m: number, seed: number): void {
  const pts: [number, number][] = [], n = 7, j = (k: number) => (hash(seed + k) - 0.5) * m * 1.6;
  for (let i = 0; i < n; i++) pts.push([m + ((W - 2 * m) * i) / n, m + j(i)]);
  for (let i = 0; i < n; i++) pts.push([W - m + j(i + 20), m + ((H - 2 * m) * i) / n]);
  for (let i = 0; i < n; i++) pts.push([W - m - ((W - 2 * m) * i) / n, H - m + j(i + 40)]);
  for (let i = 0; i < n; i++) pts.push([m + j(i + 60), H - m - ((H - 2 * m) * i) / n]);
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}
const dim = (c: number, k: number) => (Math.floor(((c >> 16) & 255) * k) << 16) | (Math.floor(((c >> 8) & 255) * k) << 8) | Math.floor((c & 255) * k);

const CHAR = 0x1c1612, EARTH = 0x5e4430;

// ------------------------------------------------------------------ the models

export const MODELS: Partial<Record<Piece["kind"], Build>> = {
  runetable(pc, _ctx, g) {
    // A low table of black stone on a stepped foot, carved all over with runes that glow faintly; a bowl sunk in the
    // middle of its top, and ten hollows round it.
    const stone = mat(0x26232c), edge = mat(0x34303c), deep = mat(0x0c0a10);
    g.add(mesh(box(1.82, 0.1, 1.82), edge, 0, 0.05, 0), mesh(box(1.62, 0.12, 1.62), stone, 0, 0.16, 0));
    g.add(mesh(box(1.3, 0.56, 1.3), stone, 0, 0.5, 0));
    g.add(mesh(box(1.76, 0.16, 1.76), edge, 0, 0.86, 0), mesh(box(1.7, 0.06, 1.7), stone, 0, 0.97, 0));
    const TOP = 1.0;
    // The carvings: short strokes of light, on the four sides and round the rim of the top.
    const ink = new THREE.MeshBasicMaterial({ color: 0x9a60ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    const stroke = (w: number, h: number) => geo(`scn:rt${w},${h}`, () => new THREE.PlaneGeometry(w, h));
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2, f = new THREE.Group();
      f.rotation.y = a;
      for (let i = 0; i < 9; i++) {
        const u = -0.5 + i * 0.125, k = hash(side * 31 + i), up = hash(side * 17 + i * 3);
        f.add(mesh(stroke(0.025, 0.12 + 0.18 * k), ink, u, 0.42 + up * 0.18, 0.652));
        if (k > 0.4) f.add(mesh(stroke(0.07, 0.022), ink, u + 0.03, 0.4 + up * 0.3, 0.652));
      }
      g.add(f);
    }
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, r = 0.78, k = hash(i * 7.1);
      g.add(mesh(stroke(0.03, 0.06 + 0.07 * k), ink, Math.sin(a) * r, TOP + 0.002, Math.cos(a) * r, -Math.PI / 2, 0, a + (k - 0.5)));
    }
    // The bowl, and the ten hollows round it.
    g.add(mesh(lathe("rtbowl", [[0, 0.02], [0.14, 0.03], [0.24, 0.08], [0.29, 0.14], [0.3, 0.16], [0.26, 0.16], [0.22, 0.1], [0.12, 0.06], [0, 0.05]], 16), edge, 0, TOP - 0.02, 0));
    const RING = 0.55, COLOURS = [0x8b6914, 0x30a0a0, 0x60f060, 0xd0d0d0, 0x30a030, 0xe0e0ff, 0xffd700, 0x8090a8, 0x90e0ff, 0x9040ff];
    const lights: THREE.Mesh[] = [], beams: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, x = Math.sin(a) * RING, z = Math.cos(a) * RING;
      g.add(mesh(cyl(0.075, 0.06, 0.02, 10), deep, x, TOP + 0.002, z));
      // A rune's light set in it, and a beam from there into the Orb.
      const m = new THREE.MeshBasicMaterial({ color: COLOURS[i], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const l = mesh(geo("scn:rtrune", () => new THREE.OctahedronGeometry(0.05)), m, x, TOP + 0.08, z);
      lights.push(l);
      const bm = new THREE.MeshBasicMaterial({ color: COLOURS[i], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const b = along(mesh(cyl(0.012, 0.012, 0.59, 5), bm), V(x, TOP + 0.08, z), V(0, TOP + 0.3, 0));
      beams.push(b);
      g.add(l, b);
    }
    // The Orb itself, when it lies there: its light growing until it is done, and then steady.
    const orb = new THREE.Group();
    const core = new THREE.MeshStandardMaterial({ color: 0xffc040, emissive: 0xffa020, emissiveIntensity: 1.2, roughness: 0.3 });
    orb.add(mesh(ball(0.2, 16), core));
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const r = mesh(torus(0.27 + i * 0.04, 0.012), new THREE.MeshBasicMaterial({ color: 0xffe090, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, 1.2 + i, i, 0);
      rings.push(r);
      orb.add(r);
    }
    const halo = glow(0xffc850, 1.6, 0.5), flare = glow(0xff80ff, 3.2, 0);
    orb.add(halo, flare);
    orb.position.y = TOP + 0.3;
    const column = mesh(cyl(0.18, 0.3, 4, 12), new THREE.MeshBasicMaterial({ color: 0xffd0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 0, TOP + 2.2, 0);
    const lamp = new THREE.PointLight(0xffb040, 0, 8, 1.6);
    lamp.position.y = TOP + 0.5;
    g.add(orb, column, lamp);
    let charge = -1, was = 0;
    return (t, dt) => {
      // Lit hollows: as many as the runes set with it. Fewer than all, and when it is done the light sinks back.
      const has = !!Number(pc.s.orb), lit = pc.s.n === undefined ? 10 : Number(pc.s.n), weak = lit < 10, done = !!Number(pc.s.ready);
      const ready = done && !weak, spent = done && weak;
      if (has && !was) charge = ready ? 1 : 0;
      if (!has) charge = -1;
      was = has ? 1 : 0;
      if (spent) charge = Math.max(0, charge - dt * 0.8);
      else if (has && charge < 1) charge = ready ? 1 : Math.min(0.97, charge + dt / 8);
      const c = Math.max(0, charge), up = c * c;
      orb.visible = has;
      ink.opacity = has ? 0.35 + 0.6 * c + (ready ? 0.15 * Math.sin(t * 2) : 0) : 0.3 + 0.08 * Math.sin(t * 0.7 + pc.x);
      lights.forEach((l, i) => {
        (l.material as THREE.MeshBasicMaterial).opacity = has && i < lit ? Math.min(1, c * 10 - i * 0.6) : 0;
        l.rotation.y = t * 2 + i;
        l.position.y = TOP + 0.08 + Math.sin(t * 3 + i) * 0.015;
      });
      beams.forEach((b, i) => { (b.material as THREE.MeshBasicMaterial).opacity = has && !done && i < lit ? Math.max(0, Math.min(0.8, c * 10 - i * 0.6)) * (0.6 + 0.4 * Math.sin(t * 20 + i * 2)) : 0; });
      if (!has) { lamp.intensity = 0; (column.material as THREE.MeshBasicMaterial).opacity = 0; return; }
      const throb = ready ? 0.5 + 0.5 * Math.sin(t * 1.5) : 0.5 + 0.5 * Math.sin(t * (4 + 16 * up));
      core.emissiveIntensity = 1.2 + 3 * up + throb * (ready ? 0.4 : up);
      orb.position.y = TOP + 0.3 + c * 0.25 + Math.sin(t * 1.7) * 0.03;
      orb.rotation.y += dt * (0.4 + 5 * up);
      rings.forEach((r, i) => { r.rotation.x += dt * (0.5 + 4 * up) * (i % 2 ? 1 : -1); r.rotation.z += dt * (0.3 + 2 * up); });
      halo.material.opacity = 0.3 + 0.25 * up;
      halo.scale.setScalar(1.3 + 0.7 * up + throb * 0.2);
      flare.material.opacity = ready ? 0.12 + 0.06 * throb : up * 0.35 * throb;
      (column.material as THREE.MeshBasicMaterial).opacity = ready ? 0.03 : up * 0.15 * throb;
      lamp.intensity = 2 + 6 * up + throb * 1.5;
    };
  },
  bedroll(pc, ctx, g) {
    // A hide laid on the floor, a linen sheet, a striped wool blanket thrown back at the head, a rolled cloak for a
    // pillow strapped tight, and a pack leaning beside it with a tin cup knocked over.
    const wool = mat(0x7a3a2a), stripe = mat(0xc8a060), strap = mat(LEATHER), brass = mat(BRASS, { metal: true });
    g.add(mesh(slab("hide", [[-0.44, -0.86], [-0.1, -0.92], [0.4, -0.88], [0.46, -0.3], [0.42, 0.4], [0.46, 0.88], [0.05, 0.94], [-0.4, 0.9], [-0.47, 0.2], [-0.42, -0.4]], 0.03), mat(0x5a4630), 0, 0.022, 0, -Math.PI / 2, 0, 0));
    g.add(mesh(box(0.72, 0.03, 1.6), mat(0xb8a888), 0, 0.045, 0));
    g.add(mesh(box(0.74, 0.06, 0.92), wool, 0, 0.075, -0.36));
    for (const z of [-0.7, -0.6]) g.add(mesh(box(0.745, 0.064, 0.045), stripe, 0, 0.075, z));
    // The fold where it was thrown back, and the turned-down part lying on top.
    g.add(mesh(cyl(0.05, 0.05, 0.74, 7), wool, 0, 0.1, 0.1, 0, 0, Math.PI / 2));
    const flap = new THREE.Group();
    flap.add(mesh(box(0.74, 0.04, 0.42), wool, 0, 0, 0), mesh(box(0.745, 0.044, 0.045), stripe, 0, 0, -0.12));
    flap.position.set(0.02, 0.13, -0.11);
    flap.rotation.set(0.06, 0.1, 0.03);
    g.add(flap);
    // The rolled cloak at the head, its rolled ends showing, two straps and their buckles.
    const roll = mat(0x7a6a4a), end = mat(0x5e5038);
    g.add(mesh(cyl(0.13, 0.13, 0.62, 9), roll, 0, 0.17, 0.66, 0, 0, Math.PI / 2));
    for (const s of [-1, 1]) {
      g.add(mesh(torus(0.075, 0.014), end, s * 0.311, 0.17, 0.66, 0, Math.PI / 2, 0), mesh(cyl(0.03, 0.03, 0.62, 6), end, 0, 0.17, 0.66, 0, 0, Math.PI / 2));
      g.add(mesh(torus(0.135, 0.016), strap, s * 0.18, 0.17, 0.66, 0, Math.PI / 2, 0), mesh(box(0.04, 0.02, 0.05), brass, s * 0.18, 0.31, 0.66));
    }
    // The pack: body, rounded top, flap, pocket, straps and buckles, and a blanket roll tied on top.
    const pack = new THREE.Group(), canvas = mat(0x6a5e44), flapM = mat(0x5a4c34);
    pack.add(mesh(box(0.34, 0.36, 0.2), canvas, 0, 0.18, 0), mesh(cyl(0.1, 0.1, 0.34, 8), canvas, 0, 0.36, 0, 0, 0, Math.PI / 2));
    pack.add(mesh(box(0.36, 0.2, 0.05), flapM, 0, 0.36, 0.08, -0.25, 0, 0), mesh(box(0.22, 0.14, 0.07), canvas, 0, 0.12, 0.12));
    for (const x of [-0.08, 0.08]) {
      pack.add(mesh(box(0.035, 0.28, 0.012), strap, x, 0.2, 0.16), mesh(box(0.05, 0.035, 0.014), brass, x, 0.17, 0.165));
      pack.add(tube([V(x, 0.36, -0.1), V(x, 0.22, -0.16), V(x, 0.04, -0.1)], 0.015, strap, 5));
    }
    pack.add(mesh(cyl(0.065, 0.065, 0.44, 8), mat(0x4a5a6a), 0, 0.5, -0.02, 0, 0, Math.PI / 2));
    pack.position.set(0.66, 0, 0.42);
    pack.rotation.set(-0.15, -0.5, 0);
    g.add(pack);
    const cup = mesh(lathe("tincup", [[0, 0], [0.04, 0], [0.045, 0.08], [0.04, 0.08], [0.036, 0.008], [0, 0.008]], 8), mat(0x8a8a8e, { metal: true }), 0.5, 0.045, 0.1, 0, 0.6, Math.PI / 2);
    g.add(cup);
  },

  ashes(pc, ctx, g) {
    // A ring of stones round a bed of grey ash, dark at its heart; charred logs burned down to stumps, a few coals,
    // and a spit on two forked sticks over it all.
    g.add(mesh(lathe("ashbed", [[0.6, 0], [0.56, 0.01], [0.4, 0.04], [0.2, 0.065], [0, 0.07]], 12), mat(0x5a5550)));
    g.add(mesh(lathe("ashheart", [[0.33, 0.054], [0.2, 0.072], [0, 0.079]], 10), mat(0x2a2622)));
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2, s = 0.18 + hash(i + pc.x) * 0.08, r = mesh(rock(i % 5), mat(i % 3 ? 0x6a645c : 0x55504a), Math.sin(a) * 0.68, s * 0.22, Math.cos(a) * 0.68, 0, a + hash(i) * 2, 0);
      r.scale.set(s, s * 0.9, s * 0.85);
      g.add(r);
    }
    const log = mat(CHAR), ash = mat(0x8a847a);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.27 + 0.3, len = 0.32 + hash(i * 3) * 0.18, inn = V(Math.sin(a) * 0.05, 0.16, Math.cos(a) * 0.05), out = V(Math.sin(a) * len, 0.07, Math.cos(a) * len);
      g.add(along(mesh(cyl(0.055, 0.025, inn.distanceTo(out), 6), log), out, inn), mesh(ball(0.05, 6), ash, out.x, out.y, out.z));
    }
    for (let i = 0; i < 7; i++) g.add(mesh(box(0.06, 0.04, 0.05), log, Math.sin(i * 2.3) * (0.1 + i * 0.03), 0.085, Math.cos(i * 2.3) * (0.1 + i * 0.03), i, i * 0.7, 0));
    // The spit: a forked stick each side, and the rod across with something long burned black still on it.
    const stick = mat(0x5a4028);
    for (const s of [-1, 1]) {
      const top = V(s * 0.82, 0.62, 0);
      g.add(along(mesh(cyl(0.025, 0.03, 0.66, 5), stick), V(s * 0.84, -0.02, 0), top));
      for (const f of [-1, 1]) g.add(along(mesh(cyl(0.016, 0.02, 0.14, 4), stick), top, top.clone().add(V(0, 0.1, f * 0.08))));
    }
    g.add(mesh(cyl(0.018, 0.018, 1.8, 5), stick, 0, 0.66, 0, 0, 0, Math.PI / 2));
    const lump = mesh(ball(0.09, 6), mat(0x241a14), 0.05, 0.62, 0);
    lump.scale.set(1.8, 0.8, 0.8);
    g.add(lump);
  },

  note(pc, ctx, g) {
    // A sheet folded once and half opened, its corners curling, written over in a shaky hand; a pebble holds it down.
    const n = sheet(ctx, 0.3, 0.4, 6, (x, z) => 0.02 + (z > 0 ? z * 0.45 : 0) + Math.max(0, Math.abs(x) - 0.08) ** 2 * (z > 0 ? 0.6 : 1.5) + (z < -0.12 ? (z + 0.12) ** 2 * 1.2 : 0), (c, W, H) => {
      c.fillStyle = "#e2d4b0"; torn(c, W, H, 3, pc.x + pc.y); c.fill();
      c.strokeStyle = "#b8a680"; c.lineWidth = 1; c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W, H / 2); c.stroke();
      scrawl(c, 14, 18, W - 12, H - 12, 11, pc.x * 7 + pc.y, "rgba(60,40,26,0.85)", 1.6);
    });
    g.add(n, mesh(rock(3), mat(0x6a645c), -0.04, 0.03, -0.1, 0, 1, 0));
    g.children[1].scale.setScalar(0.09);
    g.rotation.y += 0.4;
  },

  page(pc, ctx, g) {
    // A soggy page afloat, sagging and rippled, a corner torn off and its ink run.
    const page = sheet(ctx, 0.3, 0.4, 6, (x, z) => Math.sin(x * 14 + z * 3) * 0.012 + (Math.abs(x) + Math.abs(z)) ** 2 * 0.08 - 0.01, (c, W, H) => {
      c.fillStyle = "#d8caa4"; torn(c, W, H, 3, pc.x * 3 + pc.y);
      c.save(); c.clip(); c.fill();
      c.fillStyle = "rgba(120,100,60,0.25)";
      for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(hash(i + pc.x) * W, hash(i + 9 + pc.y) * H, 20 + i * 8, 0, 6.3); c.fill(); }
      c.filter = "blur(1.5px)";
      scrawl(c, 12, 16, W - 12, H - 14, 10, pc.y * 5 + pc.x, "rgba(50,40,70,0.7)", 2);
      c.restore();
      c.globalCompositeOperation = "destination-out";
      c.beginPath(); c.moveTo(W, H * 0.7); c.lineTo(W * 0.78, H); c.lineTo(W, H); c.fill();
    });
    const p = new THREE.Group();
    p.add(page);
    p.position.y = 0.12;
    p.rotation.y = 0.7;
    g.add(p);
    return (t) => {
      p.position.y = 0.12 + Math.sin(t * 1.3 + pc.x) * 0.02;
      p.rotation.y = 0.7 + Math.sin(t * 0.4 + pc.y) * 0.2;
      p.rotation.x = Math.sin(t * 1.1 + pc.y) * 0.04;
      p.rotation.z = Math.sin(t * 0.9 + pc.x) * 0.04;
    };
  },

  pot(pc, ctx, g) {
    // A big round-bellied iron pot hung on a chain from a tripod of poles, over logs burning in a ring of stones.
    // Green and bubbling; a bone sticks out of it, and a ladle.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, s = 0.17 + hash(i * 5) * 0.06, r = mesh(rock(i % 5), mat(i % 2 ? 0x5a544c : 0x48433e), Math.sin(a) * 0.55, s * 0.2, Math.cos(a) * 0.55, 0, a, 0);
      r.scale.setScalar(s);
      g.add(r);
    }
    const wood = mat(0x3a2818), char = mat(CHAR);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + 0.4, out = V(Math.sin(a) * 0.45, 0.04, Math.cos(a) * 0.45), inn = V(Math.sin(a) * 0.06, 0.2, Math.cos(a) * 0.06);
      g.add(along(mesh(cyl(0.05, 0.045, out.distanceTo(inn), 6), wood), out, inn), mesh(ball(0.05, 6), char, inn.x, inn.y, inn.z));
    }
    const ember = mat(0x8a2a10, { emissive: 0xff4010 });
    for (let i = 0; i < 6; i++) g.add(mesh(box(0.06, 0.04, 0.05), ember, Math.sin(i * 2.4) * (0.08 + i * 0.03), 0.03, Math.cos(i * 2.4) * (0.08 + i * 0.03), i, i, 0));
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const f = mesh(geo("scn:flame", () => new THREE.ConeGeometry(0.08, 0.3, 6).translate(0, 0.15, 0)), glowMat(i ? 0xff8030 : 0xffc060, 0.85), Math.sin(i * 2.1) * 0.08 * (i ? 1 : 0), 0.08, Math.cos(i * 2.1) * 0.08 * (i ? 1 : 0));
      flames.push(f);
      g.add(f);
    }
    const fire = glow(0xff7020, 1.8, 0.7);
    fire.position.y = 0.15;
    g.add(fire);
    // The pot: little feet, the belly, a lip, two lugs and the bail it hangs by.
    const iron = mat(0x34343a, { metal: true });
    g.add(mesh(lathe("cauldron", [[0, 0.3], [0.2, 0.31], [0.38, 0.4], [0.5, 0.55], [0.52, 0.66], [0.47, 0.78], [0.44, 0.82], [0.5, 0.85], [0.5, 0.88], [0.42, 0.88], [0.4, 0.82], [0.44, 0.74], [0.47, 0.65], [0.45, 0.55], [0.34, 0.43], [0.18, 0.36], [0, 0.35]], 12), iron));
    for (let i = 0; i < 3; i++) g.add(mesh(cyl(0.04, 0.02, 0.1, 5), iron, Math.sin(i * 2.1) * 0.22, 0.27, Math.cos(i * 2.1) * 0.22));
    for (const s of [-1, 1]) g.add(mesh(torus(0.05, 0.015), iron, s * 0.53, 0.84, 0));
    g.add(mesh(torus(0.53, 0.016, Math.PI), iron, 0, 0.84, 0));
    // The tripod, lashed where the poles cross, and the chain down from there.
    const pole = mat(0x5a4028), apex = V(0, 1.85, 0);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.5, foot = V(Math.sin(a) * 0.85, 0, Math.cos(a) * 0.85), tip = apex.clone().add(apex.clone().sub(foot).normalize().multiplyScalar(0.18));
      g.add(along(mesh(cyl(0.032, 0.042, foot.distanceTo(tip), 6), pole), foot, tip));
    }
    g.add(mesh(cyl(0.065, 0.065, 0.12, 7), mat(0x8a7450), 0, 1.85, 0));
    chain(g, V(0, 1.8, 0), V(0, 1.38, 0), 0.03, iron);
    // The stew: its surface, bubbles that swell and burst, a bone and a ladle handle out over the rim, and steam.
    const soup = mesh(cyl(0.42, 0.42, 0.02, 12), mat(0x7aa04a, { emissive: 0x203010 }), 0, 0.77, 0);
    g.add(soup);
    // Both lean on the rim from the bottom of the pot, so that they stay when it is empty.
    longBone(g, V(0.04, 0.46, 0.02), V(0.36, 1.02, 0.24), 0.025, mat(OLD_BONE));
    g.add(along(mesh(cyl(0.015, 0.015, 0.74, 5), iron), V(-0.1, 0.46, -0.05), V(-0.5, 1.12, -0.24)), mesh(torus(0.025, 0.008), iron, -0.52, 1.15, -0.25, 0, 0.5, 0));
    const bubbles: THREE.Mesh[] = [], bubbleM = mat(0x9ac05a, { emissive: 0x304818 });
    for (let i = 0; i < 6; i++) {
      const b = mesh(ball(0.045, 6), bubbleM, Math.sin(i * 2.6) * (0.08 + i * 0.045), 0.78, Math.cos(i * 2.6) * (0.08 + i * 0.045));
      bubbles.push(b);
      g.add(b);
    }
    const steam = glow(0xd8e8c0, 1.1, 0.12);
    steam.position.y = 1.1;
    g.add(steam);
    // Drunk dry: a crust burnt on at the bottom, and nothing else.
    const crust = mesh(cyl(0.36, 0.3, 0.02, 12), mat(0x3a3a1c), 0, 0.445, 0);
    crust.visible = false;
    g.add(crust);
    return (t) => {
      const empty = !!Number(pc.s.empty);
      soup.visible = steam.visible = !empty;
      crust.visible = empty;
      for (const b of bubbles) b.visible = !empty;
      soup.position.y = 0.77 + Math.abs(Math.sin(t * 6)) * 0.012;
      bubbles.forEach((b, i) => { const k = (t * 1.3 + i * 0.37) % 1; b.scale.setScalar(k < 0.85 ? 0.3 + k : 0.01); });
      fire.material.opacity = 0.55 + Math.sin(t * 11) * 0.1;
      flames.forEach((f, i) => { const k = Math.sin(t * (9 + i * 3) + i) * 0.5 + Math.sin(t * 17.3 + i * 2) * 0.5; f.scale.set(1 - k * 0.1, 1 + k * 0.3, 1 - k * 0.1); });
      steam.material.opacity = 0.1 + Math.sin(t * 0.8 + pc.x) * 0.04;
    };
  },

  shelf(pc, ctx, g) {
    // A tall bookcase against the wall: sides, a back, a crown on top and a plinth below, three shelves of books of all
    // sizes, here and there a gap or a few laid flat. The bottom is stained and swollen with water, its books dark and
    // leaning. On top, a stack of books and a burned-down candle.
    const R = Number(pc.s.r), frame = mat(0x4a3220), back = mat(0x2e1e12), stain = mat(0x2a1c12);
    g.add(mesh(box(1.7, 2.3, 0.03), back, 0, 1.2, 0.02));
    for (const s of [-1, 1]) g.add(mesh(box(0.07, 2.36, 0.44), frame, s * 0.865, 1.18, 0.22), mesh(box(0.075, 0.42, 0.445), stain, s * 0.865, 0.21, 0.22));
    g.add(mesh(box(1.9, 0.07, 0.5), frame, 0, 2.375, 0.24), mesh(box(1.96, 0.06, 0.52), frame, 0, 2.44, 0.25), mesh(box(1.86, 0.03, 0.5), stain, 0, 2.34, 0.24));
    g.add(mesh(box(1.84, 0.3, 0.46), stain, 0, 0.15, 0.23));
    for (let r = 0; r < 3; r++) {
      const y = 0.3 + r * 0.75;
      if (r > 0) g.add(mesh(box(1.73, 0.04, 0.42), frame, 0, y - 0.02, 0.22));
      g.add(mesh(box(1.73, 0.05, 0.025), r ? frame : stain, 0, y - 0.025, 0.43, 0, 0, r ? 0 : 0.01));
    }
    // The books, merged by colour.
    const cols = [0x7a2f2a, 0x2f4a6a, 0x5a6a3a, 0x8a6a42, 0x5a3a5a, 0x3a3430];
    const parts = new Map<number, THREE.BufferGeometry[]>(), bands: THREE.BufferGeometry[] = [];
    let seed = pc.x * 13 + pc.y * 7 + R * 31;
    const rnd = () => hash(seed++);
    const put = (c: number, w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, ry = 0, pivot = 0) => {
      const b = new THREE.BoxGeometry(w, h, d).translate(pivot * w / 2, h / 2, 0).rotateZ(rz).rotateY(ry).translate(x, y, z);
      (parts.get(c) ?? parts.set(c, []).get(c)!).push(b);
    };
    const flat = (n: number, x: number, y: number, z: number) => {
      for (let k = 0; k < n; k++) {
        const c = r0 ? dim(cols[Math.floor(rnd() * 6)], 0.6) : cols[Math.floor(rnd() * 6)];
        put(c, 0.22 - k * 0.02 + rnd() * 0.04, 0.045, 0.2 + rnd() * 0.06, x, y + k * 0.047, z, 0, (rnd() - 0.5) * 0.4);
      }
    };
    let r0 = false;
    for (let r = 0; r < 3; r++) {
      const base = 0.3 + r * 0.75;
      r0 = r === 0;
      let x = -0.82;
      while (x < 0.8) {
        const i = Math.floor((x + 0.82) / 0.18), gap = (i + r + R) % 4 === 0 && r !== 2;
        if (gap) {
          const next = -0.82 + (i + 1) * 0.18;
          if (rnd() < 0.5 && next - x > 0.15) flat(1 + Math.floor(rnd() * 3), (x + next) / 2, base, 0.26);
          x = next + 0.002;
          continue;
        }
        const w = 0.05 + rnd() * 0.07, h = 0.3 + rnd() * 0.24, d = 0.24 + rnd() * 0.08, front = 0.41 - rnd() * 0.03;
        if (x + w > 0.82) break;
        const c = r0 ? dim(cols[Math.floor(rnd() * 6)], 0.6) : cols[Math.floor(rnd() * 6)];
        // The last before a gap leans over into it; on the wet shelf they lean anyway.
        const nextGap = (Math.floor((x + w + 0.06 + 0.82) / 0.18) + r + R) % 4 === 0 && r !== 2 && Math.floor((x + w + 0.06 + 0.82) / 0.18) !== i;
        if (nextGap) put(c, w, h, d, x + w, base, front - d / 2, -0.3, 0, -1);
        else if (r0 && rnd() < 0.4) put(c, w, h, d, x, base, front - d / 2, 0.08 + rnd() * 0.1, 0, 1);
        else {
          put(c, w, h, d, x + w / 2, base, front - d / 2);
          if (rnd() < 0.6) for (const k of [0.14, 0.84]) bands.push(new THREE.BoxGeometry(w + 0.004, 0.018, 0.006).translate(x + w / 2, base + h * k, front + 0.001));
        }
        x += w + 0.004;
      }
    }
    const top = 2.47;
    r0 = false;
    flat(3, R === 1 ? 0.45 : -0.5, top, 0.24);
    for (const [c, list] of parts) g.add(new THREE.Mesh(ctx.track(mergeGeometries(list)!), mat(c)));
    if (bands.length) g.add(new THREE.Mesh(ctx.track(mergeGeometries(bands)!), mat(0xb89850, { metal: true })));
    for (const list of [...parts.values(), bands]) for (const b of list) b.dispose();
    // The candle stub on its dish, wax run down it, long out.
    const cx = R === 1 ? -0.45 : 0.5, wax = mat(0xe8dcc0);
    g.add(mesh(cyl(0.07, 0.06, 0.015, 8), mat(BRASS, { metal: true }), cx, top + 0.008, 0.25), mesh(cyl(0.028, 0.034, 0.09, 7), wax, cx, top + 0.06, 0.25));
    g.add(mesh(box(0.02, 0.05, 0.02), wax, cx + 0.03, top + 0.04, 0.27), mesh(cyl(0.035, 0.035, 0.008, 7), wax, cx + 0.02, top + 0.018, 0.28), mesh(cyl(0.004, 0.004, 0.025, 3), mat(CHAR), cx, top + 0.115, 0.25));
  },

  table(pc, ctx, g) {
    // A plank table on turned legs, a bench along each side (one pushed back), and supper laid for four: pewter plates
    // and tankards, a loaf on a board, a jug and a candlestick. Long ago: a bone on a plate and a cup knocked over.
    const woods = [WOOD, 0x74512f, 0x63442a];
    for (let i = 0; i < 3; i++) g.add(mesh(box(1.66, 0.06, 0.29), mat(woods[i]), 0, 0.81, (i - 1) * 0.3));
    for (const s of [-1, 1]) g.add(mesh(box(1.46, 0.1, 0.05), mat(WOOD), 0, 0.73, s * 0.38), mesh(box(0.05, 0.1, 0.7), mat(WOOD), s * 0.71, 0.73, 0));
    const leg = lathe("tleg", [[0, 0], [0.05, 0], [0.05, 0.08], [0.032, 0.13], [0.045, 0.3], [0.03, 0.46], [0.042, 0.6], [0.048, 0.63], [0.048, 0.78], [0, 0.78]], 6);
    for (const [x, z] of [[-0.7, -0.36], [0.7, -0.36], [-0.7, 0.36], [0.7, 0.36]]) g.add(mesh(leg, mat(WOOD), x, 0, z));
    g.add(mesh(box(1.4, 0.04, 0.04), mat(WOOD), 0, 0.15, 0));
    for (const s of [-1, 1]) {
      const b = new THREE.Group(), bw = mat(0x5e4028);
      b.add(mesh(box(1.4, 0.05, 0.26), bw, 0, 0.45, 0));
      for (const x of [-0.55, 0.55]) b.add(mesh(slab("bleg", [[-0.11, 0], [-0.04, 0.06], [0.04, 0.06], [0.11, 0], [0.11, 0.43], [-0.11, 0.43]], 0.05), bw, x, 0, 0, 0, Math.PI / 2, 0));
      b.position.set(s > 0 ? 0 : 0.08, 0, s * (s > 0 ? 0.72 : 0.9));
      b.rotation.y = s > 0 ? 0 : 0.18;
      g.add(b);
    }
    const pewter = mat(0x9a9aa0, { metal: true }), top = 0.84;
    const plate = lathe("plate", [[0, 0.002], [0.1, 0], [0.15, 0.025], [0.14, 0.028], [0.09, 0.009], [0, 0.009]], 12);
    const tank = lathe("tankard", [[0, 0], [0.045, 0], [0.05, 0.01], [0.045, 0.11], [0.05, 0.12], [0.042, 0.12], [0.04, 0.03], [0, 0.03]], 9);
    let n = 0;
    for (const s of [-1, 1]) for (const x of [-0.42, 0.42]) {
      const z = s * 0.24;
      g.add(mesh(plate, pewter, x, top, z));
      const cx = x + (x > 0 ? 0.2 : -0.2), cz = z - s * 0.06;
      if (n === 2) g.add(mesh(tank, pewter, cx, top + 0.05, cz, 0, 0.4, Math.PI / 2));
      else g.add(mesh(tank, pewter, cx, top, cz), mesh(torus(0.032, 0.008, Math.PI), pewter, cx + 0.05, top + 0.06, cz, 0, 0, -Math.PI / 2));
      if (n === 1 || n === 3) longBone(g, V(x - 0.06, top + 0.02, z - 0.02), V(x + 0.05, top + 0.022, z + 0.04), 0.01, mat(OLD_BONE));
      g.add(mesh(box(0.012, 0.005, 0.14), mat(0xa0a0a8, { metal: true }), x + 0.17 * (x > 0 ? -1 : 1) * -1, top + 0.003, z + s * 0.02, 0, 0.1, 0));
      n++;
    }
    // The loaf on its board, scored across.
    g.add(mesh(box(0.36, 0.025, 0.22), mat(0x8a6a42), -0.05, top + 0.012, 0, 0, 0.2, 0));
    const loaf = mesh(ball(0.1, 8), mat(0xb07a3a), -0.05, top + 0.065, 0, 0, 0.2, 0);
    loaf.scale.set(1.4, 0.65, 0.9);
    g.add(loaf);
    for (let i = 0; i < 3; i++) g.add(mesh(box(0.012, 0.012, 0.11), mat(0x6a4422), -0.05 + Math.cos(0.2) * (i - 1) * 0.07, top + 0.125, -Math.sin(0.2) * (i - 1) * 0.07, 0, 0.2 + 0.4, 0));
    // A jug, and a candlestick with its stub.
    const clay = mat(0x9a5a3a);
    g.add(mesh(lathe("jug", [[0, 0], [0.08, 0], [0.11, 0.08], [0.1, 0.18], [0.06, 0.26], [0.065, 0.3], [0.078, 0.315], [0.06, 0.315], [0.05, 0.27], [0, 0.27]], 10), clay, 0.25, top, -0.02));
    g.add(mesh(torus(0.065, 0.014, Math.PI), clay, 0.36, top + 0.18, -0.02, 0, 0, -Math.PI / 2));
    const brass = mat(BRASS, { metal: true }), wax = mat(0xe8dcc0);
    g.add(mesh(lathe("cstick", [[0, 0], [0.07, 0], [0.07, 0.015], [0.025, 0.03], [0.018, 0.14], [0.04, 0.16], [0.04, 0.17], [0, 0.17]], 8), brass, 0.6, top, 0.02));
    g.add(mesh(cyl(0.022, 0.026, 0.07, 7), wax, 0.6, top + 0.205, 0.02), mesh(box(0.015, 0.04, 0.015), wax, 0.62, top + 0.19, 0.035));
  },

  bowl(pc, ctx, g) {
    // An offering bowl of beaten bronze on a little turned stand; when full, a heap of the offering in it.
    g.add(mesh(lathe("bstand", [[0, 0], [0.2, 0], [0.2, 0.04], [0.15, 0.07], [0.09, 0.1], [0.075, 0.24], [0.12, 0.29], [0.17, 0.31], [0.17, 0.34], [0, 0.34]], 8), mat(STONE)));
    const bronze = mat(0x8a6a3a, { metal: true });
    g.add(mesh(lathe("obowl2", [[0, 0], [0.12, 0], [0.13, 0.012], [0.26, 0.08], [0.32, 0.16], [0.33, 0.18], [0.3, 0.18], [0.24, 0.1], [0.1, 0.04], [0, 0.04]], 12), bronze, 0, 0.34, 0));
    g.add(mesh(torus(0.318, 0.012), mat(BRASS, { metal: true }), 0, 0.515, 0, Math.PI / 2, 0, 0));
    const c = Number(pc.s.c) % 4, col = [0xc99a3e, 0x7a2f2a, 0x7fc27a, 0xe6dcc4][c], m = mat(col), bit = mat(dim(col, 0.8));
    const stuff = new THREE.Group();
    stuff.add(mesh(lathe("heap", [[0.3, 0.165], [0.25, 0.18], [0.15, 0.205], [0, 0.22]], 10), m));
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4, r = 0.05 + (i % 4) * 0.05, x = Math.sin(a) * r, z = Math.cos(a) * r, y = 0.22 - r * r * 0.6;
      if (c === 1) stuff.add(mesh(ball(0.035, 6), bit, x, y + 0.02, z));
      else if (c === 2) stuff.add(mesh(box(0.08, 0.012, 0.04), bit, x, y + 0.01, z, 0.2, a, 0.15));
      else stuff.add(mesh(box(0.025, 0.02, 0.035), bit, x, y + 0.01, z, 0, a, 0));
    }
    stuff.position.y = 0.34;
    g.add(stuff);
    return () => { stuff.visible = !!Number(pc.s.full); };
  },

  journal(pc, ctx, g) {
    // A leather-bound book with a rounded, banded spine, brass corners and a strap buckled shut round the pages; a red
    // ribbon trails from it, and a quill lies beside.
    const leather = mat(0x5a2a1a), brass = mat(BRASS, { metal: true }), b = new THREE.Group();
    // Two boards and the pages between them, a few mm clear of both all round so no face lies on another.
    b.add(mesh(box(0.32, 0.014, 0.42), leather, 0, 0.007, 0), mesh(box(0.32, 0.014, 0.42), leather, 0, 0.059, 0));
    b.add(mesh(box(0.28, 0.032, 0.38), mat(0xd8c8a0), 0.012, 0.033, 0), mesh(box(0.22, 0.004, 0.32), mat(0x6a3424), 0.01, 0.068, 0));
    b.add(mesh(cyl(0.032, 0.032, 0.42, 8), leather, -0.155, 0.032, 0, Math.PI / 2, 0, 0));
    for (const z of [-0.12, 0, 0.12]) b.add(mesh(cyl(0.037, 0.037, 0.022, 8), mat(0x4a2014), -0.155, 0.032, z, Math.PI / 2, 0, 0));
    for (const z of [-1, 1]) b.add(mesh(box(0.045, 0.016, 0.045), brass, 0.15, 0.059, z * 0.2, 0, Math.PI / 4, 0), mesh(box(0.045, 0.018, 0.045), brass, 0.15, 0.007, z * 0.2, 0, Math.PI / 4, 0));
    const strap = mat(LEATHER);
    b.add(mesh(box(0.008, 0.078, 0.04), strap, 0.165, 0.033, 0.05), mesh(box(0.13, 0.006, 0.04), strap, 0.1, 0.07, 0.05));
    b.add(mesh(torus(0.022, 0.006), brass, 0.03, 0.074, 0.05, Math.PI / 2, 0, 0), mesh(box(0.05, 0.004, 0.006), brass, 0.035, 0.075, 0.05));
    b.add(mesh(box(0.016, 0.003, 0.12), mat(0x9a2424), 0.04, 0.02, -0.25, 0, 0.3, 0));
    b.rotation.y = 0.5;
    b.position.y = 0.004;
    g.add(b);
    const quill = new THREE.Group();
    quill.add(mesh(slab("vane", [[0, 0], [0.03, 0.08], [0.028, 0.2], [0, 0.26], [-0.012, 0.2], [-0.015, 0.08]], 0.004), mat(0xe8e4dc)), mesh(cyl(0.004, 0.004, 0.32, 4), mat(0xd8d0b8), 0, 0.12, 0));
    quill.position.set(0.3, 0.008, 0.06);
    quill.rotation.set(-Math.PI / 2, 0, -0.5);
    g.add(quill);
  },

  sign(pc, ctx, g) {
    // An iron bracket out from the wall, braced and scrolled, a crossbar at its end; the painted board hangs on two
    // chains below it and swings a little.
    const iron = mat(0x2e2c2a, { metal: true });
    g.add(mesh(box(0.16, 0.36, 0.03), iron, 0, 2.42, 0.015));
    for (const y of [2.29, 2.55]) g.add(mesh(ball(0.02, 5), iron, 0, y, 0.035));
    g.add(mesh(box(0.05, 0.05, 0.66), iron, 0, 2.5, 0.33), mesh(box(1.1, 0.04, 0.04), iron, 0, 2.5, 0.62), mesh(ball(0.04, 6), iron, 0, 2.5, 0.68));
    for (const s of [-1, 1]) g.add(mesh(ball(0.03, 5), iron, s * 0.56, 2.5, 0.62));
    g.add(along(mesh(box(0.03, 0.62, 0.03), iron), V(0, 2.22, 0.03), V(0, 2.5, 0.58)));
    g.add(mesh(torus(0.08, 0.012, Math.PI * 1.5), iron, 0, 2.39, 0.22, 0, Math.PI / 2, 0), mesh(torus(0.05, 0.01, Math.PI * 1.5), iron, 0, 2.43, 0.42, 0, -Math.PI / 2, Math.PI));
    const s = new THREE.Group();
    for (const x of [-0.45, 0.45]) chain(s, V(x, -0.02, 0), V(x, -0.2, 0), 0.025, iron);
    const crest = [[-0.66, -0.3], [0.66, -0.3], [0.66, 0.2], [0.34, 0.2], [0.24, 0.26], [0.12, 0.3], [0, 0.31], [-0.12, 0.3], [-0.24, 0.26], [-0.34, 0.2], [-0.66, 0.2]];
    const board = mesh(slab("signboard", crest, 0.05, 0.012), mat(0x4a3020), 0, -0.5, -0.03);
    const p = drawing(ctx, 1.2, 0.46, 256, (c, W, H) => { c.fillStyle = "#6b4a2e"; c.fillRect(0, 0, W, H); c.strokeStyle = "#3a2a1a"; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8); c.fillStyle = "#f6c050"; c.textAlign = "center"; c.textBaseline = "middle"; for (let s = 30; s > 12; s--) { c.font = `bold ${s}px serif`; if (c.measureText(String(pc.s.name)).width < W - 34) break; } c.fillText(String(pc.s.name), W / 2, H / 2); });
    p.position.set(0, -0.54, 0.01);
    s.add(board, p);
    for (const x of [-0.45, 0.45]) s.add(mesh(torus(0.03, 0.008), iron, x, -0.21, -0.03));
    s.position.set(0, 2.48, 0.62);
    g.add(s);
    return (t) => { s.rotation.x = Math.sin(t * 0.7 + pc.x) * 0.05; };
  },

  board(pc, ctx, g) {
    // A notice board of planks in a frame, a little roof over it; the menu scrawled straight on the wood, scraps of paper
    // nailed up under it, and a cleaver left stuck in the corner.
    const planks = [0x5a3a22, 0x50341e, 0x60402a, 0x55371f];
    for (let i = 0; i < 4; i++) g.add(mesh(box(0.31, 0.94, 0.04), mat(planks[i]), -0.48 + i * 0.32, 1.7, 0.03));
    const frame = mat(0x3e2816);
    for (const s of [-1, 1]) g.add(mesh(box(1.46, 0.08, 0.06), frame, 0, 1.7 + s * 0.5, 0.05), mesh(box(0.08, 1.08, 0.06), frame, s * 0.69, 1.7, 0.05));
    for (const s of [-1, 1]) g.add(mesh(box(0.84, 0.04, 0.2), frame, s * 0.38, 2.3, 0.1, 0, 0, s * -0.22));
    for (const [x, y] of [[-0.69, 2.2], [0.69, 2.2], [-0.69, 1.2], [0.69, 1.2]]) g.add(mesh(cyl(0.015, 0.015, 0.01, 5), mat(IRON, { metal: true }), x, y, 0.085, Math.PI / 2, 0, 0));
    const b = drawing(ctx, 1.3, 0.9, 512, (c, W) => {
      chalked(c, (pc.text ?? "").replace(/.*“|”.*/g, "").split(/(?<=\.) /), W * 0.07, W * 0.13, W * 0.86, W * 0.4, pc.x * 7 + pc.y * 13);
    });
    b.position.set(0, 1.7, 0.052);
    g.add(b);
    // Scraps nailed up where the writing isn't: unreadable from here.
    for (const [x, y, w, h, r] of [[-0.42, 1.34, 0.26, 0.2, 0.12], [0.12, 1.33, 0.2, 0.17, -0.08], [-0.5, 2.08, 0.18, 0.14, -0.15]]) {
      const sc = drawing(ctx, w, h, 64, (c, W, H) => { c.fillStyle = "#d8c8a0"; torn(c, W, H, 2, x * 10); c.fill(); scrawl(c, 6, 8, W - 6, H - 5, 6, y * 10, "rgba(60,40,26,0.8)", 1); });
      sc.position.set(x, y, 0.054);
      sc.rotation.z = r;
      g.add(sc, mesh(cyl(0.012, 0.012, 0.012, 5), mat(IRON, { metal: true }), x, y + h * 0.4, 0.058, Math.PI / 2, 0, 0));
    }
    const cleaver = new THREE.Group();
    cleaver.add(mesh(slab("cleaver", [[0, -0.06], [0.16, -0.06], [0.2, -0.03], [0.2, 0.06], [0, 0.06]], 0.008), mat(0x8a8a90, { metal: true }), 0, 0, 0, 0, -Math.PI / 2, 0));
    cleaver.add(mesh(cyl(0.018, 0.02, 0.13, 6), mat(0x3a2418), 0, 0.02, 0.26, Math.PI / 2, 0, 0));
    cleaver.position.set(0.5, 1.36, 0.0);
    cleaver.rotation.z = 0.5;
    g.add(cleaver);
  },

  // ------------------------------------------------ mysteries
  mappiece(pc, ctx, g) {
    // The same scrap of map as ever, its edges torn and its corners curling up off the floor.
    const curl = [0.05, 0.03, 0.065, 0.04];
    g.add(sheet(ctx, 0.5, 0.4, 8, (x, z) => {
      const k = (Math.abs(x) / 0.25) * (Math.abs(z) / 0.2), c = curl[(x > 0 ? 1 : 0) + (z > 0 ? 2 : 0)];
      return 0.02 + Math.max(0, k - 0.35) ** 2 * c * 5 + Math.sin(x * 9) * 0.003;
    }, (c, W, H) => {
      c.fillStyle = "#d8c8a0"; c.beginPath(); c.moveTo(4, 8);
      for (let i = 1; i < 6; i++) c.lineTo(4 + ((W - 14) * i) / 6, 8 - (i / 6) * 6 + (hash(i) - 0.5) * 5);
      c.lineTo(W - 10, 2); c.lineTo(W - 2, H - 12);
      for (let i = 1; i < 6; i++) c.lineTo(W - 2 - ((W - 16) * i) / 6, H - 12 + (i / 6) * 10 + (hash(i + 7) - 0.5) * 6);
      c.lineTo(14, H - 2); c.closePath(); c.fill();
      c.strokeStyle = "#b09870"; c.lineWidth = 2; c.stroke();
      c.strokeStyle = "#7a5a30"; c.lineWidth = 3; c.beginPath(); c.moveTo(20, 30); c.lineTo(60, 30); c.lineTo(60, 70); c.lineTo(100, 70); c.stroke();
    }));
  },
  xmark(pc, ctx, g) {
    const x = drawing(ctx, 0.9, 0.9, 64, (c, W) => { c.strokeStyle = "rgba(230,220,200,0.55)"; c.lineWidth = 6; c.beginPath(); c.moveTo(10, 10); c.lineTo(W - 10, W - 10); c.moveTo(W - 10, 10); c.lineTo(10, W - 10); c.stroke(); });
    x.rotation.x = -Math.PI / 2;
    x.position.y = 0.02;
    // Once dug: a pit with a lip of thrown earth, the heap beside it with clods rolled off, and the spade left in it.
    const dug = new THREE.Group(), earth = mat(EARTH), dark = mat(0x45321f), light = mat(0x75583a);
    dug.add(mesh(lathe("pitlip2", [[0.52, 0], [0.46, 0.02], [0.4, 0.05], [0.34, 0.048], [0.29, 0.028], [0.25, 0.006]], 12), earth));
    dug.add(mesh(cyl(0.255, 0.255, 0.006, 12), mat(0x0c0a08), 0, 0.005, 0));
    const heap = mesh(lathe("heap2", [[0.46, 0], [0.42, 0.03], [0.33, 0.12], [0.22, 0.24], [0.1, 0.33], [0, 0.34]], 9), earth, 0.82, 0, 0.05);
    heap.scale.set(1, 1, 0.85);
    dug.add(heap);
    // Lumps on the heap, so it reads as dug earth and not a smooth mound.
    for (let i = 0; i < 7; i++) {
      const a = i * 2.6, r = 0.1 + (i % 3) * 0.1, lump = mesh(rock(i % 5), i % 2 ? light : earth, 0.82 + Math.sin(a) * r, 0.34 - r * r * 1.6 - 0.02, 0.05 + Math.cos(a) * r * 0.85, 0, a, 0);
      lump.scale.setScalar(0.13 + (i % 3) * 0.03);
      dug.add(lump);
    }
    for (let i = 0; i < 9; i++) {
      const a = i * 2.2, r = 0.42 + hash(i) * 0.2, s = 0.06 + hash(i + 4) * 0.08;
      const cl = mesh(rock(i % 5), i % 3 ? light : dark, 0.82 + Math.sin(a) * r, s * 0.25, 0.05 + Math.cos(a) * r * 0.85, 0, a, 0);
      cl.scale.setScalar(s);
      dug.add(cl);
    }
    for (let i = 0; i < 3; i++) { const cl = mesh(rock(i), dark, -0.4 + i * 0.25, 0.03, 0.55 - i * 0.05, 0, i, 0); cl.scale.setScalar(0.1); dug.add(cl); }
    const spade = new THREE.Group(), wood = mat(0x6b4a2e), iron = mat(0x5a5a60, { metal: true });
    spade.add(mesh(slab("spade", [[-0.1, 0.1], [0.1, 0.1], [0.1, -0.08], [0.05, -0.15], [0, -0.17], [-0.05, -0.15], [-0.1, -0.08]], 0.012), iron));
    spade.add(mesh(cyl(0.028, 0.035, 0.1, 6), iron, 0, 0.14, 0), mesh(cyl(0.02, 0.022, 0.72, 6), wood, 0, 0.53, 0));
    spade.add(mesh(torus(0.06, 0.012, Math.PI), wood, 0, 0.9, 0), mesh(cyl(0.014, 0.014, 0.12, 5), wood, 0, 0.96, 0, 0, 0, Math.PI / 2));
    spade.position.set(0.78, 0.2, 0.02);
    spade.rotation.set(0.1, 0.7, 0.35);
    dug.add(spade);
    g.add(x, dug);
    return () => { const d = !!pc.s.dug; g.visible = SEEN.by(pc); x.visible = !d; dug.visible = d; };
  },
};
