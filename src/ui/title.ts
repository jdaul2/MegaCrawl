// The main menu, and all that comes before a game.
import { DATA } from "../data";
import { picture } from "../files";
import type { SaveSummary } from "../game/save";
import { Connection, type Lobby } from "../net/client";
import type { NetGame } from "../net/mirror";
import type { CharInfo, Mode, NewChar, RoomInfo, ScoreRow, WatchInfo } from "../net/protocol";
import { MODE_NAMES, PERIODS, PERIOD_NAMES, type Period, type Public, RANKED, type Ranked, isPublic, isRanked } from "../game/world";
import { CharPicker, esc } from "./charpick";
import { graveOpen, graveyardHtml, speak, stones } from "./graves";
import { mountCard, saveCard, victories, victoriesHtml } from "./victory";
import { DESKTOP } from "../desktop";
import { OPTIONS, bindOptions, onOptions, optionsHtml, serverUrl, setOption } from "./options";
import { BUILD } from "../version";
import notice from "../../NOTICE?raw";
import { SOUND } from "../audio/sound";
import { type DemoRecord, deleteDemo, getDemo, keepAuto, listDemos, sizeText, timeText } from "../net/demo";
import { SHARE_MOST, fetchShared, shareCode, shareDemo } from "../net/share";
import { downloadDemo, openFile } from "./demos";
import { clearMp4, mp4Job } from "./mp4";
import { Mp4Form } from "./mp4form";

/** What makes a sound when the mouse comes onto it or presses it. */
const PRESSABLE = "button, a, select, input[type=checkbox], label:has(input[type=checkbox]), .opt, [data-go], [data-board], [data-period], [data-watch], [data-play], [data-enter], [data-del], [data-replay], .spoiler";

export interface ContinueOption { summary: SaveSummary; onContinue: () => void }
export interface TitleHost {
  solo(c: NewChar, hardcore: boolean): void;
  online(g: NetGame, conn: Connection): void;
  /** Play a recording kept in the browser (net/demo.ts). */
  replay(id: string): void;
  cont?: ContinueOption;
}

type Screen = "main" | "solo" | "coop" | "lobby" | Public | "new" | "scores" | "spectate" | "replays" | "options" | "help" | "changes" | "credits" | "terms" | "graves" | "victories";

const TOKEN = "megacrawl-token", BACK = "megacrawl-back";
/** Where to go after the page has been loaded again. */
export const comeBack = (to: string) => { try { sessionStorage.setItem(BACK, to); } catch { /* the main menu then */ } };


const ago = (t: number) => {
  const m = Math.max(0, (Date.now() - t) / 60_000);
  return m < 2 ? "just now" : m < 90 ? `${Math.round(m)} minutes ago` : m < 36 * 60 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`;
};

const MODES: Record<Public, { title: string; about: string }> = {
  pve: { title: "PvE Public Co-op", about: "Up to 32 players share a dungeon, and all are allies. When you die, you drop your gold and everything you don't have equipped, and wake on the first floor. Monsters and treasure slowly return." },
  hcpve: { title: "PvE Co-op Hardcore", about: "Up to 32 players share a dungeon, and all are allies. Death is permanent, and everything you had is left for whoever comes by. The best are on the leaderboard." },
  pvp: { title: "PvP Public Hardcore", about: "Up to 32 players share a dungeon. From level 2 on they can kill each other. Death is permanent, and everything you had is left for whoever comes by. The best are on the leaderboard." },
};

const KINDS: Record<Mode, string> = MODE_NAMES;
/** Between two looks at who is playing. */
const LIST_MS = 5000;

/** Where the players talk, and the Discord mark, drawn in its own blue. */
const DISCORD = "https://discord.gg/Psk4Bk74bE";
const DISCORD_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>`;

/** The inside of a button of the main menu; the pictures are made by tools/build_menu_icons.py. */
const label = (icon: string, html: string) => `<img src="${picture(`menu/${icon}.png`)}" alt=""><span>${html}</span>`;

export class Title {
  private root = document.getElementById("title")!;
  private screen: Screen = "main";
  /** Which win is shown on the victories screen. */
  private winOpen = 0;
  private hardcore = false;
  private picker = new CharPicker();
  private conn?: Connection;
  private waiting = "";
  private note = "";
  private online?: Record<Public, number>;
  private lobby?: Lobby;
  private ready = false;
  private mode: Public = "pve";
  private chars?: CharInfo[];
  private rooms?: RoomInfo[];
  private scores?: ScoreRow[];
  /** The leaderboard on show, and the screen to go back to from it. */
  private board: { mode: Ranked; period: Period; back: Screen } = { mode: "hcpve", period: "all", back: "main" };
  private players?: WatchInfo[];
  /** The recordings kept in the browser, once looked up. */
  private demos?: DemoRecord[];
  /** The automatic recordings of the latest runs (net/demo.ts AutoRecording). */
  private autos?: DemoRecord[];
  /** A recording being sent to the server, or fetched from it; and the link to the one last sent. */
  private sharing = "";
  private shared?: { title: string; link: string };
  /** What was pasted to fetch a shared recording. */
  private fetchText = "";
  private code = "";
  private sure = "";
  /** What to ask for once the line is up. */
  private first?: () => void;

  constructor(private host: TitleHost) {
    this.picker.onChange = () => this.render();
    this.menuSounds();
    // While a video is being made, no game begins: it would be heard in the video, and drawn instead of it.
    this.root.addEventListener("click", (e) => {
      if (!mp4Job()?.busy) return;
      const t = (e.target as Element | null)?.closest("#go, #cont, [data-replay], [data-watch], [data-play], [data-enter], #join, #ready, #begin, [data-create], #opendemo");
      if (!t) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      this.note = "A video is being made. Wait for it to finish, or cancel it, first.";
      this.render();
    }, true);
    let to = "";
    try { to = sessionStorage.getItem(BACK) ?? ""; sessionStorage.removeItem(BACK); } catch { /* none */ }
    const [where, arg] = to.split(":");
    if (where === "coop" && arg) { this.code = arg; this.go("coop", () => this.conn!.send({ m: "enter", code: arg })); }
    else if (where === "coop") this.openCoop();
    else if (where === "spectate") this.openSpectate();
    else if (where === "mp4") this.openReplays(true);
    else if (!where && this.linked()) { /* the Replays screen, fetching it */ }
    else if (where === "watch" && arg) this.go("spectate", () => this.watch(arg));
    else if (where === "resume") this.go("main", () => { /* the server puts us back in */ });
    else if (isPublic(where)) this.openPublic(where);
    this.render();
    setInterval(() => { if (this.screen === "spectate" && !this.waiting && this.root.style.display !== "none" && !document.hidden && this.conn?.connected) this.conn.send({ m: "players" }); }, LIST_MS);
  }

  /** A faint tick when the mouse comes onto something to press, and a click when it is pressed. Sound can only begin
   *  after a first click or key, so a tick before that is lost. */
  private menuSounds(): void {
    const R = this.root, hot = (t: EventTarget | null) => t instanceof Element ? t.closest<HTMLElement>(PRESSABLE) : null;
    const live = (el: HTMLElement | null): el is HTMLElement => !!el && R.contains(el) && !(el as HTMLButtonElement).disabled;
    R.addEventListener("pointerdown", () => void SOUND.init());
    R.addEventListener("keydown", () => void SOUND.init());
    R.addEventListener("mouseover", (e) => {
      const el = hot(e.target);
      if (live(el) && hot(e.relatedTarget) !== el && !el.contains(hot(e.relatedTarget))) SOUND.play("ui_hover", { volume: 0.22, rateJitter: 0.04 }, "ui");
    });
    let clicked = 0;
    R.addEventListener("click", (e) => {
      // A label's click comes again from its box: once is enough.
      if (!live(hot(e.target)) || e.timeStamp - clicked < 80) return;
      clicked = e.timeStamp;
      SOUND.play("ui_click", { volume: 0.5, rateJitter: 0.03 }, "ui");
    }, true);
  }

  private hide(): void { this.root.style.display = "none"; this.root.innerHTML = ""; }
  show(why?: string): void { this.note = why ?? ""; this.waiting = ""; this.root.style.display = ""; this.render(); }

  // ------------------------------------------------------------------ the line to the server

  private go(screen: Screen, ask: () => void): void {
    this.screen = screen;
    this.note = "";
    this.sure = "";
    if (this.conn?.connected) ask();
    else {
      this.first = ask;
      this.waiting = "Connecting to the server...";
      this.conn ??= this.connect();
    }
    this.render();
  }

  private connect(): Connection {
    const c = new Connection(serverUrl(), { get: () => { try { return localStorage.getItem(TOKEN); } catch { return null; } }, set: (t) => { try { localStorage.setItem(TOKEN, t); } catch { /* a new guest each time */ } } });
    const on = (c.on = {} as Connection["on"]);
    onOptions(() => c.hide(OPTIONS.noSpectators));
    on.status = (why) => { this.waiting = why ?? ""; this.render(); };
    on.ready = (m) => {
      this.online = m.online;
      this.waiting = m.resume ? "Going back to your game..." : "";
      const ask = this.first;
      this.first = undefined;
      if (!m.resume) ask?.();
      this.render();
    };
    on.no = (why, fatal) => {
      this.note = why;
      this.waiting = "";
      if (fatal) { this.conn = undefined; this.screen = "main"; } else if (this.screen === "spectate") this.conn?.send({ m: "players" });
      this.render();
    };
    on.left = (why) => { this.lobby = undefined; if (this.screen === "lobby") this.screen = "coop"; this.note = why ?? ""; this.render(); };
    on.chars = (m) => { this.mode = m.mode; this.chars = m.list; this.render(); };
    on.rooms = (m) => { this.rooms = m.list; this.render(); };
    on.scores = (m) => { if (m.mode === this.board.mode && m.period === this.board.period) { this.scores = m.list; this.render(); } };
    on.players = (m) => { this.players = m.list; if (this.screen === "spectate") this.render(); };
    on.lobby = (m) => {
      if (this.screen !== "lobby") { this.ready = false; this.screen = "lobby"; }
      this.lobby = m;
      this.waiting = "";
      this.render();
    };
    on.start = (g) => { this.hide(); this.host.online(g, c); };
    return c;
  }

  private openCoop(): void { this.go("coop", () => this.conn!.send({ m: "rooms" })); }
  private openSpectate(): void { this.go("spectate", () => this.conn!.send({ m: "players" })); }
  private watch(id: string): void {
    this.waiting = "Looking for them in the dungeon...";
    this.note = "";
    this.conn!.send({ m: "watch", id });
    this.render();
  }
  private openPublic(mode: Public): void {
    if (this.mode !== mode) this.chars = undefined;
    this.mode = mode;
    this.go(mode, () => this.conn!.send({ m: "chars", mode }));
  }

  private play(what: { id?: string; char?: NewChar }): void {
    this.waiting = "Entering the dungeon...";
    this.note = "";
    this.conn!.send({ m: "play", mode: this.mode, code: this.code.trim() || undefined, ...what });
    this.render();
  }

  // ------------------------------------------------------------------ screens

  private render(): void {
    if (this.root.style.display === "none") return;
    this.picker.remember(this.root);
    const typed = document.activeElement as HTMLInputElement | null, focus = typed?.tagName === "INPUT" && typed.type !== "range" ? { id: typed.id, at: typed.selectionStart } : undefined;
    const body = this.waiting ? `<div class="wait">${esc(this.waiting)}</div><div class="start"><button data-go="main">Cancel</button></div>` : this.draw();
    this.root.innerHTML = `<h1>MEGACRAWL</h1>${this.note ? `<div class="note">${esc(this.note)}</div>` : ""}${body}`;
    this.bind();
    if (!focus) return;
    const el = document.getElementById(focus.id) as HTMLInputElement | null;
    el?.focus();
    if (el && focus.at !== null) el.setSelectionRange(focus.at, focus.at);
  }

  private main(): string {
    const D = DATA.items, c = this.host.cont, n = (x: object) => Object.keys(x).length;
    const counts = `${n(DATA.monsters)} monsters · ${n(DATA.spells)} spells · ${n(D.weapons) + n(D.armour) + n(D.potions) + n(D.scrolls) + n(D.wands) + n(D.jewellery)} item types · ${DATA.unrands.length} unrandarts · ${DATA.vaults.length} vaults`;
    const button = (go: string, text: string) => `<button data-go="${go}">${label(go, text)}</button>`;
    return `<div class="sub">Dungeon Crawl Stone Soup 0.34, in real-time 3D · ${counts}</div>
      ${c ? `<div class="menu"><button id="cont" class="wide">${label("continue", `Continue: ${esc(c.summary.name)} the ${esc(c.summary.title)} <small>level ${c.summary.xl}, ${esc(c.summary.place)}, ${c.summary.hardcore ? "Hardcore" : "Casual"}</small>`)}</button></div>` : ""}
      <div class="menu two">${button("normal", "Single Player Casual")}${button("hardcore", "Single Player Hardcore")}</div>
      <div class="menu four">${button("coop", "PvE Private Co-op")}${button("pve", "PvE Public Co-op")}${button("hcpve", "PvE Co-op Hardcore")}${button("pvp", "PvP Public Hardcore")}</div>
      <div class="menu four">${button("spectate", "Spectate")}${button("replays", "Replays")}${button("scores", "Leaderboards")}${button("options", "Options")}${button("help", "Help")}</div>
      ${victories().length ? `<div class="menu">${button("victories", `Victories <small>${victories().length} won ${DESKTOP ? "on this computer" : "in this browser"}</small>`)}</div>` : ""}
      ${DESKTOP ? `<div class="menu"><button id="quit">Quit</button></div>` : ""}
      <div class="foot"><a class="discord" href="${DISCORD}" target="_blank" rel="noopener" title="Talk with the other players on Discord">${DISCORD_ICON}<span>Join us on Discord</span></a></div>
      <div class="foot">Version ${esc(BUILD.version)}${BUILD.commit ? ` <span class="dim">(${esc(BUILD.commit)}${BUILD.date ? `, ${esc(BUILD.date)}` : ""})</span>` : ""} · <a data-go="changes">What's new</a> · <a data-go="credits">Credits</a>${stones().length ? ` · <a data-go="graves">Graveyard</a>` : ""} · <a data-go="terms">Terms of Service</a></div>`;
  }

  /** A line of the change log: what is marked ||like this|| is covered until it is clicked. */
  private change(s: string): string {
    return s.split(/\|\|(.+?)\|\|/).map((t, i) => (i % 2 ? `<span class="spoiler" role="button" tabindex="0" title="Spoiler: click to show or hide">${esc(t)}</span>` : esc(t))).join("");
  }
  /** Every change, newest first, from git. */
  private changes(): string {
    const log = BUILD.log.map((c) => `<div class="change"><div><span class="dim">${esc(c.d)}</span> <b>${this.change(c.s)}</b></div>${c.b.length ? `<ul>${c.b.map((x) => `<li>${this.change(x)}</li>`).join("")}</ul>` : ""}</div>`).join("");
    return `<div class="sub">What's new · version ${esc(BUILD.version)}</div>
      <label class="spoilers"><input type="checkbox" id="spoilers"${OPTIONS.spoilers ? " checked" : ""}> Show all spoilers <span class="dim">(or click a covered part to see just that)</span></label>
      <div class="box changes${OPTIONS.spoilers ? " bare" : ""}">${log || `<div class="dim">This build was made without its history.</div>`}</div>
      <div class="start"><button data-go="main">Back</button></div>`;
  }

  private sounds = "";
  private credits(): string {
    if (!this.sounds) void fetch("./audio/CREDITS.txt").then((r) => (r.ok ? r.text() : "")).then((t) => { this.sounds = t || " "; if (this.screen === "credits") this.render(); }).catch(() => {});
    const links = (s: string) => esc(s).replace(/https?:\/\/[^\s)]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
    return `<div class="sub">Credits</div>
      <div class="box"><div class="text">${links(notice.trim().split(/\n\n/).map((p) => p.replace(/\n(?!\* )\s*/g, " ")).join("\n\n"))}</div></div>
      <div class="box"><div class="text">${this.sounds.trim() ? links(this.sounds.trim()) : "The sounds' credits are loading..."}</div></div>
      <div class="box"><div class="text">The source of MegaCrawl: <a href="https://github.com/jdaul2/MegaCrawl" target="_blank" rel="noopener">https://github.com/jdaul2/MegaCrawl</a>. It is free software under the GNU General Public License, version 2 or later.</div></div>
      <div class="start"><button data-go="main">Back</button></div>`;
  }

  private terms(): string {
    return `<div class="sub">Terms of Service</div>
      <div class="box terms"><div class="text"><b>By playing MegaCrawl, and above all by playing it online, you agree to these terms.</b>

<b>The game</b>
MegaCrawl is free software, given to you as it is, without any warranty, under the GNU General Public License (version 2 or later). You may copy it, change it and pass it on under that licence. Nobody who made it is liable for any harm that comes from using it.

<b>The online server is not guaranteed</b>
The online modes (Private Co-op, Public Co-op, PvP, Spectate) run on a server kept up by the people who make the game, for free and as well as they can. It may be slow, unavailable, or shut down at any time, for a while or for good, with or without warning. Rooms, characters, scores, leaderboards and anything else kept on it can be reset, changed or lost at any time, for instance when the game is updated. Nothing you have online is promised to last, and none of it has any money value. The single-player modes don't need the server, and are kept in your own browser.

<b>How you behave</b>
Be decent to the others. Don't harass, threaten or abuse anybody, in writing, by voice or in your character's name. Don't cheat, break or overload the server, or play with others' accounts. Whoever does may be muted, removed, or kept off the server, and their characters deleted, as the people who run it see fit.

<b>What is shared, and kept</b>
What you write in the chat, and what you say while your microphone is on, goes to the other players who can hear you; spectators see what you see, and the menus you open, unless you turn spectators off in the options. The server keeps your characters, rooms and scores, under a token kept in your browser instead of an account. It keeps no password, e-mail address or real name; please don't give a real name as your character's. Speech recognition, if you choose the online service in the options, is done by your browser's maker, under their own terms.

<b>Other servers</b>
In the options you can choose to play on a server somebody else runs. That is up to you and them: these terms only speak for the game's own server.

<b>Changes</b>
These terms may change as the game does; the newest are always the ones here. If you don't agree with them, don't play online.</div></div>
      <div class="start"><button data-go="main">Back</button></div>`;
  }

  private solo(): string {
    const about = this.hardcore ? "Death is permanent." : "When you die, you drop your gold and everything you don't have equipped, and wake on the first floor.";
    return `<div class="sub">Single Player ${this.hardcore ? "Hardcore" : "Casual"}. ${about}${this.host.cont ? " <b>Starting a new character replaces your saved game.</b>" : ""}</div>
      ${this.picker.html(`<button id="go">Enter the Dungeon</button><button data-go="main">Back</button>`)}`;
  }

  private coop(): string {
    const rooms = this.rooms?.length ? `<table class="list">${this.rooms.map((r) => `<tr><td class="code">${r.code}</td><td>${esc(r.members.join(", "))}</td><td class="dim">${r.hardcore ? "Hardcore" : "Casual"} · ${esc(r.place)} · ${ago(r.played)}</td>
      <td><button data-enter="${r.code}">Continue</button> <button data-del="${r.code}">${this.sure === r.code ? "Really leave for good?" : "Leave for good"}</button></td></tr>`).join("")}</table>` : `<div class="dim">${this.rooms ? "You have no rooms yet." : "..."}</div>`;
    return `<div class="sub">PvE Private Co-op: up to four friends, or bots, in a dungeon of their own. Nobody can hurt each other.</div>
      <div class="box"><h3>Start a new room</h3><div class="start"><button data-create="0">Casual</button><button data-create="1">Hardcore</button><span class="dim">In Hardcore the dead start over at level 1, and it ends when all are dead.</span></div></div>
      <div class="box"><h3>Join a room</h3><div class="start"><input id="code" maxlength="8" placeholder="Room code" value="${esc(this.code)}" autocomplete="off"><button id="join">Join</button></div></div>
      <div class="box"><h3>Your rooms</h3>${rooms}</div>
      <div class="start"><button data-go="main">Back</button></div>`;
  }

  private lobbyHtml(l: Lobby): string {
    const seats = l.seats.map((s) => `<tr><td>${esc(s.name || "...")}${s.you ? " (you)" : ""}${s.host ? ' <span class="dim">host</span>' : ""}${s.bot ? ' <span class="dim">bot</span>' : ""}</td><td class="dim">${esc(s.title ?? "choosing a character")}</td><td>${!s.online ? '<span class="dim">not here</span>' : l.started && s.ready ? "playing" : s.ready ? '<span class="rec">ready</span>' : "not ready"}${s.bot ? ` <button data-dropbot="${esc(s.bot)}">Remove</button>` : ""}</td></tr>`).join("");
    const host = l.seats.find((s) => s.you)?.host, all = l.seats.every((s) => s.ready);
    const go = this.ready ? `<button id="unready">Change character</button>` : `<button id="ready">${l.started ? "Join the others" : "Ready"}</button>`;
    const begin = host && !l.started ? `<button id="begin"${all ? "" : " disabled"}>Start the game</button>` : "";
    return `<div class="sub">Room code <b class="code big">${l.code}</b> <button id="copy">Copy</button> ${l.hardcore ? "Hardcore" : "Casual"}. ${l.started ? "The others are already in the dungeon." : "Give the code to your friends. The game starts when everybody is ready."}</div>
      <div class="box"><table class="list">${seats}</table>${l.started ? "" : `<div class="start"><button id="addbot" style="white-space: nowrap"${l.seats.length >= 4 ? " disabled" : ""}>Add a bot</button><span class="dim">Played by the computer, with a character at random. You can also add one later, in the party screen (P).</span></div>`}</div>
      ${this.ready ? `<div class="start">${go}${begin}<button data-go="leave">Leave</button></div>${host ? "" : `<div class="dim">Waiting for the host to start the game.</div>`}` : this.picker.html(`${go}${begin}<button data-go="leave">Leave</button>`)}`;
  }

  private public(): string {
    const m = MODES[this.mode], now = this.online?.[this.mode] ?? 0;
    const list = this.chars?.length ? `<table class="list">${this.chars.map((c) => `<tr><td>${esc(c.name)}</td><td class="dim">level ${c.xl} ${esc(c.title)} · ${esc(c.place)} · ${ago(c.played)}</td>
      <td><button data-play="${c.id}">Play</button> <button data-del="${c.id}">${this.sure === c.id ? "Really delete?" : "Delete"}</button></td></tr>`).join("")}</table>` : `<div class="dim">${this.chars ? "You have no characters here yet." : "..."}</div>`;
    return `<div class="sub">${m.title}. ${m.about}<br>${now ? `${now} ${now === 1 ? "player is" : "players are"} in there now.` : "Nobody is in there at the moment."}</div>
      <div class="box"><h3>Your characters</h3>${list}</div>
      <div class="start"><button data-go="new">New character</button><input id="code" maxlength="8" placeholder="Invite code (optional)" value="${esc(this.code)}" autocomplete="off">${isRanked(this.mode) ? `<button data-go="scores">Leaderboard</button>` : ""}<button data-go="main">Back</button></div>
      <div class="dim">Without a code you join the fullest room with a free place. Online characters are kept apart from single player, and can be played in any room of this kind.</div>`;
  }

  private newChar(): string {
    return `<div class="sub">${MODES[this.mode].title}: a new character</div>${this.picker.html(`<button id="go">Enter the Dungeon</button><button data-go="${this.mode}">Back</button>`)}`;
  }

  private scoreList(): string {
    const { mode, period, back } = this.board, pvp = mode === "pvp";
    const rows = (this.scores ?? []).map((s) => `<tr class="${s.you ? "you" : ""}"><td>${s.rank}</td><td>${esc(s.name)}</td><td class="dim">${esc(s.title)}</td><td>${s.xl}</td><td>${s.depth}</td><td>${s.runes}</td>${pvp ? `<td>${s.kills}</td>` : ""}<td><b>${s.points}</b></td><td class="dim">${s.alive ? "alive" : ""}</td></tr>`).join("");
    const tab = (attr: string, v: string, text: string, on: boolean) => `<button ${attr}="${v}"${on ? ' class="on"' : ""}>${text}</button>`;
    return `<div class="sub">Leaderboards</div>
      <div class="tabs">${RANKED.map((m) => tab("data-board", m, MODE_NAMES[m], m === mode)).join("")}</div>
      <div class="tabs">${PERIODS.map((p) => tab("data-period", p, PERIOD_NAMES[p], p === period)).join("")}</div>
      <div class="box"><table class="list scores"><tr class="dim"><td></td><td>Name</td><td></td><td>Level</td><td>Deepest</td><td>Runes</td>${pvp ? "<td>Players killed</td>" : ""}<td>Score</td><td></td></tr>${rows || `<tr><td colspan="9" class="dim">${this.scores ? "Nobody yet." : "..."}</td></tr>`}</table></div>
      <div class="info">${pvp ? "Points come from experience, depth, runes (1000 each), escaping with the Orb (5000) and killing other players, more for strong ones. Killing the same player again is worth a quarter of the time before."
        : "Points come from experience, depth, runes (1000 each) and escaping with the Orb (5000)."} A week begins on Monday and a day at midnight, in UTC; the top ${50} of each are shown.</div>
      <div class="start"><button data-go="${back}">Back</button></div>`;
  }

  private openBoard(mode: Ranked, period: Period, back = this.board.back): void {
    this.board = { mode, period, back };
    this.scores = undefined;
    this.go("scores", () => this.conn!.send({ m: "scores", mode, period }));
  }

  private playerList(): string {
    const rows = (this.players ?? []).map((p) => `<tr><td>${esc(p.name)}</td><td class="dim">${esc(p.title)}</td><td>${p.xl}</td><td>${esc(p.place)}</td><td class="dim">${KINDS[p.mode]}${p.mode === "coop" && p.hardcore ? " (Hardcore)" : ""}${p.room ? ` · room ${esc(p.room)}` : ""}</td><td>${p.watched || ""}</td>
      <td><button data-watch="${esc(p.id)}">Spectate</button></td></tr>`).join("");
    return `<div class="sub">Spectate: see the dungeon through the eyes of somebody who is playing online.</div>
      <div class="box"><table class="list players"><tr class="dim"><td>Player</td><td>Character</td><td>Level</td><td>Floor</td><td>Server</td><td>Spectators</td><td></td></tr>
      ${rows || `<tr><td colspan="7" class="dim">${this.players ? "Nobody who can be watched is playing at the moment." : "..."}</td></tr>`}</table></div>
      <div class="dim">Players can turn this off for themselves in the options. They see how many are watching them.</div>
      <div class="start"><button data-go="main">Back</button></div>`;
  }

  private replayList(): string {
    const busy = (id: string, label: string) => (this.sharing === id ? " disabled" : "") + (this.sharing === id ? ` title="${label}"` : "");
    const share = (d: DemoRecord) => d.size > SHARE_MOST
      ? `<button disabled title="Over ${SHARE_MOST / 1024 / 1024} MB: too big to send. A shorter recording, or a part of it made into a video, can be shared instead.">Upload</button>`
      : `<button data-share="${esc(d.id)}"${busy(d.id, "Sending...")}>${this.sharing === d.id ? "Sending..." : d.link ? "Upload again" : "Upload"}</button>`;
    const del = (d: DemoRecord) => `<button data-demodel="${esc(d.id)}">${this.sure === d.id ? "Really delete?" : "Delete"}</button>`;
    const link = (d: DemoRecord) => d.link ? ` <button data-copylink="${esc(d.link)}" title="${esc(d.link)}">Copy link</button>` : "";
    const rows = (this.demos ?? []).map((d) => `<tr><td>${esc(d.title)}</td><td>${timeText(d.secs)}</td><td class="dim">${sizeText(d.size)} · ${ago(d.made)}</td>
      <td><button data-replay="${esc(d.id)}">Watch</button> <button data-mp4="${esc(d.id)}">MP4</button> <button data-demofile="${esc(d.id)}">Save file</button> ${share(d)}${link(d)} ${del(d)}</td></tr>`).join("");
    const autos = (this.autos ?? []).map((d) => `<tr><td>${esc(d.title)}${d.open ? ` <span class="dim">(cut short)</span>` : ""}</td><td>${timeText(d.secs)}</td><td class="dim">${sizeText(d.size)} · ${ago(d.made)}</td>
      <td><button data-replay="${esc(d.id)}">Watch</button> <button data-mp4="${esc(d.id)}">MP4</button> <button data-keepauto="${esc(d.id)}" title="Keep it for good, with your other recordings">Keep</button> <button data-demofile="${esc(d.id)}">Save file</button> ${share(d)}${link(d)} ${del(d)}</td></tr>`).join("");
    return `<div class="sub">Replays: watch your games again, as you saw them.</div>
      ${this.mp4JobHtml()}
      ${this.shared ? `<div class="box sharedbox"><h3>Link to ${esc(this.shared.title)}</h3><div class="start"><input id="sharelink" readonly value="${esc(this.shared.link)}"><button id="copyshared">Copy</button><button id="closeshared">OK</button></div>
        <div class="dim">Anybody with this link can watch the recording: paste it under Replays, or open it in a browser. The server keeps recordings only until it needs the room, the oldest going first, so keep your own copy too.</div></div>` : ""}
      <div class="box"><h3>Your recordings</h3><table class="list replays">${rows || `<tr><td class="dim">${this.demos ? "No recordings are kept in this browser yet." : "..."}</td></tr>`}</table>
        <div class="start"><button id="opendemo">Open a .dem file...</button><span class="dim">They stay until you delete them; each is also saved as a .dem file when it is made.</span></div>
        <div class="start fetchrow"><input id="fetchlink" placeholder="Paste a link to a shared recording, or its code" value="${esc(this.fetchText)}" autocomplete="off" spellcheck="false"><button id="fetchshared"${this.sharing === "fetch" ? " disabled" : ""}>${this.sharing === "fetch" ? "Fetching..." : "Get it"}</button></div></div>
      <div class="box"><h3>Your latest runs <small class="dim">(recorded by themselves)</small></h3>${OPTIONS.autoRecord || autos ? "" : `<div class="dim">Turned off in the Options.</div>`}<table class="list replays">${autos || `<tr><td class="dim">${this.autos ? "None yet: each game you play here is recorded until it ends or you leave it." : "..."}</td></tr>`}</table>
        <div class="dim">The last three are kept, then make way for newer ones. <b>Keep</b> one to have it for good. They can be turned off in the Options.</div></div>
      <div class="box"><h3>Sharing</h3><div class="text"><b>Upload</b> sends a recording of up to ${SHARE_MOST / 1024 / 1024} MB to the game's server and gives you a link to it, to show a bug or a good run to others. Whoever has the link can paste it above to watch it; it is then kept on their computer for good.
The server keeps what is sent only until it needs the room, the oldest going first.</div></div>
      <div class="box"><h3>How to record</h3><div class="text">In a single-player game, press Enter to open the chat and type <b>/record</b>. A red REC and the time show at the top while it records what you see and do: the fights, the menus you open, the sounds and the messages.
Type <b>/stop</b> to end it. It is kept here and saved as a .dem file, which you can give to others to open here. Going to the main menu also stops it and keeps it. It stops by itself when its file reaches the size set in the Options (100 MB to begin with; a minute usually takes well under one).
<b>/replay</b> in a game lists your recordings too; your game is saved first.</div></div>
      <div class="box"><h3>Making a video</h3><div class="text"><b>MP4</b> beside a recording, or <b>/mp4</b> in a game, makes a video of it: choose the size, the sound, and from when to when. You can stay on this screen meanwhile. With the game's sound it plays the stretch again as it was, so it takes as long as the stretch does; keep the game's window in front, or the browser slows it down. Without sound it is made as fast as your computer can draw it. The video shows the dungeon as you saw it, without the panels around it (health, the log, the map).</div></div>
      <div class="box"><h3>While watching</h3><div class="text"><b>Space</b> pauses, and shows the time track: drag it to go to any moment, or click a mark to see what happened there: stairs taken, artefacts found, named monsters killed, runes, the Orb of Zot, and death.
<b>✂ Clip</b> on the time track marks out a stretch, between two handles you drag or times you write in, and makes a video of just that.
<b>⏵ Play from here</b> leaves the replay and plays the game on from that moment (from the nearest moment kept before it: one every half minute, and one on arriving on each floor). It takes the place of your saved game, and counts as a game where cheats were used.
It plays at a quarter of the speed up to four times it: the buttons on the track, or <b>[</b> and <b>]</b>. <b>←</b> and <b>→</b> go five seconds back or on. <b>Esc</b> opens the menu, from where you go back to the main menu.</div></div>
      <div class="start"><button data-go="main">Back</button></div>
`;
  }

  /** The video being made, or the last one made: how far along, or how it went. */
  private mp4JobHtml(): string {
    const j = mp4Job();
    if (!j) return "";
    j.onChange = () => this.mp4Changed();
    const pct = Math.round(j.progress * 100);
    const what = { preparing: "Getting ready", recording: `${pct}%`, saving: "Saving", done: `Saved as ${esc(j.note)}`, failed: `It couldn't be made: ${esc(j.note)}`, cancelled: "Cancelled" }[j.state];
    return `<div class="box mp4job"><h3>Video: ${esc(j.title || "...")} <span class="dim">${timeText(j.s.from)} to ${timeText(j.s.to)}, ${j.s.height}p</span></h3>
      <div class="start"><div class="mp4bar"><div style="width:${j.state === "done" ? 100 : pct}%"></div></div><span class="mp4what">${what}</span>${j.busy ? `<button id="mp4cancel">Cancel</button>` : `<button id="mp4clear">OK</button>`}</div></div>`;
  }

  /** Only the bar moves while it records; the screen is drawn again when it is over. */
  private mp4Changed(): void {
    if (this.screen !== "replays" || this.root.style.display === "none") return;
    const j = mp4Job(), box = this.root.querySelector(".mp4job");
    if (!j || !box || j.state !== "recording") { this.render(); return; }
    const pct = Math.round(j.progress * 100);
    box.querySelector<HTMLElement>(".mp4bar > div")!.style.width = `${pct}%`;
    box.querySelector(".mp4what")!.textContent = `${pct}%`;
  }

  /** The box for a video of this recording (ui/mp4form.ts), from its start to its end. */
  private openMp4(id?: string): void {
    if (!Mp4Form.show({ demos: [...(this.demos ?? []), ...(this.autos ?? [])], id, onStart: () => this.render() })) {
      this.note = "There is no recording to make a video of yet. /record in a single-player game makes one.";
      this.render();
    }
  }

  private openReplays(mp4 = false): void {
    this.screen = "replays";
    this.demos = this.autos = undefined;
    void Promise.all([listDemos().catch(() => []), listDemos("auto").catch(() => [])]).then(([d, a]) => { this.demos = d; this.autos = a; }).then(() => {
      if (this.screen !== "replays") return;
      if (mp4) this.openMp4();
      else this.render();
    });
  }

  /** Opened by a link to a shared recording (net/share.ts): the Replays screen, fetching it. */
  private linked(): boolean {
    let code: string | undefined;
    try { code = shareCode(new URLSearchParams(location.search).get("replay") ?? ""); } catch { /* none */ }
    if (!code) return false;
    try { history.replaceState(null, "", location.pathname); } catch { /* it stays in the address */ }
    this.fetchText = code;
    this.openReplays();
    void this.fetchLink();
    return true;
  }

  private async fetchLink(): Promise<void> {
    if (this.sharing) return;
    this.sharing = "fetch";
    this.render();
    try {
      const d = await fetchShared(this.fetchText);
      this.fetchText = "";
      this.note = `Fetched "${d.title}" (${timeText(d.secs)}). It is kept here with your recordings.`;
    } catch (e) {
      this.note = `The recording couldn't be fetched: ${e instanceof Error ? e.message : e}`;
    } finally {
      this.sharing = "";
      this.openReplays();
    }
  }

  private async share(id: string): Promise<void> {
    if (this.sharing) return;
    this.sharing = id;
    this.render();
    try {
      const d = await getDemo(id);
      if (!d) throw new Error("it is no longer kept here");
      this.shared = { title: d.title, link: await shareDemo(d) };
    } catch (e) {
      this.note = `The recording couldn't be sent: ${e instanceof Error ? e.message : e}`;
    } finally {
      this.sharing = "";
      this.openReplays();
    }
  }

  private optionList(): string { return `<div class="sub">Options</div><div class="box">${optionsHtml()}</div><div class="start"><button data-go="main">Back</button></div>`; }

  private helpText(): string {
    const keys = [["WASD", "move"], ["Mouse", "look (click the picture first)"], ["Left click", "attack"], ["1-9, 0", "action bar: spells, abilities, potions, scrolls"], ["Wheel, right click", "choose and use a slot of the action bar"], ["Shift", "explore by itself"], ["> <", "travel to the stairs, or take them"],
      ["E", "stairs, doors, chests, altars, shops, fountains, the item you look at"], ["F", "throw or shoot"], ["R", "rest"], ["I", "inventory"], ["Z", "spells and abilities"], ["M", "skills"], ["C", "character"], ["Alt", "large map"], ["P", "party, and the mercenaries you hire"], ["Enter", "write to the others, or the name of a spell to cast it"], ["V", "hold to speak, also to cast a spell by its name"], ["Esc", "options, main menu"], ["F1", "all keys"]];
    return `<div class="sub">Find runes in the branches of the dungeon, take the Orb of Zot from its depths, and carry it out alive.</div>
      <div class="box"><table class="list keys">${keys.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("")}</table></div>
      <div class="box"><h3>Playing with others</h3><div class="text">Time never stops and never runs faster. To rest you sit down (R): you recover ten times as fast, but whoever attacks you then finds you helpless. You can't rest within five seconds of a fight.
Everybody near a kill gets its full experience; things belong to whoever picks them up first.
P shows the others: follow somebody who is near, or teleport to them if you aren't fighting.
<b>Private Co-op:</b> exploring by itself (Shift) starts when everybody has agreed, and all follow whoever asked first, until somebody moves. You can add bots, before the game or during it (P); they always agree.
<b>PvP:</b> up to level 1 nobody can harm you. In a party you share experience, but your blows still hurt each other. Teleporting takes ten seconds, and both have to keep still. Who leaves stays in the dungeon for another half minute.</div></div>
      <div class="start"><button data-go="main">Back</button></div>`;
  }

  private draw(): string {
    switch (this.screen) {
      case "main": return this.main();
      case "solo": return this.solo();
      case "coop": return this.coop();
      case "lobby": return this.lobby ? this.lobbyHtml(this.lobby) : this.coop();
      case "pve": case "hcpve": case "pvp": return this.public();
      case "new": return this.newChar();
      case "scores": return this.scoreList();
      case "spectate": return this.playerList();
      case "replays": return this.replayList();
      case "options": return this.optionList();
      case "help": return this.helpText();
      case "changes": return this.changes();
      case "credits": return this.credits();
      case "terms": return this.terms();
      case "graves": return graveyardHtml(this.note);
      case "victories": return victoriesHtml(this.winOpen);
    }
  }

  // ------------------------------------------------------------------ clicks

  private bind(): void {
    const R = this.root, on = (sel: string, fn: (el: HTMLElement) => void) => R.querySelectorAll<HTMLElement>(sel).forEach((el) => (el.onclick = () => fn(el)));
    this.picker.bind(R);
    bindOptions(R);
    on("[data-go]", (el) => this.goTo(el.dataset.go!));
    on("[data-win]", (el) => { this.winOpen = Number(el.dataset.win); this.render(); });
    on("[data-winsave]", (el) => { const v = victories()[Number(el.dataset.winsave)]; if (v) saveCard(v); });
    if (this.screen === "victories") { const v = victories()[this.winOpen]; if (v) mountCard(R.querySelector(".wincard-at"), v); }
    on("#quit", () => DESKTOP?.quit());
    on("#cont", () => { this.hide(); this.host.cont!.onContinue(); });
    on("#go", () => {
      const c = this.picker.choice;
      if (this.screen === "solo") { this.hide(); this.host.solo(c, this.hardcore); } else this.play({ char: c });
    });
    on("[data-create]", (el) => this.conn?.send({ m: "create", hardcore: el.dataset.create === "1" }));
    on("[data-enter]", (el) => this.conn?.send({ m: "enter", code: el.dataset.enter! }));
    on("#join", () => { if (this.code.trim()) this.conn?.send({ m: "enter", code: this.code }); });
    on("#ready", () => { this.conn?.send({ m: "pick", char: this.picker.choice }); this.conn?.send({ m: "ready", on: true }); this.ready = true; this.render(); });
    on("#unready", () => { this.conn?.send({ m: "ready", on: false }); this.ready = false; this.render(); });
    on("#begin", () => this.conn?.send({ m: "begin" }));
    on("#addbot", () => this.conn?.send({ m: "addbot" }));
    on("[data-dropbot]", (el) => this.conn?.send({ m: "dropbot", id: el.dataset.dropbot! }));
    on("#copy", () => void navigator.clipboard?.writeText(this.lobby?.code ?? ""));
    on("[data-watch]", (el) => this.watch(el.dataset.watch!));
    on("[data-replay]", (el) => { this.hide(); this.host.replay(el.dataset.replay!); });
    on("[data-demofile]", (el) => void downloadDemo(el.dataset.demofile!).catch((e) => { this.note = `It couldn't be saved: ${e instanceof Error ? e.message : e}`; this.render(); }));
    on("[data-share]", (el) => void this.share(el.dataset.share!));
    on("[data-keepauto]", (el) => void keepAuto(el.dataset.keepauto!).then((d) => { this.note = `"${d.title}" is kept for good.`; }, (e) => { this.note = `It couldn't be kept: ${e instanceof Error ? e.message : e}`; }).finally(() => this.openReplays()));
    on("[data-copylink]", (el) => void navigator.clipboard?.writeText(el.dataset.copylink!).then(() => { el.textContent = "Copied"; }));
    on("#copyshared", (el) => { const i = R.querySelector<HTMLInputElement>("#sharelink"); i?.select(); void navigator.clipboard?.writeText(i?.value ?? "").then(() => { el.textContent = "Copied"; }); });
    on("#closeshared", () => { this.shared = undefined; this.render(); });
    on("#fetchshared", () => void this.fetchLink());
    const fl = R.querySelector<HTMLInputElement>("#fetchlink");
    if (fl) { fl.oninput = () => { this.fetchText = fl.value; }; fl.onkeydown = (e) => { if (e.key === "Enter") void this.fetchLink(); }; }
    on("[data-demodel]", (el) => {
      const id = el.dataset.demodel!;
      if (this.sure !== id) { this.sure = id; this.render(); return; }
      this.sure = "";
      void deleteDemo(id).finally(() => this.openReplays());
    });
    on("[data-mp4]", (el) => this.openMp4(el.dataset.mp4));
    on("#mp4cancel", () => mp4Job()?.cancel());
    on("#mp4clear", () => { const j = mp4Job(); if (j) j.onChange = undefined; clearMp4(); this.render(); });
    on("#opendemo", () => openFile((d) => { this.hide(); this.host.replay(d.id); }, (why) => { this.note = why; this.render(); }));
    on("[data-play]", (el) => this.play({ id: el.dataset.play! }));
    on("[data-board]", (el) => this.openBoard(el.dataset.board as Ranked, this.board.period));
    on("[data-period]", (el) => this.openBoard(this.board.mode, el.dataset.period as Period));
    on("[data-del]", (el) => {
      const id = el.dataset.del!;
      if (this.sure !== id) { this.sure = id; this.render(); return; }
      this.sure = "";
      this.conn?.send({ m: "delete", id });
      this.conn?.send(this.screen === "coop" ? { m: "rooms" } : { m: "chars", mode: this.mode });
    });
    on(".spoiler", (el) => el.classList.toggle("shown"));
    R.querySelectorAll<HTMLElement>(".spoiler").forEach((el) => (el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); } }));
    const all = R.querySelector<HTMLInputElement>("#spoilers");
    if (all) all.onchange = () => {
      setOption("spoilers", all.checked);
      // Off covers everything again, also what was uncovered one by one.
      R.querySelectorAll(".spoiler.shown").forEach((el) => el.classList.remove("shown"));
      R.querySelector(".changes")?.classList.toggle("bare", all.checked);
    };
    const word = R.querySelector<HTMLInputElement>("#graveword");
    const speakIt = () => {
      if (!word) return;
      this.note = speak(word.value) ? "The earth shifts under the stones. A new background can be chosen: the Gravedigger." : "Nothing stirs.";
      if (graveOpen()) { this.picker = new CharPicker(); this.picker.onChange = () => this.render(); }
      this.render();
    };
    on("#speak", speakIt);
    if (word) word.onkeydown = (e) => { if (e.key === "Enter") speakIt(); };
    const code = R.querySelector<HTMLInputElement>("#code");
    if (code) {
      code.oninput = () => { this.code = code.value = code.value.toUpperCase(); };
      code.onkeydown = (e) => { if (e.key === "Enter" && this.screen === "coop") R.querySelector<HTMLElement>("#join")?.click(); };
    }
  }

  private goTo(where: string): void {
    this.note = this.waiting = this.sure = "";
    this.first = undefined;
    switch (where) {
      case "normal": case "hardcore": this.hardcore = where === "hardcore"; this.screen = "solo"; break;
      case "coop": this.openCoop(); return;
      case "pve": case "hcpve": case "pvp": this.openPublic(where); return;
      case "leave": this.conn?.quit(); this.lobby = undefined; this.openCoop(); return;
      case "spectate": this.openSpectate(); return;
      case "replays": this.openReplays(); break;
      case "victories": this.winOpen = 0; this.screen = "victories"; break;
      case "scores": {
        const from = this.screen;
        this.openBoard(isRanked(from) ? from : this.board.mode, "all", isRanked(from) ? from : "main");
        return;
      }
      case "main": if (!this.conn?.connected) { this.conn?.close(); this.conn = undefined; } this.screen = "main"; break;
      default: this.screen = where as Screen;
    }
    this.render();
  }
}
