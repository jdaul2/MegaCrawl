// What the models of set pieces are made with: shared by pieceview.ts and the files of models beside it.
import * as THREE from "three";
import type { Level } from "../dungeon/level";
import type { Piece } from "../game/setpieces";

/** Whether the player sees a piece at all (game/setpieces.ts hiddenFrom); the renderer says. */
export const SEEN: { by: (pc: Piece) => boolean } = { by: () => true };


export interface PieceCtx {
  level: Level;
  gy(x: number, y: number): number;
  /** The lowest ceiling over a cell, from the same zero as `gy`. */
  ceiling(x: number, y: number): number;
  track<T extends { dispose(): void }>(t: T): T;
}

// ------------------------------------------------------------------ shared stuff

export const mats = new Map<string, THREE.Material>();
export function mat(colour: number, o: { emissive?: number; metal?: boolean; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  const k = `${colour}:${o.emissive ?? 0}:${o.metal ? 1 : 0}:${o.side ?? 0}`;
  let m = mats.get(k) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: colour, roughness: o.metal ? 0.45 : 0.9, metalness: o.metal ? 0.6 : 0, flatShading: true, emissive: o.emissive ?? 0, side: o.side ?? THREE.FrontSide });
    mats.set(k, m);
  }
  return m;
}
export function glowMat(colour: number, opacity = 0.8): THREE.MeshBasicMaterial {
  const k = `g${colour}:${opacity}`;
  let m = mats.get(k) as THREE.MeshBasicMaterial | undefined;
  if (!m) { m = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }); mats.set(k, m); }
  return m;
}
let haloTex: THREE.Texture | undefined;
export function halo(): THREE.Texture {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!, gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return (haloTex = new THREE.CanvasTexture(c));
}
export function glow(colour: number, size: number, opacity = 0.7): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.set(size, size, 1);
  return s;
}

export const geos = new Map<string, THREE.BufferGeometry>();
export function geo(k: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geos.get(k);
  if (!g) { g = make(); geos.set(k, g); }
  return g;
}
export const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
export const cyl = (r1: number, r2: number, h: number, n = 8) => geo(`c${r1},${r2},${h},${n}`, () => new THREE.CylinderGeometry(r1, r2, h, n));
export const ball = (r: number, n = 8) => geo(`s${r},${n}`, () => new THREE.SphereGeometry(r, n, Math.max(4, n / 2)));
export const torus = (r: number, t: number, arc = Math.PI * 2) => geo(`t${r},${t},${arc}`, () => new THREE.TorusGeometry(r, t, 5, 12, arc));

export function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}

/** A plane with a drawing on it, its own texture. */
export function drawing(ctx: PieceCtx, w: number, h: number, px: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, opts: { glow?: boolean; opacity?: number } = {}): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = px;
  c.height = Math.round((px * h) / w);
  draw(c.getContext("2d")!, c.width, c.height);
  const tex = ctx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = ctx.track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: opts.opacity ?? 1, depthWrite: false, blending: opts.glow ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2 }));
  return new THREE.Mesh(ctx.track(new THREE.PlaneGeometry(w, h)), m);
}

export const STONE = 0x8c867c, DARK = 0x3a342e, WOOD = 0x6b4a2e, IRON = 0x5c5b62, BRASS = 0xb08a48, BONE = 0xe6dcc4, CLOTH = 0x6a5a3a;

export type Build = (pc: Piece, ctx: PieceCtx, g: THREE.Group) => ((time: number, dt: number) => void) | void;

// ------------------------------------------------ bones

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const UP = V(0, 1, 0);
export const OLD_BONE = 0xd2c4a0, DARK_BONE = 0xa8956c, HOLLOW = 0x17110c, RUST = 0x5a3a2a, LEATHER = 0x4a3424, RAG = 0x5a4a36;

/** A shape that runs from a to b: its own y axis along the way, turned so. */
export function along<T extends THREE.Object3D>(o: T, a: THREE.Vector3, b: THREE.Vector3): T {
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  return o;
}
/** A long bone from a to b, thicker at its ends, with a knob at each. */
export function longBone(g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, knobs = true): void {
  const len = a.distanceTo(b), e = Math.min(r * 2, len * 0.2);
  const shape = [[0, -len / 2], [r * 1.5, -len / 2], [r * 1.3, -len / 2 + e], [r * 0.8, -len * 0.25], [r * 0.75, 0], [r * 0.8, len * 0.25], [r * 1.3, len / 2 - e], [r * 1.5, len / 2], [0, len / 2]];
  g.add(along(new THREE.Mesh(geo(`lb${len.toFixed(3)},${r}`, () => new THREE.LatheGeometry(shape.map(([x, y]) => new THREE.Vector2(x, y)), 6)), m), a, b));
  if (knobs) for (const p of [a, b]) g.add(mesh(ball(r * 1.7, 6), m, p.x, p.y, p.z));
}
/** A bent tube through the points. */
export function tube(pts: THREE.Vector3[], r: number, m: THREE.Material, n = 8): THREE.Mesh {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 4, false), m);
}
/** A rag hanging down from its top edge, torn along the bottom: w wide, h long, in its own xy plane. */
export function rag(w: number, h: number, seed: number, m: THREE.Material): THREE.Mesh {
  const s = new THREE.Shape(), n = 9;
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  for (let i = n; i >= 0; i--) {
    const r = Math.abs(Math.sin(seed * 7.1 + i * 3.7));
    s.lineTo(-w / 2 + (w * i) / n, -h * (i % 2 ? 0.35 + 0.4 * r : 0.75 + 0.25 * r));
  }
  const g = new THREE.ShapeGeometry(s);
  // A little fold, so it doesn't hang like a board.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 18 + seed) * 0.02 - p.getY(i) * 0.08);
  g.computeVertexNormals();
  return new THREE.Mesh(g, m);
}
/** An arrow with `out` of its shaft showing, from p, gone in along dir. */
export function arrow(p: THREE.Vector3, dir: THREE.Vector3, out = 0.4): THREE.Group {
  const a = new THREE.Group();
  a.add(mesh(cyl(0.011, 0.011, out, 4), mat(0x5a4632), 0, out / 2, 0));
  for (let i = 0; i < 2; i++) a.add(mesh(geo("fletch", () => new THREE.PlaneGeometry(0.05, 0.12)), mat(0x8a8070, { side: THREE.DoubleSide }), 0, out - 0.07, 0, 0, (i * Math.PI) / 2, 0));
  a.position.copy(p);
  a.quaternion.setFromUnitVectors(UP, dir.clone().normalize().multiplyScalar(-1));
  return a;
}

