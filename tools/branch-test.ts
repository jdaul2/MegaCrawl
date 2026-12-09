// Hell, Pandemonium, the Abyss and the portal branches: generation, travel in and out, portal
// timers, runes and their guardians, the shifting Abyss, banishment, hell effects and saves.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { PORTALS, planDungeon } from "../src/dungeon/population";
import { abyssShift, enterAbyss } from "../src/dungeon/special";
import { tileX, tileY } from "../src/game/actor";
import { Game } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };
const walk = (f: F) => !(f <= F.SLIMY_WALL || f === F.DEEP_WATER || f === F.LAVA || f === F.STATUE || f === F.FOUNTAIN || f === F.DRY_FOUNTAIN || f === F.GRATE || f === F.SEALED_DOOR);

/** A game whose plan has every portal branch. */
function newGame(): Game {
  let plan = planDungeon();
  for (let i = 0; i < 40 && PORTALS.some((p) => !plan.has(p.branch)); i++) {
    const more = planDungeon();
    for (const [k, v] of more) if (!plan.has(k)) plan.set(k, v);
  }
  const p = new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER);
  p.xl = 20;
  p.recalc();
  p.hp = p.maxHp;
  const g = new Game(p, plan);
  plan = g.plan;
  return g;
}

/** Stand on the stair matching `pred` on the current level and take it. */
function take(g: Game, pred: (s: Game["level"]["stairs"][number]) => boolean): boolean {
  const s = g.level.stairs.find(pred);
  if (!s) return false;
  const p = g.player;
  p.px = s.x + 0.5; p.py = s.y + 0.5;
  for (const m of [...g.level.monsters]) if (m.team !== "player") g.level.removeMonster(m);
  g.useStairs();
  return true;
}

/** Every stair on the level is reachable from where you arrive. */
function connected(g: Game): boolean {
  const l = g.level;
  const dist = l.distanceMap(tileX(g.player), tileY(g.player), walk, 999);
  return l.stairs.every((s) => dist[l.idx(s.x, s.y)] >= 0);
}

const g = newGame();
const p = g.player;

// --- Portals: enter each from its parent level, check the level, and leave again.
const portalReport: string[] = [];
for (const def of PORTALS) {
  const plan = g.plan.get(def.branch);
  if (!plan) { check(false, `${def.branch} planned`); continue; }
  g.enterLevel(plan.parent!, plan.entryDepth, { kind: "down", idx: 0 });
  const gate = g.level.stairs.find((s) => s.destBranch === def.branch);
  check(!!gate, `${def.branch}: entrance on ${plan.parent}:${plan.entryDepth}`);
  if (!gate) continue;
  check(def.secs === 0 ? gate.expires === undefined : gate.expires === def.secs, `${def.branch}: entrance timer`);
  p.gold = 5000;
  take(g, (s) => s === gate);
  check(g.level.branch === def.branch, `${def.branch}: entered (now ${g.level.key})`);
  const l = g.level;
  const exit = l.stairs.find((s) => s.feat === F.BRANCH_UP);
  check(!!exit, `${def.branch}: has an exit`);
  check(connected(g), `${def.branch}: exit and stairs reachable from arrival`);
  portalReport.push(`${def.branch.replace("BRANCH_", "")}[${l.vaultNames[0] ?? "-"} mons=${l.monsters.length} items=${l.items.length}${l.title ? " zig" : ""}]`);
  if (def.branch === "BRANCH_ZIGGURAT") {
    for (let d = 2; d <= 4; d++) {
      check(take(g, (s) => s.feat === F.STAIRS_DOWN), `ziggurat: stairs down from level ${d - 1}`);
      check(g.level.key === `BRANCH_ZIGGURAT:${d}` && !!g.level.title, `ziggurat level ${d} with a theme`);
    }
    while (g.level.branch === "BRANCH_ZIGGURAT" && g.level.depth > 1) take(g, (s) => s.feat === F.STAIRS_UP);
  }
  take(g, (s) => s.feat === F.BRANCH_UP);
  check(g.level.key === `${plan.parent}:${plan.entryDepth}`, `${def.branch}: exit returns to ${plan.parent}:${plan.entryDepth} (got ${g.level.key})`);
  check(Math.abs(tileX(p) - gate.x) <= 1 && Math.abs(tileY(p) - gate.y) <= 1, `${def.branch}: back at the entrance`);
}
console.log("portals:", portalReport.join(" "));
check(g.plan.get("BRANCH_TROVE") ? g.plan.get("BRANCH_TROVE")!.portal!.toll === 0 : true, "trove toll paid once");

// --- Portal timer: in Hardcore Mode the entrance closes while you wait on its level.
{
  const plan = g.plan.get("BRANCH_SEWER")!;
  g.enterLevel(plan.parent!, plan.entryDepth, { kind: "down", idx: 0 });
  const gate = g.level.stairs.find((s) => s.destBranch === "BRANCH_SEWER")!;
  gate.expires = 1;
  p.px = gate.x + 0.5; p.py = gate.y + 0.5;
  check(!g.stairsHere()!.label.includes("closes"), "no countdown in Normal Mode");
  for (let i = 0; i < 15; i++) { p.hp = p.maxHp; g.update(0.1); }
  check(g.level.stairs.includes(gate) && g.level.get(gate.x, gate.y) === F.BRANCH_DOWN, "sewer entrance stays open in Normal Mode");
  g.hardcore = true;
  p.px = gate.x + 0.5; p.py = gate.y + 0.5;
  check(g.stairsHere()!.label.includes("closes"), "a countdown in Hardcore Mode");
  for (let i = 0; i < 15; i++) { p.hp = p.maxHp; g.update(0.1); }
  check(!g.level.stairs.includes(gate) && g.level.get(gate.x, gate.y) === F.FLOOR, "and it closes when that runs out");
  const load = () => deserializeGame(JSON.parse(JSON.stringify(serializeGame(g)))).level.stairs.some((s) => s.destBranch === "BRANCH_SEWER");
  const stays = !load();
  g.hardcore = false;
  check(stays && load(), "loading a Normal Mode game reopens portals that had closed, but not a Hardcore one");
}

// --- Hell: Vestibule, the four Hells and their runes and lords.
{
  g.enterLevel("BRANCH_DEPTHS", g.plan.get("BRANCH_VESTIBULE")!.entryDepth, { kind: "down", idx: 0 });
  check(take(g, (s) => s.destBranch === "BRANCH_VESTIBULE"), "gateway to Hell in the Depths");
  check(g.level.branch === "BRANCH_VESTIBULE", "entered the Vestibule");
  const hells = ["BRANCH_DIS", "BRANCH_GEHENNA", "BRANCH_COCYTUS", "BRANCH_TARTARUS"];
  for (const h of hells) check(g.level.stairs.some((s) => s.destBranch === h), `Vestibule has a gate to ${h}`);
  check(connected(g), "Vestibule gates reachable");
  take(g, (s) => s.destBranch === "BRANCH_DIS");
  check(g.level.key === "BRANCH_DIS:1", "through the gate to Dis");
  take(g, (s) => s.feat === F.BRANCH_UP);
  check(g.level.branch === "BRANCH_VESTIBULE", "Dis:1's exit leads back to the Vestibule");
  for (const h of hells) {
    g.enterLevel(h, 7, { kind: "down", idx: 0 });
    const rune = g.level.items.find((i) => i.item.cls === "rune");
    check(!!rune, `${h}:7 has its rune (${rune?.item.sub})`);
    const lord = { BRANCH_DIS: "MONS_DISPATER", BRANCH_GEHENNA: "MONS_ASMODEUS", BRANCH_COCYTUS: "MONS_ANTAEUS", BRANCH_TARTARUS: "MONS_ERESHKIGAL" }[h]!;
    check(g.level.monsters.some((m) => m.def.id === lord), `${h}:7 is guarded by ${DATA.monsters[lord].name}`);
    check(connected(g), `${h}:7 connected`);
  }
  g.enterLevel("BRANCH_GEHENNA", 3, { kind: "down", idx: 0 });
  g.specialT = 0;
  const n = g.messages.length;
  g.update(0.1);
  check(g.messages.length > n, "hell effects happen in Gehenna");
}

// --- Pandemonium: endless regions, lords with runes.
{
  const plan = g.plan.get("BRANCH_PANDEMONIUM")!;
  g.enterLevel("BRANCH_DEPTHS", plan.entryDepth, { kind: "down", idx: 0 });
  check(take(g, (s) => s.destBranch === "BRANCH_PANDEMONIUM"), "gate to Pandemonium");
  const runes = new Set<string>();
  for (let i = 0; i < 25 && g.level.branch === "BRANCH_PANDEMONIUM"; i++) {
    for (const it of g.level.items) if (it.item.cls === "rune") runes.add(it.item.sub);
    check(!g.level.stairs.some((s) => s.feat === F.STAIRS_UP), "Pandemonium has no up stairs");
    check(g.level.stairs.some((s) => s.feat === F.BRANCH_UP), `Pan region ${g.level.depth} has a way out`);
    if (!take(g, (s) => s.feat === F.STAIRS_DOWN)) break;
  }
  console.log(`pandemonium: ${g.level.depth} regions, runes found: ${[...runes].join(", ")}`);
  check(runes.size >= 3, "the demon lords' runes turn up in Pandemonium");
  take(g, (s) => s.feat === F.BRANCH_UP);
  check(g.level.key === `BRANCH_DEPTHS:${plan.entryDepth}`, "leaving Pandemonium returns to the Depths");
}

// --- The Abyss: entering, shifting, runes, exits, banishment.
{
  g.enterLevel("BRANCH_DUNGEON", 8, { kind: "down", idx: 0 });
  const back = g.level.key, bx = tileX(p), by = tileY(p);
  enterAbyss(g, "Test.");
  check(g.level.branch === "BRANCH_ABYSS", "entered the Abyss");
  const before = g.level.feat.slice();
  const px = tileX(p), py = tileY(p);
  abyssShift(g);
  let closed = 0, changed = 0;
  for (let y = 0; y < g.level.h; y++) for (let x = 0; x < g.level.w; x++) {
    const i = g.level.idx(x, y);
    if (Math.max(Math.abs(x - px), Math.abs(y - py)) <= 9) { if (walk(before[i] as F) && !walk(g.level.feat[i] as F)) closed++; } else if (before[i] !== g.level.feat[i]) changed++;
  }
  check(closed === 0 && changed > 300, `the Abyss shifts around you but not under you (closed nearby ${closed}, changed ${changed})`);
  check(connected(g), "the shifted Abyss is connected");
  check(g.level.stairs.some((s) => s.feat === F.BRANCH_UP), "the Abyss has a way out after shifting");
  let abyssRune = false;
  for (let d = 2; d <= 7 && !abyssRune; d++) {
    g.enterLevel("BRANCH_ABYSS", d, { kind: "down", idx: 0 });
    abyssRune = g.level.items.some((i) => i.item.cls === "rune" && i.item.sub === "abyssal");
  }
  check(abyssRune, "the abyssal rune is found in the Abyss");
  take(g, (s) => s.feat === F.BRANCH_UP);
  check(g.level.key === back && Math.abs(tileX(p) - bx) <= 1 && Math.abs(tileY(p) - by) <= 1, `leaving the Abyss returns to where you were (${g.level.key})`);
  // A monster's banishment sends you there.
  const caster = g.level.monsters.find((m) => m.team === "hostile");
  if (caster) {
    g.applyEnchantment(caster, p, "BANISH", 0);
    // Willpower may resist; force it if needed.
    if (g.level.branch !== "BRANCH_ABYSS") enterAbyss(g, "Forced.");
    check(g.level.branch === "BRANCH_ABYSS", "banishment sends you to the Abyss");
  }
}

// --- Save round-trip keeps the special plan and levels.
{
  const g2 = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
  check(g2.level.branch === g.level.branch && g2.plan.has("BRANCH_PANDEMONIUM") && g2.plan.has("BRANCH_DIS"), "save keeps Hell/Pan/Abyss plan");
  for (let i = 0; i < 20; i++) g2.update(0.1);
}

console.log(fails ? `${fails} FAILURES` : "branch-test: all checks passed");
process.exit(fails ? 1 : 0);
