// Keys, and what they open. Now and then a humanoid has one on them, the guards of vaults more often. A key opens one
// locked thing and stays in the lock: a locked door with a treasure room behind it, a grand treasure chest, or the cell of
// a mercenary somebody has locked up, who comes along for nothing once let out. Keys come in four colours, all the same.
import { setDoorway } from "../dungeon/doors";
import { F, isWallLike } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { oneChanceIn, pick, rand, random2, randomRange, shuffle } from "../rng";
import { tileX, tileY } from "./actor";
import { addChest } from "./chests";
import type { Game } from "./game";
import { type Item, KEY_NAMES, makeItem, newItem } from "./items";
import { freeMerc, makeMerc } from "./mercs";
import type { Monster } from "./monster";
import { PRIVATE } from "./world";

/** The colour of each, for its model. */
export const KEY_COLOURS: Record<string, number> = { KEY_GOLD: 0xe8b84a, KEY_SILVER: 0xc8ccd4, KEY_COPPER: 0xc0703a, KEY_IRON: 0x3a3a44 };

/** A locked door, by its cell: a treasure room behind it, or a cell with somebody in it. The door is a sealed door
 *  (F.SEALED_DOOR) until it is unlocked; then an ordinary one. */
export interface Lock { kind: "vault" | "cell" }

/**
 * How often a humanoid has a key on them: about as often as one would have a scroll of acquirement, if they carried what a
 * floor has lying about (a scroll of acquirement is about 1 in 530 items). The guards of vaults keep them far more often.
 */
const HUMANOID_CHANCE = 1 / 120, GUARD_CHANCE = 1 / 4;
/** The rough sort, who'd pocket a key and not ask what it opens, and anybody with a name of their own: twice as often. */
const ROUGH = /\b(orc|goblin|hobgoblin|gnoll|kobold|ogre|troll|dwarf|halfling|human|brigand)\b/, ROUGH_TIMES = 2;
const GUARDS = new Set(["MONS_VAULT_GUARD", "MONS_VAULT_SENTINEL", "MONS_VAULT_WARDEN"]);

export const newKey = (): Item => newItem("key", pick(Object.keys(KEY_NAMES)));

/** A monster has died: perhaps it had a key. */
export function keyFrom(g: Game, m: Monster): void {
  if (m.summonedFor > 0 || m.team === "player" || m.marks.get("hired") || m.customName?.endsWith(" the mercenary")) return;
  const guard = GUARDS.has(m.def.id);
  if (!guard && !/^humanoid|^centaur|^naga/.test(m.def.shape)) return;
  const rough = m.def.unique || ROUGH.test(m.def.name);
  if (rand() < (guard ? GUARD_CHANCE : HUMANOID_CHANCE * (rough ? ROUGH_TIMES : 1))) g.level.dropItem(newKey(), m.tx, m.ty);
}

/** Your keys, the colour you have most of first. */
const keysOf = (g: Game): Item[] => g.player.inventory.filter((i) => i.cls === "key").sort((a, b) => b.quantity - a.quantity);
export const hasKey = (g: Game): boolean => keysOf(g).length > 0;

/** Uses up one of your keys. Returns its name, or undefined if you have none. */
export function spendKey(g: Game): string | undefined {
  const k = keysOf(g)[0];
  if (!k) return undefined;
  const name = KEY_NAMES[k.sub] ?? "key";
  g.player.removeOne(k);
  return name;
}

export const lockAt = (l: Level, x: number, y: number): Lock | undefined => l.locks?.get(l.idx(x, y));
/** Whether the door at (x, y) is still locked. */
export const locked = (l: Level, x: number, y: number): boolean => !!lockAt(l, x, y) && l.get(x, y) === F.SEALED_DOOR;

/** The locked door you face. */
export function lockInReach(g: Game): [number, number] | undefined {
  const l = g.level, p = g.player;
  if (!l.locks?.size) return undefined;
  const fx = Math.floor(p.px + g.aimX * 0.9), fy = Math.floor(p.py + g.aimY * 0.9);
  if (locked(l, fx, fy)) return [fx, fy];
  const x = tileX(p), y = tileY(p);
  for (const [dx, dy] of DIRS) if (locked(l, x + dx, y + dy)) return [x + dx, y + dy];
  return undefined;
}

/** E at a locked door: open it with a key, if you have one. `picked`: the Pick Lock spell opened it, with no key and
 *  hardly a sound. */
export function unlockDoor(g: Game, x: number, y: number, picked = false): void {
  const l = g.level, lock = lockAt(l, x, y);
  if (!lock || !locked(l, x, y)) return;
  const what = lock.kind === "cell" ? "cell door" : "door";
  const key = picked ? undefined : spendKey(g);
  if (!key && !picked) { g.msg(`The ${what} is locked. It needs a key.`, "darkgrey"); return; }
  l.set(x, y, F.DOOR);
  setDoorway(l, x, y, true);
  g.sfx({ k: "door", open: true, x, y });
  g.noise(x, y, picked ? 1 : 4);
  g.hooks.featChanged?.();
  g.msg(picked ? `The lock of the ${what} turns by itself with a soft click, and the ${what} swings open.` : `You turn the ${key} in the lock, and the ${what} swings open.`, "yellow");
  if (lock.kind === "cell") {
    // Whoever was locked up in there comes along for nothing.
    const m = l.monsters.find((o) => o.marks.get("merc_jailed") === l.idx(x, y) && o.alive());
    if (m) freeMerc(g, m);
  }
}

// ------------------------------------------------------------------ on a new floor

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const solidWall = (l: Level, x: number, y: number) => {
  if (x < 1 || y < 1 || x >= l.w - 1 || y >= l.h - 1) return false;
  const i = l.idx(x, y), f = l.feat[i] as F;
  return isWallLike(f) && f !== F.PERMAROCK && f !== F.CLEAR_PERMAROCK && !l.vault[i] && !l.levers?.has(i);
};

/** A room `w` wide and `d` deep dug out behind a wall with floor in front of it, its door in that wall. */
function dig(l: Level, w: number, d: number): { door: [number, number]; back: [number, number]; cells: [number, number][] } | undefined {
  const walls: [number, number][] = [];
  for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) if (solidWall(l, x, y)) walls.push([x, y]);
  for (const [x, y] of shuffle(walls).slice(0, 600)) {
    const open = DIRS.filter(([dx, dy]) => l.get(x + dx, y + dy) === F.FLOOR && !l.monsterAt(x + dx, y + dy));
    if (open.length !== 1) continue;
    const [fx, fy] = open[0], bx = -fx, by = -fy, cells: [number, number][] = [];
    for (let a = 1; a <= d; a++) for (let s = -Math.floor(w / 2); s < w - Math.floor(w / 2); s++) cells.push([x + bx * a + (by !== 0 ? s : 0), y + by * a + (bx !== 0 ? s : 0)]);
    // The room and a wall all round it have to be solid rock now, so that nothing else opens onto it.
    let ok = true;
    for (const [cx, cy] of cells) for (let oy = -1; oy <= 1 && ok; oy++) for (let ox = -1; ox <= 1 && ok; ox++) {
      const nx = cx + ox, ny = cy + oy;
      if ((nx !== x || ny !== y) && !solidWall(l, nx, ny)) ok = false;
    }
    if (!ok) continue;
    for (const [cx, cy] of cells) l.set(cx, cy, F.FLOOR);
    l.set(x, y, F.SEALED_DOOR);
    return { door: [x, y], back: [bx, by], cells };
  }
  return undefined;
}

/** Floors where these can be found. Not where the floor is somebody's own, nor in the Abyss or the like. */
const NOT = new Set(["BRANCH_ABYSS", "BRANCH_PANDEMONIUM", "BRANCH_ZIGGURAT", "BRANCH_ZOT"]);

/** On a new floor: perhaps a locked treasure room, perhaps a locked-up mercenary. */
export function placeLocks(g: Game): void {
  const l = g.level;
  if (PRIVATE.includes(l.branch) || NOT.has(l.branch) || l.depth < 2 && l.branch === "BRANCH_DUNGEON") return;
  if (oneChanceIn(7)) treasureRoom(g);
  if (oneChanceIn(16)) prison(g);
  l.dirtyCells.clear();
}

/** Behind a locked door: a grand treasure chest against the back wall, and a few things besides. */
export function treasureRoom(g: Game): boolean {
  const l = g.level, room = dig(l, randomRange(3, 4), randomRange(3, 4));
  if (!room) return false;
  const [x, y] = room.door, [bx, by] = room.back;
  (l.locks ??= new Map()).set(l.idx(x, y), { kind: "vault" });
  // The chest against the far wall, in line with the door.
  const deep = Math.max(...room.cells.map(([cx, cy]) => (cx - x) * bx + (cy - y) * by)), cx = x + bx * deep, cy = y + by * deep;
  addChest(l, cx, cy, [bx, by], false, g.depthLevel() + 5, true);
  const rest = room.cells.filter(([a, b]) => a !== cx || b !== cy), depth = g.depthLevel();
  const gold = newItem("gold", "gold");
  gold.quantity = 40 + random2(60 + depth * 10);
  l.dropItem(gold, ...pick(rest));
  for (let i = 0, n = 1 + random2(3); i < n; i++) l.dropItem(makeItem(depth + 5 + random2(5)), ...pick(rest));
  return true;
}

/** A cell, locked, with a mercenary in it. */
export function prison(g: Game): boolean {
  const l = g.level, room = dig(l, 2, 2);
  if (!room) return false;
  const [x, y] = room.door, taken = [...g.world.games.map((o) => o.player.playerName), ...l.monsters.flatMap((m) => (m.customName ? [m.customName.split(" ")[0]] : []))];
  const [mx, my] = room.cells[room.cells.length - 1], m = makeMerc(g, mx, my, taken);
  if (!m) { l.set(x, y, l.wallFeat); for (const [cx, cy] of room.cells) l.set(cx, cy, l.wallFeat); return false; }
  m.marks.set("merc_jailed", l.idx(x, y));
  (l.locks ??= new Map()).set(l.idx(x, y), { kind: "cell" });
  return true;
}
