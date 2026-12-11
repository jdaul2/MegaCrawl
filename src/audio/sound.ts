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
  private fused?: { comp: DynamicsCompressorNode; even: DynamicsCompressorNode; thin: BiquadFilterNode };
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
    this.master.connect(ctx.destination);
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
    ctx.listener.positionY.value = 1.6;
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
    if (old) { this.mix.disconnect(); (this.voices as GainNode).disconnect(); this.reverbSend.disconnect(); for (const n of [old.comp, old.even, old.thin]) n.disconnect(); }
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
    this.fused = { comp, even, thin };
  }

  /**
   * A single sample that isn't a number, from anywhere, stays in a compressor or a filter for good, and from then on
   * nothing is heard at all. Should that happen, they are made again.
   */
  private watch(): void {
    const ctx = this.ctx!, a = ctx.createAnalyser(), buf = new Float32Array(256);
    a.fftSize = 256;
    this.master.connect(a);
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
    const L = ctx.listener;
    const t = ctx.currentTime;
    L.positionX.setTargetAtTime(l.x, t, 0.02);
    L.positionZ.setTargetAtTime(l.y, t, 0.02);
    L.forwardX.setTargetAtTime(l.dirX, t, 0.02);
    L.forwardY.setTargetAtTime(0, t, 0.02);
    L.forwardZ.setTargetAtTime(l.dirY, t, 0.02);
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
