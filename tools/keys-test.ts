// Keys: dropped by humanoids now and then and by vault guards often; they open locked treasure rooms, grand chests and
// prison cells, and are used up doing it. Usage: npx tsx tools/keys-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { addChest, chestContents } from "../src/game/chests";
import { Game } from "../src/game/game";
import { itemDescription, itemName, newItem, resetIdentification } from "../src/game/items";
import { hasKey, keyFrom, locked, prison, treasureRoom, unlockDoor } from "../src/game/keys";
import { Player } from "../src/game/player";
import { decodeGraph, encodeGraph } from "../src/game/save";
import { castSpellEffect } from "../src/game/spellbook";
import { tileX, tileY } from "../src/game/actor";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };
const game = () => new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
const keys = (g: Game) => g.player.inventory.filter((i) => i.cls === "key").reduce((n, i) => n + i.quantity, 0);

// The item: four colours, named, described, stacking.
{
  const g = game();
  const names = ["KEY_GOLD", "KEY_SILVER", "KEY_COPPER", "KEY_IRON"].map((s) => itemName(newItem("key", s)));
  console.log("    ", names.join(", "));
  check(new Set(names).size === 4 && names.every((n) => /key/.test(n)), "four colours of key, each named");
  check(/locked/.test(itemDescription(newItem("key", "KEY_GOLD"))), "a key says what it opens");
  g.player.addItem(newItem("key", "KEY_GOLD")); g.player.addItem(newItem("key", "KEY_GOLD"));
  check(g.player.inventory.filter((i) => i.cls === "key").length === 1 && keys(g) === 2, "keys of a colour stack");
  check(g.wouldAutoPickup(newItem("key", "KEY_IRON")), "keys are picked up by themselves");
}

// Who has them: humanoids rarely, vault guards often, beasts never.
{
  const g = game(), l = g.level, n = 6000, got: Record<string, number> = {};
  for (const m of [...l.monsters]) l.removeMonster(m);
  const [sx, sy] = l.randomFloor(() => true)!;
  for (const id of ["MONS_ORC", "MONS_VAULT_GUARD", "MONS_RAT"]) {
    got[id] = 0;
    for (let i = 0; i < n; i++) {
      const before = l.items.length, m = spawnMonster(l, DATA.monsters[id], sx, sy, 1)!;
      keyFrom(g, m);
      got[id] += l.items.length - before;
      l.items.length = before;
      l.removeMonster(m);
    }
  }
  console.log(`     keys from ${n} each: orc ${got.MONS_ORC}, vault guard ${got.MONS_VAULT_GUARD}, rat ${got.MONS_RAT}`);
  check(got.MONS_ORC > n / 100 && got.MONS_ORC < n / 40, "rough humanoids like orcs have one about 1 in 60");
  check(got.MONS_VAULT_GUARD > n / 6, "vault guards have one far more often");
  check(got.MONS_RAT === 0, "beasts never do");
}

// How often locked rooms and grand chests turn up by themselves.
{
  let floors = 0, vaults = 0, cells = 0, grand = 0;
  for (let run = 0; run < 4; run++) for (let d = 2, g = game(); d <= 14; d++) {
    g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
    floors++;
    for (const v of g.level.locks?.values() ?? []) v.kind === "vault" ? vaults++ : cells++;
    grand += (g.level.chests ?? []).filter((c) => c.grand).length;
  }
  console.log(`     on ${floors} floors: ${vaults} locked rooms, ${cells} prison cells, ${grand} grand chests`);
  check(vaults > 0 && vaults < floors * 0.4, "locked rooms are uncommon, but there");
  check(grand >= vaults && grand < floors * 0.6, "grand chests are rare");
}

// A treasure room: locked, opened with a key, which is used up; a grand chest inside.
{
  const g = game();
  let ok = false;
  for (let d = 3; d <= 10 && !ok; d++) { g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" }); g.level.locks?.clear(); ok = treasureRoom(g); }
  check(ok, "a treasure room can be placed");
  const l = g.level, [cell] = [...l.locks!][0], x = cell % l.w, y = Math.floor(cell / l.w);
  check(l.get(x, y) === F.SEALED_DOOR && locked(l, x, y), "its door is locked");
  const chest = l.chests!.find((c) => c.grand && Math.abs(c.x - x) + Math.abs(c.y - y) <= 6);
  check(!!chest, "there is a grand chest in it");
  // Survives saving, as the level is sent to others.
  const copy = decodeGraph(JSON.parse(JSON.stringify(encodeGraph(l)))) as typeof l;
  check(copy.locks?.get(cell)?.kind === "vault", "the lock is kept with the level");
  unlockDoor(g, x, y);
  check(locked(l, x, y), "no key: it stays locked");
  g.player.addItem(newItem("key", "KEY_COPPER"));
  unlockDoor(g, x, y);
  check(!locked(l, x, y) && l.get(x, y) === F.OPEN_DOOR, "with a key it opens");
  check(!hasKey(g), "and the key is used up");
}

// A grand chest: locked without a key; with one, an artefact and gold.
{
  const g = game(), l = g.level;
  const spot = l.randomFloor((x, y) => l.get(x, y - 1) !== F.FLOOR)!;
  const c = addChest(l, spot[0], spot[1], [0, -1], false, 12, true);
  let arts = 0, golds = 0;
  for (let i = 0; i < 200; i++) { const it = chestContents(c); if (it.some((x) => x.art)) arts++; if (it.some((x) => x.cls === "gold" && x.quantity > 200)) golds++; }
  check(arts >= 195 && golds === 200, `a grand chest always holds an artefact (${arts}/200) and a pile of gold (${golds}/200)`);
  g.openChest(c);
  check(!c.open, "a grand chest won't open without a key");
  g.player.addItem(newItem("key", "KEY_SILVER"));
  g.player.attackCooldown = 0;
  g.openChest(c);
  check(c.open && !hasKey(g), "with a key it opens, and the key is used up");
}

// A prison cell: a mercenary in it, who comes along for nothing once let out.
{
  const g = game();
  let ok = false;
  for (let d = 3; d <= 10 && !ok; d++) { g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" }); g.level.locks?.clear(); ok = prison(g); }
  check(ok, "a prison cell can be placed");
  const l = g.level, [cell, lock] = [...l.locks!][0], x = cell % l.w, y = Math.floor(cell / l.w);
  check(lock.kind === "cell" && locked(l, x, y), "its door is locked");
  const m = l.monsters.find((o) => o.marks.get("merc_jailed") === cell);
  check(!!m, "somebody is locked in it");
  const gold = g.player.gold;
  g.player.addItem(newItem("key", "KEY_IRON"));
  unlockDoor(g, x, y);
  check(!locked(l, x, y), "a key opens it");
  check(!!m && m.marks.get("hired") === 1 && m.team === "player", "they come along");
  check(g.player.gold === gold, "for nothing");
}

// Pick Lock: opens a locked door or grand chest within two paces, with no key, quietly.
{
  const sp = DATA.spells.SPELL_PICK_LOCK;
  check(!!sp && sp.level === 5 && sp.maxRange === 2 && sp.noise === 1 && sp.schools.join() === "forgecraft,translocation", "Pick Lock is a level 5 Forgecraft/Translocation spell, range 2, noise 1");
  check(["BOOK_METALWORKING", "BOOK_BURGLARY"].every((b) => DATA.items.books[b].spells.includes("SPELL_PICK_LOCK")), "it is in the books of Metalworking and Burglary");
  const g = game();
  let ok = false;
  for (let d = 3; d <= 10 && !ok; d++) { g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" }); g.level.locks?.clear(); ok = treasureRoom(g); }
  const l = g.level, p = g.player, [cell] = [...l.locks!][0], x = cell % l.w, y = Math.floor(cell / l.w);
  const [dx, dy] = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).find(([a, b]) => l.get(x + a, y + b) === F.FLOOR)!;
  const cast = () => castSpellEffect({ g, caster: p, spell: sp, power: 50, dirX: -dx, dirY: -dy });
  for (let i = 1; i <= 4; i++) l.set(x + dx * i, y + dy * i, F.FLOOR);
  for (const m of [...l.monsters]) l.removeMonster(m);
  for (const c of l.chests ?? []) c.open = true;
  p.addItem(newItem("key", "KEY_GOLD"));
  p.px = x + 0.5 + dx * 3.2; p.py = y + 0.5 + dy * 3.2;
  check(!cast() && locked(l, x, y), "a lock three paces off is out of reach");
  p.px = x + 0.5 + dx * 2; p.py = y + 0.5 + dy * 2;
  const loud: number[] = [], noise = g.noise.bind(g);
  g.noise = (nx: number, ny: number, r: number, ...rest: unknown[]) => { loud.push(r); return (noise as (...a: unknown[]) => void)(nx, ny, r, ...rest); };
  check(cast() && !locked(l, x, y), "two paces off, it opens");
  check(keys(g) === 1, "and no key is used");
  check(Math.max(...loud) <= 1, `quietly (noise ${loud.join(", ")})`);
  const c = addChest(l, tileX(p) + dy, tileY(p) + dx, [dx, dy], false, 8, true);
  check(cast() && c.open && keys(g) === 1, "a grand chest beside you opens too, keeping your key");
  check(!cast(), "with nothing left locked, the spell fails");
}

console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
