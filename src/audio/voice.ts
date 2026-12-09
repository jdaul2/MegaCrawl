// Voice chat: the microphone, packed as Opus, to the server; and what comes from the others to your ears.
import { CALM, type Feeling, type Shape } from "../net/mood";
import { type Heard, packVoice } from "../net/speech";
import { PitchShift } from "./pitch";
import { Prosody } from "./prosody";
import { SOUND } from "./sound";
import { Throat } from "./throat";

const RATE = 48000, PIECE = 960, BITS = 24000;
/** Pieces of 20 ms sent together. */
const TOGETHER = 3;
/** How long to go on after the key is let go, and after it has become quiet (always on). */
const TAIL_MS = 180, HUSH_MS = 500;
/** What counts as speaking when the microphone is always on. */
const LOUD = 0.012;
/** The microphone is let go when it hasn't been used for so long. */
const IDLE_MS = 120_000;
/** Sound kept ready against hiccups on the way, and the most that may pile up; in seconds. */
const READY = 0.12, MOST = 0.7;

export type Speak = "off" | "hold" | "open";

/** Takes the microphone's sound at whatever rate it comes, and gives it on in pieces of 20 ms at 48 kHz. */
const WORKLET = `registerProcessor("mic", class extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Float32Array(${PIECE}); this.n = 0; this.at = 0; this.last = 0; }
  process(inputs) {
    const x = inputs[0][0];
    if (!x) return true;
    const step = sampleRate / ${RATE};
    while (this.at < x.length) {
      const i = Math.floor(this.at), f = this.at - i, a = i ? x[i - 1] : this.last;
      this.out[this.n++] = a + (x[i] - a) * f;
      if (this.n === ${PIECE}) { this.port.postMessage(this.out, [this.out.buffer]); this.out = new Float32Array(${PIECE}); this.n = 0; }
      this.at += step;
    }
    this.at -= x.length;
    this.last = x[x.length - 1];
    return true;
  }
});`;
let worklet: Promise<void> | undefined;
/** Loaded early, so that the first word isn't lost. */
function loadWorklet(ctx: AudioContext): Promise<void> {
  if (worklet) return worklet;
  const code = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  return worklet = ctx.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
}

export const canSpeak = () => typeof AudioEncoder !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== "undefined";
export const canHear = () => typeof AudioDecoder !== "undefined";

export class Microphone {
  /** Your voice is on its way to the others. */
  speaking = false;
  /** Takes what the others get as well, so that you can hear yourself. */
  back?: (pieces: Uint8Array[], f: Feeling) => void;
  /** Something to tell the player. */
  onNote?: (text: string, bad: boolean) => void;
  private mode: Speak = "off";
  private held = false;
  private until = 0;
  private usedAt = 0;
  private opening = false;
  private refused = false;
  private line?: { stream: MediaStream; nodes: AudioNode[]; enc: AudioEncoder };
  private ready: Uint8Array[] = [];
  /** The last moments before it became loud, so that words aren't cut off. */
  private before: Float32Array<ArrayBuffer>[] = [];
  private time = 0;
  private prosody = new Prosody();
  private shift: PitchShift;
  /** What the words say about how they feel, for a while. */
  private words?: { f: Feeling; until: number };
  /** Somebody begins to speak into this, or has finished. */
  onSpeech?: (track?: MediaStreamTrack) => void;

  /** `send`: where it goes, if anybody else is there. `pitch`: of the character's voice. */
  constructor(private send: ((d: Uint8Array) => void) | undefined, pitch: number) { this.shift = new PitchShift(pitch); }

  meant(f: Feeling): void { if (f.k) this.words = { f, until: performance.now() + 2600 }; if (!this.speaking && f.k) this.send?.(packVoice([], f)); }
  private get feeling(): Feeling { return this.words && performance.now() < this.words.until ? this.words.f : this.prosody.feeling; }

  set(mode: Speak): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.held = this.refused = false;
    this.until = 0;
    if (mode !== "off" && canSpeak() && SOUND.ctx) loadWorklet(SOUND.ctx).catch(() => { /* told when it is needed */ });
    if (mode === "open") void this.start();
    else this.stop();
  }

  hold(on: boolean): void {
    if (this.mode !== "hold" || on === this.held) return;
    this.held = on;
    if (on) { this.refused = false; void this.start(); } else this.until = performance.now() + TAIL_MS;
  }

  /** Every now and then. */
  tick(): void {
    const now = performance.now();
    if (this.held) this.usedAt = now;
    if (this.line && this.mode === "hold" && now - this.usedAt > IDLE_MS) this.stop();
    // The microphone was pulled out, perhaps for another one.
    if (this.mode === "open" && !this.line) void this.start();
  }

  stop(): void {
    const o = this.line;
    this.line = undefined;
    if (this.speaking) this.onSpeech?.();
    this.speaking = false;
    this.ready = [];
    this.before = [];
    if (!o) return;
    for (const t of o.stream.getTracks()) { t.onended = null; t.stop(); }
    for (const n of o.nodes) n.disconnect();
    if (o.enc.state !== "closed") o.enc.close();
  }

  private async start(): Promise<void> {
    if (this.line || this.opening || this.refused) return;
    if (!canSpeak()) { this.refused = true; this.onNote?.("This browser can't send your voice. Current versions of Chrome, Edge and Firefox can.", true); return; }
    this.opening = true;
    this.usedAt = performance.now();
    const asking = setTimeout(() => this.onNote?.("The browser may be asking whether the game can use your microphone. Press Esc to get the mouse back, and allow it.", false), 1200);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      clearTimeout(asking);
      const ctx = SOUND.ctx;
      if (!ctx) throw new Error("no sound");
      await loadWorklet(ctx);
      // Changed their mind while the browser was asking.
      if (this.mode === "off") { for (const t of stream.getTracks()) t.stop(); return; }
      const enc = new AudioEncoder({
        output: (c) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); this.ready.push(d); if (this.ready.length >= TOGETHER) this.flush(); },
        error: (e) => { console.warn("voice:", e); this.stop(); this.refused = true; },
      });
      enc.configure({ codec: "opus", sampleRate: RATE, numberOfChannels: 1, bitrate: BITS });
      const src = ctx.createMediaStreamSource(stream), mic = new AudioWorkletNode(ctx, "mic", { channelCount: 1, channelCountMode: "explicit" }), mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(mic).connect(mute).connect(ctx.destination);
      mic.port.onmessage = (e) => { if (this.line?.enc === enc) this.hear(e.data as Float32Array<ArrayBuffer>); };
      this.line = { stream, nodes: [src, mic, mute], enc };
      for (const t of stream.getTracks()) t.onended = () => this.stop();
    } catch (e) {
      for (const t of stream?.getTracks() ?? []) t.stop();
      this.refused = true;
      const n = (e as DOMException).name;
      this.onNote?.(n === "NotAllowedError" ? "The browser doesn't let the game use your microphone. You can allow it next to the page's address." : n === "NotFoundError" ? "There is no microphone." : `The microphone can't be used (${(e as Error).message}).`, true);
    } finally {
      clearTimeout(asking);
      this.opening = false;
    }
  }

  private hear(x: Float32Array<ArrayBuffer>): void {
    const now = performance.now();
    if (this.mode === "open") {
      let sum = 0;
      for (const v of x) sum += v * v;
      if (Math.sqrt(sum / x.length) > LOUD) this.until = now + HUSH_MS;
    }
    const on = this.held || now < this.until;
    if (on !== this.speaking) this.onSpeech?.(on ? this.line?.stream.getAudioTracks()[0] : undefined);
    if (on) {
      for (const b of this.before.splice(0)) this.encode(b);
      this.encode(x);
    } else {
      if (this.speaking) { void this.line?.enc.flush().then(() => this.flush(), () => {}); this.prosody.rest(); }
      if (this.mode === "open") { this.before.push(x); if (this.before.length > 5) this.before.shift(); }
    }
    this.speaking = on;
  }

  private encode(x: Float32Array<ArrayBuffer>): void {
    const enc = this.line?.enc;
    if (enc?.state !== "configured" || (!this.send && !this.back)) return;
    this.prosody.feed(x);
    const d = new AudioData({ format: "f32", sampleRate: RATE, numberOfFrames: x.length, numberOfChannels: 1, timestamp: this.time, data: this.shift.process(x) });
    this.time += (x.length / RATE) * 1e6;
    enc.encode(d);
    d.close();
  }

  private flush(): void {
    if (!this.ready.length) return;
    const pieces = this.ready.splice(0), f = this.feeling;
    this.send?.(packVoice(pieces, f));
    this.back?.(pieces, f);
  }
}

/** Louder: further open. Dark sounds (oo) round the lips, bright ones (ee, ss) draw them wide. */
export function shapeOf(x: Float32Array, rate: number): Shape {
  let sum = 1e-10, rough = 0;
  for (let i = 1; i < x.length; i++) { sum += x[i] * x[i]; rough += (x[i] - x[i - 1]) ** 2; }
  const db = 10 * Math.log10(sum / x.length), hz = (Math.sqrt(rough / sum) * rate) / (2 * Math.PI), open = Math.max(0, Math.min(1, (db + 42) / 26));
  // Hissing needs no open mouth.
  return { open: open * (hz > 2500 ? 0.3 : 1), wide: hz < 450 ? 0.6 + 0.3 * (hz / 450) : Math.min(1.3, 0.9 + (hz - 450) / 3000) };
}

/** One of the others, as you hear them. */
class Speaker extends Throat {
  feeling: Feeling = CALM;
  private dec?: AudioDecoder;
  private time = 0;
  /** When the next piece has to begin, counted in samples. */
  private next = 0;
  /** Between two pieces, when the rates differ. */
  private pos = 0;
  private last = 0;
  /** What the mouth does, and when that is heard. */
  private mouths: { t: number; s: Shape }[] = [];

  /** The mouth that goes with what is heard now. */
  mouth(): Shape | undefined {
    const t = this.ctx.currentTime - (this.ctx.baseLatency || 0);
    while (this.mouths.length > 1 && this.mouths[1].t <= t) this.mouths.shift();
    const m = this.mouths[0];
    return m && t >= m.t && t < m.t + 0.06 ? m.s : undefined;
  }

  play(pieces: Uint8Array[]): void {
    if (this.dec?.state !== "configured") {
      this.dec = new AudioDecoder({ output: (d) => this.out(d), error: () => { /* a new one next time */ } });
      this.dec.configure({ codec: "opus", sampleRate: RATE, numberOfChannels: 1 });
    }
    for (const data of pieces) {
      try { this.dec.decode(new EncodedAudioChunk({ type: "key", timestamp: this.time, data: data as Uint8Array<ArrayBuffer> })); } catch { return; }
      this.time += 20_000;
    }
  }

  private out(d: AudioData): void {
    const ctx = this.ctx, n = d.numberOfFrames, x = new Float32Array(n), rate = d.sampleRate, step = rate / ctx.sampleRate;
    d.copyTo(x, { planeIndex: 0, format: "f32-planar" });
    d.close();
    const y: number[] = [];
    for (; this.pos < n; this.pos += step) {
      const i = Math.floor(this.pos), a = i ? x[i - 1] : this.last;
      y.push(a + (x[i] - a) * (this.pos - i));
    }
    this.pos -= n;
    this.last = x[n - 1];
    const now = ctx.currentTime * ctx.sampleRate;
    if (this.next < now) this.next = Math.ceil(now + READY * ctx.sampleRate);
    if (!y.length || this.next > now + MOST * ctx.sampleRate) return;
    this.mouths.push({ t: this.next / ctx.sampleRate, s: shapeOf(x, rate) });
    if (this.mouths.length > 100) this.mouths.shift();
    const b = ctx.createBuffer(1, y.length, ctx.sampleRate), src = ctx.createBufferSource();
    b.copyToChannel(new Float32Array(y), 0);
    src.buffer = b;
    src.connect(this.below);
    src.start(this.next / ctx.sampleRate);
    this.next += y.length;
  }

  close(): void {
    if (this.dec && this.dec.state !== "closed") this.dec.close();
    super.close();
  }
}

export class Voices {
  private who = new Map<number, Speaker>();

  play(uid: number, h: Heard, volume: number, pieces: Uint8Array[], feeling: Feeling, where: { x: number; y: number }, open: number, height: number): void {
    const ctx = SOUND.ctx;
    if (!ctx || ctx.state !== "running" || !canHear()) return;
    let s = this.who.get(uid);
    // The words may be understood only when they have been said.
    if (!pieces.length) { if (s) s.feeling = feeling; return; }
    if (!s) this.who.set(uid, s = new Speaker(ctx));
    s.feeling = feeling;
    s.place(h, volume, where, open, height);
    s.play(pieces);
  }

  /** How somebody looks while they speak, and for a moment after. */
  look(uid: number): { feeling: Feeling; mouth?: Shape } | undefined {
    const s = this.who.get(uid), ago = s ? performance.now() - s.at : Infinity;
    return s && ago < 2500 ? { feeling: s.feeling, mouth: s.mouth() } : undefined;
  }

  /** Whose voice has come within the last moments. */
  speaking(): number[] {
    const now = performance.now();
    return [...this.who].filter(([, s]) => now - s.at < 350).map(([u]) => u);
  }

  tick(): void {
    const now = performance.now();
    for (const [u, s] of this.who) if (now - s.at > 30_000) this.silence(u);
  }

  silence(uid?: number): void {
    for (const [u, s] of this.who) if (uid === undefined || u === uid) { s.close(); this.who.delete(u); }
  }
}
