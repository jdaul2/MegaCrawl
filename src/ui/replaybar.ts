// The time track of a replay (net/demo.ts), shown while it is paused: where it is, a slider to go anywhere, the moments marked on
// it (stairs, artefacts, named monsters killed, runes, the Orb, death), and how fast it plays.
import { type Mark, type Replayer, timeText } from "../net/demo";
import { esc } from "./charpick";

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

  constructor(private r: Replayer, private onPlay: () => void) {
    const span = Math.max(0.001, r.secs - r.begins), pct = (t: number) => `${((t - r.begins) / span) * 100}%`;
    this.root = document.createElement("div");
    this.root.id = "replaybar";
    this.root.className = "hidden";
    this.root.innerHTML = `
      <div class="rb-top"><button class="rb-play" title="Play (Space)">▶</button><span class="rb-time"></span>
        <span class="rb-speeds">${SPEEDS.map((s) => `<button data-speed="${s}" title="Play at ${s} times the speed ([ and ])">${speedText(s)}</button>`).join("")}</span></div>
      <div class="rb-track">
        <div class="rb-marks">${r.marks.map((m, i) => `<button class="rb-mark" data-mark="${i}" style="left:${pct(m.t)};color:${LOOK[m.k].colour}" title="${esc(m.label)} (${timeText(m.t)})">${glyph(m)}</button>`).join("")}</div>
        <input type="range" class="rb-slider" min="${r.begins}" max="${r.secs}" step="0.05" value="${r.clock}">
      </div>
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
    // Keys pressed on the bar are the replay's, not the slider's or the buttons'.
    this.root.addEventListener("keydown", (e) => { if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault(); });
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
