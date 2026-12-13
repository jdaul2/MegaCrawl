// The box that asks how to make a video of a recording (ui/mp4.ts): which recording, the size, frames a second, quality, format,
// sound, and from when to when. The Replays screen opens it, and so does a replay's time track for a clip of it. It lies over
// everything on the page and keeps its keys to itself. Also the little sign showing how far a video made in a replay has got.
import { type DemoRecord, sizeText, timeText } from "../net/demo";
import { esc } from "./charpick";
import { AUDIO, CANT_MP4, CODECS, type Mp4Job, QUALITIES, RESOLUTIONS, aacOk, canMp4, hevcOk, mp4Bytes, mp4Job, parseTime, startMp4, videoBps } from "./mp4";

export interface Mp4FormOpts {
  demos: DemoRecord[];
  /** The recording chosen first; else the newest. */
  id?: string;
  /** Seconds; else the whole recording. */
  from?: number;
  to?: number;
  /** The video has begun. */
  onStart?: (j: Mp4Job) => void;
  onClose?: () => void;
}

/** What was chosen last time, to begin the next with; while the page lasts. */
const last = { res: 1, fps: 60 as 30 | 60, q: 1, codec: 0, sound: true, audio: 0, hud: false };
let hevc: boolean | undefined;
/** Whether a video with sound is made frame by frame (so may be H.265), or as it plays. */
let aac: boolean | undefined;

/** "1:05", or "1:05.3" when it is not a whole second. */
export function clipText(t: number): string {
  const r = Math.round(t * 10) / 10;
  return Number.isInteger(r) ? timeText(r) : `${Math.floor(r / 60)}:${(r % 60).toFixed(1).padStart(4, "0")}`;
}

export class Mp4Form {
  private static open?: Mp4Form;
  private root = document.createElement("div");
  private m: typeof last & { id: string; from: string; to: string; why: string };

  static show(o: Mp4FormOpts): Mp4Form | undefined {
    Mp4Form.open?.close();
    const d = o.demos.find((x) => x.id === o.id) ?? o.demos[0];
    if (!d) return undefined;
    return (Mp4Form.open = new Mp4Form(o, d));
  }

  private constructor(private o: Mp4FormOpts, d: DemoRecord) {
    this.m = { ...last, id: d.id, from: clipText(o.from ?? 0), to: clipText(o.to ?? Math.ceil(d.secs)), why: canMp4(last.sound) ? "" : CANT_MP4 };
    this.root.className = "mp4modal";
    // Its keys are its own: not the game's, nor the replay's.
    this.root.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") this.close();
      else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") this.make();
    });
    this.root.addEventListener("keyup", (e) => e.stopPropagation());
    this.root.addEventListener("pointerdown", (e) => { e.stopPropagation(); if (e.target === this.root) this.close(); });
    document.body.appendChild(this.root);
    if (hevc === undefined) void hevcOk().then((ok) => { hevc = ok; if (!ok) this.m.codec = 0; if (this.root.isConnected) this.render(); });
    if (aac === undefined) void aacOk().then((ok) => { aac = ok; if (this.root.isConnected) this.render(); });
    this.render();
  }

  close(): void {
    if (!this.root.isConnected) return;
    this.root.remove();
    if (Mp4Form.open === this) Mp4Form.open = undefined;
    this.o.onClose?.();
  }

  private demo(): DemoRecord | undefined { return this.o.demos.find((x) => x.id === this.m.id); }

  /** The settings asked for, as numbers. */
  private asked() {
    const m = this.m, [width, height] = RESOLUTIONS[m.res], codec = m.sound && !aac ? "avc" as const : CODECS[m.codec][0];
    return { width, height, codec, audioBps: m.sound ? AUDIO[m.audio][0] : 0, videoBps: videoBps(QUALITIES[m.q][0], width, height, m.fps, codec), from: parseTime(m.from), to: parseTime(m.to) };
  }

  private size(): string {
    const a = this.asked(), secs = Math.min(a.to, this.demo()?.secs ?? a.to) - a.from;
    if (!(secs > 0)) return "";
    return `About ${sizeText(mp4Bytes(a.videoBps, a.audioBps, secs))} for ${clipText(secs)} (${(a.videoBps / 1e6).toFixed(1)} Mbps picture${a.audioBps ? `, ${a.audioBps / 1000} kbps sound` : ""})`;
  }

  private render(): void {
    const m = this.m, R = this.root;
    const opt = (v: string | number, text: string, on: boolean) => `<option value="${v}"${on ? " selected" : ""}>${esc(text)}</option>`;
    R.innerHTML = `<div class="panel mp4form"><h3>Make an MP4 video</h3>
      <label><span>Recording</span><select id="mp4demo">${this.o.demos.map((d) => opt(d.id, `${d.title} (${timeText(d.secs)})`, d.id === m.id)).join("")}</select></label>
      <label><span>Size</span><select id="mp4res">${RESOLUTIONS.map(([, , t], i) => opt(i, t, i === m.res)).join("")}</select></label>
      <label><span>Frames a second</span><select id="mp4fps">${opt(60, "60", m.fps === 60)}${opt(30, "30", m.fps === 30)}</select></label>
      <label><span>Picture quality</span><select id="mp4q">${QUALITIES.map(([, t], i) => opt(i, t, i === m.q)).join("")}</select></label>
      <label><span>Format</span><select id="mp4codec"${m.sound && !aac ? " disabled" : ""}>${CODECS.map(([k, t], i) => k === "hevc" && hevc === false ? "" : opt(i, t, i === (m.sound && !aac ? 0 : m.codec))).join("")}</select></label>
      <label><span>Show the HUD</span><input type="checkbox" id="mp4hud"${m.hud ? " checked" : ""}></label>
      <label><span>Game sound</span><input type="checkbox" id="mp4sound"${m.sound ? " checked" : ""}></label>
      <label><span>Sound quality</span><select id="mp4audio"${m.sound ? "" : " disabled"}>${AUDIO.map(([, t], i) => opt(i, t, i === m.audio)).join("")}</select></label>
      <label><span>From</span><input id="mp4from" value="${esc(m.from)}" placeholder="0:00" autocomplete="off"></label>
      <label><span>To</span><input id="mp4to" value="${esc(m.to)}" placeholder="1:00" autocomplete="off"></label>
      <div class="mp4size">${this.size()}</div>
      <div class="dim">Times as minutes:seconds. ${!m.sound ? "Without sound it is made as fast as your computer can draw it, usually much faster than it plays."
        : aac ? "With sound it is made in two goes: first the stretch plays through once, as long as it lasts, to record the sound (nothing is heard meanwhile); then the picture is drawn as fast as your computer can, never a frame missed."
        : "With sound it takes as long to make as the stretch is long: the sound can only be recorded as it plays. In this browser H.265 can only be made without sound, and a frame may be missed when the computer is slow."}</div>
      ${m.why ? `<div class="mp4why">${esc(m.why)}</div>` : ""}
      <div class="mp4buttons"><button id="mp4go">Make MP4</button><button id="mp4close">Cancel</button></div></div>`;
    const el = <T extends HTMLElement>(id: string) => R.querySelector<T>(id)!;
    const size = () => { el(".mp4size").textContent = this.size(); };
    el<HTMLSelectElement>("#mp4demo").onchange = (e) => {
      const d = this.o.demos.find((x) => x.id === (e.target as HTMLSelectElement).value);
      if (d) { m.id = d.id; m.from = "0:00"; m.to = clipText(Math.ceil(d.secs)); this.render(); }
    };
    for (const [id, k] of [["#mp4res", "res"], ["#mp4fps", "fps"], ["#mp4q", "q"], ["#mp4codec", "codec"], ["#mp4audio", "audio"]] as const) {
      const s = el<HTMLSelectElement>(id);
      s.onchange = () => { (m as Record<string, unknown>)[k] = Number(s.value); size(); };
    }
    const hud = el<HTMLInputElement>("#mp4hud");
    hud.onchange = () => { m.hud = hud.checked; };
    const snd = el<HTMLInputElement>("#mp4sound");
    snd.onchange = () => { m.sound = snd.checked; m.why = canMp4(m.sound) ? "" : CANT_MP4; this.render(); };
    for (const [id, k] of [["#mp4from", "from"], ["#mp4to", "to"]] as const) {
      const i = el<HTMLInputElement>(id);
      i.oninput = () => { m[k] = i.value; size(); };
    }
    el("#mp4go").onclick = () => this.make();
    el("#mp4close").onclick = () => this.close();
  }

  private make(): void {
    const m = this.m, d = this.demo();
    if (!d) return;
    const { from, to, width, height, codec, videoBps: vb, audioBps: sound } = this.asked();
    const why = !canMp4(sound > 0) ? CANT_MP4 : Number.isNaN(from) || Number.isNaN(to) ? "Write the times as minutes:seconds, such as 1:05." : to <= from ? "The end has to be after the beginning."
      : from >= d.secs ? `The recording is only ${timeText(d.secs)} long.` : mp4Job()?.busy ? "A video is being made already. Wait for it, or cancel it, first." : "";
    if (why) { m.why = why; this.render(); return; }
    Object.assign(last, { res: m.res, fps: m.fps, q: m.q, codec: m.codec, sound: m.sound, audio: m.audio, hud: m.hud });
    const j = startMp4({ id: d.id, width, height, fps: m.fps, codec, videoBps: vb, audioBps: sound, from, to: Math.min(to, d.secs), hud: m.hud });
    this.close();
    if (j) this.o.onStart?.(j);
  }
}

/** How far a video made from within a replay has got, in a corner, with Cancel; and how it went, until it is seen. */
export class Mp4Sign {
  private root = document.createElement("div");

  constructor(private j: Mp4Job) {
    this.root.id = "mp4sign";
    this.root.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.appendChild(this.root);
    j.onChange = () => this.update();
    this.update();
  }

  private update(): void {
    const j = this.j, pct = Math.round(j.progress * 100), what = j.what;
    if (j.state === "recording" && this.root.querySelector(".mp4bar")) {
      this.root.querySelector<HTMLElement>(".mp4bar > div")!.style.width = `${pct}%`;
      this.root.querySelector(".mp4what")!.textContent = what;
      return;
    }
    this.root.innerHTML = `<span>Video ${clipText(j.s.from)} to ${clipText(j.s.to)}</span>${j.busy ? `<div class="mp4bar"><div style="width:${pct}%"></div></div>` : ""}<span class="mp4what">${esc(what)}</span><button>${j.busy ? "Cancel" : "OK"}</button>`;
    this.root.querySelector("button")!.onclick = () => { if (j.busy) j.cancel(); else this.root.remove(); };
    // A video made goes away by itself after a while; one that failed stays until it is seen.
    if (j.state === "done" || j.state === "cancelled") setTimeout(() => this.root.remove(), 15_000);
  }
}
