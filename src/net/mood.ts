// The feeling in what somebody says, from the words themselves. How they say it aloud is judged in audio/prosody.ts.

export const MOODS = ["neutral", "happy", "laugh", "sad", "angry", "scared", "shocked", "disgusted", "thoughtful"] as const;
export type Mood = (typeof MOODS)[number];
/** `k`: how strongly, 0 to 1. */
export interface Feeling { mood: Mood; k: number }
export const CALM: Feeling = { mood: "neutral", k: 0 };

/** Words, with how much each says. A star stands for any ending. */
const WORDS: Record<Exclude<Mood, "neutral">, [number, string][]> = {
  laugh: [[5, "lol lmao lmfao rofl lolol hehe* haha* hihi* hoho* kek xd"], [2, "hilarious"], [1, "funny joke* kidding"]],
  happy: [
    [2.5, "yay* yippee woohoo* woot hooray hurray hurrah yess* love* wonderful fantastic awesome amazing brilliant excellent perfect delighted"],
    [1.8, "great happy glad nice sweet thanks thank ty thx congrats congratulations victory won win beautiful cheers friend* gg"],
    [1, "good cool fun yes yeah yep welcome hello hi hey greetings well finally lucky treasure loot rune"],
  ],
  sad: [
    [2.5, "sad* cry crying cried sob* heartbroken miserable grief mourn* depressed depressing tragic"],
    [1.8, "sorry alas lonely alone miss lost farewell goodbye unfortunate* pity unhappy hopeless regret* rip died"],
    [1, "bad bye hurt* tired poor gone sigh* unlucky wish"],
  ],
  angry: [
    [3, "fuck* bastard* bitch* asshole* motherfucker* goddamn* furious enraged"],
    [2.2, "hate* damn* shit* angry idiot* moron* stupid traitor* betray* revenge scum coward* rage* grr* argh* jerk"],
    [1.6, "kill* die destroy* crush smash slay attack* fight* murder* shut fool* dumb annoying wtf liar"],
    [0.8, "hell stop enough blast* curse*"],
  ],
  scared: [
    [2.6, "scared terrified afraid frightened aaa* aah* eek* panic* mercy horrifying terrifying"],
    [2, "help run flee retreat scary danger* dangerous careful beware nightmare creepy doomed escape"],
    [1, "hide dying surrounded oof yikes nervous worried trapped behind poison*"],
  ],
  shocked: [
    [2.6, "omg omfg whoa* woah* wow* gasp* unbelievable impossible holy incredible"],
    [1.8, "what wha* huh suddenly surprise* shocked shocking seriously jesus"],
    [0.8, "really oh wait"],
  ],
  disgusted: [[2.6, "ew* eww* yuck* gross ugh* disgusting revolting vile blech bleh nasty"], [1.6, "stinks stink smells rotten filthy puke vomit* foul"]],
  thoughtful: [[2, "hmm* hm wonder* perhaps maybe"], [1.2, "think* why how where who which should guess suppose consider"]],
};
const SIGNS: [RegExp, Mood, number][] = [
  [/[\u{1f602}\u{1f923}\u{1f606}]|\bx[dD]+\b/gu, "laugh", 3],
  [/[\u{1f600}-\u{1f605}\u{1f60a}\u{1f60d}\u{1f642}\u{1f970}\u{1f973}❤]|[:=;]-?[)D\]]|\^_*\^|<3/gu, "happy", 2.2],
  [/[\u{1f622}\u{1f62d}\u{1f614}\u{1f61e}\u{1f641}☹]|[:=]'?-?[(\[]|\bT_T\b|;_;/gu, "sad", 2.4],
  [/[\u{1f620}\u{1f621}\u{1f624}\u{1f92c}]|>:-?[(\[]/gu, "angry", 4.8],
  [/[\u{1f628}\u{1f630}\u{1f631}]|\bD:/gu, "scared", 2.6],
  [/[\u{1f632}\u{1f62e}\u{1f62f}\u{1f633}\u{1f92f}]|[:=]-?[oO]\b|\b[oO][_.][oO]\b/gu, "shocked", 2.6],
  [/[\u{1f922}\u{1f92e}]/gu, "disgusted", 2.8],
  [/[\u{1f914}]/gu, "thoughtful", 2.4],
];
const PHRASES: [RegExp, Mood, number][] = [
  [/\b(look out|watch out|get out|go away from|behind you|run away|save me|low (hp|health)|about to die|too many)\b/g, "scared", 2.4],
  [/\b(no way|oh my|what the|are you serious|can'?t believe|did you see)\b/g, "shocked", 2.2],
  [/\b(shut up|go to hell|screw you|how dare|i'?ll kill|get (him|her|it|them)|fed up|sick of)\b/g, "angry", 2.4],
  [/\b(well done|good job|nice one|good game|we did it|let'?s go+|thank you)\b/g, "happy", 2],
  [/\b(let me see|not sure|i don'?t know|what if)\b/g, "thoughtful", 1.8],
  [/\b(i'?m dead|we'?re dead)\b/g, "scared", 1.6],
];
const NOT = /^(not|no|never|don'?t|doesn'?t|didn'?t|isn'?t|wasn'?t|aren'?t|won'?t|can'?t|cannot|nothing|without|hardly)$/;
/** What is left of a feeling that is denied. */
const OPPOSITE: Partial<Record<Mood, [Mood, number]>> = { happy: ["sad", 0.8], sad: ["happy", 0.4], angry: ["neutral", 0], scared: ["happy", 0.3], laugh: ["angry", 0.6] };

const exact = new Map<string, [Mood, number][]>(), begins: [string, Mood, number][] = [];
for (const [mood, rows] of Object.entries(WORDS) as [Mood, [number, string][]][]) for (const [n, list] of rows) for (const w of list.split(" ")) {
  if (w.endsWith("*")) begins.push([w.slice(0, -1), mood, n]);
  else exact.set(w, [...(exact.get(w) ?? []), [mood, n]]);
}

export function feelingOf(text: string): Feeling {
  const score = new Map<Mood, number>(), add = (m: Mood, n: number) => { if (m !== "neutral") score.set(m, (score.get(m) ?? 0) + n); };
  let plain = text;
  for (const [re, m, n] of SIGNS) { for (const _ of plain.matchAll(re)) add(m, n); plain = plain.replace(re, " "); }
  const low = plain.toLowerCase().replace(/[‘’]/g, "'");
  for (const [re, m, n] of PHRASES) for (const _ of low.matchAll(re)) add(m, n);
  const words = low.match(/[\p{L}']+/gu) ?? [];
  words.forEach((w, i) => {
    // "noooo" is "noo", "yessss" is "yess".
    const s = w.replace(/(.)\1{2,}/gu, "$1$1"), one = w.replace(/(.)\1+/gu, "$1"), drawn = /(.)\1{2,}/u.test(w) ? 1.4 : 1;
    const hits = exact.get(w) ?? exact.get(s) ?? (drawn > 1 ? exact.get(one) : undefined) ?? begins.filter(([b]) => w.startsWith(b) || s.startsWith(b)).sort((a, b) => b[0].length - a[0].length).slice(0, 1).map(([, m, n]) => [m, n] as [Mood, number]);
    const denied = words.slice(Math.max(0, i - 2), i).some((x) => NOT.test(x));
    for (const [m, n] of hits) {
      const o = denied ? OPPOSITE[m] : undefined;
      if (o) add(o[0], n * o[1]);
      else add(m, n * drawn);
    }
    if (/^no{2,}$/.test(w)) add(w.length > 4 ? "scared" : "sad", 1.8);
  });
  // How it is written.
  const letters = plain.match(/\p{L}/gu)?.length ?? 0, capitals = plain.match(/\p{Lu}/gu)?.length ?? 0;
  const shouts = letters >= 4 && capitals / letters > 0.7, marks = plain.match(/!/g)?.length ?? 0;
  if (/\?!|!\?|\?\?/.test(plain)) add("shocked", 1.8);
  else if (/\?\s*$/.test(plain)) add("thoughtful", 0.9);
  if (/(\.\.\.|…)\s*$/.test(plain)) add(score.has("thoughtful") ? "thoughtful" : "sad", 0.7);
  if (shouts && !score.size) add("angry", 1.8);
  let mood: Mood = "neutral", top = 0;
  for (const [m, n] of score) if (n > top) { mood = m; top = n; }
  if (top < 0.75) return CALM;
  return { mood, k: Math.min(1, 0.3 + top * 0.17 + Math.min(3, marks) * 0.08 + (shouts ? 0.25 : 0)) };
}

/** The shape of a mouth: how far it is open, and how wide (1: at rest; less: rounded). */
export interface Shape { open: number; wide: number }
const VOWEL: Record<string, [number, number]> = { a: [0.95, 1], e: [0.55, 1.15], i: [0.4, 1.28], y: [0.35, 1.2], o: [0.75, 0.66], u: [0.45, 0.52] };
const CLOSED = "mbp", ROUND = "wq", TEETH = "fvszcxj";
/** Letters a mouth says in a second. */
export const PACE = 15;

/** What a mouth does `t` seconds after it began to say something; undefined when it is done. */
export function mouthing(text: string, t: number): Shape | undefined {
  const i = Math.floor(t * PACE);
  if (i >= text.length) return undefined;
  const c = text[i].normalize("NFD")[0].toLowerCase();
  if (VOWEL[c]) return { open: VOWEL[c][0], wide: VOWEL[c][1] };
  if (CLOSED.includes(c)) return { open: 0, wide: 1 };
  if (ROUND.includes(c)) return { open: 0.2, wide: 0.55 };
  if (TEETH.includes(c)) return { open: 0.14, wide: 1.15 };
  if (/[\s\p{P}]/u.test(c)) return { open: 0.03, wide: 1 };
  if (/[a-z]/.test(c)) return { open: 0.28, wide: 1.05 };
  // Another alphabet: something is said, whatever it is.
  return { open: 0.25 + ((c.codePointAt(0)! * 7) % 10) / 14, wide: 0.7 + ((c.codePointAt(0)! * 3) % 10) / 18 };
}
