// Everything a player can ask for, as plain data. The interface and the keys go through act(): playing alone it is done at
// once, online it is sent to the server, which checks it and does it there. Nothing in a command is taken on trust: things
// are named by number and looked up, and whatever doesn't fit is ignored.
import { mutLevel } from "./mutations";
import { TURN_SECONDS } from "../constants";
import { DATA } from "../data";
import { F } from "../dungeon/feature";
import { useAbility } from "./abilities";
import { acquire } from "./acquire";
import { SKILLS, type Skill, tileX, tileY } from "./actor";
import { chestAt, chestInReach } from "./chests";
import type { TravelGoal } from "./explore";
import type { Game, MenuShown } from "./game";
import { startWaypoint } from "./waypoints";
import { type Item, itemName } from "./items";
import { applyReadTarget, dropItem, equipItem, evoke, memorise, quaff, read, unequipItem } from "./itemuse";
import { ACTION_SLOTS, type ActionSlot, EQUIP_SLOTS, type EquipSlot } from "./player";
import { altarGod, joinGod } from "./religion";
import { acceptInvite, inviteToParty, joinConvoy, leaveParty, standUp, startRecall, stopConvoy, toggleRest } from "./social";

export type Cmd =
  /** `sure`: even somebody who keeps a shop. */
  | { k: "attack"; sure?: 1 }
  | { k: "fire" | "interact" | "pickup" | "close" | "stairs" | "rest" | "stand" | "leaveParty" | "halt" }
  | { k: "equip"; item: number; slot?: string }
  | { k: "remove" | "quaff" | "read" | "evoke" | "quiver" | "throw" | "drop"; item: number }
  /** Pick up one thing from the floor. */
  | { k: "take"; item: number }
  /** `spoken`: said aloud, which takes no time to cast. */
  | { k: "cast"; spell: string; spoken?: 1 }
  | { k: "memorise"; spell: string }
  | { k: "ability"; id: string }
  | { k: "join"; god: string }
  | { k: "train"; skill: string }
  | { k: "spellup"; i: number }
  | { k: "target"; kind: string; item?: number; spell?: string }
  | { k: "acquire"; scroll: number; choice: number }
  | { k: "buy"; x: number; y: number; item: number }
  | { k: "chest" | "door"; x: number; y: number }
  | { k: "bar"; slots: unknown; sel: number; seen: unknown }
  | { k: "recall" | "invite" | "accept" | "decline"; who: number }
  | { k: "convoy"; goal: string }
  | { k: "waypoint"; place: string }
  | { k: "menu"; menu: unknown };

/** These take time, so online they have to wait their turn. */
export const TAKES_TIME = new Set<Cmd["k"]>(["attack", "fire", "equip", "remove", "quaff", "read", "evoke", "throw", "drop", "cast", "memorise", "ability", "acquire", "chest"]);

/** Do what the player wants, here or on the server. Returns whether it worked, as far as is known. */
export function act(g: Game, c: Cmd): boolean {
  if (g.remote) { g.remote(c); return true; }
  return runCommand(g, c);
}

const near = (g: Game, x: number, y: number, d = 2.2) => Math.hypot(x + 0.5 - g.player.px, y + 0.5 - g.player.py) < d;
const AROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function readItem(g: Game, it: Item): void {
  const res = read(g, it);
  if (!res.needsTarget) return;
  g.reading = res.needsTarget;
  g.hooks.askTarget?.(res.needsTarget, res.scroll);
}

export function runCommand(g: Game, c: Cmd): boolean {
  const p = g.player, l = g.level, shared = g.world.shared;
  if (g.over) return false;
  if (shared && TAKES_TIME.has(c.k) && !g.canAct()) return false;
  const item = "item" in c ? p.inventory.find((i) => i.uid === c.item) : undefined;
  switch (c.k) {
    case "attack": g.playerAttack(c.sure === 1); return true;
    case "fire": g.fireQuiver(); return true;
    case "interact": g.interact(); return true;
    case "pickup": g.pickUp(); return true;
    case "close":
      if (g.closeDoorNear()) return true;
      g.msg("There's no open door nearby.", "darkgrey");
      return false;
    case "stairs": g.useStairs(); return true;

    case "equip":
      if (!item || (c.slot !== undefined && !EQUIP_SLOTS.includes(c.slot as EquipSlot))) return false;
      equipItem(g, item, c.slot as EquipSlot | undefined);
      return true;
    case "remove": if (item) unequipItem(g, item); return !!item;
    case "quaff": if (item) quaff(g, item); return !!item;
    case "read": if (item) readItem(g, item); return !!item;
    case "evoke": if (item) evoke(g, item); return !!item;
    case "drop": if (item) dropItem(g, item); return !!item;
    case "quiver": case "throw":
      if (item?.cls !== "missile") return false;
      p.quiver = item.uid;
      if (c.k === "throw") g.fireQuiver();
      else g.msg(`You quiver ${itemName(item)}.`, "lightgrey");
      return true;
    case "menu": g.menu = menuFrom(c.menu); return true;
    case "take": {
      const fi = l.items.find((f) => f.item.uid === c.item);
      // A cell off is still in reach: where you are may not have got here yet.
      return !!fi && Math.abs(fi.x - tileX(p)) <= 1 && Math.abs(fi.y - tileY(p)) <= 1 && g.pickUpFloorItem(fi);
    }

    case "cast": g.castSpell(p.spells.indexOf(c.spell), c.spoken === 1); return true;
    case "memorise": return p.library.has(c.spell) && memorise(g, c.spell);
    case "ability": useAbility(g, c.id); return true;
    case "join": return (!shared || AROUND.some(([x, y]) => altarGod(l, tileX(p) + x, tileY(p) + y) === c.god)) && joinGod(g, c.god);
    case "train": {
      if (!(SKILLS as readonly string[]).includes(c.skill)) return false;
      // Gnolls learn everything at once.
      if (mutLevel(p, "MUT_DISTRIBUTED_TRAINING") > 0) { g.msg("As a gnoll, you learn every skill at once. You can't choose what to train.", "darkgrey"); return false; }
      const st = p.skills[c.skill as Skill];
      st.train = ((st.train + 1) % 3) as 0 | 1 | 2;
      return true;
    }
    case "spellup":
      if (!(Number.isInteger(c.i) && c.i > 0 && c.i < p.spells.length)) return false;
      [p.spells[c.i - 1], p.spells[c.i]] = [p.spells[c.i], p.spells[c.i - 1]];
      return true;

    case "target": {
      // Only once, and only for the scroll that asked.
      const kind = g.reading;
      if (!kind || kind !== c.kind || kind === "acquirement") return false;
      g.reading = undefined;
      applyReadTarget(g, kind, kind === "amnesia" ? (p.spells.includes(c.spell ?? "") ? c.spell : undefined) : item);
      return true;
    }
    case "acquire": {
      const scroll = p.inventory.find((i) => i.uid === c.scroll), choice = p.acquireOffer?.find((i) => i.uid === c.choice);
      if (scroll?.sub !== "SCR_ACQUIREMENT" || !choice || !acquire(g, scroll, choice)) return false;
      p.attackCooldown = Math.max(p.attackCooldown, TURN_SECONDS);
      return true;
    }
    case "buy": {
      const s = near(g, c.x, c.y) ? l.shops.get(l.idx(c.x, c.y)) : undefined;
      const i = s ? s.stock.findIndex((it) => it.uid === c.item) : -1;
      if (!s || i < 0) { g.msg("That is no longer for sale.", "darkgrey"); return false; }
      return g.buyFromShop(s, i);
    }
    case "chest": {
      const chest = chestAt(l, c.x, c.y);
      if (chest && !chest.open && (chest === chestInReach(g) || near(g, c.x, c.y, 1.2))) g.openChest(chest);
      return !!chest;
    }
    case "door": if (near(g, c.x, c.y)) g.openDoor(c.x, c.y); return true;
    case "bar": return setBar(g, c.slots, c.sel, c.seen);
    case "waypoint": startWaypoint(g, c.place); return true;
  }

  // The rest is for playing with others.
  if (!shared) return false;
  switch (c.k) {
    case "rest": toggleRest(g); return true;
    case "stand": standUp(g); return true;
    case "recall": startRecall(g, c.who); return true;
    case "invite": inviteToParty(g, c.who); return true;
    case "accept": acceptInvite(g, c.who); return true;
    case "decline": return g.invites.delete(c.who);
    case "leaveParty": leaveParty(g); return true;
    case "convoy":
      if (g.world.rules!.mode !== "coop" || !["explore", "down", "up"].includes(c.goal)) return false;
      joinConvoy(g, c.goal as TravelGoal | "explore");
      return true;
    case "halt": stopConvoy(g.world, g); return true;
    default: return false;
  }
}

function isSlot(s: unknown): s is ActionSlot {
  if (!s || typeof s !== "object") return false;
  const o = s as ActionSlot, short = (v: unknown) => typeof v === "string" && v.length < 60;
  if (o.k === "item") return short(o.cls) && short(o.sub) && Object.keys(o).length === 3;
  return (o.k === "ability" || o.k === "spell" && Object.hasOwn(DATA.spells, o.id)) && short(o.id) && Object.keys(o).length === 2;
}

/** The action bar is arranged where it is shown; this remembers it. */
function setBar(g: Game, slots: unknown, sel: number, seen: unknown): boolean {
  const p = g.player;
  if (!Array.isArray(slots) || slots.length !== ACTION_SLOTS || !slots.every((s) => s === null || isSlot(s))) return false;
  if (!Array.isArray(seen) || seen.length > 1500 || !seen.every((s) => typeof s === "string" && s.length < 80)) return false;
  p.actionBar = slots as (ActionSlot | null)[];
  p.actionSel = Number.isInteger(sel) && sel >= 0 && sel < ACTION_SLOTS ? sel : 0;
  p.barSeen = new Set(seen as string[]);
  return true;
}

/** Whether something received looks like a command at all: flat, with short strings and finite numbers. */
export function isCommand(c: unknown): c is Cmd {
  if (!c || typeof c !== "object" || typeof (c as Cmd).k !== "string") return false;
  const bar = (c as Cmd).k === "bar", menu = (c as Cmd).k === "menu";
  return Object.entries(c).every(([k, v]) => (typeof v === "string" ? v.length < 64 : typeof v === "number" ? Number.isFinite(v) : bar && (k === "slots" || k === "seen") || menu && k === "menu"));
}

const MENUS = ["inventory", "spells", "skills", "character", "select", "shop", "god", "acquire", "waypoints"];
/** What a player says they have open, taken only as far as it makes sense: it goes on to whoever watches them. */
function menuFrom(v: unknown): MenuShown | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>, out: MenuShown = { k: "" };
  if (typeof o.k !== "string" || !MENUS.includes(o.k)) return null;
  out.k = o.k;
  const text = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : undefined);
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.trunc(x) : undefined);
  if (o.bag === "potions" || o.bag === "usable") out.bag = o.bag;
  for (const k of ["sel", "x", "y"] as const) { const n = num(o[k]); if (n !== undefined) out[k] = n; }
  const god = text(o.god, 40), title = text(o.title, 120), info = text(o.info, 60);
  if (god) out.god = god;
  if (o.altar === 1) out.altar = 1;
  if (title) out.title = title;
  if (info) out.info = info;
  if (Array.isArray(o.opts)) out.opts = o.opts.slice(0, 40).map((s) => text(s, 100) ?? "");
  return out;
}
