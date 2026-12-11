// The graveyard: one stone for every character of yours that has died, kept in this browser. Each stone has one letter
// carved on it, in no particular order; together they spell a word. Speak it here and a hidden background opens up.
import { esc } from "./charpick";

const KEY = "megacrawl-graves";
const WORDS = ["SEXTON", "EPITAPH", "REQUIEM", "OSSUARY", "CHARNEL", "BELLTOLL"];
export const GRAVEDIGGER = "JOB_GRAVEDIGGER";

export interface Stone { name: string; title: string; cause: string; place: string; letter: string; when: number; key: string }
interface Yard { word: string; /** The letters of the word, in the order the dead will carve them. */ order: number[]; stones: Stone[]; open?: boolean }

const shuffled = (n: number) => {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

function load(): Yard {
  try {
    const y = JSON.parse(localStorage.getItem(KEY) ?? "null") as Yard | null;
    if (y?.word && Array.isArray(y.stones)) return y;
  } catch { /* start again */ }
  const word = WORDS[Math.floor(Math.random() * WORDS.length)];
  return { word, order: shuffled(word.length), stones: [] };
}
function save(y: Yard): void { try { localStorage.setItem(KEY, JSON.stringify(y)); } catch { /* not kept */ } }

export const stones = (): Stone[] => load().stones;
export const graveOpen = (): boolean => !!load().open;

/** A character has died: carve their stone, once for each character, with the next letter of the word. */
export function carve(c: Omit<Stone, "letter" | "when">): Stone | undefined {
  const y = load();
  if (y.stones.some((s) => s.key === c.key)) return undefined;
  const n = y.stones.filter((s) => s.letter).length, letter = n < y.word.length ? y.word[y.order[n]] : "";
  const s: Stone = { ...c, letter, when: Date.now() };
  y.stones.push(s);
  save(y);
  return s;
}

/** The word, spoken at the graveyard: true if it opens. */
export function speak(word: string): boolean {
  const y = load();
  if (word.trim().toUpperCase().replace(/[^A-Z]/g, "") !== y.word) return false;
  y.open = true;
  save(y);
  return true;
}

export function graveyardHtml(note: string): string {
  const y = load(), carved = y.stones.filter((s) => s.letter).length;
  const rows = [...y.stones].reverse().map((s) => `<div class="stone"><div class="rune">${esc(s.letter || "·")}</div><div class="who">${esc(s.name)}</div><div class="dim">${esc(s.title)}</div><div class="dim">${esc(s.cause)}</div><div class="dim">${esc(s.place)}</div></div>`).join("");
  const words = y.open
    ? `<div class="dim">The word was ${esc(y.word)}. The Gravedigger can be chosen as a background.</div>`
    : carved >= y.word.length
      ? `<div><input id="graveword" maxlength="12" placeholder="Speak the word" autocomplete="off"> <button id="speak">Speak</button></div>`
      : "";
  return `<div class="sub">The Graveyard</div>
    <div class="box"><div class="text">Here lie your dead.</div>
    <div class="yard">${rows || `<div class="dim">No graves yet.</div>`}</div>${words}${note ? `<div class="note">${esc(note)}</div>` : ""}</div>
    <div class="start"><button data-go="main">Back</button></div>`;
}
