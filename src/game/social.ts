// What players do together, and how they rest, in a shared world: sitting down, parties, teleporting to each other and
// travelling as a group. Nothing here changes the speed of time.
import { addStatus, hasStatus, tileX, tileY } from "./actor";
import type { Game } from "./game";
import type { TravelGoal } from "./explore";
import { PRIVATE, type World } from "./world";

/** You are in combat for this long after giving or taking a blow. */
export const COMBAT_SECS = 5;
const SIT_SECS = 1;
/** How much faster you recover while sitting. */
export const SIT_REGEN = 10;

export interface Sitting { phase: "down" | "sit" | "up"; t: number }
/** Teleporting to a party member. */
export interface Recall { to: number; t: number; dur: number; from: Still; target: Still }
interface Still { x: number; y: number; serial: number; hurt: number }

export function inCombat(g: Game): boolean {
  return g.time - g.lastFight < COMBAT_SECS || g.visibleHostiles().length > 0;
}

// ---------------------------------------------------------------------------
// Resting
// ---------------------------------------------------------------------------

/** Sit down, or get up again. */
export function toggleRest(g: Game): void {
  if (g.sitting) { standUp(g); return; }
  const p = g.player;
  if (!g.canAct() || g.casting || g.recall) return;
  if (inCombat(g)) { g.msg("You can't rest so soon after a fight, or with enemies nearby!", "lightred"); return; }
  if (p.hp >= p.maxHp && p.mp >= p.maxMp) { g.msg("You are already fully rested.", "darkgrey"); return; }
  g.sitting = { phase: "down", t: SIT_SECS };
  addStatus(p, "sitting", 9999);
  g.msg("You sit down to rest.", "lightgrey");
}

export function standUp(g: Game, why?: string): void {
  const s = g.sitting;
  if (!s || s.phase === "up") return;
  // Halfway down is halfway up.
  g.sitting = { phase: "up", t: s.phase === "down" && !why ? SIT_SECS - s.t : SIT_SECS };
  g.msg(why ?? "You get up.", why ? "lightred" : "lightgrey");
}

function tickRest(g: Game, dt: number): void {
  const s = g.sitting, p = g.player;
  if (!s) return;
  s.t -= dt;
  if (s.phase === "down" && s.t <= 0) s.phase = "sit";
  else if (s.phase === "up" && s.t <= 0) { g.sitting = null; p.status.delete("sitting"); }
  else if (s.phase === "sit" && p.hp >= p.maxHp && p.mp >= p.maxMp) standUp(g);
}

// ---------------------------------------------------------------------------
// Teleporting to each other
// ---------------------------------------------------------------------------

const still = (g: Game): Still => ({ x: g.player.px, y: g.player.py, serial: g.actSerial, hurt: g.lastFight });
const stirred = (g: Game, s: Still) => Math.hypot(g.player.px - s.x, g.player.py - s.y) > 0.15 || g.actSerial !== s.serial;

export function startRecall(g: Game, uid: number): void {
  const w = g.world, to = w.games.find((o) => o.player.uid === uid), rules = w.rules;
  if (!rules || !to || to === g || !w.allies(g, to)) { g.msg("They aren't in your party.", "darkgrey"); return; }
  if (g.recall) { endRecall(g, "You stop teleporting."); return; }
  if (!g.canAct() || g.sitting || g.casting) return;
  const no = recallBlocked(g, to);
  if (no) { g.msg(no, "lightred"); return; }
  g.recall = { to: uid, t: rules.recallSecs, dur: rules.recallSecs, from: still(g), target: still(to) };
  g.msg(`You begin to teleport to ${to.player.playerName}. Keep still.`, "lightblue");
  if (rules.recallBoth) to.msg(`${g.player.playerName} is teleporting to you. Keep still.`, "lightblue");
}

function recallBlocked(g: Game, to: Game): string | undefined {
  const there = to.level.branch, who = to.player.playerName;
  if (to.over) return `${who} is dead.`;
  if (inCombat(g)) return "You can't teleport in combat.";
  if (g.world.rules!.recallBoth && g.world.run(to, () => inCombat(to))) return `${who} is in combat.`;
  if (PRIVATE.includes(there) || PRIVATE.includes(g.level.branch)) return "There is no way to them from here.";
  if (g.player.hasOrb) return "The Orb of Zot holds you here.";
  if ((g.plan.get(there)?.runesToEnter ?? 0) > g.player.runes.length) return `You don't have the runes to enter the place where ${who} is.`;
  return undefined;
}

function endRecall(g: Game, why: string): void {
  const to = g.world.games.find((o) => o.player.uid === g.recall?.to);
  g.recall = null;
  g.msg(why, "lightred");
  if (to && g.world.rules!.recallBoth) to.msg(`${g.player.playerName}'s teleport to you was interrupted.`, "lightred");
}

function tickRecall(g: Game, dt: number): void {
  const r = g.recall;
  if (!r) return;
  const w = g.world, to = w.games.find((o) => o.player.uid === r.to), both = w.rules!.recallBoth;
  if (!to || !w.allies(g, to)) { endRecall(g, "There is nobody to teleport to any more."); return; }
  if (stirred(g, r.from) || g.lastFight > r.from.hurt || !g.canAct()) { endRecall(g, "Your teleport is interrupted."); return; }
  if (both && (stirred(to, r.target) || to.lastFight > r.target.hurt)) { endRecall(g, `Your teleport is interrupted: ${to.player.playerName} didn't keep still.`); return; }
  const no = recallBlocked(g, to);
  if (no) { endRecall(g, no); return; }
  r.t -= dt;
  if (r.t > 0) return;
  g.recall = null;
  const x = tileX(to.player), y = tileY(to.player);
  g.effectBurst(g.player.px, g.player.py, 0x80a0ff, 1, "teleport");
  if (to.level === g.level) {
    const at = g.freeSpotNear(x, y, 3, true);
    if (at) g.moveActorTo(g.player, at[0], at[1]);
  } else g.enterLevel(to.level.branch, to.level.depth, { kind: "ally", x, y });
  g.effectBurst(g.player.px, g.player.py, 0x80a0ff, 1, "teleport");
  g.sfx({ k: "teleport", x: g.player.px, y: g.player.py });
  g.msg(`You are with ${to.player.playerName}.`, "lightblue");
}

// ---------------------------------------------------------------------------
// Parties (where not everybody is an ally anyway)
// ---------------------------------------------------------------------------

let nextParty = 1;
export const partyOf = (g: Game): Game[] => g.world.games.filter((o) => g.world.allies(g, o));

export function inviteToParty(g: Game, uid: number): void {
  const to = g.world.games.find((o) => o.player.uid === uid);
  if (!g.world.rules?.pvp || !to || to === g || g.world.allies(g, to)) return;
  to.invites.add(g.player.uid);
  g.msg(`You invite ${to.player.playerName} to your party.`, "lightblue");
  to.msg(`${g.player.playerName} invites you to their party. Press P to answer.`, "lightblue");
}

export function acceptInvite(g: Game, uid: number): void {
  const from = g.world.games.find((o) => o.player.uid === uid);
  if (!from || !g.invites.delete(uid)) return;
  leaveParty(g);
  from.player.party ??= nextParty++;
  g.player.party = from.player.party;
  for (const o of partyOf(g)) o.msg(`${g.player.playerName} ${o === g ? "(you) joined" : "joined"} the party.`, "lightgreen");
}

export function leaveParty(g: Game): void {
  if (g.player.party === undefined) return;
  const rest = partyOf(g).filter((o) => o !== g);
  g.player.party = undefined;
  g.msg("You leave the party.", "lightgrey");
  for (const o of rest) o.msg(`${g.player.playerName} left the party.`, "lightgrey");
  if (rest.length === 1) rest[0].player.party = undefined;
}

// ---------------------------------------------------------------------------
// Travelling as a group (Private Co-op)
// ---------------------------------------------------------------------------

/** `id`: each journey has its own, so that a browser can tell a new one from the last. */
export interface Convoy { id: number; goal: TravelGoal | "explore"; ready: Set<number>; leader: number; going: boolean }

let nextConvoy = 1;

/** Ask for autoexplore or travel, or agree to it. It starts when everybody has; whoever asked first leads. Bots go along anyway. */
export function joinConvoy(g: Game, goal: Convoy["goal"]): void {
  const w = g.world, me = g.player.uid, live = w.games.filter((o) => !o.over && !o.bot);
  if (inCombat(g)) { g.msg("There are monsters nearby!", "lightred"); return; }
  // Whoever asks again while it is going isn't walking any more: it begins anew.
  if (w.convoy?.going) { if (w.convoy.ready.has(me)) w.convoy = undefined; else return; }
  const c = w.convoy ??= { id: nextConvoy++, goal, ready: new Set(), leader: me, going: false };
  c.ready.add(me);
  const missing = live.filter((o) => !c.ready.has(o.player.uid));
  const apart = live.find((o) => o.level !== g.level);
  if (apart) {
    w.convoy = undefined;
    g.msg(`You can only travel together on the same floor. ${apart.player.playerName} is elsewhere.`, "yellow");
    return;
  }
  if (!missing.length) { c.going = true; return; }
  const what = c.goal === "explore" ? "explore" : c.goal === "down" ? "travel to the stairs down" : "travel to the stairs up";
  for (const o of live) o.msg(`${g.player.playerName} is ready to ${what}. Waiting for ${missing.map((m) => m.player.playerName).join(", ")}.`, "lightblue");
}

export function stopConvoy(w: World, by?: Game): void {
  const c = w.convoy;
  if (!c || by && !c.ready.has(by.player.uid)) return;
  w.convoy = undefined;
  if (by) for (const g of w.games) g.msg(g === by ? "You stop travelling." : `${by.player.playerName} stopped travelling.`, "lightgrey");
}

export function tickSocial(g: Game, dt: number): void {
  tickRest(g, dt);
  tickRecall(g, dt);
  const c = g.world.convoy;
  if (c?.going && c.ready.has(g.player.uid) && (g.visibleHostiles().length || hasStatus(g.player, "paralysed"))) stopConvoy(g.world);
}
