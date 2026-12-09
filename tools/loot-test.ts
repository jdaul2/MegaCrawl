// Treasure chests, breakable scenery, the scroll of fog, dodging monsters and where area spells land.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F, isSolid, isWallLike } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";

import { evade } from "../src/game/ai";
import { ENCHANTED_CHANCE, addChest, chestContents, greatPrize, openChest } from "../src/game/chests";
import { AutoExplore } from "../src/game/explore";
import { Game } from "../src/game/game";
import { read } from "../src/game/itemuse";
import { type Item, newItem, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { LOOT, hitProp, propChance, propsInReach } from "../src/game/props";
import { castSpellEffect } from "../src/game/spellbook";
import { themeOf } from "../src/render/themes";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
const fresh = () => new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());

// ---- where chests stand
let levels = 0, plain = 0, magic = 0, bad = 0;
for (let i = 0; i < 12; i++) {
  const g = fresh();
  for (const b of ["BRANCH_DUNGEON", "BRANCH_LAIR", "BRANCH_VAULTS", "BRANCH_DEPTHS"]) for (let d = 1; d <= 3; d++) {
    if (!g.plan.has(b)) continue;
    g.enterLevel(b, d, { kind: "shaft" });
    const l = g.level;
    levels++;
    for (const c of l.chests ?? []) {
      if (c.enchanted) magic++; else plain++;
      if (l.get(c.x, c.y) !== F.FLOOR || !isWallLike(l.get(c.x + c.dx, c.y + c.dy)) || c.open) bad++;
    }
  }
}
check(bad === 0, `chests stand on the floor against a wall (${plain + magic} on ${levels} levels)`);
check(plain / levels > 0.5 && plain / levels < 1.2, `${(plain / levels).toFixed(2)} ordinary chests a level`);
check(magic / levels < 0.12, `${(magic / levels).toFixed(3)} enchanted ones, meant to be ${ENCHANTED_CHANCE.toFixed(3)}`);

// ---- what's in them
const g = fresh();
g.enterLevel("BRANCH_DUNGEON", 4, { kind: "shaft" });
const great = (it: Item) => it.sub === "SCR_ACQUIREMENT" || !!it.art || (it.cls === "gold" && it.quantity >= 400) || it.plus >= 6;
const kinds = new Map<string, number>();
let dull = 0, few = 99, many = 0;
for (let i = 0; i < 400; i++) {
  const it = greatPrize(8);
  if (!great(it)) dull++;
  const k = it.cls === "gold" ? "gold" : it.art ? (it.art.unrand ? "unrandart" : "artefact") : it.cls === "scroll" ? "acquirement" : "enchanted";
  kinds.set(k, (kinds.get(k) ?? 0) + 1);
  const c = { x: 0, y: 0, dx: 0, dy: -1, open: false, level: 5 };
  const a = chestContents({ ...c, enchanted: false });
  few = Math.min(few, a.length); many = Math.max(many, a.length);
  if (i < 60 && !chestContents({ ...c, enchanted: true }).some(great)) dull++;
}
check(dull === 0 && kinds.size === 5, `an enchanted chest always holds a prize: ${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")}`);
check(few === 2 && many === 6, `an ordinary one holds ${few} to ${many} items`);

// ---- an arena to try the rest in
const l = g.level, p = g.player;
for (const m of [...l.monsters]) l.removeMonster(m);
l.items.length = 0; l.traps.clear(); l.chests = []; l.stairs = [];
l.feat.fill(F.STONE);
for (let y = 20; y <= 40; y++) for (let x = 20; x <= 50; x++) l.feat[l.idx(x, y)] = F.FLOOR;
const stand = (x: number, y: number) => { p.px = x + 0.5; p.py = y + 0.5; p.attackCooldown = 0; p.hp = p.maxHp = 500; };
stand(21, 22);
g.aimX = 0; g.aimY = -1; p.yaw = 0;

const chest = addChest(l, 22, 20, [0, -1], false, 4);
g.updateVisibility();
const ex = new AutoExplore(g);
ex.start();
for (let i = 0; i < 400 && !chest.open && ex.active; i++) { ex.update(0.05); g.update(0.05); }
ex.stop();
check(chest.open, "autoexplore walks up to a chest and opens it");
const loot = l.items.filter((i) => i.toss);
check(l.items.length + p.inventory.length > 0 && loot.every((i) => !isSolid(l.get(i.x, i.y))), "its contents land on the floor");
const n = l.items.length;
openChest(g, chest);
check(l.items.length === n, "it can only be emptied once");

// ---- scenery
l.items.length = 0;
const themed = new Set(Object.keys(DATA.branches).flatMap((b) => [...themeOf(b).floor, ...themeOf(b).wall].map(([k]) => k as string)));
const missing = [...themed].filter((k) => !LOOT[k]);
check(!missing.length, `every kind of scenery has its loot${missing.length ? `: not ${missing.join(", ")}` : ""}`);
let found = 0, wrong = 0;
const N = 4000;
for (let i = 0; i < N; i++) {
  const before = l.items.length;
  l.props = new Map([[7, { kind: "barrel", x: 30.5, y: 20.2, cx: 30, cy: 20 }]]);
  hitProp(g, 7, 0, -1, "melee");
  if (l.props.size) wrong++;
  if (l.items.length > before) { found++; if (!["potion", "gold"].includes(l.items[l.items.length - 1].item.cls)) wrong++; }
}
check(!wrong && Math.abs(found / N - propChance("barrel")) < 0.02, `a barrel breaks at one blow and holds a drink or coins ${(100 * found / N).toFixed(1)}% of the time`);
l.items.length = 0;
l.broken = new Set();
l.props = new Map([[8, { kind: "crate", x: 30.5, y: 20.2, cx: 30, cy: 20 }], [9, { kind: "urn", x: 32.5, y: 20.2, cx: 32, cy: 20 }]]);
stand(30, 21); g.aimX = 0; g.aimY = -1;
check(propsInReach(g, 1.75).join() === "8", "a swing reaches the crate in front and not the urn further off");
g.explodeAt(31.5, 21.5, p, { n: 1, s: 1 }, "BEAM_FIRE", 2, "test");
check(l.props.size === 0 && l.broken.size === 2, "an explosion breaks both");

// ---- fog
stand(35, 30);
const orc = spawnMonster(l, DATA.monsterByName.get("orc")!, 35, 24, 5)!;
orc.state = "hunt";
check(l.los(35, 24, 35, 30), "the orc sees you");
p.inventory.push(newItem("scroll", "SCR_FOG"));
read(g, p.inventory[p.inventory.length - 1]);
const cells = [...l.clouds.values()].filter((c) => c.type === "fog").length;
check(cells >= 40 && !l.los(35, 24, 35, 30) && orc.state !== "hunt" && l.los(35, 30, 35, 32), `fog covers ${cells} cells, hides you from it, and you still see two steps`);
for (let t = 0; t < 18; t += 0.1) { stand(35, 30); g.update(0.1); }
check([...l.clouds.values()].filter((c) => c.type === "fog").length === cells, "it is all still there after 18 seconds");
for (let t = 0; t < 20; t += 0.1) { stand(35, 30); g.update(0.1); }
check(l.clouds.size === 0, "and gone after 38");
for (const m of [...l.monsters]) l.removeMonster(m);

// ---- getting out of the way
let moved = 0, clash = 0;
stand(35, 30);
for (let i = 0; i < 200; i++) {
  const m = spawnMonster(l, DATA.monsterByName.get("orc")!, 35, 29, 5)!, sx = m.tx, sy = m.ty;
  evade(g, m, 0, -1, true);
  if (m.tx !== sx || m.ty !== sy) moved++;
  if (Math.max(Math.abs(m.tx - 35), Math.abs(m.ty - 30)) !== 1 || isSolid(l.get(m.tx, m.ty))) clash++;
  l.removeMonster(m);
}
check(moved > 20 && moved < 160 && !clash, `a missed orc jumps to another spot beside you ${moved} times in 200, and otherwise sways`);

// ---- storms go where you point
for (const id of ["SPELL_HAILSTORM", "SPELL_POLAR_VORTEX", "SPELL_FIRE_STORM", "SPELL_NOXIOUS_BOG", "SPELL_FREEZING_CLOUD", "SPELL_MEPHITIC_CLOUD"]) {
  g.ongoing = []; g.effects = []; l.clouds.clear();
  stand(25, 30);
  p.status.clear();
  const foe = spawnMonster(l, DATA.monsterByName.get("ogre")!, 29, 30, 5)!, behind = spawnMonster(l, DATA.monsterByName.get("ogre")!, 21, 30, 5)!;
  for (const m of [foe, behind]) { m.hp = m.maxHp = 900; m.state = "asleep"; }
  g.aimX = 1; g.aimY = 0; p.yaw = -Math.PI / 2; p.pitch = 0;
  g.updateVisibility();
  castSpellEffect({ g, caster: p, spell: DATA.spells[id], power: 80, target: undefined, dirX: 1, dirY: 0 });
  const shown = g.effects.some((e) => e.style?.startsWith("area:") && e.x > p.px + 1) || [...l.clouds.keys()].some((i) => i % l.w > 26);
  const hp = p.hp;
  for (let t = 0; t < 3; t += 0.1) { for (const m of [foe, behind]) { m.state = "asleep"; m.status.set("paralysed", 5); } g.update(0.1); }
  const touched = foe.hp < 900 || foe.status.has("confused") || foe.status.has("poison");
  check(shown && touched && behind.hp === 900 && p.hp >= hp, `${DATA.spells[id].name} lands ahead of you${touched ? "" : " (missed)"}`);
  for (const m of [...l.monsters]) l.removeMonster(m);
}
// ---- a spike launcher goes into the wall you look at
g.ongoing = []; l.clouds.clear();
stand(20, 20); // a corner: walls to the north and the west
for (const [dx, dy, x, y] of [[0, -1, 20, 19], [-1, 0, 19, 20]]) {
  castSpellEffect({ g, caster: p, spell: DATA.spells.SPELL_SPIKE_LAUNCHER, power: 50, target: undefined, dirX: dx, dirY: dy });
  const d = g.ongoing[g.ongoing.length - 1]?.data;
  check(d?.x === x && d?.y === y && d.sides.length === 1 && d.sides[0][0] === -dx && d.sides[0][1] === -dy, `a spike launcher in the wall at ${x},${y}, facing you`);
}
const prey = spawnMonster(l, DATA.monsterByName.get("ogre")!, 21, 20, 5)!;
prey.hp = prey.maxHp = 900;
for (let t = 0; t < 3; t += 0.1) { stand(20, 20); prey.status.set("paralysed", 5); g.update(0.1); }
check(prey.hp < 900 && g.ongoing.some((o) => o.data.shots > 0), "it shoots at what comes near");

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
