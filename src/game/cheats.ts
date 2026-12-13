// Commands typed into the chat in single player, starting with "/": /? lists them. Most are cheats for trying things
// out, and work only once "/cheats 1" has turned them on.
import { beginFinale } from "./finale";
import { DATA } from "../data";
import { spawnMonster } from "../dungeon/builder";
import { PAN_LORDS, RUNES, absDepth, placeName } from "../dungeon/population";
import { isSolid } from "../dungeon/feature";
import { ABILITIES } from "./abilities";
import { SKILLS, type Skill, tileX, tileY } from "./actor";
import type { Game } from "./game";
import { ID, type Item, type ItemClass, KEY_NAMES, itemName, makeJewellery, newItem, skillName, wandCharges } from "./items";
import { deleteMutation, mutate } from "./mutations";
import { expNeeded } from "./player";
import { randomize } from "./randomize";

/** What has been turned on. Kept with the game, so a save made with cheats on loads with them on. */
export interface Cheats { on: boolean; god?: boolean; buddha?: boolean; invisible?: boolean; /** Ever on in this game: a win then is not kept. */ used?: boolean }

/** Whether cheats have ever been on in this game. */
export const cheated = (g: Game): boolean => !!(g.cheats?.on || g.cheats?.used);

const WARNING = "Turn cheats on? A game in which cheats have been on can still be won, but the win doesn't count: it isn't kept under Victories on the main menu, even if you turn them off again.";

interface Command { name: string; args?: string; help: string; cheat: boolean; run(g: Game, arg: string): void }

const say = (g: Game, text: string, colour = "lightcyan") => g.msg(text, colour);
const fail = (g: Game, text: string) => g.msg(text, "lightred");
/** Written as it may be typed: lower case, words joined by "_". */
const norm = (s: string) => s.toLowerCase().trim().replace(/['’]/g, "").replace(/[\s-]+/g, "_");
/** A list in a box of its own, to scroll through; also in the log, briefly. */
function list(g: Game, title: string, lines: string[], hint = ""): void {
  const text = `${title}\n\n${lines.join("\n")}${hint ? `\n\n${hint}` : ""}`;
  if (g.hooks.listing) g.hooks.listing(text);
  else say(g, text);
}
/** "name:amount": the name, and the number after the last colon if there is one. */
function split(arg: string): [string, number | undefined] {
  const i = arg.lastIndexOf(":");
  if (i < 0) return [arg.trim(), undefined];
  const n = Number(arg.slice(i + 1).trim());
  return [arg.slice(0, i).trim(), Number.isFinite(n) && arg.slice(i + 1).trim() !== "" ? n : NaN];
}

interface Entry<T> { key: string; name: string; it: T; group?: string }
/** The one entry meant: by its key, by its name, or by a piece of either that fits only one. */
function find<T>(g: Game, what: string, q: string, all: Entry<T>[], seeList: string): T | undefined {
  const k = norm(q);
  if (!k) { fail(g, `Which ${what}? ${seeList} lists them.`); return undefined; }
  const exact = all.filter((e) => e.key === k || norm(e.name) === k);
  if (exact.length === 1) return exact[0].it;
  const some = exact.length ? exact : all.filter((e) => e.key.includes(k) || norm(e.name).includes(k));
  if (some.length === 1) return some[0].it;
  if (!some.length) { fail(g, `No ${what} is called "${q}". ${seeList} lists them.`); return undefined; }
  fail(g, `"${q}" could be ${some.length} of them: ${some.slice(0, 8).map((e) => e.key).join(", ")}${some.length > 8 ? ", ..." : ""}.`);
  return undefined;
}
function filtered<T>(all: Entry<T>[], q: string): Entry<T>[] {
  const k = norm(q);
  return k ? all.filter((e) => e.key.includes(k) || norm(e.name).includes(k) || (e.group && norm(e.group) === k)) : all;
}
const row = (e: Entry<unknown>, i?: number) => `${i !== undefined ? `${i + 1}. ` : ""}${e.key}${norm(e.name) !== e.key ? `  (${e.name})` : ""}`;

// ------------------------------------------------------------------ what there is

const BRANCHES = (g: Game): Entry<string>[] =>
  DATA.branchOrder.filter((id) => g.plan.has(id)).map((id) => ({ key: norm(DATA.branches[id].abbrev), name: DATA.branches[id].shortName, it: id }));

const SKILL_ENTRIES: Entry<Skill>[] = SKILLS.map((s) => ({ key: s, name: skillName(s), it: s }));

/** The kinds of things that can be given, by the words used for them. */
const KINDS: { cls: ItemClass; word: string; of: () => Record<string, { id: string; name: string }> }[] = [
  { cls: "weapon", word: "weapons", of: () => DATA.items.weapons },
  { cls: "armour", word: "armour", of: () => DATA.items.armour },
  { cls: "missile", word: "missiles", of: () => DATA.items.missiles },
  { cls: "potion", word: "potions", of: () => DATA.items.potions },
  { cls: "scroll", word: "scrolls", of: () => DATA.items.scrolls },
  { cls: "wand", word: "wands", of: () => DATA.items.wands },
  { cls: "jewellery", word: "jewellery", of: () => DATA.items.jewellery },
  { cls: "staff", word: "staves", of: () => DATA.items.staves },
  { cls: "book", word: "books", of: () => DATA.items.books },
  { cls: "talisman", word: "talismans", of: () => DATA.items.talismans },
  { cls: "misc", word: "misc", of: () => DATA.items.misc },
  { cls: "key", word: "keys", of: () => Object.fromEntries(Object.entries(KEY_NAMES).map(([id, name]) => [id, { id, name }])) },
  { cls: "gold", word: "gold", of: () => ({ gold: { id: "gold", name: "gold pieces" } }) },
];
const ITEMS = (): Entry<{ cls: ItemClass; sub: string }>[] =>
  KINDS.flatMap((k) => Object.values(k.of()).map((d) => ({ key: norm(d.id), name: d.name, it: { cls: k.cls, sub: d.id }, group: k.word })));

/** Spells you can learn from books, and abilities. */
type Power = { k: "spell" | "ability"; id: string };
const POWERS = (): Entry<Power>[] => {
  const book = new Set(Object.values(DATA.items.books).flatMap((b) => b.spells));
  return [
    ...Object.values(DATA.spells).filter((s) => book.has(s.id)).map((s) => ({ key: norm(s.id.replace(/^SPELL_/, "")), name: s.name, it: { k: "spell" as const, id: s.id }, group: "spells" })),
    ...ABILITIES.map((a) => ({ key: norm(a.id.replace(/^ABIL_/, "")), name: a.name, it: { k: "ability" as const, id: a.id }, group: "abilities" })),
  ];
};
const powerName = (pw: Power) => pw.k === "spell" ? DATA.spells[pw.id]?.name ?? pw.id : ABILITIES.find((a) => a.id === pw.id)?.name ?? pw.id;

const MONSTERS = (): Entry<string>[] =>
  Object.values(DATA.monsters).filter((m) => !m.id.startsWith("MONS_TEST_")).map((m) => ({ key: norm(m.id.replace(/^MONS_/, "")), name: m.name, it: m.id }));

const MUTATIONS = (): Entry<string>[] =>
  Object.values(DATA.mutations).map((m) => ({ key: norm(m.id.replace(/^MUT_/, "")), name: m.name || m.id, it: m.id }));

/** "/x? word": the entries, or those that fit the word. */
function listOf<T>(g: Game, title: string, all: Entry<T>[], q: string, use: string): void {
  const some = filtered(all, q);
  if (!some.length) { fail(g, `Nothing fits "${q}".`); return; }
  list(g, `${title}${q ? ` fitting "${q}"` : ""}: ${some.length}`, some.map((e) => row(e)), use);
}

// ------------------------------------------------------------------ doing it

function give(g: Game, arg: string): void {
  const [q, n] = split(arg);
  if (Number.isNaN(n)) { fail(g, "Write it as /give <item>:<amount>, such as /give heal_wounds:3."); return; }
  const amount = Math.max(1, Math.min(n ?? 1, 9999));
  // "potions#3": the third of the potions, as /give? potions numbers them.
  const num = /^(.+?)#(\d+)$/.exec(q);
  let what: { cls: ItemClass; sub: string } | undefined;
  if (num) {
    const kind = KINDS.find((k) => k.word.startsWith(norm(num[1])) || k.cls === norm(num[1]));
    const of = kind && Object.values(kind.of());
    const d = of?.[Number(num[2]) - 1];
    if (!kind || !d) { fail(g, `There is no ${num[1]} number ${num[2]}. /give? ${kind?.word ?? ""} lists them.`); return; }
    what = { cls: kind.cls, sub: d.id };
  } else what = find(g, "item", q, ITEMS(), "/give?");
  if (!what) return;
  const p = g.player, stacks = ["missile", "potion", "scroll", "gold", "key"].includes(what.cls);
  let dropped = 0, last: Item | undefined;
  const times = stacks ? 1 : Math.min(amount, 26);
  for (let i = 0; i < times; i++) {
    const it = what.cls === "jewellery" ? makeJewellery(0, what.sub) : newItem(what.cls, what.sub, stacks ? amount : 1);
    if (what.cls === "wand") it.charges = wandCharges(what.sub, g.depthLevel());
    if (what.cls === "misc") it.charges = 3;
    if (what.cls === "book") it.spells = [...(DATA.items.books[what.sub]?.spells ?? [])];
    ID.identify(it);
    last = { ...it };
    if (!p.addItem(it)) { it.dropped = true; g.level.dropItem(it, tileX(p), tileY(p)); dropped++; }
  }
  if (!last) return;
  const name = what.cls === "gold" ? `${amount} gold` : `${itemName(last, { article: true })}${times > 1 ? ` (${times} of them)` : ""}`;
  say(g, `You are given ${name}${dropped ? `; your pack is full, so ${dropped > 1 ? "they lie" : "it lies"} at your feet` : ""}.`);
}

function warp(g: Game, arg: string): void {
  const [q, n] = split(arg.includes(":") ? arg : `${arg}:1`);
  const id = find(g, "branch", q, BRANCHES(g), "/warp?");
  if (!id) return;
  const most = g.plan.get(id)!.levels, depth = Math.round(n ?? 1);
  if (!(depth >= 1 && depth <= most)) { fail(g, `${DATA.branches[id].shortName} has floors 1 to ${most}.`); return; }
  if (g.level.branch === id && g.level.depth === depth) { fail(g, "You are there already."); return; }
  g.effectBurst(g.player.px, g.player.py, 0x60d0ff, 1, "teleport");
  g.world.run(g, () => g.enterLevel(id, depth, id === "BRANCH_DUNGEON" && depth === 1 ? { kind: "start" } : depth === 1 ? { kind: "branchDown" } : { kind: "down", idx: 0 }));
  g.sfx({ k: "teleport", x: g.player.px, y: g.player.py });
}

/** Every rune there is, of the branches and of Pandemonium's lords. */
const RUNE_NAMES = (): string[] => [...Object.values(RUNES).map((x) => x.name), ...PAN_LORDS.map((x) => x.rune)];
function allRunes(g: Game): void {
  const p = g.player;
  for (const r of RUNE_NAMES()) if (!p.runes.includes(r)) p.runes.push(r);
}

/** /runes: every rune; /runes:0 none at all; /runes:<n> that many more, of those not yet had, at random. */
function runes(g: Game, arg: string): void {
  const p = g.player, a = arg.trim();
  if (!a) { allRunes(g); say(g, `You have every rune: ${p.runes.length} of them.`, "lightmagenta"); return; }
  const n = Number(a);
  if (!Number.isInteger(n) || n < 0) { fail(g, "/runes, /runes:0 or /runes:<how many>"); return; }
  if (n === 0) { p.runes.length = 0; say(g, "You have no runes now.", "lightmagenta"); return; }
  const left = RUNE_NAMES().filter((r) => !p.runes.includes(r));
  if (!left.length) { fail(g, `You have every rune already: ${p.runes.length} of them.`); return; }
  const got: string[] = [];
  while (got.length < n && left.length) got.push(...left.splice(Math.floor(Math.random() * left.length), 1));
  p.runes.push(...got);
  say(g, `You have ${got.length > 1 ? `${got.length} more runes` : "one more rune"} (${got.join(", ")}): ${p.runes.length} in all.`, "lightmagenta");
}

/** /temple: the runes, the Orb, and there, beside the table. */
function toTemple(g: Game): void {
  allRunes(g);
  g.player.hasOrb = true;
  g.player.marks.delete("orb_power");
  if (g.level.branch !== "BRANCH_TEMPLE") {
    if (!g.plan.get("BRANCH_TEMPLE")) { fail(g, "There is no Temple in this game."); return; }
    g.world.run(g, () => g.enterLevel("BRANCH_TEMPLE", 1, { kind: "branchDown" }));
  }
  const t = g.level.pieces?.find((pc) => pc.kind === "runetable");
  if (!t) { fail(g, "The Temple has no table."); return; }
  const at = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([dx, dy]) => [t.x + dx, t.y + dy]).find(([x, y]) => !isSolid(g.level.get(x, y)) && !g.level.monsterAt(x, y));
  if (at) {
    g.moveActorTo(g.player, at[0], at[1]);
    g.player.yaw = Math.atan2(-(t.x - at[0]), -(t.y - at[1]));
    g.updateAim(g.player.yaw);
  }
  say(g, "You have the Orb and every rune, and the Temple's table is before you.", "lightmagenta");
}

function setSkill(g: Game, arg: string): void {
  const [q, n] = split(arg);
  if (n === undefined || Number.isNaN(n)) { fail(g, "Write it as /skill <skill>:<level>, such as /skill fighting:15 (or all:27)."); return; }
  const lvl = Math.max(0, Math.min(27, Math.floor(n)));
  const which = norm(q) === "all" ? [...SKILLS] : [find(g, "skill", q, SKILL_ENTRIES, "/skill?")].filter((s): s is Skill => !!s);
  if (!which.length) return;
  for (const s of which) g.player.setSkill(s, lvl);
  say(g, `${which.length > 1 ? "Every skill" : skillName(which[0])} is now at level ${lvl}.`);
}

function learn(g: Game, arg: string, on: boolean): void {
  const pw = find(g, "spell or ability", arg, POWERS(), on ? "/learn?" : "/forget?");
  if (!pw) return;
  const p = g.player, name = powerName(pw);
  if (pw.k === "spell") {
    const has = p.spells.includes(pw.id);
    if (on === has) { fail(g, on ? `You know ${name} already.` : `You don't know ${name}.`); return; }
    if (on) p.spells.push(pw.id);
    else p.spells = p.spells.filter((s) => s !== pw.id);
  } else {
    const a = ABILITIES.find((x) => x.id === pw.id)!;
    if (on === a.has(p)) { fail(g, on ? `You have ${name} already.` : `You don't have ${name}.`); return; }
    p.granted = (p.granted ?? []).filter((x) => x !== pw.id);
    p.withheld = (p.withheld ?? []).filter((x) => x !== pw.id);
    if (on && !a.has(p)) p.granted.push(pw.id);
    if (!on && a.has(p)) p.withheld.push(pw.id);
  }
  say(g, on ? `You know ${name}.` : `You forget ${name}.`);
}

function spawn(g: Game, arg: string, team: "hostile" | "player"): void {
  const [q, n] = split(arg);
  if (Number.isNaN(n)) { fail(g, "Write it as /spawn <monster>:<how many>, such as /spawn orc_warrior:3."); return; }
  const id = find(g, "monster", q, MONSTERS(), "/spawn?");
  if (!id) return;
  const p = g.player, def = DATA.monsters[id];
  // Before you, two steps off.
  const tx = Math.floor(p.px - Math.sin(p.yaw) * 2.5), ty = Math.floor(p.py - Math.cos(p.yaw) * 2.5);
  let made = 0;
  for (let i = 0; i < Math.max(1, Math.min(n ?? 1, 30)); i++) {
    const at = g.freeSpotNear(tx, ty, 6);
    const m = at && spawnMonster(g.level, def, at[0], at[1], absDepth(g.level.branch, g.level.depth));
    if (!m) break;
    m.team = team;
    m.state = "hunt";
    g.effectBurst(m.px, m.py, team === "player" ? 0x60ff60 : 0xff6060, 0.7, "summon");
    made++;
  }
  if (!made) fail(g, "There is no room for it here.");
  else say(g, `${def.name[0].toUpperCase()}${def.name.slice(1)} ${team === "player" ? "joins you" : "appears"}${made > 1 ? `, ${made} of them` : ""}.`);
}

/** /randomize [level] [species] [background]: somebody else at random; what is typed is kept, the rest is rolled. */
function reroll(g: Game, arg: string): void {
  const wish: { xl?: number; species?: string; job?: string } = {};
  const species: Entry<string>[] = Object.values(DATA.species).map((s) => ({ key: norm(s.id.replace(/^SP_/, "")), name: s.name, it: s.id }));
  const jobs: Entry<string>[] = Object.values(DATA.jobs).filter((j) => j.id !== "JOB_GRAVEDIGGER").map((j) => ({ key: norm(j.id.replace(/^JOB_/, "")), name: j.name, it: j.id }));
  const fits = (all: Entry<string>[], k: string) => {
    const exact = all.filter((e) => e.key === k || norm(e.name) === k);
    return exact.length ? exact : all.filter((e) => e.key.includes(k) || norm(e.name).includes(k));
  };
  for (const w of arg.trim().split(/\s+/).filter(Boolean)) {
    const n = Number(w);
    if (Number.isInteger(n)) {
      if (n < 1 || n > 27) { fail(g, "The level is from 1 to 27."); return; }
      wish.xl = n;
      continue;
    }
    const k = norm(w), sp = fits(species, k), jb = fits(jobs, k);
    if (sp.length === 1 && !(jb.length === 1 && norm(jb[0].name) === k)) wish.species = sp[0].it;
    else if (jb.length === 1) wish.job = jb[0].it;
    else { fail(g, `"${w}" isn't one species or background${sp.length + jb.length ? `: it could be ${[...sp, ...jb].slice(0, 8).map((e) => e.key).join(", ")}` : ""}.`); return; }
  }
  randomize(g, wish);
}

function demo(g: Game, k: "record" | "stop" | "replay", arg: string): void {
  if (g.hooks.demo) g.hooks.demo(k, arg);
  else fail(g, "Recordings can only be made where the game is shown.");
}

function toggle(g: Game, k: "god" | "buddha" | "invisible", on: string, off: string): void {
  const c = g.cheats!;
  c[k] = !c[k];
  say(g, c[k] ? on : off, c[k] ? "lightgreen" : "lightgrey");
  if (k === "invisible" && c.invisible) {
    // Those after you lose you.
    for (const m of g.level.monsters) if (m.team === "hostile" && (m.foeUid === g.player.uid || m.targetUid === g.player.uid)) { m.foeUid = undefined; m.targetUid = -1; m.goalX = -1; if (m.state === "hunt") m.state = "wander"; }
  }
}

const COMMANDS: Command[] = [
  { name: "?", help: "this list", cheat: false, run: (g) => list(g, "Commands", COMMANDS.filter((c) => !c.cheat).map(line), "Cheats: /cheats 1 turns them on, /cheats? lists them.") },
  { name: "cheats", args: "1 or 0", help: "turn cheats on or off", cheat: false, run: (g, a) => {
    const on = a.trim() === "1" || a.trim() === "on";
    if (!on && !(a.trim() === "0" || a.trim() === "off")) { fail(g, "Write /cheats 1 to turn them on, /cheats 0 to turn them off."); return; }
    const set = () => {
      g.cheats = { ...(g.cheats ?? {}), on, used: cheated(g) || on };
      if (!on) Object.assign(g.cheats, { god: false, buddha: false, invisible: false });
      say(g, on ? "Cheats are on. /cheats? lists them. Wins in this game won't count." : "Cheats are off.", on ? "yellow" : "lightgrey");
    };
    if (on && !cheated(g) && g.hooks.confirm) g.hooks.confirm(WARNING, "Turn cheats on", "Leave them off", set);
    else set();
  } },
  { name: "cheats?", help: "the list of cheats", cheat: false, run: (g) => list(g, `Cheats (${g.cheats?.on ? "on" : "off: /cheats 1 turns them on"})`, COMMANDS.filter((c) => c.cheat).map(line), "A ? after a command, such as /give? potions, lists what it takes; a word after it searches the list.") },
  { name: "god", help: "nothing hurts you", cheat: true, run: (g) => toggle(g, "god", "God mode: nothing can hurt you.", "God mode is off.") },
  { name: "buddha", help: "your health never drops below 1", cheat: true, run: (g) => toggle(g, "buddha", "Buddha mode: you can be hurt, but not killed.", "Buddha mode is off.") },
  { name: "invisible", help: "no enemy can see you", cheat: true, run: (g) => toggle(g, "invisible", "No enemy can see you now.", "Enemies can see you again.") },
  { name: "warp", args: "<branch>:<floor>", help: "go to a floor, such as /warp lair:3", cheat: true, run: warp },
  { name: "warp?", help: "the branches", cheat: true, run: (g, a) => listOf(g, "Branches in this game", BRANCHES(g).map((e) => ({ ...e, name: `${e.name}, floors 1-${g.plan.get(e.it)!.levels}` })), a, "/warp <branch>:<floor>") },
  { name: "skill", args: "<skill>:<level>", help: "set a skill, 0-27 (all:27 sets every one)", cheat: true, run: setSkill },
  { name: "skill?", help: "the skills", cheat: true, run: (g, a) => listOf(g, "Skills", SKILL_ENTRIES.map((e) => ({ ...e, name: `${e.name}, now ${g.player.skills[e.it].level.toFixed(1)}` })), a, "/skill <skill>:<level>") },
  { name: "give", args: "<item>:<amount>", help: "be given something, such as /give heal_wounds:3 or /give potions#2", cheat: true, run: give },
  { name: "give?", args: "[kind or word]", help: "the kinds of item; /give? potions numbers them, /give? fire searches", cheat: true, run: (g, a) => {
    const kind = KINDS.find((k) => a.trim() && (k.word.startsWith(norm(a)) || k.cls === norm(a)));
    if (kind) { const all = ITEMS().filter((e) => e.group === kind.word); list(g, `${kind.word[0].toUpperCase()}${kind.word.slice(1)}: ${all.length}`, all.map((e, i) => row(e, i)), `/give <item>:<amount>, or /give ${kind.word}#<number>:<amount>`); return; }
    if (a.trim()) { listOf(g, "Items", ITEMS(), a, "/give <item>:<amount>"); return; }
    list(g, "Kinds of item", KINDS.map((k) => `${k.word}: ${Object.keys(k.of()).length}`), "/give? <kind> numbers the items of a kind; /give? <word> searches them all.");
  } },
  { name: "learn", args: "<spell or ability>", help: "learn it, whatever it needs", cheat: true, run: (g, a) => learn(g, a, true) },
  { name: "learn?", args: "[word]", help: "spells and abilities to learn", cheat: true, run: (g, a) => listOf(g, "Spells and abilities", POWERS().filter((e) => !(e.it.k === "spell" ? g.player.spells.includes(e.it.id) : ABILITIES.find((x) => x.id === e.it.id)?.has(g.player))), a, "/learn <spell or ability>") },
  { name: "forget", args: "<spell or ability>", help: "forget it", cheat: true, run: (g, a) => learn(g, a, false) },
  { name: "forget?", help: "what you know", cheat: true, run: (g, a) => listOf(g, "What you know", POWERS().filter((e) => e.it.k === "spell" ? g.player.spells.includes(e.it.id) : ABILITIES.find((x) => x.id === e.it.id)?.has(g.player)), a, "/forget <spell or ability>") },
  { name: "spawn", args: "<monster>:<how many>", help: "an enemy before you", cheat: true, run: (g, a) => spawn(g, a, "hostile") },
  { name: "spawn?", args: "[word]", help: "the monsters", cheat: true, run: (g, a) => listOf(g, "Monsters", MONSTERS(), a, "/spawn <monster>:<how many>, /ally <monster>") },
  { name: "ally", args: "<monster>:<how many>", help: "a monster on your side", cheat: true, run: (g, a) => spawn(g, a, "player") },
  { name: "end", args: "[1|2]", help: "straight to the end, out of the dungeon with the Orb of Zot as it is; /end 1 uncharged, /end 2 charged", cheat: true, run: (g, a) => {
    const was = g.player.hasOrb;
    g.player.hasOrb = true;
    if (a.trim() === "2") g.player.marks.set("orb_power", 1);
    else if (a.trim() === "1" || !was) g.player.marks.delete("orb_power");
    beginFinale(g);
  } },
  { name: "runes", args: "[:<how many>]", help: "every rune; /runes:3 three more at random, /runes:0 none at all", cheat: true, run: runes },
  { name: "orb", help: "the Orb of Zot", cheat: true, run: (g) => {
    if (g.player.hasOrb) { fail(g, "You have it already."); return; }
    g.player.hasOrb = true;
    g.player.marks.delete("orb_power");
    say(g, `You have the Orb of Zot, and ${g.player.runes.length || "no"} rune${g.player.runes.length === 1 ? "" : "s"}.`, "lightmagenta");
  } },
  { name: "temple", help: "to the Temple's table, with the Orb and every rune", cheat: true, run: toTemple },
  { name: "heal", help: "full health and magic, and no poison", cheat: true, run: (g) => { const p = g.player; p.hp = p.maxHp; p.mp = p.maxMp; p.status.delete("poison"); say(g, "You are whole again."); } },
  { name: "xl", args: "<level>", help: "go up to an experience level", cheat: true, run: (g, a) => {
    const p = g.player, n = Math.floor(Number(a));
    if (!(n >= 1 && n <= 27)) { fail(g, "Write /xl and a level from 1 to 27."); return; }
    if (n <= p.xl) { fail(g, `You are level ${p.xl} already; levels can't be taken away.`); return; }
    g.learn(expNeeded(n, p.apt("xp")) - p.xp + 1);
  } },
  { name: "gold", args: "<amount>", help: "be given gold", cheat: true, run: (g, a) => give(g, `gold:${a.trim() || 1000}`) },
  { name: "piety", args: "<0-200>", help: "set your piety with your god", cheat: true, run: (g, a) => {
    const n = Number(a), p = g.player;
    if (!p.god) { fail(g, "You don't worship a god."); return; }
    if (!(n >= 0 && n <= 200)) { fail(g, "Write /piety and a number from 0 to 200."); return; }
    p.faith.piety = Math.round(n);
    say(g, `Your piety with ${p.god} is ${p.faith.piety}.`);
  } },
  { name: "mutate", args: "<mutation>", help: "gain a mutation, or a level more of it", cheat: true, run: (g, a) => { const id = find(g, "mutation", a, MUTATIONS(), "/mutate?"); if (id && !mutate(g, id, { force: true })) fail(g, "Nothing changes."); } },
  { name: "unmutate", args: "<mutation>", help: "lose a level of a mutation", cheat: true, run: (g, a) => { const id = find(g, "mutation", a, MUTATIONS(), "/mutate?"); if (id && !deleteMutation(g, id)) fail(g, "Nothing changes."); } },
  { name: "mutate?", args: "[word]", help: "the mutations", cheat: true, run: (g, a) => listOf(g, "Mutations", MUTATIONS(), a, "/mutate <mutation>, /unmutate <mutation>") },
  { name: "map", help: "the whole floor on your map", cheat: true, run: (g) => { g.revealLevel(); say(g, "You know this floor now."); } },
  { name: "identify", help: "know every kind of potion, scroll, wand and jewellery", cheat: true, run: (g) => {
    for (const k of [DATA.items.potions, DATA.items.scrolls, DATA.items.wands, DATA.items.jewellery]) for (const id of Object.keys(k)) ID.known.add(id);
    say(g, "You know what everything is.");
  } },
  { name: "killall", help: "every enemy on the floor dies", cheat: true, run: (g) => {
    const foes = g.level.monsters.filter((m) => m.team === "hostile" && m.alive() && !m.isFirewood());
    for (const m of foes) g.killMonster(m, g.player, "cheat");
    say(g, `${foes.length} ${foes.length === 1 ? "enemy dies" : "enemies die"}.`);
  } },
  { name: "randomize", args: "[level] [species] [background]", help: "become somebody else at random, partway through a run, on a floor that suits them; /randomize 18 minotaur keeps what you type", cheat: true, run: reroll },
  { name: "record", help: "record what you see and do, to watch again with /replay", cheat: false, run: (g) => demo(g, "record", "") },
  { name: "stop", help: "stop recording, and keep the recording (also as a .dem file)", cheat: false, run: (g) => demo(g, "stop", "") },
  { name: "replay", help: "watch a recording again: one kept here, or a .dem file", cheat: false, run: (g, a) => demo(g, "replay", a) },
  { name: "where", help: "where you are", cheat: false, run: (g) => say(g, `${placeName(g.level.branch, g.level.depth)} (${g.level.branch}), at ${tileX(g.player)},${tileY(g.player)}.`) },
];
function line(c: Command): string { return `/${c.name}${c.args ? ` ${c.args}` : ""}  -  ${c.help}`; }

/** Something typed that starts with "/": done, and the log says so. */
export function command(g: Game, text: string): void {
  const m = /^\/(\S+)\s*(.*)$/.exec(text.trim());
  if (!m) return;
  let [, name, arg] = m;
  name = name.toLowerCase();
  // "/give?potions" as well as "/give? potions".
  if (name.includes("?") && !name.endsWith("?")) { arg = `${name.slice(name.indexOf("?") + 1)} ${arg}`.trim(); name = name.slice(0, name.indexOf("?") + 1); }
  // "/runes:3" as well as "/runes 3".
  if (name.includes(":") && !COMMANDS.some((x) => x.name === name)) { arg = `${name.slice(name.indexOf(":") + 1)} ${arg}`.trim(); name = name.slice(0, name.indexOf(":")); }
  const c = COMMANDS.find((x) => x.name === name) ?? (name === "buddah" ? COMMANDS.find((x) => x.name === "buddha") : undefined);
  if (!c) { fail(g, `There is no command /${name}. /? lists them.`); return; }
  if (c.cheat && !g.cheats?.on) { fail(g, `/${c.name} is a cheat: /cheats 1 turns cheats on.`); return; }
  c.run(g, arg);
}
