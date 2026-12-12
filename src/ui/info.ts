// The [info] panels: everything there is to know about a spell or an ability.
import { TURN_SECONDS } from "../constants";
import { DATA, describe } from "../data";
import type { AbilityDef } from "../game/abilities";
import type { Player } from "../game/player";
import { rollCalc, spellFailure, spellPower } from "../game/spells";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Where the game departs from Crawl's description. */
const NOTES: Record<string, string> = {
  SPELL_HAILSTORM: "Here the storm breaks over the place you aim at, two tiles in every direction, and goes on for four turns. It never hits you.",
  SPELL_POLAR_VORTEX: "Here the vortex touches down where you aim, reaches three tiles in every direction and stays there. It never hits you.",
  SPELL_NOXIOUS_BOG: "Here the bog spreads around the place you aim at.",
  SPELL_BLASTMOTE: "Here the motes drift around the place you aim at.",
  SPELL_SPIKE_LAUNCHER: "Here it goes into the wall you look at, if you stand next to it, and falls apart if you go more than three tiles away.",
  SPELL_FROZEN_RAMPARTS: "Here it covers the walls within three tiles of where you stand, and lasts until you leave the spot.",
};

const FLAGS: Record<string, string> = {
  WL_check: "Willpower can resist it", noisy: "Noisy", silent: "Silent", unholy: "Good gods disapprove", unclean: "Zin disapproves", chaotic: "Zin disapproves", hasty: "Cheibriados disapproves", cloud: "Makes clouds",
  destructive: "Destructive", escape: "An escape", helpful: "Helps allies", selfench: "Affects yourself",
};

/** Crawl's text for something, following its "see <other>" references. */
function text(key: string): string | undefined {
  let d = describe(key);
  for (let i = 0; i < 4 && d; i++) {
    const m = /^<([^>]+)>$/.exec(d.trim());
    if (!m) break;
    d = describe(m[1]);
  }
  return d && esc(d.replace(/\{\{[\s\S]*?\}\}/g, "").trim()).replace(/\n(?!\n)/g, " ").replace(/\n\n+/g, "<br><br>");
}

const facts = (rows: [string, string | number | undefined][]): string =>
  `<div class="facts">${rows.filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `<span><i>${k}</i> ${esc(String(v))}</span>`).join("")}</div>`;

export function spellInfo(p: Player, id: string): string {
  const sp = DATA.spells[id];
  if (!sp) return "";
  const power = spellPower(p, id), z = sp.zap ? DATA.zaps[sp.zap] : undefined, dice = z && !z.ench ? rollCalc(z.pdam ?? z.mdam, power) : undefined;
  const range = sp.maxRange > 0 ? (sp.minRange === sp.maxRange ? `${sp.maxRange}` : `${sp.minRange}–${sp.maxRange}`) + " tiles" : "yourself, or all around you";
  const notes = [...new Set(sp.flags.map((f) => FLAGS[f.trim()]).filter(Boolean))];
  const missing = p.mp < sp.level ? ` (you have ${p.mp})` : "";
  return `<div class="desc">${text(`${sp.name} spell`) ?? "Nothing more is known about this spell."}</div>`
    + (NOTES[id] ? `<div class="note">${esc(NOTES[id])}</div>` : "")
    + facts([
      ["Level", sp.level], ["Cost", `${sp.level} MP${missing}`], ["Schools", sp.schools.join(", ")], ["Range", range], ["Noise", sp.noise ?? (sp.flags.includes("silent") ? 0 : 3)],
      ["Damage now", dice && dice.n * dice.s > 1 ? `${dice.n}d${dice.s} (up to ${dice.n * dice.s})${z!.explode ? ", explodes" : z!.beam ? ", goes through everything in line" : ""}` : undefined],
      ["Power", `${power} of at most ${sp.powerCap}`], ["Chance to fail", `${spellFailure(p, id)}%`], ["Casting time", `${TURN_SECONDS}s`], ["Good to know", notes.join(", ")],
    ]);
}

export function abilityInfo(p: Player, a: AbilityDef): string {
  const cd = p.abilityCd.get(a.id) ?? 0, d = text(`${a.name} ability`);
  return `<div class="desc">${d ?? esc(a.desc)}</div>`
    + (d ? `<div class="note">${esc(a.desc)}</div>` : "")
    + facts([
      ["From", a.source || a.god], ["Cost", [a.mp ? `${a.mp} MP` : "", a.piety ? `${a.piety} piety` : "", a.gold ? `${a.gold(p)} gold` : ""].filter(Boolean).join(", ") || "nothing"],
      ["Usable", a.once ? "once" : `every ${a.cooldown}s`], ["Needs", a.rank && a.rank > 1 ? `${"★".repeat(Math.min(6, a.rank - 1))} piety` : undefined],
      ["Ready", a.has(p) ? (cd > 0 ? `in ${Math.ceil(cd)}s` : "now") : "you don't have it yet"],
    ]);
}
