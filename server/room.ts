// A room: one world and the people in it. What happens to characters when they come, go, die or win depends on the mode.
import { runStats } from "../src/game/tally";
import { isRoof } from "../src/dungeon/roof";
import { planDungeon, absDepth } from "../src/dungeon/population";
import type { Level } from "../src/dungeon/level";
import { Acoustics, type Way, hushed } from "../src/audio/acoustics";
import { DATA } from "../src/data";
import { initActionBar } from "../src/game/actionbar";
import { talkTo } from "../src/game/talk";
import { Bot, randomCharacter } from "../src/game/bot";
import { hasStatus } from "../src/game/actor";
import { Game } from "../src/game/game";
import { IdState, setIdentification } from "../src/game/items";
import { Player, expNeeded, weaponChoices } from "../src/game/player";
import type { Hire } from "../src/game/mercs";
import { dropEverything, respawn } from "../src/game/respawn";
import { stopConvoy } from "../src/game/social";
import { MODE_NAMES, PRIVATE, RULES, type Ranked, type Rules, World, isRanked } from "../src/game/world";
import { type Character, characterOf, decodeCharacter, decodeWorld, encodeCharacter, encodeWorld, putIn, takeOut } from "../src/game/worldsave";
import type { Mode, NewChar, ToClient, WatchInfo } from "../src/net/protocol";
import { EARSHOT, type Heard, cleanText, voiceFrom } from "../src/net/speech";
import { LevelDecor } from "../src/render/decor";
import { type Score, type Store, isBot, newId } from "./db";
import { type Link, Member, Watcher } from "./member";

/** How long the dead lie there, and how long a character stays when its player is gone. */
const DEAD_SECS = 3;
const LINGER = { coop: 10, pve: 10, hcpve: 30, pvp: 30 } as const;
/** Between two saves of everything. */
const SAVE_SECS = 120, SCORE_SECS = 30;
export const PVE_CHARS = 8, PVP_CHARS = 3;
/** How many can watch one player. */
const WATCHERS = 12;

export const titleOf = (p: Player) => `${p.species.name} ${p.job.name}`;

/** Letters, digits and a few signs; nothing that could pass for something else on the screen. */
export function cleanName(n: unknown): string {
  return String(n ?? "").normalize("NFC").replace(/[^\p{L}\p{N} '_.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 20).trim() || "Adventurer";
}

export function validChar(c: unknown): NewChar | undefined {
  if (!c || typeof c !== "object") return undefined;
  const { name, species, job, weapon } = c as NewChar;
  if (typeof species !== "string" || typeof job !== "string" || !Object.hasOwn(DATA.species, species) || !Object.hasOwn(DATA.jobs, job)) return undefined;
  const w = weaponChoices(DATA.jobs[job]);
  return { name: cleanName(name), species, job, weapon: w.length ? (w.includes(weapon ?? "") ? weapon : w[0]) : undefined };
}

export class Room {
  readonly id: string = newId();
  world: World;
  readonly rules: Rules;
  members = new Map<string, Member>();
  /** Co-op: whose room it is, everybody who belongs to it, and the characters of those who aren't there. */
  host = "";
  names = new Map<string, string>();
  saved = new Map<string, Character>();
  started: boolean;
  /** Gone for good. */
  closed = false;
  watchers = new Set<Watcher>();
  emptySince = Date.now();
  /** Steps that went wrong. */
  errors = 0;
  private maps = new Map<string, Map<string, Uint8Array>>();
  private bare: Level[] = [];
  private n = 0;
  private savedAt = 0;
  private scoredAt = 0;

  constructor(readonly code: string, readonly mode: Mode, hardcore: boolean, private store: Store, from?: { data: unknown; members: Map<string, string> }) {
    this.rules = mode === "coop" ? { ...RULES.coop, hardcore } : RULES[mode];
    this.started = mode !== "coop" || !!from;
    if (from) {
      const w = decodeWorld(from.data, this.rules);
      this.world = w.world;
      this.saved = w.members;
      this.names = from.members;
      this.savedAt = this.world.time;
    } else this.world = new World(planDungeon(), this.rules);
    this.world.scenery = (l) => this.bare.push(l);
    if (mode === "coop") this.world.hire = (by, h, x, y) => this.hire(by, h, x, y);
  }

  /** Whether its characters are on a leaderboard. */
  get ranked(): boolean { return isRanked(this.mode); }
  get full(): boolean { return (this.mode === "coop" ? new Set([...this.names.keys(), ...this.members.keys()]).size : this.members.size) >= this.rules.maxPlayers; }
  get online(): number { return [...this.members.values()].filter((m) => m.link).length; }

  tellAll(text: string, colour: string, but?: Game): void { for (const g of this.world.games) if (g !== but) g.msg(text, colour); }

  // ------------------------------------------------------------------ talking

  chat(from: Member, typed: unknown): void {
    const text = cleanText(typed);
    if (!from.g || !text) return;
    for (const m of this.members.values()) if (m.g) m.send({ m: "chat", uid: from.g.player.uid, name: from.name, text });
    this.answer(from.g, text);
  }

  /** What somebody said aloud, in writing, for those their voice reaches. Muffled by silence, nobody makes out the words. */
  words(from: Member, spoken: unknown): void {
    const text = cleanText(spoken), g = from.g;
    if (!g || !text || hasStatus(g.player, "silenced")) return;
    for (const m of this.members.values()) if (m.g && m.g !== g && !hasStatus(m.g.player, "silenced") && this.hears(from, g, m.g)) m.send({ m: "words", uid: g.player.uid, text });
    this.answer(g, text);
  }

  /** Creatures nearby hear it too. */
  private answer(g: Game, text: string): void { g.world.run(g, () => talkTo(g, text)); }

  /** Your group hears you everywhere, others only near you; and both as the place has it. */
  voice(from: Member, d: Uint8Array): void {
    const g = from.g;
    if (!g) return;
    for (const m of this.members.values()) {
      const o = m.g;
      if (!o || o === g || !m.link?.hears) continue;
      const h = this.hears(from, g, o);
      if (h) m.link.voice(voiceFrom(g.player.uid, h, d));
    }
  }

  private hears(from: Member, g: Game, o: Game): Heard | undefined {
    const p = g.player, q = o.player, group = this.mode === "coop" || (this.mode === "pvp" && this.world.allies(g, o));
    const still = hasStatus(p, "silenced") || hasStatus(q, "silenced");
    let w: Way;
    if (o.level !== g.level) {
      if (!group) return undefined;
      // Through stone and time, as if from a distance.
      w = { loud: 0.55, below: 3600, above: 320, x: q.px, y: q.py, direct: false, room: 1, echo: 0, far: 0 };
      return { ...(still ? hushed(w) : w), afar: true };
    }
    // People and walls don't change much in a fifth of a second.
    const now = this.world.time;
    if (!from.carries || from.carries.level !== g.level || Math.abs(now - from.carries.at) > 0.2) from.carries = { at: now, level: g.level, by: new Acoustics(g.level, p, this.mode === "coop" ? 110 : EARSHOT * 2), to: new Map() };
    const known = from.carries.to;
    w = known.get(q.uid) ?? from.carries.by.to(q.px, q.py);
    known.set(q.uid, w);
    if (group) w = { ...w, loud: Math.max(w.loud, 0.22), below: Math.max(w.below, 1300) };
    else {
      if (w.far > EARSHOT) return undefined;
      w = { ...w, loud: w.loud * Math.min(1, (EARSHOT - w.far) / (EARSHOT * 0.3)) };
    }
    if (still) w = hushed(w);
    return w.loud < 0.004 ? undefined : { ...w, afar: false };
  }

  // ------------------------------------------------------------------ coming

  /** Somebody (or their new page) is here. */
  attach(account: string, link: Link): Member {
    let m = this.members.get(account);
    if (!m) this.members.set(account, m = new Member(account, this.names.get(account) ?? ""));
    m.link = link;
    m.awayAt = undefined;
    m.quit = false;
    if (link.shy) this.unwatch(m);
    if (m.g) { m.g.away = false; this.begin(m); }
    if (this.mode === "coop") this.host ||= account;
    return m;
  }

  /** Their screen shows the game from now on. */
  private begin(m: Member): void {
    m.send(this.startOf(m.g!.player, this.code));
    m.show();
  }

  private startOf(p: Player, code: string, watch?: string): ToClient {
    return {
      m: "start", watch, mode: this.mode, code, uid: p.uid, rules: this.rules,
      char: { name: p.playerName, species: p.species.id, job: p.job.id, bar: p.actionBar, sel: p.actionSel, seen: [...p.barSeen] },
    };
  }

  // ------------------------------------------------------------------ looking on

  private open(m: Member): boolean { return !!m.g && !m.g.over && !!m.link && !m.link.shy; }
  private watched(m: Member): number { return m.view?.fans.size ?? 0; }

  /** Who can be watched. The code of a private room would let people in. */
  get shows(): WatchInfo[] {
    return [...this.members.values()].filter((m) => this.open(m)).map((m) => {
      const p = m.g!.player;
      return { id: m.tag, name: m.name, title: titleOf(p), xl: p.xl, place: placeOfKey(this.world, m.g!.level.key) || m.g!.placeName(), mode: this.mode, room: this.mode === "coop" ? undefined : this.code, hardcore: this.rules.hardcore, watched: this.watched(m) };
    });
  }

  /** Why not, or undefined if there is no such player here. */
  watch(tag: string, link: Link): Watcher | string | undefined {
    const m = [...this.members.values()].find((o) => o.tag === tag);
    if (!m || !m.g) return undefined;
    if (!this.open(m)) return m.link?.shy ? `${m.name} doesn't allow spectators.` : `${m.name} can't be watched at the moment.`;
    if (this.watched(m) >= WATCHERS) return `${m.name} has as many spectators as there is room for.`;
    const w = new Watcher(link, m);
    this.watchers.add(w);
    link.send(this.startOf(m.g.player, this.mode === "coop" ? "" : this.code, tag));
    return w;
  }

  /** `why`: what to tell them, unless they go by themselves. */
  dismiss(w: Watcher, why?: string): void {
    if (!this.watchers.delete(w)) return;
    w.stop();
    if (why) w.link.send({ m: "left", why });
  }

  /** The player wants to be alone. */
  unwatch(m: Member): void { for (const w of this.watchers) if (w.of === m) this.dismiss(w, `${m.name} doesn't allow spectators any more.`); }

  private show(): void {
    for (const w of this.watchers) {
      const m = w.of, over = w.g.over;
      if (m.g !== w.g || this.members.get(m.account) !== m) this.dismiss(w, over === "dead" ? `${m.name} has died, killed by ${w.g.player.deathCause || "something"}.` : over === "won" ? `${m.name} has escaped the dungeon with the Orb of Zot!` : `${m.name} has left the game.`);
      else if (this.n % 2 === 0) w.tell();
    }
  }

  /** Public modes: in with a character, new or old. */
  playPublic(m: Member, id: string, c: NewChar | unknown, fresh: boolean): void {
    m.charId = id;
    if (fresh) this.spawn(m, c as NewChar);
    else {
      const ch = decodeCharacter(c);
      ch.maps = this.maps.get(id);
      this.seat(m, putIn(this.world, ch, ch.world === this.id));
    }
    this.saveMember(m);
  }

  private spawn(m: Member, c: NewChar): Game {
    const known = new IdState();
    setIdentification(known);
    const p = new Player(c.name, DATA.species[c.species], DATA.jobs[c.job], c.weapon);
    initActionBar(p);
    if (isBot(m.account)) Bot.pack(p);
    const g = new Game(p, this.world, { known });
    this.seat(m, g);
    return g;
  }

  private seat(m: Member, g: Game): void {
    m.play(g);
    if (this.mode === "coop") this.names.set(m.account, m.name);
    this.begin(m);
    this.tellAll(`${m.name} the ${titleOf(g.player)} enters the dungeon.`, "lightblue", g);
  }

  // ------------------------------------------------------------------ co-op: players that the computer plays

  get bots(): Member[] { return [...this.members.values()].filter((m) => isBot(m.account)); }
  private get people(): Member[] { return [...this.members.values()].filter((m) => !isBot(m.account)); }

  /** Returns why not. */
  addBot(by: Member): string | undefined {
    if (this.full) return "The room is full.";
    if (this.started && (!by.g || by.g.over)) return "You have to be in the dungeon for that.";
    const c = randomCharacter([...this.names.values(), ...[...this.members.values()].map((o) => o.pick?.name ?? o.name)]), m = new Member(`bot:${newId()}`, c.name);
    this.members.set(m.account, m);
    if (!this.started) { m.pick = c; m.ready = true; this.lobby(); return undefined; }
    // The others have been at it for a while: it has the experience of the least of them, and begins beside whoever called it.
    const xp = Math.min(...this.people.flatMap((o) => (o.g ? [o.g.player.xp] : []))), g = this.spawn(m, c), to = by.g!;
    this.world.run(g, () => {
      const p = g.player;
      if (xp > 0) {
        p.exercise(p.weaponSkill(), 6);
        p.exercise("fighting", 4);
        p.gainExp(xp);
        p.hp = p.maxHp;
        p.mp = p.maxMp;
      }
      if (!PRIVATE.includes(to.level.branch)) g.enterLevel(to.level.branch, to.level.depth, { kind: "ally", x: Math.floor(to.player.px), y: Math.floor(to.player.py) });
    });
    this.save();
    this.lobby();
    return undefined;
  }

  /** A mercenary joins: a bot who is the character it was met as, where it stood. Returns why not. */
  private hire(by: Game, h: Hire, x: number, y: number): string | undefined {
    if (this.full) return "Your group is full.";
    if (by.over || PRIVATE.includes(by.level.branch)) return "Not here.";
    const m = new Member(`bot:${newId()}`, h.name);
    this.members.set(m.account, m);
    const g = this.spawn(m, { name: h.name, species: h.species, job: h.job, weapon: h.weapon });
    this.world.run(g, () => {
      const p = g.player;
      // Who dies in your pay is gone for good.
      p.marks.set("merc", 1);
      if (h.xl > 1) {
        p.exercise(p.weaponSkill(), 6);
        p.exercise("fighting", 4);
        p.gainExp(expNeeded(h.xl, p.apt("xp")) - p.xp);
      }
      p.hp = p.maxHp;
      p.mp = p.maxMp;
      g.enterLevel(by.level.branch, by.level.depth, { kind: "ally", x, y });
    });
    this.save();
    this.lobby();
    return undefined;
  }

  /** A mercenary has died: there is no coming back for them. What they had lies where they fell. */
  private lost(m: Member): void {
    const g = m.g!, w = this.world;
    this.tellAll(`${m.name} was killed by ${g.player.deathCause || "something"} on ${g.placeName()}. Mercenaries don't come back.`, "lightred", g);
    w.run(g, () => dropEverything(g));
    takeOut(g);
    m.g = m.view = undefined;
    stopConvoy(w);
    this.members.delete(m.account);
    this.saved.delete(m.account);
    this.names.delete(m.account);
    this.save();
    this.lobby();
  }

  /** For good. What it was given or found stays here; what it came with goes too. */
  dropBot(id: string, by: string): void {
    const m = this.members.get(id), g = m?.g;
    if (!isBot(id) || !m && !this.saved.has(id)) return;
    if (g) {
      if (!g.over) this.world.run(g, () => {
        g.player.inventory = g.player.inventory.filter((i) => !i.kit);
        dropEverything(g);
      });
      takeOut(g);
      m.g = m.view = undefined;
      this.tellAll(`${m.name} has left: ${by || "somebody"} sent them away.`, "lightgrey");
    }
    this.members.delete(id);
    this.saved.delete(id);
    this.names.delete(id);
    if (this.started) this.save();
    this.lobby();
  }

  /** Somebody is here again: so are the bots. */
  private wakeBots(): void {
    for (const id of [...this.saved.keys()]) if (isBot(id)) {
      const m = new Member(id, this.names.get(id) ?? "");
      this.members.set(id, m);
      this.coopIn(m);
    }
  }

  // ------------------------------------------------------------------ co-op: before the game

  lobby(): void {
    if (this.mode !== "coop") return;
    for (const me of this.members.values()) if (!me.g) me.send(this.lobbyFor(me));
  }

  private lobbyFor(me: Member): ToClient {
    const here = [...this.members.values()];
    const seats = here.map((m) => ({
      name: m.pick?.name ?? m.name, title: m.g ? titleOf(m.g.player) : m.pick && `${DATA.species[m.pick.species].name} ${DATA.jobs[m.pick.job].name}`,
      ready: m.ready || !!m.g, host: m.account === this.host, online: !!m.link || isBot(m.account), you: m === me, bot: isBot(m.account) ? m.account : undefined,
    }));
    for (const [a, c] of this.saved) if (!this.members.has(a)) seats.push({ name: c.player.playerName, title: titleOf(c.player), ready: false, host: false, online: false, you: false, bot: isBot(a) ? a : undefined });
    return { m: "lobby", code: this.code, hardcore: this.rules.hardcore, started: this.started, seats };
  }

  ready(m: Member, on: boolean): void {
    if (m.g) return;
    m.ready = on && !!m.pick;
    // The others are already playing.
    if (this.started && m.ready) this.coopIn(m);
    this.lobby();
  }

  start(m: Member): string | undefined {
    const all = [...this.members.values()];
    if (this.started || m.account !== this.host) return undefined;
    if (!all.every((o) => o.ready)) return "Not everybody is ready.";
    this.started = true;
    for (const o of all) this.coopIn(o);
    this.save();
    return undefined;
  }

  /** Back into the world they left, or into it with the character they picked. */
  coopIn(m: Member): void {
    if (m.g) return;
    const c = this.saved.get(m.account);
    this.saved.delete(m.account);
    if (c) this.seat(m, putIn(this.world, c, true));
    else if (m.pick) this.spawn(m, m.pick);
    m.pick = undefined;
    m.ready = false;
    if (m.g && !isBot(m.account)) this.wakeBots();
  }

  // ------------------------------------------------------------------ going

  /** The connection is gone, or they went back to the menu. The character stays for a while. */
  detach(m: Member, quit: boolean): void {
    m.link = undefined;
    m.quit = quit;
    m.awayAt = Date.now();
    if (!m.g) { this.remove(m); return; }
    m.g.away = true;
    // In the hardcore public modes nobody gets out of a fight by leaving: the character stays a while.
    if (quit && this.mode !== "pvp" && this.mode !== "hcpve" && !m.fighting) this.remove(m);
  }

  /** Seconds until a character whose player is gone leaves too. */
  lingers(m: Member): number { return m.awayAt === undefined ? 0 : Math.ceil(LINGER[this.mode] - (Date.now() - m.awayAt) / 1000); }

  private remove(m: Member): void {
    if (this.members.get(m.account) !== m) return;
    const g = m.g;
    if (g) {
      const score = this.ranked && !m.ended;
      if (score) this.saveScore(m, true);
      stopConvoy(this.world, g);
      // Nobody gets out of dying by leaving.
      if (g.over && !m.ended) this.world.run(g, () => respawn(g));
      const c = takeOut(g);
      if (!m.ended) {
        if (this.mode === "coop") this.saved.set(m.account, c);
        else { c.world = this.id; if (c.maps) this.maps.set(m.charId, c.maps); this.store.saveCharacter(m.account, this.mode, this.info(m, g), encodeCharacter(c)); }
        this.tellAll(`${m.name} has left.`, "lightgrey");
      }
      m.g = m.view = undefined;
    }
    this.members.delete(m.account);
    if (this.host === m.account) this.host = this.people[0]?.account ?? "";
    // Bots don't play by themselves.
    if (this.bots.length && !this.people.length) { for (const o of this.bots) this.remove(o); return; }
    if (!this.members.size) { this.emptySince = Date.now(); if (this.started) this.save(); }
    this.lobby();
  }

  // ------------------------------------------------------------------ time

  tick(dt: number): void {
    this.n++;
    const all = [...this.members.values()];
    const playing = all.filter((m) => m.g);
    if (this.mode !== "coop" || playing.length) {
      for (const m of playing) m.step(dt);
      this.world.update(dt);
      const l = this.bare.shift();
      if (l && !l.props) LevelDecor.plan(l);
    }
    for (const m of playing) if (m.g?.over) this.fallen(m);
    let i = 0;
    for (const m of playing) {
      if (m.g && m.link && (m.soon || (this.n + i++) % 2 === 0)) m.tell();
      if (m.awayAt !== undefined && Date.now() - m.awayAt > LINGER[this.mode] * 1000) this.remove(m);
    }
    if (this.watchers.size) this.show();
    const t = this.world.time;
    if (this.ranked && this.n % 20 === 0) for (const m of playing) if (m.g && !m.g.over) deepest(m.g);
    if (this.ranked && t - this.scoredAt > SCORE_SECS) { this.scoredAt = t; for (const m of playing) if (m.g && !m.ended) this.saveScore(m, true); }
    if (playing.length && t - this.savedAt > SAVE_SECS) this.save();
  }

  /** Dead, or out of the dungeon with the Orb. */
  private fallen(m: Member): void {
    const g = m.g!, p = g.player, w = this.world;
    // Struck down by the moon: looking on until whoever brought the Orb is done.
    if (g.over === "culled") return;
    if (g.over !== "dead") { this.won(m); return; }
    if (isBot(m.account) && g.player.marks.get("merc")) { this.lost(m); return; }
    const first = m.diedAt === undefined;
    m.diedAt ??= w.time;
    if (first) {
      const by = [...this.members.values()].find((o) => o !== m && o.g && o.g.player.uid === g.slayer);
      this.tellAll(`${m.name} was killed by ${by?.name ?? (p.deathCause || "something")} on ${g.placeName()}.`, this.mode === "pvp" ? "lightmagenta" : "lightred", g);
      if (this.rules.hardcore) {
        if (by?.g && this.mode === "pvp") this.credit(by, m);
        const s = this.ranked ? this.saveScore(m, false) : undefined, where = g.placeName();
        m.ended = true;
        w.run(g, () => dropEverything(g));
        if (m.charId) this.store.deleteCharacter(m.charId, m.account);
        this.end(m, where, s, this.mode === "coop" && this.survivors(m));
      }
    }
    if (w.time - m.diedAt < DEAD_SECS) return;
    if (!this.rules.hardcore) {
      w.run(g, () => respawn(g));
      m.diedAt = undefined;
      m.view!.hurry = m.soon = true;
      return;
    }
    takeOut(g);
    m.g = m.view = undefined;
    stopConvoy(w);
    if (this.mode !== "coop") { this.members.delete(m.account); if (!this.members.size) this.emptySince = Date.now(); return; }
    // With only bots left, the room is still theirs to come back to.
    if (isBot(m.account) || [...this.names.keys()].some((a) => a !== m.account && !isBot(a))) this.names.delete(m.account);
    if (!this.survivors(m)) this.close();
    else if (!m.link) this.remove(m);
    else this.lobby();
  }

  /** Hardcore Co-op goes on for as long as anybody is alive. */
  private survivors(but: Member): boolean {
    return this.saved.size > 0 || [...this.members.values()].some((m) => m !== but && m.g && !m.g.over);
  }

  private end(m: Member, place: string, s?: Score, again = false, goOn = false): void {
    const g = m.g!, p = g.player;
    const ranks = s && this.ranked ? this.store.ranks(this.mode as Ranked, s.points) : undefined;
    const stats = g.over === "won" ? runStats(g, MODE_NAMES[this.mode]) : undefined;
    m.send({ m: "end", over: g.over!, cause: p.deathCause, title: titleOf(p), xl: p.xl, place, again, points: s?.points, rank: ranks?.all, mode: this.mode, ranks, stats, goOn });
  }

  private won(m: Member): void {
    const g = m.g!, p = g.player;
    if (m.ended) return;
    this.tellAll(`${m.name} has escaped the dungeon with the Orb of Zot!`, "yellow", g);
    if (this.mode === "pve") {
      // There is always another Orb, and the adventure goes on: back where it began, once the card has been seen.
      this.end(m, "the outside world", undefined, false, true);
      const roof = g.level;
      g.over = null;
      p.hasOrb = false;
      p.marks.set("orbs", (p.marks.get("orbs") ?? 0) + 1);
      p.marks.delete("orb_power");
      p.marks.delete("won_good");
      this.world.run(g, () => g.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" }));
      if (isRoof(roof)) this.world.levels.delete(roof.key);
      g.msg("You wake at the mouth of the dungeon. There is always another Orb, and you may go down for it as often as you like.", "yellow");
      m.view!.hurry = m.soon = true;
      this.saveMember(m);
      return;
    }
    if (this.ranked) {
      p.marks.set("won", 1);
      const s = this.saveScore(m, false);
      this.end(m, "the outside world", s);
      m.ended = true;
      this.store.deleteCharacter(m.charId, m.account);
      takeOut(g);
      m.g = m.view = undefined;
      this.members.delete(m.account);
      return;
    }
    // Everybody who is there has won.
    for (const o of this.members.values()) if (o.g) { o.g.over = "won"; this.end(o, "the outside world"); o.ended = true; }
    this.close();
  }

  /** Co-op: the story is over. */
  private close(): void {
    this.closed = true;
    this.store.deleteRoom(this.code);
    this.members.clear();
  }

  // ------------------------------------------------------------------ PvP scores

  private credit(killer: Member, victim: Member): void {
    const k = killer.g!, v = victim.g!, p = k.player;
    if (this.world.allies(k, v)) { k.msg("There is no glory in killing a member of your own party.", "lightgrey"); return; }
    const before = this.store.slay(killer.account, victim.account), pts = Math.round((50 + 25 * v.player.xl) * 0.25 ** before);
    p.marks.set("pvp_kills", (p.marks.get("pvp_kills") ?? 0) + 1);
    p.marks.set("pvp_points", (p.marks.get("pvp_points") ?? 0) + pts);
    k.msg(`You have killed ${victim.name}! (+${pts} points)`, "lightmagenta");
  }

  private saveScore(m: Member, alive: boolean): Score {
    const p = m.g!.player, mark = (k: string) => p.marks.get(k) ?? 0;
    deepest(m.g!);
    const s: Score = {
      points: Math.round(20 * Math.sqrt(p.xp) + 100 * (mark("deepest") - 1) + 1000 * p.runes.length + mark("pvp_points") + 5000 * mark("won")),
      xl: p.xl, depth: mark("deepest"), runes: p.runes.length, kills: mark("pvp_kills"),
    };
    this.store.saveScore(m.charId, m.account, this.mode as Ranked, m.name, titleOf(p), s, alive);
    return s;
  }

  // ------------------------------------------------------------------ keeping it

  private info(m: Member, g: Game) {
    return { id: m.charId, name: g.player.playerName, title: titleOf(g.player), xl: g.player.xl, place: g.placeName() };
  }

  private saveMember(m: Member): void {
    const g = m.g;
    // The dead are seen to first; and nobody is kept on the top of the tower.
    if (!g || g.over || m.ended || isRoof(g.level)) return;
    this.store.saveCharacter(m.account, this.mode, this.info(m, g), encodeCharacter({ ...characterOf(g, true), world: this.id }));
  }

  save(): void {
    this.savedAt = this.world.time;
    if (this.closed || !this.started) return;
    if (this.mode !== "coop") { this.store.all(() => { for (const m of this.members.values()) this.saveMember(m); }); return; }
    const here = new Map([...this.members].flatMap(([a, m]) => (m.g && !m.ended ? [[a, m.g] as const] : [])));
    if (!here.size && !this.saved.size) return;
    const deep = [...[...here.values()].map((g) => g.placeName()), ...[...this.saved.values()].map((c) => c.place?.key && placeOfKey(this.world, c.place.key))].find((x) => x) ?? "the Dungeon";
    this.store.saveRoom(this.code, this.rules.hardcore, deep, this.names, encodeWorld(this.world, here, this.saved));
  }

  /** The server stops. */
  shut(): void {
    for (const m of [...this.members.values()]) if (m.g || !this.started) this.remove(m);
    this.save();
  }
}

function placeOfKey(w: World, key: string): string {
  const l = w.levels.get(key);
  return l ? `${DATA.branches[l.branch]?.longName ?? l.branch}${(DATA.branches[l.branch]?.depth ?? 1) > 1 ? `, floor ${l.depth}` : ""}` : "";
}

function deepest(g: Game): void {
  const l = g.level, d = PRIVATE.includes(l.branch) ? 0 : absDepth(l.branch, l.depth);
  if (d > (g.player.marks.get("deepest") ?? 1)) g.player.marks.set("deepest", d);
  else if (!g.player.marks.has("deepest")) g.player.marks.set("deepest", 1);
}
