// Traps (Crawl 0.34 traps.cc). Random traps are placed per level with Crawl's weights; vault traps keep
// their named type. Traps are always visible. Walking onto one needs a deliberate push (the real-time
// version of Crawl's "Really step onto that trap?" prompt). Shafts are taken with '>'.
import { TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { oneChanceIn, random2, random2avg, randomRange, weighted, xChanceInY } from "../rng";
import { type Actor, addStatus, hasStatus, tileX, tileY } from "./actor";
import { cap } from "./combat";
import type { Game } from "./game";
import type { Monster } from "./monster";
import { mutPetrifyImmune } from "./mutations";

export type TrapType = "teleport" | "dispersal" | "shaft" | "alarm" | "tyrant" | "archmage" | "harlequin" | "devourer" | "zot" | "net" | "web" | "golubria" | "plate";

export interface Trap {
  type: TrapType;
  /** Dispersal traps go dormant for a few turns after firing (seconds left). */
  dormant?: number;
}

export const TRAP_NAME: Record<TrapType, string> = {
  teleport: "teleport trap", dispersal: "dispersal trap", shaft: "shaft", alarm: "alarm trap", tyrant: "tyrant's trap",
  archmage: "archmage's trap", harlequin: "harlequin's trap", devourer: "devourer's trap", zot: "Zot trap", net: "net trap",
  web: "web", golubria: "passage of Golubria", plate: "pressure plate",
};
/** Crawl tile (public/tiles/dngn/traps) for each trap. */
export const TRAP_TILE: Record<TrapType, string> = {
  teleport: "teleport", dispersal: "dispersal", shaft: "shaft", alarm: "alarm", tyrant: "tyrant", archmage: "archmage",
  harlequin: "harlequin0", devourer: "devourer", zot: "zot", net: "net", web: "cobweb_NESW", golubria: "passage_of_golubria", plate: "pressure_plate",
};

/** Short explanations for the look command. */
export const TRAP_HELP: Record<TrapType, string> = {
  teleport: "Stepping on it teleports you elsewhere on the level.",
  dispersal: "It blinks you and every creature in sight a short distance.",
  shaft: "Press > while standing on it to drop to the next level.",
  alarm: "It wails loudly and tells every monster on the level where you are.",
  tyrant: "It weakens you and makes nearby foes mighty.",
  archmage: "It drains your magic and empowers nearby foes' spells.",
  harlequin: "It laces nearby foes' attacks with chaos.",
  devourer: "Its acid corrodes your equipment.",
  zot: "It invokes the power of Zot against you.",
  net: "It drops a net on you.",
  web: "You may get stuck in it.",
  golubria: "A passage to another gateway on this level.",
  plate: "A pressure plate.",
};

const BRANCH_DEPTHS = (b: string) => DATA.branches[b]?.depth ?? 1;

/** random_trap_for_place */
export function randomTrapType(branch: string, depth: number, absDepth: number): TrapType | null {
  if (branch === "BRANCH_ZOT" && oneChanceIn(2)) return "zot";
  if (random2(1 + absDepth) > 14 && oneChanceIn(3)) return "zot";
  const shaftOk = depth < BRANCH_DEPTHS(branch) && branch !== "BRANCH_ZOT";
  const tyrant = ["BRANCH_ORC", "BRANCH_SNAKE", "BRANCH_VAULTS"].includes(branch);
  const archmage = ["BRANCH_SNAKE", "BRANCH_ELF", "BRANCH_DEPTHS"].includes(branch);
  const harlequin = ["BRANCH_DEPTHS", "BRANCH_ZOT"].includes(branch);
  const devourer = branch === "BRANCH_SLIME";
  const w: [TrapType, number][] = [
    ["dispersal", 4], ["teleport", 5], ["shaft", shaftOk ? 4 : 0], ["alarm", absDepth > 3 ? 5 : 0],
    ["tyrant", tyrant ? 3 : 0], ["archmage", archmage ? 3 : 0], ["harlequin", harlequin ? 2 : 0], ["devourer", devourer ? 2 : 0],
  ];
  return weighted(w.filter(([, n]) => n > 0)) ?? null;
}

function typeFromName(name: string | undefined, branch: string, depth: number, absDepth: number): TrapType | null {
  const n = (name ?? "").toLowerCase();
  for (const t of Object.keys(TRAP_NAME) as TrapType[]) if (n.includes(t)) return t;
  if (n.includes("tele")) return "teleport";
  return randomTrapType(branch, depth, absDepth);
}

/** After a level is built: type the vault traps and place Crawl's random traps (_place_traps). */
export function placeTraps(l: Level, absDepth: number): void {
  for (let i = 0; i < l.feat.length; i++) {
    if (l.feat[i] !== F.TRAP) continue;
    const t = typeFromName(l.trapSpecs.get(i), l.branch, l.depth, absDepth);
    if (t) l.traps.set(i, { type: t });
    else l.feat[i] = F.FLOOR;
  }
  l.trapSpecs.clear();
  if (l.branch === "BRANCH_TEMPLE") return;
  let n = random2avg(2 * (1 + Math.floor(absDepth / 10)), 2);
  if (l.branch === "BRANCH_SNAKE") n += 2;
  else if (l.branch === "BRANCH_VAULTS") n += 1;
  const nearStairs = (x: number, y: number) => l.stairs.some((s) => Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) <= 2);
  for (let k = 0; k < n; k++) {
    for (let tries = 0; tries < 200; tries++) {
      const x = 1 + random2(l.w - 2), y = 1 + random2(l.h - 2);
      const i = l.idx(x, y);
      if (l.feat[i] !== F.FLOOR || l.vault[i] || l.mgrid[i] || nearStairs(x, y)) continue;
      // Only in open areas, so a trap never plugs a corridor (autoexplore routes around traps).
      let open = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (l.get(x + dx, y + dy) === F.FLOOR) open++;
      if (open < 8) continue;
      const t = randomTrapType(l.branch, l.depth, absDepth);
      if (t) { l.feat[i] = F.TRAP; l.traps.set(i, { type: t }); }
      break;
    }
  }
}

export function trapAt(l: Level, x: number, y: number): Trap | undefined {
  return l.inBounds(x, y) ? l.traps.get(l.idx(x, y)) : undefined;
}

export function trapName(t: Trap): string {
  return TRAP_NAME[t.type];
}

function removeTrap(g: Game, x: number, y: number): void {
  const l = g.level;
  l.traps.delete(l.idx(x, y));
  l.set(x, y, F.FLOOR);
  g.hooks.featChanged?.();
}

function hostilesInSight(g: Game, x: number, y: number): Monster[] {
  return g.level.monsters.filter((m) => m.alive() && m.team === "hostile" && !m.isFirewood() && g.level.los(x, y, m.tx, m.ty));
}

function zotTrap(g: Game): void {
  const p = g.player;
  g.msg("The power of Zot is invoked against you!", "lightmagenta");
  g.flash(0xa000a0);
  const effects: [() => void, number][] = [
    [() => { addStatus(p, "blind", TURN_SECONDS * randomRange(15, 20)); g.msg("You are blinded!", "lightred"); }, 4],
    [() => { addStatus(p, "slowed", TURN_SECONDS * 10); addStatus(p, "weak", TURN_SECONDS * 15); g.msg("Your body is wracked with magical contamination!", "lightmagenta"); }, 4],
    [() => { addStatus(p, "paralysed", TURN_SECONDS * (2 + random2(4))); g.msg("You suddenly lose the ability to move!", "lightred"); }, 1],
    [() => { p.mp = 0; g.msg("You feel your magic drain away.", "magenta"); }, 2],
    [() => { if (mutPetrifyImmune(p)) { g.msg("Your stone body is unaffected.", "lightgrey"); return; } addStatus(p, "paralysed", TURN_SECONDS * 4); addStatus(p, "petrified", TURN_SECONDS * 4); g.msg("You turn to stone!", "lightred"); }, 1],
    [() => { addStatus(p, "vulnerable", TURN_SECONDS * (5 + random2(15))); g.msg("Your willpower is stripped away!", "magenta"); }, 4],
    [() => {
      // Word of recall: monsters elsewhere on the level are called to you.
      g.msg("You hear a word of recall!", "lightred");
      const far = g.level.monsters.filter((m) => m.team === "hostile" && !m.isFirewood() && !m.stationary() && !g.seen.has(m.uid)).slice(0, 2 + random2(3));
      for (const m of far) { const s = g.freeSpotNear(tileX(p), tileY(p), 4, true); if (s) { g.moveActorTo(m, s[0], s[1]); m.state = "hunt"; } }
    }, 3],
    [() => {
      const pool = ["sun demon", "reaper", "soul eater", "green death", "blizzard demon", "balrug", "cacodemon", "hellion", "tormentor"].filter((n) => DATA.monsterByName.has(n));
      const def = DATA.monsterByName.get(pool[random2(pool.length)]);
      if (def && g.summonAt(tileX(p), tileY(p), "hostile", def, TURN_SECONDS * 40)) g.msg("You sense a hostile presence.", "lightred");
    }, 3],
    [() => {
      const def = DATA.monsterByName.get("eldritch tentacle");
      if (def && g.summonAt(tileX(p), tileY(p), "hostile", def, TURN_SECONDS * 15, 4)) g.msg("A gash in reality opens, and a tentacle reaches through!", "lightred");
    }, 1],
    [() => {
      const def = DATA.monsterByName.get("twister");
      if (def && g.summonAt(tileX(p), tileY(p), "hostile", def, TURN_SECONDS * 20)) g.msg("A huge vortex of air appears!", "lightred");
    }, 1],
  ];
  weighted(effects)?.();
}

/** trap_def::trigger. Returns true if the trap fired. */
export function triggerTrap(g: Game, a: Actor, x: number, y: number): boolean {
  const t = trapAt(g.level, x, y);
  if (!t || (t.dormant ?? 0) > 0) return false;
  const p = g.player;
  const you = a.isPlayer;
  const m = you ? undefined : (a as Monster);
  // Traps only go off where the player can see (Crawl: see_cell_no_trans).
  if (!g.level.los(tileX(p), tileY(p), x, y)) return false;
  if (you && p.worships("Ashenzari", 4)) { g.msg("Ashenzari protects you from the trap.", "lightcyan"); return false; }
  g.sfx({ k: "trapGo", x, y, trap: t.type });
  const smart = m ? m.def.intelligence === "human" : true;
  const who = you ? "You" : cap(a.name(true));
  const name = trapName(t);
  const burst = (style: string, col: number) => g.effectBurst(x + 0.5, y + 0.5, col, 0.8, style);
  switch (t.type) {
    case "teleport":
      g.msg(you ? `You enter a ${name}!` : `${who} enters a ${name}!`, you ? "lightblue" : "lightgrey");
      burst("teleport", 0x6080ff);
      if (you) g.teleportPlayer();
      else {
        const s = g.level.randomFloor((fx, fy) => !g.level.monsterAt(fx, fy));
        if (s) g.moveActorTo(a, s[0], s[1]);
      }
      return true;
    case "dispersal":
      g.msg(you ? `You enter a ${name}!` : `${who} enters a ${name}!`, "lightmagenta");
      burst("blink", 0xc080ff);
      for (const o of g.level.monsters) if (o.alive() && !o.stationary() && g.level.los(x, y, o.tx, o.ty)) g.blinkActor(o, 4);
      g.blinkActor(p, 4);
      t.dormant = TURN_SECONDS * randomRange(4, 7);
      return true;
    case "shaft":
      // The player jumps down shafts with '>'; hostile monsters sometimes fall through.
      if (you || !m || m.team !== "hostile" || m.flies() || oneChanceIn(4)) return false;
      if (g.seen.has(m.uid)) g.msg(`${who} falls through a shaft! The shaft crumbles and collapses.`, "lightgrey");
      g.removeMonster(m);
      removeTrap(g, x, y);
      return true;
    case "alarm": {
      g.msg(you ? "You set off the alarm!" : `${who} ${smart ? "pulls" : "sets off"} the alarm!`, "lightred");
      if (hasStatus(p, "silenced")) g.msg("The alarm trap vibrates slightly, failing to make a sound.", "darkgrey");
      else { g.msg("The alarm trap emits a blaring wail!", "yellow"); g.noise(x, y, 40); }
      // Sentinel's mark: every monster knows where you are for a while.
      addStatus(p, "sentinel_mark", TURN_SECONDS * 30);
      for (const o of g.level.monsters) if (o.team === "hostile" && !o.isFirewood()) { if (o.state === "asleep") o.state = "hunt"; o.goalX = tileX(p); o.goalY = tileY(p); o.lastSawFoe = g.time; }
      burst("BEAM_MMISSILE", 0xff4040);
      removeTrap(g, x, y);
      return true;
    }
    case "tyrant": {
      g.msg(you ? "You enter a tyrant's trap." : `${who} ${smart ? "invokes a tyrant's trap upon you" : "sets off a tyrant's trap"}!`, "lightred");
      const secs = TURN_SECONDS * (10 + random2(5));
      addStatus(p, "weak", secs);
      const mons = hostilesInSight(g, x, y);
      for (const o of mons) addStatus(o, "might", secs * 2);
      g.msg(mons.length ? "Your strength is siphoned away as your foes grow stronger!" : "Your strength is siphoned away, and you feel your attacks grow feeble!", "lightred");
      burst("buff:might", 0xff4020);
      return true;
    }
    case "archmage": {
      g.msg(you ? "You enter an archmage's trap." : `${who} ${smart ? "invokes an archmage's trap upon you" : "sets off an archmage's trap"}!`, "lightred");
      const drain = Math.min(p.mp, Math.max(1, Math.floor(p.mp / 3)));
      p.mp -= drain;
      const mons = hostilesInSight(g, x, y).filter((o) => o.spells.length);
      for (const o of mons) addStatus(o, "empowered", TURN_SECONDS * (20 + random2(8)));
      g.msg(mons.length ? "Your power is siphoned away as your foes' spells are empowered!" : "Your power is siphoned away!", "lightred");
      burst("hex", 0x8040ff);
      return true;
    }
    case "harlequin": {
      const mons = hostilesInSight(g, x, y);
      if (you) g.msg("You enter a harlequin's trap.", "lightgrey");
      for (const o of mons) addStatus(o, "chaos_lace", TURN_SECONDS * (20 + random2(8)));
      if (mons.length) g.msg("Their attacks are laced with chaos!", "lightmagenta");
      burst("strike:BEAM_CHAOS:", 0xff40ff);
      return true;
    }
    case "devourer":
      if (you) g.msg("You enter a devourer's trap.", "lightgrey");
      if (xChanceInY(3, 4)) {
        addStatus(p, "corroded", TURN_SECONDS * 15);
        g.msg("The trap's stomach acid corrodes your equipment!", "lightred");
        g.effectBurst(p.px, p.py, 0xd0ff30, 0.6, "BEAM_ACID");
      }
      return true;
    case "zot":
      if (!you && !smart) return false;
      if (!you) g.msg(`${who} invokes the power of Zot upon you!`, "lightred");
      else g.msg("You enter the Zot trap.", "lightmagenta");
      zotTrap(g);
      return true;
    case "net":
    case "web":
      if (!you) return false;
      if (t.type === "web" && oneChanceIn(3)) { g.msg("You pick your way through the web.", "lightgrey"); return true; }
      if (t.type === "net" && random2avg(2 * p.evasion(), 2) > 18 + Math.floor(g.depthLevel() / 2)) { g.msg("You avoid being caught in a net.", "lightgrey"); return true; }
      addStatus(p, "netted", TURN_SECONDS * (3 + random2(3)));
      // What it is that holds you: only to look at.
      if (t.type === "web") p.status.set("webbed", p.status.get("netted") ?? 0);
      g.msg(t.type === "web" ? "You are caught in the web!" : "A large net falls onto you!", "lightred");
      return true;
    case "golubria": {
      const others = [...g.level.traps].filter(([i, o]) => o.type === "golubria" && i !== g.level.idx(x, y)).map(([i]) => i);
      const free = others.filter((i) => !g.level.monsterAt(i % g.level.w, Math.floor(i / g.level.w)));
      if (!free.length) { if (you) g.msg("This passage doesn't lead anywhere!", "darkgrey"); return false; }
      const d = free[random2(free.length)];
      g.msg(you ? "You enter the passage of Golubria." : `${who} enters the passage of Golubria.`, "lightblue");
      g.moveActorTo(a, d % g.level.w, Math.floor(d / g.level.w));
      removeTrap(g, x, y);
      return true;
    }
    case "plate":
      if (you) g.msg("You step on a pressure plate. Somewhere, something clicks.", "lightgrey");
      return true;
  }
  return false;
}

/** Called each frame: dormant dispersal traps wake up. */
export function updateTraps(g: Game, dt: number): void {
  for (const t of g.level.traps.values()) if (t.dormant) t.dormant = Math.max(0, t.dormant - dt);
}

/** Monsters avoid traps, except intelligent hostiles hunting you, who sometimes deliberately invoke one. */
export function monsterAvoidsTrap(g: Game, m: Monster, x: number, y: number): boolean {
  const t = trapAt(g.level, x, y);
  if (!t) return false;
  if (m.team !== "hostile" || m.state !== "hunt") return true;
  if (m.def.intelligence === "human" && ["alarm", "tyrant", "archmage", "harlequin", "zot"].includes(t.type)) return !oneChanceIn(3);
  if (m.def.intelligence !== "human" && ["teleport", "dispersal", "shaft"].includes(t.type)) return !oneChanceIn(4);
  return true;
}

export { hostilesInSight };
