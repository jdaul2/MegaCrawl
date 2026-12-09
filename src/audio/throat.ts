// A voice on its way to your ear: from its side, weaker with what is in between, with the room's echo and the far wall's answer.
import { type Way, reverberation } from "./acoustics";
import { SOUND } from "./sound";

export class Throat {
  /** When it was last moved. */
  at = 0;
  /** What stands in the way takes from the high and the low tones; then straight to you, into the room, and back off its far wall. */
  protected below: BiquadFilterNode;
  private below2: BiquadFilterNode;
  private above: BiquadFilterNode;
  private dry: GainNode;
  private pan: PannerNode;
  /** Further to its side than it would be in nature. */
  private aside: StereoPannerNode;
  private wet: GainNode[];
  private wall: DelayNode;
  private bounce: GainNode;
  private again: GainNode;

  constructor(protected ctx: AudioContext) {
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; }, filter = (type: BiquadFilterType, hz: number, q = 0.6) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; return f; };
    this.below = filter("lowpass", 16000);
    this.below2 = filter("lowpass", 16000);
    this.above = filter("highpass", 10);
    this.dry = gain();
    this.pan = SOUND.direction(0, 0, 1.6);
    this.aside = ctx.createStereoPanner();
    this.below.connect(this.below2).connect(this.above).connect(this.dry).connect(this.pan).connect(this.aside);
    SOUND.intoVoices(this.aside);
    this.wet = SOUND.echoes.map((e) => { const g = gain(); this.above.connect(g).connect(e); return g; });
    // Stone gives back less of the high tones.
    this.wall = ctx.createDelay(0.5);
    const dull = filter("lowpass", 2600);
    this.bounce = gain();
    this.again = gain(0.3);
    this.above.connect(this.wall);
    this.wall.connect(dull).connect(this.bounce);
    dull.connect(this.again).connect(this.wall);
    SOUND.intoVoices(this.bounce);
  }

  /** `aside`: -1 (left) to 1. `open`: 0 to 1, how much of the room is sky; `height`: of the ceiling, in metres. */
  place(h: Omit<Way, "far">, volume: number, where: { x: number; y: number }, open: number, height: number, aside = 0): void {
    const t = this.ctx.currentTime, fresh = performance.now() - this.at > 600, set = (p: AudioParam, v: number) => { if (fresh) { p.cancelScheduledValues(t); p.setValueAtTime(v, t); } else p.setTargetAtTime(v, t, 0.06); };
    const top = Math.min(this.ctx.sampleRate / 2 - 100, Math.max(120, h.below));
    set(this.below.frequency, top);
    set(this.below2.frequency, Math.min(this.ctx.sampleRate / 2 - 100, top * 1.4));
    set(this.above.frequency, Math.max(10, h.above));
    set(this.dry.gain, h.loud * volume);
    set(this.aside.pan, aside);
    set(this.pan.positionX, where.x);
    set(this.pan.positionZ, where.y);
    // Near somebody you hear them, far away in a hall mostly the hall.
    const echo = h.echo * (1 - open) * volume, room = echo * h.loud ** 0.55, secs = reverberation(h.room, height), long = Math.max(0, Math.min(2, secs < 1.1 ? secs / 1.1 : 1 + (secs - 1.1) / 1.3));
    this.wet.forEach((w, i) => set(w.gain, room * Math.max(0, 1 - Math.abs(long - i)) * 1.3));
    // There and back again; below a twentieth of a second the ear takes it for the same sound.
    const back = (h.room * 4) / 343;
    set(this.wall.delayTime, Math.min(0.45, back * 1.6));
    set(this.bounce.gain, room * 0.5 * Math.max(0, Math.min(1, (back * 1.6 - 0.05) / 0.06)));
    this.at = performance.now();
  }

  /** Where the voice goes in. */
  get input(): AudioNode { return this.below; }

  close(): void { for (const n of [this.pan, this.aside, this.above, this.wall, this.again, this.bounce, ...this.wet]) n.disconnect(); }
}
