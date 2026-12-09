// Works out the light in a level, once: how much arrives at each point of a coarse grid from everything that shines, what
// walls, doors, trees and statues keep from it, and how dark it is in corners. Nothing from three.js, so that it can run in a
// worker; lightmap.ts puts the result on the screen.

/** Points along the side of a cell, and how far their layers are apart. */
export const FINE = 4, LAYER = 0.75;
/** The most light that can be kept. */
export const BRIGHTEST = 24;
const REACH = 12;

export interface Bake {
  /** Cells, and how long their sides are. */
  w: number; h: number; tile: number;
  /** For each cell the height of its ground (or of the rock in it) and of its ceiling. */
  lo: Float32Array; hi: Float32Array;
  /** x, y, z, r, g, b of each light. */
  lights: Float32Array;
  /** x, z, radius, foot and top of everything round that stands in the way. */
  posts: Float32Array;
  /** Towards the sun, if there is one. */
  sun?: [number, number, number];
}
export interface Baked {
  nx: number; ny: number; nz: number;
  /** Height of the lowest layer's underside. */
  base: number;
  /** Light (as square roots) and how much of the sun is seen; where the light comes from and how open it is. */
  light: Uint8Array; from: Uint8Array;
}

export function bake(b: Bake): Baked {
  const { w, h, tile, lo, hi, lights, posts } = b, step = tile / FINE, nx = w * FINE, nz = h * FINE;
  let low = 1e9, high = -1e9;
  for (let i = 0; i < w * h; i++) if (lo[i] < 90) { low = Math.min(low, lo[i]); high = Math.max(high, hi[i] < 90 ? hi[i] : lo[i] + 3.5); }
  if (low > high) { low = 0; high = 3; }
  const base = low - LAYER * 0.5, ny = Math.max(2, Math.min(16, Math.ceil((high - base) / LAYER))), n = nx * ny * nz;
  const at = (i: number, k: number, j: number) => (j * ny + k) * nx + i;

  // What stands in each cell: the first post, and from there the next. They come in order.
  const first = new Int32Array(w * h).fill(-1), next = new Int32Array(posts.length / 5);
  for (let p = posts.length - 5; p >= 0; p -= 5) {
    const c = Math.floor(posts[p + 1] / tile) * w + Math.floor(posts[p] / tile);
    next[p / 5] = first[c];
    first[c] = p;
  }
  // Cells with nothing in or around them.
  const bare = new Uint8Array(w * h);
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) {
    const c = z * w + x;
    bare[c] = 1;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = c + j * w + i; if (first[o] >= 0 || lo[o] > lo[c] + 1 || hi[o] < hi[c] - 0.5) bare[c] = 0; }
  }
  // Under an open sky: from where on there is only air, over each cell and those around it.
  const air = new Float32Array(w * h).fill(99);
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    let top = -1e9;
    for (let j = Math.max(0, z - 1); j <= Math.min(h - 1, z + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) top = Math.max(top, lo[j * w + i]);
    air[z * w + x] = top + 4.5;
  }
  const full = (x: number, y: number, z: number): boolean => {
    const cx = Math.floor(x / tile), cz = Math.floor(z / tile);
    if (cx < 0 || cz < 0 || cx >= w || cz >= h) return false;
    const c = cz * w + cx;
    return y < lo[c] || y > hi[c];
  };
  const hidden = (x: number, y: number, z: number): boolean => {
    if (x < 0 || z < 0) return false;
    const cx = (x / tile) | 0, cz = (z / tile) | 0;
    if (cx >= w || cz >= h) return false;
    const c = cz * w + cx;
    if (y < lo[c] - 0.05 || y > hi[c] + 0.05) return true;
    for (let p = first[c]; p >= 0; p = next[p / 5]) if (y > posts[p + 3] && y < posts[p + 4] && (x - posts[p]) ** 2 + (z - posts[p + 1]) ** 2 < posts[p + 2] ** 2) return true;
    return false;
  };

  const open = new Uint8Array(n), sum = new Float32Array(n * 3), dir = new Float32Array(n * 3), px = (i: number) => (i + 0.5) * step, py = (k: number) => base + (k + 0.5) * LAYER;
  for (let j = 0; j < nz; j++) for (let k = 0; k < ny; k++) for (let i = 0; i < nx; i++) if (!full(px(i), py(k), px(j))) open[at(i, k, j)] = 1;

  // Straight from each light.
  for (let q = 0; q < lights.length; q += 6) {
    const [lx, ly, lz, r, g, bl] = lights.subarray(q, q + 6);
    for (let j = Math.max(0, Math.floor((lz - REACH) / step)); j < Math.min(nz, (lz + REACH) / step); j++) for (let i = Math.max(0, Math.floor((lx - REACH) / step)); i < Math.min(nx, (lx + REACH) / step); i++) {
      const dx = lx - px(i), dz = lz - px(j), flat = dx * dx + dz * dz;
      if (flat > REACH * REACH) continue;
      const above = air[Math.floor(j / FINE) * w + Math.floor(i / FINE)];
      for (let k = 0; k < ny; k++) {
        const o = at(i, k, j);
        if (!open[o] || py(k) > above) continue;
        const dy = ly - py(k), d = Math.sqrt(flat + dy * dy);
        if (d >= REACH) continue;
        // The same falling off as three.js gives its lamps.
        const power = Math.min(2.5, Math.max(d, 0.2) ** -1.5) * (1 - (d / REACH) ** 4) ** 2;
        if (power * Math.max(r, g, bl) < 0.01) continue;
        const m = Math.ceil(d / 0.4);
        let seen = true;
        // The lamp itself may hang on a wall or stand on something.
        for (let t = 1; t < m && seen; t++) { const f = t / m; if (d * (1 - f) > 0.45 && hidden(px(i) + dx * f, py(k) + dy * f, px(j) + dz * f)) seen = false; }
        if (!seen) continue;
        const s = o * 3, lum = power * (r * 0.3 + g * 0.6 + bl * 0.1) / Math.max(d, 0.1);
        sum[s] += r * power; sum[s + 1] += g * power; sum[s + 2] += bl * power;
        dir[s] += dx * lum; dir[s + 1] += dy * lum; dir[s + 2] += dz * lum;
      }
    }
  }

  // What the ground and the walls throw back spreads around corners: it wanders through the open part of the level.
  const free = new Uint8Array(nx * nz);
  let now = new Float32Array(nx * nz * 3), then = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i;
    let seen = 0;
    for (let k = 0; k < ny; k++) { const o = at(i, k, j); if (open[o]) { seen++; for (let a = 0; a < 3; a++) now[c * 3 + a] += sum[o * 3 + a]; } }
    if (seen) { free[c] = 1; for (let a = 0; a < 3; a++) now[c * 3 + a] /= seen; }
  }
  for (let round = 0; round < 22; round++) {
    const far = round < 14 ? 2 : 1;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (!free[c]) continue;
      for (let a = 0; a < 3; a++) {
        const own = now[c * 3 + a];
        let v = own * 2;
        v += i >= far && free[c - far] ? now[(c - far) * 3 + a] : own;
        v += i < nx - far && free[c + far] ? now[(c + far) * 3 + a] : own;
        v += j >= far && free[c - far * nx] ? now[(c - far * nx) * 3 + a] : own;
        v += j < nz - far && free[c + far * nx] ? now[(c + far * nx) * 3 + a] : own;
        then[c * 3 + a] = v / 6;
      }
    }
    [now, then] = [then, now];
  }

  // How open it is around each point: corners are dark.
  const ao = new Float32Array(n), sky = new Float32Array(n).fill(1), WIDE = 2.2, ways: [number, number, number][] = [];
  for (let a = 0; a < 8; a++) for (const e of [0.1, 0.75]) ways.push([Math.cos(a * 0.7854 + e) * Math.cos(e), Math.sin(e), Math.sin(a * 0.7854 + e) * Math.cos(e)]);
  for (let j = 0; j < nz; j++) for (let k = 0; k < ny; k++) for (let i = 0; i < nx; i++) {
    const o = at(i, k, j);
    if (!open[o]) continue;
    const x = px(i), y = py(k), z = px(j);
    const cell = Math.floor(z / tile) * w + Math.floor(x / tile);
    if (y > air[cell]) { ao[o] = 1; continue; }
    if (bare[cell] && hi[cell] - y > 1.6) ao[o] = 1;
    else {
      let room = 0;
      for (let q = 0; q < ways.length; q++) {
        const [dx, dy, dz] = ways[q];
        let d = 0.35;
        while (d < WIDE && !hidden(x + dx * d, y + dy * d, z + dz * d)) d += 0.45;
        room += Math.min(1, d / WIDE);
      }
      ao[o] = room / ways.length;
    }
    if (b.sun) {
      const [sx, sy, sz] = b.sun;
      for (let d = 0.4; d < 14 && y + sy * d < high; d += 0.4) if (hidden(x + sx * d, y + sy * d, z + sz * d)) { sky[o] = 0; break; }
    }
  }
  for (let j = 0; j < nz; j++) for (let k = 0; k < ny; k++) for (let i = 0; i < nx; i++) {
    const o = at(i, k, j), c = j * nx + i;
    if (open[o]) for (let a = 0; a < 3; a++) sum[o * 3 + a] += now[c * 3 + a] * 0.4;
  }

  // Walls and floors are seen from just outside them: what is inside takes on what is next to it, so that no darkness seeps out.
  const known = open.slice(), near = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
  for (let round = 0; round < 2; round++) {
    const fresh: number[] = [];
    for (let j = 0; j < nz; j++) for (let k = 0; k < ny; k++) for (let i = 0; i < nx; i++) {
      const o = at(i, k, j);
      if (known[o]) continue;
      let m = 0;
      for (const [di, dk, dj] of near) {
        const a = i + di, c = k + dk, e = j + dj;
        if (a < 0 || c < 0 || e < 0 || a >= nx || c >= ny || e >= nz) continue;
        const f = at(a, c, e);
        if (!known[f]) continue;
        m++;
        for (let t = 0; t < 3; t++) { sum[o * 3 + t] += sum[f * 3 + t]; dir[o * 3 + t] += dir[f * 3 + t]; }
        ao[o] += ao[f];
        sky[o] = m === 1 ? sky[f] : sky[o] + sky[f];
      }
      if (!m) continue;
      for (let t = 0; t < 3; t++) { sum[o * 3 + t] /= m; dir[o * 3 + t] /= m; }
      ao[o] /= m;
      sky[o] /= m;
      fresh.push(o);
    }
    for (const o of fresh) known[o] = 1;
  }

  const light = new Uint8Array(n * 4), from = new Uint8Array(n * 4);
  for (let o = 0; o < n; o++) {
    const s = o * 3, lum = sum[s] * 0.3 + sum[s + 1] * 0.6 + sum[s + 2] * 0.1 + 1e-4;
    for (let a = 0; a < 3; a++) {
      light[o * 4 + a] = Math.min(255, Math.sqrt(sum[s + a] / BRIGHTEST) * 255);
      from[o * 4 + a] = Math.max(0, Math.min(255, 127.5 + (dir[s + a] / lum) * 127.5));
    }
    light[o * 4 + 3] = sky[o] * 255;
    from[o * 4 + 3] = (known[o] ? ao[o] : 1) * 255;
  }
  return { nx, ny, nz, base, light, from };
}
