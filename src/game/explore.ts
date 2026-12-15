// Autoexplore ('o'), following DCSS travel.cc rules in real time:
//  - refuses to start while an enemy in view has noticed you; doesn't rest first
//  - greedily walks to items autopickup would take, otherwise to the nearest frontier
//    (an explored, reachable cell next to unexplored ones)
//  - paths only through known cells, avoiding traps, deep water and lava; opens doors but
//    not runed doors
//  - stops when an enemy that hasn't noticed you stands in the only way on
//  - stops when an enemy notices you (not when you only see one), when you take damage, and when it first sees
//    stairs, branch entrances, shops, altars, runed doors or items it won't pick up
//    (Crawl's default explore_stop); "Done exploring." when nothing is left.
// With other players time can't be sped up: you walk at your own pace, and sit down to rest. There you can also follow
// somebody, wherever they go.
import { F, featProps, isStairs } from "../dungeon/feature";
import { friendly, tileX, tileY } from "./actor";
import { chestAt, chestName } from "./chests";
import { hasKey } from "./keys";
import { act } from "./commands";
import type { Game } from "./game";
import type { Monster } from "./monster";
import { busyWith } from "./habits";
import { itemName } from "./items";
import { COMBAT_SECS } from "./social";

const INTERESTING = (f: F) => isStairs(f) || f === F.SHOP || f === F.ALTAR || f === F.RUNED_DOOR || f === F.ORB_PEDESTAL || f === F.BLESSED_FOUNTAIN || f === F.WAYPOINT;
/** Game-time multiplier while autoexplore is walking. */
export const EXPLORE_SPEED = 4;
/** Branches that carry on where another one ends; all others are side branches, which '>' leaves alone. */
const CARRIES_ON: Record<string, string> = { BRANCH_DUNGEON: "BRANCH_DEPTHS", BRANCH_DEPTHS: "BRANCH_ZOT" };
const UP = (f: F) => f === F.STAIRS_UP || f === F.BRANCH_UP || f === F.EXIT_DUNGEON;
export type TravelGoal = "down" | "up";
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Where a way leads, cell by cell; `done` if there is none. */
interface Plan { step: [number, number] | null; done: boolean; path: number[] }

/** Somebody to go after. */
export interface Leader { uid: number; name: string; level: string; x: number; y: number }
/** How close you stay to them, how close they have to be at first, and how far from stairs they can have been when they took them. */
const HEEL = 1.7, FOLLOW_RANGE = 12, STEPS = 4;

export class AutoExplore {
  active = false;
  /** Interesting things already noticed, so we only stop for new ones. */
  private noticed = new Set<string>();
  private resting = false;
  private replan = 0;
  private waypoint: [number, number] | null = null;
  private stuckT = 0;
  private lastPos: [number, number] = [0, 0];
  /** Called whenever exploring ends; reason is "monster" when an enemy noticed you. */
  onStop?: (reason?: "monster") => void;
  /** Set when travelling to the nearest known stairs ('>' / '<') instead of exploring. */
  goal: TravelGoal | null = null;
  /** The player you follow (by uid), and where they are. */
  following = 0;
  leader?: (uid: number) => Leader | undefined;
  /** Leading a group: sights don't end the journey, and it waits while somebody has to catch up or rest. */
  leading = false;
  wait?: () => boolean;
  private last?: Leader;
  private told?: Leader;
  /** When you last asked to sit down or for the stairs, and how long you have been standing next to the leader. */
  private asked = -9;
  private idle = 0;
  /** The cell to walk to when following. */
  private heel = -1;
  /** Where goTo() was going. */
  private bound = -1;
  /** The one thing on the floor you went to pick up (by uid). */
  fetching = 0;

  constructor(private g: Game) {}

  /** Go after a player who is near. */
  follow(uid: number, anyway = false): boolean {
    const g = this.g, p = g.player, l = this.leader?.(uid);
    if (g.over || !l) return false;
    if (!anyway && (l.level !== g.level.key || Math.hypot(l.x + 0.5 - p.px, l.y + 0.5 - p.py) > FOLLOW_RANGE)) { g.msg(`${l.name} is too far away to follow.`, "lightred"); return false; }
    this.stop();
    this.goal = null;
    this.begin();
    this.following = uid;
    this.last = l;
    g.msg(`You follow ${l.name}.`, "lightblue");
    return true;
  }

  start(goal: TravelGoal | null = null): void {
    const g = this.g;
    if (g.over) return;
    if (g.noticedBy().length) { g.msg("There are monsters nearby!", "lightred"); return; }
    this.goal = goal;
    if (goal) {
      const r = this.plan();
      if (r.done) {
        const l = g.level, known = l.feat.some((_, i) => l.explored[i] && this.leads(goal, i));
        g.msg(known ? `You can't find a way to the ${goal === "down" ? "down" : "up"} stairs.` : `You don't know of any ${goal === "down" ? "downward" : "upward"} stairs on this level.`, "darkgrey");
        return;
      }
      if (!r.step) { g.msg("You're already on them.", "darkgrey"); return; }
    }
    this.noticed.clear();
    this.scanNew(true);
    this.begin();
  }

  private begin(): void {
    const p = this.g.player;
    this.active = true;
    this.following = this.idle = this.fetching = 0;
    this.resting = false;
    this.waypoint = null;
    this.replan = 0;
    this.stuckT = 0;
    this.lastPos = [p.px, p.py];
  }

  stop(msg?: string, colour = "lightgrey", reason?: "monster"): void {
    if (!this.active) return;
    this.active = false;
    if (this.g.timeScale > 1) this.g.timeScale = 1;
    this.g.exploreFast = false;
    this.resting = false;
    this.following = this.fetching = 0;
    this.leading = false;
    if (msg) this.g.msg(msg, colour);
    this.onStop?.(reason);
  }

  private key(kind: string, a: number | string): string {
    return `${this.g.level.key}:${kind}:${a}`;
  }

  /** Mark newly seen interesting features/items; returns a message for the first new one. */
  private scanNew(silent = false): string | null {
    const g = this.g, l = g.level;
    let found: string | null = null;
    for (let i = 0; i < l.feat.length; i++) {
      if (!l.explored[i] || !INTERESTING(l.feat[i] as F)) continue;
      const k = this.key("f", i);
      if (this.noticed.has(k)) continue;
      this.noticed.add(k);
      if (!found) {
        const f = l.feat[i] as F;
        const s = f === F.SHOP ? g.shopAt(i % l.w, Math.floor(i / l.w))?.name : null;
        found = `Found ${s ?? featProps(f).name.replace(/^(?!an? |the )/, "a ")}.`;
      }
    }
    for (const fi of l.items) {
      if (!l.explored[l.idx(fi.x, fi.y)]) continue;
      const k = this.key("i", fi.item.uid);
      if (this.noticed.has(k)) continue;
      this.noticed.add(k);
      if (!found && !fi.item.dropped && !g.wouldAutoPickup(fi.item)) found = `Found ${itemName(fi.item, { article: true })}.`;
    }
    for (const c of l.chests ?? []) {
      const i = l.idx(c.x, c.y), k = this.key("c", i);
      if (c.open || !l.explored[i] || this.noticed.has(k)) continue;
      this.noticed.add(k);
      found ??= `Found ${chestName(c)}.`;
    }
    return silent ? null : found;
  }

  /** Whether the stairs on a cell lead where you want to go. */
  private leads(goal: TravelGoal, cell: number): boolean {
    const l = this.g.level, f = l.feat[cell] as F;
    if (goal === "up") return UP(f);
    return f === F.STAIRS_DOWN || f === F.BRANCH_DOWN && !!CARRIES_ON[l.branch] && l.stairs.some((s) => l.idx(s.x, s.y) === cell && s.destBranch === CARRIES_ON[l.branch]);
  }

  private passable(x: number, y: number): boolean {
    const g = this.g, l = g.level;
    if (!l.inBounds(x, y) || !l.explored[l.idx(x, y)]) return false;
    const f = l.get(x, y);
    if (f === F.DOOR) return true;
    if (f === F.TRAP || f === F.RUNED_DOOR) return false;
    return !g.playerBlockedBy(f);
  }

  /**
   * Plants fill their tile, so the way leads around them, as around whoever sleeps or sits there unaware of you. If there is no
   * other way, it leads up to a plant; `blocker` is the enemy that is in the way.
   */
  private plan(): Plan & { blocker?: Monster } {
    const g = this.g, l = g.level, plants = new Set<number>(), foes = new Map<number, Monster>();
    for (const m of l.monsters) {
      if (!m.alive() || friendly(g.player, m)) continue;
      if (m.rooted()) plants.add(l.idx(m.tx, m.ty));
      else if (g.seen.has(m.uid) && (m.state === "asleep" || m.state === "wander" && busyWith(m))) foes.set(l.idx(m.tx, m.ty), m);
    }
    let r = this.search(new Set([...plants, ...foes.keys()]));
    if (r.done && plants.size) r = this.search(new Set(foes.keys()));
    if (!r.done || !foes.size) return r;
    const past = this.search(new Set());
    return past.done ? past : { ...past, blocker: past.path.map((c) => foes.get(c)).find((m) => m) };
  }

  /** BFS to the nearest autopickup item or frontier (or goal stairs); returns the path and its first step. */
  private search(shut: Set<number>): Plan {
    const g = this.g, l = g.level, p = g.player;
    const sx = tileX(p), sy = tileY(p);
    const W = l.w, N = l.w * l.h;
    const prev = new Int32Array(N).fill(-2);
    const start = l.idx(sx, sy);
    prev[start] = -1;
    const queue = [start];
    const greedy = new Set<number>();
    const want = this.goal;
    if (!want && this.heel < 0) for (const fi of l.items) if (l.explored[l.idx(fi.x, fi.y)] && g.wouldAutoPickup(fi.item)) greedy.add(l.idx(fi.x, fi.y));
    if (!want && this.heel < 0) for (const c of l.chests ?? []) if (!c.open && (!c.grand || hasKey(g)) && l.explored[l.idx(c.x, c.y)]) greedy.add(l.idx(c.x, c.y));
    let target = -1;
    for (let qi = 0; qi < queue.length; qi++) {
      const c = queue[qi];
      const cx = c % W, cy = (c / W) | 0;
      if (this.heel >= 0) {
        if (c === this.heel) { if (c === start) return { step: null, done: false, path: [] }; target = c; break; }
      } else if (want) {
        if (this.leads(want, c)) {
          if (c === start) return { step: null, done: false, path: [] };
          target = c;
          break;
        }
      } else {
      const frontier = DIRS.some(([dx, dy]) => l.inBounds(cx + dx, cy + dy) && !l.explored[l.idx(cx + dx, cy + dy)]);
      if (c !== start && (greedy.has(c) || frontier)) { target = c; break; }
      if (c === start && greedy.has(c)) { target = c; break; }
      }
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.passable(nx, ny)) continue;
        // no corner cutting: a body can't squeeze diagonally past a wall
        if (dx && dy && (!this.passable(cx + dx, cy) || !this.passable(cx, cy + dy))) continue;
        const n = ny * W + nx;
        if (prev[n] !== -2 || shut.has(n)) continue;
        prev[n] = c;
        queue.push(n);
      }
    }
    if (target < 0) return { step: null, done: true, path: [] };
    let c = target;
    const path = [c];
    while (prev[c] !== start && prev[c] !== -1) path.push(c = prev[c]);
    return { step: [c % W, (c / W) | 0], done: false, path: path.reverse() };
  }

  update(dt: number): void {
    const g = this.g, p = g.player;
    if (!this.active || g.paused || g.over) return;
    if (this.following) { this.updateFollow(dt); return; }
    if (this.fetching) { this.updateFetch(dt); return; }
    if (g.noticedBy().length) { this.stop(undefined, undefined, "monster"); return; }
    // Travel ignores new sights (they're still noted so exploring won't stop for them later).
    const news = this.scanNew(!!this.goal);
    if (news && this.leading) g.msg(news, "yellow");
    else if (news) { this.stop(news, "yellow"); return; }

    // It sets off at once, hurt or not: resting is for you to choose.
    if (g.world.shared && this.leading && this.wait?.()) { g.exploreFast = false; return; }
    this.resting = false;
    // Walking runs the whole game at EXPLORE_SPEED (movement scales with timeScale too).
    if (!g.world.shared) g.timeScale = EXPLORE_SPEED;
    g.exploreFast = true;

    const chest = chestAt(g.level, tileX(p), tileY(p));
    if (chest && !chest.open && (!chest.grand || hasKey(g)) && !this.goal) { g.openChest(chest); return; }

    this.replan -= dt;
    const here = [tileX(p), tileY(p)];
    if (!this.waypoint || this.replan <= 0 || (here[0] === this.waypoint[0] && here[1] === this.waypoint[1] && Math.hypot(p.px - here[0] - 0.5, p.py - here[1] - 0.5) < 0.3)) {
      const r = this.plan();
      if (this.goal && !r.done && !r.step) {
        const name = g.stairsHere()?.label;
        this.stop(name ? `You arrive at the ${name}.` : undefined, "lightgrey");
        return;
      }
      if (r.done) { this.stop(this.goal ? "You can't find a way there." : "Done exploring.", "lightgrey"); return; }
      if (r.blocker) { this.stop(`Your way is blocked by ${r.blocker.name(false)}.`, "yellow"); return; }
      this.waypoint = r.step;
      this.replan = 0.25;
    }
    this.walk(dt);
  }

  /** Sit down until you are well again, as soon as the last fight is long enough ago. Returns whether there is need to. */
  private rest(): boolean {
    const g = this.g, p = g.player;
    if (!g.sitting && p.hp >= p.maxHp && p.mp >= p.maxMp) return false;
    g.exploreFast = false;
    if (!g.sitting && g.time - g.lastFight > COMBAT_SECS + 1 && Math.abs(g.time - this.asked) > 1.5 && !g.visibleHostiles().length) {
      this.asked = g.time;
      act(g, { k: "rest" });
    }
    return true;
  }

  /** Walk over to one thing on the floor and pick up that, and nothing else lying with it. */
  fetch(uid: number): boolean {
    const g = this.g;
    if (g.over || !g.level.items.some((f) => f.item.uid === uid)) return false;
    this.stop();
    this.goal = null;
    this.begin();
    this.fetching = uid;
    this.update(0);
    return true;
  }

  private updateFetch(dt: number): void {
    const g = this.g, p = g.player, fi = g.level.items.find((f) => f.item.uid === this.fetching);
    if (!fi) { this.stop(); return; }
    if (tileX(p) === fi.x && tileY(p) === fi.y) {
      this.stop();
      g.pickUpFloorItem(fi);
      return;
    }
    g.exploreFast = true;
    if (!this.goTo(fi.x, fi.y, dt)) this.stop("You can't get to that.", "darkgrey");
  }

  private updateFollow(dt: number): void {
    const g = this.g, p = g.player, l = g.level, to = this.leader?.(this.following);
    if (!to) { this.stop("There is nobody to follow any more."); return; }
    g.exploreFast = false;
    const body = l.monsters.find((m) => m.uid === to.uid), here = to.level === l.key;
    // What you see is newer than what you were told.
    if (here && body) this.last = { ...to, x: body.tx, y: body.ty };
    else if (here && to !== this.told) this.last = to;
    this.told = to;
    const at = this.last!;
    // Gone: there must be stairs where they were.
    const way = here ? undefined : l.stairs.map((s) => ({ s, d: Math.hypot(s.x - at.x, s.y - at.y) })).sort((a, b) => a.d - b.d)[0];
    if (!here && (at.level !== l.key || !way || way.d > STEPS)) { this.stop(`You have lost ${to.name}.`, "yellow"); return; }
    const x = way?.s.x ?? at.x, y = way?.s.y ?? at.y, d = Math.hypot((here && body ? body.px : x + 0.5) - p.px, (here && body ? body.py : y + 0.5) - p.py);
    if (here && d < (this.waypoint ? HEEL - 0.2 : HEEL + 0.2)) {
      this.waypoint = null;
      this.stuckT = 0;
      if ((this.idle += dt) > 2) this.rest();
      return;
    }
    this.idle = 0;
    if (g.sitting) {
      // They are leaving.
      if (d > 4 && g.sitting.phase !== "up" && Math.abs(g.time - this.asked) > 1.5) { this.asked = g.time; act(g, { k: "stand" }); }
      return;
    }
    if (!here && tileX(p) === x && tileY(p) === y) {
      if (Math.abs(g.time - this.asked) > 1) { this.asked = g.time; g.useStairs(); }
      if ((this.stuckT += dt) > 4) this.stop(`You have lost ${to.name}.`, "yellow");
      return;
    }
    this.replan -= dt;
    if (this.replan <= 0 || this.waypoint && Math.hypot(this.waypoint[0] + 0.5 - p.px, this.waypoint[1] + 0.5 - p.py) < 0.3) {
      this.heel = l.idx(x, y);
      this.waypoint = this.plan().step;
      this.heel = -1;
      this.replan = 0.25;
    }
    if (!this.waypoint) { if ((this.stuckT += dt) > 6) this.stop(`You can't get to ${to.name}.`, "yellow"); return; }
    g.exploreFast = true;
    this.walk(dt, 6);
  }

  /** Walk on towards a cell. Returns whether there is a way. */
  goTo(x: number, y: number, dt: number): boolean {
    const p = this.g.player, to = this.g.level.idx(x, y);
    this.replan -= dt;
    if (to !== this.bound || this.replan <= 0 || !this.waypoint || Math.hypot(this.waypoint[0] + 0.5 - p.px, this.waypoint[1] + 0.5 - p.py) < 0.3) {
      this.bound = this.heel = to;
      const r = this.plan();
      this.heel = -1;
      this.waypoint = r.step;
      this.replan = 0.25;
      if (r.done) return false;
    }
    if (this.waypoint) this.walk(dt, Infinity);
    return true;
  }

  private walk(dt: number, patience = 1.5): void {
    const g = this.g, p = g.player;
    const [wx, wy] = this.waypoint!;
    let dx = wx + 0.5 - p.px, dy = wy + 0.5 - p.py;
    const d = Math.hypot(dx, dy);
    if (d < 0.05) { this.waypoint = null; return; }
    dx /= d; dy /= d;
    // turn to face where we're going (aim = (-sin yaw, -cos yaw))
    const want = Math.atan2(-dx, -dy);
    let diff = want - p.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    p.yaw += diff * Math.min(1, dt * 8 * g.timeScale);
    g.updateAim(p.yaw);
    g.movePlayer(dx, dy, dt);

    // Stuck (somebody stands in the way, or something we can't see): give up rather than spin forever.
    if (Math.hypot(p.px - this.lastPos[0], p.py - this.lastPos[1]) > 0.05) {
      this.lastPos = [p.px, p.py];
      this.stuckT = 0;
      return;
    }
    this.stuckT += dt;
    const off = (o: Monster) => Math.hypot(o.px - p.px, o.py - p.py);
    const m = g.level.monsters.filter((o) => o.alive() && (o.rooted() || g.seen.has(o.uid) && !friendly(p, o)) && Math.hypot(o.px - wx - 0.5, o.py - wy - 0.5) < 1.2).sort((a, b) => off(a) - off(b))[0];
    if (this.stuckT > (m && patience < 2 && !m.rooted() ? 0.4 : patience)) this.stop(m ? `Your way is blocked by ${m.name(false)}.` : "Your way is blocked.", m ? "yellow" : "lightgrey");
  }
}
