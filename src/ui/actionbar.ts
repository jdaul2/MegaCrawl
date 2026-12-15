// Action bar (keys 1-9, 0) along the bottom of the screen. Mouse wheel picks the
// slot that right-click activates; slots accept drops from the inventory and the
// spell / ability list, can be rearranged, and are cleared by dragging them off.
import { DATA } from "../data";
import { ABILITY_BY_ID } from "../game/abilities";
import {
  BAR_ITEM_CLASSES, activateSlot, slotCount, slotDetail, slotFor, slotItems, slotKey, slotName, slotUsable,
} from "../game/actionbar";
import type { Game } from "../game/game";
import { ACTION_SLOTS, type ActionSlot } from "../game/player";
import { spellFailure } from "../game/spells";
import { DRAG, type DragPayload } from "./dnd";
import { abilityIcon, itemIcon, spellIcon } from "./tiles";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

const SCHOOL_COLOUR: Record<string, string> = {
  Conjuration: "#d050d0", Hexes: "#a060ff", Fire: "#ff6020", Ice: "#80d0ff", Air: "#e0e0ff", Earth: "#b07a30",
  Alchemy: "#80ff40", Necromancy: "#9030c0", Summoning: "#40c040", Translocation: "#40c0c0", Forgecraft: "#c0a060",
};

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export class ActionBar {
  private el: HTMLElement;
  private label: HTMLElement;
  private slots: HTMLElement[] = [];
  private sigs: string[] = [];
  private labelTimer = 0;
  private pending: { i: number; t: number } | null = null;
  onError?: () => void;
  onAssign?: () => void;

  constructor(private game: Game) {
    this.el = document.getElementById("actionbar")!;
    this.label = document.getElementById("actionlabel")!;
    this.el.innerHTML = "";
    for (let i = 0; i < ACTION_SLOTS; i++) {
      const s = document.createElement("div");
      s.className = "abslot";
      s.dataset.index = String(i);
      this.el.appendChild(s);
      this.slots.push(s);
      this.bindSlot(s, i);
    }
    this.el.addEventListener("mousedown", (e) => e.stopPropagation());
    // Menus cover the bar, except while something that can go on it is dragged.
    window.addEventListener("dragstart", () => document.body.classList.toggle("bar-drag", this.accept(DRAG.payload)));
    for (const k of ["drop", "dragend"]) window.addEventListener(k, () => document.body.classList.remove("bar-drag"), true);
  }

  attach(game: Game): void {
    this.game = game;
    this.sigs = [];
  }

  /** The last slot tapped on a touch screen, and when: two taps at once use it. */
  private tapped = { i: -1, t: 0 };

  activate(i: number): void {
    const p = this.game.player;
    const s = p.actionBar[i];
    // Pressed mid-swing / mid-cast: fire as soon as the action finishes instead of dropping it.
    if (s && s.k !== "item" && p.attackCooldown > 0) {
      this.pending = { i, t: p.attackCooldown + 0.25 };
      return;
    }
    this.pending = null;
    activateSlot(this.game, i);
  }

  /** Right-click: use the wheel-selected slot. Returns false if it is empty. */
  activateSelected(): boolean {
    const p = this.game.player;
    if (!p.actionBar[p.actionSel]) return false;
    this.activate(p.actionSel);
    return true;
  }

  /** Mouse wheel: move the selection to the next / previous filled slot. */
  wheel(dir: number): void {
    const p = this.game.player;
    if (!p.actionBar.some((s) => s)) return;
    let i = p.actionSel;
    for (let n = 0; n < ACTION_SLOTS; n++) {
      i = (i + dir + ACTION_SLOTS) % ACTION_SLOTS;
      if (p.actionBar[i]) break;
    }
    p.actionSel = i;
    this.showLabel(i);
    this.update(0);
  }

  private showLabel(i: number): void {
    const p = this.game.player;
    const s = p.actionBar[i];
    if (!s) return;
    this.label.innerHTML = `<b>${esc(slotName(p, s))}</b><span class="muted"> · ${esc(slotDetail(p, s))}</span><div class="hint">[${KEYS[i]}] or right-click</div>`;
    this.label.classList.add("show");
    this.labelTimer = 1.6;
  }

  update(dt: number): void {
    const p = this.game.player;
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) this.pending = null;
      else if (p.attackCooldown <= 0 && !this.game.paused) this.activate(this.pending.i);
    }
    if (this.labelTimer > 0) {
      this.labelTimer -= dt;
      if (this.labelTimer <= 0) this.label.classList.remove("show");
    }
    for (let i = 0; i < ACTION_SLOTS; i++) {
      const s = p.actionBar[i];
      const el = this.slots[i];
      const usable = s ? slotUsable(p, s) : true;
      const worn = s?.k === "item" && s.uid !== undefined && slotItems(p, s).some((x) => p.isEquipped(x));
      const sig = s ? `${slotKey(s)}|${slotCount(p, s)}|${worn}|${s.k === "item" ? slotName(p, s) : ""}|${s.k === "spell" ? spellFailure(p, s.id) : ""}` : "";
      if (sig !== this.sigs[i]) {
        this.sigs[i] = sig;
        el.innerHTML = this.slotHtml(i, s);
        el.draggable = !!s;
        el.title = s ? `${slotName(p, s)} — ${slotDetail(p, s)}` : "Empty: drag a spell, ability, potion, scroll or piece of gear here";
      }
      el.classList.toggle("sel", i === p.actionSel);
      el.classList.toggle("empty", !s);
      el.classList.toggle("unusable", !!s && !usable);
      const cdEl = el.querySelector<HTMLElement>(".cd");
      if (cdEl && s?.k === "ability") {
        const cd = p.abilityCd.get(s.id) ?? 0;
        const max = ABILITY_BY_ID.get(s.id)?.cooldown ?? 1;
        cdEl.style.height = `${Math.min(100, (cd / max) * 100)}%`;
        const t = el.querySelector<HTMLElement>(".cdt")!;
        t.textContent = cd > 0 ? String(Math.ceil(cd)) : "";
      }
    }
  }

  private slotHtml(i: number, s: ActionSlot | null): string {
    const p = this.game.player;
    let icon = "";
    let corner = "";
    if (s?.k === "spell") {
      const src = spellIcon(s.id);
      const sp = DATA.spells[s.id];
      icon = src ? `<img src="${src}" alt="">` : `<span class="txt" style="color:${SCHOOL_COLOUR[sp?.schools[0] ?? ""] ?? "#ddd"}">${esc((sp?.name ?? "?").split(" ").map((w) => w[0]).join("").slice(0, 3))}</span>`;
      corner = `<span class="fail">${spellFailure(p, s.id)}%</span>`;
    } else if (s?.k === "ability") {
      const src = abilityIcon(ABILITY_BY_ID.get(s.id)?.icon ?? "");
      icon = src ? `<img src="${src}" alt="">` : `<span class="txt">${esc((ABILITY_BY_ID.get(s.id)?.name ?? "?").slice(0, 3))}</span>`;
      corner = `<span class="cd"></span><span class="cdt"></span>`;
    } else if (s?.k === "item") {
      const held = slotItems(p, s)[0], it = held ?? { uid: -1, cls: s.cls, sub: s.sub, quantity: 1, plus: 0 };
      icon = itemIcon(it).map((src) => `<img src="${src}" alt="">`).join("");
      corner = s.uid !== undefined ? (held && p.isEquipped(held) ? `<span class="qty worn">E</span>` : "") : `<span class="qty">${slotCount(p, s)}</span>`;
    }
    return `<span class="key">${KEYS[i]}</span><span class="ic">${icon}</span>${corner}`;
  }

  // ---- drag & drop
  private accept(d: DragPayload | null): boolean {
    if (!d) return false;
    if (d.k === "item") {
      const it = this.game.player.inventory.find((x) => x.uid === d.uid);
      return !!it && BAR_ITEM_CLASSES.includes(it.cls);
    }
    return true;
  }

  private bindSlot(el: HTMLElement, i: number): void {
    el.addEventListener("click", () => {
      const p = this.game.player;
      if (!p.actionBar[i]) return;
      // On a touch screen a tap chooses it (for the Use button), and a second tap at once uses it.
      if (document.body.classList.contains("touch")) {
        const now = performance.now(), again = this.tapped.i === i && now - this.tapped.t < 380;
        this.tapped = again ? { i: -1, t: 0 } : { i, t: now };
        p.actionSel = i;
        if (again) this.activate(i); else this.showLabel(i);
        this.update(0);
        return;
      }
      p.actionSel = i;
      this.showLabel(i);
      this.update(0);
    });
    el.addEventListener("dragstart", (e) => {
      if (!this.game.player.actionBar[i]) { e.preventDefault(); return; }
      DRAG.payload = { k: "bar", index: i };
      e.dataTransfer?.setData("text/plain", `bar:${i}`);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    el.addEventListener("dragend", (e) => {
      // Dropped outside any slot: take it off the bar.
      if (DRAG.payload?.k === "bar" && e.dataTransfer?.dropEffect === "none") {
        this.game.player.actionBar[i] = null;
        this.onAssign?.();
        this.update(0);
      }
      DRAG.payload = null;
      this.el.classList.remove("dragging");
    });
    el.addEventListener("dragenter", () => { if (this.accept(DRAG.payload)) this.el.classList.add("dragging"); });
    el.addEventListener("dragover", (e) => {
      if (!this.accept(DRAG.payload)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      el.classList.add("over");
    });
    el.addEventListener("dragleave", () => el.classList.remove("over"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove("over");
      const d = DRAG.payload;
      const p = this.game.player;
      if (!d || !this.accept(d)) { this.onError?.(); return; }
      let slot: ActionSlot | null = null;
      if (d.k === "bar") {
        [p.actionBar[i], p.actionBar[d.index]] = [p.actionBar[d.index], p.actionBar[i]];
        if (p.actionSel === d.index) p.actionSel = i;
        DRAG.payload = null;
      } else {
        if (d.k === "item") {
          const it = p.inventory.find((x) => x.uid === d.uid)!;
          slot = slotFor(it);
        } else slot = d.k === "spell" ? { k: "spell", id: d.id } : { k: "ability", id: d.id };
        const key = slotKey(slot);
        // An entry lives in one slot only: dropping it again moves it.
        p.actionBar.forEach((x, j) => { if (x && slotKey(x) === key) p.actionBar[j] = null; });
        p.actionBar[i] = slot;
        p.barSeen.add(key);
      }
      this.onAssign?.();
      this.update(0);
    });
  }
}
