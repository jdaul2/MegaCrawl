// Racial abilities from Crawl 0.34 (ability.cc), adapted to real time, plus god invocations
// (godabilities.ts), which need piety rank and may cost piety or gold.
import { crumble } from "./dig";
import { formOf } from "./forms";
import { DATA } from "../data";
import { F, isSolid } from "../dungeon/feature";
import { pick, random2 } from "../rng";
import { addStatus, hasStatus, tileX, tileY } from "./actor";
import type { Game } from "./game";
import { evokeInvisibility, onSpendMagic } from "./gear";
import type { Player } from "./player";
import { GOD_ABILITIES } from "./godabilities";
import { payPiety } from "./religion";
import { fireGeneric } from "./spells";
import { mutLevel, payMagic } from "./mutations";
import { TURN_SECONDS } from "../constants";

export interface AbilityDef {
  id: string;
  name: string;
  /** Key into tiles.json "abilities". */
  icon: string;
  source: string;
  desc: string;
  /** Seconds before it can be used again. */
  cooldown: number;
  mp?: number;
  /** Piety spent on use (god invocations). */
  piety?: number;
  /** Gold spent on use (Gozag). */
  gold?: (p: Player) => number;
  god?: string;
  /** Piety rank needed (Crawl's god_powers ranks). */
  rank?: number;
  /** Key in Player.faith.once for one-time blessings. */
  once?: string;
  has(p: Player): boolean;
  /**
   * Returns false if nothing happened (no cooldown or cost is applied), or "pending" when the
   * ability waits on a choice and calls `done` itself once it takes effect.
   */
  use(g: Game, done: () => void): boolean | "pending";
}

const BREATHS: Record<string, { id: string; name: string; icon: string; flavour: string; colour: number; beam?: boolean; explode?: number }> = {
  red: { id: "ABIL_COMBUSTION_BREATH", name: "Combustion Breath", icon: "ABIL_BREATHE_FIRE", flavour: "BEAM_FIRE", colour: 0xff6020, explode: 1 },
  white: { id: "ABIL_GLACIAL_BREATH", name: "Glacial Breath", icon: "ABIL_BREATHE_FROST", flavour: "BEAM_COLD", colour: 0xa0e0ff, beam: true },
  green: { id: "ABIL_NOXIOUS_BREATH", name: "Noxious Breath", icon: "ABIL_BREATHE_MEPHITIC", flavour: "BEAM_POISON", colour: 0x80ff40, explode: 1 },
  yellow: { id: "ABIL_CAUSTIC_BREATH", name: "Caustic Breath", icon: "ABIL_BREATHE_ACID", flavour: "BEAM_ACID", colour: 0xd0ff30 },
  black: { id: "ABIL_GALVANIC_BREATH", name: "Galvanic Breath", icon: "ABIL_BREATHE_LIGHTNING", flavour: "BEAM_ELECTRICITY", colour: 0xf0f0ff, beam: true },
  purple: { id: "ABIL_NULLIFYING_BREATH", name: "Nullifying Breath", icon: "ABIL_BREATHE_ENERGY", flavour: "BEAM_MMISSILE", colour: 0xc060ff },
  pale: { id: "ABIL_STEAM_BREATH", name: "Steam Breath", icon: "ABIL_BREATHE_STEAM", flavour: "BEAM_FIRE", colour: 0xe0e0e0, explode: 1 },
};

function aimed(g: Game, range: number): [number, number] {
  return g.aimDirTo(g.findTarget(range + 0.5, 0.2));
}

const summonSpell = () => Object.values(DATA.spells)[0];

export const ABILITIES: AbilityDef[] = [
  {
    id: "ABIL_HOP", name: "Hop", icon: "ABIL_HOP", source: "Barachi", cooldown: 5,
    desc: "Leap a few squares in the direction you are facing (further with stronger frog legs).",
    has: (p) => mutLevel(p, "MUT_FROG_LEGS") > 0,
    use: (g) => {
      const p = g.player;
      const range = 2 + mutLevel(p, "MUT_FROG_LEGS");
      let bx = p.px, by = p.py;
      for (let d = 0.25; d <= range + 0.01; d += 0.25) {
        const x = p.px + g.aimX * d, y = p.py + g.aimY * d;
        const tx = Math.floor(x), ty = Math.floor(y);
        const f = g.level.get(tx, ty);
        if (isSolid(f) || f === F.DEEP_WATER || f === F.LAVA || g.level.monsterAt(tx, ty)) break;
        bx = x; by = y;
      }
      if (Math.hypot(bx - p.px, by - p.py) < 0.5) { g.msg("There's no room to hop there.", "darkgrey"); return false; }
      g.effectBurst(p.px, p.py, 0x80c080, 0.4);
      p.px = bx; p.py = by;
      g.resolvePlayerCollision();
      g.msg("You hop.", "lightgrey");
      return true;
    },
  },
  {
    id: "ABIL_SPIT_POISON", name: "Spit Poison", icon: "ABIL_SPIT_POISON", source: "Naga", cooldown: 6,
    desc: "Spit a glob of poison at the creature you are aiming at.",
    has: (p) => mutLevel(p, "MUT_SPIT_POISON") > 0,
    use: (g) => {
      const p = g.player;
      const [dx, dy] = aimed(g, 6);
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: "glob of poison", colour: 0x80ff40, flavour: "BEAM_POISON", dice: { n: 1, s: 4 + p.xl }, toHit: 30 + p.xl, range: 6 });
      g.msg("You spit poison.", "lightgreen");
      return true;
    },
  },
  {
    id: "ABIL_DIG", name: "Dig", icon: "ABIL_DIG", source: "Formicid", cooldown: 1.5,
    desc: "Tunnel through the rock wall in front of you.",
    has: (p) => p.species.id === "SP_FORMICID",
    use: (g) => {
      const p = g.player;
      const x = Math.floor(p.px + g.aimX * 1.1), y = Math.floor(p.py + g.aimY * 1.1);
      const f = g.level.get(x, y);
      const edge = x <= 0 || y <= 0 || x >= g.level.w - 1 || y >= g.level.h - 1;
      if (edge || (f !== F.ROCK && f !== F.CLEAR_ROCK)) { g.msg(f === F.FLOOR ? "There's nothing to dig there." : "That is too hard to dig through.", "darkgrey"); return false; }
      g.level.set(x, y, F.FLOOR);
      crumble(g, x, y, f);
      g.hooks.featChanged?.();
      g.noise(x, y, 4);
      g.msg("You dig through the rock.", "lightgrey");
      return true;
    },
  },
  {
    id: "ABIL_SHAFT_SELF", name: "Shaft Self", icon: "ABIL_SHAFT_SELF", source: "Formicid", cooldown: 30,
    desc: "Dig a shaft beneath you and fall to the next level of this branch.",
    has: (p) => p.species.id === "SP_FORMICID",
    use: (g) => {
      const l = g.level;
      if (l.depth >= (DATA.branches[l.branch]?.depth ?? 1)) { g.msg("You can't dig any deeper here.", "darkgrey"); return false; }
      g.msg("You dig a shaft and fall through!", "lightgrey");
      g.enterLevel(l.branch, l.depth + 1, { kind: "down", idx: random2(3) });
      return true;
    },
  },
  {
    id: "ABIL_ENKINDLE", name: "Enkindle", icon: "ABIL_ENKINDLE", source: "Revenant", cooldown: 3,
    desc: "Burn the memories you have harvested from kills: for a while (longer with more memories) your spells are 50% more powerful and cannot fail.",
    has: (p) => p.species.id === "SP_REVENANT" || mutLevel(p, "MUT_MNEMOPHAGE") > 0,
    use: (g) => {
      const p = g.player;
      const n = p.marks.get("memories") ?? 0;
      if (n <= 0) { g.msg("You have no memories to burn. Harvest them by killing foes.", "darkgrey"); return false; }
      p.marks.set("memories", 0);
      addStatus(p, "enkindled", 5 * TURN_SECONDS * n);
      g.msg("Your spectral flames blaze!", "lightcyan");
      return true;
    },
  },
  {
    id: "ABIL_HURL_DAMNATION", name: "Hurl Damnation", icon: "ABIL_HURL_DAMNATION", source: "Demonspawn", cooldown: 12,
    desc: "Hurl a ball of damnation, which explodes in unholy fire that cannot be resisted.",
    has: (p) => mutLevel(p, "MUT_HURL_DAMNATION") > 0,
    use: (g) => {
      const p = g.player;
      const [dx, dy] = aimed(g, 8);
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: "damnation", colour: 0xff2050, flavour: "BEAM_DAMNATION", dice: { n: 3, s: 6 + Math.floor(p.xl / 2) },
        explode: 1, speed: 14, size: 0.25, range: 8 });
      g.hooks.swing?.("cast", 0xff2050);
      g.sfx({ k: "cast", caster: p, schools: ["Fire"] });
      g.msg("You hurl damnation!", "lightred");
      return true;
    },
  },
  {
    id: "ABIL_WORD_OF_CHAOS", name: "Word of Chaos", icon: "ABIL_WORD_OF_CHAOS", source: "Demonspawn", cooldown: 60,
    desc: "Speak a word of pure chaos, afflicting everything in sight with random maladies.",
    has: (p) => mutLevel(p, "MUT_WORD_OF_CHAOS") > 0,
    use: (g) => {
      const p = g.player;
      g.msg("You speak a word of chaos!", "lightmagenta");
      g.flash(0x802080);
      g.noise(Math.floor(p.px), Math.floor(p.py), 12);
      for (const m of g.visibleHostiles()) {
        if (g.willpowerResists(m, 20 + p.xl * 4)) { g.msg(`${m.name(true)} resists.`.replace(/^./, (c) => c.toUpperCase()), "darkgrey"); continue; }
        const k = pick(["confused", "slowed", "paralysed", "afraid", "blind", "weak"])!;
        addStatus(m, k, TURN_SECONDS * (k === "paralysed" ? 2 : 5));
        g.effectBurst(m.px, m.py, 0xc040ff, 0.5, "hex");
      }
      addStatus(p, "exhausted", TURN_SECONDS * 5);
      return true;
    },
  },
  ...Object.entries(BREATHS).map(([colour, b]): AbilityDef => ({
    id: b.id, name: b.name, icon: b.icon, source: `${colour[0].toUpperCase()}${colour.slice(1)} Draconian`, cooldown: 12,
    desc: `Breathe ${b.name.split(" ")[0].toLowerCase()} energy at your foes. Damage grows with experience level.`,
    has: (p) => p.dracColour === colour && p.xl >= 7,
    use: (g) => {
      const p = g.player;
      const [dx, dy] = aimed(g, 7);
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: b.name.toLowerCase(), colour: b.colour, flavour: b.flavour, dice: { n: 3, s: 4 + Math.floor(p.xl / 2) },
        beam: b.beam, explode: b.explode ?? 0, speed: 16, size: 0.22, range: 7 });
      g.hooks.swing?.("cast", b.colour);
      g.sfx({ k: "cast", caster: p, schools: [b.flavour.includes("FIRE") ? "Fire" : b.flavour.includes("COLD") ? "Ice" : b.flavour.includes("ELEC") ? "Air" : "Alchemy"] });
      g.msg(`You breathe ${b.name.split(" ")[0].toLowerCase()} energy.`, "white");
      return true;
    },
  })),
  // What forms can do.
  {
    id: "ABIL_DRAGON_BREATH", name: "Breathe Fire", icon: "ABIL_BREATHE_FIRE", source: "Dragon Form", cooldown: 10,
    desc: "Breathe a gout of fire at your foes. It burns hotter with Shapeshifting skill.",
    has: (p) => formOf(p)?.enum === "dragon",
    use: (g) => {
      const p = g.player;
      const [dx, dy] = aimed(g, 7);
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: "fiery breath", colour: 0xff6020, flavour: "BEAM_FIRE", dice: { n: 3, s: 6 + Math.floor(p.skill("shapeshifting") / 2) },
        beam: true, speed: 16, size: 0.3, range: 7 });
      g.hooks.swing?.("cast", 0xff6020);
      g.sfx({ k: "cast", caster: p, schools: ["Fire"] });
      g.msg("You breathe fire.", "white");
      return true;
    },
  },
  {
    id: "ABIL_SPIDER_JUMP", name: "Jump", icon: "ABIL_HOP", source: "Spider Form", cooldown: 4,
    desc: "Spring several squares the way you are facing, in the blink of an eye.",
    has: (p) => formOf(p)?.enum === "spider",
    use: (g) => {
      const p = g.player, range = 3 + Math.floor(p.skill("shapeshifting") / 9);
      let bx = p.px, by = p.py;
      for (let d = 0.25; d <= range + 0.01; d += 0.25) {
        const x = p.px + g.aimX * d, y = p.py + g.aimY * d, tx = Math.floor(x), ty = Math.floor(y), f = g.level.get(tx, ty);
        if (isSolid(f) || f === F.DEEP_WATER || f === F.LAVA || g.level.monsterAt(tx, ty)) break;
        bx = x; by = y;
      }
      if (Math.hypot(bx - p.px, by - p.py) < 0.5) { g.msg("There's no room to leap there.", "darkgrey"); return false; }
      g.effectBurst(p.px, p.py, 0x806040, 0.4);
      p.px = bx; p.py = by;
      g.resolvePlayerCollision();
      g.msg("You leap.", "lightgrey");
      return true;
    },
  },
  {
    id: "ABIL_BESTIAL_TAKEDOWN", name: "Bestial Takedown", icon: "ABIL_BESTIAL_TAKEDOWN", source: "Werewolf Form", cooldown: 8,
    desc: "Lunge at a foe up to five squares off and bring it down with a savage bite. It hits harder the more hurt the foe is, and with Shapeshifting skill.",
    has: (p) => formOf(p)?.enum === "werewolf",
    use: (g) => {
      const p = g.player, t = g.findTarget(5.5, 0.25);
      if (!t) { g.msg("There's nothing to pounce on.", "darkgrey"); return false; }
      const d = Math.hypot(t.px - p.px, t.py - p.py), ux = (t.px - p.px) / d, uy = (t.py - p.py) / d;
      let bx = p.px, by = p.py;
      for (let s = 0.25; s <= d - 0.9; s += 0.25) {
        const x = p.px + ux * s, y = p.py + uy * s, tx = Math.floor(x), ty = Math.floor(y), f = g.level.get(tx, ty);
        if (isSolid(f) || f === F.DEEP_WATER || f === F.LAVA || (g.level.monsterAt(tx, ty) && g.level.monsterAt(tx, ty) !== t)) break;
        bx = x; by = y;
      }
      if (Math.hypot(t.px - bx, t.py - by) > 1.6) { g.msg("You can't reach it.", "darkgrey"); return false; }
      g.effectBurst(p.px, p.py, 0x806040, 0.4);
      p.px = bx; p.py = by;
      g.resolvePlayerCollision();
      const sk = p.skill("shapeshifting"), hurt = 1 - t.hp / Math.max(1, t.maxHp);
      const dmg = Math.round((2 + random2(8 + Math.floor(sk))) * (1.5 + hurt));
      g.hooks.swing?.("melee", 0xc04020);
      g.applyDamageFrom(p, t, dmg, "BEAM_MMISSILE", "savages");
      if (t.alive()) addStatus(t, "paralysed", 0.6);
      return true;
    },
  },
  {
    id: "ABIL_BAT_SWARM", name: "Bat Swarm", icon: "ABIL_BAT_SWARM", source: "Vampire Form", cooldown: 40, mp: 6,
    desc: "Scatter into a swarm of vampire bats for a while: very quick and hard to hit, but you can't cast spells.",
    has: (p) => formOf(p)?.enum === "vampire" || hasStatus(p, "form_bat_swarm"),
    use: (g) => {
      const p = g.player;
      if (hasStatus(p, "form_bat_swarm")) { g.msg("You are a swarm of bats already.", "darkgrey"); return false; }
      addStatus(p, "form_bat_swarm", 12 + random2(9));
      p.recalc();
      g.effectBurst(p.px, p.py, 0x301018, 0.9, "smoke");
      g.msg("You scatter into a swarm of vampire bats!", "lightred");
      return true;
    },
  },
  {
    id: "ABIL_WATERY_GRAVE", name: "Watery Grave", icon: "ABIL_WATERY_GRAVE", source: "Aqua Form", cooldown: 12, mp: 6,
    desc: "Water wells up around you and drags nearby foes toward you, slowing them and choking those that breathe.",
    has: (p) => formOf(p)?.enum === "aqua",
    use: (g) => {
      const p = g.player, sk = p.skill("shapeshifting");
      const near = g.visibleHostiles().filter((m) => Math.hypot(m.px - p.px, m.py - p.py) <= 3.5);
      g.effectBurst(p.px, p.py, 0x3080e0, 1.6, "splash");
      if (!near.length) { g.msg("Water wells up around you, but there is no one to drown.", "lightblue"); return true; }
      g.msg("Water wells up and drags your foes down!", "lightblue");
      for (const m of near) {
        // Dragged a step closer, where there is room.
        const sx = tileX(m) + Math.sign(Math.round(p.px - m.px)), sy = tileY(m) + Math.sign(Math.round(p.py - m.py));
        if (Math.hypot(m.px - p.px, m.py - p.py) > 1.6 && !isSolid(g.level.get(sx, sy)) && !g.level.monsterAt(sx, sy)
          && (sx !== tileX(p) || sy !== tileY(p))) g.moveActorTo(m, sx, sy);
        addStatus(m, "slowed", 4);
        const breathes = !m.def.holiness.some((h) => h === "undead" || h === "nonliving") && !m.def.flags.includes("unbreathing");
        if (breathes) g.applyDamageFrom(p, m, 2 + random2(6 + Math.floor(sk / 2)), "BEAM_WATER", "drowns");
      }
      return true;
    },
  },
  {
    id: "ABIL_BREATHE_RUST", name: "Breathe Rust", icon: "ABIL_BREATHE_RUST", source: "Fortress Crab Form", cooldown: 10,
    desc: "Breathe a cloud of rust that eats into the armour of everything in front of you.",
    has: (p) => formOf(p)?.enum === "fortress_crab",
    use: (g) => {
      const p = g.player, sk = p.skill("shapeshifting");
      const [dx, dy] = aimed(g, 4);
      for (const a of [-0.35, 0, 0.35]) {
        const c = Math.cos(a), s = Math.sin(a);
        fireGeneric(g, p, { dirX: dx * c - dy * s, dirY: dx * s + dy * c, name: "rust", colour: 0xb06030, flavour: "BEAM_ACID",
          dice: { n: 1, s: 3 + Math.floor(sk / 4) }, beam: true, speed: 10, size: 0.35, range: 4 });
      }
      for (const m of g.visibleHostiles()) {
        const ox = m.px - p.px, oy = m.py - p.py, d = Math.hypot(ox, oy);
        if (d <= 4.5 && (ox * dx + oy * dy) / Math.max(0.01, d) > 0.8) addStatus(m, "corroded", 10 + sk / 2);
      }
      g.sfx({ k: "cast", caster: p, schools: ["Earth"] });
      g.msg("You breathe rust.", "white");
      return true;
    },
  },
  {
    id: "ABIL_BLINKBOLT", name: "Blinkbolt", icon: "ABIL_BLINKBOLT", source: "Storm Form", cooldown: 6,
    desc: "Become lightning for an instant: strike through everything in a line and come down at its end.",
    has: (p) => formOf(p)?.enum === "storm",
    use: (g) => {
      const p = g.player, sk = p.skill("shapeshifting"), range = 7;
      const [dx, dy] = aimed(g, range);
      let bx = p.px, by = p.py;
      for (let s = 0.25; s <= range; s += 0.25) {
        const x = p.px + dx * s, y = p.py + dy * s, tx = Math.floor(x), ty = Math.floor(y), f = g.level.get(tx, ty);
        if (isSolid(f) || f === F.DEEP_WATER || f === F.LAVA) break;
        if (!g.level.monsterAt(tx, ty)) { bx = x; by = y; }
      }
      if (Math.hypot(bx - p.px, by - p.py) < 1) { g.msg("There's no room to strike there.", "darkgrey"); return false; }
      fireGeneric(g, p, { dirX: dx, dirY: dy, name: "blinkbolt", colour: 0xc0e0ff, flavour: "BEAM_ELECTRICITY",
        dice: { n: 3, s: 5 + Math.floor(sk / 3) }, beam: true, speed: 30, size: 0.2, range: Math.hypot(bx - p.px, by - p.py) + 0.5 });
      g.effectBurst(p.px, p.py, 0xc0e0ff, 0.6);
      p.px = bx; p.py = by;
      g.resolvePlayerCollision();
      g.effectBurst(p.px, p.py, 0xc0e0ff, 0.8);
      g.sfx({ k: "cast", caster: p, schools: ["Air"] });
      g.msg("You flash across the ground as lightning!", "lightcyan");
      return true;
    },
  },
  {
    id: "ABIL_SIPHON_ESSENCE", name: "Siphon Essence", icon: "ABIL_SIPHON_ESSENCE", source: "Death Form", cooldown: 20,
    desc: "Tear at the life of every living foe close around you, and take some of it for yourself.",
    has: (p) => formOf(p)?.enum === "death",
    use: (g) => {
      const p = g.player, sk = p.skill("shapeshifting");
      const near = g.visibleHostiles().filter((m) => Math.hypot(m.px - p.px, m.py - p.py) <= 2.6
        && !m.def.holiness.some((h) => h === "undead" || h === "nonliving"));
      g.effectBurst(p.px, p.py, 0x602080, 1.4, "smoke");
      if (!near.length) { g.msg("There is no life near you to siphon.", "darkgrey"); return true; }
      let took = 0;
      for (const m of near) {
        const before = m.hp;
        g.applyDamageFrom(p, m, 3 + random2(6 + Math.floor(sk / 2)), "BEAM_NEG", "siphons");
        took += Math.max(0, before - Math.max(0, m.hp));
      }
      const heal = Math.ceil(took / 2);
      if (heal > 0) { p.hp = Math.min(p.maxHp, p.hp + heal); g.msg("You draw their essence into yourself.", "lightmagenta"); }
      return true;
    },
  },
  {
    id: "ABIL_EVOKE_INVISIBILITY", name: "Evoke Invisibility", icon: "ABIL_EVOKE_INVISIBILITY", source: "Equipment", cooldown: 20,
    desc: "Turn invisible for a while (longer with Evocations skill). It drains some of your maximum health, which comes back with time.",
    has: (p) => p.hasEgo("SPARM_INVISIBILITY"),
    use: evokeInvisibility,
  },
  ...GOD_ABILITIES,
];

// What cheats give or take away counts over what an ability would need.
for (const a of ABILITIES) {
  const has = a.has;
  a.has = (p) => !p.withheld?.includes(a.id) && (has(p) || !!p.granted?.includes(a.id));
}

export const ABILITY_BY_ID = new Map(ABILITIES.map((a) => [a.id, a]));

export function playerAbilities(p: Player): AbilityDef[] {
  return ABILITIES.filter((a) => a.has(p));
}

export function useAbility(g: Game, id: string): void {
  const p = g.player;
  const a = ABILITY_BY_ID.get(id);
  if (!a || !a.has(p)) { g.msg("You can't do that.", "darkgrey"); return; }
  if (!g.canAct() || p.attackCooldown > 0) return;
  const cd = p.abilityCd.get(id) ?? 0;
  if (cd > 0) { g.msg(`${a.name} isn't ready yet (${Math.ceil(cd)}s).`, "darkgrey"); return; }
  if (a.mp && !payMagic(p, a.mp, true)) { g.msg("You don't have enough magic to do that.", "lightred"); return; }
  if (a.piety && p.faith.piety < a.piety) { g.msg(`You don't have enough piety for that (it needs ${a.piety}).`, "lightred"); return; }
  const gold = a.gold?.(p) ?? 0;
  if (gold && p.gold < gold) { g.msg(`${a.god ?? "That"} demands ${gold} gold for that (you have ${p.gold}).`, "lightred"); return; }
  if (hasStatus(p, "time_step")) { g.msg("You are outside the flow of time.", "darkgrey"); return; }
  let committed = false;
  const commit = () => {
    if (committed) return;
    committed = true;
    if (a.mp) { payMagic(p, a.mp); onSpendMagic(g, a.mp); }
    if (a.piety) payPiety(g, a.piety);
    if (gold) p.gold -= gold;
    if (a.once) p.faith.once.push(a.once);
    if (a.god) p.exercise("invocations", 1 + (a.piety ?? 0) / 3);
    p.abilityCd.set(id, a.cooldown);
    p.attackCooldown = Math.max(p.attackCooldown, TURN_SECONDS);
    g.actSerial++;
  };
  if (a.use(g, commit) === true) commit();
}
