// Hell, Pandemonium, the Abyss and Crawl's portal branches: special level layouts (build time)
// and their real-time behaviour (portal timers, the shifting Abyss, hell effects, banishment).
import { dropMarks } from "../game/marks";
import { GXM, GYM, TURN_SECONDS } from "../constants";
import { DATA, type VaultDef } from "../data";
import { oneChanceIn, pick, random2, randomRange, rollDice, shuffle } from "../rng";
import { type BuildContext, type Spawn, buildLevel, carveRect, ensureConnected, layoutCaves, openDiagonalSqueezes, placeVaultAnywhere, spawnMonster, stampVault } from "./builder";
import { F, isSolid } from "./feature";
import type { Level } from "./level";
import { pickMonster, PORTALS } from "./population";
import { prepareVault, pickVault } from "./vault";
import type { Game } from "../game/game";
import { addStatus, tileX, tileY } from "../game/actor";
import { hurtActor, setAlight } from "../game/magic";

// ---------------------------------------------------------------------------
// Identification
// ---------------------------------------------------------------------------

export const HELLS = new Set(["BRANCH_DIS", "BRANCH_GEHENNA", "BRANCH_COCYTUS", "BRANCH_TARTARUS"]);

/** Colour of the gate leading into a branch (used for its arches, and its exits). */
export function gateColour(branch: string | undefined): number | undefined {
  if (!branch) return undefined;
  if (branch === "BRANCH_VESTIBULE" || HELLS.has(branch)) return 0xff3020;
  if (branch === "BRANCH_PANDEMONIUM") return 0xff40ff;
  if (branch === "BRANCH_ABYSS") return 0x8040ff;
  return PORTALS.find((p) => p.branch === branch)?.colour;
}

/** Vaults whose DEPTH (or PLACE) names this branch, e.g. "Sewer", "Pan". */
function vaultsNamed(abbrev: string, filter: (v: VaultDef) => boolean = () => true): VaultDef[] {
  const has = (spec: string | null | undefined) => (spec ?? "").split(",").map((t) => t.trim()).some((t) => !t.startsWith("!") && t.split(":")[0] === abbrev);
  return DATA.vaults.filter((v) => v.map.length > 0 && (has(v.depth) || has(v.place)) && filter(v));
}

const fits = (v: VaultDef, full = false) => Math.max(...v.map.map((r) => r.length)) <= GXM - (full ? 0 : 2) && v.map.length <= GYM - (full ? 0 : 2);

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

export interface SpecialLayout {
  /** Skip the normal random population. */
  noMonsters: boolean;
  /** Extra good items for the portal's treasure. */
  loot: number;
}

const PORTAL_MAPS: Record<string, string> = {
  BRANCH_SEWER: "Sewer", BRANCH_OSSUARY: "Ossuary", BRANCH_ICE_CAVE: "IceCv", BRANCH_VOLCANO: "Volcano", BRANCH_BAZAAR: "Bazaar",
  BRANCH_DESOLATION: "Desolation", BRANCH_NECROPOLIS: "Necropolis", BRANCH_GAUNTLET: "Gauntlet", BRANCH_BAILEY: "Bailey",
};
const VAULT_ROOMS: Record<string, string> = { BRANCH_TROVE: "Trove", BRANCH_WIZLAB: "WizLab" };

/** Lay out a portal branch level; returns undefined for branches built the normal way. */
export function specialLayout(ctx: BuildContext, l: Level, spawns: Spawn[]): SpecialLayout | undefined {
  const b = l.branch;
  if (PORTAL_MAPS[b]) return mapLevel(l, b, spawns);
  if (VAULT_ROOMS[b]) return vaultRoom(l, VAULT_ROOMS[b], spawns);
  if (b === "BRANCH_LABYRINTH") return labyrinth(l, spawns);
  if (b === "BRANCH_ZIGGURAT") return ziggurat(ctx, l);
  if (b === "BRANCH_ARENA") return godMap(l, "Arena", spawns);
  if (b === "BRANCH_CRUCIBLE") return godMap(l, "Crucible", spawns);
  return undefined;
}

/** Okawaru's arena and Makhleb's Crucible: one of Crawl's maps for them, set in solid rock. */
function godMap(l: Level, abbrev: string, spawns: Spawn[]): SpecialLayout {
  const list = vaultsNamed(abbrev, (v) => fits(v) && v.map.length > 2 && (abbrev !== "Crucible" || v.orient === "encompass"));
  const v = pickVault(list);
  const prep = v && prepareVault(v);
  if (prep) stampVault(l, prep, Math.floor((GXM - prep.w) / 2), Math.floor((GYM - prep.h) / 2), spawns);
  else carveRect(l, 30, 25, 20, 20);
  spawns.length = 0;
  // Exit marker for the stairs logic (removed again while the duel / debt lasts).
  if (!l.feat.some((f) => f === F.STAIRS_UP)) { const p = l.randomFloor(); if (p) l.set(p[0], p[1], F.STAIRS_UP); }
  return { noMonsters: true, loot: 0 };
}

/** A whole-level portal map (Crawl's encompass portal vaults). */
function mapLevel(l: Level, b: string, spawns: Spawn[]): SpecialLayout {
  const abbrev = PORTAL_MAPS[b];
  const list = b === "BRANCH_BAILEY"
    ? DATA.vaults.filter((v) => v.tags.some((t) => t.startsWith("bailey_")) && v.orient === "encompass" && fits(v, true))
    : vaultsNamed(abbrev, (v) => v.orient === "encompass" && fits(v, true));
  for (let tries = 0; tries < 6; tries++) {
    const v = pickVault(list);
    const prep = v && prepareVault(v);
    if (!prep || prep.w > GXM || prep.h > GYM) continue;
    // Full-size maps (80x70) lose their outer ring to the level's permanent border.
    stampVault(l, prep, Math.max(0, Math.floor((GXM - prep.w) / 2)), Math.max(0, Math.floor((GYM - prep.h) / 2)), spawns);
    const noMon = v!.tags.includes("no_monster_gen");
    return { noMonsters: noMon || b === "BRANCH_BAZAAR", loot: b === "BRANCH_BAZAAR" ? 0 : 3 + random2(3) };
  }
  layoutCaves(l, 0.42);
  return { noMonsters: false, loot: 4 };
}

/** A treasure vault set in a small cave (troves, wizard's laboratories). */
function vaultRoom(l: Level, abbrev: string, spawns: Spawn[]): SpecialLayout {
  const list = vaultsNamed(abbrev, (v) => fits(v) && !v.tags.includes("dummy"));
  for (let tries = 0; tries < 6; tries++) {
    const v = pickVault(list);
    const prep = v && prepareVault(v);
    if (!prep || prep.w > GXM - 6 || prep.h > GYM - 6) continue;
    if (placeVaultAnywhere(l, prep, spawns, [Math.floor(GXM / 2), Math.floor(GYM / 2)])) break;
  }
  layoutCaves(l, 0.44);
  return { noMonsters: true, loot: 3 + random2(3) };
}

/** A labyrinth: a maze with the exit, treasure and the minotaur at its centre. */
function labyrinth(l: Level, spawns: Spawn[]): SpecialLayout {
  const x0 = 3, y0 = 3, W = 36, H = 31;
  const cell = (cx: number, cy: number): [number, number] => [x0 + 1 + cx * 2, y0 + 1 + cy * 2];
  const seen = new Uint8Array(W * H);
  const stack: [number, number][] = [[random2(W), random2(H)]];
  seen[stack[0][1] * W + stack[0][0]] = 1;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const [x, y] = cell(cx, cy);
    l.set(x, y, F.FLOOR);
    const next = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][])
      .map(([dx, dy]) => [cx + dx, cy + dy, dx, dy] as const)
      .find(([nx, ny]) => nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[ny * W + nx]);
    if (!next) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = next;
    seen[ny * W + nx] = 1;
    l.set(x + dx, y + dy, F.FLOOR);
    stack.push([nx, ny]);
  }
  // A few loops so it isn't a perfect tree.
  for (let k = 0; k < 40; k++) {
    const x = randomRange(x0 + 2, x0 + W * 2 - 2), y = randomRange(y0 + 2, y0 + H * 2 - 2);
    if (isSolid(l.get(x, y)) && ((!isSolid(l.get(x - 1, y)) && !isSolid(l.get(x + 1, y))) || (!isSolid(l.get(x, y - 1)) && !isSolid(l.get(x, y + 1))))) l.set(x, y, F.FLOOR);
  }
  const [mx, my] = cell(Math.floor(W / 2), Math.floor(H / 2));
  carveRect(l, mx - 3, my - 3, 7, 7);
  for (let y = my - 3; y < my + 4; y++) for (let x = mx - 3; x < mx + 4; x++) l.vault[l.idx(x, y)] = 1;
  l.set(mx, my, F.STAIRS_UP);
  for (let i = 0; i < 4; i++) spawns.push({ x: mx - 2 + random2(5), y: my - 2 + random2(5), kind: "item", item: "good" });
  const mino = DATA.monsterByName.get("minotaur");
  if (mino) spawns.push({ x: mx + 2, y: my + 2, kind: "mon", mon: { def: mino } as Spawn["mon"], awake: true });
  const corner = pick([[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]] as [number, number][])!;
  l.arrival = cell(corner[0], corner[1]);
  return { noMonsters: true, loot: 2 };
}

const ZIG_THEMES = ["BRANCH_LAIR", "BRANCH_ORC", "BRANCH_ELF", "BRANCH_SNAKE", "BRANCH_SPIDER", "BRANCH_SWAMP", "BRANCH_SHOALS", "BRANCH_SLIME",
  "BRANCH_VAULTS", "BRANCH_CRYPT", "BRANCH_TOMB", "BRANCH_DEPTHS", "BRANCH_ZOT", "BRANCH_DIS", "BRANCH_GEHENNA", "BRANCH_COCYTUS",
  "BRANCH_TARTARUS", "BRANCH_PANDEMONIUM", "BRANCH_ABYSS"];

/** A ziggurat level: an elliptical hall full of monsters of one kind, growing with each level. */
function ziggurat(ctx: BuildContext, l: Level): SpecialLayout {
  const d = l.depth;
  const cx = Math.floor(GXM / 2), cy = Math.floor(GYM / 2);
  const rx = 16 + Math.min(20, d), ry = 12 + Math.min(18, Math.floor(d * 0.8));
  for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) {
    if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) l.set(x, y, F.FLOOR);
  }
  for (let k = 0; k < 4 + Math.floor(d / 3); k++) {
    const x = randomRange(cx - rx + 6, cx + rx - 6), y = randomRange(cy - ry + 4, cy + ry - 4);
    if (Math.abs(x - cx) < rx - 8) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) l.set(x + i, y + j, F.CRYSTAL);
  }
  l.set(cx - rx + 2, cy, F.STAIRS_UP);
  if (d < 27) l.set(cx + rx - 2, cy, F.STAIRS_DOWN);
  const theme = pick(ZIG_THEMES.filter((b) => (DATA.branches[b]?.population?.length ?? 0) > 0))!;
  l.title = `You enter a ziggurat level of ${DATA.branches[theme].longName}.`;
  const tb = DATA.branches[theme];
  const td = Math.max(1, Math.round(tb.depth * Math.min(1, d / 18)));
  const n = Math.min(55, 6 + Math.floor(d * 1.6));
  const ilevel = 15 + d;
  for (let i = 0; i < n; i++) {
    const def = pickMonster(theme, td, false);
    const p = def && l.randomFloor((x, y) => x > cx - rx + 8);
    if (def && p) {
      const m = spawnMonster(l, def, p[0], p[1], ilevel);
      if (m && !def.unique) m.state = "wander";
    }
  }
  return { noMonsters: true, loot: d === 27 ? 8 : d % 9 === 0 ? 3 : oneChanceIn(3) ? 1 : 0 };
}

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

const HELL_MSGS = [
  "You hear diabolical laughter!", "You smell brimstone.", "You feel a terrible foreboding...", "Something frightening happens.",
  "You sense a hostile presence.", "A gut-wrenching scream fills the air!", "You hear words spoken in a strange and terrible language...",
  "You feel lost and a long, long way from home...",
];
const HELL_ELEMENT: Record<string, [string, string, number]> = {
  BRANCH_DIS: ["BEAM_MMISSILE", "iron shot", 0xa0b0c0], BRANCH_GEHENNA: ["BEAM_FIRE", "hellfire", 0xff4010],
  BRANCH_COCYTUS: ["BEAM_COLD", "freezing blast", 0x90e0ff], BRANCH_TARTARUS: ["BEAM_NEG", "wave of torment", 0x9030c0],
};

/** Per-frame: portal timers, hell effects and the shifting Abyss. */
export function updateSpecial(g: Game, dt: number): void {
  const l = g.level;
  // In Hardcore Mode, timed portals close while you're on their level.
  if (g.hardcore) for (const s of [...l.stairs]) {
    if (s.expires === undefined) continue;
    const before = s.expires;
    s.expires -= dt;
    const name = s.label ?? "portal";
    if (before > 60 && s.expires <= 60) g.msg(`The ${name} is starting to fade.`, "yellow");
    if (before > 20 && s.expires <= 20) g.msg(`The ${name} is about to close!`, "lightred");
    if (s.expires <= 0) {
      l.stairs.splice(l.stairs.indexOf(s), 1);
      l.set(s.x, s.y, F.FLOOR);
      g.hooks.featChanged?.();
      g.effectBurst(s.x + 0.5, s.y + 0.5, 0x8080ff, 0.8, "teleport");
      g.msg(`The ${name} vanishes!`, "yellow");
    }
  }
  if (HELLS.has(l.branch)) {
    g.specialT -= dt;
    if (g.specialT <= 0) {
      g.specialT = 45 + random2(50);
      for (const o of [...g.floor.games]) if (!o.over) g.world.run(o, () => hellEffect(o), null);
    }
  } else if (l.branch === "BRANCH_ABYSS") {
    // As in Crawl, the Abyss never stops changing: a little at a time, all the while, away from where you stand.
    g.specialT -= dt;
    if (g.specialT <= 0 || g.specialT > 10) {
      g.specialT = 2 + Math.random() * 2;
      abyssMorph(g);
    }
  }
}

function hellEffect(g: Game): void {
  const p = g.player, l = g.level;
  g.msg(pick(HELL_MSGS)!, "lightred");
  const roll = random2(3);
  if (roll === 0) {
    const [flav, what, col] = HELL_ELEMENT[l.branch];
    g.vfx("divine", p.px, p.py, col, 0.8);
    hurtActor(g, null, p, rollDice(3, 4 + Math.floor(l.depth / 2)), flav, what);
  } else if (roll === 1) {
    for (let i = 0; i < 1 + random2(2); i++) {
      const def = pickMonster(l.branch, l.depth, false);
      if (def) g.summonAt(tileX(p), tileY(p), "hostile", def, 0, 5)?.marks.set("hell_summon", 1);
    }
  } else {
    const st = l.branch === "BRANCH_DIS" ? "corroded" : l.branch === "BRANCH_GEHENNA" ? "sticky_flame" : l.branch === "BRANCH_COCYTUS" ? "slowed" : "confused";
    if (st === "sticky_flame") setAlight(p, null, 4);
    else addStatus(p, st, 8);
  }
}

/** Banish the player to the Abyss: a fresh Abyss each trip; exits lead back here. */
export function enterAbyss(g: Game, why: string): void {
  const p = g.player;
  const plan = g.plan.get("BRANCH_ABYSS") ?? { id: "BRANCH_ABYSS", parent: null, entryDepth: 1, levels: 7, runesToEnter: 0, rune: "abyssal" };
  if (!g.plan.has("BRANCH_ABYSS")) g.plan.set("BRANCH_ABYSS", plan);
  if (g.level.branch !== "BRANCH_ABYSS") {
    plan.parent = g.level.branch;
    plan.entryDepth = g.level.depth;
    plan.returnX = tileX(p);
    plan.returnY = tileY(p);
  }
  for (const k of [...g.levels.keys()]) if (k.startsWith("BRANCH_ABYSS:")) g.levels.delete(k);
  g.msg(why, "lightmagenta");
  g.flash(0x8040ff);
  g.sfx({ k: "teleport", x: p.px, y: p.py });
  g.specialT = 45 + random2(30);
  g.enterLevel("BRANCH_ABYSS", 1, { kind: "shaft" });
}

/** The Abyss as it is becoming: the level the morphing takes its pieces from, made anew now and then. */
const becoming = new WeakMap<Level, { fresh: Level; uses: number }>();
const STAIRS = new Set<F>([F.STAIRS_DOWN, F.STAIRS_UP, F.BRANCH_DOWN, F.BRANCH_UP, F.EXIT_DUNGEON]);

/** A few patches of the Abyss, out past arm's reach, turn into something else. Nothing under anybody, no stairs, nothing lying there. */
export function abyssMorph(g: Game): void {
  const l = g.level, p = g.player, px = tileX(p), py = tileY(p);
  let b = becoming.get(l);
  if (!b || b.uses >= 14) { b = { fresh: buildLevel(g.ctx, l.branch, l.depth), uses: 0 }; becoming.set(l, b); }
  b.uses++;
  const fresh = b.fresh, lying = new Set(l.items.map((f) => l.idx(f.x, f.y))), stairs = new Set(l.stairs.map((s) => l.idx(s.x, s.y)));
  const mates = l.monsters.filter((m) => m.team === "player");
  const clear = (x: number, y: number) => Math.max(Math.abs(x - px), Math.abs(y - py)) > 6 && mates.every((m) => Math.max(Math.abs(x - m.tx), Math.abs(y - m.ty)) > 3);
  let changed = 0;
  const turned = new Set<number>();
  for (let n = 6 + random2(5), tries = 0; n > 0 && tries < 60; tries++) {
    const a = Math.random() * Math.PI * 2, d = 7 + Math.random() * 14;
    const cx = Math.round(px + Math.cos(a) * d), cy = Math.round(py + Math.sin(a) * d), r = 2 + Math.random() * 2.2;
    if (cx < 2 || cy < 2 || cx >= l.w - 2 || cy >= l.h - 2) continue;
    n--;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 1 || y < 1 || x >= l.w - 1 || y >= l.h - 1 || Math.hypot(x - cx, y - cy) > r || !clear(x, y)) continue;
      const i = l.idx(x, y);
      if (lying.has(i) || stairs.has(i) || STAIRS.has(l.feat[i] as F) || l.monsterAt(x, y)) continue;
      const f = STAIRS.has(fresh.feat[i] as F) ? F.FLOOR : (fresh.feat[i] as F);
      if (f === l.feat[i]) continue;
      l.set(x, y, f);
      l.vault[i] = fresh.vault[i];
      turned.add(i);
      l.clouds.delete(i);
      l.markers.delete(i);
      const t = fresh.traps.get(i);
      if (t) l.traps.set(i, t); else l.traps.delete(i);
      changed++;
      // Now and then something comes with it.
      const m = fresh.monsters.find((o) => o.tx === x && o.ty === y);
      if (m && l.monsters.length < 60 && !isSolid(f)) { fresh.removeMonster(m); l.placeMonster(m, x, y); }
    }
  }
  if (!changed) return;
  dropMarks(l, (x, y) => turned.has(l.idx(Math.floor(x), Math.floor(y))));
  // Joining it up may wall in a small pocket: never one that somebody stands in.
  const keep = new Map<number, F>();
  for (const o of [p, ...mates]) for (let y = tileY(o) - 3; y <= tileY(o) + 3; y++) for (let x = tileX(o) - 3; x <= tileX(o) + 3; x++)
    if (l.inBounds(x, y) && !isSolid(l.get(x, y))) keep.set(l.idx(x, y), l.get(x, y));
  ensureConnected(l);
  openDiagonalSqueezes(l);
  for (const [i, f] of keep) if (isSolid(l.feat[i] as F)) l.set(i % l.w, Math.floor(i / l.w), f);
  g.flow = null;
  g.flowTile = -1;
}

/** The Abyss shifts: everything out of your immediate surroundings is replaced (as when you are teleported in it). */
export function abyssShift(g: Game): void {
  const l = g.level;
  const p = g.player;
  const R = 9;
  const px = tileX(p), py = tileY(p);
  const near = (x: number, y: number) => Math.max(Math.abs(x - px), Math.abs(y - py)) <= R;
  const fresh = buildLevel(g.ctx, l.branch, l.depth);
  for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
    if (near(x, y)) continue;
    const i = l.idx(x, y);
    l.feat[i] = fresh.feat[i];
    l.vault[i] = fresh.vault[i];
    l.explored[i] = 0;
    l.clouds.delete(i);
    l.markers.delete(i);
    l.traps.delete(i);
    const t = fresh.traps.get(i);
    if (t) l.traps.set(i, t);
  }
  dropMarks(l, (x, y) => !near(Math.floor(x), Math.floor(y)));
  for (const m of [...l.monsters]) if (!near(m.tx, m.ty) && m.team !== "player") l.removeMonster(m);
  for (const m of fresh.monsters) if (!near(m.tx, m.ty) && !l.monsterAt(m.tx, m.ty)) l.placeMonster(m, m.tx, m.ty);
  const runeHeld = (r: string) => p.runes.includes(r) || l.items.some((f) => near(f.x, f.y) && f.item.cls === "rune" && f.item.sub === r);
  l.items = [...l.items.filter((f) => near(f.x, f.y)), ...fresh.items.filter((f) => !near(f.x, f.y) && !(f.item.cls === "rune" && runeHeld(f.item.sub)))];
  l.stairs = [...l.stairs.filter((s) => near(s.x, s.y)), ...fresh.stairs.filter((s) => !near(s.x, s.y))];
  // Always leave a way out (and onward) somewhere in the new Abyss.
  const need: [F, string, number][] = [[F.BRANCH_UP, "gateway out of the Abyss", 0]];
  if (l.depth < 7) need.push([F.STAIRS_DOWN, "abyssal staircase", l.depth + 1]);
  for (const [feat, label, dd] of need) {
    if (l.stairs.some((s) => s.feat === feat)) continue;
    const at = l.randomFloor((x, y) => !near(x, y) && !l.monsterAt(x, y));
    if (!at) continue;
    l.set(at[0], at[1], feat);
    const plan = g.plan.get("BRANCH_ABYSS");
    l.stairs.push(feat === F.BRANCH_UP
      ? { x: at[0], y: at[1], feat, idx: 0, destBranch: plan?.parent ?? "BRANCH_DEPTHS", destDepth: plan?.entryDepth ?? 1, label }
      : { x: at[0], y: at[1], feat, idx: 0, destBranch: "BRANCH_ABYSS", destDepth: dd, label });
  }
  ensureConnected(l);
  openDiagonalSqueezes(l);
  l.dirty = true;
  g.flow = null;
  g.flowTile = -1;
  g.msg("The Abyss shifts around you!", "lightmagenta");
  g.vfx("divine", p.px, p.py, 0x8040ff, 1.6);
  g.hooks.levelChanged?.();
}

/** Spells of banishment, distortion and the like. Returns true if the player was sent away. */
export function banishPlayer(g: Game, by: string): boolean {
  if (g.level.branch === "BRANCH_ABYSS") { g.teleportPlayer(); return false; }
  enterAbyss(g, `${by} You are cast into the Abyss!`);
  return true;
}

