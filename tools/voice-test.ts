// What is said and how: feelings in words and in voices, names of spells, deeper and higher voices, and how sound travels.
// Usage: npx tsx tools/voice-test.ts
import { readFileSync } from "node:fs";
import { Acoustics, hushed, reverberation } from "../src/audio/acoustics";
import { PitchShift, voiceOf } from "../src/audio/pitch";
import { Prosody } from "../src/audio/prosody";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { Level } from "../src/dungeon/level";
import { type Power, incantation } from "../src/game/incant";
import { feelingOf, mouthing } from "../src/net/mood";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: unknown, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

// ---------------------------------------------------------------- words
const SAID: Record<string, string[]> = {
  happy: ["I love this place!", "Yay, we did it!", "well done everyone", "nice, a rune :)", "thank you so much"],
  laugh: ["hahaha", "LOL that was funny", "hehehe nice one", "\u{1f602}\u{1f602}"],
  sad: ["I'm so sad...", "sorry, I lost my sword", "alas, farewell", "I'm not happy", ":("],
  angry: ["I hate you, you stupid ogre!", "DIE DIE DIE", "shut up", "GIVE THAT BACK", "I'm going to kill him!", "damn it"],
  scared: ["HELP! run away!", "aaaaaah", "I'm scared", "look out, behind you!", "we have to flee, it's too dangerous"],
  shocked: ["WHAT?!", "omg", "whoa, no way!", "wow", "holy cow"],
  disgusted: ["eww, gross", "that smells disgusting", "yuck"],
  thoughtful: ["hmm, which way should we go?", "maybe the left door?", "I wonder..."],
  neutral: ["the stairs are to the north", "ok", "I have two potions", "going down", "Mephitic Cloud!", ""],
};
for (const [mood, list] of Object.entries(SAID)) for (const t of list) { const f = feelingOf(t); check(f.mood === mood, `"${t}" is ${mood}, not ${f.mood} (${f.k.toFixed(2)})`); }
check(feelingOf("I HATE THIS!!!").k > feelingOf("i hate this").k, "shouting is stronger");
check(feelingOf("!".repeat(160)).mood === "neutral" && feelingOf("a".repeat(160)).k <= 1, "nonsense");
check(mouthing("mama", 0)!.open === 0 && mouthing("mama", 0.1)!.open > 0.8 && !mouthing("mama", 1), "a mouth says m and a");

// ---------------------------------------------------------------- spells
const of = (...n: string[]): Power[] => n.map((name) => ({ k: "spell", id: name, name }));
const book = of("Mephitic Cloud", "Mercury Arrow", "Fireball", "Freeze", "Freezing Cloud", "Shock", "Olgreb's Toxic Radiance", "Iskenderun's Battlesphere", "Blink", "Static Discharge", "Sting");
const cast = (t: string, want?: string) => { const g = incantation(t, book)?.name; check(g === want, `"${t}" casts ${want}, not ${g}`); };
for (const t of ["Mephetic Cloud!", "mephitic cloud", "MEPHITIC CLOUD!!!", "my fetid cloud", "I cast mephitic cloud", "mephistic cloud"]) cast(t, "Mephitic Cloud");
for (const t of ["Mercury Arrow!", "mercury arrows", "mercuryarrow", "Mercury Arrow! Mercury Arrow!"]) cast(t, "Mercury Arrow");
cast("fire ball", "Fireball"); cast("Fireball, fireball, fireball!", "Fireball"); cast("shock", "Shock"); cast("freeze!", "Freeze"); cast("freezing cloud", "Freezing Cloud");
cast("toxic radiance", "Olgreb's Toxic Radiance"); cast("all grebs toxic radiance", "Olgreb's Toxic Radiance"); cast("iskenderuns battle sphere", "Iskenderun's Battlesphere");
for (const t of ["", "!", "I think you should use mephitic cloud on them", "don't cast fireball", "shot", "string", "what a shock that was", "cloud", "arrow", "the mercury arrow spell is good", "help me", "blank", "a".repeat(500)]) cast(t);
check(incantation("freeze", book, true) === undefined && incantation("mercury arrow", book, true)?.name === "Mercury Arrow", "a name that may go on waits");
check(incantation("Lightning Bolt", book) === undefined, "what isn't in the book");
{
  // every spell there is answers to its own name, among all the others
  const all = Object.values(DATA.spells).map((s) => ({ k: "spell" as const, id: s.id, name: s.name })), wrong = all.filter((s) => incantation(`${s.name}!`, all)?.name !== s.name);
  check(!wrong.length, `by its own name: ${wrong.map((s) => s.name).slice(0, 10).join(", ")} (${wrong.length})`);
}

// ---------------------------------------------------------------- voices
const RATE = 48000;
/** Something like a voice. `env`: how loud, `hz`: how high, at a time. */
function voice(secs: number, hz: (t: number) => number, env: (t: number) => number, tone = 1): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round((secs * RATE) / 960) * 960);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    ph += (2 * Math.PI * hz(t)) / RATE;
    let v = 0;
    for (let k = 1; k <= 12; k++) v += Math.sin(k * ph) / k ** (1.6 / tone);
    out[i] = v * 0.12 * env(t);
  }
  return out;
}
function pitchOf(x: Float32Array): number {
  let best = 0, lag = 0;
  for (let l = 60; l < 800; l++) { let s = 0, e = 0, f = 0; for (let i = 12000; i < 20000; i++) { s += x[i] * x[i + l]; e += x[i] ** 2; f += x[i + l] ** 2; } s /= Math.sqrt(e * f); if (s > best + 0.01) { best = s; lag = l; } }
  return RATE / lag;
}
check(voiceOf("SP_SPRIGGAN") > 1.3 && voiceOf("SP_TROLL") < 0.8 && voiceOf("SP_HUMAN") === 1, "small ones squeak and large ones rumble");
for (const k of [voiceOf("SP_SPRIGGAN"), voiceOf("SP_TROLL"), 1.1]) {
  const x = voice(1.2, () => 160, () => 1), s = new PitchShift(k), y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += 960) y.set(s.process(x.slice(i, i + 960)), i);
  const got = pitchOf(y);
  check(Math.abs(got / (160 * k) - 1) < 0.03, `160 Hz becomes ${(160 * k).toFixed(0)}, not ${got.toFixed(0)}`);
  let click = 0, was = 0;
  for (let i = 6000; i < y.length - 1; i++) click = Math.max(click, Math.abs(y[i + 1] - y[i]));
  for (let i = 6000; i < x.length - 1; i++) was = Math.max(was, Math.abs(x[i + 1] - x[i]));
  check(click < was * Math.max(1, k) * 1.5, `no clicks at ${k}: ${click.toFixed(3)} against ${was.toFixed(3)}`);
}
const syllables = (t: number) => 0.25 + 0.75 * Math.max(0, Math.sin(t * 2 * Math.PI * 2.6)) ** 0.7;
const feel = (x: Float32Array, p = new Prosody()) => { const n = new Map<string, number>(); for (let i = 0; i + 960 <= x.length; i += 960) { p.feed(x.subarray(i, i + 960)); n.set(p.feeling.mood, (n.get(p.feeling.mood) ?? 0) + 1); } return [p, [...n].sort((a, b) => b[1] - a[1])] as const; };
const normal = () => { const [p, n] = feel(voice(5, (t) => 130 + 10 * Math.sin(t * 4), (t) => 0.4 * syllables(t))); check(n[0][0] === "neutral", `plain speech is ${n}`); p.rest(); return p; };
const tone = (want: string, x: Float32Array) => { const [p, n] = feel(x, normal()); check(n[0][0] === want || (n[1]?.[0] === want && n[0][0] === "neutral" && n[1][1] > 15), `${want}: ${n.map((a) => a.join(" ")).join(", ")}, at last ${p.feeling.mood}`); };
tone("angry", voice(2, (t) => 150 + 10 * Math.sin(t * 6), (t) => 1.4 * syllables(t), 1.5));
tone("sad", voice(2.5, () => 108, (t) => 0.16 * syllables(t * 0.7)));
tone("happy", voice(2.5, (t) => 175 + 45 * Math.sin(t * 5), (t) => 0.5 * syllables(t)));
tone("scared", voice(2, (t) => 225 + 5 * Math.sin(t * 40), (t) => 0.3 * syllables(t)));
tone("shocked", voice(0.7, () => 270, () => 1.2));
tone("laugh", voice(2, () => 180, (t) => (t * 4.5 % 1 < 0.45 ? 0.8 : 0.01)));
check(feel(new Float32Array(48000))[1][0][0] === "neutral", "silence");

// ---------------------------------------------------------------- rooms
const l = new Level("BRANCH_DUNGEON", 3);
for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) l.set(x, y, F.ROCK);
const dig = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) l.set(x, y, F.FLOOR); };
dig(5, 5, 24, 20); // a hall
dig(30, 5, 33, 8); // a small room behind a door
dig(25, 7, 29, 7); l.set(27, 7, F.DOOR);
dig(10, 21, 10, 30); dig(10, 30, 24, 30); // a passage around a corner
dig(50, 40, 52, 42); // nothing leads there
const at = (x: number, y: number, yaw = 0) => new Acoustics(l, { px: x + 0.5, py: y + 0.5, yaw });
const east = -Math.PI / 2, west = Math.PI / 2;
{
  const a = at(8, 12, east), near = a.to(9.5, 12.5), mid = a.to(14.5, 12.5), far = a.to(20.5, 12.5), back = at(8, 12, west).to(14.5, 12.5);
  check(near.loud > 0.95 && near.direct && near.below > 10000, `near: ${JSON.stringify(near)}`);
  check(Math.abs(far.loud / mid.loud - 0.5) < 0.01, "half as loud at twice the distance");
  check(back.loud < mid.loud * 0.7 && back.below < mid.below * 0.4, "turned away: fainter and duller");
  const door = at(28, 7, east).to(26.5, 7.5);
  check(door.below < 1000 && door.above > 100 && door.loud < 0.4 && !door.direct, `behind a door: ${JSON.stringify(door)}`);
  l.set(27, 7, F.OPEN_DOOR);
  const open = at(28, 7, west).to(26.5, 7.5);
  check(open.direct && open.above === 0 && open.loud > 0.7, "and with it open");
  l.set(27, 7, F.DOOR);
  const corner = at(10, 25, Math.PI).to(14.5, 30.5);
  check(!corner.direct && corner.loud > 0.05 && corner.below > 1500 && Math.hypot(corner.x - 10.5, corner.y - 30.5) < 1.6, `around a corner, from the corner: ${JSON.stringify(corner)}`);
  const wall = at(23, 14).to(26.5, 7.5), sealed = at(51, 41).to(48.5, 41.5);
  check(wall.loud > 0, "somehow");
  check(sealed.below < 450 && sealed.loud < 0.15 && sealed.loud > 0, `through stone: ${JSON.stringify(sealed)}`);
  const hall = at(14, 12).to(16.5, 12.5), small = at(31, 6).to(32.5, 6.5), hole = at(51, 41).to(51.5, 41.5);
  check(hall.room > small.room * 2 && hall.echo > small.echo * 1.6 && small.echo > hole.echo * 0.9, `large rooms echo: ${hall.echo} ${small.echo} ${hole.echo}`);
  check(reverberation(hall.room) > reverberation(small.room) * 1.25, `and for longer: ${reverberation(hall.room).toFixed(2)} s, ${reverberation(small.room).toFixed(2)} s`);
  const bare = at(14, 12).to(16.5, 12.5).echo;
  l.props = new Map(Array.from({ length: 60 }, (_, i) => [l.idx(6 + (i % 18), 6 + (i % 13)) * 4, {} as never]));
  check(at(14, 12).to(16.5, 12.5).echo < bare * 0.9, "a full room echoes less than an empty one");
  const h = hushed(near);
  check(h.below < 400 && h.loud < 0.5 && h.echo === 0, "silenced");
  const t = performance.now();
  for (let i = 0; i < 100; i++) { const q = at(8, 12); for (let j = 0; j < 8; j++) q.to(31.5, 6.5); }
  console.log(`a voice for 8 listeners: ${((performance.now() - t) / 100).toFixed(2)} ms`);
}
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
