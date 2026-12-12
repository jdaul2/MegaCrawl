// Hidden rooms: a lever near a stretch of wall; pull it and the wall is gone, with something put away behind it.
// Usage: npx tsx tools/secret-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { Player } from "../src/game/player";
import { leverInReach, placeSecretRoom, pulled } from "../src/game/secrets";
import { decodeGraph, encodeGraph } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

// How often they turn up by themselves.
{
  let floors = 0, rooms = 0;
  // A new game each time round: going back to a floor doesn't make it anew.
  for (let run = 0; run < 3; run++) for (let d = 1, g = new Game(new Player("Counter", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()); d <= 12; d++) {
    g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
    floors++;
    rooms += g.level.levers?.size ?? 0;
  }
  console.log(`     ${rooms} hidden rooms on ${floors} floors`);
  check(rooms > 0 && rooms < floors * 0.6, "hidden rooms are uncommon, but there");
}

const g = new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
let placed = false;
for (let d = 1; d <= 8 && !placed; d++) {
  g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
  g.level.levers?.clear();
  placed = placeSecretRoom(g, true);
}
check(placed, "a hidden room can be placed");
const l = g.level;
const [cell, v] = [...l.levers!][0];
const lx = cell % l.w, ly = Math.floor(cell / l.w), doorX = v.door % l.w, doorY = Math.floor(v.door / l.w);
check(l.feat[cell] !== F.FLOOR && l.feat[v.door] !== F.FLOOR, "lever and door are both in walls");
check(l.get(lx + v.dx, ly + v.dy) === F.FLOOR, "there is floor in front of the lever");
check(!pulled(l, v), "the lever starts up");

// The room behind is shut off: nothing walks there before the lever is pulled.
const reach = (sx: number, sy: number) => {
  const seen = new Set([l.idx(sx, sy)]), q = [[sx, sy]];
  for (let i = 0; i < q.length; i++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = q[i][0] + dx, y = q[i][1] + dy, c = l.idx(x, y);
    if (!l.inBounds(x, y) || seen.has(c) || !(l.get(x, y) === F.FLOOR || l.get(x, y) === F.OPEN_DOOR || l.get(x, y) === F.CLOSED_DOOR)) continue;
    seen.add(c); q.push([x, y]);
  }
  return seen;
};
const before = reach(lx + v.dx, ly + v.dy);
let behind = -1;
for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const c = l.idx(doorX + dx, doorY + dy);
  if (l.feat[c] === F.FLOOR && !before.has(c)) behind = c;
}
check(behind >= 0, "the room behind the wall can't be walked to");

// Survives a save.
const back = decodeGraph(encodeGraph(l)) as typeof l;
check(back.levers?.get(cell)?.door === v.door, "the lever is kept in a save");

// Stand in front of it and pull.
const p = g.player;
p.px = lx + v.dx + 0.5; p.py = ly + v.dy + 0.5;
g.aimX = -v.dx; g.aimY = -v.dy;
let heard = false;
g.hooks.sfx = (e) => { if (e.k === "lever") heard = true; };
check(leverInReach(g)?.[0] === cell, "the lever is in reach");
g.interact();
check(pulled(l, v) && l.feat[v.door] === F.FLOOR, "pulling it opens the wall");
check(heard, "and is heard");
check(reach(lx + v.dx, ly + v.dy).has(behind), "the room can now be walked into");
const items = [...reach(lx + v.dx, ly + v.dy)].filter((c) => !before.has(c)).flatMap((c) => l.itemsAt(c % l.w, Math.floor(c / l.w)));
check(items.length >= 2 && items.some((it) => it.item.cls === "gold"), `something was hidden in there (${items.length} things)`);
const was = l.feat[v.door];
g.interact();
check(l.feat[v.door] === was, "pulling again changes nothing");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
