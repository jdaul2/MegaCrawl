// A replay made into an MP4 video (/mp4, and the Replays screen of the main menu). It is played again from the start time to the
// end time, as it was, onto a canvas of the size asked for that nobody sees. Each frame is drawn a frame's time after the last and
// given to the browser's encoder (WebCodecs) as soon as it is, and ui/mp4mux.ts makes the file: as fast as the computer can draw,
// and never a frame missed however long one takes. The game's sound can only be had live, so with sound the stretch is first
// played through once in real time with nothing drawn, its sound packed as AAC as it is heard, timed by the sound's own clock;
// then the picture is drawn as without, and the sound put with it. Where the browser can't pack AAC, what is drawn and heard is
// recorded as it plays (MediaRecorder), a frame lost when one takes too long. Either way the main menu stays on the screen.
// The panels around the view (health, the log, the map) are the page's own and not on the canvas: asked for, ui/videohud.ts draws
// them onto each frame as well.
import { AudioDirector } from "../audio/director";
import { SOUND } from "../audio/sound";
import { type DemoRecord, Replayer, getDemo, readDemo, timeText } from "../net/demo";
import type { NetGame } from "../net/mirror";
import { Renderer } from "../render/renderer";
import { Mp4Mux, Mp4Sound } from "./mp4mux";
import { VideoHud } from "./videohud";

export interface Mp4Settings {
  id: string;
  width: number;
  height: number;
  fps: 30 | 60;
  /** H.265 only without sound, made by the encoder. */
  codec: "avc" | "hevc";
  /** Bits a second of the picture. */
  videoBps: number;
  /** Bits a second of the sound; 0: no sound. */
  audioBps: number;
  /** Seconds into the recording. */
  from: number;
  to: number;
  /** The HUD drawn over the dungeon too. */
  hud: boolean;
}

export const RESOLUTIONS: [number, number, string][] = [[1280, 720, "720p (1280 x 720)"], [1920, 1080, "1080p (1920 x 1080)"], [2560, 1440, "1440p (2560 x 1440)"], [3840, 2160, "4K (3840 x 2160)"]];
/** Megabits a second of the picture at 1080p and 30 frames a second; more for more pixels and frames. */
export const QUALITIES: [number, string][] = [[3, "Small"], [5, "Good"], [10, "High"], [20, "Very high"]];
export const CODECS: ["avc" | "hevc", string][] = [["avc", "H.264: plays everywhere"], ["hevc", "H.265: about 40% smaller, for newer players and editors"]];
export const AUDIO: [number, string][] = [[192_000, "192 kbps"], [128_000, "128 kbps"], [320_000, "320 kbps"]];

export const videoBps = (q: number, width: number, height: number, fps: number, codec: "avc" | "hevc" = "avc") =>
  Math.round(q * 1e6 * (width * height) / (1920 * 1080) * (fps === 60 ? 1.5 : 1) * (codec === "hevc" ? 0.6 : 1));
/** About how big the file will be, in bytes. */
export const mp4Bytes = (videoBps: number, audioBps: number, secs: number) => Math.round((videoBps + audioBps) * secs / 8 + secs * 2000);

/** Main profile, levels 5.1, 5.0, 4.1. */
const HEVC = ["hvc1.1.6.L153.B0", "hvc1.1.6.L150.B0", "hvc1.1.6.L123.B0"];
let hevc: Promise<boolean> | undefined;
/** Whether the encoder here makes H.265 at 1080p; asked once. */
export function hevcOk(): Promise<boolean> {
  hevc ??= typeof VideoEncoder === "undefined" ? Promise.resolve(false)
    : VideoEncoder.isConfigSupported({ codec: HEVC[0], width: 1920, height: 1080, bitrate: 5e6, framerate: 60, hevc: { format: "hevc" } } as VideoEncoderConfig).then((r) => !!r.supported, () => false);
  return hevc;
}

/** The kind of MP4 this browser can record, with sound or without; undefined if it can't record MP4 at all. */
export function mp4Type(sound: boolean): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const kinds = sound
    ? ['video/mp4;codecs="avc1.640033,mp4a.40.2"', 'video/mp4;codecs="avc1.42E034,mp4a.40.2"', 'video/mp4;codecs="avc1,mp4a.40.2"', 'video/mp4;codecs="avc1.640033,opus"', 'video/mp4;codecs="avc1,opus"', "video/mp4"]
    : ['video/mp4;codecs="avc1.640033"', 'video/mp4;codecs="avc1.42E034"', 'video/mp4;codecs="avc1"', "video/mp4"];
  return kinds.find((k) => MediaRecorder.isTypeSupported(k));
}
/** Whether this browser can make the video: without sound by the encoder, or else as with sound. */
export const canMp4 = (sound: boolean) => sound ? (typeof AudioEncoder !== "undefined" && typeof VideoEncoder !== "undefined") || !!mp4Type(true) : typeof VideoEncoder !== "undefined" || !!mp4Type(false);
export const CANT_MP4 = "This browser can't make MP4 videos. Chrome and Edge can, from version 126, as can the desktop version of the game.";

export type Mp4State = "preparing" | "recording" | "saving" | "done" | "failed" | "cancelled";

let aac: Promise<boolean> | undefined;
/** Whether the browser packs sound as AAC, and so can make a video with sound frame by frame; asked once. */
export function aacOk(): Promise<boolean> {
  aac ??= typeof AudioEncoder === "undefined" || typeof VideoEncoder === "undefined" || typeof AudioWorkletNode === "undefined" ? Promise.resolve(false)
    : AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 }).then((r) => !!r.supported, () => false);
  return aac;
}

/** Takes what reaches it, in pieces of a twentieth of a second or so, to the page; silence where nothing does. */
const TAP = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.l = []; this.r = []; this.n = 0; this.port.onmessage = () => { this.send(); this.port.postMessage("flushed"); }; }
  send() {
    if (!this.n) return;
    const L = new Float32Array(this.n), R = new Float32Array(this.n);
    let o = 0;
    for (let k = 0; k < this.l.length; k++) { L.set(this.l[k], o); R.set(this.r[k], o); o += this.l[k].length; }
    this.port.postMessage([L, R], [L.buffer, R.buffer]);
    this.l = []; this.r = []; this.n = 0;
  }
  process(inputs) {
    const i = inputs[0], l = i && i[0] ? i[0].slice() : new Float32Array(128);
    this.l.push(l); this.r.push(i && i[1] ? i[1].slice() : l.slice());
    this.n += l.length;
    if (this.n >= 2048) this.send();
    return true;
  }
}
registerProcessor("megacrawl-tap", Tap);`;
const tapsLoaded = new WeakMap<BaseAudioContext, Promise<void>>();
async function tapNode(ctx: AudioContext): Promise<AudioWorkletNode> {
  let p = tapsLoaded.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    tapsLoaded.set(ctx, p);
  }
  await p;
  return new AudioWorkletNode(ctx, "megacrawl-tap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers" });
}

/** One video being made. Only one at a time. */
export class Mp4Job {
  state: Mp4State = "preparing";
  /** 0 to 1. */
  progress = 0;
  /** What went wrong, or the name of the file made. */
  note = "";
  title = "";
  /** What it is doing now, when made in two goes: the sound first, then the picture. */
  stage: "" | "sound" | "picture" = "";
  /** The game's sound goes to the video now, not out of the speakers: whatever else is playing should wait. */
  hearing = false;
  onChange?: () => void;
  private cancelled = false;
  private stopNow?: () => void;

  constructor(readonly s: Mp4Settings) {}

  get busy(): boolean { return this.state === "preparing" || this.state === "recording" || this.state === "saving"; }

  /** Until its sound has all been heard: the game's own sound should wait. */
  get needsSound(): boolean { return this.busy && this.s.audioBps > 0 && this.stage !== "picture"; }

  /** How it is going, in words. */
  get what(): string {
    const pct = `${Math.round(this.progress * 100)}%`;
    return { preparing: "Getting ready", recording: this.stage === "sound" ? `Sound: ${pct}` : this.stage === "picture" ? `Picture: ${pct}` : pct, saving: "Saving", done: `Saved as ${this.note}`, failed: `It couldn't be made: ${this.note}`, cancelled: "Cancelled" }[this.state];
  }

  cancel(): void {
    if (!this.busy) return;
    this.cancelled = true;
    this.stopNow?.();
  }

  private set(state: Mp4State, note = this.note): void { this.state = state; this.note = note; this.onChange?.(); }

  async run(): Promise<void> {
    const s = this.s;
    let renderer: Renderer | undefined, audio: AudioDirector | undefined, canvas: HTMLCanvasElement | undefined, framed: HTMLCanvasElement | undefined, raf = 0;
    const tidy = () => {
      cancelAnimationFrame(raf);
      audio?.stop();
      audio = undefined;
      if (this.hearing) { SOUND.capture(false); this.hearing = false; }
      renderer?.dispose();
      canvas?.remove();
      framed?.remove();
    };
    try {
      if (!canMp4(s.audioBps > 0)) throw new Error(CANT_MP4);
      const d = await getDemo(s.id);
      if (!d) throw new Error("that recording is no longer kept in this browser");
      this.title = d.title;
      const { header, lines } = await readDemo(d.blob);
      const r = Replayer.start(header, lines), g = r.g as NetGame;
      const from = Math.max(r.begins, Math.min(s.from, r.secs)), to = Math.max(from + 0.5, Math.min(s.to, r.secs));
      // A canvas off the page's edge: drawn into at the size of the video, never seen.
      canvas = document.createElement("canvas");
      canvas.width = s.width;
      canvas.height = s.height;
      canvas.style.cssText = "position:fixed;left:-10000px;top:0;width:16px;height:9px;pointer-events:none;opacity:0";
      document.body.appendChild(canvas);
      renderer = new Renderer(canvas, g, { size: [s.width, s.height] });
      renderer.resize();
      // With the HUD, each frame is the dungeon copied onto a second canvas with the HUD drawn over it, and that is what is kept.
      let picture: HTMLCanvasElement = canvas, draw = (dt: number) => { renderer!.render(dt, g.walks); };
      if (s.hud) {
        framed = document.createElement("canvas");
        framed.width = s.width;
        framed.height = s.height;
        framed.style.cssText = canvas.style.cssText;
        document.body.appendChild(framed);
        const ctx = framed.getContext("2d")!, hud = new VideoHud(g), gl = canvas;
        picture = framed;
        draw = (dt) => {
          renderer!.render(dt, g.walks);
          ctx.drawImage(gl, 0, 0, s.width, s.height);
          hud.draw(ctx, s.width, s.height, dt);
        };
      }
      const sound = s.audioBps > 0;
      if (sound) {
        await SOUND.init();
        audio = new AudioDirector(g);
        const rr = renderer;
        audio.ambience.surroundings = () => rr.surroundings;
      }
      // A moment for the floor to be drawn before anything is recorded.
      const ready = async () => {
        r.seek(from);
        for (let i = 0; i < 20 && !this.cancelled; i++) {
          renderer!.render(0, false);
          await new Promise((res) => requestAnimationFrame(res));
        }
      };
      await ready();
      if (this.cancelled) { this.set("cancelled", ""); return; }

      const name = fileName(d, from, to, s.height);
      const codec = await fastCodec(s);
      const packs = !sound || await aacOk();
      if (s.codec === "hevc" && !(codec?.startsWith("hvc1") && packs)) throw new Error(sound && codec ? "this browser can't make H.265 videos with sound; choose H.264" : "this browser can't make H.265 videos; choose H.264");
      if (codec && packs) {
        let heard: Mp4Sound | undefined;
        if (sound) {
          heard = await this.listen(r, renderer, audio!, from, to);
          audio = undefined;
          if (this.cancelled) { this.set("cancelled", ""); return; }
          await ready();
          if (this.cancelled) { this.set("cancelled", ""); return; }
          this.stage = "picture";
          this.progress = 0;
        }
        const blob = await this.fast(codec, r, picture, draw, from, to, heard);
        if (this.cancelled) { this.set("cancelled", ""); return; }
        save(blob, name);
        this.progress = 1;
        this.set("done", name);
        return;
      }
      const type = mp4Type(s.audioBps > 0);
      if (!type) throw new Error(CANT_MP4);
      // Each frame given to the recorder as soon as it is drawn, rather than whatever is there when it looks.
      const stream = picture.captureStream(0), track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      if (sound) {
        const heard = SOUND.capture(true);
        this.hearing = true;
        heard?.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: s.videoBps, ...(s.audioBps > 0 ? { audioBitsPerSecond: s.audioBps } : {}) });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
      rec.start(1000);
      this.set("recording");

      // As it was, in real time: the sound can only be had that way.
      await new Promise<void>((res) => {
        let last = performance.now();
        this.stopNow = res;
        const frame = (now: number) => {
          if (this.cancelled) { res(); return; }
          const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
          last = now;
          r.frame(dt);
          g.update(dt);
          draw(dt);
          track.requestFrame?.();
          audio?.update(dt);
          const p = Math.max(0, Math.min(1, (r.clock - from) / (to - from)));
          if (Math.floor(p * 200) !== Math.floor(this.progress * 200)) { this.progress = p; this.onChange?.(); }
          if (r.clock >= to || r.done) { res(); return; }
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      });
      this.set("saving");
      rec.stop();
      await stopped;
      audio?.stop();
      audio = undefined;
      if (this.hearing) { SOUND.capture(false); this.hearing = false; }
      stream.getTracks().forEach((t) => t.stop());
      if (this.cancelled) { this.set("cancelled", ""); return; }
      save(new Blob(chunks, { type: "video/mp4" }), name);
      this.progress = 1;
      this.set("done", name);
    } catch (e) {
      this.set("failed", e instanceof Error ? e.message : String(e));
    } finally {
      tidy();
    }
  }

  /** The stretch played through in real time with nothing drawn, timed by the sound's own clock so that what is heard is where it
   *  was; what is heard packed as AAC as it comes. Stops `audio` when done. */
  private async listen(r: Replayer, renderer: Renderer, audio: AudioDirector, from: number, to: number): Promise<Mp4Sound> {
    const ctx = SOUND.ctx;
    if (!ctx) throw new Error("the game's sound couldn't be started");
    if (ctx.state !== "running") await ctx.resume().catch(() => undefined);
    const g = r.g as NetGame, rate = ctx.sampleRate, s = this.s;
    const config: AudioEncoderConfig = { codec: "mp4a.40.2", sampleRate: rate, numberOfChannels: 2, bitrate: s.audioBps };
    if (!(await AudioEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported) throw new Error(`this browser can't pack sound at ${rate} Hz`);
    const heard = new Mp4Sound(rate, 2, s.audioBps);
    let failed: unknown, frames = 0, open = true;
    const enc = new AudioEncoder({ output: (c, m) => heard.add(c, m), error: (e) => { failed = e; } });
    enc.configure(config);
    const tap = await tapNode(ctx), hush = ctx.createGain();
    hush.gain.value = 0;
    // Joined to the speakers through silence, so that it is kept going.
    tap.connect(hush).connect(ctx.destination);
    // Moves the replay on as far as the sound has gone, every frame and every time the tap sends what it heard.
    let step: (() => void) | undefined;
    tap.port.onmessage = (e: MessageEvent) => {
      if (e.data === "flushed") { flushed?.(); return; }
      if (!open || !Array.isArray(e.data)) return;
      step?.();
      const [L, R] = e.data as [Float32Array, Float32Array], n = L.length, data = new Float32Array(n * 2);
      data.set(L, 0);
      data.set(R, n);
      const a = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(frames * 1e6 / rate), data });
      frames += n;
      enc.encode(a);
      a.close();
    };
    let flushed: (() => void) | undefined;
    this.stage = "sound";
    this.progress = 0;
    this.set("recording");
    SOUND.capture(true, tap);
    this.hearing = true;
    let raf = 0;
    try {
      await new Promise<void>((res) => {
        let last = ctx.currentTime, since = 0, over = false;
        const end = () => { over = true; step = undefined; res(); };
        this.stopNow = end;
        // The sound's clock, not the screen's: the replay goes on exactly as far as the sound has, however long the page stood
        // still (a new floor being built, the tab hidden), in small steps. Were it to fall behind, the sound would run on
        // past the end of the picture.
        step = () => {
          if (over) return;
          if (this.cancelled || failed) { end(); return; }
          const now = ctx.currentTime;
          let left = Math.max(0, now - last);
          last = now;
          while (left > 0 && !(r.clock >= to || r.done)) {
            const dt = Math.min(left, 0.05);
            left -= dt;
            r.frame(dt);
            g.update(dt);
            audio.update(dt);
            since += dt;
          }
          // Drawn now and then, only so that the floor's sounds know where they are.
          if (since >= 0.5) { renderer.render(since, g.walks); since = 0; }
          const p = Math.max(0, Math.min(1, (r.clock - from) / (to - from)));
          if (Math.floor(p * 200) !== Math.floor(this.progress * 200)) { this.progress = p; this.onChange?.(); }
          if (r.clock >= to || r.done) end();
        };
        const frame = () => { step?.(); if (!over) raf = requestAnimationFrame(frame); };
        raf = requestAnimationFrame(frame);
      });
      // What the tap still holds.
      await new Promise<void>((res) => {
        const t = setTimeout(res, 300);
        flushed = () => { clearTimeout(t); res(); };
        tap.port.postMessage("flush");
      });
    } finally {
      cancelAnimationFrame(raf);
      open = false;
      audio.stop();
      SOUND.capture(false);
      this.hearing = false;
      tap.port.onmessage = null;
      tap.disconnect();
      hush.disconnect();
    }
    try {
      if (!this.cancelled && !failed) await enc.flush();
    } finally {
      if (enc.state !== "closed") enc.close();
    }
    if (failed) throw failed;
    return heard;
  }

  /** Frame after frame, each 1/fps of a second on from the last, as fast as they can be drawn and encoded. */
  private async fast(codec: string, r: Replayer, canvas: HTMLCanvasElement, draw: (dt: number) => void, from: number, to: number, heard?: Mp4Sound): Promise<Blob> {
    const s = this.s, g = r.g as NetGame, dt = 1 / s.fps, us = 1e6 / s.fps;
    const hevc = codec.startsWith("hvc1");
    const mux = new Mp4Mux(s.width, s.height, s.fps, hevc ? "hevc" : "avc", heard);
    let failed: unknown;
    const enc = new VideoEncoder({ output: (c, m) => mux.add(c, m), error: (e) => { failed = e; } });
    enc.configure({ codec, width: s.width, height: s.height, bitrate: s.videoBps, framerate: s.fps, latencyMode: "quality", ...(hevc ? { hevc: { format: "hevc" } } : { avc: { format: "avc" } }) } as VideoEncoderConfig);
    this.stopNow = () => { /* seen between frames */ };
    this.set("recording");
    let rested = performance.now();
    try {
      for (let i = 0; !this.cancelled; i++) {
        if (failed) throw failed;
        r.frame(dt);
        g.update(dt);
        draw(dt);
        // Taken from the canvas at once, before the page draws it again.
        const f = new VideoFrame(canvas, { timestamp: Math.round(i * us), duration: Math.round(us) });
        enc.encode(f, { keyFrame: i % (s.fps * 2) === 0 });
        f.close();
        const p = Math.max(0, Math.min(1, (r.clock - from) / (to - from)));
        if (Math.floor(p * 200) !== Math.floor(this.progress * 200)) { this.progress = p; this.onChange?.(); }
        if (r.clock >= to || r.done) break;
        // Not too many frames waiting for the encoder, and the page still answers.
        while (enc.encodeQueueSize > 8 && !failed) await rest();
        if (performance.now() - rested > 25) { await rest(); rested = performance.now(); }
      }
      if (this.cancelled) return new Blob();
      this.set("saving");
      await enc.flush();
      if (failed) throw failed;
      return mux.finish();
    } finally {
      if (enc.state !== "closed") enc.close();
    }
  }
}

/** A moment for the page between frames. A message to itself, not a timer, which a hidden window would slow to once a second. */
function rest(): Promise<void> {
  return new Promise((res) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); res(); }; c.port2.postMessage(0); });
}

/** An H.264 kind the browser's encoder can make at this size, or undefined if there is none (then it is recorded as it plays). */
async function fastCodec(s: Mp4Settings): Promise<string | undefined> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return undefined;
  if (s.codec === "hevc") {
    for (const codec of HEVC) {
      try {
        const ok = await VideoEncoder.isConfigSupported({ codec, width: s.width, height: s.height, bitrate: s.videoBps, framerate: s.fps, hevc: { format: "hevc" } } as VideoEncoderConfig);
        if (ok.supported) return codec;
      } catch { /* the next */ }
    }
    return undefined;
  }
  // High, then Main, then Baseline profile; level 5.1 is enough for 4K at 60.
  for (const codec of ["avc1.640033", "avc1.4d0033", "avc1.42e033"]) {
    try {
      const ok = await VideoEncoder.isConfigSupported({ codec, width: s.width, height: s.height, bitrate: s.videoBps, framerate: s.fps, avc: { format: "avc" } });
      if (ok.supported) return codec;
    } catch { /* the next */ }
  }
  return undefined;
}

let current: Mp4Job | undefined;
/** The video being made, or the last one. */
export const mp4Job = (): Mp4Job | undefined => current;
/** The last video's outcome has been seen. */
export function clearMp4(): void { if (!current?.busy) current = undefined; }
export function startMp4(s: Mp4Settings): Mp4Job | undefined {
  if (current?.busy) return undefined;
  current = new Mp4Job(s);
  void current.run();
  return current;
}

function fileName(d: DemoRecord, from: number, to: number, height: number): string {
  const who = d.title.split(" the ")[0].replace(/[^\w-]+/g, "_").slice(0, 24) || "megacrawl";
  const t = (x: number) => timeText(x).replace(":", "m") + "s";
  return `megacrawl-${who}-${t(from)}-${t(to)}-${height}p.mp4`;
}

function save(blob: Blob, name: string): void {
  const a = document.createElement("a"), url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

/** "1:23" or "83" as seconds; NaN if it is neither. */
export function parseTime(s: string): number {
  const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(s);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN;
}
