// The rules between players: who can harm whom, who learns from a kill, resting, teleporting, parties, private places and
// restocking; then crowds of bots in each mode. Usage: npx tsx tools/party-test.ts [bot seconds]
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { enterAbyss } from "../src/dungeon/special";
import { playerAbilities, useAbility } from "../src/game/abilities";
import { addStatus, friendly, hasStatus, hostileTo, tileX, tileY } from "../src/game/actor";
import { Game } from "../src/game/game";
import { ID, makeItem, newItem, resetIdentification } from "../src/game/items";
import { equipItem, evoke, quaff, read } from "../src/game/itemuse";
import { setAlight } from "../src/game/magic";
import { Monster } from "../src/game/monster";
import { Player } from "../src/game/player";
import { restock } from "../src/game/restock";
import { acceptInvite, inviteToParty, joinConvoy, leaveParty, startRecall, toggleRest } from "../src/game/social";
import { RULES, type Rules, World } from "../src/game/world";
import { pick } from "../src/rng";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };
resetIdentification();

const world = (mode: Rules["mode"]) => new World(planDungeon(), RULES[mode]);
const join = (w: World, name: string, sp = "SP_HUMAN", job = "JOB_FIGHTER") => new Game(new Player(name, DATA.species[sp], DATA.jobs[job], "WPN_FALCHION"), w);
const avatar = (w: World, g: Game) => w.seats.get(g)!.avatar;
/** An empty room with the players in a row. */
function arena(...gs: Game[]): void {
  const l = gs[0].level;
  for (let y = 18; y < 34; y++) for (let x = 18; x < 40; x++) { l.set(x, y, F.FLOOR); l.traps.delete(l.idx(x, y)); }
  for (const m of [...l.monsters]) if (!m.avatarOf) l.removeMonster(m);
  l.items = [];
  gs.forEach((g, i) => g.world.run(g, () => { g.moveActorTo(g.player, 22 + i, 26); g.player.yaw = -Math.PI / 2; g.updateVisibility(); g.updateAim(g.player.yaw); }));
}
function foe(g: Game, name: string, x: number, y: number): Monster {
  const m = new Monster(DATA.monsterByName.get(name)!, x, y);
  g.level.placeMonster(m, x, y);
  m.state = "hunt";
  g.world.run(g, () => g.updateVisibility());
  return m;
}
const steps = (w: World, secs: number, each?: () => void) => { for (let t = 0; t < secs - 1e-6; t += 0.05) { w.update(0.05); each?.(); } };
const swing = (g: Game, n = 60) => { for (let i = 0; i < n; i++) g.world.run(g, () => { g.updateVisibility(); g.updateAim(g.player.yaw); g.player.attackCooldown = 0; g.playerAttack(); }); };

// ---------------------------------------------------------------- enemies on the stairs
{
  const v = world("coop"), x = join(v, "Xan"), y = join(v, "Yul");
  const s = x.level.stairs.find((o) => o.feat === F.STAIRS_DOWN)!, old = x.level;
  for (const m of [...old.monsters]) if (!m.avatarOf) old.removeMonster(m);
  for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) if ((ox || oy) && old.inBounds(s.x + ox, s.y + oy)) { old.set(s.x + ox, s.y + oy, F.FLOOR); old.traps.delete(old.idx(s.x + ox, s.y + oy)); }
  v.run(x, () => x.moveActorTo(x.player, s.x, s.y));
  const at = (name: string, ox: number, oy: number, who = x) => { const m = foe(x, name, s.x + ox, s.y + oy); m.foeUid = who.player.uid; return m; };
  const orc = at("orc", 1, 0), far = at("orc", 2, 2), his = at("orc", -1, 0, y), asleep = at("orc", 0, 1), zombie = at("zombie", 0, -1), held = at("orc", 1, 1), called = at("orc", -1, -1), fled = at("orc", 1, -1);
  asleep.state = "asleep"; fled.state = "flee"; addStatus(held, "netted", 9); called.summonedFor = 20;
  v.run(x, () => x.useStairs());
  const l = x.level;
  check(l !== old && l.monsters.includes(orc) && !old.monsters.includes(orc) && l.monsterAt(orc.tx, orc.ty) === orc, "an enemy beside you follows you down the stairs");
  check(Math.hypot(orc.px - x.player.px, orc.py - x.player.py) < 9 && orc.state === "hunt" && x.messages.some((m) => /The orc follows you down the stairs!/.test(m.text)), "it arrives near you, still after you, and you are told");
  check([far, his, asleep, zombie, held, called, fled].every((m) => old.monsters.includes(m) && !l.monsters.includes(m)), "the others stay behind");
  for (const m of [...l.monsters, ...old.monsters]) if (m !== orc && !m.avatarOf) { l.removeMonster(m); old.removeMonster(m); }
  x.player.maxHp = x.player.hp = 5000;
  steps(v, 15);
  check(x.messages.some((m) => /orc.* you/.test(m.text) && !/follows/.test(m.text)), "and attacks");
  /** The orc beside Xan, and after them. */
  const beside = () => {
    const n = v.run(x, () => x.freeSpotNear(tileX(x.player), tileY(x.player), 1, true))!;
    x.level.moveMonster(orc, n[0], n[1]);
    orc.moveT = 1; orc.state = "hunt"; orc.foeUid = x.player.uid;
  };
  const up = l.stairs.find((o) => o.feat === F.STAIRS_UP && o.idx === s.idx)!;
  v.run(x, () => x.moveActorTo(x.player, up.x, up.y));
  beside();
  v.run(x, () => x.useStairs());
  check(x.level === old && old.monsters.filter((m) => m === orc).length === 1 && !l.monsters.includes(orc), "and up again");
  beside();
  v.run(x, () => x.enterLevel("BRANCH_DUNGEON", 2, { kind: "shaft" }));
  check(x.level === l && old.monsters.includes(orc), "nobody follows you down a shaft");
  v.run(x, () => x.enterLevel("BRANCH_DUNGEON", 1, { kind: "up", idx: s.idx }));
  beside();
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (ox || oy) l.set(up.x + ox, up.y + oy, F.ROCK);
  v.run(x, () => x.useStairs());
  check(x.level === l && old.monsters.includes(orc) && old.monsterAt(orc.tx, orc.ty) === orc, "without room it stays where it was");
}

// ---------------------------------------------------------------- co-op: no friendly fire
{
  const w = world("coop"), a = join(w, "Ann"), b = join(w, "Bob"), c = join(w, "Cas");
  arena(a, b);
  const A = avatar(w, a), B = avatar(w, b);
  w.run(a, () => {
    check(!a.level.monsters.includes(A) && a.level.monsters.includes(B), "you aren't among the monsters in your own view, others are");
    check(friendly(a.player, B) && !hostileTo(a.player, B) && a.findTarget(3, 0.5) === null, "co-op players aren't targets");
    check(B.hp === b.player.hp && B.name() === "Bob" && B.px === b.player.px, "avatars show the player");
    a.explodeAt(b.player.px + 1, b.player.py, a.player, { n: 10, s: 10 }, "BEAM_FIRE", 1, "test blast", undefined);
    a.damageMonster(B, 50, a.player, "melee");
    a.poison(B, 10, a.player);
    addStatus(B, "slowed", 5);
    addStatus(B, "hasted", 5);
    a.applyEnchantment(a.player, B, "BEAM_PARALYSIS", 2000);
  });
  check(b.player.hp === b.player.maxHp && !hasStatus(b.player, "slowed") && !hasStatus(b.player, "poison") && !hasStatus(b.player, "paralysed"), "no friendly fire in co-op");
  check(hasStatus(b.player, "hasted"), "allies can help each other");
  b.player.status.clear();
  // a monster can fight either of them, and whoever is hit is told so
  const orc = foe(b, "orc warrior", 24, 26);
  b.player.maxHp = b.player.hp = 5000;
  let least = 5000;
  steps(w, 12, () => { least = Math.min(least, b.player.hp); });
  check(least < 5000 && b.messages.some((m) => /orc warrior .*you/.test(m.text)), "a monster attacks a player who isn't the host");
  check(b.level.monsters.filter((m) => m === B).length === 1 && b.level.mgrid[b.level.idx(B.tx, B.ty)] !== 0, "everybody is on the grid once");
  b.player.recalc(); b.player.hp = b.player.maxHp; a.player.recalc(); a.player.hp = a.player.maxHp;

  // experience
  const [ea, eb, ec] = [a, b, c].map((g) => g.player.xp);
  w.run(c, () => c.moveActorTo(c.player, 38, 32));
  c.player.px = 60.5;
  w.run(a, () => a.damageMonster(orc, 9999, a.player, "melee"));
  check(a.player.xp > ea && b.player.xp - eb === a.player.xp - ea, "full experience for everybody near");
  check(c.player.xp === ec, "none for those far away");
  w.leave(c);

  // allies of one's own
  const def = DATA.monsterByName.get("wolf")!;
  const wolf = w.run(a, () => a.summonAt(23, 27, "player", def, 0))!;
  check(wolf.lord === a.player && w.run(b, () => friendly(b.player, wolf)), "summons serve who called them, and are friends of the others");
  w.run(b, () => b.enterLevel("BRANCH_DUNGEON", 2, { kind: "down", idx: 0 }));
  check(a.level.monsters.includes(wolf) && !b.level.monsters.includes(wolf) && !b.level.monsters.includes(A), "only your own allies follow you down the stairs");

  // each has their own map and knowledge
  check(w.mapOf(b, b.level) !== w.mapOf(a, b.level) && !w.mapOf(a, b.level).some((v) => v), "maps are private");
  const pot = newItem("potion", "POT_HASTE");
  w.run(a, () => ID.identify(pot));
  check(w.run(a, () => ID.isKnown(pot)) && !w.run(b, () => ID.isKnown(pot)), "so is what you have identified");
  check(w.run(a, () => ID.appearance.get("POT_HASTE")) === w.run(b, () => ID.appearance.get("POT_HASTE")), "but things look the same to all");

  // teleporting to each other
  steps(w, 6);
  for (const m of [...b.level.monsters, ...a.level.monsters]) if (m.team === "hostile") m.avatarOf || (a.level.monsters.includes(m) ? a : b).level.removeMonster(m);
  a.lastFight = b.lastFight = -99;
  w.run(a, () => { a.updateVisibility(); startRecall(a, b.player.uid); });
  check(!!a.recall && a.recall.dur === 5, "teleporting takes five seconds");
  steps(w, 4.8);
  check(a.level !== b.level, "not before");
  steps(w, 0.4);
  check(a.level === b.level && Math.hypot(a.player.px - b.player.px, a.player.py - b.player.py) < 6, "then you are with them");
  w.run(a, () => startRecall(a, b.player.uid));
  w.run(a, () => { for (let i = 0; i < 10; i++) { a.movePlayer(1, 0, 0.05); a.movePlayer(0, 1, 0.05); } });
  w.update(0.05);
  check(!a.recall, "moving stops it");

  // private places
  w.run(a, () => enterAbyss(a, "Away."));
  w.run(b, () => enterAbyss(b, "Away."));
  check(a.level !== b.level && a.level.branch === "BRANCH_ABYSS" && b.level.branch === "BRANCH_ABYSS", "everybody has an Abyss of their own");
  check(![...w.levels.keys()].some((k) => k.startsWith("BRANCH_ABYSS")) && a.plan.get("BRANCH_ABYSS") !== b.plan.get("BRANCH_ABYSS"), "which the world doesn't keep");

  // travelling together
  w.run(a, () => a.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" }));
  w.run(b, () => b.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" }));
  arena(a, b);
  a.lastFight = b.lastFight = -99;
  w.run(b, () => joinConvoy(b, "explore"));
  check(!!w.convoy && !w.convoy.going, "travel waits for everybody");
  w.run(a, () => joinConvoy(a, "down"));
  check(!!w.convoy?.going && w.convoy.leader === b.player.uid && w.convoy.goal === "explore", "and is led by whoever asked first");
}

// ---------------------------------------------------------------- resting
{
  const w = world("coop"), a = join(w, "Ann"), b = join(w, "Bob");
  arena(a, b);
  steps(w, 3);
  const p = a.player;
  p.maxHp = 200; p.hp = 20; a.lastFight = a.time;
  w.run(a, () => toggleRest(a));
  check(!a.sitting, "no resting just after a fight");
  const regen = (secs: number) => { const h = p.hp + p.regenHp / 100; steps(w, secs); return p.hp + p.regenHp / 100 - h; };
  a.lastFight = -99;
  const slow = regen(8);
  w.run(a, () => toggleRest(a));
  steps(w, 0.9);
  check(a.sitting?.phase === "down", "sitting down takes a second");
  steps(w, 0.2);
  check(a.sitting?.phase === "sit" && p.evasion() === 0 && p.shield() === 0, "then you are helpless");
  const quick = regen(8);
  check(Math.abs(quick / slow - 10) < 0.8, `and recover ten times as fast (${(quick / slow).toFixed(1)})`);
  w.run(a, () => a.damagePlayer(3, "a test"));
  check(a.sitting?.phase === "up" && !w.run(a, () => a.canAct()), "damage makes you get up");
  const x = p.px;
  w.run(a, () => a.movePlayer(1, 0, 0.1));
  check(p.px === x && p.evasion() === 0, "until then you can't move or dodge");
  steps(w, 1.1);
  check(!a.sitting && p.evasion() > 0, "which takes a second");
}

// ---------------------------------------------------------------- sticky flame: the deed of whoever lit it
for (const first of [true, false]) {
  const w = world("pvp"), x = join(w, "Ann"), y = join(w, "Bob"), [a, b] = first ? [x, y] : [y, x];
  arena(x, y);
  a.player.xl = b.player.xl = 5;
  w.update(0.05);
  const m = foe(a, "ogre", 30, 30), kills = a.player.kills, other = b.player.kills;
  m.hp = 1;
  addStatus(m, "paralysed", 9);
  w.run(a, () => setAlight(m, a.player, 5));
  steps(w, 2);
  check(!m.alive() && a.player.kills === kills + 1 && b.player.kills === other, `a monster that burns to death (${first})`);
  b.player.hp = 1;
  w.run(a, () => setAlight(avatar(w, b), a.player, 5));
  steps(w, 2);
  check(b.over === "dead" && b.slayer === a.player.uid && b.player.deathCause === a.player.playerName, `a player who burns to death (${first}): ${b.player.deathCause}`);
}

// ---------------------------------------------------------------- PvP
{
  const w = world("pvp"), a = join(w, "Ann"), b = join(w, "Bob"), c = join(w, "Cas");
  arena(a, b, c);
  swing(a);
  w.run(a, () => a.explodeAt(b.player.px + 1, b.player.py, a.player, { n: 5, s: 10 }, "BEAM_FIRE", 1, "test blast"));
  check(b.player.hp === b.player.maxHp, "nobody can be hurt at level 1");
  a.player.xl = 5;
  w.update(0.05);
  swing(a);
  check(b.player.hp === b.player.maxHp, "nor by somebody of a higher level");
  w.run(b, () => { b.player.yaw = Math.PI / 2; });
  swing(b);
  check(a.player.hp === a.player.maxHp, "nor can they hurt anybody");
  b.player.xl = c.player.xl = 5;
  w.update(0.05);
  for (const g of [a, b, c]) g.player.maxHp = g.player.hp = 3000;
  w.run(a, () => { a.updateVisibility(); a.updateAim(a.player.yaw); check(a.findTarget(3, 0.5)?.avatarOf === b, "from level 2 other players are targets"); });
  swing(a);
  check(b.player.hp < 3000, "and can be hurt");
  w.run(a, () => { const pr = a.summonNear(a.player, DATA.monsterByName.get("wolf")!, 60); check(!!pr && hostileTo(pr, avatar(w, b)), "summons go for enemies of their master"); });
  steps(w, 8);
  check(b.messages.some((m) => /wolf .*you/.test(m.text)), "and hurt them");
  for (const m of [...a.level.monsters]) if (!m.avatarOf) a.level.removeMonster(m);

  // parties: not targets, but not safe either
  w.run(a, () => inviteToParty(a, b.player.uid));
  w.run(b, () => acceptInvite(b, a.player.uid));
  check(w.allies(a, b) && !w.allies(a, c), "parties");
  arena(a, b, c);
  w.run(a, () => check(a.findTarget(1.5, 0.5) === null, "party members aren't targeted"));
  const hp = b.player.hp;
  w.run(a, () => a.explodeAt(b.player.px + 1, b.player.py, a.player, { n: 5, s: 10 }, "BEAM_MMISSILE", 1, "test blast"));
  check(b.player.hp < hp, "but friendly fire hurts them");

  // the first to hurt it has a claim
  const m = foe(a, "ogre", 26, 28), xp = [a, b, c].map((g) => g.player.xp);
  w.run(a, () => a.damageMonster(m, 1, a.player, "melee"));
  w.run(c, () => c.damageMonster(m, 9999, c.player, "melee"));
  check(a.player.xp > xp[0] && b.player.xp - xp[1] === a.player.xp - xp[0] && c.player.xp === xp[2], "experience goes to whoever hurt it first, and their party");

  // teleporting: ten seconds, and both have to keep still
  for (const g of [a, b, c]) g.lastFight = -99;
  w.leave(c);
  w.run(b, () => b.enterLevel("BRANCH_DUNGEON", 2, { kind: "down", idx: 0 }));
  for (const q of [...b.level.monsters]) if (!q.avatarOf) b.level.removeMonster(q);
  w.run(a, () => a.updateVisibility());
  w.run(b, () => b.updateVisibility());
  w.run(a, () => startRecall(a, b.player.uid));
  steps(w, 2);
  check(a.recall?.dur === 10, "teleporting takes ten seconds");
  w.run(b, () => { for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const px = b.player.px, py = b.player.py; b.movePlayer(x, y, 0.2); if (Math.hypot(b.player.px - px, b.player.py - py) > 0.2) break; } });
  w.update(0.05);
  check(!a.recall, "the other one moving stops it");
  w.run(a, () => startRecall(a, b.player.uid));
  steps(w, 10.2);
  check(a.level === b.level, "otherwise it works");

  // death by another player
  w.run(a, () => leaveParty(a));
  arena(a, b);
  w.update(0.05);
  b.player.hp = 1; b.player.status.clear();
  swing(a, 200);
  check(b.over === "dead" && b.slayer === a.player.uid, "players can kill each other, and it is known who did");
  check(b.player.deathCause === "Ann", `cause of death: ${b.player.deathCause}`);
  // resting leaves you open to a stab
  const d = join(w, "Dee");
  w.run(d, () => d.enterLevel(a.level.branch, a.level.depth, { kind: "down", idx: 0 }));
  arena(a, d);
  d.player.xl = 5; d.player.maxHp = 1e6; w.update(0.05);
  const total = (sit: boolean) => { d.player.hp = 1e6; for (let i = 0; i < 400; i++) { d.sitting = sit ? { phase: "sit", t: 0 } : null; if (sit) addStatus(d.player, "sitting", 99); else d.player.status.delete("sitting"); swing(a, 1); } return 1e6 - d.player.hp; };
  const up = total(false), down = total(true);
  check(down > up * 1.3, `blows on somebody sitting hurt more (${(down / up).toFixed(1)}x)`);
}

// ---------------------------------------------------------------- restocking
{
  const w = world("pve"), a = join(w, "Ann"), l = a.level;
  w.update(0.05);
  const s = { ...l.stock! }, count = () => l.monsters.filter((m) => m.team === "hostile" && !m.isFirewood()).length;
  a.floor.wanderT = 1e9;
  l.items = [];
  steps(w, 60, () => { a.player.hp = a.player.maxHp; });
  check(count() <= s.monsters, "nothing comes back before the level is cleared");
  for (const m of [...l.monsters]) if (!m.avatarOf && !m.isFirewood()) l.removeMonster(m);
  let peak = 0, loot = 0;
  for (let i = 0; i < 200; i++) { w.time += 50; restock(w, l); peak = Math.max(peak, count()); loot = Math.max(loot, l.items.length); }
  check(peak > s.monsters * 0.8 && peak <= s.monsters, `monsters return, up to what there was (${peak}/${s.monsters})`);
  check(loot > 0 && loot <= s.items, `so does loot (${loot}/${s.items})`);
}

// ---------------------------------------------------------------- crowds
const secs = Number(process.argv[2] ?? 20);
const errors = new Map<string, number>();
const attempt = (fn: () => void) => { try { fn(); } catch (e) { const s = (e as Error).stack!.split("\n").slice(0, 5).join("\n"); errors.set(s, (errors.get(s) ?? 0) + 1); } };
const allSpells = [...new Set(Object.values(DATA.items.books).flatMap((b) => b.spells))].filter((s) => DATA.spells[s]);
const people: [string, string][] = [["SP_MINOTAUR", "JOB_FIGHTER"], ["SP_DEEP_ELF", "JOB_CONJURER"], ["SP_TROLL", "JOB_BERSERKER"], ["SP_GARGOYLE", "JOB_SUMMONER"], ["SP_KOBOLD", "JOB_HUNTER"], ["SP_DEMONSPAWN", "JOB_CHAOS_KNIGHT"]];
for (const [mode, n] of [["coop", 4], ["pve", 32], ["pvp", 32]] as const) {
  const w = world(mode), took: number[] = [];
  for (let i = 0; i < n; i++) { const g = join(w, `Bot${i}`, ...people[i % people.length]); g.player.xl = 8; g.player.recalc(); }
  const places = ["BRANCH_DUNGEON", "BRANCH_LAIR", "BRANCH_ORC", "BRANCH_ELF", "BRANCH_VAULTS", "BRANCH_CRYPT", "BRANCH_GEHENNA", "BRANCH_SNAKE"].filter((b) => w.plan.has(b));
  for (let i = 0; i < secs / 0.05; i++) {
    for (const [k, g] of w.games.entries()) attempt(() => w.run(g, () => {
      const p = g.player;
      if (g.over) { g.over = null; }
      p.hp = p.maxHp; p.mp = p.maxMp;
      // in groups of four, or with a crowd at the start
      if (i % 200 === 0 && i) g.enterLevel(places[(Math.floor(k / 4) + i / 200) % places.length], 1 + (i / 200) % 2, { kind: "down", idx: 0 });
      const foes = g.level.monsters.filter((m) => hostileTo(p, m) && m.alive());
      if (i % 40 === k % 40 && foes.length) { const m = pick(foes), s = g.freeSpotNear(m.tx, m.ty, 3, true); if (s) g.moveActorTo(p, s[0], s[1]); }
      const t = foes.sort((x, y) => Math.hypot(x.px - p.px, x.py - p.py) - Math.hypot(y.px - p.px, y.py - p.py))[0];
      if (t) { p.yaw = Math.atan2(-(t.px - p.px), -(t.py - p.py)); g.updateAim(p.yaw); }
      const r = Math.random();
      if (r < 0.3) g.playerAttack();
      else if (r < 0.42) { p.spells = [pick(allSpells)]; p.attackCooldown = 0; g.castSpell(0); }
      else if (r < 0.45) {
        const it = makeItem(10);
        p.addItem(it);
        if (it.cls === "potion") quaff(g, it);
        else if (it.cls === "scroll") read(g, it);
        else if (it.cls === "wand") { p.attackCooldown = 0; evoke(g, it); }
        else if (["weapon", "armour", "jewellery"].includes(it.cls)) equipItem(g, it);
        if (p.inventory.length > 40) p.inventory = p.inventory.slice(-10);
      } else if (r < 0.47) { const ab = playerAbilities(p); if (ab.length) { p.abilityCd.clear(); useAbility(g, pick(ab).id); } }
      else if (r < 0.48) toggleRest(g);
      g.movePlayer(Math.cos(i * 0.1 + k), Math.sin(i * 0.13 + k), 0.05);
    }));
    const t0 = performance.now();
    attempt(() => w.update(0.05));
    took.push(performance.now() - t0);
    if (w.view) { check(false, "a view was left open"); break; }
    if (i % 50 === 0) for (const f of w.floors.values()) {
      const l = f.level;
      for (const m of l.monsters) if (!m.avatarOf && l.mgrid[l.idx(m.tx, m.ty)] !== m.uid) errors.set(`grid: ${m.def.name} isn't where it should be`, (errors.get(`grid: ${m.def.name} isn't where it should be`) ?? 0) + 1);
      for (const g of f.games) if (l.monsters.filter((m) => m.avatarOf === g).length !== (g.over ? 0 : 1)) errors.set("a player is on the level twice or not at all", 1);
      const ghosts = l.mgrid.filter((u) => u && !l.monsters.some((m) => m.uid === u)).length;
      if (ghosts) errors.set(`grid: cells taken by nobody (${[...l.mgrid].filter((u) => u && !l.monsters.some((m) => m.uid === u))} on ${l.key} at step ${i})`, ghosts);
    }
  }
  took.sort((x, y) => x - y);
  console.log(`${mode}: ${n} bots, ${secs} s on ${w.floors.size} floors; a step takes ${(took.reduce((x, y) => x + y, 0) / took.length).toFixed(2)} ms (99%: ${took[Math.floor(took.length * 0.99)].toFixed(1)}, worst ${took[took.length - 1].toFixed(1)})`);
}
for (const [e, n] of [...errors].sort((x, y) => y[1] - x[1]).slice(0, 12)) console.log(`--- x${n}\n${e}`);
fails += errors.size;
console.log(fails ? `${fails} failures` : "all passed");
process.exit(fails ? 1 : 0);
