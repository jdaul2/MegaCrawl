// Fountains: a drink leaves you Hydrated; a blessed one cures everything and is plain afterwards; something dropped into it may come out better.
// Usage: npx tsx tools/fountain-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { hasStatus, tileX, tileY } from "../src/game/actor";
import { HYDRATED_SECS, drinkFountain, fountainNear } from "../src/game/fountains";
import { Game } from "../src/game/game";
import { dropItem } from "../src/game/itemuse";
import { makeArmour, makeWeapon, newItem } from "../src/game/items";
import { mutate, randomMutation } from "../src/game/mutations";
import { Player } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

// How often you come across them.
{
  let wells = 0, blessed = 0, floors = 0;
  for (let run = 0; run < 4; run++) {
    const g = new Game(new Player("Counter", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
    for (let d = 1; d <= 15; d++) {
      g.enterLevel("BRANCH_DUNGEON", d, { kind: "start" });
      floors++;
      const seen = new Set<number>();
      // Neighbouring cells of one fountain are one fountain.
      for (let i = 0; i < g.level.feat.length; i++) {
        const f = g.level.feat[i];
        if (f !== F.FOUNTAIN && f !== F.BLESSED_FOUNTAIN) continue;
        if (!seen.has(i - 1) && !seen.has(i - g.level.w)) { wells++; if (f === F.BLESSED_FOUNTAIN) blessed++; }
        seen.add(i);
      }
    }
  }
  console.log(`     ${wells} fountains on ${floors} floors of D:1-15, ${blessed} of them blessed`);
  check(wells > 0, "fountains turn up");
}

const p = new Player("Drinker", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER);
const g = new Game(p, planDungeon());
g.enterLevel("BRANCH_DUNGEON", 3, { kind: "start" });
const l = g.level;
l.monsters = l.monsters.filter((m) => m.team === "player");
const at = l.randomFloor((x, y) => !l.monsterAt(x, y) && !g.playerBlockedBy(l.get(x + 1, y)) && !l.itemsAt(x, y).length)!;
g.moveActorTo(p, at[0], at[1]);
const wx = at[0] + 1, wy = at[1];
const wait = () => { p.attackCooldown = 0; };

// A plain one.
l.set(wx, wy, F.FOUNTAIN);
g.updateAim(-Math.PI / 2);
check(!!fountainNear(g) && fountainNear(g)![0] === wx, "the fountain beside you is found");
g.interact();
check(hasStatus(p, "hydrated") && Math.abs((p.status.get("hydrated") ?? 0) - HYDRATED_SECS) < 1, "a drink leaves you Hydrated for two minutes");
check(l.get(wx, wy) === F.FOUNTAIN, "and the fountain is still there");
// Mending: a third faster.
const mend = (hydrated: boolean) => {
  p.status.delete("hydrated"); if (hydrated) p.status.set("hydrated", 999);
  p.maxHp = 100000; p.hp = 1; p.regenHp = 0; p.mp = 0; p.maxMp = 1000; p.regenMp = 0;
  for (let i = 0; i < 100; i++) (g as unknown as { playerTurn(): void }).playerTurn();
  return [p.hp, p.mp];
};
p.recalc();
const [h0, m0] = mend(false), [h1, m1] = mend(true);
p.status.delete("hydrated"); p.recalc();
check(Math.abs(h1 / h0 - 1.3) < 0.08 && Math.abs(m1 / m0 - 1.3) < 0.08, `you mend 30% faster (HP ${h0} -> ${h1}, MP ${m0} -> ${m1})`);

// A blessed one: drink.
l.set(wx, wy, F.BLESSED_FOUNTAIN);
wait();
p.hp = 1; p.mp = 0; p.status.set("poison", 30); p.status.set("confused", 10); p.status.set("slowed", 10); p.drainedHp = 5;
for (let i = 0; i < 3; i++) mutate(g, randomMutation(p, "bad"), { silent: true, force: true });
const had = Object.keys(p.mutations).length;
drinkFountain(g, wx, wy);
check(had > 0 && Object.keys(p.mutations).every((m) => (p.permMutations[m] ?? 0) >= p.mutations[m]), `a blessed one cures mutations (${had} gone)`);
check(!p.status.get("poison") && !hasStatus(p, "confused") && !hasStatus(p, "slowed") && p.drainedHp === 0, "and poison, ailments and drain");
check(p.hp === p.maxHp && p.mp === p.maxMp, "and fills your health and magic");
check(l.get(wx, wy) === F.FOUNTAIN, "and is a plain fountain afterwards");

// Dropping things into a blessed one.
const dip = (it: ReturnType<typeof newItem>) => { wait(); l.set(wx, wy, F.BLESSED_FOUNTAIN); p.addItem(it); dropItem(g, it); };
const amulet = newItem("jewellery", "AMU_FAITH");
dip(amulet);
check(l.get(wx, wy) === F.BLESSED_FOUNTAIN && l.itemsAt(tileX(p), tileY(p)).some((f) => f.item === amulet), "an amulet is just dropped, and the blessing stays");
let up = 0, holy = 0, art = 0;
for (let i = 0; i < 200; i++) {
  const w = makeWeapon(3, "WPN_LONG_SWORD"); w.art = undefined; w.plus = 0; w.brand = "SPWPN_DRAINING";
  dip(w);
  if (w.art) art++; else if (w.brand === "SPWPN_HOLY_WRATH") holy++; else if (w.plus === 1) up++;
  if (i === 0) check(p.inventory.includes(w) && l.get(wx, wy) === F.FOUNTAIN, "a draining sword comes back to you, and the blessing is spent");
  p.inventory = p.inventory.filter((x) => x !== w);
}
console.log(`     200 draining swords: ${up} enchanted, ${holy} made holy, ${art} made artefacts`);
check(up > 50 && holy > 50 && art > 2 && up + holy + art === 200, "each comes out better one way or another");
const a = makeArmour(3, "ARM_LEATHER_ARMOUR"); a.art = undefined; a.plus = 2;
dip(a);
check(a.plus === 3 || !!a.art, "armour is enchanted too");
const top = makeWeapon(3, "WPN_DAGGER"); top.art = undefined; top.plus = 9; top.brand = undefined;
dip(top);
check(l.get(wx, wy) === F.BLESSED_FOUNTAIN && top.plus === 9, "a +9 dagger can't be helped, and the blessing stays");
const boots = makeArmour(3, "ARM_BOOTS"); boots.art = undefined; boots.plus = 2;
dip(boots);
check(l.get(wx, wy) === F.BLESSED_FOUNTAIN && boots.plus === 2 && !boots.art, "nor can +2 boots");
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
