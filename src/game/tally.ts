// What a character did on the way: counted as it happens (in the player's marks, so it is saved with them), and gathered up
// for the card at the end (ui/victory.ts).
import { isRoof } from "../dungeon/roof";
import { absDepth } from "../dungeon/population";
import type { Game, SfxEvent } from "./game";
import type { Player } from "./player";

const K = (k: string) => `t_${k}`;
export function count(p: Player, k: string, n = 1): void {
  if (n) p.marks.set(K(k), (p.marks.get(K(k)) ?? 0) + n);
}
const most = (p: Player, k: string, n: number) => { if (n > (p.marks.get(K(k)) ?? 0)) p.marks.set(K(k), n); };
const got = (p: Player, k: string) => Math.round(p.marks.get(K(k)) ?? 0);

/** From the player's own events. */
export function tallyEvent(g: Game, e: SfxEvent): void {
  const p = g.player;
  if (e.k === "use") {
    if (e.what === "quaff") count(p, "potions");
    else if (e.what === "read" && e.sub !== "book") count(p, "scrolls");
    else if (e.what === "zap") count(p, "wands");
  } else if (e.k === "cast" && e.caster === p) count(p, "spells");
  else if (e.k === "pickup" && e.item.cls !== "gold") count(p, "items");
}

export function tallyDealt(p: Player, dmg: number): void { count(p, "dealt", dmg); most(p, "biggest", dmg); }
export function tallyTaken(p: Player, dmg: number): void { count(p, "taken", dmg); }

/** A new floor: the deepest so far is remembered by name. */
export function tallyFloor(g: Game): void {
  const l = g.level;
  if (isRoof(l)) return;
  const d = absDepth(l.branch, l.depth);
  if (!g.player.deepestPlace || d > got(g.player, "deep")) { g.player.marks.set(K("deep"), d); g.player.deepestPlace = g.placeName(); }
}

/** Seconds played and tiles walked, each step. */
export function tallyStep(g: Game, dt: number): void {
  const p = g.player, was = g.lastAt;
  count(p, "secs", dt);
  if (was && was[2] === g.level) {
    const d = Math.hypot(p.px - was[0], p.py - was[1]);
    if (d < 2) count(p, "walked", d);
  }
  g.lastAt = [p.px, p.py, g.level];
}

/** What you were at the end, as the card shows it: made in the browser, which has the names and pictures. */
export interface RunKit {
  doll: string[];
  traits: [string, string][];
  resists: string;
  faith: string;
  runes: string[];
  /** `does`: what it does beyond its ordinary use. */
  equip: { slot: string; name: string; colour: string; icon: string[]; does?: string[] }[];
  pack: { name: string; colour: string; icon: string[]; does?: string[] }[];
  spells: { name: string; icon?: string }[];
  abilities: { name: string; icon?: string }[];
  skills: [string, number][];
  muts: string[];
}

export interface RunStats {
  kit?: RunKit;
  /** Won with the Orb charged. */
  good?: boolean;
  /** Cheats were on at some time in the game. */
  cheated?: boolean;
  name: string; title: string; xl: number; god: string; mode: string; when: number;
  secs: number; kills: number; uniques: number; deepest: string; runes: number; gold: number; dealt: number; taken: number; biggest: number;
  spells: number; potions: number; scrolls: number; wands: number; items: number; walked: number; deaths: number; lost: number; orbs: number;
}

export function runStats(g: Game, mode: string): RunStats {
  const p = g.player;
  return {
    name: p.playerName, title: `${p.species.name} ${p.job.name}`, xl: p.xl, god: p.god ?? "", mode, when: Date.now(),
    secs: got(p, "secs"), kills: p.kills, uniques: got(p, "uniques"), deepest: p.deepestPlace || "the first floor", runes: p.runes.length, gold: got(p, "gold"),
    dealt: got(p, "dealt"), taken: got(p, "taken"), biggest: got(p, "biggest"), spells: got(p, "spells"), potions: got(p, "potions"), scrolls: got(p, "scrolls"),
    wands: got(p, "wands"), items: got(p, "items"), walked: got(p, "walked"), deaths: got(p, "deaths"), lost: got(p, "lost"), orbs: Math.max(1, (p.marks.get("orbs") ?? 0) + 1),
    good: !!p.marks.get("won_good"),
  };
}
