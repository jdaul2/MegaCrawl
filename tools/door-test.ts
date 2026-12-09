// Doorways: which way they stand, and gates that open and close as a whole.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { doorwayAt, isDoor } from "../src/dungeon/doors";
import { F, isSolid } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";

await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`../public/data/${n}.json`, import.meta.url), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());

let single = 0, gates = 0, askew = 0, torn = 0, widest = 0;
for (const [b, plan] of g.plan) for (let d = 1; d <= plan.levels; d += 2) {
  g.enterLevel(b, d, { kind: "shaft" });
  const l = g.level, block = (x: number, y: number) => isDoor(l.get(x, y)) || isSolid(l.get(x, y));
  for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
    if (!isDoor(l.get(x, y))) continue;
    const w = doorwayAt(l, x, y), ax = block(x - 1, y) && block(x + 1, y), ay = block(x, y - 1) && block(x, y + 1);
    if (ax !== ay && w.alongX !== ax) askew++;
    // Every tile of it agrees on what belongs to it.
    if (w.cells.some(([a, c]) => JSON.stringify(doorwayAt(l, a, c)) !== JSON.stringify(w))) torn++;
    if (w.cells[0][0] === x && w.cells[0][1] === y) { if (w.cells.length > 1) gates++; else single++; widest = Math.max(widest, w.cells.length); }
  }
}
check(!askew && !torn && single > 0 && gates > 0, `${single} doors and ${gates} gates (up to ${widest} wide) stand in line with their walls (askew ${askew}, torn ${torn})`);

g.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" });
const l = g.level, p = g.player;
for (const m of [...l.monsters]) l.removeMonster(m);
l.items = [];
for (let y = 8; y < 14; y++) for (let x = 8; x < 16; x++) l.set(x, y, y === 11 ? F.ROCK : F.FLOOR);
for (const x of [10, 11, 12]) l.set(x, 11, F.DOOR);
p.px = 11.5; p.py = 12.5; g.aimX = 0; g.aimY = -1;
const all = (f: F) => [10, 11, 12].every((x) => l.get(x, 11) === f);
g.openDoor(12, 11);
check(all(F.OPEN_DOOR), "a gate opens as a whole");
l.dropItem(newItem("weapon", "WPN_CLUB"), 10, 11);
g.closeDoorNear();
check(all(F.OPEN_DOOR), "and doesn't close on anything lying in it");
l.items = [];
p.px = 10.5; p.py = 11.5;
g.closeDoorNear();
check(all(F.OPEN_DOOR), "nor on you");
p.px = 11.5; p.py = 12.5;
g.closeDoorNear();
check(all(F.DOOR), "but otherwise closes as a whole too");
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
