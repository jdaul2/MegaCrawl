// Choosing a species, a background, a weapon and a name: the same for playing alone and with others.
import { DATA } from "../data";
import { weaponChoices } from "../game/player";
import type { NewChar } from "../net/protocol";
import { GRAVEDIGGER, graveOpen } from "./graves";

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const RANDOM_NAMES = ["Erica", "Grum", "Sigmund", "Ijyb", "Natasha", "Josephine", "Terence", "Psyche", "Ilsuiw", "Blork", "Edmund", "Pikel", "Menkaure", "Duvessa", "Joseph", "Rupert"];
const NAME_KEY = "megacrawl-name";

/** A random entry other than the current one, so every roll visibly changes something. */
function reroll<T>(list: readonly T[], cur: T | undefined): T {
  const others = list.filter((x) => x !== cur), from = others.length ? others : list;
  return from[Math.floor(Math.random() * from.length)];
}

/** In a frame on another site the browser may refuse to keep anything. */
const lastName = () => { try { return localStorage.getItem(NAME_KEY); } catch { return null; } };

export class CharPicker {
  private species = Object.values(DATA.species).sort((a, b) => a.name.localeCompare(b.name));
  private jobs = Object.values(DATA.jobs).filter((j) => j.id !== GRAVEDIGGER || graveOpen()).sort((a, b) => (a.category ?? "").localeCompare(b.category ?? "") || a.name.localeCompare(b.name));
  private sp = this.species.find((s) => s.id === "SP_MINOTAUR") ?? this.species[0];
  private job = this.jobs.find((j) => j.id === "JOB_FIGHTER") ?? this.jobs[0];
  private weapon?: string;
  private name = lastName() || RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
  private scroll: number[] = [];
  onChange?: () => void;

  get choice(): NewChar {
    try { localStorage.setItem(NAME_KEY, this.name); } catch { /* not kept */ }
    return { name: this.name.trim() || "Adventurer", species: this.sp.id, job: this.job.id, weapon: this.weapon };
  }

  /** `buttons` go behind the name. `below`: more about what is about to begin. */
  html(buttons: string, below = ""): string {
    const { sp, job } = this, choices = weaponChoices(job);
    if (!choices.length) this.weapon = undefined;
    else if (!this.weapon || !choices.includes(this.weapon)) this.weapon = choices[0];
    const rec = new Set(sp.recommendedJobs.map((j) => j.toLowerCase())), dim = (s?: string) => `<span class="dim">${s ?? ""}</span>`;
    return `<div class="cols">
        <div class="col"><h3>Species</h3><div class="opt random" data-rnd="sp">Random</div>${this.species.map((s) => `<div class="opt ${s === sp ? "sel" : ""}" data-sp="${s.id}">${s.name} ${dim(s.difficulty)}</div>`).join("")}</div>
        <div class="col"><h3>Background</h3><div class="opt random" data-rnd="job">Random</div>${this.jobs.map((j) => `<div class="opt ${j === job ? "sel" : ""}" data-job="${j.id}">${j.name} ${dim(j.category)}${rec.has(j.name.toLowerCase()) ? ' <span class="rec">★</span>' : ""}</div>`).join("")}</div>
        ${choices.length ? `<div class="col"><h3>Weapon</h3><div class="opt random" data-rnd="wpn">Random</div>${choices.map((w) => `<div class="opt ${w === this.weapon ? "sel" : ""}" data-wpn="${w}">${w === "unarmed" ? "unarmed" : DATA.items.weapons[w]?.name ?? w}</div>`).join("")}</div>` : ""}
      </div>
      <div class="start">Name: <input id="pname" value="${esc(this.name)}" maxlength="20" /> <button data-rnd="all">Random character</button> ${buttons}</div>
      <div class="info">${sp.name}: Str ${sp.str} Int ${sp.int} Dex ${sp.dex} · ${job.name}: ${job.equipment.join(", ") || "random kit"}${job.spells.length ? " · spells: " + job.spells.map((s) => DATA.spells[s]?.name ?? s).join(", ") : ""}
★ = recommended background for this species.${below ? `\n${below}` : ""}</div>`;
  }

  /** Where the lists were scrolled to, before drawing again. */
  remember(root: HTMLElement): void { const c = [...root.querySelectorAll(".col")]; if (c.length) this.scroll = c.map((x) => x.scrollTop); }

  bind(root: HTMLElement): void {
    root.querySelectorAll(".col").forEach((c, i) => { c.scrollTop = this.scroll[i] ?? 0; });
    const on = (sel: string, fn: (d: DOMStringMap) => void) => root.querySelectorAll<HTMLElement>(sel).forEach((el) => (el.onclick = () => { fn(el.dataset); this.onChange?.(); }));
    on("[data-sp]", (d) => { this.sp = DATA.species[d.sp!]; });
    on("[data-job]", (d) => { this.job = DATA.jobs[d.job!]; });
    on("[data-wpn]", (d) => { this.weapon = d.wpn; });
    root.querySelectorAll<HTMLElement>("[data-rnd]").forEach((el) => (el.onclick = () => {
      const what = el.dataset.rnd!;
      if (what === "sp" || what === "all") this.sp = reroll(this.species, this.sp);
      if (what === "job" || what === "all") this.job = reroll(this.jobs, this.job);
      if (what === "wpn" || what === "all") {
        const choices = weaponChoices(this.job);
        // With a new background every weapon is fair game; otherwise change the current one.
        this.weapon = choices.length ? reroll(choices, what === "wpn" ? this.weapon : undefined) : undefined;
      }
      this.onChange?.();
      root.querySelectorAll(".opt.sel").forEach((x) => x.scrollIntoView({ block: "center" }));
    }));
    const input = root.querySelector<HTMLInputElement>("#pname");
    if (input) input.oninput = () => { this.name = input.value; };
  }
}
