// Treasure chests. An ordinary one holds a few random items. An enchanted one is as rare as a scroll of acquirement and
// always holds something great besides. They stand against a wall, so nobody has to walk through one.
import { F, isSolid, isWallLike } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { coinflip, pick, rand, random2, randomRange, rollDice, weighted } from "../rng";
import { tileX, tileY } from "./actor";
import type { Game } from "./game";
import { type Item, type ItemClass, forceArtefact, makeArmour, makeItem, makeJewellery, makeUnrand, makeWeapon, newItem } from "./items";

export interface Chest {
  /** In the browser: another player opened it. */
  theirs?: boolean;
  x: number;
  y: number;
  /** Towards the wall behind it. */
  dx: number;
  dy: number;
  enchanted: boolean;
  open: boolean;
  /** Item level of what's inside. */
  level: number;
}

/**
 * Chance of an enchanted chest on a level: that of finding a scroll of acquirement there. A level has about 21 items, 270 in
 * 1661 are scrolls and 9 in 780 scrolls are acquirement.
 */
export const ENCHANTED_CHANCE = 21 * (270 / 1661) * (9 / 780);
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const plainWall = (f: F) => isWallLike(f) && f !== F.TREE && f !== F.CLEAR_ROCK && f !== F.CLEAR_STONE && f !== F.CLEAR_PERMAROCK;
const isDoor = (f: F) => f === F.DOOR || f === F.OPEN_DOOR || f === F.RUNED_DOOR || f === F.SEALED_DOOR;

export function placeChests(l: Level, ilevel: number): void {
  const want: boolean[] = [];
  for (let n = weighted([[0, 40], [1, 40], [2, 20]])!; n > 0; n--) want.push(false);
  if (rand() < ENCHANTED_CHANCE) want.push(true);
  if (!want.length) return;
  const start = l.arrival ?? (l.stairs[0] && [l.stairs[0].x, l.stairs[0].y]);
  const near = start && l.distanceMap(start[0], start[1], (f) => !isSolid(f) || isDoor(f), 999);
  for (const enchanted of want) {
    const back = (x: number, y: number) => DIRS.filter(([dx, dy]) => plainWall(l.get(x + dx, y + dy)));
    const p = l.randomFloor((x, y) => back(x, y).length > 0 && (!near || near[l.idx(x, y)] > 3) && !chestAt(l, x, y)
      && !DIRS.some(([dx, dy]) => isDoor(l.get(x + dx, y + dy)))
      && !l.balconies.some((b) => Math.abs(b.x - x) < 5 && Math.abs(b.y - y) < 5));
    if (p) addChest(l, p[0], p[1], pick(back(p[0], p[1])), enchanted, ilevel);
  }
}

export function addChest(l: Level, x: number, y: number, [dx, dy]: readonly [number, number], enchanted: boolean, level: number): Chest {
  const c: Chest = { x, y, dx, dy, enchanted, open: false, level };
  (l.chests ??= []).push(c);
  return c;
}

export function chestAt(l: Level, x: number, y: number): Chest | undefined {
  return l.chests?.find((c) => c.x === x && c.y === y);
}

/** Where the chest itself stands, in tiles. */
export const chestSpot = (c: Chest): [number, number] => [c.x + 0.5 + c.dx * 0.36, c.y + 0.5 + c.dy * 0.36];

/** The closed chest you could open from here. */
export function chestInReach(g: Game, reach = 1.5): Chest | undefined {
  const p = g.player;
  let best: Chest | undefined, bestD = reach;
  for (const c of g.level.chests ?? []) {
    if (c.open) continue;
    const [x, y] = chestSpot(c), d = Math.hypot(x - p.px, y - p.py);
    const facing = ((x - p.px) * g.aimX + (y - p.py) * g.aimY) / (d || 1);
    if (d < bestD && (facing > 0.4 || d < 0.8) && g.level.los(tileX(p), tileY(p), c.x, c.y)) { best = c; bestD = d; }
  }
  return best;
}

export const chestName = (c: Chest): string => (c.enchanted ? "an enchanted treasure chest" : "a treasure chest");

const gold = (n: number): Item => { const it = newItem("gold", "gold"); it.quantity = n; return it; };

/** The one thing an enchanted chest always holds. */
export function greatPrize(level: number): Item {
  const base = () => weighted<() => Item>([[() => makeWeapon(level), 4], [() => makeArmour(level), 4], [() => makeJewellery(level), 2]])!();
  const randart = () => {
    for (let i = 0; i < 20; i++) {
      const it = base();
      if (it.art) continue;
      forceArtefact(it, level);
      if (it.art) return it;
    }
    return newItem("scroll", "SCR_ACQUIREMENT");
  };
  switch (pick(["acquirement", "gold", "artefact", "unrandart", "enchanted"])) {
    case "acquirement": return newItem("scroll", "SCR_ACQUIREMENT");
    case "gold": return gold(400 + level * 30 + 10 * rollDice(8, 8));
    case "artefact": return randart();
    case "unrandart": return makeUnrand() ?? randart();
    default: {
      const weapon = coinflip(), make = (lv: number) => (weapon ? makeWeapon(lv) : makeArmour(lv));
      let it = make(level);
      for (let i = 0; i < 30 && (it.art || !it.brand || it.brand.endsWith("_NORMAL")); i++) it = make(level + 20);
      it.plus = Math.max(it.plus, randomRange(6, 9));
      return it;
    }
  }
}

export function chestContents(c: Chest): Item[] {
  const out: Item[] = [];
  if (c.enchanted) {
    out.push(greatPrize(c.level));
    for (let n = randomRange(3, 5); n > 0; n--) out.push(makeItem(c.level + 8, pick<ItemClass>(["weapon", "armour", "jewellery", "potion", "scroll", "wand", "book"])));
    return out;
  }
  for (let n = randomRange(2, 5); n > 0; n--) out.push(makeItem(c.level));
  if (coinflip()) out.push(gold(10 + random2(20 + c.level * 4)));
  return out;
}

export function openChest(g: Game, c: Chest): void {
  if (c.open) return;
  c.open = true;
  const [x, y] = chestSpot(c), items = chestContents(c);
  g.msg(c.enchanted ? "The enchanted chest's seals melt away, and light pours out!" : "You open the treasure chest.", c.enchanted ? "yellow" : "white");
  g.sfx({ k: "chest", chest: c });
  // Everything flies out and lands in front of it.
  items.forEach((it, i) => toss(g, it, c.x, c.y, x, y, c.enchanted ? 0.5 + i * 0.16 : 0.3 + i * 0.1));
  g.noise(c.x, c.y, c.enchanted ? 6 : 3);
}

/** Drops an item on or next to (cx, cy), thrown from (x, y) after `delay` seconds. */
export function toss(g: Game, it: Item, cx: number, cy: number, x: number, y: number, delay: number): void {
  const l = g.level, spots: [number, number][] = [[cx, cy]];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    // Not round a corner.
    const open = !isSolid(l.get(cx + dx, cy)) && !isSolid(l.get(cx, cy + dy));
    if (l.get(cx + dx, cy + dy) === F.FLOOR && open) spots.push([cx + dx, cy + dy]);
  }
  const [tx, ty] = pick(spots), fi = l.dropItem(it, tx, ty);
  fi.toss = { x, y, at: g.time + delay };
}
