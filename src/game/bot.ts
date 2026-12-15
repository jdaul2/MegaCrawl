// The mind of a player that the computer plays, in private rooms. It is a player like any other: it sees what its character
// sees, and all it does are commands (commands.ts) and steps. It stays with the people, fights beside them, rests when they
// do, and leaves what lies about to them: it soon takes what is of use to it, at once if somebody put it down, but leaves what
// is rare to the people if they could use it. While it is quiet it goes about its own business nearby: shops, altars, chests,
// fountains. And it does as it is told (orders.ts).
import { formForTalisman } from "./forms";
import { DATA, type SpellDef } from "../data";
import { F } from "../dungeon/feature";
import { absDepth } from "../dungeon/population";
import { pick } from "../rng";
import { ABILITY_BY_ID, playerAbilities } from "./abilities";
import { acquirable, acquirementOffer } from "./acquire";
import { type Actor, type Skill, distance, hasStatus, schoolSkill, skillKey, tileX, tileY } from "./actor";
import { type Cmd, runCommand } from "./commands";
import { AutoExplore, type Leader } from "./explore";
import type { Game } from "./game";
import { isFragile } from "./gear";
import { type Item, itemName } from "./items";
import { applyReadTarget, canEnchantArmour } from "./itemuse";
import type { Monster } from "./monster";
import { mutCanDrink, mutCanRead, mutLevel } from "./mutations";
import { type Player, slotForArmour, weaponChoices } from "./player";
import { cantJoin } from "./religion";
import { itemPrice, shopIdentifies } from "./shops";
import { standUp, startRecall } from "./social";
import { spellFailure } from "./spells";
import { botTalk } from "./talk";
import { PRIVATE } from "./world";

const NAMES = ["Aldric", "Brenna", "Corvin", "Dagny", "Edda", "Fenwick", "Gorm", "Hedda", "Ivo", "Jorun", "Kestrel", "Lorcan", "Mirela", "Nettle", "Osric", "Petra", "Quill", "Runa", "Sorrel", "Torvald", "Una", "Varga", "Wren", "Yarrow"];

/** A character at random, with a name nobody there has. */
export function randomCharacter(taken: string[]): { name: string; species: string; job: string; weapon?: string } {
  const free = NAMES.filter((n) => !taken.includes(n)), job = pick(Object.keys(DATA.jobs).filter((j) => j !== "JOB_GRAVEDIGGER")), w = weaponChoices(DATA.jobs[job]);
  return { name: pick(free.length ? free : NAMES), species: pick(Object.keys(DATA.species)), job, weapon: w.length ? pick(w) : undefined };
}

/** How far from its leader it goes after somebody, and from how near it defends itself anyway. */
const BEAT = 9, CLOSE = 3.5;
/** How long people have the first go at a shop or a chest, and at what lies about. */
const MANNERS = 25, GRAB = 5;
/** How far it looks for things to pick up. */
const REACH_ITEMS = 10;
/** What people would rather have themselves, if it is of use to them. */
const RARE = /DEMON|BLESSED|TRIPLE|EXECUTIONER|QUICK_BLADE|EVENINGSTAR|LAJATANG|TRISHULA|DRAGON|CRYSTAL|STORM|QUICKSILVER|SHADOW|PEARL|ACID/;
export const isRare = (it: Item) => !!it.art || it.cls === "jewellery" || it.cls === "staff" || ["weapon", "armour"].includes(it.cls) && RARE.test(it.sub);

/** What it has been told to do. `by`: who told it, and hears how it went. */
export type Order =
  | { k: "take"; uids: number[]; equip?: boolean; by: Game }
  | { k: "equip"; uid: number; by: Game }
  | { k: "drop" | "give"; uids: number[]; by: Game }
  | { k: "stay" | "follow"; by: Game };
/** How far from its leader it goes about its own business, and how long that may take. */
const LEASH = 10, ERRAND_SECS = 12;
/** How long it stays in a place of its own, like the Abyss, before it is back. */
const LOST_SECS = 15;

/** Of no use in a fight, or only with more thought than this. */
const NOT = new Set(["SPELL_PASSWALL", "SPELL_BLINK", "SPELL_SWIFTNESS", "SPELL_BLASTMOTE", "SPELL_SPIKE_LAUNCHER", "SPELL_FROZEN_RAMPARTS", "SPELL_OZOCUBUS_ARMOUR", "SPELL_CONFUSING_TOUCH", "SPELL_TELEPORT_OTHER", "SPELL_ANIMATE_DEAD",
  "SPELL_APPORTATION", "SPELL_PICK_LOCK", "SPELL_SILENCE", "SPELL_DISJUNCTION", "SPELL_GOLUBRIAS_PASSAGE", "SPELL_DIG", "SPELL_MANIFOLD_ASSAULT"]);
/** Cast on oneself before the blows begin. */
const BUFFS = new Set(["SPELL_JINXBITE", "SPELL_RENDING_BLADE"]);
/** How far spells go that Crawl gives no range, or one step. */
const REACH: Record<string, number> = { SPELL_FOXFIRE: 5, SPELL_OLGREBS_TOXIC_RADIANCE: 5 };
const HEALING = ["POT_HEAL_WOUNDS", "POT_CURING"];
/** What it drinks when a fight is hard, and what it reads when it is quiet. */
const FOR_MIGHT = ["POT_HASTE", "POT_MIGHT", "POT_BERSERK_RAGE"], FOR_WITS = ["POT_HASTE", "POT_BRILLIANCE"];
const IMPROVE = ["SCR_ENCHANT_WEAPON", "SCR_BRAND_WEAPON", "SCR_ENCHANT_ARMOUR", "SCR_ACQUIREMENT"];
const DEVICES = ["MISC_BOX_OF_BEASTS", "MISC_SACK_OF_SPIDERS", "MISC_LIGHTNING_ROD", "MISC_TIN_OF_TREMORSTONES", "MISC_CONDENSER_VANE"];

/** Gods it can live with, the best first. The others ask for choices, or for company it would lose. */
const GODS_OF_WAR = ["Trog", "Okawaru", "Makhleb", "the Shining One", "Wu Jian", "Uskayaw", "Elyvilon", "Hepliaklqana"];
const GODS_OF_MAGIC = ["Vehumet", "Sif Muna", "Kikubaaqudgha", "Makhleb", "Hepliaklqana", "Elyvilon"];

/** When to use a power: `at` how far the enemy may be; only if it is a hard fight; only with less than this of its health or magic. */
interface When { at?: number; hard?: 1; hp?: number; mp?: number }
const POWERS: Record<string, When> = {
  INV_ELYVILON_HEAL_SELF: { hp: 0.5 }, INV_ZIN_VITALISATION: { hp: 0.5 }, INV_TROG_HAND: { hp: 0.6 }, INV_TSO_DIVINE_SHIELD: { hp: 0.7 }, INV_RU_DRAW_OUT_POWER: { hp: 0.4 },
  INV_SIF_MUNA_CHANNEL: { mp: 0.35 }, ABIL_ENKINDLE: { at: 6, hard: 1 },
  INV_TROG_BROTHERS_IN_ARMS: { hard: 1 }, INV_TSO_DIVINE_WARRIOR: { hard: 1 }, INV_MAKHLEB_LESSER_SERVANT: { hard: 1 }, INV_MAKHLEB_VESSEL_OF_SLAUGHTER: { hard: 1, at: 3 }, INV_OKAWARU_HEROISM: { hard: 1 }, INV_OKAWARU_FINESSE: { hard: 1, at: 3 },
  INV_ELYVILON_DIVINE_VIGOUR: { hard: 1, hp: 0.6 }, INV_KIKU_SIGN_OF_RUIN: { hard: 1 }, INV_WU_JIAN_SERPENTS_LASH: { hard: 1, at: 2.5 }, INV_WU_JIAN_HEAVENLY_STORM: { hard: 1, at: 3 }, INV_HEP_IDEALISE: { hard: 1 },
  INV_IGNIS_FIERY_ARMOUR: { hard: 1 }, INV_IGNIS_FOXFIRE_SWARM: { hard: 1 }, INV_YRED_LIGHT_THE_TORCH: { at: 6 }, INV_YRED_HURL_TORCHLIGHT: { at: 7 }, INV_ZIN_RECITE: { hard: 1, at: 5 },
  INV_MAKHLEB_MINOR_DESTRUCTION: { at: 7 }, INV_TSO_CLEANSING_FLAME: { at: 2.4 }, INV_USKAYAW_STOMP: { at: 1.8 }, INV_BEOGH_SMITE: { at: 7 },
  ABIL_HURL_DAMNATION: { at: 7 }, ABIL_WORD_OF_CHAOS: { hard: 1, at: 6 },
};

type Use = "strike" | "hex" | "summon" | "buff";
function useOf(s: SpellDef): Use | undefined {
  if (NOT.has(s.id)) return undefined;
  if (BUFFS.has(s.id)) return "buff";
  if (s.flags.some((f) => f === "helpful" || f === "selfench" || f === "escape")) return undefined;
  if (s.schools.includes("summoning") || s.schools.includes("forgecraft") && /^(Forge|Clockwork)/.test(s.name)) return "summon";
  if (s.flags.includes("WL_check")) return "hex";
  return s.maxRange > 0 || REACH[s.id] ? "strike" : undefined;
}
const reachOf = (s: SpellDef) => REACH[s.id] ?? Math.max(1.6, s.maxRange);

/** Whether somebody's own spells matter more to them than their weapon. */
export function mageOf(p: Player): boolean {
  const arms = p.skill(p.weaponSkill());
  return p.job.category === "Mage" || p.spells.some((s) => DATA.spells[s]?.schools.some((x) => { const k = schoolSkill(x); return !!k && p.skill(k) > arms + 2; }));
}

/** A scroll that makes something of somebody's own better. */
function improvesFor(p: Player, it: Item): boolean {
  const { weapon, body } = p.equip, plain = (i?: Item) => !!i && !i.art;
  switch (it.sub) {
    case "SCR_ENCHANT_WEAPON": return weapon?.cls === "weapon" && plain(weapon) && weapon.plus < 9;
    case "SCR_BRAND_WEAPON": return weapon?.cls === "weapon" && plain(weapon) && (!weapon.brand || weapon.brand === "SPWPN_NORMAL");
    case "SCR_ENCHANT_ARMOUR": return !!body && plain(body) && canEnchantArmour(p, body);
    default: return IMPROVE.includes(it.sub);
  }
}

/** Whether somebody would be better off with this. `offered`: given to them, or for sale. */
export function betterFor(p: Player, it: Item, offered: boolean, mage = mageOf(p)): boolean {
  const E = p.equip, keep = (o?: Item) => !!o && (!!o.cursed || isFragile(o));
  const has = p.inventory.find((i) => i.sub === it.sub)?.quantity ?? 0;
  if (it.cls === "potion") {
    if (!mutCanDrink(p) || has >= 4) return false;
    if (HEALING.includes(it.sub)) return mutLevel(p, "MUT_NO_POTION_HEAL") < 2;
    return it.sub === "POT_MAGIC" ? p.spells.length > 0 : (mage ? FOR_WITS : FOR_MIGHT).includes(it.sub) || offered && it.sub === "POT_EXPERIENCE";
  }
  if (it.cls === "scroll") return mutCanRead(p) && has < 3 && (it.sub === "SCR_FEAR" || it.sub === "SCR_FOG" || offered && improvesFor(p, it));
  if (it.cls === "wand") return !has && it.sub !== "WAND_DIGGING" && (it.charges ?? 0) > 0 && !mutLevel(p, "MUT_NO_ARTIFICE");
  if (it.cls === "misc") return !has && DEVICES.includes(it.sub) && !mutLevel(p, "MUT_NO_ARTIFICE") && !(p.god === "Okawaru" && /BEASTS|SPIDERS/.test(it.sub));
  if (it.cls === "staff") {
    const w = E.weapon, art = skillKey(DATA.items.staves[it.sub]?.skill ?? "");
    return mage && w?.cls !== "staff" && !keep(w) && acquirable(p, it) && !E.offhand && p.spells.some((s) => DATA.spells[s]?.schools.some((x) => schoolSkill(x) === art));
  }
  if (it.cls === "book") return offered && mage && acquirable(p, it) && !!it.spells?.some((s) => DATA.spells[s] && useOf(DATA.spells[s]));
  if (it.plus < 0 || isFragile(it) || !["weapon", "armour", "jewellery"].includes(it.cls) || !acquirable(p, it)) return false;
  if (it.cls === "jewellery") return DATA.items.jewellery[it.sub]?.kind === "amulet" ? !E.amulet : !E.ring1 || !E.ring2;
  if (it.cls === "weapon") {
    const w = E.weapon, skill = skillKey(DATA.items.weapons[it.sub].skill);
    if (keep(w) || skill !== p.weaponSkill() || it.brand === "SPWPN_DISTORTION") return false;
    if (w?.cls !== "weapon") return !w && !mage;
    if (p.isTwoHanded(it.sub) && E.offhand && E.offhand.sub !== "ARM_ORB") return false;
    const worth = (i: Item) => { const x = DATA.items.weapons[i.sub]; return (x.dam + i.plus + (i.art ? 2 : 0)) / Math.max(x.speed / 2, x.speed - p.skill(skill as Skill) / 2) * (i.brand ? 1.25 : 1); };
    return worth(it) > worth(w) * 1.04;
  }
  const slot = slotForArmour(it.sub), def = DATA.items.armour[it.sub], old = slot && E[slot];
  if (!slot || !def || keep(old)) return false;
  if (slot === "offhand" && (it.sub === "ARM_ORB" || mage || old?.cls === "weapon" || E.weapon?.cls === "weapon" && p.isTwoHanded(E.weapon.sub))) return false;
  if (slot === "body" && -def.ev / 10 > (p.spells.length ? 4 : p.str() * 0.9)) return false;
  const worth = (i?: Item) => (i ? (DATA.items.armour[i.sub]?.ac ?? 0) + i.plus + (i.brand ? 1 : 0) + (i.art ? 2 : 0) : -1);
  return worth(it) > worth(old);
}

export class Bot {
  private explore: AutoExplore;
  private leader?: Game;
  private foe?: Monster;
  /** Until when to leave somebody alone, or a thing, a spell and the like: by number or name. */
  private not = new Map<number | string, number>();
  private last?: { id: string; mp: number };
  private foughtAt = -99;
  private lostAt = -99;
  private aloneAt?: number;
  private askAt = 0;
  private choreAt = 0;
  private level = "";
  private saw = new Map<number, number>();
  private fetch?: { uid: number; x: number; y: number; until: number; ordered?: boolean };
  /** Something to see to: it goes to (x, y), turns to (ax, ay) and does it. `do` returns whether there is more. */
  private errand?: { x: number; y: number; ax: number; ay: number; until: number; do: () => boolean };
  /** Missiles of its own, which it picks up again. */
  private ammo = new Set<string>();
  private wish = 0;
  /** What it was told to fetch, and to put on then. */
  private todo: { uid: number; equip?: boolean; by: Game; until: number }[] = [];
  /** What it was told to put on, or to get rid of, from what it carries. */
  private chores: { k: "equip" | "drop"; uid: number; by: Game }[] = [];
  /** Things to bring somebody. */
  private deliver?: { to: Game; uids: number[]; until: number };
  /** What it was told to keep, and what it is not to put on again by itself. */
  private keep = new Set<number>();
  private benched = new Set<number>();
  /** What it gave away, not to take back. */
  private gave = new Set<number>();
  /** Told to stay where it is. */
  stay = false;
  private gaze = 0;
  private gazeAt = 0;

  /** `id`: what the room calls it. */
  constructor(readonly g: Game, readonly id: string) {
    this.explore = new AutoExplore(g);
    this.explore.leader = (uid) => this.where(uid);
    this.explore.onStop = () => { this.lostAt = g.time; };
    // Nobody is there to be asked.
    g.hooks.choose = (_title, opts, cb) => cb(opts.length ? pick(opts).value : undefined);
    g.hooks.askTarget = (kind, scroll) => {
      g.reading = undefined;
      if (kind !== "acquirement") { applyReadTarget(g, kind, undefined); return; }
      const offer = acquirementOffer(g.player), best = offer.find((i) => i.cls !== "gold" && this.better(i, true)) ?? offer[offer.length - 1];
      if (!scroll || !this.do({ k: "acquire", scroll: scroll.uid, choice: best.uid })) return;
      // It knows what it wished for.
      best.dropped = true;
      this.wish = best.uid;
    };
    g.hooks.openShop = g.hooks.openAltar = undefined;
    for (const i of g.player.inventory) if (i.cls === "missile") this.ammo.add(i.sub);
  }

  /** What it came with goes with it. */
  static pack(p: Player): void { for (const i of p.inventory) i.kit = true; }

  private where(uid: number): Leader | undefined {
    const g = this.g, o = g.world.games.find((x) => x.player.uid === uid && !x.over);
    // Everybody has an Abyss of their own.
    return o && { uid, name: o.player.playerName, level: o.level === g.level ? g.level.key : `${o.level.key}'`, x: tileX(o.player), y: tileY(o.player) };
  }

  /** Whether it picks this up when it walks over it. */
  wants(it: Item): boolean { return it.uid === this.fetch?.uid || it.cls === "missile" && !it.dropped && this.ammo.has(it.sub); }

  /** Somebody tells it what to do. It sees to it in its own time, in its own view. */
  order(o: Order): void {
    const t = this.g.time;
    switch (o.k) {
      case "take":
        for (const uid of o.uids) if (!this.todo.some((x) => x.uid === uid)) this.todo.push({ uid, equip: o.equip, by: o.by, until: t + 45 });
        for (const uid of o.uids) this.gave.delete(uid);
        break;
      case "equip": if (this.g.player.inventory.some((i) => i.uid === o.uid)) this.chores.push({ k: "equip", uid: o.uid, by: o.by }); else this.order({ k: "take", uids: [o.uid], equip: true, by: o.by }); break;
      case "drop": for (const uid of o.uids) this.chores.push({ k: "drop", uid, by: o.by }); break;
      case "give": this.deliver = { to: o.by, uids: o.uids, until: t + 25 }; this.stay = false; break;
      case "stay": this.stay = true; this.explore.stop(); this.errand = undefined; break;
      case "follow": this.stay = false; this.errand = this.fetch = undefined; this.todo = []; this.lostAt = -99; this.leader = o.by.over ? this.leader : o.by; break;
    }
  }

  /** What it is busy with that it was told, for whoever asks. */
  get busy(): boolean { return !!this.todo.length || !!this.chores.length || !!this.deliver; }

  /** Lets somebody know, in their own view. */
  private tell(by: Game, text: (name: string) => string, colour = "yellow"): void {
    if (by.over) return;
    const name = this.g.player.playerName;
    by.world.run(by, () => by.msg(text(name), colour));
  }

  /** Where it last moved off from, and when. */
  private stood = { x: 0, y: 0, at: 0 };
  /** Seconds it has stood about in one place. */
  stillFor(): number { return this.g.time - this.stood.at; }
  /** Seconds since it last had something to fight. */
  calmFor(): number { return this.g.time - Math.max(0, this.foughtAt); }

  /** Each step, in its own view. */
  update(dt: number): void {
    const g = this.g, now = g.time, me = g.player;
    if (Math.hypot(me.px - this.stood.x, me.py - this.stood.y) > 1.5 || now < this.stood.at) this.stood = { x: me.px, y: me.py, at: now };
    if (g.over) { this.forget(); return; }
    if (this.level !== g.level.key) { this.level = g.level.key; this.forget(); }
    this.choose();
    const foes = g.visibleHostiles().filter((m) => this.worth(m));
    if (foes.length) {
      this.foughtAt = now;
      this.fetch = this.errand = undefined;
      this.fight(foes, dt);
      return;
    }
    this.foe = undefined;
    if (g.recall || g.casting) return;
    if (this.chores.length && this.ready() && !g.sitting) { this.told(); return; }
    if (this.deliver) { this.hand(dt); return; }
    if (now - this.foughtAt > 2 && now > this.choreAt && !g.sitting) { this.choreAt = now + 1; if (this.ready() && this.chore()) return; }
    if (!this.fetch && this.todo.length) this.next();
    if (this.fetch) this.collect(dt);
    else if (this.errand) this.see(dt);
    else if (this.stay && this.leader?.level === g.level) { this.explore.stop(); this.lookAbout(dt); }
    else { this.stay = false; this.follow(dt); }
  }

  private forget(): void {
    this.saw.clear();
    this.fetch = this.foe = this.errand = this.deliver = undefined;
    this.todo = [];
    this.stay = false;
    this.not.clear();
  }

  /** The next thing it was told to fetch. */
  private next(): void {
    const g = this.g, t = this.todo[0], there = g.level.items.find((i) => i.item.uid === t.uid);
    if (!there || g.time > t.until) {
      this.todo.shift();
      const had = this.g.player.inventory.find((i) => i.uid === t.uid);
      if (had && t.equip) this.chores.push({ k: "equip", uid: t.uid, by: t.by });
      else if (!had && there) this.tell(t.by, (n) => `${n} couldn't get to ${itemName(there.item, { article: true })}.`, "lightred");
      return;
    }
    this.fetch = { uid: t.uid, x: there.x, y: there.y, until: g.time + 15, ordered: true };
  }

  /** Puts on or gets rid of what it was told to. */
  private told(): void {
    const g = this.g, p = g.player, c = this.chores.shift()!, it = p.inventory.find((i) => i.uid === c.uid);
    if (!it) return;
    if (c.k === "drop") { this.keep.delete(it.uid); this.gave.add(it.uid); this.do({ k: "drop", item: it.uid }); return; }
    if (p.isEquipped(it)) return;
    const was = Object.values(p.equip).filter((o): o is Item => !!o);
    if (!["weapon", "armour", "jewellery", "staff"].includes(it.cls)) { this.tell(c.by, (n) => `${n} can't put on ${itemName(it, { article: true })}.`, "lightred"); return; }
    this.do({ k: "equip", item: it.uid });
    if (!p.isEquipped(it)) { this.tell(c.by, (n) => `${n} can't use ${itemName(it, { article: true })}.`, "lightred"); return; }
    this.keep.add(it.uid);
    this.benched.delete(it.uid);
    // What it took off was its own choice; this one is somebody else's.
    for (const o of was) if (!p.isEquipped(o)) { this.benched.add(o.uid); this.keep.add(o.uid); }
  }

  /** Brings somebody what they asked for. */
  private hand(dt: number): void {
    const g = this.g, p = g.player, d = this.deliver!, to = d.to.player;
    const near = d.to.level === g.level && distance(to, p) < 1.8;
    if (!near && g.time < d.until && d.to.level === g.level && !d.to.over && this.explore.goTo(tileX(to), tileY(to), dt)) return;
    if (!this.ready()) return;
    const it = p.inventory.find((i) => d.uids.includes(i.uid));
    if (it) {
      d.uids = d.uids.filter((u) => u !== it.uid);
      this.keep.delete(it.uid);
      this.gave.add(it.uid);
      this.do({ k: "drop", item: it.uid });
      if (d.uids.length) return;
    }
    this.deliver = undefined;
    if (near) this.turn(Math.atan2(p.px - to.px, p.py - to.py), 1);
  }

  // ------------------------------------------------------------------ company

  /** Somebody to stay with: the same person, for as long as they are there. */
  private choose(): void {
    const g = this.g, people = g.world.games.filter((o) => !o.bot && !o.over), was = this.leader;
    if (was && people.includes(was) && (was.level === g.level || this.explore.active || !people.some((o) => o.level === g.level))) return;
    const far = (o: Game) => (o.level === g.level ? distance(o.player, g.player) : 1000);
    this.leader = people.sort((a, b) => far(a) - far(b))[0];
    if (this.leader === was) return;
    this.explore.stop();
    this.lostAt = -99;
  }

  private follow(dt: number): void {
    const g = this.g, p = g.player, now = g.time, to = this.leader, ex = this.explore;
    if (!to) { ex.stop(); this.lookAbout(dt); return; }
    // There is no going after them, or no way back.
    if (to.level !== g.level && (PRIVATE.includes(to.level.branch) || PRIVATE.includes(g.level.branch))) {
      ex.stop();
      this.aloneAt ??= now;
      if (!PRIVATE.includes(to.level.branch) && now - this.aloneAt > LOST_SECS) {
        this.aloneAt = undefined;
        g.enterLevel(to.level.branch, to.level.depth, { kind: "ally", x: tileX(to.player), y: tileY(to.player) });
      } else this.lookAbout(dt);
      return;
    }
    this.aloneAt = undefined;
    if (!ex.active && to.level === g.level && now - this.lostAt > 8) ex.follow(to.player.uid, true);
    if (ex.active) {
      const x = p.px, y = p.py;
      ex.update(dt);
      if (ex.active && x === p.px && y === p.py && !g.sitting) this.lookAbout(dt);
      return;
    }
    // Lost them: by magic then. Unless they are above, where the stairs lead: those it climbs.
    if (now < this.askAt) return;
    this.askAt = now + 1.5;
    if (g.sitting) { standUp(g); return; }
    if (to.level !== g.level && absDepth(g.level.branch, g.level.depth) > absDepth(to.level.branch, to.level.depth)) {
      const f = g.level.get(tileX(p), tileY(p));
      if (f === F.STAIRS_UP || f === F.BRANCH_UP) { g.useStairs(); return; }
      ex.start("up");
      // It doesn't know the way up yet: it looks for one.
      if (!ex.active) ex.start();
      return;
    }
    startRecall(g, to.player.uid);
  }

  /** Looks at somebody for a while, if it has nothing else to do. */
  heed(a: { px: number; py: number }): void {
    const p = this.g.player;
    this.gaze = Math.atan2(p.px - a.px, p.py - a.py);
    this.gazeAt = this.g.time + 4;
  }

  /** Standing about: not in each other's way, and with an eye on the surroundings. */
  private lookAbout(dt: number): void {
    const g = this.g, p = g.player, l = g.level;
    const close = g.sitting ? undefined : l.monsters.find((m) => m.avatarOf && m.alive() && distance(m, p) < 0.8);
    // Of two bots only one goes, so that they don't dance.
    if (close && (!close.avatarOf!.bot || close.uid < p.uid)) {
      const a = distance(close, p) > 0.05 ? Math.atan2(p.py - close.py, p.px - close.px) : p.uid, dx = Math.cos(a), dy = Math.sin(a);
      const x = Math.floor(p.px + dx * 0.5), y = Math.floor(p.py + dy * 0.5);
      if (!g.playerBlockedBy(l.get(x, y)) && !l.traps.has(l.idx(x, y))) g.movePlayer(dx * 0.6, dy * 0.6, dt);
    }
    if (g.time > this.gazeAt) { this.gazeAt = g.time + 2 + Math.random() * 5; this.gaze = (this.leader?.player.yaw ?? p.yaw) + (Math.random() - 0.5) * 2.4; }
    this.turn(this.gaze, dt * 2.5);
  }

  // ------------------------------------------------------------------ fighting

  private worth(m: Monster): boolean {
    const g = this.g, d = distance(m, g.player), l = this.leader;
    if (!m.alive() || d > 9) return false;
    if (d < 1.8) return true;
    if (!this.rested(m.uid)) return false;
    // What can't come after you is only dangerous if you go there.
    if (m.stationary() && m.hp >= m.maxHp) return false;
    if (hasStatus(m, "afraid") && d > 5) return false;
    return d < CLOSE || !l || l.level !== g.level || distance(m, l.player) < BEAT;
  }

  private ready(): boolean { return this.g.player.attackCooldown <= 0.001 && !this.g.casting && this.g.canAct(); }
  private do(c: Cmd): boolean { return runCommand(this.g, c); }
  private rested(what: number | string): boolean { return (this.not.get(what) ?? 0) <= this.g.time; }
  private spare(what: number | string, secs: number): true { this.not.set(what, this.g.time + secs); return true; }

  /** Towards a direction. Returns whether it is about there. */
  private turn(yaw: number, k: number): boolean {
    const g = this.g, p = g.player, diff = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    p.yaw += diff * Math.min(1, k);
    g.updateAim(p.yaw);
    return Math.abs(diff) < 0.3;
  }

  private fight(foes: Monster[], dt: number): void {
    const g = this.g, p = g.player, far = (m: Actor) => distance(m, p) - (m === this.foe ? 1 : 0);
    const t = this.foe = foes.sort((a, b) => far(a) - far(b))[0], d = distance(t, p);
    // Gets up.
    if (g.sitting) { g.canAct(); return; }
    const faces = this.turn(Math.atan2(p.px - t.px, p.py - t.py), dt * 10);
    // A ray goes on for as long as you keep still.
    if (g.ongoing.some((o) => o.owner === p && o.channel)) return;
    const hurt = p.hp / p.maxHp, w = p.equip.weapon, shoots = w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS";
    if (this.ready()) {
      if (hurt < 0.4 && this.save(hurt)) return;
      if (faces && (this.special(t, d, foes, hurt) || this.cast(t, d) || this.fling(t, d, hurt, shoots))) return;
    }
    // Badly hurt: to the others, unless they are here anyway.
    const l = this.leader;
    if (hurt < 0.3 && l?.level === g.level && distance(l.player, p) > 3 && !hasStatus(p, "berserk") && this.explore.goTo(tileX(l.player), tileY(l.player), dt)) return;
    const bolts = this.mage() ? this.spells().filter((s) => useOf(s) === "strike").map(reachOf) : [];
    const arm = w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_POLEARMS" ? 2.4 : 1.45;
    const reach = shoots ? 7 : Math.max(arm, ...bolts.map((r) => r - 0.4));
    if (d > reach) { if (!this.explore.goTo(t.tx, t.ty, dt)) this.spare(t.uid, 6); return; }
    if (faces && (shoots || d <= arm) && this.ready()) this.do({ k: "attack" });
  }

  /** In danger: something to drink or read. */
  private save(hurt: number): boolean {
    const p = this.g.player, has = (sub: string) => p.inventory.find((i) => i.sub === sub);
    const drink = mutCanDrink(p) && mutLevel(p, "MUT_NO_POTION_HEAL") < 2 ? HEALING.map(has).find((i) => i) : undefined;
    if (drink) return this.do({ k: "quaff", item: drink.uid });
    if (hurt > 0.3 || hasStatus(p, "berserk") || hasStatus(p, "confused")) return false;
    const scroll = has("SCR_FEAR") ?? has("SCR_FOG");
    return !!scroll && this.rested("scroll") && this.spare("scroll", 8) && this.do({ k: "read", item: scroll.uid });
  }

  /** What only some can do: breathe fire, go berserk, change shape. */
  private special(t: Monster, d: number, foes: Monster[], hurt: number): boolean {
    const p = this.g.player, hard = foes.length > 2 || t.hd() >= p.xl || hurt < 0.6;
    const can = (id: string) => !!ABILITY_BY_ID.get(id)?.has(p) && !p.abilityCd.has(id) && this.rested(id);
    const go = (id: string, secs: number) => this.spare(id, secs) && this.do({ k: "ability", id });
    if (d < 2.5 && hard && !hasStatus(p, "berserk") && !hasStatus(p, "exhausted") && can("INV_TROG_BERSERK")) return go("INV_TROG_BERSERK", 20);
    if (this.boost(d, hard) || this.power(d, hard, hurt)) return true;
    const breath = d < 5 ? playerAbilities(p).find((a) => (a.id.endsWith("_BREATH") || a.id === "ABIL_SPIT_POISON") && can(a.id)) : undefined;
    if (breath) return go(breath.id, 5);
    // A shapeshifter fights in the strongest form it has the skill for.
    const shape = p.job.id === "JOB_SHAPESHIFTER" && !p.equip.talisman && this.rested("shape") ? this.talisman() : undefined;
    return !!shape && this.spare("shape", 20) && this.do({ k: "equip", item: shape.uid });
  }

  /** The talisman with the strongest form it has the skill for. */
  private talisman(): Item | undefined {
    const p = this.g.player, sk = p.skill("shapeshifting");
    return p.inventory.filter((i) => i.cls === "talisman" && (formForTalisman(i.sub)?.skill?.min ?? 99) <= sk + 1)
      .sort((a, b) => (formForTalisman(b.sub)?.skill?.min ?? 0) - (formForTalisman(a.sub)?.skill?.min ?? 0))[0];
  }

  /** What its god or its blood lets it do. */
  private power(d: number, hard: boolean, hurt: number): boolean {
    const p = this.g.player, magic = p.maxMp ? p.mp / p.maxMp : 1;
    if (hasStatus(p, "silenced") || hasStatus(p, "confused")) return false;
    const a = playerAbilities(p).find((x) => {
      const w = POWERS[x.id];
      return w && !p.abilityCd.has(x.id) && this.rested(x.id) && p.faith.piety >= (x.piety ?? 0) && p.mp >= (x.mp ?? 0)
        && d <= (w.at ?? 8) && (!w.hard || hard) && hurt < (w.hp ?? 9) && magic < (w.mp ?? 9);
    });
    // Once it has done nothing, it is no use trying again at once.
    return !!a && this.spare(a.id, 10) && this.do({ k: "ability", id: a.id });
  }

  /** A hard fight: something to drink for it, or magic when there is none left. */
  private boost(d: number, hard: boolean): boolean {
    const p = this.g.player;
    if (!mutCanDrink(p) || !this.rested("boost")) return false;
    const it = p.spells.length && p.maxMp && p.mp < p.maxMp * 0.25 && !hasStatus(p, "berserk") ? p.inventory.find((i) => i.sub === "POT_MAGIC") : undefined;
    const more = it ?? (hard && d < 5 && !hasStatus(p, "berserk") && !hasStatus(p, "hasted") && !hasStatus(p, "might")
      ? p.inventory.find((i) => (this.mage() ? FOR_WITS : FOR_MIGHT).includes(i.sub) && !(i.sub === "POT_BERSERK_RAGE" && hasStatus(p, "exhausted"))) : undefined);
    return !!more && this.spare("boost", 25) && this.do({ k: "quaff", item: more.uid });
  }

  // ------------------------------------------------------------------ magic

  private mage(): boolean { return mageOf(this.g.player); }

  /** What it could cast now. */
  private spells(): SpellDef[] {
    const p = this.g.player, blood = mutLevel(p, "MUT_HP_CASTING") > 0;
    if (hasStatus(p, "silenced") || hasStatus(p, "berserk") || p.hasFlag("nospell") || blood && p.hp < p.maxHp * 0.5) return [];
    return p.spells.map((s) => DATA.spells[s]).filter((s) => s && (blood || p.mp >= s.level) && useOf(s) && this.rested(s.id) && spellFailure(p, s.id) < 45);
  }

  private cast(t: Monster, d: number): boolean {
    const g = this.g, p = g.player, last = this.last;
    // It cost nothing: so it did nothing.
    if (last) { this.last = undefined; if (p.maxMp && p.mp >= last.mp) this.spare(last.id, 8); }
    const own = g.level.monsters.filter((m) => m.lord === p && !m.avatarOf).length;
    const can = this.spells().sort((a, b) => b.level - a.level), use = (u: Use) => can.find((s) => useOf(s) === u && (u === "summon" || u === "buff" || d <= reachOf(s)));
    const s = (own < 3 ? use("summon") : undefined) ?? (d < 4 ? use("buff") : undefined) ?? (t.hp > t.maxHp * 0.5 ? use("hex") : undefined) ?? (d > 2 || this.mage() || Math.random() < 0.3 ? use("strike") : undefined);
    if (!s) return false;
    const u = useOf(s);
    if (u !== "strike") this.spare(s.id, u === "hex" ? 8 : u === "buff" ? 25 : 5);
    this.last = { id: s.id, mp: p.mp };
    return this.do({ k: "cast", spell: s.id });
  }

  /** Throw something, or use a wand. */
  private fling(t: Monster, d: number, hurt: number, shoots: boolean): boolean {
    const p = this.g.player;
    const wand = d < 6 && (t.hd() >= p.xl || hurt < 0.6) && this.rested("wand") && !mutLevel(p, "MUT_NO_ARTIFICE") ? p.inventory.find((i) => i.cls === "wand" && i.sub !== "WAND_DIGGING" && (i.charges ?? 0) > 0) : undefined;
    if (wand) return this.spare("wand", 3) && this.do({ k: "evoke", item: wand.uid });
    const box = d < 6 && (t.hd() >= p.xl || hurt < 0.6) && this.rested("device") && !mutLevel(p, "MUT_NO_ARTIFICE") ? p.inventory.find((i) => DEVICES.includes(i.sub) && (i.charges ?? 0) > 0) : undefined;
    if (box) return this.spare("device", 8) && this.do({ k: "evoke", item: box.uid });
    if (shoots || d < 2 || d > 7 || mutLevel(p, "MUT_NO_GRASPING") || !this.rested("throw")) return false;
    const m = p.inventory.find((i) => i.cls === "missile");
    if (!m) return false;
    this.ammo.add(m.sub);
    if (m.sub === "MI_THROWING_NET") this.spare("throw", 6);
    return this.do({ k: "throw", item: m.uid });
  }

  // ------------------------------------------------------------------ belongings

  /** Whether it would be better off with this. `offered`: given to it, or for sale. */
  private better(it: Item, offered = !!it.dropped): boolean { return betterFor(this.g.player, it, offered, this.mage()); }

  /** Something rare that somebody here would want themselves. What they put down they don't. */
  private theirs(it: Item): boolean {
    const g = this.g;
    return !it.dropped && isRare(it) && g.world.games.some((o) => !o.bot && !o.over && o.level === g.level && betterFor(o.player, it, false));
  }

  /** A scroll that makes something of its own better. */
  private improves(it: Item): boolean { return improvesFor(this.g.player, it); }

  /** One thing to see to while it is quiet. Returns whether there was one that takes time. */
  private chore(): boolean {
    const g = this.g, p = g.player, l = g.level;
    for (const it of p.inventory) {
      if (it.cls === "book") return this.do({ k: "read", item: it.uid });
      if (it.sub === "POT_EXPERIENCE" && mutCanDrink(p)) return this.do({ k: "quaff", item: it.uid });
      if (it.cls === "scroll" && this.improves(it) && mutCanRead(p) && this.rested("scroll") && !hasStatus(p, "confused") && !hasStatus(p, "berserk")) return this.spare("scroll", 3) && this.do({ k: "read", item: it.uid });
      if (p.isEquipped(it) || !["weapon", "armour", "jewellery", "staff"].includes(it.cls)) continue;
      if (this.rested(`i${it.uid}`) && !this.benched.has(it.uid) && this.better(it)) return this.spare(`i${it.uid}`, 60) && this.do({ k: "equip", item: it.uid });
      // Somebody else may have a use for it.
      if (!it.kit && !this.keep.has(it.uid)) { this.gave.add(it.uid); return this.do({ k: "drop", item: it.uid }); }
    }
    const learn = this.mage() && p.spells.length < 21 ? [...p.library].map((s) => DATA.spells[s]).filter((s) => s && !p.spells.includes(s.id) && useOf(s) && p.spellLevelsFree() >= s.level && spellFailure(p, s.id) < 35).sort((a, b) => b.level - a.level)[0] : undefined;
    if (learn) return this.do({ k: "memorise", spell: learn.id });
    if (this.nurse()) return true;
    if (this.fetch || this.errand || this.todo.length) return false;
    if (p.inventory.length >= 45) return false;
    // What it can use comes first, then its own business.
    for (const { item, x, y } of l.items) {
      if (Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py) > REACH_ITEMS || !l.explored[l.idx(x, y)] || this.gave.has(item.uid) || !this.rested(`i${item.uid}`) || !this.better(item) || this.theirs(item)) continue;
      const since = this.saw.get(item.uid) ?? g.time;
      this.saw.set(item.uid, since);
      if (!item.dropped && g.time - since < GRAB) continue;
      if (this.stay && Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py) > 2) continue;
      this.fetch = { uid: item.uid, x, y, until: g.time + 10 };
      return false;
    }
    if (!this.stay) this.choreErrand();
    return false;
  }

  private collect(dt: number): void {
    const g = this.g, p = g.player, f = this.fetch!, there = g.level.items.find((i) => i.item.uid === f.uid);
    const here = tileX(p) === f.x && tileY(p) === f.y;
    if (there && here) {
      const given = there.item.dropped && f.uid !== this.wish && !f.ordered, cls = there.item.cls;
      if (g.pickUpFloorItem(there) && !f.ordered && (given || ["weapon", "armour", "jewellery", "staff"].includes(cls))) botTalk(g, given ? "mateThanks" : "mateGear");
    }
    if (there && !here && g.time < f.until && this.explore.goTo(f.x, f.y, dt)) return;
    const got = p.inventory.some((i) => i.uid === f.uid);
    this.fetch = undefined;
    if (f.ordered) {
      const t = this.todo.find((x) => x.uid === f.uid);
      if (!t) return;
      if (got) {
        this.todo = this.todo.filter((x) => x !== t);
        this.keep.add(f.uid);
        if (t.equip) this.chores.push({ k: "equip", uid: f.uid, by: t.by });
      } else t.until = 0;
      return;
    }
    // Not again and again, if it didn't work.
    if (!got) this.spare(`i${f.uid}`, 60);
  }

  // ------------------------------------------------------------------ errands

  /** Elyvilon's: somebody else is hurt. */
  private nurse(): boolean {
    const g = this.g, p = g.player, id = "INV_ELYVILON_HEAL_OTHER", a = ABILITY_BY_ID.get(id);
    if (!a?.has(p) || p.abilityCd.has(id) || !this.rested(id) || p.faith.piety < (a.piety ?? 0)) return false;
    const m = g.level.monsters.find((o) => o.avatarOf && o.alive() && o.hp < o.maxHp * 0.5 && distance(o, p) < 6 && g.level.los(tileX(p), tileY(p), o.tx, o.ty));
    if (!m || !this.turn(Math.atan2(p.px - m.px, p.py - m.py), 1)) return false;
    return this.spare(id, 8) && this.do({ k: "ability", id });
  }

  /** Looks for something nearby to see to. */
  private choreErrand(): boolean {
    const g = this.g, p = g.player, l = g.level, to = this.leader;
    if (!to || to.level !== l || g.sitting || p.hp < p.maxHp * 0.5 || to.player.hp < to.player.maxHp * 0.3 || !this.rested("errand") || to.recall) return false;
    const R = 8, cx = tileX(p), cy = tileY(p);
    let best: { x: number; y: number; rank: number; go: () => boolean } | undefined;
    const offer = (x: number, y: number, rank: number, go: () => boolean) => { if (!best || rank > best.rank) best = { x, y, rank, go }; };
    for (let y = Math.max(1, cy - R); y <= Math.min(l.h - 2, cy + R); y++) for (let x = Math.max(1, cx - R); x <= Math.min(l.w - 2, cx + R); x++) {
      const i = l.idx(x, y), f = l.feat[i];
      if (f !== F.ALTAR && f !== F.SHOP && f !== F.FOUNTAIN || !l.explored[i] || !this.rested(`f${i}`) || Math.hypot(x + 0.5 - to.player.px, y + 0.5 - to.player.py) > LEASH) continue;
      if (f === F.ALTAR) {
        const god = l.altars.get(i) ?? "", rank = this.faith(god);
        if (p.god === god) offer(x, y, 2, () => { g.kneelAt(x, y); g.vfx("divine", p.px, p.py, 0xffffff, 0.5); botTalk(g, "mateKneel"); return false; });
        else if (rank > 0) offer(x, y, 10 + rank, () => { if (this.do({ k: "join", god })) botTalk(g, "matePray"); return false; });
      } else if (f === F.SHOP) {
        if (this.first(`s${i}`) && this.wares(x, y).length) offer(x, y, 5, () => {
          const it = this.wares(x, y)[0];
          if (!it || !this.do({ k: "buy", x, y, item: it.uid })) return false;
          botTalk(g, "mateBuy");
          return true;
        });
      } else if (this.rested("thirst") && Math.random() < 0.05) offer(x, y, 1, () => { this.spare("thirst", 600); g.interact(); botTalk(g, "mateDrink"); return false; });
    }
    for (const c of l.chests ?? []) {
      const i = l.idx(c.x, c.y);
      // A grand chest is left for the people: it takes a key.
      if (c.open || c.grand || !l.explored[i] || Math.hypot(c.x + 0.5 - p.px, c.y + 0.5 - p.py) > R || Math.hypot(c.x + 0.5 - to.player.px, c.y + 0.5 - to.player.py) > LEASH || !this.rested(`f${i}`) || !this.first(`c${i}`, 12)) continue;
      offer(c.x, c.y, 4, () => { if (!c.open) { botTalk(g, "mateChest"); this.do({ k: "chest", x: c.x, y: c.y }); } return false; });
    }
    if (!best) { this.spare("errand", 2); return false; }
    const { x, y, go } = best, at = this.stand(x, y);
    this.spare(`f${l.idx(x, y)}`, 240);
    if (!at) return false;
    this.errand = { x: at[0], y: at[1], ax: x + 0.5, ay: y + 0.5, until: g.time + ERRAND_SECS, do: go };
    return true;
  }

  /** Whether it has known of something for long enough that people have had the first go at it. */
  private first(what: string, secs = MANNERS): boolean {
    const now = this.g.time, since = this.known.get(what) ?? now;
    this.known.set(what, since);
    return now - since >= secs;
  }
  private known = new Map<string, number>();

  /** Where to stand for it: there, or beside it. */
  private stand(x: number, y: number): [number, number] | undefined {
    const g = this.g, p = g.player, l = g.level, free = (a: number, b: number) => l.inBounds(a, b) && !g.playerBlockedBy(l.get(a, b)) && !l.traps.has(l.idx(a, b)) && l.get(a, b) !== F.SHOP;
    if (free(x, y)) return [x, y];
    return ([[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const).map(([a, b]): [number, number] => [x + a, y + b])
      .filter(([a, b]) => free(a, b) && l.explored[l.idx(a, b)]).sort((a, b) => Math.hypot(a[0] + 0.5 - p.px, a[1] + 0.5 - p.py) - Math.hypot(b[0] + 0.5 - p.px, b[1] + 0.5 - p.py))[0];
  }

  /** How much it would like to follow a god, if it has none: 0 is not at all. */
  private faith(god: string): number {
    const p = this.g.player, mage = this.mage(), all = mage ? GODS_OF_MAGIC : GODS_OF_WAR, n = all.indexOf(god);
    if (p.god || n < 0 || cantJoin(p, god)) return 0;
    const dark = p.spells.some((s) => DATA.spells[s]?.schools.includes("necromancy"));
    if (god === "Trog" && p.spells.length || god === "Kikubaaqudgha" && !dark || (god === "the Shining One" || god === "Elyvilon") && dark) return 0;
    // Okawaru's and Hepliaklqana's fight without other company.
    if ((god === "Okawaru" || god === "Hepliaklqana") && p.spells.some((s) => DATA.spells[s] && useOf(DATA.spells[s]) === "summon")) return 0;
    return all.length - n;
  }

  /** What it would buy in a shop, and can: the dearest first. Antiques are a gamble. */
  private wares(x: number, y: number): Item[] {
    const g = this.g, s = g.shopAt(x, y);
    if (!s || !shopIdentifies(s.type) || g.player.inventory.length >= 45) return [];
    return s.stock.filter((it) => itemPrice(it, s) <= g.player.gold && this.better(it, true)).sort((a, b) => itemPrice(b, s) - itemPrice(a, s));
  }

  private see(dt: number): void {
    const g = this.g, p = g.player, e = this.errand!, to = this.leader;
    // The others go on.
    if (g.time > e.until || !to || to.level !== g.level || distance(to.player, p) > LEASH + 3) { this.errand = undefined; return; }
    if (tileX(p) !== e.x || tileY(p) !== e.y) { if (!this.explore.goTo(e.x, e.y, dt)) this.errand = undefined; return; }
    if (Math.hypot(e.ax - p.px, e.ay - p.py) > 0.5 && !this.turn(Math.atan2(p.px - e.ax, p.py - e.ay), dt * 8)) return;
    if (!this.ready()) return;
    if (!e.do()) this.errand = undefined;
    else e.until = g.time + 4;
  }
}
