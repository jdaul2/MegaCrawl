// Several players in one World: floors run side by side, and nobody stops or speeds up time for the others.
// Usage: npx tsx tools/world-test.ts [save.json from an older version]
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { deserializeGame } from "../src/game/save";
import { RULES, World } from "../src/game/world";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

resetIdentification();
const w = new World(planDungeon(), RULES.coop);
const join = (name: string) => new Game(new Player(name, DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), w);
const a = join("A"), b = join("B"), c = join("C");
check(new Set([a, b, c].map((g) => g.player.uid)).size === 3, "every player has their own id");
check(a.level === b.level && a.floor === b.floor && w.floors.size === 1, "they start on the same floor");

const t0 = w.time;
a.paused = true; a.timeScale = 10;
w.update(0.05);
check(near(w.time - t0, 0.05), "pausing and fast-forwarding do nothing in a shared world");
a.paused = false; a.timeScale = 1;

b.enterLevel("BRANCH_DUNGEON", 2, { kind: "down", idx: 0 });
check(w.floors.size === 2 && a.level !== b.level && a.floor.games.length === 2, "floors split when somebody takes the stairs");
a.effectBurst(a.player.px, a.player.py, 0xffffff, 1);
check(a.effects.length === 1 && c.effects.length === 1 && b.effects.length === 0, "effects are seen on their own floor only");

// Each floor runs exactly once a step, however many players are on it.
const cell = a.level.idx(1, 1), cloud = { type: "fog" as const, t: 5, owner: a.player, power: 1 };
a.level.clouds.set(cell, cloud);
b.level.clouds.set(cell, { ...cloud });
w.update(0.05);
check(near(a.level.clouds.get(cell)!.t, 4.95) && near(b.level.clouds.get(cell)!.t, 4.95), "every floor runs once a step");

a.msg("only for A");
check(!b.messages.some((m) => m.text === "only for A"), "messages are private");
b.over = "dead";
const t1 = w.time;
w.update(0.05);
check(near(w.time - t1, 0.05), "one player's death doesn't stop the others");
b.over = null;
for (let i = 0; i < 1200; i++) { for (const g of w.games) g.player.hp = g.player.maxHp; w.update(0.05); }
w.leave(c); w.leave(b);
check(w.floors.size === 1 && w.games.length === 1 && w.floors.has(a.level), "floors are let go when empty");

if (process.argv[2]) {
  const g = deserializeGame(JSON.parse(readFileSync(process.argv[2], "utf8")));
  const n = g.level.monsters.length, t = g.time;
  for (let i = 0; i < 400; i++) { g.player.hp = g.player.maxHp; g.update(0.05); }
  check(g.levels.size > 1 && t > 0 && g.time > t && g.world.games[0] === g, "older save loads and runs");
  console.log(`older save: ${g.placeName()}, ${g.levels.size} levels, ${n} monsters here`);
}
console.log(fails ? `${fails} failures` : "all passed");
process.exit(fails ? 1 : 0);
