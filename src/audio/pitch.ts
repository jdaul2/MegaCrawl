// Makes a voice that of a smaller or larger body: higher or deeper, as fast as before. The throat changes with it, so a troll
// doesn't sound like a person who speaks low but like somebody bigger.

/** By species; everybody else speaks as they are. */
const VOICE: Record<string, number> = {
  SP_SPRIGGAN: 1.48, SP_FELID: 1.4, SP_KOBOLD: 1.25, SP_COGLIN: 1.16, SP_POLTERGEIST: 1.08, SP_DEEP_ELF: 1.05,
  SP_MOUNTAIN_DWARF: 0.92, SP_BARACHI: 0.92, SP_BASE_DRACONIAN: 0.88, SP_GARGOYLE: 0.85, SP_MINOTAUR: 0.86, SP_NAGA: 0.86, SP_ARMATAUR: 0.84, SP_ONI: 0.76, SP_TROLL: 0.7,
};
export const voiceOf = (species: string): number => VOICE[species] ?? 1;

/** At 48 kHz: a window of sound (a power of two), how near and how far behind the reader may be, and the length of a seam. */
const SIZE = 8192, NEAR = 300, FAR = 1900, SEAM = 320, LOOK = 384, LEAST = 420;

/**
 * Reads the sound faster or slower than it comes in. When the reader gets too close or falls too far behind, it jumps to where
 * the sound looks the same as here, which in a voice is some whole number of beats away, and the seam can't be heard.
 */
export class PitchShift {
  private buf = new Float32Array(SIZE);
  private w = 0;
  private r = -(NEAR + FAR) / 2;
  private old = 0;
  private seam = 0;

  constructor(public ratio: number) {}

  private at(p: number): number {
    const i = Math.floor(p), f = p - i, a = this.buf[i & (SIZE - 1)], b = this.buf[(i + 1) & (SIZE - 1)];
    return a + (b - a) * f;
  }

  process(x: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
    const k = this.ratio;
    if (k === 1) return x;
    const out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
      this.buf[this.w & (SIZE - 1)] = x[i];
      this.w++;
      if (!this.seam) {
        const behind = this.w - this.r;
        if (behind < NEAR) this.jump(-1);
        else if (behind > FAR) this.jump(1);
      }
      let v = this.at(this.r);
      if (this.seam) {
        const f = this.seam / SEAM;
        v = v * (1 - f) + this.at(this.old) * f;
        this.old += k;
        this.seam--;
      }
      this.r += k;
      out[i] = v;
    }
    return out;
  }

  private jump(dir: 1 | -1): void {
    let best = 0, to = this.r + dir * 900;
    for (let d = LEAST; d <= FAR - NEAR - 160; d += 2) {
      const p = this.r + dir * d;
      let ab = 0, bb = 1e-9;
      for (let j = 0; j < LOOK; j += 6) {
        const a = this.buf[(Math.floor(this.r) - j) & (SIZE - 1)], b = this.buf[(Math.floor(p) - j) & (SIZE - 1)];
        ab += a * b;
        bb += b * b;
      }
      const s = ab / Math.sqrt(bb);
      if (s > best) { best = s; to = p; }
    }
    this.old = this.r;
    this.r = to;
    this.seam = SEAM;
  }
}
