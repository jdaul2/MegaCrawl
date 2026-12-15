// The server's side of a player's screen: works out what they can see and know, and what of it has changed since last time.
// Creatures out of sight aren't sent, nor is what lies on floor they haven't explored. The layout of a level is sent as a whole,
// since the scenery is built from it.
import { DATA, type MonsterDef } from "../data";
import { F } from "../dungeon/feature";
import { Level } from "../dungeon/level";
import { tileX, tileY } from "../game/actor";
import type { Effect, Game, SfxEvent } from "../game/game";
import { hiredOf } from "../game/mercs";
import type { Monster } from "../game/monster";
import type { Player } from "../game/player";
import { ID } from "../game/items";
import { encodeGraph } from "../game/save";
import type { Shop } from "../game/shops";
import { onDisplay } from "../game/keepers";
import type { Mate, MonSnap, ProjSnap, Snap } from "./protocol";

/** How far events and shots carry, in tiles. */
const EARSHOT = 15, SIGHT = 11;
/** How far a blast of trumpets carries. */
const HORN = 40;
const LEVEL_SKIP = new Set(["monsters", "items", "mgrid", "explored", "doorAnim", "stock", "shops", "shopSpecs", "altarSpecs", "trapSpecs", "vault", "vaultNames", "clouds", "markers", "props", "dirtyCells", "traps", "wrecks"]);
/** Sent whenever they change. */
const PLAIN = ["hp", "maxHp", "mp", "maxMp", "xl", "xp", "gold", "hasOrb", "god", "drainedHp", "pvp", "party", "baseStr", "baseInt", "baseDex", "dracColour", "innateXl", "kills", "deathCause"] as const;
const DEEP = ["inventory", "spells", "library", "runes", "gems", "mutations", "permMutations", "acquireOffer", "dsSchedule"] as const;
/** The client counts these down itself. */
const DECAYS = ["status", "abilityCd"] as const;
const VOLATILE = new Set(["wrathT", "xomT", "explore", "frac"]);

const r2 = (n: number) => Math.round(n * 100) / 100;
const json = (v: unknown) => JSON.stringify(v, (k, x) => (x instanceof Set ? [...x] : x instanceof Map ? [...x] : VOLATILE.has(k) ? undefined : x)) ?? "null";
const isActor = (v: unknown): v is { uid: number } => !!v && typeof v === "object" && "isPlayer" in v;

/** The distinct looks of a kind of monster that isn't quite Crawl's. */
function defOf(d: MonsterDef): string | Record<string, unknown> {
  const own = DATA.monsters[d.id];
  if (own === d) return d.id;
  const out: Record<string, unknown> = { id: d.id, base: own ? d.id : undefined };
  for (const [k, v] of Object.entries(d)) if (!own || own[k as keyof MonsterDef] !== v) out[k] = v;
  return out;
}

/** A creature as everybody sees it, with each value as text too, to compare it by. Worked out once for all who look at it now. */
const seenAs = new WeakMap<Monster, { at: number; is: [string, unknown, string][] }>();
function looks(m: Monster, at: number): [string, unknown, string][] {
  const had = seenAs.get(m);
  if (had?.at === at) return had.is;
  const who = m.avatarOf?.player, is: [string, unknown, string][] = [];
  const now: Omit<MonSnap, "u" | "t" | "v"> = {
    d: who ? "PLAYER" : defOf(m.def), x: r2(m.px), y: r2(m.py), h: Math.ceil(m.hp), hm: m.maxHp, s: m.state, w: m.inv.weapon ?? null, a: m.inv.armour ?? null,
    st: [...m.status].filter(([k, v]) => v > 0 && !k.startsWith("_")).map(([k]) => k), n: m.customName ?? "", f: m.foeUid ?? 0, gx: m.goalX, gy: m.goalY, sm: m.summonedFor > 0,
    lo: who ? 0 : m.lord?.uid ?? 0,
    p: who ? { name: who.playerName, species: who.species.id, job: who.job.id, xl: who.xl, pvp: !!who.pvp, party: who.party ?? 0, hat: who.equip.helmet?.sub ?? "", off: who.equip.offhand ?? null, cloak: who.equip.cloak?.sub, hands: who.equip.gloves?.sub, feet: who.equip.boots?.sub } : undefined,
    yw: who ? r2(who.yaw) : undefined,
    ca: who ? m.avatarOf!.casting?.colour ?? -1 : undefined,
  };
  for (const [k, v] of Object.entries(now)) if (v !== undefined) is.push([k, v, typeof v === "object" ? JSON.stringify(v) : String(v)]);
  seenAs.set(m, { at, is });
  return is;
}

export class View {
  private level?: Level;
  private feat = new Uint8Array(0);
  private map = new Uint8Array(0);
  private mons = new Map<number, { s: Record<string, string>; anim: number }>();
  private items = new Map<number, { ref: unknown; n: number }>();
  private shots = new Map<number, [number, number]>();
  private clouds = new Map<number, string>();
  private markers = new Map<number, string>();
  private traps = new Map<number, string>();
  private open = new Set<number>();
  /** The revision of each piece as last sent, and the puzzles told solved. */
  private pieceV: number[] = [];
  private solved = new Set<number>();
  private weather = "";
  /** The stains and remains sent, by id: their revision. */
  private marks = new Map<number, number>();
  private shownEffects = new WeakSet<Effect>();
  private last: Record<string, string> = {};
  private slowAt: Record<string, number> = {};
  private decays: Record<string, Map<string, [number, number]>> = { status: new Map(), abilityCd: new Map() };
  private cooldown: [number, number] = [0, 0];
  private events: unknown[] = [];
  private lines: [string, string][] = [];
  private matesAt = -9;
  private deepAt = -9;
  private mates?: Map<number, Mate>;
  /** The shop they are in, kept up to date while it's open. */
  shop?: Shop;
  /** Send the slowly changing things at once. */
  hurry = false;

  /** The views of those who look over their shoulder. */
  readonly fans = new Set<View>();

  /** `main`: the player's own view, if this one is a spectator's. What happens is told to that one, which passes it on. */
  constructor(readonly g: Game, private main?: View) {
    if (main) { main.fans.add(this); return; }
    const h = g.hooks;
    h.said = (text, colour) => this.line(text, colour);
    h.sfx = (e) => this.event(e);
    h.heard = (e, from) => this.heard(e, from);
    h.swing = (kind, colour) => this.push({ k: "arm", kind, colour });
    h.pickedUp = (item) => this.push({ k: "got", item });
    h.read = (text) => this.push({ k: "read", text });
  }

  /** Forget what has been sent: a new page is looking. */
  reset(): void {
    this.level = undefined;
    this.last = {};
    this.slowAt = {};
    this.decays = { status: new Map(), abilityCd: new Map() };
    this.cooldown = [0, 0];
    this.events = [];
    this.matesAt = this.deepAt = -9;
    this.mates = undefined;
  }

  /** The spectator has gone. */
  leave(): void { this.main?.fans.delete(this); }

  private push(e: unknown): void {
    if (this.events.length < 120) this.events.push(e);
    for (const f of this.fans) f.push(e);
  }

  private line(text: string, colour: string): void {
    if (this.lines.length < 60) this.lines.push([text, colour]);
    for (const f of this.fans) f.line(text, colour);
  }

  // ------------------------------------------------------------------ events

  private event(e: SfxEvent): void {
    const out: Record<string, unknown> = {}, p = this.g.player;
    for (const [k, v] of Object.entries(e)) {
      if (isActor(v)) {
        const a = v as unknown as { uid: number; px: number; py: number };
        if (Math.hypot(a.px - p.px, a.py - p.py) > EARSHOT) return;
        out[k] = { u: a.uid };
      } else if (k === "chest") out[k] = { x: (v as { x: number }).x, y: (v as { y: number }).y };
      else if (typeof v === "number") out[k] = r2(v);
      else if (v !== undefined) out[k] = v;
    }
    const at = e as { x?: number; y?: number };
    if (at.x !== undefined && at.y !== undefined && Math.hypot(at.x - p.px, at.y - p.py) > (e.k === "horn" ? HORN : EARSHOT)) return;
    this.push(out);
  }

  /** Something another player does or suffers, told as if it were a monster's doing. */
  private heard(e: SfxEvent, from: Game): void {
    const me = this.g, a = me.world.seats.get(from)?.avatar;
    if (!a) return;
    switch (e.k) {
      case "swing": case "throw": this.push({ k: "anim", u: a.uid, t: r2(Math.max(0.2, from.player.attackCooldown)), how: e.k === "swing" ? undefined : e.launcher ? "shoot" : "throw" }); this.event(e.k === "throw" && e.gun ? { k: "gunshot", m: a, dx: from.aimX, dy: from.aimY } : { k: "monAttack", m: a, type: "hit" }); break;
      case "cast": this.push({ k: "anim", u: a.uid, t: 0.5, how: "cast" }); this.event({ ...e, caster: e.caster === from.player ? a : e.caster }); break;
      case "talk": this.event({ ...e, to: e.to === from.player ? a : e.to }); break;
      case "playerHurt": this.event({ k: "wound", m: a, dmg: e.dmg, src: e.from ?? null, kind: "melee" }); break;
      case "death": this.event({ k: "monDie", m: a, dmg: 1, src: null, kind: "melee" }); break;
      case "pickup": case "use": case "levelUp": case "miscast": case "stairs": break;
      // Only whoever did it feels it.
      default: this.event({ ...e, by: from.player.uid });
    }
  }

  // ------------------------------------------------------------------ snapshot

  /** What to send now. Called in the player's own view (World.run). */
  snap(warp: number, n: number): Snap {
    const g = this.g, p = g.player, l = g.level;
    const s: Snap = { n, t: r2(g.time), me: [r2(p.px), r2(p.py), r2(p.yaw), warp] };
    if (this.main) s.pt = r2(p.pitch);
    if (l !== this.level) { this.enter(s, l); this.hurry = true; }
    this.cells(s, l);
    this.creatures(s, l);
    this.things(s, l);
    this.shotsAndLights(s, l);
    this.self(s, p);
    if (g.time - this.matesAt > (g.recall || g.world.convoy ? 0.3 : 0.5) || g.time < this.matesAt || this.hurry) { this.matesAt = g.time; s.mates = this.matesNow(); }
    // A spectator is shown the shop the player is in, while they are in it.
    const shop = this.main ? (g.menu?.k === "shop" ? this.main.shop : undefined) : this.shop;
    if (shop) this.changed(s as never, "shop", shop, "shop");
    if (this.events.length) { s.s = this.events; this.events = []; }
    if (this.lines.length) { s.msg = this.lines; this.lines = []; }
    this.hurry = false;
    return s;
  }

  /** Puts a value in if it differs from what was sent last. */
  private changed(to: Record<string, unknown>, key: string, v: unknown, as = key): void {
    const plain = typeof v !== "object", j = plain ? `${typeof v} ${String(v)}` : json(v);
    if (this.last[as] === j) return;
    this.last[as] = j;
    to[key] = plain ? v ?? null : JSON.parse(j);
  }

  private enter(s: Snap, l: Level): void {
    this.level = l;
    const body = encodeGraph(l, (owner, k) => owner === l && LEVEL_SKIP.has(k));
    s.l = { key: l.key, body };
    this.feat = l.feat.slice();
    this.map = new Uint8Array(l.w * l.h);
    for (const m of [this.mons, this.items, this.shots, this.clouds, this.markers, this.traps]) m.clear();
    this.open = new Set((l.chests ?? []).flatMap((c, i) => (c.open ? [i] : [])));
    this.pieceV = (l.pieces ?? []).map((p) => p.v ?? 0);
    this.solved = new Set((l.puzzles ?? []).flatMap((z, i) => (z.done ? [i] : [])));
    this.weather = `${l.weather?.kind}:${l.weather?.until}`;
    this.marks = new Map([...(l.marks?.stains ?? []), ...(l.marks?.remains ?? [])].map((m) => [m.id, "v" in m ? m.v ?? 0 : 0]));
    delete this.last.ongoing;
    delete this.last.incoming;
    delete this.last.names;
    this.shop = undefined;
    // What happened before they left can't be shown where they are now.
    this.events = this.events.filter((e) => ["stairs", "levelUp", "teleport", "got", "death", "read"].includes((e as { k: string }).k));
  }

  private cells(s: Snap, l: Level): void {
    const f: number[] = [], x: number[] = [], now = l.explored;
    for (let i = 0; i < l.feat.length; i++) {
      if (l.feat[i] !== this.feat[i]) { f.push(i, l.feat[i]); this.feat[i] = l.feat[i]; }
      if (now[i] && !this.map[i]) {
        const n = x.length;
        if (n && x[n - 2] + x[n - 1] === i) x[n - 1]++;
        else x.push(i, 1);
      } else if (!now[i] && this.map[i]) x.push(i, -1);
      this.map[i] = now[i];
    }
    if (f.length) s.f = f;
    if (x.length) s.x = x;
  }

  private visible(m: Monster): boolean {
    const g = this.g, p = g.player;
    if (g.seen.has(m.uid)) return true;
    const dx = m.px - p.px, dy = m.py - p.py, d = Math.hypot(dx, dy);
    if (d > SIGHT || (m.status.has("invisible") && !p.seeInvisible())) return false;
    if (d < 0.01) return true;
    // Any part of it may peek out from behind a wall (see Renderer.inView), and it must be there before it does.
    return [0, 0.75, -0.75].some((o) => g.level.clearView(p.px, p.py, m.px - (dy / d) * o, m.py + (dx / d) * o));
  }

  private creatures(s: Snap, l: Level): void {
    const g = this.g, gone = new Set(this.mons.keys()), out: MonSnap[] = [];
    for (const m of l.monsters) {
      if (!m.alive() || !this.visible(m)) continue;
      gone.delete(m.uid);
      let had = this.mons.get(m.uid);
      const diff: Record<string, unknown> = { u: m.uid };
      if (!had) this.mons.set(m.uid, had = { s: {}, anim: 0 });
      for (const [k, v, j] of looks(m, g.time)) if (had.s[k] !== j) { had.s[k] = j; diff[k] = v; }
      // Whose side it is on depends on who asks.
      const v = g.seen.has(m.uid);
      if (had.s.t !== m.team) diff.t = had.s.t = m.team;
      if (had.s.v !== String(v)) { had.s.v = String(v); diff.v = v; }
      if (m.attackAnim > had.anim + 0.02) { diff.an = r2(m.attackAnim); diff.ah = m.attackHow; }
      had.anim = m.attackAnim;
      if (Object.keys(diff).length > 1) out.push(diff as unknown as MonSnap);
    }
    if (out.length) s.m = out;
    if (gone.size) { s.mx = [...gone]; for (const u of gone) this.mons.delete(u); }
  }

  private things(s: Snap, l: Level): void {
    const add: unknown[] = [], gone = new Set(this.items.keys());
    for (const fi of l.items) {
      if (!this.map[l.idx(fi.x, fi.y)]) continue;
      const u = fi.item.uid, had = this.items.get(u);
      gone.delete(u);
      if (had?.ref === fi && had.n === fi.item.quantity) continue;
      this.items.set(u, { ref: fi, n: fi.item.quantity });
      add.push({ ...fi, ox: r2(fi.ox), oy: r2(fi.oy), toss: fi.toss && this.g.time - fi.toss.at < 1 ? fi.toss : undefined });
    }
    if (add.length) s.i = add;
    if (gone.size) { s.ix = [...gone]; for (const u of gone) this.items.delete(u); }

    const diff = <V>(was: Map<number, string>, now: Map<number, V>, as: (v: V) => string): [number, string | null][] => {
      const d: [number, string | null][] = [];
      for (const [i, v] of now) { const k = as(v); if (was.get(i) !== k) { was.set(i, k); d.push([i, k]); } }
      for (const i of was.keys()) if (!now.has(i)) { was.delete(i); d.push([i, null]); }
      return d;
    };
    const c = diff(this.clouds, l.clouds, (x) => x.type), k = diff(this.markers, l.markers, (x) => x.kind);
    if (c.length) s.c = c;
    if (k.length) s.k = k;
    const tr = diff(this.traps, l.traps, (t) => `${t.type}${(t.dormant ?? 0) > 0 ? "-" : ""}`);
    if (tr.length) s.tr = tr;
    const ch = (l.chests ?? []).flatMap((x, i) => (x.open && !this.open.has(i) ? [i] : []));
    if (ch.length) { s.ch = ch; for (const i of ch) this.open.add(i); }
    const pc: [number, unknown][] = [];
    (l.pieces ?? []).forEach((p, i) => { const v = p.v ?? 0; if (this.pieceV[i] !== v) { this.pieceV[i] = v; pc.push([i, p]); } });
    if (pc.length) s.pc = pc;
    const pz = (l.puzzles ?? []).flatMap((z, i) => (z.done && !this.solved.has(i) ? [i] : []));
    if (pz.length) { s.pz = pz; for (const i of pz) this.solved.add(i); }
    if (l.marks) {
      const left = new Set(this.marks.keys());
      const fresh = <T extends { id: number; v?: number }>(all: T[]): T[] => all.filter((m) => {
        left.delete(m.id);
        if (this.marks.get(m.id) === (m.v ?? 0)) return false;
        this.marks.set(m.id, m.v ?? 0);
        return true;
      });
      const a = fresh(l.marks.stains), b = fresh(l.marks.remains);
      for (const id of left) this.marks.delete(id);
      if (a.length || b.length || left.size) s.mk = { s: a.length ? a.map((m) => ({ ...m })) : undefined, r: b.length ? b : undefined, x: left.size ? [...left] : undefined };
    }
    const wx = `${l.weather?.kind}:${l.weather?.until}`;
    if (wx !== this.weather && l.weather) { this.weather = wx; s.wx = [l.weather.kind, l.weather.until]; }
    this.changed(s as never, "ar", l.incoming ?? [], "incoming");
    this.changed(s as never, "o", this.g.ongoing.filter((o) => o.id === "spike_launcher" && !o.done && o.level === l.key).map((o) => ({ dur: o.dur, data: o.data })), "ongoing");
  }

  private shotsAndLights(s: Snap, l: Level): void {
    const g = this.g, p = g.player, gone = new Set(this.shots.keys()), out: ProjSnap[] = [];
    for (const o of g.projectiles) {
      if (o.dead || Math.hypot(o.x - p.px, o.y - p.py) > EARSHOT) continue;
      gone.delete(o.id);
      const had = this.shots.get(o.id);
      // It flies straight on until told otherwise.
      if (had && Math.abs(had[0] - o.dx) + Math.abs(had[1] - o.dy) < 0.02) continue;
      this.shots.set(o.id, [o.dx, o.dy]);
      out.push({ id: o.id, x: r2(o.x), y: r2(o.y), z: r2(o.z), dx: o.dx, dy: o.dy, v: o.speed, c: o.colour, sz: o.size, fl: o.flavour, n: o.name, en: o.ench || undefined, b: o.beam || undefined, it: o.item, la: o.launcher, o: o.owner?.uid, br: o.brand });
    }
    if (out.length) s.pr = out;
    if (gone.size) { s.px = [...gone]; for (const i of gone) this.shots.delete(i); }
    const fx: unknown[] = [];
    for (const e of g.effects) {
      if (this.shownEffects.has(e)) continue;
      this.shownEffects.add(e);
      if ((e.only !== undefined && e.only !== p.uid) || Math.hypot(e.x - p.px, e.y - p.py) > EARSHOT) continue;
      fx.push({ ...e, x: r2(e.x), y: r2(e.y), t: 0 });
    }
    if (fx.length) s.e = fx;
    void l;
  }

  private self(s: Snap, p: Player): void {
    const g = this.g, out: Record<string, unknown> = {}, o: Record<string, unknown> = {}, now = g.time;
    for (const k of PLAIN) this.changed(out, k, p[k]);
    // Players arrange these themselves.
    if (this.main) for (const k of ["actionBar", "actionSel", "barSeen"] as const) this.changed(out, k, p[k]);
    // Much to look through. Whatever the player does is told at once; the rest can wait a moment.
    if (this.hurry || now - this.deepAt > 0.28 || now < this.deepAt) {
      this.deepAt = now;
      for (const k of DEEP) this.changed(out, k, p[k]);
      this.changed(out, "quiver", p.quiver);
      this.changed(out, "equip", Object.fromEntries(Object.entries(p.equip).flatMap(([k, v]) => (v ? [[k, v.uid]] : []))));
      this.changed(out, "faith", p.faith);
      this.changed(out, "hired", hiredOf(g));
      this.changed(o, "known", [...(g.known ?? ID).known], "g.known");
      this.changed(o, "seen", [...g.levels.keys()].filter((k) => g.levels.get(k) === g.level || g.world.hasMap(g, g.levels.get(k)!)), "g.seen");
    }
    // These change all the time in a fight, and are only looked at now and then.
    for (const [k, secs] of [["marks", 1], ["skills", 2]] as const) {
      if (!this.hurry && now - (this.slowAt[k] ?? -9) < secs && this.slowAt[k] <= now) continue;
      this.slowAt[k] = now;
      this.changed(out, k, p[k]);
    }
    for (const k of DECAYS) {
      const was = this.decays[k];
      let same = was.size === p[k].size;
      for (const [id, v] of p[k]) {
        const w = was.get(id);
        // Poison is a strength, not a time.
        if (!w || Math.abs((id === "poison" ? w[0] : Math.max(0, w[0] - (now - w[1]))) - v) > (id === "poison" ? 0.5 : 0.35)) { same = false; break; }
      }
      if (same) continue;
      this.decays[k] = new Map([...p[k]].map(([id, v]) => [id, [v, now]]));
      out[k] = [...p[k]].map(([id, v]) => [id, r2(v)]);
    }
    if (Math.abs(Math.max(0, this.cooldown[0] - (now - this.cooldown[1])) - p.attackCooldown) > 0.06) {
      this.cooldown = [p.attackCooldown, now];
      out.attackCooldown = r2(p.attackCooldown);
    }
    if (Object.keys(out).length) s.p = out;

    const w = g.world;
    this.changed(o, "watched", (this.main ?? this).fans.size, "g.watched");
    // Spectators see what the player has open.
    if (this.main) this.changed(o, "menu", g.menu, "g.menu");
    this.changed(o, "over", g.over, "g.over");
    this.changed(o, "casting", g.casting && { id: g.casting.id, dur: g.casting.dur, colour: g.casting.colour, serial: g.actSerial }, "g.casting");
    this.changed(o, "sitting", g.sitting && g.sitting.phase, "g.sitting");
    this.changed(o, "recall", g.recall && { to: g.recall.to, dur: g.recall.dur }, "g.recall");
    this.changed(o, "waypoint", g.waypointCast && { key: g.waypointCast.key, dur: g.waypointCast.dur }, "g.waypoint");
    const by = w.rules?.recallBoth ? w.games.find((x) => x.recall?.to === p.uid) : undefined;
    this.changed(o, "incoming", by && { from: by.player.uid, dur: by.recall!.dur }, "g.incoming");
    this.changed(o, "lastDeath", g.lastDeath, "g.lastDeath");
    this.changed(o, "fought", Math.round(g.lastFight), "g.fought");
    // Alone (a recording, see demo.ts) what things look like is the game's own.
    this.changed(o, "looks", [...(w.looks ?? ID).appearance], "g.looks");
    this.changed(o, "convoy", w.convoy && { id: w.convoy.id, goal: w.convoy.goal, leader: w.convoy.leader, going: w.convoy.going, ready: [...w.convoy.ready] }, "g.convoy");
    this.changed(o, "names", [...g.level.shops].filter(([i]) => g.level.explored[i]).map(([i, x]) => [i, x.name, x.type, onDisplay(x)]), "names");
    if (Object.keys(o).length) s.g = o;
  }

  /** Allies, and in PvP everybody: but nobody is told where somebody else's enemy is. */
  private matesNow(): Snap["mates"] {
    const g = this.g, w = g.world, had = this.mates, now = new Map<number, Mate>(), on: (Partial<Mate> & { uid: number })[] = [];
    for (const o of w.games) {
      const p = o.player, ally = w.allies(g, o), here = ally && (o.level === g.level || w.rules?.mode === "coop"), was = had?.get(p.uid);
      const m: Mate = {
        uid: p.uid, name: p.playerName, title: `${p.species.name} ${p.job.name}`, xl: p.xl, ally, pvp: !!p.pvp, over: !!o.over, away: !!o.away, invited: g.invites.has(p.uid), sitting: ally && !!o.sitting, bot: o.bot?.id,
        hp: ally ? Math.ceil(p.hp) : 0, maxHp: ally ? p.maxHp : 1, mp: ally ? Math.floor(p.mp) : 0, maxMp: ally ? p.maxMp : 1,
        place: ally ? o.placeName() : "", level: ally ? o.level.key : "", x: here ? tileX(p) : 0, y: here ? tileY(p) : 0,
      };
      now.set(p.uid, m);
      const diff = (Object.keys(m) as (keyof Mate)[]).filter((k) => m[k] !== was?.[k]);
      if (diff.length) on.push({ ...Object.fromEntries(diff.map((k) => [k, m[k]])), uid: p.uid });
    }
    const off = had && [...had.keys()].filter((u) => !now.has(u));
    this.mates = now;
    return on.length || off?.length || !had ? { all: !had || undefined, on, off: off?.length ? off : undefined } : undefined;
  }
}
