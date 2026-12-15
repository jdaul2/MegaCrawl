// Scrolls of enchant armour stop at Crawl's limits, and a known one isn't wasted when nothing can take it.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { ID, newItem, resetIdentification } from "../src/game/items";
import { applyReadTarget, read } from "../src/game/itemuse";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

resetIdentification();
const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player;
const LIMITS: Record<string, number> = {
  ARM_BOOTS: 2, ARM_GLOVES: 2, ARM_HELMET: 2, ARM_HAT: 2, ARM_CLOAK: 2, ARM_BARDING: 4, ARM_BUCKLER: 3, ARM_KITE_SHIELD: 5, ARM_TOWER_SHIELD: 8,
  ARM_ROBE: 2, ARM_PLATE_ARMOUR: 10, ARM_SCARF: 0, ARM_ORB: 0, ARM_QUICKSILVER_DRAGON_ARMOUR: 0,
};
for (const [sub, max] of Object.entries(LIMITS)) {
  const a = newItem("armour", sub);
  a.plus = 0;
  for (let i = 0; i < 20; i++) applyReadTarget(g, "enchant_armour", a);
  check(a.plus === max, `${sub} stops at +${a.plus}, not +${max}`);
}
const boots = newItem("armour", "ARM_BOOTS"), scroll = newItem("scroll", "SCR_ENCHANT_ARMOUR");
boots.plus = 5;
applyReadTarget(g, "enchant_armour", boots);
check(boots.plus === 5, "boots already over the limit stay as they are");

for (const k of Object.keys(p.equip)) delete (p.equip as Record<string, unknown>)[k];
p.inventory = [boots, scroll];
ID.identify(scroll);
check(!read(g, scroll).needsTarget && p.inventory.includes(scroll), "a known scroll is kept when nothing can take it");
boots.plus = 1;
check(read(g, scroll).needsTarget === "enchant_armour" && !p.inventory.includes(scroll), "and read when something can");

console.log(fails ? `${fails} failed` : "ok");
process.exit(fails ? 1 : 0);
