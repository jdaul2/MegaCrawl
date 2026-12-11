// The loops that places sound like, made from noise and sines: fire, water, lava, wind and so on. Plain arrays, no Web Audio.

export type LoopKind = "fire" | "candle" | "water" | "fountain" | "lava" | "wind" | "leaves" | "altar" | "crystal" | "portal" | "rain";
/** Stereo loops that surround you: a big room, a narrow passage, the open air, and rain all around. */
export type BedKind = "hall" | "narrow" | "gale" | "downpour";

const SECONDS: Record<LoopKind | BedKind, number> = {
  fire: 7, candle: 5, water: 9, fountain: 5, lava: 9, wind: 11, leaves: 8, altar: 8, crystal: 8, portal: 8, hall: 10, narrow: 10, gale: 13, rain: 9, downpour: 11,
};
const TAU = Math.PI * 2;

type Rnd = () => number;
function rng(seed: number): Rnd {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** State variable filter over white noise; `f` is the cutoff at each moment. */
function noise(out: Float32Array, rate: number, r: Rnd, kind: "low" | "band" | "high", f: (t: number) => number, q: number, amp: (t: number) => number): void {
  // The trapezoidal form, which stays stable at any cutoff and q (the older one blew up on high, broad bands: rain, and
  // a loop of NaN silences every sound there is until the page is loaded again).
  const damp = 1 / q;
  let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0, a = 0;
  for (let i = 0; i < out.length; i++) {
    if (i % 32 === 0) {
      const t = i / rate, g = Math.tan(Math.PI * Math.min(0.45, Math.max(1, f(t)) / rate));
      a1 = 1 / (1 + g * (g + damp)); a2 = g * a1; a3 = g * a2; a = amp(t);
    }
    const x = r() * 2 - 1, v3 = x - s2, band = a1 * s1 + a2 * v3, lo = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * band - s1; s2 = 2 * lo - s2;
    out[i] += a * (kind === "low" ? lo : kind === "band" ? band : x - damp * band - lo);
  }
}

/** A decaying sine that slides from f0 to f1: a bubble, a crackle, a pop. */
function blip(out: Float32Array, rate: number, at: number, f0: number, f1: number, dur: number, amp: number): void {
  const i0 = Math.floor(at * rate), n = Math.floor(dur * rate);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    ph += (TAU * (f0 + (f1 - f0) * k)) / rate;
    out[(i0 + i) % out.length] += amp * Math.sin(ph) * Math.min(1, k * 25) * Math.exp(-5 * k) * (1 - k);
  }
}

/** A click of noise, as burning wood gives. */
function snap(out: Float32Array, rate: number, r: Rnd, at: number, dur: number, amp: number): void {
  const i0 = Math.floor(at * rate), n = Math.max(8, Math.floor(dur * rate));
  let last = 0;
  for (let i = 0; i < n; i++) { const w = r() * 2 - 1; out[(i0 + i) % out.length] += amp * (w - last * 0.6) * Math.exp((-6 * i) / n); last = w; }
}

/** Slow swells that fit the loop a whole number of times, 0 to 1. */
function swell(len: number, r: Rnd, parts: [number, number][]): (t: number) => number {
  const ps = parts.map(([n, a]) => [(TAU * n) / len, a, r() * TAU] as const), sum = parts.reduce((s, p) => s + p[1], 0);
  return (t) => 0.5 + (0.5 * ps.reduce((s, [w, a, p]) => s + a * Math.sin(w * t + p), 0)) / sum;
}

/** Steady tones, tuned so that the loop has no seam. */
function drone(out: Float32Array, rate: number, len: number, tones: [number, number, number][]): void {
  for (const [f, amp, beats] of tones) {
    const w = (TAU * Math.round(f * len)) / len, b = (TAU * beats) / len, p = f;
    for (let i = 0; i < out.length; i++) { const t = i / rate; out[i] += amp * Math.sin(w * t + p) * (0.6 + 0.4 * Math.sin(b * t + p * 1.7)); }
  }
}

function fill(kind: LoopKind | BedKind, out: Float32Array, rate: number, len: number, r: Rnd): void {
  const n = (f: "low" | "band" | "high", cut: number | ((t: number) => number), q: number, amp: number | ((t: number) => number)) =>
    noise(out, rate, r, f, typeof cut === "number" ? () => cut : cut, q, typeof amp === "number" ? () => amp : amp);
  const often = (perSecond: number, f: (t: number) => void) => { for (let i = Math.round(perSecond * len); i > 0; i--) f(r() * len); };
  switch (kind) {
    case "fire": {
      const s = swell(len, r, [[5, 1], [13, 0.8], [31, 0.5]]);
      n("low", (t) => 170 + 160 * s(t), 0.8, (t) => 1.6 + 1.6 * s(t));
      n("band", 900, 0.7, (t) => 0.16 + 0.2 * s(t));
      often(13, (t) => snap(out, rate, r, t, 0.002 + r() * 0.006, 0.15 + 0.5 * r() ** 3));
      often(1.6, (t) => { for (let i = 0; i < 4; i++) snap(out, rate, r, t + i * 0.02 * r(), 0.01 + r() * 0.012, 0.5 + 0.4 * r()); blip(out, rate, t, 320, 120, 0.05, 0.4); });
      break;
    }
    case "candle":
      n("low", 260, 0.7, swell(len, r, [[7, 1], [19, 1]]));
      often(1.5, (t) => snap(out, rate, r, t, 0.003, 0.25 * r()));
      break;
    case "water": {
      // Waves that come and go against the edge, and gurgles under them.
      const s = swell(len, r, [[3, 1], [4, 0.7], [7, 0.5]]);
      n("band", (t) => 340 + 420 * s(t), 0.9, (t) => 0.16 + 0.65 * s(t) ** 2);
      n("low", 170, 0.7, 0.3);
      often(7, (t) => { const f = 260 + r() * 620; blip(out, rate, t, f, f * (1.2 + r() * 0.5), 0.05 + r() * 0.09, (0.05 + 0.2 * r()) * (0.4 + s(t))); });
      break;
    }
    case "fountain":
      n("band", 1500, 0.6, 0.3);
      n("high", 4200, 0.7, 0.05);
      often(65, (t) => { const f = 480 + r() ** 2 * 1900; blip(out, rate, t, f, f * 1.45, 0.02 + r() * 0.05, 0.1 + 0.25 * r()); });
      break;
    case "lava": {
      const s = swell(len, r, [[2, 1], [5, 0.7]]);
      n("low", (t) => 65 + 50 * s(t), 1.1, 1.3);
      n("band", 2600, 0.7, (t) => 0.02 + 0.035 * s(t));
      often(2.4, (t) => { const f = 55 + r() * 80; blip(out, rate, t, f, f * (2 + r()), 0.16 + r() * 0.22, 0.5 + 0.5 * r()); snap(out, rate, r, t + 0.17, 0.03, 0.12); });
      break;
    }
    case "wind": {
      const s = swell(len, r, [[2, 1], [3, 0.8], [7, 0.4]]);
      // A soft draught. Wide sweeps and strong gusts soon get on your nerves.
      n("band", (t) => 300 + 90 * s(t), 0.9, (t) => 0.6 + 0.4 * s(t));
      n("low", 150, 0.7, 0.4);
      break;
    }
    // A hiss of countless drops, with nearer ones pattering on stone, and a low wash under it.
    case "rain": case "downpour": {
      const s = swell(len, r, [[2, 1], [5, 0.6]]);
      n("band", 5200, 0.5, (t) => 0.22 + 0.06 * s(t));
      n("band", 1400, 0.6, 0.1);
      n("low", 220, 0.7, 0.12);
      often(kind === "rain" ? 70 : 110, (t) => snap(out, rate, r, t, 0.004 + r() * 0.008, (0.05 + 0.12 * r()) * (0.7 + 0.3 * s(t))));
      break;
    }
    case "leaves": {
      const s = swell(len, r, [[2, 1], [5, 0.8], [11, 0.6]]);
      n("band", 3200, 0.6, (t) => 0.3 + 0.2 * s(t));
      often(11, (t) => snap(out, rate, r, t, 0.008 + r() * 0.02, 0.12 * r() * s(t)));
      break;
    }
    case "altar": drone(out, rate, len, [[110, 0.15, 1], [165, 0.25, 2], [220.4, 0.25, 3], [329, 0.14, 2], [441, 0.08, 5]]); n("band", 1800, 2, 0.02); break;
    case "crystal": drone(out, rate, len, [[523, 0.3, 2], [787, 0.24, 3], [1181, 0.14, 5], [1570, 0.09, 4], [2361, 0.05, 7]]); break;
    case "portal": {
      const s = swell(len, r, [[3, 1], [4, 1]]);
      drone(out, rate, len, [[111, 0.12, 3], [165, 0.15, 5], [222, 0.12, 4]]);
      n("band", (t) => 300 + 700 * s(t), 6, 0.35);
      break;
    }
    // Moving air rather than a hum.
    case "hall": case "narrow": {
      const s = swell(len, r, [[2, 1], [3, 0.8], [5, 0.5]]), f = kind === "hall" ? 300 : 240;
      n("band", (t) => f + 120 * s(t), 0.7, (t) => 0.35 + 0.65 * s(t));
      break;
    }
    case "gale": {
      const s = swell(len, r, [[2, 1], [3, 0.9], [5, 0.6], [11, 0.3]]);
      n("band", (t) => 260 + 90 * s(t), 0.8, (t) => 0.6 + 0.4 * s(t));
      n("low", 110, 0.7, 0.6);
      break;
    }
  }
}

/** One channel of a seamless loop at an even loudness. */
export function makeLoop(kind: LoopKind | BedKind, rate: number, seed = 1): Float32Array<ArrayBuffer> {
  const len = SECONDS[kind], n = Math.floor(len * rate), fade = Math.floor(rate * 0.5), r = rng(seed * 97 + kind.length * 13 + kind.charCodeAt(0));
  const tonal = kind === "altar" || kind === "crystal";
  const raw = new Float32Array(tonal ? n : n + fade);
  fill(kind, raw, rate, len, r);
  const out = new Float32Array(n);
  out.set(raw.subarray(0, n));
  // What runs on past the end is blended into the beginning.
  if (!tonal) for (let i = 0; i < fade; i++) { const k = i / fade; out[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
  let sum = 0;
  for (let i = 0; i < n; i++) { if (!Number.isFinite(out[i])) out[i] = 0; sum += out[i] * out[i]; }
  // Peaks are rounded off rather than making everything else quieter.
  const g = sum > 0 ? 0.14 / Math.sqrt(sum / n) : 0;
  for (let i = 0; i < n; i++) out[i] = 0.9 * Math.tanh((out[i] * g) / 0.9);
  return out;
}
