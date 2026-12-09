// The relief of what models are made of, worked out pixel by pixel; see surface.ts. Nothing from three.js, so that it can run in a
// worker.

export type Surface = "skin" | "fur" | "hair" | "scale" | "chitin" | "cloth" | "leather" | "metal" | "mail" | "wood" | "bone" | "stone" | "slime" | "paper" | "glass" | "leaf";

/** Pixels along each side. */
export const GRAIN = 256;
const N = GRAIN;
const hash = (x: number, y: number, s: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise that repeats after `n` cells. */
function noise(u: number, v: number, n: number, s: number, m = n): number {
  const x = u * n, y = v * m, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
  const h = (i: number, j: number) => hash((((x0 + i) % n) + n) % n, (((y0 + j) % m) + m) % m, s);
  return (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b;
}
const cloudy = (u: number, v: number, n: number, s: number, oct = 4): number => {
  let sum = 0, amp = 0.5, all = 0;
  for (let i = 0; i < oct; i++, n *= 2, amp *= 0.5) { sum += noise(u, v, n, s + i) * amp; all += amp; }
  return sum / all;
};
/** Distances to the nearest two of scattered points. */
function cells(u: number, v: number, n: number, s: number): [number, number] {
  const x = u * n, y = v * n, cx = Math.floor(x), cy = Math.floor(y);
  let a = 9, b = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const ix = (((cx + i) % n) + n) % n, iy = (((cy + j) % n) + n) % n;
    const d = Math.hypot(cx + i + 0.15 + 0.7 * hash(ix, iy, s) - x, cy + j + 0.15 + 0.7 * hash(ix, iy, s + 9) - y);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return [a, b];
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Many fine strokes side by side, as hair lies. */
function strokes(count: number, len: number, jitter: number, width: number): Float32Array {
  const h = new Float32Array(N * N).fill(0.15);
  for (let i = 0; i < count; i++) {
    let x = hash(i, 1, 3) * N, y = hash(i, 2, 3) * N, a = (hash(i, 4, 3) - 0.5) * jitter;
    const top = 0.35 + 0.65 * hash(i, 3, 3), bend = (hash(i, 5, 3) - 0.5) * 0.04, n = Math.round(len * (0.6 + 0.8 * hash(i, 6, 3)));
    for (let t = 0; t < n; t++, a += bend) {
      const v = top * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, (t / n) * 1.1 + 0.08))));
      for (let d = -width; d <= width; d++) {
        const px = ((Math.round(x + d) % N) + N) % N, py = ((Math.round(y) % N) + N) % N, q = v * (1 - Math.abs(d) / (width + 1));
        if (q > h[py * N + px]) h[py * N + px] = q;
      }
      x += Math.sin(a);
      y -= Math.cos(a);
    }
  }
  return h;
}

/** Bent grooves, thick in the middle: wrinkles and folds. */
function folds(count: number, len: number, width: number, steep: number, base: (u: number, v: number) => number): Float32Array {
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = base(x / N, y / N);
  for (let i = 0; i < count; i++) {
    let x = hash(i, 1, 3) * N, y = hash(i, 2, 3) * N, a = (hash(i, 4, 3) - 0.5) * steep;
    const n = Math.round(len * (0.5 + hash(i, 6, 3))), bend = (hash(i, 5, 3) - 0.5) * 0.05;
    for (let t = 0; t < n; t++, a += bend) {
      const w = width * Math.sin((Math.PI * (t + 0.5)) / n), r = Math.ceil(w * 2.4);
      for (let d = -r; d <= r; d++) {
        const px = ((Math.round(x + Math.cos(a) * d) % N) + N) % N, py = ((Math.round(y - Math.sin(a) * d) % N) + N) % N, k = d / (w + 0.4);
        h[py * N + px] -= 0.16 * Math.exp(-k * k) * (w / width);
      }
      x += Math.sin(a);
      y += Math.cos(a);
    }
  }
  return h;
}

// Large, plain forms, so that they are still seen from across a room.
const RELIEF: Record<Surface, () => Float32Array | ((u: number, v: number) => number)> = {
  skin: () => folds(30, 42, 3.4, 6, (u, v) => 0.5 + 1.1 * (cloudy(u, v, 5, 2, 3) - 0.5)),
  fur: () => strokes(900, 44, 0.8, 4),
  hair: () => strokes(700, 120, 0.25, 4),
  scale: () => (u, v) => {
    // Rows that overlap like tiles.
    const n = 8;
    let top = 0;
    for (let r = -1; r <= 1; r++) {
      const row = Math.floor(v * n) + r, x = u * n + (((row % 2) + 2) % 2) * 0.5, dx = x - Math.floor(x) - 0.5, dy = v * n - row - 0.35, d = Math.hypot(dx * 1.05, dy * (dy > 0 ? 0.85 : 1.15));
      if (d < 0.62) top = Math.max(top, (0.35 + 0.65 * Math.sqrt(1 - (d / 0.62) ** 2)) * (0.85 + 0.2 * dy));
    }
    return top * 0.8 + 0.3 * cloudy(u, v, 8, 5, 2);
  },
  chitin: () => (u, v) => { const [a, b] = cells(u, v, 6, 4); return 0.35 * smooth(0, 0.3, b - a) + 0.25 * (1 - smooth(0, 0.3, a)) + 0.7 * cloudy(u, v, 4, 8, 3); },
  cloth: () => folds(26, 130, 9, 0.35, (u, v) => 0.5 + 0.35 * (noise(u, v, 14, 3, 2) - 0.5) + 0.5 * (cloudy(u, v, 4, 3, 3) - 0.5)),
  leather: () => folds(90, 40, 2, 6, (u, v) => { const [a, b] = cells(u, v, 9, 6); return 0.25 * smooth(0.02, 0.3, b - a) + 0.8 * cloudy(u, v, 5, 7, 3); }),
  metal: () => {
    const h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N, [a] = cells(u, v, 6, 3); h[y * N + x] = 0.4 * smooth(0, 0.6, a) + 0.9 * cloudy(u, v, 3, 5, 3) + 0.12 * noise(u, v, 4, 4, 40); }
    // Scratches.
    for (let i = 0; i < 34; i++) {
      const a = hash(i, 1, 8) * 6.28, n = 14 + hash(i, 2, 8) * 50;
      for (let t = 0, x = hash(i, 3, 8) * N, y = hash(i, 4, 8) * N; t < n; t++, x += Math.cos(a), y += Math.sin(a)) for (const [p, q] of [[0, 0], [1, 0], [0, 1]]) h[((Math.floor(y) + q + N * 4) % N) * N + ((Math.floor(x) + p + N * 4) % N)] -= 0.12;
    }
    return h;
  },
  mail: () => (u, v) => {
    // Rings, each row hanging in the one above.
    const n = 12;
    let top = 0.1;
    for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) {
      const row = Math.floor(v * n) + r, col = Math.floor(u * n - (((row % 2) + 2) % 2) * 0.5) + c, d = Math.abs(Math.hypot(u * n - col - 0.5 - (((row % 2) + 2) % 2) * 0.5, v * n - row - 0.5) - 0.48);
      if (d < 0.24) top = Math.max(top, Math.sqrt(1 - (d / 0.24) ** 2));
    }
    return top;
  },
  wood: () => (u, v) => 0.6 * Math.abs(Math.sin((u * 5 + noise(u, v, 4, 1, 2) * 1.8) * Math.PI)) + 0.4 * noise(u, v, 24, 2, 3) + 0.2 * noise(u, v, 8, 3, 2),
  bone: () => folds(40, 60, 2.2, 1.2, (u, v) => { const [c, d] = cells(u, v, 3, 5); return 0.5 - 0.35 * (1 - smooth(0, 0.07, d - c)) + 0.8 * (cloudy(u, v, 5, 4, 3) - 0.5); }),
  stone: () => (u, v) => { const [a, b] = cells(u + 0.05 * noise(u, v, 6, 9), v + 0.05 * noise(u, v, 6, 8), 5, 1); return 0.6 * cloudy(u, v, 4, 2, 4) + 0.45 * smooth(0, 0.18, b - a) - 0.15 * a; },
  slime: () => (u, v) => { const [a] = cells(u, v, 6, 2); return 0.5 * (1 - smooth(0.1, 0.55, a)) + 0.5 * cloudy(u, v, 3, 4, 2); },
  paper: () => (u, v) => 0.3 * noise(u, v, 40, 1, 10) + 0.7 * cloudy(u, v, 4, 3, 4),
  // Leaves lie every which way.
  leaf: () => strokes(420, 30, 6.283, 6),
  glass: () => (u, v) => cloudy(u, v, 3, 1, 2),
};

/** Where a painter would leave one stroke: the calmest of the four corners around each point. */
function brush(v: Float32Array, r: number): Float32Array {
  const out = new Float32Array(N * N), n = (r + 1) ** 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let calm = 1e9, val = 0;
    for (let c = 0; c < 4; c++) {
      const sx = c & 1 ? 0 : -r, sy = c & 2 ? 0 : -r;
      let s = 0, q = 0;
      for (let j = 0; j <= r; j++) for (let i = 0; i <= r; i++) { const a = v[((y + sy + j) & 255) * N + ((x + sx + i) & 255)]; s += a; q += a * a; }
      const w = q / n - (s / n) ** 2;
      if (w < calm) { calm = w; val = s / n; }
    }
    out[y * N + x] = val;
  }
  return out;
}

/** Painted light and shade in red, the same in finer strokes in green, height in blue, large stains in alpha. */
export function grainOf(s: Surface): Uint8Array {
  const f = RELIEF[s](), h = f instanceof Float32Array ? f : new Float32Array(N * N), px = new Uint8Array(N * N * 4);
  if (!(f instanceof Float32Array)) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = f(x / N, y / N);
  let lo = 9, hi = -9;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const at = (x: number, y: number) => (h[(y & 255) * N + (x & 255)] - lo) / (hi - lo), b = (v: number) => Math.max(0, Math.min(255, v));
  // The light comes from above and a little from one side; hollows are dark, crests catch it.
  const light = new Float32Array(N * N);
  let sum = 0, sq = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const round = (at(x - 5, y) + at(x + 5, y) + at(x, y - 5) + at(x, y + 5)) / 4, c = at(x, y);
    const v = 1.3 * (at(x - 1, y - 2) - at(x + 1, y + 2)) + 1.1 * (c - round) + 0.55 * c + 0.25 * (cloudy(x / N, y / N, 8, 31, 2) - 0.5);
    light[y * N + x] = v;
    sum += v;
    sq += v * v;
  }
  const mean = sum / N / N, dev = Math.sqrt(sq / N / N - mean * mean) || 1, rough = brush(light, 6);
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i += 4) {
    px[i] = b(128 + ((rough[y * N + x] - mean) / dev) * 46);
    px[i + 1] = b(128 + ((light[y * N + x] - mean) / dev) * 46);
    px[i + 2] = at(x, y) * 255;
    px[i + 3] = cloudy(x / N, y / N, 5, 77, 4) * 255;
  }
  return px;
}
