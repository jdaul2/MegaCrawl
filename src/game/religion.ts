// Gods and religion from Crawl 0.34 (religion.cc, god-abil.cc, god-passive.cc, god-conduct.cc,
// god-wrath.cc, god-item.cc), adapted to real time. Piety ranks, likes and dislikes, gifts and
// passives follow Crawl; invocations (godabilities.ts) use cooldowns as well as piety costs.
import { TURN_SECONDS } from "../constants";
import { DATA, type MonsterDef } from "../data";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { pickMonster } from "../dungeon/population";
import { coinflip, oneChanceIn, pick, random2, rollDice, shuffle, xChanceInY } from "../rng";
import { type Actor, SKILLS, type Skill, addStatus, hasStatus, hostileTo, tileX, tileY, mine } from "./actor";
import type { Game } from "./game";
import { ID, type Item, itemName, makeBook, makeItem, makeMissile, makeWeapon, newItem } from "./items";
import { type CloudType, hurtActor, isLiving, placeCloud } from "./magic";
import type { Monster } from "./monster";
import { type Player, pietyRank } from "./player";
import { ASH_CURSE_TILES, ashCheckBondage, ashOnExplore, beoghHealApostles, beoghOnPiety, beoghTurn, cowardiceTurn, crucibleOnKill, crucibleTurn, duelUpdate, jiyvaMutate, ruNewOffers } from "./religion_ext";
import { deleteMutation, mutLevel, mutPietyMult } from "./mutations";

export interface GodDef {
  /** Name as stored in Player.god. */
  name: string;
  title: string;
  colour: string;
  hex: number;
  /** Altar tile in public/tiles/dngn/altars. */
  tile: string;
  /** Has an altar in the Ecumenical Temple (and can appear as a random altar). */
  temple: boolean;
  /** How the god grants piety. */
  piety: "kill" | "explore" | "hurt" | "sacrifice" | "gold" | "mood" | "curses" | "none";
  likes: string;
  hates?: string;
  /** Passive powers: [rank, text]. Invocations live in godabilities.ts. */
  passives: [number, string][];
}

const G = (name: string, title: string, hex: number, tile: string, piety: GodDef["piety"], likes: string, passives: [number, string][], hates?: string, temple = true): GodDef =>
  ({ name, title, colour: `#${hex.toString(16).padStart(6, "0")}`, hex, tile, temple, piety, likes, hates, passives });

export const GODS: GodDef[] = [
  G("Zin", "Zin the Law-Giver", 0xe8e8ff, "zin", "kill", "you kill unclean or chaotic beings (demons, shapeshifters and slimes count double), or donate gold",
    [[6, "Zin cleanses your potions of mutation."]], "you use necromancy or cause chaos"),
  G("the Shining One", "the Shining One", 0xffe060, "shining_one", "kill", "you kill the undead, demons and evil beings (other kills please the Shining One a little)",
    [[1, "You and your allies gain power from killing the unholy and evil."]], "you use necromancy or poison, or attack the helpless"),
  G("Kikubaaqudgha", "Kikubaaqudgha", 0x60c040, "kikubaaqudgha", "kill", "you kill living beings",
    [[2, "Kikubaaqudgha protects you from necromantic miscasts."], [4, "Kikubaaqudgha protects you from unholy torment."]]),
  G("Yredelemnul", "Yredelemnul the Dark", 0x9040c0, "yredelemnul", "kill", "you kill living, holy or demonic beings",
    [[1, "Yredelemnul gifts you temporary undead servants when you light the torch."]], "you use holy magic"),
  G("Xom", "Xom of Chaos", 0xff60ff, "xom", "mood", "Xom likes to be entertained",
    [[0, "Xom will act on a whim - sometimes in your favour."]]),
  G("Vehumet", "Vehumet", 0xff8040, "vehumet", "kill", "you kill living beings",
    [[1, "You gain magical power from killing."], [3, "Vehumet aids your destructive spells."], [4, "Vehumet empowers your destructive spells."], [3, "Vehumet offers you knowledge of destructive magic."]]),
  G("Okawaru", "Okawaru the Warmaster", 0xffa040, "okawaru", "kill", "you kill living or undead beings",
    [[0, "Okawaru requires that you fight alone, and prevents you from gaining allies."], [5, "Okawaru gifts you throwing weapons as you gain piety."]]),
  G("Makhleb", "Makhleb the Destroyer", 0xff3020, "makhleb", "kill", "you kill anything",
    [[1, "You gain health from killing."]]),
  G("Sif Muna", "Sif Muna the Loreminder", 0x6090ff, "sif_muna", "kill", "you kill living beings",
    [[5, "Sif Muna gifts you books as you gain piety."]]),
  G("Trog", "Trog the Wrathful", 0xd03020, "trog", "kill", "you kill anything (especially wizards)",
    [[1, "Trog extends your berserk rage when you kill."], [5, "Trog gifts you melee weapons as you gain piety."]], "you cast spells"),
  G("Nemelex Xobeh", "Nemelex Xobeh the Trickster", 0xd060ff, "nemelex", "explore", "you explore the world",
    [[0, "You can draw from decks of power."], [1, "Nemelex gifts you cards as you gain piety."]]),
  G("Elyvilon", "Elyvilon the Healer", 0xa0ffff, "elyvilon", "explore", "you explore the world, or pacify hostile creatures", []),
  G("Lugonu", "Lugonu the Unformed", 0x8040ff, "lugonu", "kill", "you kill anything, or banish creatures",
    [[0, "Lugonu protects you from the effects of unwielding distortion weapons."]], undefined, false),
  G("Beogh", "Beogh the Brigand", 0xff8000, "beogh", "kill", "you kill anything, especially the priests of other gods",
    [[0, "You can recruit apostles that you defeat into your service."], [3, "Beogh sends orc apostles to challenge you in battle as you gain piety."],
      [3, "Your apostles are sometimes healed when you deal damage."], [5, "You can walk on water."]], undefined, false),
  G("Jiyva", "Jiyva the Shapeless", 0x60ff60, "jiyva", "explore", "you explore the world outside the Slime Pits",
    [[2, "Jiyva protects you from corrosive effects."], [3, "Jiyva mutates your body as you gain piety."], [5, "You may expel jellies when seriously injured."]], undefined, false),
  G("Fedhas", "Fedhas Madash", 0x40c040, "fedhas", "kill", "you kill anything except plants and fungi",
    [], "you harm plants or fungi"),
  G("Cheibriados", "Cheibriados the Contemplative", 0xc0a060, "cheibriados", "kill", "you kill non-sluggish things",
    [[0, "Cheibriados slows the effects of poison on you."], [1, "Cheibriados perfects your body and mind (stats), but you move more slowly."]], "you hasten yourself"),
  G("Ashenzari", "Ashenzari the Shackled", 0xa0a0c0, "ashenzari", "curses", "you bind your equipment with curses: piety comes from how much of it is cursed, and Ashenzari offers new curses as you explore",
    [[0, "Cursed items boost the skills of their curses, more as your piety grows; they can't be removed."], [1, "Ashenzari identifies your possessions."],
      [2, "Ashenzari reveals the unseen."], [3, "Ashenzari keeps your mind clear."], [4, "Ashenzari protects you from traps and reveals the structure of the nearby dungeon."]]),
  G("Dithmenos", "Dithmenos the Shadowed", 0x7070b0, "dithmenos", "explore", "you explore the world",
    [[1, "Dithmenos quiets all noise in your surroundings."], [2, "Your shadow sometimes tangibly mimics your attacks."]], "you use fire"),
  G("Gozag", "Gozag Ym Sagoz the Greedy", 0xffd700, "gozag", "gold", "you collect gold (Gozag has no piety - gold buys divine favour)",
    [[0, "Gozag turns your defeated foes' bodies to gold."]]),
  G("Qazlal", "Qazlal Stormbringer", 0x80c0ff, "qazlal", "kill", "you kill anything",
    [[0, "Qazlal grants you immunity to clouds."], [1, "You are surrounded by a storm."], [4, "The storm surrounding you repels missiles."]]),
  G("Ru", "Ru the Awakened", 0xff7050, "ru", "sacrifice", "you make sacrifices (Ru offers new ones as you explore)",
    [[1, "You exude an aura of power that intimidates your foes."], [2, "Your aura of power can strike those that harm you."]]),
  G("Uskayaw", "Uskayaw the Reveler", 0xff60a0, "uskayaw", "hurt", "you hurt your foes (piety drains quickly away out of combat)",
    [[3, "Uskayaw forces your foes to helplessly watch your dance."], [4, "Uskayaw forces your foes to share their pain."]]),
  G("Hepliaklqana", "Hepliaklqana the Forgotten", 0x80ffff, "hepliaklqana", "explore", "you explore the world",
    [[1, "Your ancestor manifests to aid you."], [5, "You drain nearby creatures when transferring your ancestor."]], "you gain other allies"),
  G("Wu Jian", "the Council of Wu Jian", 0xffff60, "wu_jian", "kill", "you kill anything",
    [[0, "You perform lunging strikes by moving towards foes from two squares away."], [1, "You perform spinning attacks by moving around adjacent foes."]]),
  G("Ignis", "Ignis the Dying Flame", 0xff6020, "ignis", "none", "nothing - Ignis's flame only burns lower with each invocation",
    [[0, "You are resistant to fire."]], undefined, false),
];

export const GOD_BY_NAME = new Map(GODS.map((g) => [g.name, g]));
export const godDef = (name: string | null | undefined): GodDef | undefined => (name ? GOD_BY_NAME.get(name) : undefined);
const GOOD_GODS = new Set(["Zin", "the Shining One", "Elyvilon"]);
const KILL_GODS = new Set(GODS.filter((d) => d.piety === "kill").map((d) => d.name));
const EXPLORE_RATE: Record<string, number> = { "Nemelex Xobeh": 1, Hepliaklqana: 1, Elyvilon: 1.4, Jiyva: 1.8, Dithmenos: 1.3 };
/** Tiles explored between Ru's sacrifice offers. */
export const RU_SAC_TILES = 700;

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function godColour(p: Player): number {
  return godDef(p.god)?.hex ?? 0xffffff;
}

/** "****.." style piety display (Crawl shows rank - 1 stars). */
export function pietyStars(p: Player): string {
  if (!p.god || p.god === "Gozag" || p.god === "Xom") return "";
  const n = Math.max(0, Math.min(6, p.rank() - 1));
  return "*".repeat(n) + ".".repeat(6 - n);
}

export function xomMood(piety: number): string {
  return piety < 30 ? "bored" : piety < 70 ? "a little bored" : piety < 130 ? "interested" : piety < 170 ? "amused" : "very amused";
}

// ---------------------------------------------------------------------------
// Altars
// ---------------------------------------------------------------------------

/** God of an altar spec from a vault ("altar_trog", "altar_the_shining_one", "altar_ecumenical"...). */
export function godFromAltarSpec(spec: string | undefined): string | undefined {
  if (!spec) return undefined;
  const s = spec.toLowerCase().replace(/^altar_?/, "").replace(/_/g, " ").trim();
  if (!s || s.includes("ecumenical") || s.includes("random")) return undefined;
  return GODS.find((g) => {
    const n = g.name.toLowerCase();
    return n === s || n.replace(/^the /, "") === s.replace(/^the /, "") || n.split(" ")[0] === s.split(" ")[0];
  })?.name;
}

export function templeGods(): string[] {
  return GODS.filter((g) => g.temple).map((g) => g.name);
}

/** Give every altar on the level a god (vault specs first; random otherwise). */
export function assignAltars(l: Level): void {
  if (l.branch === "BRANCH_TEMPLE") { templeAltars(l); return; }
  for (let i = 0; i < l.feat.length; i++) {
    if (l.feat[i] !== F.ALTAR || l.altars.has(i)) continue;
    let god = godFromAltarSpec(l.altarSpecs.get(i));
    if (!god) {
      if (l.branch === "BRANCH_SLIME") god = "Jiyva";
      else if (l.branch === "BRANCH_ORC" && !oneChanceIn(3)) god = "Beogh";
      else if (l.branch === "BRANCH_ABYSS" || l.branch === "BRANCH_PANDEMONIUM") god = "Lugonu";
      else god = oneChanceIn(25) ? pick(["Lugonu", "Ignis", "Jiyva"])! : pick(templeGods())!;
    }
    l.altars.set(i, god);
  }
  // Beogh's altar always stands in the first level of the Orcish Mines.
  if (l.branch === "BRANCH_ORC" && l.depth === 1 && ![...l.altars.values()].includes("Beogh")) {
    const at = l.randomFloor((x, y) => !l.stairs.some((s) => Math.abs(s.x - x) <= 2 && Math.abs(s.y - y) <= 2));
    if (at) { l.set(at[0], at[1], F.ALTAR); l.altars.set(l.idx(at[0], at[1]), "Beogh"); }
  }
}

/**
 * The Ecumenical Temple has exactly one altar per temple god. Crawl's temple maps don't name their gods, and Crawl puts
 * leftover gods in overflow temples elsewhere; here missing gods get an altar in the Temple and surplus altars are removed.
 */
function templeAltars(l: Level): void {
  const used = new Set<string>();
  for (const [i, god] of [...l.altars]) {
    if (l.feat[i] !== F.ALTAR || used.has(god)) l.altars.delete(i);
    else used.add(god);
  }
  const pool = shuffle(templeGods().filter((g) => !used.has(g)));
  for (let i = 0; i < l.feat.length; i++) {
    if (l.feat[i] !== F.ALTAR || l.altars.has(i)) continue;
    const god = pool.pop();
    if (god) l.altars.set(i, god);
    else { l.feat[i] = F.FLOOR; l.dirtyCells.add(i); }
  }
  const nearStairs = (x: number, y: number) => l.stairs.some((s) => Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1);
  const around = (x: number, y: number, ok: (f: F) => boolean) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!ok(l.get(x + dx, y + dy))) return false;
    return true;
  };
  for (const god of pool) {
    const at = l.randomFloor((x, y) => !nearStairs(x, y) && around(x, y, (f) => f === F.FLOOR))
      ?? l.randomFloor((x, y) => !nearStairs(x, y) && around(x, y, (f) => f !== F.ALTAR))
      ?? l.randomFloor((x, y) => !nearStairs(x, y))
      ?? l.randomFloor();
    if (!at) break;
    l.set(at[0], at[1], F.ALTAR);
    l.altars.set(l.idx(at[0], at[1]), god);
  }
}

export function altarGod(l: Level, x: number, y: number): string | undefined {
  return l.get(x, y) === F.ALTAR ? l.altars.get(l.idx(x, y)) : undefined;
}

// ---------------------------------------------------------------------------
// Joining and leaving
// ---------------------------------------------------------------------------

const UNDEAD_SPECIES = new Set(["SP_MUMMY", "SP_REVENANT", "SP_POLTERGEIST"]);

export function gozagFee(p: Player): number {
  return Math.min(3000, 50 + 5 * p.xl * p.xl);
}

/** Why the player can't join `god`, or null if they can. */
export function cantJoin(p: Player, god: string): string | null {
  if (p.god === god) return `You already worship ${god}.`;
  if (mutLevel(p, "MUT_FORLORN")) return "You shall have no god before yourself.";
  if ((p.faith.penance[god] ?? 0) > 0) return `${cap(god)} has not forgiven you for abandoning them.`;
  if (GOOD_GODS.has(god) && (UNDEAD_SPECIES.has(p.species.id) || p.species.id === "SP_DEMONSPAWN"))
    return `${cap(god)} does not accept worship from the unholy and undead.`;
  if ((god === "Beogh" || god === "Hepliaklqana") && p.mutations.MUT_NO_LOVE) return `${cap(god)} does not accept the loveless.`;
  if (god === "Gozag" && p.gold < gozagFee(p)) return `Gozag demands a fee of ${gozagFee(p)} gold to join (you have ${p.gold}).`;
  return null;
}

export function joinGod(g: Game, god: string): boolean {
  const p = g.player;
  const why = cantJoin(p, god);
  if (why) { g.msg(why, "lightred"); return false; }
  if (p.god) abandonGod(g, true);
  const f = p.faith;
  p.god = god;
  f.piety = god === "Ignis" ? 200 : god === "Xom" ? 100 : god === "Gozag" ? 0 : 15;
  f.frac = 0;
  f.giftTimer = 30 + random2(20);
  f.explore = 0;
  f.xomT = 60 + random2(60);
  p.marks.set("faith_rank", p.rank());
  if (god === "Gozag") {
    const fee = gozagFee(p);
    p.gold -= fee;
    g.msg(`You pay a service fee of ${fee} gold.`, "yellow");
  }
  if (god === "Ashenzari") {
    f.curseProgress = ASH_CURSE_TILES - 60;
    f.curseOffer = null;
    ashCheckBondage(g);
  }
  if (god === "Ru") { f.sacProgress = RU_SAC_TILES; ruNewOffers(p); g.msg("Ru believes you are ready to make a sacrifice.", "yellow"); }
  if (god === "Beogh") f.challengeProgress = 0;
  // Makhleb grants destruction drawn from one of the Hells.
  if (god === "Makhleb") {
    const id = pick(["MUT_MAKHLEB_DESTRUCTION_GEH", "MUT_MAKHLEB_DESTRUCTION_COC", "MUT_MAKHLEB_DESTRUCTION_TAR", "MUT_MAKHLEB_DESTRUCTION_DIS"])!;
    p.mutations[id] = 1;
    p.permMutations[id] = 1;
    g.msg(DATA.mutations[id]?.have[0] ?? "", "lightred");
  }
  if (god === "Nemelex Xobeh") f.decks = { escape: 2, destruction: 3, summoning: 2 };
  if (god === "Hepliaklqana") { f.ancestor = 0; p.marks.set("anc_wait", 1); }
  g.msg(`You are now a follower of ${godDef(god)?.title ?? god}!`, "white");
  g.vfx("divine", p.px, p.py, godColour(p), 1.2);
  g.sfx({ k: "levelUp" });
  if (god === "Okawaru" || god === "Hepliaklqana") dismissAllies(g, god);
  return true;
}

/** Okawaru (and Hepliaklqana, for non-ancestors) won't tolerate other allies. */
function dismissAllies(g: Game, god: string): void {
  let n = 0;
  for (const m of [...g.level.monsters]) {
    if (!mine(g.player, m) || m.marks.get("ancestor")) continue;
    m.team = "neutral";
    m.summonedFor = m.summonedFor > 0 ? Math.min(m.summonedFor, 2) : 4;
    n++;
  }
  if (n) g.msg(`Your allies abandon you at ${god}'s command.`, "yellow");
}

export function abandonGod(g: Game, silent = false): void {
  const p = g.player;
  const old = p.god;
  if (!old) return;
  const f = p.faith;
  if (old !== "Ignis" || f.piety > 0) f.penance[old] = Math.max(f.penance[old] ?? 0, 30 + Math.floor(f.piety / 3));
  for (const s of ["heroism", "finesse", "divine_shield", "divine_vigour", "channel_energy", "black_torch", "serpents_lash", "heavenly_storm", "slaughter", "shackles", "slimify", "time_step"]) p.status.delete(s);
  // The ancestor fades away.
  for (const lvl of g.levels.values()) for (const m of [...lvl.monsters]) if (m.marks.get("ancestor") && mine(g.player, m)) lvl.removeMonster(m);
  // Ashenzari's curses shatter; Beogh's apostles and Jiyva's slime leave with them.
  if (old === "Ashenzari") for (const it of Object.values(p.equip)) if (it?.cursed) { it.cursed = false; it.curses = []; g.msg(`The curse on your ${itemName(it)} shatters.`, "lightgrey"); }
  if (old === "Beogh") {
    for (const l of g.levels.values()) for (const m of [...l.monsters]) if (m.marks.get("apostle") && mine(g.player, m)) l.removeMonster(m);
    f.apostles = [];
  }
  if (old === "Jiyva") for (const id of Object.keys(p.mutations)) if (DATA.mutations[id]?.flags.includes("jiyva")) while (deleteMutation(g, id, true));
  if (old === "Makhleb") for (const id of Object.keys(p.mutations)) if (id.startsWith("MUT_MAKHLEB_")) { delete p.mutations[id]; delete p.permMutations[id]; }
  p.god = null;
  f.piety = 0;
  f.ashSkills = [];
  f.wrathT = 30 + random2(60);
  p.recalc();
  g.msg(silent ? `You abandon ${old}.` : "You have lost your religion!", "lightred");
  g.msg(`${cap(old)} will remember this.`, "lightred");
}

// ---------------------------------------------------------------------------
// Piety
// ---------------------------------------------------------------------------

/** Announce rank changes (new invocations are put on the action bar by syncActionBar). */
function checkRank(g: Game): void {
  const p = g.player;
  const was = p.marks.get("faith_rank") ?? 0;
  const now = p.rank();
  if (now === was) return;
  p.marks.set("faith_rank", now);
  const d = godDef(p.god);
  if (!d) return;
  if (now > was) {
    g.msg(now >= 6 ? `You feel a surge of divine interest from ${d.name}.` : `${cap(d.name)} is pleased with you.`, "yellow");
    for (const [r, text] of d.passives) if (r > was && r <= now && r > 0) g.msg(text, "lightcyan");
    g.vfx("divine", p.px, p.py, d.hex, 0.8);
  } else {
    g.msg(`You feel ${d.name}'s attention fade a little.`, "yellow");
  }
}

export function gainPiety(g: Game, amount: number): void {
  const p = g.player;
  const f = p.faith;
  if (!p.god || p.god === "Gozag" || p.god === "Xom" || p.god === "Ignis" || amount <= 0) return;
  amount *= mutPietyMult(p);
  const scale = f.piety < 100 ? 1 : f.piety < 160 ? 0.6 : 0.35;
  f.frac += amount * scale;
  const whole = Math.floor(f.frac);
  if (whole <= 0) return;
  f.frac -= whole;
  const before = f.piety;
  f.piety = Math.min(200, f.piety + whole);
  f.giftTimer -= f.piety - before;
  if (p.god === "Beogh") beoghOnPiety(g, f.piety - before);
  checkRank(g);
}

export function losePiety(g: Game, amount: number): void {
  const p = g.player;
  if (!p.god || amount <= 0) return;
  p.faith.piety = Math.max(0, p.faith.piety - amount);
  checkRank(g);
  if (p.faith.piety === 0 && p.god !== "Ignis" && p.god !== "Xom" && p.god !== "Gozag") {
    g.msg(`${cap(p.god)} has abandoned you!`, "lightred");
    abandonGod(g, true);
  }
}

function killValue(p: Player, m: Monster): number {
  const hd = m.def.hd;
  let v = (hd * 2 + 6) / (18 + hd);
  if (p.xl > hd * 2 + 2) v *= 0.4;
  return v;
}

const isEvil = (m: Monster) => m.def.holiness.includes("undead") || m.def.holiness.includes("demonic");
const isChaotic = (m: Monster) => m.def.holiness.includes("demonic") || m.def.flags.includes("unstable") || m.def.flags.includes("amorphous") || /shapeshifter|chaos spawn|jelly|slime/.test(m.def.name);

/** Called from Game.killMonster. */
export function religionOnKill(g: Game, m: Monster, killer: Actor | null): void {
  const p = g.player;
  const byUs = killer === p || killer?.team === "player";
  if (!byUs || m.team === "player") return;
  const god = p.god;
  if (god === "Fedhas" && m.def.holiness.includes("plant") && killer === p) {
    g.msg("You feel guilty for harming a plant.", "lightred");
    losePiety(g, 3 + random2(3));
    return;
  }
  if (!god || m.summonedFor > 0 || m.isFirewood()) return;
  const r = p.rank();
  const v = killValue(p, m);
  // Piety
  if (KILL_GODS.has(god)) {
    let mult = 1;
    if (god === "Zin") mult = isChaotic(m) ? 1.6 : 0.35;
    else if (god === "the Shining One") mult = isEvil(m) ? 1.5 : 0.4;
    else if (god === "Yredelemnul") mult = isLiving(m) || m.def.holiness.includes("holy") || m.def.holiness.includes("demonic") ? 1 : 0;
    else if (god === "Kikubaaqudgha" || god === "Vehumet" || god === "Sif Muna") mult = isLiving(m) ? 1 : 0.6;
    else if (god === "Cheibriados") mult = m.def.speed >= 10 ? (m.def.speed > 10 && xChanceInY(m.def.speed - 10, 10) ? 2.6 : 1.33) : 0;
    else if (god === "Trog" && m.spells.length) mult = 1.6;
    if (mult > 0) gainPiety(g, v * mult);
  }
  // Passives
  if (god === "the Shining One" && r >= 1 && isEvil(m)) {
    p.hp = Math.min(p.maxHp, p.hp + 1 + random2(Math.max(1, m.def.hd)));
    p.mp = Math.min(p.maxMp, p.mp + random2(1 + Math.floor(m.def.hd / 3)));
  }
  if (god === "Makhleb" && r >= 1 && xChanceInY(p.faith.piety + 30, 230)) {
    const heal = 1 + random2(Math.max(1, m.def.hd + Math.floor(p.xl / 2)));
    p.hp = Math.min(p.maxHp, p.hp + heal);
    g.msg("You feel a little better.", "green");
  }
  if (god === "Makhleb" && mutLevel(p, "MUT_MAKHLEB_MARK_HAEMOCLASM") && xChanceInY(1, 4)) {
    g.explodeAt(m.px, m.py, p, { n: 2, s: 5 + Math.floor(p.xl / 3) }, "BEAM_MMISSILE", 1, "spray of gore", "player");
  }
  if (god === "Vehumet" && r >= 1 && xChanceInY(p.faith.piety + 20, 260)) {
    const mp = 1 + random2(Math.max(1, Math.floor(m.def.hd / 2)));
    p.mp = Math.min(p.maxMp, p.mp + mp);
    g.msg("You feel a surge of power.", "lightblue");
  }
  if (god === "Trog" && hasStatus(p, "berserk")) p.status.set("berserk", (p.status.get("berserk") ?? 0) + 1 + random2(3));
  if (god === "Gozag") {
    const gold = newItem("gold", "gold");
    gold.quantity = 2 + random2(4 + m.def.hd * 3);
    g.level.dropItem(gold, m.tx, m.ty);
    g.effectBurst(m.px, m.py, 0xffd700, 0.5, "buff:gold");
  }
  if (god === "Yredelemnul" && hasStatus(p, "black_torch") && r >= 1 && isLiving(m)) reap(g, m, "harvest");
  if (m.marks.get("bound_soul") && god === "Yredelemnul") reap(g, m, "bound");
  if (god === "Okawaru" && m.marks.get("duel")) {
    g.msg("Okawaru is pleased by your victory in single combat!", "yellow");
    p.hp = Math.min(p.maxHp, p.hp + Math.floor((p.maxHp - p.hp) / 2));
    gainPiety(g, 3 + v * 2);
  }
  crucibleOnKill(g, m);
  if (god === "Wu Jian" && hasStatus(p, "heavenly_storm")) {
    addStatus(p, "heavenly_storm", 2);
    p.marks.set("storm_slay", Math.min(12, (p.marks.get("storm_slay") ?? 0) + 1));
  }
}

/** Yredelemnul's reaping: the slain rise as undead servants. */
function reap(g: Game, m: Monster, kind: "harvest" | "bound"): void {
  const name = kind === "bound" ? "bound soul" : m.def.hd >= 12 ? pick(["wraith", "phantom"])! : m.def.hd >= 6 ? "phantom" : "zombie";
  const def = DATA.monsterByName.get(name);
  if (!def) return;
  const z = g.summonAt(m.tx, m.ty, "player", def, kind === "bound" ? 0 : TURN_SECONDS * 30, 2);
  if (!z) return;
  z.marks.set("yred", 1);
  if (kind === "bound") { z.maxHp = Math.max(z.maxHp, Math.floor(m.maxHp * 0.8)); z.hp = z.maxHp; }
  g.effectBurst(z.px, z.py, 0x9040c0, 0.8, "BEAM_NEG");
  g.msg(kind === "bound" ? `${cap(m.name(true))}'s soul is bound to your service!` : `${cap(m.name(true))} rises to serve Yredelemnul!`, "lightmagenta");
}

/** Newly explored squares (from Game.updateVisibility). */
export function religionOnExplore(g: Game, n: number): void {
  const p = g.player;
  const f = p.faith;
  if (!p.god || n <= 0) return;
  if (p.god === "Ru") {
    const before = f.sacProgress;
    f.sacProgress += n;
    if (before < RU_SAC_TILES && f.sacProgress >= RU_SAC_TILES && ruNewOffers(p).length) g.msg("Ru believes you are ready to make a new sacrifice.", "yellow");
    return;
  }
  if (p.god === "Ashenzari") { ashOnExplore(g, n); return; }
  const rate = EXPLORE_RATE[p.god];
  if (!rate || (p.god === "Jiyva" && g.level.branch === "BRANCH_SLIME")) return;
  f.explore += n;
  while (f.explore >= 100) {
    f.explore -= 100;
    gainPiety(g, rate);
  }
}

/** The player damaged a monster (Uskayaw's piety; pain bonds). */
export function religionOnHurtFoe(g: Game, m: Monster, dmg: number): void {
  const p = g.player;
  if (p.god === "Beogh") beoghHealApostles(g, dmg);
  if (p.god !== "Uskayaw" || dmg <= 0 || m.team === "player") return;
  gainPiety(g, 0.6 + Math.min(2, dmg / 12));
  p.marks.set("usk_last", g.time);
}

// ---------------------------------------------------------------------------
// Conducts
// ---------------------------------------------------------------------------

/** A spell was cast successfully. */
export function religionOnCast(g: Game, spellId: string): void {
  const p = g.player;
  const sp = DATA.spells[spellId];
  if (!p.god || !sp) return;
  const schools = sp.schools.map((s) => s.toLowerCase());
  if (p.god === "Trog") {
    g.msg("Trog is displeased by your use of magic!", "lightred");
    losePiety(g, sp.level * 2);
  } else if (GOOD_GODS.has(p.god) && schools.includes("necromancy")) {
    g.msg(`${cap(p.god)} does not appreciate your use of unholy magic!`, "lightred");
    losePiety(g, sp.level * 3);
  } else if (p.god === "the Shining One" && /POISON|VENOM|MEPHITIC|OLGREB/.test(spellId)) {
    g.msg("The Shining One frowns upon poison.", "lightred");
    losePiety(g, sp.level * 2);
  } else if (p.god === "Dithmenos" && schools.includes("fire")) {
    g.msg("Dithmenos hates the use of fire!", "lightred");
    losePiety(g, sp.level * 2);
  } else if (p.god === "Yredelemnul" && /HOLY|DISPEL_UNDEAD/.test(spellId)) {
    losePiety(g, sp.level * 2);
  }
}

/** You stabbed a helpless foe (TSO frowns on it). */
export function religionOnStab(g: Game): void {
  if (g.player.god === "the Shining One" && oneChanceIn(2)) {
    g.msg("The Shining One frowns upon your dishonourable attack.", "lightred");
    losePiety(g, 2);
  }
}

/** Okawaru forbids allies; Hepliaklqana only tolerates your ancestor. */
export function godForbidsAllies(p: Player): string | null {
  if (p.god === "Okawaru") return "Okawaru forbids you from gaining allies!";
  if (p.mutations.MUT_NO_LOVE) return "You have sacrificed love: nothing will follow you.";
  return null;
}

// ---------------------------------------------------------------------------
// Melee and damage passives
// ---------------------------------------------------------------------------

/** After the player's melee attack lands (dmg already dealt). */
export function religionAfterMelee(g: Game, target: Monster, dmg: number): void {
  const p = g.player;
  const r = p.rank();
  if (hasStatus(p, "slimify") && target.alive() && !target.def.unique && target.summonedFor <= 0 && target.def.hd <= 4 + Math.floor(p.faith.piety / 12)) {
    p.status.delete("slimify");
    const def = DATA.monsterByName.get("slime creature") ?? DATA.monsterByName.get("jelly");
    const x = target.tx, y = target.ty;
    g.msg(`${cap(target.name(true))} is turned into a slime!`, "lightgreen");
    g.effectBurst(target.px, target.py, 0x60ff60, 0.9, "BEAM_ACID");
    target.experienceGiven = true;
    g.killMonster(target, null, "slimify");
    if (def) { const s = g.summonAt(x, y, "player", def, 0, 1); if (s) s.summonedFor = 0; }
    return;
  }
  if (!target.alive() && p.god !== "Makhleb") return;
  if (hasStatus(p, "slaughter") && dmg > 0) p.hp = Math.min(p.maxHp, p.hp + Math.max(1, Math.floor(dmg / 3)));
  if (p.god === "Makhleb" && mutLevel(p, "MUT_MAKHLEB_MARK_ATROCITY") && dmg > 0 && oneChanceIn(3)) p.hp = Math.min(p.maxHp, p.hp + Math.ceil(dmg / 4));
  if (!target.alive()) return;
  if (p.god === "Dithmenos" && r >= 2 && oneChanceIn(3)) {
    g.effectBurst(target.px, target.py, 0x202040, 0.6, "BEAM_NEG");
    g.msg("Your shadow strikes too!", "darkgrey");
    hurtActor(g, p, target, Math.max(1, Math.floor(dmg * 0.6) + random2(3)), "BEAM_MMISSILE", "shadow's strike", "full");
  }
  if (p.god === "Uskayaw" && r >= 3 && oneChanceIn(5)) {
    const watchers = g.visibleFoes(p, 7).filter((a) => a !== target && !a.isPlayer);
    const w = pick(watchers);
    if (w && !g.willpowerResists(w, 20 + p.faith.piety / 2)) {
      addStatus(w, "paralysed", 1 + random2(2));
      g.msg(`${cap(w.name(true))} is captivated by your dance!`, "lightmagenta");
    }
  }
  if (p.god === "Uskayaw" && r >= 4 && dmg > 0 && oneChanceIn(3)) {
    for (const a of g.visibleFoes(p, 7)) {
      if (a === target || a.isPlayer || Math.hypot(a.px - target.px, a.py - target.py) > 2.5) continue;
      hurtActor(g, p, a, Math.max(1, Math.floor(dmg / 4)), "BEAM_MMISSILE", "shared pain");
    }
  }
}

/** A monster hit the player in melee (after damage). */
export function religionOnPlayerHit(g: Game, m: Monster, dmg: number): void {
  const p = g.player;
  if (!m.alive() || g.over) return;
  if (p.god === "Ru" && p.rank() >= 2 && dmg > 0 && oneChanceIn(4)) {
    g.effectBurst(m.px, m.py, 0xff7050, 0.6, "BEAM_MMISSILE");
    if (coinflip()) { g.msg(`Your aura of power strikes ${m.name(true)}!`, "lightmagenta"); hurtActor(g, p, m, rollDice(2, 4 + Math.floor(p.xl / 3)), "BEAM_MMISSILE", "aura of power"); }
    else { g.msg(`Your aura of power pins ${m.name(true)} in place!`, "lightmagenta"); addStatus(m, "paralysed", 1.5); }
  }
  if (p.worships("Jiyva", 5) && p.hp < p.maxHp / 3 && oneChanceIn(3)) {
    const def = DATA.monsterByName.get("jelly");
    if (def && g.summonAt(tileX(p), tileY(p), "player", def, TURN_SECONDS * 40, 2)) g.msg("You expel a jelly!", "lightgreen");
  }
}

/** Projectiles: Qazlal's storm repels missiles (rank 4). */
export function godDeflects(p: Player): boolean {
  return p.worships("Qazlal", 4);
}

/** Movement step between squares: Wu Jian's lunges and whirlwinds. */
export function religionOnStep(g: Game, fromX: number, fromY: number, toX: number, toY: number): void {
  const p = g.player;
  if (p.god !== "Wu Jian" || !g.canAct()) return;
  if (g.time - (p.marks.get("wu_last") ?? -9) < TURN_SECONDS * 0.8) return;
  const dx = Math.sign(toX - fromX), dy = Math.sign(toY - fromY);
  let did = false;
  // Lunge: moving towards a foe two squares away.
  const lt = g.level.monsterAt(toX + dx, toY + dy);
  if (lt && lt.alive() && hostileTo(p, lt) && !lt.isFirewood() && g.seen.has(lt.uid)) {
    g.msg("You lunge!", "yellow");
    g.effectBurst(lt.px, lt.py, 0xffff60, 0.5, "hit");
    p.marks.set("martial", 1);
    g.playerMeleeHit(lt, false, { noStab: true });
    p.marks.delete("martial");
    did = true;
  }
  // Whirlwind: moving around adjacent foes.
  if (p.rank() >= 1) {
    for (const m of [...g.level.monsters]) {
      if (!m.alive() || !hostileTo(p, m) || m === lt || m.isFirewood()) continue;
      const a0 = Math.max(Math.abs(m.tx - fromX), Math.abs(m.ty - fromY));
      const a1 = Math.max(Math.abs(m.tx - toX), Math.abs(m.ty - toY));
      if (a0 !== 1 || a1 !== 1) continue;
      if (!did) g.msg("You spin and strike!", "yellow");
      g.playerMeleeHit(m, true, { noStab: true });
      did = true;
    }
  }
  if (did) {
    p.marks.set("wu_last", g.time);
    if (hasStatus(p, "heavenly_storm")) { p.marks.set("storm_slay", Math.min(12, (p.marks.get("storm_slay") ?? 0) + 1)); addStatus(p, "heavenly_storm", 1); }
  }
}

// ---------------------------------------------------------------------------
// Per-turn processing
// ---------------------------------------------------------------------------

export function religionTurn(g: Game): void {
  const p = g.player;
  const f = p.faith;
  wrathTurn(g);
  crucibleTurn(g);
  duelUpdate(g);
  cowardiceTurn(g);
  if (!p.god) return;
  const god = p.god;
  const r = p.rank();
  // Piety slowly decays for gods who reward killing; Uskayaw's drains fast outside combat.
  // Half as fast as Crawl's: real time leaves you longer between fights than turns do.
  if (god === "Uskayaw") {
    if (f.piety > 0 && g.time - (p.marks.get("usk_last") ?? 0) > TURN_SECONDS * 3 && oneChanceIn(4)) losePietyQuiet(g, 1);
  } else if (KILL_GODS.has(god) && f.piety > 15 && oneChanceIn(240)) losePietyQuiet(g, 1);
  maybeGift(g);
  switch (god) {
    case "Xom": xomTurn(g); break;
    case "Qazlal": if (r >= 1) qazlalStorm(g); break;
    case "Hepliaklqana": ancestorTurn(g); break;
    case "Cheibriados":
      // Not the speed you wake with after dying: you didn't ask for that.
      if (p.status.has("hasted")) {
        p.status.delete("hasted");
        g.msg("Cheibriados forbids haste! You feel yourself slow down.", "lightred");
        losePiety(g, 5);
      }
      break;
    case "Beogh": beoghTurn(g); break;
    case "Ashenzari":
      if (r >= 4 && oneChanceIn(3)) {
        const l = g.level, px = tileX(p), py = tileY(p);
        for (let y = py - 12; y <= py + 12; y++) for (let x = px - 12; x <= px + 12; x++) if (l.inBounds(x, y) && (x - px) ** 2 + (y - py) ** 2 <= 144) l.explored[l.idx(x, y)] = 1;
      }
      if (r >= 1) for (const it of p.inventory) if (!ID.isKnown(it)) { ID.identify(it); g.msg(`Ashenzari reveals: ${itemName(it)}.`, "lightcyan"); }
      if (r >= 3 && hasStatus(p, "confused")) { p.status.delete("confused"); g.msg("Ashenzari clears your mind.", "lightcyan"); }
      break;
    case "Ru":
      if (r >= 1) for (const m of g.level.monsters) {
        if (!hostileTo(p, m) || !m.alive() || Math.max(Math.abs(m.tx - tileX(p)), Math.abs(m.ty - tileY(p))) > 1 || !oneChanceIn(10)) continue;
        addStatus(m, "dazed", TURN_SECONDS);
        if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} is awed by your power.`, "lightmagenta");
      }
      break;
    case "Sif Muna":
      if (hasStatus(p, "channel_energy")) p.mp = Math.min(p.maxMp, p.mp + 1 + Math.floor(p.skill("invocations") / 4));
      break;
    case "Zin":
      if (hasStatus(p, "sanctuary")) {
        const sx = p.marks.get("sanct_x") ?? tileX(p), sy = p.marks.get("sanct_y") ?? tileY(p);
        for (const m of g.level.monsters) if (m.team === "hostile" && Math.hypot(m.tx - sx, m.ty - sy) <= 4.5) { addStatus(m, "afraid", TURN_SECONDS * 2); m.state = "flee"; }
      }
      break;
  }
  // Fathomless Shackles: foes near you are slowed and drained.
  if (hasStatus(p, "shackles")) {
    for (const m of g.visibleFoes(p, 4)) if (!m.isPlayer) { addStatus(m, "slowed", TURN_SECONDS * 2); if (oneChanceIn(3)) hurtActor(g, p, m, rollDice(1, 4 + Math.floor(p.xl / 4)), "BEAM_NEG", "grip of Yredelemnul"); }
  }
}

function losePietyQuiet(g: Game, n: number): void {
  const p = g.player;
  p.faith.piety = Math.max(0, p.faith.piety - n);
  checkRank(g);
}

// ---------------------------------------------------------------------------
// Gifts
// ---------------------------------------------------------------------------

const DESTRUCTIVE_SCHOOLS = ["Conjuration", "Fire", "Ice", "Air", "Earth", "Alchemy"];

export function isDestructive(id: string): boolean {
  const sp = DATA.spells[id];
  if (!sp) return false;
  if (sp.flags.includes("helpful") || sp.flags.includes("selfench") || sp.flags.includes("escape")) return false;
  return sp.schools.some((s) => DESTRUCTIVE_SCHOOLS.some((d) => s.startsWith(d)));
}

function gift(g: Game, it: Item, from: string): void {
  const p = g.player;
  g.level.dropItem(it, tileX(p), tileY(p));
  g.msg(`${cap(from)} grants you a gift!`, "yellow");
  g.vfx("divine", p.px, p.py, godColour(p), 0.9);
}

function maybeGift(g: Game): void {
  const p = g.player;
  const f = p.faith;
  if (f.giftTimer > 0 || !p.god) return;
  const r = p.rank();
  const depth = g.depthLevel();
  let gave = false;
  switch (p.god) {
    case "Trog":
      if (r >= 5) {
        let w = makeWeapon(depth + 6);
        for (let i = 0; i < 20 && (DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS" || !w.brand || w.brand === "SPWPN_NORMAL"); i++) w = makeWeapon(depth + 6);
        if (w.brand === "SPWPN_HOLY_WRATH") w.brand = "SPWPN_FLAMING";
        gift(g, w, "Trog");
        gave = true;
      }
      break;
    case "Okawaru":
      if (r >= 5) {
        const m = makeMissile(depth + 5, pick(["MI_JAVELIN", "MI_BOOMERANG", "MI_DART", "MI_JAVELIN"]));
        m.quantity = Math.max(m.quantity, 6 + random2(8));
        gift(g, m, "Okawaru");
        gave = true;
      }
      break;
    case "Sif Muna":
      if (r >= 5) {
        let b = makeBook(depth + 5);
        for (let i = 0; i < 30 && (b.sub === "BOOK_PARCHMENT" || (b.spells ?? []).every((s) => p.library.has(s))); i++) b = makeBook(depth + 5);
        gift(g, b, "Sif Muna");
        gave = true;
      }
      break;
    case "Nemelex Xobeh":
      if (r >= 1) {
        const deck = pick(["escape", "destruction", "summoning"])!;
        f.decks[deck] = Math.min(12, (f.decks[deck] ?? 0) + 2 + random2(3));
        g.msg(`Nemelex Xobeh adds cards to your deck of ${deck}.`, "lightmagenta");
        gave = true;
      }
      break;
    case "Jiyva":
      if (r >= 3) { jiyvaMutate(g); gave = true; }
      break;
    case "Vehumet":
      if (r >= 3) {
        const maxLv = Math.min(9, 1 + Math.floor(p.xl / 3) + (r >= 5 ? 1 : 0));
        const opts = Object.values(DATA.spells).filter((s) => s.level <= maxLv && s.level >= Math.max(1, maxLv - 3) && isDestructive(s.id) && !p.library.has(s.id)
          && Object.values(DATA.items.books).some((b) => b.spells.includes(s.id)));
        const sp = pick(opts);
        if (sp) {
          p.library.add(sp.id);
          g.msg(`Vehumet offers you knowledge of ${sp.name}. (It is now in your library.)`, "lightblue");
          g.vfx("divine", p.px, p.py, 0xff8040, 0.8);
          gave = true;
        }
      }
      break;
  }
  if (gave) {
    f.gifts++;
    f.giftTimer = 35 + random2(30) + f.gifts * 8;
  }
}

// ---------------------------------------------------------------------------
// Wrath
// ---------------------------------------------------------------------------

function wrathSummon(g: Game, names: string[], n: number, secs: number, berserk = false): number {
  const p = g.player;
  let made = 0;
  for (let i = 0; i < n; i++) {
    const def = DATA.monsterByName.get(pick(names)!);
    if (!def) continue;
    const m = g.summonAt(tileX(p), tileY(p), "hostile", def, secs, 4);
    if (!m) continue;
    if (berserk) addStatus(m, "berserk", secs);
    made++;
  }
  return made;
}

function smite(g: Game, god: string, dice: [number, number], flavour = "BEAM_MMISSILE", what = "divine wrath"): void {
  const p = g.player;
  g.vfx("divine", p.px, p.py, godDef(god)?.hex ?? 0xffffff, 1);
  hurtActor(g, null, p, rollDice(dice[0], dice[1]), flavour, what);
}

function divineWrath(g: Game, god: string): void {
  const p = g.player;
  const lv = Math.max(1, Math.floor(p.xl / 3));
  const deep = g.depthLevel() + 2;
  g.msg(`${cap(god)}'s wrath finds you!`, "lightred");
  switch (god) {
    case "Trog": wrathSummon(g, p.xl > 15 ? ["troll", "two-headed ogre"] : ["ogre", "black bear"], 1 + random2(2), 40, true); break;
    case "Okawaru": wrathSummon(g, p.xl > 12 ? ["orc warrior", "orc knight", "centaur warrior"] : ["orc warrior", "gnoll sergeant"], 2 + random2(2), 40); break;
    case "Makhleb": wrathSummon(g, p.xl > 15 ? ["hellwing", "red devil", "smoke demon"] : ["crimson imp", "red devil", "ufetubus"], 2, 40); smite(g, god, [2, 3 + lv], "BEAM_FIRE", "hellfire"); break;
    case "Kikubaaqudgha": smite(g, god, [3, 3 + lv], "BEAM_NEG", "torment"); wrathSummon(g, ["zombie", "phantom"], 2, 40); break;
    case "Yredelemnul": wrathSummon(g, p.xl > 12 ? ["wraith", "phantom", "wight"] : ["zombie", "phantom"], 2 + random2(2), 45); break;
    case "the Shining One": smite(g, god, [3, 4 + lv], "BEAM_HOLY", "holy fire"); wrathSummon(g, ["daeva", "cherub"], 1, 40); addStatus(p, "silenced", 8); break;
    case "Zin": addStatus(p, "paralysed", 2); addStatus(p, "confused", 6); g.msg("Zin's recitation rings in your ears!", "white"); break;
    case "Elyvilon": addStatus(p, "slowed", 6); g.msg("Elyvilon withholds healing from you.", "lightgrey"); p.marks.set("no_heal_until", g.time + 30); break;
    case "Sif Muna": p.mp = 0; addStatus(p, "confused", 6); g.msg("Sif Muna drains your mind!", "lightblue"); break;
    case "Vehumet": smite(g, god, [3, 4 + lv], pick(["BEAM_FIRE", "BEAM_COLD", "BEAM_ELECTRICITY"])!, "destructive blast"); break;
    case "Nemelex Xobeh": if (coinflip()) g.teleportPlayer(); addStatus(p, "slowed", 6); wrathMonsters(g, deep, 2); break;
    case "Lugonu": wrathSummon(g, ["ufetubus", "hellwing", "red devil", "lemure"], 2 + random2(2), 40); if (coinflip()) g.teleportPlayer(); break;
    case "Jiyva": wrathSummon(g, ["jelly", "acid blob"], 2 + random2(2), 40); addStatus(p, "corroded", 15); break;
    case "Fedhas": wrathSummon(g, ["oklob plant", "briar patch", "ballistomycete"], 3, 50); break;
    case "Cheibriados": addStatus(p, "slowed", 15); g.msg("Cheibriados slows you down.", "lightred"); break;
    case "Ashenzari": addStatus(p, "confused", 6); g.drainPlayer(2 + random2(4)); break;
    case "Dithmenos": wrathSummon(g, ["shadow", "shadow imp"], 2, 40); addStatus(p, "blind", 6); break;
    case "Gozag": { const lost = Math.floor(p.gold * (0.15 + random2(15) / 100)); p.gold -= lost; g.msg(`Gozag takes ${lost} gold from you!`, "lightred"); wrathMonsters(g, deep, 2); break; }
    case "Qazlal": smite(g, god, [3, 3 + lv], pick(["BEAM_FIRE", "BEAM_COLD", "BEAM_ELECTRICITY"])!, "elemental storm"); break;
    case "Ru": addStatus(p, "paralysed", 2); smite(g, god, [2, 4 + lv], "BEAM_MMISSILE", "aura of power"); break;
    case "Uskayaw": addStatus(p, "paralysed", 2); addStatus(p, "slowed", 8); break;
    case "Hepliaklqana": wrathSummon(g, ["phantom", "wraith"], 2, 40); addStatus(p, "confused", 5); break;
    case "Wu Jian": smite(g, god, [3, 3 + lv], "BEAM_MMISSILE", "flurry of blows"); addStatus(p, "dazed", 4); break;
    case "Ignis": smite(g, god, [3, 4 + lv], "BEAM_FIRE", "dying flame"); wrathSummon(g, ["fire elemental"], 1, 40); break;
    case "Xom": xomAct(g, false); break;
    default: smite(g, god, [2, 4 + lv]);
  }
}

function wrathMonsters(g: Game, depth: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const def = pickMonster(g.level.branch, Math.min(27, depth), false);
    if (def) g.summonAt(tileX(g.player), tileY(g.player), "hostile", def, 40, 4);
  }
}

function wrathTurn(g: Game): void {
  const f = g.player.faith;
  const angry = Object.entries(f.penance).filter(([, v]) => v > 0);
  if (!angry.length) return;
  f.wrathT -= TURN_SECONDS;
  if (f.wrathT <= 0) {
    f.wrathT = 60 + random2(90);
    const [god] = pick(angry)!;
    if (g.level.branch !== "BRANCH_TEMPLE") {
      divineWrath(g, god);
      f.penance[god] = Math.max(0, (f.penance[god] ?? 0) - (10 + random2(15)));
    }
  }
  if (oneChanceIn(15)) for (const [god] of angry) f.penance[god] = Math.max(0, (f.penance[god] ?? 0) - 1);
  for (const [god] of angry) if ((f.penance[god] ?? 0) <= 0) { delete f.penance[god]; g.msg(`${cap(god)} seems mollified.`, "lightgrey"); }
}

// ---------------------------------------------------------------------------
// Xom
// ---------------------------------------------------------------------------

function xomTurn(g: Game): void {
  const p = g.player;
  const f = p.faith;
  if (oneChanceIn(8)) f.piety = Math.max(0, Math.min(200, f.piety + random2(11) - 5));
  const danger = g.visibleHostiles().length > 0;
  f.xomT -= TURN_SECONDS * (danger ? 2 : 1);
  if (f.xomT > 0) return;
  f.xomT = 50 + random2(100);
  xomAct(g, random2(400) < 220 + f.piety);
}

const XOM_SAYS_GOOD = ["Xom grants you a boon!", "\"Go forth and entertain me!\"", "Xom smiles on you.", "\"Let's see what you can do with this!\""];
const XOM_SAYS_BAD = ["Xom thinks this is hilarious!", "\"Whoops!\"", "Xom's attention turns to you.", "\"Time for a twist!\""];

export function xomAct(g: Game, good: boolean): void {
  const p = g.player;
  const foes = g.visibleFoes(p, 8).filter((a) => !a.isPlayer) as Monster[];
  g.msg(pick(good ? XOM_SAYS_GOOD : XOM_SAYS_BAD)!, "lightmagenta");
  g.vfx("divine", p.px, p.py, 0xff60ff, 0.9);
  const depth = g.depthLevel();
  if (good) {
    const acts: (() => void)[] = [
      () => { p.hp = p.maxHp; p.mp = p.maxMp; g.msg("You feel much better.", "green"); g.vfx("heal", p.px, p.py); },
      () => { addStatus(p, "hasted", 20); addStatus(p, "might", 20); g.msg("You feel quick and mighty!", "yellow"); },
      () => {
        const n = 2 + random2(3);
        for (let i = 0; i < n; i++) { const d = pickMonster(g.level.branch, Math.min(27, depth + 3), false); if (d) g.summonAt(tileX(p), tileY(p), "player", d, 40, 3); }
        g.msg("Xom sends you some playmates!", "lightgreen");
      },
      () => { const it = makeItem(depth + 5); gift(g, it, "Xom"); },
    ];
    if (foes.length) acts.push(
      () => { for (const m of foes) addStatus(m, pick(["slowed", "confused", "paralysed"])!, 4 + random2(5)); g.msg("Xom plays with your foes.", "lightmagenta"); },
      () => { const m = pick(foes)!; g.polymorph(m); },
      () => { const m = pick(foes)!; g.explodeAt(m.px, m.py, p, { n: 3, s: 8 + depth }, "BEAM_FIRE", 2, "explosion of Xom", "player"); },
      () => { for (const m of foes) if (oneChanceIn(2)) g.blinkActor(m, 12); g.msg("Your foes are scattered!", "lightmagenta"); },
    );
    pick(acts)!();
  } else {
    const acts: (() => void)[] = [
      () => g.teleportPlayer(),
      () => { addStatus(p, "confused", 5); g.msg("You feel very confused.", "magenta"); },
      () => { g.noise(tileX(p), tileY(p), 25); g.msg("Xom roars with laughter!", "lightmagenta"); },
      () => { addStatus(p, "slowed", 8); },
      () => { wrathMonsters(g, depth + 2, 1 + random2(2)); g.msg("Xom summons some company for you.", "lightred"); },
    ];
    const allies = g.level.monsters.filter((m) => mine(g.player, m) && m.alive());
    if (allies.length) acts.push(() => g.polymorph(pick(allies)!));
    pick(acts)!();
  }
}

// ---------------------------------------------------------------------------
// Qazlal's storm
// ---------------------------------------------------------------------------

function qazlalStorm(g: Game): void {
  const p = g.player;
  const r = p.rank();
  const radius = 2 + Math.floor(r / 2);
  const foes = g.visibleFoes(p, radius + 0.5).filter((a) => !a.isPlayer) as Monster[];
  if (!foes.length || random2(100) >= 8 + r * 6) return;
  const m = pick(foes)!;
  const kind = random2(3);
  if (kind === 0) {
    g.effectBurst(m.px, m.py, 0xc0e0ff, 0.6, "strike:BEAM_ELECTRICITY:SPELL_LIGHTNING_BOLT", p);
    hurtActor(g, p, m, rollDice(2, 3 + r), "BEAM_ELECTRICITY", "bolt of lightning");
  } else {
    const t: CloudType = kind === 1 ? "fire" : "freezing";
    placeCloud(g, m.tx, m.ty, t, TURN_SECONDS * 3, p, 10 + r * 6);
  }
}

// ---------------------------------------------------------------------------
// Hepliaklqana's ancestor
// ---------------------------------------------------------------------------

export const ANCESTOR_KINDS: Record<string, string> = {
  knight: "Knight - sturdy, armoured and wielding a weapon",
  battlemage: "Battlemage - casts magic darts and flames, later bolts of fire",
  hexer: "Hexer - slows and confuses its foes",
};

function ancestorDef(p: Player): MonsterDef {
  const base = DATA.monsterByName.get("ancestor")!;
  const xl = p.xl;
  const kind = p.faith.ancestorKind;
  const hp = kind === "knight" ? 15 + xl * 6 : 10 + xl * 4;
  return {
    ...base,
    hd: xl,
    hp10x: hp * 10,
    ac: (kind === "knight" ? 4 : 1) + Math.floor(xl / (kind === "knight" ? 2 : 4)),
    ev: 6 + Math.floor(xl / 3),
    will: 10 + xl * 3,
    willPerHd: false,
    attacks: [{ type: "hit", damage: kind === "knight" ? 4 + Math.floor(xl * 1.1) : 3 + Math.floor(xl / 2), flavour: null }],
    flags: base.flags.filter((x) => x !== "insubstantial"),
  };
}

function ancestorSpells(p: Player): Monster["spells"] {
  const k = p.faith.ancestorKind;
  if (k === "battlemage") {
    const s: Monster["spells"] = [{ spell: "SPELL_MAGIC_DART", freq: 30, flags: ["MON_SPELL_WIZARD"] }, { spell: "SPELL_THROW_FLAME", freq: 30, flags: ["MON_SPELL_WIZARD"] }];
    if (p.xl >= 14 && DATA.spells.SPELL_BOLT_OF_FIRE) s.push({ spell: "SPELL_BOLT_OF_FIRE", freq: 25, flags: ["MON_SPELL_WIZARD"] });
    return s;
  }
  if (k === "hexer") {
    const s: Monster["spells"] = [{ spell: "SPELL_SLOW", freq: 30, flags: ["MON_SPELL_WIZARD"] }, { spell: "SPELL_CONFUSE", freq: 30, flags: ["MON_SPELL_WIZARD"] }];
    if (p.xl >= 14 && DATA.spells.SPELL_PARALYSE) s.push({ spell: "SPELL_PARALYSE", freq: 15, flags: ["MON_SPELL_WIZARD"] });
    return s;
  }
  return [];
}

export function findAncestor(g: Game): { m: Monster; level: Level } | undefined {
  const uid = g.player.faith.ancestor;
  if (!uid) return undefined;
  const here = g.level.monsters.find((m) => m.uid === uid && m.alive());
  if (here) return { m: here, level: g.level };
  for (const l of g.levels.values()) {
    const m = l.monsters.find((x) => x.uid === uid && x.alive());
    if (m) return { m, level: l };
  }
  return undefined;
}

/** Keep the ancestor's stats in step with your experience level and chosen form. */
export function syncAncestor(g: Game, m: Monster): void {
  const p = g.player;
  const key = `${p.xl}:${p.faith.ancestorKind}`;
  if (m.marks.get("anc_key") === hashKey(key)) return;
  m.marks.set("anc_key", hashKey(key));
  const frac = m.maxHp > 0 ? m.hp / m.maxHp : 1;
  m.def = ancestorDef(p);
  m.maxHp = Math.round(m.def.hp10x / 10);
  m.hp = Math.max(1, Math.round(m.maxHp * frac));
  m.spells = ancestorSpells(p);
  if (p.faith.ancestorKind === "knight") {
    const sub = p.xl >= 18 ? "WPN_BROAD_AXE" : p.xl >= 10 ? "WPN_LONG_SWORD" : "WPN_MACE";
    if (m.inv.weapon?.sub !== sub) m.inv.weapon = newItem("weapon", DATA.items.weapons[sub] ? sub : "WPN_MACE");
    m.inv.weapon.plus = Math.floor(p.xl / 5);
  } else m.inv.weapon = DATA.items.weapons.WPN_QUARTERSTAFF ? newItem("weapon", "WPN_QUARTERSTAFF") : undefined;
}

function hashKey(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export function manifestAncestor(g: Game): Monster | undefined {
  const p = g.player;
  const base = DATA.monsterByName.get("ancestor");
  if (!base) return undefined;
  const m = g.summonAt(tileX(p), tileY(p), "player", ancestorDef(p), 0, 2);
  if (!m) return undefined;
  m.summonedFor = 0;
  m.marks.set("ancestor", 1);
  p.faith.ancestor = m.uid;
  syncAncestor(g, m);
  m.hp = m.maxHp;
  g.vfx("divine", m.px, m.py, 0x80ffff, 0.8);
  g.msg("Your ancestor manifests at your side!", "lightcyan");
  return m;
}

function ancestorTurn(g: Game): void {
  const p = g.player;
  if (p.rank() < 1) return;
  const found = findAncestor(g);
  if (found) { syncAncestor(g, found.m); return; }
  // Gone (slain, or never summoned): it returns after a while.
  const wait = (p.marks.get("anc_wait") ?? 20) - 1;
  if (wait > 0) { p.marks.set("anc_wait", wait); return; }
  if (manifestAncestor(g)) p.marks.set("anc_wait", 20);
}

/** Movement speed multiplier from your god (Cheibriados slows you). */
export function godSpeedMult(p: Player): number {
  let s = 1;
  if (p.god === "Cheibriados") s *= Math.max(0.7, 1 - 0.05 * p.rank());
  if (hasStatus(p, "serpents_lash")) s *= 2;
  return s;
}

/** Can this ability's piety cost be paid? Piety is spent where Crawl spends it. */
export function payPiety(g: Game, cost: number): boolean {
  const f = g.player.faith;
  if (cost <= 0) return true;
  if (f.piety < cost) { g.msg("You don't have enough piety for that.", "lightred"); return false; }
  f.piety -= cost;
  checkRank(g);
  return true;
}

/** True for hostile monsters the player could affect with an invocation. */
export function godTargets(g: Game, radius: number): Monster[] {
  return g.visibleFoes(g.player, radius).filter((a) => !a.isPlayer && !(a as Monster).isFirewood()) as Monster[];
}

export function pietyDescription(p: Player): string {
  const f = p.faith;
  if (!p.god) return "You are not religious.";
  if (p.god === "Xom") return `Xom is ${xomMood(f.piety)}.`;
  if (p.god === "Gozag") return `Gozag's favour is bought with gold. You have ${p.gold} gold.`;
  const r = p.rank();
  const words = ["has barely noticed you", "is aware of your devotion", "is pleased by your devotion", "is very pleased by your devotion",
    "is extremely pleased by your devotion", "is greatly pleased by your devotion", "regards you as an exalted servant", "regards you as an exalted servant"];
  return `${cap(p.god)} ${words[r]}. (piety ${f.piety})`;
}

