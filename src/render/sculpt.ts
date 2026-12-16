// Turns the simple shapes a model is put together from into bodies. Soft parts (skin, fur, cloth...) flow into each other like
// clay: a smooth surface is laid around all of them, and cut up again by joint, so that they can still move. Hard parts keep
// their shape but get rounded edges. Everything learns how hidden it is, which darkens folds, armpits and what is under a belt.
// That takes a moment, so it is done by workers, and the model is seen in its simple form until then.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Parts } from "./bodykit";
import { ask } from "./crew";
import type { Cast, Hug, Shape } from "./sculptcore";
import type { Surface } from "./surface";

/** The shape of a shared geometry, as `bodykit` notes it in `userData.prim`: a ball, a tapered cylinder (top, bottom, height) or a box. */
export type Prim = { t: "ball"; r: number } | { t: "cyl"; a: number; b: number; h: number } | { t: "box"; x: number; y: number; z: number };

const SOFT = new Set<Surface>(["skin", "fur", "hair", "scale", "chitin", "cloth", "leather", "slime", "stone", "wood", "bone"]);

const WORN = new Set<Surface>(["hair", "cloth", "leather", "mail", "metal"]);
/** What lies around a body or on it and gives way to it, by the shape it is made from, unless `userData.hug` says so. Only people wear things. */
function hugs(m: THREE.Mesh, dressed: boolean): Hug["kind"] | undefined {
  if (m.userData.hug !== undefined) return (m.userData.hug || undefined) as Hug["kind"] | undefined;
  if (m.userData.plain || !dressed) return undefined;
  const key = m.geometry.userData.key as string;
  return /^l(belt|hoop|wrap|cuff)$|^t1,/.test(key) ? "band" : /^l(hood|pothelm|crownhat|helm|mitre)$/.test(key) ? "cap" : undefined;
}

function shapeOf(p: Prim, w: THREE.Matrix4, limb: boolean, stiff = false): Omit<Shape, "mat" | "group" | "soft"> {
  const e = w.elements, sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]), sz = Math.hypot(e[8], e[9], e[10]);
  const m = [e[0] / sx, e[1] / sx, e[2] / sx, e[4] / sy, e[5] / sy, e[6] / sy, e[8] / sz, e[9] / sz, e[10] / sz], c: [number, number, number] = [e[12], e[13], e[14]];
  const out = { c, m, a2: 0, b2: 0, swell: 0, round: 0 };
  if (p.t === "ball") {
    const a = p.r * sx, h = p.r * sy, b = p.r * sz, min = Math.min(a, b, h);
    return { ...out, t: 0, a, b, h, min, max: Math.max(a, b, h), blend: min * 0.75 };
  }
  if (p.t === "box") {
    const a = (p.x * sx) / 2, h = (p.y * sy) / 2, b = (p.z * sz) / 2, min = Math.min(a, b, h);
    return { ...out, t: 2, a, b, h, round: min * 0.7, min, max: Math.hypot(a, b, h), blend: min * 0.7 };
  }
  const a = p.b * sx, b = p.b * sz, a2 = p.a * sx, b2 = p.a * sz, h = (p.h * sy) / 2 + (limb ? Math.min(a, b, a2, b2) * 0.85 : 0), thick = Math.min(Math.max(a, a2), Math.max(b, b2)), min = Math.min(thick, h);
  return { ...out, t: 1, a, b, a2, b2, h, swell: limb && !stiff ? 0.1 : 0, round: min * (limb ? (stiff ? 0.95 : 0.8) : 0.3), min, max: Math.hypot(Math.max(a, a2, b, b2), h), blend: min * (limb ? (min < 0.0165 ? 0.35 : 0.9) : 0.6) };
}

const boxes = new Map<string, THREE.BufferGeometry>();
/** A box with its edges taken off, of the size it will have. */
function bevelled(x: number, y: number, z: number): THREE.BufferGeometry {
  const key = [x, y, z].map((v) => v.toFixed(4)).join();
  let g = boxes.get(key);
  if (!g) {
    if (boxes.size > 600) boxes.clear();
    boxes.set(key, g = new RoundedBoxGeometry(x, y, z, 1, Math.min(x, y, z) * 0.28));
  }
  return g;
}


interface Group { holder: THREE.Object3D; mat: THREE.MeshStandardMaterial; meshes: THREE.Mesh[]; kept?: THREE.Mesh; inv: THREE.Matrix4; soft: number; hard: THREE.Mesh[]; cell: number }
interface Body { geos?: (THREE.BufferGeometry | undefined)[]; users: number; waiting: (() => void)[] }

/** Finished bodies by what they were made of: there are many goblins. */
const gallery = new Map<string, Body>();
const SPARE = 90;
function tidy(): void {
  for (const [k, e] of gallery) {
    if (gallery.size <= SPARE) return;
    if (e.users <= 0 && e.geos) { for (const g of e.geos) g?.dispose(); gallery.delete(k); }
  }
}
export const sculptStats = { made: 0, ms: 0, triangles: 0 };
/** How far a surface may move for fewer triangles, in cells of the net it was made with. */
const EASE = 0.5;

function done(e: Body, t: number, casts: (Cast | undefined)[]): void {
  e.geos = casts.map((c) => {
    if (!c) return undefined;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(c.pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(c.nor, 3));
    g.setAttribute("rest", new THREE.BufferAttribute(c.rest, 3));
    g.setAttribute("restN", new THREE.BufferAttribute(c.restN, 3));
    g.setAttribute("occ", new THREE.BufferAttribute(c.occ, 3));
    g.setIndex(new THREE.BufferAttribute(c.pos.length / 3 < 65536 ? new Uint16Array(c.idx) : c.idx, 1));
    g.computeBoundingSphere();
    g.userData.shared = true;
    sculptStats.triangles += c.idx.length / 3;
    return g;
  });
  sculptStats.made++;
  sculptStats.ms += performance.now() - t;
  for (const f of e.waiting.splice(0)) f();
  tidy();
}

// ------------------------------------------------------------------ models

/** To be called once when a model is complete and at rest; `then` is called when it has its final shape. Returns what to do when it is thrown away. */
export function sculpt(P: Parts, then?: () => void): () => void {
  const keep = new Set<THREE.Object3D>([...P.tail, ...P.spin]), groups: Group[] = [], shapes: Shape[] = [], mats: THREE.Material[] = [], digs: THREE.Mesh[] = [];
  P.root.updateMatrixWorld(true);
  const back = P.root.matrixWorld.clone().invert(), near = (o: THREE.Object3D) => back.clone().multiply(o.matrixWorld);
  const round = (w: THREE.Matrix4) => w.elements.map((v) => Math.round(v * 2000)).join();
  let key = "";
  const visit = (o: THREE.Object3D) => {
    const by = new Map<THREE.Material, Group>();
    for (const c of [...o.children]) {
      if (c instanceof THREE.Mesh && c.userData.dig) digs.push(c);
      else if (c instanceof THREE.Mesh && c.geometry.userData.key && (c.material as THREE.Material).userData.surface) {
        const alone = keep.has(c) || c.children.length > 0, mat = c.material as THREE.MeshStandardMaterial;
        let g = alone ? undefined : by.get(mat);
        if (!g) {
          g = { holder: o, mat, meshes: [], kept: alone ? c : undefined, inv: near(alone ? c : o).invert(), soft: 0, hard: [], cell: 0.01 };
          groups.push(g);
          if (!alone) by.set(mat, g);
        }
        g.meshes.push(c);
      }
      if (c.children.length) visit(c);
    }
  };
  visit(P.body);
  const dressed = !!P.body.userData.up;
  const armOf = (o: THREE.Object3D | null): number | undefined => { for (; o; o = o.parent) { const i = P.arms.indexOf(o); if (i >= 0) return i; } return undefined; };
  const from = new Map<Shape, THREE.Mesh>();
  const add = (m: THREE.Mesh, mat: number, group: number, soft: boolean, dig = false) => {
    const w = near(m), s: Shape = { ...shapeOf(m.geometry.userData.prim as Prim, w, !!m.userData.limb, (m.material as THREE.Material).userData.surface === "bone"), mat, group, soft, dig, arm: armOf(m), layer: (m.userData.layer as number | undefined) ?? (WORN.has((m.material as THREE.Material).userData.surface as Surface) ? 1 : 0) };
    if (s.min < 0.0075) s.soft = false;
    shapes.push(s);
    from.set(s, m);
    return s.soft;
  };
  groups.forEach((g, gi) => {
    let mat = mats.indexOf(g.mat);
    if (mat < 0) mat = mats.push(g.mat) - 1;
    const kind = g.mat.userData.surface as Surface;
    key += `|${kind}${mat}`;
    for (const m of g.meshes) {
      key += `;${m.geometry.userData.key}${m.userData.plain ? "p" : ""}${m.userData.limb ? "l" : ""}${m.userData.crisp ? "c" : ""}${m.userData.melt ? "m" : ""}${hugs(m, dressed) ?? ""}${(m.userData.layer as number | undefined) ?? ""}${round(near(m))}`;
      if (m.geometry.userData.prim && add(m, mat, gi, !m.userData.plain && !m.userData.crisp && (SOFT.has(kind) || !!m.userData.melt))) g.soft++;
      else g.hard.push(m);
    }
  });
  // What is too thin for the net that will be laid around its group is left as it is.
  groups.forEach((g, gi) => {
    for (let again = true; again;) {
      const own = shapes.filter((s) => s.soft && s.group === gi), lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
      for (const s of own) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], s.c[i] - s.max); hi[i] = Math.max(hi[i], s.c[i] + s.max); }
      g.cell = Math.max(0.0095, Math.max(...hi.map((v, i) => v - lo[i])) / (26 * ((g.holder.userData.fine as number | undefined) ?? 1)));
      again = false;
      for (const s of own) if (s.min < g.cell * 1.05) { s.soft = false; if (!from.get(s)!.userData.fold) g.hard.push(from.get(s)!); else shapes.splice(shapes.indexOf(s), 1); g.soft--; again = true; }
    }
  });
  for (const m of digs) { add(m, -1, -1, false, true); key += `-${round(near(m))}`; m.removeFromParent(); }
  let e = gallery.get(key);
  if (!e) {
    e = { users: 0, waiting: [] };
    gallery.set(key, e);
    const t = performance.now(), made = e;
    ask({ shapes, pieces: groups.map((g, i) => ({ group: i, inv: g.inv.elements, cell: g.cell, eps: g.cell * EASE, epsHard: g.hard.some((m) => m.userData.plain) ? 0.0002 : g.cell * EASE * 0.5, ...carve(g.hard, near, g.inv, armOf, dressed), depth: !g.soft && g.hard.some((m) => m.userData.plain) ? 0.3 : (g.holder.userData.depth as number | undefined) ?? 1 })) }, (w) => done(made, t, w as (Cast | undefined)[]));
  } else { gallery.delete(key); gallery.set(key, e); }
  const body = e;
  body.users++;
  let left = false;
  const wear = () => {
    if (!left) groups.forEach((g, i) => {
      const geo = body.geos![i];
      if (!geo) return;
      // Something may have happened to it in the meantime.
      const first = g.meshes[0], mesh = g.kept ?? new THREE.Mesh(geo, first.material);
      mesh.geometry = geo;
      if (g.kept) return;
      mesh.visible = first.visible;
      mesh.userData.detached = first.userData.detached as unknown;
      for (const m of g.meshes) m.removeFromParent();
      g.holder.add(mesh);
    });
    then?.();
  };
  if (body.geos) wear(); else body.waiting.push(wear);
  return () => { if (!left) { left = true; body.users--; } };
}

/** Hard parts as they are, only finer. */
function carve(meshes: THREE.Mesh[], near: (o: THREE.Object3D) => THREE.Matrix4, inv: THREE.Matrix4, armOf: (o: THREE.Object3D) => number | undefined, dressed: boolean): { hard?: Cast; hugs?: Hug[] } {
  if (!meshes.length) return {};
  const held: Hug[] = [];
  const pos: number[] = [], nor: number[] = [], rest: number[] = [], restN: number[] = [], out: number[] = [], v = new THREE.Vector3(), n = new THREE.Vector3(), local = new THREE.Matrix3().getNormalMatrix(inv), turned = inv.determinant() < 0;
  for (const m of meshes) {
    const prim = m.geometry.userData.prim as Prim | undefined, w = near(m), first = pos.length / 3;
    let geo = m.geometry, at = w;
    if (prim?.t === "box") {
      const s = new THREE.Vector3().setFromMatrixScale(w);
      geo = bevelled(prim.x * s.x, prim.y * s.y, prim.z * s.z);
      at = w.clone().scale(new THREE.Vector3(1 / s.x, 1 / s.y, 1 / s.z));
    }
    const nm = new THREE.Matrix3().getNormalMatrix(at), flip = at.determinant() < 0 !== turned, { position, normal } = geo.attributes;
    const kind = hugs(m, dressed), arm = armOf(m);
    if (kind) { const e = w.elements, c = kind === "plate" || /^t/.test(m.geometry.userData.key as string) ? 8 : 4, l = Math.hypot(e[c], e[c + 1], e[c + 2]); held.push({ from: first, count: position.count, c: [e[12], e[13], e[14]], axis: [e[c] / l, e[c + 1] / l, e[c + 2] / l], kind, gap: m.userData.gap as number | undefined, arm }); }
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(at);
      n.fromBufferAttribute(normal, i).applyMatrix3(nm).normalize();
      rest.push(v.x, v.y, v.z);
      restN.push(n.x, n.y, n.z);
      v.applyMatrix4(inv);
      n.applyMatrix3(local).normalize();
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
    }
    const idx = geo.index, count = idx ? idx.count : position.count;
    for (let i = 0; i < count; i++) {
      const k = flip ? i - (i % 3) + [0, 2, 1][i % 3] : i;
      out.push(first + (idx ? idx.getX(k) : k));
    }
  }
  const f = (a: number[]) => new Float32Array(a);
  return { hard: { pos: f(pos), nor: f(nor), rest: f(rest), restN: f(restN), occ: new Float32Array(0), idx: new Uint32Array(out) }, hugs: held };
}
