// Creatures that speak: to you, to each other and to themselves. Whoever has something to say about what has just happened
// says it, as their kind, their character and what they know of you would have it; the words are in lines.ts. While nobody has
// noticed you they chat among themselves. Runs with the game, so in a shared one everybody hears the same.
import { isRoof } from "../dungeon/roof";
import { DATA } from "../data";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { type Mood, feelingOf } from "../net/mood";
import { type Actor, friendly, hasStatus, hostileTo, isMerc } from "./actor";
import type { Game } from "./game";
import { incantation, powersOf } from "./incant";
import { wordsHeard } from "./setpieces";
import { mysteryWords } from "./mysteries";
import { giveOrders } from "./orders";
import { busyWith } from "./habits";
import { isKeeper, shopOf } from "./keepers";
import { itemPrice, shopItemName } from "./shops";
import { EPITHETS, JOKES, MATE_TOPICS, PRAISE, QUARRELS, RULES, type Register, type Rule, SYLLABLES, type Situation, TOPICS, type Topic } from "./lines";
import type { Monster } from "./monster";
import type { Player } from "./player";
import { rand, random2, randomRange } from "../rng";
import { skyOver, themeOf } from "../render/themes";
import { balconyCell } from "../dungeon/balcony";
import { cap } from "./combat";
import { type Actor as VoiceActor, BODY, SPOKEN, actorFor, clipKey, clipOf, dialect, partOf, ways } from "./voiced";

/** How somebody sounds: whose recordings they speak with, and how much higher and faster. The larger they are, the deeper. */
export interface VoiceSpec { actor: VoiceActor; rate: number; kind: string }
/** What somebody says: as it is written, and as it is heard. */
export interface Words { text: string; heard: string }

type Trait = "bold" | "craven" | "cruel" | "weary" | "sly" | "jolly";
const TRAITS: Trait[] = ["bold", "craven", "cruel", "weary", "sly", "jolly"];

/** All that a line can depend on. */
export interface Ctx {
  kind: string; reg: Register; trait: Trait;
  /** Their own health and that of the player, 0 to 1. */
  hp: number; foeHp: number;
  foe: Player;
  /** Others of their side nearby, whoever is nearest first. */
  mates: Monster[];
  /** Who of theirs was killed here last, and how many in all. */
  dead?: string; fallen: number;
  /** The player is far stronger; of their own people; has no weapon; casts spells. */
  much: boolean; kin: boolean; bare: boolean; caster: boolean;
  weapon: string; mine: string;
  god: string; runes: number; place: string; depth: number;
  /** They ran from the player before; they have just been woken. */
  fled: boolean; woken: boolean;
  enemies: number;
  /** They are walking their rounds (patrols.ts). */
  rounds: boolean;
  /** Their own shop is of this sort. */
  sells: string;
  /** What there is on this floor to have heard of: unsolved puzzles, scenes, pieces of mysteries. */
  here: Set<string>;
  /** The weather blowing in, if any. */
  weather: string;
  has(s: string): boolean; foeHas(s: string): boolean;
}

interface Stage {
  t: number; check: number;
  /** Until when somebody speaks, and how important that is. */
  busy: number; rank: number; by?: Monster;
  /** When somebody may say something that isn't urgent. */
  next: number;
  /** When a bot last said something. */
  mates: number;
  later: { at: number; g: Game; f: () => void }[];
  talk?: { a: Monster; b: Monster; lines: Words[]; i: number; ok?: (m: Monster) => boolean; moods?: Mood[]; cross?: boolean };
  /** Two who have come to blows: who gives in after so many, and when the next one lands. */
  brawl?: { a: Monster; b: Monster; loser: Monster; blows: number; at: number; till: number };
  /** When to look again whether bots rest together. */
  rest: number;
  used: string[];
  dead: { name: string; kind: string; team: string }[];
  /** When somebody last passed on a rumour, or spoke of the weather. */
  rumoured: number; aired: number; mooned: number;
}
interface Memory { last: number; greeted?: number; met: boolean; fled: boolean; worst: number; /** Has spoken of its end, or had the chance to. */ grave?: boolean }

const stages = new WeakMap<Level, Stage>(), memories = new WeakMap<Monster, Memory>();
const stageOf = (l: Level): Stage => {
  let s = stages.get(l);
  if (!s) stages.set(l, s = { t: 0, check: 0, busy: 0, rank: 0, next: 4, mates: -99, later: [], used: [], dead: [], rest: 2, rumoured: -99, aired: -99, mooned: -99 });
  return s;
};
const memoryOf = (m: Monster): Memory => {
  let x = memories.get(m);
  if (!x) memories.set(m, x = { last: -99, met: false, fled: false, worst: 1 });
  return x;
};

/** Whoever has less of their health left is gravely hurt. */
const GRAVE = 0.4;
/** How far a voice carries, in tiles. */
const EARSHOT = 13;
/** What interrupts what, and how likely it is to be said at all. */
const WEIGHT: Partial<Record<Situation, [number, number]>> = {
  notice: [3, 0.85], again: [3, 0.8], gloat: [2, 0.4], hurt: [2, 0.5], dying: [4, 1], flee: [3, 0.8], beg: [2, 1], lastwords: [4, 1], avenge: [4, 0.85], shaken: [4, 0.9], triumph: [5, 1], noise: [4, 1], racket: [4, 1], missed: [1, 0.12], lost: [2, 0.6], body: [2, 0.9], wreck: [1, 0.8],
  mercHail: [3, 0.95], mercIdle: [1, 0.7], mercOrb: [5, 1], seeRead: [2, 0.45], seeDrink: [2, 0.45], allySeeRead: [1, 0.3], allySeeDrink: [1, 0.3], rumor: [1, 1], weather: [1, 1], moon: [1, 1], vista: [1, 1], dusk: [1, 1],
  orbTaken: [5, 1], allyOrb: [5, 1], allyMoon: [5, 1], quake: [3, 0.7], allyQuake: [3, 0.6],
  allyWorry: [4, 1], allyHurt: [3, 0.6], allyCheer: [2, 0.35], allyMourn: [4, 0.9], allyFight: [2, 0.5],
  mateThanks: [2, 1], mateBuy: [2, 1], matePray: [3, 1], mateKneel: [2, 0.8], mateChest: [2, 0.8], mateGear: [1, 0.4], mateDrink: [1, 0.8],
};

// ------------------------------------------------------------------ who they are

const KINDS: [RegExp, string][] = [
  [/orc\b|orcula/i, "orc"], [/goblin/i, "goblin"], [/kobold/i, "kobold"], [/gnoll/i, "gnoll"], [/ogre|troll|giant|cyclops|ettin|titan|juggernaut|\boni\b/i, "ogre"], [/deep elf|\belf\b/i, "elf"], [/dwarf/i, "dwarf"],
  [/merfolk|siren|nymph/i, "merfolk"], [/naga|serpent/i, "naga"], [/draconian/i, "draconian"], [/centaur|yaktaur|minotaur|satyr|faun/i, "centaur"], [/spriggan|halfling/i, "spriggan"], [/tengu/i, "tengu"],
];
const UNIQUE_KINDS: Record<string, string> = {
  Crazy: "kobold", Ijyb: "goblin", Robin: "goblin", Pikel: "kobold", Sonja: "kobold", Urug: "orc", Nergalle: "orc", Saint: "orc", Grum: "gnoll", Erolcha: "ogre", Snorg: "ogre", Chuck: "ogre", Polyphemus: "ogre", Antaeus: "ogre", Lodul: "ogre", Parghit: "ogre", Pargi: "ogre", Grunn: "gnoll",
  Dowan: "elf", Duvessa: "elf", Fannar: "elf", Jorgrun: "dwarf", Wiglaf: "dwarf", Ilsuiw: "merfolk", Vashnia: "naga", Aizul: "naga", Xtahua: "draconian", Bai: "draconian", Tiamat: "draconian", Nessos: "centaur", Asterion: "centaur", Agnes: "spriggan", Sojobo: "tengu",
};
const REGISTER: Record<string, Register> = { orc: "rough", goblin: "rough", kobold: "rough", gnoll: "rough", ogre: "brute", elf: "high", naga: "high", undead: "high", demon: "high", holy: "high", draconian: "high" };
/** Which of them you belong to. */
const KIN: Record<string, string> = {
  SP_HUMAN: "human", SP_MINOTAUR: "centaur", SP_DEEP_ELF: "elf", SP_MOUNTAIN_DWARF: "dwarf", SP_MERFOLK: "merfolk", SP_TROLL: "ogre", SP_OGRE: "ogre", SP_ONI: "ogre", SP_NAGA: "naga", SP_KOBOLD: "kobold", SP_SPRIGGAN: "spriggan",
  SP_TENGU: "tengu", SP_MUMMY: "undead", SP_REVENANT: "undead", SP_DEMONSPAWN: "demon", SP_GNOLL: "gnoll", SP_BASE_DRACONIAN: "draconian", SP_HILL_ORC: "orc",
};

/** A number that belongs to them, the same whoever asks. */
const seed = (m: Monster, k: number): number => {
  let h = Math.imul((m.avatarOf ? [...m.def.name].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7) : m.uid) + 77, 2654435761) ^ Math.imul(k + 1, 1597334677);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

export function kindOf(m: Monster): string {
  if (m.avatarOf) return KIN[m.avatarOf.player.species.id] ?? "human";
  if (isMerc(m)) return KIN[Object.keys(DATA.species)[m.marks.get("merc_sp") ?? -1] ?? ""] ?? "human";
  const d = m.def, name = d.name, u = d.unique ? UNIQUE_KINDS[name.split(" ")[0]] : undefined;
  if (u) return u;
  for (const [re, k] of KINDS) if (re.test(name)) return k;
  return d.holiness.includes("undead") ? "undead" : d.holiness.includes("demonic") ? "demon" : d.holiness.includes("holy") ? "holy" : "human";
}

/** They have a body like people, and a mind to speak with. People speak for themselves, but bots don't. */
export function speaks(m: Monster): boolean {
  const d = m.def;
  if (m.avatarOf) return !!m.avatarOf.bot;
  if (isMerc(m)) return true;
  return d.intelligence === "human" && d.flags.includes("speaks") && /^humanoid|^naga|^centaur/.test(d.shape) && !/^silent|statue|golem|tesseract|dynamo|cannon|mortar|toe$|cob$/.test(d.name);
}
const able = (m: Monster) => speaks(m) && m.alive() && !["silenced", "paralysed", "petrified"].some((s) => hasStatus(m, s));

/** Nobody but themselves uses it. */
export function ownName(m: Monster): string {
  if (m.avatarOf) return m.def.name;
  if (m.customName) return m.customName.split(" ")[0];
  if (m.def.unique) { const w = m.def.name.split(" "); return /^(Crazy|Saint)$/.test(w[0]) ? w[1] : /^(Killer|Cloud|Head)$/.test(w[0]) ? m.def.name : w[0]; }
  const [a, b] = SYLLABLES[kindOf(m)] ?? SYLLABLES.human;
  return a[Math.floor(seed(m, 1) * a.length)] + b[Math.floor(seed(m, 2) * b.length)];
}

/** Those who sound higher or lower than others who share their voice. */
const THROATS: Record<string, number> = { kobold: 1.08, spriggan: 1.12, tengu: 1.08, gnoll: 1.14, dwarf: 0.93, centaur: 0.94, draconian: 0.94, holy: 0.96 };
export function voiceSpec(m: Monster): VoiceSpec {
  const kind = kindOf(m), f = m.def.flags, female = f.includes("female") || /siren|nymph/.test(m.def.name) || ((!m.def.unique || !!m.avatarOf) && !f.includes("male") && seed(m, 3) < (kind === "merfolk" ? 0.6 : 0.35)), actor = actorFor(kind, female);
  // Women among those who have only a man's voice: a little higher.
  const rate = (m.sizeScale() / BODY[actor]) ** -0.4 * (THROATS[kind] ?? 1) * (female && actor !== "woman" && f.includes("female") ? 1.12 : 1) * (0.95 + seed(m, 5) * 0.1);
  return { kind, actor, rate: Math.max(0.72, Math.min(1.35, rate)) };
}

// ------------------------------------------------------------------ what they know

const weaponName = (w: { cls: string; sub: string } | null | undefined): string => (!w ? "" : w.cls === "weapon" ? DATA.items.weapons[w.sub]?.name ?? "" : w.cls === "staff" ? "staff" : "").toLowerCase();
const apart = (a: Actor, b: Actor) => Math.hypot(a.px - b.px, a.py - b.py);

function context(g: Game, m: Monster): Ctx {
  const p = g.player, l = g.level, st = stageOf(l), kind = kindOf(m), ours = friendly(p, m);
  const mates = l.monsters.filter((o) => o !== m && o.alive() && o.team === m.team && speaks(o) && o.state !== "asleep" && apart(o, m) < 7).sort((a, b) => apart(a, m) - apart(b, m));
  const gone = st.dead.filter((d) => d.team === m.team && (ours || d.kind === kind || mates.some((o) => kindOf(o) === d.kind)));
  return {
    kind, reg: REGISTER[kind] ?? "plain", trait: TRAITS[Math.floor(seed(m, 7) * TRAITS.length)], hp: m.hp / Math.max(1, m.maxHp), foeHp: p.hp / Math.max(1, p.maxHp), foe: p, mates,
    dead: gone[gone.length - 1]?.name, fallen: gone.length,
    much: p.xl >= m.def.hd + 6, kin: KIN[p.species.id] === kind, bare: !p.equip.weapon, caster: p.spells.length >= 4, weapon: weaponName(p.equip.weapon), mine: weaponName(m.inv.weapon),
    god: p.god ?? "", runes: p.runes.length, place: l.branch, depth: g.depthLevel(), fled: memoryOf(m).fled, woken: g.time - (m.marks.get("woke_t") ?? -99) < 3,
    enemies: g.visibleHostiles().length, rounds: m.marks.has("patrol") && !busyWith(m), sells: shopOf(l, m)?.type ?? "", has: (s) => hasStatus(m, s), foeHas: (s) => hasStatus(p, s),
    here: hereOf(l), weather: l.weather && l.weather.until > g.time ? l.weather.kind : "",
  };
}

/** What could be talked of on a floor. */
function hereOf(l: Game["level"]): Set<string> {
  const s = new Set<string>(l.scenes ?? []);
  for (const pz of l.puzzles ?? []) if (!pz.done) s.add(pz.kind);
  for (const pc of l.pieces ?? []) s.add(pc.kind);
  if (l.monsters.some((m) => m.def.unique && m.team === "hostile" && m.alive())) s.add("dread");
  return s;
}

const NUMBERS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = (n: number) => NUMBERS[n] ?? "dozens";
const SIDES = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
const side = (dx: number, dy: number) => SIDES[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];

/** The way to the nearest stairs down, as far as the player has seen the level. */
function wayDown(g: Game): string {
  const l = g.level, p = g.player;
  let best = Infinity, way = "I don't know this place any better than you do.";
  for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
    if (l.get(x, y) !== F.STAIRS_DOWN || !l.explored[l.idx(x, y)]) continue;
    const dx = x + 0.5 - p.px, dy = y + 0.5 - p.py, d = Math.hypot(dx, dy);
    if (d < best) { best = d; way = d < 3 ? "The stairs? You're almost standing on them." : `There were stairs to the ${side(dx, dy)}.`; }
  }
  return way;
}

const GOODS: Record<string, string> = { weapon: "weapons", "antique weapon": "antique weapons", armour: "armour", "antique armour": "antique armour", antiques: "antiques", jewellery: "jewellery", book: "books", distillery: "potions", scroll: "scrolls", general: "a bit of everything" };

function slot(word: string, g: Game, m: Monster, c: Ctx, you?: Monster): string {
  const names = EPITHETS[g.player.species.id] ?? [g.player.species.name.toLowerCase()];
  switch (word) {
    case "foe": return names[c.reg === "high" || c.reg === "plain" ? 0 : random2(names.length)];
    case "friend": return c.mates[0] ? ownName(c.mates[0]) : "";
    case "you": return you ? ownName(you) : "";
    case "name": return ownName(m);
    case "goods": return GOODS[c.sells] ?? "";
    case "ware": case "price": {
      const s = shopOf(g.level, m), it = s?.stock[Math.floor(g.time / 20) % Math.max(1, s.stock.length)];
      return !s || !it ? "" : word === "price" ? String(itemPrice(it, s)) : shopItemName(it, s).replace(/^([+-]\d+|\d+) /, (_, n: string) => (/[+-]/.test(n) ? "" : `${n} `));
    }
    case "dead": return c.dead ?? "";
    case "fallen": return count(c.fallen);
    case "many": return count(c.mates.length + 1);
    case "enemies": return count(c.enemies);
    case "weapon": return c.weapon;
    case "mine": return c.mine;
    case "god": return c.god;
    case "way": return wayDown(g);
    case "wrongway": return `to the ${SIDES[random2(8)]}`;
    default: return "";
  }
}

/** The words themselves; undefined if something that is needed for them isn't there. */
function fill(line: string, g: Game, m: Monster, c: Ctx, you?: Monster): Words | undefined {
  let ok = true;
  const all = ways(line), chosen = all[random2(all.length)], instead = SPOKEN[line] ?? chosen;
  const put = (t: string) => t.replace(/\{(\w+)\}/g, (_, w: string) => {
    const v = slot(w.toLowerCase(), g, m, c, you);
    if (!v) { ok = false; return ""; }
    return w[0] === w[0].toUpperCase() ? cap(v) : v;
  }).replace(/\b([Aa]) (?=[aeio])/g, "$1n ");
  const full = put(chosen), spoken = instead === chosen ? full : put(instead);
  if (!ok) return undefined;
  // Whoever hears "my friend" shouldn't read another word; but a name that is only left out can be read.
  const heard = dialect(spoken, c.reg), shown = partOf(instead, line) || instead === chosen ? full : spoken;
  return { text: m.def.unique && !m.avatarOf ? shown : dialect(shown, c.reg), heard };
}

function pick<T extends { w: number }>(all: T[]): T {
  let x = rand() * all.reduce((a, b) => a + b.w, 0), i = 0;
  while (i < all.length - 1 && (x -= all[i].w) > 0) i++;
  return all[i];
}

function remember(st: Stage, t: string): void {
  st.used.push(t);
  if (st.used.length > 90) st.used.splice(0, 30);
}

/** What Crawl itself has its characters say, by situation. */
const OWN: Partial<Record<Situation, string>> = { lastwords: "killed", triumph: "triumphant", flee: "fleeing", beg: "fleeing", notice: "", again: "", taunt: "", gloat: "", allyIdle: "friendly", allyFight: "friendly" };

/** A line for the moment: of all rules that apply, rather those that ask for more. */
export function lineFor(g: Game, m: Monster, on: Situation): (Words & { mood: Mood }) | undefined {
  const c = context(g, m), st = stageOf(g.level), fits = new Set<string>([c.reg, c.kind, c.trait]), fresh = (t: string) => !st.used.includes(t), key = OWN[on];
  const own = m.def.unique && !m.avatarOf && key !== undefined ? DATA.speech[m.def.name]?.[key]?.filter(fresh) : undefined;
  if (own?.length && rand() < 0.8) {
    const line = own[random2(own.length)], all = ways(line), t = all[random2(all.length)];
    remember(st, line);
    return { text: t, heard: t, mood: feelingOf(t).mood };
  }
  const all: { w: number; r: Rule; text: string }[] = [], brutes = c.reg === "brute" && RULES.some((r) => r.on === on && r.who === "brute");
  for (const r of RULES) {
    if (r.on !== on) continue;
    const who = r.who?.split(" ");
    if (who && !who.some((x) => fits.has(x)) || r.is && !r.is(c)) continue;
    // The slow ones have a way of talking that isn't everybody's.
    if (brutes && !who?.some((x) => x === "brute" || x === c.kind)) continue;
    const w = (r.is ? 4 : 1) * (!who ? 1 : who.includes(c.kind) ? 2.5 : who.includes(c.trait) ? 2 : 1.6);
    for (const text of r.say) all.push({ w: (w / Math.sqrt(r.say.length)) * (fresh(text) ? 1 : 0.02), r, text });
  }
  for (let tries = 0; tries < 12 && all.length; tries++) {
    const o = pick(all), said = fill(o.text, g, m, c);
    all.splice(all.indexOf(o), 1);
    if (!said) continue;
    remember(st, o.text);
    return { ...said, mood: o.r.mood ?? feelingOf(said.text).mood };
  }
  return undefined;
}

// ------------------------------------------------------------------ saying it

export function utter(g: Game, m: Monster, { text, heard }: Words, mood: Mood, rank: number, to?: Actor | null): void {
  const st = stageOf(g.level), voice = voiceSpec(m), clip = clipKey(heard), secs = (clipOf(voice.actor, clip)?.[2] ?? 0.7 + text.length / 13.5) / voice.rate + 0.1;
  st.busy = st.t + secs;
  st.rank = rank;
  st.next = Math.max(st.next, st.busy + randomRange(3, 8));
  st.by = m;
  memoryOf(m).last = st.t;
  const loud = text.includes("!") || mood === "angry", verb = text.endsWith("?") ? "asks" : mood === "scared" ? "cries" : loud ? (REGISTER[voice.kind] === "brute" ? "roars" : "shouts") : text.includes("...") ? "mutters" : "says";
  for (const v of g.floor?.games ?? [g]) {
    const d = apart(v.player, m);
    if (d > EARSHOT) continue;
    if (v.seen.has(m.uid)) v.msg(`${cap(m.name(true))} ${verb}, "${text}"`, friendly(v.player, m) ? "lightgreen" : "lightcyan");
    else if (d < 10) v.msg(`You hear a voice: "${text}"`, "darkgrey");
  }
  g.sfx({ k: "talk", m, text, mood, to: to ?? null, x: m.px, y: m.py, secs, loud, voice, clip });
}

/** Something has happened that they may want to say something about. */
export function talkOn(g: Game, m: Monster, on: Situation, to: Actor | undefined = g.player): boolean {
  const [rank, chance] = WEIGHT[on] ?? [1, 1];
  // Nobody chats while time flies; but whoever finds you then ends that.
  if (!able(m) || (g.timeScale > 1 && rank < 3)) return false;
  const st = stageOf(g.level), x = memoryOf(m), again = on === "notice" && x.met;
  if (on === "notice") x.met = true;
  if (on === "flee") x.fled = true;
  if ((st.t < st.busy && rank <= st.rank) || st.t - x.last < (rank >= 3 ? 1.5 : 6) || rand() > (m.avatarOf ? BOT_CHANCE[on] ?? chance : m.def.unique ? Math.max(chance, 0.9) : chance)) return false;
  if (m.avatarOf && st.t - st.mates < (on === "matePray" ? 3 : on.startsWith("mate") ? 8 : rank >= 4 ? 6 : 35)) return false;
  if (apart(g.player, m) > EARSHOT) return false;
  const line = lineFor(g, m, again ? "again" : on);
  if (!line) return false;
  st.talk = undefined;
  utter(g, m, line, line.mood, rank, to);
  if (m.avatarOf) { st.mates = st.t; if (to) m.avatarOf.bot?.heed(to); }
  // Now and then another one has something to say to that.
  const pal = on === "allyIdle" && m.avatarOf && rand() < 0.25 ? g.level.monsters.find((o) => o !== m && o.avatarOf && able(o) && apart(o, m) < 7) : undefined;
  if (pal) st.later.push({ g, at: st.busy + 0.4, f: () => {
    const back = able(pal) && st.t >= st.busy && !g.visibleHostiles().length ? lineFor(g, pal, "allyReOther") : undefined;
    if (back) { utter(g, pal, back, back.mood, 1, m); st.mates = st.t; }
  } });
  return true;
}

/** Bots are always there, so they say less than others do. */
const BOT_CHANCE: Partial<Record<Situation, number>> = { allyCheer: 0.12, allyFight: 0.3, allyHurt: 0.8 };

/** Somebody a bot can speak to: the nearest person. */
function listener(b: Game): Game | undefined {
  const far = (o: Game) => apart(o.player, b.player);
  return b.floor?.games.filter((o) => !o.bot && !o.over && far(o) < EARSHOT).sort((x, y) => far(x) - far(y))[0];
}

/** A bot has something to say about what it does. */
export function botTalk(b: Game, on: Situation): boolean {
  const v = listener(b), m = b.world.seats.get(b)?.avatar;
  return !!v && !!m && v.world.run(v, () => talkOn(v, m, on));
}

/** Somebody who keeps a shop has something to say to a customer, at once. Time may stand still meanwhile. */
export function shopTalk(g: Game, m: Monster, on: Situation): void {
  if (!able(m) || (on === "shopBrowse" && rand() < 0.4) || (on === "shopBought" && rand() < 0.3)) return;
  const line = lineFor(g, m, on);
  if (line) utter(g, m, line, line.mood, 4, g.player);
}

/** Somebody has been hurt, by so much, and lives. */
export function talkHurt(g: Game, m: Monster, dmg: number): void {
  if (!speaks(m)) return;
  const st = stageOf(g.level), x = memoryOf(m), now = m.hp / Math.max(1, m.maxHp), was = x.worst, ours = friendly(g.player, m);
  x.worst = now;
  if (now > 0.6) x.grave = false;
  if (ours && now < 0.25 && was >= 0.25) talkOn(g, m, "allyHurt");
  // The last thing they may get to say. They are cut off when they die, so it can't wait until then.
  else if (!ours && now < GRAVE && !x.grave) {
    x.last = Math.min(x.last, st.t - 2);
    x.grave = (!m.def.unique && rand() > 0.85) || talkOn(g, m, rand() < 0.5 ? "lastwords" : "dying");
  }
  else if (dmg > m.maxHp * 0.25 && now < 0.8) talkOn(g, m, ours ? "allyHurt" : "hurt");
}

/** Somebody has died: what the others say to it. The dead themselves are silent. */
export function talkDeath(g: Game, m: Monster, killer: Actor | null): void {
  const p = g.player, l = g.level, st = stageOf(l), known = speaks(m) && m.summonedFor <= 0;
  if (known) { st.dead.push({ name: ownName(m), kind: kindOf(m), team: m.team }); if (st.dead.length > 40) st.dead.shift(); }
  if (st.talk && (st.talk.a === m || st.talk.b === m)) st.talk = undefined;
  if (st.brawl && (st.brawl.a === m || st.brawl.b === m)) endBrawl(st);
  // They are cut off, so others may speak.
  if (st.by === m) { st.busy = Math.min(st.busy, st.t); st.rank = 0; st.by = undefined; }
  if (m.isFirewood() || g.timeScale > 1 || apart(p, m) > EARSHOT) return;
  const near = l.monsters.filter((o) => o !== m && able(o) && o.state !== "asleep" && apart(o, m) < 8 && l.los(o.tx, o.ty, m.tx, m.ty));
  const mourner = known ? near.find((o) => o.team === m.team && (kindOf(o) === kindOf(m) || friendly(p, o) || rand() < 0.4)) : undefined;
  if (mourner) {
    const last = near.filter((o) => o.team === m.team).length === 1, on = friendly(p, mourner) ? "allyMourn" : mourner.hp < mourner.maxHp * 0.4 || (last && rand() < 0.5) ? "shaken" : "avenge";
    st.later.push({ g, at: Math.max(st.t + 0.6, st.rank === 4 ? st.busy + 0.1 : 0), f: () => talkOn(g, mourner, on, killer ?? undefined) });
  } else if (hostileTo(p, m)) {
    const pal = near.find((o) => friendly(p, o));
    if (pal) st.later.push({ g, at: st.t + 0.7, f: () => talkOn(g, pal, "allyCheer") });
  }
}

/** Trumpets out of nowhere: nobody is heard over them, and then those nearby wonder what that was. */
export function talkNoise(g: Game): void {
  const l = g.level, p = g.player, st = stageOf(l), said = new Set<Monster>();
  st.talk = undefined;
  st.busy = Math.max(st.busy, st.t + 1.6);
  st.rank = 3;
  st.by = undefined;
  const next = (at: number) => st.later.push({ g, at, f: () => {
    if (st.t < st.busy) { next(st.busy + 0.2); return; }
    const near = l.monsters.filter((m) => !said.has(m) && able(m) && hostileTo(p, m) && !isKeeper(m) && m.state !== "asleep" && apart(m, p) < EARSHOT).sort((a, b) => apart(a, p) - apart(b, p));
    const m = near.find((o) => talkOn(g, o, o.foeUid !== undefined && g.time - o.lastSawFoe < 1 ? "racket" : "noise"));
    if (!m) return;
    said.add(m);
    if (said.size < 3) next(st.busy + 0.3 + rand() * 0.5);
  } });
  next(st.busy + 0.1);
}

/** One after another, up to `most` of those near who are awake and can say something about what has happened. */
function chorus(g: Game, most: number, about: (m: Monster) => Situation | undefined, sees: boolean): void {
  const l = g.level, p = g.player, st = stageOf(l), said = new Set<Monster>();
  st.talk = undefined;
  const next = (at: number) => st.later.push({ g, at, f: () => {
    if (st.t < st.busy) { next(st.busy + 0.2); return; }
    const near = l.monsters.filter((m) => !said.has(m) && able(m) && !isKeeper(m) && m.state !== "asleep" && apart(m, p) < (sees ? 10 : EARSHOT)
      && (!sees || l.los(m.tx, m.ty, Math.floor(p.px), Math.floor(p.py)))).sort((a, b) => apart(a, p) - apart(b, p));
    const m = near.find((o) => { const on = about(o); return !!on && talkOn(g, o, on); });
    if (!m) return;
    said.add(m);
    if (said.size < most) next(st.busy + 0.3 + rand() * 0.5);
  } });
  next(st.t + 0.6);
}

/** The Orb of Zot has just been taken: whoever sees it cries out, foes and friends alike. */
export function talkOrb(g: Game): void {
  chorus(g, 3, (m) => hostileTo(g.player, m) ? "orbTaken" : friendly(g.player, m) ? "allyOrb" : undefined, true);
}

/** On the tower top: friends see the moon come for them, and cry out. */
export function talkMoon(g: Game): void {
  chorus(g, 2 + (rand() < 0.5 ? 1 : 0), (m) => friendly(g.player, m) ? "allyMoon" : undefined, false);
}

/** The dungeon shakes, with the Orb taken. */
export function talkQuake(g: Game): void {
  chorus(g, 1 + (rand() < 0.4 ? 1 : 0), (m) => hostileTo(g.player, m) ? "quake" : friendly(g.player, m) ? "allyQuake" : undefined, false);
}

/** The player has been hurt. */
export function talkWound(g: Game, dmg: number, from: Actor | undefined): void {
  const p = g.player;
  if (p.hp <= 0 && g.world.shared) {
    const st = stageOf(g.level), pal = g.floor?.games.find((o) => o !== g && o.bot && !o.over && g.world.allies(g, o) && apart(o.player, p) < 9);
    if (pal) { st.dead.push({ name: p.playerName, kind: KIN[p.species.id] ?? "human", team: "player" }); st.later.push({ g: pal, at: st.t + 1, f: () => { botTalk(pal, "allyMourn"); } }); }
  }
  if (g.bot && p.hp > 0 && p.hp < p.maxHp * 0.25 && p.hp + dmg >= p.maxHp * 0.25) botTalk(g, "allyHurt");
  if (from && !from.isPlayer) {
    if (p.hp <= 0) { talkOn(g, from as Monster, "triumph"); return; }
    if (dmg >= p.maxHp * 0.15) talkOn(g, from as Monster, "gloat");
  }
  if (p.hp > 0 && p.hp < p.maxHp * 0.35 && p.hp + dmg >= p.maxHp * 0.35) {
    const pal = g.level.monsters.find((o) => able(o) && friendly(p, o) && apart(o, p) < 8);
    if (pal) talkOn(g, pal, "allyWorry");
  }
}

// ------------------------------------------------------------------ as time goes by

/** Two of them find something to talk about. */
export function converse(g: Game, a: Monster, b: Monster): boolean {
  const used = stageOf(g.level).used, r = rand(), of = (m: Monster) => TRAITS[Math.floor(seed(m, 7) * TRAITS.length)], ta = of(a);
  // Once in a while they fall out, or laugh, or say something kind; as it is in them.
  const cross = ta === "bold" || ta === "cruel" ? 0.09 : ta === "craven" ? 0.02 : 0.05, fun = cross + (ta === "jolly" ? 0.16 : 0.07), warm = fun + (ta === "cruel" ? 0 : 0.06);
  if (r < warm && fallIn(g, a, b, r < cross ? "quarrel" : r < fun ? "joke" : "praise")) return true;
  return discuss(g, a, b, TOPICS, "#", used);
}

/** Two of them quarrel, joke, or thank each other. */
export function fallIn(g: Game, a: Monster, b: Monster, how: "quarrel" | "joke" | "praise"): boolean {
  const st = stageOf(g.level);
  if (!discuss(g, a, b, how === "quarrel" ? QUARRELS : how === "joke" ? JOKES : PRAISE, how, st.used)) return false;
  if (st.talk && how === "quarrel") st.talk.cross = true;
  return true;
}

const RIVAL = "rival:";
/** Whom of their own they are squaring up to: a status, so that everybody sees it. */
export function rivalOf(m: Monster): number | undefined {
  for (const k of m.status.keys()) if (k.startsWith(RIVAL)) return Number(k.slice(RIVAL.length));
  return undefined;
}

/** Nobody is hurt worse than this by their own. */
const BRUISED = 0.6;

/** Words have been said. Mostly it comes to a few blows, until one of them gives in. */
function fallOut(g: Game, st: Stage, a: Monster, b: Monster): void {
  const ca = context(g, a), cb = context(g, b);
  if (a.hp < a.maxHp * 0.7 || b.hp < b.maxHp * 0.7 || rand() > (ca.reg === "high" ? 0.45 : 0.8)) {
    st.later.push({ g, at: st.busy + 0.3, f: () => { if (calm(a)) talkOn(g, a, "drop"); } });
    return;
  }
  const might = (m: Monster, c: Ctx) => m.hp * (c.trait === "craven" ? 0.5 : c.trait === "bold" ? 1.4 : 1) * (0.5 + rand());
  st.brawl = { a, b, loser: might(a, ca) < might(b, cb) ? a : b, blows: 4 + random2(4), at: st.busy + 0.2, till: st.busy + 6 };
  for (const v of g.floor?.games ?? [g]) if (v.seen.has(a.uid) && v.seen.has(b.uid)) v.msg(`${cap(a.name(true))} and ${b.name(true)} come to blows!`, "yellow");
}

function endBrawl(st: Stage): void {
  for (const m of [st.brawl!.a, st.brawl!.b]) for (const k of [...m.status.keys()]) if (k.startsWith(RIVAL)) m.status.delete(k);
  st.brawl = undefined;
}

function brawlOn(g: Game, st: Stage): void {
  const w = st.brawl!, { a, b, loser } = w, winner = loser === a ? b : a;
  // Somebody has come: it is forgotten at once.
  if (!calm(a) || !calm(b) || apart(a, b) > 6) { endBrawl(st); return; }
  for (const [m, o] of [[a, b], [b, a]]) {
    m.marks.set("chat_until", g.time + 1.2);
    m.status.set(RIVAL + o.uid, 1.5);
  }
  if (st.t < w.at) return;
  if (apart(a, b) > 1.9) {
    // They can't get at each other: then it isn't worth it.
    if (st.t > w.till) { endBrawl(st); talkOn(g, a, "drop"); }
    return;
  }
  if (w.blows-- > 0) {
    const by = w.blows === 0 || rand() < 0.55 ? winner : loser, on = by === a ? b : a;
    by.attackAnim = 0.4;
    by.attackHow = undefined;
    g.sfx({ k: "monAttack", m: by, type: "punch" });
    const dmg = Math.min(1 + random2(3), Math.max(0, Math.floor(on.hp - on.maxHp * BRUISED)));
    on.hp -= dmg;
    g.sfx(rand() < 0.75 ? { k: "wound", m: on, dmg: Math.max(1, dmg), src: by, kind: "melee" } : { k: "dodge", m: on, dx: by.py - on.py, dy: on.px - by.px, moved: false });
    w.at = st.t + 0.65 + rand() * 0.5;
    if (w.blows === 2 && rand() < 0.6) {
      const o = g.level.monsters.find((x) => x !== a && x !== b && calm(x) && apart(x, a) < 7 && g.level.los(x.tx, x.ty, a.tx, a.ty));
      if (o) talkOn(g, o, "onlook", a);
    }
    return;
  }
  endBrawl(st);
  const at = Math.max(st.t, st.busy) + 0.3, say = (m: Monster, on: Situation, to: Monster) => { const l = calm(m) && st.t >= st.busy ? lineFor(g, m, on) : undefined; if (l) utter(g, m, l, l.mood, 1, to); };
  for (const m of [a, b]) m.marks.set("chat_until", g.time + at - st.t + 4);
  st.later.push({ g, at, f: () => { say(loser, "yield", winner); st.later.push({ g, at: st.busy + 0.4, f: () => say(winner, "crow", loser) }); } });
}

/** `used`: the topics and ways of them talked about, the oldest first. Companions talk while `ok`. */
function discuss(g: Game, a: Monster, b: Monster, topics: Topic[], tag: string, used: string[], ok?: (m: Monster) => boolean): boolean {
  const st = stageOf(g.level), ca = context(g, a), cb = context(g, b), mine = new Set<string>([ca.reg, ca.kind, ca.trait]), theirs = new Set<string>([cb.reg, cb.kind, ca.trait]), all: { w: number; id: string; lines: Words[]; moods?: Mood[] }[] = [];
  const brute = ca.reg === "brute" || cb.reg === "brute";
  topics.forEach((t, n) => {
    if (!t.who && brute) return;
    // Companions: with one of few words, both talk that way.
    if (ok ? t.who === "brute" && !brute : t.who && !t.who.split(" ").some((x) => mine.has(x) && theirs.has(x))) return;
    if (t.is && !t.is(ca, cb)) return;
    for (let v = 0; v < t.turns[0].length; v++) {
      const id = `${tag}${n}.${v}`, lines = t.turns.map((turn, i) => (i % 2 ? fill(turn[v], g, b, cb, a) : fill(turn[v], g, a, ca, b)));
      // What has been said isn't said again for a long time.
      if (!used.includes(id) && lines.every((x): x is Words => !!x)) all.push({ w: (t.who ? 2 : 1) * (t.is ? 2.5 : 1), id, lines, moods: t.moods });
    }
  });
  // Companions who have said it all start again.
  if (!all.length) { if (ok && used.length) { used.length = 0; return discuss(g, a, b, topics, tag, used, ok); } return false; }
  const o = pick(all);
  used.push(o.id);
  if (used.length > 90) used.splice(0, 30);
  st.talk = { a, b, lines: o.lines, i: 0, ok, moods: o.moods };
  goOn(g, st);
  return true;
}

/** When bots last talked while resting, and about what: by world. */
const rested = new WeakMap<object, { at: number; used: string[] }>();

/** Banter that is about sitting down, for those who have. */
const SEATED = /\b(sit|sits|sitting|rest|resting|rested)\b/i;
let standing: Topic[] | undefined;
/** How long bots stand about in one place, or go without a fight, before they talk as if resting. */
const STILL_SECS = 20, CALM_SECS = 150;

/** Bots who rest together talk now and then: the longer since the last time, the likelier. So do those who have stood about
 * for a while, or not had a fight in a long time; about what isn't sitting down. */
function restTalk(g: Game, st: Stage): boolean {
  const easy = (o: Game) => !!o.bot && !o.over && o.level === g.level && !o.world.run(o, () => o.visibleHostiles().length);
  const resting = (o: Game) => easy(o) && (o.sitting?.phase === "sit" || !o.sitting && (o.bot!.stillFor() > STILL_SECS || o.bot!.calmFor() > CALM_SECS));
  const bots = g.world.games.filter(resting);
  if (bots.length < 2) return false;
  const now = bots[0].time, r = rested.get(g.world) ?? { at: now, used: [] };
  rested.set(g.world, r);
  // Sitting together they talk sooner than those only standing about.
  const seats = bots.every((o) => o.sitting?.phase === "sit"), wait = seats ? 45 : 100, ramp = seats ? 600 : 1200;
  if (rand() >= Math.min(0.5, Math.max(0, now - r.at - wait) / ramp)) return false;
  const a = bots[random2(bots.length)], b = bots.filter((o) => o !== a && apart(o.player, a.player) < 5).sort((x, y) => apart(x.player, a.player) - apart(y.player, a.player))[0], v = b && listener(a);
  if (!b || !v) return false;
  const seated = !!a.sitting && !!b.sitting, still = (m: Monster) => able(m) && !!m.avatarOf && (seated ? !!m.avatarOf.sitting : easy(m.avatarOf));
  standing ??= MATE_TOPICS.filter((t) => !t.turns.flat(2).some((s) => SEATED.test(s)));
  return v.world.run(v, () => {
    const of = (o: Game) => v.level.monsters.find((m) => m.avatarOf?.bot === o.bot);
    const ma = of(a), mb = of(b);
    if (!ma || !mb || !discuss(v, ma, mb, seated ? MATE_TOPICS : standing!, "@", r.used, still)) return false;
    r.at = now;
    st.mates = st.t;
    return true;
  });
}

/** Awake, and knows of nobody to fight. */
const calm = (m: Monster) => able(m) && m.state === "wander" && m.foeUid === undefined && m.team === "hostile";

function goOn(g: Game, st: Stage): void {
  const t = st.talk!, who = t.i % 2 ? t.b : t.a, to = t.i % 2 ? t.a : t.b;
  const ok = t.ok ?? calm;
  if (!ok(t.a) || !ok(t.b) || apart(t.a, t.b) > 5.5) { st.talk = undefined; return; }
  const mood = t.moods?.[t.i], said = t.lines[t.i++];
  utter(g, who, said, mood ?? feelingOf(said.text).mood, 0, to);
  // They stand still for it; but a patrol talks as it goes, unless they quarrel.
  for (const m of [t.a, t.b]) if (t.cross || !m.marks.has("patrol") || busyWith(m)) m.marks.set("chat_until", g.time + st.busy - st.t + 1);
  if (t.i >= t.lines.length) { st.talk = undefined; st.next = st.busy + randomRange(14, 30); if (t.cross) fallOut(g, st, t.a, t.b); }
}

/** Run once a step for each level with players on it. */
export function talkTick(g: Game, dt: number): void {
  const st = stageOf(g.level);
  st.t += dt;
  for (const x of st.later.filter((o) => o.at <= st.t)) {
    st.later.splice(st.later.indexOf(x), 1);
    if (x.g.level === g.level) x.g.world.run(x.g, x.f);
  }
  if ((st.check -= dt) > 0) return;
  st.check = 0.3;
  if (g.timeScale > 1) { st.talk = undefined; if (st.brawl) endBrawl(st); return; }
  // On the tower top at the end, nobody makes small talk: they cry out at the moon (finale.ts), and that is all.
  if (isRoof(g.level)) { st.talk = undefined; return; }
  if (st.brawl) { brawlOn(g, st); return; }
  if (st.talk) { if (st.t > st.busy + 0.25) goOn(g, st); return; }
  if (st.t >= st.busy && (st.rest -= 0.3) <= 0) { st.rest = 2; if (restTalk(g, st)) return; }
  if (st.t < Math.max(st.busy, st.next)) return;
  const games = g.floor?.games ?? [g], near = g.level.monsters.filter((m) => able(m) && games.some((v) => !v.over && apart(v.player, m) < EARSHOT - 1));
  if (!near.length) { st.next = st.t + 1; return; }
  const m = near[random2(near.length)], v = m.avatarOf ? listener(m.avatarOf) : g.world.viewFor(g, m);
  if (!v) { st.next = st.t + 1; return; }
  v.world.run(v, () => idle(v, st, m, near));
}

/** Now and then somebody passes on what they've heard; each floor has only so much to tell, and they don't go on about it. */
function rumour(v: Game, st: Stage, m: Monster, chance: number): boolean {
  if (rand() >= chance || st.t - st.rumoured < 40) return false;
  if (!talkOn(v, m, "rumor")) return false;
  st.rumoured = st.t;
  return true;
}

/** Weather blowing in: somebody who can see it may say so, once in a while. At night, the moon. */
function aired(v: Game, st: Stage, m: Monster): boolean {
  return weathered(v, st, m) || mooned(v, st, m);
}

/** Whether the player can see the moon with a face: under the open sky, or out on a balcony that faces it. */
/** What there is to talk of in the view, if the player is out in it: under the open sky, or on a balcony (at night, one
 *  that faces the moon with a face). */
function viewOf(v: Game): Situation | undefined {
  const l = v.level, sky = skyOver(l.branch, l.depth), on = sky?.life === "night" ? "moon" : sky?.life === "twilight" ? "dusk" : sky?.life === "morning" ? "vista" : undefined;
  if (!sky || !on || (on === "moon" && !sky.moonFace)) return undefined;
  if (themeOf(l.branch).sky) return on;
  const px = Math.floor(v.player.px), py = Math.floor(v.player.py), az = (sky.sunAt[0] * Math.PI) / 180;
  return l.balconies.some((b) => (on !== "moon" || b.dx * Math.sin(az) + b.dy * Math.cos(az) > 0.15)
    && [1, 2].some((row) => [-2, -1, 0, 1, 2].some((i) => { const [x, y] = balconyCell(b, row, i); return x === px && y === py; }))) ? on : undefined;
}

/** Out in the view: now and then somebody says what they make of it, the moon with a face, the fresh air, the dusk. */
function mooned(v: Game, st: Stage, m: Monster): boolean {
  if (st.t - st.mooned < 150 || rand() > 0.35) return false;
  const on = viewOf(v);
  if (!on || !talkOn(v, m, on)) return false;
  st.mooned = st.t;
  return true;
}

function weathered(v: Game, st: Stage, m: Monster): boolean {
  const w = v.level.weather;
  if (!w?.kind || w.until <= v.time || st.t - st.aired < 120 || rand() > 0.25) return false;
  if (!talkOn(v, m, "weather")) return false;
  st.aired = st.t;
  return true;
}

/** Somebody reads a scroll or drinks a potion: the nearest who sees it may say something, enemies first. */
export function talkSeeUse(g: Game, what: "read" | "drink"): void {
  const p = g.player, l = g.level;
  const sees = (m: Monster) => able(m) && m.state !== "asleep" && apart(m, p) < 9 && l.los(m.tx, m.ty, Math.floor(p.px), Math.floor(p.py));
  const foes = l.monsters.filter((m) => hostileTo(p, m) && !isKeeper(m) && sees(m) && m.foeUid === p.uid).sort((a, b) => apart(a, p) - apart(b, p));
  if (foes.length) { talkOn(g, foes[0], what === "read" ? "seeRead" : "seeDrink"); return; }
  const pals = l.monsters.filter((m) => friendly(p, m) && !m.avatarOf && sees(m) && apart(m, p) < 6).sort((a, b) => apart(a, p) - apart(b, p));
  if (pals.length) talkOn(g, pals[0], what === "read" ? "allySeeRead" : "allySeeDrink");
}

/** Nothing in particular has happened, but they may have something to say. */
function idle(v: Game, st: Stage, m: Monster, near: Monster[]): void {
  const p = v.player, d = apart(p, m), say = (on: Situation, chance: number) => { if (rand() < chance && !talkOn(v, m, on)) st.next = st.t + 1; };
  if (m.state === "asleep" && !m.avatarOf) { if (d < 8) say("dream", 0.02); return; }
  if (shopOf(v.level, m)) {
    const x = memoryOf(m);
    if (d < 5 && v.canSee(m)) {
      if (st.t - (x.greeted ?? -999) > 150) { if (talkOn(v, m, "shopGreet")) x.greeted = st.t; } else if (!rumour(v, st, m, 0.3)) say("shopHawk", 0.25);
      st.next = Math.max(st.next, st.t + 2);
    }
    return;
  }
  if (m.avatarOf) {
    if (v.visibleHostiles().length) say("allyFight", 0.15);
    else { if (d < 8 && !aired(v, st, m) && !rumour(v, st, m, 0.015)) say("allyIdle", 0.05); st.next = Math.max(st.next, st.t + 5); }
    return;
  }
  if (friendly(p, m)) {
    if (v.visibleHostiles().length) say("allyFight", 0.4);
    else if (d < 6) { if (!aired(v, st, m) && !rumour(v, st, m, 0.04)) say("allyIdle", 0.12); st.next = Math.max(st.next, st.t + 4); }
    return;
  }
  if (!hostileTo(p, m)) return;
  const sees = m.foeUid !== undefined && v.time - m.lastSawFoe < 1;
  if (m.state === "flee") say("beg", 0.6);
  else if (m.state === "hunt") { if (!sees) say("search", 0.5); else if (m.foeUid === p.uid) say("taunt", 0.5); }
  else if (calm(m)) {
    const pal = near.find((o) => o !== m && calm(o) && ownName(o) !== ownName(m) && apart(o, m) < 4.5 && v.level.los(o.tx, o.ty, m.tx, m.ty));
    if (pal) converse(v, m, pal);
    else if (d < 9) { if (!rumour(v, st, m, 0.03)) say("mutter", 0.12); st.next = Math.max(st.next, st.t + 3); }
  }
}

// ------------------------------------------------------------------ what you say

/** What the player may mean, and what enemies and friends answer. */
const MEANT: [RegExp, Situation, Situation][] = [
  [/\b(where|which way|how do i get|stairs|exit|way (out|down|up))\b/, "reWhere", "allyReWhere"],
  [/\b(who are you|your name|what are you|who's there)\b/, "reWho", "reWho"],
  [/\b(mercy|spare|peace|truce|friends?|surrender|please|don't (kill|hurt)|stop)\b/, "reMercy", "allyReOther"],
  [/\b(sorry|apolog\w*|forgive)\b/, "reSorry", "allyReOther"],
  [/\b(thanks?|thank you|well done|good (job|work)|nice)\b/, "reThanks", "allyReThanks"],
  [/\b(ha(ha)+|hehe|lol|funny)\b/, "reLaugh", "allyReOther"],
  [/\b(attack|follow|come on|wait|stay|help|run|charge|get (him|her|it|them))\b/, "reOther", "allyReOrder"],
  [/\b(kill|die|dead|destroy|crush|coward|fool|idiot|stupid|ugly|hate|fight|scum|bastard|fuck\w*|shit)\b/, "reThreat", "allyReOther"],
  [/\b(hello|hi|hey|greetings|good (morning|day|evening)|hail|yo)\b/, "reGreet", "allyReGreet"],
];

const AT_SHOP: Record<string, Situation> = { reWhere: "allyReWhere", reWho: "shopWho", reGreet: "shopGreet", reThanks: "shopThanks", reThreat: "shopThreat" };

/** The player has said or written something; whoever is near answers. The name of a spell is none of their business. */
export function talkTo(g: Game, text: string): void {
  const p = g.player, l = g.level, st = stageOf(l), low = text.toLowerCase().replace(/[‘’]/g, "'");
  if (hasStatus(p, "silenced") || g.over || incantation(text, powersOf(p), false)) return;
  if (wordsHeard(g, text) || mysteryWords(g, text)) return;
  // An order: the bot says it will, if it says anything.
  const told = giveOrders(g, text);
  if (told !== undefined) {
    if (!told || !able(told)) return;
    st.mates = st.t;
    told.avatarOf?.bot?.heed(p);
    st.later.push({ g, at: st.t + 0.4 + rand() * 0.4, f: () => {
      const line = able(told) ? lineFor(g, told, "allyReOrder") : undefined;
      if (line) utter(g, told, line, line.mood, 4, p);
    } });
    return;
  }
  const all = l.monsters.filter((m) => able(m) && (m.state !== "asleep" || !!m.avatarOf) && apart(m, p) < 9 && l.los(m.tx, m.ty, Math.floor(p.px), Math.floor(p.py))).sort((a, b) => apart(a, p) - apart(b, p));
  // Whoever is called by name answers, from further away too.
  const named = l.monsters.find((m) => m.avatarOf && able(m) && apart(m, p) < EARSHOT && low.split(/[^a-z']+/).includes(ownName(m).toLowerCase()));
  const m = named ?? all.find((o) => o === g.aimTarget) ?? all[0];
  if (!m) return;
  const ours = friendly(p, m), hit = MEANT.find(([re]) => re.test(low)), on: Situation = isKeeper(m) ? (/\b(buy|sell|price|cheap\w*|discount|expensive|how much|gold)\b/.test(low) ? "shopHaggle" : AT_SHOP[hit?.[1] ?? ""] ?? "shopOther") : m.state === "wander" && !ours ? "whosThere" : hit ? hit[ours ? 2 : 1] : ours ? "allyReOther" : "reOther";
  // Bots don't have to have the last word, least of all when people talk to each other.
  if (m.avatarOf && !named) {
    const people = g.world.games.filter((o) => !o.bot && !o.over).length;
    if (st.t - st.mates < 5 || rand() > (people > 1 ? (hit ? 0.4 : 0.1) : hit ? 1 : 0.6)) return;
  }
  if (m.avatarOf) { st.mates = st.t; m.avatarOf.bot?.heed(p); }
  st.talk = undefined;
  st.later.push({ g, at: st.t + 0.5 + rand() * 0.5, f: () => {
    const line = able(m) ? lineFor(g, m, on) : undefined;
    if (line) utter(g, m, line, line.mood, 4, p);
  } });
}
