// Taking the Orb of Zot: a sound of its own, those who see it cry out, and the dungeon shakes now and then after.
// Usage: npx tsx tools/orb-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { planDungeon } from "../src/dungeon/population";
import { tileX, tileY } from "../src/game/actor";
import { Game, type SfxEvent } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

let said = { foe: 0, ally: 0 }, quakes = 0, taken = 0;
for (let run = 0; run < 12; run++) {
  const g = new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player, l = g.level;
  g.cheats = { on: true, god: true };
  const events: SfxEvent[] = [];
  g.hooks.sfx = (e) => events.push(e);
  for (const m of [...l.monsters]) l.removeMonster(m);
  const x = tileX(p), y = tileY(p);
  // An orc who sees it, and an orc on your side.
  const spot = (r: number) => g.freeSpotNear(x, y, r, true)!;
  const [fx, fy] = spot(3), foe = spawnMonster(l, DATA.monsters.MONS_ORC_WARRIOR, fx, fy, 1)!;
  foe.state = "wander";
  const [ax, ay] = spot(3), ally = spawnMonster(l, DATA.monsters.MONS_ORC, ax, ay, 1)!;
  ally.team = "player";
  const orb = newItem("orb", "orb");
  l.dropItem(orb, x, y);
  g.pickUpFloorItem(l.items.find((f) => f.item === orb)!);
  if (run === 0) check(p.hasOrb, "the Orb is taken");
  taken += events.filter((e) => e.k === "orbTaken").length;
  const lines = new Set<string>();
  for (let t = 0; t < 70 / 0.05; t++) {
    g.update(0.05);
    for (const e of events.splice(0)) {
      if (e.k === "talk" && e.m === foe) { lines.add(`foe: ${e.text}`); said.foe++; }
      if (e.k === "talk" && e.m === ally) { lines.add(`ally: ${e.text}`); said.ally++; }
      if (e.k === "quake") quakes++;
    }
  }
  if (run < 3) for (const s of lines) console.log("    ", s);
}
check(taken === 12, `a sound for taking it (${taken} of 12)`);
check(said.foe >= 6, `foes who see it cry out (${said.foe} lines in 12 runs)`);
check(said.ally >= 6, `friends say something (${said.ally} lines in 12 runs)`);
check(quakes >= 12, `the dungeon shakes after it, about every half minute (${quakes} in 12 runs of 70 s)`);
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
