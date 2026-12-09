// Keeping characters and worlds that live on a server. A character is saved with what it knows and the allies at its side, so it
// can go to another world of the same kind; a co-op room is saved as a whole, with everybody in it.
import { setDoorway } from "../dungeon/doors";
import { F } from "../dungeon/feature";
import { Level } from "../dungeon/level";
import type { DungeonPlan } from "../dungeon/population";
import { tileX, tileY } from "./actor";
import { Game } from "./game";
import { IdState, type Item, unrandPowers } from "./items";
import type { Monster } from "./monster";
import type { Player } from "./player";
import { endMine } from "./respawn";
import { decodeGraph, encodeGraph } from "./save";
import { PRIVATE, type Rules, World } from "./world";

export interface Place { key: string; x: number; y: number }
export interface Character {
  player: Player;
  known: string[];
  pets: Monster[];
  /** Where they were, and in which world. */
  place?: Place;
  world?: string;
  lastDeath?: Game["lastDeath"];
  maps?: Map<string, Uint8Array>;
}

/** Where a player will be when they come back: private places are gone by then. */
function placeOf(g: Game): Place | undefined {
  const l = g.level;
  if (!PRIVATE.includes(l.branch)) return { key: l.key, x: tileX(g.player), y: tileY(g.player) };
  const plan = g.plan.get(l.branch);
  return plan?.parent && plan.returnX !== undefined && plan.returnY !== undefined ? { key: `${plan.parent}:${plan.entryDepth}`, x: plan.returnX, y: plan.returnY } : undefined;
}

const petsOf = (g: Game, l: Level) => l.monsters.filter((m) => !m.avatarOf && m.lord === g.player);

const companions = (g: Game) => petsOf(g, g.level).filter((m) => m.summonedFor <= 0 && m.alive());

/** A character as it is now. Allies stay where they are, and are only mentioned if asked for. */
export function characterOf(g: Game, pets = false): Character {
  const maps = new Map<string, Uint8Array>();
  for (const [k, l] of g.world.levels) if (g.world.hasMap(g, l)) maps.set(k, g.world.mapOf(g, l));
  return { player: g.player, known: [...g.known!.known], pets: pets ? companions(g) : [], place: placeOf(g), lastDeath: g.lastDeath, maps };
}

/** A player leaves the world, and takes their allies along. */
export function takeOut(g: Game): Character {
  const w = g.world, c = characterOf(g);
  w.run(g, () => {
    endMine(g);
    c.pets = companions(g);
    for (const l of new Set([...w.levels.values(), g.level])) for (const m of petsOf(g, l)) l.removeMonster(m);
  });
  g.player.party = undefined;
  w.leave(g);
  return c;
}

/** A player comes into a world: where they were, if it is the same one, or else at the entrance. */
export function putIn(w: World, c: Character, sameWorld: boolean): Game {
  const known = new IdState();
  known.known = new Set(c.known);
  c.player.party = undefined;
  c.player.attackCooldown = c.player.actionCooldown = 0;
  c.player.status.delete("sitting");
  const g = new Game(c.player, w, { known, place: sameWorld && c.place && w.levels.has(c.place.key) ? c.place : undefined, maps: sameWorld ? c.maps : undefined });
  if (sameWorld) g.lastDeath = c.lastDeath;
  w.run(g, () => {
    for (const m of c.pets) {
      const at = g.freeSpotNear(tileX(g.player), tileY(g.player), 3, true);
      m.lord = g.player;
      if (at) g.level.placeMonster(m, at[0], at[1]);
    }
    c.player.recalc();
  });
  return g;
}

// Spells and shots in the air don't outlast a save, and who a stand-in stood for is found out anew.
const skip = (o: object, k: string): boolean => k === "avatarOf" || k === "mgrid" || k === "doorAnim" || (k === "props" && o instanceof Level) || (k === "owner" && !!(o as { owner?: { avatarOf?: Game } }).owner?.avatarOf);

/** In another world the old one's maps are of no use. */
export function encodeCharacter(c: Character): unknown {
  return encodeGraph({ ...c, maps: undefined }, skip);
}

/** For a while the powers of artefacts weren't saved. Those of Crawl's own are known; what a random one could do is lost. */
function mend(o: Record<string, unknown>): void {
  const a = o.art as Item["art"];
  if (a && typeof a === "object" && !a.props) a.props = (a.unrand && unrandPowers(a.name)) || {};
}

export const decodeCharacter = (e: unknown): Character => decodeGraph(e, mend) as Character;

interface WorldFile {
  time: number; levels: Map<string, Level>; plan: DungeonPlan; uniques: World["placedUniques"]; unrands: Set<string>; looks: Map<string, string>; members: Map<string, Character>;
}

/** `away`: the characters of those who aren't there. */
export function encodeWorld(w: World, here: Map<string, Game>, away: Map<string, Character>): unknown {
  const members = new Map(away);
  for (const [who, g] of here) members.set(who, characterOf(g));
  // The stand-ins among the monsters belong to the moment.
  const full = [...w.levels.values()].map((l) => [l, l.monsters] as const);
  for (const [l, all] of full) l.monsters = all.filter((m) => !m.avatarOf);
  try {
    return encodeGraph({ time: w.time, levels: w.levels, plan: w.plan, uniques: w.placedUniques, unrands: w.unrands, looks: w.looks!.appearance, members } satisfies WorldFile, skip);
  } finally {
    for (const [l, all] of full) l.monsters = all;
  }
}

export function decodeWorld(e: unknown, rules: Rules): { world: World; members: Map<string, Character> } {
  const f = decodeGraph(e, mend) as WorldFile, w = new World(f.plan, rules);
  Object.assign(w, { time: f.time, levels: f.levels, placedUniques: f.uniques, unrands: f.unrands });
  w.looks!.appearance = f.looks;
  for (const l of f.levels.values()) {
    l.doorAnim = new Map();
    l.dirtyCells = new Set();
    l.mgrid = new Int32Array(l.w * l.h);
    for (const m of l.monsters) l.mgrid[l.idx(m.tx, m.ty)] = m.uid;
    for (const [i, m] of [...l.markers]) if (!m.owner) l.markers.delete(i);
    for (const c of l.clouds.values()) c.owner ??= null;
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (l.get(x, y) === F.OPEN_DOOR) setDoorway(l, x, y, true);
  }
  return { world: w, members: f.members };
}
