import { formAttackMult, formUnarmed } from "./forms";
import { ATTACK_TIME_MULT, AUT_SECONDS } from "../constants";
import { DATA, type MonAttack } from "../data";
import { coinflip, oneChanceIn, random2, random2avg } from "../rng";
import { type Actor, addStatus, hasStatus, putToSleep } from "./actor";
import type { Game } from "./game";
import { acidSplash, entangle } from "./gear";
import { type Item, brandName } from "./items";
import type { Monster } from "./monster";
import type { Player } from "./player";
import { mutLevel, mutSlay, mutToHit } from "./mutations";

/** crawl test_hit(): 2.5% auto-hit, 2.5% auto-miss */
export function testHit(toLand: number, ev: number, randomiseEv: boolean): boolean {
  if (toLand >= 1500) return true;
  const r = random2(1000);
  if (r < 25) return true;
  if (r < 50) return false;
  const e = randomiseEv ? random2avg(2 * ev, 2) : ev;
  return toLand >= e;
}

export function acReduce(damage: number, ac: number, gdr = 0): number {
  if (ac <= 0 || damage <= 0) return Math.max(0, damage);
  const red = random2(1 + ac);
  const minRed = Math.min(Math.floor(ac / 2), Math.floor(damage * gdr));
  return Math.max(0, damage - Math.max(red, minRed));
}

/** Resist-adjusted elemental damage (crawl resist_adjust_damage). */
export function resistAdjust(target: Actor, flavour: string, damage: number): { dmg: number; note: string } {
  const kind = flavourResist(flavour);
  if (!kind) return { dmg: damage, note: "" };
  const r = target.resist(kind);
  if (kind === "poison" || kind === "elec") {
    if (r > 0) return { dmg: kind === "elec" ? Math.floor(damage / 3) : 0, note: "resist" };
    return { dmg: damage, note: "" };
  }
  if (r < 0) return { dmg: Math.floor(damage * 3 / 2), note: "vuln" };
  if (r === 1) return { dmg: Math.floor(damage / 2), note: "resist" };
  if (r === 2) return { dmg: Math.floor(damage / 3), note: "resist" };
  if (r >= 3) return { dmg: 0, note: "immune" };
  return { dmg: damage, note: "" };
}

export function flavourResist(flavour: string): string | undefined {
  const f = flavour.toLowerCase().replace(/^beam_/, "");
  if (f.includes("fire") || f === "lava" || f === "steam" || f.includes("flame")) return f === "steam" ? "steam" : "fire";
  if (f.includes("cold") || f === "ice" || f.includes("frost") || f.includes("rime")) return "cold";
  if (f.includes("elec") || f === "thunder" || f === "lightning") return "elec";
  if (f.includes("poison") || f === "mephitic" || f === "virulence") return "poison";
  if (f === "neg" || f.includes("drain") || f === "miasma" || f === "pain" || f === "agony") return "neg";
  if (f.includes("acid") || f.includes("corrode")) return "acid";
  return undefined;
}

// ---------------------------------------------------------------------------
// Player melee
// ---------------------------------------------------------------------------

export function weaponDelaySeconds(p: Player): number {
  const w = p.equip.weapon;
  let base = 10;
  if (w?.cls === "weapon") base = DATA.items.weapons[w.sub]?.speed ?? 10;
  else if (w?.cls === "staff") base = 12;
  const sk = p.skill(p.weaponSkill());
  const min = Math.max(5, Math.floor(base / 2));
  let delay = Math.max(min, base - Math.floor(sk / 2));
  if (!w) delay = Math.max(5, 10 - Math.floor(p.skill("unarmed_combat") / 3));
  if (w?.brand === "SPWPN_SPEED") delay = Math.floor((delay * 2) / 3);
  if (p.hasEgo("SPARM_ARCHERY") && p.weaponSkill() === "ranged_weapons") delay *= 0.85;
  if (w?.brand === "SPWPN_HEAVY") delay = Math.floor((delay * 3) / 2);
  if (hasStatus(p, "hasted")) delay = (delay * 2) / 3;
  if (hasStatus(p, "berserk")) delay = (delay * 2) / 3;
  if (hasStatus(p, "finesse")) delay = delay / 2;
  if (hasStatus(p, "serpents_lash")) delay = delay / 2;
  if (hasStatus(p, "slowed")) delay = (delay * 3) / 2;
  delay *= formAttackMult(p);
  return delay * AUT_SECONDS * ATTACK_TIME_MULT;
}

export function playerToHit(p: Player, w: Item | undefined): number {
  let mhit = 15 + Math.floor(p.dex() / 2);
  mhit += p.skill("fighting");
  if (w?.cls === "weapon") {
    const wd = DATA.items.weapons[w.sub];
    mhit += (wd?.hit ?? 0) + w.plus + p.skill(p.weaponSkill());
  } else if (!w) {
    mhit += p.skill("unarmed_combat");
  } else if (w.cls === "staff") {
    mhit += p.skill("staves");
  }
  mhit += p.slaying() + (p.hasEgo("SPARM_LIGHT") ? 5 : 0);
  if (hasStatus(p, "confused")) mhit = Math.floor(mhit / 2);
  mhit += mutToHit(p);
  return mhit;
}

function strModify(p: Player, dmg: number): number {
  const mod = Math.max(0.25, (39 + (p.str() - 10) * 1.5) / 39);
  return Math.round(dmg * mod);
}

export function playerMeleeDamage(p: Player, target: Actor, w: Item | undefined, stab: boolean): { dmg: number; extra: string[] } {
  const extra: string[] = [];
  // A form's own blows, or bare hands.
  let potential = (formUnarmed(p) ?? 3) + Math.floor(p.skill("unarmed_combat"));
  if (w?.cls === "weapon") potential = DATA.items.weapons[w.sub]?.dam ?? 3;
  else if (w?.cls === "staff") potential = 5;
  potential = strModify(p, potential);
  let dmg = random2(potential + 1);
  const sk = p.skill(p.weaponSkill());
  dmg = Math.floor((dmg * (2500 + random2(Math.floor(sk * 100) + 1))) / 2500);
  dmg = Math.floor((dmg * (3000 + random2(Math.floor(p.skill("fighting") * 100) + 1))) / 3000);
  if (hasStatus(p, "might") || hasStatus(p, "berserk")) dmg += 1 + random2(10);
  const slay = (w?.cls === "weapon" ? w.plus : 0) + p.slaying() + mutSlay(p);
  dmg += slay > 0 ? random2(1 + slay) : -random2(1 - slay);
  if (w?.brand === "SPWPN_HEAVY") dmg = Math.floor((dmg * 9) / 5);
  if (p.hasEgo("SPARM_RESONANCE")) dmg = Math.round(dmg * (1 + p.skill("forgecraft") * 0.03));
  if (hasStatus(p, "weak")) dmg = Math.floor((dmg * 2) / 3);
  // God powers: Vessel of Slaughter, the Mark of Carnage, Wu Jian's martial attacks and Heavenly Storm.
  if (hasStatus(p, "slaughter")) dmg = Math.floor((dmg * 3) / 2);
  if (p.god === "Makhleb" && mutLevel(p, "MUT_MAKHLEB_MARK_CARNAGE")) dmg += random2(4);
  if (p.marks.get("martial")) dmg += random2(2 + Math.floor(p.xl / 3));
  if (hasStatus(p, "heavenly_storm")) dmg += random2(1 + (p.marks.get("storm_slay") ?? 0));
  if (stab) {
    const sb = p.weaponSkill() === "short_blades";
    dmg = Math.floor(dmg * (sb ? 2 + p.skill("stealth") / 8 + p.skill("short_blades") / 8 : 1.5));
    extra.push("stab");
  }
  dmg = acReduce(dmg, target.armourClass());
  return { dmg: Math.max(0, dmg), extra };
}

/** Apply a weapon brand after a successful hit; returns extra damage. */
export function applyBrand(g: Game, attacker: Actor, target: Actor, brand: string | undefined, dmg: number): number {
  if (!brand || brand === "SPWPN_NORMAL" || !target.alive()) return 0;
  const tname = target.name(true);
  switch (brand) {
    case "SPWPN_FLAMING": {
      const { dmg: e } = resistAdjust(target, "fire", Math.floor(random2(dmg) / 2) + 1);
      if (e > 0) g.msg(`${cap(tname)} ${target.isPlayer ? "are" : "is"} burned.`, "orange");
      return e;
    }
    case "SPWPN_FREEZING": {
      const { dmg: e } = resistAdjust(target, "cold", Math.floor(random2(dmg) / 2) + 1);
      if (e > 0) g.msg(`${cap(tname)} ${target.isPlayer ? "are" : "is"} frozen.`, "lightblue");
      return e;
    }
    case "SPWPN_ELECTROCUTION":
      if (target.resist("elec") <= 0 && oneChanceIn(4)) {
        g.msg(`Lightning courses through ${tname}!`, "lightcyan");
        return 8 + random2(13);
      }
      return 0;
    case "SPWPN_VENOM":
      if (target.resist("poison") <= 0 && coinflip()) {
        g.poison(target, 2 + random2(4), attacker);
      }
      return 0;
    case "SPWPN_DRAINING":
      if (target.resist("neg") <= 0 && oneChanceIn(3)) {
        g.msg(`${cap(tname)} ${target.isPlayer ? "are" : "is"} drained.`, "magenta");
        return Math.floor(random2(dmg) / 2) + 2;
      }
      return 0;
    case "SPWPN_VAMPIRISM":
      if (target.resist("neg") <= 0 && coinflip() && attacker.hp < attacker.maxHp) {
        const heal = 1 + random2(Math.max(1, Math.floor(dmg / 2)));
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
        if (attacker.isPlayer) g.msg("You feel better.", "green");
      }
      return 0;
    case "SPWPN_HOLY_WRATH": {
      const m = target as Monster;
      if (!target.isPlayer && (m.def.holiness.includes("undead") || m.def.holiness.includes("demonic"))) {
        g.msg(`${cap(tname)} convulses!`, "white");
        return Math.floor(dmg * 3 / 4) + 1;
      }
      return 0;
    }
    case "SPWPN_PAIN":
      if (attacker.isPlayer && target.resist("neg") <= 0) {
        const sk = (attacker as Player).skill("necromancy");
        if (random2(8) < sk) {
          g.msg(`${cap(tname)} writhes in agony.`, "magenta");
          return 1 + random2(Math.floor(sk) + 1);
        }
      }
      return 0;
    case "SPWPN_PROTECTION":
      if (attacker.isPlayer) addStatus(attacker, "protected", 6);
      return 0;
    case "SPWPN_ANTIMAGIC":
      if (!target.isPlayer) addStatus(target, "antimagic", 8);
      else {
        const p = target as Player;
        p.mp = Math.max(0, p.mp - 2 - random2(3));
      }
      return 0;
    case "SPWPN_DISTORTION":
      if (oneChanceIn(3)) {
        g.blinkActor(target, 3 + random2(4));
        return 0;
      }
      if (oneChanceIn(4)) return random2(Math.floor(dmg / 2) + 1) + 4;
      return 0;
    case "SPWPN_CHAOS": {
      // Now and then something stranger than an element: the target is muddled, slowed or hastened (yes, hastened).
      const odd = random2(10);
      if (odd === 0) { addStatus(target, "confused", 3 + random2(4)); return 0; }
      if (odd === 1) { addStatus(target, "slowed", 4 + random2(4)); return 0; }
      if (odd === 2 && oneChanceIn(3)) { addStatus(target, "hasted", 3 + random2(3)); return 0; }
      return applyBrand(g, attacker, target, ["SPWPN_FLAMING", "SPWPN_FREEZING", "SPWPN_ELECTROCUTION", "SPWPN_VENOM", "SPWPN_DRAINING", "SPWPN_DISTORTION", "SPWPN_PAIN", "SPWPN_VAMPIRISM"][random2(8)], dmg);
    }
    case "SPWPN_CONCUSSION":
      if (oneChanceIn(3)) g.knockback(target, attacker, 1);
      return 0;
    case "SPWPN_SPECTRAL":
      return coinflip() ? Math.floor(dmg / 2) : 0;
    case "SPWPN_ACID":
      return acidSplash(g, target);
    case "SPWPN_ENTANGLING":
      if (coinflip()) entangle(g, target);
      return 0;
    case "SPWPN_FOUL_FLAME":
      return Math.floor(random2(dmg) / 3) + 1;
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Monster melee
// ---------------------------------------------------------------------------

export function monToHit(m: Monster): number {
  const skilled = m.def.flags.includes("fighter") || m.def.flags.includes("archer");
  let hit = 18 + Math.floor((m.def.hd * (skilled ? 5 : 3)) / 2);
  const w = m.inv.weapon;
  if (w) hit += (DATA.items.weapons[w.sub]?.hit ?? 0) + w.plus;
  if (hasStatus(m, "confused")) hit = Math.floor(hit / 2);
  return hit;
}

export function monAttackDamage(m: Monster, a: MonAttack, firstAttack: boolean): number {
  let dmg = 1 + random2(Math.max(1, a.damage));
  const w = m.inv.weapon;
  if (w && firstAttack && a.type !== "weap_only") {
    const wd = DATA.items.weapons[w.sub];
    dmg += random2((wd?.dam ?? 0) + 1) + Math.max(0, w.plus);
  }
  if (hasStatus(m, "might") || hasStatus(m, "berserk")) dmg = Math.floor((dmg * 3) / 2);
  if (hasStatus(m, "weak")) dmg = Math.floor((dmg * 2) / 3);
  return dmg;
}

export function attackVerb(type: string): string {
  const verbs: Record<string, string> = {
    hit: "hits", bite: "bites", claw: "claws", sting: "stings", gore: "gores", trample: "tramples",
    touch: "touches", constrict: "constricts", tail_slap: "tail-slaps", tentacle_slap: "slaps",
    engulf: "engulfs", peck: "pecks", punch: "punches", kick: "kicks", headbutt: "headbutts",
    trunk_slap: "slaps", pounce: "pounces on", spore: "releases spores at", cherub: "strikes", weap_only: "hits", random: "hits",
  };
  return verbs[type] ?? "hits";
}

/** Apply a monster attack flavour to the defender. Returns extra damage. */
export function applyAttackFlavour(g: Game, m: Monster, target: Actor, flavour: string | null, dmg: number): number {
  if (!flavour || !target.alive()) return 0;
  const hd = m.def.hd;
  const tn = target.name(true);
  switch (flavour) {
    case "fire": case "pure_fire": case "sear": {
      const { dmg: e } = resistAdjust(target, "fire", hd + random2(hd));
      if (e > 0) g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "is"} engulfed in flames!`, "orange");
      return e;
    }
    case "cold": {
      const { dmg: e } = resistAdjust(target, "cold", hd + random2(Math.max(1, 2 * hd)));
      if (e > 0) g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "is"} very cold.`, "lightblue");
      return e;
    }
    case "elec": {
      if (target.resist("elec") > 0) return 0;
      g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "is"} electrocuted!`, "lightcyan");
      return hd + random2(Math.max(1, Math.floor(hd / 2)));
    }
    case "poison": case "poison_strong": case "reach_sting":
      if (target.resist("poison") <= 0 && (flavour !== "poison" || coinflip())) {
        g.poison(target, flavour === "poison_strong" ? hd * 2 + random2(hd * 2) : hd + random2(hd + 1), m);
      }
      return 0;
    case "poison_paralyse": case "minipara":
      if (target.resist("poison") <= 0 && oneChanceIn(3)) {
        addStatus(target, "paralysed", flavour === "minipara" ? 1 : 2);
        g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "is"} paralysed!`, "lightred");
      }
      return 0;
    case "acid":
      if (target.resist("acid") <= 0 && coinflip()) {
        addStatus(target, "corroded", 12);
        g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "is"} corroded!`, "yellow");
        return random2(Math.max(1, Math.floor(hd / 2)));
      }
      return 0;
    case "corrode":
      if (target.resist("acid") <= 0 && oneChanceIn(3)) {
        addStatus(target, "corroded", 12);
        g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "is"} corroded!`, "yellow");
      }
      return 0;
    case "drain": case "drain_speed":
      if (target.resist("neg") <= 0 && oneChanceIn(3)) {
        if (target.isPlayer) g.drainPlayer(1 + random2(Math.max(1, Math.floor(hd / 2))));
        else return random2(hd + 1);
      }
      if (flavour === "drain_speed" && oneChanceIn(3)) addStatus(target, "slowed", 4);
      return 0;
    case "vampiric":
      if (target.resist("neg") <= 0 && m.hp < m.maxHp) {
        m.hp = Math.min(m.maxHp, m.hp + random2(Math.max(1, dmg)) + 1);
        g.msg(`${cap(m.name(true))} is healed.`, "lightred");
      }
      return 0;
    case "confuse":
      if (oneChanceIn(3) && !g.willpowerResists(target, hd * 10)) {
        addStatus(target, "confused", 3 + random2(4));
        g.msg(`${cap(tn)} ${target.isPlayer ? "are" : "looks"} confused.`, "magenta");
      }
      return 0;
    case "weakness":
      if (oneChanceIn(3)) addStatus(target, "weak", 8);
      return 0;
    case "holy":
      return 0;
    case "pain":
      if (target.resist("neg") <= 0 && oneChanceIn(3)) {
        g.msg(`${cap(tn)} writhe${target.isPlayer ? "" : "s"} in agony.`, "magenta");
        return random2(hd + 1) + 2;
      }
      return 0;
    case "antimagic":
      if (target.isPlayer) {
        const p = target as Player;
        if (p.mp > 0) {
          p.mp = Math.max(0, p.mp - 1 - random2(hd));
          g.msg("You feel your power leaking away.", "magenta");
        }
      }
      return 0;
    case "distort": case "blink": case "blink_with":
      if (oneChanceIn(3)) g.blinkActor(flavour === "distort" ? target : m, 4);
      return 0;
    case "trample":
      if (oneChanceIn(2)) g.knockback(target, m, 1);
      return 0;
    case "steal":
      return 0;
    case "drown":
      return target.isPlayer ? random2(hd + 1) : 0;
    case "chaotic":
      return applyAttackFlavour(g, m, target, ["fire", "cold", "elec", "poison", "drain", "confuse"][random2(6)], dmg);
    case "rage":
      addStatus(m, "berserk", 8);
      return 0;
    case "sleep":
      if (oneChanceIn(4) && !g.willpowerResists(target, hd * 8)) {
        putToSleep(target, 2);
        g.msg(`${cap(tn)} ${target.isPlayer ? "fall" : "falls"} asleep!`, "lightblue");
      }
      return 0;
    default:
      return 0;
  }
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function describeHit(dmg: number): string {
  if (dmg <= 0) return "but do no damage";
  if (dmg < 5) return "";
  if (dmg < 10) return "!";
  return "!!";
}

export function brandAdjective(item: Item | undefined): string {
  return item?.brand ? brandName(item.brand) : "";
}
