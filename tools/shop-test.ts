// Shops: somebody behind every counter, open as long as they are there.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { ID, newItem, resetIdentification } from "../src/game/items";
import { blocksWay, isKeeper, onDisplay, shopInReach, staffShops } from "../src/game/keepers";
import type { Monster } from "../src/game/monster";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";
import { type Shop, soldUnidentified } from "../src/game/shops";
import { speaks, talkTo } from "../src/game/talk";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const run = (g: Game, secs: number) => { for (let t = 0; t < secs; t += 0.05) g.update(0.05); };

/** You stand before a weapon shop and look at it. */
function market(spec = "weapon shop"): { g: Game; p: Player; s: Shop; m: Monster; said: string[]; opened: () => number } {
  const g = new Game(new Player("Zebulon", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player, l = g.level, said: string[] = [];
  let n = 0;
  for (const m of [...l.monsters]) l.removeMonster(m);
  l.traps.clear();
  l.items = [];
  for (let y = 5; y < 35; y++) for (let x = 5; x < 45; x++) l.set(x, y, F.FLOOR);
  l.set(22, 20, F.SHOP);
  l.shopSpecs.set(l.idx(22, 20), spec);
  p.px = 20.5; p.py = 20.5; p.yaw = -Math.PI / 2;
  p.hp = p.maxHp = 5000;
  staffShops(g);
  g.hooks.sfx = (e) => { if (e.k === "talk") said.push(e.text); };
  g.hooks.openShop = () => { n++; };
  g.updateVisibility();
  g.updateAim(p.yaw);
  p.px = 21.5;
  return { g, p, s: l.shops.get(l.idx(22, 20))!, m: l.monsterAt(22, 20)!, said, opened: () => n };
}
const closed = (g: Game) => g.level.get(22, 20) === F.ABANDONED_SHOP;

{
  const { g, p, s, m, said, opened } = market();
  check(!!m && isKeeper(m) && speaks(m) && m.uid === s.seller && m.name().startsWith(s.keeper), `${m?.name()} keeps ${s.name}`);
  const goods = onDisplay(s);
  check(goods.length > 2 && goods.every((i) => s.stock.some((x) => x.uid === i.uid && x.cls === i.cls)), `${goods.length} of the ${s.stock.length} things for sale are on display`);
  run(g, 60);
  check(g.level.monsterAt(22, 20) === m && g.level.get(22, 20) === F.SHOP && m.hp === m.maxHp, "they stay at their place, and the shop stays open");
  check(said.length > 1 && said.length < 12, `and speak to you: ${said.slice(0, 3).join(" | ")}`);
  check(shopInReach(g)?.open === true, "you can reach it from before it");
  g.interact();
  check(opened() === 1, "and enter it");
  p.gold = 100000;
  const it = s.stock[0], n = s.stock.length;
  check(g.buyFromShop(s, 0) && s.stock.length === n - 1 && !onDisplay(s).some((i) => i.uid === it.uid), "what you buy is gone from the counter");
  said.length = 0;
  talkTo(g, "How much is that?");
  run(g, 1.5);
  check(said.length === 1, `asked for a discount: ${said[0]}`);
  p.px = 21.95;
  g.resolvePlayerCollision();
  check(p.px < 21.75, "nobody walks through the counter");
}
{
  const { g, m } = market();
  g.playerAttack();
  for (let i = 0; i < 10; i++) { g.playerAttack(); g.update(0.05); }
  check(m.hp === m.maxHp && isKeeper(m) && !closed(g), "holding the button doesn't hurt them");
  await wait(300);
  g.playerAttack();
  check(!isKeeper(m) && m.team === "hostile" && closed(g), "striking again does, and they close");
  check(shopInReach(g)?.open === false, "a closed shop is still there");
  const s = g.level.shops.get(g.level.idx(22, 20))!;
  g.player.gold = 1e6;
  check(!g.buyFromShop(s, 0), "but sells nothing");
  g.killMonster(m, g.player, "melee");
  run(g, 1);
  check(closed(g), "nor when they are dead");
}
{
  const { g, m } = market();
  g.damageMonster(m, 50, g.player, "explosion:BEAM_FIRE");
  check(m.hp === m.maxHp, "a fireball meant for others leaves them alone");
  g.damageMonster(m, 99999, null, "poison");
  run(g, 0.1);
  check(m.dead && closed(g), "whatever kills them closes the shop");
}
{
  const { g, m } = market();
  g.moveActorTo(m, 30, 30);
  run(g, 0.1);
  check(closed(g) && isKeeper(m) && m.alive(), "so does it if they are taken away");
  run(g, 5);
  check(closed(g), "and it stays closed");
}
{
  const { g, m } = market("antiques shop"), back = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g)))), o = back.level.monsterAt(22, 20);
  check(!!o && o.uid === m.uid && isKeeper(o) && back.level.monsters.filter(isKeeper).length === 1, "they are still there after saving");
  run(back, 1);
  check(back.level.get(22, 20) === F.SHOP, "and the shop is open");
  // From before there were any.
  const l = g.level;
  l.removeMonster(m);
  l.shops.get(l.idx(22, 20))!.seller = undefined;
  const old = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
  run(old, 1);
  check(old.level.monsters.filter(isKeeper).length === 1 && old.level.get(22, 20) === F.SHOP, "an old game gets one too");
}
{
  let shops = 0, bad = 0, cut = 0;
  for (let n = 0; n < 5; n++) {
    const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
    for (const [b, d] of [...Array.from({ length: 11 }, (_, i) => ["BRANCH_DUNGEON", i + 4]), ["BRANCH_ORC", 2], ["BRANCH_ELF", 2], ["BRANCH_DEPTHS", 2], ["BRANCH_BAZAAR", 1]] as [string, number][]) {
      try { g.enterLevel(b, d, { kind: "start" }); } catch { continue; }
      const l = g.level;
      for (let i = 0; i < l.feat.length; i++) {
        const x = i % l.w, y = Math.floor(i / l.w), f = l.feat[i];
        if ((f === F.SHOP || f === F.ABANDONED_SHOP) && blocksWay(l, x, y)) cut++;
        if (f !== F.SHOP) continue;
        shops++;
        const m = l.monsterAt(x, y);
        if (!m || !isKeeper(m) || l.shops.get(i)?.seller !== m.uid) bad++;
      }
    }
  }
  check(shops > 10 && !bad, `every shop has its keeper (${shops} shops)`);
  check(!cut, "no stall stands in the way");
}
// What is marked as unidentified: gear and unknown kinds in antique shops, nothing elsewhere.
{
  const at = (type: Shop["type"]) => ({ type }) as Shop;
  const sword = newItem("weapon", "WPN_LONG_SWORD"), potion = newItem("potion", "POT_HASTE");
  resetIdentification();
  check(soldUnidentified(sword, at("antique weapon")) && soldUnidentified(potion, at("antiques")), "antique shops mark gear and unknown potions as unidentified");
  check(!soldUnidentified(sword, at("weapon")) && !soldUnidentified(potion, at("distillery")), "other shops mark nothing");
  ID.identify(potion);
  check(!soldUnidentified(potion, at("antiques")), "nor is a potion you know marked");
}

console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
