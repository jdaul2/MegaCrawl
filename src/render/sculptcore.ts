// The slow part of `sculpt.ts`, without anything from three.js, so that it can run in a worker: laying one smooth surface around
// many simple shapes.

import { reduce } from "./lowpoly";

/** One shape in the space of the whole model. */
export interface Shape {
  t: 0 | 1 | 2;
  /** Centre, and the axes of its own space. */
  c: [number, number, number]; m: number[];
  /** Ball: radii. Box: half sides. Cylinder: radii at the bottom (x, z), half the height, radii at the top. */
  a: number; b: number; h: number; a2: number; b2: number;
  round: number; swell: number;
  /** Smallest and largest extent. */
  min: number; max: number;
  blend: number;
  mat: number; group: number; soft: boolean;
  /** Takes away instead: eye sockets, mouths. */
  dig?: boolean;
}

export function distance(s: Shape, px: number, py: number, pz: number): number {
  const dx = px - s.c[0], dy = py - s.c[1], dz = pz - s.c[2], m = s.m;
  const x = dx * m[0] + dy * m[1] + dz * m[2], y = dx * m[3] + dy * m[4] + dz * m[5], z = dx * m[6] + dy * m[7] + dz * m[8];
  if (s.t === 0) {
    const ex = x / s.a, ey = y / s.h, ez = z / s.b, k = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (k < 0.05) return -s.min;
    const fx = ex / s.a, fy = ey / s.h, fz = ez / s.b;
    return (k * (k - 1)) / Math.sqrt(fx * fx + fy * fy + fz * fz);
  }
  let u: number, v: number, w = -1e9;
  const r = s.round;
  if (s.t === 1) {
    const k = Math.max(0, Math.min(1, (y / s.h + 1) / 2)), f = 1 + s.swell * Math.sin(Math.PI * k), a = (s.a + (s.a2 - s.a) * k) * f + 1e-4, b = (s.b + (s.b2 - s.b) * k) * f + 1e-4;
    const ex = x / a, ez = z / b, q = Math.sqrt(ex * ex + ez * ez), e2 = ex / a, e3 = ez / b;
    u = q < 0.05 ? -Math.min(a, b) : (q * (q - 1)) / Math.sqrt(e2 * e2 + e3 * e3);
    // A cone's edge can't be rounder than it is thick.
    const rr = Math.min(r, Math.min(a, b) * 0.95);
    u += rr;
    v = Math.abs(y) - s.h + rr;
    return Math.min(0, Math.max(u, v)) + Math.sqrt(Math.max(0, u) ** 2 + Math.max(0, v) ** 2) - rr;
  }
  u = Math.abs(x) - s.a + r;
  v = Math.abs(y) - s.h + r;
  w = Math.abs(z) - s.b + r;
  return Math.min(0, Math.max(u, v, w)) + Math.sqrt(Math.max(0, u) ** 2 + Math.max(0, v) ** 2 + Math.max(0, w) ** 2) - r;
}

const melt = (a: number, b: number, k: number): number => { const h = k - Math.abs(a - b); return h > 0 ? Math.min(a, b) - (h * h) / (4 * k) : Math.min(a, b); };


/** What becomes one mesh: the number of its group, how to get from the model into its own space, and its hard parts, finished. */
export interface Piece { group: number; inv: number[]; cell: number; hard?: Cast;
  /** How dark its folds are. */
  depth: number;
  /** How far its surface may move for fewer triangles. */
  eps: number; epsHard: number }
export interface Cast { pos: Float32Array; nor: Float32Array; rest: Float32Array; restN: Float32Array;
  /** Three for each vertex: how hidden it is, how high in the model, how far out. */
  occ: Float32Array; idx: Uint32Array }

/** Grows a mesh. */
class Clay {
  pos: number[] = []; nor: number[] = []; rest: number[] = []; restN: number[] = []; occ: number[] = []; idx: number[] = [];
  private readonly n: number[];
  constructor(private readonly i: number[]) {
    // For normals: the inverse transposed, so the model's own matrix transposed, which is the cofactors up to a factor.
    const [a, b, c, , d, e, f, , g, h, k] = i;
    this.n = [e * k - f * h, f * g - d * k, d * h - e * g, c * h - b * k, a * k - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
    if (a * this.n[0] + b * this.n[1] + c * this.n[2] < 0) this.n = this.n.map((v) => -v);
  }
  get flip(): boolean { const [a, b, c, , d, e, f, , g, h, k] = this.i; return a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g) < 0; }
  get count(): number { return this.pos.length / 3; }
  add(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const m = this.i, q = this.n;
    this.rest.push(x, y, z);
    this.restN.push(nx, ny, nz);
    this.pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
    const a = q[0] * nx + q[3] * ny + q[6] * nz, b = q[1] * nx + q[4] * ny + q[7] * nz, c = q[2] * nx + q[5] * ny + q[8] * nz, l = Math.sqrt(a * a + b * b + c * c) || 1;
    this.nor.push(a / l, b / l, c / l);
    return this.count - 1;
  }
}

/** Finishes every piece of a model. */
export function cast(shapes: Shape[], pieces: Piece[]): (Cast | undefined)[] {
  const solid = shapes.filter((s) => !s.dig), digs = shapes.filter((s) => s.dig);
  const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9], see = (x: number, y: number, z: number, r: number) => [x, y, z].forEach((v, i) => { lo[i] = Math.min(lo[i], v - r); hi[i] = Math.max(hi[i], v + r); });
  for (const s of solid) see(...s.c, s.min);
  for (const p of pieces) if (p.hard) for (let i = 0; i < p.hard.rest.length; i += 3) see(p.hard.rest[i], p.hard.rest[i + 1], p.hard.rest[i + 2], 0);
  const mid = lo.map((v, i) => (v + hi[i]) / 2), far = Math.hypot(...hi.map((v, i) => v - lo[i])) / 2 || 1;
  return pieces.map((p) => {
    const clay = new Clay(p.inv), own = solid.filter((s) => s.soft && s.group === p.group);
    if (own.length) skin(clay, p, own, solid, digs);
    const h = p.hard, n = clay.count, m = h ? h.pos.length / 3 : 0;
    if (!n && !h) return undefined;
    const join = (a: number[], b?: Float32Array) => { const o = new Float32Array(a.length + (b?.length ?? 0)); o.set(a); if (b) o.set(b, a.length); return o; };
    const idx = new Uint32Array(clay.idx.length + (h?.idx.length ?? 0)), flip = clay.flip;
    idx.set(clay.idx);
    h?.idx.forEach((v, i) => { idx[clay.idx.length + i] = v + n; });
    const turn = (l: Uint32Array | number[]) => { if (flip) for (let i = 0; i < l.length; i += 3) { const t = l[i]; l[i] = l[i + 1]; l[i + 1] = t; } };
    turn(idx);
    const few = reduce(join(clay.rest, h?.rest), join(clay.restN, h?.restN), idx, n, p.eps, p.epsHard), made = new Clay(p.inv), f = (a: number[]) => new Float32Array(a);
    if (!few.idx.length) return undefined;
    turn(few.idx);
    for (let i = 0; i < few.pos.length; i += 3) made.add(few.pos[i], few.pos[i + 1], few.pos[i + 2], few.nor[i], few.nor[i + 1], few.nor[i + 2]);
    const out: Cast = { pos: f(made.pos), nor: f(made.nor), rest: f(made.rest), restN: f(made.restN), occ: new Float32Array(made.count * 3), idx: new Uint32Array(few.idx) };
    shadow(out, solid, p.depth);
    for (let i = 0; i < made.count; i++) {
      const x = made.rest[i * 3], y = made.rest[i * 3 + 1], z = made.rest[i * 3 + 2];
      out.occ[i * 3 + 1] = Math.max(0, Math.min(1, (y - lo[1]) / (hi[1] - lo[1] || 1)));
      out.occ[i * 3 + 2] = Math.min(1, Math.hypot(x - mid[0], y - mid[1], z - mid[2]) / far);
    }
    return out;
  });
}

/** One smooth surface around a group's soft parts and whatever they flow into (surface nets). */
function skin(clay: Clay, p: Piece, own: Shape[], all: Shape[], digs: Shape[]): void {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], reach = 0.03;
  for (const s of own) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], s.c[i] - s.max); hi[i] = Math.max(hi[i], s.c[i] + s.max); }
  const close = (s: Shape, r: number) => [0, 1, 2].every((i) => s.c[i] + s.max + r > lo[i] && s.c[i] - s.max - r < hi[i]), mat = own[0].mat, size = (a: Shape, b: Shape) => b.min - a.min;
  own = [...own].sort(size);
  const kin = all.filter((s) => s.soft && s.group !== p.group && s.mat === mat && close(s, 0.08)).sort(size), other = all.filter((s) => s.soft && s.mat !== mat && close(s, 0.05)).sort(size), holes = digs.filter((s) => close(s, 0.03));
  const thin = own[own.length - 1].min, K = Math.min(0.07, Math.max(0.015, own[0].blend));
  const sum = (l: Shape[], x: number, y: number, z: number) => { let d = 1e3; for (const s of l) d = melt(d, distance(s, x, y, z), s.blend); return d; };
  // Only what is near the place being looked at counts.
  type Near = [Shape[], Shape[], Shape[], Shape[]];
  let near: Near = [own, kin, other, holes], mine = 0, theirs = 0;
  const field = (x: number, y: number, z: number) => {
    mine = sum(near[0], x, y, z);
    const a = near[1].length ? sum(near[1], x, y, z) : 1e3, b = near[2].length ? sum(near[2], x, y, z) : 1e3;
    theirs = Math.min(a, b);
    let d = a < 1e2 ? melt(mine, a, K) : mine;
    if (b < 1e2) d = melt(d, b, Math.min(0.012, K));
    for (const s of near[3]) d = -melt(-d, distance(s, x, y, z), 0.012);
    return d;
  };
  // Where somebody else's part begins, this one goes on a little below it, so that nothing gapes when they move.
  const cut = (x: number, y: number, z: number) => { const d = field(x, y, z), over = mine - theirs; return Math.max(d + (over > 0 ? over * 0.45 : 0), mine - reach); };
  const cell = Math.max(p.cell, Math.min(p.cell * 2.2, thin * 0.5)), pad = reach + cell * 1.5;
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i] + pad * 2) / cell) + 1), o = lo.map((v) => v - pad);
  const f = new Float32Array(nx * ny * nz).fill(1), B = 4, half = (B * cell) / 2, diag = half * Math.sqrt(3), skip = diag * 1.3 + cell;
  const bx = Math.ceil(nx / B), by = Math.ceil(ny / B), blocks: (Near | undefined)[] = [], range = diag + K + 0.05;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const cx = o[0] + i * cell + half, cy = o[1] + j * cell + half, cz = o[2] + k * cell + half, b = ((k / B) * by + j / B) * bx + i / B;
    const at = (s: Shape) => Math.hypot(s.c[0] - cx, s.c[1] - cy, s.c[2] - cz) < s.max + range;
    near = [own.filter(at), [], [], []];
    if (!near[0].length) continue;
    near = [near[0], kin.filter(at), other.filter(at), holes.filter(at)];
    const c = cut(cx, cy, cz), whole = Math.abs(c) < skip;
    if (whole) {
      // Shapes are roomier than their spheres are: a second, closer look.
      const r = diag * 1.25 + K + 0.02, by = (s: Shape) => distance(s, cx, cy, cz) < r + s.blend;
      blocks[b] = near = [near[0].filter(by), near[1].filter(by), near[2].filter(by), near[3].filter(by)];
      if (!near[0].length) { blocks[b] = undefined; continue; }
    }
    for (let z = k; z < Math.min(nz, k + B); z++) for (let y = j; y < Math.min(ny, j + B); y++) for (let x = i; x < Math.min(nx, i + B); x++)
      f[(z * ny + y) * nx + x] = whole ? cut(o[0] + x * cell, o[1] + y * cell, o[2] + z * cell) : c;
  }
  const at = new Int32Array(nx * ny * nz).fill(-1), corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1], EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], all4: Near = [own, kin, other, holes];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const q = (z * ny + y) * nx + x;
    let mask = 0;
    for (let i = 0; i < 8; i++) if (f[q + corner[i]] < 0) mask |= 1 << i;
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const [a, b] of EDGES) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const fa = f[q + corner[a]], fb = f[q + corner[b]], t = fa / (fa - fb);
      sx += (a & 1) + t * ((b & 1) - (a & 1));
      sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
      sz += (a >> 2) + t * ((b >> 2) - (a >> 2));
      count++;
    }
    near = blocks[((z >> 2) * by + (y >> 2)) * bx + (x >> 2)] ?? all4;
    let px = o[0] + (x + sx / count) * cell, py = o[1] + (y + sy / count) * cell, pz = o[2] + (z + sz / count) * cell;
    // The slope of the whole body, not of the piece, so that the light runs on over the joints.
    const h = cell * 0.5, a = field(px + h, py - h, pz - h), b = field(px - h, py - h, pz + h), c = field(px - h, py + h, pz - h), d = field(px + h, py + h, pz + h);
    let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    gx /= l; gy /= l; gz /= l;
    if (mine < theirs) {
      const e = Math.max(-cell * 0.4, Math.min(cell * 0.4, (a + b + c + d) / 4));
      px -= gx * e; py -= gy * e; pz -= gz * e;
    }
    at[q] = clay.add(px, py, pz, gx, gy, gz);
  }
  const flip = clay.flip, quad = (a: number, b: number, c: number, d: number, out: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (out) clay.idx.push(a, b, c, a, c, d); else clay.idx.push(a, c, b, a, d, c);
  };
  const sy = nx, sz = nx * ny;
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const q = (z * ny + y) * nx + x, in0 = f[q] < 0;
    if (in0 !== f[q + 1] < 0) quad(at[q - sy - sz], at[q - sz], at[q], at[q - sy], in0 !== flip);
    if (in0 !== f[q + sy] < 0) quad(at[q - 1 - sz], at[q - 1], at[q], at[q - sz], in0 !== flip);
    if (in0 !== f[q + sz] < 0) quad(at[q - 1 - sy], at[q - sy], at[q], at[q - 1], in0 !== flip);
  }
}

/** How much of the light around is kept off by the rest of the body. */
function shadow(c: Cast, all: Shape[], weight: number): void {
  const STEPS = [0.035, 0.1, 0.22], WEIGHTS = [0.42, 0.36, 0.3], R = 0.25, G = 0.2, grid = new Map<number, Shape[]>(), { rest, restN, occ } = c;
  for (let i = 0; i < occ.length / 3; i++) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2], nx = restN[i * 3], ny = restN[i * 3 + 1], nz = restN[i * 3 + 2];
    const ix = Math.floor(x / G), iy = Math.floor(y / G), iz = Math.floor(z / G), key = ((ix + 64) * 128 + iy + 64) * 128 + iz + 64;
    let l = grid.get(key);
    if (!l) {
      const cx = (ix + 0.5) * G, cy = (iy + 0.5) * G, cz = (iz + 0.5) * G;
      grid.set(key, l = all.filter((s) => Math.hypot(s.c[0] - cx, s.c[1] - cy, s.c[2] - cz) < s.max + G * 0.87 + R));
    }
    let o = 0;
    for (let s = 0; s < 3; s++) {
      const h = STEPS[s], px = x + nx * h, py = y + ny * h, pz = z + nz * h;
      let d = h;
      for (const a of l) {
        const dx = px - a.c[0], dy = py - a.c[1], dz = pz - a.c[2], r = a.max + d;
        if (dx * dx + dy * dy + dz * dz < r * r) d = Math.min(d, distance(a, px, py, pz));
      }
      o += WEIGHTS[s] * Math.min(1, (h - d) / h);
    }
    occ[i * 3] = Math.max(0, Math.min(0.85, o * weight));
  }
}
