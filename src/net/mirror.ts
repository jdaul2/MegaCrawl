// The browser's copy of a game that runs on a server. The renderer, the HUD and the sounds look at it as they would at a game
// of your own, but the rules don't run: it is told what happened, and fills the gaps between two messages by carrying on in a
// straight line. Only your own walking is worked out here first, so that you don't feel the distance to the server.
import { isRoof } from "../dungeon/roof";
import { DATA, type MonsterDef } from "../data";
import { setDoorway } from "../dungeon/doors";
import { keeperAhead, meansIt } from "../game/keepers";
import { F, isSolid } from "../dungeon/feature";
import { Level } from "../dungeon/level";
import { type Actor, hasStatus, tileX, tileY } from "../game/actor";
import type { Chest } from "../game/chests";
import { type Remains, type Stain, marksOf } from "../game/marks";
import type { Piece } from "../game/setpieces";
import type { Hired } from "../game/mercs";
import { weaponDelaySeconds } from "../game/combat";
import type { Cmd } from "../game/commands";
import { type Effect, Game, type MenuShown, type SfxEvent } from "../game/game";
import { type IdState, type Item, isGun, setIdentification } from "../game/items";
import type { CloudType, Marker, Ongoing } from "../game/magic";
import { type MonState, Monster } from "../game/monster";
import { Player, newFaith } from "../game/player";
import { decodeGraph } from "../game/save";
import type { Shop } from "../game/shops";
import type { Projectile } from "../game/spells";
import type { TrapType } from "../game/traps";
import { Floor, type Rules, World } from "../game/world";
import type { Mate, MonSnap, ProjSnap, Snap, ToClient } from "./protocol";

/** What the screen puts on a game, kept when it is rewound. */
const KEEP_ON_REWIND = ["hooks", "onSelf", "onShop", "onMenu", "useStairs", "hardcore", "remote"];

/** Creatures glide to where they were last seen over this long: a little more than the time between two messages. */
const GLIDE = 0.12;

/** There is only one view here, so nothing needs to be worked out in another. */
class MirrorWorld extends World {
  override run<T>(_g: Game, fn: () => T): T { return fn(); }
  override update(): void { /* the server does */ }
}

interface Glide { x: number; y: number; tx: number; ty: number; t: number }
/** Another player, as far as the rules on allies and enemies are concerned. */
type Lord = Actor & { playerName: string; species: Player["species"]; job: Player["job"]; helmet: string; offhand?: Item; cloak?: string; gloves?: string; boots?: string };

const isRanged = (w: Item | undefined) => w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS";

export class NetGame extends Game {
  mates: Mate[] = [];
  /** Whom you wait for while you lead the others. */
  held = "";
  convoy?: { id: number; goal: "explore" | "down" | "up"; leader: number; going: boolean; ready: number[] };
  /** Somebody is teleporting to you, and you have to keep still. */
  incoming?: { from: number; t: number; dur: number };
  code = "";
  /** You see through the eyes of another player (whom the server knows by this), and can't do anything. */
  watching?: string;
  /** Struck down by the moon at the end: looking on through the eyes of whoever brought the Orb (render/finaleview.ts). */
  culled = false;
  /** How many watch you, or whom you watch. */
  watched = 0;
  /** Whom you watch is walking. */
  walks = false;
  private walkT = 0;
  private eye?: { from: number[]; to: number[]; t: number };
  warp = -1;
  private glides!: Map<number, Glide>;
  private lords!: Map<number, Lord>;
  private armed = 0;
  private asked!: Map<string, number>;
  private visited: string[] = [];
  /** Something about your character has changed (redraw open menus). */
  onSelf?: () => void;
  onShop?: (s: Shop) => void;
  /** The player you watch has opened or closed a menu. */
  onMenu?: (m: MenuShown | null) => void;

  static start(m: Extract<ToClient, { m: "start" }>, send: (c: Cmd) => void): NetGame {
    const g = Object.create(NetGame.prototype) as NetGame;
    g.init(m, send, Object.create(Player.prototype) as Player);
    return g;
  }

  /** Back to how it was before the first snapshot, for a recording played again from earlier (net/demo.ts). What the screen
   *  has put on it stays: its hooks and handlers, and the same player object. */
  rewind(m: Extract<ToClient, { m: "start" }>): void {
    const own = this as unknown as Record<string, unknown>, p = this.player as unknown as Record<string, unknown>;
    const kept = Object.fromEntries(KEEP_ON_REWIND.filter((k) => k in own).map((k) => [k, own[k]]));
    for (const k of Object.keys(own)) delete own[k];
    for (const k of Object.keys(p)) delete p[k];
    this.init(m, this.remote ?? (() => {}), p as unknown as Player);
    Object.assign(this, kept);
  }

  private init(m: Extract<ToClient, { m: "start" }>, send: (c: Cmd) => void, p: Player): void {
    const g = this as NetGame;
    const w = new MirrorWorld(new Map(), m.rules as Rules);
    Object.assign(p, {
      isPlayer: true, uid: m.uid, playerName: m.char.name, species: DATA.species[m.char.species], job: DATA.jobs[m.char.job], px: 0, py: 0, yaw: 0, pitch: 0, hp: 1, maxHp: 1, mp: 0, maxMp: 0, xl: 1, xp: 0, gold: 0,
      team: "player", status: new Map(), marks: new Map(), skills: {}, inventory: [], equip: {}, spells: [], library: new Set(), quiver: null, runes: [], gems: [], hasOrb: false, attackCooldown: 0, actionCooldown: 0,
      regenHp: 0, regenMp: 0, drainedHp: 0, kills: 0, turns: 0, deathCause: "", actionBar: m.char.bar, actionSel: m.char.sel, barSeen: new Set(m.char.seen), god: null, faith: newFaith(), mutations: {}, permMutations: {},
      abilityCd: new Map(), dracColour: "", innateXl: 0, dsSchedule: [],
    });
    Object.assign(g, {
      player: p, world: w, messages: [], hooks: {}, flow: null, flowTile: -1, seen: new Set(), announced: new Set(), aimX: 1, aimY: 0, aimTarget: null, timeScale: 1, casting: null, actSerial: 0, lastPlayerCell: -1,
      lastTrapCell: -1, exploreFast: false, over: null, paused: false, sitting: null, recall: null, waypointCast: null, lastFight: -99, lastHurt: -99, invites: new Set(), arrivalTimer: 0, remote: send, code: m.code,
      mates: [], warp: -1, glides: new Map(), lords: new Map(), armed: 0, asked: new Map(), visited: [], watching: m.watch, watched: 0, walks: false, walkT: 0, hiredSeen: [], menu: null,
    });
    w.games = [g];
    setIdentification(w.looks!);
  }

  // ------------------------------------------------------------------ what you do

  private can(): boolean {
    const p = this.player;
    return !this.over && !this.culled && !isRoof(this.level) && !hasStatus(p, "paralysed") && !hasStatus(p, "time_step");
  }

  /** Ask for something, but not over and over while waiting for it. */
  private once(key: string, c: Cmd, secs = 0.4): boolean {
    const t = performance.now();
    if (t - (this.asked.get(key) ?? -1e9) < secs * 1000) return false;
    this.asked.set(key, t);
    this.remote!(c);
    return true;
  }

  override canAct(): boolean {
    if (!this.can()) return false;
    if (this.sitting) { this.once("stand", { k: "stand" }); return false; }
    return true;
  }

  override playerAttack(): void {
    const p = this.player, w = p.equip.weapon;
    if (p.attackCooldown > 0 || !this.canAct()) return;
    const far = isRanged(w), keeper = this.findTarget(far ? 9 : 1.75, far ? 0.16 : 0.55) ? undefined : keeperAhead(this, far ? 8 : 2);
    if (keeper && !meansIt(this, keeper)) return;
    this.remote!(keeper ? { k: "attack", sure: 1 } : { k: "attack" });
    // You see your arm move at once; what it hits is for the server to say.
    p.attackCooldown = weaponDelaySeconds(p);
    this.armed = performance.now();
    this.hooks.swing?.(isRanged(w) ? "shoot" : "melee");
    const e: SfxEvent = isRanged(w) ? { k: "throw", launcher: true, gun: isGun(w) } : { k: "swing", heavy: ["SK_AXES", "SK_MACES_FLAILS", "SK_POLEARMS", "SK_STAVES"].includes(DATA.items.weapons[w?.sub ?? ""]?.skill ?? ""), weapon: w };
    this.hooks.sfx?.(e);
    this.hooks.vfx?.(e);
  }

  override fireQuiver(): void {
    if (isRanged(this.player.equip.weapon)) { this.playerAttack(); return; }
    if (this.player.attackCooldown <= 0 && this.canAct()) this.once("fire", { k: "fire" }, 0.3);
  }

  override castSpell(idx: number, spoken = false): void {
    const id = this.player.spells[idx];
    if (!id) this.msg("You don't have a spell in that slot.", "darkgrey");
    else if (!this.casting && this.canAct()) this.once("cast", { k: "cast", spell: id, ...(spoken && { spoken: 1 as const }) }, 0.15);
  }

  override interact(): void { this.once("interact", { k: "interact" }, 0.2); }
  /** Your hired mercenaries, as the server last told. */
  private hiredSeen: Hired[] = [];
  override hired(): Hired[] { return this.hiredSeen; }
  override pickUp(): void { this.once("pickup", { k: "pickup" }, 0.2); }
  override useStairs(): void { this.once("stairs", { k: "stairs" }, 0.5); }
  override closeDoorNear(): boolean { this.remote!({ k: "close" }); return true; }
  override openChest(c: Chest): void { this.once("chest", { k: "chest", x: c.x, y: c.y }); }
  override pickUpFloorItem(fi: { item: Item }): boolean { this.remote!({ k: "take", item: fi.item.uid }); return true; }
  override buyFromShop(s: Shop, i: number): boolean {
    if (s.stock[i]) this.remote!({ k: "buy", x: s.x, y: s.y, item: s.stock[i].uid });
    return true;
  }
  override shopAt(x: number, y: number): Shop | undefined { return this.level.shops.get(this.level.idx(x, y)); }

  override openDoor(x: number, y: number): void {
    const f = this.level.get(x, y);
    if ((f !== F.DOOR && f !== F.RUNED_DOOR) || !this.once(`door${x},${y}`, { k: "door", x, y })) return;
    setDoorway(this.level, x, y, true);
    this.hooks.featChanged?.();
  }

  override movePlayer(vx: number, vy: number, dt: number): void {
    if (this.over) return;
    if (this.sitting) { if (vx || vy) this.once("stand", { k: "stand" }); return; }
    if (this.recall && (vx || vy)) this.recall = null;
    if (this.waypointCast && (vx || vy)) this.waypointCast = null;
    super.movePlayer(vx, vy, dt);
  }

  /** The server sees to what lies on the floor. */
  override autoPickup(): void { /* nothing */ }
  protected override stepped(): void {
    const l = this.level, cell = l.idx(tileX(this.player), tileY(this.player));
    if (cell !== this.lastTrapCell) this.lastTrapCell = cell;
  }

  get visitedPlaces(): string[] { return this.visited; }

  // ------------------------------------------------------------------ between messages

  override update(dt: number): void {
    const p = this.player, l = this.level;
    if (!l) return;
    this.world.time += dt;
    p.attackCooldown = Math.max(0, p.attackCooldown - dt);
    for (const m of [p.status, p.abilityCd]) for (const [k, v] of m) {
      if (k === "poison") continue;
      if (v - dt > 0) m.set(k, v - dt);
      // Held at the last moment until the server says that it's over.
      else m.set(k, m === p.abilityCd ? 0.01 : Math.min(v, 0.02));
    }
    if (this.casting) this.casting.t = Math.max(0, this.casting.t - dt);
    if (this.incoming) this.incoming.t = Math.max(0, this.incoming.t - dt);
    if (this.recall) this.recall.t = Math.max(0, this.recall.t - dt);
    if (this.waypointCast) this.waypointCast.t = Math.max(0, this.waypointCast.t - dt);
    for (const m of l.monsters) {
      m.attackAnim = Math.max(0, m.attackAnim - dt);
      const n = this.glides.get(m.uid);
      if (!n || n.t >= 1) continue;
      n.t = Math.min(1, n.t + dt / GLIDE);
      m.px = n.x + (n.tx - n.x) * n.t;
      m.py = n.y + (n.ty - n.y) * n.t;
    }
    for (const o of this.projectiles) {
      const x = o.x + o.dx * o.speed * dt, y = o.y + o.dy * o.speed * dt;
      o.age += dt;
      // It doesn't go through walls while the server's word is under way.
      if (!isSolid(l.get(Math.floor(x), Math.floor(y)))) { o.x = x; o.y = y; }
    }
    if (this.projectiles.some((o) => o.age > 6)) this.projectiles = this.projectiles.filter((o) => o.age <= 6);
    for (const e of this.effects) e.t += dt;
    if (this.effects.some((e) => e.t >= e.dur)) this.effects = this.effects.filter((e) => e.t < e.dur);
    if (this.watching) this.follow(dt);
    else if (!this.over) this.resolvePlayerCollision();
  }

  /** On to where they were last seen to be, and to look. */
  private follow(dt: number): void {
    const e = this.eye, p = this.player;
    // Not only until the next message is due.
    this.walks = (this.walkT -= dt) > 0;
    if (!e) return;
    const was = e.t;
    e.t = Math.min(1, e.t + dt / GLIDE);
    if (was >= 1) return;
    const at = (i: number) => e.from[i] + (e.to[i] - e.from[i]) * e.t;
    [p.px, p.py, p.yaw, p.pitch] = [at(0), at(1), at(2), at(3)];
    if (Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]) > 0.04) { this.walkT = 0.25; this.walks = true; }
    this.updateAim(p.yaw);
  }

  // ------------------------------------------------------------------ what the server says

  apply(s: Snap): void {
    const p = this.player, w = this.world, moved = !!s.l, drift = s.t - w.time;
    w.time = Math.abs(drift) > 0.5 || moved ? s.t : w.time + drift * 0.15;
    if (s.g) this.applyGame(s.g);
    if (s.p) this.applySelf(s.p);
    if (s.l) this.enter(s.l as { body: unknown });
    const l = this.level;
    if (this.watching) {
      const turn = s.me[2] - p.yaw, to = [s.me[0], s.me[1], p.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)), s.pt ?? 0];
      if (moved || s.me[3] !== this.warp) [p.px, p.py, p.yaw, p.pitch] = to;
      this.eye = { from: [p.px, p.py, p.yaw, p.pitch], to, t: 0 };
    }
    if (s.me[3] !== this.warp) {
      this.warp = s.me[3];
      [p.px, p.py] = s.me;
      if (moved && !this.watching) { p.yaw = s.me[2]; p.pitch = 0; }
    }
    if (s.f) {
      for (let i = 0; i < s.f.length; i += 2) l.set(s.f[i] % l.w, Math.floor(s.f[i] / l.w), s.f[i + 1]);
    }
    if (s.x) for (let i = 0; i < s.x.length; i += 2) {
      if (s.x[i + 1] < 0) l.explored[s.x[i]] = 0;
      else l.explored.fill(1, s.x[i], s.x[i] + s.x[i + 1]);
    }
    for (const [i, name, type, shown] of (s.g?.names as [number, string, Shop["type"], Item[]][] | undefined) ?? []) {
      const had = l.shops.get(i);
      if (had) had.shown = shown;
      else l.shops.set(i, { x: i % l.w, y: Math.floor(i / l.w), type, name, keeper: "", greed: 0, stock: [], shown });
    }
    this.things(s, l);
    for (const m of s.m ?? []) this.creature(m);
    for (const o of s.pr ?? []) this.shot(o);
    if (s.px) this.projectiles = this.projectiles.filter((o) => !s.px!.includes(o.id));
    // A page in the background isn't drawn, so nothing ages there.
    if (this.effects.length < 200) for (const e of s.e ?? []) this.effects.push(e as Effect);
    if (moved) { this.updateAim(p.yaw); this.hooks.levelChanged?.(); } else if (s.f) this.hooks.featChanged?.();
    for (const e of s.s ?? []) this.event(e as Record<string, unknown>);
    for (const u of s.mx ?? []) this.drop(u);
    if (s.mx?.includes(this.aimTarget?.uid ?? -1)) this.aimTarget = null;
    for (const [text, colour] of s.msg ?? []) this.msg(text, colour);
    if (s.mates) {
      const { all, on, off } = s.mates, by = new Map(all ? [] : this.mates.map((m) => [m.uid, m]));
      for (const m of on) by.set(m.uid, { ...by.get(m.uid), ...m } as Mate);
      for (const u of off ?? []) by.delete(u);
      this.mates = [...by.values()];
      this.invites = new Set(this.mates.filter((o) => o.invited).map((o) => o.uid));
    }
    if (s.shop) { s.shop.shown = l.shops.get(l.idx(s.shop.x, s.shop.y))?.shown; this.level.shops.set(l.idx(s.shop.x, s.shop.y), s.shop); this.onShop?.(s.shop); }
    if (s.p || s.i || s.ix || s.mates) this.onSelf?.();
  }

  private applyGame(o: Record<string, unknown>): void {
    const id = (this.world.looks as IdState);
    if ("watched" in o) this.watched = o.watched as number;
    if ("menu" in o) { this.menu = (o.menu as MenuShown | null) ?? null; this.onMenu?.(this.menu); }
    if ("over" in o) this.over = o.over as Game["over"];
    if ("casting" in o) {
      const c = o.casting as { id: string; dur: number; colour: number } | null;
      this.casting = c && { ...c, t: c.dur };
    }
    if ("sitting" in o) this.sitting = o.sitting ? { phase: o.sitting as "sit", t: 1 } : null;
    if ("recall" in o) {
      const r = o.recall as { to: number; dur: number } | null, at = { x: 0, y: 0, serial: 0, hurt: 0 };
      this.recall = r && { to: r.to, dur: r.dur, t: r.dur, from: at, target: at };
    }
    if ("waypoint" in o) {
      const r = o.waypoint as { key: string; dur: number } | null;
      this.waypointCast = r && { key: r.key, dur: r.dur, t: r.dur, from: { x: 0, y: 0, serial: 0, hurt: 0 } };
    }
    if ("incoming" in o) { const i = o.incoming as { from: number; dur: number } | null; this.incoming = i ? { ...i, t: i.dur } : undefined; }
    if ("lastDeath" in o) this.lastDeath = (o.lastDeath as Game["lastDeath"]) ?? undefined;
    if ("fought" in o) this.lastFight = o.fought as number;
    if (o.looks) id.appearance = new Map(o.looks as [string, string][]);
    if (o.known) id.known = new Set(o.known as string[]);
    if ("convoy" in o) this.convoy = (o.convoy as NetGame["convoy"]) ?? undefined;
    if (o.seen) this.visited = o.seen as string[];
  }

  private applySelf(o: Record<string, unknown>): void {
    const p = this.player as unknown as Record<string, unknown>, me = this.player;
    for (const [k, v] of Object.entries(o)) {
      switch (k) {
        case "inventory": {
          // Things keep their identity, for menus that have one selected.
          const had = new Map(me.inventory.map((i) => [i.uid, i]));
          me.inventory = (v as Item[]).map((i) => {
            const it = had.get(i.uid);
            if (!it) return i;
            for (const key of Object.keys(it)) if (!(key in i)) delete (it as unknown as Record<string, unknown>)[key];
            return Object.assign(it, i);
          });
          break;
        }
        case "barSeen": me.barSeen = new Set(v as string[]); break;
        case "library": me.library = new Set(v as string[]); break;
        case "status": case "abilityCd": case "marks": p[k] = new Map(v as [string, number][]); break;
        case "faith": me.faith = { ...newFaith(), ...(v as Player["faith"]) }; break;
        case "equip": break;
        case "hired": this.hiredSeen = v as Hired[]; break;
        // Your own clock started when you swung, and the server's when it heard of it.
        case "attackCooldown": if (this.watching || Math.abs((v as number) - me.attackCooldown) > 0.3) me.attackCooldown = v as number; break;
        case "pvp": case "party": case "acquireOffer": p[k] = v ?? undefined; break;
        default: p[k] = v;
      }
    }
    if (o.equip || o.inventory) {
      const eq = (o.equip as Record<string, number> | undefined) ?? Object.fromEntries(Object.entries(me.equip).map(([k, i]) => [k, i!.uid]));
      me.equip = Object.fromEntries(Object.entries(eq).flatMap(([k, u]) => { const it = me.inventory.find((i) => i.uid === u); return it ? [[k, it]] : []; }));
    }
  }

  private enter(o: { body: unknown }): void {
    const blank = new Level("", 1), l = Object.assign(blank, decodeGraph(o.body)) as Level, f = new Floor(l);
    l.dirty = true;
    l.dirtyCells = new Set();
    this.level = l;
    this.world.levels.set(l.key, l);
    f.games = [this];
    this.floor = f;
    this.world.floors.clear();
    this.world.floors.set(l, f);
    this.world.ongoing = [];
    this.seen.clear();
    this.glides.clear();
    this.aimTarget = null;
    this.lastTrapCell = -1;
  }

  private things(s: Snap, l: Level): void {
    if (s.ix || s.i) {
      const out = new Set([...(s.ix ?? []), ...(s.i ?? []).map((i) => (i as { item: Item }).item.uid)]);
      l.items = l.items.filter((i) => !out.has(i.item.uid));
      l.items.push(...((s.i ?? []) as Level["items"]));
    }
    for (const [i, t] of s.c ?? []) if (t) l.clouds.set(i, { type: t as CloudType, t: 99, owner: null, power: 0 }); else l.clouds.delete(i);
    for (const [i, t] of s.k ?? []) if (t) l.markers.set(i, { kind: t as Marker["kind"], t: 99, owner: this.player, power: 0 }); else l.markers.delete(i);
    for (const [i, t] of (s.tr ?? []) as [number, string | null][]) {
      if (t) l.traps.set(i, { type: t.replace("-", "") as TrapType, dormant: t.endsWith("-") ? 99 : 0 });
      else l.traps.delete(i);
    }
    for (const i of s.ch ?? []) if (l.chests?.[i]) l.chests[i].open = true;
    for (const [i, p] of (s.pc ?? []) as [number, Piece][]) { l.pieces ??= []; if (l.pieces[i]) Object.assign(l.pieces[i], p); else l.pieces[i] = p; }
    for (const i of s.pz ?? []) if (l.puzzles?.[i]) l.puzzles[i].done = 1;
    if (s.mk) {
      const k = marksOf(l), { s: stains = [], r = [], x = [] } = s.mk as { s?: Stain[]; r?: Remains[]; x?: number[] };
      const put = <T extends { id: number }>(was: T[], now: T[]): T[] => {
        const by = new Map(was.filter((m) => !x.includes(m.id)).map((m) => [m.id, m]));
        for (const m of now) by.set(m.id, m);
        return [...by.values()];
      };
      k.stains = put(k.stains, stains);
      k.remains = put(k.remains, r);
    }
    if (s.wx) l.weather = { kind: s.wx[0], until: s.wx[1] };
    if (s.ar) l.incoming = s.ar;
    if (s.o) {
      const was = this.world.ongoing;
      this.world.ongoing = (s.o as { dur: number; data: { x: number; y: number } }[]).map((o) => {
        const had = was.find((x) => x.data.x === o.data.x && x.data.y === o.data.y);
        if (had) { Object.assign(had.data, o.data); return had; }
        return { id: "spike_launcher", owner: this.player, dur: o.dur, t: 0, acc: 0, data: o.data, startX: 0, startY: 0, serial: 0, level: l.key } as Ongoing;
      });
    }
  }

  private lordOf(uid: number): Actor | undefined {
    if (!uid) return undefined;
    if (uid === this.player.uid) return this.player;
    let l = this.lords.get(uid);
    if (!l) this.lords.set(uid, l = { isPlayer: true, uid, team: "player", status: new Map(), marks: new Map(), playerName: "", alive: () => true } as unknown as Lord);
    const m = this.mates.find((o) => o.uid === uid);
    if (m && l.pvp === undefined) { l.pvp = m.pvp; if (m.ally && this.player.party !== undefined) l.party = this.player.party; }
    return l;
  }

  private creature(s: MonSnap): void {
    const l = this.level;
    let m = l.monsters.find((o) => o.uid === s.u);
    const fresh = !m;
    if (!m) {
      if (!s.d) return;
      const x = s.x ?? 0, y = s.y ?? 0;
      m = new Monster(s.p ? playerDef(s.p) : defFrom(s.d), Math.floor(x), Math.floor(y));
      m.uid = s.u;
      m.px = x;
      m.py = y;
      l.monsters.push(m);
      this.glides.set(s.u, { x, y, tx: x, ty: y, t: 1 });
    } else if (typeof s.d === "string" ? s.d !== m.def.id && s.d !== "PLAYER" : s.d) {
      // Changed into something else: the view is rebuilt for a new body.
      const old = m;
      m = Object.assign(new Monster(defFrom(s.d!), old.tx, old.ty), { ...old, def: defFrom(s.d!) });
      l.monsters[l.monsters.indexOf(old)] = m;
    }
    if (!fresh && (s.x !== undefined || s.y !== undefined)) {
      const n = this.glides.get(s.u)!, x = s.x ?? n.tx, y = s.y ?? n.ty;
      if (Math.hypot(x - m.px, y - m.py) > 2.5) { m.px = x; m.py = y; }
      Object.assign(n, { x: m.px, y: m.py, tx: x, ty: y, t: 0 });
      m.tx = Math.floor(x);
      m.ty = Math.floor(y);
    }
    if (s.h !== undefined) m.hp = s.h;
    if (s.hm !== undefined) m.maxHp = s.hm;
    if (s.t) m.team = s.t as Monster["team"];
    if (s.s) m.state = s.s as MonState;
    if (s.w !== undefined) m.inv.weapon = s.w ?? undefined;
    if (s.a !== undefined) m.inv.armour = s.a ?? undefined;
    if (s.st) m.status = new Map(s.st.map((k) => [k, 99]));
    if (s.n !== undefined) m.customName = s.n || undefined;
    if (s.f !== undefined) m.foeUid = s.f || undefined;
    if (s.gx !== undefined) m.goalX = s.gx;
    if (s.gy !== undefined) m.goalY = s.gy;
    if (s.sm !== undefined) m.summonedFor = s.sm ? 99 : 0;
    if (s.an) { m.attackAnim = s.an; m.attackHow = s.ah; }
    if (s.lo !== undefined) m.lord = this.lordOf(s.lo);
    if (s.yw !== undefined) m.yaw = s.yw;
    if (s.ca !== undefined) m.casting = s.ca < 0 ? undefined : s.ca;
    if (s.v !== undefined) { if (s.v) this.seen.add(s.u); else this.seen.delete(s.u); }
    if (s.p) {
      const lord = this.lordOf(s.u) as Lord;
      Object.assign(lord, { playerName: s.p.name, species: DATA.species[s.p.species], job: DATA.jobs[s.p.job], xl: s.p.xl, pvp: s.p.pvp, party: s.p.party || undefined, helmet: s.p.hat, offhand: s.p.off ?? undefined, cloak: s.p.cloak, gloves: s.p.hands, boots: s.p.feet });
      m.lord = lord;
      const game = this;
      m.avatarOf = { player: lord, get bot() { return game.mates.find((o) => o.uid === m.uid)?.bot; } } as unknown as Game;
      m.def.hd = s.p.xl;
    }
  }

  private drop(uid: number): void {
    this.level.monsters = this.level.monsters.filter((m) => m.uid !== uid);
    this.glides.delete(uid);
    this.seen.delete(uid);
  }

  private shot(o: ProjSnap): void {
    const had = this.projectiles.find((x) => x.id === o.id);
    const at = { x: o.x, y: o.y, dx: o.dx, dy: o.dy };
    if (had) { Object.assign(had, at); return; }
    this.projectiles.push({
      ...at, id: o.id, z: o.z, speed: o.v, range: 99, owner: this.actor(o.o) ?? this.player, team: "neutral", name: o.n, colour: o.c, size: o.sz, toHit: 0, flavour: o.fl, ench: !!o.en, power: 0, beam: !!o.b,
      explode: 0, ac: "normal", item: o.it, launcher: o.la, brand: o.br, hits: new Set(), dead: false, age: 0,
    } as Projectile);
  }

  private actor(uid: number | undefined): Actor | undefined {
    return uid === this.player.uid ? this.player : this.level.monsters.find((m) => m.uid === uid);
  }

  private event(o: Record<string, unknown>): void {
    const h = this.hooks, l = this.level;
    switch (o.k) {
      case "got": h.pickedUp?.(o.item as Item); return;
      case "read": h.read?.(String(o.text)); return;
      case "arm":
        // Already seen, when you struck.
        if ((o.kind === "melee" || o.kind === "shoot") && performance.now() - this.armed < 1000) return;
        h.swing?.(o.kind as "melee", o.colour as number | undefined);
        return;
      case "anim": { const m = l.monsters.find((x) => x.uid === o.u); if (m) { m.attackAnim = o.t as number; m.attackHow = o.how as Monster["attackHow"]; } return; }
      case "swing": case "throw": if (performance.now() - this.armed < 1000) { this.armed = 0; return; }
    }
    const e: Record<string, unknown> = { ...o };
    for (const [k, v] of Object.entries(o)) {
      const u = (v as { u?: number } | null)?.u;
      if (v && typeof v === "object" && u !== undefined) {
        e[k] = this.actor(u);
        // Whoever did it may be out of sight; but it can't be shown on somebody who is.
        if (!e[k] && o.k !== "talk" && (k === "m" || k === "target" || k === "who" || k === "caster")) return;
      }
    }
    if (o.k === "chest") {
      const c = o.chest as Chest;
      e.chest = l.chests?.find((x) => x.x === c.x && x.y === c.y);
      if (!e.chest) return;
      (e.chest as Chest).theirs = o.by !== undefined;
    }
    if (o.k === "prop" && o.broken) { l.props?.delete(o.id as number); (l.broken ??= new Set()).add(o.id as number); }
    if (o.k === "playerHurt") h.playerHurt?.(o.dmg as number);
    h.sfx?.(e as SfxEvent);
    h.vfx?.(e as SfxEvent);
    if (o.k === "monDie") {
      const m = e.m as Monster;
      m.hp = 0;
      m.dead = true;
      h.monsterDied?.(m);
      this.drop(m.uid);
    }
  }
}

function defFrom(d: string | Record<string, unknown>): MonsterDef {
  if (typeof d === "string") return DATA.monsters[d];
  return { ...(d.base ? DATA.monsters[d.base as string] : {}), ...d } as unknown as MonsterDef;
}

function playerDef(p: NonNullable<MonSnap["p"]>): MonsterDef {
  return { ...DATA.monsters.MONS_HUMAN, id: "PLAYER", name: p.name, hd: p.xl, exp: 0, unique: true, spells: null, flags: ["warm_blood", "speaks", "no_flee"], size: sizeOf(p.species) };
}

const sizeOf = (species: string) => (DATA.species[species]?.size || "medium").toLowerCase().replace("size_", "");
