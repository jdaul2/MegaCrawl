// Tips about the controls for somebody new to the game. They come one at a time, when they fit what the player is doing,
// and never in or just after a fight. A tip is done when the player does what it says (or puts it away with Backspace),
// and a tip about something the player has already done by themselves is never shown. They can be turned off in the
// options, or by "Skip" in the question asked before the first one; what has been shown is kept in the browser (options.ts).
import type { Game } from "../game/game";
import type { AutoExplore } from "../game/explore";
import type { Renderer } from "../render/renderer";
import type { Hud, Overlays } from "./hud";
import type { Input } from "./input";
import type { Chat } from "./chat";
import { F } from "../dungeon/feature";
import { tileX, tileY } from "../game/actor";
import { chestInReach } from "../game/chests";
import { playerAbilities } from "../game/abilities";
import { DATA } from "../data";
import { OPTIONS, TIPS, keepTips, setOption } from "./options";
import { introShowing } from "./intro";
import { isBusy } from "./busy";

/** What the player can do that a tip may be about. */
type Deed = "look" | "move" | "attack" | "pickup" | "interact" | "god" | "explore" | "inventory" | "map" | "stairs" | "rest" | "bar" | "fire"
  | "spells" | "chat" | "voice" | "quaff" | "evoke" | "skills" | "character" | "lookat" | "close" | "outside" | "party" | "help";

interface Tip {
  id: string;
  /** Doing any of these is doing what the tip says. */
  by: Deed[];
  /** Tips that must have gone before. */
  after?: string[];
  /** Seconds of quiet play before it may come. */
  played?: number;
  /** Only with others (true) or only alone (false). */
  net?: boolean;
  /** It fits what is happening now. */
  when?: (t: Tutor) => boolean;
  /** Shown even if the player has done one of `by` already: the tip says more than that the key exists. */
  always?: boolean;
  title: string | ((t: Tutor) => string);
  text: (t: Tutor) => string;
}

/** Seconds since the last blow given or taken before a tip may come. */
const AFTER_FIGHT = 8;
/** Seconds of quiet before one is shown, and between one and the next. */
const SETTLE = 2, GAP_DONE = 5, GAP_LEFT = 10;
/** Seconds a tip stays if the player does nothing about it. */
const LINGER = 45;
/** Seconds a tip about something nearby stays after that is no longer near. */
const OFF_TOPIC = 5;

const k = (s: string) => `<kbd>${s}</kbd>`;
const near = (g: Game, r: number, ok: (f: F, i: number) => boolean): boolean => {
  const l = g.level, px = tileX(g.player), py = tileY(g.player);
  for (let y = py - r; y <= py + r; y++) for (let x = px - r; x <= px + r; x++)
    if (l.inBounds(x, y) && ok(l.get(x, y), l.idx(x, y))) return true;
  return false;
};
const has = (g: Game, ...cls: string[]) => g.player.inventory.some((i) => cls.includes(i.cls));

const TIPS_LIST: Tip[] = [
  { id: "look", by: ["look"], title: "Looking around",
    text: () => `Move the mouse to look around. If the view doesn't turn, click on it first.` },
  { id: "move", by: ["move"], after: ["look"], title: "Walking",
    text: () => `${k("W")} ${k("A")} ${k("S")} ${k("D")} or the arrow keys walk. Walk into a door to open it.` },
  { id: "attack", by: ["attack"], after: ["move"], title: "Fighting",
    text: () => `${k("Left click")} attacks what is in front of you, with what you hold. With a bow, crossbow or sling in your hands, it shoots.` },
  { id: "pickup", by: ["pickup"], after: ["move"], when: (t) => t.renderer.lookedLoot !== undefined || t.game.level.itemsAt(tileX(t.game.player), tileY(t.game.player)).length > 0,
    title: "Picking things up",
    text: () => `When the name of an item shows over it, ${k("E")} goes over and picks it up. ${k("G")} or ${k(",")} picks up what lies at your feet.` },
  { id: "chest", by: ["interact"], after: ["move"], when: (t) => !!chestInReach(t.game, 3), title: "A chest",
    text: () => `Face it and press ${k("E")} to open it.` },
  { id: "shop", by: ["interact"], after: ["move"], when: (t) => near(t.game, 2, (f) => f === F.SHOP), title: "A shop",
    text: () => `Face it and press ${k("E")} to see what is for sale.` },
  { id: "fountain", by: ["interact"], after: ["move"], when: (t) => near(t.game, 2, (f) => f === F.FOUNTAIN || f === F.BLESSED_FOUNTAIN), title: "A fountain",
    text: () => `Stand by it and press ${k("E")} to drink from it.` },
  { id: "altar", by: ["god"], after: ["move"], when: (t) => near(t.game, 3, (f) => f === F.ALTAR), title: "An altar", always: true,
    text: () => `Stand on it and press ${k("E")} to learn about its god, and to join if you wish. ${k("^")} shows your own god and their powers.` },
  { id: "explore", by: ["explore"], after: ["attack"], played: 25, title: "Exploring",
    text: () => `Tap ${k("Shift")} to explore by yourself. It stops for monsters, items and stairs, and any key stops it.` },
  { id: "inventory", by: ["inventory"], after: ["move"], played: 40, title: "Your pack",
    text: () => `${k("Tab")} or ${k("I")} opens your pack. Drag things onto yourself to wear or wield them, or pick one and press ${k("W")}. Double-click uses it.` },
  { id: "map", by: ["map"], after: ["explore"], played: 60, title: "The map",
    text: () => `${k("Alt")} shows the big map, and puts it away again.` },
  { id: "stairs", by: ["stairs"], after: ["move"], title: "Stairs",
    when: (t) => near(t.game, 5, (f, i) => (f === F.STAIRS_DOWN || f === F.BRANCH_DOWN) && !!t.game.level.explored[i]),
    text: () => `Stand on the stairs and press ${k("E")} or ${k(">")} to go down. Anywhere else, ${k(">")} walks you to the nearest stairs down that you know of, and ${k("<")} to the nearest up.` },
  { id: "rest", by: ["rest"], after: ["move"], title: "Resting",
    when: (t) => { const p = t.game.player; return p.hp < p.maxHp * 0.7 || (p.maxMp > 0 && p.mp < p.maxMp * 0.6); },
    text: (t) => t.net ? `${k("R")} sits you down to rest: you recover ten times as fast, but are helpless if something comes.`
      : `${k("R")} rests: time runs fast until you are well again, or until something comes. You can't rest with enemies in sight.` },
  { id: "bar", by: ["bar"], after: ["attack"], played: 70, when: (t) => t.game.player.actionBar.some(Boolean), title: "The action bar",
    text: () => `The bar at the bottom holds spells, abilities and things to use. ${k("1")} to ${k("0")} use a slot. The mouse wheel chooses one, and ${k("Right click")} uses it.` },
  { id: "quiver", by: ["fire"], after: ["attack"], played: 30, when: (t) => !!t.game.player.quivered(), title: "Throwing",
    text: () => `${k("F")} throws or shoots what is in your quiver. ${k("Right click")} does too, when the chosen slot of the bar is empty.` },
  { id: "spells", by: ["spells"], after: ["bar"], played: 90, when: (t) => t.game.player.spells.length > 0 || playerAbilities(t.game.player).length > 0,
    title: (t) => t.game.player.spells.length ? "Spells" : "Abilities",
    text: () => `${k("Z")} lists your spells and abilities: to cast, use or learn them, and to drag them onto the bar.` },
  { id: "incant", by: ["chat", "voice"], after: ["spells"], played: 150, always: true, when: (t) => t.game.player.spells.length > 0 && OPTIONS.incant !== "off",
    title: "Casting by name",
    text: (t) => {
      const name = DATA.spells[t.game.player.spells[0]]?.name ?? "Magic Dart", aloud = OPTIONS.incant !== "typed";
      return `You can cast a spell by its name: press ${k("Enter")}, write "${name}", and press ${k("Enter")} again.${aloud ? ` Or hold ${k("V")} and say it aloud.` : ""}`;
    } },
  { id: "potions", by: ["quaff"], after: ["inventory"], played: 100, when: (t) => has(t.game, "potion"), title: "Potions",
    text: () => `${k("Q")} shows your potions, to drink one. What a new kind does, you learn by drinking it: try them when it is safe.` },
  { id: "evoke", by: ["evoke"], after: ["inventory"], played: 100, when: (t) => has(t.game, "wand", "misc", "talisman"), title: "Wands and the like",
    text: () => `${k("U")} shows what you can evoke: wands, talismans and other tools of magic.` },
  { id: "levelup", by: ["skills", "character"], when: (t) => t.game.player.xl >= 2, title: "Growing stronger",
    text: () => `${k("M")} shows your skills, and which of them you are training. ${k("C")} shows everything about your character.` },
  { id: "lookat", by: ["lookat"], after: ["attack"], played: 120, when: (t) => t.game.player.kills > 0, title: "Know your foe",
    text: () => `${k("L")} tells you about the creature you are looking at. It is good to know before a fight.` },
  { id: "door", by: ["close"], after: ["move"], played: 50, title: "Doors",
    when: (t) => near(t.game, 1, (f) => f === F.OPEN_DOOR),
    text: () => `${k("O")} closes the nearest open door.` },
  { id: "together", by: ["chat", "voice", "party"], net: true, played: 30, title: "Playing together",
    text: () => `${k("Enter")} or ${k("T")} writes to the others, and holding ${k("V")} speaks to them. ${k("P")} shows your party.` },
  { id: "outside", by: ["outside"], after: ["inventory"], played: 240, title: "Seeing yourself",
    text: () => `Hold ${k("X")} to see yourself from outside. The mouse turns the view around you, and the wheel brings it nearer.` },
  { id: "help", by: ["help"], played: 300, when: () => TIPS.seen.length >= 10, title: "That is most of it",
    text: () => `${k("F1")} or ${k("H")} lists every key. These tips can be turned off, or started again, in the options (${k("Esc")}).` },
];

/** Keys, by `KeyboardEvent.code`, and what pressing them is. */
const KEYS: Record<string, Deed> = {
  KeyE: "interact", KeyG: "pickup", Comma: "pickup", KeyF: "fire", KeyL: "lookat", KeyO: "close", KeyQ: "quaff", KeyU: "evoke", KeyV: "voice",
  KeyR: "rest", KeyM: "skills", KeyC: "character", KeyH: "help", F1: "help",
};

export interface TutorHost { game: Game; overlays: Overlays; hud: Hud; explore: AutoExplore; renderer: Renderer; input: Input; chat: Chat; net: boolean }

export class Tutor {
  game: Game; overlays: Overlays; hud: Hud; explore: AutoExplore; renderer: Renderer; input: Input; chat: Chat; net: boolean;
  /** Everything done in this game, and what has been done since the tip on screen came. */
  private done = new Set<Deed>();
  private since = new Set<Deed>();
  private tip: Tip | null = null;
  /** The tip is on screen (it hides during a fight, and comes back after). */
  private up = false;
  private shownFor = 0;
  private quietFor = 0;
  private played = 0;
  private gap = 0;
  private lookAt = 0;
  private looked = 0;
  private walked = 0;
  private was?: { x: number; y: number; yaw: number; pitch: number; level: string };
  private el: HTMLDivElement;
  private fade = 0;
  private offFor = 0;
  private counted = 0;

  constructor(h: TutorHost) {
    ({ game: this.game, overlays: this.overlays, hud: this.hud, explore: this.explore, renderer: this.renderer, input: this.input, chat: this.chat, net: this.net } = h);
    const picked = this.game.hooks.pickedUp;
    this.game.hooks.pickedUp = (it) => { picked?.(it); this.did("pickup"); };
    this.el = document.createElement("div");
    this.el.id = "tip";
    document.body.appendChild(this.el);
  }

  /** Something the player did that isn't a key alone (the mouse wheel, say). */
  did(d: Deed): void {
    this.done.add(d);
    this.since.add(d);
  }

  /** A key in the game. True if it was for the tip (Backspace puts it away), and is used up. */
  key(e: KeyboardEvent): boolean {
    if (e.code === "Backspace" && this.up && this.tip) {
      e.preventDefault();
      this.finish(false);
      return true;
    }
    const d = KEYS[e.code] ?? (/^Digit[0-9]$/.test(e.code) ? "bar" : e.key === ">" || e.key === "<" ? "stairs" : e.key === "^" ? "god"
      : e.key === "Enter" || e.code === "KeyT" ? "chat" : e.code === "KeyP" ? "party" : undefined);
    if (d) this.did(d);
    return false;
  }

  /** No fight now or a moment ago, and nothing else going on. */
  private quiet(): boolean {
    const g = this.game, t = g.time;
    return !g.over && !g.casting && t - g.lastFight > AFTER_FIGHT && t - g.lastHurt > AFTER_FIGHT && g.visibleHostiles().length === 0;
  }

  /** Nothing in front of the game: no menu, no intro, no loading, no writing. */
  private free(): boolean {
    return !this.overlays.open && !introShowing() && !isBusy() && !this.chat.typing;
  }

  /** Each frame, with the seconds since the last. */
  frame(dt: number): void {
    this.watch();
    if (this.fade > 0 && (this.fade -= dt) <= 0) this.el.classList.remove("on", "done");
    if (!OPTIONS.tutorial) { if (this.tip) { this.tip = null; this.show(false); } return; }
    // "Show all the tips again" in the options: what was done before counts no longer.
    if (TIPS.seen.length < this.counted) this.done.clear();
    this.counted = TIPS.seen.length;
    const quiet = this.quiet(), free = this.free();
    if (!TIPS.asked) {
      this.quietFor = quiet && free ? this.quietFor + dt : 0;
      if (this.quietFor > SETTLE) this.ask();
      return;
    }
    if (this.tip) {
      if (this.tip.by.some((d) => this.since.has(d))) { this.finish(true); return; }
      if (!quiet) { this.quietFor = 0; this.show(false); return; }
      if (!free) return;
      // What it is about isn't here any more (the chest is behind you, you are well again): it goes, to come again some other time.
      if (this.tip.when && (this.offFor = this.tip.when(this) ? 0 : this.offFor + dt) > OFF_TOPIC) { this.tip = null; this.show(false); this.gap = GAP_DONE; return; }
      this.quietFor += dt;
      if (!this.up && this.quietFor > SETTLE) this.show(true);
      if (this.up && (this.shownFor += dt) > LINGER) this.finish(false);
      return;
    }
    if (!quiet || !free) { this.quietFor = 0; return; }
    this.quietFor += dt;
    this.played += dt;
    this.gap -= dt;
    if (this.quietFor < SETTLE || this.gap > 0) return;
    // What fits now is looked for a few times a second.
    if ((this.lookAt -= dt) > 0) return;
    this.lookAt = 0.3;
    const next = this.next();
    if (next) this.begin(next);
  }

  /** The first tip not yet shown that may come now. Tips about what the player has done already are put away unseen. */
  private next(): Tip | undefined {
    const seen = new Set(TIPS.seen);
    for (const t of TIPS_LIST) {
      if (seen.has(t.id) || (t.net !== undefined && t.net !== this.net)) continue;
      if (!t.always && t.by.some((d) => this.done.has(d))) { this.seen(t); seen.add(t.id); continue; }
      if (t.after?.some((a) => !seen.has(a)) || (t.played ?? 0) > this.played) continue;
      if (!t.when || t.when(this)) return t;
    }
    return undefined;
  }

  private begin(t: Tip): void {
    this.tip = t;
    this.since.clear();
    this.looked = this.walked = this.shownFor = this.offFor = 0;
    const title = typeof t.title === "string" ? t.title : t.title(this);
    this.el.innerHTML = `<div class="tip-head">${title}</div><div class="tip-text">${t.text(this)}</div><div class="tip-foot">Backspace: put this tip away</div>`;
    this.el.classList.remove("done");
    this.fade = 0;
    this.show(true);
  }

  private show(on: boolean): void {
    if (this.up === on) return;
    this.up = on;
    this.el.classList.toggle("on", on);
  }

  /** The tip has been done (a tick, then it goes), or put away. */
  private finish(done: boolean): void {
    const t = this.tip;
    if (!t) return;
    this.seen(t);
    this.tip = null;
    this.gap = done ? GAP_DONE : GAP_LEFT;
    this.quietFor = 0;
    if (done && this.up) {
      this.el.classList.add("done");
      this.fade = 1.4;
      this.up = false;
    } else this.show(false);
  }

  private seen(t: Tip): void {
    if (!TIPS.seen.includes(t.id)) TIPS.seen.push(t.id);
    keepTips();
  }

  /** The question before the first tip: tips, or none. */
  private ask(): void {
    this.quietFor = 0;
    this.overlays.select("New to the dungeon?", [
      { key: "y", label: "Show me the controls as I play", value: "y" },
      { key: "s", label: "Skip the tutorial", value: "s" },
    ], (v) => {
      TIPS.asked = true;
      keepTips();
      if (v === "s") setOption("tutorial", false);
      else this.gap = 1;
    }, { desc: `Tips about the controls come up one at a time, when they fit what you are doing, and never in the middle of a fight.
You can turn them off or on again in the options (Esc).` , noCancel: true });
  }

  /** What the player does that shows in the game rather than in a key. */
  private watch(): void {
    const g = this.game, p = g.player, o = this.overlays.kind, here = g.level.key;
    if (o === "inventory") this.did("inventory");
    else if (o === "spells") this.did("spells");
    else if (o === "skills") this.did("skills");
    else if (o === "character") this.did("character");
    else if (o === "god") this.did("god");
    else if (o === "party") this.did("party");
    else if (o === "help") this.did("help");
    if (this.hud.bigMap) this.did("map");
    if (this.renderer.outside.on) this.did("outside");
    if (this.chat.typing) this.did("chat");
    if ((g.timeScale > 1 && !g.exploreFast) || g.sitting) this.did("rest");
    const playing = this.input.locked && !this.overlays.open;
    if (playing && this.input.lmb) this.did("attack");
    const w = this.was;
    if (w && w.level !== here) this.did("stairs");
    else if (w && playing) {
      this.looked += Math.abs(p.yaw - w.yaw) + Math.abs(p.pitch - w.pitch);
      if (this.looked > 3) this.did("look");
      const step = Math.hypot(p.px - w.x, p.py - w.y);
      if (!this.explore.active && step < 1) this.walked += step;
      if (this.walked > 6) this.did("move");
    }
    this.was = { x: p.px, y: p.py, yaw: p.yaw, pitch: p.pitch, level: here };
  }
}
