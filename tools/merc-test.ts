// Mercenaries in every mode: met on new floors, and hired outside Private Co-op they follow you as a companion of yours.
// Usage: npx tsx tools/merc-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { friendly, hostileTo, isMerc, mine } from "../src/game/actor";
import { Game } from "../src/game/game";
import { MAX_HIRED, hireOf, makeMerc, offerMerc, placeMercs } from "../src/game/mercs";
import { Player } from "../src/game/player";
import { RULES, World } from "../src/game/world";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

/** A spot on the level, with room around it. */
function spot(g: Game): [number, number] { const s = g.level.randomFloor((x, y) => !g.level.monsterAt(x, y))!; return [s[0], s[1]]; }
const hire = (g: Game) => {
  const [x, y] = spot(g), m = g.world.run(g, () => makeMerc(g, x, y, []))!;
  g.world.run(g, () => { g.moveActorTo(g.player, x + 1, y); g.updateVisibility(); if (g.player.gold < 1000) g.player.gold = 5000; offerMerc(g, m); offerMerc(g, m); });
  return m;
};

for (const mode of ["single", "pve", "pvp"] as const) {
  const p = new Player("Hirer", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER);
  const g = mode === "single" ? new Game(p, planDungeon()) : new Game(p, new World(planDungeon(), RULES[mode]));
  if (mode === "single") g.enterLevel("BRANCH_DUNGEON", 2, { kind: "start" }); else g.world.run(g, () => g.enterLevel("BRANCH_DUNGEON", 2, { kind: "start" }));
  let made = 0;
  for (let i = 0; i < 40; i++) { const n = g.level.monsters.length; g.world.run(g, () => placeMercs(g)); made += g.level.monsters.length - n; }
  check(made > 4, `${mode}: they turn up now and then (${made} on 40 floors)`);
  for (const m of g.level.monsters.filter(isMerc)) g.level.removeMonster(m);
  const m = hire(g), price = 5000 - g.player.gold;
  check(price > 0 && !isMerc(m) && mine(g.player, m) && friendly(g.player, m) && !hostileTo(g.player, m), `${mode}: hired for ${price} gold, they are yours`);
  check(m.customName === hireOf(m)?.name || !m.customName?.includes("mercenary"), `${mode}: called by their name (${m.customName})`);
  check(g.level.monsters.includes(m), `${mode}: and they stay with you`);
  // Down the stairs with you.
  g.world.run(g, () => { g.moveActorTo(m, Math.floor(g.player.px) - 1, Math.floor(g.player.py)); g.enterLevel("BRANCH_DUNGEON", 3, { kind: "down" }); });
  check(g.level.monsters.includes(m), `${mode}: they come down the stairs with you`);
  for (let i = 1; i < MAX_HIRED; i++) hire(g);
  const before = g.player.gold, extra = hire(g);
  check(isMerc(extra) && g.player.gold === before && !!g.messages.at(-1)?.text.includes("more than"), `${mode}: no more than ${MAX_HIRED} at once`);
}
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
