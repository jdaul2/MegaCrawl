// Whether everything that can be heard has been recorded, and who walks how.
// Usage: npx tsx tools/sound-test.ts [print]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { blowOn, castSound, gaitOf, stuffOf, strikeSound, throatOf } from "../src/audio/cues";
import { DATA, loadData } from "../src/data";
import { Monster } from "../src/game/monster";
import { CRASH } from "../src/render/breakage";
import { COLS } from "../src/render/vfxpresets";

const pub = new URL("../public/", import.meta.url), print = process.argv[2] === "print";
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`data/${n}.json`, pub), "utf8")));
let fails = 0;
const check = (ok: unknown, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

const { effects, loops } = JSON.parse(readFileSync(new URL("audio/manifest.json", pub), "utf8")) as { effects: Record<string, [number, number][]>; loops: Record<string, string[]> };
const pack = readFileSync(new URL("audio/effects.bin", pub));
check(Object.values(effects).flat().every(([at, n]) => n > 100 && at + n <= pack.length && pack.toString("latin1", at, at + 4) === "OggS"), "every clip is in the pack");
check(Object.values(loops).flat().every((f) => statSync(new URL(`audio/${f}`, pub)).size > 1000), "all the ambience is there");

const wanted = new Set<string>(), used = new Set<string>();
for (const dir of ["audio", "ui"]) for (const f of readdirSync(new URL(`../src/${dir}/`, import.meta.url)).filter((f) => f.endsWith(".ts"))) {
  const s = readFileSync(new URL(`../src/${dir}/${f}`, import.meta.url), "utf8");
  for (const m of s.matchAll(/SOUND\.play\(([^{]*)\{/g)) for (const e of m[1].replace(/===? "\w*"/g, "").matchAll(/"([a-z_]+)"/g)) wanted.add(e[1]);
  if (dir === "audio") for (const m of s.matchAll(/"([a-z]+(?:_[a-z]+)*)"/g)) used.add(m[1]);
}
for (const list of Object.values(CRASH)) for (const [e] of list) wanted.add(e);
for (const el of Object.keys(COLS)) { const e = strikeSound(el); if (e) wanted.add(e); }
for (const s of Object.values(DATA.spells)) wanted.add(castSound(s.schools));

const walks: Record<string, string[]> = {}, made: Record<string, string[]> = {};
for (const d of Object.values(DATA.monsters)) {
  const m = new Monster(d, 1, 1), k = gaitOf(m), s = stuffOf(m), t = throatOf(m);
  if (k) { wanted.add(k.step); if (k.with) wanted.add(k.with); check(k.stride > 0.1 && k.rate > 0.4 && k.rate < 2 && k.loud > 0 && k.loud <= 1, `${d.name} walks sensibly`); }
  if (t) wanted.add(t);
  for (const blade of [true, false]) for (const hard of [true, false]) for (const [e] of blowOn(s, blade, hard)) wanted.add(e);
  (walks[k?.step ?? "none"] ??= []).push(d.name);
  (made[s] ??= []).push(d.name);
}
const missing = [...wanted].filter((e) => !effects[e]);
check(!missing.length, `everything has been recorded, except ${missing.join(", ")}`);
const idle = Object.keys(effects).filter((e) => !wanted.has(e) && !used.has(e) && !["quaff", "read", "wield", "wear", "zap", "slurp", "bell"].includes(e));
check(!idle.length, `nothing lies around unused: ${idle.join(", ")}`);

const step = (n: string) => gaitOf(new Monster(DATA.monsterByName.get(n)!, 1, 1))?.step, stuff = (n: string) => stuffOf(new Monster(DATA.monsterByName.get(n)!, 1, 1));
for (const [n, want] of Object.entries({ orc: "step_boot", goblin: "step_boot", ogre: "step_heavy", "stone giant": "step_heavy", naga: "step_slither", adder: "step_slither", "wolf spider": "step_tick", scorpion: "step_tick", jelly: "step_slime", centaur: "step_hoof", "iron golem": "step_metal", zombie: "step_drag", "skeletal warrior": "step_bone", "deep elf elementalist": "step_boot", warg: "step_soft",
  hound: "step_soft", jackal: "step_soft", bat: undefined, phantom: undefined, plant: undefined, "killer bee": undefined, "fire elemental": undefined })) if (DATA.monsterByName.get(n)) check(step(n) === want, `${n}: ${want}, not ${step(n)}`);
for (const [n, want] of Object.entries({ orc: "flesh", jelly: "slime", "iron golem": "metal", "war gargoyle": "stone", phantom: "spirit", plant: "wood", scorpion: "shell", "ice statue": "ice" })) if (DATA.monsterByName.get(n)) check(stuff(n) === want, `${n}: ${want}, not ${stuff(n)}`);
check(castSound(["Fire"]) === "cast_fire" && castSound(["conjuration", "air"]) === "cast_air" && castSound(["air"]) === "cast_wind" && castSound([]) === "cast", "schools have their sounds");
if (print) { for (const [k, v] of Object.entries(walks)) console.log(`${k} (${v.length}): ${v.join(", ")}\n`); for (const [k, v] of Object.entries(made)) console.log(`${k} (${v.length}): ${v.slice(0, 60).join(", ")}\n`); }
console.log(fails ? `${fails} failed` : `sound: all fine (${Object.keys(effects).length} effects, ${Object.values(effects).flat().length} clips)`);
process.exit(fails ? 1 : 0);
