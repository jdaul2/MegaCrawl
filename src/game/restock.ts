// Public worlds: once a level has been cleared, monsters slowly come back, and so does loot, never beyond what there was at first.
// Levels nobody is on catch up when somebody arrives.
import { reopenShops } from "./keepers";
import { spawnMonster } from "../dungeon/builder";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { absDepth, pickMonster } from "../dungeon/population";
import { type Item, makeItem, newItem } from "./items";
import { tidyMarks } from "./marks";
import { PRIVATE, type World } from "./world";

/** A level counts as cleared when this much of its population is left, and fills up again from then on. */
const CLEARED = 0.1;
const MONSTER_SECS = 45, ITEM_SECS = 150;
/** Runes, gems and the Orb return to their place this long after somebody took them; emptied chests and shops fill up as well. */
const TREASURE_SECS = 600;
/** How far from players things appear, in tiles. */
const AWAY = 12;

export interface Stock {
  monsters: number;
  items: number;
  /** Filling up with monsters again. */
  refill: boolean;
  nextMonster: number;
  nextItem: number;
  /** What the branch is for: where it lay, and since when it has been gone. */
  treasure: { item: Item; x: number; y: number; gone?: number }[];
  chests: number;
}

const natives = (l: Level) => l.monsters.filter((m) => m.team === "hostile" && m.summonedFor <= 0 && !m.isFirewood()).length;

const isTreasure = (it: Item) => it.cls === "rune" || it.cls === "gem" || it.cls === "orb";

export function restock(w: World, l: Level, arriving = false): void {
  if (PRIVATE.includes(l.branch) || l.branch === "BRANCH_TEMPLE") return;
  const s: Stock = l.stock ??= { monsters: natives(l), items: l.items.length, refill: false, nextMonster: w.time + MONSTER_SECS, nextItem: w.time + ITEM_SECS,
    treasure: l.items.filter((f) => isTreasure(f.item)).map((f) => ({ item: { ...f.item }, x: f.x, y: f.y })), chests: w.time };
  const here = w.floors.get(l)?.games ?? [];
  const spot = () => l.randomFloor((x, y) => l.get(x, y) === F.FLOOR && !l.traps.has(l.idx(x, y))
    && (arriving ? l.stairs : here.map((g) => ({ x: g.player.px, y: g.player.py }))).every((o) => Math.hypot(o.x - x, o.y - y) > AWAY && (arriving || !l.los(Math.floor(o.x), Math.floor(o.y), x, y, 30))), 400);

  for (const t of s.treasure) {
    if (l.items.some((f) => f.item.cls === t.item.cls && f.item.sub === t.item.sub)) t.gone = undefined;
    else if ((t.gone ??= w.time) + TREASURE_SECS < w.time) l.dropItem({ ...t.item, uid: newItem(t.item.cls, t.item.sub).uid }, t.x, t.y);
  }
  if (arriving && w.time > s.chests + TREASURE_SECS * 2) {
    s.chests = w.time;
    for (const c of l.chests ?? []) c.open = false;
    reopenShops(l);
    l.shops.clear();
  }

  if (w.time >= s.nextMonster) {
    let due = Math.min(s.monsters, 1 + Math.floor((w.time - s.nextMonster) / MONSTER_SECS));
    s.nextMonster = w.time + MONSTER_SECS;
    let n = natives(l);
    if (n <= s.monsters * CLEARED) s.refill = true;
    for (; s.refill && due > 0 && n < s.monsters; due--, n++) {
      const at = spot(), def = at && pickMonster(l.branch, l.depth);
      if (!at || !def || def.unique) continue;
      const m = spawnMonster(l, def, at[0], at[1], absDepth(l.branch, l.depth));
      if (m) m.state = "wander";
      // Whoever moves in clears up: a few at a time, and not before anybody's eyes.
      tidyMarks(l, 8, (x, y) => here.some((g) => Math.hypot(g.player.px - x, g.player.py - y) < AWAY));
    }
    if (n >= s.monsters) s.refill = false;
  }
  if (w.time >= s.nextItem) {
    let due = Math.min(s.items, 1 + Math.floor((w.time - s.nextItem) / ITEM_SECS));
    s.nextItem = w.time + ITEM_SECS;
    for (; due > 0 && l.items.length < s.items; due--) {
      const at = spot();
      if (at) l.dropItem(makeItem(absDepth(l.branch, l.depth)), at[0], at[1]);
    }
  }
}
