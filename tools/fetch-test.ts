// E on a thing on the floor whose name shows: walk over and pick up that one, and leave what lies with it.
// Usage: npx tsx tools/fetch-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { tileX, tileY } from "../src/game/actor";
import { AutoExplore } from "../src/game/explore";
import { Game } from "../src/game/game";
import { makeItem } from "../src/game/items";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

const p = new Player("Fetcher", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER);
const g = new Game(p, planDungeon());
g.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" });
g.level.monsters = g.level.monsters.filter((m) => m.team === "player");
const l = g.level;
// A floor cell with open floor two cells east of it.
const at = l.randomFloor((x, y) => !l.monsterAt(x, y) && [1, 2].every((d) => !g.playerBlockedBy(l.get(x + d, y))))!;
g.moveActorTo(p, at[0], at[1]);
g.updateVisibility();
for (let i = 0; i < l.explored.length; i++) l.explored[i] = 1;
l.items = [];
const a = l.dropItem(makeItem(1, "armour"), at[0] + 2, at[1]), b = l.dropItem(makeItem(1, "weapon"), at[0] + 2, at[1]);
const before = p.inventory.length;
const e = new AutoExplore(g);
check(e.fetch(a.item.uid) && e.active, "it sets off");
for (let i = 0; i < 400 && e.active; i++) { e.update(1 / 60); g.update(1 / 60); }
check(!e.active, "and gets there");
check(tileX(p) === a.x && tileY(p) === a.y, "standing on it");
check(p.inventory.includes(a.item) && p.inventory.length === before + 1, "picked up that one");
check(l.items.includes(b), "and left the other");
check(!e.fetch(a.item.uid), "nothing to fetch once it's gone");
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
