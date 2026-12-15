// Talking to the others: the line you type in, writing above their heads as if scribbled into the air, and who is speaking.
import { Acoustics, hushed } from "../audio/acoustics";
import { voiceOf } from "../audio/pitch";
import { TALKER } from "../audio/talker";
import { Listener, type Recognise } from "../audio/recognise";
import { Microphone, type Speak, Voices, canHear } from "../audio/voice";
import type { Level } from "../dungeon/level";
import { hasStatus } from "../game/actor";
import { command } from "../game/cheats";
import { act } from "../game/commands";
import type { Game, SfxEvent } from "../game/game";
import { type Power, incantation, powersOf } from "../game/incant";
import type { Monster } from "../game/monster";
import { talkTo } from "../game/talk";
import type { Connection } from "../net/client";
import { NetGame } from "../net/mirror";
import { type Feeling, feelingOf, mouthing } from "../net/mood";
import { CHAT_MAX, unpackVoice } from "../net/speech";
import type { Renderer } from "../render/renderer";
import { OPTIONS, onOptions, setOption } from "./options";

const SVG = "http://www.w3.org/2000/svg";
/** How far up the name above a head reaches. */
const NAME = 0.62;
/** Drawings of the same line that take turns, so that it trembles. */
const DRAWINGS = 4, TREMBLE_MS = 130;
/** A spell that has been called waits for so long until the last blow is done. */
const PATIENCE_MS = 1500;
/** How long the question stands whether speech may be recognised online. */
const ASK_MS = 20_000;
/** How long what has been understood stays above the action bar. */
const CAPTION_MS = 3500;

export interface ChatHost {
  /** Somebody else has written something. */
  heard(): void;
  /** You begin to type, or have finished. */
  typing(on: boolean): void;
  /** A spell is about to be cast by its name. Not if there is something in the way. */
  mayCast(): boolean;
}

export class Chat {
  private box = document.getElementById("chat") as HTMLInputElement;
  private root = document.getElementById("scribbles")!;
  private list = document.getElementById("voices")!;
  private caption = document.getElementById("understood")!;
  private captionUntil = 0;
  private captionOf = 0;
  private bubbles = new Map<number, { el: HTMLElement; until: number; from: number; text: string; feeling: Feeling; spoken: boolean; m?: Monster }>();
  private waves = new Map<number, HTMLElement>();
  private muted = new Set<number>();
  private mic: Microphone;
  private words = new Listener();
  /** Utterances that have already been answered with a spell. */
  private answered = new Set<number>();
  private called?: { p: Power; until: number; aloud: boolean };
  private voices = new Voices();
  /** Your own voice, if you want to hear it, and how it sounds where you are. */
  private own = new Voices();
  private ownWay?: { at: number; level: Level; w: ReturnType<Acoustics["to"]> };
  private shown = "";
  private checkAt = 0;
  private askUntil = 0;
  private asked = false;

  /** Without `conn` nobody else is there, and all there is to say are spells. */
  constructor(private game: Game, private conn: Connection | undefined, private renderer: Renderer, private host: ChatHost) {
    this.mic = new Microphone(conn && ((d) => conn.sendVoice(d)), voiceOf(game.player.species.id));
    this.mic.onNote = this.words.onNote = (t, bad) => game.msg(t, bad ? "lightred" : "yellow");
    this.mic.onSpeech = (track) => { if (track) this.words.begin(track); else this.words.end(); };
    this.words.hints = () => powersOf(game.player).map((p) => p.name);
    this.words.onWords = (said, final, n) => {
      if (!said.length) { if (n > this.captionOf && OPTIONS.voiceSpeak === "hold") this.understood("Nothing understood", "none", n); return; }
      if (conn) this.mic.meant(feelingOf(said[0]));
      if (this.answered.has(n)) return;
      this.understood(`\u201c${said[0]}\u201d`, final ? "" : "unfinished", n);
      // While they are still speaking only what it most likely is counts.
      for (const s of final ? said : said.slice(0, 1)) if (this.call(s, !final, true)) { this.answered.add(n); conn?.send({ m: "words", text: said[0] }); this.understood(`\u201c${said[0]}\u201d \u2192 ${this.called!.p.name}`, "spell", n); return; }
      if (!final) return;
      if (conn) conn.send({ m: "words", text: said[0] });
      else talkTo(game, said[0]);
    };
    onOptions(() => {
      this.words.set(OPTIONS.incant === "local" || OPTIONS.incant === "online" ? OPTIONS.incant as Recognise : "off");
      // Alone, the microphone is never on by itself.
      this.mic.set(conn || OPTIONS.voiceSpeak === "off" ? OPTIONS.voiceSpeak as Speak : "hold");
      conn?.listen(OPTIONS.voiceHear && canHear());
      if (!OPTIONS.voiceHear) this.voices.silence();
      this.mic.back = OPTIONS.voiceEcho && canHear() ? (pieces, f) => this.hearMyself(pieces, f) : undefined;
      if (!OPTIONS.voiceEcho) this.own.silence();
    });
    this.box.maxLength = CHAT_MAX;
    // The game's own keys stay out of it.
    for (const k of ["keydown", "keyup"] as const) this.box.addEventListener(k, (e) => e.stopPropagation());
    this.box.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        const text = this.box.value.trim();
        this.close();
        if (!text) return;
        // Commands and cheats, alone and in your own world only.
        if (text.startsWith("/")) {
          if (conn || game instanceof NetGame) game.msg("Commands only work in single player.", "lightred");
          else command(game, text);
          return;
        }
        if (conn) conn.send({ m: "chat", text });
        else { this.say(game.player.uid, game.player.playerName, text); talkTo(game, text); }
        if (OPTIONS.incant !== "off") this.call(text, false, false);
      } else if (e.key === "Escape") this.close();
      else if (e.key === "Tab") e.preventDefault();
    });
    // A click into the game: what you have written is kept for the next time.
    this.box.addEventListener("blur", () => { this.box.classList.add("hidden"); host.typing(false); });
    if (!conn) this.box.placeholder = "Say something to whoever is near, or the name of a spell; /? for commands (Enter: say it, Esc: cancel)";
    window.addEventListener("blur", () => this.mic.hold(false));
    window.addEventListener("pagehide", () => this.mic.stop());
    this.drawFilters();
    TALKER.place = (x, y) => this.sky(x, y);
  }

  /** How much of a place is open to the sky, and how high its ceiling is. */
  private sky(x: number, y: number): { open: number; height: number } {
    const around = this.renderer.surroundings, roofed = !!around?.roofed(x, y);
    return { open: around && !roofed ? 0.85 : 0, height: around && roofed ? Math.max(2, Math.min(12, around.height(x, y))) : 3 };
  }

  get typing(): boolean { return document.activeElement === this.box; }

  open(): void {
    this.mic.hold(false);
    this.box.classList.remove("hidden");
    this.box.focus();
    this.host.typing(true);
  }

  close(): void {
    this.box.value = "";
    this.box.blur();
  }

  /** The key for speaking is down, or up again. */
  hold(on: boolean): void {
    if (on && this.words.needsLeave) { this.askUntil = performance.now() + ASK_MS; if (!this.conn && !OPTIONS.voiceEcho) return; }
    if (on && !this.conn && !this.words.possible && !OPTIONS.voiceEcho) { this.game.msg(OPTIONS.incant === "local" || OPTIONS.incant === "online" ? "Speech can't be recognised here. Type the name of a spell instead (Enter)." : "Casting spells by voice is turned off in the options (Esc).", "darkgrey"); return; }
    if (on && OPTIONS.voiceSpeak !== "hold") this.game.msg(OPTIONS.voiceSpeak === "open" ? "Your microphone is always on. You can change that in the options (Esc)." : "Speaking is turned off in the options (Esc).", "darkgrey");
    // So that the microphone hears you and nobody else.
    if (on) TALKER.stop();
    this.mic.hold(on);
  }

  /** Only you see what the browser made of your words. */
  private understood(text: string, kind: "" | "unfinished" | "spell" | "none", n: number): void {
    // An earlier utterance can be answered late.
    if (n < this.captionOf) return;
    this.captionOf = n;
    this.caption.textContent = text;
    this.caption.className = `on ${kind}`;
    this.captionUntil = performance.now() + CAPTION_MS;
  }

  /** The answer to the question, if it has been asked. */
  allow(): boolean {
    if (!this.words.needsLeave || performance.now() > this.askUntil) return false;
    this.askUntil = 0;
    setOption("incant", "online");
    this.game.msg("Hold V and say the name of a spell you know to cast it. You can change this in the options (Esc).", "yellow");
    return true;
  }

  /** Somebody has said something: if it was the name of a spell they know, they cast it. */
  private call(said: string, unfinished: boolean, aloud: boolean): boolean {
    const p = incantation(said, powersOf(this.game.player), unfinished);
    if (!p || !this.host.mayCast()) return false;
    this.called = { p, until: performance.now() + PATIENCE_MS, aloud };
    return true;
  }

  private cast(now: number): void {
    const c = this.called, g = this.game, p = g.player;
    if (!c) return;
    // Tried at least once, however long the last picture took.
    if (p.attackCooldown > 0 || g.casting || g.paused || g.over) { if (now > c.until || g.over) this.called = undefined; return; }
    this.called = undefined;
    if (c.p.k === "ability") act(g, { k: "ability", id: c.p.id });
    else g.castSpell(p.spells.indexOf(c.p.id), c.aloud);
  }

  isMuted(uid: number): boolean { return this.muted.has(uid); }

  mute(uid: number): void {
    if (this.muted.delete(uid)) return;
    this.muted.add(uid);
    this.voices.silence(uid);
    this.unwrite(uid);
  }

  // ------------------------------------------------------------------ what comes

  say(uid: number, name: string, text: string): void {
    const g = this.game, me = uid === g.player.uid;
    if (this.muted.has(uid)) return;
    g.msg(`${name}: ${text}`, me ? "white" : this.mate(uid)?.ally === false ? "orange" : "lightcyan");
    if (me) return;
    this.host.heard();
    this.above(uid, text, false);
  }

  /** Somebody has said this aloud. It is only above their head. */
  spoken(uid: number, text: string): void { if (!this.muted.has(uid)) this.above(uid, text, true); }

  /** A creature says something. */
  creature(e: Extract<SfxEvent, { k: "talk" }>): void {
    if (!e.m || OPTIONS.npcVoice === "off") return;
    this.renderer.monsterViews.get(e.m.uid)?.speak(e.secs, e.to ?? undefined, e.mood === "laugh");
    this.above(e.m.uid, e.text, false);
    const b = this.bubbles.get(e.m.uid)!;
    b.el.classList.add(e.m.team === "player" ? "ally" : "creature");
    b.m = e.m;
    b.feeling = { mood: e.mood, k: 0.8 };
    b.until = performance.now() + e.secs * 1000 + 1400;
  }

  private above(uid: number, text: string, spoken: boolean): void {
    const now = performance.now(), el = this.write(text);
    el.classList.toggle("spoken", spoken);
    this.unwrite(uid);
    this.bubbles.set(uid, { el, from: now, text, spoken, feeling: feelingOf(text), until: now + Math.min(10_000, 3500 + 70 * text.length) });
  }

  voice(d: Uint8Array): void {
    const v = unpackVoice(d), g = this.game, p = g.player;
    if (!v || !OPTIONS.voiceHear || this.muted.has(v.uid)) return;
    const h = v.heard, m = g.level.monsters.find((o) => o.uid === v.uid), { open, height } = this.sky(Math.floor(h.x), Math.floor(h.y));
    // From another floor: from no particular side.
    const where = h.afar ? { x: p.px + g.aimX * 0.5, y: p.py + g.aimY * 0.5 } : h.direct && m ? { x: m.px, y: m.py } : h;
    this.voices.play(v.uid, h, OPTIONS.voiceVolume * 1.15, v.pieces, v.feeling, where, open, height);
  }

  /** The same sound that is sent, on the same way to the ear: as somebody hears it who stands before you. */
  private hearMyself(pieces: Uint8Array[], f: Feeling): void {
    const g = this.game, p = g.player, l = g.level, now = performance.now();
    if (!this.ownWay || now - this.ownWay.at > 200 || this.ownWay.level !== l) {
      let d = 0.4;
      while (d < 2 && !l.opaque(Math.floor(p.px + g.aimX * (d + 0.2)), Math.floor(p.py + g.aimY * (d + 0.2)))) d += 0.2;
      const w = new Acoustics(l, p, 4).to(p.px + g.aimX * d, p.py + g.aimY * d);
      this.ownWay = { at: now, level: l, w: hasStatus(p, "silenced") ? hushed(w) : w };
    }
    const { open, height } = this.sky(Math.floor(p.px), Math.floor(p.py));
    this.own.play(p.uid, { ...this.ownWay.w, afar: false }, OPTIONS.voiceVolume * 1.15, pieces, f, { x: p.px + g.aimX * 0.5, y: p.py + g.aimY * 0.5 }, open, height);
  }

  private mate(uid: number) { return this.game instanceof NetGame ? this.game.mates.find((m) => m.uid === uid) : undefined; }

  // ------------------------------------------------------------------ what is seen

  frame(): void {
    const now = performance.now(), speaking = this.voices.speaking();
    this.root.dataset.drawing = String(Math.floor(now / TREMBLE_MS) % DRAWINGS);
    for (const [u, b] of this.bubbles) {
      // The dead don't finish what they were saying.
      if (b.m && !b.m.alive()) b.until = Math.min(b.until, now + 600);
      if (now > b.until) { this.unwrite(u); continue; }
      b.el.classList.toggle("fading", b.until - now < 700);
      this.put(u, b.el, 0, b.m);
    }
    for (const [u, view] of this.renderer.monsterViews) {
      const face = view.parts.face, b = this.bubbles.get(u), v = face && this.voices.look(u);
      if (v) face.drive(v.feeling.k || !b ? v.feeling : b.feeling, v.mouth);
      else if (face && b && !b.spoken) face.drive(b.feeling, mouthing(b.text, (now - b.from) / 1000));
    }
    this.cast(now);
    if (this.captionUntil && now > this.captionUntil) { this.captionUntil = 0; this.caption.classList.remove("on"); }
    for (const [u, el] of this.waves) if (!speaking.includes(u)) { el.remove(); this.waves.delete(u); }
    for (const u of speaking) {
      let el = this.waves.get(u);
      if (!el) this.waves.set(u, el = this.drawWaves());
      this.put(u, el, this.bubbles.get(u)?.el.offsetHeight ?? 0);
    }
    const lines = speaking.map((u) => `${this.mate(u)?.name ?? "Somebody"} is speaking`);
    if (this.mic.speaking) lines.unshift(this.conn ? "You are speaking" : "Listening");
    if (!this.words.needsLeave) this.asked = false;
    else if (!this.asked) { this.asked = true; this.askUntil = now + ASK_MS; }
    if (this.words.needsLeave && now < this.askUntil) lines.push("Cast spells by voice? This browser can only do it online: its maker (such as Google or Microsoft) then hears what you say. Press Y to allow it.");
    if (lines.join("\n") !== this.shown) {
      this.shown = lines.join("\n");
      this.list.replaceChildren(...lines.map((n) => { const d = document.createElement("div"); d.textContent = n; return d; }));
    }
    if (now > this.checkAt) { this.checkAt = now + 1000; this.mic.tick(); this.voices.tick(); this.own.tick(); }
  }

  private unwrite(uid: number): void {
    this.bubbles.get(uid)?.el.remove();
    this.bubbles.delete(uid);
  }

  /** Above somebody's head, if they can be seen. */
  private put(uid: number, el: HTMLElement, higher: number, known?: Monster): void {
    const g = this.game, p = g.player, m = known?.dead ? known : g.level.monsters.find((o) => o.uid === uid);
    const at = m && (m.dead || this.renderer.monsterViews.get(uid)?.root.visible) && g.level.clearView(p.px, p.py, m.px, m.py) ? this.renderer.project(m, NAME) : undefined;
    el.style.visibility = at?.visible ? "visible" : "hidden";
    if (!m || !at?.visible) return;
    const size = Math.max(0.6, Math.min(1.15, 5 / Math.max(0.1, Math.hypot(m.px - p.px, m.py - p.py))));
    // The heads of those who are near can be above the edge of the screen.
    const y = Math.max((el.offsetHeight + higher) * size + 56, at.y) - higher * size;
    el.style.transform = `translate(${at.x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${size.toFixed(3)}) translate(-50%, -100%)`;
  }

  // ------------------------------------------------------------------ drawing

  /** Word by word, as if somebody wrote it, with a quick line below. */
  private write(text: string): HTMLElement {
    const el = document.createElement("div"), ink = document.createElement("div");
    let t = 0;
    el.className = "scribble";
    ink.className = "ink";
    for (const w of text.split(" ")) {
      const s = document.createElement("span"), secs = Math.min(0.35, 0.05 + w.length * 0.03);
      s.textContent = w;
      s.style.animationDelay = `${t.toFixed(2)}s`;
      s.style.animationDuration = `${secs.toFixed(2)}s`;
      s.style.rotate = `${(Math.random() * 6 - 3).toFixed(1)}deg`;
      s.style.translate = `0 ${(Math.random() * 4 - 2).toFixed(1)}px`;
      t = Math.min(2, t + secs);
      ink.append(s, " ");
    }
    const line = this.path("M4 7 C 60 2, 120 11, 196 5 C 150 9, 90 8, 40 12", "0 0 200 14", "line");
    line.style.setProperty("--after", `${t.toFixed(2)}s`);
    ink.append(line);
    el.append(ink);
    this.root.append(el);
    return el;
  }

  private drawWaves(): HTMLElement {
    const el = document.createElement("div");
    el.className = "scribble waves";
    el.append(this.path("M4 13 L9 13 L15 7 L15 25 L9 19 L4 19 Z M20 12 Q24 16 20 20 M25 8 Q32 16 25 24 M30 4 Q40 16 30 28", "0 0 42 32", "ink"));
    this.root.append(el);
    return el;
  }

  private path(d: string, box: string, cls: string): SVGElement {
    const s = document.createElementNS(SVG, "svg"), p = document.createElementNS(SVG, "path");
    s.setAttribute("viewBox", box);
    s.setAttribute("preserveAspectRatio", "none");
    s.setAttribute("class", cls);
    p.setAttribute("d", d);
    p.setAttribute("pathLength", "1");
    s.append(p);
    return s;
  }

  /** Each bends what it is put on a little differently. */
  private drawFilters(): void {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("width", "0");
    s.setAttribute("height", "0");
    s.style.position = "absolute";
    s.innerHTML = Array.from({ length: DRAWINGS }, (_, i) => `<filter id="scribble${i}" x="-10%" y="-20%" width="120%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="${i * 7 + 3}"/><feDisplacementMap in="SourceGraphic" scale="6" xChannelSelector="R" yChannelSelector="G"/></filter>`).join("");
    document.body.append(s);
  }
}
