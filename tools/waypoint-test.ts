// Waypoints: on D:1 (near the way in), D:4, D:7...; E wakes one and opens the list; travel takes 3 s, stops when hurt or with
// enemies in sight, and the Orb of Zot can't go.
// Usage: npx tsx tools/waypoint-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F, isWalkable } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { tileX, tileY } from "../src/game/actor";
import { runCommand } from "../src/game/commands";
import { Game } from "../src/game/game";
import { Monster } from "../src/game/monster";
import { Player } from "../src/game/player";
import { WAYPOINT_SECS, hasWaypoint, startWaypoint, touchWaypoint, waypointMark, waypointOf, wokenWaypoints } from "../src/game/waypoints";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

check([1, 4, 7, 10, 13].every((d) => hasWaypoint("BRANCH_DUNGEON", d)) && ![2, 3, 5, 6, 15].some((d) => hasWaypoint("BRANCH_DUNGEON", d)), "on D:1 and every third floor after");

// It can be heard when it wakes, once, and when it begins to carry you.
{
  const g = new Game(new Player("Listener", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
  g.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" });
  for (const m of [...g.level.monsters]) g.level.removeMonster(m);
  const [x, y] = waypointOf(g.level)!, heard: string[] = [];
  g.hooks.sfx = (e) => { if (e.k === "waypoint") heard.push(e.wakes ? "wakes" : "carries"); };
  g.player.px = x + 0.5; g.player.py = y + 0.5;
  touchWaypoint(g, x, y); touchWaypoint(g, x, y);
  g.player.marks.set(waypointMark("BRANCH_DUNGEON:4"), 1);
  startWaypoint(g, "BRANCH_DUNGEON:4");
  check(heard.join() === "wakes,carries", `a waypoint is heard as it wakes and as it carries you (${heard.join()})`);
}

// Where they turn up.
{
  let near = 0, runs = 0, missing = 0, extra = 0;
  for (let run = 0; run < 6; run++) {
    const g = new Game(new Player("Counter", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
    for (let d = 1; d <= 8; d++) {
      g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
      const n = g.level.feat.filter((f) => f === F.WAYPOINT).length;
      if (hasWaypoint("BRANCH_DUNGEON", d) ? n !== 1 : n !== 0) { if (n) extra++; else missing++; }
      if (d === 1) {
        runs++;
        const w = waypointOf(g.level), e = g.level.stairs.find((s) => s.feat === F.EXIT_DUNGEON)!;
        const steps = w ? g.level.distanceMap(e.x, e.y, (f) => isWalkable(f), 400)[g.level.idx(w[0], w[1])] : -1;
        if (steps >= 1 && steps <= 9) near++;
        else console.log("     far:", w, e.x, e.y, steps);
      }
    }
  }
  check(!missing && !extra, `exactly one on each waypoint floor, none elsewhere (missing ${missing}, extra ${extra})`);
  check(near === runs, `D:1's is within a few steps of the entrance (${near}/${runs})`);
}

const p = new Player("Walker", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER);
const g = new Game(p, planDungeon());
let opened = 0;
g.hooks.openWaypoints = () => { opened++; };
const clear = () => { g.level.monsters = g.level.monsters.filter((m) => m.team === "player"); g.updateVisibility(); };
const goTo = (depth: number) => {
  g.enterLevel("BRANCH_DUNGEON", depth, { kind: "start" });
  clear();
  const w = waypointOf(g.level)!;
  g.moveActorTo(p, w[0], w[1]);
  return w;
};
const run = (secs: number) => { for (let t = 0; t < secs; t += 0.1) g.tickAfter(0.1); };

goTo(4);
g.interact();
check(p.marks.has(waypointMark("BRANCH_DUNGEON:4")) && opened === 1, "E on a waypoint wakes it and opens the list");
goTo(1);
g.interact();
check(wokenWaypoints(p).map((w) => w.name).join(",") === "D:1,D:4", "the list has both, shallowest first");

runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:7" });
check(!g.waypointCast, "can't go to one you haven't found");
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:4" });
check(!!g.waypointCast, "Go Here starts the cast");
run(WAYPOINT_SECS - 0.5);
check(g.level.depth === 1, "nothing happens before 3 s");
run(1);
check(g.level.depth === 4 && g.level.get(tileX(p), tileY(p)) !== F.ROCK, "after 3 s you are on D:4");
const w4 = waypointOf(g.level)!;
check(Math.hypot(w4[0] - tileX(p), w4[1] - tileY(p)) <= 3, "at its waypoint");

// Hurt: stops.
clear();
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:1" });
run(1);
g.damagePlayer(1, "test");
run(0.2);
check(!g.waypointCast && g.level.depth === 4, "being hurt stops it");

// Moving: stops.
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:1" });
p.px += 0.5;
run(0.2);
check(!g.waypointCast, "moving stops it");
g.moveActorTo(p, w4[0], w4[1]);

// Enemies in sight: can't start, and stops it.
const foe = () => {
  const at = g.freeSpotNear(tileX(p), tileY(p), 3, true)!;
  const m = new Monster(DATA.monsterByName.get("kobold")!, at[0], at[1]);
  g.level.placeMonster(m, at[0], at[1]);
  m.state = "hunt";
  g.updateVisibility();
  return m;
};
const m = foe();
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:1" });
check(!g.waypointCast, "can't start with an enemy in sight");
g.level.removeMonster(m);
g.updateVisibility();
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:1" });
run(0.5);
foe();
run(0.2);
check(!g.waypointCast && g.level.depth === 4, "an enemy coming into sight stops it");
clear();

// The Orb.
p.hasOrb = true;
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:1" });
check(!g.waypointCast, "the Orb of Zot can't be carried by waypoint");
p.hasOrb = false;

// Away from a waypoint: no.
const away = g.level.randomFloor((x, y) => Math.hypot(x - w4[0], y - w4[1]) > 5)!;
g.moveActorTo(p, away[0], away[1]);
runCommand(g, { k: "waypoint", place: "BRANCH_DUNGEON:1" });
check(!g.waypointCast, "only from a waypoint");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
