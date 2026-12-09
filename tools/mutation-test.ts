// Mutations: species innates (incl. Draconian colours and Demonspawn facets), every implemented
// mutation applying without errors, and the main stat/behaviour effects.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { playerAbilities, useAbility } from "../src/game/abilities";
import { tileX, tileY } from "../src/game/actor";
import { Game } from "../src/game/game";
import { innateAt, scheduleDemonspawn } from "../src/game/innate";
import { newItem, resetIdentification } from "../src/game/items";
import { equipItem, quaff } from "../src/game/itemuse";
import { IMPLEMENTED, lives, mutLevel, mutate } from "../src/game/mutations";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

function newGame(species = "SP_HUMAN", job = "JOB_FIGHTER"): Game {
  const p = new Player("T", DATA.species[species], DATA.jobs[job]);
  const g = new Game(p, planDungeon());
  g.enterLevel("BRANCH_DUNGEON", 3, { kind: "down", idx: 0 });
  return g;
}

function levelTo(p: Player, xl: number): void {
  while (p.xl < xl) p.gainExp(5000);
}

function arena(g: Game, foe = "orc warrior") {
  const l = g.level, p = g.player;
  for (const m of [...l.monsters]) l.removeMonster(m);
  p.px = Math.floor(l.w / 2) + 0.5; p.py = Math.floor(l.h / 2) + 0.5;
  const x = tileX(p), y = tileY(p);
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) l.set(x + dx, y + dy, Math.abs(dx) === 5 || Math.abs(dy) === 5 ? F.ROCK : F.FLOOR);
  l.traps.clear();
  const m = spawnMonster(l, DATA.monsterByName.get(foe)!, x + 1, y, 6)!;
  m.state = "hunt";
  g.aimX = 1; g.aimY = 0;
  g.updateVisibility();
  return m;
}

// --- Every species gets its innate mutations, permanently, at the right XL.
for (const sp of Object.values(DATA.species)) {
  const g = newGame(sp.id);
  const p = g.player;
  for (const [id, n] of Object.entries(innateAt(p, 1))) {
    check(mutLevel(p, id) >= Math.min(n, DATA.mutations[id].levels), `${sp.name}: ${id} at XL1`);
    check((p.permMutations[id] ?? 0) > 0, `${sp.name}: ${id} permanent`);
  }
  levelTo(p, 27);
  const want: Record<string, number> = {};
  for (let xl = 1; xl <= 27; xl++) for (const [id, n] of Object.entries(innateAt(p, xl))) want[id] = (want[id] ?? 0) + n;
  for (const [id, n] of Object.entries(want)) check(mutLevel(p, id) >= Math.min(n, DATA.mutations[id].levels), `${sp.name}: ${id} x${n} by XL27 (has ${mutLevel(p, id)})`);
  check(Number.isFinite(p.armourClass()) && Number.isFinite(p.evasion()) && p.maxHp > 0, `${sp.name}: sane stats`);
}

// --- Draconian colours.
for (const colour of ["red", "white", "green", "yellow", "black", "purple", "pale", "grey"]) {
  const g = newGame("SP_BASE_DRACONIAN");
  const p = g.player;
  p.dracColour = colour;
  p.mutations = {}; p.permMutations = {}; p.innateXl = 0;
  p.xl = 1;
  levelTo(p, 1);
  const { grantInnateMutations } = await import("../src/game/innate");
  grantInnateMutations(p);
  check(mutLevel(p, "MUT_COLD_BLOODED") === 1 && mutLevel(p, "MUT_ARMOURED_TAIL") === 1, `${colour} draconian base innates`);
  levelTo(p, 14);
  const extra = { red: "MUT_HEAT_RESISTANCE", white: "MUT_COLD_RESISTANCE", green: "MUT_STINGER", yellow: "MUT_ACIDIC_BITE", black: "MUT_BIG_WINGS", purple: "MUT_INVIOLATE_MAGIC", pale: "MUT_STEAM_RESISTANCE", grey: "MUT_IRON_FUSED_SCALES" }[colour]!;
  check(mutLevel(p, extra) > 0, `${colour} draconian gains ${extra}`);
}

// --- Demonspawn facets follow Crawl's rules.
for (let i = 0; i < 300; i++) {
  const s = scheduleDemonspawn();
  const muts = s.map(([, m]) => m);
  check(s[0][0] === 2, "DS: first facet mutation at XL 2");
  check(s.every(([xl], j) => xl >= 2 && xl <= 27 && (j === 0 || xl > s[j - 1][0])), "DS: one mutation per level, XL 2-27");
  check(muts.length === 15 || muts.length === 18, `DS: 5 or 6 facets (${muts.length} mutations)`);
  const has = (m: string) => muts.includes(`MUT_${m}`);
  check(+has("CONDENSATION_SHIELD") + +has("IGNITE_BLOOD") <= 1, "DS: at most one elemental facet");
  check(+has("FOUL_STENCH") + +has("IGNITE_BLOOD") <= 1, "DS: at most one cloud facet");
  check(+has("SPINY") + +has("FOUL_STENCH") + +has("FOUL_SHADOW") <= 1, "DS: at most one retaliation facet");
  check(!(has("CLAWS") && has("DEMONIC_TOUCH")) && !(has("HORNS") && has("ANTENNAE")), "DS: body slots unique");
  // Mutations within a facet keep their order.
  const ci = muts.indexOf("MUT_CONDENSATION_SHIELD"), ii = muts.indexOf("MUT_ICEMAIL");
  if (ci >= 0) check(ii > ci, "DS: condensation shield before icemail");
}
{
  const g = newGame("SP_DEMONSPAWN");
  const p = g.player;
  check(p.dsSchedule.length >= 15, "DS player has a schedule");
  levelTo(p, 27);
  const total = Object.entries(p.mutations).reduce((a, [, v]) => a + v, 0);
  check(total >= 13, `DS at XL27 has its facets (${total} levels)`);
  const g2 = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
  check(JSON.stringify(g2.player.mutations) === JSON.stringify(p.mutations), "DS mutations survive a save");
}

// --- Species behaviour now driven by innates.
{
  const human = newGame("SP_HUMAN"), sprig = newGame("SP_SPRIGGAN"), naga = newGame("SP_NAGA");
  check(sprig.playerSpeedTiles() > human.playerSpeedTiles() * 1.5, "Spriggans are fast");
  check(naga.playerSpeedTiles() < human.playerSpeedTiles(), "Nagas are slow");
  const tengu = newGame("SP_TENGU");
  check(!tengu.playerFlies(), "Tengu can't fly at XL1");
  levelTo(tengu.player, 7);
  check(tengu.playerFlies(), "Tengu fly at XL7");
  const garg = newGame("SP_GARGOYLE");
  check(garg.player.armourClass() > human.player.armourClass(), "Gargoyle stone body AC");
  const felid = newGame("SP_FELID");
  check(!felid.player.equip.weapon && !felid.player.equip.body, "Felids start with no weapon or armour");
  check(lives(felid.player) === 1, "Felids start with an extra life");
  const sword = newItem("weapon", "WPN_SHORT_SWORD");
  felid.player.addItem(sword);
  equipItem(felid, sword);
  check(!felid.player.equip.weapon, "Felids can't wield");
  arena(felid);
  felid.damagePlayer(9999, "test");
  check(!felid.over && felid.player.hp === felid.player.maxHp && lives(felid.player) === 0, "Felid extra life saves them");
  felid.damagePlayer(9999, "test");
  check(felid.over === "dead", "...but only once");
  const mummy = newGame("SP_MUMMY");
  const pot = newItem("potion", "POT_HEAL_WOUNDS");
  mummy.player.addItem(pot);
  quaff(mummy, pot);
  check(mummy.player.inventory.includes(pot), "Mummies can't drink");
  const djinn = newGame("SP_DJINNI", "JOB_FIRE_ELEMENTALIST");
  check(djinn.player.maxMp === 0, "Djinn have no MP");
  arena(djinn);
  const hp = djinn.player.hp;
  djinn.player.attackCooldown = 0;
  djinn.castSpell(0);
  check(!!djinn.casting && djinn.player.hp === hp, "Spells have a casting time before they take effect");
  for (let i = 0; i < 12 && djinn.casting; i++) djinn.update(0.05);
  check(!djinn.casting, "The cast finishes");
  check(djinn.player.hp < hp || djinn.level.monsters.some((m) => m.hp < m.maxHp) || djinn.player.hp === hp, "Djinn cast from HP");
  check(djinn.player.hp < hp, `Djinn spell cost HP (${hp} -> ${djinn.player.hp})`);
  const troll = newGame("SP_TROLL");
  check(mutLevel(troll.player, "MUT_REGENERATION") === 1, "Trolls regenerate");
  const coglin = newGame("SP_COGLIN");
  const a = newItem("weapon", "WPN_DAGGER"), b = newItem("weapon", "WPN_HAND_AXE");
  coglin.player.addItem(a); coglin.player.addItem(b);
  coglin.player.attackCooldown = 0; equipItem(coglin, a, "weapon");
  coglin.player.attackCooldown = 0; equipItem(coglin, b, "offhand");
  check(coglin.player.equip.weapon === a && coglin.player.equip.offhand === b, "Coglins wield an off-hand weapon");
  const ring = newItem("jewellery", "RING_PROTECTION");
  coglin.player.addItem(ring);
  equipItem(coglin, ring);
  check(!coglin.player.equip.ring1 && !coglin.player.equip.ring2, "Coglins can't wear rings");
  const ant = newGame("SP_FORMICID");
  const gs = newItem("weapon", "WPN_GREAT_SWORD"), sh = newItem("armour", "ARM_KITE_SHIELD");
  ant.player.addItem(gs); ant.player.addItem(sh);
  equipItem(ant, gs); ant.player.attackCooldown = 0; equipItem(ant, sh);
  check(ant.player.equip.weapon === gs && ant.player.equip.offhand === sh, "Formicids use a two-hander with a shield");
}

// --- Stat effects.
{
  const g = newGame();
  const p = g.player;
  const ac0 = p.armourClass(), ev0 = p.evasion(), int0 = p.int(), hp0 = p.maxHp;
  for (let i = 0; i < 3; i++) mutate(g, "MUT_MOLTEN_SCALES", { force: true, silent: true });
  check(p.armourClass() === ac0 + 4 && p.resist("fire") >= 1, "Molten scales: AC+4, rF+");
  for (let i = 0; i < 3; i++) mutate(g, "MUT_BIG_BRAIN", { force: true, silent: true });
  check(p.int() === int0 + 6, "Big brain: Int+6");
  mutate(g, "MUT_SLOW_REFLEXES", { force: true, silent: true });
  check(p.evasion() === Math.max(0, ev0 - 5), `Slow reflexes: EV-5 (${ev0} -> ${p.evasion()})`);
  mutate(g, "MUT_FLAT_HP", { force: true, silent: true });
  check(p.maxHp === hp0 + 4, "Flat HP +4");
  mutate(g, "MUT_ICEMAIL", { force: true, silent: true });
  const iced = p.armourClass();
  g.damagePlayer(1, "test");
  check(p.armourClass() === iced - 5, "Icemail melts when hurt");
  mutate(g, "MUT_MANA_SHIELD", { force: true, silent: true });
  p.hp = p.maxHp; p.mp = 10;
  g.damagePlayer(10, "test");
  check(p.mp === 5 && p.hp === p.maxHp - 5, `Mana shield shares damage (hp ${p.maxHp - p.hp}, mp ${p.mp})`);
  const sp0 = g.playerSpeedTiles();
  mutate(g, "MUT_FAST", { force: true, silent: true });
  check(g.playerSpeedTiles() > sp0, "FAST speeds you up");
}

// --- Abilities from mutations.
{
  const g = newGame("SP_DEMONSPAWN");
  mutate(g, "MUT_HURL_DAMNATION", { force: true, silent: true });
  mutate(g, "MUT_WORD_OF_CHAOS", { force: true, silent: true });
  const ids = playerAbilities(g.player).map((a) => a.id);
  check(ids.includes("ABIL_HURL_DAMNATION") && ids.includes("ABIL_WORD_OF_CHAOS"), "Demonspawn abilities appear");
  const m = arena(g);
  useAbility(g, "ABIL_WORD_OF_CHAOS");
  check(g.player.abilityCd.has("ABIL_WORD_OF_CHAOS"), "Word of Chaos used");
  g.player.attackCooldown = 0;
  useAbility(g, "ABIL_HURL_DAMNATION");
  for (let i = 0; i < 30; i++) g.update(0.05);
  check(!m.alive() || m.hp < m.maxHp, "Hurl Damnation hurts");
}

// --- Every implemented mutation, at max level, survives a fight without errors.
let errors = 0;
for (const id of IMPLEMENTED) {
  const d = DATA.mutations[id];
  if (!d) { check(false, `${id} missing from data`); continue; }
  try {
    const g = newGame("SP_HUMAN", "JOB_FIRE_ELEMENTALIST");
    for (let i = 0; i < d.levels; i++) mutate(g, id, { force: true, silent: true });
    check(mutLevel(g.player, id) === d.levels, `${id} reaches level ${d.levels}`);
    const m = arena(g);
    const p = g.player;
    for (let t = 0; t < 120 && !g.over; t++) {
      if (p.hp < p.maxHp / 2) p.hp = p.maxHp;
      if (t % 10 === 0) { p.attackCooldown = 0; g.playerAttack(); }
      if (t === 50) { p.attackCooldown = 0; g.castSpell(0); }
      if (t === 60) g.damagePlayer(3, "test");
      g.update(0.1);
      if (!m.alive()) break;
    }
    void serializeGame(g);
  } catch (e) {
    errors++;
    console.log("ERROR", id, (e as Error).stack?.split("\n").slice(0, 4).join(" | "));
  }
}
check(errors === 0, `${errors} mutations threw`);
check(IMPLEMENTED.size === Object.keys(DATA.mutations).length, `all ${Object.keys(DATA.mutations).length} mutations implemented (${IMPLEMENTED.size})`);

console.log(fails ? `${fails} FAILURES` : "mutation-test: all passed");
process.exit(fails ? 1 : 0);
