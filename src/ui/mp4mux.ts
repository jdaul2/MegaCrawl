// The smallest MP4 file the video of a replay needs: one H.264 or H.265 picture track, frames of one length, and an AAC sound track
// if there is sound. ui/mp4.ts fills it with what the browser's encoders (WebCodecs) give out, as fast as it can be drawn.
// Laid out as ftyp, moov, mdat, so a player can begin before it has read it all; 64-bit sizes, so it may pass 4 GB.

/** The sound of a video, packed as AAC by the browser's encoder: the pieces as they came, and what a player needs to know. */
export class Mp4Sound {
  samples: Uint8Array[] = [];
  /** Microseconds from the start, and how long each lasts. */
  times: number[] = [];
  lasts: number[] = [];
  /** The AudioSpecificConfig. */
  config?: Uint8Array;

  constructor(readonly rate: number, readonly channels: number, readonly bps: number) {}

  add(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata): void {
    const d = meta?.decoderConfig?.description;
    if (d && !this.config) this.config = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.samples.push(data);
    this.times.push(chunk.timestamp);
    this.lasts.push(chunk.duration ?? 0);
  }

  /** How long each piece lasts, in samples of the sound. */
  durations(): number[] {
    const at = (us: number) => Math.round(us * this.rate / 1e6), n = this.samples.length;
    return this.times.map((t, i) => i + 1 < n ? Math.max(1, at(this.times[i + 1]) - at(t)) : Math.max(1, at(this.lasts[i]) || 1024));
  }
}

export class Mp4Mux {
  private samples: Uint8Array[] = [];
  private keys: number[] = [];
  /** The encoder's avcC or hvcC: what a player needs to know about the stream. */
  private avcC?: Uint8Array;

  /** `fps` frames a second, each sample one frame. */
  constructor(private width: number, private height: number, private fps: number, private codec: "avc" | "hevc" = "avc", private sound?: Mp4Sound) {}

  get frames(): number { return this.samples.length; }

  add(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void {
    const d = meta?.decoderConfig?.description;
    if (d && !this.avcC) this.avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.samples.push(data);
    if (chunk.type === "key") this.keys.push(this.samples.length);
  }

  /** The finished file. */
  finish(): Blob {
    if (!this.avcC || !this.samples.length) throw new Error("the encoder gave out no picture");
    const a = this.sound?.samples.length && this.sound.config ? this.sound : undefined;
    // No sound past the end of the picture: a player would hold its last frame while the sound went on.
    if (a) {
      const end = this.samples.length * 1e6 / this.fps, past = a.times.findIndex((t) => t >= end);
      if (past > 0) a.samples.length = a.times.length = a.lasts.length = past;
    }
    const ftyp = box("ftyp", str("isom"), u32(0x200), str("isom"), str("iso2"), str(this.codec === "hevc" ? "hvc1" : "avc1"), str("mp41"));
    // moov's size does not depend on where the samples are, so it can be made once to measure, and again to place them.
    const moov = (at: number) => this.moov(at, a);
    const mdatHead = 16;
    const first = ftyp.length + moov(0).length + mdatHead;
    const all = a ? [...this.samples, ...a.samples] : this.samples;
    const total = all.reduce((n, s) => n + s.length, 0);
    const mdat = new Uint8Array(mdatHead);
    const v = new DataView(mdat.buffer);
    v.setUint32(0, 1);
    mdat.set(str("mdat"), 4);
    v.setBigUint64(8, BigInt(mdatHead + total));
    return new Blob([ftyp, moov(first), mdat, ...all] as BlobPart[], { type: "video/mp4" });
  }

  /** The picture's samples first in the file, from `first`, then the sound's. */
  private moov(first: number, a?: Mp4Sound): Uint8Array {
    const n = this.samples.length, { width: w, height: h, fps } = this;
    const ms = Math.round(n * 1000 / fps);
    const durs = a?.durations() ?? [], aTotal = durs.reduce((x, d) => x + d, 0), aMs = a ? Math.round(aTotal * 1000 / a.rate) : 0;
    const matrix = cat(u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000));
    const mvhd = full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(Math.max(ms, aMs)), u32(0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(a ? 3 : 2));
    const tkhd = full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(ms), zeros(8), u16(0), u16(0), u16(0), u16(0), matrix, u32(w << 16), u32(h << 16));
    const mdhd = full("mdhd", 0, 0, u32(0), u32(0), u32(fps), u32(n), u16(0x55c4), u16(0));
    const hdlr = full("hdlr", 0, 0, u32(0), str("vide"), zeros(12), str("VideoHandler\0"));
    const vmhd = full("vmhd", 0, 1, u16(0), zeros(6));
    const dinf = box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1)));
    const [entry, config] = this.codec === "hevc" ? ["hvc1", "hvcC"] : ["avc1", "avcC"];
    const avc1 = box(entry, zeros(6), u16(1), u16(0), u16(0), zeros(12), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), box(config, this.avcC!));
    const stsd = full("stsd", 0, 0, u32(1), avc1);
    const stts = full("stts", 0, 0, u32(1), u32(n), u32(1));
    const stss = full("stss", 0, 0, u32(this.keys.length), ...this.keys.map(u32));
    const stsz = full("stsz", 0, 0, u32(0), u32(n), ...this.samples.map((s) => u32(s.length)));
    const stsc = full("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1));
    const offsets = new Uint8Array(n * 8), ov = new DataView(offsets.buffer);
    let at = first;
    this.samples.forEach((s, i) => { ov.setBigUint64(i * 8, BigInt(at)); at += s.length; });
    const co64 = full("co64", 0, 0, u32(n), offsets);
    const stbl = box("stbl", stsd, stts, stss, stsz, stsc, co64);
    const trak = box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", vmhd, dinf, stbl)));
    if (!a) return box("moov", mvhd, trak);
    return box("moov", mvhd, trak, this.soundTrak(a, durs, aTotal, aMs, at, matrix, dinf));
  }

  /** The sound's track: AAC, its pieces one after another from `at`. */
  private soundTrak(a: Mp4Sound, durs: number[], total: number, ms: number, at: number, matrix: Uint8Array, dinf: Uint8Array): Uint8Array {
    const n = a.samples.length;
    const tkhd = full("tkhd", 0, 3, u32(0), u32(0), u32(2), u32(0), u32(ms), zeros(8), u16(0), u16(1), u16(0x100), u16(0), matrix, u32(0), u32(0));
    const mdhd = full("mdhd", 0, 0, u32(0), u32(0), u32(a.rate), u32(total), u16(0x55c4), u16(0));
    const hdlr = full("hdlr", 0, 0, u32(0), str("soun"), zeros(12), str("SoundHandler\0"));
    const smhd = full("smhd", 0, 0, u16(0), u16(0));
    const es = desc(3, u16(2), new Uint8Array([0]),
      desc(4, new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(a.bps), u32(a.bps), desc(5, a.config!)),
      desc(6, new Uint8Array([2])));
    const mp4a = box("mp4a", zeros(6), u16(1), zeros(8), u16(a.channels), u16(16), u16(0), u16(0), u32(a.rate * 65536), full("esds", 0, 0, es));
    const stsd = full("stsd", 0, 0, u32(1), mp4a);
    // Pieces of the same length together.
    const runs: [number, number][] = [];
    for (const d of durs) { const r = runs[runs.length - 1]; if (r && r[1] === d) r[0]++; else runs.push([1, d]); }
    const stts = full("stts", 0, 0, u32(runs.length), ...runs.flatMap(([c, d]) => [u32(c), u32(d)]));
    const stsz = full("stsz", 0, 0, u32(0), u32(n), ...a.samples.map((s) => u32(s.length)));
    const stsc = full("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1));
    const offsets = new Uint8Array(n * 8), ov = new DataView(offsets.buffer);
    a.samples.forEach((s, i) => { ov.setBigUint64(i * 8, BigInt(at)); at += s.length; });
    const co64 = full("co64", 0, 0, u32(n), offsets);
    const stbl = box("stbl", stsd, stts, stsz, stsc, co64);
    return box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", smhd, dinf, stbl)));
  }
}

function cat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = cat(...parts), out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set(str(type), 4);
  out.set(body, 8);
  return out;
}
/** An MPEG-4 descriptor: its tag, its length in four bytes of seven bits, and what is in it. */
function desc(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const body = cat(...parts), n = body.length;
  return cat(new Uint8Array([tag, 0x80 | ((n >> 21) & 0x7f), 0x80 | ((n >> 14) & 0x7f), 0x80 | ((n >> 7) & 0x7f), n & 0x7f]), body);
}
const full = (type: string, version: number, flags: number, ...parts: Uint8Array[]) => box(type, u32((version << 24) | flags), ...parts);
function u32(n: number): Uint8Array { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0); return b; }
function u16(n: number): Uint8Array { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n & 0xffff); return b; }
const zeros = (n: number) => new Uint8Array(n);
const str = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
