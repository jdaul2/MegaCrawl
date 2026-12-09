import type { Game } from "./game";
import type { Item } from "./items";

export type Team = "player" | "hostile" | "neutral";

/** Shared interface for anything that can fight: the player and monsters. */
export interface Actor {
  readonly isPlayer: boolean;
  uid: number;
  /** Continuous position in tile units (tile centre = n + 0.5). */
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  team: Team;
  status: Map<string, number>;
  /** Non-decaying per-actor counters used by spells (curse charges, fugue stacks, spell power...). */
  marks: Map<string, number>;
  name(definite?: boolean): string;
  armourClass(): number;
  evasion(): number;
  willpower(): number;
  /** Resistance level for a flavour (fire, cold, elec, poison, neg, acid...). */
  resist(kind: string): number;
  hd(): number;
  shield(): number;
  alive(): boolean;
  weapon(): Item | undefined;
  /** The player it serves or stands for, in a world with several players. */
  lord?: Actor;
  /** An avatar: the player it stands for (see avatar.ts). */
  avatarOf?: Game;
  /** Players: can fight other players, and the party they are in. */
  pvp?: boolean;
  party?: number;
  /** Can't get this status. */
  wards?(status: string): boolean;
}

export function tileX(a: Actor): number {
  return Math.floor(a.px);
}
export function tileY(a: Actor): number {
  return Math.floor(a.py);
}

/** Two players, or their allies, who can harm each other. */
export function rivals(a: Actor, b: Actor): boolean {
  const x = a.lord ?? a, y = b.lord ?? b;
  return a.team === "player" && b.team === "player" && x !== y && !!x.pvp && !!y.pvp;
}

/** On your side, for a player. */
export function friendly(p: Actor, m: Actor): boolean {
  return m.team === "player" && !hostileTo(p, m);
}

/** An ally of your own: not another player, nor an ally of theirs. */
export function mine(p: Actor, m: Actor): boolean {
  return m.team === "player" && !m.avatarOf && (!m.lord || m.lord === p);
}

/** Somebody for hire (mercs.ts): at peace with the players, at war with their enemies. */
export const MERC = " the mercenary";
export const isMerc = (a: Actor): boolean => a.team === "neutral" && !!(a as { customName?: string }).customName?.endsWith(MERC);

/** Enemies: whom an actor goes for. Members of a party don't, though they can harm each other. */
export function hostileTo(a: Actor, b: Actor): boolean {
  if (a === b) return false;
  if (a.team === "neutral" || b.team === "neutral") return isMerc(a) && b.team === "hostile" || isMerc(b) && a.team === "hostile";
  if (a.team === "player" && b.team === "player") {
    const party = (a.lord ?? a).party;
    return rivals(a, b) && (party === undefined || party !== (b.lord ?? b).party);
  }
  return a.team !== b.team;
}

export function distance(a: Actor, b: Actor): number {
  return Math.hypot(a.px - b.px, a.py - b.py);
}

/** Chebyshev distance in tiles. */
export function gridDistance(a: Actor, b: Actor): number {
  return Math.max(Math.abs(tileX(a) - tileX(b)), Math.abs(tileY(a) - tileY(b)));
}

/** What you get for dying (respawn.ts): it makes you both fast and invisible, apart from any haste or invisibility of your own. */
export const AFTERLIFE = "afterlife";

export function hasStatus(a: Actor, s: string): boolean {
  return (a.status.get(s) ?? 0) > 0 || ((s === "hasted" || s === "invisible") && (a.status.get(AFTERLIFE) ?? 0) > 0);
}

export function addStatus(a: Actor, s: string, seconds: number, stack = false): void {
  if (a.wards?.(s)) return;
  const cur = a.status.get(s) ?? 0;
  a.status.set(s, stack ? cur + seconds : Math.max(cur, seconds));
}

/** Put to sleep: held fast as by paralysis; and the player, asleep, sees it (the view darkens and blurs). */
export function putToSleep(a: Actor, seconds: number): void {
  addStatus(a, "paralysed", seconds);
  const held = a.status.get("paralysed");
  if (a.isPlayer && held) addStatus(a, "slept", held);
}

export const SKILLS = [
  "fighting", "short_blades", "long_blades", "axes", "maces_and_flails", "polearms", "staves",
  "ranged_weapons", "throwing", "armour", "dodging", "stealth", "shields", "unarmed_combat",
  "spellcasting", "conjurations", "hexes", "summoning", "necromancy", "forgecraft", "translocations",
  "fire_magic", "ice_magic", "air_magic", "earth_magic", "alchemy", "invocations", "evocations",
  "shapeshifting",
] as const;
export type Skill = (typeof SKILLS)[number];

/** Normalise skill names from YAML / SK_* enums to Skill keys. */
export function skillKey(raw: string): Skill | undefined {
  let s = raw.toLowerCase().replace(/^sk_/, "").replace(/\s+/g, "_");
  if (s === "maces_flails") s = "maces_and_flails";
  if (s === "summonings") s = "summoning";
  if (s === "translocation") s = "translocations";
  if (s === "conjuration") s = "conjurations";
  if (s === "fire") s = "fire_magic";
  if (s === "ice") s = "ice_magic";
  if (s === "air") s = "air_magic";
  if (s === "earth") s = "earth_magic";
  if (s === "hexes" || s === "hex") s = "hexes";
  return (SKILLS as readonly string[]).includes(s) ? (s as Skill) : undefined;
}

export function schoolSkill(school: string): Skill | undefined {
  return skillKey(school);
}
