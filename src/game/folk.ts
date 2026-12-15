// What a floor has been: a goblin warren, a flooded cellar, an abandoned garrison, an old chapel, a collapsed mine. It decides what
// the floor is dressed with (render/themes.ts themeFor), which scenes are laid out, and some of who lives there. Also the large
// sights some floors have, what can be sensed of a branch near its entrance, and the signs that a notorious creature is about.
import { spawnMonster } from "../dungeon/builder";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { absDepth } from "../dungeon/population";
import { DATA } from "../data";
import { oneChanceIn, pick, rand, random2, shuffle } from "../rng";
import { chestAt } from "./chests";
import type { Game } from "./game";
import { addRemains, addStain } from "./marks";
import type { Piece, PieceKind } from "./setpieces";

export type Folk = "warren" | "cellar" | "garrison" | "chapel" | "mine";

interface FolkDef {
  /** On which floors of the Dungeon. */
  from: number;
  to: number;
  /** Told once, on arrival. */
  hint: string[];
  /** Scenes that belong there (setpieces.ts). */
  scenes: string[];
  /** Who has moved in: they take the place of others that are no weaker. */
  who: string[];
}

export const FOLK: Record<Folk, FolkDef> = {
  warren: { from: 2, to: 7, hint: ["The air smells of smoke, old stew and wet fur.", "Somebody has gnawed on the door posts."], scenes: ["kitchen", "fireside"], who: ["goblin", "hobgoblin"] },
  cellar: { from: 2, to: 10, hint: ["Somewhere, water is running where it shouldn't.", "The floor is damp, and smells of old wine."], scenes: ["library", "tavern"], who: ["rat", "bullfrog", "adder"] },
  garrison: { from: 4, to: 15, hint: ["Boots have worn a groove in the floor here. None of them lately.", "Faded colours hang on the walls. Nobody answers to them now."], scenes: ["piles", "laststand", "barred"], who: [] },
  chapel: { from: 4, to: 15, hint: ["It is very quiet here, as if something were listening.", "The smell of candle wax hangs in the air."], scenes: ["pews", "shrine"], who: [] },
  mine: { from: 4, to: 13, hint: ["The timbers creak. Dust trickles from the ceiling.", "Pick marks cover the walls, and stop all at once."], scenes: ["cart", "camp"], who: ["kobold"] },
};
const CHANCE = 0.6;

const isFloor = (l: Level, x: number, y: number) => l.get(x, y) === F.FLOOR;
const taken = (l: Level, x: number, y: number) => !!chestAt(l, x, y) || !!l.vault[l.idx(x, y)] || !!l.pieces?.some((p) => p.x === x && p.y === y) || l.items.some((i) => i.x === x && i.y === y);

function add(l: Level, kind: PieceKind, x: number, y: number, o: Partial<Piece> = {}): Piece {
  const p: Piece = { kind, x, y, s: {}, ...o };
  (l.pieces ??= []).push(p);
  return p;
}

/** The middle of a square of open floor reaching `r` each way, at least `far` from any stairs. */
function clearing(l: Level, r: number, far = 4): [number, number] | undefined {
  for (let n = 0; n < 900; n++) {
    const x = 2 + r + random2(l.w - 4 - r * 2), y = 2 + r + random2(l.h - 4 - r * 2);
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r && ok; dx++) if (!isFloor(l, x + dx, y + dy) || taken(l, x + dx, y + dy) || l.traps.has(l.idx(x + dx, y + dy))) ok = false;
    if (ok && !l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < far + r)) return [x, y];
  }
  return undefined;
}

/** On a newly made floor, before anything else is laid out there. */
export function settleFolk(g: Game): void {
  const l = g.level;
  if (l.branch === "BRANCH_DUNGEON" && rand() < CHANCE) {
    // No two floors in a row are alike, as far as there is a choice.
    const plan = g.plan.get("BRANCH_DUNGEON") as { folk?: Folk[] } | undefined, had = plan?.folk?.slice(-2) ?? [];
    const can = (Object.keys(FOLK) as Folk[]).filter((k) => l.depth >= FOLK[k].from && l.depth <= FOLK[k].to && !had.includes(k));
    if (can.length) {
      const k = pick(can);
      l.folk = k;
      if (plan) (plan.folk ??= []).push(k);
      (l.scenes ??= []).push(k);
      moveIn(l, FOLK[k].who);
      if (k === "cellar") flood(l);
      g.msg(pick(FOLK[k].hint), "darkgrey");
    }
  }
  placeLandmark(g);
  warnOfUnique(l, g);
}

/** Some of the ordinary creatures give way to those the floor belongs to, who are never stronger than they were. */
function moveIn(l: Level, who: string[]): void {
  if (!who.length) return;
  let n = 5;
  for (const m of shuffle([...l.monsters])) {
    if (n <= 0) break;
    if (m.def.unique || m.placedByVault || m.team !== "hostile" || m.state === "hunt" || m.state === "flee" || m.rooted() || m.def.habitat !== "land" || !isFloor(l, m.tx, m.ty)) continue;
    const def = DATA.monsterByName.get(pick(who));
    if (!def || def.hd > m.def.hd) continue;
    const { tx, ty, state } = m;
    l.removeMonster(m);
    const now = spawnMonster(l, def, tx, ty, absDepth(l.branch, l.depth));
    if (now) { now.state = state; n--; }
  }
}

/** Puddles that never cut anything off: they can be waded through. */
function flood(l: Level): void {
  for (let n = 0; n < 9; n++) {
    const at = l.randomFloor((x, y) => !l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < 4));
    if (!at) continue;
    const r = 1.4 + rand() * 2.4;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = at[0] + dx, y = at[1] + dy;
      if (l.inBounds(x, y) && Math.hypot(dx, dy) < r + (rand() - 0.5) && isFloor(l, x, y) && !taken(l, x, y) && !l.stairs.some((s) => Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) < 2)) l.feat[l.idx(x, y)] = F.SHALLOW_WATER;
    }
  }
}

// ------------------------------------------------------------------ large sights

export const LANDMARKS: Record<string, string[]> = {
  colossus: ["A stone head as tall as you are, fallen from something that can't have fitted down here.", "A giant's face of weathered stone. Whoever carved it has left out the name."],
  titan: ["The bones of something enormous, chained to the floor. The chains are as thick as your arm, and one of them has snapped.", "Ribs like the timbers of a ship. The irons were made to measure."],
  chasm: ["The floor has fallen in. Far below there are lights, and some of them are moving.", "A hole without a bottom. Lights drift about down there, like lanterns in the hands of people going home."],
};

function placeLandmark(g: Game, force?: string): boolean {
  const l = g.level;
  if (!force && !((l.branch === "BRANCH_DUNGEON" && l.depth >= 3 || l.branch === "BRANCH_DEPTHS") && oneChanceIn(4))) return false;
  const at = clearing(l, 3);
  if (!at) return false;
  const what = force ?? pick(Object.keys(LANDMARKS)), [x, y] = at, [dx, dy] = pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
  // It stands on nine cells, with a way round it on every side.
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) l.set(x + ox, y + oy, F.STATUE);
  l.dirtyCells.clear();
  add(l, "landmark", x, y, { dx, dy, s: { w: what }, text: pick(LANDMARKS[what]) });
  (l.scenes ??= []).push(what);
  return true;
}
export const landmarkFor = (g: Game, what: string): boolean => placeLandmark(g, what);

// ------------------------------------------------------------------ near the way into a branch

/** How far from its entrance, in tiles, a branch can be told. */
export const BLEEDS = 13;
/** What is noticed first, about halfway there. */
const SENSED: Record<string, string> = {
  BRANCH_LAIR: "The air is warmer here, and smells of moss and wet earth.",
  BRANCH_ORC: "There is soot on the walls. Somewhere, metal rings on metal.",
  BRANCH_TEMPLE: "For a moment, you smell incense.",
  BRANCH_SWAMP: "Your boots stick a little. The air is thick and sour.",
  BRANCH_SHOALS: "You taste salt on your lips.",
  BRANCH_SNAKE: "It has grown hot and close. Something rustles, dry as paper.",
  BRANCH_SPIDER: "A thread breaks across your face. Then another.",
  BRANCH_SLIME: "The walls glisten. You would rather not touch them.",
  BRANCH_VAULTS: "The walls are straighter here, and swept clean.",
  BRANCH_ELF: "A cold, sweet smell, and for a moment something like singing.",
  BRANCH_CRYPT: "It is colder here. Your breath sounds loud.",
  BRANCH_TOMB: "Dry dust, and old spices.",
  BRANCH_DEPTHS: "The dark ahead seems older.",
  BRANCH_ZOT: "The hairs on your arms stand up.",
  BRANCH_VESTIBULE: "The floor is warm under your feet.",
};

/** The entrances on a floor that make themselves felt; those that come and go don't. */
export const bleeding = (l: Level): { x: number; y: number; to: string }[] =>
  l.stairs.flatMap((s) => s.feat === F.BRANCH_DOWN && s.destBranch && SENSED[s.destBranch] && s.expires === undefined ? [{ x: s.x, y: s.y, to: s.destBranch }] : []);

/** The player has come to another cell. */
export function senseBranch(g: Game): void {
  const l = g.level, p = g.player;
  for (const s of bleeding(l)) {
    const k = `sense_${s.to}`;
    if (p.marks.get(k) || Math.hypot(s.x + 0.5 - p.px, s.y + 0.5 - p.py) > BLEEDS * 0.7) continue;
    p.marks.set(k, 1);
    g.msg(SENSED[s.to], "darkgrey");
  }
}

// ------------------------------------------------------------------ a notorious creature is about

/** Between the stairs and where it is: those who met it first. Those who live there know (talk.ts). */
function warnOfUnique(l: Level, g: Game): void {
  const m = l.monsters.find((o) => o.def.unique && o.team === "hostile" && o.def.hd >= 4);
  if (!m || l.branch === "BRANCH_TEMPLE") return;
  const from = l.stairs.find((s) => s.feat === F.STAIRS_UP || s.feat === F.BRANCH_UP || s.feat === F.EXIT_DUNGEON);
  if (!from) return;
  const path = wayTo(l, [from.x, from.y], [m.tx, m.ty]);
  if (path.length < 14) return;
  const dead = ["goblin", "kobold", "jackal", "orc", "hobgoblin"].map((n) => DATA.monsterByName.get(n)).filter((d) => !!d);
  const claws = m.def.attacks.some((a) => /claw|bite/.test(a.type)), k = [0.45, 0.62, 0.78].map((f) => Math.floor(path.length * f));
  k.forEach((i, n) => {
    const [x, y] = path[i], [nx, ny] = path[Math.min(path.length - 1, i + 1)], a = Math.atan2(ny - y, nx - x);
    if (!isFloor(l, x, y) || taken(l, x, y)) return;
    if (n === 1 && claws) {
      const [dx, dy] = Math.abs(nx - x) >= Math.abs(ny - y) ? [Math.sign(nx - x) || 1, 0] : [0, Math.sign(ny - y) || 1];
      add(l, "claws", x, y, { dx, dy, text: "Deep claw marks in the floor." });
    } else {
      // Already there for a while, and dry.
      addRemains(l, { def: pick(dead).id, x: x + 0.5, y: y + 0.5, a, size: 0.8, t: g.time - 320 });
      addStain(l, g.time - 320, "blood", x + 0.5, y + 0.5, 0.8, 0x7a0c08);
    }
    // And some that was dragged, or crawled, the way it went.
    for (let j = 1; j <= 5; j++) { const c = path[Math.min(path.length - 1, i + j)]; if (isFloor(l, c[0], c[1])) addStain(l, g.time - 300, "blood", c[0] + 0.3 + rand() * 0.4, c[1] + 0.3 + rand() * 0.4, 0.28 - j * 0.03, 0x6a0a06); }
  });
}

/** Cells on the shortest way between two, by foot. */
function wayTo(l: Level, a: [number, number], b: [number, number]): [number, number][] {
  const from = new Map<number, number>(), start = l.idx(a[0], a[1]), end = l.idx(b[0], b[1]), queue = [start];
  from.set(start, -1);
  for (let h = 0; h < queue.length && !from.has(end); h++) {
    const i = queue[h], x = i % l.w, y = Math.floor(i / l.w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = l.idx(x + dx, y + dy), f = l.get(x + dx, y + dy);
      if (!l.inBounds(x + dx, y + dy) || from.has(j) || !(f === F.FLOOR || f === F.SHALLOW_WATER || f === F.DOOR || f === F.OPEN_DOOR || j === end)) continue;
      from.set(j, i);
      queue.push(j);
    }
  }
  const out: [number, number][] = [];
  if (from.has(end)) for (let i = end; i >= 0; i = from.get(i)!) out.unshift([i % l.w, Math.floor(i / l.w)]);
  return out;
}
