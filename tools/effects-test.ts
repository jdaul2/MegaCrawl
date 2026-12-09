// Brands, egos, amulets, staves and artefact flags: what they do, and that descriptions leave none of them out.
import { readFileSync } from "node:fs";
import { TURN_SECONDS } from "../src/constants";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { Level } from "../src/dungeon/level";
import { planDungeon } from "../src/dungeon/population";
import { playerAbilities, useAbility } from "../src/game/abilities";
import { addStatus, hasStatus } from "../src/game/actor";
import { applyBrand, playerMeleeDamage, playerToHit, weaponDelaySeconds } from "../src/game/combat";
import { BRANDS, EGOS, FLAGS, NOT_YET } from "../src/game/effects";
import { Game } from "../src/game/game";
import { type Item, itemDescription, itemName, newItem, resetIdentification } from "../src/game/items";
import { dropItem, equipItem, quaff, unequipItem } from "../src/game/itemuse";
import type { Monster } from "../src/game/monster";
import { setAlight } from "../src/game/magic";
import { Player } from "../src/game/player";
import { fireGeneric, spellFailure, spellPower } from "../src/game/spells";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
void Level;

/** A tough human in the middle of a big empty hall. */
function hall(): { g: Game; p: Player } {
  const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player, l = g.level;
  for (const m of [...l.monsters]) l.removeMonster(m);
  l.items = [];
  l.traps.clear();
  for (let y = 5; y < 35; y++) for (let x = 5; x < 45; x++) l.set(x, y, F.FLOOR);
  p.px = 20.5; p.py = 20.5;
  p.equip = {};
  for (const s of ["evocations", "necromancy", "fighting", "armour", "forgecraft", "fire_magic", "spellcasting"] as const) p.skills[s].level = 12;
  p.xl = 20;
  p.recalc();
  p.hp = p.maxHp = 500;
  p.mp = p.maxMp = 40;
  g.aimX = 1; g.aimY = 0;
  return { g, p };
}
function foe(g: Game, x: number, y: number, id = "MONS_OGRE"): Monster {
  const m = spawnMonster(g.level, DATA.monsters[id], x, y, 1)!;
  m.inv = {}; m.state = "hunt"; m.hp = m.maxHp = 100000; m.team = "hostile";
  g.updateVisibility();
  return m;
}
const armour = (id: string, brand: string): Item => ({ ...newItem("armour", id), brand });
const weapon = (id: string, brand: string): Item => ({ ...newItem("weapon", id), brand });
const art = (...bools: string[]): Item => ({ ...newItem("jewellery", "RING_STEALTH"), art: { name: "of Tests", props: {}, bools, unrand: false } });
const wear = (p: Player, slot: string, it: Item) => { p.equip[slot as "cloak"] = it; p.inventory.push(it); };
/** Average of many tries. */
const mean = (n: number, f: () => number) => { let s = 0; for (let i = 0; i < n; i++) s += f(); return s / n; };
const about = (a: number, b: number, tol = 0.12) => Math.abs(a / b - 1) < tol;
const swing = (g: Game) => { g.player.attackCooldown = 0; g.playerAttack(); };

// ------------------------------------------------------------------------------------------------------------ descriptions
{
  const brands = new Set(Object.values(DATA.items.weapons).flatMap((w) => w.brands.filter(([, n]) => n).map(([b]) => b)).filter((b) => !b.endsWith("_NORMAL")));
  const egos = new Set(Object.values(DATA.items.armour).flatMap((a) => a.egos.map(([e]) => e)).filter((b) => !b.endsWith("_NORMAL")));
  for (const u of DATA.unrands) if (u.brand) (u.brand.startsWith("SPWPN") ? brands : egos).add(u.brand);
  const bare = [...[...brands].filter((b) => !BRANDS[b]), ...[...egos].filter((e) => !EGOS[e]), ...Object.values(DATA.items.jewellery).filter((j) => itemDescription(newItem("jewellery", j.id), true).includes(NOT_YET)).map((j) => j.id)];
  check(!bare.length, `all ${brands.size} weapon brands, ${egos.size} armour effects and the jewellery are described ${bare}`);
  const ring = newItem("jewellery", "RING_STRENGTH");
  ring.plus = 6;
  check(itemDescription(ring, true).includes("+6 strength") && !itemDescription({ ...ring }, false).includes("+6 strength"), "rings give their number, once identified");
  const a: Item = { ...weapon("WPN_HALBERD", "SPWPN_ENTANGLING"), art: { name: "of Tests", props: { WILL: 2, AC: -3, SH: 2 }, bools: ["elec", "fly", "harm", "fragile", "evil"], unrand: false } };
  const text = itemDescription(a, true);
  check(["vines", "+80 willpower", "-3 AC", "+2 SH", "electricity resistance +1", "you fly", "30% more damage", "destroyed when"].every((s) => text.includes(s)) && !text.includes("evil"), "artefacts list their properties");
  const { g, p } = hall();
  p.equip = { weapon: a };
  check(p.resist("elec") === 1 && g.playerFlies() && p.shield() === 2, "and have them");
  for (const it of [a, newItem("staff", "STAFF_FIRE"), armour("ARM_ORB", "SPARM_STARDUST")]) console.log(`--- ${itemName(it)}\n${itemDescription(it, true)}`);
}

// ----------------------------------------------------------------------------------------------------------- weapon brands
{
  const { g, p } = hall(), idle: string[] = [];
  p.hp = 50;
  for (const b of Object.keys(BRANDS)) {
    if (["SPWPN_VALOUR", "SPWPN_SUNDERING", "SPWPN_DEVIOUS", "SPWPN_REBUKE"].includes(b)) continue;
    let acts = false;
    p.equip.weapon = weapon("WPN_LONG_SWORD", b);
    const t0 = weaponDelaySeconds(p);
    p.equip.weapon.brand = undefined;
    if (t0 !== weaponDelaySeconds(p)) acts = true;
    for (let i = 0; i < 60 && !acts; i++) for (const id of ["MONS_OGRE", "MONS_RED_DEVIL"]) {
      const m = foe(g, 23, 20, id), look = () => JSON.stringify([m.px, m.py, [...m.status], p.hp, [...p.status]]), was = look();
      if (applyBrand(g, p, m, b, 20) > 0 || look() !== was) acts = true;
      g.level.removeMonster(m);
    }
    if (!acts) idle.push(b);
  }
  check(!idle.length, `weapon brands act on what they hit ${idle}`);
}
{
  const { g, p } = hall(), m = foe(g, 22, 20);
  for (let i = 0; i < 40 && !hasStatus(m, "entangled"); i++) applyBrand(g, p, m, "SPWPN_ENTANGLING", 5);
  p.px = 16.5;
  const hp = m.hp;
  for (let i = 0; i < 40; i++) g.update(0.05);
  check(m.tx === 22 && hp - m.hp >= 4 && hp - m.hp <= 8, `entangling holds an ogre and squeezes it (${hp - m.hp} damage in 2 s)`);
  for (let i = 0; i < 60; i++) g.update(0.05);
  check(m.tx < 22, "then it is free again");
}
{
  const { g, p } = hall(), m = foe(g, 21, 20), far = foe(g, 20, 22);
  p.equip.weapon = weapon("WPN_WAR_AXE", "SPWPN_SUNDERING");
  const seen: boolean[] = [];
  for (let i = 0; i < 12; i++) { const n = g.messages.length; swing(g); seen.push(g.messages.slice(n).some((x) => x.text.includes("sunders")) || false); }
  void seen;
  check(far.hp < far.maxHp, "the sixth blow of a sundering axe reaches further");
  const count = () => g.player.marks.get("sunder") ?? 0, c = count();
  swing(g);
  const c1 = count();
  g.actSerial++;
  swing(g);
  check(c === 0 && c1 === 1 && count() === 1, "and doing something else starts the count again");
  void m;
}
{
  const { g, p } = hall();
  foe(g, 21, 20);
  const behind = foe(g, 23, 20);
  p.equip.weapon = weapon("WPN_LONG_SWORD", "SPWPN_VALOUR");
  p.inventory.push(p.equip.weapon);
  p.hp = p.maxHp / 2;
  for (let i = 0; i < 10; i++) swing(g);
  const none = g.projectiles.length;
  p.hp = p.maxHp;
  for (let i = 0; i < 10; i++) swing(g);
  for (let i = 0; i < 10; i++) g.updateProjectiles(0.05);
  check(none === 0 && behind.hp < behind.maxHp, "valour fires a beam through the target, if you are healthy");
  unequipItem(g, p.equip.weapon);
  check(hasStatus(p, "weak"), "and weakens you when you put it away");
}
{
  const { g, p } = hall(), m = foe(g, 21, 20);
  p.equip.weapon = weapon("WPN_DAGGER", "SPWPN_DEVIOUS");
  const ev = p.evasion(), hit = playerToHit(p, p.equip.weapon);
  addStatus(m, "confused", 99);
  for (let i = 0; i < 30; i++) swing(g);
  check(p.evasion() === ev + 9 && playerToHit(p, p.equip.weapon) === hit + 9, "devious daggers stab the confused, for +9 EV and slaying in the end");
}
{
  const { g, p } = hall(), m = foe(g, 21, 20), other = foe(g, 20, 21);
  p.equip.weapon = weapon("WPN_QUARTERSTAFF", "SPWPN_REBUKE");
  p.equip.gloves = armour("ARM_GLOVES", "SPARM_PARRYING");
  swing(g);
  check(p.shield() === 18, "rebuke and parrying give SH while you attack");
  addStatus(p, "parrying", 999);
  addStatus(m, "might", 999);
  other.hp = other.maxHp;
  addStatus(other, "paralysed", 999);
  for (let i = 0; i < 600; i++) { p.hp = p.maxHp; g.update(0.05); }
  check(other.hp < other.maxHp, "and blocked blows hit somebody else");
  p.status.delete("parrying");
  check(p.shield() === 0, "but not when you stop");
}
{
  const { g, p } = hall();
  foe(g, 25, 20);
  const shot = (brand?: string) => mean(3000, () => { p.equip.weapon = { ...newItem("weapon", "WPN_LONGBOW"), brand }; p.attackCooldown = 0; g.projectiles = []; g.playerShoot(); return g.projectiles[0].power; });
  check(about(shot("SPWPN_HEAVY"), shot() * 1.8), "heavy bows do 80% more damage");
}

// ----------------------------------------------------------------------------------------------------------- armour effects
{
  const { g, p } = hall();
  p.skills.necromancy.level = 2;
  const state = () => JSON.stringify([p.armourClass(), p.evasion(), p.shield(), p.willpower(), p.stealth(), p.str(), p.int(), p.dex(), p.seeInvisible(), g.playerFlies(), g.playerSpeedTiles(), playerAbilities(p).length,
    p.equip.weapon ? weaponDelaySeconds(p) : 0, ...["fire", "cold", "poison", "elec", "neg", "acid"].map((k) => p.resist(k)),
    ...["SPELL_FIREBALL", "SPELL_FREEZE", "SPELL_AIRSTRIKE", "SPELL_STONE_ARROW", "SPELL_PAIN", "SPELL_SUMMON_SMALL_MAMMAL", "SPELL_MAGIC_DART"].filter((s) => DATA.spells[s]).map((s) => spellPower(p, s) * 1000 + spellFailure(p, s))]);
  // Checked by themselves below.
  const deeds = ["REPULSION", "HARM", "SHADOWS", "PARRYING", "HURLING", "INFUSION", "SNIPING", "RAMPAGING", "REFLECTION", "SPIRIT_SHIELD", "GLASS", "MAYHEM", "STARDUST", "MESMERISM", "RESONANCE", "ATTUNEMENT"].map((e) => `SPARM_${e}`);
  const bad: string[] = [];
  for (const a of Object.values(DATA.items.armour)) for (const [e] of a.egos) {
    if (e.endsWith("_NORMAL") || deeds.includes(e)) continue;
    const slot = a.slot === "SLOT_BODY_ARMOUR" ? "body" : a.slot.replace("SLOT_", "").toLowerCase() as "cloak", it = newItem("armour", a.id);
    p.equip = { [slot]: it, weapon: newItem("weapon", "WPN_LONGBOW") };
    const plain = state();
    it.brand = e;
    if (state() === plain) bad.push(`${a.id}:${e}`);
  }
  check(!bad.length, `armour effects that are plain numbers, on every piece they come on ${bad}`);
  p.equip = {};
  const fire = spellPower(p, "SPELL_FIREBALL");
  p.equip.weapon = newItem("staff", "STAFF_FIRE");
  const st = spellPower(p, "SPELL_FIREBALL");
  p.equip.offhand = armour("ARM_ORB", "SPARM_ATTUNEMENT");
  check(st > fire && spellPower(p, "SPELL_FIREBALL") > st && p.resist("fire") === 1, "staves strengthen spells and protect you, and attunement doubles that");
}
{
  const { g, p } = hall(), m = foe(g, 21, 20);
  const dealt = () => { const h = m.hp; g.damageMonster(m, 100, p, "melee"); return h - m.hp; }, taken = () => { const h = p.hp; g.damagePlayer(50, "x"); const d = h - p.hp; p.hp = p.maxHp; return d; };
  check(dealt() === 100 && taken() === 50, "(damage is what it says)");
  wear(p, "cloak", armour("ARM_SCARF", "SPARM_HARM"));
  check(dealt() === 130 && taken() === 60, "harm works both ways");
  p.equip = { helmet: armour("ARM_HAT", "SPARM_SPIRIT_SHIELD") };
  check(taken() === 25 && p.mp === 15, "spirit shield takes half from your magic");
  p.mp = 40;
  p.equip = { offhand: armour("ARM_ORB", "SPARM_GLASS") };
  for (let i = 0; i < 60 && !hasStatus(m, "vitrified"); i++) dealt();
  check(dealt() === 150, "glass makes them brittle");
}
{
  const { g, p } = hall(), m = foe(g, 21, 20);
  p.equip.gloves = armour("ARM_GLOVES", "SPARM_INFUSION");
  for (let i = 0; i < 80; i++) swing(g);
  check(p.mp === 0, "infusion uses your magic");
  p.equip = { body: armour("ARM_PLATE_ARMOUR", "SPARM_RESONANCE") };
  const blow = () => mean(20000, () => playerMeleeDamage(p, m, newSword, false).dmg), newSword = newItem("weapon", "WPN_GREAT_SWORD"), strong = blow();
  p.equip.body!.brand = undefined;
  check(strong > blow() * 1.2, "resonance makes your blows stronger");
  addStatus(p, "weak", 9);
  check(blow() < strong * 0.7, "and weakness weaker");
}
{
  const { g, p } = hall(), m = foe(g, 25, 20);
  const volley = (n: number) => { let hits = 0; for (let i = 0; i < n; i++) { const h = p.hp; fireGeneric(g, m, { dirX: -1, dirY: 0, name: "test bolt", flavour: "BEAM_MISSILE", dice: { n: 1, s: 1 }, toHit: 30, ac: "none" }); for (let k = 0; k < 12; k++) g.updateProjectiles(0.05); if (p.hp < h) hits++; } return hits; };
  const plain = volley(500);
  p.equip.cloak = armour("ARM_SCARF", "SPARM_REPULSION");
  check(volley(500) < plain * 0.75, "repulsion makes missiles miss");
  p.equip = { amulet: newItem("jewellery", "AMU_REFLECTION"), offhand: armour("ARM_TOWER_SHIELD", "SPARM_REFLECTION") };
  const hp = m.hp;
  volley(200);
  check(m.hp < hp && g.messages.some((x) => x.text.includes("is reflected")), "reflection sends them back");
}
{
  const { g, p } = hall(), m = foe(g, 23, 20);
  const hurt = () => mean(1500, () => { const h = m.hp; const pr = fireGeneric(g, p, { dirX: 1, dirY: 0, name: "arrow", flavour: "BEAM_MISSILE", toHit: 1500, ac: "none", launcher: true }); pr.power = 20; for (let k = 0; k < 6; k++) g.updateProjectiles(0.05); return h - m.hp; });
  p.equip.helmet = armour("ARM_HAT", "SPARM_SNIPING");
  const awake = hurt();
  addStatus(m, "confused", 1e6);
  check(awake === 20 && hurt() === 30, "sniping: 50% more damage to the helpless");
  p.equip = { gloves: armour("ARM_GLOVES", "SPARM_HURLING") };
  const toss = () => { p.attackCooldown = 0; g.projectiles = []; g.playerThrow({ ...newItem("missile", "MI_JAVELIN", 5) }); return g.projectiles[0]; }, a = toss().toHit;
  p.equip = {};
  check(a === toss().toHit + 4, "hurling");
}
{
  const { g, p } = hall(), m = foe(g, 26, 20);
  m.hp = 1e5; addStatus(m, "paralysed", 999);
  const run = () => { p.px = 20.5; p.py = 20.5; g.movePlayer(1, 0, 0.3); return p.px - 20.5; }, back = () => { p.px = 20.5; g.movePlayer(-1, 0, 0.3); return 20.5 - p.px; }, walk = run();
  p.equip.boots = armour("ARM_BOOTS", "SPARM_RAMPAGING");
  check(about(run(), walk * 1.8, 0.02) && about(back(), walk, 0.02), "rampaging: faster towards enemies only");
  run();
  m.status.clear(); p.px = 25.2;
  for (let i = 0; i < 20 && !hasStatus(m, "dazed"); i++) { addStatus(p, "rampaging", 1); swing(g); }
  check(hasStatus(m, "dazed"), "and the first hit dazes");
}
{
  const { g, p } = hall(), m = foe(g, 27, 20);
  const noticed = () => { m.foeUid = undefined; m.goalX = -1; m.energy = 10; m.moveT = 1; g.level.moveMonster(m, 27, 20); m.state = "hunt"; addStatus(m, "bound", 9); for (let i = 0; i < 20; i++) g.update(0.05); return m.foeUid === p.uid; };
  g.level.moveMonster(m, 27, 20);
  const plain = noticed();
  p.equip.cloak = armour("ARM_SCARF", "SPARM_SHADOWS");
  check(plain && !noticed() && !g.canSee(m), "shadows: monsters see you less far, and you them");
}
{
  const { g, p } = hall(), a = foe(g, 21, 20), b = foe(g, 24, 20), c = foe(g, 24, 21);
  p.equip.offhand = armour("ARM_ORB", "SPARM_MAYHEM");
  for (let i = 0; i < 30 && !(hasStatus(b, "discord") && hasStatus(c, "discord")); i++) { const v = foe(g, 22, 23); v.hp = 1; g.damageMonster(v, 5, p, "melee"); }
  check(b.team === "neutral" && c.team === "neutral", "mayhem drives witnesses into a frenzy");
  const hp = b.hp + c.hp;
  for (let i = 0; i < 80; i++) { p.hp = p.maxHp; g.update(0.05); }
  check(b.hp + c.hp < hp, "in which they fight each other");
  for (let i = 0; i < 200; i++) { p.hp = p.maxHp; g.update(0.05); }
  check(b.team === "hostile" && c.team === "hostile", "until they calm down");
  p.equip.offhand = armour("ARM_ORB", "SPARM_PYROMANIA");
  addStatus(a, "bound", 99);
  const near = foe(g, Math.floor(p.px), Math.floor(p.py) - 1), h0 = near.hp, me = p.hp = p.maxHp;
  for (let i = 0; i < 40 && near.hp === h0; i++) { g.time += 1; const v = foe(g, 26, 26); v.hp = 1; g.damageMonster(v, 5, p, "bolt:BEAM_FIRE"); }
  check(near.hp < h0 && p.hp === me, "pyromania burns those around you, not you");
}
{
  const { g, p } = hall(), m = foe(g, 24, 20);
  p.equip.offhand = armour("ARM_ORB", "SPARM_STARDUST");
  p.spells = ["SPELL_MAGIC_DART"];
  // Nothing fails.
  addStatus(p, "enkindled", 1e6);
  const cast = () => { p.mp = 40; p.attackCooldown = 0; g.casting = null; const n = g.projectiles.length; for (let i = 0; i < 60 && p.mp === 40; i++) { p.attackCooldown = 0; g.castSpell(0); for (let k = 0; k < 12; k++) g.update(0.05); p.hp = p.maxHp; } return n; };
  cast();
  const stars = () => g.messages.filter((x) => x.text.includes("Shooting stars")).reduce((s, x) => s + x.count, 0), one = stars();
  cast();
  check(one === 1 && stars() === 1 && m.hp < m.maxHp, "stardust answers once in a battle");
  g.level.removeMonster(m);
  g.updateVisibility();
  p.maxMp = p.mp = 40;
  for (let i = 0; i < 20; i++) { p.mp = p.maxMp; g.update(0.05); }
  check(!p.marks.get("stardust"), "and recharges afterwards");
}
{
  const { g, p } = hall();
  p.equip.offhand = armour("ARM_ORB", "SPARM_MESMERISM");
  for (let i = 0; i < 200; i++) g.update(0.05);
  const ready = p.marks.get("mesmer_ready"), m = foe(g, 21, 20);
  g.monsterHitPlayer(m, 5, "hits");
  check(ready === 1 && hasStatus(m, "dazed") && !p.marks.get("mesmer_ready"), "mesmerism charges while you stand, and dazes");
  p.equip = { offhand: armour("ARM_ORB", "SPARM_GUILE") };
  let resisted = 0;
  for (let i = 0; i < 2000; i++) if (g.willpowerResists(m, 30)) resisted++;
  p.equip = {};
  let plain = 0;
  for (let i = 0; i < 2000; i++) if (g.willpowerResists(m, 30)) plain++;
  check(resisted < plain, "guile weakens the will of others");
  p.equip.cloak = armour("ARM_SCARF", "SPARM_INVISIBILITY");
  const max = (p.recalc(), p.maxHp);
  useAbility(g, "ABIL_EVOKE_INVISIBILITY");
  p.attackCooldown = 0;
  check(hasStatus(p, "invisible") && p.maxHp < max, "a scarf of invisibility has an ability");
}
{
  const { g, p } = hall(), id = "SPELL_MAGIC_DART";
  foe(g, 24, 20);
  p.spells = [id];
  const spend = () => { let hp = 0, mp = 0; for (let i = 0; i < 80; i++) { p.mp = p.maxMp; p.hp = p.maxHp; p.attackCooldown = 0; g.casting = null; g.castSpell(0); const h = p.hp, q = p.mp; const c = g as unknown as { finishCast(s: string, c: number): void }; g.casting = null; c.finishCast(id, 0); hp += h - p.hp; mp += q - p.mp; } return { hp, mp }; }, plain = spend();
  p.equip.body = armour("ARM_ROBE", "SPARM_DEATH");
  const death = spend();
  p.equip = { offhand: armour("ARM_ORB", "SPARM_ENERGY") };
  check(plain.hp === 0 && death.hp > 0 && spend().mp < plain.mp, "death costs health for other magic, energy saves magic");
}

// -------------------------------------------------------------------------------------------------- amulets, staves, flags
{
  const { g, p } = hall(), m = foe(g, 21, 20);
  p.equip.amulet = newItem("jewellery", "AMU_DISSIPATION");
  addStatus(p, "slowed", 4);
  g.tickStatuses(p, 1);
  check(p.status.get("slowed") === 2, "dissipation");
  p.equip.amulet = newItem("jewellery", "AMU_CHEMISTRY");
  p.mp = 10;
  const pot = newItem("potion", "POT_CURING");
  p.inventory.push(pot);
  quaff(g, pot);
  check(p.mp === 15, "chemistry");
  const sk = p.skill("shapeshifting");
  p.equip.amulet = newItem("jewellery", "AMU_WILDSHAPE");
  check(p.skill("shapeshifting") === sk + 5, "wildshape");
  p.equip = { weapon: newItem("staff", "STAFF_COLD") };
  p.skills.ice_magic.level = 15;
  for (let i = 0; i < 40; i++) swing(g);
  check(g.messages.some((x) => x.text.includes("surges")), "a staff's blows carry its power");
  void m;
}
{
  const { g, p } = hall();
  p.equip.ring1 = art("clarity", "notelep", "nospell");
  addStatus(p, "confused", 5);
  const x = p.px;
  g.teleportPlayer();
  g.blinkActor(p, 4);
  p.spells = ["SPELL_MAGIC_DART"];
  g.castSpell(0);
  check(!hasStatus(p, "confused") && p.px === x && !g.casting, "clarity, no teleporting, no spells");
  p.equip = {};
  const it = art("fragile", "drain"), max = p.maxHp;
  wear(p, "ring1", it);
  let asked = 0;
  g.hooks.choose = (_t, _o, cb) => { asked++; cb(asked > 1 ? "yes" : "no"); };
  unequipItem(g, it);
  check(p.equip.ring1 === it && asked === 1, "fragile things ask before you take them off");
  const other = newItem("jewellery", "RING_FLIGHT");
  p.inventory.push(other);
  equipItem(g, other, "ring1");
  check(p.equip.ring1 === other && !p.inventory.includes(it) && p.maxHp < max, "and crumble, also when you swap them");
  p.equip.ring1 = art("silence", "slow", "corrode");
  const m = foe(g, 21, 20);
  for (let i = 0; i < 100; i++) { g.damagePlayer(1, "x", true, m); p.hp = p.maxHp; }
  check(["silenced", "slowed", "corroded"].every((s) => hasStatus(p, s)), "harmful artefacts do harm");
  check(Object.keys(FLAGS).length === 11, "(all flags have words)");
}

// ------------------------------------------------------------------------------------------------------------------ poison
{
  const { g, p } = hall(), m = foe(g, 30, 30), seen: number[] = [];
  g.poison(m, 4, p);
  for (let i = 0, was = m.hp; i < 200; i++) { g.tickStatuses(m, 0.05); if (m.hp !== was) { seen.push(was - m.hp); was = m.hp; } }
  const sum = seen.reduce((a, b) => a + b, 0);
  check(seen.length >= 3 && sum >= 3 && sum <= 6 && !hasStatus(m, "poison"), `a dose of poison hurts monsters a little at a time, and ends (${seen.join(" ")})`);
  const w = foe(g, 31, 33), kills = p.kills;
  w.hp = 2;
  g.poison(w, 4, p);
  for (let i = 0; i < 40; i++) if (w.alive()) g.tickStatuses(w, 0.05);
  check(!w.alive() && p.kills === kills + 1, "who dies of your poison was killed by you");
  // It lasts as long as it ever did, but hurts only every other turn.
  const turns = (on: Monster) => { let n = 0; for (g.poison(on, 10, p); hasStatus(on, "poison") && n < 999; n++) g.tickStatuses(on, TURN_SECONDS); return n; };
  const long = foe(g, 35, 30); long.hp = long.maxHp = 500;
  let left = 40, want = 0;
  for (; left > 0; want++) left -= 2 * Math.max(1, Math.floor(left / 12));
  check(turns(long) === want, `poison lasts ${want} turns`);
  const z = foe(g, 33, 30, "MONS_ZOMBIE" in DATA.monsters ? "MONS_ZOMBIE" : "MONS_LICH");
  g.poison(z, 4, p);
  check(!hasStatus(z, "poison"), "the undead can't be poisoned");
}
// ------------------------------------------------------------------------------------------------------------ sticky flame
{
  const { g, p } = hall(), m = foe(g, 23, 20), kills = p.kills, xp = p.xp;
  const burn = (src: Player | null) => { const n = foe(g, 23, 24); n.hp = 1; setAlight(n, src, 5); addStatus(n, "paralysed", 9); for (let i = 0; i < 60 && n.alive(); i++) g.update(0.05); return n; };
  m.status.set("paralysed", 99);
  m.targetUid = -1;
  setAlight(m, p, 3, 50);
  for (let i = 0; i < 40; i++) g.update(0.05);
  check(m.hp < m.maxHp && m.targetUid === -1, `sticky flame burns (${m.maxHp - m.hp} damage in 2 s), and doesn't give you away`);
  check(!burn(p).alive() && p.kills === kills + 1 && p.xp > xp, "who dies of your sticky flame was killed by you");
  check(!burn(null).alive() && p.kills === kills + 1, "but not who dies of somebody else's");
}
// ---------------------------------------------------------------------------------------------------- what has no attacks
{
  for (const [id, strikes] of [["MONS_PILE_OF_DEBRIS", false], ["MONS_PLANT", false], ["MONS_ORANGE_STATUE" in DATA.monsters ? "MONS_ORANGE_STATUE" : "MONS_TOADSTOOL", false], ["MONS_OGRE", true]] as const) {
    const { g } = hall(), m = foe(g, 21, 20, id), was = g.hooks.sfx;
    let blows = 0;
    m.spells = [];
    g.hooks.sfx = (e) => { was?.(e); if (e.k === "monAttack") blows++; };
    for (let i = 0; i < 400; i++) g.update(0.05);
    check(blows > 0 === strikes, `${m.def.name}: ${blows} blows in 20 s beside you`);
  }
}
// ------------------------------------------------------------------------------------------------------------------ pickup
{
  const { g, p } = hall(), pot = newItem("potion", "POT_HASTE"), bad = newItem("jewellery", "RING_STRENGTH"), good = newItem("jewellery", "RING_STRENGTH");
  p.inventory = [pot];
  bad.plus = -4; good.plus = 4;
  dropItem(g, pot);
  g.level.dropItem(bad, 20, 20);
  g.level.dropItem(good, 20, 20);
  g.movePlayer(0.1, 0, 0.05);
  check(p.inventory.length === 1 && p.inventory[0] === good, "you don't pick up what you dropped, nor what has a negative enchantment, by walking over it");
  g.pickUp();
  check(p.inventory.length === 3 && !pot.dropped, "but you can when you want to");
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
