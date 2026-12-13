// Positional sound effects + ambience on the Web Audio API.
// Clips come from public/audio (see public/audio/CREDITS.txt): all effects in one file, and loops of ambience.

export interface PlayOpts {
  /** Source position in tile units; omit for non-positional (UI / player-centred). */
  x?: number;
  y?: number;
  volume?: number;
  /** Playback rate (pitch); jittered by ±rateJitter. */
  rate?: number;
  rateJitter?: number;
  /** Extra low-pass cutoff in Hz (e.g. muffled). */
  lowpass?: number;
  /** Ignore the per-event rate limit. */
  force?: boolean;
}

export interface ListenerState {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  /** True if the tile is in line of sight of the listener (unmuffled). */
  canHear(x: number, y: number): boolean;
}

type Bus = "sfx" | "ui" | "amb";

const SETTINGS_KEY = "megacrawl.audio";

export class SoundSystem {
  ctx: AudioContext | null = null;
  /** Files of ambience, and where each clip of an effect is in the pack (its beginning and its length, in bytes). */
  private loops: Record<string, string[]> = {};
  private effects: Record<string, [number, number][]> = {};
  private pack?: Promise<ArrayBuffer>;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private master!: GainNode;
  private buses!: Record<Bus, GainNode>;
  /** Echoes of a passage, a room and a hall. */
  private rooms!: GainNode[];
  /** What the ambience goes through. */
  private theme!: { filter: BiquadFilterNode; gain: GainNode };
  private reverbSend!: GainNode;
  private voices!: AudioNode;
  /** What everything but the voices is mixed into, ahead of the compressor; and what keeps an eye on the output. */
  private mix!: GainNode;
  private fused?: { comp: DynamicsCompressorNode; even: DynamicsCompressorNode; thin: BiquadFilterNode; limit: DynamicsCompressorNode; trim: GainNode; down: GainNode; clip: WaveShaperNode };
  /** The very last of it, after the volume and the limiter: what goes to the speakers. */
  private out!: GainNode;
  private convs: ConvolverNode[] = [];
  private voiceRooms!: AudioNode[];
  private lastPlayed = new Map<string, number>();
  private lastClip = new Map<string, number>();
  /** Told of every effect that is played; for tests. */
  onPlay?: (event: string, opts: PlayOpts) => void;
  private active = new Map<string, number>();
  private ambTrack: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private ambEvent = "";
  private ambLast = "";
  /** Seconds until the next stretch of ambience. */
  private ambIn = 0;
  private listener: ListenerState | null = null;
  private noise?: AudioBuffer;
  private dripTimer = 3;
  private rumbleTimer = 45;
  private heartTimer = 0;
  volume = 0.8;
  muted = false;
  /** 0..1, drives the heartbeat when the player is badly hurt. */
  lowHealth = 0;

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
      if (typeof s.volume === "number") this.volume = s.volume;
      if (typeof s.muted === "boolean") this.muted = s.muted;
    } catch {
      /* ignore corrupt settings */
    }
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  async init(): Promise<void> {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.out = ctx.createGain();
    this.out.connect(ctx.destination);
    // The compressors and the echoes' filter come after plain gains, so that they can be made again (see `watch`).
    this.mix = ctx.createGain();
    const comp = this.mix;
    this.buses = { sfx: ctx.createGain(), ui: ctx.createGain(), amb: ctx.createGain() };
    this.buses.ui.gain.value = 0.55;
    this.buses.amb.gain.value = 0.55;
    for (const b of Object.values(this.buses)) b.connect(comp);
    // Voices are evened out by themselves, so that a shout doesn't hush the dungeon, nor a fight the voices.
    const even = ctx.createGain();
    this.voices = even;
    // The rooms people speak in, by how long they go on sounding.
    this.voiceRooms = ([[0.5, 2.6, 0.45], [1.5, 2.6, 0.4], [3.4, 2.4, 0.3]] as const).map(([secs, decay, bright]) => {
      const c = ctx.createConvolver(), hp = ctx.createBiquadFilter();
      c.buffer = this.impulse(secs, decay, bright);
      hp.type = "highpass";
      hp.frequency.value = 240;
      hp.connect(c).connect(even);
      return hp;
    });
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.35;
    this.rooms = ([[0.35, 3, 0.5], [1.1, 2.8, 0.35], [2.2, 2.8, 0.25]] as const).map(([secs, decay, bright], i) => {
      const c = ctx.createConvolver(), g = ctx.createGain();
      c.buffer = this.impulse(secs, decay, bright);
      g.gain.value = i === 1 ? 1 : 0;
      c.connect(g).connect(comp);
      this.convs.push(c);
      return g;
    });
    this.fuse();
    this.watch();
    this.theme = { filter: ctx.createBiquadFilter(), gain: ctx.createGain() };
    this.theme.filter.type = "lowpass";
    this.theme.filter.frequency.value = 18000;
    const lean = ctx.createBiquadFilter();
    lean.type = "highpass";
    lean.frequency.value = 110;
    this.theme.filter.connect(lean).connect(this.theme.gain).connect(this.buses.amb);
    this.hear(0, 0, 1, 0, true);
    this.noise = this.noiseBuffer(4);
    this.applyVolume();
    try {
      const res = await fetch("./audio/manifest.json", { cache: "no-cache" });
      const m = await res.json() as { version: string; loops: Record<string, string[]>; effects: Record<string, [number, number][]> };
      this.pack = fetch(`./audio/effects.bin?${m.version}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); });
      await this.pack;
      this.loops = m.loops;
      this.effects = m.effects;
    } catch (e) {
      console.warn("audio manifest failed to load", e);
    }
  }

  /** The echo of a room; the higher tones die away first. */
  private impulse(seconds: number, decay: number, bright: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let y = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        y += ((Math.random() * 2 - 1) - y) * (bright + (1 - bright) * Math.exp(-k * 9));
        d[i] = y * Math.pow(1 - k, decay);
      }
    }
    return buf;
  }

  private noiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** `file`: one of ambience, or an effect and the number of the clip ("swing#2"). */
  private load(file: string): Promise<AudioBuffer | null> {
    const hit = this.buffers.get(file);
    if (hit) return Promise.resolve(hit);
    let p = this.loading.get(file);
    if (!p) {
      const [event, n] = file.split("#"), at = n ? this.effects[event][Number(n)] : undefined;
      p = (at ? this.pack!.then((b) => b.slice(at[0], at[0] + at[1])) : fetch(`./audio/${file}`).then((r) => r.arrayBuffer()))
        .then((a) => this.ctx!.decodeAudioData(a))
        .then((b) => {
          this.buffers.set(file, b);
          return b;
        })
        .catch(() => null);
      this.loading.set(file, p);
    }
    return p;
  }

  private tap?: MediaStreamAudioDestinationNode;
  private into?: AudioNode;
  /** On: what is heard, to record (ui/mp4.ts), at full volume, without the menu's clicks, and not out of the speakers
   *  meanwhile: into `into`, or else as a stream. Off: back as it was. */
  capture(on: boolean, into?: AudioNode): MediaStream | undefined {
    const ctx = this.ctx;
    if (!ctx) return undefined;
    this.unhook();
    if (on) {
      try { this.out.disconnect(ctx.destination); } catch { /* not joined */ }
      // A new stream each time: the video made stops the tracks it was given, and a stopped track stays silent for good.
      if (into) this.out.connect(this.into = into);
      else this.out.connect(this.tap = ctx.createMediaStreamDestination());
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setValueAtTime(1, ctx.currentTime);
      this.buses.ui.gain.setValueAtTime(0, ctx.currentTime);
      return this.tap?.stream;
    }
    try { this.out.disconnect(ctx.destination); } catch { /* not joined */ }
    this.out.connect(ctx.destination);
    this.buses.ui.gain.setValueAtTime(0.55, ctx.currentTime);
    this.applyVolume();
    return undefined;
  }

  /** What is heard no longer goes to what recorded it. */
  private unhook(): void {
    for (const n of [this.tap, this.into]) if (n) { try { this.out.disconnect(n); } catch { /* not joined */ } }
    this.tap = this.into = undefined;
  }

  applyVolume(): void {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ volume: this.volume, muted: this.muted })); } catch { /* for this time only */ }
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyVolume();
    return this.muted;
  }

  changeVolume(delta: number): number {
    this.volume = Math.max(0, Math.min(1, Math.round((this.volume + delta) * 10) / 10));
    this.muted = false;
    this.applyVolume();
    return this.volume;
  }

  /** The acoustics of the place: how much it echoes, like a passage or a hall, and what is left of the ambience. */
  setRoom(r: { wet: number; small: number; large: number; theme: number; cutoff: number }): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.4);
    set(this.reverbSend.gain, r.wet);
    set(this.rooms[0].gain, 1.5 * Math.sqrt(r.small));
    set(this.rooms[1].gain, Math.sqrt(Math.max(0, 1 - Math.max(r.small, r.large * 0.8))));
    set(this.rooms[2].gain, 0.8 * Math.sqrt(r.large));
    set(this.theme.gain.gain, r.theme);
    set(this.theme.filter.frequency, r.cutoff);
  }

  /** Gives a sound a direction, without making it fainter with distance. */
  direction(x: number, y: number, height: number): PannerNode {
    const p = this.panner(x, y, height);
    p.rolloffFactor = 0;
    return p;
  }

  /** Somebody who speaks. */
  intoVoices(node: AudioNode): void { node.connect(this.voices); }
  /** Rooms that echo for half a second, for one and a half, and for more than three. */
  get echoes(): readonly AudioNode[] { return this.voiceRooms; }

  /** Adds something to the ambience, with a share of it echoing. */
  intoAmbience(node: AudioNode, wet: number): void {
    node.connect(this.buses.amb);
    if (!wet) return;
    const g = this.ctx!.createGain();
    g.gain.value = wet * 0.55;
    node.connect(g).connect(this.reverbSend);
  }

  /** The compressors and the echoes' filter: made new, in place of any before. */
  private fuse(): void {
    const ctx = this.ctx!, old = this.fused;
    if (old) { this.mix.disconnect(); (this.voices as GainNode).disconnect(); this.reverbSend.disconnect(); this.master.disconnect(); for (const n of [old.comp, old.even, old.thin, old.limit, old.trim, old.down, old.clip]) n.disconnect(); }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    const even = ctx.createDynamicsCompressor();
    even.threshold.value = -20;
    even.ratio.value = 5;
    // Echoes carry no bass: it would pile up and hum on long after the sound itself.
    const thin = ctx.createBiquadFilter();
    thin.type = "highpass";
    thin.frequency.value = 260;
    this.mix.connect(comp).connect(this.master);
    this.voices.connect(even).connect(this.master);
    this.reverbSend.connect(thin);
    for (const c of this.convs) thin.connect(c);
    // Nothing reaches the speakers too loud to play, however many sounds come at once (a fight, an explosion, people
    // talking over it): a fast limiter above the effects, the voices and the volume together, then a gentle bend that only
    // touches what is left over the top. Without them a few hits at once went 9 dB over and crackled.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -3;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.15;
    // The browser makes a compressor's output louder by itself (by 1.7 dB with these settings): taken back, so that
    // what is under the limit sounds as it did.
    const trim = ctx.createGain();
    trim.gain.value = 1 / 1.2176;
    const { down, clip } = this.softClip();
    this.master.connect(limit).connect(trim).connect(down).connect(clip).connect(this.out);
    this.fused = { comp, even, thin, limit, trim, down, clip };
  }

  /**
   * Leaves everything up to 0.85 as it is, and bends what is above it smoothly towards 0.99, so that no sample is ever cut
   * off flat. The curve reaches four times over the top: the signal goes in at a quarter (`down`) and the curve makes up for it.
   */
  private softClip(): { down: GainNode; clip: WaveShaperNode } {
    const ctx = this.ctx!, down = ctx.createGain(), clip = ctx.createWaveShaper(), N = 8193, RANGE = 4, KNEE = 0.85, ROOM = 0.99 - KNEE;
    down.gain.value = 1 / RANGE;
    const curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = ((i / (N - 1)) * 2 - 1) * RANGE, a = Math.abs(x);
      curve[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + ROOM * Math.tanh((a - KNEE) / ROOM));
    }
    clip.curve = curve;
    // Bending makes new high tones; working at four times the rate keeps them from folding back down as a hiss.
    clip.oversample = "4x";
    return { down, clip };
  }

  /**
   * A single sample that isn't a number, from anywhere, stays in a compressor or a filter for good, and from then on
   * nothing is heard at all. Should that happen, they are made again (the limiter and the clipper's filters too).
   */
  private watch(): void {
    const ctx = this.ctx!, a = ctx.createAnalyser(), buf = new Float32Array(256);
    a.fftSize = 256;
    this.out.connect(a);
    setInterval(() => {
      if (ctx.state !== "running") return;
      a.getFloatTimeDomainData(buf);
      if (buf.every(Number.isFinite)) return;
      console.warn("sound: the mix went bad (NaN); starting it again");
      this.fuse();
    }, 1000);
  }

  setListener(l: ListenerState): void {
    this.listener = l;
    const ctx = this.ctx;
    if (!ctx) return;
    this.hear(l.x, l.y, l.dirX, l.dirY);
  }

  /** Put the ears at x, y (1.6 m up), facing dirX, dirY. Firefox's listener has no AudioParams, only the old setters. */
  private hear(x: number, y: number, dirX: number, dirY: number, now = false): void {
    const L = this.ctx!.listener;
    if (!L.positionX) {
      L.setPosition(x, 1.6, y);
      L.setOrientation(dirX, 0, dirY, 0, 1, 0);
      return;
    }
    const t = this.ctx!.currentTime;
    const to = (p: AudioParam, v: number) => { if (now) p.value = v; else p.setTargetAtTime(v, t, 0.02); };
    to(L.positionX, x);
    to(L.positionY, 1.6);
    to(L.positionZ, y);
    to(L.forwardX, dirX);
    to(L.forwardY, 0);
    to(L.forwardZ, dirY);
  }

  /** Play a random clip for an event. */
  play(event: string, opts: PlayOpts = {}, bus: Bus = "sfx"): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const clips = this.effects[event];
    if (!clips?.length) return;
    const now = ctx.currentTime;
    if (!opts.force) {
      if (now - (this.lastPlayed.get(event) ?? -1) < 0.035) return;
      if ((this.active.get(event) ?? 0) >= 6) return;
    }
    this.lastPlayed.set(event, now);
    this.onPlay?.(event, opts);
    // Not the same one twice in a row.
    let n = Math.floor(Math.random() * clips.length);
    if (clips.length > 1 && n === this.lastClip.get(event)) n = (n + 1) % clips.length;
    this.lastClip.set(event, n);
    const file = `${event}#${n}`;
    const buf = this.buffers.get(file);
    if (buf) this.start(event, buf, opts, bus);
    else void this.load(file).then((b) => b && this.start(event, b, opts, bus));
  }

  private panner(x: number, y: number, height: number): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = 1.5;
    p.rolloffFactor = 1.1;
    p.maxDistance = 40;
    p.positionX.value = x;
    p.positionY.value = height;
    p.positionZ.value = y;
    return p;
  }

  private start(event: string, buf: AudioBuffer, opts: PlayOpts, bus: Bus): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const jitter = opts.rateJitter ?? 0.08;
    src.playbackRate.value = Math.max(0.3, (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter));
    const g = ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    const positional = opts.x !== undefined && opts.y !== undefined;
    let cutoff = opts.lowpass ?? 0;
    if (positional && this.listener && !this.listener.canHear(Math.floor(opts.x!), Math.floor(opts.y!))) {
      // Occluded: muffle and quieten sounds coming from behind walls.
      cutoff = cutoff ? Math.min(cutoff, 650) : 650;
      g.gain.value *= 0.55;
    }
    let node: AudioNode = src;
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = cutoff;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    let out: AudioNode = g;
    if (positional) {
      const p = this.panner(opts.x!, opts.y!, 1.2);
      g.connect(p);
      out = p;
    }
    out.connect(this.buses[bus]);
    if (bus === "sfx") out.connect(this.reverbSend);
    this.active.set(event, (this.active.get(event) ?? 0) + 1);
    src.onended = () => this.active.set(event, Math.max(0, (this.active.get(event) ?? 1) - 1));
    src.start();
  }

  // ---------------------------------------------------------------------
  // Synthesised one-shots
  // ---------------------------------------------------------------------

  private synthOut(x: number | undefined, y: number | undefined, height = 2.5): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = 0;
    let out: AudioNode = g;
    if (x !== undefined && y !== undefined) {
      const p = this.panner(x, y, height);
      g.connect(p);
      out = p;
    }
    out.connect(this.buses.sfx);
    out.connect(this.reverbSend);
    return g;
  }

  /** Water drip: a fast falling sine "plink". */
  drip(x: number, y: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const f0 = 1400 + Math.random() * 1600;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.45, t + 0.09);
    const g = this.synthOut(x, y);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.16);
  }

  /** Low rumble from somewhere deep in the level. */
  rumble(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 130 + Math.random() * 90;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    // A few uneven jolts, as of something that shifts, rather than one long swell.
    let at = t;
    for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) {
      g.gain.linearRampToValueAtTime(0.22 / (1 + i * 0.6), at + 0.08);
      g.gain.linearRampToValueAtTime(0.01, (at += 0.3 + Math.random() * 0.45));
    }
    g.gain.linearRampToValueAtTime(0, at + 0.1);
    src.connect(f).connect(g).connect(this.buses.amb);
    src.start(t);
    src.stop(at + 0.15);
  }

  /** A deep, slow blow of sound and a low discord under it, dying away: the first time you look the moon in the face. */
  /** A synthesised part: oscillators that slide and swell, and filtered noise, into one output. */
  private synth(level: number): { t: number; tone: (type: OscillatorType, from: number, to: number, peak: number, rise: number, hold: number, end: number, cutoff?: number, at?: number) => void; hiss: (cut: number, peak: number, rise: number, end: number, at?: number) => void } | undefined {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noise) return undefined;
    const t = ctx.currentTime, out = ctx.createGain();
    out.gain.value = level;
    out.connect(this.buses.sfx);
    out.connect(this.reverbSend);
    const tone = (type: OscillatorType, from: number, to: number, peak: number, rise: number, hold: number, end: number, cutoff?: number, at = 0) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t + at;
      o.type = type;
      o.frequency.setValueAtTime(from, s);
      o.frequency.exponentialRampToValueAtTime(to, s + end);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(peak, s + rise);
      g.gain.setValueAtTime(peak, s + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, s + end);
      if (cutoff) {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.setValueAtTime(cutoff, s);
        f.frequency.exponentialRampToValueAtTime(cutoff * 0.35, s + end);
        o.connect(f).connect(g);
      } else o.connect(g);
      g.connect(out);
      o.start(s);
      o.stop(s + end + 0.05);
    };
    const hiss = (cut: number, peak: number, rise: number, end: number, at = 0) => {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), s = t + at;
      src.buffer = this.noise!;
      src.loop = true;
      f.type = "lowpass";
      f.frequency.value = cut;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(peak, s + rise);
      g.gain.exponentialRampToValueAtTime(0.0001, s + end);
      src.connect(f).connect(g).connect(out);
      src.start(s);
      src.stop(s + end + 0.05);
    };
    return { t, tone, hiss };
  }

  /** The Orb of Zot is lifted: a blow that shakes everything, a chord of discord rising out of the deep, and a long rumble. */
  orbTaken(): void {
    const s = this.synth(1);
    if (!s) return;
    s.tone("sine", 95, 26, 1, 0.01, 0.5, 6.5);
    s.tone("sine", 48, 22, 0.85, 0.02, 0.8, 7.5);
    s.hiss(220, 0.9, 0.02, 2);
    // Voices from below: a cluster rising a fifth and swelling, then sinking back.
    for (const [f, k, at] of [[55, 0.14, 0.2], [58.3, 0.12, 0.35], [82.4, 0.1, 0.5], [110, 0.08, 0.7], [116.5, 0.07, 0.9], [164.8, 0.05, 1.1]] as const) s.tone("sawtooth", f, f * 1.5, k, 2.2, 3.2, 7, 700, at);
    this.quake(1, 0.3);
    this.play("rune", { volume: 1, rate: 0.5, force: true });
    this.play("thunder", { volume: 0.9, rate: 0.55, lowpass: 1800, force: true });
  }

  /** The Orb set in the Temple's table, for as long as it charges (setpieces.ts, TABLE_SECS): no tune and nothing that
   *  climbs like a fanfare, only something low and wrong gathering, the stone groaning, and a breath drawn in at the end. */
  orbCharging(secs: number): void {
    const s = this.synth(0.85);
    if (!s) return;
    // A sub that leans upward a little, as pressure does.
    s.tone("sine", 38, 46, 0.55, secs * 0.85, secs * 0.97, secs + 0.3);
    // A dark cluster, a semitone rubbing against its root, coming in one voice at a time and only swelling.
    for (const [f, k, at] of [[55, 0.12, 0], [58.3, 0.09, 1.5], [82.4, 0.07, 3], [87.3, 0.05, 4.2], [116.5, 0.03, 5.4]] as const) {
      s.tone("sawtooth", f, f * 1.012, k, secs - at - 0.3, secs - at - 0.1, secs - at + 0.35, 260 + f, at);
    }
    // Two tones a breath apart, beating slowly, faster as it fills.
    s.tone("sine", 110, 110, 0.06, secs * 0.6, secs * 0.95, secs + 0.2);
    s.tone("sine", 110.6, 113.5, 0.06, secs * 0.6, secs * 0.95, secs + 0.2);
    // The stone underneath, and air drawn in sharply just before it is done.
    s.hiss(180, 0.5, secs * 0.8, secs + 0.4);
    s.hiss(1400, 0.22, 1.1, 1.25, secs - 1.15);
  }

  /** Done: a blow felt in the chest, the floor dropping out under it, and a low chord of the deep that swells and
   *  hangs on: power, not a chime. */
  orbCharged(): void {
    const s = this.synth(1);
    if (!s) return;
    // The blow, and a sub that falls away under it.
    s.tone("sine", 120, 30, 1, 0.006, 0.15, 3.2);
    s.tone("sine", 52, 24, 0.9, 0.02, 1.2, 5.5);
    s.tone("triangle", 82, 41, 0.5, 0.004, 0.1, 1.6, 400);
    // A low open fifth, a little out of true, blooming after the blow and fading slowly.
    // Low and close together, a semitone in it: heavy, not bright.
    for (const [f, k, at] of [[36.7, 0.3, 0.15], [38.9, 0.16, 0.2], [55, 0.2, 0.25], [73.4, 0.12, 0.35], [77.8, 0.06, 0.5]] as const) {
      s.tone("sawtooth", f, f * 0.985, k, 0.9, 2.4, 6.5, 320, at);
      s.tone("sawtooth", f * 1.006, f * 0.99, k * 0.7, 1.1, 2.6, 6.5, 260, at + 0.05);
    }
    // Air shoved out of the way, and the stone groaning after.
    s.hiss(160, 1, 0.01, 2.6);
    s.hiss(900, 0.25, 0.005, 0.5);
    this.quake(0.6, 0.15);
    this.play("thunder", { volume: 0.85, rate: 0.45, lowpass: 700, force: true });
  }

  /** Not enough: the breath let out, the gathered cluster sagging down and away, a hollow knock in the stone. No blow. */
  orbFizzle(): void {
    const s = this.synth(0.8);
    if (!s) return;
    for (const [f, k, at] of [[116.5, 0.05, 0], [87.3, 0.07, 0.05], [82.4, 0.08, 0.1], [58.3, 0.1, 0.15], [55, 0.12, 0.2]] as const) {
      s.tone("sawtooth", f, f * 0.6, k, 0.02, 0.3, 2.6, 240 + f, at);
    }
    s.tone("sine", 46, 28, 0.45, 0.02, 0.4, 2.4);
    s.tone("sine", 140, 70, 0.25, 0.003, 0.05, 0.6);
    s.hiss(900, 0.2, 0.05, 1.6);
    s.hiss(180, 0.35, 0.02, 1.8);
  }

  /** The Orb taken back as it was: a dull knock of stone, nothing more. */
  orbTakenBack(): void {
    const s = this.synth(0.5);
    if (!s) return;
    s.tone("sine", 90, 55, 0.5, 0.004, 0.06, 0.7);
    s.hiss(300, 0.3, 0.005, 0.4);
  }

  /** The Orb taken up again, charged: a deep note that hangs on. */
  orbTakenCharged(): void {
    const s = this.synth(0.7);
    if (!s) return;
    s.tone("sine", 65.4, 65.4, 0.6, 0.05, 1.5, 4);
    s.tone("sine", 69.3, 69.3, 0.22, 0.3, 1.5, 4);
    s.hiss(200, 0.5, 0.02, 1.4);
  }

  /** A beam turned aside by the charged Orb: a great bell-like clang, and a ringing that shimmers away. */
  ward(power = 1): void {
    const s = this.synth(0.9 * power);
    if (!s) return;
    for (const [f, k] of [[196, 0.3], [293.7, 0.2], [392, 0.18], [587.3, 0.12], [880, 0.08], [1174.7, 0.05]] as const) s.tone("sine", f * 1.02, f, k, 0.003, 0.03, 3.5 + Math.random());
    s.tone("sine", 70, 35, 0.7, 0.005, 0.1, 1.5);
    s.hiss(9000, 0.3, 0.002, 0.6);
  }

  // ------------------------------------------------------------------ the end (game/finale.ts)

  /** The moon's lines are fetched as soon as it all begins, so that they come when they should. */
  preloadMoon(): void {
    if (this.ctx) for (let n = 0; n < 7; n++) void this.load(`moon/${n}.ogg`);
  }

  /** The moon comes nearer: a deep swell rising, and air rushing past. */
  moonNear(): void {
    const s = this.synth(0.95);
    if (!s) return;
    s.tone("sine", 28, 52, 0.8, 2.6, 3.2, 5);
    for (const [f, k] of [[41, 0.12], [43.6, 0.1], [61.7, 0.08], [82.4, 0.05]] as const) s.tone("sawtooth", f, f * 1.35, k, 2.8, 3.1, 5.5, 520);
    s.hiss(500, 0.35, 2.7, 4.2);
    s.hiss(2400, 0.08, 2.9, 3.6);
  }

  private hall?: ConvolverNode;
  /** The hills giving back what comes from far off: one long reverb, made once, that the far moons' beams all share. */
  private farHall(ctx: AudioContext): AudioNode {
    if (!this.hall) {
      this.hall = ctx.createConvolver();
      this.hall.buffer = this.impulse(5.5, 2.4, 0.15);
      const out = ctx.createGain();
      out.gain.value = 1.1;
      this.hall.connect(out).connect(this.buses.sfx);
    }
    return this.hall;
  }

  /** A beam from its eyes: a screaming, crackling blast through something torn, and a deep blow under it. `far`, 0 to
   *  1: from another tower, heard through a lot of air: dull, faint, and mostly the hills giving it back; `az` the way
   *  to it (the sky's azimuth), to hear it from that side. */
  moonBeam(far = -1, at = 0, az?: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noise) return;
    const away = far >= 0, t = ctx.currentTime + at;
    const mix = ctx.createGain(), torn = ctx.createWaveShaper(), air = ctx.createBiquadFilter(), level = ctx.createGain(), side = ctx.createStereoPanner();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const v = (i / 511.5) - 1; curve[i] = Math.tanh(v * 9) * 0.9 + Math.sign(v) * 0.1 * Math.abs(v) ** 0.3; }
    torn.curve = curve;
    // Far off, nobody hears the edge oversampling smooths away; and a dozen of them at once is a lot of work.
    torn.oversample = away ? "none" : "4x";
    air.type = "lowpass";
    air.frequency.value = away ? 1500 - 1100 * far : 14000;
    air.Q.value = 0.4;
    level.gain.value = away ? (0.55 - 0.4 * far) : 0.95;
    const l = this.listener;
    side.pan.value = az !== undefined && l ? Math.max(-0.9, Math.min(0.9, Math.sin(az) * l.dirX - Math.cos(az) * l.dirY)) : 0;
    mix.connect(torn).connect(air).connect(level).connect(side);
    if (away) {
      // Far off: a little of it straight, the rest from all round, long after.
      // All of them through the one hall: a long reverb each, all ringing at once, is more than the audio thread can do.
      const dry = ctx.createGain(), wet = ctx.createGain();
      dry.gain.value = 0.35;
      wet.gain.value = 0.6 + 0.6 * far;
      side.connect(dry).connect(this.buses.sfx);
      side.connect(wet).connect(this.farHall(ctx));
    } else {
      side.connect(this.buses.sfx);
      side.connect(this.reverbSend);
    }
    const end = t + (away ? 2.2 : 1.6);
    const env = (g: GainNode, peak: number, rise: number, fall: number, from = t) => {
      g.gain.setValueAtTime(0.0001, from);
      g.gain.exponentialRampToValueAtTime(peak, from + rise);
      g.gain.exponentialRampToValueAtTime(0.0001, from + rise + fall);
    };
    const osc = (type: OscillatorType, f0: number, f1: number, secs: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + secs);
      o.start(t);
      o.stop(end);
      return o;
    };
    // The body of it: two saws a little apart, torn by a low wobble, falling.
    const body = ctx.createGain(), wob = ctx.createGain();
    env(body, 0.7, 0.006, 1.1);
    wob.gain.value = 0;
    const lfo = osc("square", 55, 31, 1.2), depth = ctx.createGain();
    depth.gain.value = 1;
    lfo.connect(depth).connect(wob.gain);
    osc("sawtooth", 240, 52, 1.0).connect(wob);
    osc("sawtooth", 251, 55, 1.0).connect(wob);
    wob.connect(body).connect(mix);
    // A scream falling from high up.
    const scream = ctx.createGain();
    env(scream, 0.32, 0.004, 0.55);
    osc("square", 3400, 210, 0.55).connect(scream).connect(mix);
    osc("sawtooth", 2900, 160, 0.6).connect(scream);
    // Sizzle: noise through a band sweeping down, chopped fast.
    const fizz = ctx.createBufferSource(), band = ctx.createBiquadFilter(), chop = ctx.createGain(), fz = ctx.createGain();
    fizz.buffer = this.noise;
    fizz.loop = true;
    band.type = "bandpass";
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(7000, t);
    band.frequency.exponentialRampToValueAtTime(700, t + 0.9);
    chop.gain.value = 0.5;
    osc("square", 47, 23, 1.0).connect(chop.gain);
    env(fz, 0.9, 0.003, 0.95);
    fizz.connect(band).connect(chop).connect(fz).connect(mix);
    fizz.start(t);
    fizz.stop(end);
    // The blow, clean of the tearing, felt more than heard.
    const boom = ctx.createGain();
    env(boom, away ? 0.6 : 1.1, 0.008, away ? 1.8 : 1.3);
    osc("sine", 110, 26, 1.2).connect(boom);
    boom.connect(away ? air : level);
  }

  /** What the moon says, in its whisper, and the open air giving it back again and again. */
  moonSays(n: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    void this.load(`moon/${n}.ogg`).then((buf) => {
      if (!buf || !this.ctx) return;
      const src = ctx.createBufferSource(), dry = ctx.createGain(), delay = ctx.createDelay(2), back = ctx.createGain(), dull = ctx.createBiquadFilter(), wet = ctx.createGain();
      const hall = ctx.createConvolver(), far = ctx.createGain();
      src.buffer = buf;
      dry.gain.value = 1.25;
      delay.delayTime.value = 0.43;
      back.gain.value = 0.45;
      dull.type = "lowpass";
      dull.frequency.value = 2400;
      wet.gain.value = 0.6;
      hall.buffer = this.impulse(4.8, 2.1, 0.3);
      far.gain.value = 0.7;
      src.connect(dry).connect(this.buses.sfx);
      src.connect(delay);
      delay.connect(dull).connect(back).connect(delay);
      dull.connect(wet).connect(this.buses.sfx);
      src.connect(hall).connect(far).connect(this.buses.sfx);
      src.start();
    });
  }

  /** After the last beam: the world goes quiet. `false`: back again. */
  hush(on: boolean): void {
    if (!this.ctx) return;
    this.buses.amb.gain.setTargetAtTime(on ? 0 : 0.55, this.ctx.currentTime, on ? 0.08 : 1);
  }

  /** The dungeon shakes, `power` 0 to 1: a long low rumble, rising and falling, with stone grinding in it. */
  quake(power: number, at = 0): void {
    const s = this.synth(0.55 + power * 0.5);
    if (!s) return;
    const secs = 2.5 + power * 2.5;
    s.hiss(90, 0.9, secs * 0.35, secs, at);
    s.hiss(300, 0.25, secs * 0.4, secs * 0.8, at + 0.2);
    s.tone("sine", 38, 28, 0.6, secs * 0.3, secs * 0.5, secs, undefined, at);
    s.tone("triangle", 52, 41, 0.18, secs * 0.4, secs * 0.5, secs, 160, at);
    for (let i = 0; i < 2 + Math.round(power * 3); i++) setTimeout(() => this.play("step_rock", { volume: 0.25 + power * 0.3, rate: 0.4 + Math.random() * 0.2 }), (at + 0.4 + Math.random() * secs * 0.7) * 1000);
  }

  stinger(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noise) return;
    const t = ctx.currentTime, out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(this.buses.sfx);
    out.connect(this.reverbSend);
    const voice = (type: OscillatorType, from: number, to: number, peak: number, rise: number, hold: number, end: number, cutoff?: number) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(to, t + end);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + rise);
      g.gain.setValueAtTime(peak, t + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t + end);
      if (cutoff) {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.setValueAtTime(cutoff, t);
        f.frequency.exponentialRampToValueAtTime(cutoff * 0.35, t + end);
        o.connect(f).connect(g);
      } else o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + end + 0.05);
    };
    // The blow: a sine falling away under everything.
    voice("sine", 72, 30, 0.9, 0.015, 0.25, 4.5);
    voice("sine", 36, 26, 0.6, 0.03, 0.4, 5);
    // The discord: a minor second and a tritone, low and muffled, swelling a little after the blow, sagging as they fade.
    voice("sawtooth", 55, 51, 0.16, 0.5, 1.2, 5.5, 320);
    voice("sawtooth", 58.3, 53.5, 0.13, 0.6, 1.3, 5.5, 300);
    voice("sawtooth", 77.8, 71, 0.09, 0.8, 1.4, 5.2, 260);
    // A thud of air at the start.
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    f.type = "lowpass";
    f.frequency.value = 160;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.7, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + 1.3);
  }

  explosion(x: number, y: number, size = 1): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(2400, t);
    f.frequency.exponentialRampToValueAtTime(120, t + 1.1);
    const g = this.synthOut(x, y, 1.2);
    g.gain.setValueAtTime(0.9 * Math.min(1.5, size), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1);
    src.connect(f).connect(g);
    src.start(t);
    src.stop(t + 1.4);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.5);
    const og = this.synthOut(x, y, 1.2);
    og.gain.setValueAtTime(0.5, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(og);
    o.start(t);
    o.stop(t + 0.65);
  }

  private heartbeat(strength: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const [dt, amp] of [[0, 1], [0.22, 0.7]] as const) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(65, t + dt);
      o.frequency.exponentialRampToValueAtTime(40, t + dt + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + dt);
      g.gain.linearRampToValueAtTime(0.6 * amp * strength, t + dt + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.16);
      o.connect(g).connect(this.buses.ui);
      o.start(t + dt);
      o.stop(t + dt + 0.2);
    }
  }

  // ---------------------------------------------------------------------
  // Ambience
  // ---------------------------------------------------------------------

  /** The sort of ambience from now on. What is playing fades; `stretch` plays the rest. */
  setAmbience(event: string): void {
    if (this.ambEvent === event) return;
    this.ambEvent = event;
    this.ambIn = 1 + Math.random() * 3;
    const old = this.ambTrack, t = this.ctx?.currentTime ?? 0;
    this.ambTrack = null;
    if (!old) return;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setTargetAtTime(0, t, 0.8);
    old.src.stop(t + 4);
  }

  /**
   * One stretch of ambience, with quiet after it. Most clips are low and only seconds long, and would be a drone in a loop:
   * each time it is another one, at another pitch, from another side. Returns its length in seconds.
   */
  private stretch(buf: AudioBuffer): number {
    const ctx = this.ctx!, t = ctx.currentTime, rr = (a: number, b: number) => a + Math.random() * (b - a);
    const src = ctx.createBufferSource(), gain = ctx.createGain(), side = ctx.createStereoPanner(), long = buf.duration > 10;
    src.buffer = buf;
    const rate = (src.playbackRate.value = long ? rr(0.92, 1.12) : rr(0.8, 1.5));
    const whole = buf.duration / rate, secs = long ? Math.min(whole, rr(12, 22)) : whole, fade = long ? 4 : secs * 0.3, loud = rr(0.4, 0.75);
    side.pan.value = rr(-0.6, 0.6);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(loud, t + fade);
    gain.gain.setValueAtTime(loud, t + secs - fade);
    gain.gain.linearRampToValueAtTime(0, t + secs);
    src.connect(gain).connect(side).connect(this.theme.filter);
    src.start(t, long ? Math.random() * Math.max(0, buf.duration - secs * rate) : 0);
    src.stop(t + secs);
    const track = (this.ambTrack = { src, gain });
    src.onended = () => { if (this.ambTrack === track) this.ambTrack = null; };
    return secs;
  }

  private nextStretch(): void {
    const all = this.loops[this.ambEvent], event = this.ambEvent;
    if (!all?.length) { this.ambIn = 1; return; }
    const files = all.length > 1 ? all.filter((f) => f !== this.ambLast) : all, file = (this.ambLast = files[Math.floor(Math.random() * files.length)]);
    this.ambIn = 30;
    void this.load(file).then((buf) => {
      if (buf && this.ambEvent === event) this.ambIn = this.stretch(buf) + 7 + Math.random() * 16;
    });
  }

  /** Per-frame upkeep: random drips, rumbles, heartbeat. */
  update(dt: number, opts: { drips: boolean; rumble: boolean; dripSpot: () => [number, number] | undefined }): void {
    if (!this.ctx || this.muted) return;
    if ((this.ambIn -= dt) <= 0) this.nextStretch();
    if (opts.drips) {
      this.dripTimer -= dt;
      if (this.dripTimer <= 0) {
        this.dripTimer = 1.5 + Math.random() * 6;
        const p = opts.dripSpot();
        if (p) {
          this.drip(p[0], p[1]);
          if (Math.random() < 0.35) setTimeout(() => this.drip(p[0], p[1]), 120 + Math.random() * 250);
        }
      }
    }
    if (opts.rumble) {
      this.rumbleTimer -= dt;
      if (this.rumbleTimer <= 0) {
        this.rumbleTimer = 70 + Math.random() * 110;
        this.rumble();
      }
    }
    if (this.lowHealth > 0) {
      this.heartTimer -= dt;
      if (this.heartTimer <= 0) {
        this.heartTimer = 1.1 - this.lowHealth * 0.45;
        this.heartbeat(0.5 + this.lowHealth * 0.5);
      }
    }
  }
}

export const SOUND = new SoundSystem();
