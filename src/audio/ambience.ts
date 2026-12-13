// Ambience that depends on where you are: loops at the things that make them, the sound of the room itself, and the small
// noises of the world outside. places.ts decides what can be heard, synth.ts makes the loops, sound.ts is the mixer.
import type { Level } from "../dungeon/level";
import type { Air } from "../render/themes";
import { type Room, SORTS, type Spot, type Surroundings, audible, keyOf, loudness, survey } from "./places";
import type { SoundSystem } from "./sound";
import type { BedKind, LoopKind } from "./synth";
import type { LoopMade, LoopWanted } from "./synthworker";

interface Voice { spot: Spot; src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode; out: PannerNode }
interface Bed { gain: GainNode; src: AudioBufferSourceNode }
/** One sound of an animal or a thing: [start, from Hz, to Hz, seconds, loudness]. */
type Note = [number, number, number, number, number];

const rr = (a: number, b: number) => a + Math.random() * (b - a);
const EVERY = 0.2;

export class Ambience {
  private buffers = new Map<string, AudioBuffer>();
  private asked = new Set<string>();
  private worker?: Worker;
  private voices = new Map<string, Voice>();
  private beds = new Map<BedKind, Bed>();
  private room: Room = { narrow: 0, hall: 0.3, outdoors: 0 };
  private level?: Level;
  private timer = 0;
  private lifeIn = 4;
  private splashIn = 2;
  private echoIn = 18;
  /** Set by the renderer, which knows where the torches and the windows are. */
  surroundings: () => Surroundings | undefined = () => undefined;
  /** How much the branch echoes. */
  echo = 0.35;

  constructor(private sound: SoundSystem) {}

  /** The loop, once it has been made. That takes up to a tenth of a second, so a worker does it. */
  private buffer(kind: LoopKind | BedKind, channels: 1 | 2): AudioBuffer | undefined {
    const b = this.buffers.get(kind);
    if (b || this.asked.has(kind)) return b;
    this.asked.add(kind);
    if (!this.worker) {
      this.worker = new Worker(new URL("./synthworker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e: MessageEvent<LoopMade>) => {
        const { kind: k, rate, data } = e.data, made = this.sound.ctx!.createBuffer(data.length, data[0].length, rate);
        data.forEach((d, i) => made.copyToChannel(d, i));
        this.buffers.set(k, made);
      };
      this.worker.onerror = (e) => console.warn("ambience loops failed", e.message);
    }
    this.worker.postMessage({ kind, channels, rate: Math.min(32000, this.sound.ctx!.sampleRate) } satisfies LoopWanted);
    return undefined;
  }

  private start(spot: Spot): Voice | undefined {
    const buffer = this.buffer(spot.kind, 1);
    if (!buffer) return undefined;
    const ctx = this.sound.ctx!, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = buffer;
    src.loop = true;
    // No two are alike.
    src.playbackRate.value = rr(0.9, 1.1);
    filter.type = "lowpass";
    filter.frequency.value = 600;
    gain.gain.value = 0;
    const out = this.sound.direction(spot.from?.x ?? spot.x, spot.from?.y ?? spot.y, spot.h);
    src.connect(filter).connect(gain).connect(out);
    this.sound.intoAmbience(out, 0.3);
    src.start(0, Math.random() * buffer.duration);
    return { spot, src, filter, gain, out };
  }

  private stop(key: string, v: Voice, fade: number): void {
    const t = this.sound.ctx!.currentTime;
    this.voices.delete(key);
    v.gain.gain.setTargetAtTime(0, t, fade / 3);
    v.src.stop(t + fade * 2);
    v.src.onended = () => v.out.disconnect();
  }

  private bed(kind: BedKind, level: number): void {
    const ctx = this.sound.ctx!;
    let b = this.beds.get(kind);
    if (!b) {
      const buffer = level < 0.01 ? undefined : this.buffer(kind, 2);
      if (!buffer) return;
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain);
      this.sound.intoAmbience(gain, 0);
      src.start();
      this.beds.set(kind, (b = { gain, src }));
    }
    b.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.45);
  }

  /** Everything still sounding fades away: the game it was for is over (a video made of a replay, ui/mp4.ts). */
  silence(): void {
    const ctx = this.sound.ctx;
    if (!ctx) return;
    for (const [k, v] of [...this.voices]) this.stop(k, v, 0.4);
    for (const b of this.beds.values()) { b.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2); b.src.stop(ctx.currentTime + 1.5); }
    this.beds.clear();
    this.level = undefined;
  }

  update(dt: number, l: Level, px: number, py: number): void {
    const ctx = this.sound.ctx;
    if (!ctx) return;
    if (this.level !== l) {
      for (const [k, v] of [...this.voices]) this.stop(k, v, 0.6);
      this.level = l;
      this.timer = 0;
    }
    const around = this.surroundings();
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = EVERY;
      this.listen(l, around, px, py);
    }
    if (!this.sound.muted && dt > 0) this.incidents(dt, l, around, px, py);
  }

  private listen(l: Level, around: Surroundings | undefined, px: number, py: number): void {
    const t = this.sound.ctx!.currentTime, x0 = Math.floor(px), y0 = Math.floor(py);
    const want = new Map(audible(l, around, px, py, this.voices).map((s) => [keyOf(s), s]));
    for (const [k, v] of [...this.voices]) if (!want.has(k)) this.stop(k, v, 0.8);
    const count = new Map<LoopKind, number>();
    for (const s of want.values()) count.set(s.kind, (count.get(s.kind) ?? 0) + 1);
    for (const [k, s] of want) {
      let v = this.voices.get(k);
      if (!v) {
        v = this.start(s);
        if (!v) continue;
        this.voices.set(k, v);
      }
      const free = l.los(x0, y0, s.cx, s.cy, 30), d = Math.hypot(s.x - px, s.y - py);
      // Several of a kind together aren't several times as loud.
      const g = SORTS[s.kind].volume * loudness(s.kind, d) * (s.loud ?? 1) * count.get(s.kind)! ** -0.3 * (free ? 1 : 0.4);
      v.gain.gain.setTargetAtTime(g, t, 0.25);
      v.filter.frequency.setTargetAtTime(free ? 9000 / (1 + d * 0.18) : 420, t, 0.25);
    }
    const r = (this.room = survey(l, around, px, py));
    // The air of a room comes and goes, and is often not there at all.
    const breath = Math.max(0, Math.sin(t * 0.19) * 0.6 + Math.sin(t * 0.083 + 2) * 0.6);
    this.bed("hall", 0.02 * r.hall * breath);
    this.bed("narrow", 0.035 * r.narrow * breath);
    this.bed("gale", (around?.air === "day" || around?.air === "marsh" ? 0.06 : 0.1) * r.outdoors * (around?.weather === "storm" ? 1.8 : 1));
    // Under the sky, rain is everywhere.
    const wet = around?.weather === "rain" ? 0.12 : around?.weather === "storm" ? 0.2 : 0;
    if (wet || this.beds.has("downpour")) this.bed("downpour", wet * r.outdoors);
    // The branch's own music recedes under the sky and is stifled between close walls.
    this.sound.setRoom({
      wet: this.echo * (r.outdoors ? 0.3 : 0.8 + 0.5 * r.hall), small: r.narrow, large: r.hall,
      theme: r.outdoors ? 0.7 : 1 - 0.3 * r.narrow, cutoff: r.narrow > 0 ? 9000 * (1 - r.narrow) + 900 : 18000,
    });
  }

  // ---------------------------------------------------------------- now and then

  private incidents(dt: number, l: Level, around: Surroundings | undefined, px: number, py: number): void {
    const heard = [...this.voices.values()].map((v) => v.spot);
    const by = (k: LoopKind) => heard.filter((s) => s.kind === k);
    // Life outside: all around you under the sky, otherwise from the nearest window.
    const r = this.room, gap = by("wind").filter((s) => l.los(Math.floor(px), Math.floor(py), s.cx, s.cy, 30))[0];
    if (around?.air && (r.outdoors || gap) && (this.lifeIn -= dt) <= 0) {
      this.lifeIn = rr(3, 9) * (r.outdoors ? 1 : 1.6);
      const a = Math.random() * Math.PI * 2, far = rr(4, 9);
      if (r.outdoors) this.life(around.air, px + Math.cos(a) * far, py + Math.sin(a) * far, 1 / (1 + far * 0.12));
      else this.life(around.air, gap.from?.x ?? gap.x, gap.from?.y ?? gap.y, loudness("wind", Math.hypot(gap.x - px, gap.y - py)) * 0.9);
    }
    if ((this.splashIn -= dt) <= 0) {
      this.splashIn = rr(1.5, 5);
      const wet = by("water"), hot = by("lava"), s = [...wet, ...hot][Math.floor(Math.random() * (wet.length + hot.length))];
      if (s) {
        const x = s.x + rr(-1, 1), y = s.y + rr(-1, 1), v = loudness(s.kind, Math.hypot(x - px, y - py));
        if (s.kind === "water") { const f = rr(300, 800); this.notes(x, y, 0, [[0, f, f * 1.9, 0.09, 0.3 * v], [0.07, f * 1.3, f * 2.3, 0.07, 0.18 * v]]); } else { const f = rr(50, 85); this.notes(x, y, 0, [[0, f, f * 3.2, 0.3, 0.3 * v], [0.24, f * 2, f * 5, 0.12, 0.14 * v]]); }
      }
    }
    // Something falls or shifts further along; a passage carries it, a hall throws it back.
    if (!r.outdoors && (this.echoIn -= dt * (0.4 + r.narrow + r.hall)) <= 0) {
      this.echoIn = rr(14, 32);
      const a = Math.random() * Math.PI * 2, far = rr(4, 8);
      for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) setTimeout(() => this.sound.play("step_stone", { x: px + Math.cos(a) * far, y: py + Math.sin(a) * far, rate: rr(0.5, 0.75), volume: 0.4 / (i + 1), lowpass: 1500 }), i * rr(90, 200));
    }
  }

  /** Tones from a place. */
  private notes(x: number, y: number, h: number, notes: Note[], type: OscillatorType = "sine", band = 0): void {
    const ctx = this.sound.ctx!, t = ctx.currentTime + 0.02, out = this.sound.direction(x, y, h);
    this.sound.intoAmbience(out, 0.8);
    let end = 0;
    let into: AudioNode = out;
    if (band) {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = band;
      f.Q.value = 1.5;
      f.connect(out);
      into = f;
    }
    for (const [at, f0, f1, dur, amp] of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t + at);
      o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
      g.gain.setValueAtTime(0, t + at);
      g.gain.linearRampToValueAtTime(amp, t + at + Math.min(0.02, dur * 0.2));
      g.gain.setTargetAtTime(0, t + at + dur * 0.55, dur * 0.14);
      o.connect(g).connect(into);
      o.start(t + at);
      o.stop(t + at + dur * 1.3);
      end = Math.max(end, at + dur * 1.3);
    }
    setTimeout(() => out.disconnect(), (end + 0.3) * 1000);
  }

  private life(air: Air, x: number, y: number, v: number): void {
    const cry = (ev: string, rate: number, volume: number) => this.sound.play(ev, { x, y, rate, volume: volume * v, lowpass: 900 }, "amb");
    const times = (n: number, gap: number, f: (i: number, t: number) => Note): Note[] => Array.from({ length: n }, (_, i) => f(i, i * gap));
    switch (air) {
      case "day": {
        const f = rr(2300, 3800), n = 2 + Math.floor(Math.random() * 5), up = Math.random() < 0.5;
        this.notes(x, y, 3, times(n, rr(0.11, 0.2), (i, t) => [t, f * rr(0.9, 1.15), f * (up ? 1.35 : 0.75), rr(0.06, 0.12), 0.07 * v * (1 - i * 0.08)]));
        break;
      }
      case "night":
        if (Math.random() < 0.25) this.notes(x, y, 3, [[0, 360, 385, 0.28, 0.16 * v], [0.55, 390, 365, 0.2, 0.12 * v], [0.82, 385, 345, 0.6, 0.16 * v]]);
        else { const f = rr(3900, 4700); this.notes(x, y, 0.2, times(18, 0.055, (i, t) => [t + Math.floor(i / 6) * 0.22, f, f * 0.985, 0.04, 0.045 * v])); }
        break;
      case "marsh":
        if (Math.random() < 0.6) { const f = rr(85, 150); this.notes(x, y, 0, times(9, 0.034, (i, t) => [t + (i > 4 ? 0.12 : 0), f * (i > 4 ? 1.5 : 1), f * (i > 4 ? 1.6 : 1.1), 0.03, 0.5 * v]), "sawtooth", rr(650, 1000)); }
        else { const f = rr(4100, 5200); this.notes(x, y, 0.3, times(22, 0.04, (_, t) => [t, f, f, 0.03, 0.035 * v])); }
        break;
      case "sea": { const f = rr(950, 1250); this.notes(x, y, 4, times(2 + Math.floor(Math.random() * 3), 0.34, (i, t) => [t, f * (i ? 1.1 : 1.35), f * 0.72, 0.28, 0.16 * v]), "sawtooth", 1500); break; }
      case "hell": if (Math.random() < 0.5) cry(Math.random() < 0.5 ? "mon_scream" : "mon_ghost", rr(0.5, 0.7), 0.4); else this.notes(x, y, 0, [[0, 52, 34, 1.6, 0.2 * v]]); break;
      case "void": { const f = rr(140, 420); this.notes(x, y, 2, [[0, f, f * 1.5, 2.2, 0.09 * v], [0.1, f * 1.51, f * 1.02, 2.4, 0.07 * v], [0.5, f * 3.02, f * 2, 1.6, 0.03 * v]]); break; }
      // Ice under strain.
      case "ice": { const f = rr(700, 1500); this.notes(x, y, 0, [[0, f * 3, f * 0.5, 0.22, 0.14 * v], [0.05, f * 2, f * 0.3, 0.4, 0.1 * v], [0.2, 130, 70, 0.6, 0.2 * v]]); break; }
      case "waste": cry("mon_scream", rr(1.3, 1.6), 0.16); break;
    }
  }
}
