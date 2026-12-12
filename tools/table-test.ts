// The table in the Temple: the Orb set in its bowl with ten runes, charged, taken back; and the end that comes of it, where
// nothing the moon does can touch you. Usage: npx tsx tools/table-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { buildLevel, spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { isRoof } from "../src/dungeon/roof";
import { tileX, tileY } from "../src/game/actor";
import { command } from "../src/game/cheats";
import { MOON_AT, beginFinale } from "../src/game/finale";
import { Game, type SfxEvent } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { TABLE_SECS, piecePrompt, placeRuneTable, usePiece } from "../src/game/setpieces";
import { runStats } from "../src/game/tally";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: unknown, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

// Wherever a Temple is built, there is room for the table.
let placed = 0;
const TRIES = 120;
for (let i = 0; i < TRIES; i++) {
  const t = new Game(new Player("Builder", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
  const l = buildLevel(t.ctx, "BRANCH_TEMPLE", 1);
  placeRuneTable(l);
  const pc = l.pieces?.find((p) => p.kind === "runetable");
  if (pc && l.get(pc.x, pc.y) === F.STATUE) placed++;
}
check(placed === TRIES, `every Temple has the table (${placed} of ${TRIES})`);

const g = new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player;
const said = () => g.messages[g.messages.length - 1]?.text ?? "";
g.cheats = { on: true, used: true };
g.world.run(g, () => g.enterLevel("BRANCH_TEMPLE", 1, { kind: "branchDown" }));
const table = g.level.pieces?.find((pc) => pc.kind === "runetable")!;
check(table, "the Temple has a table in it");
usePiece(g, table);
check(/ten small hollows/.test(said()) && !Number(table.s.orb), "looked at with nothing: what it is, and nothing more");
command(g, "/orb");
p.runes.push("serpentine", "barnacled", "gossamer", "silver");
check(/Set the Orb/.test(piecePrompt(g, table)), "with the Orb and a few runes, it offers to take it");
usePiece(g, table);
check(!p.hasOrb && Number(table.s.orb) === 1 && Number(table.s.n) === 4 && /four points of light/.test(said()), `set in the bowl with four runes (${said()})`);
const early: SfxEvent[] = [];
g.hooks.sfx = (e) => early.push(e);
for (let t = 0; t < (TABLE_SECS + 1) / 0.05; t++) g.update(0.05);
check(Number(table.s.ready) === 1 && early.some((e) => e.k === "piece" && e.what === "orbfizzle") && !early.some((e) => e.k === "piece" && e.what === "orbready"), "after a while it is done, and comes to nothing");
check(g.messages.some((m) => /Only four of the ten hollows were lit/.test(m.text)), "and says so");
check(/Take the Orb/.test(piecePrompt(g, table)), "it can be taken back");
usePiece(g, table);
check(p.hasOrb && !p.marks.get("orb_power") && !Number(table.s.orb) && /just as it was/.test(said()), "taken back as it was, unawakened");
check(/Set the Orb/.test(piecePrompt(g, table)), "and it can be set there again");
command(g, "/temple");
check(p.runes.length >= 10 && p.hasOrb && Math.hypot(tileX(p) - table.x, tileY(p) - table.y) < 1.5, `/temple: every rune (${p.runes.length}), the Orb, beside the table`);
check(/Set the Orb/.test(piecePrompt(g, table)), "and it offers to take the Orb");
usePiece(g, table);
check(!p.hasOrb && Number(table.s.orb) === 1, "the Orb is set in the bowl");
usePiece(g, table);
check(!p.hasOrb && /not done/.test(said()), "and can't be taken back before it is done");
const events: SfxEvent[] = [];
g.hooks.sfx = (e) => events.push(e);
const steps = (secs: number) => { for (let t = 0; t < secs / 0.05; t++) g.update(0.05); };
steps(TABLE_SECS + 1);
check(Number(table.s.ready) === 1 && events.some((e) => e.k === "piece" && e.what === "orbready"), "after a while it is done");
check(/Take the Orb/.test(piecePrompt(g, table)), "and offers it back");
usePiece(g, table);
check(p.hasOrb && p.marks.get("orb_power") === 1 && !Number(table.s.orb), "taken up again, charged");
check(p.runes.length >= 10, "the runes are still yours");
usePiece(g, table);
check(p.hasOrb && /nothing more/.test(said()), "and it does nothing more with a charged Orb");

// The other end: an ally beside you, struck down all the same; only you, with the Orb charged, are spared.
const near = g.freeSpotNear(tileX(p), tileY(p), 2, true)!, ally = spawnMonster(g.level, DATA.monsters.MONS_ORC, near[0], near[1], 1)!;
ally.team = "player";
events.length = 0;
beginFinale(g);
check(isRoof(g.level) && g.level.finale?.good, "out with it: the roof, and the other end");
const [az, el] = MOON_AT.map((d) => (d * Math.PI) / 180), d = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
p.yaw = Math.atan2(-d[0], -d[2]);
p.pitch = Math.asin(d[1]);
const lines: number[] = [], kinds = new Set<string>(), cries: string[] = [];
let wardedBeams = 0, plainBeams = 0;
for (let t = 0; t < 120 && !g.over; t += 0.5) {
  steps(0.5);
  for (const e of events.splice(0)) {
    if (e.k === "talk" && e.m?.uid === ally.uid) cries.push(`${kinds.has("fury") ? "fury" : "near"}: ${e.text}`);
    if (e.k !== "finale") continue;
    kinds.add(e.s);
    if (e.s === "say") lines.push(e.n!);
    if (e.s === "beam") { if (e.ward) wardedBeams++; else plainBeams++; }
  }
}
check(plainBeams === 1 && wardedBeams === 0, `its beam at your ally is not turned aside (${plainBeams} struck, ${wardedBeams} turned)`);
check(!g.level.monsters.some((m) => m.uid === ally.uid && m.alive()), "your ally is gone");
for (const c of cries) console.log("    ", c);
check(cries.some((c) => c.startsWith("near")), "your ally cries out as it comes");
check(lines.join() === "0,1,2,3,5,6", `it speaks, and then other words (${lines.join()})`);
check(kinds.has("others") && kinds.has("end") && kinds.has("fury") && kinds.has("leave"), `the others, its beam at you, its fury, and it goes (${[...kinds].join()})`);
check(g.over === "won" && p.hp > 0 && p.deathCause === "", `you have won, and live (${g.over})`);
const st = runStats(g, "Single Player Casual");
check(st.good && st.lost === 1, `the card knows it, and that your ally was lost (${st.lost})`);

// The cheat goes straight there.
const h = new Game(new Player("Quick", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
h.cheats = { on: true, used: true };
command(h, "/end 2");
check(isRoof(h.level) && h.level.finale?.good, "/end 2 goes straight to the other end");
const k = new Game(new Player("Quick", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
k.cheats = { on: true, used: true };
command(k, "/end");
check(isRoof(k.level) && !k.level.finale?.good, "and /end to the usual one");
const c = new Game(new Player("Quick", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
c.cheats = { on: true, used: true };
c.player.hasOrb = true; c.player.marks.set("orb_power", 1);
command(c, "/end");
check(isRoof(c.level) && !!c.level.finale?.good, "/end with the Orb already charged keeps it so");
const u = new Game(new Player("Quick", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
u.cheats = { on: true, used: true };
u.player.hasOrb = true; u.player.marks.set("orb_power", 1);
command(u, "/end 1");
check(isRoof(u.level) && !u.level.finale?.good, "and /end 1 is the usual end, whatever you have");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
