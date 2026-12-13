// The browser's end of the line to the server: says who you are, comes back after a dropped connection, and keeps the mirror
// of the game up to date.
import { NetGame } from "./mirror";
import { DESKTOP } from "../desktop";
import { PROTOCOL, type ToClient, type ToServer } from "./protocol";

type Of<K extends ToClient["m"]> = Extract<ToClient, { m: K }>;
export type End = Of<"end">;
export type Lobby = Of<"lobby">;

export interface Handlers {
  /** The line is down (why), or up again (undefined). */
  status?: (why?: string) => void;
  ready?: (m: Of<"welcome">) => void;
  no?: (why: string, fatal: boolean) => void;
  chars?: (m: Of<"chars">) => void;
  rooms?: (m: Of<"rooms">) => void;
  scores?: (m: Of<"scores">) => void;
  players?: (m: Of<"players">) => void;
  lobby?: (m: Lobby) => void;
  /** You are in: the first picture of the level has arrived. */
  start?: (g: NetGame, m: Of<"start">) => void;
  ask?: (m: Of<"ask">) => void;
  target?: (m: Of<"target">) => void;
  shop?: (m: Of<"shop">) => void;
  altar?: (m: Of<"altar">) => void;
  waypoints?: () => void;
  chat?: (m: Of<"chat">) => void;
  words?: (m: Of<"words">) => void;
  voice?: (d: Uint8Array) => void;
  end?: (m: End) => void;
  left?: (why?: string) => void;
  /** About to be logged off for doing nothing, in `secs`; 0, not any more. */
  afk?: (secs: number) => void;
}

const AT_MS = 50;
/** How long to go on trying: a little longer than a character waits for you. */
const GIVE_UP_MS = 45_000;

export class Connection {
  on: Handlers = {};
  game?: NetGame;
  /** Round trip, in milliseconds. */
  ping = 0;
  private ws?: WebSocket;
  private open = false;
  private closed = false;
  private lostAt = 0;
  private tries = 0;
  private waiting?: Of<"start">;
  private sentAt = 0;
  private got = 0;
  private pingAt = 0;
  private sent = "";
  private hearing = false;
  private shy = false;

  constructor(private url: string, private tokens: { get(): string | null; set(t: string): void }, private Socket: new (url: string) => WebSocket = globalThis.WebSocket) {
    this.connect();
  }

  get playing(): boolean { return !!this.game; }
  get connected(): boolean { return this.open; }

  send(m: ToServer): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  /** While the line is slow, your voice isn't what it should carry. */
  sendVoice(d: Uint8Array): void { if (this.game && this.ws?.readyState === 1 && this.ws.bufferedAmount < 16_000) this.ws.send(d as Uint8Array<ArrayBuffer>); }

  /** Whether the others' voices should come. */
  listen(on: boolean): void {
    if (on === this.hearing) return;
    this.hearing = on;
    if (this.open) this.send({ m: "voice", hear: on });
  }

  /** Whether nobody may watch you play. */
  hide(on: boolean): void {
    if (on === this.shy) return;
    this.shy = on;
    if (this.open) this.send({ m: "shy", on });
  }

  close(): void {
    this.closed = true;
    this.game = undefined;
    this.ws?.close();
  }

  /** Back to the menu. */
  quit(): void {
    this.game = undefined;
    this.waiting = undefined;
    this.send({ m: "quit" });
  }

  private connect(): void {
    const ws = (this.ws = new this.Socket(this.url));
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(JSON.stringify({ m: "hello", v: PROTOCOL, token: this.tokens.get() ?? undefined, shy: this.shy } satisfies ToServer));
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      if (typeof e.data === "string") this.hear(JSON.parse(e.data) as ToClient);
      else if (this.game?.level) this.on.voice?.(new Uint8Array(e.data as ArrayBuffer));
    };
    ws.onerror = () => { /* followed by close */ };
    ws.onclose = () => { if (ws === this.ws) this.lost(); };
  }

  private lost(): void {
    this.open = false;
    if (this.closed) return;
    const now = performance.now();
    if (!this.tries++) this.lostAt = now;
    if (now - this.lostAt > GIVE_UP_MS) {
      this.closed = true;
      this.on.status?.();
      const was = this.game;
      this.game = undefined;
      if (was) this.on.left?.("The connection to the server was lost.");
      else this.on.no?.("The server can't be reached. Please try again later.", true);
      return;
    }
    this.on.status?.(this.game ? "Connection lost. Reconnecting..." : "Connecting to the server...");
    setTimeout(() => { if (!this.closed) this.connect(); }, Math.min(4000, 300 * 2 ** Math.min(5, this.tries - 1)));
  }

  private hear(m: ToClient): void {
    const on = this.on;
    switch (m.m) {
      case "welcome":
        this.open = true;
        this.tries = 0;
        this.tokens.set(m.token);
        if (this.hearing) this.send({ m: "voice", hear: true });
        on.status?.();
        if (this.game?.watching && !m.resume) this.send({ m: "watch", id: this.game.watching });
        else if (this.game && !m.resume) { this.game = undefined; on.left?.("You were away for too long: your character has left the dungeon, and is waiting for you."); }
        on.ready?.(m);
        break;
      case "no":
        if (m.fatal) { this.closed = true; this.game = undefined; this.ws?.close(); }
        // An old desktop build is brought up to date by Steam, not by reloading.
        on.no?.(DESKTOP && m.fatal ? m.why.replace("Please reload the page.", "Please let Steam update it, then start it again.") : m.why, !!m.fatal);
        break;
      case "start":
        // The same character after a dropped connection: carry on where we were.
        if (this.game && this.game.player.uid === m.uid && this.game.code === m.code && this.game.player.playerName === m.char.name) { this.game.warp = -1; break; }
        this.game = NetGame.start(m, m.watch ? () => { /* only looking */ } : (c) => this.send({ m: "do", c }));
        this.waiting = m;
        break;
      case "s": {
        const g = this.game, w = this.waiting;
        if (m.s.n - this.got >= 4 || m.s.n < this.got) { this.got = m.s.n; this.send({ m: "got", n: m.s.n }); }
        if (!g) break;
        if (w && !m.s.l) break;
        g.apply(m.s);
        if (w) { this.waiting = undefined; on.start?.(g, w); }
        break;
      }
      case "chars": on.chars?.(m); break;
      case "rooms": on.rooms?.(m); break;
      case "scores": on.scores?.(m); break;
      case "players": on.players?.(m); break;
      case "lobby": on.lobby?.(m); break;
      case "ask": on.ask?.(m); break;
      case "target": on.target?.(m); break;
      case "shop": on.shop?.(m); break;
      case "altar": on.altar?.(m); break;
      case "waypoints": on.waypoints?.(); break;
      case "chat": if (this.game?.level) on.chat?.(m); break;
      case "words": if (this.game?.level) on.words?.(m); break;
      case "end": on.end?.(m); break;
      case "left": {
        const was = this.game;
        this.game = undefined;
        if (was || m.why) on.left?.(m.why);
        break;
      }
      case "afk": on.afk?.(m.secs); break;
      case "pong": this.ping = this.ping ? this.ping * 0.7 + (performance.now() - m.t) * 0.3 : performance.now() - m.t; break;
    }
  }

  /** Called every frame: says where you are. */
  tick(): void {
    const g = this.game, now = performance.now();
    if (!this.open) return;
    if (now - this.pingAt > 4000) { this.pingAt = now; this.send({ m: "ping", t: now }); }
    if (!g?.level || g.watching || g.over || g.warp < 0 || now - this.sentAt < AT_MS) return;
    const p = g.player, r = (n: number) => Math.round(n * 1000) / 1000, a = [r(p.px), r(p.py), r(p.yaw), r(p.pitch), g.warp] as [number, number, number, number, number], k = a.join();
    if (k === this.sent && now - this.sentAt < 500) return;
    // Not too far behind the beat, whatever the frame rate.
    this.sentAt = now - this.sentAt > AT_MS * 2 ? now : this.sentAt + AT_MS;
    this.sent = k;
    this.send({ m: "at", a });
  }
}
