// Casts every player spell headless against a small group of monsters and reports spells that throw
// or have no observable effect. Usage: npx tsx tools/spell-test.ts [SPELL_ID ...]
import { readFileSync } from "node:fs";
import { TURN_SECONDS } from "../src/constants";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { Game } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { castSpellEffect } from "../src/game/spellbook";
import { spellPower } from "../src/game/spells";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

const only = process.argv.slice(2);
const player = new Set<string>();
for (const b of Object.values((DATA as unknown as { items: { books: Record<string, { spells?: string[] }> } }).items.books)) for (const s of b.spells ?? []) player.add(s);
const ids = only.length ? only : [...player].sort();

function snapshot(g: Game): string {
  const l = g.level, p = g.player;
  const mons = l.monsters.map((m) => `${m.uid}:${m.hp}/${m.maxHp}:${m.tx},${m.ty}:${[...m.status.keys()].sort().join("+")}:${m.team}:${[...m.marks.keys()].join("+")}`).join("|");
  return [mons, `${Math.floor(p.px)},${Math.floor(p.py)}`, [...p.status.keys()].filter((k) => k !== "casting").sort().join("+"), [...p.marks.entries()].join("+"),
    l.clouds.size, l.markers.size, g.ongoing.length, p.hp, p.maxHp, p.mp, l.feat.reduce((a, f, i) => a + f * (i % 97), 0)].join("#");
}

let bad = 0;
const results: string[] = [];
for (const id of ids) {
  resetIdentification();
  const p = new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER);
  for (const s of Object.keys(p.skills)) p.skills[s as keyof typeof p.skills].level = 15;
  p.baseInt = 20;
  const g = new Game(p, planDungeon());
  const l = g.level;
  for (const m of [...l.monsters]) l.removeMonster(m);
  // An open 9x9 area, with a rock wall two squares to the east for wall spells.
  const spot = l.randomFloor((x, y) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (l.get(x + dx, y + dy) !== F.FLOOR) return false; return true; });
  const [sx, sy] = spot ?? [40, 35];
  if (!spot) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) l.set(sx + dx, sy + dy, F.FLOOR);
  p.px = sx + 0.5; p.py = sy + 0.5;
  if (id === "SPELL_PASSWALL") { l.set(sx + 1, sy, F.ROCK); l.set(sx + 2, sy, F.ROCK); }
  if (id === "SPELL_PICK_LOCK") { l.set(sx + 2, sy, F.SEALED_DOOR); (l.locks ??= new Map()).set(l.idx(sx + 2, sy), { kind: "vault" }); }
  // Situational spells get what they need: a wall nearby, an item to fetch, a construct to temper.
  if (id === "SPELL_SPIKE_LAUNCHER") l.set(sx - 1, sy, F.ROCK);
  if (id === "SPELL_LRD") for (let x = sx - 4; x <= sx + 4; x++) l.set(x, sy - 5, F.STONE);
  if (id === "SPELL_APPORTATION") l.dropItem({ uid: 99998, cls: "gold", sub: "gold", quantity: 20, plus: 0 }, sx - 1, sy - 3);
  p.recalc();
  p.hp = p.maxHp = 999;
  p.mp = p.maxMp = 99;
  p.spells = [id];
  if (id === "SPELL_AWAKEN_ARMOUR") p.equip.body = { uid: 99999, cls: "armour", sub: "ARM_PLATE_ARMOUR", quantity: 1, plus: 0 };
  const sp = DATA.spells[id];
  const orc = DATA.monsterByName.get("orc")!;
  const place = (x: number, y: number) => { const m = spawnMonster(l, orc, x, y, 3)!; m.state = "hunt"; m.team = "hostile"; g.seen.add(m.uid); return m; };
  const adj = place(sx, sy - 1);
  const mid = place(sx - 1, sy - 3);
  place(sx + 1, sy - 3);
  if (id === "SPELL_PUTREFACTION") mid.hp = Math.floor(mid.maxHp / 3);
  if (id === "SPELL_PERCUSSIVE_TEMPERING") g.summonAt(sx + 1, sy - 1, "player", DATA.monsterByName.get("blazeheart golem")!, 30);
  if (id === "SPELL_LRD") { l.removeMonster(mid); l.removeMonster(adj); }
  if (id === "SPELL_VIOLENT_UNRAVELLING") mid.status.set("hasted", 10);
  const close = sp.maxRange >= 0 && sp.maxRange <= 1 || ["SPELL_SIMULACRUM", "SPELL_SURPRISING_CROCODILE", "SPELL_PILEDRIVER", "SPELL_STICKY_FLAME"].includes(id);
  const target = close ? adj : mid;
  let [dx, dy] = [target.px - p.px, target.py - p.py];
  if (id === "SPELL_PASSWALL") { dx = 1; dy = 0; }
  const d = Math.hypot(dx, dy) || 1;
  p.yaw = Math.atan2(-dx / d, -dy / d);
  g.updateAim(p.yaw);
  g.updateVisibility();
  for (const m of l.monsters) g.seen.add(m.uid);
  const before = snapshot(g);
  const msgs0 = g.messages.length;
  const projectiles0 = g.projectiles.length;
  let ok = false;
  let err = "";
  try {
    ok = castSpellEffect({ g, caster: p, spell: sp, power: Math.max(50, spellPower(p, id)), target, dirX: dx / d, dirY: dy / d });
    g.actSerial++;
    const spawned = g.projectiles.length > projectiles0;
    for (let t = 0; t < 8 / TURN_SECONDS * 0.4 * 6; t++) g.update(TURN_SECONDS / 2);
    const after = snapshot(g);
    const changed = after !== before || spawned;
    const newMsgs = g.messages.slice(msgs0).map((m) => m.text);
    if (!ok || !changed) bad++;
    results.push(`${ok && changed ? "ok  " : "BAD "} ${id.replace("SPELL_", "").padEnd(28)} ${ok ? "" : "(returned false) "}${changed ? "" : "(no effect) "}${newMsgs.slice(0, 3).join(" / ").slice(0, 150)}`);
  } catch (e) {
    bad++;
    err = (e as Error).stack?.split("\n").slice(0, 3).join(" ") ?? String(e);
    results.push(`ERR  ${id.replace("SPELL_", "").padEnd(28)} ${err}`);
  }
}
console.log(results.join("\n"));
console.log(`\n${ids.length - bad}/${ids.length} spells OK`);
