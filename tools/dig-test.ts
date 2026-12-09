// The wand of digging, zapped in every direction on real levels: rock must give way, leave a tunnel you can actually walk
// down just by holding forwards, and never open the edge of the map or a vault's stone.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F, isSolid, isWallLike } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { zapWand } from "../src/game/itemuse";
import { type Item, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
const l0 = [["BRANCH_DUNGEON", 1], ["BRANCH_DUNGEON", 3], ["BRANCH_DUNGEON", 6], ["BRANCH_LAIR", 2], ["BRANCH_ORC", 1], ["BRANCH_VAULTS", 2], ["BRANCH_SLIME", 1]] as const;
let fails = 0;
for (const [b, d] of l0) {
  if (!g.plan.has(b)) continue;
  g.enterLevel(b, d, { kind: "shaft" });
  const l = g.level, p = g.player;
  for (const m of [...l.monsters]) l.removeMonster(m);
  l.traps.clear();
  let rebuilds = 0, zaps = 0, rock = 0, dug = 0, walked = 0, hard = 0, bad = 0;
  g.hooks.featChanged = () => { rebuilds++; };
  const before = l.feat.slice();
  for (let i = 0; i < 400; i++) {
    const s = l.randomFloor();
    if (!s) break;
    const a = Math.random() * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    p.px = s[0] + 0.5; p.py = s[1] + 0.5; p.attackCooldown = 0;
    let k = 0;
    while (k < 6 && !isSolid(l.get(Math.floor(p.px + dx * k), Math.floor(p.py + dy * k)))) k += 0.02;
    const x = Math.floor(p.px + dx * k), y = Math.floor(p.py + dy * k), f = l.get(x, y);
    if (!isWallLike(f)) continue;
    const edge = x <= 0 || y <= 0 || x >= l.w - 1 || y >= l.h - 1;
    zaps++; rebuilds = 0;
    g.aimX = dx; g.aimY = dy; g.aimTarget = null;
    const wand: Item = { uid: 1, cls: "wand", sub: "WAND_DIGGING", quantity: 1, plus: 0, charges: 5 };
    zapWand(g, wand);
    for (let t = 0; t < 100 && g.projectiles.length; t++) g.updateProjectiles(0.016);
    const cells: number[] = [];
    for (let j = 0; j < before.length; j++) if (l.feat[j] !== before[j]) cells.push(j);
    if (g.projectiles.length || rebuilds > 1 || wand.charges !== 4) bad++;
    for (const j of cells) {
      const cx = j % l.w, cy = Math.floor(j / l.w);
      if (cx <= 0 || cy <= 0 || cx >= l.w - 1 || cy >= l.h - 1 || (before[j] === F.STONE && l.vault[j])) bad++;
    }
    if (f === F.ROCK && !edge) {
      rock++;
      if (cells.length) dug++; else if (process.argv.includes("-v")) console.log("no dig", s, a, x, y);
      // Hold forwards for the length of the beam.
      const ox = p.px, oy = p.py, far = Math.max(0, ...cells.map((j) => Math.hypot((j % l.w) + 0.5 - ox, Math.floor(j / l.w) + 0.5 - oy)));
      for (let t = 0; t < 600; t++) g.movePlayer(dx, dy, 0.016);
      if (Math.hypot(p.px - ox, p.py - oy) > far - 1.2) walked++; else if (process.argv.includes("-v")) console.log("stuck", s, a.toFixed(2), Math.hypot(p.px - ox, p.py - oy).toFixed(1), "of", far.toFixed(1));
    } else if (!cells.length) hard++;
    for (let j = 0; j < before.length; j++) l.feat[j] = before[j];
    l.dirtyCells.clear();
  }
  const ok = !bad && dug >= rock * 0.98 && walked >= rock * 0.9;
  if (!ok) fails++;
  console.log(`${ok ? "ok " : "BAD"} ${b}:${d} ${zaps} zaps; at rock ${rock}, dug ${dug}, walked through ${walked}; refused elsewhere ${hard}; errors ${bad}`);
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
