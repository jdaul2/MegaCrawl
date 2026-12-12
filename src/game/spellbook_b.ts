// Player spells, part B: translocation, hexes, necromancy, summoning and forgecraft.
import { setDoorway } from "../dungeon/doors";
import { DATA } from "../data";
import { F, isSolid, isWallLike } from "../dungeon/feature";
import { oneChanceIn, pick, random2, rollDice } from "../rng";
import { type Actor, addStatus, hasStatus, hostileTo, tileX, tileY, mine } from "./actor";
import { chestSpot, openChest } from "./chests";
import { cap } from "./combat";
import { lockAt, locked, unlockDoor } from "./keys";
import { actorAt, actorsNear, endOngoing, findOngoing, hurtActor, isLiving, isSummoned, startOngoing } from "./magic";
import type { Monster } from "./monster";
import type { Player } from "./player";
import { BOOK as B, T, aimPoint, area, dir8, everyoneNear, fail, foes, holiness, isBrainless, isP, myMonsters, needTarget, say, strike, summonMons, wave } from "./spellcore";
import { blastProps } from "./props";
import { BASE_HANDLERS, type CastCtx, fireZap } from "./spells";

const FORGED = ["spellspark servitor", "blazeheart golem", "lightning spire", "clockwork bee", "battlesphere", "phalanx beetle", "hoarfrost cannon", "diamond sawblade", "monarch bomb", "walking alembic", "platinum paragon", "splinterfrost barricade", "hellfire mortar", "armour echo", "living spell"];

// --------------------------------------------------------------- translocation

B.SPELL_BLINK = (c) => {
  if (isP(c) && hasStatus(c.caster, "blink_cd")) return fail(c, "You can't blink again so soon.");
  c.g.blinkActor(c.caster, 5);
  if (isP(c)) addStatus(c.caster, "blink_cd", T * Math.max(2, 8 - Math.floor(c.power / 15)));
  return true;
};

/** Opens the locked door or grand chest nearest the caster within reach, the one aimed at first, as a key would. */
B.SPELL_PICK_LOCK = (c) => {
  if (!isP(c)) return false;
  const g = c.g, l = g.level, p = c.caster, reach = c.spell.maxRange + 0.5;
  const px = tileX(p), py = tileY(p);
  let best: { x: number; y: number; open: () => void } | undefined, score = Infinity;
  const consider = (x: number, y: number, cx: number, cy: number, open: () => void) => {
    const dx = cx - p.px, dy = cy - p.py, d = Math.hypot(dx, dy);
    if (d > reach || !l.los(px, py, x, y)) return;
    const off = d < 0.5 ? 0 : 1 - (dx * c.dirX + dy * c.dirY) / (d * (Math.hypot(c.dirX, c.dirY) || 1));
    const s = d + off * 2;
    if (s < score) { score = s; best = { x: cx, y: cy, open }; }
  };
  for (const i of l.locks?.keys() ?? []) {
    const x = i % l.w, y = Math.floor(i / l.w);
    if (lockAt(l, x, y) && locked(l, x, y)) consider(x, y, x + 0.5, y + 0.5, () => unlockDoor(g, x, y, true));
  }
  for (const ch of l.chests ?? []) {
    if (ch.open || !ch.grand) continue;
    const [cx, cy] = chestSpot(ch);
    consider(ch.x, ch.y, cx, cy, () => openChest(g, ch, true));
  }
  if (!best) return fail(c, "There is no lock within reach.");
  const b = best as { x: number; y: number; open: () => void };
  g.effectBurst(b.x, b.y, 0xb050ff, 0.5, "blink");
  b.open();
  return true;
};

B.SPELL_PASSWALL = (c) => {
  if (!isP(c)) return false;
  const g = c.g, l = g.level, p = c.caster as Player;
  const [dx, dy] = dir8(c);
  const sx = tileX(p), sy = tileY(p);
  const passable = (f: F) => f === F.ROCK || f === F.SLIMY_WALL || f === F.CLEAR_ROCK;
  const range = Math.max(1, c.spell.maxRange);
  // Walk through rock (Crawl passwall_path): the destination is the first non-rock cell.
  let walls = 0;
  let dest: [number, number] | null = null;
  for (let i = 1; i - 1 <= range; i++) {
    const x = sx + dx * i, y = sy + dy * i;
    if (!l.inBounds(x, y)) break;
    if (!passable(l.get(x, y))) { dest = [x, y]; break; }
    walls++;
  }
  if (walls === 0) return fail(c, "There is no adjacent passable wall in that direction.");
  if (!dest) return fail(c, walls > range ? "This rock feels extremely deep." : "You sense an overwhelming volume of rock.");
  const [tx, ty] = dest;
  const mon = l.monsterAt(tx, ty);
  if (g.playerBlockedBy(l.get(tx, ty)) && l.get(tx, ty) !== F.DOOR || mon?.stationary()) return fail(c, "Something is blocking your path through the rock.");
  // Meditating on the wall takes (walls + 1) turns, with extra AC from the rock.
  const secs = T * (walls + 1);
  addStatus(p, "passwall", secs);
  p.marks.set("passwall_ac", 5 + Math.floor(c.power / 10));
  p.attackCooldown = Math.max(p.attackCooldown, secs);
  g.msg("You begin to meditate on the wall.", "lightgrey");
  g.effectBurst(sx + 0.5 + dx * 0.6, sy + 0.5 + dy * 0.6, 0xa08060, 0.6, "BEAM_FRAG");
  const hp0 = p.hp;
  startOngoing(g, {
    id: "passwall", owner: p, dur: secs,
    tick: (gg, o) => {
      if (p.hp < hp0) { gg.msg("Your meditation is interrupted.", "lightred"); p.status.delete("passwall"); p.attackCooldown = 0; endOngoing(gg, o, true); }
    },
    end: (gg, _o, cancelled) => {
      p.status.delete("passwall");
      if (cancelled) return;
      gg.msg("You finish merging with the rock.", "lightgrey");
      const f = gg.level.get(tx, ty);
      if (gg.playerBlockedBy(f) && f !== F.DOOR) { gg.msg("...yet there is something new on the other side. You quickly turn back.", "lightgrey"); return; }
      if (f === F.DOOR) setDoorway(gg.level, tx, ty, true);
      const m = gg.level.monsterAt(tx, ty);
      if (m) {
        // Nudge a monster on the far side out of the way (one square only).
        const s = gg.freeSpotNear(tx, ty, 1, false);
        if (!s) { gg.msg("...yet there is something new on the other side. You quickly turn back.", "lightgrey"); return; }
        gg.moveActorTo(m, s[0], s[1]);
        gg.alertMonster(m);
      }
      gg.moveActorTo(p, tx, ty);
      gg.effectBurst(p.px, p.py, 0xa08060, 0.8, "BEAM_FRAG");
      gg.hooks.featChanged?.();
    },
  });
  return true;
};

B.SPELL_DISPERSAL = (c) => {
  const r = Math.min(4, 1 + Math.floor(c.power / 33));
  let any = false;
  for (const a of foes(c, r + 0.5)) {
    if (a.isPlayer) continue;
    any = true;
    const m = a as Monster;
    if (c.g.willpowerResists(m, c.power)) c.g.blinkActor(m, 3, c.caster);
    else {
      const s = c.g.level.randomFloor((x, y) => !c.g.level.monsterAt(x, y) && Math.hypot(x - c.caster.px, y - c.caster.py) > 10);
      if (s) { c.g.effectBurst(m.px, m.py, 0x8080ff, 0.8, "teleport"); c.g.moveActorTo(m, s[0], s[1]); }
    }
    if (m.alive() && !c.g.willpowerResists(m, c.power)) addStatus(m, "confused", T * (2 + random2(3)));
  }
  wave(c, "warp", r);
  if (!any) say(c, "Space twists around you, but nothing is affected.", "darkgrey");
  return true;
};

B.SPELL_DISJUNCTION = (c) => {
  if (!isP(c)) return false;
  say(c, "Space around you becomes unstable.", "lightblue");
  wave(c, "warp", 4);
  area(c, "warp", c.caster.px, c.caster.py, 4, T * (10 + c.power / 8), true);
  startOngoing(c.g, {
    id: "disjunction", owner: c.caster, dur: T * (10 + c.power / 8),
    turn: (g) => {
      for (const a of foes(c, 4.5)) {
        if (a.isPlayer) continue;
        const d = Math.max(Math.abs(tileX(a) - tileX(c.caster)), Math.abs(tileY(a) - tileY(c.caster)));
        if (random2(100) < [95, 90, 60, 35, 20][Math.min(4, d)]) g.blinkActor(a, 4, c.caster);
      }
    },
  });
  return true;
};

B.SPELL_GELLS_GAVOTTE = (c) => {
  if (isP(c) && hasStatus(c.caster, "gavotte_cd")) return fail(c, "Gravity hasn't stabilised enough to dance again yet.");
  const [ax, ay] = dir8(c);
  // Cardinal direction only.
  const [dx, dy] = Math.abs(c.dirX) >= Math.abs(c.dirY) ? [Math.sign(c.dirX) || ax, 0] : [0, Math.sign(c.dirY) || ay];
  const g = c.g, l = g.level;
  const movers = [c.caster, ...everyoneNear(c, 7)].sort((a, b) => (tileX(b) - tileX(a)) * dx + (tileY(b) - tileY(a)) * dy);
  for (const a of movers) {
    let x = tileX(a), y = tileY(a), moved = 0;
    for (let i = 0; i < 2; i++) {
      const nx = x + dx, ny = y + dy;
      if (isSolid(l.get(nx, ny)) || actorAt(g, nx, ny)) break;
      x = nx; y = ny; moved++;
    }
    if (moved) g.moveActorTo(a, x, y);
    // Anything that slams into its new "floor" early takes collision damage (the caster is cushioned).
    if (moved < 2 && a !== c.caster) hurtActor(g, c.caster, a, rollDice(2, 3 + Math.floor(c.power / 15)) * (2 - moved), "BEAM_MMISSILE", "collision");
  }
  g.vfx("wind", c.caster.px, c.caster.py, 0xa080ff);
  say(c, "Gravity reorients itself!", "lightmagenta");
  if (isP(c)) addStatus(c.caster, "gavotte_cd", T * Math.max(3, 12 - Math.floor(c.power / 12)));
  return true;
};

B.SPELL_GOLUBRIAS_PASSAGE = (c) => {
  const g = c.g, l = g.level;
  const [tx, ty] = aimPoint(c, 7);
  if (Math.max(Math.abs(tx - tileX(c.caster)), Math.abs(ty - tileY(c.caster))) < 2) return fail(c, "Aim the passage further away.");
  const near = g.freeSpotNear(tileX(c.caster), tileY(c.caster), 1, false);
  const far = g.freeSpotNear(tx, ty, 1, false);
  if (!near || !far) return fail(c, "There's no room to open a passage.");
  const a = l.idx(near[0], near[1]), b = l.idx(far[0], far[1]);
  const t = T * (10 + c.power / 10);
  l.markers.set(a, { kind: "portal", t, owner: c.caster, power: c.power, pair: b });
  l.markers.set(b, { kind: "portal", t, owner: c.caster, power: c.power, pair: a });
  for (const [x, y] of [near, far]) g.effectBurst(x + 0.5, y + 0.5, 0x80a0ff, 0.8, "teleport");
  say(c, "You open a gateway.", "lightblue");
  return true;
};

B.SPELL_PILEDRIVER = (c) => {
  if (!isP(c)) return false;
  const g = c.g, l = g.level, p = c.caster;
  const [dx, dy] = dir8(c);
  // The contiguous line of enemies in front of you.
  const line: Monster[] = [];
  let x = tileX(p) + dx, y = tileY(p) + dy;
  for (let m = l.monsterAt(x, y); m && hostileTo(p, m); m = l.monsterAt(x, y)) { line.push(m); x += dx; y += dy; }
  if (!line.length) return fail(c, "There's no adjacent enemy in that direction.");
  let dist = 0;
  while (dist < 5 && !isSolid(l.get(x, y)) && !l.monsterAt(x, y)) { dist++; x += dx; y += dy; }
  if (!dist) return fail(c, "There's no room to drive them anywhere.");
  for (let i = line.length - 1; i >= 0; i--) g.moveActorTo(line[i], line[i].tx + dx * dist, line[i].ty + dy * dist);
  g.moveActorTo(p, tileX(p) + dx * dist, tileY(p) + dy * dist);
  const front = line[line.length - 1];
  strike(c, front, "BEAM_MMISSILE", "", 0.8);
  say(c, "Space decompresses violently!", "lightmagenta");
  hurtActor(g, p, front, rollDice(2 + dist, 4 + Math.floor(c.power / 15)), "BEAM_MMISSILE", "impact", "half");
  return true;
};

B.SPELL_MANIFOLD_ASSAULT = (c) => {
  if (!isP(c)) return false;
  const p = c.g.player;
  const fs = foes(c).filter((f) => !f.isPlayer) as Monster[];
  if (!fs.length) return fail(c, "There's nothing in sight to assault.");
  let n = 2 + Math.floor(c.power / 25);
  if (!p.equip.weapon) n = Math.ceil(n / 2);
  fs.sort((a, b) => Math.hypot(a.px - p.px, a.py - p.py) - Math.hypot(b.px - p.px, b.py - p.py));
  for (const m of fs.slice(0, n)) {
    c.g.effectBurst(m.px, m.py, 0xa080ff, 0.4, "blink");
    c.g.playerMeleeHit(m, false, { forceHit: true, noStab: true });
  }
  return true;
};

B.SPELL_MOMENTUM_STRIKE = (c) => {
  if (isP(c) && hasStatus(c.caster, "immotile")) return fail(c, "You have no momentum left to borrow.");
  fireZap(c.g, c.caster, c.spell.zap!, c.power, { dirX: c.dirX, dirY: c.dirY, range: 4.5 });
  if (isP(c)) { addStatus(c.caster, "immotile", T * (2 + random2(2))); c.g.msg("You feel immotile.", "lightred"); }
  return true;
};

B.SPELL_DIMENSIONAL_BULLSEYE = (c) => {
  if (!isP(c)) return false;
  const t = needTarget(c, 7);
  if (!t || t.isPlayer) return false;
  c.caster.marks.set("bullseye", t.uid);
  c.caster.marks.set("bullseye_power", c.power);
  addStatus(c.caster, "dimensional_bullseye", T * (20 + c.power / 5));
  strike(c, t, "BEAM_MMISSILE", "", 0.5);
  say(c, `You weave a dimensional link to ${t.name(true)}.`, "lightmagenta");
  return true;
};

B.SPELL_TELEPORT_OTHER = (c) => {
  const t = needTarget(c, 7);
  if (!t) return false;
  strike(c, t, "BEAM_TELEPORT", "", 0.5);
  c.g.applyEnchantment(c.caster, t, "BEAM_TELEPORT", c.power);
  return true;
};

// ---------------------------------------------------------------------- hexes

B.SPELL_CONFUSING_TOUCH = (c) => {
  if (!isP(c)) return BASE_HANDLERS.SPELL_CONFUSING_TOUCH(c);
  addStatus(c.caster, "confusing_touch", T * (10 + c.power / 5));
  c.caster.marks.set("touch_power", c.power);
  c.g.vfx("buff:empowered", c.caster.px, c.caster.py, 0xc060ff);
  say(c, "Your hand begins to glow purple.", "lightmagenta");
  return true;
};

B.SPELL_ANGUISH = (c) => {
  wave(c, "dark", 7);
  let any = false;
  for (const f of foes(c)) {
    if (f.isPlayer || isBrainless(f)) continue;
    if (c.g.willpowerResists(f, c.power)) { say(c, `${cap(f.name(true))} resists.`, "darkgrey"); continue; }
    addStatus(f, "anguish", T * (10 + c.power / 10));
    c.g.effectBurst(f.px, f.py, 0x9030c0, 0.5, "hex");
    say(c, `${cap(f.name(true))} is haunted by visions of anguish.`, "lightmagenta");
    any = true;
  }
  if (!any) say(c, "Nothing appears to be affected.", "darkgrey");
  return true;
};

B.SPELL_DISCORD = (c) => {
  wave(c, "rage", 5);
  let any = false;
  for (const f of foes(c, 5.5)) {
    if (f.isPlayer) continue;
    const m = f as Monster;
    if (c.g.willpowerResists(m, c.power)) continue;
    m.marks.set("team_hostile", m.team === "hostile" ? 1 : 0);
    m.team = "neutral";
    const secs = T * (10 + c.power / 10);
    addStatus(m, "discord", secs);
    addStatus(m, "hasted", secs);
    addStatus(m, "might", secs);
    c.g.effectBurst(m.px, m.py, 0xff4040, 0.6, "hex");
    say(c, `${cap(m.name(true))} is driven into a wild frenzy!`, "lightred");
    any = true;
  }
  if (!any) say(c, "Nothing appears to be affected.", "darkgrey");
  return true;
};

B.SPELL_ENFEEBLE = (c) => {
  const t = needTarget(c, 7);
  if (!t) return false;
  strike(c, t, "BEAM_ENFEEBLE", "", 0.6);
  // Irresistibly weakens; dazes and blinds those that fail to resist the rest.
  addStatus(t, "weak", T * (10 + c.power / 10));
  say(c, `${cap(t.isPlayer ? "you are" : t.name(true) + " is")} enfeebled.`, "magenta");
  if (!c.g.willpowerResists(t, c.power)) {
    addStatus(t, "dazed", T * 5);
    addStatus(t, "blind", T * 5);
    say(c, `${cap(t.isPlayer ? "you are" : t.name(true) + " is")} dazed and blinded!`, "magenta");
  }
  return true;
};

B.SPELL_GLOOM = (c) => {
  const r = 2 + (c.power >= 50 ? 1 : 0);
  wave(c, "dark", r, 0.8);
  for (const f of foes(c, r + 0.5)) {
    const h = holiness(f);
    if (!(h.includes("natural") || h.includes("holy") || h.includes("demonic")) || !isLiving(f) && !h.includes("demonic") && !h.includes("holy")) continue;
    if (!f.isPlayer && (f as Monster).def.flags.includes("unblindable")) continue;
    if (random2(c.power + 10) < f.hd() * 3) continue;
    addStatus(f, "blind", T * (3 + c.power / 20));
    say(c, `${cap(f.isPlayer ? "you are" : f.name(true) + " is")} blinded by the gloom.`, "magenta");
  }
  return true;
};

B.SPELL_JINXBITE = (c) => {
  if (!isP(c)) return false;
  if (!foes(c).some((f) => !isBrainless(f))) return fail(c, "There's no susceptible victim in sight.");
  addStatus(c.caster, "jinxbite", T * (15 + c.power / 5));
  c.caster.marks.set("jinx_power", c.power);
  c.g.vfx("buff:empowered", c.caster.px, c.caster.py, 0xff80ff);
  say(c, "Trickster spirits gather around you.", "lightmagenta");
  return true;
};

B.SPELL_SIGIL_OF_BINDING = (c) => {
  const g = c.g, l = g.level;
  for (const [i, mk] of [...l.markers]) if (mk.kind === "sigil" && mk.owner === c.caster) l.markers.delete(i);
  const cx = tileX(c.caster), cy = tileY(c.caster);
  const [dx, dy] = dir8(c);
  const spots: [number, number][] = [];
  for (const [ox, oy] of [[dx * 2 - dy, dy * 2 + dx], [dx * 2 + dy, dy * 2 - dx], [dx * 2, dy * 2], [-dx * 2, -dy * 2]]) {
    const x = cx + ox, y = cy + oy;
    if (spots.length < 2 && !isSolid(l.get(x, y)) && l.los(cx, cy, x, y, 4)) spots.push([x, y]);
  }
  if (!spots.length) return fail(c, "There's no room to inscribe a sigil.");
  for (const [x, y] of spots) {
    l.markers.set(l.idx(x, y), { kind: "sigil", t: T * (20 + c.power / 5), owner: c.caster, power: c.power });
    g.effectBurst(x + 0.5, y + 0.5, 0xc060ff, 0.6, "summon");
  }
  say(c, "You inscribe sigils of binding.", "lightmagenta");
  return true;
};

B.SPELL_VIOLENT_UNRAVELLING = (c) => {
  const t = needTarget(c, 7);
  if (!t) return false;
  const ench = ["hasted", "might", "invisible", "empowered", "deflect", "swift", "ozocubu", "berserk", "agility", "resistance", "brilliance", "charmed", "discord"];
  const has = ench.filter((k) => hasStatus(t, k));
  if (!has.length && !isSummoned(t)) return fail(c, `${cap(t.isPlayer ? "you have" : t.name(true) + " has")} no magical enchantments to unravel.`);
  for (const k of has) t.status.delete(k);
  c.g.effectBurst(t.px, t.py, 0xff60ff, 1.6, "explode:BEAM_MMISSILE");
  say(c, `The enchantments on ${t.isPlayer ? "you" : t.name(true)} violently unravel!`, "lightmagenta");
  for (const a of actorsNear(c.g, t.px, t.py, 1)) {
    if (a === c.caster) continue;
    hurtActor(c.g, c.caster, a, rollDice(3, 3 + Math.floor(c.power / 6)), "BEAM_MMISSILE", "mutagenic radiation");
    if (a.alive()) { addStatus(a, "weak", T * 8); addStatus(a, "corroded", T * 8); }
  }
  if (isSummoned(t) && t.alive()) { say(c, `${cap(t.name(true))} is dismissed!`, "lightmagenta"); c.g.killMonster(t as Monster, c.caster, "unravel"); }
  return true;
};

B.SPELL_SPHINX_SISTERS = (c) => {
  const a = summonMons(c, "guardian sphinx", 1, 20 + c.power / 4);
  const b = summonMons(c, "sphinx marauder", 1, 20 + c.power / 4);
  if (!a.length && !b.length) return fail(c, "There's no room for the sphinxes.");
  say(c, "A pair of riddling sphinxes answers your call!", "lightgreen");
  return true;
};

// ------------------------------------------------------------------ necromancy

B.SPELL_ANIMATE_DEAD = (c) => {
  if (!isP(c)) return BASE_HANDLERS.SPELL_ANIMATE_DEAD(c);
  const raised = c.g.level.monsters.filter((m) => mine(c.g.player, m) && m.marks.get("raised"));
  if (hasStatus(c.caster, "animate_dead") && raised.length) {
    // Recasting returns your zombies to dust.
    for (const m of raised) { c.g.effectBurst(m.px, m.py, 0x808080, 0.5, "smoke"); c.g.removeMonster(m); }
    say(c, "Your zombies crumble to dust.", "lightgrey");
  }
  addStatus(c.caster, "animate_dead", T * (20 + c.power / 2));
  c.caster.marks.set("animate_power", c.power);
  say(c, "You call on the dead to rise again for you.", "lightmagenta");
  return true;
};

B.SPELL_DEATH_CHANNEL = (c) => {
  if (!isP(c)) return false;
  addStatus(c.caster, "death_channel", T * (30 + c.power / 2));
  c.g.vfx("buff:empowered", c.caster.px, c.caster.py, 0x9030c0);
  say(c, "Malign forces permeate your being, awaiting release.", "lightmagenta");
  return true;
};

B.SPELL_FUGUE_OF_THE_FALLEN = (c) => {
  if (!isP(c)) return false;
  c.caster.marks.set("fugue", 0);
  addStatus(c.caster, "fugue", T * 200);
  c.g.noise(tileX(c.caster), tileY(c.caster), 6);
  say(c, "You call out to the remnants of the long dead.", "lightmagenta");
  return true;
};

B.SPELL_CURSE_OF_AGONY = (c) => {
  const t = needTarget(c, 4);
  if (!t) return false;
  strike(c, t, "BEAM_NEG", "", 0.6);
  if (t.isPlayer || !isP(c)) return BASE_HANDLERS.SPELL_CURSE_OF_AGONY ? BASE_HANDLERS.SPELL_CURSE_OF_AGONY(c) : c.g.applyEnchantment(c.caster, t, "BEAM_CURSE_OF_AGONY", c.power);
  if (t.resist("neg") >= 3 || c.g.willpowerResists(t, c.power)) return fail(c, `${cap(t.name(true))} resists the curse.`) || true;
  t.marks.set("agony", 2);
  say(c, `${cap(t.name(true))} is cursed with agony.`, "lightmagenta");
  return true;
};

B.SPELL_GRAVE_CLAW = (c) => {
  const t = needTarget(c, 4);
  if (!t) return false;
  if (isP(c)) {
    const charges = c.caster.marks.get("grave_claw") ?? 3;
    if (charges < 1) return fail(c, "You lack the malice of the recently dead to cast this.");
    c.caster.marks.set("grave_claw", charges - 1);
  }
  strike(c, t, "BEAM_FRAG", "SPELL_LRD", 0.7);
  hurtActor(c.g, c.caster, t, rollDice(2, 7 + Math.floor(c.power / 7)), "BEAM_MMISSILE", "jagged bones", "half");
  if (t.alive()) addStatus(t, "pinned", T * (2 + random2(3)));
  return true;
};

B.SPELL_KISS_OF_DEATH = (c) => {
  fireZap(c.g, c.caster, c.spell.zap!, c.power, { dirX: c.dirX, dirY: c.dirY, range: 1.8 });
  if (isP(c)) c.g.drainPlayer(1 + random2(2));
  return true;
};

B.SPELL_VAMPIRIC_DRAINING = (c) => {
  const t = c.target && Math.hypot(c.target.px - c.caster.px, c.target.py - c.caster.py) < 2.1 ? c.target : undefined;
  if (!t) return fail(c, "You need an adjacent target to drain.");
  if (!isLiving(t)) return fail(c, "You can't drain life from that.");
  strike(c, t, "BEAM_NEG", "", 0.6);
  return c.g.applyEnchantment(c.caster, t, "BEAM_VAMPIRIC_DRAINING", c.power);
};

B.SPELL_DISPEL_UNDEAD = (c) => {
  const t = c.target && Math.hypot(c.target.px - c.caster.px, c.target.py - c.caster.py) < 2.1 ? c.target : undefined;
  if (!t) return fail(c, "You need an adjacent target.");
  strike(c, t, "BEAM_HOLY", "", 0.6);
  return c.g.applyEnchantment(c.caster, t, "BEAM_DISPEL_UNDEAD", c.power);
};

B.SPELL_SOUL_SPLINTER = (c) => {
  const t = needTarget(c, 5);
  if (!t || t.isPlayer) return false;
  const m = t as Monster;
  if (!(isLiving(m) || m.def.holiness.includes("holy") || m.def.holiness.includes("demonic"))) return fail(c, "That has no soul to splinter.");
  strike(c, m, "BEAM_NEG", "", 0.6);
  if (c.g.willpowerResists(m, c.power)) { say(c, `${cap(m.name(true))} resists.`, "darkgrey"); return true; }
  const w = summonMons(c, "soul wisp", 1, 15 + c.power / 10, [m.tx, m.ty], 2)[0];
  if (w) { w.marks.set("only_target", m.uid); w.maxHp = w.hp = Math.max(3, Math.floor(m.def.hd * 1.5)); }
  addStatus(m, "weak", T * (15 + c.power / 10));
  say(c, `A fragment of ${m.name(true)}'s soul is torn free!`, "lightmagenta");
  return true;
};

B.SPELL_RIMEBLIGHT = (c) => {
  const t = needTarget(c, 5);
  if (!t) return false;
  if (t.isPlayer) return c.g.applyEnchantment(c.caster, t, "BEAM_SLOW", c.power);
  const victims = [t, ...foes(c).filter((f) => f !== t && !f.isPlayer && Math.max(Math.abs(tileX(f) - tileX(t)), Math.abs(tileY(f) - tileY(t))) <= 2).slice(0, 2)];
  for (const v of victims) {
    strike(c, v, "BEAM_COLD", "", 0.5);
    addStatus(v, "rimeblight", T * (12 + c.power / 10));
    v.marks.set("rime_power", c.power);
    v.marks.set("rime_turns", 0);
    say(c, `${cap(v.name(true))} is afflicted with rimeblight.`, "lightblue");
  }
  return true;
};

B.SPELL_PUTREFACTION = (c) => {
  const t = needTarget(c, 5);
  if (!t) return false;
  if (!isLiving(t) || t.hp > t.maxHp / 2) return fail(c, "You can only putrefy a living creature that is at least heavily wounded.");
  strike(c, t, "BEAM_NEG", "", 0.6);
  say(c, `Miasma billows from ${t.isPlayer ? "your" : t.name(true) + "'s"} wounds!`, "lightgreen");
  startOngoing(c.g, {
    id: "putrefaction", owner: t, dur: T * 5,
    turn: (g) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = tileX(t) + dx, y = tileY(t) + dy;
        // Air currents keep the miasma off the caster's square.
        if (x === tileX(c.caster) && y === tileY(c.caster)) continue;
        if (oneChanceIn(2)) g.level.inBounds(x, y) && !isSolid(g.level.get(x, y)) && g.level.clouds.set(g.level.idx(x, y), { type: "miasma", t: T * 4, owner: c.caster, power: c.power });
      }
    },
  });
  if (isP(c)) c.g.drainPlayer(Math.max(1, 4 - Math.floor(c.power / 30)));
  return true;
};

B.SPELL_DEATHS_DOOR = (c) => {
  if (!isP(c)) return false;
  const p = c.caster as Player;
  if (["SP_MUMMY", "SP_REVENANT", "SP_POLTERGEIST"].includes(p.species.id)) return fail(c, "You're already dead!");
  if (hasStatus(p, "deaths_door")) return fail(c, "You're already standing at death's door.");
  if (hasStatus(p, "deaths_door_cd")) return fail(c, "You can't approach death's door again so soon.");
  const dur = T * (10 + c.power / 10);
  addStatus(p, "deaths_door", dur);
  p.hp = Math.max(1, Math.round(p.maxHp / 10));
  p.marks.set("dd_hp", p.hp);
  c.g.vfx("torment", p.px, p.py, 0x400040);
  c.g.msg("You stand defiantly in death's doorway!", "lightmagenta");
  startOngoing(c.g, {
    id: "deaths_door", owner: p, dur, data: { warned: false },
    tick: (g, o) => {
      if (!o.data.warned && o.dur - o.t < T * 3) { o.data.warned = true; g.msg("Your time is quickly running out!", "lightred"); }
    },
    end: (g) => {
      p.status.delete("deaths_door");
      addStatus(p, "deaths_door_cd", T * 30);
      p.hp = Math.max(p.hp, Math.max(1, Math.round(p.maxHp * Math.min(0.5, c.power / 200))));
      g.msg("You feel invigorated.", "lightgrey");
    },
  });
  return true;
};

B.SPELL_BORGNJORS_REVIVIFICATION = (c) => {
  if (!isP(c)) return false;
  const p = c.caster as Player;
  if (["SP_MUMMY", "SP_REVENANT", "SP_POLTERGEIST"].includes(p.species.id)) return fail(c, "You have no life to revive.");
  const dd = findOngoing(c.g, "deaths_door", p);
  if (dd) { endOngoing(c.g, dd, true); p.status.delete("deaths_door"); addStatus(p, "paralysed", T * 2); c.g.msg("You are wrenched back from death's door!", "lightred"); }
  // Full healing at the cost of permanent maximum HP (less at higher power).
  const loss = Math.max(1, 9 - Math.floor(c.power / 12));
  p.marks.set("max_hp_loss", (p.marks.get("max_hp_loss") ?? 0) + loss);
  p.recalc();
  p.hp = p.maxHp;
  c.g.effectBurst(p.px, p.py, 0x60ff60, 1, "heal");
  c.g.msg("Your life is completely restored... at a price.", "lightmagenta");
  return true;
};

B.SPELL_BORGNJORS_VILE_CLUTCH = (c) => {
  const [x, y] = aimPoint(c, 6);
  c.g.effectBurst(x + 0.5, y + 0.5, 0x406020, 1.5, "summon");
  let any = false;
  for (const a of actorsNear(c.g, x + 0.5, y + 0.5, 1)) {
    if (!hostileTo(c.caster, a)) continue;
    addStatus(a, "held", T * (3 + Math.floor(c.power / 20) + random2(3)));
    a.marks.set("held_power", c.power);
    say(c, `Zombie hands grab ${a.isPlayer ? "you" : a.name(true)}!`, "lightgreen");
    any = true;
  }
  if (!any) say(c, "Zombie hands claw at empty air.", "darkgrey");
  return true;
};

B.SPELL_INFESTATION = (c) => {
  const [x, y] = aimPoint(c, 7);
  c.g.effectBurst(x + 0.5, y + 0.5, 0x80a040, 1.4, "summon");
  for (const a of actorsNear(c.g, x + 0.5, y + 0.5, 1)) {
    if (a.isPlayer || !hostileTo(c.caster, a) || !isLiving(a)) continue;
    addStatus(a, "infested", T * (10 + c.power / 5));
    say(c, `${cap(a.name(true))} is infested with scarabs!`, "lightgreen");
  }
  return true;
};

B.SPELL_HAUNT = (c) => {
  const t = needTarget(c, 7);
  if (!t || t.isPlayer) return false;
  const n = Math.min(4, 1 + Math.floor(c.power / 35));
  let made = 0;
  for (let i = 0; i < n; i++) {
    const s = summonMons(c, pick(["phantom", "wraith", "phantom"]), 1, 15 + c.power / 5, [tileX(t), tileY(t)], 2)[0];
    if (!s) continue;
    s.marks.set("only_target", t.uid);
    s.marks.set("haunt", 1);
    made++;
  }
  if (!made) return fail(c, "Nothing answers your call.");
  say(c, `Spectres gather to haunt ${t.name(true)}!`, "lightmagenta");
  return true;
};

B.SPELL_MARTYRS_KNELL = (c) => {
  if (!summonMons(c, "martyred shade", 1, 20 + c.power / 4).length) return fail(c, "Nothing answers your call.");
  say(c, "A martyred soul answers the knell.", "lightblue");
  return true;
};

// ------------------------------------------------------------------- summoning

const summonSpell = (names: string[], n: (c: CastCtx) => number, turns: (c: CastCtx) => number, msg: string) => (c: CastCtx): boolean => {
  let made = 0;
  const ok = names.filter((nm) => DATA.monsterByName.has(nm));
  for (let i = 0; i < n(c) && ok.length; i++) made += summonMons(c, pick(ok), 1, turns(c)).length;
  if (!made) return fail(c, "Nothing answers your call.");
  say(c, msg, "lightgreen");
  return true;
};

B.SPELL_SUMMON_SMALL_MAMMAL = summonSpell(["rat", "bat", "quokka"], () => 1, (c) => 15 + c.power / 5, "A small creature answers your call.");
B.SPELL_CALL_IMP = summonSpell(["crimson imp"], () => 1, (c) => 15 + c.power / 4, "An imp answers your call.");
B.SPELL_SUMMON_ICE_BEAST = summonSpell(["ice beast"], () => 1, (c) => 20 + c.power / 4, "A beast of ice forms beside you.");
B.SPELL_SUMMON_SEISMOSAURUS_EGG = summonSpell(["seismosaurus egg"], () => 1, () => 60, "An egg appears, on the verge of hatching.");
B.SPELL_SUMMON_MANA_VIPER = summonSpell(["mana viper"], () => 1, (c) => 20 + c.power / 4, "A violet serpent answers your call.");
B.SPELL_SUMMON_CACTUS = summonSpell(["cactus giant"], () => 1, (c) => 20 + c.power / 4, "A prickly giant answers your call.");
B.SPELL_SUMMON_HYDRA = summonSpell(["hydra"], () => 1, (c) => 20 + c.power / 5, "A hydra answers your call.");
B.SPELL_SUMMON_HORRIBLE_THINGS = summonSpell(["tentacled monstrosity", "large abomination", "small abomination"], (c) => 2 + (c.power >= 100 ? 1 : 0), (c) => 20 + c.power / 5, "Horrible things crawl out of the Abyss!");

B.SPELL_CALL_CANINE_FAMILIAR = (c) => {
  const pal = myMonsters(c, ["inugami"]).find((m) => Math.hypot(m.px - c.caster.px, m.py - c.caster.py) < 8);
  if (pal) {
    // Re-imbue the familiar: heal, cleanse and quicken its next strike.
    pal.hp = Math.min(pal.maxHp, pal.hp + Math.floor(pal.maxHp / 3) + c.power / 5);
    pal.status.delete("poison");
    addStatus(pal, "hasted", T * 3);
    c.g.effectBurst(pal.px, pal.py, 0x60ff90, 0.6, "heal");
    say(c, "Your familiar is imbued with fresh magic.", "lightgreen");
    return true;
  }
  const m = summonMons(c, "inugami", 1, 40 + c.power / 2)[0];
  if (!m) return fail(c, "Nothing answers your call.");
  m.maxHp = m.hp = Math.round(m.maxHp * (1 + c.power / 100));
  say(c, "An inugami answers your call.", "lightgreen");
  return true;
};

B.SPELL_SURPRISING_CROCODILE = (c) => {
  if (myMonsters(c, ["crocodile"]).some((m) => m.marks.get("surprise"))) return fail(c, "Your crocodile is still active.");
  const t = c.target && Math.hypot(c.target.px - c.caster.px, c.target.py - c.caster.py) < 2.1 ? c.target : undefined;
  if (!t) return fail(c, "You need an adjacent target.");
  const cr = summonMons(c, "crocodile", 1, 10 + c.power / 10, [tileX(c.caster), tileY(c.caster)], 1)[0];
  if (!cr) return fail(c, "There's no room for the crocodile.");
  cr.marks.set("surprise", 1);
  c.g.effectBurst(c.caster.px, c.caster.py, 0x4080c0, 1, "BEAM_WATER");
  say(c, `A crocodile surges up and lunges at ${t.isPlayer ? "you" : t.name(true)}!`, "lightgreen");
  hurtActor(c.g, c.caster, t, rollDice(3, 6 + Math.floor(c.power / 10)), "BEAM_MMISSILE", "crocodile's bite", "full");
  if (t.alive()) c.g.knockback(t, c.caster, 1);
  return true;
};

B.SPELL_MALIGN_GATEWAY = (c) => {
  const s = c.g.freeSpotNear(tileX(c.caster) + Math.round(c.dirX * 2), tileY(c.caster) + Math.round(c.dirY * 2), 2, true);
  if (!s) return fail(c, "There isn't enough open space for a gateway.");
  c.g.effectBurst(s[0] + 0.5, s[1] + 0.5, 0x8040c0, 1.5, "summon");
  say(c, "A gash in reality opens!", "lightmagenta");
  const dur = T * (20 + c.power / 4);
  startOngoing(c.g, {
    id: "malign_gateway", owner: c.caster, dur, data: { t: 0, tentacle: null as Monster | null },
    turn: (g, o) => {
      o.data.t++;
      g.effectBurst(s[0] + 0.5, s[1] + 0.5, 0x8040c0, 0.8, "summon");
      if (o.data.t === 3) {
        const def = DATA.monsterByName.get("eldritch tentacle");
        o.data.tentacle = def ? g.summonAt(s[0], s[1], c.caster.team, def, dur + T * 10, 1) ?? null : null;
        if (o.data.tentacle) g.msg("A powerful tentacle reaches through the portal!", "lightmagenta");
      }
    },
    end: (g, o) => {
      const tm = o.data.tentacle as Monster | null;
      if (tm?.alive()) { tm.team = "hostile"; tm.summonedFor = T * 10; g.msg("The portal closes, and the severed tentacle turns on you!", "lightred"); }
    },
  });
  return true;
};

B.SPELL_DRAGON_CALL = (c) => {
  if (!isP(c)) return false;
  if (hasStatus(c.caster, "dragon_call_cd")) return fail(c, "You can't issue the call again so soon.");
  const pool = c.power >= 100 ? ["storm dragon", "shadow dragon", "golden dragon", "iron dragon", "quicksilver dragon"] : c.power >= 50 ? ["fire dragon", "ice dragon", "storm dragon", "shadow dragon"] : ["swamp dragon", "fire dragon", "ice dragon"];
  say(c, "You call out to the draconic realm, and the dragon horde roars back!", "lightred");
  startOngoing(c.g, {
    id: "dragon_call", owner: c.caster, dur: T * (15 + c.power / 5), data: { t: 2 },
    turn: (g, o) => {
      if (++o.data.t < 4) return;
      o.data.t = 0;
      const p = c.caster as Player;
      if (p.mp < 2) { g.msg("You lack the magic to sustain the call.", "lightred"); endOngoing(g, o, true); return; }
      if (!g.visibleFoes(p, 8).length) return;
      if (summonMons(c, pick(pool), 1, 15 + c.power / 5).length) { p.mp -= 2; g.msg("A dragon arrives to answer your call!", "lightred"); }
    },
    end: (g) => { addStatus(c.caster, "dragon_call_cd", T * 15); g.msg("The roar of the dragon horde subsides.", "lightgrey"); },
  });
  return true;
};

// ------------------------------------------------------------------- forgecraft

B.SPELL_CLOCKWORK_BEE = (c) => {
  const t = needTarget(c, 7);
  if (!t || t.isPlayer) return false;
  const m = summonMons(c, "clockwork bee", 1, 6 + c.power / 10)[0];
  if (!m) return fail(c, "There's no room for the bee.");
  m.marks.set("only_target", t.uid);
  say(c, `You wind up a clockwork bee and send it at ${t.name(true)}!`, "yellow");
  return true;
};

B.SPELL_FORGE_BLAZEHEART_GOLEM = (c) => {
  if (myMonsters(c, ["blazeheart golem"]).length) return fail(c, "You can only maintain one blazeheart golem.");
  if (!summonMons(c, "blazeheart golem", 1, 30 + c.power / 5).length) return fail(c, "There's no room for the golem.");
  say(c, "You forge a blazeheart golem!", "red");
  return true;
};

B.SPELL_FORGE_LIGHTNING_SPIRE = (c) => {
  const [x, y] = aimPoint(c, 3);
  if (!summonMons(c, "lightning spire", 1, 20 + c.power / 5, [x, y], 2).length) return fail(c, "There's no room for the spire.");
  say(c, "You construct a lightning spire.", "lightcyan");
  return true;
};

B.SPELL_SUMMON_FOREST = (c) => {
  const g = c.g, l = g.level, cx = tileX(c.caster), cy = tileY(c.caster);
  const cells: [number, number][] = [];
  for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
    const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
    if (d < 2 || l.get(x, y) !== F.FLOOR || actorAt(g, x, y) || l.vault[l.idx(x, y)] || !l.los(cx, cy, x, y, 5)) continue;
    cells.push([x, y]);
  }
  if (cells.length < 6) return fail(c, "There isn't enough open space for a forest.");
  const trees: [number, number][] = [];
  for (let i = 0; i < 6 + Math.floor(c.power / 20) && cells.length; i++) {
    const [x, y] = cells.splice(random2(cells.length), 1)[0];
    l.set(x, y, F.TREE);
    trees.push([x, y]);
  }
  g.hooks.featChanged?.();
  summonMons(c, "dryad", 1, 15 + c.power / 5);
  say(c, "A forested plane collides with this one!", "lightgreen");
  area(c, "leaves", cx + 0.5, cy + 0.5, 4, T * (15 + c.power / 5));
  startOngoing(g, {
    id: "forest", owner: c.caster, dur: T * (15 + c.power / 5),
    turn: (gg) => {
      // The awakened trees lash out at nearby enemies.
      for (const [x, y] of trees) for (const a of actorsNear(gg, x + 0.5, y + 0.5, 1, false)) {
        if (!hostileTo(c.caster, a) || !oneChanceIn(3)) continue;
        gg.effectBurst(a.px, a.py, 0x60a040, 0.4, "BEAM_FRAG");
        hurtActor(gg, c.caster, a, rollDice(1, 4 + Math.floor(c.power / 10)), "BEAM_MMISSILE", "lashing branch", "half");
      }
    },
    end: (gg) => {
      for (const [x, y] of trees) if (gg.level.get(x, y) === F.TREE) gg.level.set(x, y, F.FLOOR);
      gg.hooks.featChanged?.();
      gg.msg("The forest fades away.", "lightgrey");
    },
  });
  return true;
};

B.SPELL_KINETIC_GRAPNEL = (c) => {
  const pr = fireZap(c.g, c.caster, c.spell.zap!, c.power, { dirX: c.dirX, dirY: c.dirY, range: 4.5 });
  if (pr) pr.afterHit = (g, t) => { t.marks.set("grapnel", 1); if (g.seen.has(t.uid)) g.msg(`The grapnel lodges in ${t.name(true)}.`, "lightgrey"); };
  return true;
};

/** A spike launcher in the wall at x, y: the sides it shows on, and where its last shot went. */
export interface Launcher { x: number; y: number; sides: [number, number][]; shots: number; tx: number; ty: number }

B.SPELL_SPIKE_LAUNCHER = (c) => {
  const g = c.g, l = g.level, cx = tileX(c.caster), cy = tileY(c.caster);
  // The wall you look at, or else the nearest to that; one with a side that can be seen from here.
  let best: Launcher | undefined, score = -9;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = cx + dx, y = cy + dy, f = l.get(x, y);
    if ((!dx && !dy) || !isWallLike(f) || f === F.PERMAROCK || g.ongoing.some((o) => o.id === "spike_launcher" && !o.done && o.data.x === x && o.data.y === y)) continue;
    const sides = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][]).filter(([ax, ay]) => l.inBounds(x + ax, y + ay) && !isSolid(l.get(x + ax, y + ay)));
    if (!sides.length) continue;
    const vx = x + 0.5 - c.caster.px, vy = y + 0.5 - c.caster.py, k = (vx * c.dirX + vy * c.dirY) / Math.hypot(vx, vy) - (dx && dy ? 0.15 : 0);
    if (k > score) { score = k; best = { x, y, sides, shots: 0, tx: 0, ty: 0 }; }
  }
  if (!best) return fail(c, "You need to be next to a wall to build a spike launcher.");
  const it = best, wx = it.x, wy = it.y;
  say(c, "You construct a spike launcher in the wall.", "lightgrey");
  startOngoing(g, {
    id: "spike_launcher", owner: c.caster, dur: T * (15 + c.power / 5), data: it,
    turn: (gg, o) => {
      // Dug away, or left behind.
      if (!isWallLike(gg.level.get(wx, wy)) || Math.max(Math.abs(tileX(c.caster) - wx), Math.abs(tileY(c.caster) - wy)) > 3) { gg.msg("Your spike launcher falls apart.", "lightgrey"); endOngoing(gg, o, true); return; }
      const near = actorsNear(gg, wx + 0.5, wy + 0.5, 1, false).filter((a) => hostileTo(c.caster, a));
      if (!near.length) return;
      const t = pick(near);
      it.shots++;
      it.tx = t.px;
      it.ty = t.py;
      gg.effectBurst(t.px, t.py, 0xa09080, 0.5, "strike:BEAM_FRAG:", { px: wx + 0.5, py: wy + 0.5 } as Actor);
      hurtActor(gg, c.caster, t, rollDice(2, 3 + Math.floor(c.power / 12)), "BEAM_MMISSILE", "rocky spike", "full");
    },
  });
  return true;
};

B.SPELL_AWAKEN_ARMOUR = (c) => {
  if (isP(c) && !(c.caster as Player).equip.body) return fail(c, "You need to be wearing body armour.");
  const m = summonMons(c, "armour echo", 1, 20 + c.power / 5)[0];
  if (!m) return fail(c, "There's no room for the echo.");
  if (isP(c)) {
    const a = (c.caster as Player).equip.body!;
    m.inv.armour = a;
    m.maxHp = m.hp = Math.round(m.maxHp * (1 + c.power / 100));
  }
  say(c, "An echo of your armour awakens to fight beside you.", "lightgrey");
  return true;
};

B.SPELL_PHALANX_BEETLE = (c) => {
  const m = summonMons(c, "phalanx beetle", 1, 30 + c.power / 3)[0];
  if (!m) return fail(c, "There's no room for the beetle.");
  if (isP(c)) c.caster.marks.set("phalanx_ac", 3 + Math.floor(c.power / 15));
  m.maxHp = m.hp = Math.round(m.maxHp * (1 + c.power / 100));
  say(c, "You construct a phalanx beetle to guard your side.", "lightgrey");
  return true;
};

B.SPELL_DIAMOND_SAWBLADES = (c) => {
  const def = DATA.monsterByName.get("diamond sawblade");
  if (!def) return false;
  const cx = tileX(c.caster), cy = tileY(c.caster);
  let made = 0;
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
    if (isSolid(c.g.level.get(cx + dx, cy + dy)) || actorAt(c.g, cx + dx, cy + dy)) continue;
    const m = c.g.summonAt(cx + dx, cy + dy, c.caster.team, def, T * (15 + c.power / 10), 0);
    if (m) { m.marks.set("power", c.power); made++; }
  }
  if (!made) return fail(c, "There's no room for any sawblades.");
  say(c, "Razor-sharp sawblades whirl into being around you.", "lightgrey");
  return true;
};

B.SPELL_PERCUSSIVE_TEMPERING = (c) => {
  const t = c.g.level.monsters.filter((m) => m.alive() && m.team === c.caster.team && FORGED.includes(m.def.name) && c.g.level.los(tileX(c.caster), tileY(c.caster), m.tx, m.ty))
    .sort((a, b) => Math.hypot(a.px - c.caster.px, a.py - c.caster.py) - Math.hypot(b.px - c.caster.px, b.py - c.caster.py))[0];
  if (!t) return fail(c, "You have no forged construct in sight to temper.");
  if (hasStatus(t, "tempered")) return fail(c, "That construct is still tempered.");
  t.hp = Math.min(t.maxHp, t.hp + Math.ceil(t.maxHp / 2));
  addStatus(t, "tempered", T * 15);
  addStatus(t, "might", T * 15);
  addStatus(t, "hasted", T * 15);
  c.g.explodeAt(t.px, t.py, c.caster, { n: 4, s: 4 + Math.floor(c.power / 12) }, "BEAM_MMISSILE", 1, "concussive shockwave", c.caster.team);
  say(c, `A magical hammer tempers ${t.name(true)}!`, "yellow");
  return true;
};

B.SPELL_PLATINUM_PARAGON = (c) => {
  const have = myMonsters(c, ["platinum paragon"])[0];
  if (have) {
    if ((have.marks.get("born") ?? 0) + 10 > c.g.time) return fail(c, "Your paragon hasn't gathered enough charge yet.");
    // Overload: a flurry of attacks in a wide area, destroying the paragon.
    say(c, "Your paragon overloads in a flurry of blows!", "yellow");
    for (const a of actorsNear(c.g, have.px, have.py, 2)) if (hostileTo(c.caster, a)) hurtActor(c.g, c.caster, a, rollDice(4, 10 + Math.floor(c.power / 8)), "BEAM_MMISSILE", "paragon's strike", "half");
    c.g.effectBurst(have.px, have.py, 0xe0e0f0, 2.5, "explode:BEAM_MMISSILE");
    c.g.killMonster(have, null, "overload");
    return true;
  }
  const m = summonMons(c, "platinum paragon", 1, 20 + c.power / 5)[0];
  if (!m) return fail(c, "There's no room for the paragon.");
  m.marks.set("born", c.g.time);
  if (isP(c) && (c.caster as Player).equip.weapon?.cls === "weapon") m.inv.weapon = { ...(c.caster as Player).equip.weapon! };
  c.g.explodeAt(m.px, m.py, c.caster, { n: 4, s: 10 + Math.floor(c.power / 10) }, "BEAM_MMISSILE", 2, "deployment shockwave", c.caster.team);
  say(c, "A gleaming metal champion takes the field!", "yellow");
  return true;
};

B.SPELL_SPELLSPARK_SERVITOR = (c) => {
  const base = DATA.monsterByName.get("living spell");
  if (!base) return false;
  const def = { ...base, id: "MONS_SPELLSPARK_SERVITOR", name: "spellspark servitor", colour: "lightcyan" };
  const m = c.g.summonAt(tileX(c.caster), tileY(c.caster), c.caster.team, def, T * (20 + c.power / 5));
  if (!m) return fail(c, "There's no room for the servitor.");
  m.marks.set("power", c.power);
  if (isP(c)) {
    // It casts the creator's own destructive spells (the strongest can't be imbued).
    const known = (c.caster as Player).spells.filter((id) => {
      const sp = DATA.spells[id];
      return sp && sp.level <= 7 && sp.zap && !DATA.zaps[sp.zap]?.ench && (sp.flags.includes("dir_or_target") || sp.flags.includes("target"));
    });
    if (known.length) m.spells = known.map((spell) => ({ spell, freq: 60, flags: [] as string[] })) as typeof m.spells;
  }
  m.maxHp = m.hp = Math.round(m.maxHp * (1 + c.power / 100));
  say(c, "A spellspark servitor whirs to life.", "lightblue");
  return true;
};

B.SPELL_RENDING_BLADE = (c) => {
  if (!isP(c)) return false;
  const p = c.caster as Player;
  if (hasStatus(p, "rending_blade")) return fail(c, "Your rending blade is already active.");
  const mp = p.mp;
  p.marks.set("rending_mp", mp);
  p.mp = 0;
  const dur = T * (10 + c.power / 5);
  addStatus(p, "rending_blade", dur);
  say(c, "You condense your magic into a crackling blade!", "lightmagenta");
  startOngoing(c.g, {
    id: "rending_blade", owner: p, dur,
    end: (g) => { p.status.delete("rending_blade"); p.mp = Math.min(p.maxMp, p.mp + mp); g.msg("Your rending blade dissipates, and your magic returns.", "lightgrey"); },
  });
  return true;
};

B.SPELL_FORTRESS_BLAST = (c) => {
  if (!isP(c)) return false;
  const p = c.caster as Player;
  const turns = Math.max(2, 5 - Math.floor(c.power / 25));
  addStatus(p, "fortress_lock", T * turns);
  say(c, "You begin to draw on your own physical integrity...", "yellow");
  const ox = p.px, oy = p.py;
  startOngoing(c.g, {
    id: "fortress_blast", owner: p, dur: T * turns,
    tick: (g, o) => { if (Math.hypot(p.px - ox, p.py - oy) > 0.3) { g.msg("Your fortress blast is disrupted.", "lightred"); endOngoing(g, o, true); } },
    end: (g, _o, cancelled) => {
      p.status.delete("fortress_lock");
      if (cancelled) return;
      // Damage depends entirely on the caster's armour.
      const ac = p.armourClass();
      g.msg("A kinetic shockwave erupts from you!", "yellow");
      g.effectBurst(p.px, p.py, 0xd0c0a0, 3, "explode:BEAM_MMISSILE");
      wave(c, "earth", 3);
      blastProps(g, p.px, p.py, 3, "BEAM_FRAG");
      for (const a of actorsNear(g, p.px, p.py, 3)) if (hostileTo(p, a)) hurtActor(g, p, a, rollDice(3, 4 + Math.floor(ac * 0.8)), "BEAM_MMISSILE", "shockwave", "half");
    },
  });
  return true;
};

