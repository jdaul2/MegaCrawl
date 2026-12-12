// Mercenaries in every mode: met on new floors, and hired outside Private Co-op they follow you as a companion of yours.
// Usage: npx tsx tools/merc-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { friendly, hostileTo, isMerc, mine } from "../src/game/actor";
import { Game } from "../src/game/game";
import { MAX_HIRED, hireOf, hiredAct, makeMerc, offerMerc, placeMercs } from "../src/game/mercs";
import { giveOrders } from "../src/game/orders";
import { newItem } from "../src/game/items";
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
  check(g.hired().length === 1 && g.hired()[0].uid === m.uid && g.hired()[0].name === m.customName, `${mode}: in your party (${g.hired().map((h) => `${h.name}, ${h.kind}`).join("; ")})`);
  // Down the stairs with you.
  g.world.run(g, () => { g.moveActorTo(m, Math.floor(g.player.px) - 1, Math.floor(g.player.py)); g.enterLevel("BRANCH_DUNGEON", 3, { kind: "down" }); });
  check(g.level.monsters.includes(m), `${mode}: they come down the stairs with you`);
  // Far off when you go: they come anyway, and are still in your party.
  g.world.run(g, () => { const [x, y] = spot(g); g.moveActorTo(m, x, y); g.enterLevel("BRANCH_DUNGEON", 4, { kind: "down" }); });
  check(g.level.monsters.includes(m) && g.hired().some((h) => h.uid === m.uid), `${mode}: from across the floor, too, and still in your party`);
  // Left behind on another floor before: they find you when you next take the stairs.
  g.world.run(g, () => { g.level.removeMonster(m); g.levels.get("BRANCH_DUNGEON:3")!.placeMonster(m, ...spot(g)); g.enterLevel("BRANCH_DUNGEON", 5, { kind: "down" }); });
  check(g.level.monsters.includes(m), `${mode}: and from another floor`);
  // Lost on this floor: a while later they turn up beside you.
  const far = g.level.randomFloor((x, y) => !g.level.monsterAt(x, y) && Math.hypot(x - g.player.px, y - g.player.py) > 20)!;
  g.world.run(g, () => { g.moveActorTo(m, far[0], far[1]); hiredAct(g, m, () => 0); g.time += 20; hiredAct(g, m, () => 0); });
  check(Math.hypot(m.px - g.player.px, m.py - g.player.py) < 5, `${mode}: lost, they catch up with you`);
  // Orders, as to a bot.
  const first = m.customName!.split(" ")[0];
  g.world.run(g, () => giveOrders(g, `${first}, wait here`));
  check(m.marks.get("merc_stay") === 1, `${mode}: "wait here"`);
  g.world.run(g, () => giveOrders(g, "follow me"));
  check(!m.marks.get("merc_stay"), `${mode}: "follow me"`);
  const sword = newItem("weapon", "WPN_LONG_SWORD");
  g.world.run(g, () => { g.level.dropItem(sword, m.tx, m.ty); giveOrders(g, `${first}, pick up the long sword`); hiredAct(g, m, () => 0); });
  check(m.inv.weapon === sword, `${mode}: "pick up the long sword"`);
  const n = g.player.inventory.length;
  g.world.run(g, () => giveOrders(g, `${first}, give me the long sword`));
  check(!m.inv.weapon && g.player.inventory.length === n + 1, `${mode}: "give me the long sword"`);
  g.world.run(g, () => giveOrders(g, `${first}, what have you got?`));
  check(!!g.messages.at(-1)?.text.startsWith(first), `${mode}: "what have you got?" (${g.messages.at(-1)?.text})`);
  for (let i = 1; i < MAX_HIRED; i++) hire(g);
  const before = g.player.gold, extra = hire(g);
  check(isMerc(extra) && g.player.gold === before && !!g.messages.at(-1)?.text.includes("more than"), `${mode}: no more than ${MAX_HIRED} at once`);
  // With the Orb in hand, those not in your pay turn on you; those who are stay.
  const hiredNow = g.level.monsters.filter((o) => o.marks.get("hired") && o.alive());
  g.player.hasOrb = true;
  g.world.run(g, () => { for (let i = 0; i < 10; i++) g.update(0.1); });
  check(!isMerc(extra) && extra.team === "hostile" && hostileTo(g.player, extra), `${mode}: with the Orb, one not hired turns on you`);
  check(hiredNow.every((o) => o.team === "player" && friendly(g.player, o)), `${mode}: those in your pay stay yours`);
  const later = g.world.run(g, () => makeMerc(g, ...spot(g), []))!;
  g.world.run(g, () => { for (let i = 0; i < 10; i++) g.update(0.1); });
  check(later.team === "hostile", `${mode}: and so does one met after`);
}
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
