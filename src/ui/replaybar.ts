// The time track of a replay (net/demo.ts), shown while it is paused: where it is, a slider to go anywhere, the moments marked on
// it (stairs, artefacts, named monsters killed, runes, the Orb, death), and how fast it plays. Clip marks out a stretch of it
// between two handles on the track, or two times written in, to make into a video (ui/mp4form.ts).
import { type Mark, type Replayer, timeText } from "../net/demo";
import { esc } from "./charpick";
import { clipText } from "./mp4form";
import { parseTime } from "./mp4";

export const SPEEDS = [0.25, 0.5, 1, 2, 4];

const LOOK: Record<Mark["k"], { glyph: string; colour: string }> = {
  stairs: { glyph: "▼", colour: "#c8c8d8" },
  artefact: { glyph: "✦", colour: "#ffd060" },
  unique: { glyph: "⚔", colour: "#ff7060" },
  rune: { glyph: "◆", colour: "#c080ff" },
  orb: { glyph: "●", colour: "#ff60e0" },
  death: { glyph: "✝", colour: "#ffffff" },
};
const glyph = (m: Mark) => (m.k === "stairs" && /^Up/.test(m.label) ? "▲" : LOOK[m.k].glyph);
const speedText = (s: number) => `${s === 0.25 ? "¼" : s === 0.5 ? "½" : s}×`;

export class ReplayBar {
  private root: HTMLElement;
  private slider: HTMLInputElement;
  private time: HTMLElement;
  private dragging = false;
  private shownAt = -1;
  /** The stretch marked out for a clip, in seconds, while Clip is on. */
  private clip?: { a: number; b: number };
  /** A clip is to be made of this stretch. */
  onClip?: (from: number, to: number) => void;
  /** The game is to be played on from where the replay is. */
  onFromHere?: () => void;

  constructor(private r: Replayer, private onPlay: () => void) {
    const span = Math.max(0.001, r.secs - r.begins), pct = (t: number) => `${((t - r.begins) / span) * 100}%`;
    this.root = document.createElement("div");
    this.root.id = "replaybar";
    this.root.className = "hidden";
    this.root.innerHTML = `
      <div class="rb-top"><button class="rb-play" title="Play (Space)">▶</button><span class="rb-time"></span>
        <button class="rb-clipbtn" title="Mark out a stretch to make into a video">✂ Clip</button>
        <button class="rb-fromhere" title="Leave the replay and play the game on from here">⏵ Play from here</button>
        <span class="rb-speeds">${SPEEDS.map((s) => `<button data-speed="${s}" title="Play at ${s} times the speed ([ and ])">${speedText(s)}</button>`).join("")}</span></div>
      <div class="rb-track">
        <div class="rb-marks">${r.marks.map((m, i) => `<button class="rb-mark" data-mark="${i}" style="left:${pct(m.t)};color:${LOOK[m.k].colour}" title="${esc(m.label)} (${timeText(m.t)})">${glyph(m)}</button>`).join("")}</div>
        <div class="rb-range hidden"><div class="rb-fill"></div><div class="rb-anchor" data-end="a" title="Start of the clip: drag it"></div><div class="rb-anchor" data-end="b" title="End of the clip: drag it"></div></div>
        <input type="range" class="rb-slider" min="${r.begins}" max="${r.secs}" step="0.05" value="${r.clock}">
      </div>
      <div class="rb-clip hidden">Clip from <input data-t="a" autocomplete="off"><button data-here="a" title="Start it where the replay is now">Here</button>
        to <input data-t="b" autocomplete="off"><button data-here="b" title="End it where the replay is now">Here</button>
        <span class="rb-len"></span><button class="rb-make">Make MP4...</button><button class="rb-noclip" title="No clip">✕</button></div>
      <div class="rb-hint">Drag to go anywhere; click a mark to see what happened there. ← → five seconds back or on. Esc: the menu.</div>`;
    document.body.appendChild(this.root);
    this.slider = this.root.querySelector(".rb-slider")!;
    this.time = this.root.querySelector(".rb-time")!;
    this.root.querySelector<HTMLButtonElement>(".rb-play")!.onclick = () => this.onPlay();
    this.root.querySelectorAll<HTMLButtonElement>("[data-speed]").forEach((b) => (b.onclick = () => { r.speed = Number(b.dataset.speed); this.update(true); }));
    // A moment is shown from a little before it.
    this.root.querySelectorAll<HTMLButtonElement>("[data-mark]").forEach((b) => (b.onclick = () => this.seek(r.marks[Number(b.dataset.mark)].t - 2)));
    this.slider.oninput = () => { this.dragging = true; this.time.textContent = `${timeText(Number(this.slider.value))} / ${timeText(r.secs)}`; };
    this.slider.onchange = () => { this.dragging = false; this.seek(Number(this.slider.value)); };
    // Keys pressed on the bar are the replay's, not the slider's or the buttons'; but what is written in a time is the time's.
    this.root.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" && t.getAttribute("type") !== "range") {
        e.stopPropagation();
        if (e.key === "Enter" || e.key === "Escape") t.blur();
        return;
      }
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
    });
    this.root.addEventListener("keyup", (e) => { if ((e.target as HTMLElement).tagName === "INPUT") e.stopPropagation(); });
    this.clipping();
  }

  /** The clip's handles, its times written in, and its buttons. */
  private clipping(): void {
    const r = this.r, R = this.root, track = R.querySelector<HTMLElement>(".rb-range")!;
    R.querySelector<HTMLButtonElement>(".rb-clipbtn")!.onclick = () => {
      if (this.clip) { this.setClip(undefined); return; }
      // Fifteen seconds from here, or up to the end.
      const a = Math.max(r.begins, Math.min(r.clock, r.secs - 15));
      this.setClip({ a, b: Math.min(r.secs, a + 15) });
    };
    R.querySelector<HTMLButtonElement>(".rb-noclip")!.onclick = () => this.setClip(undefined);
    R.querySelector<HTMLButtonElement>(".rb-fromhere")!.onclick = () => this.onFromHere?.();
    R.querySelector<HTMLButtonElement>(".rb-make")!.onclick = () => { if (this.clip) this.onClip?.(this.clip.a, this.clip.b); };
    R.querySelectorAll<HTMLButtonElement>("[data-here]").forEach((b) => (b.onclick = () => this.move(b.dataset.here as "a" | "b", r.clock)));
    R.querySelectorAll<HTMLInputElement>("[data-t]").forEach((i) => (i.onchange = () => {
      const t = parseTime(i.value);
      if (Number.isNaN(t)) { this.drawClip(); return; }
      this.move(i.dataset.t as "a" | "b", t);
    }));
    // The handles are dragged along the track; where one is let go, the replay is shown.
    R.querySelectorAll<HTMLElement>(".rb-anchor").forEach((h) => {
      const end = h.dataset.end as "a" | "b";
      const at = (x: number) => { const box = track.getBoundingClientRect(); return r.begins + Math.max(0, Math.min(1, (x - box.left) / box.width)) * (r.secs - r.begins); };
      h.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId); h.classList.add("drag"); };
      h.onpointermove = (e) => { if (h.hasPointerCapture(e.pointerId)) this.move(end, at(e.clientX)); };
      h.onpointerup = (e) => {
        if (!h.hasPointerCapture(e.pointerId)) return;
        h.releasePointerCapture(e.pointerId);
        h.classList.remove("drag");
        if (this.clip) this.seek(this.clip[end]);
      };
    });
  }

  /** One end of the clip moves; it stays at least half a second long. */
  private move(end: "a" | "b", t: number): void {
    const c = this.clip, r = this.r;
    if (!c) return;
    t = Math.round(Math.max(r.begins, Math.min(r.secs, t)) * 10) / 10;
    if (end === "a") c.a = Math.min(t, c.b - 0.5);
    else c.b = Math.max(t, c.a + 0.5);
    c.a = Math.max(r.begins, c.a);
    c.b = Math.min(r.secs, c.b);
    this.drawClip();
  }

  private setClip(c: { a: number; b: number } | undefined): void {
    this.clip = c;
    this.root.querySelector(".rb-range")!.classList.toggle("hidden", !c);
    this.root.querySelector(".rb-clip")!.classList.toggle("hidden", !c);
    this.root.querySelector(".rb-clipbtn")!.classList.toggle("on", !!c);
    this.drawClip();
  }

  private drawClip(): void {
    const c = this.clip, r = this.r, R = this.root;
    if (!c) return;
    const pct = (t: number) => `${((t - r.begins) / Math.max(0.001, r.secs - r.begins)) * 100}%`;
    const [ha, hb] = R.querySelectorAll<HTMLElement>(".rb-anchor"), fill = R.querySelector<HTMLElement>(".rb-fill")!;
    ha.style.left = pct(c.a);
    hb.style.left = pct(c.b);
    fill.style.left = pct(c.a);
    fill.style.width = `calc(${pct(c.b)} - ${pct(c.a)})`;
    R.querySelectorAll<HTMLInputElement>("[data-t]").forEach((i) => { if (document.activeElement !== i) i.value = clipText(c[i.dataset.t as "a" | "b"]); });
    R.querySelector(".rb-len")!.textContent = `${clipText(c.b - c.a)} long`;
  }

  /** A word on the bar for a moment, in place of how to work it. */
  say(text: string): void {
    const h = this.root.querySelector<HTMLElement>(".rb-hint")!, was = h.dataset.was ?? h.textContent ?? "";
    h.dataset.was = was;
    h.textContent = text;
    h.classList.add("said");
    clearTimeout(Number(h.dataset.timer));
    h.dataset.timer = String(setTimeout(() => { h.textContent = was; h.classList.remove("said"); }, 5000));
  }

  get shown(): boolean { return !this.root.classList.contains("hidden"); }
  show(on: boolean): void { this.root.classList.toggle("hidden", !on); this.update(true); }

  /** Going back a long way takes a moment: the time says where to first. */
  seek(t: number): void {
    const r = this.r;
    t = Math.max(r.begins, Math.min(r.secs, t));
    this.time.textContent = `Going to ${timeText(t)}...`;
    setTimeout(() => { r.seek(t); this.update(true); }, 20);
  }

  update(force = false): void {
    const r = this.r, s = Math.floor(r.clock * 10);
    if (!this.shown || (!force && s === this.shownAt) || this.dragging) return;
    this.shownAt = s;
    this.slider.value = String(r.clock);
    this.time.textContent = `${timeText(r.clock)} / ${timeText(r.secs)}`;
    this.root.querySelectorAll<HTMLButtonElement>("[data-speed]").forEach((b) => b.classList.toggle("on", Number(b.dataset.speed) === r.speed));
  }
}
