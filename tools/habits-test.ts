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
import { busyWith, disturb, findsSomething, occupy, wrecked } from "../src/game/habits";
import { lineFor } from "../src/game/talk";
import { addRemains } from "../src/game/marks";
import { muster, onPatrol, patrolsOn } from "../src/game/patrols";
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
let rounds = 0, alone = 0, camps = 0, cut = 0, floors = 0, near = 0, inWall = 0, big = 0;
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
    if (patrolsOn(l)) rounds++;
    for (const m of l.monsters) if (m.marks.get("patrol") === m.uid && !l.monsters.some((o) => o !== m && o.marks.get("patrol") === m.uid)) alone++;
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
console.log("     patrols on", rounds, "floors,", alone, "alone");
check(rounds > floors * 0.15 && rounds < floors * 0.7 && alone > 2, "some floors have a patrol, now and then of one");
check(camps >= 8 * 3, "the company's camps are found");

// ---- each landmark and camp by itself
for (const k of Object.keys(LANDMARKS)) { let ok = false; for (let i = 0; i < 12 && !ok; i++) { const g = fresh(); g.enterLevel("BRANCH_DUNGEON", 5, { kind: "start" }); ok = landmarkFor(g, k) && joined(g); } check(ok, `landmark ${k}`); }
for (let n = 0; n < 5; n++) { let ok = false; for (let i = 0; i < 12 && !ok; i++) { const g = fresh(); g.enterLevel("BRANCH_DUNGEON", 7, { kind: "start" }); ok = placeCamp(g, n); } check(ok, `camp ${n + 1}`); }

// ---- it stays at it, until something comes up
{
  const g = fresh();
  let m = undefined;
  for (let d = 1; d <= 15 && !m; d++) { g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" }); m = g.level.monsters.find((o) => busyWith(o) && busyWith(o)!.what !== "fire" && Math.hypot(o.px - g.player.px, o.py - g.player.py) > 16); }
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
// ---- patrols: they walk, slowly and together, rest at a fire and set off again
{
  let walked = 0, strayed = 0, rested = 0, again = 0, rose = 0, bands = 0, moved = 0, apartMost = 0;
  for (let n = 0; n < 6; n++) {
    const g = fresh();
    g.enterLevel("BRANCH_DUNGEON", 4 + n, { kind: "start" });
    const l = g.level, p = g.player;
    for (const m of [...l.monsters]) l.removeMonster(m);
    for (const s of l.pieces ?? []) if (s.kind === "campfire" || s.kind === "pot") s.kind = "rubble";
    const at = l.randomFloor((x, y) => Math.hypot(x - p.px, y - p.py) > 12 && [[1, 0], [0, 1], [2, 0], [2, 1], [1, 1]].every(([a, b]) => l.get(x + a, y + b) === F.FLOOR));
    if (!at) continue;
    (l.pieces ??= []).push({ kind: "campfire", x: at[0] + 1, y: at[1] + 1, dx: 0, dy: 0, s: { on: 1 } } as never);
    const orc = DATA.monsterByName.get("orc")!, band = [[0, 0], [1, 0], [2, 0]].map(([a, b]) => spawnMonster(l, orc, at[0] + a, at[1] + b, 3)!);
    muster(g, band);
    bands++;
    const start = [band[0].px, band[0].py];
    let far = 0, sat = false, up = false, gap = 0, ticks = 0;
    for (const m of band) m.marks.set("pat_rest", g.time + 40);
    // The player isn't there to be seen.
    p.status.set("invisible", 9999);
    for (let i = 0; i < 20 * 170; i++) {
      p.hp = p.maxHp = 99999;
      g.update(0.05);
      if (band.some((m) => m.state !== "wander" || !m.alive())) break;
      far = Math.max(far, Math.hypot(band[0].px - start[0], band[0].py - start[1]));
      ticks++;
      gap += Math.max(...band.map((m) => Math.hypot(m.px - band[0].px, m.py - band[0].py)));
      if (band.filter((m) => busyWith(m)?.what === "fire").length >= 2) sat = true;
      if (sat && band.every((m) => !busyWith(m))) up = true;
    }
    if (far > 6) walked++;
    if (gap / ticks > 5) strayed++;
    apartMost = Math.max(apartMost, gap / ticks);
    if (sat) rested++;
    if (up) again++;
    moved += far;
    if (n === 0) check((decodeGraph(encodeGraph(l)) as typeof l).monsters.some((m) => m.marks.has("pat_rest")), "a patrol is saved with the floor");
  }
  console.log("     of", bands, "walked", walked, "rested", rested, "got up again", again, "strayed", strayed, "furthest mean", (moved / bands).toFixed(1), "gap", apartMost.toFixed(1));
  check(walked >= bands - 1 && strayed <= 1, "a patrol walks, and keeps together");
  check(rested >= bands / 2 && again > 0, "it rests at a fire, and goes on");
  for (let n = 0; n < 8 && !rose; n++) {
    const g = fresh();
    g.enterLevel("BRANCH_DUNGEON", 5 + n, { kind: "start" });
    g.player.status.set("invisible", 9999);
    const sit = g.level.monsters.filter((m) => busyWith(m)?.what === "fire");
    if (!sit.length) continue;
    for (const m of g.level.monsters) if (onPatrol(m)) m.marks.delete("patrol");
    for (let i = 0; i < 20 * 400 && !rose; i++) { g.player.hp = g.player.maxHp = 99999; g.update(0.05); if (sit.some((m) => onPatrol(m) && m.state === "wander")) rose = 1; }
  }
  check(!!rose, "those by a fire get up and walk their rounds");
}

// Whoever rests at a campfire gets better; whoever sleeps elsewhere doesn't, and it ends when they are up.
{
  const g = fresh(), l = g.level;
  for (const m of [...l.monsters]) l.removeMonster(m);
  g.player.status.set("invisible", 9999);
  const spot = l.randomFloor((x, y) => Math.hypot(x - g.player.px, y - g.player.py) > 12)!, away = l.randomFloor((x, y) => Math.hypot(x - spot[0], y - spot[1]) > 12)!;
  const a = spawnMonster(l, DATA.monsterByName.get("orc")!, spot[0], spot[1], 1)!, b = spawnMonster(l, DATA.monsterByName.get("orc")!, away[0], away[1], 1)!;
  a.maxHp = b.maxHp = 30; a.hp = b.hp = 3;
  occupy(a, "fire", spot[0] + 1, spot[1]); b.state = "asleep";
  // Now and then they get up by themselves.
  for (let i = 0; i < 20 * 10; i++) { if (!busyWith(a)) occupy(a, "fire", spot[0] + 1, spot[1]); g.update(0.05); }
  check(a.hp > 8 && a.hp < 20 && b.hp === 3, `at a campfire they get better, elsewhere not (${a.hp} and ${b.hp} of 30 after 10 s)`);
  disturb(g, a);
  const was = a.hp;
  for (let i = 0; i < 20 * 5; i++) g.update(0.05);
  check(a.hp === was, "and not once they have got up");
}
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
