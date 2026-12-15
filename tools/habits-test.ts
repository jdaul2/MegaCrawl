// What floors have been, what lives there, and what it does: laid out on many floors, never in anybody's way.
// Usage: npx tsx tools/habits-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F, isSolid } from "../src/dungeon/feature";
import { spawnMonster } from "../src/dungeon/builder";
import { planDungeon } from "../src/dungeon/population";
import { facing } from "../src/game/ai";
import { placeCamp } from "../src/game/expedition";
import { LANDMARKS, landmarkFor } from "../src/game/folk";
import { Game } from "../src/game/game";
import { busyWith, disturb, findsSomething, wrecked } from "../src/game/habits";
import { lineFor } from "../src/game/talk";
import { addRemains } from "../src/game/marks";
import { Player } from "../src/game/player";
import { decodeGraph, encodeGraph } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };
const fresh = (): Game => new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());

/** Whether every staircase can be walked to from the player. */
function joined(g: Game): boolean {
  const l = g.level, d = l.distanceMap(Math.floor(g.player.px), Math.floor(g.player.py), (f) => !isSolid(f) || f === F.DOOR || f === F.DEEP_WATER || f === F.RUNED_DOOR || f === F.SEALED_DOOR, 9999);
  return l.stairs.filter((s) => s.feat === F.STAIRS_DOWN || s.feat === F.STAIRS_UP).every((s) => d[s.y * l.w + s.x] >= 0 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => d[(s.y + b) * l.w + s.x + a] >= 0));
}

const folk = new Map<string, number>(), habits = new Map<string, number>(), seen = new Map<string, number>();
let camps = 0, cut = 0, floors = 0, near = 0, inWall = 0, big = 0;
for (let n = 0; n < 8; n++) {
  const g = fresh();
  let had = 0;
  for (const [b, from, to] of [["BRANCH_DUNGEON", 1, 15], ["BRANCH_LAIR", 1, 4], ["BRANCH_ORC", 1, 2], ["BRANCH_SPIDER", 1, 2]] as const) for (let d = from; d <= to; d++) {
    if (!g.plan.has(b)) continue;
    g.enterLevel(b, d, { kind: "start" });
    const l = g.level;
    floors++;
    if (!joined(g)) cut++;
    if (l.folk) folk.set(l.folk, (folk.get(l.folk) ?? 0) + 1);
    if (l.scenes?.includes("expedition")) { camps++; had++; }
    if (l.pieces?.some((p) => p.kind === "landmark")) big++;
    for (const m of l.monsters) {
      const w = busyWith(m);
      if (!w) continue;
      habits.set(w.what, (habits.get(w.what) ?? 0) + 1);
      if (Math.max(Math.abs(w.x - m.tx), Math.abs(w.y - m.ty)) !== 1) near++;
      if (isSolid(l.get(m.tx, m.ty)) || l.monsterAt(m.tx, m.ty) !== m) inWall++;
    }
    for (const p of l.pieces ?? []) seen.set(p.kind, (seen.get(p.kind) ?? 0) + 1);
  }
  if (had < 3) console.log("     (a game with only", had, "camps)");
}
console.log("     floors", floors, "folk", [...folk], "habits", [...habits], "landmarks", big, "camps", camps);
check(cut === 0, `every staircase can be reached (${cut} of ${floors} can't)`);
check(folk.size === 5, "all five kinds of floor turn up");
check(habits.size === 6, "every habit turns up");
check(near === 0 && inWall === 0, "whoever is busy stands beside what it is busy with, on open floor");
check(camps >= 8 * 3, "the company's camps are found");

// ---- each landmark and camp by itself
for (const k of Object.keys(LANDMARKS)) { let ok = false; for (let i = 0; i < 12 && !ok; i++) { const g = fresh(); g.enterLevel("BRANCH_DUNGEON", 5, { kind: "start" }); ok = landmarkFor(g, k) && joined(g); } check(ok, `landmark ${k}`); }
for (let n = 0; n < 5; n++) { let ok = false; for (let i = 0; i < 12 && !ok; i++) { const g = fresh(); g.enterLevel("BRANCH_DUNGEON", 7, { kind: "start" }); ok = placeCamp(g, n); } check(ok, `camp ${n + 1}`); }

// ---- it stays at it, until something comes up
{
  const g = fresh();
  let m = undefined;
  for (let d = 1; d <= 15 && !m; d++) { g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" }); m = g.level.monsters.find((o) => busyWith(o) && Math.hypot(o.px - g.player.px, o.py - g.player.py) > 16); }
  if (m) {
    const at = [m.tx, m.ty], b = busyWith(m)!;
    g.player.hp = g.player.maxHp = 9999;
    for (let i = 0; i < 200; i++) g.update(0.05);
    if (m.state === "wander") check(m.tx === at[0] && m.ty === at[1], "it stays where it is busy");
    const f = m.state === "wander" ? facing(g, m) : { x: b.x + 0.5, y: b.y + 0.5 };
    check(!!f && Math.floor(f.x) === b.x && Math.floor(f.y) === b.y, "and looks at what it does");
    const back = decodeGraph(encodeGraph(g.level)) as typeof g.level;
    check(back.monsters.some((o) => busyWith(o)?.what === b.what), "saved with the floor");
    disturb(g, m);
    check(!busyWith(m) && !g.level.pieces?.some((p) => p.kind === "grindstone" && p.x === b.x && p.y === b.y && p.s.on), "disturbed, it stops");
  } else check(false, "somebody is busy somewhere");
}

// ---- they come upon the dead, and have something to say
{
  const g = fresh();
  g.enterLevel("BRANCH_DUNGEON", 3, { kind: "start" });
  const l = g.level, def = DATA.monsterByName.get("orc")!;
  const spot = l.randomFloor((x, y) => Math.hypot(x - g.player.px, y - g.player.py) > 10 && [[1, 0], [2, 0], [3, 0]].every(([a]) => l.get(x + a, y) === F.FLOOR))!;
  const m = spawnMonster(l, def, spot[0], spot[1], 3)!;
  m.state = "wander";
  addRemains(l, { def: def.id, x: spot[0] + 3.5, y: spot[1] + 0.5, a: 0, size: 1, t: g.time });
  for (let i = 0; i < 60 && m.marks.get("look_at") === undefined; i++) findsSomething(g, m);
  check(m.marks.get("look_at") === l.idx(spot[0] + 3, spot[1]), "an orc sees the body of another");
  m.tx = spot[0] + 2;
  findsSomething(g, m);
  check(m.marks.get("look_at") === undefined && (m.marks.get("chat_until") ?? 0) > g.time, "goes there and stands over it");
  for (const on of ["body", "wreck"] as const) for (const who of ["orc", "goblin", "ogre", "deep elf knight", "human"]) { const d = DATA.monsterByName.get(who); if (!d) continue; const o = spawnMonster(l, d, ...(l.randomFloor(() => true)!), 3); if (o) check(!!lineFor(g, o, on), `${who} has words for a ${on}`); }
  for (let i = 0; i < 9; i++) wrecked(g, i, i);
  check(l.wrecks?.length === 6, "only the last few broken things are remembered");
}
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
