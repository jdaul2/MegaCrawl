// The end: out of the dungeon with the Orb, onto the top of a tower, where the moon deals with your allies and then you.
// Usage: npx tsx tools/finale-test.ts
import { runStats } from "../src/game/tally";
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { ROOF, onRoof } from "../src/dungeon/roof";
import { tileX, tileY } from "../src/game/actor";
import { MOON_AT } from "../src/game/finale";
import { Game, type SfxEvent } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

const g = new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player, l = g.level;
const events: SfxEvent[] = [];
g.hooks.sfx = (e) => events.push(e);
for (const m of [...l.monsters]) l.removeMonster(m);
const x = tileX(p), y = tileY(p);
check(l.get(x, y) === F.EXIT_DUNGEON, "you start on the way out");
// Two allies: one beside you, one across the floor.
const near = g.freeSpotNear(x, y, 2, true)!, a1 = spawnMonster(l, DATA.monsters.MONS_ORC, near[0], near[1], 1)!;
const far = l.randomFloor((fx, fy) => Math.hypot(fx - x, fy - y) > 12)!, a2 = spawnMonster(l, DATA.monsters.MONS_GNOLL, far[0], far[1], 1)!;
a1.team = a2.team = "player";
const orb = newItem("orb", "orb");
l.dropItem(orb, x, y);
g.pickUpFloorItem(l.items.find((f) => f.item === orb)!);
g.useStairs();
check(g.level.branch === ROOF && !g.over, "leaving with the Orb takes you to the top of a tower, not to the end");
check(onRoof(tileX(p), tileY(p)), "you stand on the roof");
const allies = g.level.monsters.filter((m) => m.team === "player");
check(allies.length === 2 && allies.every((m) => onRoof(m.tx, m.ty)), `both allies come too, even the one far off (${allies.length})`);
check(!g.canAct(), "nothing to be done up here but walk and look");
const steps = (secs: number) => { for (let t = 0; t < secs / 0.05; t++) g.update(0.05); };
const got = () => events.splice(0).filter((e) => e.k === "finale") as Extract<SfxEvent, { k: "finale" }>[];
got();
steps(8);
check(!got().some((e) => e.s === "sting"), "the moon waits until you look at it");
// Turn round to it.
const [az, el] = MOON_AT.map((d) => (d * Math.PI) / 180), d = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
p.yaw = Math.atan2(-d[0], -d[2]);
p.pitch = Math.asin(d[1]);
steps(1);
let seen = got();
check(seen.some((e) => e.s === "sting") && seen.some((e) => e.s === "near"), "looking at it, the sting, and it comes nearer");
steps(6);
seen = got();
const beams = seen.filter((e) => e.s === "beam");
check(beams.length >= 1, `then its eyes strike your allies, one a second (${beams.length} so far)`);
steps(4);
seen.push(...got());
check(g.level.monsters.filter((m) => m.team === "player").length === 0, "none of them is left");
let said: number[] = seen.filter((e) => e.s === "say").map((e) => e.n!), others = false, end = false;
for (let t = 0; t < 60 && !g.over; t += 0.5) {
  steps(0.5);
  for (const e of got()) { if (e.s === "say") said.push(e.n!); if (e.s === "others") others = true; if (e.s === "end") end = true; }
}
check(said.join() === "0,1,2,3,4", `it speaks its five lines in turn (${said.join()})`);
check(others && end, "the other moons, and then the beam for you");
check(g.over === "won", `and then you have won (${g.over})`);
const st = runStats(g, "Single Player Casual");
check(st.deepest !== "" && !/Tower/.test(st.deepest) && st.lost === 2 && st.secs > 0, `the card: deepest ${st.deepest}, ${st.lost} allies lost, ${Math.round(st.secs)}s`);
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
