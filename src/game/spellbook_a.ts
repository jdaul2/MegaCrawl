// Player spells, part A: conjurations and the elemental schools (fire, ice, air, earth, alchemy).
import { DATA } from "../data";
import { F, isSolid } from "../dungeon/feature";
import { oneChanceIn, pick, random2, rollDice } from "../rng";
import { type Actor, addStatus, hasStatus, hostileTo, tileX, tileY } from "./actor";
import { acReduce, cap, resistAdjust, testHit } from "./combat";
import { actorAt, actorsNear, cloudArea, endOngoing, hurtActor, setAlight, startOngoing } from "./magic";
import type { Monster } from "./monster";
import { BOOK as B, T, aimPoint, area, calc, coldBlooded, everyoneNear, fail, foes, isP, myMonsters, needTarget, say, strike, summonMons, wave } from "./spellcore";
import { blastProps } from "./props";
import { type CastCtx, directDamage, fireGeneric, fireZap } from "./spells";
import { mutPetrifyImmune } from "./mutations";

/** Fire a zap from the spell's data, then decorate the projectile. */
function zap(c: CastCtx, extra?: (p: NonNullable<ReturnType<typeof fireZap>>) => void, dirX = c.dirX, dirY = c.dirY): boolean {
  const pr = fireZap(c.g, c.caster, c.spell.zap!, c.power, { dirX, dirY, range: Math.max(2, c.spell.maxRange) + 0.5 });
  if (!pr) return false;
  extra?.(pr);
  return true;
}

// ----------------------------------------------------------------- conjuration

B.SPELL_BOMBARD = (c) => zap(c, () => {
  // The blast often sends the caster staggering backwards.
  if (random2(3) < 2) c.g.knockback(c.caster, { px: c.caster.px + c.dirX, py: c.caster.py + c.dirY } as Actor, 1);
});

B.SPELL_IOOD = (c) => {
  const t = c.target;
  const pr = fireGeneric(c.g, c.caster, {
    dirX: c.dirX, dirY: c.dirY, name: "orb of destruction", colour: 0xc060ff, size: 0.22, speed: 5, range: 14,
    dice: { n: 3, s: 3 + Math.floor(c.power / 7) }, flavour: "BEAM_MMISSILE", ac: "half", toHit: 1500,
  });
  pr.homing = t;
  return true;
};

B.SPELL_ISKENDERUNS_MYSTIC_BLAST = (c) => {
  // A sphere of force detonates around the caster, knocking nearby creatures back.
  c.g.effectBurst(c.caster.px, c.caster.py, 0xff80ff, 2.4, "explode:BEAM_MMISSILE");
  wave(c, "force", 2);
  blastProps(c.g, c.caster.px, c.caster.py, 2, "BEAM_MMISSILE");
  for (const a of everyoneNear(c, 2)) {
    const d = hurtActor(c.g, c.caster, a, calc(c, 2, 6, 1, 3), "BEAM_MMISSILE", "mystic blast", "half");
    if (d > 0 && a.alive()) c.g.knockback(a, c.caster, 1 + Math.floor(c.power / 50));
  }
  return true;
};

B.SPELL_STARBURST = (c) => {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    fireZap(c.g, c.caster, c.spell.zap!, c.power, { dirX: Math.cos(a), dirY: Math.sin(a), range: 5.5 });
  }
  return true;
};

B.SPELL_SEARING_RAY = (c) => {
  if (!isP(c)) return zap(c);
  const t = c.target;
  zap(c);
  // Keep pouring magic into the ray while standing still; it follows the target.
  startOngoing(c.g, {
    id: "searing_ray", owner: c.caster, dur: T * 3.5, channel: true, mpPerTurn: 1, data: { verb: "channelling the ray", n: 1 },
    turn: (g, o) => {
      o.data.n++;
      let dx = c.dirX, dy = c.dirY;
      if (t?.alive()) { const d = Math.hypot(t.px - c.caster.px, t.py - c.caster.py) || 1; dx = (t.px - c.caster.px) / d; dy = (t.py - c.caster.py) / d; }
      fireZap(g, c.caster, c.spell.zap!, c.power + o.data.n * 15, { dirX: dx, dirY: dy, range: 4.5 });
    },
  });
  return true;
};

B.SPELL_FOXFIRE = (c) => {
  // Two balls of swamp gas appear beside the caster and rapidly seek the nearest foe.
  const near = foes(c, 9).sort((a, b) => Math.hypot(a.px - c.caster.px, a.py - c.caster.py) - Math.hypot(b.px - c.caster.px, b.py - c.caster.py));
  const base = Math.atan2(c.dirY, c.dirX);
  for (const off of [-1.2, 1.2]) {
    const a = base + off;
    const pr = fireGeneric(c.g, c.caster, {
      dirX: Math.cos(a), dirY: Math.sin(a), name: "foxfire", colour: 0xff8030, size: 0.12, speed: 6, range: 12,
      dice: { n: 1, s: 4 + Math.floor(c.power / 10) }, flavour: "BEAM_FIRE", ac: "none", toHit: 1500,
    });
    pr.x += Math.cos(a) * 0.6;
    pr.y += Math.sin(a) * 0.6;
    pr.homing = near[0];
    pr.seek = true;
    pr.turnRate = 6;
  }
  return true;
};

B.SPELL_FULMINANT_PRISM = (c) => {
  const [x, y] = aimPoint(c, 4);
  const m = summonMons(c, "fulminant prism", 1, 30, [x, y], 1);
  if (!m.length) return fail(c, "There's no room for a prism there.");
  say(c, "A prism of soft gold forms and begins to glow!", "yellow");
  return true;
};

B.SPELL_BATTLESPHERE = (c) => {
  const have = myMonsters(c, ["battlesphere"])[0];
  if (have) {
    have.summonedFor = Math.max(have.summonedFor, (30 + c.power / 3) * T);
    say(c, "You recharge your battlesphere.", "lightblue");
    return true;
  }
  if (!summonMons(c, "battlesphere", 1, 30 + c.power / 3).length) return fail(c, "There's no room for a battlesphere.");
  say(c, "You conjure a globe of magical energy.", "lightblue");
  return true;
};

B.SPELL_CONJURE_BALL_LIGHTNING = (c) => {
  const n = 2 + (c.power >= 50 ? 1 : 0) + (c.power >= 100 ? 1 : 0);
  if (!summonMons(c, "ball lightning", n, 20).length) return fail(c, "There's no room for ball lightning.");
  say(c, "You create some ball lightning!", "lightcyan");
  return true;
};

B.SPELL_FULSOME_FUSILLADE = (c) => {
  if (!isP(c)) return false;
  say(c, "You begin to hurl volatile concoctions!", "yellow");
  const kinds = [["BEAM_FIRE", "fire"], ["BEAM_COLD", "frost"], ["BEAM_ELECTRICITY", "lightning"], ["BEAM_POISON", "poison"]];
  startOngoing(c.g, {
    id: "fusillade", owner: c.caster, dur: T * (5 + Math.floor(c.power / 40)), mpPerTurn: 1,
    turn: (g) => {
      // Never aimed anywhere it could hurt the caster.
      const ts = foes(c).filter((f) => Math.max(Math.abs(tileX(f) - tileX(c.caster)), Math.abs(tileY(f) - tileY(c.caster))) > 2);
      const picks: Actor[] = [];
      for (let i = 0; i < 3 && ts.length; i++) picks.push(ts.splice(random2(ts.length), 1)[0]);
      const blasts: [number, number][] = [];
      for (const t of picks) {
        const [fl, nm] = pick(kinds);
        g.explodeAt(t.px, t.py, c.caster, { n: 3, s: 5 + Math.floor(c.power / 8) }, fl, 1, `exploding beaker of ${nm}`);
        blasts.push([tileX(t), tileY(t)]);
      }
      // Overlapping explosions react violently.
      for (let i = 0; i < blasts.length; i++) for (let j = i + 1; j < blasts.length; j++) {
        if (Math.max(Math.abs(blasts[i][0] - blasts[j][0]), Math.abs(blasts[i][1] - blasts[j][1])) > 2) continue;
        const mx = (blasts[i][0] + blasts[j][0]) / 2 + 0.5, my = (blasts[i][1] + blasts[j][1]) / 2 + 0.5;
        g.effectBurst(mx, my, 0xff60ff, 1.5, "explode:BEAM_MMISSILE");
        for (const a of actorsNear(g, mx, my, 1)) {
          if (a === c.caster) continue;
          hurtActor(g, c.caster, a, rollDice(3, 6 + Math.floor(c.power / 10)), "BEAM_MMISSILE", "violent reaction");
          if (a.alive()) addStatus(a, pick(["slowed", "confused", "weak", "corroded"]), T * 5);
        }
      }
    },
  });
  return true;
};

// ----------------------------------------------------------------------- fire

B.SPELL_SCORCH = (c) => {
  const fs = foes(c, 3);
  if (!fs.length) return fail(c, "There's nothing close enough to scorch.");
  const t = pick(fs);
  const before = t.hp;
  directDamage({ ...c, target: t }, { n: 2, s: 4 + Math.floor(c.power / 10) }, "BEAM_FIRE", "scorches");
  if (t.alive() && t.hp < before) { addStatus(t, "scorched", T * (5 + random2(5))); say(c, `${cap(t.isPlayer ? "your" : t.name(true) + "'s")} resistance to fire is burned away.`, "red"); }
  return true;
};

B.SPELL_IGNITION = (c) => {
  const fs = foes(c);
  if (!fs.length) return fail(c, "There's nothing in sight to ignite.");
  // Every foe in sight is engulfed; the caster's side is never harmed.
  for (const f of fs) c.g.explodeAt(f.px, f.py, c.caster, { n: 3, s: Math.floor((10 + c.power / 3) / 3) + 1 }, "BEAM_FIRE", 1, "fireball", c.caster.team);
  return true;
};

B.SPELL_IGNITE_POISON = (c) => {
  let any = false;
  for (const a of everyoneNear(c, 7)) {
    const pois = a.status.get("poison") ?? 0;
    if (pois <= 0) continue;
    any = true;
    a.status.delete("poison");
    strike(c, a, "BEAM_FIRE", "SPELL_SCORCH", 0.8);
    hurtActor(c.g, c.caster, a, Math.floor(pois / 4) + rollDice(2, 4 + Math.floor(c.power / 10)), "BEAM_FIRE", "burning poison");
  }
  // Poisonous gases turn to flame.
  const l = c.g.level, cx = tileX(c.caster), cy = tileY(c.caster);
  for (const [i, cl] of l.clouds) {
    if (cl.type !== "poison" && cl.type !== "mephitic" && cl.type !== "miasma") continue;
    const x = i % l.w, y = Math.floor(i / l.w);
    if (!l.los(cx, cy, x, y, 8)) continue;
    cl.type = "fire";
    cl.owner = c.caster;
    any = true;
  }
  if (!any) say(c, "You sense no poison nearby to ignite.", "darkgrey");
  return true;
};

B.SPELL_STICKY_FLAME = (c) => {
  const t = c.target && Math.hypot(c.target.px - c.caster.px, c.target.py - c.caster.py) < 2.1 ? c.target : undefined;
  if (!t) return fail(c, "You need an adjacent target to spray sticky flame at.");
  strike(c, t, "BEAM_FIRE", "SPELL_SCORCH", 0.8);
  hurtActor(c.g, c.caster, t, calc(c, 2, 4, 1, 9), "BEAM_FIRE", "sticky flame");
  if (t.alive() && !(!t.isPlayer && (t as Monster).def.flags.includes("insubstantial"))) {
    setAlight(t, c.caster, T * (3 + Math.floor(c.power / 25)), c.power);
    say(c, `${cap(t.isPlayer ? "you are" : t.name(true) + " is")} covered in liquid fire!`, "red");
  }
  return true;
};

B.SPELL_FIRE_STORM = (c) => {
  const [x, y] = aimPoint(c, 5);
  c.g.effectBurst(x + 0.5, y + 0.5, 0xff5010, 3.5, "explode:BEAM_FIRE");
  c.g.sfx({ k: "explosion", x: x + 0.5, y: y + 0.5, size: 2 });
  area(c, "firestorm", x + 0.5, y + 0.5, 2, T * 5);
  blastProps(c.g, x + 0.5, y + 0.5, 2, "BEAM_FIRE");
  for (const a of actorsNear(c.g, x + 0.5, y + 0.5, 2)) {
    // Half of the storm is raw lava-hot force that ignores fire resistance.
    const roll = calc(c, 8, 5, 1, 1);
    const d = acReduce(Math.floor(roll / 2) + resistAdjust(a, "BEAM_FIRE", Math.ceil(roll / 2)).dmg, Math.floor(a.armourClass() / 2));
    if (a.isPlayer || c.g.seen.has(a.uid)) c.g.msg(`The great blast of fire engulfs ${a.isPlayer ? "you" : a.name(true)}!${c.g.harmNote(a, d, c.caster)}`, a.isPlayer ? "lightred" : "white");
    if (a.isPlayer) c.g.damagePlayer(d, "a fire storm");
    else c.g.damageMonster(a as Monster, d, c.caster, "fire");
  }
  cloudArea(c.g, x, y, 1.5, "fire", T * 4, c.caster, c.power);
  const vortex = DATA.monsterByName.get("fire vortex");
  for (let i = 0; i < 1 + random2(2) && vortex; i++) {
    const v = c.g.summonAt(x, y, "neutral", vortex, T * 6, 2);
    if (v) v.marks.set("power", c.power);
  }
  return true;
};

B.SPELL_FLAME_WAVE = (c) => {
  const roll = (g: CastCtx["g"], r: number) => {
    wave(c, "fire", r);
    blastProps(g, c.caster.px, c.caster.py, r, "BEAM_FIRE", 1);
    for (const a of everyoneNear(c, r)) hurtActor(g, c.caster, a, calc(c, 2, 9, 1, 3), "BEAM_FIRE", "flame wave", "half");
  };
  roll(c.g, 1);
  if (!isP(c)) return true;
  // Waiting in place feeds the spell: each turn a bigger wave radiates outward.
  startOngoing(c.g, {
    id: "flame_wave", owner: c.caster, dur: T * 3.5, channel: true, mpPerTurn: 1, data: { r: 1, verb: "channelling flame" },
    turn: (g, o) => { o.data.r = Math.min(4, o.data.r + 1); roll(g, o.data.r); },
  });
  return true;
};

B.SPELL_BLASTMOTE = (c) => {
  const [cx, cy] = aimPoint(c, 4);
  const cells: [number, number][] = [];
  for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) {
    if (isSolid(c.g.level.get(x, y)) || actorAt(c.g, x, y)) continue;
    if (c.g.level.los(cx, cy, x, y, 3)) cells.push([x, y]);
  }
  const n = Math.min(cells.length, 3 + Math.floor(c.power / 20));
  if (!n) return fail(c, "There's no room for blastmotes.");
  for (let i = 0; i < n; i++) {
    const [x, y] = cells.splice(random2(cells.length), 1)[0];
    c.g.level.clouds.set(c.g.level.idx(x, y), { type: "blastmote", t: T * (20 + c.power / 4), owner: c.caster, power: c.power });
  }
  c.g.effectBurst(cx + 0.5, cy + 0.5, 0xffb060, 0.8, "BEAM_FIRE");
  say(c, "Volatile blastmotes drift into the air.", "yellow");
  return true;
};

B.SPELL_DETONATION_CATALYST = (c) => {
  if (!isP(c)) return false;
  addStatus(c.caster, "detonation_catalyst", T * (10 + c.power / 10));
  c.caster.marks.set("catalyst_power", c.power);
  c.g.vfx("buff:might", c.caster.px, c.caster.py);
  say(c, "You affix a volatile catalyst to your weapon.", "yellow");
  return true;
};

B.SPELL_MONARCH_BOMB = (c) => {
  const mine = myMonsters(c, ["monarch bomb", "bomblet"]);
  if (mine.length) {
    // Recasting gives the signal: everything detonates.
    say(c, "You give the signal to detonate!", "yellow");
    for (const m of mine) {
      c.g.explodeAt(m.px, m.py, c.caster, { n: 4, s: 5 + Math.floor(c.power / 8) }, "BEAM_FIRE", 1, `${m.def.name} explosion`, c.caster.team);
      c.g.killMonster(m, null, "explode");
    }
    return true;
  }
  if (!summonMons(c, "monarch bomb", 1, 20 + c.power / 4).length) return fail(c, "There's no room for the monarch bomb.");
  say(c, "You construct a monarch bomb.", "yellow");
  return true;
};

B.SPELL_HELLFIRE_MORTAR = (c) => {
  const [x, y] = [tileX(c.caster) + Math.round(c.dirX * 2), tileY(c.caster) + Math.round(c.dirY * 2)];
  if (!summonMons(c, "hellfire mortar", 1, 10 + c.power / 10, [x, y], 2).length) return fail(c, "There's no room to split the ground there.");
  c.g.effectBurst(x + 0.5, y + 0.5, 0xff4010, 1.2, "explode:BEAM_FIRE");
  say(c, "The ground splits open and a mortar of molten rock rises!", "red");
  return true;
};

// ------------------------------------------------------------------------ ice

B.SPELL_FREEZE = (c) => {
  const t = c.target;
  if (!t || Math.hypot(t.px - c.caster.px, t.py - c.caster.py) > 1.9) return fail(c, "You need to be adjacent to a target to freeze it.");
  directDamage(c, { n: 1, s: 3 + Math.floor(c.power / 4) }, "BEAM_COLD", "freezes");
  if (t.alive() && coldBlooded(t) && t.resist("cold") <= 0) addStatus(t, "slowed", T * 3);
  return true;
};

B.SPELL_FREEZING_CLOUD = (c) => {
  const [x, y] = aimPoint(c, 5);
  cloudArea(c.g, x, y, 1.5, "freezing", T * (5 + c.power / 10), c.caster, c.power);
  c.g.effectBurst(x + 0.5, y + 0.5, 0xc0e8ff, 1.5, "BEAM_COLD");
  return true;
};

B.SPELL_OZOCUBUS_REFRIGERATION = (c) => {
  say(c, "The heat is drained from your surroundings.", "lightblue");
  wave(c, "cold", 7);
  for (const a of everyoneNear(c, 7)) {
    // Creatures packed beside their allies are partly insulated.
    let pals = 0;
    for (const o of actorsNear(c.g, tileX(a), tileY(a), 1, false)) if (o !== a && o.team === a.team) pals++;
    const d = Math.floor(calc(c, 4, 30, 4, 9) * Math.max(0.5, 1 - pals * 0.15));
    strike(c, a, "BEAM_COLD", "", 0.4);
    hurtActor(c.g, c.caster, a, d, "BEAM_COLD", "freezing air");
    if (a.alive() && coldBlooded(a) && a.resist("cold") <= 0) addStatus(a, "slowed", T * 4);
  }
  return true;
};

B.SPELL_HAILSTORM = (c) => {
  // A storm over the place aimed at, that goes on for a few turns. Never hits its caster.
  const [x, y] = aimPoint(c, 5), at = { x: x + 0.5, y: y + 0.5 }, pulses = 4;
  area(c, "hail", at.x, at.y, 2, T * pulses);
  c.g.sfx({ k: "explosion", x: at.x, y: at.y, size: 0.5 });
  say(c, "A hailstorm breaks loose!", "lightblue");
  const pelt = () => {
    blastProps(c.g, at.x, at.y, 2, "BEAM_COLD", 1);
    c.g.noise(x, y, 6);
    for (const a of actorsNear(c.g, at.x, at.y, 2)) {
      if (a === c.caster) continue;
      if (!testHit(random2(9 + Math.floor(c.power / 10)), a.evasion(), true)) { say(c, `The hail misses ${a.isPlayer ? "you" : a.name(true)}.`, "darkgrey"); continue; }
      // All of it together does somewhat more than a single volley would; half of it ignores resistance to cold.
      const roll = Math.max(1, Math.round(calc(c, 3, 15, 1, 3) * 0.4));
      const d = acReduce(Math.floor(roll / 2) + resistAdjust(a, "BEAM_COLD", Math.ceil(roll / 2)).dmg, Math.floor(a.armourClass() / 2));
      strike(c, a, "BEAM_COLD", "SPELL_SLEETSTRIKE", 0.4);
      hurtActor(c.g, c.caster, a, d, "BEAM_MMISSILE", "hail");
    }
  };
  pelt();
  startOngoing(c.g, { id: "hailstorm", owner: c.caster, dur: T * (pulses - 0.5), turn: pelt });
  return true;
};

B.SPELL_FROZEN_RAMPARTS = (c) => {
  if (!isP(c)) return false;
  const ox = tileX(c.caster), oy = tileY(c.caster);
  const r = 3;
  say(c, "The walls around you are covered in ice.", "lightblue");
  wave(c, "cold", r);
  area(c, "frost", c.caster.px, c.caster.py, r, T * 2);
  startOngoing(c.g, {
    id: "ramparts", owner: c.caster, dur: T * (10 + c.power / 5),
    turn: (g, o) => {
      if (tileX(c.caster) !== ox || tileY(c.caster) !== oy) { g.msg("The ice on the walls cracks and falls away.", "lightgrey"); endOngoing(g, o, true); return; }
      area(c, "frost", ox + 0.5, oy + 0.5, r, T * 2);
      const hit = new Set<number>();
      for (let y = oy - r; y <= oy + r; y++) for (let x = ox - r; x <= ox + r; x++) {
        if (!isSolid(g.level.get(x, y)) || !g.level.los(ox, oy, x, y, r + 1)) continue;
        for (const a of actorsNear(g, x, y, 1, false)) {
          if (hit.has(a.uid) || !hostileTo(c.caster, a)) continue;
          hit.add(a.uid);
          g.effectBurst(a.px, a.py, 0xa0e0ff, 0.4, "BEAM_COLD");
          hurtActor(g, c.caster, a, calc(c, 1, 6, 1, 6), "BEAM_COLD", "icy wall");
          if (a.alive() && coldBlooded(a)) addStatus(a, "slowed", T * 2);
        }
      }
    },
  });
  return true;
};

B.SPELL_ENGLACIATION = (c) => {
  say(c, "You radiate an aura of cold.", "lightblue");
  wave(c, "cold", 7);
  for (const f of foes(c)) {
    if (f.resist("cold") > 0) continue;
    const secs = T * Math.max(2, (5 + c.power / 8) * (coldBlooded(f) ? 2 : 1) - f.hd() / 3);
    addStatus(f, coldBlooded(f) ? "englaciated" : "slowed", secs);
    c.g.effectBurst(f.px, f.py, 0xa0e0ff, 0.5, "hex");
    say(c, `${cap(f.isPlayer ? "you" : f.name(true))} ${coldBlooded(f) ? "is chilled to the bone" : "slows down"}.`, "lightblue");
  }
  return true;
};

B.SPELL_POLAR_VORTEX = (c) => {
  if (!isP(c)) return false;
  if (hasStatus(c.caster, "vortex_cd")) return fail(c, "The winds have not yet calmed enough to call the vortex again.");
  const [cx, cy] = aimPoint(c, 5), at = { x: cx + 0.5, y: cy + 0.5 };
  say(c, "A freezing vortex touches down!", "lightblue");
  area(c, "vortex", at.x, at.y, 3, T * (6 + c.power / 25));
  startOngoing(c.g, {
    id: "polar_vortex", owner: c.caster, dur: T * (6 + c.power / 25),
    turn: (g) => {
      // Less effective in cramped areas.
      let open = 0;
      for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) if (!isSolid(g.level.get(x, y))) open++;
      const scale = Math.max(0.3, open / 25);
      blastProps(g, at.x, at.y, 2, "BEAM_COLD", 1);
      for (const a of actorsNear(g, at.x, at.y, 3)) {
        if (a === c.caster) continue;
        const roll = Math.floor(calc(c, 3, 9, 1, 4) * scale);
        hurtActor(g, c.caster, a, Math.floor(roll / 2) + resistAdjust(a, "BEAM_COLD", Math.ceil(roll / 2)).dmg, "BEAM_MMISSILE", "freezing vortex");
        if (a.alive() && oneChanceIn(2)) g.blinkActor(a, 2);
      }
    },
    end: (g) => { addStatus(c.caster, "vortex_cd", T * 15); g.msg("The vortex dissipates.", "lightgrey"); },
  });
  return true;
};

B.SPELL_SIMULACRUM = (c) => {
  const t = c.target;
  if (!t || t.isPlayer || Math.hypot(t.px - c.caster.px, t.py - c.caster.py) > 1.9) return fail(c, "You need an adjacent creature to sculpt.");
  const m = t as Monster;
  const h = m.def.holiness;
  if (!(h.includes("natural") || h.includes("demonic") || h.includes("holy"))) return fail(c, "You can only sculpt living, demonic or holy creatures.");
  if (myMonsters(c, [`${m.def.name} simulacrum`]).length + myMonsters(c, []).filter((x) => x.marks.get("simulacrum")).length >= 5) return fail(c, "You can't maintain any more simulacra.");
  const def = { ...m.def, id: `${m.def.id}_SIMULACRUM`, name: `${m.def.name} simulacrum`, colour: "lightblue", hp10x: Math.max(10, Math.floor(m.def.hp10x / 2)), spells: null, unique: false, resists: { ...m.def.resists, cold: 3, fire: -1 } };
  const n = 1 + (c.power >= 50 ? 1 : 0) + (c.power >= 100 ? 1 : 0);
  let made = 0;
  for (let i = 0; i < n; i++) {
    const s = c.g.summonAt(m.tx, m.ty, c.caster.team, def as typeof m.def, T * (20 + c.power / 4), 2);
    if (!s) continue;
    s.marks.set("simulacrum", 1);
    addStatus(s, "paralysed", T * 2);
    made++;
  }
  if (!made) return fail(c, "There's no room to sculpt a simulacrum.");
  say(c, `Icy simulacra of ${m.name(true)} begin to take shape.`, "lightblue");
  return true;
};

B.SPELL_PERMAFROST_ERUPTION = (c) => {
  // Always aims for the largest cluster of foes, never next to the caster.
  const cand = foes(c).filter((f) => Math.max(Math.abs(tileX(f) - tileX(c.caster)), Math.abs(tileY(f) - tileY(c.caster))) > 1);
  if (!cand.length) return fail(c, "There are no suitable targets in sight.");
  let best = cand[0], bestN = -1;
  for (const f of cand) {
    const n = cand.filter((o) => Math.max(Math.abs(tileX(o) - tileX(f)), Math.abs(tileY(o) - tileY(f))) <= 1).length;
    if (n > bestN) { bestN = n; best = f; }
  }
  strike(c, best, "BEAM_FRAG", "SPELL_LRD", 1);
  hurtActor(c.g, c.caster, best, calc(c, 4, 6, 3, 8), "BEAM_MMISSILE", "falling rock");
  c.g.effectBurst(best.px, best.py, 0xa0e0ff, 1.6, "explode:BEAM_COLD");
  for (const a of actorsNear(c.g, best.px, best.py, 1)) if (a !== c.caster) hurtActor(c.g, c.caster, a, calc(c, 3, 6, 1, 4), "BEAM_COLD", "piercing cold");
  return true;
};

B.SPELL_HOARFROST_CANNONADE = (c) => {
  if (!summonMons(c, "hoarfrost cannon", 2, 8 + c.power / 10).length) return fail(c, "There's no room for the cannons.");
  say(c, "You sculpt a pair of icy cannons.", "lightblue");
  return true;
};

B.SPELL_SPLINTERFROST_SHELL = (c) => {
  const def = DATA.monsterByName.get("splinterfrost barricade");
  if (!def) return false;
  const cx = tileX(c.caster), cy = tileY(c.caster);
  const base = Math.atan2(c.dirY, c.dirX);
  let made = 0;
  for (const off of [-1.57, -0.79, 0, 0.79, 1.57]) {
    const x = cx + Math.round(Math.cos(base + off)), y = cy + Math.round(Math.sin(base + off));
    if (isSolid(c.g.level.get(x, y)) || actorAt(c.g, x, y)) continue;
    const m = c.g.summonAt(x, y, c.caster.team, def, T * (15 + c.power / 5), 0);
    if (m) { m.marks.set("power", c.power); made++; }
  }
  if (!made) return fail(c, "There's no room for a barricade.");
  say(c, "A frangible shell of ice forms around you.", "lightblue");
  return true;
};

// ------------------------------------------------------------------------ air

B.SPELL_AIRSTRIKE = (c) => {
  const t = needTarget(c);
  if (!t) return false;
  // More damage the more empty space surrounds the target.
  let open = 0;
  for (let y = tileY(t) - 1; y <= tileY(t) + 1; y++) for (let x = tileX(t) - 1; x <= tileX(t) + 1; x++) if (!isSolid(c.g.level.get(x, y)) && !actorAt(c.g, x, y)) open++;
  directDamage(c, { n: 2, s: 6 + Math.floor(c.power / 7) + open }, "BEAM_ELECTRICITY", "strikes");
  return true;
};

function chainArcs(c: CastCtx, start: Actor[], maxHops: number, reach: number, dmg: (hop: number) => number, name: string, spareCaster: boolean): void {
  const hit = new Set<number>([c.caster.uid]);
  let frontier: Actor[] = [];
  for (const a of start) { hit.add(a.uid); frontier.push(a); }
  let prev: Actor = c.caster;
  for (let hop = 0; hop < maxHops && frontier.length; hop++) {
    const next: Actor[] = [];
    for (const a of frontier) {
      c.g.effectBurst(a.px, a.py, 0xc0e0ff, 0.5, "strike:BEAM_ELECTRICITY:SPELL_DISCHARGE", prev);
      hurtActor(c.g, c.caster, a, dmg(hop), "BEAM_ELECTRICITY", name, "half");
      prev = a;
      for (const o of actorsNear(c.g, a.px, a.py, reach)) {
        if (hit.has(o.uid) || (spareCaster && o === c.caster)) continue;
        hit.add(o.uid);
        next.push(o);
      }
    }
    frontier = next;
  }
}

B.SPELL_ARCJOLT = (c) => {
  const start = everyoneNear(c, 2);
  wave(c, "shock", 2);
  if (!start.length) { say(c, "The air crackles harmlessly.", "darkgrey"); return true; }
  chainArcs(c, start, 6, 1, () => calc(c, 2, 8, 1, 4), "arcjolt", true);
  return true;
};

B.SPELL_CHAIN_LIGHTNING = (c) => {
  const near = everyoneNear(c, 8).sort((a, b) => Math.hypot(a.px - c.caster.px, a.py - c.caster.py) - Math.hypot(b.px - c.caster.px, b.py - c.caster.py));
  if (!near.length) { say(c, "Lightning arcs harmlessly from your fingers.", "darkgrey"); return true; }
  const base = calc(c, 3, 0, 2, 1) + 6;
  // Arcs to the nearest creature, then outward; each hop does less damage.
  chainArcs(c, [near[0]], 8, 4, (hop) => Math.max(1, Math.floor(base * Math.pow(0.75, hop))), "lightning", true);
  return true;
};

B.SPELL_ELECTRIC_CHARGE = (c) => {
  const t = needTarget(c, 4);
  if (!t || t.isPlayer) return false;
  if (!isP(c)) return false;
  const p = c.g.player;
  const dist = Math.hypot(t.px - p.px, t.py - p.py);
  const spot = c.g.freeSpotNear(tileX(t), tileY(t), 1, true);
  if (!spot) return fail(c, "There's no room to land next to that.");
  c.g.effectBurst(p.px, p.py, 0xc0e0ff, 0.6, "blink");
  c.g.moveActorTo(p, spot[0], spot[1]);
  c.g.effectBurst(t.px, t.py, 0xc0e0ff, 0.6, "strike:BEAM_ELECTRICITY:SPELL_DISCHARGE", { px: p.px, py: p.py } as Actor);
  say(c, `You charge at ${t.name(true)}!`, "lightcyan");
  c.g.playerMeleeHit(t as Monster, false, { forceHit: true });
  if (t.alive()) hurtActor(c.g, p, t, rollDice(1, 3 + Math.floor(dist * 2) + Math.floor(c.power / 10)), "BEAM_ELECTRICITY", "electric charge");
  return true;
};

B.SPELL_MAXWELLS_COUPLING = (c) => {
  if (!isP(c)) return false;
  if (!foes(c).length) return fail(c, "You need a visible foe to build up charge.");
  say(c, "You begin to accumulate electric charge.", "lightcyan");
  const need = Math.max(2, 5 - Math.floor(c.power / 40));
  startOngoing(c.g, {
    id: "maxwell", owner: c.caster, dur: T * (need + 0.5), channel: true, data: { verb: "building charge", n: 0 },
    turn: (g, o) => {
      o.data.n++;
      g.vfx("buff:hasted", c.caster.px, c.caster.py);
      if (o.data.n < need) return;
      const fs = foes(c).filter((f) => !f.isPlayer).sort((a, b) => Math.hypot(a.px - c.caster.px, a.py - c.caster.py) - Math.hypot(b.px - c.caster.px, b.py - c.caster.py));
      o.done = true;
      if (!fs.length) { g.msg("The charge dissipates harmlessly.", "darkgrey"); return; }
      const t = fs[0] as Monster;
      g.effectBurst(t.px, t.py, 0xffffff, 1.2, "strike:BEAM_ELECTRICITY:SPELL_DISCHARGE", c.caster);
      g.msg(`The charge couples with ${t.name(true)}, vaporising it!${g.harmNote(t, t.hp + 1, c.caster)}`, "lightcyan");
      g.damageMonster(t, t.hp + 1, c.caster, "lightning");
    },
  });
  return true;
};

B.SPELL_MAGNAVOLT = (c) => {
  const t = needTarget(c, 7);
  if (!t) return false;
  zap(c);
  addStatus(t, "magnetised", T * (10 + c.power / 10));
  // Every other magnetised target in sight is struck too.
  for (const f of foes(c)) {
    if (f === t || !hasStatus(f, "magnetised")) continue;
    strike(c, f, "BEAM_ELECTRICITY", "SPELL_DISCHARGE");
    hurtActor(c.g, c.caster, f, rollDice(4, 3 + Math.floor(c.power / 10)), "BEAM_ELECTRICITY", "arc of electricity", "half");
  }
  return true;
};

B.SPELL_PLASMA_BEAM = (c) => {
  const fs = foes(c);
  if (!fs.length) return fail(c, "There's nothing in sight to fire at.");
  const t = fs.sort((a, b) => Math.hypot(b.px - c.caster.px, b.py - c.caster.py) - Math.hypot(a.px - c.caster.px, a.py - c.caster.py))[0];
  const d = Math.hypot(t.px - c.caster.px, t.py - c.caster.py) || 1;
  const dx = (t.px - c.caster.px) / d, dy = (t.py - c.caster.py) / d;
  fireGeneric(c.g, c.caster, { dirX: dx, dirY: dy, name: "ionised plasma", colour: 0xc0e0ff, size: 0.14, beam: true, speed: 20, range: 7.5, dice: { n: 1, s: 10 + Math.floor(c.power * 11 / 20) }, flavour: "BEAM_ELECTRICITY", ac: "half", toHit: 7 + Math.floor(c.power / 40) + 30 });
  zap(c, undefined, dx, dy);
  return true;
};

B.SPELL_SILENCE = (c) => {
  if (!isP(c)) return false;
  const dur = T * (10 + c.power / 5);
  addStatus(c.caster, "silenced", dur);
  say(c, "A profound silence engulfs you.", "lightgrey");
  c.g.vfx("scroll:SCR_SILENCE", c.caster.px, c.caster.py);
  area(c, "silence", c.caster.px, c.caster.py, 1 + c.power / 25, dur, true);
  startOngoing(c.g, {
    id: "silence", owner: c.caster, dur,
    turn: (g, o) => {
      // The radius shrinks over time, eventually covering only the caster.
      const r = Math.max(0, Math.round((1 + c.power / 25) * (1 - o.t / o.dur)));
      for (const a of everyoneNear(c, r)) addStatus(a, "silenced", T * 1.5);
    },
  });
  return true;
};

// ---------------------------------------------------------------------- earth

B.SPELL_LRD = (c) => {
  const brittle = (m: Monster) => hasStatus(m, "petrified") || /ice|bone|skeleton|golem|statue|crystal|stone|gargoyle|iron|obsidian|rock|boulder|salt|clay|lich/.test(m.def.name);
  const t = c.target && !c.target.isPlayer && brittle(c.target as Monster) ? c.target : undefined;
  let x: number, y: number, kind: "rock" | "metal" | "crystal" = "rock";
  if (t) {
    x = t.px; y = t.py;
    const n = (t as Monster).def.name;
    kind = /crystal|diamond/.test(n) ? "crystal" : /iron|golem|metal/.test(n) ? "metal" : "rock";
  } else {
    // Fragment the first wall along the aim line.
    let hit: [number, number] | null = null;
    for (let d = 0.5; d <= 7; d += 0.25) {
      const wx = Math.floor(c.caster.px + c.dirX * d), wy = Math.floor(c.caster.py + c.dirY * d);
      if (isSolid(c.g.level.get(wx, wy))) { hit = [wx, wy]; break; }
    }
    if (!hit) return fail(c, "You need to target a wall or a brittle creature.");
    const f = c.g.level.get(hit[0], hit[1]);
    if (f === F.PERMAROCK || f === F.CLEAR_PERMAROCK || f === F.DOOR || f === F.TREE) return fail(c, "That is too sturdy to fragment.");
    kind = f === F.CRYSTAL ? "crystal" : f === F.METAL ? "metal" : "rock";
    x = hit[0] + 0.5 - c.dirX * 0.6; y = hit[1] + 0.5 - c.dirY * 0.6;
  }
  const radius = kind === "crystal" ? 2 : 1;
  const dice = { n: kind === "rock" ? 3 : 4, s: (kind === "crystal" ? 8 : kind === "metal" ? 7 : 5) + Math.floor(c.power / 8) };
  c.g.effectBurst(x, y, 0xc0b0a0, 1 + radius, "strike:BEAM_FRAG:SPELL_LRD");
  c.g.sfx({ k: "explosion", x, y, size: radius });
  area(c, "wave-earth", x, y, radius, 0.4);
  blastProps(c.g, x, y, radius, "BEAM_FRAG");
  for (const a of actorsNear(c.g, x, y, radius)) {
    // Shrapnel is strongly reduced by armour.
    const d = acReduce(rollDice(dice.n, dice.s), a.armourClass() * 2);
    if (a.isPlayer || c.g.seen.has(a.uid)) c.g.msg(`The blast of shrapnel hits ${a.isPlayer ? "you" : a.name(true)}${d ? "!" : " but does no damage."}${c.g.harmNote(a, d, c.caster)}`, a.isPlayer ? "lightred" : "white");
    if (a.isPlayer) c.g.damagePlayer(d, "a blast of shrapnel");
    else c.g.damageMonster(a as Monster, d, c.caster, "frag");
  }
  return true;
};

B.SPELL_SHATTER = (c) => {
  say(c, "The dungeon rumbles!", "yellow");
  c.g.vfx("scroll:SCR_NOISE", c.caster.px, c.caster.py);
  wave(c, "earth", 7);
  blastProps(c.g, c.caster.px, c.caster.py, 7, "BEAM_FRAG");
  for (const a of everyoneNear(c, 7)) {
    if (a.isPlayer && a === c.caster) continue;
    let d = rollDice(5, 8 + Math.floor(c.power / 12));
    if (!a.isPlayer) {
      const m = a as Monster;
      if (hasStatus(m, "petrified") || /ice|bone|skeleton|golem|statue|crystal|stone|gargoyle|iron|obsidian|rock/.test(m.def.name)) d *= 2;
      else if (m.flies() || m.def.flags.includes("insubstantial") || m.def.flags.includes("amorphous")) d = Math.floor(d / 2);
    }
    strike(c, a, "BEAM_FRAG", "SPELL_LRD", 0.5);
    hurtActor(c.g, c.caster, a, d, "BEAM_MMISSILE", "shattering force", "full");
  }
  // Nearby walls may crumble.
  const l = c.g.level, cx = tileX(c.caster), cy = tileY(c.caster);
  for (let y = cy - 5; y <= cy + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) {
    const f = l.get(x, y);
    if (!l.inBounds(x, y) || l.vault[l.idx(x, y)] || x <= 0 || y <= 0 || x >= l.w - 1 || y >= l.h - 1) continue;
    if ((f === F.ROCK || f === F.STONE || f === F.CRYSTAL || f === F.CLEAR_ROCK || f === F.CLEAR_STONE || f === F.STATUE) && oneChanceIn(3)) {
      l.set(x, y, F.FLOOR);
      c.g.effectBurst(x + 0.5, y + 0.5, 0x908070, 0.8, "BEAM_FRAG");
    }
  }
  c.g.hooks.featChanged?.();
  return true;
};

B.SPELL_BOULDER = (c) => {
  const pr = fireGeneric(c.g, c.caster, {
    dirX: c.dirX, dirY: c.dirY, name: "rolling boulder", colour: 0x8a7a68, size: 0.35, speed: 5, range: 9, beam: true,
    dice: { n: 3, s: 6 + Math.floor(c.power / 6) }, flavour: "BEAM_MISSILE", ac: "normal", toHit: 1500, launcher: true,
  });
  pr.knockback = 1;
  pr.power = rollDice(3, 6 + Math.floor(c.power / 6));
  say(c, "You launch a massive boulder!", "yellow");
  return true;
};

B.SPELL_PETRIFY = (c) => {
  const t = needTarget(c, 6);
  if (!t) return false;
  // Chains to up to two other foes near the first target, with less power.
  const chain = [t, ...foes(c).filter((f) => f !== t && Math.max(Math.abs(tileX(f) - tileX(t)), Math.abs(tileY(f) - tileY(t))) <= 2).slice(0, 2)];
  chain.forEach((a, i) => {
    const pw = i === 0 ? c.power : Math.floor(c.power * 2 / 3);
    strike(c, a, "BEAM_PETRIFY", "", 0.5);
    if (c.g.willpowerResists(a, pw) || (a.isPlayer && mutPetrifyImmune(c.g.player))) { say(c, `${cap(a.isPlayer ? "you" : a.name(true))} ${a.isPlayer ? "resist" : "resists"}.`, "darkgrey"); return; }
    addStatus(a, "slowed", T * 1.5);
    say(c, `${cap(a.isPlayer ? "you" : a.name(true))} ${a.isPlayer ? "are" : "is"} slowly turning to stone.`, "lightgrey");
    startOngoing(c.g, { id: "petrifying", owner: a, dur: T, end: (g, _o, cancelled) => {
      if (cancelled || !a.alive()) return;
      const secs = T * (3 + Math.floor(pw / 25) + random2(3));
      addStatus(a, "paralysed", secs);
      addStatus(a, "petrified", secs);
      if (a.isPlayer || g.seen.has(a.uid)) g.msg(`${cap(a.isPlayer ? "you" : a.name(true))} ${a.isPlayer ? "are" : "is"} turned to stone!`, "lightgrey");
    } });
  });
  return true;
};

B.SPELL_LEDAS_LIQUEFACTION = (c) => {
  if (!isP(c)) return false;
  const dur = T * (10 + c.power / 10);
  say(c, "The ground around you becomes liquefied!", "brown");
  area(c, "mud", c.caster.px, c.caster.py, 1 + c.power / 30, dur, true);
  startOngoing(c.g, {
    id: "liquefaction", owner: c.caster, dur,
    turn: (g, o) => {
      addStatus(c.caster, "slowed", T * 1.2);
      const r = Math.max(0, Math.round((1 + c.power / 30) * (1 - o.t / o.dur)));
      for (const f of foes(c, r + 0.5)) {
        if (f.isPlayer || (f as Monster).flies()) continue;
        addStatus(f, "slowed", T * 1.5);
        if (oneChanceIn(3)) g.effectBurst(f.px, f.py, 0x806040, 0.4, "BEAM_FRAG");
      }
    },
  });
  return true;
};

// -------------------------------------------------------------------- alchemy

B.SPELL_MEPHITIC_CLOUD = (c) => {
  const [x, y] = aimPoint(c, 4);
  c.g.effectBurst(x + 0.5, y + 0.5, 0x80ff40, 1.2, "cloud:poison");
  cloudArea(c.g, x, y, 1.2, "mephitic", T * (4 + c.power / 20), c.caster, c.power);
  return true;
};

B.SPELL_MERCURY_ARROW = (c) => zap(c, (pr) => {
  pr.afterHit = (g, t) => {
    // The weakening splashes to adjacent creatures and ignores poison resistance.
    for (const a of actorsNear(g, t.px, t.py, 1)) if (a === t || hostileTo(c.caster, a)) addStatus(a, "weak", T * (4 + random2(4)));
  };
});

B.SPELL_OLGREBS_TOXIC_RADIANCE = (c) => {
  if (!isP(c)) return false;
  say(c, "You begin to radiate toxic energy.", "lightgreen");
  wave(c, "toxic", 7);
  area(c, "toxic", c.caster.px, c.caster.py, 6, T * (6 + c.power / 10), true);
  startOngoing(c.g, {
    id: "olgreb", owner: c.caster, dur: T * (6 + c.power / 10),
    turn: (g) => {
      g.vfx("buff:empowered", c.caster.px, c.caster.py, 0x60ff30);
      for (const a of everyoneNear(c, 7)) if (a.resist("poison") <= 0) g.poison(a, 1 + random2(2 + Math.floor(c.power / 40)), c.caster);
    },
    end: (g) => g.msg("Your toxic aura wanes.", "lightgrey"),
  });
  return true;
};

B.SPELL_NOXIOUS_BOG = (c) => {
  const l = c.g.level, [cx, cy] = aimPoint(c, 5);
  const r = Math.min(4, 2 + Math.floor(c.power / 50));
  let n = 0;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    const f = l.get(x, y);
    if (isSolid(f) || f === F.DEEP_WATER || f === F.LAVA || !l.los(cx, cy, x, y, r + 1)) continue;
    // The bog can't form next to more than one solid feature.
    let solid = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && isSolid(l.get(x + dx, y + dy))) solid++;
    if (solid > 1 || Math.hypot(x - cx, y - cy) > r + 0.3) continue;
    l.clouds.set(l.idx(x, y), { type: "bog", t: T * (8 + c.power / 5) * (0.8 + Math.random() * 0.4), owner: c.caster, power: c.power });
    n++;
  }
  if (!n) return fail(c, "There's no room for a bog here.");
  area(c, "bog", cx + 0.5, cy + 0.5, r, 0.8);
  say(c, "You spew forth a torrent of noxious sludge!", "lightgreen");
  return true;
};

B.SPELL_INTOXICATE = (c) => {
  let any = false;
  wave(c, "mind", 7);
  for (const f of foes(c)) {
    if (f.isPlayer) continue;
    const m = f as Monster;
    if (m.def.intelligence !== "human" || f.resist("poison") > 0) continue;
    if (random2(3 * m.def.hd) > c.power) continue;
    addStatus(m, "confused", T * (3 + c.power / 10));
    c.g.effectBurst(m.px, m.py, 0xd0a040, 0.5, "hex");
    say(c, `${cap(m.name(true))} looks rather confused.`, "lightgreen");
    any = true;
  }
  if (any && isP(c)) { addStatus(c.caster, "confused", T); c.g.msg("You feel a little dizzy.", "lightmagenta"); }
  if (!any) say(c, "Nothing appears to be affected.", "darkgrey");
  return true;
};

B.SPELL_IRRADIATE = (c) => {
  c.g.effectBurst(c.caster.px, c.caster.py, 0xff60ff, 1.5, "explode:BEAM_MMISSILE");
  wave(c, "toxic", 1.5, 0.5);
  for (const a of everyoneNear(c, 1)) {
    hurtActor(c.g, c.caster, a, calc(c, 3, 9, 1, 3), "BEAM_MMISSILE", "blast of radiation", "half");
    if (a.alive()) { addStatus(a, "weak", T * 8); if (oneChanceIn(2)) addStatus(a, "corroded", T * 8); }
  }
  if (isP(c)) {
    const contam = (c.caster.marks.get("contam") ?? 0) + 1;
    c.caster.marks.set("contam", contam);
    if (contam >= 3 && oneChanceIn(2)) {
      c.g.msg("The magical contamination warps your body!", "lightmagenta");
      addStatus(c.caster, pick(["slowed", "confused", "weak"]), T * 4);
      c.caster.marks.set("contam", 1);
    } else c.g.msg("You feel contaminated.", "magenta");
  }
  return true;
};

B.SPELL_WALKING_ALEMBIC = (c) => {
  if (!summonMons(c, "walking alembic", 1, 20 + c.power / 5).length) return fail(c, "There's no room for the alembic.");
  say(c, "You construct a walking alembic.", "lightgreen");
  return true;
};

