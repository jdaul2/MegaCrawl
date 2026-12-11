// Puzzle rooms, scenes and mysteries: each can be built, and each puzzle can be solved the way a player would.
// Usage: npx tsx tools/setpiece-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { dropItem } from "../src/game/itemuse";
import { makeArmour, newItem } from "../src/game/items";
import { CONSTELLATIONS, loreOf, mysteryWords, placeMysteries, useMystery } from "../src/game/mysteries";
import { Player } from "../src/game/player";
import { decodeGraph, encodeGraph } from "../src/game/save";
import { type Piece, type PuzzleKind, SCENE_KINDS, heft, placePuzzleRoom, placeScenes, tickPieces, usePiece, wordsHeard } from "../src/game/setpieces";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

function fresh(): Game { return new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()); }
function withPuzzle(kind: PuzzleKind): Game | undefined {
  const g = fresh();
  for (let d = 1; d <= 10; d++) {
    g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
    g.level.puzzles = []; g.level.pieces = [];
    if (placePuzzleRoom(g, kind)) return g;
  }
  return undefined;
}
const cxy = (g: Game, c: number) => [c % g.level.w, Math.floor(c / g.level.w)] as const;
const mine = (g: Game, kind: Piece["kind"]) => g.level.pieces!.filter((p) => p.pz === 0 && p.kind === kind);
const opened = (g: Game) => g.level.feat[g.level.puzzles![0].doors[0]] === F.FLOOR;
const standAt = (g: Game, x: number, y: number) => { g.player.px = x + 0.5; g.player.py = y + 0.5; };
const run = (g: Game, secs: number) => { for (let t = 0; t < secs; t += 0.1) { g.time += 0.1; tickPieces(g, 0.1); } };

// ---- every puzzle
{
  const g = withPuzzle("weights")!;
  const plate = mine(g, "plate")[0], need = Number(g.level.puzzles![0].d.need);
  standAt(g, ...cxy(g, g.level.puzzles![0].room[0]));
  let w = 0;
  while (w < need - 2) { const it = makeArmour(1, "ARM_HELMET"); g.level.dropItem(it, plate.x, plate.y); w += heft(it); if (w > need + 3) break; }
  // Top up with potions, a unit each.
  while (w < need - 3) { g.level.dropItem(newItem("potion", "POT_CURING"), plate.x, plate.y); w += 1; }
  run(g, 0.5);
  check(!opened(g) || Math.abs(w - need) <= 3, "weights: not before the plate has settled");
  if (w > need + 3) { g.level.items = g.level.items.filter((i) => !(i.x === plate.x && i.y === plate.y)); for (let i = 0; i < need; i++) g.level.dropItem(newItem("potion", "POT_CURING"), plate.x, plate.y); }
  run(g, 2);
  check(opened(g), `weights: ${need} on the plate opens the door`);
}
{
  const g = withPuzzle("silence")!, z = g.level.puzzles![0];
  g.level.monsters = [];
  standAt(g, ...cxy(g, z.room[3]));
  run(g, 6);
  g.noise(...cxy(g, z.room[3]), 4);
  run(g, 6);
  check(!opened(g), "silence: a noise puts it back");
  run(g, 8);
  check(opened(g), "silence: twelve quiet seconds open it");
}
{
  const g = withPuzzle("darkness")!, z = g.level.puzzles![0];
  standAt(g, ...cxy(g, z.room[7]));
  check(!wordsHeard(g, String(z.d.word)) || !opened(g), "darkness: no word works in the light");
  for (const b of mine(g, "brazier")) usePiece(g, b);
  check(mine(g, "seal")[0].s.word === z.d.word, "darkness: in the dark the word shows on the door");
  wordsHeard(g, `um ${z.d.word}!`);
  check(opened(g), "darkness: saying it opens the door");
}
{
  const g = withPuzzle("mirrors")!;
  const ms = mine(g, "mirror");
  check(!opened(g), "mirrors: not solved from the start");
  // Try every way they can stand.
  for (let n = 0; n < 64 && !opened(g); n++) {
    usePiece(g, ms[0]);
    if (n % 4 === 3) usePiece(g, ms[1]);
    if (n % 16 === 15) usePiece(g, ms[2]);
  }
  check(opened(g), "mirrors: turned right, the beam opens it");
}
{
  const g = withPuzzle("offering")!, alt = mine(g, "altarstone")[0], p = g.player;
  standAt(g, alt.x + (alt.dx ?? 0), alt.y + (alt.dy ?? 0));
  const junk = newItem("potion", "POT_CURING"); p.inventory.push(junk);
  dropItem(g, junk);
  check(!opened(g), "offering: junk is thrown back");
  const worn = makeArmour(1, "ARM_LEATHER_ARMOUR"); worn.used = 1; p.inventory.push(worn);
  dropItem(g, worn);
  check(opened(g), "offering: something you'll miss opens it");
  const vault = g.level.puzzles![0].vaults[0];
  check(g.level.items.some((i) => i.item === worn && vault.includes(g.level.idx(i.x, i.y))) && (worn.plus >= 3 || !!worn.art), "offering: and comes back better behind the door");
}
{
  const g = withPuzzle("echoes")!, tune = g.level.puzzles![0].d.tune as number[], bells = mine(g, "bell");
  usePiece(g, bells.find((b) => b.s.pitch !== tune[0])!);
  for (const n of tune) usePiece(g, bells.find((b) => b.s.pitch === n)!);
  check(opened(g), "echoes: the tune, even after a wrong note, opens it");
}
{
  const g = withPuzzle("twolevers")!, [a, b] = mine(g, "pull");
  usePiece(g, a);
  run(g, 2.2);
  check(!a.s.down, "two levers: one springs back up");
  usePiece(g, a); run(g, 0.6); usePiece(g, b);
  check(opened(g), "two levers: both down at once opens it");
}
{
  const g = withPuzzle("sundial")!, statue = mine(g, "statue")[0], mark = mine(g, "mark")[0], lantern = mine(g, "lantern")[0];
  const sx = Math.sign(mark.x - statue.x), sy = Math.sign(mark.y - statue.y);
  // Put the lantern a step short of the right spot and push it in, from behind.
  const tx = statue.x - sx, ty = statue.y - sy, [px, py] = sx !== 0 ? [tx - sx, ty] : [tx, ty - sy];
  lantern.x = px; lantern.y = py;
  const [bx, by] = sx !== 0 ? [px - sx, py] : [px, py - sy];
  if (sx !== 0 && sy !== 0) { lantern.x = tx - sx; lantern.y = ty; standAt(g, tx - 2 * sx, ty); }
  else standAt(g, bx, by);
  usePiece(g, lantern);
  if (!opened(g) && sx !== 0 && sy !== 0) { lantern.x = tx; lantern.y = ty - sy; standAt(g, tx, ty - 2 * sy); usePiece(g, lantern); }
  check(opened(g), `sundial: the lantern where the shadow falls in the groove opens it`);
}
{
  const g = withPuzzle("liars")!, z = g.level.puzzles![0], seals = mine(g, "seal");
  const right = seals.find((s) => g.level.idx(s.x, s.y) === z.doors[Number(z.d.gold)])!;
  usePiece(g, right);
  check(g.level.feat[z.doors[Number(z.d.gold)]] === F.FLOOR && !!z.done, "liars: the true door opens to the treasure");
  check(z.doors.filter((d) => g.level.feat[d] === F.FLOOR).length === 1, "liars: and only that one");
  console.log("     ", mine(g, "statue").map((s) => s.text).join(" / "));
}
{
  const g = withPuzzle("drowned")!, z = g.level.puzzles![0], valve = mine(g, "valve")[0], lever = mine(g, "pull")[0];
  check(z.room.some((c) => g.level.feat[c] === F.DEEP_WATER), "drowned: the room is under water");
  usePiece(g, valve);
  run(g, 6);
  check(z.room.every((c) => g.level.feat[c] === F.FLOOR), "drowned: the valve drains it");
  usePiece(g, lever);
  check(opened(g), "drowned: then the lever opens it");
}
// ---- saves keep them
{
  const g = withPuzzle("echoes")!, back = decodeGraph(encodeGraph(g.level)) as typeof g.level;
  check(back.pieces?.length === g.level.pieces!.length && back.puzzles?.[0].kind === "echoes", "pieces and puzzles are kept in a save");
}
// ---- how often
{
  const g = fresh();
  let rooms = 0, scenes = 0, floors = 0;
  for (let d = 1; d <= 12; d++) for (let r = 0; r < 2; r++) {
    g.levels.delete(`BRANCH_DUNGEON:${d}`);
    g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
    floors++;
    rooms += g.level.puzzles?.filter((z) => z.kind !== "observatory").length ?? 0;
    scenes += new Set(g.level.pieces?.filter((p) => p.pz === undefined && !["mappiece", "journal", "xmark", "bigbell", "stars", "tablet"].includes(p.kind)).map((p) => p.kind)).size;
  }
  console.log(`      ${rooms} puzzle rooms and ${scenes} kinds of scene pieces on ${floors} floors`);
  check(rooms > 0 && rooms < floors, "puzzle rooms are uncommon, but there");
}
// ---- every scene
for (const k of SCENE_KINDS) {
  const g = fresh();
  let ok = false;
  for (let d = 1; d <= 8 && !ok; d++) { g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" }); ok = placeScenes(g, k) > 0; }
  check(ok, `scene: ${k}`);
}
// ---- mysteries
{
  const g = fresh(), lore = loreOf(g);
  check(lore.bells.order.length >= 7, `the bells: ${lore.bells.order.length} of them`);
  for (const [i, d] of lore.carto.depths.entries()) {
    g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
    const pc = g.level.pieces?.find((p) => p.kind === "mappiece");
    check(!!pc && Number(pc.s.n) === i, `map piece ${i + 1} on D:${d}`);
    if (pc) useMystery(g, pc);
  }
  g.enterLevel("BRANCH_DUNGEON", lore.carto.x, { kind: "start" });
  const x = g.level.pieces?.find((p) => p.kind === "xmark");
  const before = g.level.items.length;
  if (x) useMystery(g, x);
  check(!!x && g.level.items.length === before + 1, `the X on D:${lore.carto.x} gives up its treasure`);
  // The missing adventurer's word, at an altar.
  g.enterLevel("BRANCH_DUNGEON", lore.hero.end, { kind: "start" });
  check(!!g.level.pieces?.some((p) => p.kind === "journal" && p.s.n === 4), "the adventurer's last page lies by them");
  const p = g.player, ax = Math.floor(p.px) + 1, ay = Math.floor(p.py);
  g.level.set(ax, ay, F.ALTAR);
  const n = g.level.monsters.length;
  check(mysteryWords(g, `${lore.hero.word}`) && g.level.monsters.length === n + 1, "saying the word at an altar brings their ghost");
  // The observatory.
  g.enterLevel("BRANCH_DUNGEON", lore.stars.obs, { kind: "start" });
  const dials = g.level.pieces?.filter((pc) => pc.kind === "dial") ?? [];
  if (dials.length) {
    for (const dl of dials) while (CONSTELLATIONS[Number(dl.s.c)] !== lore.stars.names[Number(dl.s.ring)]) useMystery(g, dl);
    const z = g.level.puzzles!.find((q) => q.kind === "observatory")!;
    check(g.level.feat[z.doors[0]] === F.FLOOR, "the observatory opens to the painted sky");
  } else console.log("      (no room for the observatory on that floor)");
  // The bells, in order.
  let rung = 0;
  for (const b of lore.bells.order) {
    const depth = b === "BRANCH_DUNGEON" ? 2 : 1;
    g.levels.delete(`${b}:${depth}`);
    g.enterLevel(b, depth, { kind: "start" });
    const bell = g.level.pieces?.find((pc) => pc.kind === "bigbell");
    if (!bell) { g.level.pieces = g.level.pieces ?? []; placeMysteries(g); }
    const bb = g.level.pieces?.find((pc) => pc.kind === "bigbell");
    if (bb) { useMystery(g, bb); rung++; }
  }
  check(rung === lore.bells.order.length && lore.bells.rung === rung, `all ${rung} bells rung in order`);
  check(!!lore.bells.opened && g.level.stairs.some((s) => s.destBranch === lore.bells.opened), `and a stair opens to ${lore.bells.opened}`);
}

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
