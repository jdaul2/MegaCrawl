// Now and then something with wings comes in from the sky: over a balcony, while somebody is out on it or near it. It is
// seen far off first, and takes a while to get here (level.incoming); the renderer shows it on its way (render/approach.ts).
import { DATA, type MonsterDef } from "../data";
import { balconyCell } from "../dungeon/balcony";
import { spawnMonster } from "../dungeon/builder";
import { absDepth, pickMonster } from "../dungeon/population";
import { rand } from "../rng";
import { tileX, tileY } from "./actor";
import { cap } from "./combat";
import type { Game } from "./game";

/** Seconds between looks, the chance at each, and the quiet after one has come. */
const LOOK = 12, CHANCE = 0.12, QUIET = 150;
/** How near a balcony somebody has to be, in tiles. */
const NEAR = 7;
/** Seconds from far off to the ledge, and how long it will circle if there is nowhere to land. */
export const APPROACH = 16;
const CIRCLE = 20;

/** Something of this floor that flies: what lives here, or failing that a bat or a harpy of about this depth. */
function flier(g: Game): MonsterDef | undefined {
  const l = g.level;
  for (let i = 0; i < 40; i++) {
    const d = pickMonster(l.branch, l.depth, false);
    if (d && (d.flags.includes("fly") || d.flags.includes("flies")) && !d.unique) return d;
  }
  const deep = absDepth(l.branch, l.depth);
  const ids = deep < 4 ? ["MONS_BAT"] : deep < 9 ? ["MONS_BAT", "MONS_HARPY", "MONS_HORNET"] : deep < 15 ? ["MONS_HARPY", "MONS_VAMPIRE_BAT", "MONS_WYVERN"] : ["MONS_HIPPOGRIFF", "MONS_WYVERN", "MONS_SHADOW_DRAGON"];
  const id = ids[Math.floor(rand() * ids.length)];
  return DATA.monsters[id];
}

/** Once for each floor being played on. */
export function tickArrivals(g: Game, dt: number): void {
  const l = g.level, f = g.floor;
  if (!l.balconies?.length || l.branch === "BRANCH_TEMPLE") return;
  const games = (g.floor?.games ?? [g]).filter((v) => !v.over);
  land(g, games);
  if ((f.flyT -= dt) > 0) return;
  f.flyT = LOOK;
  if (rand() > CHANCE) return;
  for (const [i, b] of l.balconies.entries()) {
    const [x, y] = balconyCell(b, 2, 0);
    const by = games.find((v) => Math.hypot(v.player.px - (x + 0.5), v.player.py - (y + 0.5)) < NEAR && l.los(tileX(v.player), tileY(v.player), x, y));
    if (!by || l.monsterAt(x, y) || l.incoming?.some((a) => a.b === i)) continue;
    const def = flier(g);
    if (!def) return;
    (l.incoming ??= []).push({ id: def.id, b: i, from: g.time, at: g.time + APPROACH });
    f.flyT = QUIET;
    for (const v of games) if (Math.hypot(v.player.px - (x + 0.5), v.player.py - (y + 0.5)) < NEAR + 4) v.msg("Something with wings is flying this way, far out in the open sky.", "yellow");
    return;
  }
}

/** Those that have come all the way land on the ledge, where there is room. */
function land(g: Game, games: Game[]): void {
  const l = g.level;
  if (!l.incoming?.length) return;
  for (const a of [...l.incoming]) {
    if (g.time < a.at) continue;
    const b = l.balconies[a.b], def = DATA.monsters[a.id];
    const taken = (x: number, y: number) => !!l.monsterAt(x, y) || games.some((v) => tileX(v.player) === x && tileY(v.player) === y);
    const spot = b && [0, -1, 1].map((i) => balconyCell(b, 2, i)).find(([x, y]) => !taken(x, y));
    // Nowhere to land: it circles a while, and then goes away again.
    if (b && def && !spot && g.time < a.at + CIRCLE) continue;
    l.incoming = l.incoming.filter((o) => o !== a);
    if (!spot || !def) continue;
    const [x, y] = spot, m = spawnMonster(l, def, x, y, absDepth(l.branch, l.depth));
    if (!m) continue;
    m.state = "wander";
    m.marks.set("flew_in", g.time);
    g.vfx("wind", x + 0.5, y + 0.5, 0xffffff);
    for (const v of games) if (Math.hypot(v.player.px - (x + 0.5), v.player.py - (y + 0.5)) < NEAR + 4) v.msg(`${cap(m.name(false))} swoops in from the open sky!`, "lightred");
  }
}
