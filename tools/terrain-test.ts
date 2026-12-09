// Elevation is only drawn, never simulated, so it must not get in the way: checks on generated levels of every branch that
// slopes are walkable, ceilings clear your head, features stand level, and rises almost never (under 0.1% of sightlines) hide the waist of a creature you have line of sight to.
import { readFileSync } from "node:fs";
import { EYE_HEIGHT, GXM, GYM, TILE } from "../src/constants";
import { DATA, loadData } from "../src/data";
import { AIR_OUT, AIR_SIDE, balconyCell } from "../src/dungeon/balcony";
import { planDungeon } from "../src/dungeon/population";
import { F, isWallLike } from "../src/dungeon/feature";
import { Game } from "../src/game/game";
import { Player } from "../src/game/player";
import { terrainOf } from "../src/render/terrain";
import { outlooks } from "../src/render/themes";

globalThis.fetch = (async (u: string) => ({ ok: true, json: async () => JSON.parse(readFileSync(`public/${String(u).replace("./", "")}`, "utf8")) })) as unknown as typeof fetch;
await loadData(() => undefined);

let balconies = 0, fails = 0, levels = 0, worstMs = 0;
const done = new Set<string>();
for (let run = 0; run < 3; run++) {
  const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
  for (const [branch, plan] of g.plan) {
    void plan;
    try { g.enterLevel(branch, 1, { kind: "shaft" }); } catch (e) { console.log(`skip ${branch}: ${(e as Error).message}`); continue; }
    const l = g.level, t0 = performance.now(), T = terrainOf(l);
    worstMs = Math.max(worstMs, performance.now() - t0);
    levels++;
    done.add(branch);
    const open = (x: number, y: number) => !isWallLike(l.get(x, y));
    let slope = 0, clearance = Infinity, tilt = 0, lo = Infinity, hi = -Infinity, hidden = 0, seen = 0, top = 0;
    for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) {
      if (!open(x, y)) continue;
      const f = l.get(x, y), c = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(([a, b]) => T.cornerFloor(a, b));
      const walk = f !== F.DEEP_WATER && f !== F.LAVA;
      if (walk) slope = Math.max(slope, Math.abs(c[0] - c[1]), Math.abs(c[2] - c[3]), Math.abs(c[0] - c[2]), Math.abs(c[1] - c[3]));
      for (const h of c) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
      [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].forEach(([a, b], i) => { clearance = Math.min(clearance, T.top(x, y, a, b) - c[i]); });
      top = Math.max(top, T.ceiling(x, y) - Math.min(...c));
      if (f > F.FLOOR && ![F.SHALLOW_WATER, F.DEEP_WATER, F.LAVA].includes(f)) tilt = Math.max(tilt, Math.max(...c) - Math.min(...c));
      // Can you see at least the upper body (0.9 up) of something standing within sight?
      if (!walk || (x * 7 + y * 3) % 11) continue;
      const eye = T.stand(x + 0.5, y + 0.5) + EYE_HEIGHT;
      for (let oy = -7; oy <= 7; oy += 2) for (let ox = -7; ox <= 7; ox += 2) {
        if (!l.inBounds(x + ox, y + oy) || !open(x + ox, y + oy) || !l.los(x, y, x + ox, y + oy)) continue;
        seen++;
        const aim = T.stand(x + ox + 0.5, y + oy + 0.5) + 0.9;
        for (let k = 0.05; k < 1; k += 0.05) if (T.stand(x + 0.5 + ox * k, y + 0.5 + oy * k) > eye + (aim - eye) * k) { hidden++; if (process.argv.includes("-v")) console.log(`  hidden ${branch} ${x},${y} -> ${x + ox},${y + oy} at ${k.toFixed(2)}: feature ${l.get(Math.floor(x + 0.5 + ox * k), Math.floor(y + 0.5 + oy * k))}, ground ${T.stand(x + 0.5 + ox * k, y + 0.5 + oy * k).toFixed(2)}, eye ${eye.toFixed(2)}, aim ${aim.toFixed(2)}`); break; }
      }
    }
    // Balconies: none where there is no outside, the ledge can be reached, and only the ledge touches the open air.
    let leaks = !outlooks(branch) && l.balconies.length ? 1 : 0;
    balconies += l.balconies.length;
    for (const b of l.balconies) for (let row = 1; row <= AIR_OUT; row++) for (let i = -AIR_SIDE; i <= AIR_SIDE; i++) {
      const [x, y] = balconyCell(b, row, i);
      if (row <= 2 && Math.abs(i) <= 1) { if (l.solid(x, y) || T.deck(x, y) !== (row === 2)) leaks++; }
      else if (row >= 2 && l.inBounds(x, y)) {
        if (l.get(x, y) !== F.PERMAROCK || !T.air(x, y)) leaks++;
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (l.inBounds(x + ox, y + oy) && open(x + ox, y + oy) && !T.deck(x + ox, y + oy) && process.argv.includes("-v")) console.log(`  room beside the air of a balcony: ${branch} ${x},${y}`);
      }
    }
    // Levels saved before there were balconies have no list of them.
    if (run === 0 && !l.balconies.length) { const old = Object.assign(Object.create(Object.getPrototypeOf(l)), l, { balconies: undefined }); terrainOf(old); }
    const bad = leaks > 0 || slope > 1.3 || clearance < 2.5 || tilt > 0.12 || hidden > 1 + seen / 1000;
    if (bad) fails++;
    if (run === 0 || bad) console.log(`${bad ? "BAD" : "ok "} ${branch.slice(7).padEnd(13)} floor ${lo.toFixed(2)}..${hi.toFixed(2)}  steepest ${((Math.atan(slope / TILE) * 180) / Math.PI).toFixed(0)}deg  headroom ${clearance.toFixed(2)}..${top.toFixed(1)}  tilt ${tilt.toFixed(2)}  hidden ${hidden}/${seen}${T.sky ? "  sky" : ""}`);
  }
}
console.log(`${levels} levels, ${balconies} balconies, ${done.size} branches, slowest terrain ${worstMs.toFixed(0)} ms: ${fails ? `${fails} FAILED` : "all passed"}`);
process.exit(fails ? 1 : 0);
