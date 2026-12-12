// Staircases. Up: a flight of steps between two low walls, climbing to an archway with light behind it. Down: a stairwell
// in the floor, with a railing around it. Lanterns in the stairs' colour tell them apart from afar.
//
// Built around the middle of the tile, with the front towards +z.
import * as THREE from "three";
import { stuff } from "./surface";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TILE } from "../constants";

/** Colours of the lanterns. */
export const STAIR_COLOURS = { down: 0x60ff80, up: 0x80a0ff, exit: 0xffd060 };

const H = TILE / 2;
const UP = { n: 6, rise: 0.2, run: 0.24, from: 0.85 }, DOWN = { n: 7, rise: 0.24, run: 0.25, from: 0.92 };
/** Half the width of the steps, and how deep the stairwell is. */
const W = 0.66, WELL = 2.7;

/** Height of the steps above (or below) the floor, `z` towards the front from the middle of the tile. */
export function stepHeight(dir: "up" | "down", z: number): number {
  const s = dir === "up" ? UP : DOWN, i = Math.floor((s.from - z) / s.run);
  return i < 0 ? 0 : (Math.min(i, s.n - 1) + 1) * s.rise * (dir === "up" ? 1 : -1);
}

class Parts {
  private list: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, tone = 1): void {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    n.computeVertexNormals();
    const p = n.attributes.position, nor = n.attributes.normal, uv = new Float32Array(p.count * 2), col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      // Stone laid to one measure over everything, and darker further down the well.
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
      uv[i * 2] = (ax > ay && ax > az ? z : x) / 1.4;
      uv[i * 2 + 1] = (ay >= ax && ay >= az ? z : y) / 1.4;
      col.fill(tone * (y < 0 ? 1 + (y / WELL) * 0.8 : 1), i * 3, i * 3 + 3);
    }
    n.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    n.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.list.push(n);
  }

  /** From one corner to the other. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tone = 1): void {
    this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), tone);
  }

  /** A shape in the plane of x and y, from z0 to z1. */
  slab(s: THREE.Shape, z0: number, z1: number, tone = 1): void {
    this.add(new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, z0), tone);
  }

  rod(a: THREE.Vector3, b: THREE.Vector3, r: number): void {
    const d = b.clone().sub(a), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    this.add(new THREE.CylinderGeometry(r, r, d.length(), 6).applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  }

  mesh(mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(mergeGeometries(this.list), mat);
    for (const g of this.list) g.dispose();
    return m;
  }
}

/** An opening with a round top. */
function arch<T extends THREE.Path>(s: T, w: number, foot: number, spring: number): T {
  s.moveTo(-w, foot);
  s.lineTo(w, foot);
  s.lineTo(w, spring);
  s.absarc(0, spring, w, 0, Math.PI, false);
  s.lineTo(-w, foot);
  return s;
}

/** Seen through the archway: more steps and the light they lead to (up), or the glow that comes from below. */
function beyond(dir: "up" | "down", colour: number): THREE.CanvasTexture {
  const c = document.createElement("canvas"), S = 128;
  c.width = c.height = S;
  const ctx = c.getContext("2d")!, rgb = [colour >> 16, (colour >> 8) & 255, colour & 255];
  const css = (k: number, white = 0) => `rgb(${rgb.map((v) => Math.round(Math.min(255, (v + (255 - v) * white) * k))).join(",")})`;
  const g = ctx.createLinearGradient(0, 0, 0, S);
  const stops = dir === "up" ? [[0, 1, 0.55], [0.3, 0.75, 0.25], [0.65, 0.28, 0], [1, 0.07, 0]] : [[0, 0.02, 0], [0.45, 0.12, 0], [1, 0.6, 0.15]];
  for (const [at, k, w] of stops) g.addColorStop(at, css(k, w));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  if (dir === "up") for (let i = 0, y = S; i < 5; i++) {
    // Each step further off is narrower and catches more light.
    const h = 16 - i * 2, w = S * (0.5 - i * 0.045);
    y -= h;
    ctx.fillStyle = css(0.05 + i * 0.05);
    ctx.fillRect(S / 2 - w, y, w * 2, h);
    ctx.fillStyle = css(0.3 + i * 0.13, 0.2);
    ctx.fillRect(S / 2 - w, y, w * 2, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface Stairs {
  group: THREE.Group;
  /** The lanterns' glass, which flickers. */
  glass: THREE.MeshBasicMaterial;
  disposables: { dispose(): void }[];
}

/** Half the width of the shaft a ladder up goes through: the ceiling has a hole this size round the middle of the tile. */
export const LADDER_HOLE = 0.62;

/** A rope ladder hanging from a hole in the ceiling `high` above the floor (none: from a beam on two posts), with light in
 * the stairs' colour far up the shaft. */
export function buildLadder(colour: number, high: number | undefined, stone: THREE.Texture): Stairs {
  const group = new THREE.Group(), rope = new Parts(), wood = new Parts(), masonry = new Parts();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const top = high ?? 3.1, SHAFT = 2.4, R = LADDER_HOLE, w = 0.24;
  // It hangs straight down and stops above your head, so that it doesn't stand in the way of what is behind it.
  const foot = Math.min(1.95, top - 0.6);
  for (const s of [-1, 1]) {
    for (let y = foot - 0.12; y < top + (high ? SHAFT * 0.5 : 0.1); y += 0.35) {
      const y1 = Math.min(y + 0.35, top + (high ? SHAFT * 0.5 : 0.1));
      rope.rod(V(s * w, y, 0), V(s * w, y1, 0), 0.016);
    }
  }
  for (let y = foot; y < top - 0.1; y += 0.32) wood.rod(V(-w - 0.03, y, 0), V(w + 0.03, y, 0), 0.022);
  if (high !== undefined) {
    // The hole: a square shaft of dressed stone up into the dark.
    for (const [x0, z0, x1, z1] of [[-R, -R, R, -R + 0.1], [-R, R - 0.1, R, R], [-R, -R, -R + 0.1, R], [R - 0.1, -R, R, R]]) masonry.box(x0, high - 0.05, z0, x1, high + SHAFT, z1, 0.55);
    for (const [x0, z0, x1, z1] of [[-R - 0.08, -R - 0.08, R + 0.08, -R + 0.04], [-R - 0.08, R - 0.04, R + 0.08, R + 0.08], [-R - 0.08, -R, -R + 0.04, R], [R - 0.04, -R, R + 0.08, R]]) masonry.box(x0, high - 0.12, z0, x1, high - 0.02, z1, 1.2);
    // A peg the ropes are tied to.
    wood.rod(V(-R + 0.1, high + 0.45, 0), V(R - 0.1, high + 0.45, 0), 0.035);
  } else {
    for (const s of [-1, 1]) wood.box(s * 0.45 - 0.06, -0.02, -0.06, s * 0.45 + 0.06, top + 0.15, 0.06);
    wood.box(-0.6, top + 0.05, -0.07, 0.6, top + 0.19, 0.07);
  }
  const glass = new THREE.MeshBasicMaterial({ color: colour });
  const parts: THREE.Mesh[] = [rope.mesh(stuff("leather", 0x8a6a40, { vertexColors: true }, 1.4)), wood.mesh(stuff("wood", 0x6a4a2a, { vertexColors: true }, 1.4))];
  if (high !== undefined) {
    parts.push(masonry.mesh(new THREE.MeshStandardMaterial({ map: stone, vertexColors: true, roughness: 0.92 })));
    // Far up the shaft it is dark.
    const light = new THREE.Mesh(new THREE.PlaneGeometry(R * 2 - 0.2, R * 2 - 0.2).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x060504 }));
    light.position.y = high + SHAFT - 0.02;
    parts.push(light);
  }
  group.add(...parts);
  const disposables: { dispose(): void }[] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    disposables.push(o.geometry as THREE.BufferGeometry, o.material as THREE.Material);
  });
  return { group, glass, disposables };
}

export function buildStairs(dir: "up" | "down", colour: number, stone: THREE.Texture): Stairs {
  const masonry = new Parts(), iron = new Parts(), lamps = new Parts(), group = new THREE.Group();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const lantern = (x: number, y: number, z: number) => {
    iron.box(x - 0.1, y, z - 0.1, x + 0.1, y + 0.03, z + 0.1);
    lamps.box(x - 0.06, y + 0.03, z - 0.06, x + 0.06, y + 0.23, z + 0.06);
    for (const a of [-1, 1]) for (const b of [-1, 1]) iron.rod(V(x + a * 0.075, y + 0.03, z + b * 0.075), V(x + a * 0.075, y + 0.23, z + b * 0.075), 0.011);
    iron.add(new THREE.ConeGeometry(0.14, 0.11, 4).rotateY(Math.PI / 4).translate(x, y + 0.285, z));
  };
  const post = (x: number, z: number, h: number, lit: boolean) => {
    masonry.box(x - 0.13, -0.02, z - 0.13, x + 0.13, h, z + 0.13, 1.05);
    masonry.box(x - 0.16, h, z - 0.16, x + 0.16, h + 0.07, z + 0.16, 1.25);
    if (lit) lantern(x, h + 0.07, z);
  };
  const view = (w: number, foot: number, spring: number, z: number) => {
    const g = new THREE.ShapeGeometry(arch(new THREE.Shape(), w, foot, spring), 10), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w) / (2 * w), (p.getY(i) - foot) / (spring + w - foot));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial(dir === "up" ? { color: 0x000000 } : { map: beyond(dir, colour) }));
    m.position.z = z;
    group.add(m);
  };
  const step = (top: number, foot: number, z: number, run: number) => {
    masonry.box(-W, foot, z - run, W, top - 0.06, z, 0.8);
    // The tread stands out a little and is worn pale.
    masonry.box(-W, top - 0.06, z - run, W, top, z + 0.03, 1.3);
  };

  if (dir === "up") {
    for (let i = 0; i < UP.n; i++) step((i + 1) * UP.rise, -0.02, UP.from - i * UP.run, UP.run);
    const top = UP.n * UP.rise, back = UP.from - UP.n * UP.run;
    for (const s of [-1, 1]) {
      // A low wall that climbs with the steps, and its coping.
      for (const coping of [false, true]) {
        const side = new THREE.Shape(), a = 0.5, b = top + 0.38, wide = coping ? 0.12 : 0.09, up = coping ? 0.07 : 0;
        side.moveTo(-0.8, coping ? a : -0.02);
        side.lineTo(-back, coping ? b : -0.02);
        side.lineTo(-back, b + up);
        side.lineTo(-0.8, a + up);
        masonry.add(new THREE.ExtrudeGeometry(side, { depth: wide * 2, bevelEnabled: false }).translate(0, 0, -wide).rotateY(Math.PI / 2).translate(s * (W + 0.09), 0, 0), coping ? 1.25 : 0.95);
      }
      post(s * (W + 0.14), 0.84, 0.72, true);
    }
    const front = new THREE.Shape();
    front.moveTo(-0.96, -0.02);
    front.lineTo(0.96, -0.02);
    front.lineTo(0.96, 2.74);
    front.lineTo(-0.96, 2.74);
    front.holes.push(arch(new THREE.Path(), 0.56, top, 2.0));
    masonry.slab(front, back - 0.3, back);
    masonry.box(-0.96, -0.02, -H + 0.01, 0.96, 2.74, back - 0.3, 0.9);
    masonry.box(-1, 2.74, -H, 1, 2.86, back + 0.06, 1.25);
    // The arch's stones.
    const ring = new THREE.Shape();
    ring.absarc(0, 2.0, 0.68, 0, Math.PI, false);
    ring.absarc(0, 2.0, 0.56, Math.PI, 0, true);
    masonry.slab(ring, back, back + 0.05, 1.3);
    masonry.box(-0.09, 2.5, back, 0.09, 2.74, back + 0.09, 1.4);
    view(0.56, top, 2.0, back - 0.28);
  } else {
    const back = DOWN.from - DOWN.n * DOWN.run, low = -DOWN.n * DOWN.rise;
    for (let i = 0; i < DOWN.n; i++) step(-(i + 1) * DOWN.rise, -WELL, DOWN.from - i * DOWN.run, DOWN.run);
    masonry.box(-H, -WELL, DOWN.from, H, 0.015, H, 1.2);
    for (const s of [-1, 1]) {
      const a = s < 0 ? -H : W, b = s < 0 ? -W : H;
      masonry.box(a, -WELL, -H, b, 0.14, DOWN.from, 0.9);
      masonry.box(a, 0.14, -H, b, 0.2, DOWN.from, 1.25);
      post(s * (H - 0.17), H - 0.2, 0.8, true);
      post(s * (H - 0.17), -H + 0.17, 0.8, false);
    }
    const wall = new THREE.Shape();
    wall.moveTo(-W, -WELL);
    wall.lineTo(W, -WELL);
    wall.lineTo(W, 0.2);
    wall.lineTo(-W, 0.2);
    wall.holes.push(arch(new THREE.Path(), 0.52, low, -0.68));
    masonry.slab(wall, -H, back);
    view(0.52, low, -0.68, -H + 0.02);
    // Railings on three sides.
    const e = H - 0.17, rail = (ax: number, az: number, bx: number, bz: number) => {
      for (const y of [0.34, 0.76]) iron.rod(V(ax, y, az), V(bx, y, bz), y > 0.5 ? 0.028 : 0.018);
      for (let i = 1; i < 8; i++) {
        const x = ax + ((bx - ax) * i) / 8, z = az + ((bz - az) * i) / 8;
        iron.rod(V(x, 0.2, z), V(x, 0.76, z), 0.013);
      }
    };
    rail(-e, -e, e, -e);
    rail(-e, -e, -e, H - 0.2);
    rail(e, -e, e, H - 0.2);
  }
  const glass = new THREE.MeshBasicMaterial({ color: colour });
  group.add(
    masonry.mesh(new THREE.MeshStandardMaterial({ map: stone, vertexColors: true, roughness: 0.92, emissive: 0xffffff, emissiveMap: stone, emissiveIntensity: 0.045 })),
    iron.mesh(stuff("metal", 0x4a4a52, { vertexColors: true }, 1.5)),
    lamps.mesh(glass),
  );
  const disposables: { dispose(): void }[] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshBasicMaterial;
    disposables.push(o.geometry as THREE.BufferGeometry, m);
    if (m.map && m.map !== stone) disposables.push(m.map);
  });
  return { group, glass, disposables };
}
