// What players share. A Game is one player's view of the dungeon: their character, aim, messages and what they can see.
// The World is the dungeon itself: the levels, the clock and the rules. Playing alone is a World with one Game in it.
//
// With several players, whatever happens is worked out in the view of the player it concerns (World.run). In that view the
// player is "you" and the others are avatars among the monsters (avatar.ts), so the rules for playing alone still hold.
import type { BuildContext } from "../dungeon/builder";
import type { Level } from "../dungeon/level";
import type { DungeonPlan } from "../dungeon/population";
import { type Actor, hasStatus, rivals } from "./actor";
import { Avatar } from "./avatar";
import type { Effect, Game } from "./game";
import { IdState, setIdentification, setUnrands } from "./items";
import type { Ongoing } from "./magic";
import type { Monster } from "./monster";
import { restock } from "./restock";
import type { Hire } from "./mercs";
import type { Convoy } from "./social";
import type { Projectile } from "./spells";

export interface Rules {
  mode: "coop" | "pve" | "hcpve" | "pvp";
  maxPlayers: number;
  /** Death is the end of the character. */
  hardcore: boolean;
  /** Players can fight each other (from level 2). */
  pvp: boolean;
  /** Monsters and loot slowly come back. */
  restocks: boolean;
  /** Seconds it takes to teleport to a party member, and whether both have to keep still. */
  recallSecs: number;
  recallBoth: boolean;
}

export const RULES: Record<Rules["mode"], Rules> = {
  coop: { mode: "coop", maxPlayers: 4, hardcore: false, pvp: false, restocks: false, recallSecs: 5, recallBoth: false },
  pve: { mode: "pve", maxPlayers: 32, hardcore: false, pvp: false, restocks: true, recallSecs: 5, recallBoth: false },
  hcpve: { mode: "hcpve", maxPlayers: 32, hardcore: true, pvp: false, restocks: true, recallSecs: 5, recallBoth: false },
  pvp: { mode: "pvp", maxPlayers: 32, hardcore: true, pvp: true, restocks: true, recallSecs: 10, recallBoth: true },
};

/** The public modes, and those of them with a leaderboard. */
export type Public = "pve" | "hcpve" | "pvp";
export const PUBLIC: Public[] = ["pve", "hcpve", "pvp"];
export type Ranked = "hcpve" | "pvp";
export const RANKED: Ranked[] = ["hcpve", "pvp"];
export const isPublic = (m: unknown): m is Public => PUBLIC.includes(m as Public);
export const isRanked = (m: unknown): m is Ranked => RANKED.includes(m as Ranked);
/** What the modes are called. */
export const MODE_NAMES: Record<Rules["mode"], string> = { coop: "PvE Private Co-op", pve: "PvE Public Co-op", hcpve: "PvE Co-op Hardcore", pvp: "PvP Public Hardcore" };
/** The leaderboards: all time, this week, today (in UTC). */
export type Period = "all" | "week" | "day";
export const PERIODS: Period[] = ["all", "week", "day"];
export const PERIOD_NAMES: Record<Period, string> = { all: "All time", week: "This week", day: "Today" };

/** How near a kill you have to be to learn from it, in tiles. */
const SHARE_RANGE = 16;

/** Places that are made for one player's visit: everybody has their own. */
export const PRIVATE = ["BRANCH_ABYSS", "BRANCH_ARENA", "BRANCH_CRUCIBLE"];

/** How many monsters there are with this many players, against one alone: half as many again for each doubling of the
 *  players, and never more than three times as many (sixteen players or more), so that a full server stays playable. */
export const crowdFor = (players: number): number => Math.min(3, 1 + 0.5 * Math.log2(Math.max(1, players)));
const isPrivate = (key: string) => PRIVATE.includes(key.split(":")[0]);

/** The world's map with a player's private places in it. */
class OwnMap<V> extends Map<string, V> {
  private all?: Map<string, V>;
  private own = new Map<string, V>();
  constructor(all: Map<string, V>, private copy?: (v: V) => V) { super(); this.all = all; }
  private of(k: string): Map<string, V> {
    if (!isPrivate(k)) return this.all!;
    const v = this.copy && !this.own.has(k) ? this.all!.get(k) : undefined;
    if (v) this.own.set(k, this.copy!(v));
    return this.own;
  }
  override get(k: string): V | undefined { return this.of(k).get(k); }
  override has(k: string): boolean { return this.of(k).has(k); }
  override set(k: string, v: V): this { this.of(k).set(k, v); return this; }
  override delete(k: string): boolean { return this.of(k).delete(k); }
  private list(): [string, V][] { return [...[...this.all!].filter(([k]) => !isPrivate(k) || !!this.copy && !this.own.has(k)), ...this.own]; }
  override get size(): number { return this.all ? this.list().length : 0; }
  override entries(): MapIterator<[string, V]> { return this.list()[Symbol.iterator]() as MapIterator<[string, V]>; }
  override keys(): MapIterator<string> { return this.list().map(([k]) => k)[Symbol.iterator]() as MapIterator<string>; }
  override values(): MapIterator<V> { return this.list().map(([, v]) => v)[Symbol.iterator]() as MapIterator<V>; }
  override [Symbol.iterator](): MapIterator<[string, V]> { return this.entries(); }
  override forEach(f: (v: V, k: string, m: Map<string, V>) => void): void { for (const [k, v] of this.list()) f(v, k, this); }
}

/** A level with somebody on it: what is in motion there. It is gone when the last player leaves. */
export class Floor {
  games: Game[] = [];
  projectiles: Projectile[] = [];
  effects: Effect[] = [];
  /** Seconds to the next hell effect or Abyss shift. */
  specialT = 60;
  /** Seconds to the next wandering monster. */
  wanderT = 120;
  /** Seconds to the next look for something flying in from the sky (arrivals.ts). */
  flyT = 12;

  /** magicAcc: time since the last turn of clouds and the like. */
  constructor(readonly level: Level, public magicAcc = 0) {}

  /** The player from whose view the floor itself is run. */
  host(): Game {
    return this.games.find((g) => !g.over) ?? this.games[0];
  }
}

/** What a shared world keeps for each player. */
export interface Seat {
  avatar: Avatar;
  id: IdState;
  maps: WeakMap<Level, Uint8Array<ArrayBuffer>>;
  plan: DungeonPlan;
  levels: Map<string, Level>;
}

export class World {
  levels = new Map<string, Level>();
  placedUniques: BuildContext["placedUniques"] = new Set();
  time = 0;
  /** Hardcore Mode: death is the end. Otherwise (Normal Mode) see respawn.ts. */
  hardcore?: boolean;
  games: Game[] = [];
  floors = new Map<Level, Floor>();
  /** Running spell effects (channels, auras, delayed casts), on every floor. */
  ongoing: Ongoing[] = [];
  seats = new Map<Game, Seat>();
  /** Whose view things are being worked out in, and who is acting. */
  view?: Game;
  acting: Actor | null = null;
  /** What unidentified things look like, and the artefacts that have turned up. */
  looks?: IdState;
  unrands = new Set<string>();
  /** Sets up the scenery of a level (there is no renderer to do it). */
  scenery?: (l: Level) => void;
  /** Private Co-op: travelling together. */
  convoy?: Convoy;
  /** Private Co-op: somebody hires a mercenary to be at (x, y) on their level. Returns why not. */
  hire?: (by: Game, h: Hire, x: number, y: number) => string | undefined;
  private nextUid = 0;

  /** rules: for a world with several players, in which nobody can stop or speed up time. */
  constructor(public plan: DungeonPlan, readonly rules?: Rules) {
    if (!rules) return;
    this.hardcore = rules.hardcore;
    this.looks = new IdState();
  }

  get shared(): boolean { return !!this.rules; }
  /** More monsters for more players in the world (see crowdFor). */
  get crowd(): number { return this.shared ? crowdFor(this.games.length) : 1; }

  // ------------------------------------------------------------------ players

  join(g: Game): void {
    g.player.uid = this.shared ? this.freeUid() : 1;
    this.games.push(g);
    if (!this.shared) return;
    const id = g.known ?? new IdState();
    id.appearance = this.looks!.appearance;
    g.known = id;
    this.seats.set(g, {
      avatar: new Avatar(g), id, maps: new WeakMap(), plan: new OwnMap(this.plan, (p) => ({ ...p })), levels: new OwnMap(this.levels),
    });
    this.allegiance(g);
  }

  /** Players have the numbers below 1000, and a used one comes round again as late as possible. */
  private freeUid(): number {
    do this.nextUid = this.nextUid % 999 + 1; while (this.games.some((g) => g.player.uid === this.nextUid));
    return this.nextUid;
  }

  leave(g: Game): void {
    if (g.floor) this.vacate(g);
    this.games = this.games.filter((o) => o !== g);
    this.seats.delete(g);
  }

  private vacate(g: Game): void {
    const f = g.floor, seat = this.seats.get(g);
    if (!f) return;
    f.games = f.games.filter((o) => o !== g);
    if (!f.games.length) { this.floors.delete(f.level); f.level.leftAt = this.time; }
    if (!seat) return;
    this.hide(g, f.level);
    // What they leave behind still belongs to them, but they are no longer there to be "you".
    for (const o of [...f.level.clouds.values(), ...f.level.markers.values(), ...f.projectiles]) if (o.owner === g.player) o.owner = seat.avatar;
  }

  /** Puts a player on a level. Returns whether they are the first there. */
  enter(g: Game, level: Level): boolean {
    const turn = g.floor?.magicAcc;
    this.vacate(g);
    let f = this.floors.get(level);
    const first = !f;
    if (!f) this.floors.set(level, f = new Floor(level, turn));
    f.games.push(g);
    g.floor = f;
    if (this.view === g) level.explored = this.mapOf(g, level);
    if (first && this.rules?.restocks) restock(this, level, true);
    if (first && !level.props) this.scenery?.(level);
    return first;
  }

  gameOf(a: Actor | null | undefined): Game | undefined {
    return a ? this.games.find((g) => g.player === a) : undefined;
  }

  /** The player behind an actor (themselves, an avatar or an ally of theirs), if they are on the same level. */
  behind(a: Actor | null | undefined, level: Level): Game | undefined {
    const g = a && this.shared ? this.gameOf(a.lord ?? a) : undefined;
    return g?.level === level ? g : undefined;
  }

  /** How an actor looks to a player. */
  seenBy(g: Game, a: Actor | null | undefined): Actor | undefined {
    if (!a || !this.shared) return a ?? undefined;
    const o = a.avatarOf ?? this.gameOf(a);
    if (!o) return a;
    return o === g ? g.player : this.seats.get(o)?.avatar ?? a;
  }

  /** What a player knows of a level. */
  mapOf(g: Game, l: Level): Uint8Array<ArrayBuffer> {
    const maps = this.seats.get(g)?.maps;
    if (!maps) return l.explored;
    let m = maps.get(l);
    if (!m) maps.set(l, m = new Uint8Array(l.w * l.h));
    return m;
  }

  /** Whether a player has been there. */
  hasMap(g: Game, l: Level): boolean { return this.seats.get(g)?.maps.has(l) ?? false; }

  // ------------------------------------------------------------------ allegiance

  /** Whether `a` can do `b` any harm. Nobody in particular (null) can: poison, traps and the like. */
  mayHarm(a: Actor | null | undefined, b: Actor): boolean {
    if (!this.shared || !a || a.team !== "player" || b.team !== "player") return true;
    return (a.lord ?? a) === (b.lord ?? b) || rivals(a, b);
  }

  private allegiance(g: Game): void {
    g.player.pvp = !!this.rules?.pvp && g.player.xl >= 2;
    const a = this.seats.get(g)!.avatar;
    a.def.hd = g.player.xl;
  }

  /** Whoever hurt it first has a claim to a monster, for as long as they are there and it is still hurt. */
  claim(m: Monster, by: Game): void {
    if (m.hp >= m.maxHp || !this.games.some((g) => g.player.uid === m.claimUid && g.level === by.level && !g.over)) m.claimUid = by.player.uid;
  }

  /** Who learns from a kill made by `g`. */
  earners(g: Game, m: Monster): Game[] {
    if (!this.shared) return [g];
    const by = this.rules!.pvp ? g.floor.games.find((o) => o.player.uid === m.claimUid && !o.over) ?? g : g;
    return g.floor.games.filter((o) => o === by || !o.over && Math.hypot(o.player.px - m.px, o.player.py - m.py) <= SHARE_RANGE && this.allies(by, o));
  }

  allies(a: Game, b: Game): boolean {
    return a === b || !this.rules?.pvp || a.player.party !== undefined && a.player.party === b.player.party;
  }

  // ------------------------------------------------------------------ views

  private hide(g: Game, l: Level): void {
    const a = this.seats.get(g)!.avatar;
    l.monsters = l.monsters.filter((m) => m !== a);
    if (g.avatarCell !== undefined && l.mgrid[g.avatarCell] === a.uid) l.mgrid[g.avatarCell] = 0;
    g.avatarCell = undefined;
  }

  private show(g: Game): void {
    const l = g.level, seat = this.seats.get(g);
    if (!l || !g.floor || !seat || g.over || !this.games.includes(g)) return;
    l.monsters = [...l.monsters, seat.avatar];
    const i = l.idx(seat.avatar.tx, seat.avatar.ty);
    if (!l.mgrid[i]) { l.mgrid[i] = seat.avatar.uid; g.avatarCell = i; }
  }

  private look(g: Game | undefined): void {
    this.view = g;
    if (!g) return;
    setIdentification(this.seats.get(g)!.id);
    setUnrands(this.unrands);
    if (!g.level) return;
    if (g.floor) this.hide(g, g.level);
    g.level.explored = this.mapOf(g, g.level);
  }

  /** Does something in a player's view. `acting` is who does it, if not the player. */
  run<T>(g: Game, fn: () => T, acting: Actor | null = g.player): T {
    if (!this.shared) return fn();
    const was = this.view, actor = this.acting;
    this.acting = acting;
    if (was !== g) {
      if (was) this.show(was);
      this.look(g);
    }
    try { return fn(); } finally {
      this.acting = actor;
      if (was !== g) {
        this.show(g);
        this.look(was);
      }
    }
  }

  /** In whose view a monster acts: its master's, or that of the player it is after. */
  viewFor(host: Game, m: Monster): Game {
    if (!this.shared) return host;
    const own = this.behind(m, host.level);
    if (own && !own.over) return own;
    let best = host, bd = Infinity;
    for (const g of host.floor.games) {
      if (g.over) continue;
      const p = g.player;
      let d = Math.hypot(p.px - m.px, p.py - m.py);
      if (d > 8 || !host.level.los(m.tx, m.ty, Math.floor(p.px), Math.floor(p.py))) d += 100;
      else if (hasStatus(p, "invisible")) d += 20;
      else if (m.foeUid === p.uid) d -= 1;
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }

  // ------------------------------------------------------------------ time

  update(dtReal: number): void {
    const solo = this.shared ? undefined : this.games[0];
    if (solo && (solo.over || solo.paused)) return;
    const dt = Math.min(0.1, dtReal) * (solo ? solo.timeScale : 1);
    this.time += dt;
    const live = this.games.filter((g) => !g.over);
    for (const g of live) {
      if (this.shared) this.allegiance(g);
      this.run(g, () => g.tickPlayer(dt));
    }
    for (const f of [...this.floors.values()]) {
      const host = f.host();
      if (host && live.includes(host)) this.run(host, () => host.tickFloor(dt));
      if (this.rules?.restocks) restock(this, f.level);
    }
    for (const g of live) this.run(g, () => g.tickAfter(dt));
  }
}
