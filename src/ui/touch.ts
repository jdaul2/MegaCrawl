// Playing on a phone: a stick where the left thumb lands, the view to drag with the right, and buttons for what the keys do.
// Also what a touch screen lacks besides: dragging things about (the pack, the action bar), what a mouse shows by hovering
// (a long press), the whole screen, and the screen turned sideways. Whether it is on: touchWanted(), from the options.
import type { Cmd } from "../main";
import type { Game } from "../game/game";
import type { Renderer } from "../render/renderer";
import type { AutoExplore } from "../game/explore";
import type { Hud, Overlays } from "./hud";
import type { Input } from "./input";
import type { Chat } from "./chat";
import type { ActionBar } from "./actionbar";
import { OPTIONS } from "./options";
import { itemName } from "../game/items";
import { introShowing } from "./intro";
import { SOUND } from "../audio/sound";

/** Fingers rather than a mouse: from the options, or on its own on a phone or tablet without a mouse. */
export function touchWanted(): boolean {
  if (OPTIONS.touch === "on") return true;
  if (OPTIONS.touch === "off") return false;
  return matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches && navigator.maxTouchPoints > 0;
}

// ---------------------------------------------------------------------------
// The page as a whole, from the moment it loads: the title screen needs it too
// ---------------------------------------------------------------------------

/** How much smaller than on a desktop the menus and the writing in the game are drawn, so that they fit. */
function sizes(): void {
  const s = document.body.style, h = innerHeight, w = innerWidth;
  s.setProperty("--ui-zoom", String(Math.max(0.6, Math.min(1, h / 620, w / 1050))));
  s.setProperty("--hud-zoom", String(Math.max(0.68, Math.min(1, h / 640))));
}

if (touchWanted()) {
  document.body.classList.add("touch");
  sizes();
  addEventListener("resize", sizes);
  const turn = document.createElement("div");
  turn.id = "rotate";
  turn.innerHTML = `<div class="phone"></div><div>Turn your phone sideways to play.</div>`;
  document.body.appendChild(turn);
  // The whole screen, held sideways, from the first touch (browsers only allow it then). iPhones keep their bars:
  // "Add to Home Screen" gives them the whole screen.
  const whole = () => {
    const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (!document.fullscreenElement) {
      const p = d.requestFullscreen?.({ navigationUI: "hide" }) ?? d.webkitRequestFullscreen?.();
      void Promise.resolve(p).then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape")).catch(() => {});
    }
  };
  addEventListener("pointerup", whole);
  // Phones only let sound start from a touch.
  addEventListener("touchend", () => void SOUND.init(), { passive: true });
  installDrag();
  installLongPress();
}

// ---------------------------------------------------------------------------
// Dragging with a finger: what the mouse drags (onto the bar, the doll, the floor) a finger drags too
// ---------------------------------------------------------------------------

/** A finger held a moment on something that can be dragged, then moved, drags it: the same events as a mouse would make. */
function installDrag(): void {
  let st: { el: HTMLElement; x: number; y: number; t: number; on: boolean; ghost?: HTMLElement; over?: Element; ok: boolean; dt: DataTransfer } | null = null;
  const fire = (to: Element, type: string, x: number, y: number) => {
    const e = new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: st!.dt });
    to.dispatchEvent(e);
    return e;
  };
  addEventListener("touchstart", (e) => {
    st = null;
    if (e.touches.length !== 1) return;
    const el = (e.target as Element).closest?.<HTMLElement>('[draggable="true"]');
    if (!el) return;
    const t = e.touches[0];
    st = { el, x: t.clientX, y: t.clientY, t: performance.now(), on: false, ok: false, dt: new DataTransfer() };
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (!st) return;
    const t = e.touches[0];
    if (!st.on) {
      if (Math.hypot(t.clientX - st.x, t.clientY - st.y) < 8) return;
      // Moved at once: the list is being scrolled, not something dragged.
      if (performance.now() - st.t < 180) { st = null; return; }
      if (fire(st.el, "dragstart", t.clientX, t.clientY).defaultPrevented) { st = null; return; }
      st.on = true;
      hideTip();
      const g = st.el.cloneNode(true) as HTMLElement, r = st.el.getBoundingClientRect();
      g.id = "dragghost";
      g.style.width = `${r.width}px`;
      g.style.height = `${r.height}px`;
      document.body.appendChild(g);
      st.ghost = g;
    }
    e.preventDefault();
    st.ghost!.style.transform = `translate(${t.clientX - 28}px, ${t.clientY - 56}px)`;
    const under = document.elementFromPoint(t.clientX, t.clientY) ?? undefined;
    if (under !== st.over) {
      if (st.over) fire(st.over, "dragleave", t.clientX, t.clientY);
      if (under) fire(under, "dragenter", t.clientX, t.clientY);
      st.over = under;
    }
    st.ok = !!under && fire(under, "dragover", t.clientX, t.clientY).defaultPrevented;
  }, { passive: false });
  const end = (e: TouchEvent) => {
    if (!st?.on) { st = null; return; }
    const t = e.changedTouches[0], s = st;
    if (s.over && s.ok) fire(s.over, "drop", t.clientX, t.clientY);
    else s.dt.dropEffect = "none";
    fire(s.el, "dragend", t.clientX, t.clientY);
    s.ghost?.remove();
    st = null;
    // No click after a drag.
    if (e.cancelable) e.preventDefault();
  };
  addEventListener("touchend", end, { passive: false });
  addEventListener("touchcancel", end, { passive: false });
}

// ---------------------------------------------------------------------------
// A long press: what the mouse would show by resting on it
// ---------------------------------------------------------------------------

let tipEl: HTMLDivElement | undefined, hovered: Element | undefined;
function hideTip(): void {
  tipEl?.classList.add("hidden");
  if (hovered) { hovered.dispatchEvent(new MouseEvent("mouseleave")); hovered = undefined; }
}
function installLongPress(): void {
  let timer = 0, at: [number, number] = [0, 0];
  addEventListener("touchstart", (e) => {
    clearTimeout(timer);
    hideTip();
    if (e.touches.length !== 1) return;
    const t = e.touches[0], target = e.target as Element;
    at = [t.clientX, t.clientY];
    timer = window.setTimeout(() => {
      // What shows by itself when hovered (the effects on you), or the words a mouse would bring up.
      const buff = target.closest?.(".buff");
      if (buff) { hovered = buff; buff.dispatchEvent(new MouseEvent("mouseenter")); return; }
      const titled = target.closest?.<HTMLElement>("[title]");
      const text = titled?.title;
      if (!text) return;
      tipEl ??= Object.assign(document.createElement("div"), { id: "touchtip" });
      if (!tipEl.isConnected) document.body.appendChild(tipEl);
      tipEl.textContent = text;
      tipEl.classList.remove("hidden");
      const w = Math.min(300, innerWidth - 20);
      tipEl.style.maxWidth = `${w}px`;
      tipEl.style.left = `${Math.max(10, Math.min(innerWidth - w - 10, at[0] - w / 2))}px`;
      tipEl.style.top = `${Math.max(10, at[1] - 70)}px`;
    }, 480);
  }, { passive: true });
  addEventListener("touchmove", (e) => { const t = e.touches[0]; if (Math.hypot(t.clientX - at[0], t.clientY - at[1]) > 10) clearTimeout(timer); }, { passive: true });
  addEventListener("touchend", () => { clearTimeout(timer); setTimeout(hideTip, 1600); }, { passive: true });
}

// ---------------------------------------------------------------------------
// The controls in the game
// ---------------------------------------------------------------------------

export interface TouchHost {
  game: Game; input: Input; hud: Hud; overlays: Overlays; renderer: Renderer; explore: AutoExplore; chat: Chat; actionBar: ActionBar;
  run(c: Cmd): void;
  watching: boolean;
  net: boolean;
}

/** As if the key had been pressed. */
function key(k: string): void {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k, bubbles: true, cancelable: true }));
  window.dispatchEvent(new KeyboardEvent("keyup", { key: k, code: k, bubbles: true, cancelable: true }));
}

/** How far the stick can be pushed, in pixels; and the part of it in the middle that does nothing. */
const STICK = 56, DEAD = 0.12;

/** What is under the ⋯ button: the rest of the keys. */
const MORE: [Cmd, string][] = [
  ["rest", "Rest"], ["pickup", "Pick up"], ["look", "Look at"], ["fire", "Throw / shoot"], ["close", "Close door"], ["up", "Stairs up"],
  ["character", "Character"], ["skills", "Skills"], ["potions", "Potions"], ["usable", "Evoke"], ["god", "God"], ["party", "Party"],
  ["chat", "Chat"], ["help", "Help"], ["mute", "Sound on/off"],
];

export class TouchControls {
  private root: HTMLDivElement;
  private stick: HTMLDivElement;
  private knob: HTMLDivElement;
  private act: HTMLButtonElement;
  private use: HTMLButtonElement;
  private exploreBtn: HTMLButtonElement;
  private mic: HTMLButtonElement;
  private more: HTMLDivElement;
  private close: HTMLButtonElement;
  /** The finger on the stick, and the one dragging the view. */
  private moving?: { id: number; x: number; y: number };
  private looking?: { id: number; x: number; y: number; t: number; far: number };
  private actCmd: Cmd = "interact";

  constructor(private h: TouchHost) {
    const root = this.root = document.createElement("div");
    root.id = "touch";
    root.innerHTML = `<div class="tz"></div>
      <div class="stick hidden"><div class="knob"></div></div>
      <div class="ttop">
        <button data-c="menu" aria-label="Menu">&#9776;</button>
        <button data-c="inventory" class="play">Pack</button>
        <button data-c="spells" class="play">Magic</button>
        <button data-more class="play" aria-label="More">&#8943;</button>
      </div>
      <button class="tb act play hidden"></button>
      <button class="tb attack play" aria-label="Attack">&#9876;</button>
      <button class="tb use play" aria-label="Use the chosen slot">Use</button>
      <button class="tb explore play" data-c="explore">Explore</button>
      <button class="tb down play" data-c="down" aria-label="Go to the stairs down">&#9660;</button>
      <button class="tb mic play hidden" aria-label="Hold to speak">Talk</button>
      <button class="tclose hidden" aria-label="Close">&#10005;</button>
      <div class="tmore hidden">${MORE.map(([c, t]) => `<button data-c="${c}"${c === "party" && !h.net ? ` class="hidden"` : ""}>${t}</button>`).join("")}</div>`;
    document.body.appendChild(root);
    root.classList.toggle("watching", h.watching);
    this.stick = root.querySelector(".stick")!;
    this.knob = root.querySelector(".knob")!;
    this.act = root.querySelector(".act")!;
    this.use = root.querySelector(".use")!;
    this.exploreBtn = root.querySelector(".explore")!;
    this.mic = root.querySelector(".mic")!;
    this.more = root.querySelector(".tmore")!;
    this.close = root.querySelector(".tclose")!;
    // What Esc does: the menu closes (or says why it can't).
    this.close.addEventListener("click", () => key("Escape"));
    // The tip about the controls goes when tapped, as Backspace puts it away.
    document.getElementById("tip")?.addEventListener("click", () => key("Backspace"));

    // Buttons that do what a key does, once.
    root.querySelectorAll<HTMLButtonElement>("button[data-c]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      this.more.classList.add("hidden");
      h.run(b.dataset.c as Cmd);
    }));
    root.querySelector<HTMLButtonElement>("[data-more]")!.addEventListener("click", () => this.more.classList.toggle("hidden"));
    this.act.addEventListener("click", () => h.run(this.actCmd));
    // Buttons held down, as a mouse button is held.
    const hold = (b: HTMLElement, down: () => void, up: () => void) => {
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add("down"); down(); });
      const off = () => { b.classList.remove("down"); up(); };
      b.addEventListener("pointerup", off);
      b.addEventListener("pointercancel", off);
    };
    const inp = h.input;
    hold(root.querySelector(".attack")!, () => { this.more.classList.add("hidden"); inp.lmb = true; inp.lmbPressed = true; }, () => { inp.lmb = false; });
    hold(this.use, () => { inp.rmb = true; inp.rmbPressed = true; }, () => { inp.rmb = false; });
    hold(this.mic, () => h.chat.hold(true), () => h.chat.hold(false));

    // The rest of the screen: the stick on the left, looking around on the right.
    const zone = root.querySelector<HTMLDivElement>(".tz")!;
    zone.addEventListener("pointerdown", (e) => {
      this.more.classList.add("hidden");
      // The words at the start: a tap puts them away, as E would.
      if (introShowing()) { key("Escape"); return; }
      zone.setPointerCapture(e.pointerId);
      if (e.clientX < innerWidth * 0.45 && !this.moving && !h.watching) {
        this.moving = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.stick.style.left = `${e.clientX}px`;
        this.stick.style.top = `${e.clientY}px`;
        this.knob.style.transform = "";
        this.stick.classList.remove("hidden");
      } else if (!this.looking) this.looking = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), far: 0 };
    });
    zone.addEventListener("pointermove", (e) => {
      if (this.moving?.id === e.pointerId) {
        let dx = e.clientX - this.moving.x, dy = e.clientY - this.moving.y;
        const d = Math.hypot(dx, dy);
        // Pushed past the edge, the stick follows the thumb.
        if (d > STICK) { this.moving.x += dx * (1 - STICK / d); this.moving.y += dy * (1 - STICK / d); dx = e.clientX - this.moving.x; dy = e.clientY - this.moving.y; this.stick.style.left = `${this.moving.x}px`; this.stick.style.top = `${this.moving.y}px`; }
        this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
        const m = Math.min(1, Math.hypot(dx, dy) / STICK), k = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD) / (m || 1);
        inp.moveX = (dx / STICK) * k;
        inp.moveY = (-dy / STICK) * k;
      } else if (this.looking?.id === e.pointerId) {
        const dx = e.clientX - this.looking.x, dy = e.clientY - this.looking.y;
        this.looking.x = e.clientX;
        this.looking.y = e.clientY;
        this.looking.far += Math.abs(dx) + Math.abs(dy);
        const k = 1.5 * OPTIONS.touchLook / OPTIONS.sensitivity;
        inp.addLook(dx * k, dy * k);
      }
    });
    const up = (e: PointerEvent) => {
      if (this.moving?.id === e.pointerId) { this.moving = undefined; inp.moveX = inp.moveY = 0; this.stick.classList.add("hidden"); }
      if (this.looking?.id === e.pointerId) {
        // A tap, not a drag: put the big map away, or go on after a pause.
        if (this.looking.far < 12 && performance.now() - this.looking.t < 300) {
          if (h.hud.bigMap) h.run("map");
          inp.lmbPressed = true;
          setTimeout(() => { inp.lmbPressed = false; }, 50);
        }
        this.looking = undefined;
      }
    };
    zone.addEventListener("pointerup", up);
    zone.addEventListener("pointercancel", up);

    // Being hurt is felt, where the phone can (Android).
    const hurt = h.game.hooks.playerHurt;
    h.game.hooks.playerHurt = (d) => { hurt?.(d); navigator.vibrate?.(Math.min(120, 25 + d * 4)); };
    // The small map, tapped, opens the big one.
    const mini = document.getElementById("minimap")!;
    mini.addEventListener("click", () => h.run("map"));
  }

  /** Each frame: what shows, and what the changing button says. */
  frame(_dt: number): void {
    const h = this.h, g = h.game, p = g.player, inp = h.input;
    const away = h.overlays.open || introShowing() || h.chat.typing;
    this.root.classList.toggle("away", h.chat.typing);
    this.root.classList.toggle("menu", h.overlays.open);
    this.close.classList.toggle("hidden", !h.overlays.open || h.overlays.kind === "gameover");
    if (away || g.over) {
      // A menu came up while a finger was down: nothing goes on by itself.
      if (this.moving) { this.moving = undefined; this.stick.classList.add("hidden"); }
      inp.moveX = inp.moveY = 0;
      inp.lmb = inp.rmb = false;
      this.looking = undefined;
    }
    this.root.classList.toggle("over", !!g.over);
    // The button that changes: the thing looked at on the floor, or what E (G) does here.
    const uid = h.renderer.lookedLoot, loot = uid !== undefined ? g.level.items.find((f) => f.item.uid === uid) : undefined;
    const a = loot ? { label: `Pick up ${itemName(loot.item, { article: false })}`, cmd: "interact" as Cmd } : h.hud.action;
    this.actCmd = a?.cmd ?? "interact";
    if (this.act.textContent !== (a?.label ?? "")) this.act.textContent = a?.label ?? "";
    this.act.classList.toggle("hidden", !a);
    const exploring = h.explore.active ? "Stop" : "Explore";
    if (this.exploreBtn.textContent !== exploring) this.exploreBtn.textContent = exploring;
    this.use.classList.toggle("hidden", !p.actionBar[p.actionSel] && !p.quivered());
    this.mic.classList.toggle("hidden", !(h.net && OPTIONS.voiceSpeak === "hold") && !(p.spells.length && (OPTIONS.incant === "local" || OPTIONS.incant === "online")));
  }
}
