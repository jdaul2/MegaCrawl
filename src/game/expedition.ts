// A company of twelve went down before you. Their camps are on a handful of floors of the Dungeon, each worse than the one above:
// fewer beds, shorter notes. What is wrong can be counted, and is never said.
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { pick, random2, randomRange, shuffle } from "../rng";
import { chestAt } from "./chests";
import type { Game } from "./game";
import { makeItem } from "./items";
import { addStain } from "./marks";
import type { Piece, PieceKind } from "./setpieces";

interface Company { name: string; captain: string; cook: string; scribe: string; floors: number[] }

const COMPANIES = ["the Harrow Company", "the Lantern Company", "the Company of the Grey Rope", "the Saltmarsh Company"];
const NAMES = ["Aldith", "Corvin", "Maud", "Osric", "Tove", "Wystan", "Hedda", "Rafe", "Sunniva", "Ansel"];

/** The same company for a whole game, told of on the same floors whoever gets there first. */
function companyOf(g: Game): Company {
  const d = g.plan.get("BRANCH_DUNGEON")! as { company?: Company };
  if (!d.company) {
    const [captain, cook, scribe] = shuffle([...NAMES]);
    d.company = { name: pick(COMPANIES), captain, cook, scribe, floors: [randomRange(2, 3), randomRange(5, 6), randomRange(8, 9), randomRange(11, 12), 14] };
  }
  return d.company;
}

/** Beds, who wrote, what, and what else lies about. */
interface Camp { beds: number; fire: string; note: (c: Company) => string; more: (c: Company) => [PieceKind, string, Piece["s"]?][] }

const CAMPS: Camp[] = [
  {
    beds: 4, fire: "A wide hearth, swept out and stacked for whoever comes next.",
    note: (c) => `A page in a neat hand: “${c.name}, twelve strong, first camp. Dry, and good spirits. ${c.cook} made stew and set out bowls. One too many, and we laughed. ${c.captain} says we will be home before the leaves turn.”`,
    more: () => [["dishes", "Tin bowls, washed and set out to dry. Thirteen.", { n: 13 }], ["gear", "Spare gear, labelled, to be fetched on the way back up.", { v: 0 }]],
  },
  {
    beds: 3, fire: "A campfire, kicked apart in a hurry and built again.",
    note: (c) => `The same hand, less neat: “Nine of us. I count at every rest now. I counted ten. I had ${c.captain} count. Ten. Then we called the names, and there were nine.”`,
    more: (c) => [["dishes", `Bowls, set out for a meal. Ten. ${c.cook}'s ladle lies beside them.`, { n: 10 }], ["lamp", "A lamp, turned up as high as it goes.", { lit: 1 }]],
  },
  {
    beds: 2, fire: "Ashes in a ring of stones. Somebody sat close to them, and somebody sat closer.",
    note: (c) => `Scrawled across the page: “Five. ${c.captain} has us sleep with a rope from wrist to wrist. In the morning there was one more knot in it than there should be.”`,
    more: () => [["dishes", "Six bowls. Five have been used.", { n: 6 }], ["bones", "Not many bones. Somebody has tidied them.", { n: 1 }], ["lamp", "A lamp, burned dry.", { lit: 0 }]],
  },
  {
    beds: 1, fire: "No fire. The stones were laid for one, and never lit.",
    note: () => "A torn page: “No more fires. In the dark I can't count, so in the dark there are only two of us.”",
    more: (c) => [["gear", `A captain's coat, folded, with ${c.captain} stitched into the collar.`, { v: 3 }], ["dishes", "Two bowls, side by side.", { n: 2 }]],
  },
  {
    beds: 1, fire: "A single candle end, in the middle of a ring of chalk.",
    note: (c) => `The last page. The neat hand again, calm as at the first camp: “Twelve strong, and in good spirits. We are all here now. There is a bowl set out for you.” It is signed ${c.scribe}. The ink is still wet.`,
    more: (c) => [["skeleton", `${c.scribe}, by the name on the satchel. Dead for years, by the look of it.`, { pose: "sit" }], ["dishes", "One tin bowl, clean, set down where you would sit.", { n: 1 }]],
  },
];

const add = (l: Level, kind: PieceKind, x: number, y: number, text: string, s: Piece["s"] = {}, dx?: number, dy?: number): void => { (l.pieces ??= []).push({ kind, x, y, s, text, dx, dy }); };

/** A square of open floor, five across, with nothing on it. */
function ground(l: Level): [number, number] | undefined {
  for (let n = 0; n < 900; n++) {
    const x = 4 + random2(l.w - 8), y = 4 + random2(l.h - 8);
    let ok = !l.stairs.some((s) => Math.hypot(s.x - x, s.y - y) < 5);
    for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2 && ok; dx++) {
      const cx = x + dx, cy = y + dy;
      if (l.get(cx, cy) !== F.FLOOR || chestAt(l, cx, cy) || l.vault[l.idx(cx, cy)] || l.traps.has(l.idx(cx, cy)) || l.pieces?.some((p) => p.x === cx && p.y === cy) || l.items.some((i) => i.x === cx && i.y === cy)) ok = false;
    }
    if (ok) return [x, y];
  }
  return undefined;
}

/** On a newly made floor: their camp, if this is one they made it to. `force`: which one, whatever the floor. */
export function placeCamp(g: Game, force?: number): boolean {
  const l = g.level;
  if (force === undefined && l.branch !== "BRANCH_DUNGEON") return false;
  const c = companyOf(g), n = force ?? c.floors.indexOf(l.depth), at = n >= 0 ? ground(l) : undefined;
  if (!at) return false;
  const camp = CAMPS[n], [x, y] = at, ring = shuffle([[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]]);
  add(l, "ashes", x, y, camp.fire);
  for (let i = 0; i < camp.beds; i++) {
    const [ox, oy] = ring.pop()!;
    add(l, "bedroll", x + ox, y + oy, n ? "A bedroll. It hasn't been slept in for a long time." : "A bedroll, neatly rolled.", {}, Math.sign(ox) && !oy ? Math.sign(ox) : 0, oy ? Math.sign(oy) : 0);
  }
  const near = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]);
  const [nx, ny] = near.pop()!;
  add(l, "note", x + nx, y + ny, camp.note(c));
  for (const [kind, text, s] of camp.more(c)) {
    const [ox, oy] = near.pop()!;
    add(l, kind, x + ox, y + oy, text, s, pick([1, -1]), 0);
  }
  if (n === 1 || n === 2) for (let i = 0; i < 3; i++) addStain(l, g.time - 400, "blood", x + 0.5 + (i - 1) * 0.9, y + 1.5 + i * 0.3, 0.5 - i * 0.12, 0x5a0a06);
  // What they couldn't carry.
  if (n < 4) l.dropItem(makeItem(g.depthLevel() + 1, pick(["potion", "scroll"] as const)), x + ring[0][0], y + ring[0][1]);
  (l.scenes ??= []).push("expedition");
  return true;
}
