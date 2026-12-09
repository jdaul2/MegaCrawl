// Takes triangles away from a mesh where they matter least, as somebody with a budget of two thousand would have: flat and gently
// curved places end up with a few large ones, outlines and edges keep theirs. No three.js, so that it can run in a worker.

export interface Simple { pos: number[]; nor: number[]; idx: number[] }

/**
 * `eps`: how far the surface may move, roughly. Vertices from `hard` on belong to things with edges, whose normals break there; the
 * others keep the normals they come with. They were made by hand, so less is taken away from them: `epsHard`.
 */
export function reduce(rest: ArrayLike<number>, restN: ArrayLike<number>, idx: ArrayLike<number>, hard: number, eps: number, epsHard = eps): Simple {
  // ---- one vertex for each place
  const seen = new Map<string, number>(), to = new Int32Array(rest.length / 3).fill(-1), P: number[] = [], N: number[] = [], sharp: boolean[] = [];
  const vert = (i: number): number => {
    if (to[i] >= 0) return to[i];
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2], h = i >= hard, key = `${h ? 1 : 0},${Math.round(x * 2e4)},${Math.round(y * 2e4)},${Math.round(z * 2e4)}`;
    let v = seen.get(key);
    if (v === undefined) { v = P.length / 3; seen.set(key, v); P.push(x, y, z); N.push(0, 0, 0); sharp.push(h); }
    for (let k = 0; k < 3; k++) N[v * 3 + k] += restN[i * 3 + k];
    return (to[i] = v);
  };
  const F: number[] = [];
  for (let i = 0; i < idx.length; i += 3) { const a = vert(idx[i]), b = vert(idx[i + 1]), c = vert(idx[i + 2]); if (a !== b && b !== c && a !== c) F.push(a, b, c); }
  const nv = P.length / 3, nf = F.length / 3, dead = new Uint8Array(nf), around: number[][] = Array.from({ length: nv }, () => []);
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) around[F[f * 3 + k]].push(f);

  // ---- how far each vertex is from the planes it stood for
  const Q = new Float64Array(nv * 11), n: [number, number, number, number] = [0, 0, 0, 0];
  const plane = (a: number, b: number, c: number): void => {
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z);
    n[0] = x / (l || 1); n[1] = y / (l || 1); n[2] = z / (l || 1); n[3] = l / 2;
  };
  const count = (v: number, x: number, y: number, z: number, d: number, w: number, real = true): void => {
    const q = v * 11;
    Q[q] += w * x * x; Q[q + 1] += w * x * y; Q[q + 2] += w * x * z; Q[q + 3] += w * x * d; Q[q + 4] += w * y * y; Q[q + 5] += w * y * z; Q[q + 6] += w * y * d; Q[q + 7] += w * z * z; Q[q + 8] += w * z * d; Q[q + 9] += w * d * d;
    if (real) Q[q + 10] += w;
  };
  const edges = new Map<number, number>();
  for (let f = 0; f < nf; f++) {
    const a = F[f * 3], b = F[f * 3 + 1], c = F[f * 3 + 2];
    plane(a, b, c);
    const d = -(n[0] * P[a * 3] + n[1] * P[a * 3 + 1] + n[2] * P[a * 3 + 2]), w = n[3] + 1e-9;
    for (const v of [a, b, c]) count(v, n[0], n[1], n[2], d, w);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) { const key = Math.min(u, v) * nv + Math.max(u, v); edges.set(key, (edges.get(key) ?? 0) + 1); }
  }
  // The rim of something open stays where it is.
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) {
    const u = F[f * 3 + k], v = F[f * 3 + ((k + 1) % 3)];
    if (edges.get(Math.min(u, v) * nv + Math.max(u, v)) !== 1) continue;
    plane(F[f * 3], F[f * 3 + 1], F[f * 3 + 2]);
    const ex = P[v * 3] - P[u * 3], ey = P[v * 3 + 1] - P[u * 3 + 1], ez = P[v * 3 + 2] - P[u * 3 + 2];
    let x = ey * n[2] - ez * n[1], y = ez * n[0] - ex * n[2], z = ex * n[1] - ey * n[0];
    const l = Math.sqrt(x * x + y * y + z * z) || 1, w = (ex * ex + ey * ey + ez * ez) * 2;
    x /= l; y /= l; z /= l;
    const d = -(x * P[u * 3] + y * P[u * 3 + 1] + z * P[u * 3 + 2]);
    count(u, x, y, z, d, w, false);
    count(v, x, y, z, d, w, false);
  }

  // ---- the cheapest edge first
  const stamp = new Int32Array(nv), heap: { c: number; u: number; v: number; s: number; t: number; x: number; y: number; z: number }[] = [];
  const push = (e: (typeof heap)[0]) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p].c <= e.c) break; heap[i] = heap[p]; i = p; } heap[i] = e; };
  const pop = () => {
    const top = heap[0], e = heap.pop()!;
    if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].c < heap[c].c) c++; if (heap[c].c >= e.c) break; heap[i] = heap[c]; i = c; } heap[i] = e; }
    return top;
  };
  const q = new Float64Array(11), err = (x: number, y: number, z: number) => Math.max(0, x * (q[0] * x + 2 * (q[1] * y + q[2] * z + q[3])) + y * (q[4] * y + 2 * (q[5] * z + q[6])) + z * (q[7] * z + 2 * q[8]) + q[9]);
  const soft = eps * eps, firm = epsHard * epsHard, offer = (u: number, v: number): void => {
    for (let i = 0; i < 11; i++) q[i] = Q[u * 11 + i] + Q[v * 11 + i];
    const ax = P[u * 3], ay = P[u * 3 + 1], az = P[u * 3 + 2], bx = P[v * 3], by = P[v * 3 + 1], bz = P[v * 3 + 2], len = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
    let x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2, best = err(x, y, z);
    for (const [i, j, k] of [[ax, ay, az], [bx, by, bz]]) { const e = err(i, j, k); if (e < best) { best = e; x = i; y = j; z = k; } }
    const [a, b, c, d, e, f, g, h, i] = q, A = e * h - f * f, B = c * f - b * h, C = b * f - c * e, det = a * A + b * B + c * C;
    if (det > 4e-4 * (a + e + h) ** 3) {
      const D = a * h - c * c, E = b * c - a * f, G = a * e - b * b, ox = -(A * d + B * g + C * i) / det, oy = -(B * d + D * g + E * i) / det, oz = -(C * d + E * g + G * i) / det, far = (ox - x) ** 2 + (oy - y) ** 2 + (oz - z) ** 2, w = err(ox, oy, oz);
      if (w < best && far < len * 0.6) { best = w; x = ox; y = oy; z = oz; }
    }
    const cost = best / (q[10] || 1e-9) + len * 0.0012;
    if (cost < (sharp[u] ? firm : soft)) push({ c: cost, u, v, s: stamp[u], t: stamp[v], x, y, z });
  };
  for (const key of edges.keys()) offer(Math.floor(key / nv), key % nv);
  const mark = new Int32Array(nv);
  let turn = 0;
  while (heap.length) {
    const { u, v, s, t, x, y, z } = pop();
    if (stamp[u] !== s || stamp[v] !== t) continue;
    // They may share no more neighbours than the triangles between them have corners.
    turn += 2;
    let shared = 0, between = 0;
    for (const f of around[u]) for (let k = 0; k < 3; k++) mark[F[f * 3 + k]] = turn;
    for (const f of around[v]) { let both = false; for (let k = 0; k < 3; k++) { const w = F[f * 3 + k]; if (w === u) both = true; else if (w !== v && mark[w] === turn) { mark[w] = turn + 1; shared++; } } if (both) between++; }
    if (shared !== between) continue;
    // Nothing may be turned over.
    let ok = true;
    for (const m of [u, v]) for (const f of around[m]) {
      const a = F[f * 3], b = F[f * 3 + 1], c = F[f * 3 + 2];
      if ((a === u || b === u || c === u) && (a === v || b === v || c === v)) continue;
      plane(a, b, c);
      const [nx, ny, nz] = n, px = P[m * 3], py = P[m * 3 + 1], pz = P[m * 3 + 2];
      P[m * 3] = x; P[m * 3 + 1] = y; P[m * 3 + 2] = z;
      plane(a, b, c);
      P[m * 3] = px; P[m * 3 + 1] = py; P[m * 3 + 2] = pz;
      if (n[3] < 1e-10 || nx * n[0] + ny * n[1] + nz * n[2] < 0.25) { ok = false; break; }
    }
    if (!ok) continue;
    P[u * 3] = x; P[u * 3 + 1] = y; P[u * 3 + 2] = z;
    for (let k = 0; k < 3; k++) N[u * 3 + k] += N[v * 3 + k];
    for (let k = 0; k < 11; k++) Q[u * 11 + k] += Q[v * 11 + k];
    for (const f of around[v]) {
      if (F[f * 3] === u || F[f * 3 + 1] === u || F[f * 3 + 2] === u) { dead[f] = 1; continue; }
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === v) F[f * 3 + k] = u;
      around[u].push(f);
    }
    around[v] = [];
    stamp[v] = -1;
    stamp[u]++;
    const near = new Set<number>();
    around[u] = around[u].filter((f) => !dead[f]);
    for (const f of around[u]) for (let k = 0; k < 3; k++) near.add(F[f * 3 + k]);
    near.delete(u);
    for (const w of near) around[w] = around[w].filter((f) => !dead[f]);
    for (const w of near) offer(u, w);
  }

  // ---- crumbs go
  const part = new Int32Array(nv).fill(-1), keep: boolean[] = [];
  for (let v = 0; v < nv; v++) {
    if (part[v] >= 0 || !around[v].length) continue;
    const id = keep.length, stack = [v], lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
    part[v] = id;
    while (stack.length) { const w = stack.pop()!; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[w * 3 + k]); hi[k] = Math.max(hi[k], P[w * 3 + k]); } for (const f of around[w]) for (let k = 0; k < 3; k++) { const x = F[f * 3 + k]; if (part[x] < 0) { part[x] = id; stack.push(x); } } }
    keep.push(Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) > 0.016);
  }

  // ---- normals
  const out: Simple = { pos: [], nor: [], idx: [] }, FN = new Float32Array(nf * 4), made = new Map<number, number>(), put = (v: number, x: number, y: number, z: number) => { const l = Math.sqrt(x * x + y * y + z * z) || 1; out.pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); out.nor.push(x / l, y / l, z / l); return out.pos.length / 3 - 1; };
  for (let f = 0; f < nf; f++) if (!dead[f]) { plane(F[f * 3], F[f * 3 + 1], F[f * 3 + 2]); FN.set(n, f * 4); }
  for (let f = 0; f < nf; f++) {
    if (dead[f] || !keep[part[F[f * 3]]]) continue;
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k];
      let x = 0, y = 0, z = 0;
      if (!sharp[v]) {
        let i = made.get(v);
        if (i === undefined) {
          for (const g of around[v]) { x += FN[g * 4] * FN[g * 4 + 3]; y += FN[g * 4 + 1] * FN[g * 4 + 3]; z += FN[g * 4 + 2] * FN[g * 4 + 3]; }
          const a = Math.sqrt(x * x + y * y + z * z) || 1, b = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1;
          made.set(v, i = put(v, x / a * 0.6 + N[v * 3] / b, y / a * 0.6 + N[v * 3 + 1] / b, z / a * 0.6 + N[v * 3 + 2] / b));
        }
        out.idx.push(i);
        continue;
      }
      for (const g of around[v]) if (FN[g * 4] * FN[f * 4] + FN[g * 4 + 1] * FN[f * 4 + 1] + FN[g * 4 + 2] * FN[f * 4 + 2] > 0.6) { x += FN[g * 4] * FN[g * 4 + 3]; y += FN[g * 4 + 1] * FN[g * 4 + 3]; z += FN[g * 4 + 2] * FN[g * 4 + 3]; }
      out.idx.push(put(v, x, y, z));
    }
  }
  return out;
}
