// Everything there is to record for creatures to say it: writes a list of {actor, key, text, mood, on, who} to the given file.
// usage: npx tsx tools/voice-script.ts script.json
import { readFileSync, writeFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { JOKES, MATE_TOPICS, PRAISE, QUARRELS, type Register, RULES, TOPICS } from "../src/game/lines";
import { Monster } from "../src/game/monster";
import { speaks, voiceSpec } from "../src/game/talk";
import { type Actor, SPOKEN, clipKey, dialect, ways } from "../src/game/voiced";
import { type Mood, feelingOf } from "../src/net/mood";

await loadData(undefined, async (n) => JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));

const KINDS: Record<Actor, [Register, string[]]> = {
  orc: ["rough", ["orc", "gnoll"]], goblin: ["rough", ["goblin", "kobold"]], ogre: ["brute", ["ogre"]], elf: ["high", ["elf", "holy"]], naga: ["high", ["naga"]], undead: ["high", ["undead"]], demon: ["high", ["demon", "draconian"]],
  man: ["plain", ["dwarf", "centaur", "tengu", "merfolk", "spriggan", "human"]], woman: ["plain", ["dwarf", "centaur", "tengu", "merfolk", "spriggan", "human"]],
};
const TRAITS = ["bold", "craven", "cruel", "weary", "sly", "jolly"], KEEPERS: Actor[] = ["man", "woman", "elf", "orc", "naga"];
const WAYS = ["I don't know this place any better than you do.", "The stairs? You're almost standing on them.", ...["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"].map((s) => `There were stairs to the ${s}.`)];

interface Take { actor: Actor; key: string; text: string; mood: Mood; on: string; who: string }
const all = new Map<string, Take>();
const add = (actor: Actor, heard: string, mood: Mood | undefined, on: string, who = "") => {
  const key = clipKey(heard);
  if (!all.has(actor + key)) all.set(actor + key, { actor, key, text: heard, mood: mood ?? feelingOf(heard).mood, on, who });
};
/** Every way in which a line can come out. */
const variants = (line: string): string[] => {
  const t = SPOKEN[line] ?? line, out = t === "{Way}" ? WAYS : ways(t);
  for (const x of out) if (/[{}[\]]/.test(x)) throw new Error(`Nobody can say this: ${x}`);
  return out;
};

for (const [actor, [reg, kinds]] of Object.entries(KINDS) as [Actor, [Register, string[]]][]) {
  const fits = new Set([reg, ...kinds, ...TRAITS]);
  for (const r of RULES) {
    const who = r.who?.split(" ");
    if (who && !who.some((x) => fits.has(x)) || r.on.startsWith("shop") && !KEEPERS.includes(actor)) continue;
    if (reg === "brute" && RULES.some((o) => o.on === r.on && o.who === "brute") && !who?.some((x) => x === "brute" || kinds.includes(x))) continue;
    for (const t of r.say) for (const v of variants(t)) add(actor, dialect(v, reg), r.mood, r.on);
  }
  for (const t of TOPICS) if (t.who ? t.who.split(" ").some((x) => fits.has(x)) : reg !== "brute") for (const x of t.turns.flat()) for (const v of variants(x)) add(actor, dialect(v, reg), undefined, "topic");
  for (const [on, topics] of [["quarrel", QUARRELS], ["joke", JOKES], ["praise", PRAISE]] as const) for (const t of topics) if (t.who!.split(" ").some((x) => fits.has(x))) t.turns.forEach((turn, i) => { for (const x of turn) for (const v of variants(x)) add(actor, dialect(v, reg), t.moods?.[i], on); });
  // Companions at rest: with one of few words, both talk that way.
  for (const t of MATE_TOPICS) if (t.who === "brute" || reg !== "brute") for (const x of t.turns.flat()) for (const v of variants(x)) add(actor, dialect(v, reg), undefined, "rest");
}
const general = all.size;
for (const d of Object.values(DATA.monsters)) {
  const own = d.unique ? DATA.speech[d.name] : undefined, m = own && new Monster(d, 1, 1);
  if (own && m && speaks(m)) for (const [on, lines] of Object.entries(own)) for (const t of lines.flatMap(ways)) add(voiceSpec(m).actor, t, undefined, `unique ${on}`, d.name);
}
const list = [...all.values()];
writeFileSync(process.argv[2], JSON.stringify(list));
const by: Record<string, number> = {};
for (const t of list) by[t.actor] = (by[t.actor] ?? 0) + 1;
console.log(list.length, "lines,", list.length - general, "of them only for named ones;", JSON.stringify(by));
