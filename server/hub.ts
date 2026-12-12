// Who is connected, which rooms there are, and the clock that drives them.
import type { WebSocket } from "ws";
import { isCommand } from "../src/game/commands";
import { itemUids } from "../src/game/items";
import { monsterUids } from "../src/game/monster";
import { PROTOCOL, type ToClient, type ToServer } from "../src/net/protocol";
import { PERIODS, type Period, isPublic, isRanked } from "../src/game/world";
import { isVoice } from "../src/net/speech";
import { type Store, newCode, newId } from "./db";
import type { Link, Member, Watcher } from "./member";
import { PVE_CHARS, PVP_CHARS, Room, validChar } from "./room";

export const TICK = 0.05;
/** Messages a second that a connection may send, and how many it can save up. */
const RATE = 60, BURST = 180;
/** Bytes waiting to be sent at which a connection is given up. */
const STUCK = 2_000_000;
/** Voices are left out long before that: late ones are of no use. */
const BUSY = 48_000;
/** Pieces of speech a second (there are 17), and bytes; and lines of text: one in so many seconds, and how many at once. */
const VOICE_RATE = 22, VOICE_BYTES = 9000, CHAT_SECS = 1.5, CHAT_BURST = 5;
/** An empty public room is kept for this long, in case somebody returns to it. */
const IDLE_MS = 10 * 60_000;
const COOP_ROOMS = 8;
/** Guesses at room codes (and the like) that an address has in a minute, and new guests in an hour. */
const TRIES = 20, GUESTS = 30;
/** Spectators altogether: each is about as much work as a player. */
const WATCHERS = 40;
/** Players that the computer plays, altogether. */
const BOTS = 40;

/** So much a second, and what can be saved up. */
class Bucket {
  private at = Date.now();
  private n: number;
  constructor(private rate: number, private most: number) { this.n = most; }
  take(k = 1): boolean {
    const now = Date.now();
    this.n = Math.min(this.most, this.n + ((now - this.at) / 1000) * this.rate);
    this.at = now;
    if (this.n < k) return false;
    this.n -= k;
    return true;
  }
}

/** Doing nothing for this long while playing logs you off; a warning comes this long in. */
const AFK_MS = 10 * 60_000, AFK_WARN_MS = 9 * 60_000;

class Session implements Link {
  account = "";
  /** When they last did something (Date.now()), what they last said of where they are, and whether they've been warned. */
  active = Date.now();
  lastAt = "";
  warned = false;
  room?: Room;
  member?: Member;
  alive = true;
  hears = false;
  shy = false;
  watching?: { room: Room; w: Watcher };
  lists = new Bucket(1, 6);
  watches = new Bucket(0.5, 5);
  chats = new Bucket(1 / CHAT_SECS, CHAT_BURST);
  words = new Bucket(1, 5);
  private all = new Bucket(RATE, BURST);
  private speech = new Bucket(VOICE_RATE, VOICE_RATE * 2);
  private bytes = new Bucket(VOICE_BYTES, VOICE_BYTES * 2);

  constructor(readonly ws: WebSocket, readonly ip: string) {}

  send(m: ToClient): void {
    if (this.ws.readyState !== 1) return;
    if (this.ws.bufferedAmount > STUCK) { this.ws.terminate(); return; }
    this.ws.send(JSON.stringify(m));
  }

  voice(d: Uint8Array): void { if (this.ws.readyState === 1 && this.ws.bufferedAmount < BUSY) this.ws.send(d); }

  /** Whether they may say something now, or speak. */
  allowed(): boolean { return this.all.take(); }
  maySpeak(bytes: number): boolean { return this.speech.take() && this.bytes.take(bytes); }
}

/** How often something has happened per address lately. */
class Limit {
  private n = new Map<string, number>();
  constructor(readonly max: number, ms: number) { setInterval(() => this.n.clear(), ms).unref(); }
  over(ip: string): boolean {
    const n = (this.n.get(ip) ?? 0) + 1;
    this.n.set(ip, n);
    return n > this.max;
  }
}

export class Hub {
  rooms = new Map<string, Room>();
  sessions = new Set<Session>();
  /** Milliseconds each of the last steps took. */
  took: number[] = [];
  late = 0;
  private timer?: NodeJS.Timeout;
  private next = 0;
  private stopped = false;
  private tries = new Limit(TRIES, 60_000);
  private guests: Limit;
  private seen = 0;

  /** Milliseconds of doing nothing before the warning, and before being logged off. */
  afk = { warn: AFK_WARN_MS, off: AFK_MS };

  constructor(readonly store: Store, opts: { guests?: number } = {}) {
    this.guests = new Limit(opts.guests ?? GUESTS, 3600_000);
    // Things made after a restart must not be mistaken for things in the saves.
    itemUids.set(Number(store.get("items") ?? 1));
    monsterUids.set(Math.max(1000, Number(store.get("monsters") ?? 1000)));
    this.reserve();
  }

  /** Writes down numbers that won't be reached before the next time. */
  private reserve(): void {
    this.store.set("items", String(itemUids.get() + 1_000_000));
    this.store.set("monsters", String(monsterUids.get() + 1_000_000));
    this.seen = itemUids.get();
  }

  // ------------------------------------------------------------------ the clock

  run(): void {
    this.next = performance.now() + TICK * 1000;
    const beat = () => {
      if (this.stopped) return;
      const t = performance.now();
      this.step();
      this.took.push(performance.now() - t);
      if (this.took.length > 600) this.took.shift();
      this.next += TICK * 1000;
      // Far behind: the world waits rather than rush.
      if (performance.now() - this.next > 250) { this.late++; this.next = performance.now(); }
      this.timer = setTimeout(beat, Math.max(0, this.next - performance.now()));
    };
    this.timer = setTimeout(beat, TICK * 1000);
    setInterval(() => this.sweep(), 15_000).unref();
    setInterval(() => this.idle(), 1_000).unref();
  }

  /** Whoever plays and does nothing at all is warned at 9 minutes, and logged off at 10. */
  private idle(): void {
    const now = Date.now();
    for (const s of this.sessions) {
      if (!s.member?.g || s.watching) { s.active = now; s.warned = false; continue; }
      const idle = now - s.active;
      if (idle >= this.afk.off) {
        this.guard(s, () => this.part(s, true));
        s.warned = false;
        s.send({ m: "left", why: "You did nothing for 10 minutes, so you have been logged off." });
      } else if (idle >= this.afk.warn && !s.warned) {
        s.warned = true;
        s.send({ m: "afk", secs: Math.round((this.afk.off - idle) / 1000) });
      }
    }
  }

  /** They did something: the idle clock starts again. */
  private stir(s: Session): void {
    s.active = Date.now();
    if (s.warned) { s.warned = false; s.send({ m: "afk", secs: 0 }); }
  }

  step(): void {
    for (const [code, r] of this.rooms) {
      try {
        r.tick(TICK);
      } catch (e) {
        // One broken room must not take the others with it; it is thrown out, and people can return to the last save.
        console.error(`room ${code} (${r.mode}) failed:`, e);
        r.errors++;
        if (r.errors > 20) this.evict(r, "Something went wrong in this room. You can go back to where it was last saved.");
        continue;
      }
      if (r.closed || (!r.members.size && (r.mode === "coop" || Date.now() - r.emptySince > IDLE_MS))) this.rooms.delete(code);
    }
  }

  private evict(r: Room, why: string): void {
    for (const w of r.watchers) r.dismiss(w, why);
    for (const s of this.sessions) if (s.room === r) { s.send({ m: "left", why }); s.room = s.member = undefined; }
    this.rooms.delete(r.code);
  }

  private sweep(): void {
    for (const s of this.sessions) {
      if (!s.alive) { s.ws.terminate(); continue; }
      s.alive = false;
      s.ws.ping();
    }
    if (itemUids.get() - this.seen > 500_000) this.reserve();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const s of this.sessions) s.send({ m: "left", why: "The server is restarting. Your character is safe; come back in a minute." });
    for (const r of this.rooms.values()) try { r.shut(); } catch (e) { console.error(`room ${r.code} not saved:`, e); }
    this.store.set("items", String(itemUids.get() + 1000));
    this.store.set("monsters", String(monsterUids.get() + 1000));
    for (const s of this.sessions) s.ws.close(1012);
  }

  private get bots(): number { return [...this.rooms.values()].reduce((n, r) => n + r.bots.length, 0); }

  get stats() {
    const t = [...this.took].sort((a, b) => a - b), at = (q: number) => Math.round((t[Math.floor((t.length - 1) * q)] ?? 0) * 10) / 10;
    return { connections: this.sessions.size, rooms: this.rooms.size, bots: this.bots, watching: [...this.rooms.values()].reduce((n, r) => n + r.watchers.size, 0), playing: [...this.rooms.values()].reduce((n, r) => n + r.world.games.filter((g) => !g.bot).length, 0), stepMs: { median: at(0.5), p95: at(0.95), max: at(1) }, late: this.late, memoryMb: Math.round(process.memoryUsage().rss / 1e6) };
  }

  // ------------------------------------------------------------------ connections

  connect(ws: WebSocket, ip: string): void {
    if ([...this.sessions].filter((s) => s.ip === ip).length >= 40) { ws.close(1013); return; }
    const s = new Session(ws, ip);
    this.sessions.add(s);
    const hush = setTimeout(() => { if (!s.account) ws.terminate(); }, 10_000);
    ws.on("pong", () => { s.alive = true; });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearTimeout(hush);
      this.sessions.delete(s);
      this.guard(s, () => this.part(s, false));
    });
    ws.on("message", (data, binary) => {
      s.alive = true;
      if (binary) {
        // Too much speech is left out; a flood of it counts like any other.
        const d = data as Buffer;
        if (!s.maySpeak(d.length)) { if (!s.allowed()) ws.close(1008, "too many messages"); return; }
        if (isVoice(d)) this.guard(s, () => { this.stir(s); if (s.member) s.room?.voice(s.member, d); });
        return;
      }
      if (!s.allowed()) { ws.close(1008, "too many messages"); return; }
      let m: ToServer;
      try { m = JSON.parse(String(data)) as ToServer; } catch { return; }
      if (!m || typeof m !== "object") return;
      this.guard(s, () => this.hear(s, m));
    });
  }

  private guard(s: Session, fn: () => void): void {
    try { fn(); } catch (e) { console.error(`account ${s.account}:`, e); }
  }

  /** Out of the room, but not necessarily out of the dungeon. */
  private part(s: Session, quit: boolean): void {
    const { room, member, watching } = s;
    if (watching) { s.watching = undefined; watching.room.dismiss(watching.w); }
    s.room = s.member = undefined;
    if (room && member?.link === s) room.detach(member, quit);
  }

  private find(account: string): Room | undefined { return [...this.rooms.values()].find((r) => r.members.has(account)); }

  private join(s: Session, r: Room): Member {
    this.part(s, true);
    s.room = r;
    return (s.member = r.attach(s.account, s));
  }

  private hear(s: Session, m: ToServer): void {
    const no = (why: string, fatal = false) => s.send({ m: "no", why, fatal });
    if (m.m === "hello") { s.shy = m.shy === true; this.hello(s, m.v, m.token); return; }
    if (!s.account) return;
    const { room: r, member: me } = s;
    // Only what they do counts: where they are is said again and again even when they stand still.
    if (m.m === "at") { const k = Array.isArray(m.a) ? m.a.join() : ""; if (k !== s.lastAt) { s.lastAt = k; this.stir(s); } }
    else if (m.m !== "ping" && m.m !== "got" && m.m !== "voice" && m.m !== "shy" && m.m !== "players") this.stir(s);
    switch (m.m) {
      case "ping": s.send({ m: "pong", t: Number(m.t) || 0 }); return;
      case "got": (me ?? s.watching?.w)?.arrived(m.n); return;
      case "at": if (Array.isArray(m.a)) me?.moveTo(m.a); return;
      case "do": if (me && r && isCommand(m.c)) me.command(m.c, r.world.time); return;
      case "chat":
        if (!me?.g || !r) return;
        if (s.chats.take()) r.chat(me, m.text);
        else no("You are talking too fast. Wait a moment.");
        return;
      case "words": if (me?.g && r && s.words.take()) r.words(me, m.text); return;
      case "voice": s.hears = m.hear === true; return;
      case "shy": s.shy = m.on === true; if (s.shy && me && r) r.unwatch(me); return;
      case "players": if (s.lists.take()) s.send({ m: "players", list: [...this.rooms.values()].flatMap((x) => (x.closed ? [] : x.shows)).sort((a, b) => b.xl - a.xl || a.name.localeCompare(b.name)).slice(0, 200) }); return;
      case "watch": this.watch(s, String(m.id)); return;
      case "say": me?.answer(m.id, typeof m.v === "string" ? m.v : undefined); return;

      case "chars": if (isPublic(m.mode)) s.send({ m: "chars", mode: m.mode, list: this.store.characters(s.account, m.mode) }); return;
      case "rooms": s.send({ m: "rooms", list: this.store.rooms(s.account) }); return;
      case "scores": {
        const mode = isRanked(m.mode) ? m.mode : "pvp", period = PERIODS.includes(m.period as Period) ? m.period! : "all";
        s.send({ m: "scores", mode, period, list: this.store.scores(s.account, mode, period) });
        return;
      }
      case "delete": this.forget(s, String(m.id)); return;

      case "create": {
        if (this.store.rooms(s.account).length >= COOP_ROOMS) { no(`You have ${COOP_ROOMS} rooms already. Leave one of them for good first.`); return; }
        if (this.busyElsewhere(s)) return;
        const code = this.freeCode(), room = new Room(code, "coop", !!m.hardcore, this.store);
        this.rooms.set(code, room);
        this.join(s, room);
        room.lobby();
        return;
      }
      case "enter": this.enter(s, String(m.code)); return;
      case "pick": {
        const c = validChar(m.char);
        if (!me || !r || r.mode !== "coop" || me.g || !c) return;
        me.pick = c;
        me.ready = false;
        r.lobby();
        return;
      }
      case "ready": if (me && r?.mode === "coop") r.ready(me, !!m.on); return;
      case "addbot": {
        if (!me || r?.mode !== "coop" || !s.lists.take()) return;
        const why = this.bots >= BOTS ? "There are too many bots on the server at the moment. Please try again later." : r.addBot(me);
        if (why) no(why);
        return;
      }
      case "dropbot": if (me && r?.mode === "coop") r.dropBot(String(m.id), me.name); return;
      case "begin": { const why = me && r?.mode === "coop" ? r.start(me) : undefined; if (why) no(why); return; }
      case "play": this.play(s, m); return;
      case "quit": this.part(s, true); s.send({ m: "left" }); return;
    }
  }

  private hello(s: Session, v: number, token: unknown): void {
    if (s.account) return;
    if (v !== PROTOCOL) { s.send({ m: "no", why: "The game has been updated. Please reload the page.", fatal: true }); return; }
    let t = typeof token === "string" && token.length < 100 ? token : "", account = t ? this.store.account(t) : undefined;
    if (!account) {
      if (this.guests.over(s.ip)) { s.send({ m: "no", why: "Too many new players from your address. Please try again later.", fatal: true }); return; }
      ({ id: account, token: t } = this.store.newAccount());
    }
    // One page at a time: the new one takes over.
    for (const o of this.sessions) if (o !== s && o.account === account) {
      o.send({ m: "no", why: "You have connected from another page.", fatal: true });
      o.account = "";
      this.part(o, false);
      o.ws.close(1000);
    }
    s.account = account;
    const r = this.find(account), resume = !!r?.members.get(account)?.g && !r.members.get(account)!.quit;
    const count = (mode: string) => [...this.rooms.values()].reduce((n, x) => n + (x.mode === mode ? x.online : 0), 0);
    s.send({ m: "welcome", token: t, resume, online: { pve: count("pve"), hcpve: count("hcpve"), pvp: count("pvp") } });
    if (resume) this.join(s, r!);
  }

  /** Their last character is still out there: it has to be out of the world before another goes in. */
  private busyElsewhere(s: Session, room?: Room, id?: string): boolean {
    const r = this.find(s.account), m = r?.members.get(s.account);
    if (!r || !m?.g) return false;
    if (r === s.room) return true;
    if (r === room && (id === undefined || m.charId === id)) return false;
    s.send({ m: "no", why: `${m.name} is still in the dungeon for ${Math.max(1, r.lingers(m))} seconds. Try again after that.` });
    return true;
  }

  private freeCode(): string {
    for (;;) { const c = newCode(); if (!this.rooms.has(c) && !this.store.hasRoom(c)) return c; }
  }

  private enter(s: Session, typed: string): void {
    const no = (why: string) => s.send({ m: "no", why }), code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    let r = this.rooms.get(code);
    if (this.tries.over(s.ip)) { no("Too many tries. Please wait a minute."); return; }
    if (!r) {
      const saved = this.store.room(code);
      if (saved) {
        r = new Room(code, "coop", saved.hardcore, this.store, saved);
        if (r.full && !r.names.has(s.account)) { no("That room is full."); return; }
        this.rooms.set(code, r);
      }
    }
    if (!r || r.closed || r.mode !== "coop") { no(`There is no room with the code ${code || "you typed"}.`); return; }
    if (r.full && !r.names.has(s.account) && !r.members.has(s.account)) { no("That room is full."); return; }
    if (this.busyElsewhere(s, r)) return;
    const me = this.join(s, r);
    if (r.started && !me.g) r.coopIn(me);
    r.lobby();
  }

  private play(s: Session, m: Extract<ToServer, { m: "play" }>): void {
    const no = (why: string) => s.send({ m: "no", why }), mode = m.mode;
    if (!isPublic(mode)) return;
    const fresh = !m.id, id = m.id ? String(m.id) : newId();
    const max = mode === "pve" ? PVE_CHARS : PVP_CHARS;

    // Back to a character that hasn't left yet.
    const there = this.find(s.account), lingering = there?.members.get(s.account);
    if (there && lingering?.g && lingering.charId === id && there !== s.room) { this.join(s, there); return; }
    if (this.busyElsewhere(s)) return;
    const c = fresh ? validChar(m.char) : this.store.character(id, s.account, mode);
    if (!c) { no("There is no such character."); return; }
    if (fresh && this.store.characters(s.account, mode).length >= max) { no(`You can have ${max} characters here. Delete one first.`); return; }

    let r: Room | undefined;
    const code = String(m.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (code) {
      if (this.tries.over(s.ip)) { no("Too many tries. Please wait a minute."); return; }
      r = this.rooms.get(code);
      if (!r || r.mode !== mode) { no(`There is no open room with the code ${code}.`); return; }
      if (r.full) { no("That room is full."); return; }
    } else {
      r = [...this.rooms.values()].filter((x) => x.mode === mode && !x.full).sort((a, b) => b.members.size - a.members.size)[0];
      if (!r) this.rooms.set((r = new Room(this.freeCode(), mode, mode === "pvp", this.store)).code, r);
    }
    const me = this.join(s, r);
    try {
      r.playPublic(me, id, c, fresh);
    } catch (e) {
      console.error(`character ${id}:`, e);
      r.members.delete(s.account);
      s.room = s.member = undefined;
      no("That character can't be loaded.");
    }
  }

  private watch(s: Session, id: string): void {
    const no = (why: string) => s.send({ m: "no", why });
    if (s.member?.g) { no("You are in the dungeon yourself."); return; }
    if (!s.watches.take()) { no("Not so fast. Try again in a few seconds."); return; }
    this.part(s, true);
    if ([...this.rooms.values()].reduce((n, r) => n + r.watchers.size, 0) >= WATCHERS) { no("There are too many spectators at the moment. Please try again later."); return; }
    for (const room of this.rooms.values()) {
      const w = room.closed ? undefined : room.watch(id, s);
      if (!w) continue;
      if (typeof w === "string") no(w);
      else s.watching = { room, w };
      return;
    }
    no("That player has left the game.");
  }

  /** Delete a character, or leave a co-op room for good. */
  private forget(s: Session, id: string): void {
    const r = this.find(s.account), m = r?.members.get(s.account);
    if (m?.g && (m.charId === id || r!.code === id)) { s.send({ m: "no", why: `${m.name} is still in the dungeon.` }); return; }
    this.store.deleteCharacter(id, s.account);
    this.store.quitRoom(id, s.account);
    const room = this.rooms.get(id);
    if (room?.mode === "coop") { room.saved.delete(s.account); room.names.delete(s.account); room.lobby(); }
  }
}
