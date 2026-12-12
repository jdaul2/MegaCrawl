// The end: whoever leaves the dungeon with the Orb of Zot comes out on the top of a tower, at night, high over the sea of cloud
// (dungeon/roof.ts), with their allies; in private co-op, the whole party. There the moon has a word with them.
//
// With the Orb charged at the Temple's table (setpieces.ts) it goes otherwise: nothing it fires can touch you, nor
// anybody with you, and in the end it goes away again.
//
// It all happens here, step by step, and is told to everybody on the roof as events (`{ k: "finale" }`); the looks and the
// sounds are theirs to make (render/finaleview.ts, audio/director.ts). You can walk the roof and look about, but nothing else.
import { count } from "./tally";
import { talkMoon } from "./talk";
import { TILE } from "../constants";
import { MOON_AT, ROOF, ROOF_X, ROOF_Y, TOWERS, isRoof, moonWay } from "../dungeon/roof";
export { MOON_AT, TOWERS, moonWay };
import type { Level } from "../dungeon/level";
import { mine } from "./actor";
import type { Game } from "./game";

/** What it says, and how long each line takes (tools/voices/moon.py writes them and says how long they are). */
export const LINES = ["You did well to make it this far.", "...and for returning the Orb of Zot.", "...well, one of them, at least.", "...but now it is time for you to return.", "...as did the others.",
  "...What have you done?", "...That was not yours to wake."];
export const SAYS = [2.79, 2.28, 2.6, 3.24, 1.15, 1.26, 3.33];
/** The other ending: how long it pours its light at you, and how long it takes to go. */
export const FURY_SECS = 3.5, LEAVE_SECS = 6;
/** How long it takes to come near, and how many times nearer it comes. */
export const NEAR_SECS = 3, NEARER = 4;
/** The other moons over the other towers, for this long. */
export const OTHERS_SECS = 10;

export type Step = "wait" | "near" | "cull" | "say0" | "say1" | "say2" | "others" | "say3" | "end" | "say4" | "fury" | "say5" | "say6" | "leave" | "over";
export type FinaleEvent = {
  k: "finale"; s: "begin" | "sting" | "near" | "beam" | "say" | "others" | "end" | "fury" | "leave";
  /** Whose finale, which line, and for a beam whom it strikes and where; `ward`: it is turned aside. */
  holder: number; n?: number; uid?: number; x?: number; y?: number; player?: boolean; ward?: boolean;
};

export interface Finale {
  holder: number;
  step: Step;
  /** Seconds into this step. */
  t: number;
  /** For how long the holder has looked at the moon without looking away. */
  looked: number;
  /** Who is still to be struck down, in turn: monsters and players, by uid. */
  victims: { uid: number; player: boolean }[];
  /** Seconds in the cull at which the next one is struck. */
  next: number;
  /** The Orb was charged: the other ending. */
  good?: boolean;
}


/** Whether the player looks at the moon (within a few degrees). */
function looksAtMoon(g: Game): boolean {
  const p = g.player, [mx, my, mz] = moonWay();
  const fx = -Math.sin(p.yaw) * Math.cos(p.pitch), fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * Math.cos(p.pitch);
  return fx * mx + fy * my + fz * mz >= Math.cos((16 * Math.PI) / 180);
}

/** Leaving the dungeon with the Orb: up onto the roof, with your allies and, in private co-op, everybody. */
export function beginFinale(g: Game): void {
  const w = g.world, p = g.player;
  const party = w.rules?.mode === "coop" ? w.games.filter((o) => o !== g && !o.over && w.allies(g, o)) : [];
  // Everybody's own roof: in a public world others may get there at the same time.
  const depth = w.shared ? p.uid : 1, key = `${ROOF}:${depth}`;
  g.levels.delete(key);
  g.msg("You climb out of the dungeon with the Orb of Zot... and out onto the top of a tower, high above the clouds.", "yellow");
  g.enterLevel(ROOF, depth, { kind: "finale" });
  // Facing away from the moon, at first.
  const [mx, , mz] = moonWay();
  p.yaw = Math.atan2(mx, mz);
  p.pitch = 0.05;
  g.updateAim(p.yaw);
  for (const o of party) w.run(o, () => {
    o.msg("The world lurches, and you are somewhere else: on top of a tower, under the night sky.", "yellow");
    o.enterLevel(ROOF, depth, { kind: "finale" });
    o.player.yaw = p.yaw;
    o.player.pitch = 0;
    o.updateAim(o.player.yaw);
  });
  const l = g.level;
  const victims = [
    ...l.monsters.filter((m) => !m.avatarOf && m.alive() && (mine(p, m) || m.team === "player")).map((m) => ({ uid: m.uid, player: false, d: Math.hypot(m.px - p.px, m.py - p.py) })),
    ...party.filter((o) => o.level === l).map((o) => ({ uid: o.player.uid, player: true, d: Math.hypot(o.player.px - p.px, o.player.py - p.py) + 10 })),
  ].sort((a, b) => a.d - b.d).map(({ uid, player }) => ({ uid, player }));
  const good = !!p.marks.get("orb_power");
  l.finale = { holder: p.uid, step: "wait", t: 0, looked: 0, victims, next: 0, good };
  tell(g, { k: "finale", s: "begin", holder: p.uid, ward: good });
}

/** Nothing is done up here but walking and looking. */
export function heldStill(g: Game): boolean {
  return isRoof(g.level);
}

/** Everybody on the roof hears of it. */
function tell(host: Game, e: FinaleEvent): void {
  for (const o of host.floor.games) host.world.run(o, () => { o.hooks.sfx?.(e as never); o.hooks.vfx?.(e as never); });
}

/** Each step of the world, from the game that hosts the roof's floor. */
export function tickFinale(host: Game, dt: number): void {
  const l = host.level, f = l.finale;
  if (!f) return;
  const games = host.floor.games, holder = games.find((o) => o.player.uid === f.holder);
  if (!holder) {
    // Gone (left the game): those who were brought along have seen enough.
    for (const o of games) if (o.over === "culled") o.over = "won";
    l.finale = undefined;
    return;
  }
  f.t += dt;
  const go = (s: Step) => {
    f.step = s;
    f.t = 0;
    // Those who came up with them see it coming, and cry out; and again when its light is turned aside.
    if (s === "near") talkMoon(holder);
    if (s.startsWith("say")) tell(host, { k: "finale", s: "say", n: Number(s[3]), holder: f.holder });
    else if (s === "near" || s === "others" || s === "leave") tell(host, { k: "finale", s, holder: f.holder });
    else if (s === "end" || s === "fury") tell(host, { k: "finale", s, holder: f.holder, uid: f.holder, x: holder.player.px, y: holder.player.py, ward: f.good });
  };
  switch (f.step) {
    case "wait":
      // Until the holder turns and looks up at it (or has waited long enough).
      f.looked = looksAtMoon(holder) ? f.looked + dt : 0;
      if (f.looked >= 0.35 || f.t > 40) { tell(host, { k: "finale", s: "sting", holder: f.holder }); go("near"); }
      break;
    case "near":
      if (f.t >= NEAR_SECS + 1.8) { go("cull"); f.next = 0; }
      break;
    case "cull": {
      if (f.t < f.next) break;
      const v = f.victims.shift();
      if (!v) { go("say0"); break; }
      strike(host, l, f, v);
      f.next = f.t + (f.victims.length ? 1 : 1.8);
      break;
    }
    case "say0": if (f.t >= SAYS[0] + 1.8) go("say1"); break;
    case "say1": if (f.t >= SAYS[1] + 1.8) go("say2"); break;
    case "say2": if (f.t >= SAYS[2] + 2.2) go("others"); break;
    case "others": if (f.t >= OTHERS_SECS) go("say3"); break;
    case "say3": if (f.t >= SAYS[3] + 1.5) go("end"); break;
    case "end":
      if (f.good && f.t >= 3.2) go("fury");
      else if (!f.good && f.t >= 2.8) go("say4");
      break;
    case "say4": if (f.t >= SAYS[4] + 2.4) go("over"); break;
    // Charged: it tries again, harder, and can't; it speaks, and goes.
    case "fury": if (f.t >= FURY_SECS + 2) go("say5"); break;
    case "say5": if (f.t >= SAYS[5] + 2.2) go("say6"); break;
    case "say6": if (f.t >= SAYS[6] + 1.2) go("leave"); break;
    case "leave": if (f.t >= LEAVE_SECS) go("over"); break;
    case "over":
      l.finale = undefined;
      holder.player.deathCause = f.good ? "" : "the moon";
      if (f.good) holder.player.marks.set("won_good", 1);
      holder.over = "won";
      holder.msg(f.good ? "The moon is gone, and the Orb is still warm in your hands. You have won!" : "You have won!", "yellow");
      // In single player nobody else is waiting; on a server the room sees to those who were brought along.
      break;
  }
}

/** Two beams from its eyes, and there is nothing left of them: allies and the party alike, the Orb charged or not. Only
 *  whoever holds a charged Orb is spared, and that comes later ("end", "fury"). */
function strike(host: Game, l: Level, f: Finale, v: { uid: number; player: boolean }): void {
  const h = host.floor.games.find((o) => o.player.uid === f.holder);
  if (h) count(h.player, "lost");
  if (v.player) {
    const o = host.floor.games.find((x) => x.player.uid === v.uid && !x.over);
    if (!o) return;
    const q = o.player;
    tell(host, { k: "finale", s: "beam", holder: f.holder, uid: v.uid, x: q.px, y: q.py, player: true });
    q.deathCause = "the moon";
    o.msg("Two beams of purple light strike you, and there is nothing left of you.", "lightmagenta");
    o.over = "culled";
    return;
  }
  const m = l.monsters.find((x) => x.uid === v.uid && x.alive());
  if (!m) return;
  tell(host, { k: "finale", s: "beam", holder: f.holder, uid: v.uid, x: m.px, y: m.py });
  host.killMonster(m, null, "moonbeam");
}

/** Where the beams come from, for a point on the roof: far out along the way to the moon. */
export function moonPoint(dist: number): { x: number; y: number; z: number } {
  const [mx, my, mz] = moonWay();
  return { x: ROOF_X * TILE + mx * dist, y: my * dist, z: ROOF_Y * TILE + mz * dist };
}
