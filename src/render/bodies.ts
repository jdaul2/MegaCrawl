// Those who lie where they fell (game/marks.ts). Whoever you saw fall is kept just as they came to rest: the figure is cast into one
// still shape. Those you didn't see, or that were there when you came, share a shape for each kind of creature, made the same way
// from one that fell over backwards. What burst, shattered or dissolved leaves a few pieces instead.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TILE } from "../constants";
import { DATA } from "../data";
import type { Level } from "../dungeon/level";
import { type Innards, type Shape, innards } from "../game/innards";
import type { Remains } from "../game/marks";
import { Monster } from "../game/monster";
import { LOOKS } from "./fates";
import { type Ground, bone, lump } from "./gore";
import { MELTED, MELTS } from "./marks";
import { MonsterView, roomToLie } from "./monsters";
import { surface } from "./surface";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A figure as it is now, as one shape around `at`. Its colours are those it has, whatever was done to them. */
function cast(root: THREE.Object3D, at: THREE.Vector3): THREE.BufferGeometry | undefined {
  root.updateWorldMatrix(true, true);
  const back = new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z), parts: THREE.BufferGeometry[] = [];
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry.attributes.position) return;
    const mat = m.material as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial, plain = !!mat.isMeshBasicMaterial;
    if ((!mat.isMeshStandardMaterial && !plain) || mat.blending === THREE.AdditiveBlending || (mat.transparent && mat.opacity < 0.6)) return;
    const from = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), w = back.clone().multiply(m.matrixWorld), n = from.attributes.position.count, g = new THREE.BufferGeometry();
    if (!from.attributes.normal) from.computeVertexNormals();
    for (const a of ["position", "normal"]) g.setAttribute(a, from.attributes[a].clone());
    g.applyMatrix4(w);
    const own = from.attributes.rest !== undefined && from.attributes.occ !== undefined, painted = mat.vertexColors ? from.attributes.color : undefined;
    g.setAttribute("rest", own ? from.attributes.rest.clone() : g.attributes.position.clone());
    g.setAttribute("restN", own ? from.attributes.restN.clone() : g.attributes.normal.clone());
    const occ = new Float32Array(n * 3), col = new Float32Array(n * 3);
    // What shone in it, eyes above all, has gone out.
    const k = plain ? 0.3 : 1;
    for (let i = 0; i < n; i++) {
      occ.set([0, 0.6, 0.4], i * 3);
      col.set([mat.color.r * k * (painted?.getX(i) ?? 1), mat.color.g * k * (painted?.getY(i) ?? 1), mat.color.b * k * (painted?.getZ(i) ?? 1)], i * 3);
    }
    g.setAttribute("occ", own ? from.attributes.occ.clone() : new THREE.BufferAttribute(occ, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    // Mirrored parts are inside out.
    if (w.determinant() < 0) for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) for (let i = 0; i < n; i += 3) for (let c = 0; c < 3; c++) {
      const x = a.getComponent(i + 1, c);
      a.setComponent(i + 1, c, a.getComponent(i + 2, c));
      a.setComponent(i + 2, c, x);
    }
    parts.push(g);
    from.dispose();
  });
  const all = parts.length ? mergeGeometries(parts) : undefined;
  for (const g of parts) g.dispose();
  all?.computeBoundingSphere();
  all?.computeBoundingBox();
  return all ?? undefined;
}

// ------------------------------------------------------------------ pieces

const ICE = { shape: "chip" as Shape, cols: [0x7fa8c4, 0xa4c0d0, 0x5c88ac] }, STONE = { shape: "chip" as Shape, cols: [0x8c8478, 0x6c665c, 0xa8a094] };
const EATEN = { shape: "bone" as Shape, cols: [0xb8b070, 0x98904c] };

/** A few pieces lying about: what is left of what didn't stay whole. */
function heap(chunks: Innards["chunks"], size: number, seed: number): THREE.BufferGeometry | undefined {
  if (!chunks.length) return undefined;
  let s = (seed * 7919 + 13) % 2147483647;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, parts: THREE.BufferGeometry[] = [], c = new THREE.Color();
  const rock = chunks[0].shape === "chip", n = Math.round(rock ? 12 + size * 9 : 8 + size * 4), wide = 0.3 + size * 0.35;
  for (let i = 0; i < n; i++) {
    const { shape, cols } = chunks[i % chunks.length], big = (shape === "chip" ? 0.08 + rnd() ** 2 * 0.2 : 0.09 + rnd() * 0.1) * (0.6 + size * 0.5);
    let g: THREE.BufferGeometry = shape === "bone" ? bone() : shape === "meat" ? lump() : shape === "scrap" ? new THREE.BoxGeometry(1.3, 0.3, 0.9) : cols === ICE.cols ? new THREE.OctahedronGeometry(0.8).scale(0.5, 0.45, 1.3) : new THREE.IcosahedronGeometry(0.75).scale(1.2, 0.6 + rnd() * 0.4, 0.85);
    if (g.index) { const was = g; g = g.toNonIndexed(); was.dispose(); }
    for (const a of Object.keys(g.attributes)) if (a !== "position") g.deleteAttribute(a);
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(shape === "bone" ? Math.PI / 2 : (rnd() - 0.5) * 0.7, rnd() * 6.3, (rnd() - 0.5) * 0.5, "YXZ"));
    const a = rnd() * 6.3, d = Math.sqrt(rnd()) * wide;
    g.applyMatrix4(new THREE.Matrix4().compose(V(), turn, V(big, big, big)));
    g.computeBoundingBox();
    // Settled a little into the floor, so that nothing stands on a corner.
    g.translate(Math.cos(a) * d, -g.boundingBox!.min.y - big * 0.12, Math.sin(a) * d);
    g.computeVertexNormals();
    c.setHex(cols[Math.floor(rnd() * cols.length)]);
    const k = g.attributes.position.count, col = new Float32Array(k * 3);
    for (let j = 0; j < k; j++) col.set([c.r, c.g, c.b], j * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  const all = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  all.computeBoundingSphere();
  all.computeBoundingBox();
  return all;
}

// ------------------------------------------------------------------ kinds

/** Too simple or too strange to be found lying down. Slimes leave their puddle. */
const NEVER = new Set(["orb", "plant", "fungus", "blob", "fish"]);

/** Whether a body is left, rather than pieces. */
export function leavesBody(r: Remains): boolean {
  const def = DATA.monsters[r.def];
  return !!def && !r.burst && r.fate !== "ice" && r.fate !== "stone" && r.fate !== "acid" && !NEVER.has(def.shape) && !innards({ def } as Monster).shatters;
}

function chunksOf(r: Remains, bloody: boolean): Innards["chunks"] {
  if (r.fate === "ice") return [ICE];
  if (r.fate === "stone") return [STONE];
  const def = DATA.monsters[r.def], all = def ? innards({ def } as Monster).chunks : [];
  if (def?.shape === "blob") return [];
  if (r.fate === "acid") return all.some((c) => c.shape === "bone") ? [EATEN] : [];
  return bloody ? all : all.filter((c) => c.shape !== "meat");
}

// ------------------------------------------------------------------ what time does

/** Seconds until flies come and it has dried, and until only bones are left. */
export const DRIED = 300;
const BARE = 1200;
const BONE = [0xc8bc9c, 0xb0a480, 0xd8ceb0];

/** Bones as they lay, `len` from head to foot: those of a person along z, with the head at +z; a beast's along x, its legs at +z. */
function bonesOf(beast: boolean, len: number, seed: number): THREE.BufferGeometry {
  let s = (seed * 7919 + 13) % 2147483647;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, parts: THREE.BufferGeometry[] = [], c = new THREE.Color();
  const put = (g: THREE.BufferGeometry) => {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.deleteAttribute("uv");
    flat.computeVertexNormals();
    c.setHex(BONE[Math.floor(rnd() * 3)]);
    flat.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: flat.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
    parts.push(flat);
  };
  const t = len * 0.016;
  const limb = (x0: number, z0: number, x1: number, z1: number, w = t, y = w) => {
    const d = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(x1 - x0, z1 - z0);
    put(new THREE.CylinderGeometry(w * 0.8, w * 0.8, d, 5).rotateX(Math.PI / 2).rotateY(a).translate((x0 + x1) / 2, y, (z0 + z1) / 2));
    for (const [x, z] of [[x0, z0], [x1, z1]]) put(new THREE.IcosahedronGeometry(w * 1.35, 0).translate(x, y, z));
  };
  const w = () => (rnd() - 0.5) * len * 0.05, L = len / 2;
  if (beast) {
    put(new THREE.IcosahedronGeometry(len * 0.075, 1).scale(1.5, 0.75, 0.9).translate(L * 0.88, len * 0.05, w()));
    for (let i = 0; i < 9; i++) put(new THREE.BoxGeometry(len * 0.045, t * 2, t * 2.4).translate(L * (0.62 - i * 0.14), t, -len * 0.06 + Math.sin(i * 0.7) * len * 0.015));
    for (let i = 0; i < 5; i++) limb(L * (0.5 - i * 0.14), -len * 0.06, L * (0.46 - i * 0.14) + w() * 0.4, len * (0.13 - i * 0.008), t * 0.6, t * 1.6);
    for (const x of [0.48, 0.36, -0.42, -0.54]) { const k = L * x + w(); limb(L * x, len * 0.02, k, len * 0.2, t); limb(k, len * 0.21, k + w() * 2, len * 0.36, t * 0.8); }
  } else {
    put(new THREE.IcosahedronGeometry(len * 0.068, 1).scale(0.88, 0.9, 1.1).translate(w(), len * 0.055, L * 0.88));
    for (let i = 0; i < 9; i++) put(new THREE.BoxGeometry(t * 2, t * 1.8, len * 0.035).translate(Math.sin(i) * t * 0.5, t, L * (0.7 - i * 0.085)));
    for (let i = 0; i < 5; i++) for (const x of [-1, 1]) limb(0, L * (0.64 - i * 0.09), x * len * (0.085 - i * 0.004), L * (0.6 - i * 0.09), t * 0.55, t * 1.7);
    for (const x of [-1, 1]) {
      const ex = x * len * 0.2 + w(), ez = L * 0.42 + w(), kx = x * len * 0.09 + w(), kz = -L * 0.42;
      limb(x * len * 0.1, L * 0.64, ex, ez, t * 0.8);
      limb(ex, ez, ex + x * len * 0.06, ez - len * 0.14, t * 0.7);
      limb(x * len * 0.045, -L * 0.04, kx, kz, t * 1.1);
      limb(kx, kz, kx + w(), -L * 0.92, t * 0.9);
    }
  }
  const all = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  all.computeBoundingSphere();
  all.computeBoundingBox();
  return all;
}

interface Pose { geo?: THREE.BufferGeometry; /** How far it reaches each way, and whether along the fall or across it. */ half: number; across: boolean; waiting: ((p: Pose) => void)[] }
/** The usual shape of each kind, the last used last. */
const poses = new Map<string, Pose>();
const KEPT = 40;

function poseOf(id: string, then: (p: Pose) => void): void {
  let p = poses.get(id);
  if (p) {
    poses.delete(id);
    poses.set(id, p);
    if (p.waiting.length) p.waiting.push(then); else then(p);
    return;
  }
  p = { half: 0, across: false, waiting: [then] };
  poses.set(id, p);
  const mine = p, m = new Monster(DATA.monsters[id], 0, 0);
  m.px = m.py = 0;
  m.state = "wander";
  const v = new MonsterView(m);
  v.whenSculpted(() => {
    v.parts.root.rotation.y = v.long ? Math.PI / 2 : 0;
    v.die(undefined, undefined, { x: 0, y: 0, a: Math.PI / 2 });
    for (let i = 0; i < 16; i++) v.update(0.1, 0, V(), true);
    v.root.position.y = v.rise;
    mine.geo = cast(v.parts.root, V());
    mine.half = v.half;
    mine.across = v.long;
    v.dispose();
    for (const f of mine.waiting.splice(0)) f(mine);
  });
  for (const [k, o] of poses) {
    if (poses.size <= KEPT) break;
    if (!o.waiting.length) poses.delete(k);
  }
}

interface Lying { r: Remains; mesh?: THREE.Mesh; own?: boolean; height: number; /** How far it has gone: 0 fresh, 1 dried, 2 bones. */ stage: number; /** Whether it is a whole body. */ body?: boolean; /** Seconds until pieces that have just flown about are found lying. */ wait: number }

/** A few flies over each of the nearest bodies that have lain a while. */
class Flies {
  private static readonly EACH = 5;
  private static readonly OVER = 10;
  readonly points: THREE.Points;
  private t = 0;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(Flies.EACH * Flies.OVER * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x0a0a0a, size: 0.028 }));
    this.points.frustumCulled = false;
    this.points.visible = false;
  }
  update(dt: number, over: THREE.Vector3[], eye: THREE.Vector3): void {
    const near = over.filter((p) => p.distanceTo(eye) < 11).sort((a, b) => a.distanceToSquared(eye) - b.distanceToSquared(eye)).slice(0, Flies.OVER);
    this.points.visible = near.length > 0;
    if (!near.length) return;
    this.t += dt;
    const p = this.points.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const at = near[Math.floor(i / Flies.EACH)], t = this.t * (1.6 + (i % 7) * 0.22) + i * 9.7;
      // Round and round, with a sudden turn now and then.
      if (at) p.setXYZ(i, at.x + Math.sin(t * 2.1) * 0.35 + Math.sin(t * 7.3) * 0.09, at.y + 0.45 + Math.sin(t * 1.7 + i) * 0.2 + Math.sin(t * 11) * 0.04, at.z + Math.cos(t * 1.8) * 0.35 + Math.cos(t * 8.1) * 0.09);
      else p.setXYZ(i, 0, -100, 0);
    }
    p.needsUpdate = true;
  }
}

export class BodiesView {
  readonly group = new THREE.Group();
  private lying = new Map<number, Lying>();
  /** Those still falling, by the mark they will leave. */
  private falling = new Set<number>();
  private level?: Level;
  private shown = "";
  private queue: Lying[] = [];
  private readonly flies = new Flies();
  private agedAt = -Infinity;
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly pieces = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });

  /** At most this many are drawn, the latest ones. */
  constructor(private readonly most: number) { this.group.add(this.flies.points); }

  /** Somebody is falling: it is shown until it lies. */
  expect(r: Remains): void { this.falling.add(r.id); }

  /** Nobody is shown falling any more: who was is found lying. */
  forget(): void { this.falling.clear(); }

  /** It has come to rest, seen (only those expected): kept as it lies. `base`: the height its feet stood at. */
  settle(r: Remains, v: MonsterView, base: number): void {
    if (!this.falling.delete(r.id)) return;
    const o = this.lying.get(r.id);
    if (!o || o.mesh) return;
    const at = V(r.x * TILE, base, r.y * TILE), geo = cast(v.parts.root, at);
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, this.material("", r));
    mesh.position.copy(at);
    o.body = true;
    this.show(o, mesh, true);
  }

  private material(tint: string, r: Remains, dried = false): THREE.MeshStandardMaterial {
    const key = tint + (dried ? ":dry" : "");
    let m = this.mats.get(key);
    if (!m) {
      this.mats.set(key, m = surface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), "skin"));
      if (tint && r.fate) m.color.setRGB(...LOOKS[r.fate].tint);
      if (dried) m.color.multiply(new THREE.Color(0.62, 0.55, 0.46));
    }
    return m;
  }

  private show(o: Lying, mesh: THREE.Mesh, own: boolean): void {
    o.mesh = mesh;
    o.own = own;
    o.height = Math.min(0.6, Math.max(0, mesh.geometry.boundingBox?.max.y ?? 0));
    this.group.add(mesh);
  }

  private remove(id: number): void {
    const o = this.lying.get(id);
    this.lying.delete(id);
    this.falling.delete(id);
    if (!o?.mesh) return;
    this.group.remove(o.mesh);
    if (o.own) o.mesh.geometry.dispose();
  }

  /** Each frame. `show`: "full", "dry" (no flesh lying about) or "off". */
  update(level: Level, ground: Ground, time: number, dt: number, show: string, eye: THREE.Vector3): void {
    const arriving = level !== this.level;
    if (arriving || show !== this.shown) {
      for (const id of [...this.lying.keys()]) this.remove(id);
      if (arriving) this.falling.clear();
      this.queue = [];
      this.level = level;
      this.shown = show;
    }
    const all = show === "off" ? [] : (level.marks?.remains ?? []).slice(-this.most), now = new Set(all.map((r) => r.id));
    for (const id of [...this.lying.keys()]) if (!now.has(id)) this.remove(id);
    for (const r of all) {
      if (this.lying.has(r.id)) continue;
      const o: Lying = { r, height: 0, stage: this.stageOf(r, time), wait: arriving ? 0 : 0.9 };
      this.lying.set(r.id, o);
      this.queue.push(o);
    }
    // Ice melts with the frost around it.
    for (const o of this.lying.values()) if (o.mesh && o.r.fate === "ice") {
      const k = 1 - (time - o.r.t - MELTS) / (MELTED - MELTS);
      o.mesh.visible = k > 0;
      o.mesh.scale.setScalar(Math.max(0.01, Math.min(1, k)));
    }
    for (const o of this.queue) o.wait -= dt;
    if (Math.abs(time - this.agedAt) > 5) {
      this.agedAt = time;
      for (const o of this.lying.values()) {
        const now = this.stageOf(o.r, time);
        if (!o.mesh || now === o.stage) continue;
        o.stage = now;
        if (!o.body) continue;
        if (now === 1) { o.mesh.material = this.material(o.own ? "" : o.r.fate ?? "", o.r, true); continue; }
        this.group.remove(o.mesh);
        if (o.own) o.mesh.geometry.dispose();
        o.mesh = undefined;
        this.queue.push(o);
      }
    }
    this.flies.update(dt, [...this.lying.values()].filter((o) => o.mesh && o.body && o.stage === 1 && o.r.fate !== "char").map((o) => o.mesh!.position), eye);
    // One at a time: making a figure takes a moment.
    const i = this.queue.findIndex((o) => o.wait <= 0 && !this.falling.has(o.r.id));
    if (i >= 0) this.lay(this.queue.splice(i, 1)[0], ground);
  }

  /** How long it has lain there. What has no bones only dries. */
  private stageOf(r: Remains, time: number): number {
    const old = time - r.t, def = DATA.monsters[r.def];
    return old < DRIED ? 0 : old < BARE || !def || !innards({ def } as Monster).chunks.some((c) => c.shape === "bone") ? 1 : 2;
  }

  private lay(o: Lying, ground: Ground): void {
    const r = o.r, level = this.level, x = r.x * TILE, z = r.y * TILE;
    if (o.mesh || this.lying.get(r.id) !== o) return;
    if (!leavesBody(r)) {
      const geo = heap(chunksOf(r, this.shown === "full"), r.size, r.id);
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, this.pieces);
      mesh.position.set(x, ground.height(x, z), z);
      this.show(o, mesh, true);
      return;
    }
    poseOf(r.def, (p) => {
      if (!p.geo || o.mesh || level !== this.level || this.lying.get(r.id) !== o) return;
      const a = roomToLie(x, z, r.a + (p.across ? Math.PI / 2 : 0), p.half, (px, pz) => !ground.solid(px, pz)) - (p.across ? Math.PI / 2 : 0);
      o.body = true;
      const bare = o.stage === 2, mesh = bare ? new THREE.Mesh(bonesOf(p.across, p.half * 2, r.id), this.pieces) : new THREE.Mesh(p.geo, this.material(r.fate ?? "", r, o.stage === 1));
      mesh.position.set(x, ground.height(x, z), z);
      mesh.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
      if (r.fate === "wither") mesh.scale.set(0.8, 0.7, 0.8);
      this.show(o, mesh, bare);
    });
  }

  /** How high something must lie to be on top of whoever is there. */
  over(x: number, z: number): number {
    let h = 0;
    for (const o of this.lying.values()) if (o.mesh && o.height > h && Math.hypot(o.r.x * TILE - x, o.r.y * TILE - z) < 0.75) h = o.height;
    return h;
  }
}
