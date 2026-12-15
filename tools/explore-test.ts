import { readFileSync } from "node:fs";
import { loadData, DATA } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { Game } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { AutoExplore } from "../src/game/explore";
const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
for (let run = 0; run < 4; run++) {
  resetIdentification();
  const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
  const l = g.level;
  for (const m of [...l.monsters]) l.removeMonster(m);
  const ex = new AutoExplore(g);
  let t = 0, starts = 0, stops: string[] = [];
  const msgs = () => g.messages.slice(-1)[0]?.text ?? "";
  ex.onStop = () => stops.push(msgs());
  while (t < 900) {
    if (!ex.active) {
      if (stops.at(-1) === "Done exploring." || stops.at(-1) === "Your way is blocked.") break;
      ex.start(); starts++;
    }
    for (const m of [...l.monsters]) l.removeMonster(m);
    const dt = 1 / 30;
    ex.update(dt); g.update(dt); t += dt;
  }
  // how much of the reachable map was seen
  const s = l.stairs[0];
  const reach = l.distanceMap(s.x, s.y, (f) => !(f <= 9 || f === 21 || f === 22 || f === 23 || f === 24 || f === 25 || f === 29), 999);
  let reachable = 0, seen = 0;
  for (let i = 0; i < reach.length; i++) if (reach[i] >= 0) { reachable++; if (l.explored[i]) seen++; }
  // '>' travel: walk to the nearest known down staircase
  let travel = "";
  for (const goal of ["down", "up"] as const) {
    ex.start(goal);
    let tt = 0;
    while (ex.active && tt < 300) { ex.update(1 / 30); g.update(1 / 30); tt += 1 / 30; }
    const st = l.stairs.find((s2) => s2.x === Math.floor(g.player.px) && s2.y === Math.floor(g.player.py));
    travel += ` ${goal}:${st ? st.feat : "none"}(${tt.toFixed(0)}s, "${msgs()}")`;
  }
  console.log(`run ${run}: travel${travel}`);
  console.log(`run ${run}: ${t.toFixed(0)}s game time, ${starts} starts, stops=[${[...new Set(stops)].slice(0, 6).join(" | ")}] last="${stops.at(-1)}", explored ${(100 * seen / reachable).toFixed(1)}% of reachable, items left autopickable: ${l.items.filter(fi => g.wouldAutoPickup(fi.item)).length}, gold=${g.player.gold}`);
}

// An enemy in view doesn't end it; one that notices you does.
{
  let fails = 0;
  const check = (ok: boolean, what: string) => { if (!ok) fails++; console.log(ok ? "ok  " : "FAIL", what); };
  const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), l = g.level, p = g.player;
  for (const m of [...l.monsters]) l.removeMonster(m);
  l.items.length = 0;
  for (let y = 5; y < 35; y++) for (let x = 5; x < 45; x++) l.set(x, y, F.FLOOR);
  p.px = 10.5; p.py = 20.5;
  const m = spawnMonster(l, DATA.monsterByName.get("orc")!, 15, 20, 1)!, ex = new AutoExplore(g);
  m.state = "wander";
  g.updateVisibility();
  check(g.visibleHostiles().length === 1 && g.noticedBy().length === 0, "an orc is in view, and unaware");
  ex.start();
  check(ex.active, "exploring starts all the same");
  const at = [p.px, p.py];
  for (let i = 0; i < 20; i++) { m.state = "wander"; ex.update(1 / 30); }
  check(ex.active && Math.hypot(p.px - at[0], p.py - at[1]) > 0.5, "and goes on");
  let why: string | undefined;
  ex.onStop = (r) => { why = r; };
  m.state = "hunt";
  g.updateVisibility();
  ex.update(1 / 30);
  check(!ex.active && why === "monster", "it stops once the orc has noticed you");
  ex.start();
  check(!ex.active, "and doesn't start again while it is after you");

  // Asleep in the only way on: it ends there and says so. With a way round, it goes round.
  const start = () => { ex.stop(); why = undefined; p.px = 10.5; p.py = 20.5; m.state = "asleep"; g.updateVisibility(); ex.start(); };
  const run = (secs: number) => { for (let i = 0; i < secs * 30 && ex.active; i++) { m.state = "asleep"; g.updateVisibility(); ex.update(1 / 30); } };
  for (let y = 4; y <= 35; y++) for (let x = 4; x <= 46; x++) l.set(x, y, y === 20 && x > 4 && x < 46 ? F.FLOOR : F.ROCK);
  for (let i = 0; i < l.explored.length; i++) l.explored[i] = 1;
  for (let x = 25; x < 46; x++) for (let y = 19; y <= 21; y++) l.explored[l.idx(x, y)] = 0;
  const last = () => g.messages.slice(-1)[0]?.text ?? "";
  start(); run(10);
  check(!ex.active && /blocked by .*orc/.test(last()) && p.px < 14.5, `an orc asleep in the only way on ends it ("${last()}", at ${p.px.toFixed(1)})`);
  for (let y = 18; y <= 22; y++) for (let x = 12; x <= 18; x++) l.set(x, y, F.FLOOR);
  for (let x = 25; x < 46; x++) for (let y = 19; y <= 21; y++) l.explored[l.idx(x, y)] = 0;
  start(); run(10);
  check(p.px > 16 && !/blocked/.test(last()), `with a way round it goes round (at ${p.px.toFixed(1)})`);
  process.exit(fails ? 1 : 0);
}
