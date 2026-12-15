// Mercenaries: adventurers for hire, in every mode, found near shops or about the dungeon, where they fight whatever comes
// at them. They are as strong as the floor they are on asks. Pressed twice with E, one comes along for gold: in Private
// Co-op they join your group as a bot like the others (bot.ts), as long as the group isn't full; anywhere else they follow
// you as a companion of yours alone, a few at a time. Who dies in your pay is gone for good. Attacked before that, they are
// enemies like others.
import { DATA } from "../data";
import { isSolid } from "../dungeon/feature";
import { absDepth } from "../dungeon/population";
import { MERC, isMerc, mine, tileX, tileY } from "./actor";
import { randomCharacter } from "./bot";
import type { Game } from "./game";
import { type Item, armourSlot, itemName, newItem } from "./items";
import { Monster } from "./monster";
import { godForbidsAllies } from "./religion";
import { rand, random2, randomRange } from "../rng";
import { talkOn } from "./talk";
import { PRIVATE } from "./world";

export { isMerc };

/** Who can be met, and as what they are seen until they are hired. */
const LOOKS: Record<string, string> = {
  SP_HUMAN: "MONS_HUMAN", SP_DEEP_ELF: "MONS_ELF", SP_MOUNTAIN_DWARF: "MONS_DWARF", SP_GNOLL: "MONS_GNOLL", SP_KOBOLD: "MONS_KOBOLD", SP_MERFOLK: "MONS_MERFOLK", SP_MINOTAUR: "MONS_MINOTAUR",
  SP_NAGA: "MONS_NAGA", SP_SPRIGGAN: "MONS_SPRIGGAN", SP_TENGU: "MONS_TENGU", SP_TROLL: "MONS_TROLL", SP_ONI: "MONS_ONI", SP_DEMONSPAWN: "MONS_DEMONSPAWN", SP_BASE_DRACONIAN: "MONS_DRACONIAN",
  SP_BARACHI: "MONS_BARACHI", SP_ARMATAUR: "MONS_ARMATAUR", SP_FORMICID: "MONS_FORMICID",
};
/** How far from where they were met they go of their own accord. */
const HOME = 4;

/** What one of them is, kept with them so that it lasts: a character to be, and where they belong. */
export interface Hire { name: string; species: string; job: string; weapon?: string; xl: number; price: number }

/** The gold they ask: more for more experience. */
export const priceOf = (xl: number): number => Math.round((30 + 45 * xl + 4 * xl * xl) / 5) * 5;

/** As experienced as the floor asks: a little more than its depth. */
export function levelFor(branch: string, depth: number): number {
  return Math.max(1, Math.min(27, Math.round(absDepth(branch, depth) * 1.4) + random2(3) - 1));
}

export function hireOf(m: Monster): Hire | undefined {
  if (!isMerc(m)) return undefined;
  const sp = Object.keys(DATA.species)[m.marks.get("merc_sp") ?? -1], job = Object.keys(DATA.jobs)[m.marks.get("merc_job") ?? -1], xl = m.marks.get("merc_xl") ?? 1, w = m.marks.get("merc_w");
  if (!sp || !job) return undefined;
  return { name: m.customName!.slice(0, -MERC.length), species: sp, job, weapon: w === undefined ? undefined : w < 0 ? "unarmed" : Object.keys(DATA.items.weapons)[w], xl, price: m.marks.get("merc_free") ? 0 : priceOf(xl) };
}

/** Somebody to be met at (x, y). `taken`: names that are in use. */
export function makeMerc(g: Game, x: number, y: number, taken: string[]): Monster | undefined {
  const l = g.level;
  let c = randomCharacter(taken);
  for (let i = 0; i < 20 && !DATA.monsters[LOOKS[c.species] ?? ""]; i++) c = randomCharacter(taken);
  const def = DATA.monsters[LOOKS[c.species] ?? ""];
  if (!def) return undefined;
  const xl = levelFor(l.branch, l.depth), m = new Monster(def, x, y);
  m.team = "neutral";
  m.state = "wander";
  m.customName = c.name + MERC;
  m.placedByVault = true;
  m.maxHp = m.hp = Math.max(m.maxHp, 12 + 9 * xl);
  m.marks.set("hd", Math.max(def.hd, xl));
  m.marks.set("merc_sp", Object.keys(DATA.species).indexOf(c.species));
  m.marks.set("merc_job", Object.keys(DATA.jobs).indexOf(c.job));
  m.marks.set("merc_xl", xl);
  m.marks.set("merc_hx", x);
  m.marks.set("merc_hy", y);
  if (c.weapon) m.marks.set("merc_w", c.weapon === "unarmed" ? -1 : Object.keys(DATA.items.weapons).indexOf(c.weapon));
  if (c.weapon?.startsWith("WPN_")) m.inv.weapon = Object.assign(newItem("weapon", c.weapon), { plus: Math.floor(xl / 5) });
  l.placeMonster(m, x, y);
  return m;
}

/** On a new floor: now and then somebody near a shop, or about the place, perhaps among enemies. */
export function placeMercs(g: Game): void {
  const l = g.level;
  if (PRIVATE.includes(l.branch) || l.branch === "BRANCH_ZOT" && l.depth >= 5) return;
  const n = rand() < 0.35 ? (rand() < 0.25 ? 2 : 1) : 0, taken = [...g.world.games.map((o) => o.player.playerName), ...l.monsters.flatMap((m) => (m.customName ? [m.customName.split(" ")[0]] : []))];
  const free = (x: number, y: number) => l.inBounds(x, y) && !isSolid(l.get(x, y)) && !l.monsterAt(x, y) && !l.traps.has(l.idx(x, y)) && l.stairs.every((s) => Math.hypot(s.x - x, s.y - y) > 4);
  const near = (cx: number, cy: number, r: number) => {
    for (let i = 0; i < 40; i++) { const x = cx + random2(2 * r + 1) - r, y = cy + random2(2 * r + 1) - r; if (free(x, y) && l.los(cx, cy, x, y)) return [x, y] as const; }
    return undefined;
  };
  const shops = [...l.shops.values()], foes = l.monsters.filter((m) => m.team === "hostile" && !m.isFirewood() && !m.def.unique);
  for (let i = 0; i < n; i++) {
    const r = rand(), s = shops[random2(shops.length)], f = foes[random2(foes.length)];
    const at = (s && r < 0.6 ? near(s.x, s.y, 3) : f && r < 0.85 ? near(f.tx, f.ty, 4) : undefined) ?? l.randomFloor((x, y) => free(x, y));
    if (!at) continue;
    const m = makeMerc(g, at[0], at[1], taken);
    if (m) taken.push(m.customName!.split(" ")[0]);
  }
}

/** Nothing to fight: they pace about where they were met, hail whoever comes by, and step out of their way. Returns energy spent. */
export function mercIdle(g: Game, m: Monster, step: (x: number, y: number) => number): number {
  const l = g.level, p = g.player, hx = m.marks.get("merc_hx") ?? m.tx, hy = m.marks.get("merc_hy") ?? m.ty;
  m.state = "wander";
  const d = Math.hypot(p.px - m.px, p.py - m.py), sees = g.seen.has(m.uid);
  const free = (x: number, y: number) => l.inBounds(x, y) && !isSolid(l.get(x, y)) && !l.monsterAt(x, y) && !l.traps.has(l.idx(x, y)) && !(x === tileX(p) && y === tileY(p));
  // Right in somebody's way, whoever's turn this is: they make room. Short of that you may come up close to talk.
  const bump = (g.floor?.games ?? [g]).filter((v) => !v.over).map((v) => v.player).sort((a, b) => Math.hypot(a.px - m.px, a.py - m.py) - Math.hypot(b.px - m.px, b.py - m.py))[0] ?? p;
  const near = Math.hypot(bump.px - m.px, bump.py - m.py);
  // Bodies keep about 0.7 apart, so this is as good as touching.
  if (near < 0.85) {
    let best: [number, number] | undefined, far = near;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = m.tx + dx, y = m.ty + dy, f = Math.hypot(x + 0.5 - bump.px, y + 0.5 - bump.py);
      if ((dx || dy) && free(x, y) && !(x === tileX(bump) && y === tileY(bump)) && f > far) { far = f; best = [x, y]; }
    }
    if (best) return step(best[0], best[1]);
  }
  // Somebody comes by: they have something to say to them, and wait to hear back.
  if (sees && d < 5.5) {
    if (!m.marks.get("merc_met")) { if (talkOn(g, m, "mercHail")) m.marks.set("merc_met", 1); }
    else if (g.time > (m.marks.get("merc_chat") ?? 0)) { m.marks.set("merc_chat", g.time + randomRange(25, 50)); if (rand() >= 0.4 || !talkOn(g, m, "rumor")) talkOn(g, m, "mercIdle"); }
    m.marks.set("merc_rest", g.time + 2);
    return 0;
  }
  if (Math.hypot(m.tx - hx, m.ty - hy) > HOME) return step(hx, hy);
  // Pacing about: somewhere near, a while there, and on again.
  const gx = m.marks.get("merc_gx"), gy = m.marks.get("merc_gy");
  if (gx !== undefined && gy !== undefined && (m.tx !== gx || m.ty !== gy)) {
    const s = free(gx, gy) ? step(gx, gy) : 0;
    if (s) return s;
    m.marks.delete("merc_gx");
  }
  if (g.time < (m.marks.get("merc_rest") ?? 0)) return 0;
  m.marks.set("merc_rest", g.time + randomRange(3, 9));
  for (let i = 0; i < 12; i++) {
    const x = hx + random2(2 * HOME + 1) - HOME, y = hy + random2(2 * HOME + 1) - HOME;
    if (free(x, y) && Math.hypot(x - hx, y - hy) <= HOME && l.los(hx, hy, x, y)) { m.marks.set("merc_gx", x); m.marks.set("merc_gy", y); break; }
  }
  if (sees && rand() < 0.15) talkOn(g, m, "mercIdle");
  return 0;
}

/** Somebody on this floor has the Orb of Zot: no one for hire can stay neutral about that. Turns `m` on them if so. */
export function orbGreed(g: Game, m: Monster): boolean {
  if (!isMerc(m) || !(g.floor?.games ?? [g]).some((o) => o.player.hasOrb && !o.over)) return false;
  const seen = (g.floor?.games ?? [g]).filter((o) => o.seen.has(m.uid));
  if (seen.length) talkOn(g, m, "mercOrb");
  m.team = "hostile";
  m.state = "hunt";
  m.shouted = true;
  for (const k of ["merc_gx", "merc_gy", "merc_rest", "merc_chat"]) m.marks.delete(k);
  for (const o of seen) o.msg(`${m.name(true).replace(/^the /, "")} sees what you carry, and turns on you!`, "lightred");
  return true;
}

/** They mend as people do, rather than as monsters (which don't, but at a campfire: see habits.ts). */
export function mercMend(m: Monster, dt: number): void {
  if (m.hp >= m.maxHp) { m.marks.delete("merc_mend"); return; }
  const r = (m.marks.get("merc_mend") ?? 0) + dt * Math.max(1, m.maxHp / 60), whole = Math.floor(r);
  m.hp = Math.min(m.maxHp, m.hp + whole);
  m.marks.set("merc_mend", r - whole);
}

/** The one for hire you stand by and face. */
export function mercInReach(g: Game, reach = 2.4): Monster | undefined {
  const p = g.player;
  let best: Monster | undefined, score = Infinity;
  for (const o of g.level.monsters) {
    if (!isMerc(o) || !o.alive() || !g.seen.has(o.uid)) continue;
    const dx = o.px - p.px, dy = o.py - p.py, d = Math.hypot(dx, dy);
    if (d > reach) continue;
    const s = d - (d > 0.01 ? (dx * g.aimX + dy * g.aimY) / d : 1);
    if (s < score) { score = s; best = o; }
  }
  return best;
}

const asked = new WeakMap<Game, { uid: number; at: number }>();

/** E by one for hire: the first time they say what they ask, the second time they come along if they can. */
export function offerMerc(g: Game, m: Monster): void {
  const h = hireOf(m), name = m.customName ? m.customName.split(" ")[0] : m.name(true);
  if (!h) return;
  const what = `${name}, a level ${h.xl} ${DATA.species[h.species]?.name ?? ""} ${DATA.jobs[h.job]?.name ?? ""}`.replace(/ +/g, " ");
  const a = asked.get(g);
  if (!a || a.uid !== m.uid || g.time - a.at > 10) {
    asked.set(g, { uid: m.uid, at: g.time });
    g.msg(h.price ? `${what}, will ${g.world.hire ? "join your group" : "fight at your side"} for ${h.price} gold. Press E again to hire them.${g.player.gold < h.price ? ` You have ${g.player.gold}.` : ""}` : `${what}, owes you their freedom. Press E again and they come along, for nothing.`, "yellow");
    return;
  }
  asked.delete(g);
  if (g.player.gold < h.price) { g.msg(`You can't afford ${name}: ${h.price} gold, and you have ${g.player.gold}.`, "lightred"); return; }
  const no = g.world.hire ? g.world.hire(g, h, tileX(m), tileY(m)) : follow(g, m, name);
  if (no) { g.msg(no, "lightred"); return; }
  g.player.gold -= h.price;
  if (g.world.hire) g.removeMonster(m);
  g.msg(h.price ? `You hire ${what}, for ${h.price} gold. Should they die, they won't be back.` : `${what}, comes along with you. Should they die, they won't be back.`, "lightgreen");
}

/** Let out of a locked cell (keys.ts): they come along for nothing, or, if they can't just now, will whenever asked. */
export function freeMerc(g: Game, m: Monster): void {
  const h = hireOf(m), name = m.customName ? m.customName.split(" ")[0] : m.name(true);
  m.marks.delete("merc_jailed");
  m.marks.set("merc_free", 1);
  if (!h) return;
  const what = `${name}, a level ${h.xl} ${DATA.species[h.species]?.name ?? ""} ${DATA.jobs[h.job]?.name ?? ""}`.replace(/ +/g, " ");
  const no = g.world.hire ? g.world.hire(g, { ...h, price: 0 }, tileX(m), tileY(m)) : follow(g, m, name);
  if (no) { g.msg(`${what}, is free, and would come along with you for nothing: ${no}`, "yellow"); return; }
  if (g.world.hire) g.removeMonster(m);
  g.msg(`${what}, steps out of the cell, free, and comes along with you for nothing.`, "lightgreen");
}

/** How many companions one can pay at a time, where there is no group to join. */
export const MAX_HIRED = 3;

/** One you have paid to fight at your side, as the party screen shows them. */
export interface Hired { uid: number; name: string; kind: string; hd: number; hp: number; maxHp: number }
/** Those you have hired, outside Private Co-op, who are with you on this floor. */
export function hiredOf(g: Game): Hired[] {
  const p = g.player;
  return g.level.monsters.filter((o) => o.marks.get("hired") && mine(p, o) && o.alive())
    .map((m) => {
      // Who they were when you met them: the character, not the creature they look like.
      const sp = DATA.species[Object.keys(DATA.species)[m.marks.get("merc_sp") ?? -1]], job = DATA.jobs[Object.keys(DATA.jobs)[m.marks.get("merc_job") ?? -1]];
      return { uid: m.uid, name: m.customName ?? m.name(false), kind: sp && job ? `${sp.name} ${job.name}` : m.def.name, hd: m.marks.get("merc_xl") ?? m.def.hd, hp: Math.max(0, Math.ceil(m.hp)), maxHp: m.maxHp };
    });
}

/** Hired where there is no group to join: they come along as a companion of yours. Returns why not. */
function follow(g: Game, m: Monster, name: string): string | undefined {
  const p = g.player, forbid = godForbidsAllies(p);
  if (forbid) return forbid;
  if (g.level.monsters.filter((o) => o.marks.get("hired") && mine(p, o) && o.alive()).length >= MAX_HIRED) return `You can't pay more than ${MAX_HIRED} at once.`;
  m.team = "player";
  if (g.world.shared) m.lord = p;
  m.customName = name;
  m.state = "hunt";
  m.marks.set("hired", 1);
  for (const k of ["merc_hx", "merc_hy", "merc_gx", "merc_gy", "merc_rest", "merc_chat"]) m.marks.delete(k);
  return undefined;
}

/** Those you have hired, outside Private Co-op, on this floor. */
export const hiredHere = (g: Game): Monster[] => g.level.monsters.filter((o) => o.marks.get("hired") && mine(g.player, o) && o.alive());

/** What a hired hand can use of what lies about: a weapon, body armour, or something to throw. */
export function mercCanUse(it: Item): boolean {
  return it.cls === "weapon" || it.cls === "missile" || it.cls === "armour" && armourSlot(it.sub) === "SLOT_BODY_ARMOUR";
}

/** Put it to use, and what it replaces down where they stand. */
export function mercTakes(g: Game, m: Monster, it: Item): void {
  const slot = it.cls === "weapon" ? "weapon" : it.cls === "armour" ? "armour" : "missile", old = m.inv[slot];
  if (old) g.level.dropItem(old, m.tx, m.ty);
  m.inv[slot] = it;
  if (slot === "weapon") m.marks.set("merc_w", Object.keys(DATA.items.weapons).indexOf(it.sub));
}

/** How long one of yours may be out of reach before they find their way back to you, in seconds. */
const LOST = 8;

/**
 * Nothing to fight, and in your pay: they do as they were told (wait somewhere, fetch something), keep up with you, and
 * if they can't, they find their way back to you a little later. Returns energy spent, or undefined to just follow.
 */
export function hiredAct(g: Game, m: Monster, step: (x: number, y: number, toPlayer: boolean) => number): number | undefined {
  const l = g.level, p = g.player, d = Math.hypot(p.px - m.px, p.py - m.py);
  const fetch = m.marks.get("merc_fetch");
  if (fetch !== undefined) {
    const f = l.items.find((o) => o.item.uid === fetch);
    if (!f || g.time > (m.marks.get("merc_fetch_t") ?? 0)) m.marks.delete("merc_fetch");
    else if (f.x === m.tx && f.y === m.ty) {
      l.items = l.items.filter((o) => o !== f);
      mercTakes(g, m, f.item);
      m.marks.delete("merc_fetch");
      if (g.seen.has(m.uid)) g.msg(`${m.customName} takes up ${itemName(f.item, { article: true })}.`, "lightgrey");
      return m.cost("move");
    } else return step(f.x, f.y, false) || (m.marks.delete("merc_fetch"), 0);
  }
  if (m.marks.get("merc_stay")) {
    const sx = m.marks.get("merc_sx") ?? m.tx, sy = m.marks.get("merc_sy") ?? m.ty;
    m.marks.delete("merc_lost");
    return m.tx === sx && m.ty === sy ? 0 : step(sx, sy, false);
  }
  // Out of reach: lost in the halls, or the long way round. A while later they turn up beside you.
  const near = d < 7 && l.los(m.tx, m.ty, tileX(p), tileY(p));
  if (near) { m.marks.delete("merc_lost"); return undefined; }
  const since = m.marks.get("merc_lost");
  if (since === undefined) { m.marks.set("merc_lost", g.time); return undefined; }
  if (g.time - since < (d > 25 ? LOST / 2 : LOST)) return undefined;
  m.marks.delete("merc_lost");
  const s = g.freeSpotNear(tileX(p), tileY(p), 3, true);
  if (!s) return undefined;
  l.moveMonster(m, s[0], s[1]);
  m.px = m.moveFromX = s[0] + 0.5; m.py = m.moveFromY = s[1] + 0.5; m.moveT = 1;
  g.msg(`${m.customName} catches up with you.`, "lightgrey");
  return m.cost("move");
}
