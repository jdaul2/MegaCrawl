import { readFileSync } from "node:fs";
import { loadData, DATA } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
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
