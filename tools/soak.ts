// Headless soak test: a bot plays through every branch level, fighting, casting,
// and using items, to surface runtime errors in AI / spells / item code.
// Usage: npx tsx tools/soak.ts [secondsPerLevel]
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { makeItem, resetIdentification } from "../src/game/items";
import { applyReadTarget, equipItem, evoke, quaff, read } from "../src/game/itemuse";
import { Player } from "../src/game/player";
import { pick } from "../src/rng";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

const secondsPerLevel = Number(process.argv[2] ?? 20);
const errors = new Map<string, number>();
const seenMonsters = new Set<string>();
const castSpells = new Set<string>();

function record(e: unknown) {
  const s = e instanceof Error ? `${e.message}\n${e.stack?.split("\n").slice(1, 4).join("\n")}` : String(e);
  errors.set(s, (errors.get(s) ?? 0) + 1);
}

const combos: [string, string][] = [["SP_MINOTAUR", "JOB_FIGHTER"], ["SP_DEEP_ELF", "JOB_CONJURER"], ["SP_HUMAN", "JOB_HEDGE_WIZARD"], ["SP_TROLL", "JOB_BERSERKER"], ["SP_KOBOLD", "JOB_HUNTER"], ["SP_GARGOYLE", "JOB_SUMMONER"]];

for (const [sp, job] of combos) {
  resetIdentification();
  const player = new Player("Bot", DATA.species[sp], DATA.jobs[job], "WPN_FALCHION");
  // Give the bot every known spell family to test casting code paths
  const allBookSpells = [...new Set(Object.values(DATA.items.books).flatMap((b) => b.spells))].filter((s) => DATA.spells[s]);
  const plan = planDungeon();
  const g = new Game(player, plan);
  const order: [string, number][] = [];
  for (const [id, b] of plan) for (let d = 1; d <= Math.min(b.levels, id === "BRANCH_PANDEMONIUM" ? 4 : id === "BRANCH_ZIGGURAT" ? 6 : 99); d++) order.push([id, d]);
  let levelIdx = 0;
  for (const [branch, depth] of order) {
    try {
      if (levelIdx++ > 0) g.enterLevel(branch, depth, { kind: "down", idx: 0 });
    } catch (e) { record(e); continue; }
    const steps = Math.floor(secondsPerLevel / 0.05);
    for (let i = 0; i < steps; i++) {
      try {
        const p = g.player;
        p.hp = p.maxHp; // keep the bot alive
        p.mp = p.maxMp;
        g.over = null;
        for (const m of g.level.monsters) seenMonsters.add(m.def.id);
        const foes = g.level.monsters.filter((m) => m.team === "hostile" && m.alive());
        if (i % 40 === 0 && foes.length) {
          const m = pick(foes);
          const spot = g.freeSpotNear(m.tx, m.ty, 3, true);
          if (spot) { p.px = spot[0] + 0.5; p.py = spot[1] + 0.5; }
          if (m.state === "asleep") m.state = "hunt";
        }
        const t = foes.sort((a, b) => Math.hypot(a.px - p.px, a.py - p.py) - Math.hypot(b.px - p.px, b.py - p.py))[0];
        if (t) {
          p.yaw = Math.atan2(-(t.px - p.px), -(t.py - p.py));
          g.updateAim(p.yaw);
        }
        const r = Math.random();
        if (r < 0.3) g.playerAttack();
        else if (r < 0.4) {
          const s = pick(allBookSpells);
          p.spells = [s];
          castSpells.add(s);
          p.attackCooldown = 0;
          g.castSpell(0);
        } else if (r < 0.42) {
          const it = makeItem(10 + depth);
          p.addItem(it);
          if (it.cls === "potion") quaff(g, it);
          else if (it.cls === "scroll" || it.cls === "book") {
            const res = read(g, it);
            if (res.needsTarget) applyReadTarget(g, res.needsTarget, p.inventory[0] ?? (p.spells[0] as string));
          } else if (it.cls === "wand" || it.cls === "misc" || it.cls === "talisman") { p.attackCooldown = 0; evoke(g, it); }
          else if (["weapon", "armour", "jewellery", "staff"].includes(it.cls)) equipItem(g, it);
          else if (it.cls === "missile") { p.quiver = it.uid; p.attackCooldown = 0; g.fireQuiver(); }
          if (p.inventory.length > 40) p.inventory = p.inventory.slice(-10);
        } else if (r < 0.43) g.interact();
        g.movePlayer(Math.cos(i * 0.1), Math.sin(i * 0.13), 0.05);
        g.update(0.05);
      } catch (e) {
        record(e);
      }
    }
    // sanity: grid occupancy matches monster list
    const l = g.level;
    for (const m of l.monsters) if (l.mgrid[l.idx(m.tx, m.ty)] !== m.uid) record(new Error(`mgrid desync for ${m.def.name}`));
    if (l.get(Math.floor(g.player.px), Math.floor(g.player.py)) <= F.SLIMY_WALL) record(new Error(`player inside wall at ${g.placeName()}`));
  }
  console.log(`${sp}/${job}: XL ${g.player.xl}, kills ${g.player.kills}, levels ${order.length}`);
}

console.log(`monster types encountered: ${seenMonsters.size}, spells cast: ${castSpells.size}`);
if (errors.size) {
  console.log(`\n${errors.size} distinct errors:`);
  for (const [e, n] of [...errors].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`--- x${n}\n${e}`);
  process.exit(1);
}
console.log("OK: no runtime errors");
