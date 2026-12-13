// /record, /stop and /replay in a game played here (net/demo.ts has the recordings themselves). A recording is kept in the
// browser and downloaded as a .dem file; /replay picks one of those kept, or opens a file, and the page loads again to play it.
// Besides, unless the options say not to, the whole game is recorded by itself until it ends or the page goes (AutoRecording).
import type { Game } from "../game/game";
import { AutoRecording, type DemoRecord, Recorder, demoFileName, demoSecs, getDemo, keepDemo, listDemos, readDemo, setPendingReplay, sizeText, timeText, wholeFile } from "../net/demo";
import { OPTIONS } from "./options";
import { comeBack } from "./title";

export class Demos {
  private rec?: Recorder;
  private sign?: HTMLElement;
  private signAt = -1;

  private auto?: AutoRecording;
  /** Seconds since the game ended, while the automatic recording goes on a little to show how. */
  private overFor = 0;

  /** `leave`: save the game and load the page again. */
  constructor(private g: Game, private leave: () => void) {
    if (OPTIONS.autoRecord && !g.over) this.auto = new AutoRecording(g, OPTIONS.recordMB * 1e6);
    // The page going: what has been recorded by itself so far is kept.
    addEventListener("pagehide", () => { void this.auto?.keep({ plain: true }); });
  }

  get recording(): boolean { return !!this.rec; }

  handle(k: "record" | "stop" | "replay" | "mp4", arg: string): void {
    if (k === "record") this.start();
    else if (k === "stop") void this.stop();
    else if (k === "mp4") { comeBack("mp4"); this.leave(); }
    else void this.replay(arg);
  }

  frame(dt: number): void {
    this.autoFrame(dt);
    const r = this.rec;
    if (!r) return;
    r.frame(dt);
    if (r.full) { void this.stop(`It reached ${OPTIONS.recordMB} MB, the most the options allow.`); return; }
    const s = Math.floor(r.secs);
    if (this.sign && s !== this.signAt) { this.signAt = s; this.sign.textContent = `● REC ${timeText(s)}`; }
  }

  /** The automatic recording goes on until the game is over (and a few seconds after), it is turned off, or it is full. */
  private autoFrame(dt: number): void {
    const a = this.auto;
    if (!a) return;
    a.frame(dt);
    this.overFor = this.g.over ? this.overFor + dt : 0;
    if (this.overFor > 4 || !OPTIONS.autoRecord || a.rec.full) { this.auto = undefined; void a.stop(); }
  }

  private start(): void {
    const g = this.g;
    if (this.rec) { g.msg(`You are recording already (${timeText(this.rec.secs)}, ${sizeText(this.rec.size)}). /stop ends it.`, "lightred"); return; }
    this.rec = new Recorder(g, OPTIONS.recordMB * 1e6);
    this.sign = document.createElement("div");
    this.sign.id = "recording";
    this.sign.style.cssText = "position:fixed;top:8px;left:50%;transform:translateX(-50%);color:#ff5050;font:bold 14px sans-serif;text-shadow:0 0 3px #000;pointer-events:none;z-index:50";
    document.body.appendChild(this.sign);
    this.signAt = -1;
    g.msg(`Recording. /stop ends it; it stops by itself at ${OPTIONS.recordMB} MB.`, "lightcyan");
  }

  /** Ends the recording, if there is one, and keeps it. */
  async stop(why = ""): Promise<DemoRecord | undefined> {
    const g = this.g, r = this.rec;
    if (!r) { if (!why) g.msg("You aren't recording. /record starts.", "lightred"); return undefined; }
    this.rec = undefined;
    this.sign?.remove();
    this.sign = undefined;
    const d = await r.stop();
    download(d);
    try { await keepDemo(d); } catch (e) { g.msg(`The recording couldn't be kept in the browser (${e}); the file has it.`, "lightred"); }
    g.msg(`${why ? `${why} ` : ""}Recording stopped: ${timeText(d.secs)}, ${sizeText(d.size)}, saved as ${demoFileName(d)}. /replay watches it.`, "lightcyan");
    return d;
  }

  private async replay(arg: string): Promise<void> {
    const g = this.g;
    if (this.rec) await this.stop();
    const kept = await listDemos().catch(() => [] as DemoRecord[]);
    const go = (id: string) => { setPendingReplay(id); this.leave(); };
    // "/replay 1": the newest, without a list.
    const n = Number(arg.trim());
    if (arg.trim() && Number.isInteger(n) && kept[n - 1]) { go(kept[n - 1].id); return; }
    const keys = "1234567890";
    const opts = kept.slice(0, keys.length).map((d, i) => ({ key: keys[i], label: `${d.title} — ${timeText(d.secs)}, ${sizeText(d.size)}, ${new Date(d.made).toLocaleString()}`, value: d.id }));
    opts.push({ key: "o", label: "Open a .dem file...", value: "" });
    const ask = g.hooks.choose;
    if (!ask) return;
    ask(kept.length ? "Watch which recording? Your game is saved first, and you can go back to it from the main menu." : "No recordings are kept in this browser yet. Open a .dem file?", opts, (v) => {
      if (v === undefined) return;
      if (v) { go(v); return; }
      openFile((d) => go(d.id), (why) => g.msg(why, "lightred"));
    });
  }

  /** Before the page goes: what has been recorded so far is kept. */
  async finish(): Promise<void> {
    if (this.rec) await this.stop("Leaving the game.");
    const a = this.auto;
    this.auto = undefined;
    await a?.stop();
  }
}

/** A recording kept here saved as a .dem file: an automatic one put together, or one cut short packed again. */
export async function downloadDemo(id: string): Promise<void> {
  const d = await getDemo(id);
  if (!d) throw new Error("it is no longer kept here");
  download({ ...d, blob: await wholeFile(d) });
}

export function download(d: DemoRecord): void {
  const a = document.createElement("a"), url = URL.createObjectURL(d.blob);
  a.href = url;
  a.download = demoFileName(d);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A .dem file from the disk, checked and kept in the browser to be played after the page loads again. */
export function openFile(then: (d: DemoRecord) => void, fail: (why: string) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".dem";
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const { header, lines } = await readDemo(f);
      const d: DemoRecord = { id: `demo:${Date.now()}`, title: header.title, made: Date.now(), secs: demoSecs(lines), size: f.size, build: header.build, blob: f };
      await keepDemo(d);
      then(d);
    } catch (e) {
      fail(`That file can't be played: ${e instanceof Error ? e.message : e}`);
    }
  };
  input.click();
}
