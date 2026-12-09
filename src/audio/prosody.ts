// The feeling in a voice, whatever the words: higher or deeper, louder or softer, livelier or flatter than this person usually
// speaks. It is a guess, and the words overrule it where they are known.
import { CALM, type Feeling, type Mood } from "../net/mood";

interface Moment { db: number; /** Semitones, or NaN. */ pitch: number; bright: number }
const RATE = 8000, STEP = 6, WINDOW = 320;
/** Pieces of 20 ms looked at together. */
const SPAN = 80;
const QUIET = -50;

const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export class Prosody {
  feeling: Feeling = CALM;
  private low = new Float32Array(WINDOW);
  private moments: Moment[] = [];
  /** How they usually speak. */
  private usual?: { pitch: number; db: number; bright: number; n: number };
  private since = 0;

  /** The next 20 ms, at 48 kHz. */
  feed(x: Float32Array): void {
    const n = x.length / STEP, low = this.low;
    low.copyWithin(0, n);
    let sum = 0, rough = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < STEP; j++) s += x[i * STEP + j]; low[WINDOW - n + i] = s / STEP; }
    for (let i = 0; i < x.length; i++) { sum += x[i] * x[i]; if (i) rough += (x[i] - x[i - 1]) ** 2; }
    const db = 10 * Math.log10(sum / x.length + 1e-10), loud = db > QUIET;
    const m: Moment = { db, pitch: loud ? this.pitch() : NaN, bright: loud ? Math.log2(1 + (Math.sqrt(rough / (sum + 1e-10)) * 48000) / (2 * Math.PI) / 300) : 0 };
    this.moments.push(m);
    if (this.moments.length > SPAN) this.moments.shift();
    if (loud && !Number.isNaN(m.pitch)) {
      // Slowly, or a long shout would become the usual.
      const u = (this.usual ??= { pitch: m.pitch, db, bright: m.bright, n: 0 }), k = Math.max(1 / 1200, 1 / ++u.n);
      u.pitch += (m.pitch - u.pitch) * k;
      u.db += (db - u.db) * k;
      u.bright += (m.bright - u.bright) * k;
    }
    if (++this.since >= 8) { this.since = 0; this.feeling = this.judge(); }
  }

  /** They have stopped: what comes next is something else. */
  rest(): void { this.moments = []; this.feeling = CALM; }

  private pitch(): number {
    const x = this.low, least = Math.floor(RATE / 480), most = Math.ceil(RATE / 70);
    let e = 0;
    for (const v of x) e += v * v;
    if (e < 1e-6) return NaN;
    const r: number[] = [];
    let top = 0;
    for (let lag = least; lag <= most; lag++) {
      let ab = 0, aa = 0, bb = 0;
      for (let i = lag; i < WINDOW; i++) { ab += x[i] * x[i - lag]; aa += x[i] * x[i]; bb += x[i - lag] * x[i - lag]; }
      const c = ab / Math.sqrt(aa * bb + 1e-12);
      r.push(c);
      top = Math.max(top, c);
    }
    if (top < 0.55) return NaN;
    // The first good peak: later ones are the same beat twice.
    for (let i = 1; i < r.length - 1; i++) if (r[i] > top * 0.9 && r[i] >= r[i - 1] && r[i] >= r[i + 1]) return 12 * Math.log2(RATE / (i + least));
    return NaN;
  }

  private judge(): Feeling {
    const l = this.moments, u = this.usual, voiced = l.filter((m) => !Number.isNaN(m.pitch)), heard = l.filter((m) => m.db > QUIET);
    // It takes a while to know somebody.
    if (!u || u.n < 60 || voiced.length < 10) return CALM;
    const pitches = voiced.map((m) => m.pitch).sort((a, b) => a - b), mid = pitches[pitches.length >> 1];
    const up = mid - u.pitch, loud = mean(voiced.map((m) => m.db)) - u.db, sharp = mean(heard.map((m) => m.bright)) - u.bright;
    const avg = mean(pitches), lively = Math.sqrt(mean(pitches.map((p) => (p - avg) ** 2)));
    const s: Partial<Record<Mood, number>> = {
      laugh: this.laughs() * clamp((up + 2.5) / 4),
      angry: clamp((loud - 3) / 7) * (0.6 + 0.4 * clamp(sharp * 2 + 0.3)) * clamp((8 - up) / 4),
      shocked: clamp((up - 4) / 5) * clamp((loud - 1) / 6) * (voiced.length < 40 ? 1 : 0.6),
      scared: clamp((up - 3) / 5) * clamp((3 - loud) / 5) * (0.6 + 0.4 * clamp((2.5 - lively) / 2)),
      happy: clamp((up - 0.8) / 3) * clamp((lively - 1.4) / 2) * clamp((loud + 4) / 4) * 0.85,
      sad: clamp((-up - 0.6) / 3) * clamp((-loud - 1.5) / 5) * clamp((3 - lively) / 2),
    };
    let mood: Mood = "neutral", top = 0.22;
    for (const [m, v] of Object.entries(s) as [Mood, number][]) if (v > top) { mood = m; top = v; }
    return mood === "neutral" ? CALM : { mood, k: Math.min(1, 0.3 + top * 0.8) };
  }

  /** Short bursts with gaps between, evenly, three to seven in a second. */
  private laughs(): number {
    const db = this.moments.slice(-70).map((m) => m.db), starts: number[] = [];
    let floor = Infinity, peak = -Infinity, on = false;
    db.forEach((v, i) => {
      if (on) { peak = Math.max(peak, v); if (v < peak - 10) { on = false; floor = v; } }
      else { floor = Math.min(floor, v); if (v > floor + 10 && v > QUIET + 8) { on = true; peak = v; starts.push(i); } }
    });
    if (starts.length < 4) return 0;
    const gaps = starts.slice(1).map((s, i) => s - starts[i]), g = mean(gaps), odd = Math.sqrt(mean(gaps.map((x) => (x - g) ** 2))) / g;
    return g >= 6 && g <= 17 ? clamp((0.45 - odd) / 0.25) * clamp((starts.length - 2) / 2) : 0;
  }
}
