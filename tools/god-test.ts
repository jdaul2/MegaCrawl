// Gods: altars, joining, piety (kills, exploration), conducts, every invocation of every god,
// wrath after abandoning, Xom, Hepliaklqana's ancestor, Ru's sacrifices and save round-trips.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { ABILITIES, playerAbilities, useAbility } from "../src/game/abilities";
import { tileX, tileY } from "../src/game/actor";
import { Game } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { GODS, RU_SAC_TILES, findAncestor, gainPiety, joinGod, religionOnExplore, templeGods } from "../src/game/religion";
import { deserializeGame, serializeGame } from "../src/game/save";
import { enterAbyss } from "../src/dungeon/special";
import { addStatus } from "../src/game/actor";
import { beoghTurn, ruNewOffers } from "../src/game/religion_ext";
import { mutLevel, mutate } from "../src/game/mutations";
import { equipItem, quaff, unequipItem } from "../src/game/itemuse";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

function beoghOnPietyTest(g: Game): void {
  g.player.faith.piety = Math.min(150, g.player.faith.piety);
  gainPiety(g, 5);
}

function newGame(job = "JOB_FIGHTER", species = "SP_HUMAN"): Game {
  const p = new Player("T", DATA.species[species], DATA.jobs[job]);
  const g = new Game(p, planDungeon());
  g.enterLevel("BRANCH_DUNGEON", 5, { kind: "down", idx: 0 });
  return g;
}

/** Clear the area around the player and put a fresh hostile in front of them. */
function arena(g: Game, foe = "orc warrior"): void {
  const l = g.level, p = g.player;
  for (const m of [...l.monsters]) if (!m.marks.get("ancestor") && !(m.marks.get("apostle") && m.team === "player")) l.removeMonster(m);
  // Invocations can leave you anywhere (leaps, teleports): build the arena away from the map edge.
  if (tileX(p) < 7 || tileY(p) < 7 || tileX(p) > l.w - 8 || tileY(p) > l.h - 8) { p.px = Math.floor(l.w / 2) + 0.5; p.py = Math.floor(l.h / 2) + 0.5; }
  const x = tileX(p), y = tileY(p);
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const cx = x + dx, cy = y + dy;
    if (cx <= 0 || cy <= 0 || cx >= l.w - 1 || cy >= l.h - 1) continue;
    l.set(cx, cy, Math.abs(dx) === 4 || Math.abs(dy) === 4 ? F.ROCK : F.FLOOR);
  }
  l.traps.clear();
  const at = l.monsterAt(x + 2, y) ? g.freeSpotNear(x + 2, y, 2, true) : [x + 2, y];
  const m = at && spawnMonster(l, DATA.monsterByName.get(foe)!, at[0], at[1], 8);
  if (!m) throw new Error(`arena: couldn't place ${foe}`);
  m.state = "hunt";
  g.aimX = 1; g.aimY = 0;
  g.updateVisibility();
}

// --- Altars
{
  const g = newGame();
  g.enterLevel("BRANCH_TEMPLE", 1, { kind: "branchDown" });
  const gods = [...g.level.altars.values()];
  check(g.level.altars.size === templeGods().length, `Temple has an altar for each of the ${templeGods().length} temple gods (got ${g.level.altars.size})`);
  check(new Set(gods).size === gods.length, "Temple altars are all different gods");
  let altars = 0, untyped = 0;
  for (let d = 1; d <= 12; d++) {
    g.enterLevel("BRANCH_DUNGEON", d, { kind: "down", idx: 0 });
    for (let i = 0; i < g.level.feat.length; i++) if (g.level.feat[i] === F.ALTAR) { altars++; if (!g.level.altars.has(i)) untyped++; }
  }
  check(untyped === 0, "every dungeon altar has a god");
  console.log(`altars: temple has ${gods.length} of ${templeGods().length} gods; ${altars} altars on D:1-12`);
}

// --- Joining, refusals, starting piety
{
  const g = newGame();
  check(joinGod(g, "Trog"), "can join Trog");
  check(g.player.god === "Trog" && g.player.faith.piety === 15, "joining sets god and 15 piety");
  const und = newGame("JOB_FIGHTER", "SP_MUMMY");
  check(!joinGod(und, "the Shining One"), "the Shining One refuses mummies");
  check(!joinGod(g, "Gozag"), "Gozag demands a fee");
  g.player.gold = 99999;
  check(joinGod(g, "Gozag") && (g.player.faith.penance.Trog ?? 0) > 0, "switching gods leaves penance with the old one");
  const zealot = new Player("Z", DATA.species.SP_HUMAN, DATA.jobs.JOB_BERSERKER);
  check(zealot.god === "Trog" && zealot.rank() >= 1, "Berserkers start worshipping Trog");
}

// --- Piety from kills, and Trog's conduct
{
  const g = newGame();
  joinGod(g, "Okawaru");
  const p = g.player;
  for (let i = 0; i < 40; i++) {
    arena(g, "orc warrior");
    const m = g.level.monsters.find((x) => x.team === "hostile")!;
    g.killMonster(m, p, "melee");
  }
  check(p.faith.piety > 30, `kills raise Okawaru's piety (got ${p.faith.piety})`);
  const g2 = newGame("JOB_CONJURER");
  joinGod(g2, "Trog");
  g2.player.faith.piety = 100;
  g2.player.mp = g2.player.maxMp;
  arena(g2);
  g2.castSpell(0);
  for (let i = 0; i < 12; i++) g2.update(0.05);
  check(g2.player.faith.piety < 100, "Trog takes piety for spellcasting");
}

// --- Piety from exploration
{
  const g = newGame();
  joinGod(g, "Nemelex Xobeh");
  const before = g.player.faith.piety;
  religionOnExplore(g, 2000);
  check(g.player.faith.piety > before + 10, `exploring pleases Nemelex (${before} -> ${g.player.faith.piety})`);
}

// --- Every invocation of every god
const used = new Set<string>();
const failedUse: string[] = [];
for (const d of GODS) {
  const g = newGame(d.name === "Sif Muna" || d.name === "Vehumet" ? "JOB_CONJURER" : "JOB_FIGHTER");
  const p = g.player;
  p.gold = 99999;
  check(joinGod(g, d.name), `join ${d.name}`);
  p.xl = 18;
  p.recalc();
  p.hp = p.maxHp;
  if (!p.equip.weapon) { const w = newItem("weapon", "WPN_LONG_SWORD"); p.addItem(w, true); p.equip.weapon = w; }
  g.hooks.choose = (_t, opts, cb) => cb(opts[0]?.value);
  for (const a of ABILITIES.filter((x) => x.god === d.name)) {
    p.faith.piety = 200;
    p.faith.sacProgress = RU_SAC_TILES;
    p.faith.decks = { escape: 5, destruction: 5, summoning: 5 };
    p.faith.once = p.faith.once.filter((k) => !k.startsWith(d.name));
    p.abilityCd.clear();
    p.attackCooldown = 0;
    p.status.delete("time_step");
    p.status.delete("paralysed");
    // A previous invocation (Corrupt, Unearth Wretches...) may have got you killed.
    g.over = null;
    p.hp = p.maxHp - 10;
    // Beogh's challengers need room to appear (and D:6 or deeper).
    if (d.name === "Beogh" && a.id !== "INV_BEOGH_SMITE" && a.id !== "INV_BEOGH_GIFT") {
      if (!p.faith.apostles.length || a.id === "INV_BEOGH_RECRUIT_APOSTLE") {
        for (let t = 0; t < 6 && !g.level.monsters.some((m) => m.marks.get("challenger")); t++) {
          g.levels.delete("BRANCH_DUNGEON:9");
          g.enterLevel("BRANCH_DUNGEON", 9, { kind: "down", idx: t % 3 });
          for (const m of [...g.level.monsters]) g.level.removeMonster(m);
          p.faith.challengeProgress = 9999;
          p.status.delete("beogh_challenge");
          p.status.delete("beogh_recruit");
          p.hp = p.maxHp;
          beoghTurn(g);
        }
        const ch = g.level.monsters.find((m) => m.marks.get("challenger"));
        if (ch) g.damageMonster(ch, 9999, p, "test");
        if (a.id !== "INV_BEOGH_RECRUIT_APOSTLE") { useAbility(g, "INV_BEOGH_RECRUIT_APOSTLE"); p.abilityCd.clear(); p.attackCooldown = 0; }
      }
    }
    if (a.id !== "INV_BEOGH_RECRUIT_APOSTLE") arena(g, "orc warrior");
    // A wall to jump off, and an undead servant to recall from elsewhere.
    g.level.set(tileX(p) - 1, tileY(p), F.ROCK);
    if (d.name === "Yredelemnul") {
      const z = g.summonAt(tileX(p) - 2, tileY(p) + 2, "player", DATA.monsterByName.get("zombie")!, 0, 2);
      if (z) { z.summonedFor = 0; z.marks.set("yred", 1); }
    }
    if (d.name === "Hepliaklqana" && !findAncestor(g)) {
      p.marks.set("anc_wait", 1);
      for (let i = 0; i < 4; i++) g.update(0.1 * 4);
    }
    // Depart the Abyss only works in the Abyss.
    if (a.id === "INV_LUGONU_EXIT_ABYSS") { enterAbyss(g, "Test."); arena(g, "orc warrior"); }
    // Invocations that need something to work on.
    if (a.id === "INV_OKAWARU_DUEL") arena(g, "fire giant");
    if (a.id === "INV_ASHENZARI_CURSE") p.faith.curseOffer = ["melee", "self"];
    if (a.id.startsWith("INV_RU_SACRIFICE") || a.id === "INV_RU_REJECT_SACRIFICES") ruNewOffers(p);
    if (a.id === "INV_BEOGH_GIFT") addStatus(p, "beogh_vengeance", 60);
    if (a.id === "INV_BEOGH_RECALL") for (const m of g.level.monsters) if (m.marks.get("apostle")) g.moveActorTo(m, tileX(p) + 3, tileY(p) + 3);
    if (!a.has(p)) { failedUse.push(`${a.id} (not available at 200 piety)`); continue; }
    try {
      useAbility(g, a.id);
    } catch (e) {
      fails++;
      console.log("FAIL", a.id, "threw", e);
      continue;
    }
    if (p.abilityCd.has(a.id)) used.add(a.id);
    else { failedUse.push(a.id); if (process.env.DEBUG) console.log(a.id, p.faith.apostles, g.level.monsters.filter((m) => m.team === "player").map((m) => m.name(true)), g.messages.slice(-4).map((m) => m.text)); }
    // Let the effects play out.
    try { for (let i = 0; i < 30; i++) g.update(0.1); } catch (e) { fails++; console.log("FAIL", a.id, "update threw", e); }
  }
  // A few minutes of game time with the god's passives running.
  try {
    p.status.delete("time_step");
    for (let i = 0; i < 600 && !g.over; i++) { if (i % 100 === 0) arena(g, "goblin"); g.update(0.1); }
  } catch (e) { fails++; console.log("FAIL", d.name, "passives threw", e); }
}
const invocations = ABILITIES.filter((a) => a.god);
console.log(`invocations: ${used.size}/${invocations.length} took effect in a test arena`);
if (failedUse.length) console.log("  did not take effect:", failedUse.join(", "));
check(used.size === invocations.length, "every invocation works in the test arena");

// --- Rank-gated abilities appear and disappear with piety
{
  const g = newGame();
  joinGod(g, "Trog");
  const p = g.player;
  p.faith.piety = 10;
  const low = playerAbilities(p).map((a) => a.id);
  p.faith.piety = 200;
  const high = playerAbilities(p).map((a) => a.id);
  check(low.includes("INV_TROG_BERSERK") && !low.includes("INV_TROG_BROTHERS_IN_ARMS"), "low piety: only Berserk");
  check(high.includes("INV_TROG_BROTHERS_IN_ARMS"), "high piety: Brothers in Arms");
}

// --- Wrath after abandoning
{
  const g = newGame();
  joinGod(g, "Makhleb");
  g.player.faith.piety = 120;
  joinGod(g, "Sif Muna");
  const p = g.player;
  check((p.faith.penance.Makhleb ?? 0) > 0, "abandoning Makhleb gives penance");
  p.faith.wrathT = 0;
  const before = g.level.monsters.filter((m) => m.team === "hostile").length;
  const hp = p.hp;
  for (let i = 0; i < 5; i++) g.update(0.1);
  check(g.level.monsters.filter((m) => m.team === "hostile").length > before || p.hp < hp, "Makhleb's wrath strikes");
}

// --- Xom acts on its own
{
  const g = newGame("JOB_CHAOS_KNIGHT");
  check(g.player.god === "Xom", "Chaos Knights worship Xom");
  g.player.faith.xomT = 0;
  const n = g.messages.length;
  for (let i = 0; i < 10; i++) g.update(0.1);
  check(g.messages.length > n, "Xom does something");
}

// --- Gifts
{
  const g = newGame();
  joinGod(g, "Trog");
  g.player.faith.piety = 150;
  g.player.faith.giftTimer = 0;
  const items = g.level.items.length;
  for (let i = 0; i < 5; i++) g.update(0.1);
  check(g.level.items.length > items, "Trog gifts a weapon at high piety");
}

// --- Save round-trip keeps religion and the ancestor
{
  const g = newGame();
  joinGod(g, "Hepliaklqana");
  for (let i = 0; i < 20; i++) g.update(0.1);
  const anc = findAncestor(g);
  check(!!anc, "Hepliaklqana's ancestor manifests");
  const g2 = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
  check(g2.player.god === "Hepliaklqana" && g2.player.faith.piety === g.player.faith.piety, "save keeps god and piety");
  check(!!findAncestor(g2), "save keeps the ancestor");
  check(g2.level.altars instanceof Map, "save keeps altar gods");
}

// --- Mutations: potions, Jiyva, effects on stats.
{
  const g = newGame();
  const p = g.player;
  const ac = p.armourClass(), str = p.str();
  mutate(g, "MUT_TOUGH_SKIN");
  mutate(g, "MUT_STRONG");
  check(p.armourClass() === ac + 1 && p.str() === str + 4, "tough skin and strength mutations change AC and Str");
  const before = JSON.stringify(p.mutations);
  for (let i = 0; i < 8; i++) { const pot = newItem("potion", "POT_MUTATION"); p.addItem(pot, true); p.attackCooldown = 0; quaff(g, pot); }
  check(JSON.stringify(p.mutations) !== before, "potions of mutation change your mutations");
  joinGod(g, "Jiyva");
  p.faith.piety = 120;
  p.faith.giftTimer = 0;
  const n0 = Object.values(p.mutations).reduce((a, b) => a + b, 0);
  for (let i = 0; i < 5; i++) g.update(0.1);
  check(Object.values(p.mutations).reduce((a, b) => a + b, 0) !== n0 || Object.keys(p.mutations).some((m) => DATA.mutations[m].flags.includes("jiyva")), "Jiyva alters your body");
}

// --- Ru: sacrifices are permanent mutations.
{
  const g = newGame();
  const p = g.player;
  joinGod(g, "Ru");
  check(p.faith.ruOffers.length === 3, "Ru offers three sacrifices on joining");
  g.hooks.choose = (_t, opts, cb) => cb(opts.find((o) => o.value === "stealth")?.value ?? opts[0].value);
  p.faith.ruOffers = ["stealth", "health", "eye"];
  const piety = p.faith.piety;
  useAbility(g, "INV_RU_SACRIFICE_HEALTH");
  check(mutLevel(p, "MUT_NO_STEALTH") === 1 && p.permMutations.MUT_NO_STEALTH === 1 && p.stealth() <= 10, "sacrificing stealth removes it permanently");
  check(p.faith.piety > piety && p.faith.ruOffers.length === 0, "the sacrifice is repaid in piety");
}

// --- Ashenzari: cursed items can't be removed and raise piety.
{
  const g = newGame();
  const p = g.player;
  joinGod(g, "Ashenzari");
  const w = newItem("weapon", "WPN_LONG_SWORD");
  p.addItem(w, true);
  equipItem(g, w);
  p.skills.long_blades.points = 2000;
  p.recalcSkill("long_blades");
  const sk = p.skill("long_blades");
  p.faith.curseOffer = ["melee", "self"];
  p.attackCooldown = 0;
  g.hooks.choose = (_t, opts, cb) => cb(opts.find((o) => o.value === String(w.uid))?.value ?? opts[0].value);
  useAbility(g, "INV_ASHENZARI_CURSE");
  check(!!w.cursed && p.faith.piety > 2, `cursing your weapon binds it and raises piety (${p.faith.piety})`);
  check(p.skill("long_blades") > sk, `the curse boosts your weapon skill (${sk.toFixed(1)} -> ${p.skill("long_blades").toFixed(1)})`);
  unequipItem(g, w);
  check(p.equip.weapon === w, "a cursed weapon can't be unwielded");
  const other = newItem("weapon", "WPN_DAGGER");
  p.addItem(other, true);
  equipItem(g, other);
  check(p.equip.weapon === w, "a cursed weapon can't be swapped out");
}

// --- Beogh: challenges, recruits, vengeance.
{
  const g = newGame();
  const p = g.player;
  check(joinGod(g, "Beogh"), "anyone can join Beogh in 0.34");
  g.enterLevel("BRANCH_DUNGEON", 8, { kind: "down", idx: 0 });
  for (const m of [...g.level.monsters]) g.level.removeMonster(m);
  p.faith.piety = 120;
  p.faith.challengeProgress = 100;
  beoghTurn(g);
  const ch = g.level.monsters.find((m) => m.marks.get("challenger"));
  check(!!ch, "Beogh sends an apostle to challenge you");
  if (ch) {
    g.damageMonster(ch, 9999, p, "test");
    check(ch.alive() && ch.team === "neutral", "the defeated apostle yields instead of dying");
    useAbility(g, "INV_BEOGH_RECRUIT_APOSTLE");
    check(ch.team === "player" && p.faith.apostles.length === 1, "the apostle can be recruited");
    g.killMonster(ch, null, "test");
    check(p.faith.apostles[0].revive > 0 && p.status.has("beogh_vengeance"), "a fallen apostle swears vengeance and will return");
    for (let i = 0; i < 200 && p.faith.apostles[0].revive > 0; i++) beoghOnPietyTest(g);
    check(g.level.monsters.some((m) => m.marks.get("apostle") && m.team === "player"), "the apostle returns as you gain piety");
  }
}

// --- Okawaru's arena and Makhleb's Crucible.
{
  const g = newGame();
  const p = g.player;
  joinGod(g, "Okawaru");
  p.xl = 10; p.recalc(); p.hp = p.maxHp;
  p.faith.piety = 150;
  arena(g, "fire giant");
  const home = g.level.key;
  const foe = g.level.monsters.find((m) => m.def.name === "fire giant")!;
  g.aimTarget = foe;
  useAbility(g, "INV_OKAWARU_DUEL");
  check(g.level.branch === "BRANCH_ARENA" && g.level.monsters.includes(foe), "the duel takes you and your foe to the arena");
  g.killMonster(foe, p, "test");
  for (let i = 0; i < 6; i++) g.update(0.1);
  check(g.level.key === home, "winning the duel returns you home");

  const g2 = newGame();
  const q = g2.player;
  joinGod(g2, "Makhleb");
  q.xl = 14; q.recalc();
  q.faith.piety = 200;
  useAbility(g2, "INV_MAKHLEB_VESSEL_OF_SLAUGHTER");
  q.status.set("slaughter", 0.01);
  q.status.set("hasted", 0.01);
  for (let i = 0; i < 3; i++) g2.update(0.1);
  check(g2.level.branch === "BRANCH_CRUCIBLE" && q.faith.crucibleDebt === 15, "the Vessel of Slaughter ends in the Crucible of Flesh");
  check(g2.level.monsters.some((m) => m.marks.get("crucible_victim")) && g2.level.monsters.some((m) => m.marks.get("crucible_demon")), "the Crucible holds victims and torturers");
  check(!g2.level.stairs.length, "no exit until the debt is paid");
  for (let i = 0; i < 40 && q.faith.crucibleDebt > 0; i++) {
    const v = g2.level.monsters.find((m) => m.marks.get("crucible_victim"));
    if (v) g2.killMonster(v, q, "test");
  }
  check(q.faith.crucibleDebt === 0 && g2.level.stairs.some((s) => s.feat === F.BRANCH_UP), "paying the debt opens an exit");
}

console.log(fails ? `${fails} FAILURES` : "god-test: all checks passed");
process.exit(fails ? 1 : 0);
