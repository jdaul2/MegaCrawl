// The pieces of puzzles, scenes and mysteries (game/setpieces.ts), as small models that move with their state. Built
// from plain shapes in flat colours, like the rest of the scenery. A piece on a wall stands with its back to the wall's
// face at z = 0, facing +z into the room; one on the floor stands at the middle of its cell.
import * as THREE from "three";
import { TILE, WALL_HEIGHT } from "../constants";
import { F, isSolid } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import type { Piece } from "../game/setpieces";
import { WALLED, beam } from "../game/setpieces";
import { CONSTELLATIONS } from "../game/mysteries";
import type { Item } from "../game/items";
import { decorMaterial } from "./decor";
import { itemMesh } from "./itemmodels";
import { buildProp } from "./props";

export interface PieceView {
  group: THREE.Group;
  update(time: number, dt: number): void;
}

export interface PieceCtx {
  level: Level;
  gy(x: number, y: number): number;
  /** The lowest ceiling over a cell, from the same zero as `gy`. */
  ceiling(x: number, y: number): number;
  track<T extends { dispose(): void }>(t: T): T;
}

// ------------------------------------------------------------------ shared stuff

const mats = new Map<string, THREE.Material>();
function mat(colour: number, o: { emissive?: number; metal?: boolean; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  const k = `${colour}:${o.emissive ?? 0}:${o.metal ? 1 : 0}:${o.side ?? 0}`;
  let m = mats.get(k) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: colour, roughness: o.metal ? 0.45 : 0.9, metalness: o.metal ? 0.6 : 0, flatShading: true, emissive: o.emissive ?? 0, side: o.side ?? THREE.FrontSide });
    mats.set(k, m);
  }
  return m;
}
function glowMat(colour: number, opacity = 0.8): THREE.MeshBasicMaterial {
  const k = `g${colour}:${opacity}`;
  let m = mats.get(k) as THREE.MeshBasicMaterial | undefined;
  if (!m) { m = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }); mats.set(k, m); }
  return m;
}
let haloTex: THREE.Texture | undefined;
function halo(): THREE.Texture {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!, gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return (haloTex = new THREE.CanvasTexture(c));
}
function glow(colour: number, size: number, opacity = 0.7): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.set(size, size, 1);
  return s;
}

const geos = new Map<string, THREE.BufferGeometry>();
function geo(k: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geos.get(k);
  if (!g) { g = make(); geos.set(k, g); }
  return g;
}
const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (r1: number, r2: number, h: number, n = 8) => geo(`c${r1},${r2},${h},${n}`, () => new THREE.CylinderGeometry(r1, r2, h, n));
const ball = (r: number, n = 8) => geo(`s${r},${n}`, () => new THREE.SphereGeometry(r, n, Math.max(4, n / 2)));
const torus = (r: number, t: number, arc = Math.PI * 2) => geo(`t${r},${t},${arc}`, () => new THREE.TorusGeometry(r, t, 5, 12, arc));

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}

/** A plane with a drawing on it, its own texture. */
function drawing(ctx: PieceCtx, w: number, h: number, px: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, opts: { glow?: boolean; opacity?: number } = {}): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = px;
  c.height = Math.round((px * h) / w);
  draw(c.getContext("2d")!, c.width, c.height);
  const tex = ctx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = ctx.track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: opts.opacity ?? 1, depthWrite: false, blending: opts.glow ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2 }));
  return new THREE.Mesh(ctx.track(new THREE.PlaneGeometry(w, h)), m);
}

const STONE = 0x8c867c, DARK = 0x3a342e, WOOD = 0x6b4a2e, IRON = 0x5c5b62, BRASS = 0xb08a48, BONE = 0xe6dcc4, CLOTH = 0x6a5a3a;

// ------------------------------------------------------------------ the models

type Build = (pc: Piece, ctx: PieceCtx, g: THREE.Group) => ((time: number, dt: number) => void) | void;

/** A simple robed figure, about the height of a person; `arms`: how they are held. */
function figure(colour: number, arms: "point" | "speak" | "fear"): THREE.Group {
  const f = new THREE.Group(), m = mat(colour);
  f.add(mesh(box(0.9, 0.3, 0.9), mat(0x6e6a62), 0, 0.15, 0));
  f.add(mesh(cyl(0.18, 0.42, 1.5, 7), m, 0, 1.05, 0));
  f.add(mesh(ball(0.2, 7), m, 0, 2.0, 0));
  const arm = (side: number, rx: number, rz: number) => { const a = mesh(cyl(0.07, 0.07, 0.7, 5), m, side * 0.3, 1.55, 0, rx, 0, rz); a.geometry.translate(0, 0, 0); f.add(a); };
  if (arms === "point") { arm(1, Math.PI / 2, 0); arm(-1, 0, -0.2); f.children[f.children.length - 2].position.set(0.25, 1.65, 0.35); }
  else if (arms === "speak") { arm(1, -0.6, -0.5); arm(-1, 0, 0.2); }
  else { arm(1, 0, -2.6); arm(-1, 0, 2.6); f.children[f.children.length - 2].position.set(0.35, 2.1, 0); f.children[f.children.length - 1].position.set(-0.35, 2.1, 0); }
  return f;
}

function bellShape(r: number): THREE.BufferGeometry {
  return geo(`bell${r}`, () => new THREE.LatheGeometry([[0, -r * 0.05], [r * 1.05, 0], [r, r * 0.15], [r * 0.72, r * 0.6], [r * 0.6, r * 1.1], [r * 0.45, r * 1.3], [0, r * 1.35]].map(([a, b]) => new THREE.Vector2(a, b)), 10));
}

function skeleton(pose: string): THREE.Group {
  const s = new THREE.Group(), b = mat(BONE);
  const lim = (x: number, y: number, z: number, len: number, rx = 0, rz = 0) => s.add(mesh(cyl(0.045, 0.04, len, 5), b, x, y, z, rx, 0, rz));
  if (pose === "sit") {
    s.add(mesh(ball(0.16, 7), b, 0, 1.0, -0.1));
    for (let i = 0; i < 4; i++) s.add(mesh(torus(0.16 - i * 0.015, 0.02, Math.PI), b, 0, 0.75 - i * 0.09, -0.05, 0, 0, 0));
    lim(0, 0.6, -0.05, 0.5);
    lim(0.12, 0.15, 0.3, 0.6, Math.PI / 2); lim(-0.12, 0.15, 0.3, 0.6, Math.PI / 2);
    lim(0.25, 0.55, 0.15, 0.5, 0.8, 0.3); lim(-0.25, 0.55, 0.15, 0.5, 0.8, -0.3);
    return s;
  }
  s.add(mesh(ball(0.16, 7), b, 0, 1.85, 0));
  for (let i = 0; i < 4; i++) s.add(mesh(torus(0.17 - i * 0.015, 0.022, Math.PI), b, 0, 1.55 - i * 0.1, 0));
  lim(0, 1.3, 0, 0.7);
  lim(0.12, 0.45, 0, 0.9); lim(-0.12, 0.45, 0, 0.9);
  lim(-0.3, 1.45, 0, 0.6, 0, 0.4);
  lim(0.3, 1.9, 0.1, 0.6, -0.3, -0.2);
  const sword = new THREE.Group();
  sword.add(mesh(box(0.06, 1.1, 0.02), mat(0xc8c8d0, { metal: true }), 0, 0.55, 0), mesh(box(0.3, 0.05, 0.05), mat(BRASS, { metal: true }), 0, 0, 0));
  sword.position.set(0.42, 2.15, 0.15);
  sword.rotation.z = -0.25;
  s.add(sword);
  return s;
}

/** The scenery's own pile of bones (props.ts), moved from against a wall to the middle of the cell. */
let bonesGeo: THREE.BufferGeometry | undefined, decorMat: THREE.Material | undefined;
function bonePile(n: number): THREE.Group {
  bonesGeo ??= buildProp("bones", { rock: 0x808080, light: 0xffffff, accent: 0x808080 }).solid!.translate(-0.05, 0, -0.28);
  decorMat ??= decorMaterial();
  const p = new THREE.Group();
  // A bigger pile is the same one again, turned about.
  for (let i = 0; i <= n; i++) p.add(mesh(bonesGeo, decorMat, Math.sin(i * 2.1) * 0.2 * Math.min(i, 1), 0, Math.cos(i * 2.1) * 0.2 * Math.min(i, 1), 0, i * 2.4, 0));
  p.scale.setScalar(1.3);
  return p;
}

/** A floor item's own model, as it would lie on the floor; given back with the level. */
function lying(ctx: PieceCtx, cls: Item["cls"], sub: string): THREE.Object3D {
  const o = itemMesh({ uid: 0, cls, sub, quantity: 1, plus: 0 });
  // Let go of it as renderer.ts does a floor item.
  ctx.track({ dispose: () => o.traverse((x) => {
    (x.userData.release as (() => void) | undefined)?.();
    if (!(x instanceof THREE.Mesh)) return;
    if (!x.geometry.userData.shared) x.geometry.dispose();
    for (const m of [x.material].flat() as THREE.Material[]) m.dispose();
  }) });
  return o;
}

const BUILD: Partial<Record<Piece["kind"], Build>> = {
  seal(pc, ctx, g) {
    const slab = mesh(box(1.7, 2.7, 0.06), mat(0x7e786e), 0, 1.35, 0.03);
    const frame = mesh(box(1.9, 0.2, 0.12), mat(0x5e584f), 0, 2.75, 0.06);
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
    emblem.position.set(0, 1.9, 0.07);
    g.add(slab, frame, emblem);
    let word: THREE.Mesh | undefined;
    const cell = ctx.level.idx(pc.x, pc.y);
    return (t) => {
      g.visible = ctx.level.feat[cell] !== F.FLOOR;
      if (pc.s.word && !word && !pc.s.done) {
        word = drawing(ctx, 1.5, 0.45, 256, (c, W, H) => { c.font = "bold 60px serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.shadowColor = "#6fd0ff"; c.shadowBlur = 18; c.fillStyle = "#bfefff"; c.fillText(String(pc.s.word).toUpperCase(), W / 2, H / 2); }, { glow: true });
        word.position.set(0, 1.1, 0.08);
        g.add(word);
      }
      if (word) (word.material as THREE.MeshBasicMaterial).opacity = 0.7 + Math.sin(t * 3) * 0.25;
    };
  },
  plate(pc, ctx, g) {
    const p = mesh(box(1.3, 0.1, 1.3), mat(0x7a7268), 0, 0.03, 0);
    g.add(p, mesh(box(1.5, 0.04, 1.5), mat(0x4a443c), 0, 0.0, 0));
    return () => { p.position.y = 0.03 - 0.06 * Math.min(1, Number(pc.s.w) / Math.max(1, Number(pc.s.need))); };
  },
  gauge(pc, ctx, g) {
    g.add(mesh(cyl(0.42, 0.42, 0.06, 16), mat(BRASS, { metal: true }), 0, 1.6, 0.03, Math.PI / 2));
    g.add(mesh(cyl(0.36, 0.36, 0.02, 16), mat(0xe8dfc8), 0, 1.6, 0.07, Math.PI / 2));
    const ang = (r: number) => -2.2 + (4.4 * Math.min(1.4, r)) / 1.4;
    const notch = mesh(box(0.04, 0.12, 0.02), mat(0xb03020), 0, 0, 0.09);
    notch.position.set(Math.sin(ang(1)) * 0.3, 1.6 + Math.cos(ang(1)) * 0.3, 0.09);
    notch.rotation.z = -ang(1);
    const needle = new THREE.Group();
    needle.add(mesh(box(0.025, 0.3, 0.01), mat(0x202020), 0, 0.15, 0));
    needle.position.set(0, 1.6, 0.095);
    g.add(notch, needle);
    let a = ang(0);
    return (_t, dt) => { const want = ang(Number(pc.s.w) / Math.max(1, Number(pc.s.need))); a += (want - a) * Math.min(1, dt * 4); needle.rotation.z = -a; };
  },
  candle(pc, ctx, g) {
    g.add(mesh(cyl(0.2, 0.28, 0.9, 7), mat(IRON, { metal: true }), 0, 0.45, 0), mesh(cyl(0.07, 0.07, 0.5, 7), mat(0xeee4cc), 0, 1.15, 0));
    const flame = mesh(geo("flame", () => new THREE.ConeGeometry(0.05, 0.16, 6)), glowMat(0xffc060, 0.95), 0, 1.5, 0), light = glow(0xffb050, 0.9, 0.6);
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
    for (const a of [0, 2.1, 4.2]) g.add(mesh(cyl(0.03, 0.03, 0.9, 4), mat(IRON, { metal: true }), Math.sin(a) * 0.2, 0.42, Math.cos(a) * 0.2, Math.cos(a) * 0.2, 0, -Math.sin(a) * 0.2));
    g.add(mesh(geo("bowl", () => new THREE.CylinderGeometry(0.45, 0.25, 0.25, 9, 1, true)), mat(IRON, { metal: true, side: THREE.DoubleSide }), 0, 0.9, 0));
    const coals = mesh(cyl(0.4, 0.4, 0.05, 9), mat(0x2a1a12, { emissive: 0x401000 }), 0, 0.95, 0);
    const fire = new THREE.Group(), light = glow(0xff8030, 2.4, 0.6);
    for (let i = 0; i < 5; i++) fire.add(mesh(geo("fire", () => new THREE.ConeGeometry(0.14, 0.5, 5)), glowMat(i % 2 ? 0xff9030 : 0xffd060, 0.85), Math.sin(i * 2.4) * 0.18, 1.15, Math.cos(i * 2.4) * 0.18));
    light.position.y = 1.3;
    g.add(coals, fire, light);
    return (t) => {
      const lit = !!Number(pc.s.lit);
      fire.visible = light.visible = lit;
      (coals.material as THREE.MeshStandardMaterial) = lit ? mat(0x2a1a12, { emissive: 0x401000 }) : mat(0x222222);
      if (lit) fire.children.forEach((f, i) => { f.scale.y = 0.8 + Math.sin(t * 9 + i * 2) * 0.3; });
    };
  },
  crack(pc, ctx, g) {
    g.add(mesh(box(0.08, 0.9, 0.02), glowMat(0xfff3c0, 0.95), 0, 1.4, 0.02), glow(0xfff0b0, 1.2, 0.8));
    (g.children[1] as THREE.Sprite).position.set(0, 1.4, 0.1);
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
    g.add(mesh(box(0.9, 0.3, 0.9), mat(0x6e6a62), 0, 0.15, 0), mesh(cyl(0.15, 0.25, 1.1, 6), mat(STONE), 0, 0.85, 0));
    const turn = new THREE.Group();
    turn.add(mesh(geo("mframe", () => new THREE.TorusGeometry(0.42, 0.05, 5, 16)), mat(BRASS, { metal: true }), 0, 0, 0));
    turn.add(mesh(geo("mglass", () => new THREE.CircleGeometry(0.4, 16)), new THREE.MeshStandardMaterial({ color: 0xcfe6f2, metalness: 1, roughness: 0.05, side: THREE.DoubleSide }), 0, 0, 0.01));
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
    g.add(mesh(box(1.3, 0.9, 0.9), mat(0x857c70), 0, 0.45, 0), mesh(box(1.45, 0.12, 1.05), mat(0x9a9284), 0, 0.95, 0));
    const shine = glow(0xffe08a, 1.6, 0);
    shine.position.y = 1.3;
    g.add(shine);
    return (t) => { shine.material.opacity = pc.s.done ? 0.5 + Math.sin(t * 2) * 0.2 : 0.12 + Math.sin(t * 1.3) * 0.06; };
  },
  bell(pc, ctx, g) {
    const r = 0.38 - Number(pc.s.pitch) * 0.05, swing = new THREE.Group();
    swing.add(mesh(cyl(0.015, 0.015, 0.6, 4), mat(IRON), 0, -0.3, 0));
    const b = mesh(bellShape(r), mat(0xc99a3e, { metal: true }), 0, -0.6 - r * 1.35, 0);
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
    const h = pc.s.under ? 0.85 : 1.25;
    g.add(mesh(box(0.42, 0.72, 0.06), mat(0x77767e, { metal: true }), 0, h, 0.03), mesh(box(0.07, 0.56, 0.02), mat(0x080808), 0, h, 0.065));
    const arm = new THREE.Group();
    arm.add(mesh(cyl(0.03, 0.034, 0.5, 6), mat(0x9a99a2, { metal: true }), 0, 0.25, 0), mesh(cyl(0.06, 0.06, 0.16, 8), mat(0xa86a34), 0, 0.55, 0));
    arm.position.set(0, h, 0.08);
    g.add(arm);
    let a = 0.55;
    return (_t, dt) => { const want = Number(pc.s.down) || pc.s.done ? Math.PI - 0.55 : 0.55; a += Math.sign(want - a) * Math.min(Math.abs(want - a), dt * 7); arm.rotation.x = a; };
  },
  dial(pc, ctx, g) {
    const sky = pc.s.ring !== undefined;
    g.add(mesh(cyl(0.45, 0.45, 0.08, 18), mat(sky ? 0x2a3050 : 0x6a645a, { metal: sky }), 0, 1.5, 0.04, Math.PI / 2));
    const face = new THREE.Group();
    face.position.set(0, 1.5, 0.09);
    if (sky) {
      face.add(drawing(ctx, 0.84, 0.84, 128, (c, W) => {
        c.fillStyle = "#e8c070";
        CONSTELLATIONS.forEach((_n, i) => { const a = (i / CONSTELLATIONS.length) * Math.PI * 2; for (let k = 0; k <= i % 3 + 1; k++) { c.beginPath(); c.arc(W / 2 + Math.sin(a) * (40 - k * 9), W / 2 - Math.cos(a) * (40 - k * 9), 4, 0, 6.3); c.fill(); } });
        c.strokeStyle = "#e8c070"; c.lineWidth = 3; c.beginPath(); c.moveTo(W / 2, 6); c.lineTo(W / 2, 20); c.stroke();
      }));
    } else face.add(mesh(box(0.04, 0.36, 0.02), mat(0x202020), 0, 0.16, 0));
    g.add(face);
    let a = 0;
    return (t, dt) => {
      if (sky) { const want = -(Number(pc.s.c) / CONSTELLATIONS.length) * Math.PI * 2; a += (want - a) * Math.min(1, dt * 6); face.rotation.z = a; }
      else { const k = t - Number(pc.s.at); face.rotation.z = k >= 0 && k < 1.8 ? -(k / 1.8) * Math.PI * 2 : 0; }
    };
  },
  lantern(pc, ctx, g) {
    g.add(mesh(box(0.4, 0.06, 0.4), mat(IRON, { metal: true }), 0, 0.03, 0), mesh(box(0.32, 0.5, 0.32), glowMat(0xffd070, 0.85), 0, 0.32, 0), mesh(geo("lroof", () => new THREE.ConeGeometry(0.28, 0.22, 4)), mat(IRON, { metal: true }), 0, 0.68, 0, 0, Math.PI / 4));
    const halo = glow(0xffc060, 3, 0.55);
    halo.position.y = 0.4;
    const light = new THREE.PointLight(0xffc070, 6, 9, 1.6);
    light.position.y = 0.6;
    g.add(halo, light);
    return () => { g.position.set((pc.x + 0.5) * TILE, ctx.gy(pc.x, pc.y), (pc.y + 0.5) * TILE); };
  },
  statue(pc, ctx, g) { g.add(figure(0x9a948a, pc.s.pose === "speak" ? "speak" : "point")); },
  victim(pc, ctx, g) { const f = figure(0x8c8478, "fear"); f.rotation.y = Math.PI; g.add(f); },
  mark(pc, ctx, g) {
    const m = mesh(geo("groove", () => new THREE.CircleGeometry(0.5, 10)), mat(0x241f1a), 0, 0.02, 0, -Math.PI / 2);
    m.scale.set(0.5, 1.4, 1);
    g.add(m);
    return (t) => { (m.material as THREE.MeshStandardMaterial) = pc.s.done ? mat(0x241f1a, { emissive: 0x403000 }) : mat(0x241f1a); };
  },
  valve(pc, ctx, g) {
    g.add(mesh(cyl(0.08, 0.08, 0.3, 6), mat(IRON, { metal: true }), 0, 1.1, 0.15, Math.PI / 2));
    const wheel = new THREE.Group();
    wheel.add(mesh(torus(0.35, 0.04), mat(0x8a3a20, { metal: true })));
    for (let i = 0; i < 3; i++) wheel.add(mesh(box(0.7, 0.04, 0.04), mat(0x8a3a20, { metal: true }), 0, 0, 0, 0, 0, (i * Math.PI) / 3));
    wheel.position.set(0, 1.1, 0.3);
    g.add(wheel, mesh(cyl(0.07, 0.07, 1.4, 6), mat(0x6a5040, { metal: true }), 0.4, 0.9, 0.06, 0, 0, Math.PI / 2));
    return (t) => { const k = t - Number(pc.s.t); wheel.rotation.z = Number(pc.s.t) >= 0 ? -Math.min(1, Math.max(0, k) / 2) * Math.PI * 3 : 0; };
  },

  // ------------------------------------------------ scenes
  skeleton(pc, ctx, g) { g.add(skeleton(String(pc.s.pose))); },
  corpse(pc, ctx, g) {
    const c = [0x4a3a2a, 0x3e4a2c, 0x5a4030, 0x403838][Number(pc.s.c) % 4];
    const b = mesh(ball(0.5, 7), mat(c), 0, 0.2, 0);
    b.scale.set(0.7, 0.35, 1.3);
    g.add(b, mesh(ball(0.22, 6), mat(c), 0, 0.2, 0.7));
    for (let i = 0; i < 3; i++) g.add(mesh(torus(0.22, 0.025, Math.PI), mat(BONE), 0, 0.3, -0.2 + i * 0.2, 0, Math.PI / 2, 0));
    g.rotation.y = Number(pc.s.r) * 0.8;
  },
  lamp(pc, ctx, g) {
    g.add(mesh(box(0.26, 0.36, 0.26), glowMat(0xffd070, 0.9), 0, 0.2, 0), mesh(geo("lroof", () => new THREE.ConeGeometry(0.28, 0.22, 4)), mat(IRON, { metal: true }), 0, 0.48, 0, 0, Math.PI / 4));
    const h = glow(0xffb050, 2.2, 0.6);
    h.position.y = 0.3;
    g.add(h);
    return (t) => { h.material.opacity = 0.5 + Math.sin(t * 7) * 0.08; };
  },
  bedroll(pc, ctx, g) { g.add(mesh(box(0.8, 0.1, 1.7), mat(CLOTH), 0, 0.05, 0), mesh(cyl(0.16, 0.16, 0.8, 7), mat(0x7a6a4a), 0, 0.16, 0.75, 0, 0, Math.PI / 2)); },
  ashes(pc, ctx, g) {
    g.add(mesh(cyl(0.5, 0.55, 0.05, 9), mat(0x2a2622), 0, 0.02, 0));
    for (let i = 0; i < 4; i++) g.add(mesh(cyl(0.05, 0.05, 0.7, 5), mat(0x1a1410), 0, 0.08, 0, Math.PI / 2, i * 0.8, 0.1));
    for (let i = 0; i < 7; i++) g.add(mesh(ball(0.1, 5), mat(0x5a544c), Math.sin(i * 0.9) * 0.62, 0.06, Math.cos(i * 0.9) * 0.62));
  },
  /** Tied off on the balcony and run out over the edge: down into the cloud, or cut a little way down. */
  rope(pc, ctx, g) {
    // Knotted round the handrail (decor.ts: the rail is TILE / 2 - 0.12 out, its top about 1.06 up), then over and down the outside of the ledge.
    const r = mat(0x8a7450), rail = TILE / 2 - 0.12, out = TILE / 2 + 0.14, top = 1.07, drop = Number(pc.s.cut) ? 2.4 : 40;
    g.add(mesh(torus(0.1, 0.04, Math.PI * 2), r, 0, top - 0.04, rail, 0, Math.PI / 2, 0), mesh(ball(0.07, 6), r, 0, top - 0.14, rail - 0.06));
    g.add(mesh(cyl(0.032, 0.032, out - rail, 5), r, 0, top, (rail + out) / 2, Math.PI / 2, 0, 0));
    g.add(mesh(cyl(0.032, 0.032, drop, 5), r, 0, top - drop / 2, out));
    // Slack left coiled on the floor, and the length from it up to the knot.
    for (let i = 0; i < 3; i++) g.add(mesh(torus(0.22 - i * 0.03, 0.035, Math.PI * 2), r, 0.25, 0.03 + i * 0.05, rail - 0.55, Math.PI / 2, 0, 0));
    const a = new THREE.Vector3(0.25, 0.14, rail - 0.55), b = new THREE.Vector3(0, top - 0.06, rail - 0.04), up = mesh(cyl(0.035, 0.035, a.distanceTo(b), 5), r, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    up.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(up);
    if (Number(pc.s.cut)) for (let i = 0; i < 3; i++) g.add(mesh(cyl(0.012, 0.004, 0.14, 3), r, Math.sin(i * 2.1) * 0.02, top - drop - 0.05, out + Math.cos(i * 2.1) * 0.02, 0.3 * Math.cos(i * 2.1), 0, 0.3 * Math.sin(i * 2.1)));
  },
  note(pc, ctx, g) { g.add(mesh(box(0.3, 0.01, 0.4), mat(0xe2d4b0), 0, 0.02, 0, 0, 0.4)); },
  page(pc, ctx, g) {
    const p = mesh(box(0.3, 0.01, 0.4), mat(0xd8caa4), 0, 0.12, 0, 0, 0.7);
    g.add(p);
    return (t) => { p.position.y = 0.12 + Math.sin(t * 1.3 + pc.x) * 0.02; p.rotation.y = 0.7 + Math.sin(t * 0.4 + pc.y) * 0.2; };
  },
  drag(pc, ctx, g) {
    for (const s of [-0.15, 0.15]) { const m = mesh(geo("streak", () => new THREE.PlaneGeometry(0.12, 1)), mat(0x1a1612), s, 0.015, -TILE * 1.3, -Math.PI / 2); m.scale.y = TILE * 2.6; g.add(m); }
    g.rotation.y += Math.PI;
  },
  pot(pc, ctx, g) {
    g.add(mesh(geo("pot", () => new THREE.CylinderGeometry(0.5, 0.38, 0.6, 10)), mat(0x34343a, { metal: true }), 0, 0.5, 0));
    const soup = mesh(cyl(0.46, 0.46, 0.03, 10), mat(0x7aa04a, { emissive: 0x203010 }), 0, 0.78, 0);
    const fire = glow(0xff7020, 1.8, 0.7);
    fire.position.y = 0.15;
    g.add(soup, fire);
    for (let i = 0; i < 3; i++) g.add(mesh(cyl(0.03, 0.03, 0.9, 4), mat(IRON), Math.sin(i * 2.1) * 0.5, 0.4, Math.cos(i * 2.1) * 0.5, Math.cos(i * 2.1) * 0.15, 0, -Math.sin(i * 2.1) * 0.15));
    return (t) => { soup.scale.set(1, 1 + Math.abs(Math.sin(t * 6)) * 2, 1); fire.material.opacity = 0.55 + Math.sin(t * 11) * 0.1; };
  },
  board(pc, ctx, g) {
    const b = drawing(ctx, 1.3, 0.9, 256, (c, W, H) => {
      c.fillStyle = "#5a3a22"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#e6dcc4"; c.font = "bold 26px sans-serif"; c.textAlign = "center";
      const words = (pc.text ?? "").replace(/.*“|”.*/g, "").split(/(?<=\.) /);
      words.forEach((w, i) => c.fillText(w.slice(0, 22), W / 2, 50 + i * 40));
    });
    b.position.set(0, 1.7, 0.03);
    g.add(b);
  },
  claws(pc, ctx, g) {
    for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) { const m = mesh(geo("scratch", () => new THREE.PlaneGeometry(0.05, 0.8)), mat(0x141210), -0.4 + k * 0.6 + i * 0.12, 0.016, -0.3 - k * 0.6, -Math.PI / 2, 0, 0.3); g.add(m); }
  },
  bar(pc, ctx, g) {
    const bar = mesh(box(2.2, 0.22, 0.2), mat(0x4a3220), 0, 1.4, 0.25);
    g.add(bar, mesh(box(0.15, 0.4, 0.3), mat(IRON, { metal: true }), -0.95, 1.4, 0.2), mesh(box(0.15, 0.4, 0.3), mat(IRON, { metal: true }), 0.95, 1.4, 0.2));
    return (_t, dt) => { if (Number(pc.s.up)) { bar.rotation.z = Math.min(1.4, bar.rotation.z + dt * 3); bar.position.x = Math.min(0.9, bar.position.x + dt * 2); } };
  },
  shelf(pc, ctx, g) {
    g.add(mesh(box(1.8, 2.4, 0.45), mat(0x4a3220), 0, 1.2, 0.22));
    const cols = [0x7a2f2a, 0x2f4a6a, 0x5a6a3a, 0x8a6a42, 0x5a3a5a];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) if ((i + r + Number(pc.s.r)) % 4 !== 0 || r === 2) g.add(mesh(box(0.15, 0.5, 0.3), mat(cols[(i * 3 + r) % 5]), -0.75 + i * 0.18, 0.55 + r * 0.75, 0.3, 0, 0, r === 0 ? (i % 3) * 0.15 : 0));
  },
  chalk(pc, ctx, g) {
    const n = Number(pc.s.n), d = drawing(ctx, 1.6, 1.1, 256, (c, W, H) => {
      c.strokeStyle = "rgba(240,236,224,0.85)"; c.lineWidth = 4; c.lineCap = "round";
      const man = (x: number, y: number, s: number) => { c.beginPath(); c.arc(x, y - 30 * s, 8 * s, 0, 6.3); c.moveTo(x, y - 22 * s); c.lineTo(x, y + 6 * s); c.moveTo(x - 12 * s, y - 12 * s); c.lineTo(x + 12 * s, y - 12 * s); c.moveTo(x, y + 6 * s); c.lineTo(x - 8 * s, y + 24 * s); c.moveTo(x, y + 6 * s); c.lineTo(x + 8 * s, y + 24 * s); c.stroke(); };
      man(60, 110, 1.2); man(100, 112, 1.1); man(135, 122, 0.7);
      if (n === 0) { c.beginPath(); c.arc(215, 40, 18, 0, 6.3); c.stroke(); c.strokeRect(180, 80, 50, 50); }
      if (n >= 1) { c.beginPath(); c.moveTo(200, 150); c.lineTo(205, 20); c.lineTo(230, 25); c.lineTo(228, 150); c.stroke(); c.beginPath(); c.arc(216, 30, 4, 0, 6.3); c.stroke(); }
      if (n >= 2) { c.beginPath(); c.arc(128, 60, 50, 0, 6.3); c.stroke(); c.beginPath(); c.arc(128, 60, 14, 0, 6.3); c.fill(); for (let i = 0; i < 8; i++) { const a = i * 0.8; c.moveTo(128 + Math.cos(a) * 50, 60 + Math.sin(a) * 50); c.quadraticCurveTo(128 + Math.cos(a + 0.4) * 90, 60 + Math.sin(a + 0.4) * 90, 128 + Math.cos(a) * 120, 60 + Math.sin(a) * 120); } c.stroke(); }
    });
    d.position.set(0, 1.1, 0.02);
    g.add(d);
  },
  sign(pc, ctx, g) {
    g.add(mesh(box(0.06, 0.06, 0.7), mat(IRON, { metal: true }), 0, 2.45, 0.35));
    const s = new THREE.Group(), p = drawing(ctx, 1.2, 0.5, 256, (c, W, H) => { c.fillStyle = "#6b4a2e"; c.fillRect(0, 0, W, H); c.strokeStyle = "#3a2a1a"; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8); c.fillStyle = "#f6c050"; c.font = "bold 30px serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(pc.s.name), W / 2, H / 2); });
    p.position.y = -0.35;
    const back = mesh(box(1.2, 0.5, 0.04), mat(WOOD), 0, -0.35, -0.03);
    s.add(back, p);
    s.position.set(0, 2.42, 0.62);
    g.add(s);
    return (t) => { s.rotation.x = Math.sin(t * 0.7 + pc.x) * 0.05; };
  },
  bones(pc, ctx, g) { g.add(bonePile(Number(pc.s.n))); },
  table(pc, ctx, g) {
    g.add(mesh(box(1.6, 0.08, 0.9), mat(WOOD), 0, 0.8, 0));
    for (const [x, z] of [[-0.7, -0.35], [0.7, -0.35], [-0.7, 0.35], [0.7, 0.35]]) g.add(mesh(box(0.08, 0.8, 0.08), mat(WOOD), x, 0.4, z));
    for (const x of [-0.45, 0, 0.45]) g.add(mesh(cyl(0.14, 0.12, 0.03, 8), mat(0xd8d0c0), x, 0.86, 0));
  },
  ribs(pc, ctx, g) {
    const b = mat(BONE);
    const spine = mesh(cyl(0.12, 0.12, TILE * 2.6, 6), b, 0, 3.0, 0, Math.PI / 2);
    g.add(spine);
    for (let i = 0; i < 5; i++) {
      const r = mesh(torus(1.9 - Math.abs(i - 2) * 0.25, 0.12, Math.PI), b, 0, 3.0 - 1.2, -TILE * 1.1 + i * TILE * 0.55, 0, Math.PI / 2, Math.PI);
      r.rotation.set(0, Math.PI / 2, Math.PI);
      r.position.y = 3.0;
      g.add(r);
    }
    const skull = mesh(ball(0.8, 8), b, 0, 2.6, TILE * 1.7);
    skull.scale.set(1, 0.85, 1.2);
    g.add(skull);
    g.rotation.y = Number(pc.s.r) * Math.PI / 2;
  },
  barrier(pc, ctx, g) {
    const sheet = mesh(box(TILE * 0.98, WALL_HEIGHT * 0.98, 0.04), glowMat(0x7fd0ff, 0.3), 0, WALL_HEIGHT / 2, -TILE / 2);
    g.add(sheet);
    let seen = Number(pc.s.knocks), at = -99;
    return (t) => {
      if (Number(pc.s.knocks) !== seen) { seen = Number(pc.s.knocks); at = t; }
      const k = t - at;
      (sheet.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(t * 2) * 0.06 + (k < 1.4 ? 0.4 * Math.exp(-k * 3) + (k > 0.9 ? 0.3 * Math.exp(-(k - 0.9) * 4) : 0) : 0);
    };
  },
  shade(pc, ctx, g) {
    const body = new THREE.Group(), m = mat(0x0c0a0a);
    body.add(mesh(cyl(0.15, 0.55, 2.1, 7), m, 0, 1.05, 0), mesh(ball(0.3, 7), m, 0, 2.2, 0));
    for (const s of [-1, 1]) body.add(mesh(ball(0.05, 5), glowMat(0xff4020, 1), s * 0.1, 2.25, 0.27));
    g.add(body);
    return (t) => { body.rotation.z = Math.sin(t * 0.6) * 0.06; body.position.z = Math.sin(t * 0.4) * 0.2; };
  },
  gear(pc, ctx, g) {
    // A shield laid face up, a sword across it and a helmet on top: the same models as the things themselves.
    const pile = new THREE.Group(), shield = lying(ctx, "armour", "ARM_KITE_SHIELD"), sword = lying(ctx, "weapon", "WPN_LONG_SWORD"), helm = lying(ctx, "armour", "ARM_HELMET");
    pile.add(shield);
    const top = new THREE.Box3().setFromObject(shield).max.y;
    sword.position.set(0.04, top - 0.05, -0.16);
    sword.rotation.y = 1.15;
    helm.position.set(-0.03, top - 0.04, 0.14);
    helm.rotation.y = 2.8;
    pile.add(sword, helm);
    pile.scale.setScalar(1.5);
    g.add(pile);
    g.rotation.y += Number(pc.s.v) * 0.3;
  },
  bowl(pc, ctx, g) {
    g.add(mesh(geo("obowl", () => new THREE.CylinderGeometry(0.3, 0.18, 0.15, 9)), mat(0x8a7a5a), 0, 0.08, 0));
    const stuff = mesh(cyl(0.27, 0.27, 0.02, 9), mat([0xc99a3e, 0x7a2f2a, 0x7fc27a, 0xe6dcc4][Number(pc.s.c) % 4]), 0, 0.15, 0);
    g.add(stuff);
    return () => { stuff.visible = !!Number(pc.s.full); };
  },
  idol(pc, ctx, g) {
    g.add(mesh(box(1.0, 1.6, 0.3), mat(0x2a241e), 0, 1.4, 0.1));
    const f = figure(0x9a8f7a, "speak");
    f.scale.setScalar(0.55);
    f.position.set(0, 0.7, 0.3);
    const h = glow(0xffe08a, 1.6, 0.25);
    h.position.set(0, 1.6, 0.4);
    g.add(f, h);
  },

  // ------------------------------------------------ mysteries
  mappiece(pc, ctx, g) {
    g.add(drawing(ctx, 0.5, 0.4, 128, (c, W, H) => { c.fillStyle = "#d8c8a0"; c.beginPath(); c.moveTo(4, 8); c.lineTo(W - 10, 2); c.lineTo(W - 2, H - 12); c.lineTo(14, H - 2); c.fill(); c.strokeStyle = "#7a5a30"; c.lineWidth = 3; c.beginPath(); c.moveTo(20, 30); c.lineTo(60, 30); c.lineTo(60, 70); c.lineTo(100, 70); c.stroke(); }));
    g.children[0].rotation.x = -Math.PI / 2;
    g.children[0].position.y = 0.02;
  },
  xmark(pc, ctx, g) {
    const x = drawing(ctx, 0.9, 0.9, 64, (c, W) => { c.strokeStyle = "rgba(230,220,200,0.55)"; c.lineWidth = 6; c.beginPath(); c.moveTo(10, 10); c.lineTo(W - 10, W - 10); c.moveTo(W - 10, 10); c.lineTo(10, W - 10); c.stroke(); });
    x.rotation.x = -Math.PI / 2;
    x.position.y = 0.02;
    const hole = mesh(cyl(0.45, 0.35, 0.03, 9), mat(0x0c0a08), 0, 0.015, 0), heap = mesh(ball(0.35, 6), mat(0x5a4632), 0.7, 0, 0);
    heap.scale.y = 0.5;
    g.add(x, hole, heap);
    return () => { const dug = !!pc.s.dug; x.visible = !dug; hole.visible = heap.visible = dug; };
  },
  bigbell(pc, ctx, g) {
    const w = mat(WOOD);
    g.add(mesh(box(0.2, 2.8, 0.2), w, -0.85, 1.4, 0), mesh(box(0.2, 2.8, 0.2), w, 0.85, 1.4, 0), mesh(box(2.0, 0.22, 0.24), w, 0, 2.75, 0));
    const swing = new THREE.Group();
    swing.add(mesh(bellShape(0.62), mat(0xb8893a, { metal: true }), 0, -0.95, 0));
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
  tablet(pc, ctx, g) {
    g.add(mesh(box(1.2, 1.5, 0.15), mat(0x7a746a), 0, 1.4, 0.08));
    const t = drawing(ctx, 1.0, 1.2, 128, (c, W, H) => { c.strokeStyle = "rgba(40,34,28,0.8)"; c.lineWidth = 3; for (let y = 14; y < H - 10; y += 14) { c.beginPath(); c.moveTo(10, y); c.lineTo(W - 10 - ((y * 7) % 30), y); c.stroke(); } });
    t.position.set(0, 1.4, 0.16);
    g.add(t);
  },
  journal(pc, ctx, g) { g.add(mesh(box(0.32, 0.06, 0.42), mat(0x5a2a1a), 0, 0.03, 0, 0, 0.5), mesh(box(0.3, 0.05, 0.4), mat(0xe2d4b0), 0.005, 0.035, 0, 0, 0.5)); },
  stars(pc, ctx, g) {
    const n = Number(pc.s.c), d = drawing(ctx, TILE * 2.4, TILE * 2.4, 256, (c, W) => {
      const gr = c.createRadialGradient(W / 2, W / 2, 10, W / 2, W / 2, W / 2);
      gr.addColorStop(0, "rgba(30,40,90,0.95)"); gr.addColorStop(1, "rgba(14,21,48,0)");
      c.fillStyle = gr; c.fillRect(0, 0, W, W);
      let seed = 7 + n * 13;
      const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      c.fillStyle = "#fff3c0";
      for (let i = 0; i < 40; i++) { c.beginPath(); c.arc(30 + r() * (W - 60), 30 + r() * (W - 60), 1 + r() * 1.5, 0, 6.3); c.fill(); }
      const pts = Array.from({ length: 5 + (n % 3) }, () => [50 + r() * (W - 100), 50 + r() * (W - 100)]);
      c.strokeStyle = "rgba(255,243,192,0.7)"; c.lineWidth = 2; c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      for (const [x, y] of pts) { c.beginPath(); c.arc(x, y, 4, 0, 6.3); c.fill(); }
    });
    d.rotation.x = Math.PI / 2;
    // On the ceiling itself, however high the room: the lowest of it over the cells the painting spans.
    let top = Infinity;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const c = ctx.ceiling(pc.x + ox, pc.y + oy); if (Number.isFinite(c) && !isSolid(ctx.level.get(pc.x + ox, pc.y + oy))) top = Math.min(top, c); }
    d.position.y = (Number.isFinite(top) ? top - ctx.gy(pc.x, pc.y) : WALL_HEIGHT) - 0.04;
    g.add(d);
  },
};

/** Statues, mirrors and altars stand in a cell of their own: the level's own statue isn't drawn there. */
export const OWN_STATUE = new Set<Piece["kind"]>(["mirror", "statue", "victim", "altarstone"]);

export function buildPiece(pc: Piece, ctx: PieceCtx): PieceView | undefined {
  const make = BUILD[pc.kind];
  if (!make) return undefined;
  const g = new THREE.Group();
  const update = make(pc, ctx, g) ?? (() => {});
  const wall = WALLED.has(pc.kind) && pc.dx !== undefined;
  if (wall) {
    const fx = pc.x + pc.dx!, fy = pc.y + pc.dy!;
    g.position.set((pc.x + 0.5 + pc.dx! * 0.5) * TILE, ctx.gy(fx, fy), (pc.y + 0.5 + pc.dy! * 0.5) * TILE);
    g.rotation.y = Math.atan2(pc.dx!, pc.dy!);
  } else {
    g.position.set((pc.x + 0.5) * TILE, ctx.gy(pc.x, pc.y), (pc.y + 0.5) * TILE);
    g.rotation.y += pc.dx !== undefined ? Math.atan2(pc.dx, pc.dy!) : 0;
  }
  return { group: g, update };
}
