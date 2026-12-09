// Save round-trip: play a few levels, serialize, reload, compare state, then keep playing the loaded game.
import { readFileSync } from "node:fs";
import { TURN_SECONDS } from "../src/constants";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { ID, type Item, makeUnrand, resetIdentification, unrandPowers } from "../src/game/items";
import { Monster } from "../src/game/monster";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";
import { RULES, World } from "../src/game/world";
import { decodeWorld, encodeWorld, putIn } from "../src/game/worldsave";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

resetIdentification();
const g = new Game(new Player("Saver", DATA.species.SP_DEEP_ELF, DATA.jobs.JOB_CONJURER), planDungeon());

// Visit a few levels and fight a little.
for (let d = 2; d <= 4; d++) {
  g.enterLevel("BRANCH_DUNGEON", d, { kind: "down", idx: 0 });
  for (let i = 0; i < 200; i++) g.update(TURN_SECONDS / 2);
}
g.enterLevel("BRANCH_DUNGEON", 3, { kind: "up", idx: 0 });
g.player.gold = 123;
g.player.status.set("hasted", 7);
const m0 = g.level.monsters[0];
if (m0) g.level.clouds.set(g.level.idx(m0.tx, m0.ty), { type: "freezing", t: 5, owner: m0, power: 30 });

const t0 = performance.now();
const file = JSON.parse(JSON.stringify(serializeGame(g)));
const bytes = JSON.stringify(file).length;
const t1 = performance.now();
const knownBefore = [...ID.known].sort().join();
resetIdentification();
const h = deserializeGame(file);
const t2 = performance.now();
console.log(`save ${(bytes / 1024).toFixed(0)} KB, serialize ${(t1 - t0).toFixed(0)} ms, load ${(t2 - t1).toFixed(0)} ms, levels ${h.levels.size}`);

check(h.player instanceof Player && h.player.gold === 123, "player restored");
check(h.player.species === DATA.species.SP_DEEP_ELF, "species is the DATA object");
check(h.level === h.levels.get("BRANCH_DUNGEON:3"), "current level identity");
check(h.levels.size === g.levels.size, "all levels");
check(h.player.status.get("hasted") === 7, "statuses");
check([...ID.known].sort().join() === knownBefore, "identification");
check(h.player.inventory.length === g.player.inventory.length && h.player.equip.weapon?.uid === g.player.equip.weapon?.uid, "inventory");
if (h.player.equip.weapon) check(h.player.inventory.includes(h.player.equip.weapon), "equipped item is the same object as the inventory item");
for (const [k, l] of g.levels) {
  const l2 = h.levels.get(k)!;
  check(l2.feat.every((f, i) => f === l.feat[i]) && l2.explored.every((f, i) => f === l.explored[i]), `level ${k} grid`);
  check(l2.monsters.length === l.monsters.length && l2.monsters.every((m) => m instanceof Monster && m.def === DATA.monsters[m.def.id]), `level ${k} monsters`);
  check(l2.items.length === l.items.length, `level ${k} items`);
  for (const m of l2.monsters) check(l2.mgrid[l2.idx(m.tx, m.ty)] === m.uid, `level ${k} mgrid for ${m.def.name}`);
}
if (m0) {
  const c = h.level.clouds.get(h.level.idx(m0.tx, m0.ty));
  check(!!c && c.owner === h.level.monsters.find((m) => m.uid === m0.uid), "cloud owner is the live monster");
}
// The loaded game keeps running.
for (let i = 0; i < 400; i++) h.update(TURN_SECONDS / 2);
h.enterLevel("BRANCH_DUNGEON", 5, { kind: "down", idx: 0 });
for (let i = 0; i < 200; i++) h.update(TURN_SECONDS / 2);
check(!h.over || h.over === "dead", "still playable");

// On a server: artefacts keep their powers, and those saved without them get theirs back.
{
  const w = new World(planDungeon(), RULES.coop), a = new Game(new Player("Ann", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), w), own = makeUnrand()!, known = DATA.unrands.find((u) => unrandPowers(u.name).AC)!;
  const random = own.sub && { ...own, art: { name: "of Testing", props: { HP: 10, AC: 3 }, bools: [], unrand: false } } as Item;
  a.player.inventory.push(own);
  if (random) a.player.equip.weapon = random;
  const saved = JSON.stringify(encodeWorld(w, new Map([["ann", a]]), new Map()));
  const back = (s: string) => { const r = decodeWorld(JSON.parse(s), RULES.coop); return putIn(r.world, r.members.get("ann")!, true).player; };
  const p = back(saved);
  check(p.equip.weapon?.art?.props.HP === 10 && p.artProp("AC") === 3, "artefacts keep their powers on the server");
  check(JSON.stringify(p.inventory.find((i) => i.art?.name === own.art!.name)?.art?.props) === JSON.stringify(own.art!.props), "and so do Crawl's own");
  random!.art = { name: known.name, bools: [], unrand: true } as unknown as Item["art"];
  check(back(JSON.stringify(encodeWorld(w, new Map([["ann", a]]), new Map()))).artProp("AC") === unrandPowers(known.name).AC, "one saved without them is mended");
  random!.art = { name: "of Testing", bools: [], unrand: false } as unknown as Item["art"];
  check(back(JSON.stringify(encodeWorld(w, new Map([["ann", a]]), new Map()))).artProp("AC") === 0, "a random one at least loads");
}
console.log(fails ? `${fails} failures` : "OK: save round-trip");
process.exit(fails ? 1 : 0);
