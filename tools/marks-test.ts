// What floors remember: each kind of death leaves its own mark, there are never too many, they are saved, survive leaving the
// floor, reach other players' screens the same, and go when the ground changes or others move in.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { addStatus } from "../src/game/actor";
import { Game } from "../src/game/game";
import { shades } from "../src/game/innards";
import { resetIdentification } from "../src/game/items";
import { MAX_REMAINS, MAX_STAINS, addStain, dropMarks, tidyMarks } from "../src/game/marks";
import { Monster } from "../src/game/monster";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

let fails = 0;
const check = (ok: unknown, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

for (const c of [0x000000, 0x123456, 0x900010, 0xd8ccb0, 0xffffff, 0x60ff30]) {
  check(shades(c).join() === [0.75, 1, 1.25].map((k) => new THREE.Color(c).multiplyScalar(k).getHex()).join(), `shades of ${c.toString(16)} are as three.js makes them`);
}

resetIdentification();
const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
g.enterLevel("BRANCH_DUNGEON", 2, { kind: "down", idx: 0 });
const l = g.level;
for (const m of [...l.monsters]) l.removeMonster(m);
for (let y = 10; y < 50; y++) for (let x = 10; x < 60; x++) l.set(x, y, F.FLOOR);
let at = 0;
const kill = (name: string, kind: string, prepare?: (m: Monster) => void) => {
  const m = new Monster(DATA.monsterByName.get(name)!, 11 + (at % 16) * 3, 11 + Math.floor(at / 16) * 3);
  at++;
  l.placeMonster(m, m.tx, m.ty);
  prepare?.(m);
  l.marks = { next: l.marks?.next ?? 1, stains: [], remains: [] };
  g.killMonster(m, null, kind, 1);
  return l.marks!;
};
const looks = (k: ReturnType<typeof kill>) => [...new Set(k.stains.map((s) => s.look))].join();
for (const [name, kind, look, body] of [
  ["orc", "melee", "blood", 1], ["orc", "bolt:BEAM_FIRE", "scorch", 1], ["orc", "bolt:BEAM_COLD", "frost", 1], ["orc", "bolt:BEAM_ACID", "pits", 1],
  ["orc", "bolt:BEAM_POISON", "slick", 1], ["orc", "bolt:BEAM_NEG", "dust", 1], ["orc", "banish", "", 0],
] as const) {
  const k = kill(name, kind);
  check(looks(k) === look && k.remains.length === body, `${name} by ${kind}: ${looks(k)}, ${k.remains.length} remains`);
}
check(looks(kill("orc", "melee", (m) => addStatus(m, "petrified", 9))) === "grit", "stone leaves grit");
const summoned = kill("orc", "melee", (m) => { m.summonedFor = 10; });
check(!summoned.stains.length && !summoned.remains.length, "the summoned leave nothing");
const wet = kill("orc", "melee", (m) => l.set(m.tx, m.ty, F.DEEP_WATER));
check(!wet.stains.length && !wet.remains.length, "nor does anybody in deep water");

// Whoever draws the death is told what will lie there.
const told: { k: string; lies?: { id: number; x: number; y: number } }[] = [], was = g.hooks.vfx;
g.hooks.vfx = (e) => { if (e.k === "monDie") told.push(e); };
const left = kill("orc", "melee").remains[0];
check(told.length === 1 && told[0].lies?.id === left.id && told[0].lies.x === left.x, "a death tells what it leaves");
kill("orc", "bolt:BEAM_HOLY");
check(told.length === 2 && !told[1].lies, "and that it leaves nobody");
g.hooks.vfx = was;

l.marks = undefined;
g.explodeAt(30.5, 30.5, g.player, undefined, "BEAM_FIRE", 1, "fireball");
check(l.marks!.stains.length === 1 && l.marks!.stains[0].look === "scorch", "a blast scorches the ground though nobody dies");
for (let i = 0; i < 5; i++) g.explodeAt(30.5, 30.5, g.player, undefined, "BEAM_FIRE", 1, "fireball");
check(l.marks!.stains.length === 1 && (l.marks!.stains[0] as { size: number }).size <= 1.7, "those on one spot run together, and no wider than a wall hides");

// Never too many, and the unique ones stay.
l.marks = undefined;
const boss = new Monster(Object.values(DATA.monsters).find((d) => d.name === "Sigmund")!, 12, 12);
l.placeMonster(boss, 12, 12);
g.killMonster(boss, null, "melee", 1);
for (let i = 0; i < 400; i++) {
  const m = new Monster(DATA.monsterByName.get("orc")!, 11 + (i % 40), 14 + Math.floor(i / 40) * 2);
  l.placeMonster(m, m.tx, m.ty);
  g.killMonster(m, null, "melee", 1);
}
check(l.marks!.stains.length === MAX_STAINS && l.marks!.remains.length === MAX_REMAINS, `kept ${l.marks!.stains.length} stains and ${l.marks!.remains.length} remains`);
check(l.marks!.remains.some((r) => r.unique), "Sigmund is still there after 400 others");

// Saved, and there on coming back.
const before = JSON.stringify(l.marks), h = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
check(JSON.stringify(h.level.marks) === before, "marks are saved");
console.log(`a full floor of marks: ${(before.length / 1024).toFixed(1)} KB`);
g.enterLevel("BRANCH_DUNGEON", 3, { kind: "down", idx: 0 });
g.enterLevel("BRANCH_DUNGEON", 2, { kind: "up", idx: 0 });
check(g.level === l && JSON.stringify(l.marks) === before, "and there on coming back");

const n = l.marks!.stains.length;
tidyMarks(l, 8, (x) => x < 20);
check(l.marks!.stains.length === n - 8, "others who move in clear up a few");
dropMarks(l, () => true);
addStain(l, 0, "blood", 5.5, 5.5, 1, 0);
check(l.marks!.stains.length === (l.get(5, 5) === F.FLOOR ? 1 : 0) && !l.marks!.remains.length, "changed ground keeps none");

console.log(fails ? `${fails} failed` : "ok");
process.exit(fails ? 1 : 0);
