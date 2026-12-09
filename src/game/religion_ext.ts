// The rest of Crawl 0.34's religion (god-companions.cc, god-abil.cc, religion.cc), adapted to real time:
// Beogh's apostles, Ashenzari's curses, Jiyva's mutations, Ru's sacrifices, Okawaru's duelling arena
// and Makhleb's Crucible of Flesh.
import { TURN_SECONDS } from "../constants";
import { DATA, type MonsterDef } from "../data";
import { spawnMonster } from "../dungeon/builder";
import { F } from "../dungeon/feature";
import { coinflip, oneChanceIn, pick, random2, randomRange, shuffle, weighted } from "../rng";
import { type Skill, addStatus, hasStatus, tileX, tileY, mine } from "./actor";
import { CURSES, curseLabel } from "./curses";
import type { Game } from "./game";
import { type Item, itemName } from "./items";
import type { Monster } from "./monster";
import { deleteMutation, mutLevel, mutate, randomMutation } from "./mutations";
import type { Apostle, Player } from "./player";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------
// Beogh: apostle challenges, recruits, vengeance
// ---------------------------------------------------------------------------

const APOSTLE_TITLES: Record<Apostle["kind"], string> = { warrior: "Warrior", wizard: "Wizard", priest: "Priest" };
const ORC_NAMES = ["Ugrak", "Borgu", "Gharn", "Murgol", "Snaga", "Lugdush", "Grishnak", "Ufthak", "Shagrat", "Gorbag", "Muzgash", "Radbug", "Azog", "Bolg", "Narzug"];
const CHALLENGES = ["Prove your worth to Beogh, heretic!", "Beogh demands a test of strength!", "Face me, and we shall see whom Beogh favours!", "Your faith will be tested in blood!"];

function apostleNeeded(p: Player): number {
  const gifts = p.faith.gifts;
  return 25 + Math.min(4, gifts) * 12 + Math.min(10, gifts) * 4;
}

/** Make an apostle monster: an orc apostle styled as a warrior, wizard or priest of the given power. */
function makeApostle(g: Game, a: Apostle, x: number, y: number, team: "hostile" | "player"): Monster | undefined {
  const base = DATA.monsterByName.get("orc apostle");
  if (!base) return undefined;
  const def: MonsterDef = { ...base, hd: a.hd, hp10x: (a.hd * 55 + 20) * 10, ac: 2 + Math.floor(a.hd / 4) };
  const m = spawnMonster(g.level, def, x, y, g.depthLevel());
  if (!m) return undefined;
  m.team = team;
  if (team === "player" && g.world.shared) m.lord = g.player;
  m.state = "hunt";
  m.marks.set("apostle", 1);
  m.spells = a.kind === "wizard" ? DATA.monSpells.orc_wizard ?? [] : a.kind === "priest" ? DATA.monSpells.orc_priest ?? [] : [];
  if (a.kind === "warrior") m.equip(g.depthLevel() + 4);
  m.customName = `${a.name} the ${APOSTLE_TITLES[a.kind]}`;
  return m;
}

/** Beogh's per-turn work: apostle challenges, revival of fallen apostles. */
export function beoghTurn(g: Game): void {
  const p = g.player, f = p.faith, l = g.level;
  if (hasStatus(p, "beogh_challenge")) {
    // Fleeing the level ends the challenge in disgrace (handled in onLevelChange).
    return;
  }
  if (p.rank() < 3 || f.challengeProgress < apostleNeeded(p) || g.visibleHostiles().length) return;
  if (l.branch === "BRANCH_TEMPLE" || (l.branch === "BRANCH_DUNGEON" && l.depth < 6) || (l.branch === "BRANCH_ZOT" && l.depth === 5)) return;
  if (g.plan.get(l.branch)?.portal || ["BRANCH_ABYSS", "BRANCH_PANDEMONIUM", "BRANCH_ARENA", "BRANCH_CRUCIBLE"].includes(l.branch)) return;
  if (p.hp < p.maxHp * (80 - p.xl * 30 / 27) / 100) return;
  const px = tileX(p), py = tileY(p);
  const dist = l.distanceMap(px, py, (ft) => ft === F.FLOOR || ft === F.OPEN_DOOR || ft === F.DOOR, 30);
  const spot = l.randomFloor((x, y) => { const d = dist[l.idx(x, y)]; return d >= 12 && d <= 20; });
  if (!spot) return;
  const pow = Math.min(Math.max(1, Math.round((Math.max(1, p.xl - 7) * 12) / 22)) * 10, 10 + Math.min(f.gifts, 13) * 5 + (f.gifts > 2 && oneChanceIn(4) ? randomRange(5, 10) : 0));
  const a: Apostle = { uid: 0, name: pick(ORC_NAMES)!, kind: pick(["warrior", "wizard", "priest"] as const)!, hd: Math.max(5, Math.round(pow / 4)), revive: 0 };
  const m = makeApostle(g, a, spot[0], spot[1], "hostile");
  if (!m) return;
  a.uid = m.uid;
  m.marks.set("challenger", 1);
  m.goalX = px; m.goalY = py;
  if (f.gifts >= 3) for (let i = 0; i < 2 + random2(2); i++) {
    const s = g.freeSpotNear(spot[0], spot[1], 3, true);
    const bd = DATA.monsterByName.get(pick(["orc warrior", "orc", "orc priest"])!);
    const b = s && bd ? spawnMonster(l, bd, s[0], s[1], g.depthLevel()) : undefined;
    if (b) { b.state = "hunt"; b.marks.set("challenge_band", 1); b.goalX = px; b.goalY = py; b.experienceGiven = true; }
  }
  f.challengeProgress -= apostleNeeded(p);
  f.gifts++;
  f.giftTimer = Math.max(f.giftTimer, 10 + random2(15));
  f.pendingApostle = a;
  addStatus(p, "beogh_challenge", 40);
  g.msg(`Beogh speaks to you: "${pick(CHALLENGES)}" ${a.name} the ${APOSTLE_TITLES[a.kind]} comes to challenge you!`, "yellow");
  g.vfx("divine", p.px, p.py, 0xff8000, 1);
}

/** A challenging apostle is about to die: it yields instead, and may be recruited. Returns true if it yielded. */
export function apostleYields(g: Game, m: Monster): boolean {
  if (!m.marks.get("challenger")) return false;
  const p = g.player;
  m.marks.delete("challenger");
  m.hp = m.maxHp;
  m.team = "neutral";
  m.state = "wander";
  m.status.clear();
  m.experienceGiven = true;
  p.status.delete("beogh_challenge");
  for (const b of [...g.level.monsters]) if (b.marks.get("challenge_band")) { g.effectBurst(b.px, b.py, 0xff8000, 0.5, "teleport"); g.removeMonster(b); }
  p.faith.recruit = m.uid;
  addStatus(p, "beogh_recruit", 45);
  g.msg(`${cap(m.name(true))} yields: "Beogh has shown me the way. I will follow you, if you'll have me."`, "yellow");
  g.msg("Beogh will allow you to induct this apostle into your service (Recruit Apostle).", "lightcyan");
  return true;
}

export function recruitApostle(g: Game): boolean {
  const p = g.player, f = p.faith;
  const m = g.level.monsters.find((x) => x.uid === f.recruit && x.alive());
  const pending = f.pendingApostle;
  if (!m || !pending || !hasStatus(p, "beogh_recruit")) { g.msg("There is no apostle here to recruit.", "darkgrey"); return false; }
  if (f.apostles.length >= 3) { g.msg("You already have three apostles; dismiss one first.", "darkgrey"); return false; }
  m.team = "player";
  if (g.world.shared) m.lord = g.player;
  m.summonedFor = 0;
  m.state = "hunt";
  pending.uid = m.uid;
  f.apostles.push(pending);
  f.pendingApostle = null;
  f.recruit = 0;
  p.status.delete("beogh_recruit");
  g.vfx("divine", m.px, m.py, 0xff8000, 0.9);
  g.msg(`${pending.name} the ${APOSTLE_TITLES[pending.kind]} joins you in Beogh's name!`, "lightgreen");
  return true;
}

export function dismissApostle(g: Game, uid: number): void {
  const f = g.player.faith;
  const a = f.apostles.find((x) => x.uid === uid);
  if (!a) return;
  f.apostles = f.apostles.filter((x) => x !== a);
  for (const l of g.levels.values()) for (const m of [...l.monsters]) if (m.uid === uid) l.removeMonster(m);
  g.msg(`${a.name} returns to Beogh's service elsewhere.`, "lightgrey");
}

export function apostleList(p: Player): { key: string; label: string; value: string }[] {
  return p.faith.apostles.map((a, i) => ({ key: String.fromCharCode(97 + i), label: `${a.name} the ${APOSTLE_TITLES[a.kind]} (HD ${a.hd})${a.revive ? " - fallen" : ""}`, value: String(a.uid) }));
}

/** One of your apostles died: Beogh promises vengeance, and it will return as you gain piety. */
export function beoghOnDeath(g: Game, m: Monster): void {
  const p = g.player;
  const a = p.faith.apostles.find((x) => x.uid === m.uid);
  if (!a || !mine(g.player, m)) return;
  a.revive = 30 + a.hd * 3;
  addStatus(p, "beogh_vengeance", 90);
  g.msg(`${a.name} has fallen! Beogh will return your apostle to you in time${p.rank() >= 6 ? ", and you may call for Blood for Blood" : ""}.`, "lightred");
}

/** Piety gained under Beogh: challenge progress and resurrection of fallen apostles. */
export function beoghOnPiety(g: Game, gained: number): void {
  const p = g.player, f = p.faith;
  f.challengeProgress += gained;
  for (const a of f.apostles) {
    if (!a.revive) continue;
    a.revive = Math.max(0, a.revive - gained);
    if (a.revive) continue;
    const s = g.freeSpotNear(tileX(p), tileY(p), 3, true);
    const m = s && makeApostle(g, a, s[0], s[1], "player");
    if (m) {
      a.uid = m.uid;
      m.summonedFor = 0;
      g.vfx("divine", m.px, m.py, 0xff8000, 0.9);
      g.msg(`Beogh returns ${a.name} to your side!`, "lightgreen");
    } else a.revive = 1;
  }
}

/** Leaving the level during a challenge disgraces you. */
export function beoghOnLeaveLevel(g: Game): void {
  const p = g.player;
  if (hasStatus(p, "beogh_challenge")) {
    p.status.delete("beogh_challenge");
    for (const m of [...g.level.monsters]) if (m.marks.get("challenger") || m.marks.get("challenge_band")) g.removeMonster(m);
    g.msg("Beogh is disappointed with your cowardice. \"Reflect upon your actions, mortal!\"", "lightred");
    p.faith.piety = Math.max(0, p.faith.piety - 15);
  }
  if (hasStatus(p, "beogh_recruit")) {
    p.status.delete("beogh_recruit");
    for (const m of [...g.level.monsters]) if (m.uid === p.faith.recruit) g.removeMonster(m);
    p.faith.recruit = 0;
  }
}

/** Beogh's rank-3 passive: your apostles are sometimes healed when you deal damage. */
export function beoghHealApostles(g: Game, dmg: number): void {
  const p = g.player;
  if (!p.worships("Beogh", 3) || dmg <= 0 || !oneChanceIn(3)) return;
  for (const m of g.level.monsters) {
    if (!mine(g.player, m) || !m.marks.get("apostle") || m.hp >= m.maxHp) continue;
    m.hp = Math.min(m.maxHp, m.hp + Math.max(1, Math.floor(dmg / 2)));
  }
}

// ---------------------------------------------------------------------------
// Ashenzari: curses
// ---------------------------------------------------------------------------

const ASH_BASE = 2, ASH_SCALE = 168, ASH_SLOTS = 10;
/** Squares explored between Ashenzari's offers of a new curse. */
export const ASH_CURSE_TILES = 900;

/** Ashenzari's piety is set by how much of your equipment is bound. */
export function ashCheckBondage(g: Game): void {
  const p = g.player;
  if (p.god !== "Ashenzari") return;
  const cursed = Object.values(p.equip).filter((it) => it?.cursed).length;
  const before = p.rank();
  p.faith.piety = Math.min(200, ASH_BASE + Math.floor((cursed * ASH_SCALE) / ASH_SLOTS));
  if (p.rank() > before) g.msg("Ashenzari is pleased with your bondage.", "yellow");
  p.recalc();
}

/** Exploring brings Ashenzari's next offer of a curse. */
export function ashOnExplore(g: Game, n: number): void {
  const p = g.player, f = p.faith;
  if (f.curseOffer || p.rank() > 5) return;
  f.curseProgress += n;
  if (f.curseProgress < ASH_CURSE_TILES) return;
  f.curseProgress = 0;
  const usable = Object.keys(CURSES).filter((c) => CURSES[c].skills.some((s) => { const k = s as Skill; return p.apt(k) > -99 && (p.skills[k]?.train ?? 0) > 0; }));
  f.curseOffer = shuffle(usable.length >= 2 ? usable : Object.keys(CURSES)).slice(0, 2);
  g.msg(`Ashenzari invites you to partake of a vision and a curse of ${f.curseOffer.map((c) => CURSES[c].name.toLowerCase()).join(" and ")}. (Use Curse Item.)`, "lightcyan");
}

export function cursableItems(p: Player): Item[] {
  return Object.values(p.equip).filter((it): it is Item => !!it && !it.cursed && it.cls !== "misc");
}

export function curseItem(g: Game, it: Item): void {
  const p = g.player;
  it.cursed = true;
  it.curses = [...(p.faith.curseOffer ?? [])];
  p.faith.curseOffer = null;
  // Ashenzari's binding also improves the item a little (make_ashenzari_randart).
  if (it.cls === "weapon" || it.cls === "armour") it.plus = Math.max(it.plus, 0) + 1;
  g.msg(`Your ${itemName(it)} glows black for a moment. {${curseLabel(it.curses)}}`, "lightmagenta");
  g.vfx("divine", p.px, p.py, 0x404060, 0.8);
  ashCheckBondage(g);
}

/** Shatter the Chains: all curses are broken; Ashenzari's attention resets. */
export function shatterChains(g: Game): void {
  const p = g.player;
  for (const it of Object.values(p.equip)) if (it?.cursed) { it.cursed = false; it.curses = []; }
  p.hp = p.maxHp;
  p.mp = p.maxMp;
  p.faith.curseOffer = null;
  p.faith.curseProgress = 0;
  g.msg("You shatter the chains binding your equipment! Ashenzari's knowledge fades... but you feel refreshed.", "lightcyan");
  g.flash(0xa0a0c0);
  ashCheckBondage(g);
}

// ---------------------------------------------------------------------------
// Jiyva: mutations
// ---------------------------------------------------------------------------

/** Jiyva alters your body: some mutations fade, and four levels of good or slime mutations are granted. */
export function jiyvaMutate(g: Game): void {
  const p = g.player;
  g.msg("Jiyva alters your body.", "lightgreen");
  g.vfx("divine", p.px, p.py, 0x60ff60, 0.9);
  for (const id of Object.keys(p.mutations)) {
    const lv = mutLevel(p, id) - (p.permMutations[id] ?? 0);
    const chance = DATA.mutations[id]?.flags.includes("bad") ? 50 : 25;
    for (let i = 0; i < lv; i++) if (random2(100) < chance) deleteMutation(g, id);
  }
  let toGive = 4;
  for (let tries = 0; toGive > 0 && tries < 60; tries++) {
    const id = randomMutation(p, random2(10) < 6 ? "good" : "jiyva");
    while (toGive > 0 && id && mutate(g, id, { force: true })) toGive--;
  }
}

// ---------------------------------------------------------------------------
// Ru: sacrifices
// ---------------------------------------------------------------------------

export interface Sacrifice { name: string; desc: string; piety: number; muts: string[] | ((p: Player) => string[]); }

const ARCANA_SCHOOLS = ["FIRE", "ICE", "AIR", "EARTH", "CONJURATION", "HEXES", "NECROMANCY", "SUMMONING", "TRANSLOCATION", "ALCHEMY", "FORGECRAFT"];

/** Crawl's sacrifice-data.h (piety values as in Crawl; "0" ones are scaled by what's taken). */
export const SACRIFICES: Record<string, Sacrifice> = {
  purity: { name: "Sacrifice Purity", desc: "gain a permanent bad mutation", piety: 28, muts: (p) => [randomMutation(p, "bad") ?? "MUT_FRAIL"] },
  words: { name: "Sacrifice Words", desc: "lose the ability to read scrolls unless badly injured", piety: 30, muts: ["MUT_RENOUNCE_SCROLLS"] },
  drink: { name: "Sacrifice Drink", desc: "lose the ability to drink potions unless badly injured", piety: 30, muts: ["MUT_RENOUNCE_POTIONS"] },
  essence: { name: "Sacrifice Essence", desc: "permanently lose some of your magic (-10% MP)", piety: 20, muts: ["MUT_LOW_MAGIC"] },
  health: { name: "Sacrifice Health", desc: "permanently lose some health (-10% HP)", piety: 25, muts: ["MUT_FRAIL"] },
  stealth: { name: "Sacrifice Stealth", desc: "lose all ability to go unnoticed", piety: 15, muts: ["MUT_NO_STEALTH"] },
  artifice: { name: "Sacrifice Artifice", desc: "lose all use of wands and magical tools", piety: 55, muts: ["MUT_NO_ARTIFICE"] },
  love: { name: "Sacrifice Love", desc: "never gain allies again", piety: 40, muts: ["MUT_NO_LOVE"] },
  courage: { name: "Sacrifice Courage", desc: "sometimes cower in fear when badly hurt", piety: 25, muts: ["MUT_COWARDICE"] },
  arcana: { name: "Sacrifice Arcana", desc: "lose all use of three schools of magic", piety: 25, muts: () => shuffle([...ARCANA_SCHOOLS]).slice(0, 3).map((s) => `MUT_NO_${s}_MAGIC`) },
  nimbleness: { name: "Sacrifice Nimbleness", desc: "lose your Dodging skill", piety: 30, muts: ["MUT_NO_DODGING"] },
  durability: { name: "Sacrifice Durability", desc: "lose your Armour skill", piety: 30, muts: ["MUT_NO_ARMOUR_SKILL"] },
  hand: { name: "Sacrifice a Hand", desc: "lose a hand: no shields or two-handed weapons", piety: 65, muts: ["MUT_MISSING_HAND"] },
  experience: { name: "Sacrifice Experience", desc: "permanently lose some experience (health as if 1 XL lower)", piety: 35, muts: ["MUT_INEXPERIENCED"] },
  skill: { name: "Sacrifice Skill", desc: "all your skills become a little less effective", piety: 30, muts: ["MUT_UNSKILLED"] },
  eye: { name: "Sacrifice an Eye", desc: "lose an eye: less accurate", piety: 25, muts: ["MUT_MISSING_EYE"] },
  resistance: { name: "Sacrifice Resistance", desc: "become vulnerable to fire and cold", piety: 50, muts: ["MUT_TEMPERATURE_SENSITIVITY"] },
};

function sacrificeValid(p: Player, k: string): boolean {
  if (p.faith.sacrifices.includes(k) && k !== "purity" && k !== "essence" && k !== "health" && k !== "experience") return false;
  if (k === "hand" && mutLevel(p, "MUT_MISSING_HAND")) return false;
  if (k === "love" && mutLevel(p, "MUT_NO_LOVE")) return false;
  if (k === "experience" && mutLevel(p, "MUT_INEXPERIENCED") >= 3) return false;
  if (k === "health" && mutLevel(p, "MUT_FRAIL") >= 3) return false;
  if (k === "essence" && mutLevel(p, "MUT_LOW_MAGIC") >= 3) return false;
  if (k === "arcana" && ARCANA_SCHOOLS.filter((s) => !mutLevel(p, `MUT_NO_${s}_MAGIC`)).length < 3) return false;
  return true;
}

/** Ru offers three sacrifices. */
export function ruNewOffers(p: Player): string[] {
  p.faith.ruOffers = shuffle(Object.keys(SACRIFICES).filter((k) => sacrificeValid(p, k))).slice(0, 3);
  return p.faith.ruOffers;
}

export function makeSacrifice(g: Game, key: string): void {
  const p = g.player, f = p.faith;
  const s = SACRIFICES[key];
  const muts = typeof s.muts === "function" ? s.muts(p) : s.muts;
  for (const id of muts) mutate(g, id, { permanent: true, force: true });
  f.sacrifices.push(key);
  f.ruOffers = [];
  f.sacProgress = 0;
  const before = p.rank();
  f.piety = Math.min(200, f.piety + s.piety);
  if (p.rank() > before) g.msg("Ru is pleased with your sacrifice. You feel your power awaken.", "yellow");
  if (key === "love") for (const m of g.level.monsters) if (mine(g.player, m)) { m.team = "neutral"; m.summonedFor = Math.min(m.summonedFor || 4, 4); }
  p.recalc();
  g.vfx("divine", p.px, p.py, 0xff7050, 1.2);
  g.msg(`You ${s.name.toLowerCase().replace(/^sacrifice/, "sacrifice your").replace("your a ", "a ").replace("your an ", "an ")}. Ru is pleased.`, "yellow");
}

/** Old saves stored Ru's sacrifices as names only. */
export function migrateSacrifices(p: Player): void {
  const old: Record<string, string> = { health: "MUT_FRAIL", stealth: "MUT_NO_STEALTH", essence: "MUT_LOW_MAGIC", love: "MUT_NO_LOVE", nimbleness: "MUT_NO_DODGING", artifice: "MUT_NO_ARTIFICE", eye: "MUT_MISSING_EYE" };
  for (const k of p.faith.sacrifices) {
    const id = old[k];
    if (id && !p.mutations[id]) { p.mutations[id] = 1; p.permMutations[id] = 1; }
  }
}

/** Ru's courage sacrifice: badly hurt with foes in view, you sometimes cower. */
export function cowardiceTurn(g: Game): void {
  const p = g.player;
  if (!mutLevel(p, "MUT_COWARDICE") || p.hp > p.maxHp / 2 || !g.visibleHostiles().length || !oneChanceIn(12)) return;
  addStatus(p, "paralysed", TURN_SECONDS);
  g.msg("You cower in fear!", "lightred");
}

// ---------------------------------------------------------------------------
// Okawaru: duels in the arena
// ---------------------------------------------------------------------------

/** Begin a duel: you and the foe are taken to Okawaru's arena until one of you falls. */
export function startDuel(g: Game, t: Monster): boolean {
  const p = g.player;
  if (t.summonedFor > 0 || t.def.hd < Math.max(3, Math.floor(p.xl / 2))) { g.msg(`${cap(t.name(true))} is not worthy to be duelled!`, "darkgrey"); return false; }
  if (["BRANCH_ARENA", "BRANCH_CRUCIBLE", "BRANCH_ABYSS"].includes(g.level.branch)) { g.msg("Okawaru's arena can't be reached from here.", "darkgrey"); return false; }
  setReturn(g, "BRANCH_ARENA");
  g.level.removeMonster(t);
  p.faith.duel = { target: t.uid, hp: p.hp, mp: p.mp, until: g.time + 60 };
  g.msg(`You enter into single combat with ${t.name(true)}!`, "yellow");
  g.levels.delete("BRANCH_ARENA:1");
  g.enterLevel("BRANCH_ARENA", 1, { kind: "branchDown" });
  const l = g.level;
  clearTraps(l);
  for (const m of [...l.monsters]) l.removeMonster(m);
  for (const s of [...l.stairs]) { l.set(s.x, s.y, F.FLOOR); }
  l.stairs = [];
  const spot = l.randomFloor((x, y) => Math.hypot(x - tileX(p), y - tileY(p)) >= 4) ?? g.freeSpotNear(tileX(p), tileY(p), 6, true);
  if (spot) {
    l.placeMonster(t, spot[0], spot[1]);
    t.px = spot[0] + 0.5; t.py = spot[1] + 0.5; t.moveT = 1;
  }
  t.state = "hunt";
  t.targetUid = p.uid;
  t.marks.set("duel", 1);
  g.msg("The crowd roars! Okawaru watches your duel.", "yellow");
  g.hooks.levelChanged?.();
  return true;
}

function endDuel(g: Game, won: boolean): void {
  const p = g.player, f = p.faith;
  const d = f.duel!;
  f.duel = null;
  const t = g.level.monsters.find((m) => m.uid === d.target && m.alive());
  const loot = g.level.items.map((i) => i.item);
  p.hp = Math.max(p.hp, d.hp);
  p.mp = Math.max(p.mp, d.mp);
  g.msg(won ? "Okawaru crowns you victorious!" : "Okawaru casts you out from the arena!", "yellow");
  if (t) { g.level.removeMonster(t); t.marks.delete("duel"); }
  const plan = g.plan.get("BRANCH_ARENA")!;
  g.enterLevel(plan.parent!, plan.entryDepth, { kind: "branchUp", from: "BRANCH_ARENA" });
  for (const it of loot) g.level.dropItem(it, tileX(p), tileY(p));
  if (t) {
    const s = g.freeSpotNear(tileX(p), tileY(p), 4, true);
    if (s) { g.level.placeMonster(t, s[0], s[1]); t.px = s[0] + 0.5; t.py = s[1] + 0.5; t.moveT = 1; }
  }
}

/** Duel bookkeeping (per frame while in the arena). */
export function duelUpdate(g: Game): void {
  const f = g.player.faith;
  if (g.level.branch !== "BRANCH_ARENA") return;
  if (!f.duel) {
    // A stray arena with no duel: let the player out.
    if (!g.level.stairs.length) addExit(g, "exit from the arena");
    return;
  }
  const t = g.level.monsters.find((m) => m.uid === f.duel!.target && m.alive());
  if (!t) endDuel(g, true);
  else if (g.time > f.duel.until) endDuel(g, false);
}

// ---------------------------------------------------------------------------
// Makhleb: the Crucible of Flesh
// ---------------------------------------------------------------------------

/** Crawl's _makhleb_torturers: [min power, max power, weight, name]. */
const TORTURERS: [number, number, number, string][] = [
  [-5, 3, 200, "white imp"], [-4, 3, 200, "iron imp"], [-3, 3, 200, "ufetubus"], [0, 8, 100, "ice devil"], [2, 10, 120, "orange demon"],
  [2, 12, 110, "rust devil"], [3, 12, 145, "red devil"], [4, 14, 145, "hellwing"], [6, 15, 100, "soul eater"], [6, 17, 150, "ynoxinul"],
  [6, 21, 180, "smoke demon"], [9, 18, 150, "sun demon"], [9, 19, 160, "sixfirhy"], [11, 27, 155, "blizzard demon"], [15, 27, 150, "green death"],
  [20, 27, 185, "balrug"], [20, 32, 220, "executioner"], [23, 35, 160, "tzitzimitl"], [23, 35, 180, "ice fiend"], [24, 39, 300, "brimstone fiend"],
  [27, 41, 180, "hell sentinel"],
];
const VICTIMS: [number, number, string][] = [
  [0, 500, "kobold"], [0, 500, "goblin"], [2, 500, "gnoll"], [2, 500, "orc"], [9, 900, "human"], [9, 300, "merfolk"], [9, 200, "naga"],
  [9, 200, "spriggan"], [9, 300, "troll"], [11, 200, "gargoyle"], [12, 300, "demonspawn"], [15, 200, "minotaur"], [16, 200, "draconian"],
  [17, 200, "tengu warrior"], [17, 80, "deep elf demonologist"],
];

function spawnTorturer(g: Game, near: boolean): void {
  const p = g.player;
  let pow = Math.floor(((p.xl - 7) * 5) / 4);
  if (p.runes.length > 3) pow += Math.floor(((p.runes.length - 3) * 2) / 3);
  if (coinflip()) pow = Math.floor((pow * 2) / 3); else if (oneChanceIn(4)) pow += 3;
  const opts = TORTURERS.filter(([lo, hi]) => pow >= lo && pow <= hi).map(([, , w, n]) => [n, w] as [string, number]);
  const def = DATA.monsterByName.get(weighted(opts.length ? opts : [["red devil", 1]])!);
  const l = g.level;
  const at = near ? g.freeSpotNear(tileX(p), tileY(p), 5, true) : l.randomFloor((x, y) => Math.hypot(x - tileX(p), y - tileY(p)) > 10);
  const m = def && at ? spawnMonster(l, def, at[0], at[1], g.depthLevel()) : undefined;
  if (m) { m.state = "hunt"; m.experienceGiven = true; m.marks.set("crucible_demon", 1); m.inv = {}; }
}

function spawnVictim(g: Game, near = false): void {
  const p = g.player, l = g.level;
  const opts = VICTIMS.filter(([lo]) => p.xl >= lo).map(([, w, n]) => [n, w] as [string, number]);
  const def = DATA.monsterByName.get(weighted(opts)!);
  const at = near ? g.freeSpotNear(tileX(p), tileY(p), 8, true) : l.randomFloor((x, y) => Math.hypot(x - tileX(p), y - tileY(p)) > 8);
  const m = def && at ? spawnMonster(l, def, at[0], at[1], g.depthLevel()) : undefined;
  if (!m) return;
  m.inv = {};
  m.state = "hunt";
  m.experienceGiven = true;
  m.marks.set("crucible_victim", 1);
  addStatus(m, "paralysed", 1e6);
  addStatus(m, pick(["corroded", "blind", "weak"])!, 1e6);
  m.hp = Math.max(1, randomRange(Math.floor(m.maxHp * 0.3), Math.floor(m.maxHp * 0.8)));
}

/** When the Vessel of Slaughter ends, Makhleb drags you to the Crucible until you've paid your debt in blood. */
export function enterCrucible(g: Game, debt = 15): void {
  const p = g.player;
  if (["BRANCH_ARENA", "BRANCH_CRUCIBLE", "BRANCH_ABYSS"].includes(g.level.branch)) return;
  setReturn(g, "BRANCH_CRUCIBLE");
  g.levels.delete("BRANCH_CRUCIBLE:1");
  g.enterLevel("BRANCH_CRUCIBLE", 1, { kind: "shaft" });
  const l = g.level;
  clearTraps(l);
  for (const s of [...l.stairs]) l.set(s.x, s.y, F.FLOOR);
  l.stairs = [];
  for (const m of [...l.monsters]) l.removeMonster(m);
  const enemies = randomRange(3, 5) + (p.xl > 17 ? Math.floor((p.xl - 17) / 5) + 1 : 0);
  for (let i = 0; i < enemies; i++) spawnTorturer(g, false);
  for (let i = 0; i < randomRange(1, 2); i++) spawnTorturer(g, true);
  for (let i = 0; i < randomRange(9, 13); i++) spawnVictim(g, true);
  p.faith.crucibleDebt = debt;
  g.flash(0xff2010);
  g.msg("Makhleb says: \"Flay and bleed and purify yourself, if you wish to be found worthy of leaving this place!\"", "lightred");
  g.msg("(Slaughtering mortal victims - and sometimes demons - will eventually satisfy Makhleb and open an exit.)", "darkgrey");
  g.hooks.levelChanged?.();
}

export function crucibleOnKill(g: Game, m: Monster): void {
  const f = g.player.faith;
  if (g.level.branch !== "BRANCH_CRUCIBLE" || f.crucibleDebt <= 0) return;
  if (m.marks.get("crucible_victim")) spawnVictim(g);
  else if (!m.marks.get("crucible_demon") || coinflip()) return;
  f.crucibleDebt--;
  if (f.crucibleDebt === 0) {
    addExit(g, "exit from the Crucible of Flesh", 12);
    g.msg("Makhleb acknowledges your contrition and permits you to depart the Crucible.", "yellow");
  }
}

/** Per turn in the Crucible: Makhleb keeps sending torturers. */
export function crucibleTurn(g: Game): void {
  const p = g.player;
  if (g.level.branch !== "BRANCH_CRUCIBLE") return;
  // If you've abandoned Makhleb, nothing keeps you here.
  if (p.god !== "Makhleb" && p.faith.crucibleDebt > 0) { p.faith.crucibleDebt = 0; addExit(g, "exit from the Crucible of Flesh", 4); }
  if (p.faith.crucibleDebt <= 0 || !oneChanceIn(8)) return;
  const hostiles = g.level.monsters.filter((m) => m.marks.get("crucible_demon") && m.alive()).length;
  const max = 6 + Math.floor(p.xl / 8);
  if (hostiles < max) for (let i = 0; i < Math.min(max - hostiles, randomRange(1, 2) + (hostiles < 3 ? 1 : 0)); i++) spawnTorturer(g, coinflip());
}

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

function clearTraps(l: Game["level"]): void {
  for (const i of l.traps.keys()) l.feat[i] = F.FLOOR;
  l.traps.clear();
}

/** Remember where to come back to when leaving a god's private branch. */
function setReturn(g: Game, branch: string): void {
  const p = g.player;
  const plan = g.plan.get(branch) ?? { id: branch, parent: null, entryDepth: 1, levels: 1, runesToEnter: 0 };
  plan.parent = g.level.branch;
  plan.entryDepth = g.level.depth;
  plan.returnX = tileX(p);
  plan.returnY = tileY(p);
  g.plan.set(branch, plan);
}

function addExit(g: Game, label: string, minDist = 0): void {
  const l = g.level, p = g.player;
  const plan = g.plan.get(l.branch);
  const at = l.randomFloor((x, y) => Math.hypot(x - tileX(p), y - tileY(p)) >= minDist) ?? l.randomFloor();
  if (!at || !plan?.parent) return;
  l.set(at[0], at[1], F.BRANCH_UP);
  l.stairs.push({ x: at[0], y: at[1], feat: F.BRANCH_UP, idx: 0, destBranch: plan.parent, destDepth: plan.entryDepth, label });
  g.hooks.featChanged?.();
  g.effectBurst(at[0] + 0.5, at[1] + 0.5, 0xffa040, 1, "teleport");
}

