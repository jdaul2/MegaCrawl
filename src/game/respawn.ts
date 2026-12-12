// Normal Mode: death costs you your gold and whatever you weren't wearing or wielding, and you wake up at the dungeon's
// entrance. In Hardcore Mode (Game.hardcore) death is the end, as in Crawl.
import { count } from "./tally";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { placeName } from "../dungeon/population";
import { AFTERLIFE, addStatus, tileX, tileY } from "./actor";
import type { Game } from "./game";
import { type Item, newItem } from "./items";
import { endOngoing } from "./magic";

/** How far from the entrance monsters are when you wake. */
const CLEAR = 9;
/** How long you are fast and invisible after waking, in seconds, and the floor on which that ends at the latest. */
const AFTERLIFE_SECONDS = 30, AFTERLIFE_FLOOR = 4;
/** Places that are gone once you have left them. */
const FLEETING = ["BRANCH_ABYSS", "BRANCH_ARENA", "BRANCH_CRUCIBLE"];

/** The nearest bit of plain floor: not in lava or deep water, nor on a trap or stairs. In sight of (x, y), if possible. */
function dryLand(l: Level, x: number, y: number): [number, number] {
  let best: [number, number] = [x, y], score = Infinity;
  for (let cy = 1; cy < l.h - 1; cy++) for (let cx = 1; cx < l.w - 1; cx++) {
    if (l.get(cx, cy) !== F.FLOOR || l.traps.has(l.idx(cx, cy))) continue;
    const d = Math.hypot(cx - x, cy - y), s = d + (d < 30 && l.los(x, y, cx, cy, 30) ? 0 : 20);
    if (s < score) { score = s; best = [cx, cy]; }
  }
  return best;
}

/** Where your things end up: where you died, or, if there is no going back there, where you came in from. */
function graveSite(g: Game): { l: Level; x: number; y: number } {
  let l = g.level, x = tileX(g.player), y = tileY(g.player);
  for (let i = 0; i < 5; i++) {
    const plan = g.plan.get(l.branch), out = plan?.parent ? g.levels.get(`${plan.parent}:${plan.entryDepth}`) : undefined;
    const way = out?.stairs.find((s) => s.destBranch === l.branch);
    if (!plan || !out || !(FLEETING.includes(l.branch) || (plan.portal && !way))) break;
    const gate = way ?? out.stairs[0];
    x = plan.returnX ?? gate?.x ?? 1;
    y = plan.returnY ?? gate?.y ?? 1;
    l = out;
  }
  const [gx, gy] = dryLand(l, x, y);
  return { l, x: gx, y: gy };
}

/** How many floors down a level is. A portal is as deep as its entrance. */
function floorOf(g: Game, branch: string, depth: number): number {
  const plan = g.plan.get(branch);
  return plan?.parent ? floorOf(g, plan.parent, plan.entryDepth) + (plan.portal ? 0 : depth) : depth;
}

/** You attack an enemy: that ends the speed and invisibility you woke with. */
export function endAfterlife(g: Game): void {
  if (g.player.status.delete(AFTERLIFE)) g.msg("You are fully among the living again: you slow down and can be seen.", "lightgrey");
}

/** You arrive on a level: deep enough, it ends too. */
export function afterlifeOnArrival(g: Game): void {
  if (floorOf(g, g.level.branch, g.level.depth) >= AFTERLIFE_FLOOR) endAfterlife(g);
}

const orbItem = (): Item => Object.assign(newItem("orb", "orb"), { colour: 0xffd700 });

/** PvP and Hardcore Co-op: everything you had lies where you fell, for whoever comes by. */
export function dropEverything(g: Game): void {
  const p = g.player, at = graveSite(g), all = [...p.inventory];
  if (p.gold > 0) all.push(Object.assign(newItem("gold", "gold"), { quantity: p.gold }));
  // In co-op the runes are the group's.
  if (g.world.rules?.mode !== "coop") {
    for (const r of p.runes) all.push(Object.assign(newItem("rune", r), { colour: 0xff60ff }));
    for (const r of p.gems) all.push(newItem("gem", r));
    p.runes = [];
    p.gems = [];
  }
  // Dropped, the Orb loses what the Temple's table gave it.
  if (p.hasOrb) { all.push(orbItem()); p.marks.delete("orb_power"); }
  for (const it of all) {
    delete it.cursed;
    delete it.curses;
    at.l.dropItem(it, at.x, at.y);
  }
  Object.assign(p, { inventory: [], equip: {}, gold: 0, hasOrb: false, quiver: null });
  endMine(g);
}

/** Ends the spells you keep up. */
export function endMine(g: Game): void {
  const own = g.ongoing.filter((o) => !g.world.shared || (o.owner.lord ?? o.owner) === g.player);
  for (const o of own) endOngoing(g, o, true);
  g.ongoing = g.ongoing.filter((o) => !own.includes(o));
}

/** Back to life at the entrance of D:1. Does nothing unless you have died in Normal Mode. */
export function respawn(g: Game): boolean {
  if (g.over !== "dead" || g.hardcore) return false;
  const p = g.player, grave = graveSite(g);
  count(p, "deaths");

  const left = p.inventory.filter((it) => !p.isEquipped(it)), lost: string[] = left.length ? ["belongings"] : [];
  p.inventory = p.inventory.filter((it) => p.isEquipped(it));
  if (left.some((it) => it.uid === p.quiver)) p.quiver = null;
  if (p.gold > 0) {
    const coins = newItem("gold", "gold");
    coins.quantity = p.gold;
    left.push(coins);
    lost.push(`${p.gold} gold`);
    p.gold = 0;
  }
  // The entrance is also the exit: carrying the Orb there by dying would win the game.
  if (p.hasOrb) {
    left.push(orbItem());
    lost.push("the Orb of Zot");
    p.hasOrb = false;
    p.marks.delete("orb_power");
  }
  for (const it of left) grave.l.dropItem(it, grave.x, grave.y);
  g.lastDeath = { level: grave.l.key, x: grave.x, y: grave.y };

  endMine(g);
  g.scheduleTeleport(0);
  p.status.clear();
  p.faith.duel = null;
  p.faith.crucibleDebt = 0;
  p.drainedHp = 0;
  p.attackCooldown = p.actionCooldown = 0;
  p.recalc();
  p.hp = p.maxHp;
  p.mp = p.maxMp;
  g.over = null;
  g.timeScale = 1;
  g.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" });

  // Whatever killed you must not be waiting there.
  const l = g.level, x = tileX(p), y = tileY(p), near = (a: number, b: number) => Math.hypot(a - x, b - y) < CLEAR;
  for (const i of [...l.clouds.keys()]) if (near(i % l.w, Math.floor(i / l.w))) l.clouds.delete(i);
  for (const m of [...l.monsters]) {
    if (m.team === "player") continue;
    m.foeUid = undefined;
    m.targetUid = m.goalX = m.goalY = -1;
    if (m.state === "hunt") m.state = "wander";
    const to = near(m.tx, m.ty) && !m.stationary() ? l.randomFloor((a, b) => !near(a, b)) : undefined;
    if (to) g.moveActorTo(m, to[0], to[1]);
  }
  addStatus(p, AFTERLIFE, AFTERLIFE_SECONDS);
  g.updateVisibility();
  g.flash(0xffffff);
  g.msg("You wake at the entrance of the dungeon.", "yellow");
  g.msg(`Still half a ghost, you are fast and invisible for ${AFTERLIFE_SECONDS} seconds, until you attack or reach floor ${AFTERLIFE_FLOOR}.`, "lightblue");
  if (lost.length) g.msg(`Left behind on ${placeName(grave.l.branch, grave.l.depth)}: ${lost.join(", ")}.`, "yellow");
  return true;
}
