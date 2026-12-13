// /randomize (cheats.ts): a character at random, as it might be partway through a run. A species and background, levelled to an
// experience level through the same experience and training as in play, a god, gear found by then, spells learnt, runes from the
// branches behind it, and a floor that suits the level. For seeing many different runs one after another, as for a trailer.
import { DATA } from "../data";
import { RUNES, PAN_LORDS, absDepth } from "../dungeon/population";
import { pick, weighted } from "../rng";
import { acquirable } from "./acquire";
import { SKILLS, type Skill, schoolSkill, skillKey } from "./actor";
import { initActionBar } from "./actionbar";
import type { Game } from "./game";
import { ID, type Item, type ItemClass, forceArtefact, makeArmour, makeItem, makeJewellery, makeMissile, makeWeapon, newItem, wandCharges } from "./items";
import { mutCanDrink, mutCanRead, mutLevel } from "./mutations";
import { type EquipSlot, Player, expNeeded, slotForArmour, weaponChoices } from "./player";
import { GODS, cantJoin, joinGod } from "./religion";

/** Fixed by what was typed: an experience level, a species, a background. */
export interface RandomWish { xl?: number; species?: string; job?: string }

const rnd = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
const chance = (p: number) => Math.random() < p;

/** About how deep (absolute depth) a character of each level is, in a usual run: [XL, depth]. */
const PACE: [number, number][] = [[1, 0], [5, 3], [8, 6], [11, 10], [14, 14], [17, 17], [20, 21], [23, 24], [25, 27], [27, 30]];
function depthFor(xl: number): number {
  for (let i = 1; i < PACE.length; i++) {
    const [x1, d1] = PACE[i - 1], [x2, d2] = PACE[i];
    if (xl <= x2) return d1 + (d2 - d1) * (xl - x1) / (x2 - x1);
  }
  return 30;
}
/** How deep a floor is; Pandemonium's floors are all alike, and as hard as Hell's first. */
const floorDepth = (id: string, d: number) => id === "BRANCH_PANDEMONIUM" ? 28 : absDepth(id, d);

/** A floor of this game near the depth, never one of the timed portals, the Temple or where you stand. */
function pickFloor(g: Game, target: number): [string, number] {
  const all: [string, number, number][] = [];
  for (const [id, b] of g.plan) {
    if (b.portal || id === "BRANCH_TEMPLE" || id === "BRANCH_ZIGGURAT") continue;
    for (let d = 1; d <= Math.min(b.levels, id === "BRANCH_PANDEMONIUM" ? 3 : 99); d++) {
      if (id === g.level.branch && d === g.level.depth) continue;
      all.push([id, d, floorDepth(id, d)]);
    }
  }
  const near = all.filter(([, , a]) => Math.abs(a - target) <= 2.5);
  const from = near.length ? near : [...all].sort((x, y) => Math.abs(x[2] - target) - Math.abs(y[2] - target)).slice(0, 3);
  // Each branch as likely as another, however many floors it has there; the strange places less.
  const floors = (id: string) => from.filter((f) => f[0] === id).length;
  const odd = (id: string) => id === "BRANCH_ABYSS" || id === "BRANCH_PANDEMONIUM" ? 0.4 : 1;
  const [id, d] = weighted(from.map((f) => [f, odd(f[0]) / floors(f[0]) / (1 + Math.abs(f[2] - target)) ** 2] as const)) ?? ["BRANCH_DUNGEON", 1];
  return [id, d];
}

/** The skills worked at, and how hard: the background's own, leaning one way or another, and a few taken up on the way. */
function trainingFor(p: Player): Map<Skill, number> {
  const w = new Map<Skill, number>(), cat = p.job.category ?? "";
  const mage = cat === "Mage", hybrid = cat === "Warrior-mage" || (!mage && p.job.spells.length > 0);
  const add = (s: Skill | undefined, n: number) => { if (s && p.apt(s) > -99 && n > 0) w.set(s, (w.get(s) ?? 0) + n * (0.6 + Math.random() * 0.8)); };
  const arms = p.weaponSkill();
  add(arms, mage ? 0.4 : 3);
  add("fighting", mage ? 0.3 : 2);
  // Heavy or light: most fighters wear armour, most casters dodge.
  const heavy = chance(mage ? 0.1 : hybrid ? 0.4 : 0.7);
  add("armour", heavy ? 1.6 : 0.2);
  add("dodging", heavy ? 0.5 : 1.4);
  add("stealth", 0.5);
  if (p.equip.offhand && p.equip.offhand.sub !== "ARM_ORB") add("shields", 1.2);
  for (const [raw] of Object.entries(p.job.skills)) {
    const k = raw === "weapon" ? arms : skillKey(raw);
    if (k && !w.has(k)) add(k, 1);
  }
  if (mage || hybrid || p.spells.length) {
    add("spellcasting", mage ? 2 : 1);
    const schools = new Set(p.job.spells.flatMap((s) => DATA.spells[s]?.schools ?? []).map(schoolSkill).filter((k): k is Skill => !!k));
    for (const k of schools) add(k, mage ? 2.4 : 1.2);
  }
  // A few more, picked up along the way.
  for (let i = rnd(1, 3); i > 0; i--) add(pick(SKILLS.filter((s) => p.apt(s) > -99)), 0.3 + Math.random() * 0.7);
  return w;
}

/** Up to the level, with its stats and what the body grows on the way; then its skills, as a run of that level has them:
 * what it works at hardest about as high as the level, the rest less, by how much it is worked at and the species' knack. */
function levelUp(p: Player, xl: number): void {
  const start = new Map(SKILLS.map((s) => [s, p.skills[s].level]));
  const train = trainingFor(p);
  for (const s of SKILLS) { p.skills[s].train = 0; p.skills[s].exercise = 0; }
  p.gainExp(expNeeded(xl, p.apt("xp")) - p.xp + 1);
  const top = Math.max(...train.values()), best = Math.min(27, xl * (0.8 + Math.random() * 0.25) + 1);
  for (const s of SKILLS) {
    const n = train.get(s);
    const lvl = n ? best * (n / top) ** 0.7 + p.apt(s) * 0.5 : 0;
    p.setSkill(s, Math.max(start.get(s)!, Math.min(27, lvl)));
    p.skills[s].train = n ? 1 : 0;
  }
}

/** Something of this make the character can use; a few goes, then nothing. */
function usable(p: Player, make: () => Item): Item | undefined {
  for (let i = 0; i < 12; i++) {
    const it = make();
    if (it.plus >= 0 && acquirable(p, it)) return it;
  }
  return undefined;
}

/** Deep down some of what is found is an artefact. */
function maybeArt(it: Item, lvl: number): Item {
  if (!it.art && lvl >= 8 && chance(Math.min(0.35, lvl / 80))) forceArtefact(it, lvl);
  return it;
}

function wear(p: Player, slot: EquipSlot, it: Item | undefined): void {
  if (!it) return;
  ID.identify(it);
  const old = p.equip[slot];
  if (old) p.inventory.splice(p.inventory.indexOf(old), 1);
  p.inventory.push(it);
  p.equip[slot] = it;
}

/** What it wears and wields, as found by this depth: better the deeper. */
function gear(p: Player, lvl: number): void {
  const often = Math.min(0.9, 0.15 + lvl * 0.03);
  // A weapon of the same kind, maybe a better one.
  const w = p.equip.weapon;
  if (w?.cls === "weapon" && lvl >= 3 && chance(often)) {
    const skill = DATA.items.weapons[w.sub]?.skill;
    const kinds = Object.values(DATA.items.weapons).filter((d) => d.skill === skill && d.acquire > 0);
    const better = usable(p, () => maybeArt(makeWeapon(lvl + 2, kinds.length && chance(0.7) ? weighted(kinds.map((d) => [d.id, d.acquire] as const)) : w.sub), lvl));
    if (better) {
      if (p.isTwoHanded(better.sub) && p.equip.offhand && p.equip.offhand.sub !== "ARM_ORB") { p.inventory.splice(p.inventory.indexOf(p.equip.offhand), 1); delete p.equip.offhand; }
      wear(p, "weapon", better);
    }
  }
  // A caster without a weapon of note may carry a staff of their art.
  if (p.job.category === "Mage" && p.spells.length && chance(0.4) && (!w || w.sub === "WPN_DAGGER" || w.sub === "WPN_QUARTERSTAFF")) {
    const arts = new Set(p.spells.flatMap((s) => DATA.spells[s]?.schools ?? []).map(schoolSkill));
    const staves = Object.values(DATA.items.staves).filter((s) => arts.has(skillKey(s.skill)));
    const st = staves.length ? usable(p, () => newItem("staff", pick(staves).id)) : undefined;
    if (st) wear(p, "weapon", st);
  }
  // Body armour as heavy as its skill carries.
  if (lvl >= 2 && chance(often)) {
    const caster = p.skill("spellcasting") > p.skill(p.weaponSkill()), heavy = 4 + p.skill("armour") * (caster ? 0.5 : 1.4), rare = lvl >= 12 && chance(0.25);
    const bodies = Object.values(DATA.items.armour).filter((a) => a.slot === "SLOT_BODY_ARMOUR" && a.acquire > 0 && (rare || !/DRAGON|TROLL|CRYSTAL/.test(a.id)));
    wear(p, "body", usable(p, () => maybeArt(makeArmour(lvl, weighted(bodies.map((a) => [a.id, a.acquire / (1 + Math.abs(-a.ev / 10 - heavy) / 3)] as const))), lvl)));
  }
  const minor: [EquipSlot, string[]][] = [["helmet", ["ARM_HELMET", "ARM_HAT"]], ["cloak", ["ARM_CLOAK", "ARM_SCARF"]], ["gloves", ["ARM_GLOVES"]], ["boots", ["ARM_BOOTS", "ARM_BARDING"]]];
  for (const [slot, subs] of minor) {
    if (!chance(often * 0.9)) continue;
    const fit = subs.filter((s) => DATA.items.armour[s] && slotForArmour(s) === slot);
    wear(p, slot, usable(p, () => maybeArt(makeArmour(lvl, pick(fit)), lvl)));
  }
  if (p.skill("shields") >= 3 && !(p.equip.weapon && p.isTwoHanded(p.equip.weapon.sub)) && chance(often))
    wear(p, "offhand", usable(p, () => maybeArt(makeArmour(lvl, p.skill("shields") > 10 ? pick(["ARM_KITE_SHIELD", "ARM_TOWER_SHIELD"]) : pick(["ARM_BUCKLER", "ARM_KITE_SHIELD"])), lvl)));
  // Rings and an amulet.
  const jewel = (amulet: boolean) => usable(p, () => maybeArt(makeJewellery(lvl, pick(Object.values(DATA.items.jewellery).filter((j) => (j.kind === "amulet") === amulet)).id), lvl));
  if (chance(Math.min(0.85, lvl * 0.045))) wear(p, "ring1", jewel(false));
  if (chance(Math.min(0.7, lvl * 0.03))) wear(p, "ring2", jewel(false));
  if (chance(Math.min(0.75, lvl * 0.035))) wear(p, "amulet", jewel(true));
}

/** Potions, scrolls, wands and the like, as many as a run would have kept by then. */
function supplies(p: Player, lvl: number): void {
  const give = (it: Item | undefined) => { if (!it || !acquirable(p, it)) return; ID.identify(it); p.addItem(it, true); };
  const some = (cls: ItemClass, n: number) => { for (let i = 0; i < n; i++) give(makeItem(lvl, cls)); };
  if (mutCanDrink(p)) {
    give(newItem("potion", "POT_HEAL_WOUNDS", rnd(1, 2 + Math.floor(lvl / 6))));
    some("potion", rnd(1, 3 + Math.floor(lvl / 4)));
  }
  if (mutCanRead(p)) some("scroll", rnd(1, 3 + Math.floor(lvl / 4)));
  if (!mutLevel(p, "MUT_NO_ARTIFICE")) {
    if (lvl >= 3) for (let i = rnd(0, 1 + Math.floor(lvl / 10)); i > 0; i--) {
      const it = makeItem(lvl, "wand");
      if (p.inventory.some((x) => x.sub === it.sub)) continue;
      it.charges = wandCharges(it.sub, lvl);
      give(it);
    }
    if (lvl >= 8 && chance(0.35)) some("misc", 1);
  }
  if (p.skill("throwing") >= 3) give(makeMissile(lvl, pick(["MI_JAVELIN", "MI_BOOMERANG", "MI_DART"])));
  if (p.skill("shapeshifting") >= 3 && chance(0.6)) some("talisman", 1);
  const q = p.inventory.find((i) => i.cls === "missile");
  if (q && p.quiver === null) p.quiver = q.uid;
}

/** Spells found in books on the way, in the schools it has worked at. */
function moreSpells(p: Player): void {
  const art = (s: string) => {
    const ks = DATA.spells[s].schools.map(schoolSkill);
    return ks.every((k) => k && p.apt(k) > -99) ? ks.reduce((n, k) => n + p.skill(k!), 0) / ks.length : -1;
  };
  const inBooks = new Set(Object.values(DATA.items.books).flatMap((b) => b.spells));
  const most = Math.min(9, 1 + Math.floor((p.skill("spellcasting") + p.xl / 2) / 3));
  const pool = [...inBooks].filter((s) => DATA.spells[s] && !p.library.has(s) && DATA.spells[s].level <= most && art(s) >= 2);
  for (let i = rnd(1, 2 + Math.floor(p.xl / 3)); i > 0 && pool.length; i--) {
    const s = weighted(pool.map((x) => [x, art(x) + 1] as const))!;
    pool.splice(pool.indexOf(s), 1);
    p.library.add(s);
    if (p.spellLevelsFree() >= DATA.spells[s].level) p.spells.push(s);
  }
}

/** Runes of the branches already behind you; at least three past the Depths, as Zot asks. */
function runesBehind(g: Game, depth: number): void {
  const p = g.player, all: string[] = [];
  for (const [id, b] of g.plan) {
    const name = RUNES[id]?.name;
    if (!name || b.portal) continue;
    all.push(name);
    if (floorDepth(id, b.levels) + 1 < depth && chance(0.7)) p.runes.push(name);
  }
  if (depth >= 26) {
    const left = [...all, ...PAN_LORDS.map((x) => x.rune)].filter((r) => !p.runes.includes(r));
    while (p.runes.length < 3 && left.length) p.runes.push(...left.splice(Math.floor(Math.random() * left.length), 1));
  }
}

/** Kept from who you were: where you stand and look, and your name. */
const KEEP =new Set(["uid", "px", "py", "yaw", "pitch", "pvp", "party", "playerName"]);

/** Makes you somebody else, at random, and takes you to a floor that suits them. Says who in the log. */
export function randomize(g: Game, wish: RandomWish = {}): void {
  const xl = wish.xl ?? rnd(2, 27);
  const species = wish.species ?? pick(Object.keys(DATA.species));
  // Usually a background that suits the species, so the build makes sense; sometimes anything.
  const jobs = Object.keys(DATA.jobs).filter((j) => j !== "JOB_GRAVEDIGGER");
  const rec = DATA.species[species].recommendedJobs.map((n) => jobs.find((j) => DATA.jobs[j].name.toLowerCase() === n.toLowerCase() || j === n)).filter((j): j is string => !!j);
  const job = wish.job ?? (rec.length && chance(0.65) ? pick(rec) : pick(jobs));
  const choices = weaponChoices(DATA.jobs[job]);

  const p = g.player;
  const fresh = new Player(p.playerName, DATA.species[species], DATA.jobs[job], choices.length ? pick(choices) : undefined);
  levelUp(fresh, xl);
  // The same object, so all that watches you goes on watching; only who you are changes.
  for (const k of Object.keys(p)) if (!KEEP.has(k) && k !== "isPlayer") delete (p as unknown as Record<string, unknown>)[k];
  for (const [k, v] of Object.entries(fresh)) if (!KEEP.has(k)) (p as unknown as Record<string, unknown>)[k] = v;

  const depth = Math.max(0, depthFor(xl) + (Math.random() * 2 - 1));
  const lvl = Math.round(depth);
  p.gold = rnd(0, 60 * lvl + 80);
  // Most have found a god by then.
  if (!p.god && xl >= 3 && chance(0.8)) {
    // Trog, who hates magic, never for a caster; the gods of magic more often for one.
    const caster = p.spells.length > 0, magic = ["Vehumet", "Sif Muna", "Kikubaaqudgha"];
    const gods = GODS.map((x) => x.name).filter((n) => (n !== "Gozag" || p.gold >= 400) && !(caster && n === "Trog") && !cantJoin(p, n));
    const god = weighted(gods.map((n) => [n, caster && magic.includes(n) ? 4 : !caster && n === "Trog" ? 2 : 1] as const));
    if (god && joinGod(g, god)) p.faith.piety = p.god === "Xom" || p.god === "Ignis" ? p.faith.piety : rnd(40, Math.min(200, 60 + xl * 6));
  } else if (p.god && p.god !== "Xom" && p.god !== "Ignis") p.faith.piety = rnd(60, Math.min(200, 80 + xl * 5));
  gear(p, lvl);
  supplies(p, lvl);
  if (p.library.size || p.skill("spellcasting") >= 3) moreSpells(p);
  runesBehind(g, depth);
  p.kills = Math.round(xl * xl * (2 + Math.random() * 2));
  p.turns = Math.round(xl * (600 + Math.random() * 600));
  p.recalc();
  p.hp = p.maxHp;
  p.mp = p.maxMp;
  initActionBar(p);

  const [branch, d] = pickFloor(g, depth);
  g.effectBurst(p.px, p.py, 0xffd060, 1, "teleport");
  g.world.run(g, () => g.enterLevel(branch, d, branch === "BRANCH_DUNGEON" && d === 1 ? { kind: "start" } : d === 1 ? { kind: "branchDown" } : { kind: "down", idx: 0 }));
  g.messages.length = 0;
  g.msg(`You are ${p.playerName} the ${p.species.name} ${p.job.name}, level ${p.xl}${p.god ? `, of ${p.god}` : ""}.`, "yellow");
}
