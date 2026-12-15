import { TABLE_SECS } from "../game/setpieces";
import { TOWERS } from "../dungeon/roof";
import { F } from "../dungeon/feature";
import { type Actor, tileX, tileY } from "../game/actor";
import type { Game, SfxEvent } from "../game/game";
import type { Monster } from "../game/monster";
import { CRASH } from "../render/breakage";
import { elementOf } from "../render/vfxpresets";
import { OPTIONS } from "../ui/options";
import { Ambience } from "./ambience";
import { type Gait, blowOn, castSound, gaitOf, groundSound, strikeSound, stuffOf, throatOf } from "./cues";
import { voiceOf as speciesPitch } from "./pitch";
import { SOUND } from "./sound";
import { TALKER } from "./talker";

/** Bolts of something hard. */
const SOLID = /stone|rock|iron|crystal|rubble|spike|bones|slug|steel|harpoon|thorn|barb/;

/** Monster vocal category from its Crawl `shout` type (and shape as fallback). */
function voiceOf(m: Monster): string | undefined {
  const d = m.def, own = throatOf(m);
  if (own) return own;
  const big = m.sizeScale() >= 1.45;
  switch (d.shout) {
    case "shout": case "shout2": return big ? "mon_giant" : "mon_shout";
    case "roar": case "loud_roar": case "bellow": case "trumpet": return big && d.shout !== "roar" ? "mon_giant" : "mon_roar";
    case "hiss": return "mon_hiss";
    case "moan": return "mon_ghost";
    case "buzz": case "skitter": case "faint_skitter": return "mon_buzz";
    case "screech": case "scream": case "squeal": case "caw": return "mon_scream";
    case "gurgle": case "croak": return "mon_slime";
    case "bark": case "howl": return "mon_bark";
    case "growl": case "demon_taunt": case "laugh": case "random": case "cherub": return "mon_growl";
    case "squeak": case "bleat": return "mon_small";
  }
  if (d.shape === "blob") return "mon_slime";
  if (d.shape.startsWith("insect") || d.shape === "arachnid") return "mon_buzz";
  if (d.shape === "snake") return "mon_hiss";
  return undefined;
}

/** Things of stone, metal and bone have nothing to cry out with. */
function hurtVoice(m: Monster): string | undefined {
  if (m.avatarOf) return m.uid % 2 ? "pain_low" : "pain_high";
  if (["stone", "metal", "ice", "bone", "wood"].includes(stuffOf(m))) return undefined;
  const v = voiceOf(m);
  if (v === "mon_slime" || v === "mon_ghost" || v === "mon_buzz" || v === "mon_zombie" || v === "mon_goblin") return v;
  if (m.sizeScale() <= 0.5) return "mon_small";
  return "mon_hurt";
}

/** Plants take blows in silence. */
const quiet = (a: Actor): boolean => !a.isPlayer && (a as Monster).rooted();

/** Bigger creatures sound deeper. */
function pitch(m: Monster): number {
  return Math.max(0.55, Math.min(1.5, 1.3 - 0.3 * m.sizeScale()));
}

/** How far off steps can be heard, in tiles. */
const STEPS = 13;

function ambienceFor(branch: string, depth: number): { event: string; reverb: number; drips: boolean } {
  switch (branch) {
    case "BRANCH_DUNGEON": return depth <= 5 ? { event: "amb_dungeon", reverb: 0.32, drips: true } : { event: "amb_dark", reverb: 0.35, drips: true };
    case "BRANCH_LAIR": case "BRANCH_SWAMP": case "BRANCH_SHOALS": return { event: "amb_dark", reverb: 0.15, drips: branch !== "BRANCH_LAIR" };
    case "BRANCH_CRYPT": case "BRANCH_TOMB": case "BRANCH_ZOT": case "BRANCH_DEPTHS": case "BRANCH_SLIME": return { event: "amb_horror", reverb: 0.45, drips: branch === "BRANCH_SLIME" || branch === "BRANCH_CRYPT" };
    case "BRANCH_TEMPLE": return { event: "amb_dungeon", reverb: 0.55, drips: false };
    // The top of the tower at the end: open air, and something wrong with it.
    case "BRANCH_ROOF": return { event: "amb_horror", reverb: 0.08, drips: false };
    default: return { event: "amb_dark", reverb: 0.4, drips: true };
  }
}

export class AudioDirector {
  private stepDist = 0;
  private lastX = 0;
  private lastY = 0;
  private distantTimer = 15;
  private hurtCooldown = new Map<number, number>();
  private drips = true;
  /** How far each creature nearby has come since its last step. */
  private walks = new Map<number, { x: number; y: number; far: number; gait?: Gait }>();
  private struck = new Map<string, number>();
  private heardEffects = new WeakSet<object>();
  private groanedAt = -9;
  readonly ambience = new Ambience(SOUND);

  constructor(private game: Game) {
    this.attach(game);
  }

  attach(game: Game): void {
    this.game = game;
    game.hooks.sfx = (e) => this.onEvent(e);
    const prevLevel = game.hooks.levelChanged;
    game.hooks.levelChanged = () => {
      prevLevel?.();
      this.onLevel();
    };
    this.lastX = game.player.px;
    this.lastY = game.player.py;
    this.onLevel();
  }

  private onLevel(): void {
    TALKER.stop();
    this.walks.clear();
    const l = this.game.level;
    const a = ambienceFor(l.branch, l.depth);
    if (l.branch !== "BRANCH_ROOF") SOUND.hush(false);
    SOUND.setAmbience(a.event);
    this.ambience.echo = a.reverb;
    this.drips = a.drips;
    this.lastX = this.game.player.px;
    this.lastY = this.game.player.py;
  }

  private rocks: { x: number; y: number; t: number }[] = [];
  private get ear() { const g = this.game; return { px: g.player.px, py: g.player.py, dx: g.aimX, dy: g.aimY }; }

  private at(a: Actor): { x: number; y: number } {
    return { x: a.px, y: a.py };
  }

  /** Magic of some element strikes somewhere. What hits many at once, or is told of twice, is heard once. */
  private strike(flavour: string, x: number, y: number, volume = 0.75, rate = 1): void {
    const now = performance.now(), hard = /MMISSILE/.test(flavour) && this.rocks.some((r) => now - r.t < 300 && Math.hypot(r.x - x, r.y - y) < 3);
    const ev = strikeSound(hard ? "earth" : elementOf(flavour.toUpperCase()));
    if (!ev || now - (this.struck.get(ev) ?? -999) < 130) return;
    this.struck.set(ev, now);
    SOUND.play(ev, { x, y, volume, rate });
  }

  private blow(t: Actor, blade: boolean, dmg: number, volume = 1): void {
    const pos = this.at(t), m = t.isPlayer ? undefined : t as Monster, s = m ? stuffOf(m) : "flesh", hard = dmg >= 10 && dmg >= (m?.maxHp ?? 0) * 0.12;
    for (const [ev, rate, loud] of blowOn(s, blade, hard)) SOUND.play(ev, { ...pos, rate, volume: loud * volume });
    // Through the armour.
    if (m && s === "flesh" && m.inv.armour) SOUND.play("hit_armour", { ...pos, volume: 0.45 * volume });
  }

  /** You cry out, with the voice you have chosen. */
  private groan(dmg: number): void {
    const p = this.game.player, now = performance.now() / 1000;
    if (OPTIONS.painVoice === "off" || (p.hp > 0 && (dmg < p.maxHp * 0.05 || now - this.groanedAt < 0.8))) return;
    this.groanedAt = now;
    const high = OPTIONS.painVoice === "high", rate = speciesPitch(p.species.id);
    if (p.hp <= 0) SOUND.play(high ? "pain_high" : "die_low", { volume: 0.9, rate: rate * (high ? 0.88 : 1), force: true });
    else SOUND.play(high ? "pain_high" : "pain_low", { volume: Math.min(0.8, 0.35 + dmg / Math.max(1, p.maxHp)), rate });
  }

  /** Crawl has one kind of bolt for pure magic and for what is merely thrown by it. The latter is remembered while it flies. */
  private watchRocks(): void {
    const now = performance.now();
    if (this.rocks.length) this.rocks = this.rocks.filter((r) => now - r.t < 300);
    for (const o of this.game.projectiles) if (o.flavour === "BEAM_MMISSILE" && SOLID.test(o.name)) this.rocks.push({ x: o.x, y: o.y, t: now });
  }

  /** What the particles show can also be heard: bolts, blasts, healing... */
  private hearEffects(): void {
    for (const e of this.game.effects) {
      if (this.heardEffects.has(e)) continue;
      this.heardEffects.add(e);
      const [kind, a = ""] = (e.style ?? "").split(":"), at = { x: e.x, y: e.y };
      if (kind.startsWith("BEAM_")) this.strike(kind, e.x, e.y);
      else switch (kind) {
        case "explode": this.strike(a, e.x, e.y, 0.9, 0.85); if (elementOf(a) === "elec") SOUND.play("thunder", { ...at, volume: 0.6 }); break;
        case "strike": this.strike(a, e.x, e.y); break;
        case "hex": SOUND.play("cast_hex", { ...at, volume: 0.35, rate: 1.25 }); break;
        case "cloud": this.strike("POISON", e.x, e.y, 0.6); break;
        case "heal": case "divine": SOUND.play("heal", { ...at, volume: 0.5 }); break;
        case "potion": if (/HEAL|CURING/.test(a)) SOUND.play("heal", { volume: 0.45 }); break;
        case "buff": SOUND.play("ward", { ...at, volume: 0.35 }); break;
        case "wind": SOUND.play("cast_wind", { ...at, volume: 0.6 }); break;
        case "torment": SOUND.play("cast_dark", { ...at, volume: 0.8, rate: 0.75 }); break;
      }
    }
  }

  /** The steps of everybody else. */
  private hearSteps(): void {
    const g = this.game, p = g.player, l = g.level;
    if (g.timeScale > 1) { this.walks.clear(); return; }
    const near = new Set<number>();
    for (const m of l.monsters) {
      if (Math.hypot(m.px - p.px, m.py - p.py) > STEPS || !m.alive()) continue;
      near.add(m.uid);
      let w = this.walks.get(m.uid);
      if (!w) this.walks.set(m.uid, w = { x: m.px, y: m.py, far: Math.random() * 0.3, gait: gaitOf(m) });
      const moved = Math.hypot(m.px - w.x, m.py - w.y), k = w.gait;
      w.x = m.px;
      w.y = m.py;
      // A jump from one place to another is no walk.
      if (!k || moved > 0.9 || (w.far += moved) < k.stride) continue;
      w.far = Math.min(k.stride, w.far - k.stride);
      const ground = groundSound(l.get(tileX(m), tileY(m)), l.branch), wet = ground === "step_water", at = this.at(m), loud = k.loud * (m.team === "player" ? 0.55 : 1);
      SOUND.play(wet || !k.own ? ground ?? k.step : k.step, { ...at, rate: wet ? 0.6 + k.rate * 0.35 : k.rate, volume: loud, rateJitter: 0.1 });
      if (k.with && !wet) SOUND.play(k.with, { ...at, rate: k.rate, volume: loud * 0.55, rateJitter: 0.1 });
    }
    for (const u of this.walks.keys()) if (!near.has(u)) this.walks.delete(u);
  }

  private onEvent(e: SfxEvent): void {
    const p = this.game.player;
    switch (e.k) {
      case "door": SOUND.play(e.open ? "door_open" : "door_close", { x: e.x + 0.5, y: e.y + 0.5, volume: 0.8 }); break;
      case "swing": {
        const sub = e.weapon?.sub ?? "", light = /DAGGER|QUICK_BLADE|RAPIER|WHIP|SHORT_SWORD/.test(sub);
        SOUND.play(!e.weapon ? "swing_fist" : e.heavy ? "swing_heavy" : light ? "swing_light" : "swing", { volume: 0.55 });
        break;
      }
      case "hit": {
        const t = e.target;
        if (quiet(t)) break;
        this.blow(t, !!e.blade, e.dmg);
        const b = e.weapon?.brand ?? "", pos = this.at(t);
        if (/FLAM/.test(b)) this.strike("FIRE", pos.x, pos.y, 0.3, 1.2);
        else if (/FREEZ/.test(b)) this.strike("COLD", pos.x, pos.y, 0.3, 1.2);
        break;
      }
      case "wound": {
        // Your own blows, and those of other players, are told of as hits.
        const what = e.kind.split(":")[0];
        if (quiet(e.m)) break;
        if (what === "melee") { if (e.src && !e.src.isPlayer && e.by === undefined) this.blow(e.m, /SWORD|DAGGER|BLADE|AXE|SCIMITAR|SCYTHE|FALCHION|RAPIER/.test(e.src.weapon()?.sub ?? ""), e.dmg, 0.6); }
        else if (what.startsWith("BEAM_")) this.strike(what, e.m.px, e.m.py, 0.65);
        break;
      }
      case "dodge": if (!quiet(e.m)) SOUND.play("swing", { ...this.at(e.m), rate: 1.5, volume: 0.3 }); break;
      case "block": SOUND.play("block", { ...this.at(e.who), volume: 0.8 }); break;
      case "playerHurt":
        SOUND.play("player_hurt", { volume: Math.min(1, 0.5 + e.dmg / Math.max(1, p.maxHp)) });
        if (e.dmg >= p.maxHp * 0.2) SOUND.play("hit_bone", { volume: 0.5, rate: 0.85 });
        if (p.hp > 0) this.groan(e.dmg);
        break;
      case "monHurt": {
        const m = e.m;
        if (quiet(m)) break;
        const last = this.hurtCooldown.get(m.uid) ?? -9;
        if (this.game.time - last < 0.6) break;
        this.hurtCooldown.set(m.uid, this.game.time);
        const v = hurtVoice(m);
        if (v) SOUND.play(v, { ...this.at(m), rate: pitch(m), volume: 0.6 });
        break;
      }
      case "monDie": {
        const m = e.m;
        TALKER.hush(m.uid);
        // A plant only rustles as it falls.
        if (quiet(m)) { SOUND.play("step_grass", { ...this.at(m), rate: 0.8, volume: 0.7 }); break; }
        const v = voiceOf(m), s = stuffOf(m), at = this.at(m), hurt = hurtVoice(m), cry = !hurt ? undefined : m.avatarOf ? hurt : v === "mon_slime" || v === "mon_ghost" || v === "mon_zombie" || v === "mon_goblin" ? v : "mon_die";
        if (cry) SOUND.play(cry, { ...at, rate: pitch(m) * 0.9, volume: 0.85, force: true });
        // What is left of it.
        const frozen = /COLD|ICE|FREEZ/i.test(e.kind ?? "");
        if (frozen && s !== "spirit") SOUND.play("ice_break", { ...at, volume: 0.8 });
        else if (s === "stone") { SOUND.play("impact_earth", { ...at, volume: 0.7 }); SOUND.play("step_rock", { ...at, rate: 0.8 }); }
        else if (s === "metal") { SOUND.play("hit_armour", { ...at, rate: 0.8 }); SOUND.play("step_metal", { ...at, rate: 0.8 }); }
        else if (s === "bone") { SOUND.play("hit_bone", { ...at, rate: 0.8 }); SOUND.play("step_bone", { ...at, rate: 0.9, volume: 1 }); }
        else if (s === "ice") SOUND.play("ice_break", { ...at, volume: 0.9 });
        else if (s === "wood") SOUND.play("hit_wood", { ...at, rate: 0.7 });
        else if (s !== "spirit" && (e.dmg ?? 0) > m.maxHp * 0.35) SOUND.play("hit_gore", { ...at, rate: Math.max(0.75, pitch(m)), volume: 0.75 });
        this.hurtCooldown.delete(m.uid);
        break;
      }
      case "talk": {
        const v = e.m && voiceOf(e.m), aloud = TALKER.say(e, this.game.level, this.ear);
        // Nobody has recorded it: at least a sound from the throat it would come from.
        if (v && !aloud) SOUND.play(v, { x: e.x, y: e.y, rate: pitch(e.m!) * (e.mood === "scared" ? 1.2 : 1), volume: 0.6 });
        break;
      }
      case "monShout": {
        const v = voiceOf(e.m);
        if (v) SOUND.play(v, { ...this.at(e.m), rate: pitch(e.m), volume: 0.85 });
        break;
      }
      case "monAttack": {
        const m = e.m;
        if (e.type === "bite") SOUND.play("mon_bite", { ...this.at(m), rate: pitch(m), volume: 0.7 });
        else SOUND.play("swing", { ...this.at(m), rate: pitch(m) * 0.95, volume: 0.45 });
        break;
      }
      case "cast": {
        const pos = e.caster.isPlayer ? {} : this.at(e.caster);
        SOUND.play(castSound(e.schools), { ...pos, volume: e.caster.isPlayer ? 0.7 : 0.8 });
        break;
      }
      case "miscast": SOUND.play("miscast", { volume: 0.6 }); break;
      case "teleport": SOUND.play("teleport", { x: e.x, y: e.y, volume: 0.7 }); break;
      case "explosion": SOUND.explosion(e.x, e.y, e.size * 0.6); SOUND.play("blast", { x: e.x, y: e.y, volume: Math.min(1, 0.55 + e.size * 0.15), rate: Math.max(0.75, 1.15 - e.size * 0.12) }); break;
      case "missileHit": SOUND.play(e.wall ? "missile_wall" : "missile_hit", { x: e.x, y: e.y, volume: 0.6 }); break;
      case "throw":
        if (e.gun) SOUND.play("gunshot", { volume: 1, rateJitter: 0.05, force: true });
        else SOUND.play(e.launcher ? "shoot" : "throw", { volume: 0.6 });
        break;
      case "gunshot": SOUND.play("gunshot", { ...this.at(e.m), volume: 1.6, rateJitter: 0.05, force: true }); break;
      // It carries: what is far off is still loud.
      case "horn": {
        const d = Math.hypot(e.x - p.px, e.y - p.py);
        SOUND.play("horn", { ...(d > 1 ? { x: e.x, y: e.y } : {}), volume: Math.min(4, 0.9 + d * 0.3), rateJitter: 0.02, force: true });
        break;
      }
      case "pickup": {
        const c = e.item.cls;
        SOUND.play(c === "gold" ? "pickup_gold" : c === "gem" ? "pickup_gem" : c === "rune" || c === "orb" ? "rune" : c === "book" || c === "scroll" ? "pickup_book" : "pickup", { volume: 0.7 });
        break;
      }
      case "use":
        SOUND.play(e.what, { volume: 0.7 });
        // Every scroll goes off with a sound of its own as its words burn away.
        if (e.what === "read" && e.sub?.startsWith("SCR_")) {
          const pitch = 0.75 + ([...e.sub].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 50) / 100;
          setTimeout(() => SOUND.play(e.sub === "SCR_FOG" || e.sub === "SCR_POISON" ? "mon_hiss" : "cast", { volume: 0.55, rate: pitch }), 180);
        }
        break;
      case "chest": {
        const at = { x: e.chest.x + 0.5, y: e.chest.y + 0.5 };
        SOUND.play("door_open", { ...at, volume: 0.8, rate: 1.25 });
        if (e.chest.enchanted) {
          SOUND.play("cast", { ...at, volume: 0.7 });
          setTimeout(() => SOUND.play("rune", { volume: 0.8 }), 450);
        } else setTimeout(() => SOUND.play("pickup_gold", { ...at, volume: 0.6 }), 350);
        break;
      }
      case "bell": {
        const at = { x: e.x + 0.5, y: e.y + 0.5 };
        // The five bells of the echoing room on a pentatonic scale; the great bells deep; one rung out of turn just clunks.
        if (e.pitch >= 0) SOUND.play("bell", { ...at, volume: 0.9, rate: 0.85 * 2 ** ([0, 2, 4, 7, 9][e.pitch] / 12) });
        else if (e.pitch === -2) SOUND.play("hit_heavy", { ...at, volume: 0.8, rate: 0.5 });
        else SOUND.play("bell", { ...at, volume: e.pitch === -1 ? 0.3 : 1, rate: 0.42 });
        break;
      }
      case "piece": {
        const at = { x: e.x + 0.5, y: e.y + 0.5 }, play = (ev: string, rate = 1, volume = 0.8, ms = 0) => (ms ? setTimeout(() => SOUND.play(ev, { ...at, volume, rate }), ms) : SOUND.play(ev, { ...at, volume, rate }));
        switch (e.what) {
          case "snuff": play("cast_air", 0.6, 0.6); break;
          case "grind": play("step_rock", 0.55, 0.9); play("step_rock", 0.5, 0.7, 220); break;
          case "valve": play("door_open", 0.5, 0.9); play("impact_water", 0.6, 0.8, 500); play("impact_water", 0.5, 0.6, 1400); break;
          case "bar": play("hit_wood", 0.6, 0.9); play("door_close", 0.7, 0.6, 300); break;
          case "knock": play("hit_wood", 1.1, 0.7); play("hit_wood", 1.0, 0.7, 180); play("hit_wood", 0.8, 0.8, 1000); play("hit_wood", 0.75, 0.8, 1180); break;
          case "take": play("heal", 0.8, 0.7); break;
          case "lever": play("zap", 0.7, 0.9); break;
          case "spring": play("zap", 1.2, 0.6); break;
          case "scrape": play("step_drag", 0.8, 0.9); break;
          case "dig": play("step_rock", 0.7, 0.9); play("step_rock", 0.6, 0.9, 350); play("pickup_gem", 1, 0.8, 900); break;
          case "empower": SOUND.orbCharging(TABLE_SECS); break;
          case "orbready": SOUND.orbCharged(); break;
          case "orbtaken": SOUND.orbTakenCharged(); break;
          case "orbfizzle": SOUND.orbFizzle(); break;
          case "orbback": SOUND.orbTakenBack(); break;
        }
        break;
      }
      case "lever": {
        // The clank of the lever, then stone grinding as the wall goes up.
        SOUND.play("zap", { x: e.x + 0.5, y: e.y + 0.5, volume: 0.9, rate: 0.7 });
        const at = { x: e.doorX + 0.5, y: e.doorY + 0.5 };
        for (const [ms, ev, rate] of [[250, "hit_stone", 0.6], [650, "step_rock", 0.5], [1200, "step_rock", 0.45], [1800, "step_rock", 0.5], [2550, "hit_heavy", 0.6]] as const) setTimeout(() => SOUND.play(ev, { ...at, volume: 0.9, rate }), ms);
        break;
      }
      case "crumble": {
        // Stone cracking and coming down, then the rubble settling. Many at once (a blast) are heard as a few.
        const now = performance.now();
        if (now - this.crumbled < 70) break;
        this.crumbled = now;
        const at = { x: e.x + 0.5, y: e.y + 0.5 };
        SOUND.play("hit_stone", { ...at, volume: 0.9, rate: 0.5, rateJitter: 0.12 });
        SOUND.play("impact_earth", { ...at, volume: 0.6, rate: 0.85, rateJitter: 0.1 });
        setTimeout(() => SOUND.play("step_rock", { ...at, volume: 0.8, rate: 0.55, rateJitter: 0.1 }), 140);
        setTimeout(() => SOUND.play("step_rock", { ...at, volume: 0.5, rate: 0.7, rateJitter: 0.1 }), 380);
        break;
      }
      case "trapGo": {
        // The click of whatever sets it off; the magic and the bell are heard by themselves.
        const at = { x: e.x + 0.5, y: e.y + 0.5 };
        if (e.trap === "plate" || e.trap === "net" || e.trap === "shaft") SOUND.play("zap", { ...at, volume: 0.8, rate: 0.8 });
        if (e.trap === "shaft") setTimeout(() => SOUND.play("step_rock", { ...at, volume: 0.9 }), 120);
        break;
      }
      case "prop": {
        const at = { x: e.prop.x, y: e.prop.y };
        for (const [ev, rate] of CRASH[e.prop.kind] ?? [["missile_wall", 0.7], ["hit_heavy", 0.7]]) {
          const play = () => SOUND.play(ev, { ...at, rate: e.broken ? rate : rate * 1.3, volume: e.broken ? 0.85 : 0.5 });
          if (e.how === "melee") setTimeout(play, 110);
          else play();
          if (!e.broken) break;
        }
        break;
      }
      case "waypoint": {
        const at = { x: e.x, y: e.y };
        SOUND.play("ward", { ...at, volume: e.wakes ? 0.8 : 0.7, rate: e.wakes ? 0.8 : 0.65 });
        // Old stone stirs, and the crystal over it rings up a chord.
        if (e.wakes) {
          SOUND.play("hit_stone", { ...at, volume: 0.6, rate: 0.5 });
          [0.85, 1.275, 1.7].forEach((rate, i) => setTimeout(() => SOUND.play("bell", { ...at, volume: 0.6 - i * 0.12, rate }), 180 + i * 190));
        } else SOUND.play("bell", { ...at, volume: 0.35, rate: 0.64 });
        break;
      }
      case "stairs": SOUND.play("stairs", { volume: 0.8 }); break;
      case "levelUp": SOUND.play("level_up", { volume: 0.7 }, "ui"); break;
      case "orbTaken": SOUND.orbTaken(); break;
      case "arrive": if (e.who === this.game.player.uid) this.ambience.arrive(e.branch, e.x, e.y); break;
      case "quake": SOUND.quake(e.power); break;
      case "finale":
        switch (e.s) {
          case "begin": SOUND.preloadMoon(); SOUND.hush(false); break;
          case "sting": SOUND.stinger(); break;
          case "near": SOUND.moonNear(); break;
          case "beam": SOUND.moonBeam(); if (e.ward) setTimeout(() => SOUND.ward(0.8), 60); break;
          case "say": SOUND.moonSays(e.n ?? 0); break;
          // The other towers' moons fire too, and the sound of it comes over the cloud a while later.
          case "others": for (const t of TOWERS) for (const at of t.shots) SOUND.moonBeam(Math.min(1, Math.max(0, (t.dist - 250) / 450)), at + t.dist / 343, t.az); break;
          case "end": SOUND.moonBeam(); if (e.ward) setTimeout(() => SOUND.ward(1), 60); else setTimeout(() => SOUND.hush(true), 250); break;
          // Charged: it pours its light at you again and again, and the Orb turns each away; then it leaves.
          case "fury": for (let i = 0; i < 6; i++) setTimeout(() => { SOUND.moonBeam(); setTimeout(() => SOUND.ward(1.1 - i * 0.08), 60); }, i * 600); break;
          case "leave": SOUND.moonNear(); break;
        }
        break;
      case "death": this.groan(0); SOUND.play("death", { volume: 1, rate: 0.6, force: true }); break;
    }
  }

  ui(kind: "ui_open" | "ui_close" | "ui_select" | "ui_error"): void {
    SOUND.play(kind, { volume: 0.6, rateJitter: 0.03 }, "ui");
  }

  private raging = false;
  /** When stone last came down (see "crumble"). */
  private crumbled = 0;
  /** Going berserk: a scream of rage, in your own voice, with a roar under it. */
  private rage(): void {
    const p = this.game.player, on = p.status.has("berserk") && !this.game.over;
    if (on && !this.raging) {
      const rate = speciesPitch(p.species.id), high = OPTIONS.painVoice === "high";
      if (OPTIONS.painVoice !== "off") SOUND.play(high ? "pain_high" : "pain_low", { volume: 1, rate: rate * 0.82, force: true });
      SOUND.play("mon_roar", { volume: 0.55, rate: rate * (high ? 1.25 : 1.05), force: true });
    }
    this.raging = on;
  }

  /** What goes on sounding by itself starts again, after stop(). */
  again(): void { this.onLevel(); }

  /** The game is over for good: what goes on sounding by itself fades away. */
  stop(): void {
    this.ambience.silence();
    SOUND.setAmbience("");
    SOUND.lowHealth = 0;
  }

  update(dt: number): void {
    const g = this.game;
    const p = g.player;
    const l = g.level;
    this.rage();
    SOUND.setListener({
      x: p.px, y: p.py, dirX: g.aimX, dirY: g.aimY,
      canHear: (x, y) => l.los(tileX(p), tileY(p), x, y, 30),
    });
    SOUND.lowHealth = g.over ? 0 : p.hp < p.maxHp * 0.3 ? 1 - p.hp / (p.maxHp * 0.3) : 0;

    TALKER.update(dt, l, this.ear);

    this.watchRocks();
    this.hearEffects();
    this.hearSteps();

    // Your own steps
    const moved = Math.hypot(p.px - this.lastX, p.py - this.lastY);
    this.lastX = p.px;
    this.lastY = p.py;
    if (moved < 1 && !g.playerFlies()) this.stepDist += moved;
    if (this.stepDist > 0.85) {
      this.stepDist = 0;
      SOUND.play(groundSound(l.get(tileX(p), tileY(p)), l.branch) ?? "step_stone", { volume: 0.35, rateJitter: 0.12 });
    }

    // Distant creatures making noise somewhere out of sight.
    this.distantTimer -= dt;
    if (this.distantTimer <= 0) {
      this.distantTimer = 12 + Math.random() * 25;
      const cands = l.monsters.filter((m) => m.team === "hostile" && m.state !== "asleep" && !g.seen.has(m.uid) && voiceOf(m) &&
        Math.hypot(m.px - p.px, m.py - p.py) < 22);
      if (cands.length) {
        const m = cands[Math.floor(Math.random() * cands.length)];
        SOUND.play(voiceOf(m)!, { x: m.px, y: m.py, rate: pitch(m), volume: 0.5 });
      }
    }

    this.ambience.update(dt, l, p.px, p.py);
    SOUND.update(dt, {
      drips: this.drips,
      rumble: l.depth > 2 || l.branch !== "BRANCH_DUNGEON",
      dripSpot: () => {
        for (let i = 0; i < 10; i++) {
          const x = Math.floor(p.px + (Math.random() - 0.5) * 16), y = Math.floor(p.py + (Math.random() - 0.5) * 16);
          if (l.get(x, y) >= F.FLOOR && l.explored[l.idx(x, y)]) return [x + 0.5, y + 0.5];
        }
        return undefined;
      },
    });
  }
}
