// Who comes after you when you take the stairs: as in Crawl (mon-transit.cc), enemies right beside you.
import { F, isSolid } from "../dungeon/feature";
import { hasStatus, tileX, tileY } from "./actor";
import { canEnter, immobile } from "./ai";
import type { Game } from "./game";
import type { Monster } from "./monster";

/** Crawl's mons_class_can_use_stairs: the mindless dead, and some that belong where they are. */
const STAY = /^(zombie|skeleton|simulacrum|spectral thing|silent spectre|geryon|royal jelly|ball lightning|(eldritch |starspawn )?tentacle( segment)?)$/i;
const DRY = ["land", "amphibious", "amphibious_lava"];
/** How far from the stairs there may be room for them, in steps. */
const ROOM = 8;

/** Whether an enemy comes after you through the stairs you're on, which lead to `branch`. */
export function pursues(g: Game, m: Monster, branch: string): boolean {
  const p = g.player;
  if (m.team !== "hostile" || m.avatarOf || !m.alive() || m.state !== "hunt" || m.foeUid !== p.uid) return false;
  if (Math.max(Math.abs(m.tx - tileX(p)), Math.abs(m.ty - tileY(p))) > 1) return false;
  if (m.stationary() || m.summonedFor > 0 || m.marks.get("raised") || !DRY.includes(m.def.habitat) || STAY.test(m.def.name)) return false;
  if (m.def.name.toLowerCase() === "orb guardian" && !p.hasOrb) return false;
  if (immobile(m) || ["paralysed", "petrified", "netted", "dazed", "confused"].some((s) => hasStatus(m, s))) return false;
  // Into portals and Pandemonium you go alone.
  return branch === g.level.branch || branch !== "BRANCH_PANDEMONIUM" && !g.plan.get(branch)?.portal;
}

/** The nearest room for a monster that it could have walked to from (x, y). */
export function landing(g: Game, m: Monster, x: number, y: number): [number, number] | undefined {
  const l = g.level, seen = new Set([l.idx(x, y)]);
  let edge: [number, number][] = [[x, y]];
  for (let d = 0; d < ROOM && edge.length; d++) {
    const next: [number, number][] = [];
    for (const [cx, cy] of edge) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy, i = l.idx(nx, ny);
      if (!l.inBounds(nx, ny) || seen.has(i)) continue;
      seen.add(i);
      const f = l.get(nx, ny);
      if (isSolid(f) || f === F.LAVA && !m.flies() || f === F.DEEP_WATER && !m.amphibious()) continue;
      if (f !== F.TRAP && canEnter(g, m, nx, ny)) return [nx, ny];
      next.push([nx, ny]);
    }
    edge = next;
  }
  return undefined;
}

/** It has arrived and is still after you. */
export function resumeHunt(g: Game, m: Monster): void {
  m.state = "hunt";
  m.goalX = tileX(g.player);
  m.goalY = tileY(g.player);
  m.lastSawFoe = g.time;
  m.wanderX = m.wanderY = -1;
}
