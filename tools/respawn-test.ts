// Dying in Normal Mode (things stay behind, you wake on D:1) and in Hardcore Mode (the end).
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { enterAbyss } from "../src/dungeon/special";
import { addStatus, hasStatus, tileX, tileY } from "../src/game/actor";
import { Game } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { respawn } from "../src/game/respawn";
import { deserializeGame, serializeGame } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
const fresh = () => {
  const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
  g.player.gold = 123;
  g.player.addItem(newItem("scroll", "SCR_FOG"));
  return g;
};
const die = (g: Game) => g.damagePlayer(99999, "a test");
const atEntrance = (g: Game) => g.level.key === "BRANCH_DUNGEON:1" && g.level.get(tileX(g.player), tileY(g.player)) === F.EXIT_DUNGEON;

{
  const g = fresh(), p = g.player;
  g.enterLevel("BRANCH_DUNGEON", 4, { kind: "shaft" });
  const there = g.level, x = tileX(p), y = tileY(p), had = there.items.length;
  const worn = Object.values(p.equip).map((i) => i!.uid), loose = p.inventory.filter((i) => !p.isEquipped(i)).map((i) => i.uid);
  p.runes.push("slimy");
  addStatus(p, "poisoned", 50);
  check(!respawn(g), "the living don't respawn");
  die(g);
  check(g.over === "dead" && respawn(g) && g.over === null && atEntrance(g), "you wake at the entrance of D:1");
  check(p.hp === p.maxHp && p.mp === p.maxMp && [...p.status.keys()].join() === "afterlife", "healthy");
  check(worn.length > 0 && worn.every((u) => Object.values(p.equip).some((i) => i!.uid === u)) && p.inventory.every((i) => p.isEquipped(i)), "with what you had equipped and nothing else");
  check(p.gold === 0 && p.runes.length === 1, "without your gold, but with your runes");
  const pile = there.items.slice(had);
  check(loose.length > 0 && loose.every((u) => pile.some((f) => f.item.uid === u)) && pile.some((f) => f.item.cls === "gold" && f.item.quantity === 123), "the rest lies on D:4");
  check(pile.every((f) => there.get(f.x, f.y) === F.FLOOR && Math.hypot(f.x - x, f.y - y) < 4), "where you died");
  const at = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g)))).lastDeath;
  check(at?.level === there.key && at.x === pile[0].x && at.y === pile[0].y, "the map remembers the spot, also in a saved game");
  g.enterLevel("BRANCH_DUNGEON", 4, { kind: "shaft" });
  p.px = pile[0].x + 0.5;
  p.py = pile[0].y + 0.5;
  g.pickUp();
  check(p.gold >= 123 && loose.every((u) => p.inventory.some((i) => i.uid === u)), "and you can fetch your things");
}
{
  const g = fresh(), p = g.player, s = g.freeSpotNear(tileX(p), tileY(p), 3, true)!;
  const m = spawnMonster(g.level, DATA.monsters.MONS_OGRE, s[0], s[1], 1)!;
  m.state = "hunt";
  die(g);
  respawn(g);
  check(atEntrance(g) && Math.hypot(m.px - p.px, m.py - p.py) > 8 && m.state !== "hunt", "a killer at the entrance is moved away");
  for (let i = 0; i < 40; i++) g.update(0.05);
  check(!g.over && p.hp > 0, "the game goes on");
}
{
  const g = fresh(), p = g.player, l = g.level, x = tileX(p), y = tileY(p), n = l.items.length;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (l.get(x + a, y + b) === F.FLOOR) l.set(x + a, y + b, F.LAVA);
  p.hasOrb = true;
  die(g);
  respawn(g);
  check(l.items.length > n && l.items.slice(n).every((f) => l.get(f.x, f.y) === F.FLOOR), "nothing falls into lava");
  check(!p.hasOrb && l.items.some((f) => f.item.cls === "orb"), "the Orb stays behind");
}
{
  const g = fresh(), p = g.player;
  g.enterLevel("BRANCH_DUNGEON", 5, { kind: "shaft" });
  const l = g.level, n = l.items.length;
  enterAbyss(g, "Off you go.");
  die(g);
  respawn(g);
  check(atEntrance(g) && !p.marks.get("in_abyss") && l.items.length > n, "what you lose in the Abyss lies where you left the dungeon");
}
{
  const woken = () => { const g = fresh(); die(g); respawn(g); return g; };
  const on = (g: Game) => hasStatus(g.player, "hasted") && hasStatus(g.player, "invisible"), off = (g: Game) => !hasStatus(g.player, "hasted") && !hasStatus(g.player, "invisible");
  const foe = (g: Game) => {
    const p = g.player;
    for (const m of [...g.level.monsters]) g.level.removeMonster(m);
    // Some entrances are closets with nothing but doors around.
    if (!g.freeSpotNear(tileX(p), tileY(p), 1, true)) g.level.set(tileX(p) + 1, tileY(p), F.FLOOR);
    const s = g.freeSpotNear(tileX(p), tileY(p), 1, true)!, m = spawnMonster(g.level, DATA.monsters.MONS_OGRE, s[0], s[1], 1)!;
    const d = Math.hypot(m.px - p.px, m.py - p.py);
    g.aimX = (m.px - p.px) / d; g.aimY = (m.py - p.py) / d;
    g.updateVisibility();
    return m;
  };
  let g = woken();
  check(on(g), "you wake fast and invisible");
  for (const m of [...g.level.monsters]) g.level.removeMonster(m);
  g.tickStatuses(g.player, 29.5);
  const before = on(g);
  g.tickStatuses(g.player, 1);
  check(before && off(g), "for 30 seconds");
  g = woken();
  g.playerAttack();
  const air = on(g);
  g.player.attackCooldown = 0;
  foe(g);
  g.playerAttack();
  check(air && off(g), "or until you attack somebody, hit or miss, but not the air");
  g = woken();
  g.damageMonster(foe(g), 1, g.player, "magic");
  check(off(g), "or hurt somebody in another way");
  g = woken();
  g.enterLevel("BRANCH_DUNGEON", 3, { kind: "down", idx: 0 });
  const three = on(g);
  g.enterLevel("BRANCH_DUNGEON", 4, { kind: "down", idx: 0 });
  check(three && off(g), "or reach D:4, but not D:3");
  g = woken();
  addStatus(g.player, "hasted", 20);
  g.damageMonster(foe(g), 1, g.player, "magic");
  check(hasStatus(g.player, "hasted") && !hasStatus(g.player, "invisible"), "a haste of your own stays");
}
{
  const g = fresh(), p = g.player;
  g.plan.set("BRANCH_SEWER", { id: "BRANCH_SEWER", parent: "BRANCH_DUNGEON", entryDepth: 3, levels: 1, runesToEnter: 0, portal: { secs: 200, label: "glowing drain", colour: 0, noise: "" } });
  g.enterLevel("BRANCH_DUNGEON", 3, { kind: "shaft" });
  g.enterLevel("BRANCH_SEWER", 1, { kind: "branchDown" });
  const l = g.level, n = l.items.length;
  die(g);
  respawn(g);
  check(l.items.length > n && g.lastDeath?.level === "BRANCH_SEWER:1" && p.gold === 0, "in a portal your things stay inside, since it stays open");
}
{
  const g = fresh();
  g.hardcore = true;
  const h = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
  check(h.hardcore === true && serializeGame(h).summary.hardcore === true, "the mode is saved");
  die(h);
  check(!respawn(h) && h.over === "dead", "in Hardcore Mode death is the end");
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
