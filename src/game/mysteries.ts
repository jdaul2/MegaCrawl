// Mysteries that run through the whole dungeon: clues left on one floor that only make sense with others from further down.
// What they are is decided once for each dungeon (kept with its plan, so the same in a shared world for everybody); what
// each player has found out is theirs (marks on the player).
import { DATA } from "../data";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { pick, random2, randomRange, shuffle } from "../rng";
import { tileX, tileY } from "./actor";
import type { Game } from "./game";
import { artefactFrom, itemName, makeItem, makeUnrand } from "./items";
import { type Piece, carveSuite, solve, touch } from "./setpieces";

export interface Lore {
  /** The Cartographer's map: its three pieces on these floors of the Dungeon, and the X on this one. */
  carto: { depths: number[]; x: number; dug?: number };
  /** The bells, in the order they must sound, and how many have. */
  bells: { order: string[]; rung: number; opened?: string };
  /** The adventurer who went missing: their name, the word on their last page, where the pages are and where they are. */
  hero: { name: string; word: string; pages: number[]; end: number };
  /** Painted stars: three constellations, the floors they are painted on, and the floor of the observatory. */
  stars: { names: string[]; depths: number[]; obs: number };
}

const HEROES = ["Aldous Venn", "Mirelle Thorn", "Corwin Ash", "Bettany Grue", "Osric Fell", "Hester Quill"];
const HERO_WORDS = ["lanternlight", "homeward", "evergreen", "kinfolk", "morrow", "hearthstone"];
export const CONSTELLATIONS = ["the Serpent", "the Crown", "the Hound", "the Scales", "the Tower", "the Lantern"];
const RING = ["first", "second", "third"];
/** The branches whose first floor has a bell, as many as there are. */
const BELL_BRANCHES = ["BRANCH_DUNGEON", "BRANCH_LAIR", "BRANCH_ORC", "BRANCH_SWAMP", "BRANCH_SHOALS", "BRANCH_SNAKE", "BRANCH_SPIDER", "BRANCH_ELF", "BRANCH_VAULTS", "BRANCH_CRYPT", "BRANCH_DEPTHS"];
/** Where the bells open a way to, the first of these the dungeon hasn't got already. */
const SECRET_FLOORS = ["BRANCH_TROVE", "BRANCH_WIZLAB", "BRANCH_DESOLATION", "BRANCH_ICE_CAVE", "BRANCH_BAILEY", "BRANCH_OSSUARY"];

const distinct = (n: number, lo: number, hi: number, not: number[] = []): number[] => shuffle(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((d) => !not.includes(d))).slice(0, n).sort((a, b) => a - b);

export function loreOf(g: Game): Lore {
  const d = g.plan.get("BRANCH_DUNGEON")! as { lore?: Lore };
  if (d.lore) return d.lore;
  const carto = [randomRange(2, 4), randomRange(5, 7), randomRange(8, 10)];
  const stars = distinct(3, 3, 12);
  d.lore = {
    carto: { depths: carto, x: pick(distinct(1, 4, 12, carto)) ?? 11 },
    bells: { order: shuffle(BELL_BRANCHES.filter((b) => g.plan.has(b))).slice(0, 9), rung: 0 },
    hero: { name: pick(HEROES), word: pick(HERO_WORDS), pages: [randomRange(2, 3), randomRange(4, 6), randomRange(7, 9), randomRange(10, 11)], end: randomRange(12, 13) },
    stars: { names: shuffle([...CONSTELLATIONS]).slice(0, 3), depths: stars, obs: pick(distinct(1, 5, 13, stars)) ?? 13 },
  };
  return d.lore;
}

const bellDepth = (branch: string) => (branch === "BRANCH_DUNGEON" ? 2 : 1);
const place = (b: string) => DATA.branches[b]?.shortName ?? DATA.branches[b]?.longName ?? b.replace("BRANCH_", "");

function add(l: Level, p: Omit<Piece, "s"> & { s?: Piece["s"] }): Piece {
  const piece: Piece = { s: {}, ...p };
  (l.pieces ??= []).push(piece);
  return piece;
}

function floorSpot(l: Level, r = 1, test?: (x: number, y: number) => boolean): [number, number] | undefined {
  for (let n = 0; n < 500; n++) {
    const x = 2 + random2(l.w - 4), y = 2 + random2(l.h - 4);
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r && ok; dx++) if (l.get(x + dx, y + dy) !== F.FLOOR || l.pieces?.some((p) => p.x === x + dx && p.y === y + dy)) ok = false;
    if (ok && (!test || test(x, y)) && !l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < 3)) return [x, y];
  }
  return undefined;
}

/** A floor of corridors' end: floor with only one way out. */
function deadEnd(l: Level): [number, number] | undefined {
  const ends: [number, number][] = [];
  for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) {
    if (l.get(x, y) !== F.FLOOR || l.vault[l.idx(x, y)]) continue;
    const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => l.get(x + a, y + b) === F.FLOOR || l.get(x + a, y + b) === F.DOOR || l.get(x + a, y + b) === F.OPEN_DOOR).length;
    if (n === 1) ends.push([x, y]);
  }
  return ends.length ? pick(ends) : floorSpot(l, 0);
}

const PAGES = (hero: Lore["hero"]): string[] => [
  `A journal page, signed ${hero.name}: “Day one. Down the stairs at last. The others laughed. Let them.”`,
  `${hero.name}'s journal: “I found a bell in the dark today, silent until I touched it. I think the dungeon is trying to tell me something.”`,
  `${hero.name}'s journal: “Hungry. The lamp gutters. If I don't come back, I want somebody to know I was not afraid. Mostly.”`,
  `${hero.name}'s journal, the hand unsteady: “Something follows. I have been saying the word to keep my courage up. It's an old word from home.”`,
];

/** On a newly made floor: whatever clues belong here. */
export function placeMysteries(g: Game): void {
  const l = g.level, lore = loreOf(g);
  if (l.branch === "BRANCH_DUNGEON") {
    const n = lore.carto.depths.indexOf(l.depth);
    const at = n >= 0 ? floorSpot(l) : undefined;
    if (at) add(l, { kind: "mappiece", x: at[0], y: at[1], s: { n } });
    // From a ledge, the floors below can be counted down to where he dug: he cut the same mark into the outer wall.
    if (l.depth < lore.carto.x) l.cartoBelow = lore.carto.x - l.depth;
    if (l.depth === lore.carto.x) { const e = deadEnd(l); if (e) add(l, { kind: "xmark", x: e[0], y: e[1], s: {}, text: "A faint X scratched into the floor." }); }
    const p = lore.hero.pages.indexOf(l.depth), pa = p >= 0 ? floorSpot(l) : undefined;
    if (pa) add(l, { kind: "journal", x: pa[0], y: pa[1], s: { n: p } });
    if (l.depth === lore.hero.end) {
      const e = floorSpot(l, 1);
      if (e) {
        add(l, { kind: "skeleton", x: e[0], y: e[1], dx: 1, dy: 0, s: { pose: "sit" }, text: `A skeleton sitting against nothing, as if it fell asleep. A tag on the pack says ${lore.hero.name}.` });
        add(l, { kind: "journal", x: e[0] + 1, y: e[1], s: { n: 4 } });
      }
    }
    const s = lore.stars.depths.indexOf(l.depth), sa = s >= 0 ? floorSpot(l, 1) : undefined;
    if (sa) add(l, { kind: "stars", x: sa[0], y: sa[1], s: { n: s, c: CONSTELLATIONS.indexOf(lore.stars.names[s]) } });
    if (l.depth === lore.stars.obs) observatory(g, lore);
  }
  if (lore.bells.order.includes(l.branch) && l.depth === bellDepth(l.branch)) {
    const at = floorSpot(l, 1);
    if (at) add(l, { kind: "bigbell", x: at[0], y: at[1], s: { b: l.branch, rung: 0 } });
  }
  if (l.branch === "BRANCH_TEMPLE") {
    const at = floorSpot(l, 0, (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => l.get(x + a, y + b) === F.ROCK || l.get(x + a, y + b) === F.STONE));
    if (at) {
      const [a, b] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([a, b]) => l.get(at[0] + a, at[1] + b) === F.ROCK || l.get(at[0] + a, at[1] + b) === F.STONE)!;
      add(l, { kind: "tablet", x: at[0] + a, y: at[1] + b, dx: -a, dy: -b, s: {}, text: `A stone tablet: “${lore.bells.order.length} bells hang in the dark, one where each road begins. Ring them in this order, and a hidden stair will open: ${lore.bells.order.map(place).join(", then ")}.”` });
    }
  }
}

function observatory(g: Game, lore: Lore): void {
  const l = g.level, s = carveSuite(l, 5, 4, [0], 3, 3);
  if (!s) return;
  (l.puzzles ??= []).push({ kind: "observatory", doors: s.doors, room: s.room, vaults: s.vaults, d: {} });
  const pz = l.puzzles.length - 1, [dx, dy] = s.out;
  add(l, { kind: "seal", x: s.doors[0] % l.w, y: Math.floor(s.doors[0] / l.w), dx, dy, pz, s: { glyph: "stars" }, text: "The door of an observatory, carved with three rings of stars. “Show me the sky as it was painted.”" });
  for (let i = 0; i < 3; i++) {
    const [x, y] = s.at(s.lo - 1, 1 + i);
    add(l, { kind: "dial", x, y, dx: s.across[0], dy: s.across[1], pz, s: { ring: i, c: random2(CONSTELLATIONS.length) }, text: `The ${RING[i]} ring.` });
  }
  const depth = g.depthLevel(), cells = s.vaults[0];
  for (let i = 0; i < 4; i++) { const c = cells[random2(cells.length)]; l.dropItem(makeItem(depth + 7 + random2(5)), c % l.w, Math.floor(c / l.w)); }
}

const has = (g: Game, k: string) => !!g.player.marks.get(k);

/** E on one of the clues. */
export function useMystery(g: Game, pc: Piece): void {
  const l = g.level, lore = loreOf(g), p = g.player, say = (t: string, c = "lightgrey") => g.msg(t, c);
  switch (pc.kind) {
    case "mappiece": {
      const n = Number(pc.s.n);
      p.marks.set(`map_${n}`, 1);
      g.read([
        `A torn corner of a map, the Cartographer's mark on it. In the margin: “Dungeon, level ${lore.carto.x}.”`,
        "Another torn piece of the Cartographer's map: a tangle of corridors, and an X at the end of a dead end.",
        "The last piece of the Cartographer's map. Along its edge: “Dig at the X. What I hid there, I leave to whoever is clever enough to find it.”",
      ][n]);
      if ([0, 1, 2].every((i) => has(g, `map_${i}`))) say("The three pieces fit together.", "yellow");
      return;
    }
    case "xmark": {
      if (pc.s.dug) { say("A hole, already dug and empty."); return; }
      if (![0, 1, 2].every((i) => has(g, `map_${i}`))) { say("A faint X, scratched into the floor."); return; }
      pc.s.dug = 1; touch(pc);
      lore.carto.dug = 1;
      const it = makeUnrand() ?? (() => { const x = makeItem(g.depthLevel() + 8, pick(["weapon", "armour"])); artefactFrom(x, g.depthLevel() + 8); return x; })();
      l.dropItem(it, pc.x, pc.y);
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "dig" });
      say(`You dig where the X is. A little way down, wrapped in oilcloth: ${itemName(it, { article: true })}!`, "yellow");
      return;
    }
    case "journal": {
      const n = Number(pc.s.n);
      p.marks.set(`hero_${n}`, 1);
      if (n < 4) { g.read(PAGES(lore.hero)[n]); return; }
      g.read(`${lore.hero.name}'s last page: “If you find me, say our word at an altar, and I'll know I wasn't forgotten. The word is ${lore.hero.word.toUpperCase()}.”`);
      return;
    }
    case "bigbell": ringBigBell(g, pc, lore); return;
    case "tablet": g.read(pc.text ?? ""); return;
    case "stars": {
      const n = Number(pc.s.n);
      g.read(`The ceiling here is painted with stars: ${lore.stars.names[n]}. Under it, small: “the ${RING[n]} ring”.`);
      return;
    }
    case "dial": {
      const z = l.puzzles?.[pc.pz!];
      if (z?.done) { say("The dial is fixed in place."); return; }
      pc.s.c = (Number(pc.s.c) + 1) % CONSTELLATIONS.length; touch(pc);
      g.sfx({ k: "piece", x: pc.x, y: pc.y, what: "grind" });
      say(`You turn the ${RING[Number(pc.s.ring)]} ring to ${CONSTELLATIONS[Number(pc.s.c)]}.`);
      const dials = l.pieces!.filter((o) => o.pz === pc.pz && o.kind === "dial");
      if (dials.every((d) => CONSTELLATIONS[Number(d.s.c)] === lore.stars.names[Number(d.s.ring)])) { say("The three rings click into place, and the observatory opens.", "yellow"); solve(g, pc.pz!); }
      return;
    }
  }
}

function ringBigBell(g: Game, pc: Piece, lore: Lore): void {
  const b = String(pc.s.b), i = lore.bells.order.indexOf(b);
  g.noise(pc.x, pc.y, 12);
  if (i < lore.bells.rung) { g.sfx({ k: "bell", x: pc.x, y: pc.y, pitch: -1 }); g.msg("The bell has already sounded. It hums faintly.", "darkgrey"); return; }
  if (i > lore.bells.rung) { g.sfx({ k: "bell", x: pc.x, y: pc.y, pitch: -2 }); g.msg("The bell gives only a dull clunk.", "darkgrey"); return; }
  lore.bells.rung++;
  pc.s.rung = 1; touch(pc);
  g.sfx({ k: "bell", x: pc.x, y: pc.y, pitch: -3 });
  const left = lore.bells.order.length - lore.bells.rung;
  if (left > 0) { g.msg(`The great bell rings out, deep and long. Far off, you think something answers.`, "yellow"); return; }
  g.msg("The last bell rings, and every bell in the dungeon answers it at once. The floor shakes, and a hidden stair grinds open!", "yellow");
  openSecretStair(g, pc, lore);
}

function openSecretStair(g: Game, pc: Piece, lore: Lore): void {
  const l = g.level, id = SECRET_FLOORS.find((b) => DATA.branches[b] && !g.plan.has(b));
  const spot = g.freeSpotNear(pc.x, pc.y, 3, true);
  if (!id || !spot) {
    for (let i = 0; i < 3; i++) l.dropItem(makeItem(g.depthLevel() + 10), pc.x, pc.y);
    return;
  }
  const [x, y] = spot;
  g.plan.set(id, { id, parent: l.branch, entryDepth: l.depth, levels: 1, runesToEnter: 0, returnX: x, returnY: y, portal: { secs: 0, label: "stair of the bells", colour: 0xffd060, noise: "" } });
  l.set(x, y, F.BRANCH_DOWN);
  l.stairs.push({ x, y, feat: F.BRANCH_DOWN, idx: 0, destBranch: id, destDepth: 1, label: "stair of the bells" });
  lore.bells.opened = id;
  g.hooks.featChanged?.();
  g.sfx({ k: "lever", x, y, doorX: x, doorY: y });
}

/** Words said aloud: the missing adventurer's word, at an altar. True if something heard it. */
export function mysteryWords(g: Game, text: string): boolean {
  const lore = loreOf(g), p = g.player, said = text.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/);
  if (!said.includes(lore.hero.word) || has(g, "hero_done")) return false;
  const x = tileX(p), y = tileY(p), l = g.level;
  let altar = false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (l.get(x + dx, y + dy) === F.ALTAR) altar = true;
  if (!altar) return false;
  p.marks.set("hero_done", 1);
  p.hp = p.maxHp; p.mp = p.maxMp;
  const def = DATA.monsters.MONS_PHANTASMAL_WARRIOR ?? DATA.monsters.MONS_PHANTOM;
  const m = def && g.summonAt(x, y, "player", def, 900);
  if (m) (m as { customName?: string }).customName = `the ghost of ${lore.hero.name}`;
  g.msg(`You say “${lore.hero.word}” at the altar. The air goes still, and then warm. ${m ? `The ghost of ${lore.hero.name} stands beside you, smiling, sword drawn.` : "You feel that somebody, somewhere, is grateful."}`, "yellow");
  return true;
}

/** Something the thing behind the barrier might know. */
export function mysteryHint(g: Game): string {
  const lore = loreOf(g);
  return pick([
    `The Cartographer hid his best on the ${lore.carto.x}th floor. I saw him dig.`,
    `${lore.hero.name} never came back. Find the pages, find the word.`,
    `${lore.bells.order.length} bells, and the Temple remembers their order.`,
    `They painted the sky on ceilings, so they'd remember it. ${lore.stars.names[0]} was first.`,
    "Let me out. Let me out. Let me out.",
  ]);
}
