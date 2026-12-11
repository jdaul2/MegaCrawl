// Paper-doll inventory: Crawl's doll tiles in the middle, equipment slots around
// it, a bag grid and a floor strip. Items can be dragged between them.
import { isMelded } from "../game/forms";
import { tileX, tileY } from "../game/actor";
import type { Game } from "../game/game";
import { type Item, itemDescription, itemGlyph, itemName } from "../game/items";
import { equipSlotsFor, isUsable } from "../game/itemuse";
import type { EquipSlot, Player } from "../game/player";
import { DRAG } from "./dnd";
import { drawDoll, itemIcon } from "./tiles";
import { itemColour } from "./itemcolour";

export interface InventoryHost {
  game: Game;
  selected: Item | null;
  filter: ((i: Item) => boolean) | null;
  /** Perform an item action; returns false if the overlay closed. */
  act(act: string, item: Item, arg?: string): boolean;
  rerender(): void;
  error(): void;
}

const SLOTS: { slot: EquipSlot; label: string; x: number; y: number }[] = [
  { slot: "helmet", label: "Head", x: 174, y: 0 },
  { slot: "cloak", label: "Cloak", x: 12, y: 40 },
  { slot: "amulet", label: "Amulet", x: 336, y: 40 },
  { slot: "weapon", label: "Weapon", x: 12, y: 132 },
  { slot: "offhand", label: "Off-hand", x: 336, y: 132 },
  { slot: "body", label: "Body", x: 12, y: 224 },
  { slot: "ring1", label: "Ring", x: 336, y: 224 },
  { slot: "gloves", label: "Hands", x: 94, y: 300 },
  { slot: "boots", label: "Feet", x: 174, y: 300 },
  { slot: "ring2", label: "Ring", x: 254, y: 300 },
  { slot: "talisman", label: "Talisman", x: 254, y: 0 },
];

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function iconHtml(it: Item): string {
  const layers = itemIcon(it);
  const art = it.art ? (it.art.unrand ? " unrand" : " randart") : "";
  if (!layers.length) return `<span class="glyph${art}">${esc(itemGlyph(it))}</span>`;
  return `<span class="icon${art}">${layers.map((src) => `<img src="${src}" draggable="false" alt="">`).join("")}</span>`;
}

function cellHtml(g: Game, it: Item, host: InventoryHost, extra = ""): string {
  const p = g.player;
  const eq = p.isEquipped(it);
  const dim = host.filter && !host.filter(it) ? " dim" : "";
  const qty = it.quantity > 1 ? `<span class="qty">${it.quantity}</span>` : it.cls === "wand" && it.charges !== undefined ? `<span class="qty">${it.charges}</span>` : "";
  const q = p.quiver === it.uid ? `<span class="badge q">Q</span>` : "";
  const melded = isMelded(p, it);
  return `<div class="cell${eq || melded ? " eq" : ""}${host.selected === it ? " sel" : ""}${dim}${melded ? " dim" : ""}" draggable="true" data-uid="${it.uid}" ${extra} title="${esc(itemName(it))}${melded ? " (melded)" : ""}">`
    + `${iconHtml(it)}<span class="let">${p.letterOf(it)}</span>${qty}${q}${eq ? `<span class="badge e">E</span>` : melded ? `<span class="badge e">M</span>` : ""}</div>`;
}

export function renderInventory(host: InventoryHost): string {
  const g = host.game, p = g.player;
  curPlayer = p;
  const twoHanded = p.equip.weapon?.cls === "weapon" && p.isTwoHanded(p.equip.weapon.sub);
  const slots = SLOTS.map(({ slot, label, x, y }) => {
    const it = p.equip[slot];
    const blocked = slot === "offhand" && twoHanded && !it;
    const inner = it ? iconHtml(it) : `<span class="slot-label">${blocked ? "2-handed" : label}</span>`;
    return `<div class="slot${it ? " filled" : ""}${blocked ? " blocked" : ""}" data-slot="${slot}" style="left:${x}px;top:${y}px"`
      + `${it ? ` draggable="true" data-uid="${it.uid}" title="${esc(itemName(it))}"` : ` title="${label}"`}>${inner}</div>`;
  }).join("");

  const res = (k: string) => {
    const r = p.resist(k);
    return r > 0 ? "+".repeat(r) : r < 0 ? "x" : ".";
  };
  const bag = p.inventory.map((it) => cellHtml(g, it, host)).join("")
    + Array.from({ length: Math.max(0, 24 - p.inventory.length) }, () => `<div class="cell empty"></div>`).join("");
  const floor = g.level.itemsAt(tileX(p), tileY(p));
  const floorHtml = floor.length
    ? floor.map((fi, i) => `<div class="cell floor-item${host.selected?.uid === fi.item.uid ? " sel" : ""}" draggable="true" data-floor="${i}" title="${esc(itemName(fi.item))}">${iconHtml(fi.item)}${fi.item.quantity > 1 ? `<span class="qty">${fi.item.quantity}</span>` : ""}</div>`).join("")
    : `<span class="muted">Nothing here. Drag items here to drop them.</span>`;

  let details = `<div class="muted hint">Drag items onto the doll or a slot to equip; drag equipment back to the pack to remove it.
Drop potions or scrolls on the doll to use them. Drag potions, scrolls and wands to the action bar.
Double-click (or right-click) to use / equip. Letters select; with an item selected, w wears/removes it, q quaffs (or quivers) it, r reads it, e evokes it and d drops it. Using items keeps this screen open.</div>`;
  const describe = (it: Item) => `<div class="desc-head">${iconHtml(it)}<b style="color:${isMelded(p, it) ? "#6e6e6e" : itemColour(it, p)}">${esc(itemName(it))}${isMelded(p, it) ? " (melded)" : ""}</b></div><div class="desc">${esc(itemDescription(it))}</div>`;
  const it = host.selected, lying = it ? floor.findIndex((fi) => fi.item.uid === it.uid) : -1;
  if (it && p.inventory.some((i) => i.uid === it.uid)) {
    const eq = p.isEquipped(it);
    const acts: string[] = [];
    const key = (k: string) => `<span class="hk">${k}</span>`;
    for (const a of isUsable(it)) {
      if (["wield", "wear", "put on"].includes(a)) acts.push(eq ? `<button data-act="remove">${eq === "weapon" ? "Unwield" : "Remove"} ${key("w")}</button>` : `<button data-act="equip">${a[0].toUpperCase() + a.slice(1)} ${key("w")}</button>`);
      else if (a === "quaff") acts.push(`<button data-act="quaff">Quaff ${key("q")}</button>`);
      else if (a === "read") acts.push(`<button data-act="read">Read ${key("r")}</button>`);
      else if (a === "evoke") acts.push(`<button data-act="evoke">Evoke ${key("e")}</button>`);
      else if (a === "quiver") acts.push(`<button data-act="quiver">Quiver ${key("q")}</button><button data-act="throw">Throw</button>`);
    }
    acts.push(`<button data-act="drop">Drop ${key("d")}</button>`);
    // Actions sit at the top of the scrolling details pane so they never scroll out of reach.
    details = `<div class="actions details-actions">${acts.join("")}</div>${describe(it)}`;
  } else if (lying >= 0) details = `<div class="actions details-actions"><button data-take="${lying}">Pick up</button></div>${describe(floor[lying].item)}`;

  return `<div class="inv">
    <div class="doll-pane">
      <div class="doll-title">${esc(p.playerName)} the ${esc(p.species.name)} ${esc(p.job.name)}</div>
      <div class="doll-wrap">
        <div class="doll-drop" data-drop="doll"><canvas class="doll" width="224" height="224"></canvas></div>
        ${slots}
      </div>
      <div class="doll-stats">
        <div>AC <b>${p.armourClass()}</b> &nbsp; EV <b>${p.evasion()}</b> &nbsp; SH <b>${p.shield()}</b> &nbsp; Will <b>${p.willpower()}</b></div>
        <div>Str <b>${p.str()}</b> &nbsp; Int <b>${p.int()}</b> &nbsp; Dex <b>${p.dex()}</b> &nbsp; Gold <b>${p.gold}</b></div>
        <div class="muted">rF ${res("fire")} rC ${res("cold")} rElec ${res("elec")} rPois ${res("poison")} rN ${res("neg")} rCorr ${res("acid")} SInv ${p.seeInvisible() ? "+" : "."}</div>
        ${p.runes.length || p.gems.length ? `<div>${p.runes.length ? `Runes: ${p.runes.join(", ")}` : ""} ${p.gems.length ? `Gems: ${p.gems.join(", ")}` : ""}</div>` : ""}
      </div>
    </div>
    <div class="bag-pane">
      <h2>Pack <span class="muted">(${p.inventory.length}/52) — Esc to close</span></h2>
      <div class="bag" data-drop="bag">${bag}</div>
      <h3>On the floor</h3>
      <div class="floor" data-drop="floor">${floorHtml}</div>
      <div class="details">${details}</div>
    </div>
  </div>`;
}

type DragSrc = { kind: "bag" | "slot"; item: Item; slot?: EquipSlot } | { kind: "floor"; index: number; item: Item };
let dragging: DragSrc | null = null;
/** The player whose inventory is shown (for body-specific slots). */
let curPlayer: Player | undefined;
let lastClick = { key: "", t: 0 };

function accepts(target: string, d: DragSrc, slot?: EquipSlot): boolean {
  const it = d.item;
  if (target === "slot") return !!slot && equipSlotsFor(it, curPlayer).includes(slot) && !(d.kind === "slot" && d.slot === slot);
  if (target === "doll") return d.kind !== "slot" && (equipSlotsFor(it).length > 0 || ["potion", "scroll", "book"].includes(it.cls));
  if (target === "bag") return d.kind !== "bag";
  if (target === "floor") return d.kind !== "floor";
  return false;
}

export function bindInventory(root: HTMLElement, host: InventoryHost): void {
  const g = host.game, p = g.player;
  curPlayer = p;
  const byUid = (uid: string | undefined) => p.inventory.find((i) => i.uid === Number(uid));
  const floorItems = () => g.level.itemsAt(tileX(p), tileY(p));

  const canvas = root.querySelector<HTMLCanvasElement>("canvas.doll");
  if (canvas) void drawDoll(canvas, p);

  /** Make sure a dragged floor item is in the pack first. */
  const pickUp = (d: DragSrc): Item | undefined => {
    if (d.kind !== "floor") return d.item;
    const fi = floorItems()[d.index];
    if (!fi || !g.pickUpFloorItem(fi)) return undefined;
    // Online it will be there by the time it is to be used.
    if (g.remote) return fi.item;
    // stackables may have merged into an existing stack
    return p.inventory.find((i) => i === fi.item) ?? p.inventory.find((i) => i.cls === fi.item.cls && i.sub === fi.item.sub);
  };

  const quickUse = (it: Item) => {
    const eq = p.isEquipped(it);
    if (eq) host.act("remove", it);
    else if (equipSlotsFor(it).length) host.act("equip", it);
    else if (it.cls === "potion") host.act("quaff", it);
    else if (it.cls === "scroll" || it.cls === "book") host.act("read", it);
    else if (["wand", "misc"].includes(it.cls)) host.act("evoke", it);
    else if (it.cls === "missile") host.act("quiver", it);
    else return;
    host.rerender();
  };

  const select = (it: Item | undefined) => {
    if (!it || (host.filter && !host.filter(it))) return;
    host.selected = it;
    host.rerender();
  };

  // Clicks re-render the panel, which swallows native dblclick events, so detect them by timing.
  const isDouble = (key: string) => {
    const now = performance.now();
    const dbl = lastClick.key === key && now - lastClick.t < 400;
    lastClick = dbl ? { key: "", t: 0 } : { key, t: now };
    return dbl;
  };
  root.querySelectorAll<HTMLElement>(".cell[data-uid], .slot[data-uid]").forEach((el) => {
    el.addEventListener("click", () => {
      const it = byUid(el.dataset.uid);
      if (it && isDouble(`u${it.uid}`)) quickUse(it);
      else select(it);
    });
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); const it = byUid(el.dataset.uid); if (it) quickUse(it); });
  });
  const take = (i: string | undefined) => {
    const fi = floorItems()[Number(i)];
    if (fi) { g.pickUpFloorItem(fi); host.rerender(); }
  };
  root.querySelectorAll<HTMLElement>(".cell[data-floor]").forEach((el) => {
    el.addEventListener("click", () => {
      const fi = floorItems()[Number(el.dataset.floor)];
      if (fi && isDouble(`f${fi.item.uid}`)) take(el.dataset.floor);
      else if (fi) { host.selected = fi.item; host.rerender(); }
    });
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); take(el.dataset.floor); });
  });
  root.querySelector<HTMLElement>("[data-take]")?.addEventListener("click", (e) => take((e.currentTarget as HTMLElement).dataset.take));

  // --- drag sources
  root.querySelectorAll<HTMLElement>("[draggable=true]").forEach((el) => {
    el.addEventListener("dragstart", (e) => {
      let d: DragSrc | null = null;
      if (el.dataset.floor !== undefined) {
        const fi = floorItems()[Number(el.dataset.floor)];
        if (fi) d = { kind: "floor", index: Number(el.dataset.floor), item: fi.item };
      } else {
        const it = byUid(el.dataset.uid);
        if (it) d = el.classList.contains("slot") ? { kind: "slot", item: it, slot: el.dataset.slot as EquipSlot } : { kind: "bag", item: it };
      }
      if (!d) { e.preventDefault(); return; }
      dragging = d;
      DRAG.payload = d.kind === "floor" ? null : { k: "item", uid: d.item.uid };
      e.dataTransfer?.setData("text/plain", String(d.item.uid));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      const icon = el.querySelector<HTMLElement>(".icon, .glyph");
      if (icon && e.dataTransfer) e.dataTransfer.setDragImage(icon, 24, 24);
      root.classList.add("dragging");
      root.querySelectorAll<HTMLElement>(".slot").forEach((s) => s.classList.toggle("valid", accepts("slot", d!, s.dataset.slot as EquipSlot)));
      root.querySelector(".doll-drop")?.classList.toggle("valid", accepts("doll", d));
    });
    el.addEventListener("dragend", () => {
      dragging = null;
      DRAG.payload = null;
      root.classList.remove("dragging");
      root.querySelectorAll(".valid, .over").forEach((x) => x.classList.remove("valid", "over"));
    });
  });

  // --- drop targets
  const targets: [HTMLElement, string][] = [];
  root.querySelectorAll<HTMLElement>(".slot").forEach((el) => targets.push([el, "slot"]));
  root.querySelectorAll<HTMLElement>("[data-drop]").forEach((el) => targets.push([el, el.dataset.drop!]));
  for (const [el, kind] of targets) {
    el.addEventListener("dragover", (e) => {
      if (!dragging || !accepts(kind, dragging, el.dataset.slot as EquipSlot)) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add("over");
    });
    el.addEventListener("dragleave", () => el.classList.remove("over"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove("over");
      const d = dragging;
      dragging = null;
      if (!d) return;
      if (!accepts(kind, d, el.dataset.slot as EquipSlot)) { host.error(); return; }
      let open = true;
      if (kind === "slot" || kind === "doll") {
        const it = pickUp(d);
        if (!it) { host.error(); host.rerender(); return; }
        if (kind === "slot") open = host.act("equip", it, el.dataset.slot);
        else if (equipSlotsFor(it).length) open = host.act("equip", it);
        else if (it.cls === "potion") open = host.act("quaff", it);
        else open = host.act("read", it);
        host.selected = it;
      } else if (kind === "bag") {
        if (d.kind === "slot") open = host.act("remove", d.item);
        else pickUp(d);
      } else if (kind === "floor" && d.kind !== "floor") {
        open = host.act("drop", d.item);
        if (host.selected === d.item) host.selected = null;
      }
      if (open) host.rerender();
    });
  }
}
