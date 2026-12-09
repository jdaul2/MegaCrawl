// What can be heard from where you stand, the loops it is made of, and which way monsters face.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { type Surroundings, audible, loudness, survey } from "../src/audio/places";
import { type BedKind, type LoopKind, makeLoop } from "../src/audio/synth";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { Level } from "../src/dungeon/level";
import { planDungeon } from "../src/dungeon/population";
import { facing } from "../src/game/ai";
import { Game } from "../src/game/game";
import { Player } from "../src/game/player";
import { MonsterView } from "../src/render/monsters";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };

// ---- the loops
const kinds: (LoopKind | BedKind)[] = ["fire", "candle", "water", "fountain", "lava", "wind", "leaves", "altar", "crystal", "portal", "hall", "narrow", "gale"];
for (const k of kinds) {
  const t0 = performance.now(), d = makeLoop(k, 32000), ms = performance.now() - t0;
  let sum = 0, peak = 0, step = 0, cross = 0;
  for (let i = 0; i < d.length; i++) {
    sum += d[i] ** 2; peak = Math.max(peak, Math.abs(d[i]));
    if (i) { step = Math.max(step, Math.abs(d[i] - d[i - 1])); if (d[i] * d[i - 1] < 0) cross++; }
  }
  const rms = Math.sqrt(sum / d.length), seam = Math.abs(d[0] - d[d.length - 1]);
  check(Number.isFinite(sum) && rms > 0.03 && rms < 0.15 && peak < 0.96 && seam <= step, `${k}: rms ${rms.toFixed(3)}, peak ${peak.toFixed(2)}, seam ${seam.toFixed(3)} of ${step.toFixed(3)}, about ${Math.round((cross * 16000) / d.length)} Hz, ${ms.toFixed(0)} ms`);
}

// ---- places
const l = new Level("BRANCH_DUNGEON", 1);
const dig = (x0: number, y0: number, x1: number, y1: number, f: F) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) l.set(x, y, f); };
for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) l.set(x, y, F.ROCK_WALL);
dig(5, 5, 19, 19, F.FLOOR);
dig(20, 12, 45, 12, F.FLOOR);
dig(46, 10, 50, 14, F.FLOOR);
const inside: Surroundings = { spots: [], roofed: () => true, height: () => 3 };
const hall = survey(l, inside, 12.5, 12.5), lane = survey(l, inside, 32.5, 12.5), room = survey(l, inside, 48.5, 12.5), out = survey(l, { ...inside, roofed: () => false }, 12.5, 12.5);
check(hall.hall > 0.7 && hall.narrow === 0, `a hall sounds like one (${hall.hall.toFixed(2)})`);
check(lane.narrow > 0.7 && lane.hall < 0.2, `a passage closes in (${lane.narrow.toFixed(2)})`);
check(room.narrow < 0.3 && room.hall < 0.3, `a small room is neither (${room.narrow.toFixed(2)}, ${room.hall.toFixed(2)})`);
check(out.outdoors === 1 && out.hall === 0, "under the sky there is no hall");
const none = new Set<string>();
check(audible(l, inside, 12.5, 12.5, none).length === 0, "bare rooms have no sources");
dig(5, 5, 8, 19, F.DEEP_WATER);
dig(16, 5, 19, 19, F.LAVA);
const heard = audible(l, inside, 12.5, 12.5, none), of = (k: string) => heard.filter((s) => s.kind === k);
check(of("water").length >= 2 && of("water").every((s) => s.x < 12) && of("lava").length >= 2 && of("lava").every((s) => s.x > 12), "water is heard from its side and lava from the other");
check(audible(l, inside, 40.5, 12.5, none).length === 0, "neither carries far down the passage");
l.set(12, 10, F.TREE);
const trees = (roof: boolean) => audible(l, { ...inside, roofed: () => roof }, 12.5, 12.5, none).filter((s) => s.kind === "leaves").length;
check(trees(true) === 0 && trees(false) === 1, "trees rustle under the sky and are silent indoors");
l.set(12, 10, F.FLOOR);
const candle = { kind: "candle" as const, x: 12.5, y: 11, h: 0.4, cx: 12, cy: 11, prop: 7 };
check(audible(l, { ...inside, spots: [candle] }, 12.5, 12.5, none).includes(candle), "a candle is heard close by");
l.broken = new Set([7]);
check(!audible(l, { ...inside, spots: [candle] }, 12.5, 12.5, none).includes(candle), "until it is broken");
check([0, 1, 2, 4, 6].every((d, i, a) => !i || loudness("fire", d) < loudness("fire", a[i - 1])) && loudness("fire", 7) === 0, "sources fade with distance");

// ---- facing
const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
g.level.monsters.length = 0;
const L = g.level, p = g.player;
for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) L.set(x, y, F.FLOOR);
const orc = DATA.monsters.MONS_ORC, a = spawnMonster(L, orc, 20, 20, 1)!, b = spawnMonster(L, orc, 23, 20, 1)!;
p.px = 20.5; p.py = 14.5;
const view = new MonsterView(a), cam = new THREE.Vector3(p.px * 2, 1.6, p.py * 2);
const run = (n: number, dx = 0, dy = 0) => { for (let i = 0; i < n; i++) { a.px += dx; a.py += dy; view.update(1 / 60, i / 60, cam, true, facing(g, a)); } };
/** How well it faces a direction: 1 is straight at it. */
const faces = (dx: number, dy: number) => { const r = view.parts.root.rotation.y, n = Math.hypot(dx, dy); return (-Math.sin(r) * dx - Math.cos(r) * dy) / n; };
a.state = "hunt"; a.foeUid = p.uid;
run(90); check(faces(0, -1) > 0.99, "one that hunts you and stands still looks at you");
run(40, 0.03, 0); check(faces(1, 0) > 0.99, "walking past, it looks where it goes");
a.px = 20.5; run(1);
b.team = "player"; a.foeUid = b.uid;
run(90); check(faces(1, 0) > 0.99, "fighting your ally, it looks at the ally and not at you");
a.attackAnim = 0.4; run(40, -0.02, 0); check(faces(1, 0) > 0.99, "it keeps its eyes on whom it strikes while stepping back");
a.attackAnim = 0; a.state = "wander"; a.foeUid = undefined;
run(40, 0, 0.03); run(60); check(faces(0, 1) > 0.99, "a wanderer that hasn't noticed you keeps its heading");
a.state = "hunt"; a.goalX = 15; a.goalY = Math.floor(a.py); run(90); check(faces(-1, 0) > 0.95, "having lost you, it looks to where it last saw you");
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
