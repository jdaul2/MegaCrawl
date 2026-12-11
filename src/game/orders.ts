// What people tell bots to do, said or written: "Wren, pick up the sword", "wear that", "loot", "give me the potions",
// "drop everything", "wait here", "follow me", "what have you got?". A bot called by name always listens; otherwise the
// nearest one does, or all of them if everyone is meant. Words that only sound like an order, with nothing to do them to,
// are left to the talk.
import { tileX, tileY } from "./actor";
import type { Bot, Order } from "./bot";
import type { Game } from "./game";
import { type Item, baseName, itemName } from "./items";
import type { Monster } from "./monster";
import { hiredHere, mercCanUse, mercTakes } from "./mercs";

type Kind = "list" | "loot" | "give" | "drop" | "equip" | "take" | "stay" | "follow";

/** The first that fits is meant. */
const VERBS: [RegExp, Kind][] = [
  [/\b(what (do|have) you (got|have|carry|carrying)|what are you carrying|what you got|inventory|your (pack|bag|stuff|things|gear|loot))\b/, "list"],
  [/\b(loot|plunder|grab (everything|it all|all)|take (everything|it all|all)|pick (everything|it all|all) up|pick up (everything|it all|all)|collect (everything|it all|the loot))\b/, "loot"],
  [/\b(give( me)?|hand (me|over|it|that|those)|pass (me|it|that)|bring (me|it|that|those))\b/, "give"],
  [/\b(drop|put down|get rid of|throw away)\b/, "drop"],
  [/\b(equip|wear|wield|put on|try on|use)\b/, "equip"],
  [/\b(pick up|pick|take|grab|fetch|get)\b/, "take"],
  [/\b(wait( here| there)?|stay( here| there| put)?|hold (on|up|here|position)|stop here|don't move|stand (still|here|guard))\b/, "stay"],
  [/\b(follow( me)?|come (here|on|with me|back|along)|let's go|with me|regroup|to me)\b/, "follow"],
];

const ALL = /\b(everyone|everybody|all of you|you all|y'all|guys|team|bots)\b/;
const EVERYTHING = /\b(everything|it all|all of it|all your|all the|all)\b/;
const NOT_THE_THING = new Set(["the", "a", "an", "that", "this", "it", "those", "these", "them", "up", "me", "please", "for", "to", "you", "your", "my", "some", "one", "there",
  "here", "over", "now", "and", "on", "of", "go", "can", "could", "would", "will", "pick", "take", "grab", "fetch", "get", "equip", "wear", "wield", "put", "try", "use", "give",
  "hand", "pass", "bring", "drop", "down", "rid", "throw", "away", "hey", "ok", "okay", "just", "thing", "item", "with", "off", "in", "from", "floor", "ground", "yourself"]);

/** The words for what kind of thing something is, besides its name. */
const KINDS: Record<string, string> = {
  weapon: "weapon blade", armour: "armour armor gear", jewellery: "jewellery jewelry trinket", potion: "potion drink", scroll: "scroll", wand: "wand",
  book: "book tome", staff: "staff stave", misc: "device thing", missile: "ammo ammunition missile", talisman: "talisman", gold: "gold money coins",
};

const words = (s: string) => s.split(/[^a-z']+/).filter(Boolean).map((w) => w.replace(/'s$/, "").replace(/(?<=[a-z]{3})(es|s)$/, ""));

/** How well the words fit the thing: 0 not at all, 1 every word. */
function fit(it: Item, said: string[]): number {
  const name = new Set(words(`${itemName(it)} ${baseName(it)} ${KINDS[it.cls] ?? ""} ${it.art && !it.art.unrand ? "artefact" : ""}`.toLowerCase()));
  const n = said.filter((w) => name.has(w)).length;
  return n / said.length;
}

/** The one that fits best, or several equally well. */
function best(items: Item[], said: string[]): Item[] {
  let top = 0, all: Item[] = [];
  for (const it of items) {
    const f = fit(it, said);
    if (f > top + 1e-9) { top = f; all = [it]; } else if (f > 0 && Math.abs(f - top) < 1e-9) all.push(it);
  }
  return top >= 0.5 ? all : [];
}

const callOf = (o: Game) => words(o.player.playerName.toLowerCase())[0];

/** The bots that are meant, and whoever answers for them. */
function addressed(g: Game, low: string, kind: Kind): Game[] {
  const p = g.player, said = words(low);
  // The group hears where to be from anywhere on the level.
  const far = kind === "stay" || kind === "follow";
  const near = g.world.games.filter((o) => o.bot && !o.over && o.level === g.level && (Math.hypot(o.player.px - p.px, o.player.py - p.py) < 13 || far));
  const named = near.filter((o) => said.includes(callOf(o)));
  if (named.length) return named;
  // Unless they are called, an order is short: "wait here", not a story about waiting.
  if (["stay", "follow", "loot"].includes(kind) && said.length > 4) return [];
  if (ALL.test(low) || kind === "stay" || kind === "follow") return near;
  const aim = g.aimTarget?.avatarOf?.bot;
  const d = (o: Game) => Math.hypot(o.player.px - p.px, o.player.py - p.py);
  return near.filter((o) => o.bot === aim).concat(near.sort((a, b) => d(a) - d(b))).slice(0, 1);
}

/** What lies about that the speaker could mean: near them or the bot, and seen. */
function lying(g: Game, b: Game, r = 9): { item: Item; x: number; y: number }[] {
  const p = g.player, q = b.player, l = g.level;
  return l.items.filter(({ x, y }) => l.explored[l.idx(x, y)] && (Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py) < r && l.los(tileX(p), tileY(p), x, y) || Math.hypot(x + 0.5 - q.px, y + 0.5 - q.py) < r && l.los(tileX(q), tileY(q), x, y)));
}

/** "That": what the speaker looks at, or stands on. */
function pointedAt(g: Game, all: { item: Item; x: number; y: number }[]): Item | undefined {
  const p = g.player;
  let top: Item | undefined, score = Infinity;
  for (const { item, x, y } of all) {
    const d = Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py), a = Math.atan2(p.px - x - 0.5, p.py - y - 0.5), off = Math.abs(Math.atan2(Math.sin(a - p.yaw), Math.cos(a - p.yaw)));
    if (d > 8 || d > 1.2 && off > 0.5) continue;
    const s = d < 1.2 ? 0 : off * 6 + d * 0.3;
    if (s < score) { score = s; top = item; }
  }
  return top;
}

const firstName = (m: Monster) => words((m.customName ?? "").toLowerCase())[0];

/** Orders to mercenaries you have paid (outside Private Co-op, where they are bots): the same as to bots, as far as they go. */
function orderHired(g: Game, low: string, kind: Kind, hit: RegExp, ms: Monster[], named: boolean): Monster | null | undefined {
  const p = g.player, m = ms[0], name = firstName(m) ? m.customName!.split(" ")[0] : m.name(true);
  const after = low.slice(low.search(hit) + (low.match(hit)?.[0].length ?? 0));
  const said = words(after).filter((w) => !NOT_THE_THING.has(w) && !ms.some((o) => firstName(o) === w));
  const every = EVERYTHING.test(after);
  const tell = (s: string, c = "yellow") => { g.msg(s, c); return null; };
  const kit = (o: Monster) => [o.inv.weapon, o.inv.armour, o.inv.missile].filter((i): i is Item => !!i);
  const slotOf = (o: Monster, it: Item) => (["weapon", "armour", "missile"] as const).find((k) => o.inv[k] === it)!;
  switch (kind) {
    case "stay":
      for (const o of ms) { o.marks.set("merc_stay", 1); o.marks.set("merc_sx", o.tx); o.marks.set("merc_sy", o.ty); o.marks.delete("merc_fetch"); }
      return m;
    case "follow":
      for (const o of ms) for (const k of ["merc_stay", "merc_fetch"]) o.marks.delete(k);
      return m;
    case "list": {
      const things = kit(m).map((i) => itemName(i, { article: true }));
      return tell(things.length ? `${name} carries ${things.join(", ")}.` : `${name} carries nothing but the clothes on their back.`, "lightgrey");
    }
    case "loot": return tell(`${name} won't haul loot for you. They were paid to fight.`, "darkgrey");
    case "take": case "equip": {
      const near = g.level.items.filter(({ x, y }) => g.level.explored[g.level.idx(x, y)] && Math.hypot(x + 0.5 - p.px, y + 0.5 - p.py) < 9 && g.level.los(tileX(p), tileY(p), x, y));
      const it = said.length ? best(near.map((f) => f.item), said)[0] : pointedAt(g, near);
      if (!it) return named ? tell(`${name} doesn't see ${said.length ? "any such thing" : "what you mean"}.`, "darkgrey") : undefined;
      if (!mercCanUse(it)) return tell(`${name} has no use for ${itemName(it, { article: true })}.`, "darkgrey");
      m.marks.delete("merc_stay");
      m.marks.set("merc_fetch", it.uid);
      m.marks.set("merc_fetch_t", g.time + 30);
      return m;
    }
    case "give": case "drop": {
      const these = every && !said.length ? kit(m) : said.length ? (every ? kit(m).filter((i) => fit(i, said) >= 0.5) : best(kit(m), said).slice(0, 1)) : [];
      if (!these.length) return named || said.length ? tell(`${name} has ${said.length ? "no such thing" : "nothing to spare"}.`, "darkgrey") : undefined;
      for (const it of these) {
        m.inv[slotOf(m, it)] = undefined;
        if (kind === "drop" || !p.addItem(it)) g.level.dropItem(it, kind === "drop" ? m.tx : tileX(p), kind === "drop" ? m.ty : tileY(p));
        if (it.cls === "weapon") m.marks.set("merc_w", -1);
      }
      g.msg(`${name} ${kind === "give" ? "hands you" : "drops"} ${these.map((i) => itemName(i, { article: true })).join(", ")}.`, "lightgrey");
      return m;
    }
  }
}

/** If it was an order to a bot or a mercenary: who answers it (they say they will), or null if they answer in writing. Runs in the speaker's view. */
export function giveOrders(g: Game, text: string): Monster | null | undefined {
  const low = text.toLowerCase().replace(/[‘’]/g, "'").replace(/\barmor\b/g, "armour");
  const hit = VERBS.find(([re]) => re.test(low));
  if (!hit) return undefined;
  const kind = hit[1], bots = addressed(g, low, kind), all = words(low);
  // Mercenaries you have paid: called by name, or the nearest when no bot is meant; "wait" and "follow" are for everyone.
  const p = g.player, mercs = hiredHere(g), d = (o: Monster) => Math.hypot(o.px - p.px, o.py - p.py);
  const namedMercs = mercs.filter((o) => all.includes(firstName(o))), namedBot = bots.some((o) => all.includes(callOf(o)));
  if (namedMercs.length && !namedBot) return orderHired(g, low, kind, hit[0], namedMercs, true);
  const short = !(["stay", "follow", "loot"].includes(kind) && all.length > 4);
  if (mercs.length && short && (kind === "stay" || kind === "follow")) {
    const r = orderHired(g, low, kind, hit[0], mercs, false);
    if (!bots.length) return r;
  }
  if (!bots.length) {
    const near = mercs.filter((o) => d(o) < 13).sort((a, b) => d(a) - d(b));
    const aim = near.find((o) => o === g.aimTarget);
    return near.length && short ? orderHired(g, low, kind, hit[0], aim ? [aim] : near.slice(0, 1), false) : undefined;
  }
  const b = bots[0], bot = b.bot as Bot, name = b.player.playerName, mine = b.player.inventory;
  const named = words(low).includes(callOf(b));
  const after = low.slice(low.search(hit[0]) + (low.match(hit[0])?.[0].length ?? 0));
  const said = words(after).filter((w) => !NOT_THE_THING.has(w) && !g.world.games.some((o) => o.bot && callOf(o) === w));
  const every = EVERYTHING.test(after);
  const answer = () => g.level.monsters.find((m) => m.avatarOf?.bot === bot) ?? null;
  const tell = (s: string, c = "yellow") => { g.msg(s, c); return null; };
  const order = (o: Order) => { for (const x of kind === "stay" || kind === "follow" ? bots : [b]) (x.bot as Bot).order(o); return answer(); };

  switch (kind) {
    case "list": {
      const things = mine.map((i) => `${itemName(i)}${b.player.isEquipped(i) ? " (in use)" : ""}`);
      return tell(`${name} has ${b.player.gold} gold${things.length ? `, and ${things.join(", ")}` : ""}.`, "lightgrey");
    }
    case "stay": case "follow": return order({ k: kind, by: g });
    case "loot": {
      const all = lying(g, b, 8).filter(({ item }) => !["gold", "rune", "gem", "orb"].includes(item.cls)).map((f) => f.item);
      if (!all.length) return named ? tell(`${name} sees nothing to pick up.`, "darkgrey") : undefined;
      return order({ k: "take", uids: all.slice(0, Math.max(0, 45 - mine.length)).map((i) => i.uid), by: g });
    }
    case "take": case "equip": {
      const floor = lying(g, b), own = kind === "equip" ? mine.filter((i) => !b.player.isEquipped(i)) : [];
      let pick = said.length ? best(own, said)[0] : undefined;
      let there = pick ? [] : said.length ? (every ? floor.filter((f) => fit(f.item, said) >= 0.5).map((f) => f.item) : best(floor.map((f) => f.item), said).slice(0, 1)) : [pointedAt(g, floor)].filter((i): i is Item => !!i);
      if (!pick && !there.length && kind === "take" && every) there = floor.filter(({ item }) => item.cls !== "gold").map((f) => f.item);
      if (pick) return order({ k: "equip", uid: pick.uid, by: g });
      const worn = kind === "equip" && said.length ? best(mine.filter((i) => b.player.isEquipped(i)), said)[0] : undefined;
      if (!there.length && worn) return tell(`${name} is already using ${itemName(worn, { article: true })}.`, "darkgrey");
      if (!there.length) return named ? tell(`${name} doesn't see ${said.length ? "any such thing" : "what you mean"}.`, "darkgrey") : undefined;
      if (kind === "equip") return order({ k: "equip", uid: there[0].uid, by: g });
      return order({ k: "take", uids: there.map((i) => i.uid), by: g });
    }
    case "give": case "drop": {
      const loose = mine.filter((i) => !b.player.isEquipped(i));
      const these = every && !said.length ? loose : said.length ? (every ? mine.filter((i) => fit(i, said) >= 0.5) : best(mine, said).slice(0, 1)) : [];
      if (!these.length) return named || said.length && mine.length ? tell(`${name} has ${said.length ? "no such thing" : "nothing to spare"}.`, "darkgrey") : undefined;
      return order({ k: kind, uids: these.map((i) => i.uid), by: g });
    }
  }
}

