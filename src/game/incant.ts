// Casting a spell by saying its name: which of the things somebody can do they have just named, if any. People misspell names
// and speech recognition has never heard of most of them, so it goes by how they sound.
import { DATA } from "../data";
import { playerAbilities } from "./abilities";
import type { Player } from "./player";

export interface Power { k: "spell" | "ability"; id: string; name: string }

/** What can be called by its name: the same that can be put on the action bar. */
export function powersOf(p: Player): Power[] {
  return [
    ...p.spells.map((id) => ({ k: "spell" as const, id, name: DATA.spells[id].name })),
    // Nobody leaves their god by a slip of the tongue.
    ...playerAbilities(p).filter((a) => a.id !== "INV_RENOUNCE").map((a) => ({ k: "ability" as const, id: a.id, name: a.name })),
  ];
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[‘’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Roughly how it sounds: consonants, and a mark for each vowel. */
function sound(s: string): string {
  return s.replace(/ /g, "").replace(/ph/g, "f").replace(/[sc]h/g, "s").replace(/ck|q/g, "k").replace(/gh/g, "").replace(/th/g, "t").replace(/x/g, "ks").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k")
    .replace(/z/g, "s").replace(/j/g, "g").replace(/v/g, "f").replace(/d/g, "t").replace(/b/g, "p").replace(/w(?![aeiou])|h/g, "").replace(/[aeiouy]+/g, "a").replace(/(.)\1+/g, "$1");
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
const alike = (a: string, b: string) => 1 - distance(a, b) / Math.max(1, a.length, b.length);

function match(said: string, name: string): number {
  const a = said.replace(/ /g, ""), b = name.replace(/ /g, "");
  if (a === b) return 1;
  const letters = alike(a, b), sounds = alike(sound(said), sound(name));
  // Short names have too many neighbours: "shock" is not "shot", nor "sting" "string".
  if (b.length <= 7) return letters >= 0.85 ? letters : 0;
  return letters * 0.45 + sounds * 0.55;
}

const CALLS = /^(?:(?:ok|okay|now|and|then|i|ill|cast|casting|use|using|invoke|take this|eat)\s+)+/;
const ENOUGH = 0.76, AHEAD = 0.06;

/** Names one can be called by: its own, and for "Olgreb's Toxic Radiance" also without the owner. */
function names(name: string): string[] {
  const full = plain(name), bare = /^\S+['’]s?\s+\S+\s+\S/.test(name) ? plain(name.replace(/^\S+\s+/, "")) : "";
  return bare ? [full, bare] : [full];
}

/**
 * The power whose name has been said. It has to be all that was said, apart from "cast" and the like, so that talking about a
 * spell doesn't cast it. `unfinished`: more may follow, so a name that another one begins with has to wait.
 */
export function incantation(text: string, powers: readonly Power[], unfinished = false): Power | undefined {
  if (text.length > 80) return undefined;
  const all = plain(text), bare = all.replace(CALLS, "");
  let best: Power | undefined, top = 0, second = 0;
  for (const p of powers) {
    let s = 0;
    for (const n of names(p.name)) for (const said of new Set([all, bare])) {
      s = Math.max(s, match(said, n));
      // "Fireball! Fireball!"
      const w = said.split(" "), k = n.split(" ").length;
      if (w.length > k && w.length % k === 0 && w.every((x, i) => x === w[i % k])) s = Math.max(s, match(w.slice(0, k).join(" "), n));
    }
    if (s > top) { second = top; top = s; best = p; } else if (s > second) second = s;
  }
  if (!best || top < ENOUGH || (top < 1 && top - second < AHEAD)) return undefined;
  if (unfinished) {
    const n = sound(plain(best.name));
    if (powers.some((p) => p !== best && sound(plain(p.name)).startsWith(n.slice(0, -1)))) return undefined;
  }
  return best;
}
