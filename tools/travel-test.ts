// '>' and '<' lead along the current branch, not into side branches.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { tileX, tileY } from "../src/game/actor";
import { AutoExplore } from "../src/game/explore";
import { Game } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player, ex = new AutoExplore(g);

/** Where '>' takes you from right beside the first entrance to a side branch, or anywhere. */
function travel(branch: string, depth: number): { from?: string; to?: string; said: string } {
  g.enterLevel(branch, depth, { kind: "shaft" });
  const l = g.level;
  for (const m of [...l.monsters]) l.removeMonster(m);
  l.traps.clear();
  l.explored.fill(1);
  const side = l.stairs.find((s) => s.feat === F.BRANCH_DOWN && !["BRANCH_DEPTHS", "BRANCH_ZOT"].includes(s.destBranch!));
  const near = side && g.freeSpotNear(side.x, side.y, 2, true);
  if (near) g.moveActorTo(p, near[0], near[1]);
  g.updateVisibility();
  ex.start("down");
  for (let i = 0; i < 6000 && ex.active; i++) { for (const m of [...l.monsters]) l.removeMonster(m); g.update(0.05); ex.update(0.05); }
  const at = l.stairs.find((s) => s.x === tileX(p) && s.y === tileY(p));
  return { from: side?.destBranch ?? undefined, to: at && `${at.destBranch}:${at.destDepth}`, said: g.messages.at(-1)?.text ?? "" };
}
let sides = 0;
const wrong: string[] = [];
for (const plan of g.plan.values()) {
  if (plan.parent !== "BRANCH_DUNGEON" || plan.portal || plan.id === "BRANCH_DEPTHS" || plan.entryDepth >= g.plan.get("BRANCH_DUNGEON")!.levels) continue;
  const r = travel("BRANCH_DUNGEON", plan.entryDepth);
  if (r.from) sides++;
  if (r.to !== `BRANCH_DUNGEON:${plan.entryDepth + 1}`) wrong.push(`D:${plan.entryDepth} -> ${r.to} (${r.said})`);
}
check(sides > 0 && !wrong.length, `from beside ${sides} side branches, '>' goes to the next floor of the Dungeon ${wrong}`);
const d = travel("BRANCH_DUNGEON", g.plan.get("BRANCH_DUNGEON")!.levels), z = travel("BRANCH_DEPTHS", g.plan.get("BRANCH_DEPTHS")!.levels);
check(d.to === "BRANCH_DEPTHS:1" && z.to === "BRANCH_ZOT:1", `at the bottom it goes on to the Depths and Zot (${d.to} ${d.said}, ${z.to} ${z.said})`);
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
