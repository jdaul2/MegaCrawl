// A replay made into an MP4 video (/mp4, and the Replays screen of the main menu). It is played again from the start time to the
// end time, as it was, onto a canvas of the size asked for that nobody sees. With sound, what is drawn there and heard is recorded
// by the browser (MediaRecorder) as it plays, so it takes as long as the stretch it makes: the game's sound is only had live.
// Without, each frame is drawn a frame's time after the last and given to the browser's encoder (WebCodecs) as soon as it is,
// and ui/mp4mux.ts makes the file: as fast as the computer can draw. Either way the main menu stays on the screen meanwhile.
// The panels around the view (health, the log, the map) are the page's own and not on the canvas: asked for, ui/videohud.ts draws
// them onto each frame as well.
import { AudioDirector } from "../audio/director";
import { SOUND } from "../audio/sound";
import { type DemoRecord, Replayer, getDemo, readDemo, timeText } from "../net/demo";
import type { NetGame } from "../net/mirror";
import { Renderer } from "../render/renderer";
import { Mp4Mux } from "./mp4mux";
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
export const canMp4 = (sound: boolean) => sound ? !!mp4Type(true) : typeof VideoEncoder !== "undefined" || !!mp4Type(false);
export const CANT_MP4 = "This browser can't make MP4 videos. Chrome and Edge can, from version 126, as can the desktop version of the game.";

export type Mp4State = "preparing" | "recording" | "saving" | "done" | "failed" | "cancelled";

/** One video being made. Only one at a time. */
export class Mp4Job {
  state: Mp4State = "preparing";
  /** 0 to 1. */
  progress = 0;
  /** What went wrong, or the name of the file made. */
  note = "";
  title = "";
  onChange?: () => void;
  private cancelled = false;
  private stopNow?: () => void;

  constructor(readonly s: Mp4Settings) {}

  get busy(): boolean { return this.state === "preparing" || this.state === "recording" || this.state === "saving"; }

  cancel(): void {
    if (!this.busy) return;
    this.cancelled = true;
    this.stopNow?.();
  }

  private set(state: Mp4State, note = this.note): void { this.state = state; this.note = note; this.onChange?.(); }

  async run(): Promise<void> {
    const s = this.s;
    let renderer: Renderer | undefined, audio: AudioDirector | undefined, canvas: HTMLCanvasElement | undefined, framed: HTMLCanvasElement | undefined, raf = 0, capturing = false;
    const tidy = () => {
      cancelAnimationFrame(raf);
      audio?.stop();
      if (capturing) SOUND.capture(false);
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
      if (s.audioBps > 0) {
        await SOUND.init();
        audio = new AudioDirector(g);
        const rr = renderer;
        audio.ambience.surroundings = () => rr.surroundings;
      }
      r.seek(from);
      // A moment for the floor to be drawn before anything is recorded.
      for (let i = 0; i < 20 && !this.cancelled; i++) {
        renderer.render(0, false);
        await new Promise((res) => requestAnimationFrame(res));
      }
      if (this.cancelled) { this.set("cancelled", ""); return; }

      const name = fileName(d, from, to, s.height);
      const codec = s.audioBps > 0 ? undefined : await fastCodec(s);
      if (s.codec === "hevc" && !codec?.startsWith("hvc1")) throw new Error("this browser can't make H.265 videos; choose H.264");
      if (codec) {
        const blob = await this.fast(codec, r, picture, draw, from, to);
        if (this.cancelled) { this.set("cancelled", ""); return; }
        save(blob, name);
        this.progress = 1;
        this.set("done", name);
        return;
      }
      const type = mp4Type(s.audioBps > 0);
      if (!type) throw new Error(CANT_MP4);
      const stream = picture.captureStream(s.fps);
      if (s.audioBps > 0) {
        const heard = SOUND.capture(true);
        capturing = true;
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

  /** Frame after frame, each 1/fps of a second on from the last, as fast as they can be drawn and encoded. */
  private async fast(codec: string, r: Replayer, canvas: HTMLCanvasElement, draw: (dt: number) => void, from: number, to: number): Promise<Blob> {
    const s = this.s, g = r.g as NetGame, dt = 1 / s.fps, us = 1e6 / s.fps;
    const hevc = codec.startsWith("hvc1");
    const mux = new Mp4Mux(s.width, s.height, s.fps, hevc ? "hevc" : "avc");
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
