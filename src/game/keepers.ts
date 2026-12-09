// Who keeps the shops. Each has somebody behind its counter; a shop is open as long as they are there. Once they are dead, have
// turned on you or aren't at their place any more, for whatever reason, it is closed for good.
import { DATA } from "../data";
import { F, isSolid } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { absDepth } from "../dungeon/population";
import { isMerc } from "./actor";
import type { Game } from "./game";
import type { Item } from "./items";
import { Monster } from "./monster";
import { type Shop, shopIdentifies } from "./shops";
import { shopTalk } from "./talk";

const TITLE = " the shopkeeper";
/** All of a height to look over a counter. */
const KINDS = ["MONS_HUMAN", "MONS_HUMAN", "MONS_DWARF", "MONS_ELF", "MONS_GNOLL"], LOCALS: Record<string, string[]> = { BRANCH_ORC: ["MONS_ORC"], BRANCH_ELF: ["MONS_ELF"], BRANCH_SNAKE: ["MONS_NAGA"], BRANCH_VAULTS: ["MONS_HUMAN"] };

/** A peaceful one; whoever has been attacked is an enemy like others. */
export const isKeeper = (m: Monster): boolean => m.team === "neutral" && !!m.customName?.endsWith(TITLE);
/** Also one who has closed. */
export const wasKeeper = (m: Monster): boolean => !!m.customName?.endsWith(TITLE);
/** At their place, with the shop open. */
export const keepsShop = (l: Level, m: Monster): boolean => isKeeper(m) && l.get(m.tx, m.ty) === F.SHOP;

/** The shop this one keeps. */
export function shopOf(l: Level, m: Monster): Shop | undefined { return keepsShop(l, m) ? l.shops.get(l.idx(m.tx, m.ty)) : undefined; }

function hire(g: Game, s: Shop): Monster {
  const l = g.level, kinds = LOCALS[l.branch] ?? KINDS, def = DATA.monsters[kinds[(s.x * 7 + s.y * 13 + s.greed) % kinds.length]] ?? DATA.monsters.MONS_HUMAN, m = new Monster(def, s.x, s.y);
  m.team = "neutral";
  m.state = "wander";
  m.customName = s.keeper + TITLE;
  m.placedByVault = true;
  m.maxHp = m.hp = Math.max(m.maxHp, 40 + 12 * absDepth(l.branch, l.depth));
  l.placeMonster(m, s.x, s.y);
  return m;
}

/** Puts somebody behind every counter that has been waiting for them: on arriving, and where a new shop opens. */
export function staffShops(g: Game): void {
  const l = g.level;
  // For levels from before stalls were solid.
  clearWays(l);
  for (let i = 0; i < l.feat.length; i++) {
    if (l.feat[i] !== F.SHOP) continue;
    const x = i % l.w, y = Math.floor(i / l.w), s = g.shopAt(x, y);
    if (!s || s.seller !== undefined) continue;
    const there = l.monsterAt(x, y);
    if (there && isKeeper(there)) { s.seller = there.uid; s.keeper = there.customName!.slice(0, -TITLE.length); continue; }
    if (there) {
      // Somebody stands in the way, in a game from before there were keepers.
      const at = g.freeSpotNear(x, y, 4, true);
      if (at) g.moveActorTo(there, at[0], at[1]); else g.removeMonster(there);
    }
    s.seller = hire(g, s).uid;
  }
}

/** Run once a step for each level with players on it. */
export function tickShops(g: Game): void {
  const l = g.level;
  for (const [i, s] of l.shops) {
    if (s.seller === undefined || l.feat[i] !== F.SHOP) continue;
    const m = l.monsterAt(s.x, s.y);
    if (!m || m.uid !== s.seller || !m.alive() || !isKeeper(m)) closeShop(g, s);
  }
}

export function closeShop(g: Game, s: Shop): void {
  const l = g.level;
  if (l.get(s.x, s.y) !== F.SHOP) return;
  l.set(s.x, s.y, F.ABANDONED_SHOP);
  for (const v of g.floor?.games ?? [g]) {
    v.hooks.featChanged?.();
    if (l.los(Math.floor(v.player.px), Math.floor(v.player.py), s.x, s.y)) v.msg(`${s.name} is closed.`, "yellow");
  }
}

/** Public worlds: a new merchant has moved in since. */
export function reopenShops(l: Level): void {
  for (const [i, s] of l.shops) if (l.feat[i] === F.ABANDONED_SHOP && s.seller !== undefined) l.set(i % l.w, Math.floor(i / l.w), F.SHOP);
}

/** They won't have that. */
export function provoke(g: Game, m: Monster): void {
  if (isMerc(m)) {
    m.team = "hostile";
    m.state = "hunt";
    m.shouted = true;
    g.msg(`${m.name(true).replace(/^the /, "")} turns on you!`, "lightred");
    return;
  }
  if (!isKeeper(m)) return;
  const s = shopOf(g.level, m);
  m.team = "hostile";
  m.state = "hunt";
  m.shouted = true;
  if (s) closeShop(g, s);
  shopTalk(g, m, "shopRobbed");
}

/** The shop you stand before and look at, open or closed. */
export function shopInReach(g: Game): { x: number; y: number; open: boolean } | undefined {
  const p = g.player, l = g.level;
  let best: { x: number; y: number; open: boolean } | undefined, score = 0.5;
  for (let y = Math.floor(p.py) - 1; y <= Math.floor(p.py) + 1; y++) for (let x = Math.floor(p.px) - 1; x <= Math.floor(p.px) + 1; x++) {
    const f = l.get(x, y);
    if (f !== F.SHOP && f !== F.ABANDONED_SHOP) continue;
    const dx = x + 0.5 - p.px, dy = y + 0.5 - p.py, d = Math.hypot(dx, dy) || 0.01, s = (dx * g.aimX + dy * g.aimY) / d;
    if (d < 1.75 && s > score) { score = s; best = { x, y, open: f === F.SHOP }; }
  }
  return best;
}

/** Somebody who keeps a shop and is right before you. */
export function keeperAhead(g: Game, reach: number): Monster | undefined {
  const p = g.player;
  return g.level.monsters.find((o) => {
    if (!isKeeper(o) && !isMerc(o) || !g.seen.has(o.uid)) return false;
    const dx = o.px - p.px, dy = o.py - p.py, d = Math.hypot(dx, dy);
    return d < reach && (dx * g.aimX + dy * g.aimY) / d > Math.cos(Math.atan2(0.4, d) + 0.12);
  });
}

const warned = new WeakMap<Game, { m: Monster; first: number; last: number }>();

/** You strike at them, and at nobody else: that counts only if you let go and do it again. Asked again and again while a button is held. */
export function meansIt(g: Game, m: Monster): boolean {
  const w = warned.get(g), now = performance.now();
  if (w?.m === m && now - w.first < 6000) {
    if (now - w.last > 250) { warned.delete(g); return true; }
    w.last = now;
    return false;
  }
  if (w?.m === m && now - w.last < 250) { w.last = now; return false; }
  warned.set(g, { m, first: now, last: now });
  g.msg(`Really attack ${m.name(true)}?${isMerc(m) ? "" : " The shop would close for good."} Strike again if you mean it.`, "yellow");
  return false;
}

/** What lies on the counter: some of what is for sale, of as many sorts as there are. */
export function onDisplay(s: Shop): Item[] {
  if (s.shown) return s.shown;
  const sorts = new Map<string, Item[]>(), out: Item[] = [];
  for (const it of s.stock) { const k = it.cls; sorts.set(k, [...(sorts.get(k) ?? []), it]); }
  for (let n = 0; out.length < 8 && n < s.stock.length; n++) for (const list of sorts.values()) if (list[n] && out.length < 8) out.push(list[n]);
  const known = shopIdentifies(s.type);
  // As much of them as can be seen.
  return out.map((i) => ({ uid: i.uid, cls: i.cls, sub: i.sub, quantity: i.quantity, plus: 0, brand: known ? i.brand : undefined, art: i.art, colour: i.colour }) as Item);
}

/** Closed in by walls, or in somebody's way: where a stall would cut off part of the level. */
export function blocksWay(l: Level, x: number, y: number): boolean {
  const open = (a: number, b: number) => { const f = l.get(a, b); return l.inBounds(a, b) && (a !== x || b !== y) && (!isSolid(f) || f === F.DOOR || f === F.RUNED_DOOR || f === F.DEEP_WATER); };
  const around = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]].map(([a, b]) => [x + a, y + b] as [number, number]).filter(([a, b]) => open(a, b));
  if (around.length < 2) return false;
  const seen = new Set<number>([l.idx(...around[0])]), q = [around[0]];
  for (const [a, b] of q) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const i = l.idx(a + dx, b + dy);
    if (!seen.has(i) && open(a + dx, b + dy)) { seen.add(i); q.push([a + dx, b + dy]); }
  }
  return around.some(([a, b]) => !seen.has(l.idx(a, b)));
}

/** A stall fills its tile. Where it would be in the way, it moves beside it. */
export function clearWays(l: Level): void {
  for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
    const f = l.get(x, y);
    if ((f !== F.SHOP && f !== F.ABANDONED_SHOP) || !blocksWay(l, x, y)) continue;
    l.set(x, y, F.FLOOR);
    const i = l.idx(x, y), spec = l.shopSpecs.get(i), shop = l.shops.get(i);
    l.shopSpecs.delete(i);
    l.shops.delete(i);
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1], [0, -2], [2, 0], [0, 2], [-2, 0]]) {
      const a = x + dx, b = y + dy;
      if (l.get(a, b) !== F.FLOOR || l.monsterAt(a, b) || l.itemsAt(a, b).length || blocksWay(l, a, b)) continue;
      l.set(a, b, f);
      if (spec) l.shopSpecs.set(l.idx(a, b), spec);
      if (shop) l.shops.set(l.idx(a, b), { ...shop, x: a, y: b });
      break;
    }
  }
}
