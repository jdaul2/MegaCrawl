import { setDoorway } from "../dungeon/doors";
import { ATTACK_TIME_MULT, GXM, TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { F, isSolid } from "../dungeon/feature";
import { stairFacing } from "../dungeon/stairs";
import { oneChanceIn, rand, random2, weighted } from "../rng";
import { type Actor, addStatus, hasStatus, hostileTo, isMerc, tileX, tileY } from "./actor";
import { hiredAct, mercIdle, mercMend, orbGreed } from "./mercs";
import { acReduce, applyAttackFlavour, applyBrand, attackVerb, cap, monAttackDamage, monToHit, testHit } from "./combat";
import type { Game } from "./game";
import { afterBlock } from "./gear";
import { busyWith, restsAtFire, disturb, findsSomething } from "./habits";
import { innards } from "./innards";
import { isGun, shotName } from "./items";
import { drip } from "./marks";
import type { Monster } from "./monster";
import { STROLL, patrol } from "./patrols";
import type { Player } from "./player";
import { keepsShop } from "./keepers";
import { rivalOf, talkOn } from "./talk";
import { fireGeneric, monsterSpellPower } from "./spells";
import { castSpellEffect as castEffect } from "./spellbook";
import { monsterSpecial } from "./magic";
import { monsterAvoidsTrap, triggerTrap } from "./traps";
import { mutDefensePenalty, mutShroudBlocks } from "./mutations";

const CHAOS_BRANDS = ["SPWPN_FLAMING", "SPWPN_FREEZING", "SPWPN_ELECTROCUTION", "SPWPN_VENOM", "SPWPN_DRAINING", "SPWPN_VAMPIRISM", "SPWPN_DISTORTION", "SPWPN_ANTIMAGIC"];
const cost0 = (m: Monster) => m.cost("move");

/** Held in place (sigil, vile clutch, grave claw) but still able to fight. */
export function immobile(m: Monster): boolean {
  return hasStatus(m, "bound") || hasStatus(m, "held") || hasStatus(m, "pinned") || hasStatus(m, "entangled");
}

function ease(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function updateMonster(g: Game, m: Monster, dt: number, grace: boolean): void {
  // Movement interpolation
  if (m.moveT < 1) {
    m.moveT = Math.min(1, m.moveT + dt / m.moveDur);
    const e = ease(m.moveT);
    m.px = m.moveFromX + (m.tx + 0.5 - m.moveFromX) * e;
    m.py = m.moveFromY + (m.ty + 0.5 - m.moveFromY) * e;
  } else {
    m.px = m.tx + 0.5;
    m.py = m.ty + 0.5;
  }
  m.attackAnim = Math.max(0, m.attackAnim - dt);
  if (isMerc(m) || m.marks.get("hired") || restsAtFire(m)) mercMend(m, dt);
  if (isMerc(m)) orbGreed(g, m);
  if (hasStatus(m, "paralysed") || hasStatus(m, "petrified") || keepsShop(g.level, m)) return;

  const p = g.player;
  if (m.state === "asleep") {
    m.noticeTimer += dt;
    if (m.noticeTimer >= TURN_SECONDS) {
      m.noticeTimer = 0;
      if (!g.cheats?.invisible && g.level.los(m.tx, m.ty, tileX(p), tileY(p), sightOf(p)) && (!hasStatus(p, "invisible") || seesInvisible(m))) {
        const chance = ((m.def.hd * 3 + 11) / p.stealth()) * 0.35;
        if (rand() < chance) {
          m.state = "hunt";
          m.marks.set("woke_t", g.time);
          g.alertMonster(m);
          if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} wakes up.`, "yellow");
        }
      }
    }
    return;
  }

  m.energy += (m.speed() * dt) / TURN_SECONDS;
  if (hasStatus(m, "netted")) {
    m.energy = Math.min(m.energy, 10);
    return;
  }
  let guard = 0;
  while (m.energy >= 10 && guard++ < 3) {
    if (m.moveT < 0.85) break;
    const cost = act(g, m, grace);
    if (cost <= 0) {
      m.energy = Math.min(m.energy, 10);
      break;
    }
    m.energy -= cost;
  }
}

/** What a monster looks at when it isn't on the move: its opponent, or the place where it last knew one to be. */
export function facing(g: Game, m: Monster): { x: number; y: number } | undefined {
  if (keepsShop(g.level, m)) {
    // Whoever comes, or else the way they would come from.
    const p = g.player, [dx, dy] = stairFacing(g.level, m.tx, m.ty);
    return (p.px - m.px) * dx + (p.py - m.py) * dy > 0.3 && Math.hypot(p.px - m.px, p.py - m.py) < 6 && g.seen.has(m.uid) ? { x: p.px, y: p.py } : { x: m.px + dx, y: m.py + dy };
  }
  if (m.yaw !== undefined) return { x: m.px - Math.sin(m.yaw) * 2, y: m.py - Math.cos(m.yaw) * 2 };
  // Those for hire look at whoever comes by.
  if (isMerc(m) && m.state !== "hunt" && g.seen.has(m.uid) && Math.hypot(g.player.px - m.px, g.player.py - m.py) < 5.5) return { x: g.player.px, y: g.player.py };
  const busy = m.state === "wander" && busyWith(m);
  if (busy) return { x: busy.x + 0.5, y: busy.y + 0.5 };
  // Squaring up to one of their own.
  const rival = m.state === "wander" && rivalOf(m);
  if (rival) { const o = g.level.monsters.find((x) => x.uid === rival); if (o) return { x: o.px, y: o.py }; }
  if (hasStatus(m, "paralysed") || hasStatus(m, "petrified") || (m.state !== "hunt" && m.attackAnim <= 0)) return undefined;
  if (m.foeUid !== undefined) {
    const t: Actor | undefined = m.foeUid === g.player.uid ? g.player : g.level.monsters.find((o) => o.uid === m.foeUid);
    if (t?.alive()) return { x: t.px, y: t.py };
  }
  if (m.team === "player" || m.goalX < 0 || (m.goalX === m.tx && m.goalY === m.ty)) return undefined;
  return { x: m.goalX + 0.5, y: m.goalY + 0.5 };
}

/** From how far off monsters can see you: less far with a scarf of shadows. */
const sightOf = (p: Player) => p.hasEgo("SPARM_SHADOWS") ? 5.5 : 7.5;
const seesInvisible = (m: Monster) => m.def.flags.includes("see_invis");
/** Driven mad: it fights anybody, and anybody fights it. */
const frenzied = (a: Actor) => a.team === "neutral" && hasStatus(a, "discord");

function monsterSees(g: Game, m: Monster, t: Actor): boolean {
  if (t === g.player && g.cheats?.invisible && m.team !== "player") return false;
  if (hasStatus(t, "invisible") && !seesInvisible(m)) return false;
  if (hasStatus(m, "blind") && Math.hypot(t.px - m.px, t.py - m.py) > 1.6) return false;
  return g.level.los(m.tx, m.ty, tileX(t), tileY(t), t.isPlayer ? sightOf(g.player) : 7.5);
}

function findFoe(g: Game, m: Monster): Actor | undefined {
  const p = g.player;
  // Haunting spectres, soul wisps and dancing weapons fixate on one victim.
  const only = m.marks.get("only_target");
  if (only) {
    const t = g.level.monsters.find((o) => o.uid === only && o.alive());
    if (t && monsterSees(g, m, t)) return t;
  }
  let best: Actor | undefined;
  let bd = Infinity;
  const consider = (a: Actor) => {
    if (a === m || !a.alive() || !(hostileTo(m, a) || frenzied(m) || frenzied(a))) return;
    const d = Math.hypot(a.px - m.px, a.py - m.py);
    if (d > 8 || d >= bd) return;
    if (!monsterSees(g, m, a)) return;
    best = a;
    bd = d;
  };
  if (m.team === "hostile") {
    consider(p);
    for (const o of g.level.monsters) if (o.team === "player" || frenzied(o) || isMerc(o)) consider(o);
  } else if (m.team === "player") {
    if (hostileTo(m, p)) consider(p);
    for (const o of g.level.monsters) if (!o.isFirewood() && (o.team === "player" && hostileTo(m, o) || o.team === "hostile" && o.state !== "asleep" || o.team === "hostile" && Math.hypot(o.px - p.px, o.py - p.py) < 4)) consider(o);
  } else {
    // Frenzied: whoever is nearest. Puppets leave their master alone.
    if (frenzied(m) && !m.marks.get("puppet")) consider(p);
    for (const o of g.level.monsters) if (o !== m && !o.isFirewood()) consider(o);
  }
  return best;
}

/** Returns energy spent (0 = idle). */
function act(g: Game, m: Monster, grace: boolean): number {
  const p = g.player;
  const foe = findFoe(g, m);
  m.foeUid = foe?.uid;
  const special = monsterSpecial(g, m, foe);
  if (special) return special;
  // Debris, plants and the like take no notice of anybody.
  if (m.isFirewood()) { m.foeUid = undefined; return 0; }
  if (hasStatus(m, "dazed") && oneChanceIn(2)) return 10;

  const busy = busyWith(m);
  if (foe && m.team === "hostile" && foe === p && m.state === "wander") {
    // Noticing check for wandering monsters; those busy with something look up less often.
    if (rand() > Math.min(0.9, (3 * (m.def.hd * 3 + 11)) / p.stealth()) * (busy ? 0.35 : 1)) return wander(g, m);
    m.state = "hunt";
  }
  if (busy && m.state !== "wander") disturb(g, m);

  // Fleeing
  if (m.state !== "flee" && m.hp < m.maxHp * 0.2 && m.def.intelligence !== "brainless" && !m.def.flags.includes("no_flee") && !m.def.unique && !restsAtFire(m) && oneChanceIn(8)) {
    m.state = "flee";
    if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} turns to flee.`, "lightgrey");
    talkOn(g, m, "flee");
  }
  if (hasStatus(m, "afraid") && m.state !== "flee") { m.state = "flee"; talkOn(g, m, "flee"); }
  if (m.state === "flee" && m.hp > m.maxHp * 0.5 && !hasStatus(m, "afraid")) m.state = "hunt";

  if (foe) {
    m.goalX = tileX(foe);
    m.goalY = tileY(foe);
    m.lastSawFoe = g.time;
    if (m.state !== "flee") m.state = "hunt";
    m.targetUid = foe.uid;
    if (m.team === "hostile") g.monsterNotices(m);
  }

  if (m.state === "flee" && foe) {
    if (m.spells.length && oneChanceIn(3)) {
      const c = tryCast(g, m, foe, true);
      if (c) return c;
    }
    return stepAway(g, m, foe) || attackOrApproach(g, m, foe, grace);
  }

  if (foe) return attackOrApproach(g, m, foe, grace);
  if (isMerc(m)) return mercIdle(g, m, (x, y) => stepToward(g, m, x, y, false));

  // Allies follow the player
  if (m.team === "player") {
    if (m.marks.get("hired")) {
      const done = hiredAct(g, m, (x, y, toPlayer) => stepToward(g, m, x, y, toPlayer));
      if (done !== undefined) return done;
    }
    const d = Math.hypot(p.px - m.px, p.py - m.py);
    if (d > 2.5) return stepToward(g, m, tileX(p), tileY(p), true);
    return 0;
  }

  if (m.state === "hunt" && m.goalX >= 0) {
    if ((m.tx === m.goalX && m.ty === m.goalY) || g.time - m.lastSawFoe > 25) {
      m.state = "wander";
      m.goalX = -1;
      m.shouted = false;
      talkOn(g, m, "lost");
      return wander(g, m);
    }
    const toPlayer = m.goalX === tileX(p) && m.goalY === tileY(p);
    return stepToward(g, m, m.goalX, m.goalY, toPlayer) || wander(g, m);
  }
  return wander(g, m);
}

function attackOrApproach(g: Game, m: Monster, foe: Actor, grace: boolean): number {
  const dist = Math.max(Math.abs(m.tx - tileX(foe)), Math.abs(m.ty - tileY(foe)));
  if (grace && foe.isPlayer) return 0;

  // Spells
  if (m.spells.length && dist > 0) {
    const c = tryCast(g, m, foe, false);
    if (c) return c;
  }
  // Melee
  if (dist <= m.reach() && dist >= 1) {
    // Statues, eyes and others have nothing to strike with.
    if (!m.def.attacks.length && !m.inv.weapon) return 0;
    if (dist === 2) {
      const mx = Math.round((m.tx + tileX(foe)) / 2), my = Math.round((m.ty + tileY(foe)) / 2);
      if (isSolid(g.level.get(mx, my))) return stepToward(g, m, tileX(foe), tileY(foe), foe.isPlayer);
    }
    meleeAttack(g, m, foe);
    return m.cost("attack") * ATTACK_TIME_MULT;
  }
  // Ranged weapons and throwing
  if (dist > 1 && dist <= 7) {
    if (m.rangedWeapon() && oneChanceIn(2)) {
      fireMonsterMissile(g, m, foe, m.inv.weapon!.sub);
      return m.cost("missile") * ATTACK_TIME_MULT;
    }
    const mi = m.inv.missile;
    if (mi && mi.quantity > 0 && dist <= 6 && oneChanceIn(3)) {
      fireMonsterMissile(g, m, foe, mi.sub);
      mi.quantity--;
      if (mi.quantity <= 0) m.inv.missile = undefined;
      return m.cost("missile") * ATTACK_TIME_MULT;
    }
  }
  if (m.stationary()) return 0;
  return stepToward(g, m, tileX(foe), tileY(foe), foe.isPlayer) || 0;
}

function meleeAttack(g: Game, m: Monster, t: Actor): void {
  const other = t.avatarOf;
  if (other) { if (g.world.mayHarm(m, other.player)) g.world.run(other, () => meleeAttack(other, m, other.player), m); return; }
  m.attackAnim = 0.4;
  m.attackHow = undefined;
  const p = g.player;
  const visible = g.seen.has(m.uid) || t.isPlayer;
  const attacks = m.def.attacks.length ? m.def.attacks : [{ type: "hit", damage: 1, flavour: null }];
  g.sfx({ k: "monAttack", m, type: attacks[0].type, target: t });
  attacks.forEach((a, i) => {
    if (!t.alive() || !m.alive()) return;
    if (i > 0 && hasStatus(m, "confused") && oneChanceIn(2)) return;
    const toHit = monToHit(m) - (t.isPlayer ? mutDefensePenalty(p) : 0);
    const verb = attackVerb(a.type);
    if (!hasStatus(t, "sitting") && !testHit(random2(toHit), t.evasion(), true) || hasStatus(m, "blind") && oneChanceIn(2)) {
      if (t.isPlayer) {
        g.msg(`${cap(m.name(true))} misses you.`, "lightgrey");
        p.exercise("dodging", 1);
      } else if (visible) g.msg(`${cap(m.name(true))} misses ${t.name(true)}.`, "darkgrey");
      return;
    }
    if (t.isPlayer && p.shield() > 0 && random2(p.shield() * 2 + 1) >= random2(15 + Math.floor(toHit / 2))) {
      g.msg(`You block ${m.name(true)}'s attack.`, "lightgrey");
      g.sfx({ k: "block", who: p });
      p.exercise("shields", 1);
      afterBlock(g, m, monAttackDamage(m, a, i === 0));
      return;
    }
    if (t.isPlayer && mutShroudBlocks(g)) return;
    let dmg = monAttackDamage(m, a, i === 0);
    dmg = acReduce(dmg, t.armourClass(), t.isPlayer ? 0.25 : 0);
    if (t.isPlayer && dmg > 0) p.exercise("armour", 0.6);
    let extra = applyAttackFlavour(g, m, t, a.flavour, dmg);
    if (i === 0 && m.inv.weapon?.brand) extra += applyBrand(g, m, t, m.inv.weapon.brand, dmg);
    // Harlequin's trap: attacks laced with chaos pick a random brand each hit.
    if (hasStatus(m, "chaos_lace")) extra += applyBrand(g, m, t, CHAOS_BRANDS[random2(CHAOS_BRANDS.length)], dmg);
    const total = dmg + extra;
    if (t.isPlayer) g.monsterHitPlayer(m, total, verb);
    else {
      if (visible) g.msg(`${cap(m.name(true))} ${verb} ${t.name(true)}${total > 0 ? "." : " but does no damage."}`, "lightgrey");
      g.damageMonster(t as Monster, total, m, "melee");
    }
    // Anguish: the harm it deals rebounds on it.
    if (total > 0 && hasStatus(m, "anguish") && m.alive()) {
      if (visible) g.msg(`${cap(m.name(true))} is wracked by anguish!${g.harmNote(m, total, g.player)}`, "lightmagenta");
      g.damageMonster(m, total, g.player, "anguish");
    }
  });
}

function fireMonsterMissile(g: Game, m: Monster, foe: Actor, sub: string): void {
  const wd = DATA.items.weapons[sub];
  const md = DATA.items.missiles[sub];
  const dx = foe.px - m.px + (rand() - 0.5) * 0.3, dy = foe.py - m.py + (rand() - 0.5) * 0.3;
  const d = Math.hypot(dx, dy) || 1;
  const base = wd ? wd.dam : (md?.dam ?? 2) + 4;
  const name = wd ? shotName(sub) : md?.name ?? "missile";
  fireGeneric(g, m, {
    dirX: dx / d, dirY: dy / d, name, colour: 0xd0c090, speed: wd ? 20 : 15, size: 0.06,
    dice: { n: 1, s: base + Math.floor(m.def.hd / 2) }, toHit: monToHit(m) + 4, flavour: "BEAM_MISSILE", ac: "normal",
    brand: sub === "MI_DART" ? "SPMSL_POISONED" : undefined,
  });
  if (isGun({ sub })) g.sfx({ k: "gunshot", m, dx: dx / d, dy: dy / d });
  m.attackAnim = 0.35;
  m.attackHow = wd ? "shoot" : "throw";
}

function tryCast(g: Game, m: Monster, foe: Actor, fleeing: boolean): number {
  if (hasStatus(m, "antimagic") || hasStatus(m, "silenced")) return 0;
  const total = m.spells.reduce((s, x) => s + x.freq, 0);
  if (random2(200) >= total) return 0;
  const dist = Math.hypot(foe.px - m.px, foe.py - m.py);
  const usable = m.spells.filter((slot) => {
    const sp = DATA.spells[slot.spell];
    if (!sp) return false;
    const breath = slot.flags.includes("MON_SPELL_BREATH");
    if (breath && hasStatus(m, "breath_cd")) return false;
    const n = sp.name.toLowerCase();
    if (sp.flags.includes("recovery")) return m.hp < m.maxHp * 0.7;
    if (n.includes("blink") && !n.includes("close") && !n.includes("other")) return fleeing || m.hp < m.maxHp / 2;
    if (n.includes("invisibility")) return !hasStatus(m, "invisible");
    if (sp.flags.includes("selfench")) return !hasStatus(m, n.includes("haste") ? "hasted" : n.includes("might") ? "might" : "empowered");
    if (sp.flags.includes("helpful")) return g.alliesOf(m, 7).length > 1;
    if (sp.flags.includes("mons_abjure") || /summon|call/i.test(sp.name)) return dist < 9;
    return dist <= Math.max(2, sp.maxRange) + 0.5;
  });
  if (!usable.length) return 0;
  const slot = weighted(usable.map((s) => [s, s.freq] as const))!;
  const sp = DATA.spells[slot.spell];
  const dx = foe.px - m.px, dy = foe.py - m.py;
  const d = Math.hypot(dx, dy) || 1;
  const visible = g.seen.has(m.uid);
  const natural = slot.flags.includes("MON_SPELL_NATURAL") || slot.flags.includes("MON_SPELL_BREATH");
  const ok = castEffect({ g, caster: m, spell: sp, power: monsterSpellPower(m), target: foe, dirX: dx / d, dirY: dy / d });
  if (!ok) return 0;
  g.sfx({ k: "cast", caster: m, schools: sp.schools });
  if (visible) {
    const verb = slot.flags.includes("MON_SPELL_BREATH") ? "breathes" : natural ? "uses" : slot.flags.includes("MON_SPELL_PRIEST") ? "invokes" : "casts";
    g.msg(`${cap(m.name(true))} ${verb} ${sp.name}.`, "lightmagenta");
  }
  if (slot.flags.includes("MON_SPELL_BREATH")) addStatus(m, "breath_cd", 3 + random2(4));
  m.attackAnim = 0.35;
  m.attackHow = "cast";
  return m.cost("spell");
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

export function canEnter(g: Game, m: Monster, x: number, y: number): boolean {
  const l = g.level;
  if (!l.inBounds(x, y)) return false;
  const f = l.get(x, y);
  if (f === F.DEEP_WATER) {
    if (!m.amphibious()) return false;
  } else if (f === F.LAVA) {
    if (!m.flies() && m.def.habitat !== "lava") return false;
  } else if (f === F.DOOR) {
    if (!m.canOpenDoors()) return false;
  } else if (isSolid(f)) return false;
  if (m.def.habitat === "water" && f !== F.DEEP_WATER && f !== F.SHALLOW_WATER) return false;
  if (l.monsterAt(x, y)) return false;
  if (f === F.TRAP && !m.flies() && monsterAvoidsTrap(g, m, x, y)) return false;
  const p = g.player;
  if (x === tileX(p) && y === tileY(p)) return false;
  // Don't step into the player's body even if their tile differs
  if (Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py) < 0.65) return false;
  return true;
}

/**
 * Why a blow missed: the monster gets out of its way. Half the time it ends up somewhere else beside its attacker, if there is
 * room; otherwise it only jumps aside and back, which is left to the renderer. (dx, dy) is the direction of the blow.
 */
export function evade(g: Game, m: Monster, dx: number, dy: number, mayMove: boolean): void {
  if (m.avatarOf || hasStatus(m, "paralysed") || hasStatus(m, "petrified") || m.state === "asleep") return;
  const len = Math.hypot(dx, dy) || 1, p = g.player, l = g.level;
  let side = oneChanceIn(2) ? 1 : -1;
  if (mayMove && !m.stationary() && !immobile(m) && !hasStatus(m, "netted") && m.moveT >= 0.85 && oneChanceIn(2)) {
    const was = Math.hypot(m.px - p.px, m.py - p.py), spots: [number, number][] = [];
    for (const [ox, oy] of DIRS) {
      const x = m.tx + ox, y = m.ty + oy, d = Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py);
      // Not out of reach, not behind a corner, and not from the frying pan into the fire.
      if (Math.abs(d - was) > 0.6 || d > Math.max(1.7, was + 0.3) || l.get(x, y) === F.DOOR || l.get(x, y) === F.TRAP || l.clouds.has(l.idx(x, y))) continue;
      if (canEnter(g, m, x, y) && !(ox && oy && (isSolid(l.get(m.tx + ox, m.ty)) || isSolid(l.get(m.tx, m.ty + oy))))) spots.push([x, y]);
    }
    if (spots.length) {
      const [x, y] = spots[random2(spots.length)];
      side = Math.sign((x - m.tx) * -dy + (y - m.ty) * dx) || side;
      m.moveFromX = m.px;
      m.moveFromY = m.py;
      l.moveMonster(m, x, y);
      m.moveT = 0;
      m.moveDur = 0.22;
      g.sfx({ k: "dodge", m, dx: (-dy / len) * side, dy: (dx / len) * side, moved: true });
      return;
    }
  }
  g.sfx({ k: "dodge", m, dx: (-dy / len) * side, dy: (dx / len) * side, moved: false });
}

function doStep(g: Game, m: Monster, x: number, y: number): number {
  const l = g.level;
  if (l.get(x, y) === F.DOOR) {
    setDoorway(l, x, y, true);
    g.hooks.featChanged?.();
    g.sfx({ k: "door", open: true, x, y });
    if (g.seen.has(m.uid)) g.msg(`${cap(m.name(true))} opens a door.`, "darkgrey");
    return m.cost("move");
  }
  if (m.hp < m.maxHp / 3 && !m.flies()) { const i = innards(m); if (i.wet) drip(g, m, i.cols); }
  m.moveFromX = m.px;
  m.moveFromY = m.py;
  l.moveMonster(m, x, y);
  // Moving puts out sticky flame.
  m.status.delete("sticky_flame");
  if (l.get(x, y) === F.TRAP && !m.flies()) triggerTrap(g, m, x, y);
  if (!m.alive() || !l.monsters.includes(m) || m.tx !== x || m.ty !== y) return cost0(m);
  const cost = l.get(x, y) === F.DEEP_WATER ? m.cost("swim") : m.cost("move");
  m.moveDur = Math.max(0.05, (cost / Math.max(1, m.speed())) * TURN_SECONDS);
  m.moveT = 0;
  return cost;
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function stepToward(g: Game, m: Monster, gx: number, gy: number, usePlayerFlow: boolean): number {
  if (m.stationary() || immobile(m)) return 0;
  if (hasStatus(m, "confused") && oneChanceIn(2) || m.isBatty() && oneChanceIn(3)) return randomStep(g, m);
  const flow = usePlayerFlow ? g.flow : null;
  let best: [number, number] | null = null;
  let bestScore = Infinity;
  const cur = flow ? flow[m.ty * GXM + m.tx] : -1;
  for (const [dx, dy] of DIRS) {
    const nx = m.tx + dx, ny = m.ty + dy;
    if (!canEnter(g, m, nx, ny)) continue;
    let score: number;
    if (flow && cur >= 0) {
      const v = flow[ny * GXM + nx];
      if (v < 0) continue;
      score = v + rand() * 0.1 + (dx && dy ? 0.01 : 0);
    } else {
      score = Math.hypot(gx - nx, gy - ny) + rand() * 0.2;
    }
    if (score < bestScore) { bestScore = score; best = [nx, ny]; }
  }
  if (!best) return 0;
  if (flow && cur >= 0 && bestScore > cur + 0.5) {
    // Can't get closer right now (blocked by others); shuffle sideways sometimes
    if (!oneChanceIn(3)) return 0;
  }
  return doStep(g, m, best[0], best[1]);
}

function stepAway(g: Game, m: Monster, foe: Actor): number {
  if (m.stationary() || immobile(m)) return 0;
  let best: [number, number] | null = null;
  let bd = Math.hypot(tileX(foe) - m.tx, tileY(foe) - m.ty);
  for (const [dx, dy] of DIRS) {
    const nx = m.tx + dx, ny = m.ty + dy;
    if (!canEnter(g, m, nx, ny)) continue;
    const d = Math.hypot(tileX(foe) - nx, tileY(foe) - ny) + rand() * 0.2;
    if (d > bd) { bd = d; best = [nx, ny]; }
  }
  return best ? doStep(g, m, best[0], best[1]) : 0;
}

function randomStep(g: Game, m: Monster): number {
  if (immobile(m)) return 0;
  const opts = DIRS.filter(([dx, dy]) => canEnter(g, m, m.tx + dx, m.ty + dy));
  if (!opts.length) return 0;
  const [dx, dy] = opts[random2(opts.length)];
  return doStep(g, m, m.tx + dx, m.ty + dy);
}

/** At a walk, not a run: the step takes longer. */
function stroll(m: Monster, cost: number): number {
  if (cost > 0 && m.moveT === 0) m.moveDur *= STROLL;
  return cost * STROLL;
}

function wander(g: Game, m: Monster): number {
  if (m.stationary()) return 0;
  // Words have been said: they walk up to each other.
  const foe = rivalOf(m), rival = foe ? g.level.monsters.find((o) => o.uid === foe) : undefined;
  if (rival && Math.hypot(rival.px - m.px, rival.py - m.py) > 1.6) return stepToward(g, m, rival.tx, rival.ty, false) || m.cost("move");
  // Whoever talks stands still for it.
  if (g.time < (m.marks.get("chat_until") ?? 0)) return m.cost("move");
  const round = patrol(g, m, {
    can: (x, y) => canEnter(g, m, x, y),
    go: (x, y) => stroll(m, doStep(g, m, x, y)),
    toward: (x, y) => stroll(m, stepToward(g, m, x, y, false)),
  });
  if (round !== undefined) return round;
  if (m.def.flags.includes("no_wander") || busyWith(m) || oneChanceIn(4)) return m.cost("move");
  findsSomething(g, m);
  if (m.wanderX < 0 || (m.wanderX === m.tx && m.wanderY === m.ty) || oneChanceIn(40)) {
    const spot = g.level.randomFloor((x, y) => Math.abs(x - m.tx) + Math.abs(y - m.ty) < 20);
    if (spot) { m.wanderX = spot[0]; m.wanderY = spot[1]; }
  }
  if (m.wanderX < 0) return randomStep(g, m);
  const r = stepToward(g, m, m.wanderX, m.wanderY, false);
  if (!r) {
    m.wanderX = -1;
    return randomStep(g, m) || m.cost("move");
  }
  return r;
}
