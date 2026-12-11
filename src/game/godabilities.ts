// God invocations from Crawl 0.34 (god-abil.cc, ability.cc), adapted to real time: each needs a
// piety rank (Crawl's god_powers table), may cost piety or gold, and has a cooldown in seconds.
import { crumble } from "./dig";
import { TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { blocksWay, staffShops } from "./keepers";
import { F, isSolid } from "../dungeon/feature";
import { pickMonster } from "../dungeon/population";
import { coinflip, oneChanceIn, pick, random2, rollDice, shuffle } from "../rng";
import type { AbilityDef } from "./abilities";
import { type Actor, addStatus, hasStatus, hostileTo, tileX, tileY, mine } from "./actor";
import type { Game } from "./game";
import { type Item, itemName, makeArmour, makeWeapon, newItem } from "./items";
import { quaff } from "./itemuse";
import { hurtActor, isLiving, placeCloud } from "./magic";
import type { Monster } from "./monster";
import type { Player } from "./player";
import {
  ANCESTOR_KINDS, RU_SAC_TILES, abandonGod, cap, findAncestor, gainPiety, godColour, godTargets, manifestAncestor, syncAncestor,
} from "./religion";
import { castSpellEffect } from "./spellbook";
import { enterAbyss } from "../dungeon/special";
import { CURSES } from "./curses";
import {
  SACRIFICES, apostleList, curseItem, cursableItems, dismissApostle, makeSacrifice, recruitApostle, shatterChains, startDuel,
} from "./religion_ext";
import { fireGeneric, spellPower } from "./spells";
import { mutLevel } from "./mutations";

type Use = (g: Game, done: () => void) => boolean | "pending";

interface InvDef {
  id: string;
  name: string;
  icon?: string;
  desc: string;
  cooldown: number;
  piety?: number;
  gold?: (p: Player) => number;
  /** One-time blessing: hidden once used. */
  once?: boolean;
  has?: (p: Player) => boolean;
  use: Use;
}

/** Build an invocation of `god` needing piety rank `rank`. */
function inv(god: string, rank: number, d: InvDef): AbilityDef {
  const stars = rank > 1 ? ` ${"*".repeat(Math.min(6, rank - 1))}` : "";
  const onceKey = d.once ? `${god}:${d.id}` : undefined;
  return {
    id: d.id, name: d.name, icon: d.icon ?? d.id, source: `${god}${stars}`, desc: d.desc, cooldown: d.cooldown,
    piety: d.piety, gold: d.gold, god, rank, once: onceKey,
    has: (p) => p.god === god && p.rank() >= rank && (!onceKey || !p.faith.once.includes(onceKey)) && (d.has?.(p) ?? true),
    use: d.use,
  };
}

/** Invocation power: grows with Invocations skill and experience level. */
const invo = (p: Player): number => 10 + Math.floor(p.skill("invocations") * 4) + p.xl;

/** Makhleb's infernal marks (MUT_MAKHLEB_MARK_*): three are offered at random. */
const MAKHLEB_MARKS: [string, string][] = [
  ["haemoclasm", "Mark of Haemoclasm - slain foes sometimes burst in a spray of gore"],
  ["legion", "Mark of the Legion - Infernal Servant calls a second demon"],
  ["carnage", "Mark of Carnage - your attacks always strike harder"],
  ["annihilation", "Mark of Annihilation - your Destruction explodes on impact"],
  ["tyrant", "Mark of the Tyrant - mightier servants that serve longer"],
  ["celebrant", "Mark of the Celebrant - kills sometimes restore health and magic"],
  ["execution", "Mark of Execution - your blows may execute badly wounded foes"],
  ["atrocity", "Mark of Atrocity - your blows sometimes heal you"],
  ["fanatic", "Mark of the Fanatic - each kill toughens your hide for a while"],
];

function say(g: Game, text: string, colour = "lightcyan"): void {
  g.msg(text, colour);
}

function needTarget(g: Game, range: number, allies = false): Monster | undefined {
  const t = g.findTarget(range + 0.5, 0.25, allies) ?? undefined;
  if (!t) g.msg("You need a visible target for that.", "darkgrey");
  return t;
}

/** Ask the player to pick (falls back to a random choice headlessly). */
function choose(g: Game, title: string, opts: { key: string; label: string; value: string }[], cb: (v: string) => void): "pending" | false {
  if (!opts.length) { g.msg("There is nothing to choose from.", "darkgrey"); return false; }
  if (g.hooks.choose) g.hooks.choose(title, opts, (v) => { if (v !== undefined) cb(v); });
  else cb(pick(opts)!.value);
  return "pending";
}

/** The furthest free square up to `dist` along your aim. */
function aimSpot(g: Game, dist: number): [number, number] | undefined {
  const p = g.player;
  let best: [number, number] | undefined;
  for (let d = 0.5; d <= dist + 0.01; d += 0.25) {
    const x = Math.floor(p.px + g.aimX * d), y = Math.floor(p.py + g.aimY * d);
    const f = g.level.get(x, y);
    if (isSolid(f) || f === F.DEEP_WATER || f === F.LAVA) break;
    if (!g.level.monsterAt(x, y) && (x !== tileX(p) || y !== tileY(p))) best = [x, y];
  }
  return best;
}

function ally(g: Game, name: string, secs: number, at?: [number, number], radius = 3): Monster | undefined {
  const def = DATA.monsterByName.get(name);
  const p = g.player;
  if (!def) return undefined;
  const m = g.summonAt(at?.[0] ?? tileX(p), at?.[1] ?? tileY(p), "player", def, secs, radius);
  if (m && secs <= 0) m.summonedFor = 0;
  return m;
}

/** Holy damage: double against undead and demons, none against the holy. */
function holyDamage(g: Game, t: Actor, dmg: number, what: string): void {
  const h = t.isPlayer ? [] : (t as Monster).def.holiness;
  const d = h.includes("holy") ? 0 : h.includes("undead") || h.includes("demonic") ? dmg * 2 : dmg;
  hurtActor(g, g.player, t, d, "BEAM_MMISSILE", what);
}

const BAD_STATUSES = ["poison", "confused", "slowed", "weak", "corroded", "blind", "dazed", "sticky_flame", "petrified", "exhausted", "silenced", "vulnerable", "held"];

function cure(p: Player): number {
  let n = 0;
  for (const s of BAD_STATUSES) if (p.status.delete(s)) n++;
  return n;
}

function blessWeapon(g: Game, brand: string, god: string, done: () => void): boolean {
  const p = g.player;
  const w = p.equip.weapon;
  if (!w || w.cls !== "weapon") { g.msg("You need to wield a weapon to receive this blessing.", "darkgrey"); return false; }
  w.brand = brand;
  w.plus = Math.max(w.plus, 0) + 2;
  g.vfx("divine", p.px, p.py, godColour(p), 1.2);
  g.vfx("enchant:weapon", p.px, p.py, godColour(p), 1);
  say(g, `${cap(god)} blesses your weapon: it is now ${itemName(w)}!`, "yellow");
  done();
  return true;
}

// ---------------------------------------------------------------------------
// Nemelex Xobeh's cards
// ---------------------------------------------------------------------------

type Card = { name: string; play: (g: Game, power: number) => void };
const CARDS: Record<string, Card[]> = {
  escape: [
    { name: "Velocity", play: (g, pw) => { addStatus(g.player, "hasted", 6 + pw / 15); for (const m of godTargets(g, 7)) if (!g.willpowerResists(m, pw)) addStatus(m, "slowed", 8); } },
    { name: "Exile", play: (g, pw) => { const t = g.findTarget(8, 0.4) ?? pick(godTargets(g, 7)); if (t && !t.def.unique && !g.willpowerResists(t, pw)) { g.effectBurst(t.px, t.py, 0x8040ff, 0.9, "teleport"); g.msg(`${cap(t.name(true))} is banished!`, "lightmagenta"); t.experienceGiven = true; g.killMonster(t, null, "banish"); } else if (t) g.blinkActor(t, 10); } },
    { name: "Elixir", play: (g) => { const p = g.player; p.hp = Math.min(p.maxHp, p.hp + Math.floor(p.maxHp * 0.4)); p.mp = Math.min(p.maxMp, p.mp + Math.floor(p.maxMp * 0.4)); g.vfx("heal", p.px, p.py); } },
    { name: "Shadow", play: (g) => { addStatus(g.player, "invisible", 10); } },
  ],
  destruction: [
    { name: "Vitriol", play: (g, pw) => { for (const m of godTargets(g, 5)) { g.effectBurst(m.px, m.py, 0xc0ff30, 0.6, "BEAM_ACID"); hurtActor(g, g.player, m, rollDice(2, 4 + pw / 12), "BEAM_ACID", "spray of vitriol"); } } },
    { name: "Pain", play: (g, pw) => { for (const m of godTargets(g, 7)) { g.effectBurst(m.px, m.py, 0x9030c0, 0.5, "BEAM_NEG"); hurtActor(g, g.player, m, rollDice(2, 3 + pw / 10), "BEAM_NEG", "wave of pain"); } } },
    { name: "Orb", play: (g, pw) => { const t = g.findTarget(8, 0.4) ?? pick(godTargets(g, 7)); if (t) g.explodeAt(t.px, t.py, g.player, { n: 3, s: 6 + Math.floor(pw / 8) }, "BEAM_MMISSILE", 1, "orb of destruction", "player"); } },
    { name: "Storm", play: (g, pw) => { for (const m of shuffle(godTargets(g, 7)).slice(0, 3)) { g.effectBurst(m.px, m.py, 0xc0e0ff, 0.6, "strike:BEAM_ELECTRICITY:SPELL_LIGHTNING_BOLT", g.player); hurtActor(g, g.player, m, rollDice(3, 4 + pw / 12), "BEAM_ELECTRICITY", "bolt of lightning"); } } },
  ],
  summoning: [
    { name: "Elements", play: (g) => { for (const n of shuffle(["fire elemental", "air elemental", "water elemental", "earth elemental"]).slice(0, 2)) ally(g, n, 30); } },
    { name: "Ranks", play: (g) => { const d = g.depthLevel() + 2; for (let i = 0; i < 2 + random2(2); i++) { const def = pickMonster(g.level.branch, Math.min(27, d), false); if (def) g.summonAt(tileX(g.player), tileY(g.player), "player", def, 30); } } },
    { name: "Menagerie", play: (g) => { ally(g, g.player.xl >= 15 ? pick(["manticore", "lindwurm", "hydra"])! : pick(["black bear", "wolf", "yak"])!, 40); } },
  ],
};

function playCard(g: Game, deck: string, card: Card): void {
  const p = g.player;
  say(g, `You draw ${card.name}.`, "lightmagenta");
  g.vfx("divine", p.px, p.py, 0xd060ff, 0.6);
  card.play(g, invo(p));
}

function drawFrom(deck: string, label: string): AbilityDef {
  return inv("Nemelex Xobeh", 0, {
    id: `INV_NEMELEX_DRAW_${deck.toUpperCase()}`, name: `Draw ${label}`, cooldown: 3,
    desc: `Draw a card from your deck of ${deck} (${deck === "escape" ? "haste, banishment, healing or invisibility" : deck === "destruction" ? "acid, pain, explosions or lightning" : "allies"}).`,
    has: (p) => (p.faith.decks[deck] ?? 0) > 0,
    use: (g) => {
      const f = g.player.faith;
      f.decks[deck] = (f.decks[deck] ?? 0) - 1;
      playCard(g, deck, pick(CARDS[deck])!);
      return true;
    },
  });
}

// ---------------------------------------------------------------------------
// Invocations
// ---------------------------------------------------------------------------

export const GOD_ABILITIES: AbilityDef[] = [
  // --- Zin
  inv("Zin", 1, {
    id: "INV_ZIN_RECITE", name: "Recite", cooldown: 12,
    desc: "Recite Zin's Axioms of Law: nearby foes may be dazed, confused, frightened or paralysed; unclean and chaotic beings are also seared.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      say(g, "You recite Zin's Axioms of Law!", "white");
      g.vfx("divine", p.px, p.py, 0xe8e8ff, 1.2);
      for (const m of godTargets(g, 5)) {
        if (g.willpowerResists(m, pw)) continue;
        const eff = pick(p.rank() >= 4 ? ["dazed", "confused", "afraid", "paralysed"] : ["dazed", "confused", "afraid"])!;
        addStatus(m, eff, TURN_SECONDS * (eff === "paralysed" ? 2 : 4 + random2(4)));
        if (eff === "afraid") m.state = "flee";
        if (m.def.holiness.includes("demonic") || m.def.holiness.includes("undead")) holyDamage(g, m, rollDice(2, 3 + pw / 15), "recitation");
        g.effectBurst(m.px, m.py, 0xffffff, 0.4, "hex");
      }
      return true;
    },
  }),
  inv("Zin", 2, {
    id: "INV_ZIN_VITALISATION", name: "Vitalisation", cooldown: 25, piety: 1,
    desc: "Zin heals you and cures poison, confusion, slowness and other ailments.",
    use: (g) => {
      const p = g.player;
      p.hp = Math.min(p.maxHp, p.hp + 10 + Math.floor(invo(p) / 3));
      const n = cure(p);
      g.vfx("heal", p.px, p.py);
      say(g, n ? "You feel purified and invigorated." : "You feel invigorated.", "green");
      return true;
    },
  }),
  inv("Zin", 3, {
    id: "INV_ZIN_IMPRISON", name: "Imprison", cooldown: 40, piety: 5,
    desc: "Wall a foe in a prison of silver light: it cannot move or act for a while.",
    use: (g) => {
      const t = needTarget(g, 6);
      if (!t) return false;
      if (t.def.unique && g.willpowerResists(t, invo(g.player))) { say(g, `${cap(t.name(true))} breaks free of the prison!`, "darkgrey"); return true; }
      addStatus(t, "paralysed", 5 + invo(g.player) / 12);
      g.vfx("divine", t.px, t.py, 0xe8e8ff, 0.8);
      say(g, `${cap(t.name(true))} is imprisoned by walls of silver light!`, "white");
      return true;
    },
  }),
  inv("Zin", 5, {
    id: "INV_ZIN_SANCTUARY", name: "Sanctuary", cooldown: 120, piety: 15,
    desc: "Create a sanctuary around you: hostile creatures within it flee and cannot attack.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "sanctuary", 15 + invo(p) / 10);
      p.marks.set("sanct_x", tileX(p));
      p.marks.set("sanct_y", tileY(p));
      g.vfx("divine", p.px, p.py, 0xe8e8ff, 2);
      say(g, "You are suddenly bathed in radiance!", "white");
      return true;
    },
  }),
  inv("Zin", 0, {
    id: "INV_ZIN_DONATE", name: "Donate Gold", cooldown: 5,
    desc: "Donate half of your gold to Zin's cause for piety.",
    use: (g) => {
      const p = g.player;
      if (p.gold < 20) { g.msg("You don't have enough gold to donate.", "darkgrey"); return false; }
      const amount = Math.floor(p.gold / 2);
      p.gold -= amount;
      gainPiety(g, (amount / (20 + p.xl * 5)) * 2);
      say(g, `You donate ${amount} gold. Zin is pleased.`, "yellow");
      g.vfx("divine", p.px, p.py, 0xffd700, 0.6);
      return true;
    },
  }),
  // --- the Shining One
  inv("the Shining One", 1, {
    id: "INV_TSO_DIVINE_SHIELD", name: "Divine Shield", cooldown: 40, piety: 1,
    desc: "Call upon the Shining One for a shield of divine light that blocks attacks.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      p.marks.set("divine_shield", 6 + Math.floor(pw / 10));
      addStatus(p, "divine_shield", 10 + pw / 5);
      g.vfx("divine", p.px, p.py, 0xffe060, 1);
      say(g, "A divine shield forms around you!", "yellow");
      return true;
    },
  }),
  inv("the Shining One", 3, {
    id: "INV_TSO_CLEANSING_FLAME", name: "Cleansing Flame", cooldown: 15, piety: 2,
    desc: "Blast everything around you with cleansing flame; the undead and demons suffer twice as much.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      g.vfx("explode:holy", p.px, p.py, 0xffe060, 2.5);
      g.effectBurst(p.px, p.py, 0xffe060, 1.6, "explode:BEAM_HOLY");
      say(g, "You are surrounded by a cleansing flame!", "yellow");
      for (const m of godTargets(g, 2.6)) holyDamage(g, m, rollDice(2, 6 + Math.floor(pw / 6)), "cleansing flame");
      return true;
    },
  }),
  inv("the Shining One", 5, {
    id: "INV_TSO_DIVINE_WARRIOR", name: "Summon Divine Warrior", cooldown: 120, piety: 8,
    desc: "Summon a daeva (or, for the most devout, an angel) to fight at your side.",
    use: (g) => !!ally(g, g.player.faith.piety >= 160 ? "angel" : "daeva", 40 + invo(g.player) / 4),
  }),
  inv("the Shining One", 7, {
    id: "INV_TSO_BLESS_WEAPON", name: "Brand Weapon With Holy Wrath", cooldown: 5, once: true,
    desc: "The Shining One blesses your wielded weapon with holy wrath. (Once only.)",
    use: (g, done) => blessWeapon(g, "SPWPN_HOLY_WRATH", "the Shining One", done) ? "pending" : false,
  }),
  // --- Kikubaaqudgha
  inv("Kikubaaqudgha", 1, {
    id: "INV_KIKU_UNEARTH_WRETCHES", name: "Unearth Wretches", cooldown: 40, piety: 2,
    desc: "Bring forth wretched, dying creatures from the earth for you to finish off.",
    use: (g) => {
      const p = g.player;
      let n = 0;
      for (let i = 0; i < 2 + random2(3); i++) {
        const def = pickMonster(g.level.branch, Math.min(27, g.depthLevel()), false);
        if (!def) continue;
        const m = g.summonAt(tileX(p), tileY(p), "hostile", def, 0, 4);
        if (!m) continue;
        m.summonedFor = 0;
        m.hp = Math.max(1, Math.floor(m.maxHp / 4));
        addStatus(m, "slowed", 10);
        addStatus(m, "weak", 10);
        n++;
      }
      say(g, n ? "Wretched creatures claw their way out of the ground!" : "Nothing answers your call.", "lightgreen");
      return n > 0;
    },
  }),
  inv("Kikubaaqudgha", 5, {
    id: "INV_KIKU_SIGN_OF_RUIN", name: "Sign of Ruin", cooldown: 60, piety: 6,
    desc: "Mark every foe in sight with the sign of ruin: they take much more damage for a while.",
    use: (g) => {
      const p = g.player;
      const fs = godTargets(g, 8);
      if (!fs.length) { g.msg("There is nothing here to ruin.", "darkgrey"); return false; }
      for (const m of fs) { addStatus(m, "ruin", 15); g.effectBurst(m.px, m.py, 0x60c040, 0.6, "BEAM_NEG"); }
      g.vfx("divine", p.px, p.py, 0x60c040, 1);
      say(g, "You invoke the sign of ruin!", "lightgreen");
      return true;
    },
  }),
  inv("Kikubaaqudgha", 7, {
    id: "INV_KIKU_BLESS_WEAPON", name: "Receive Forbidden Knowledge", cooldown: 5, once: true,
    desc: "Kikubaaqudgha bloodies your weapon with pain, or grants you forbidden necromantic knowledge. (Once only.)",
    use: (g, done) => choose(g, "Kikubaaqudgha offers you...", [
      { key: "a", label: "Bloody your weapon with pain", value: "pain" },
      { key: "b", label: "Forbidden knowledge (Death's Door, Borgnjor's Vile Clutch, Haunt, Infestation)", value: "book" },
    ], (v) => {
      if (v === "pain") { blessWeapon(g, "SPWPN_PAIN", "Kikubaaqudgha", done); return; }
      for (const s of ["SPELL_DEATHS_DOOR", "SPELL_BORGNJORS_VILE_CLUTCH", "SPELL_HAUNT", "SPELL_INFESTATION"]) if (DATA.spells[s]) g.player.library.add(s);
      say(g, "Kikubaaqudgha grants you forbidden knowledge. (New spells are in your library.)", "lightgreen");
      g.vfx("divine", g.player.px, g.player.py, 0x60c040, 1);
      done();
    }),
  }),
  // --- Yredelemnul
  inv("Yredelemnul", 0, {
    id: "INV_YRED_LIGHT_THE_TORCH", name: "Light the Black Torch", cooldown: 60,
    desc: "Light the black torch: while it burns, living creatures you slay rise as undead servants, and Yredelemnul is pleased.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "black_torch", 20 + p.rank() * 3);
      g.vfx("divine", p.px, p.py, 0x9040c0, 1);
      say(g, "You light the black torch. Its unholy flame hungers for souls!", "lightmagenta");
      return true;
    },
  }),
  inv("Yredelemnul", 0, {
    id: "INV_YRED_RECALL", name: "Recall Undead Harvest", cooldown: 10,
    desc: "Recall your undead servants to your side.",
    use: (g) => recallAllies(g, (m) => !!m.marks.get("yred")),
  }),
  inv("Yredelemnul", 2, {
    id: "INV_YRED_HURL_TORCHLIGHT", name: "Hurl Torchlight", cooldown: 6, piety: 1,
    desc: "Hurl a gout of umbral torchlight that sears the living.",
    use: (g) => {
      const p = g.player;
      const [dx, dy] = g.aimDirTo(g.findTarget(8.5, 0.2));
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: "gout of umbral torchlight", colour: 0x9040c0, flavour: "BEAM_NEG", dice: { n: 3, s: 4 + Math.floor(invo(p) / 10) }, toHit: 1000, range: 8, beam: true, speed: 16, size: 0.2 });
      g.hooks.swing?.("cast", 0x9040c0);
      return true;
    },
  }),
  inv("Yredelemnul", 4, {
    id: "INV_YRED_BIND_SOUL", name: "Bind Soul", cooldown: 30, piety: 3,
    desc: "Bind the soul of a living creature: if it dies soon, it rises as your permanent servant.",
    use: (g) => {
      const t = needTarget(g, 7);
      if (!t) return false;
      if (!isLiving(t) || t.def.unique) { g.msg("You can't bind that soul.", "darkgrey"); return false; }
      t.marks.set("bound_soul", 1);
      addStatus(t, "soul_bound", 20);
      g.effectBurst(t.px, t.py, 0x9040c0, 0.7, "hex");
      say(g, `You bind ${t.name(true)}'s soul.`, "lightmagenta");
      return true;
    },
  }),
  inv("Yredelemnul", 5, {
    id: "INV_YRED_FATHOMLESS_SHACKLES", name: "Fathomless Shackles", cooldown: 120, piety: 12,
    desc: "Engulf your surroundings in Yredelemnul's grip: nearby foes are slowed and drained for a while.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "shackles", 20);
      g.vfx("divine", p.px, p.py, 0x9040c0, 2);
      say(g, "Yredelemnul's grip engulfs your surroundings!", "lightmagenta");
      return true;
    },
  }),
  // --- Okawaru
  inv("Okawaru", 1, {
    id: "INV_OKAWARU_HEROISM", name: "Heroism", cooldown: 30, piety: 1,
    desc: "Gain great but temporary combat skills.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      p.marks.set("heroism", 5 + Math.floor(pw / 25));
      addStatus(p, "heroism", 20 + pw / 5);
      g.vfx("divine", p.px, p.py, 0xffa040, 0.9);
      say(g, "You gain the combat prowess of a mighty hero.", "yellow");
      return true;
    },
  }),
  inv("Okawaru", 4, {
    id: "INV_OKAWARU_FINESSE", name: "Finesse", cooldown: 45, piety: 3,
    desc: "Your attacks become much faster for a while.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "finesse", 15 + invo(p) / 8);
      g.vfx("buff:swift", p.px, p.py, 0xffa040, 1);
      say(g, "Your hands get new energy.", "yellow");
      return true;
    },
  }),
  inv("Okawaru", 5, {
    id: "INV_OKAWARU_DUEL", name: "Duel", cooldown: 90, piety: 8,
    desc: "Challenge a worthy foe to single combat in Okawaru's arena. You return when one of you falls (or after a minute), with your health and magic as they were; victory is rewarded.",
    use: (g) => {
      const t = needTarget(g, 7);
      if (!t) return false;
      g.vfx("divine", t.px, t.py, 0xffa040, 1);
      return startDuel(g, t);
    },
  }),
  inv("Okawaru", 6, {
    id: "INV_OKAWARU_GIFT_WEAPON", name: "Receive Weapon", cooldown: 5, once: true,
    desc: "Okawaru offers you a choice of excellent weapons. (Once only.)",
    use: (g, done) => giftChoice(g, "Okawaru offers you a weapon:", () => makeWeapon(g.depthLevel() + 12), done),
  }),
  inv("Okawaru", 6, {
    id: "INV_OKAWARU_GIFT_ARMOUR", name: "Receive Armour", cooldown: 5, once: true,
    desc: "Okawaru offers you a choice of excellent armour. (Once only.)",
    use: (g, done) => giftChoice(g, "Okawaru offers you armour:", () => makeArmour(g.depthLevel() + 12), done),
  }),
  // --- Makhleb
  inv("Makhleb", 2, {
    id: "INV_MAKHLEB_MINOR_DESTRUCTION", name: "Destruction", cooldown: 4,
    desc: "Unleash a random bolt of destructive energy - fire, lightning, negative energy or raw force.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      const [dx, dy] = g.aimDirTo(g.findTarget(8.5, 0.2));
      // The Hell Makhleb granted you shapes your destruction; otherwise it's random.
      const hell = (["GEH", "COC", "TAR", "DIS"] as const).find((h) => mutLevel(p, `MUT_MAKHLEB_DESTRUCTION_${h}`));
      const byHell = { GEH: ["BEAM_FIRE", "bolt of hellfire", 0xff6020], COC: ["BEAM_COLD", "bolt of frost", 0xa0e0ff], TAR: ["BEAM_NEG", "bolt of grief", 0x9030c0], DIS: ["BEAM_MMISSILE", "spray of iron", 0xc0c0d0] } as const;
      const k = hell ? byHell[hell] : pick([["BEAM_FIRE", "bolt of fire", 0xff6020], ["BEAM_ELECTRICITY", "lightning bolt", 0xc0e0ff], ["BEAM_NEG", "bolt of negative energy", 0x9030c0], ["BEAM_MMISSILE", "blast of force", 0xff60ff]] as const)!;
      const boom = mutLevel(p, "MUT_MAKHLEB_MARK_ANNIHILATION") > 0;
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: k[1], colour: k[2], flavour: k[0], dice: { n: p.rank() >= 5 ? 3 : 2, s: 5 + Math.floor(pw / 8) }, toHit: 1000, range: 8, beam: k[0] === "BEAM_ELECTRICITY" && !boom, explode: boom ? 1 : 0, speed: 18, size: 0.18 });
      g.hooks.swing?.("cast", k[2]);
      return true;
    },
  }),
  inv("Makhleb", 3, {
    id: "INV_MAKHLEB_LESSER_SERVANT", name: "Infernal Servant", cooldown: 60, piety: 4,
    desc: "Summon a demon to serve you for a while; greater demons answer the most devout.",
    use: (g) => {
      const p = g.player;
      const tyrant = mutLevel(p, "MUT_MAKHLEB_MARK_TYRANT") > 0;
      const r = p.rank() + (tyrant ? 2 : 0);
      const pool = r >= 6 ? ["executioner", "green death", "blizzard demon", "balrug"] : r >= 4 ? ["hellwing", "smoke demon", "red devil"] : ["crimson imp", "ufetubus", "red devil"];
      const ok = !!ally(g, pick(pool)!, tyrant ? 80 : 40);
      if (ok && mutLevel(p, "MUT_MAKHLEB_MARK_LEGION")) ally(g, pick(pool)!, tyrant ? 80 : 40);
      return ok;
    },
  }),
  inv("Makhleb", 6, {
    id: "INV_MAKHLEB_VESSEL_OF_SLAUGHTER", name: "Vessel of Slaughter", cooldown: 180, piety: 20,
    desc: "Become a vessel of Makhleb's slaughter: much stronger, faster attacks that heal you.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "slaughter", 20);
      addStatus(p, "hasted", 20);
      g.vfx("divine", p.px, p.py, 0xff3020, 1.5);
      g.flash(0xff2010);
      say(g, "You become a vessel of slaughter!", "lightred");
      return true;
    },
  }),
  inv("Makhleb", 7, {
    id: "INV_MAKHLEB_MARK_OF_CARNAGE", name: "Brand Self", cooldown: 5, once: true,
    desc: "Brand your body with one of Makhleb's infernal marks. (Once only.)",
    use: (g, done) => choose(g, "Choose an infernal mark:", shuffle([...MAKHLEB_MARKS]).slice(0, 3).map(([v, label], i) => ({ key: "abc"[i], label, value: v })), (v) => {
      const p = g.player;
      const id = `MUT_MAKHLEB_MARK_${v.toUpperCase()}`;
      p.mutations[id] = 1;
      p.permMutations[id] = 1;
      p.recalc();
      g.vfx("divine", p.px, p.py, 0xff3020, 1.2);
      say(g, `You brand yourself with the mark of ${v}.`, "lightred");
      done();
    }),
  }),
  // --- Sif Muna
  inv("Sif Muna", 1, {
    id: "INV_SIF_MUNA_CHANNEL", name: "Channel Magic", cooldown: 45, piety: 2,
    desc: "Call upon Sif Muna for magical energy: your magic regenerates rapidly for a while.",
    use: (g) => {
      addStatus(g.player, "channel_energy", 10 + invo(g.player) / 10);
      g.vfx("buff:brilliance", g.player.px, g.player.py, 0x6090ff, 1);
      say(g, "You feel a surge of magical energy.", "lightblue");
      return true;
    },
  }),
  inv("Sif Muna", 3, {
    id: "INV_SIF_MUNA_AMNESIA", name: "Forget Spell", cooldown: 5,
    desc: "Freely forget a spell you have memorised.",
    use: (g, done) => {
      const p = g.player;
      return choose(g, "Forget which spell?", p.spells.map((s, i) => ({ key: String.fromCharCode(97 + i), label: DATA.spells[s]?.name ?? s, value: s })), (v) => {
        p.spells = p.spells.filter((s) => s !== v);
        say(g, `You forget ${DATA.spells[v]?.name ?? v}.`, "lightblue");
        done();
      });
    },
  }),
  inv("Sif Muna", 4, {
    id: "INV_SIF_MUNA_EXEGESIS", name: "Divine Exegesis", cooldown: 60, piety: 6,
    desc: "Call upon Sif Muna to cast any spell from your library, without fail and with great power.",
    use: (g, done) => {
      const p = g.player;
      const lib = [...p.library].filter((s) => DATA.spells[s]).sort((a, b) => DATA.spells[a].level - DATA.spells[b].level).slice(0, 52);
      return choose(g, "Cast which spell?", lib.map((s, i) => ({ key: i < 26 ? String.fromCharCode(97 + i) : String.fromCharCode(65 + i - 26), label: `${DATA.spells[s].name} (L${DATA.spells[s].level})`, value: s })), (v) => {
        const sp = DATA.spells[v];
        const t = g.findTarget(sp.maxRange + 0.5, 0.2);
        const [dx, dy] = g.aimDirTo(t);
        const power = Math.min(sp.powerCap || 200, Math.max(spellPower(p, v), invo(p)) + 20);
        g.vfx("divine", p.px, p.py, 0x6090ff, 0.8);
        if (castSpellEffect({ g, caster: p, spell: sp, power, target: t ?? undefined, dirX: dx, dirY: dy })) {
          g.sfx({ k: "cast", caster: p, schools: sp.schools, spell: v });
          say(g, `Sif Muna channels ${sp.name} through you!`, "lightblue");
          done();
        }
      });
    },
  }),
  // --- Trog
  inv("Trog", 1, {
    id: "INV_TROG_BERSERK", name: "Berserk", cooldown: 3,
    desc: "Go berserk: faster, stronger attacks and extra health, but no spells or scrolls, and exhaustion afterwards.",
    use: (g) => {
      const p = g.player;
      if (hasStatus(p, "berserk")) { g.msg("You're already berserk!", "darkgrey"); return false; }
      if (hasStatus(p, "exhausted")) { g.msg("You are too exhausted to go berserk.", "lightred"); return false; }
      addStatus(p, "berserk", (15 + random2(10)) * TURN_SECONDS);
      p.recalc();
      p.hp = Math.min(p.maxHp, Math.floor(p.hp * 1.5));
      g.vfx("buff:berserk", p.px, p.py, 0xff2010, 1);
      g.msg("You feel yourself go berserk!", "lightred");
      return true;
    },
  }),
  inv("Trog", 2, {
    id: "INV_TROG_HAND", name: "Trog's Hand", cooldown: 60, piety: 2,
    desc: "Trog grants you rapid regeneration and greater willpower for a while.",
    use: (g) => {
      addStatus(g.player, "trogs_hand", 25);
      g.vfx("divine", g.player.px, g.player.py, 0xd03020, 0.8);
      g.msg("You feel the strength of Trog flow through you.", "lightgreen");
      return true;
    },
  }),
  inv("Trog", 4, {
    id: "INV_TROG_BROTHERS_IN_ARMS", name: "Brothers in Arms", cooldown: 120, piety: 6,
    desc: "Call a berserking ally to fight at your side for a while.",
    use: (g) => {
      const m = ally(g, pick(g.player.xl >= 21 ? ["troll", "two-headed ogre", "deep troll"] : ["ogre", "black bear", "two-headed ogre"])!, 40);
      if (!m) return false;
      addStatus(m, "berserk", 40);
      say(g, `${cap(m.name(false))} joins you in battle!`, "lightred");
      return true;
    },
  }),
  // --- Nemelex Xobeh
  drawFrom("escape", "Escape"),
  drawFrom("destruction", "Destruction"),
  drawFrom("summoning", "Summoning"),
  inv("Nemelex Xobeh", 3, {
    id: "INV_NEMELEX_TRIPLE_DRAW", name: "Triple Draw", cooldown: 20, piety: 2,
    desc: "Draw three cards from your largest deck and choose one to play.",
    has: (p) => Object.values(p.faith.decks).some((n) => n > 0),
    use: (g, done) => {
      const f = g.player.faith;
      const deck = Object.entries(f.decks).sort((a, b) => b[1] - a[1])[0][0];
      const cards = shuffle([...CARDS[deck]]).slice(0, 3);
      return choose(g, `Your deck of ${deck} shows:`, cards.map((c, i) => ({ key: String.fromCharCode(97 + i), label: c.name, value: c.name })), (v) => {
        f.decks[deck] = Math.max(0, (f.decks[deck] ?? 0) - 1);
        playCard(g, deck, cards.find((c) => c.name === v)!);
        done();
      });
    },
  }),
  inv("Nemelex Xobeh", 4, {
    id: "INV_NEMELEX_DEAL_FOUR", name: "Deal Four", cooldown: 30, piety: 4,
    desc: "Deal up to four cards from your deck of destruction at once.",
    has: (p) => (p.faith.decks.destruction ?? 0) > 0,
    use: (g) => {
      const f = g.player.faith;
      const n = Math.min(4, f.decks.destruction ?? 0);
      f.decks.destruction -= n;
      for (let i = 0; i < n; i++) playCard(g, "destruction", pick(CARDS.destruction)!);
      return true;
    },
  }),
  // --- Elyvilon
  inv("Elyvilon", 1, {
    id: "INV_ELYVILON_PURIFICATION", name: "Purification", cooldown: 30, piety: 1,
    desc: "Purify yourself of poison, confusion, slowness and other ailments.",
    use: (g) => {
      const n = cure(g.player);
      g.vfx("heal", g.player.px, g.player.py);
      say(g, n ? "You feel purified." : "You feel pure.", "green");
      return true;
    },
  }),
  inv("Elyvilon", 2, {
    id: "INV_ELYVILON_HEAL_OTHER", name: "Heal Other", cooldown: 8, piety: 1,
    desc: "Heal an ally, or try to pacify a hostile creature with healing so that it leaves you in peace.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      const t = needTarget(g, 7, true);
      if (!t) return false;
      const heal = 10 + Math.floor(pw / 2);
      g.vfx("heal", t.px, t.py);
      if (t.team === "player") {
        t.hp = Math.min(t.maxHp, t.hp + heal);
        say(g, `${cap(t.name(true))} looks healthier.`, "green");
        return true;
      }
      if (!t.def.unique && !t.def.holiness.includes("undead") && !t.def.holiness.includes("demonic") && heal * 2 + random2(heal) > t.hp) {
        t.team = "neutral";
        t.state = "wander";
        t.summonedFor = 5;
        t.experienceGiven = true;
        say(g, `${cap(t.name(true))} is pacified and turns to leave.`, "lightgreen");
        gainPiety(g, 1 + t.def.hd / 4);
      } else say(g, `${cap(t.name(true))} resists your attempt to pacify it.`, "darkgrey");
      return true;
    },
  }),
  inv("Elyvilon", 3, {
    id: "INV_ELYVILON_HEAL_SELF", name: "Heal Self", cooldown: 20, piety: 2,
    desc: "Heal your wounds.",
    use: (g) => {
      const p = g.player;
      if (p.hp >= p.maxHp) { g.msg("You're already at full health.", "darkgrey"); return false; }
      p.hp = Math.min(p.maxHp, p.hp + 15 + Math.floor(invo(p) / 2));
      g.vfx("heal", p.px, p.py);
      say(g, "You feel much better.", "green");
      return true;
    },
  }),
  inv("Elyvilon", 5, {
    id: "INV_ELYVILON_DIVINE_VIGOUR", name: "Divine Vigour", cooldown: 90, piety: 6,
    desc: "Elyvilon greatly increases your health and magic for a while.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "divine_vigour", 30);
      p.recalc();
      g.vfx("divine", p.px, p.py, 0xa0ffff, 1);
      say(g, "Elyvilon invigorates you.", "green");
      return true;
    },
  }),
  // --- Lugonu
  inv("Lugonu", 2, {
    id: "INV_LUGONU_BANISH", name: "Banish", cooldown: 20, piety: 3,
    desc: "Banish a foe to the Abyss.",
    use: (g) => {
      const t = needTarget(g, 7);
      if (!t) return false;
      if (t.def.unique || g.willpowerResists(t, invo(g.player))) { say(g, `${cap(t.name(true))} resists.`, "darkgrey"); return true; }
      g.effectBurst(t.px, t.py, 0x8040ff, 1, "teleport");
      say(g, `${cap(t.name(true))} is banished to the Abyss!`, "lightmagenta");
      t.experienceGiven = true;
      g.killMonster(t, null, "banish");
      gainPiety(g, 1 + t.def.hd / 5);
      return true;
    },
  }),
  inv("Lugonu", 1, {
    id: "INV_LUGONU_EXIT_ABYSS", name: "Depart the Abyss", cooldown: 30, piety: 3,
    desc: "Lugonu leads you out of the Abyss, back to where you came from.",
    has: (p) => !!p.marks.get("in_abyss"),
    use: (g) => {
      const plan = g.plan.get("BRANCH_ABYSS");
      if (g.level.branch !== "BRANCH_ABYSS" || !plan?.parent) { g.msg("You aren't in the Abyss.", "darkgrey"); return false; }
      g.vfx("divine", g.player.px, g.player.py, 0x8040ff, 1.2);
      say(g, "Lugonu tears open a way out of the Abyss!", "lightmagenta");
      g.enterLevel(plan.parent, plan.entryDepth, { kind: "branchUp", from: "BRANCH_ABYSS" });
      return true;
    },
  }),
  inv("Lugonu", 5, {
    id: "INV_LUGONU_ENTER_ABYSS", name: "Enter the Abyss", cooldown: 60, piety: 10,
    desc: "Gate yourself to the Abyss. (Its exits, or Depart the Abyss, bring you back here.)",
    has: (p) => !p.marks.get("in_abyss"),
    use: (g) => { enterAbyss(g, "You open a gate to the Abyss and step through!"); return true; },
  }),
  inv("Lugonu", 4, {
    id: "INV_LUGONU_CORRUPT", name: "Corrupt", cooldown: 120, piety: 10,
    desc: "Corrupt the fabric of space: abyssal creatures pour into the level, delighting Lugonu (and hungry for you).",
    use: (g) => {
      const p = g.player;
      g.vfx("divine", p.px, p.py, 0x8040ff, 2);
      g.flash(0x8040ff);
      for (let i = 0; i < 3 + random2(3); i++) {
        const def = DATA.monsterByName.get(pick(["ufetubus", "lemure", "hellwing", "red devil", "smoke demon"])!);
        if (def) g.summonAt(tileX(p), tileY(p), "hostile", def, 60, 7);
      }
      gainPiety(g, 8);
      say(g, "The dungeon around you is corrupted!", "lightmagenta");
      return true;
    },
  }),
  inv("Lugonu", 7, {
    id: "INV_LUGONU_BLESS_WEAPON", name: "Brand Weapon With Distortion", cooldown: 5, once: true,
    desc: "Lugonu corrupts your wielded weapon with distortion. (Once only.)",
    use: (g, done) => blessWeapon(g, "SPWPN_DISTORTION", "Lugonu", done) ? "pending" : false,
  }),
  // --- Beogh
  inv("Beogh", 1, {
    id: "INV_BEOGH_RECALL", name: "Recall Apostles", cooldown: 10,
    desc: "Recall your apostles to your side, from anywhere in the dungeon.",
    has: (p) => p.faith.apostles.some((a) => !a.revive),
    use: (g) => recallAllies(g, (m) => !!m.marks.get("apostle")),
  }),
  inv("Beogh", 2, {
    id: "INV_BEOGH_SMITE", name: "Smiting", cooldown: 8, piety: 3,
    desc: "Smite a foe with Beogh's wrath.",
    use: (g) => {
      const t = needTarget(g, 8);
      if (!t) return false;
      g.effectBurst(t.px, t.py, 0xff8000, 0.8, "strike:BEAM_MMISSILE:SPELL_SMITING", g.player);
      hurtActor(g, g.player, t, 7 + rollDice(2, 4 + Math.floor(g.player.faith.piety / 20)), "BEAM_MMISSILE", "smiting");
      return true;
    },
  }),
  inv("Beogh", 0, {
    id: "INV_BEOGH_RECRUIT_APOSTLE", name: "Recruit Apostle", cooldown: 3,
    desc: "Induct the apostle who yielded to you into your service.",
    has: (p) => p.status.has("beogh_recruit"),
    use: (g) => recruitApostle(g),
  }),
  inv("Beogh", 0, {
    id: "INV_BEOGH_DISMISS_APOSTLE", name: "Dismiss Apostle", cooldown: 3,
    desc: "Release one of your apostles from your service.",
    has: (p) => p.faith.apostles.length > 0,
    use: (g, done) => choose(g, "Dismiss which apostle?", apostleList(g.player), (v) => { dismissApostle(g, Number(v)); done(); }),
  }),
  inv("Beogh", 5, {
    id: "INV_BEOGH_GIFT", name: "Blood for Blood", icon: "INV_BEOGH_GIFT", cooldown: 120, piety: 10,
    desc: "When an apostle has fallen, rally a vengeful horde of orcs to fight at your side for a while.",
    has: (p) => p.status.has("beogh_vengeance"),
    use: (g) => {
      const p = g.player;
      const pool = p.xl >= 18 ? ["orc knight", "orc warrior", "orc high priest", "orc sorcerer"] : ["orc warrior", "orc", "orc priest", "orc wizard"];
      let n = 0;
      for (let i = 0; i < 4 + random2(3); i++) { const m = ally(g, pick(pool)!, 30, undefined, 4); if (m) { addStatus(m, "might", 30); n++; } }
      p.status.delete("beogh_vengeance");
      g.flash(0xff4010);
      say(g, n ? "\"Blood for blood!\" A vengeful horde answers Beogh's call!" : "Nothing answers your call.", "lightred");
      return n > 0;
    },
  }),
  // --- Ashenzari
  inv("Ashenzari", 0, {
    id: "INV_ASHENZARI_CURSE", name: "Curse Item", cooldown: 3,
    desc: "Accept Ashenzari's offered curse, binding one of your worn items: it can't be removed, but it boosts the curse's skills and raises your piety.",
    has: (p) => !!p.faith.curseOffer,
    use: (g, done) => {
      const p = g.player;
      const items = cursableItems(p);
      if (!items.length) { g.msg("You aren't wearing anything that could be cursed.", "darkgrey"); return false; }
      return choose(g, `Curse which item? (${(p.faith.curseOffer ?? []).map((c) => CURSES[c].name).join(", ")})`, items.map((it, i) => ({ key: String.fromCharCode(97 + i), label: itemName(it), value: String(it.uid) })), (v) => {
        const it = items.find((x) => String(x.uid) === v);
        if (it) { curseItem(g, it); done(); }
      });
    },
  }),
  inv("Ashenzari", 6, {
    id: "INV_ASHENZARI_BREAKTHECHAINS", name: "Shatter the Chains", cooldown: 60,
    desc: "Break every curse on your equipment, restoring your health and magic. Your piety falls to match your bondage.",
    has: (p) => Object.values(p.equip).some((it) => it?.cursed),
    use: (g) => { shatterChains(g); return true; },
  }),
  // --- Jiyva
  inv("Jiyva", 3, {
    id: "INV_JIYVA_OOZEMANCY", name: "Oozemancy", cooldown: 30, piety: 3,
    desc: "Call acidic ooze from the walls to burn every foe standing next to one.",
    use: (g) => {
      const l = g.level;
      let n = 0;
      for (const m of godTargets(g, 8)) {
        let wall = false;
        for (let dy = -1; dy <= 1 && !wall; dy++) for (let dx = -1; dx <= 1; dx++) if (isSolid(l.get(m.tx + dx, m.ty + dy))) { wall = true; break; }
        if (!wall) continue;
        g.effectBurst(m.px, m.py, 0x80ff40, 0.7, "BEAM_ACID");
        hurtActor(g, g.player, m, rollDice(3, 4 + Math.floor(invo(g.player) / 10)), "BEAM_ACID", "acidic ooze");
        if (m.alive()) addStatus(m, "corroded", 10);
        n++;
      }
      say(g, n ? "Acidic ooze seeps from the walls!" : "The walls ooze, but nothing is near them.", "lightgreen");
      return true;
    },
  }),
  inv("Jiyva", 4, {
    id: "INV_JIYVA_SLIMIFY", name: "Slimify", cooldown: 30, piety: 4,
    desc: "Your next melee hit turns a (not too powerful) foe into an allied slime.",
    use: (g) => {
      addStatus(g.player, "slimify", 15);
      say(g, "Your hands are covered in a thin layer of slime.", "lightgreen");
      return true;
    },
  }),
  // --- Fedhas
  inv("Fedhas", 2, {
    id: "INV_FEDHAS_WALL_OF_BRIARS", name: "Wall of Briars", cooldown: 30, piety: 2,
    desc: "Encircle yourself with summoned briar patches.",
    use: (g) => {
      const p = g.player;
      const def = DATA.monsterByName.get("briar patch");
      if (!def) return false;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = tileX(p) + dx, y = tileY(p) + dy;
        if (isSolid(g.level.get(x, y)) || g.level.monsterAt(x, y)) continue;
        if (g.summonAt(x, y, "player", def, 30, 0)) n++;
      }
      say(g, n ? "Briars grow up around you!" : "There is no room for briars here.", "green");
      return n > 0;
    },
  }),
  inv("Fedhas", 3, {
    id: "INV_FEDHAS_GROW_BALLISTOMYCETE", name: "Grow Ballistomycete", cooldown: 20, piety: 2,
    desc: "Grow a ballistomycete that fires spores at your foes.",
    use: (g) => { const s = aimSpot(g, 3); return !!(s && ally(g, "ballistomycete", 40, s, 1)); },
  }),
  inv("Fedhas", 4, {
    id: "INV_FEDHAS_OVERGROW", name: "Overgrow", cooldown: 60, piety: 6,
    desc: "Transform nearby rock walls and trees into allied plants.",
    use: (g) => {
      const p = g.player, l = g.level;
      const cells: [number, number][] = [];
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = tileX(p) + dx, y = tileY(p) + dy;
        if (x <= 1 || y <= 1 || x >= l.w - 2 || y >= l.h - 2 || l.vault[l.idx(x, y)]) continue;
        const f = l.get(x, y);
        if ((f === F.ROCK || f === F.TREE) && l.los(tileX(p), tileY(p), x, y)) cells.push([x, y]);
      }
      let n = 0;
      for (const [x, y] of shuffle(cells).slice(0, 5)) {
        crumble(g, x, y, l.get(x, y));
        l.set(x, y, F.FLOOR);
        if (ally(g, pick(["oklob sapling", "oklob plant", "briar patch"])!, 60, [x, y], 0)) n++;
      }
      if (n) { g.hooks.featChanged?.(); say(g, "Plants burst from the walls!", "green"); }
      else say(g, "There is nothing here to overgrow.", "darkgrey");
      return n > 0;
    },
  }),
  inv("Fedhas", 5, {
    id: "INV_FEDHAS_GROW_OKLOB", name: "Grow Oklob", cooldown: 30, piety: 4,
    desc: "Grow an acid-spitting oklob plant.",
    use: (g) => { const s = aimSpot(g, 3); return !!(s && ally(g, "oklob plant", 60, s, 1)); },
  }),
  // --- Cheibriados
  inv("Cheibriados", 1, {
    id: "INV_CHEIBRIADOS_BEND_TIME", name: "Bend Time", cooldown: 15, piety: 1,
    desc: "Slow down the creatures around you.",
    use: (g) => {
      const p = g.player;
      g.vfx("divine", p.px, p.py, 0xc0a060, 1);
      say(g, "You bend time around you.", "yellow");
      for (const m of godTargets(g, 2.6)) if (!g.willpowerResists(m, invo(p))) { addStatus(m, "slowed", 10); g.effectBurst(m.px, m.py, 0xc0a060, 0.5, "hex"); }
      return true;
    },
  }),
  inv("Cheibriados", 3, {
    id: "INV_CHEIBRIADOS_TEMPORAL_DISTORTION", name: "Temporal Distortion", cooldown: 40, piety: 3,
    desc: "Warp the flow of time: everything in sight is frozen for a moment, then slowed.",
    use: (g) => {
      const p = g.player;
      g.vfx("divine", p.px, p.py, 0xc0a060, 2);
      g.flash(0xc0a060);
      for (const m of godTargets(g, 8)) { addStatus(m, "paralysed", 1 + random2(2)); addStatus(m, "slowed", 6); }
      say(g, "You warp the flow of time around you!", "yellow");
      return true;
    },
  }),
  inv("Cheibriados", 4, {
    id: "INV_CHEIBRIADOS_SLOUCH", name: "Slouch", cooldown: 30, piety: 5,
    desc: "Damage every creature in sight - the faster they are, the more they suffer.",
    use: (g) => {
      const p = g.player;
      say(g, "You can feel time thicken for a moment.", "yellow");
      for (const m of godTargets(g, 8)) {
        const sp = m.speed();
        if (sp < 10) continue;
        g.effectBurst(m.px, m.py, 0xc0a060, 0.6, "hex");
        hurtActor(g, p, m, rollDice(Math.max(1, Math.floor(sp / 4)), 3 + Math.floor(invo(p) / 20)), "BEAM_MMISSILE", "slouch");
      }
      return true;
    },
  }),
  inv("Cheibriados", 5, {
    id: "INV_CHEIBRIADOS_TIME_STEP", name: "Step From Time", cooldown: 120, piety: 10,
    desc: "Step out of the flow of time: you vanish, untouchable, and your foes lose track of you.",
    use: (g) => {
      const p = g.player;
      const secs = 4 + invo(p) / 25;
      addStatus(p, "time_step", secs);
      addStatus(p, "invisible", secs);
      for (const m of g.level.monsters) if (m.targetUid === p.uid) { m.targetUid = -1; if (m.state === "hunt") m.state = "wander"; }
      g.vfx("teleport", p.px, p.py);
      say(g, "You step out of the flow of time.", "yellow");
      return true;
    },
  }),
  // --- Dithmenos
  inv("Dithmenos", 3, {
    id: "INV_DITHMENOS_SHADOWSLIP", name: "Shadowslip", cooldown: 30, piety: 3,
    desc: "Swap places with your shadow: it stays to distract your foes while you vanish.",
    use: (g) => {
      const p = g.player;
      const def = DATA.monsterByName.get("shadow");
      const s = def && g.summonAt(tileX(p), tileY(p), "player", def, 10, 1);
      if (!s) { g.msg("There's no room for your shadow.", "darkgrey"); return false; }
      for (const m of g.level.monsters) if (m.team === "hostile" && m.targetUid === p.uid) { m.targetUid = s.uid; m.goalX = s.tx; m.goalY = s.ty; }
      addStatus(p, "invisible", 5);
      g.effectBurst(p.px, p.py, 0x202040, 0.8, "smoke");
      say(g, "You slip into the shadows, leaving your shadow behind.", "darkgrey");
      return true;
    },
  }),
  inv("Dithmenos", 4, {
    id: "INV_DITHMENOS_PANTOMIME", name: "Aphotic Marionette", cooldown: 40, piety: 4,
    desc: "Make a foe your marionette: for a while it turns its attacks and spells on its own allies.",
    use: (g) => {
      const t = needTarget(g, 7);
      if (!t) return false;
      if (g.willpowerResists(t, invo(g.player))) { say(g, `${cap(t.name(true))} resists.`, "darkgrey"); return true; }
      t.marks.set("team_hostile", t.team === "hostile" ? 1 : 0);
      t.marks.set("puppet", 1);
      t.team = "neutral";
      addStatus(t, "discord", 10 + invo(g.player) / 10);
      g.effectBurst(t.px, t.py, 0x202040, 0.8, "hex");
      say(g, `${cap(t.name(true))} dances to your shadow's strings!`, "lightmagenta");
      return true;
    },
  }),
  inv("Dithmenos", 5, {
    id: "INV_DITHMENOS_NIGHTFALL", name: "Primordial Nightfall", cooldown: 120, piety: 10,
    desc: "Surround yourself with impenetrable night: foes in sight are blinded and you fade from view.",
    use: (g) => {
      const p = g.player;
      g.flash(0x000010);
      for (const m of godTargets(g, 8)) { addStatus(m, "blind", 10); addStatus(m, "dazed", 4); }
      addStatus(p, "invisible", 8);
      g.vfx("divine", p.px, p.py, 0x202040, 2);
      say(g, "Primordial night falls around you!", "darkgrey");
      return true;
    },
  }),
  // --- Gozag
  inv("Gozag", 0, {
    id: "INV_GOZAG_POTION_PETITION", name: "Potion Petition", cooldown: 10, gold: (p) => 200 + 30 * p.xl,
    desc: "Pay Gozag for a choice of potion effects.",
    use: (g, done) => {
      const sets = shuffle([
        ["POT_HEAL_WOUNDS"], ["POT_HASTE", "POT_MIGHT"], ["POT_MAGIC", "POT_BRILLIANCE"], ["POT_RESISTANCE", "POT_HEAL_WOUNDS"],
        ["POT_INVISIBILITY", "POT_CURING"], ["POT_BERSERK_RAGE", "POT_MIGHT"], ["POT_CURING", "POT_HASTE"],
      ].map((s) => s.filter((x) => DATA.items.potions[x]))).filter((s) => s.length).slice(0, 3);
      return choose(g, "Gozag offers potion effects:", sets.map((s, i) => ({ key: String.fromCharCode(97 + i), label: s.map((x) => DATA.items.potions[x].name).join(" + "), value: s.join(",") })), (v) => {
        done();
        for (const sub of v.split(",")) {
          const it = newItem("potion", sub);
          if (g.player.addItem(it, true)) quaff(g, it);
        }
      });
    },
  }),
  inv("Gozag", 0, {
    id: "INV_GOZAG_CALL_MERCHANT", name: "Call Merchant", cooldown: 30, gold: (p) => 400 + 40 * p.xl,
    desc: "Fund a merchant to open a shop right next to you.",
    use: (g) => {
      const p = g.player, l = g.level;
      const s = g.freeSpotNear(tileX(p), tileY(p), 2, true);
      if (!s || l.get(s[0], s[1]) !== F.FLOOR || blocksWay(l, s[0], s[1]) || l.itemsAt(s[0], s[1]).length) { g.msg("There's no room for a shop here.", "darkgrey"); return false; }
      l.set(s[0], s[1], F.SHOP);
      l.shopSpecs.set(l.idx(s[0], s[1]), pick(["weapon shop", "armour shop", "jewellery shop", "book shop", "scroll shop", "potion shop", "general store", "wand shop"])!);
      g.hooks.featChanged?.();
      g.vfx("divine", s[0] + 0.5, s[1] + 0.5, 0xffd700, 1);
      staffShops(g);
      say(g, "A merchant sets up shop beside you!", "yellow");
      return true;
    },
  }),
  inv("Gozag", 0, {
    id: "INV_GOZAG_BRIBE_BRANCH", name: "Bribe Branch", cooldown: 60, gold: (p) => 600 + 60 * p.xl,
    desc: "Bribe the creatures in sight: some join you, the rest leave you in peace.",
    use: (g) => {
      const fs = godTargets(g, 8).filter((m) => !m.def.unique);
      if (!fs.length) { g.msg("There is no one here to bribe.", "darkgrey"); return false; }
      for (const m of fs) {
        m.experienceGiven = true;
        if (oneChanceIn(3)) { m.team = "player"; if (g.world.shared) m.lord = g.player; m.state = "hunt"; say(g, `${cap(m.name(true))} accepts your gold and joins you.`, "yellow"); }
        else { m.team = "neutral"; m.state = "wander"; m.summonedFor = 4; say(g, `${cap(m.name(true))} pockets your gold and wanders off.`, "yellow"); }
        g.effectBurst(m.px, m.py, 0xffd700, 0.6, "buff:gold");
      }
      return true;
    },
  }),
  // --- Qazlal
  inv("Qazlal", 2, {
    id: "INV_QAZLAL_UPHEAVAL", name: "Upheaval", cooldown: 10, piety: 2,
    desc: "Call upon nature to destroy your foes: fire, ice, lightning or stone erupts where you aim.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      const t = g.findTarget(7.5, 0.3);
      const at = t ? [t.px, t.py] : (() => { const s = aimSpot(g, 5); return s ? [s[0] + 0.5, s[1] + 0.5] : undefined; })();
      if (!at) return false;
      const k = pick(["BEAM_FIRE", "BEAM_COLD", "BEAM_ELECTRICITY", "BEAM_MMISSILE"])!;
      g.explodeAt(at[0], at[1], p, { n: 3, s: 4 + Math.floor(pw / 8) }, k, 1, k === "BEAM_MMISSILE" ? "shower of rocks" : "upheaval", "player");
      return true;
    },
  }),
  inv("Qazlal", 3, {
    id: "INV_QAZLAL_ELEMENTAL_FORCE", name: "Elemental Force", cooldown: 60, piety: 4,
    desc: "Give life to the storm: elementals rise to fight for you.",
    use: (g) => {
      let n = 0;
      for (const name of shuffle(["fire elemental", "air elemental", "water elemental", "earth elemental"]).slice(0, 2 + random2(2))) if (ally(g, name, 30)) n++;
      if (n) say(g, "The storm around you gives life to elementals!", "lightblue");
      return n > 0;
    },
  }),
  inv("Qazlal", 5, {
    id: "INV_QAZLAL_DISASTER_AREA", name: "Disaster Area", cooldown: 90, piety: 12,
    desc: "Call upon nature's wrath in a wide area around you.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      g.flash(0x80c0ff);
      g.vfx("divine", p.px, p.py, 0x80c0ff, 2.5);
      say(g, "Nature's wrath erupts around you!", "lightblue");
      for (const m of godTargets(g, 5.5)) {
        const k = pick(["BEAM_FIRE", "BEAM_COLD", "BEAM_ELECTRICITY", "BEAM_MMISSILE"])!;
        g.effectBurst(m.px, m.py, 0x80c0ff, 0.9, `explode:${k}`);
        hurtActor(g, p, m, rollDice(4, 5 + Math.floor(pw / 8)), k, "elemental fury");
        if (m.alive() && coinflip()) placeCloud(g, m.tx, m.ty, k === "BEAM_COLD" ? "freezing" : "fire", TURN_SECONDS * 3, p, pw);
      }
      return true;
    },
  }),
  // --- Ru
  inv("Ru", 0, {
    id: "INV_RU_SACRIFICE_HEALTH", name: "Sacrifice", icon: "INV_RU_SACRIFICE_HEALTH", cooldown: 5,
    desc: "Make one of the three sacrifices Ru asks of you. Sacrifices are permanent mutations, repaid in piety.",
    has: (p) => p.faith.ruOffers.length > 0,
    use: (g, done) => {
      const f = g.player.faith;
      return choose(g, "Ru asks you to sacrifice...", f.ruOffers.map((k, i) => ({ key: String.fromCharCode(97 + i), label: `${SACRIFICES[k].name}: ${SACRIFICES[k].desc} (+${SACRIFICES[k].piety} piety)`, value: k })), (v) => {
        makeSacrifice(g, v);
        done();
      });
    },
  }),
  inv("Ru", 0, {
    id: "INV_RU_REJECT_SACRIFICES", name: "Reject Sacrifices", cooldown: 5,
    desc: "Reject the sacrifices on offer. Ru will ask again later, after more exploration.",
    has: (p) => p.faith.ruOffers.length > 0,
    use: (g) => {
      const f = g.player.faith;
      f.ruOffers = [];
      f.sacProgress = Math.floor(RU_SAC_TILES / 3);
      say(g, "You reject Ru's offers. Ru will ask again in time.", "lightgrey");
      return true;
    },
  }),
  inv("Ru", 3, {
    id: "INV_RU_DRAW_OUT_POWER", name: "Draw Out Power", cooldown: 90,
    desc: "Heal your body and restore your magic, cleansing ailments.",
    use: (g) => {
      const p = g.player;
      p.hp = Math.min(p.maxHp, p.hp + Math.floor(p.maxHp * 0.5));
      p.mp = Math.min(p.maxMp, p.mp + Math.floor(p.maxMp * 0.5));
      cure(p);
      g.vfx("heal", p.px, p.py);
      say(g, "You draw out your power.", "green");
      return true;
    },
  }),
  inv("Ru", 4, {
    id: "INV_RU_POWER_LEAP", name: "Power Leap", cooldown: 30,
    desc: "Gather your power into a mighty leap that crashes down on everything around where you land.",
    use: (g) => {
      const p = g.player;
      const s = aimSpot(g, 4);
      if (!s) { g.msg("There's nowhere to leap to.", "darkgrey"); return false; }
      g.effectBurst(p.px, p.py, 0xff7050, 0.6, "blink");
      g.moveActorTo(p, s[0], s[1]);
      g.explodeAt(p.px, p.py, p, { n: 3, s: 4 + Math.floor(invo(p) / 10) }, "BEAM_MMISSILE", 1, "shockwave", "player");
      say(g, "You leap and crash down!", "yellow");
      return true;
    },
  }),
  inv("Ru", 5, {
    id: "INV_RU_APOCALYPSE", name: "Apocalypse", cooldown: 120,
    desc: "Wreak a terrible wrath on every foe in sight.",
    use: (g) => {
      const p = g.player, pw = invo(p);
      g.flash(0xff7050);
      g.vfx("divine", p.px, p.py, 0xff7050, 2.5);
      say(g, "You unleash a terrible wrath!", "lightred");
      for (const m of godTargets(g, 8)) {
        g.effectBurst(m.px, m.py, 0xff7050, 0.8, "explode:BEAM_MMISSILE");
        hurtActor(g, p, m, rollDice(3, 6 + Math.floor(pw / 8)), "BEAM_MMISSILE", "apocalypse");
        if (m.alive()) addStatus(m, pick(["paralysed", "slowed", "confused", "weak"])!, pick([2, 8, 6, 10])!);
      }
      return true;
    },
  }),
  // --- Uskayaw
  inv("Uskayaw", 1, {
    id: "INV_USKAYAW_STOMP", name: "Stomp", cooldown: 8, piety: 3,
    desc: "Stomp with the beat, hurting and pushing back every foe around you.",
    use: (g) => {
      const p = g.player;
      g.vfx("wind", p.px, p.py);
      for (const m of godTargets(g, 1.8)) {
        hurtActor(g, p, m, Math.max(rollDice(2, 3 + Math.floor(invo(p) / 10)), Math.floor(m.hp / 6)), "BEAM_MMISSILE", "stomp");
        if (m.alive()) g.knockback(m, p, 1);
      }
      say(g, "You stomp with the beat!", "lightmagenta");
      return true;
    },
  }),
  inv("Uskayaw", 2, {
    id: "INV_USKAYAW_LINE_PASS", name: "Line Pass", cooldown: 10, piety: 4,
    desc: "Dance through a line of foes; those you pass are left confused.",
    use: (g) => {
      const p = g.player;
      let land: [number, number] | undefined;
      const passed: Monster[] = [];
      for (let d = 1; d <= 5; d++) {
        const x = Math.floor(p.px + g.aimX * d), y = Math.floor(p.py + g.aimY * d);
        if (isSolid(g.level.get(x, y))) break;
        const m = g.level.monsterAt(x, y);
        if (m) { if (hostileTo(p, m)) passed.push(m); continue; }
        land = [x, y];
      }
      if (!land) { g.msg("There's nowhere to dance to.", "darkgrey"); return false; }
      g.effectBurst(p.px, p.py, 0xff60a0, 0.5, "blink");
      g.moveActorTo(p, land[0], land[1]);
      for (const m of passed) { addStatus(m, "confused", 4); addStatus(m, "dazed", 3); }
      say(g, passed.length ? "You dance through your foes!" : "You dance across the floor.", "lightmagenta");
      return true;
    },
  }),
  inv("Uskayaw", 5, {
    id: "INV_USKAYAW_GRAND_FINALE", name: "Grand Finale", cooldown: 60, piety: 30,
    desc: "Merge with and destroy a victim, taking its place.",
    use: (g) => {
      const p = g.player;
      const t = needTarget(g, 7);
      if (!t) return false;
      if (g.willpowerResists(t, invo(p) + p.faith.piety / 2)) {
        say(g, `${cap(t.name(true))} resists your grand finale!`, "darkgrey");
        hurtActor(g, p, t, rollDice(4, 10), "BEAM_MMISSILE", "grand finale");
        return true;
      }
      const x = t.tx, y = t.ty;
      g.effectBurst(t.px, t.py, 0xff60a0, 1.2, "explode:BEAM_MMISSILE");
      say(g, `${cap(t.name(true))} explodes in a grand finale!`, "lightmagenta");
      g.killMonster(t, p, "finale");
      g.moveActorTo(p, x, y);
      return true;
    },
  }),
  // --- Hepliaklqana
  inv("Hepliaklqana", 1, {
    id: "INV_HEP_RECALL", name: "Recall Ancestor", cooldown: 10,
    desc: "Recall your ancestor to your side.",
    use: (g) => {
      const a = findAncestor(g);
      if (!a) { g.msg("Your ancestor is not yet ready to return.", "darkgrey"); return false; }
      return recallAllies(g, (m) => m.uid === a.m.uid);
    },
  }),
  inv("Hepliaklqana", 1, {
    id: "INV_HEP_IDENTITY", name: "Ancestor Identity", cooldown: 30,
    desc: "Remember your ancestor as a knight, battlemage or hexer.",
    use: (g, done) => choose(g, "Your ancestor was a...", Object.entries(ANCESTOR_KINDS).map(([k, label], i) => ({ key: String.fromCharCode(97 + i), label, value: k })), (v) => {
      const p = g.player;
      p.faith.ancestorKind = v;
      const a = findAncestor(g);
      if (a) { a.m.marks.delete("anc_key"); syncAncestor(g, a.m); g.vfx("divine", a.m.px, a.m.py, 0x80ffff, 0.8); }
      else manifestAncestor(g);
      say(g, `You remember your ancestor as a ${v}.`, "lightcyan");
      done();
    }),
  }),
  inv("Hepliaklqana", 3, {
    id: "INV_HEP_TRANSFERENCE", name: "Transference", cooldown: 20, piety: 3,
    desc: "Swap a creature with your ancestor; the most devout also drain those nearby.",
    use: (g) => {
      const p = g.player;
      const a = findAncestor(g);
      if (!a || a.level !== g.level) { g.msg("Your ancestor isn't here.", "darkgrey"); return false; }
      const t = needTarget(g, 8);
      if (!t) return false;
      const ax = a.m.tx, ay = a.m.ty, tx = t.tx, ty = t.ty;
      g.level.removeMonster(a.m);
      g.moveActorTo(t, ax, ay);
      g.level.placeMonster(a.m, tx, ty);
      a.m.px = tx + 0.5; a.m.py = ty + 0.5;
      g.effectBurst(a.m.px, a.m.py, 0x80ffff, 0.6, "blink");
      g.effectBurst(t.px, t.py, 0x80ffff, 0.6, "blink");
      if (p.rank() >= 5) for (const c of [a.m, t]) for (const m of godTargets(g, 9)) if (Math.hypot(m.px - c.px, m.py - c.py) < 1.8) { addStatus(m, "weak", 8); hurtActor(g, p, m, rollDice(2, 4), "BEAM_NEG", "drain"); }
      say(g, `You swap ${t.name(true)} with your ancestor.`, "lightcyan");
      return true;
    },
  }),
  inv("Hepliaklqana", 4, {
    id: "INV_HEP_IDEALISE", name: "Idealise", cooldown: 30, piety: 3,
    desc: "Heal and protect your ancestor.",
    use: (g) => {
      const a = findAncestor(g);
      if (!a || a.level !== g.level) { g.msg("Your ancestor isn't here.", "darkgrey"); return false; }
      a.m.hp = a.m.maxHp;
      addStatus(a.m, "might", 15);
      addStatus(a.m, "deflect", 15);
      g.vfx("heal", a.m.px, a.m.py);
      say(g, "You idealise your ancestor.", "lightcyan");
      return true;
    },
  }),
  // --- Wu Jian
  inv("Wu Jian", 2, {
    id: "INV_WU_JIAN_WALL_JUMP", name: "Wall Jump", cooldown: 4,
    desc: "Kick off a nearby wall and leap up to three squares, striking every foe around where you land.",
    use: (g) => {
      const p = g.player, l = g.level;
      let wall = false;
      for (let dy = -1; dy <= 1 && !wall; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && isSolid(l.get(tileX(p) + dx, tileY(p) + dy))) { wall = true; break; }
      if (!wall) { g.msg("There's no wall to jump off.", "darkgrey"); return false; }
      const s = aimSpot(g, 3);
      if (!s) { g.msg("There's nowhere to jump to.", "darkgrey"); return false; }
      g.effectBurst(p.px, p.py, 0xffff60, 0.5, "blink");
      g.moveActorTo(p, s[0], s[1]);
      say(g, "You wall jump!", "yellow");
      for (const m of godTargets(g, 1.8)) g.playerMeleeHit(m, true, { noStab: true });
      return true;
    },
  }),
  inv("Wu Jian", 3, {
    id: "INV_WU_JIAN_SERPENTS_LASH", name: "Serpent's Lash", cooldown: 25, piety: 3,
    desc: "Briefly move and strike at supernatural speed.",
    use: (g) => {
      const p = g.player;
      addStatus(p, "serpents_lash", 3);
      p.attackCooldown = 0;
      g.vfx("buff:swift", p.px, p.py, 0xffff60, 1);
      say(g, "Your muscles tense, ready for explosive movement...", "yellow");
      return true;
    },
  }),
  inv("Wu Jian", 5, {
    id: "INV_WU_JIAN_HEAVENLY_STORM", name: "Heavenly Storm", cooldown: 90, piety: 15,
    desc: "Summon a storm of heavenly clouds: each martial attack and kill empowers your blows further.",
    use: (g) => {
      const p = g.player;
      p.marks.set("storm_slay", 2);
      addStatus(p, "heavenly_storm", 15);
      g.vfx("divine", p.px, p.py, 0xffff60, 2);
      say(g, "A storm of heavenly clouds gathers around you!", "yellow");
      return true;
    },
  }),
  // --- Ignis
  inv("Ignis", 1, {
    id: "INV_IGNIS_FIERY_ARMOUR", name: "Fiery Armour", cooldown: 50, piety: 8,
    desc: "Wreathe yourself in flame, greatly improving your armour for a while.",
    use: (g) => {
      addStatus(g.player, "fiery_armour", 20);
      g.effectBurst(g.player.px, g.player.py, 0xff6020, 0.8);
      g.msg("You are wreathed in flames!", "orange");
      return true;
    },
  }),
  inv("Ignis", 1, {
    id: "INV_IGNIS_FOXFIRE_SWARM", name: "Foxfire Swarm", cooldown: 40, piety: 10,
    desc: "Conjure a swarm of foxfires that seek out your foes.",
    use: (g) => {
      let n = 0;
      for (let i = 0; i < 4; i++) if (ally(g, "foxfire", 15)) n++;
      if (n) g.msg("You conjure a swarm of foxfires!", "orange");
      return n > 0;
    },
  }),
  inv("Ignis", 1, {
    id: "INV_IGNIS_RISING_FLAME", name: "Rising Flame", cooldown: 5, once: true,
    desc: "Rocket upwards in a burst of flame to the level above. (Once only.)",
    use: (g, done) => {
      const l = g.level;
      if (l.depth <= 1) { g.msg("There is nowhere to rise to from here.", "darkgrey"); return false; }
      done();
      g.effectBurst(g.player.px, g.player.py, 0xff6020, 1.2);
      g.msg("You rise upwards in a burst of flame!", "orange");
      g.enterLevel(l.branch, l.depth - 1, { kind: "up", idx: random2(3) });
      return "pending";
    },
  }),
  // --- Any god: Xom has no invocations, but every god can be renounced.
  {
    id: "INV_RENOUNCE", name: "Renounce Religion", icon: "INV_RENOUNCE", source: "Religion", cooldown: 5,
    desc: "Abandon your god. (Most gods will take their revenge.)",
    has: (p) => !!p.god,
    use: (g, done) => choose(g, `Really renounce ${g.player.god}?`, [{ key: "y", label: "Yes, renounce my faith", value: "y" }], () => {
      done();
      abandonGod(g);
    }),
  },
];

function giftChoice(g: Game, title: string, make: () => Item, done: () => void): "pending" | false {
  const items = [make(), make(), make()];
  return choose(g, title, items.map((it, i) => ({ key: String.fromCharCode(97 + i), label: itemName(it, { known: true }), value: String(i) })), (v) => {
    const it = items[Number(v)];
    if (it.cls === "weapon" || it.cls === "armour") it.plus = Math.max(it.plus, 2);
    g.level.dropItem(it, tileX(g.player), tileY(g.player));
    g.vfx("divine", g.player.px, g.player.py, godColour(g.player), 1);
    say(g, `${cap(itemName(it, { known: true }))} appears at your feet!`, "yellow");
    done();
  });
}

/** Bring matching allies (from any level) to your side. */
function recallAllies(g: Game, which: (m: Monster) => boolean): boolean {
  const p = g.player;
  let n = 0;
  for (const l of g.levels.values()) {
    for (const m of [...l.monsters]) {
      if (!mine(g.player, m) || !m.alive() || !which(m)) continue;
      const s = g.freeSpotNear(tileX(p), tileY(p), 3, true);
      if (!s) continue;
      if (l === g.level) g.moveActorTo(m, s[0], s[1]);
      else { l.removeMonster(m); g.level.placeMonster(m, s[0], s[1]); m.px = s[0] + 0.5; m.py = s[1] + 0.5; }
      g.effectBurst(m.px, m.py, godColour(p), 0.6, "blink");
      n++;
    }
  }
  if (!n) g.msg("Nothing answers your call.", "darkgrey");
  else say(g, `You recall ${n > 1 ? "your servants" : "your servant"}.`);
  return n > 0;
}

