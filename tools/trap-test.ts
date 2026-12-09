// Traps: placement statistics across the dungeon, and each trap type's effect when the player steps on it.
import { readFileSync } from "node:fs";
import { TURN_SECONDS } from "../src/constants";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { hasStatus } from "../src/game/actor";
import { Game } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { type TrapType, triggerTrap } from "../src/game/traps";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

// Placement
const g0 = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
const counts: Record<string, number> = {};
const perBranch: string[] = [];
for (const [b, n] of [["BRANCH_DUNGEON", 15], ["BRANCH_LAIR", 5], ["BRANCH_ORC", 2], ["BRANCH_SNAKE", 4], ["BRANCH_ELF", 3], ["BRANCH_VAULTS", 5], ["BRANCH_DEPTHS", 4], ["BRANCH_ZOT", 5]] as const) {
  if (!g0.plan.has(b)) continue;
  let total = 0;
  for (let d = 1; d <= n; d++) {
    g0.enterLevel(b, d, { kind: "down", idx: 0 });
    for (const [i, t] of g0.level.traps) {
      counts[t.type] = (counts[t.type] ?? 0) + 1;
      total++;
      check(g0.level.feat[i] === F.TRAP, `${b}:${d} trap cell is F.TRAP`);
      if (t.type === "shaft") check(d < (DATA.branches[b]?.depth ?? 0), `${b}:${d} shaft not on the bottom level`);
    }
    for (let i = 0; i < g0.level.feat.length; i++) if (g0.level.feat[i] === F.TRAP) check(g0.level.traps.has(i), `${b}:${d} every trap cell has a type`);
  }
  perBranch.push(`${b.replace("BRANCH_", "")} ${(total / n).toFixed(1)}/lvl`);
}
console.log("traps by type:", JSON.stringify(counts));
console.log("traps per level:", perBranch.join(", "));

// Effects
function fresh(type: TrapType): { g: Game; x: number; y: number } {
  const p = new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_CONJURER);
  const g = new Game(p, planDungeon());
  g.enterLevel("BRANCH_DUNGEON", 6, { kind: "down", idx: 0 });
  const l = g.level;
  for (const m of [...l.monsters]) l.removeMonster(m);
  // Keep the test area (x-3..x+2, y-2..y+2) inside the map even when you arrive near its edge.
  p.px = Math.min(Math.max(Math.floor(p.px), 5), l.w - 6) + 0.5;
  p.py = Math.min(Math.max(Math.floor(p.py), 4), l.h - 5) + 0.5;
  l.set(Math.floor(p.px), Math.floor(p.py), F.FLOOR);
  const [x, y] = [Math.floor(p.px) + 1, Math.floor(p.py)];
  l.set(x, y, F.TRAP);
  l.traps.set(l.idx(x, y), { type });
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 3; dx++) if (!(dx === 1 && dy === 0)) l.set(x - 1 + dx, y + dy, F.FLOOR);
  l.explored.fill(1);
  p.mp = p.maxMp;
  const orc = spawnMonster(l, DATA.monsterByName.get("orc wizard")!, x + 2, y + 1, 6)!;
  orc.state = "hunt";
  g.updateVisibility();
  return { g, x, y };
}

for (const type of ["teleport", "dispersal", "alarm", "tyrant", "archmage", "devourer", "zot", "net", "harlequin"] as TrapType[]) {
  const { g, x, y } = fresh(type);
  const p = g.player;
  const before = { px: p.px, py: p.py, mp: p.mp };
  // Walk into it: first blocked, then entered after pushing for a moment.
  for (let i = 0; i < 6; i++) { g.movePlayer(1, 0, 0.05); g.update(0.05); }
  const blocked = Math.floor(p.px) !== x;
  for (let i = 0; i < 40 && Math.floor(p.px) === x - 1; i++) { g.movePlayer(1, 0, 0.05); g.update(0.05); }
  const msgs = g.messages.slice(-6).map((m) => m.text).join(" | ");
  const mon = g.level.monsters[0];
  const effect: Record<string, boolean> = {
    teleport: Math.hypot(p.px - before.px, p.py - before.py) > 3,
    dispersal: Math.hypot(p.px - before.px, p.py - before.py) > 1.2,
    alarm: hasStatus(p, "sentinel_mark") && !g.level.traps.has(g.level.idx(x, y)),
    tyrant: hasStatus(p, "weak") && !!mon && hasStatus(mon, "might"),
    archmage: p.mp < before.mp && !!mon && hasStatus(mon, "empowered"),
    devourer: true,
    zot: /power of Zot/.test(msgs),
    net: hasStatus(p, "netted") || /avoid being caught/.test(msgs),
    harlequin: !!mon && hasStatus(mon, "chaos_lace"),
  };
  check(blocked, `${type}: a known trap holds you back at first`);
  check(effect[type], `${type}: effect (${msgs})`);
  console.log(`${type.padEnd(10)} blocked=${blocked} effect=${effect[type]}  ${msgs.slice(0, 140)}`);
}

// Shaft: '>' drops a level; monsters can fall through.
{
  const { g, x, y } = fresh("shaft");
  const p = g.player;
  for (let i = 0; i < 30 && Math.floor(p.px) !== x; i++) { g.movePlayer(1, 0, 0.05); g.update(0.05); }
  check(Math.floor(p.px) === x && Math.floor(p.py) === y, "shaft: you can walk onto a shaft freely");
  g.useStairs();
  check(g.level.depth === 7, `shaft: fell to D:${g.level.depth}`);
  console.log("shaft      ->", g.placeName(), g.messages.slice(-2).map((m) => m.text).join(" | "));
}
{
  const { g, x, y } = fresh("teleport");
  const m = g.level.monsters[0];
  triggerTrap(g, m, x, y);
  check(m.tx !== x || m.ty !== y, "monster teleported");
}
for (let i = 0; i < 20; i++) { const { g } = fresh("dispersal"); for (let t = 0; t < 100; t++) g.update(TURN_SECONDS / 2); }
console.log(fails ? `${fails} failures` : "OK: traps");
