// Playing over a real connection, with browsers that have no screen: rooms, walking, commands, dropped connections, saves,
// deaths and scores. Usage: npx tsx tools/net-test.ts [part of a section's name]
import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { Store } from "../server/db";
import { Hub } from "../server/hub";
import type { Room } from "../server/room";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { addStatus, hasStatus, tileX, tileY } from "../src/game/actor";
import { act } from "../src/game/commands";
import { AutoExplore } from "../src/game/explore";
import type { Game } from "../src/game/game";
import { newItem } from "../src/game/items";
import { isKeeper, onDisplay, staffShops } from "../src/game/keepers";
import { Monster } from "../src/game/monster";
import { tickFinale } from "../src/game/finale";
import { isRoof } from "../src/dungeon/roof";
import { Connection, type End, type Lobby } from "../src/net/client";
import { type Heard, packVoice, unpackVoice } from "../src/net/speech";
import type { NetGame } from "../src/net/mirror";
import type { CharInfo, RoomInfo, ScoreRow, ToServer, WatchInfo } from "../src/net/protocol";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: unknown, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => unknown, secs = 5): Promise<boolean> {
  for (const end = performance.now() + secs * 1000; performance.now() < end;) { if (ok()) return true; await sleep(10); }
  check(false, `${what} (waited ${secs} s)`);
  return false;
}

const FILE = join(tmpdir(), `megacrawl-net-test-${process.pid}.db`);
let hub!: Hub, url = "", http!: ReturnType<typeof createServer>;
async function startServer(): Promise<void> {
  hub = new Hub(new Store(FILE), { guests: 1e9 });
  http = createServer();
  new WebSocketServer({ server: http, maxPayload: 64 * 1024, perMessageDeflate: { threshold: 400 } }).on("connection", (ws) => hub.connect(ws, "test"));
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
  hub.run();
}
async function stopServer(): Promise<void> { await hub.stop(); hub.store.close(); http.close(); http.closeAllConnections(); }

/** A player without a screen. */
class Client {
  token: string | null = null;
  conn!: Connection;
  explore?: AutoExplore;
  lobby?: Lobby;
  chars?: CharInfo[];
  rooms?: RoomInfo[];
  scores?: ScoreRow[];
  players?: WatchInfo[];
  ended?: End;
  left?: string;
  afk: number[] = [];
  said: string[] = [];
  nos: string[] = [];
  asked: string[] = [];
  starts = 0;
  each?: (g: NetGame, dt: number) => void;
  private t = performance.now();
  private timer: NodeJS.Timeout;
  constructor(readonly name: string) {
    this.connect();
    this.timer = setInterval(() => this.frame(), 16);
  }
  connect(): void {
    this.conn = new Connection(url, { get: () => this.token, set: (t) => { this.token = t; } }, WebSocket as never);
    this.conn.on = {
      lobby: (m) => { this.lobby = m; }, chars: (m) => { this.chars = m.list; }, rooms: (m) => { this.rooms = m.list; }, scores: (m) => { this.scores = m.list; }, players: (m) => { this.players = m.list; },
      end: (m) => { this.ended = m; }, left: (w) => { this.left = w ?? "left"; }, afk: (s) => { this.afk.push(s); }, no: (w) => { this.nos.push(w); }, ask: (m) => { this.asked.push(m.title); this.conn.send({ m: "say", id: m.id, v: m.opts[0]?.value }); },
      start: (g) => {
        this.starts++;
        this.explore = new AutoExplore(g);
        this.explore.leader = (uid) => g.mates.find((o) => o.uid === uid && !o.over);
        g.hooks.said = (text) => this.said.push(text);
      },
    };
  }
  get g(): NetGame { return this.conn.game!; }
  send(m: ToServer): void { this.conn.send(m); }
  private frame(): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.t) / 1000), g = this.conn.game;
    this.t = now;
    if (g?.level) {
      if (!g.over) { this.each?.(g, dt); if (this.explore?.active) this.explore.update(dt); }
      g.update(dt);
    }
    this.conn.tick();
  }
  async ready(): Promise<void> { await until(`${this.name} is connected`, () => this.conn.connected); }
  bye(): void { this.conn.close(); clearInterval(this.timer); }
}
const roomOf = (c: Client): Room => [...hub.rooms.values()].find((r) => [...r.members.values()].some((m) => m.g && m.name === c.name))!;
const real = (c: Client): Game => [...roomOf(c).members.values()].find((m) => m.name === c.name)!.g!;
const pick = (name: string, species = "SP_MINOTAUR", job = "JOB_FIGHTER") => ({ name, species, job });

/** Flat empty ground on the server, with the players in a row. */
function arena(...cs: Client[]): void {
  const gs = cs.map(real), l = gs[0].level;
  for (let y = 18; y < 34; y++) for (let x = 18; x < 40; x++) { l.set(x, y, F.FLOOR); l.traps.delete(l.idx(x, y)); }
  for (const m of [...l.monsters]) if (!m.avatarOf) l.removeMonster(m);
  l.items = [];
  gs.forEach((g, i) => g.world.run(g, () => { g.moveActorTo(g.player, 24 + i * 2, 26); g.updateVisibility(); }));
}
const foe = (c: Client, name: string, x: number, y: number) => {
  const g = real(c), m = new Monster(DATA.monsterByName.get(name)!, x, y);
  g.level.placeMonster(m, x, y);
  m.state = "hunt";
  return m;
};
const apart = (c: Client) => Math.hypot(c.g.player.px - real(c).player.px, c.g.player.py - real(c).player.py);
const walk = (dx: number, dy: number) => (g: NetGame, dt: number) => g.movePlayer(dx, dy, dt);

async function coop(a: Client, b: Client, hardcore = false): Promise<string> {
  await Promise.all([a.ready(), b.ready()]);
  a.lobby = b.lobby = undefined;
  a.send({ m: "create", hardcore });
  await until("a room is made", () => a.lobby);
  const code = a.lobby!.code;
  b.send({ m: "enter", code: code.toLowerCase() });
  await until("both are in the lobby", () => a.lobby!.seats.length === 2 && b.lobby?.seats.length === 2);
  a.send({ m: "pick", char: pick(a.name) });
  b.send({ m: "pick", char: pick(b.name, "SP_DEEP_ELF", "JOB_CONJURER") });
  a.send({ m: "ready", on: true });
  a.send({ m: "begin" });
  await until("it doesn't start before everybody is ready", () => a.nos.length);
  check(!a.conn.playing, "the game waits for everybody");
  b.send({ m: "ready", on: true });
  await until("everybody is ready", () => a.lobby!.seats.every((s) => s.ready));
  a.send({ m: "begin" });
  await until("both are in the game", () => a.starts && b.starts && a.conn.playing && b.conn.playing);
  return code;
}

const only = process.argv[2] ?? "";
async function section(name: string, fn: () => Promise<void>): Promise<void> {
  if (!name.includes(only)) return;
  const t = performance.now(), errors = console.error;
  console.error = (...a) => { fails++; console.log("SERVER ERROR", ...a); };
  try { await fn(); } catch (e) { fails++; console.log(`FAIL ${name}:`, e); }
  console.error = errors;
  console.log(`${name}: ${((performance.now() - t) / 1000).toFixed(1)} s`);
}

await startServer();

await section("co-op", async () => {
  const a = new Client("Ann"), b = new Client("Bob"), code = await coop(a, b);
  check(a.g.player.xl === 1 && a.g.player.inventory.length > 2 && !!a.g.player.equip.weapon && a.g.level.key === "BRANCH_DUNGEON:1", "a new character is at the start with its things");
  check(a.g.mates.length === 2 && a.g.mates.every((m) => m.ally), "the party list has everybody");
  check(b.g.player.spells.length > 0 && b.g.player.actionBar.some((s) => s), "spells and the action bar are there");

  arena(a, b);
  await until("they see each other", () => a.g.level.monsters.some((m) => m.avatarOf) && b.g.level.monsters.some((m) => m.avatarOf));
  // walking
  await sleep(300);
  const warp = a.g.warp;
  a.each = walk(0, 1);
  await sleep(800);
  a.each = walk(0, -1);
  await sleep(800);
  a.each = undefined;
  await sleep(300);
  check(a.g.warp === warp, `walking needs no corrections (${a.g.warp - warp})`);
  check(apart(a) < 0.1, `both agree where you are (${apart(a).toFixed(2)})`);
  const A = b.g.level.monsters.find((m) => m.uid === a.g.player.uid)!;
  check(A && Math.hypot(A.px - a.g.player.px, A.py - a.g.player.py) < 0.15, "others see you where you are");
  check(A?.name(true) === "Ann" && A.avatarOf, "and who you are");

  // cheating: too fast, and through walls
  const server = real(a).player, at = [server.px, server.py];
  a.conn.tick = () => { /* silent */ };
  for (let i = 0; i < 10; i++) { a.send({ m: "at", a: [at[0] + 8, at[1], 0, 0, a.g.warp] }); await sleep(50); }
  check(server.px - at[0] < 4, `nobody walks faster than they can (${(server.px - at[0]).toFixed(1)} tiles in half a second)`);
  delete (a.conn as { tick?: unknown }).tick;
  await until("and the browser is put right", () => apart(a) < 0.3);

  // things
  const p = real(a).player;
  p.inventory.push(Object.assign(newItem("potion", "POT_HASTE"), { quantity: 2 }));
  await until("new things turn up in the pack", () => a.g.player.inventory.some((i) => i.sub === "POT_HASTE"));
  act(a.g, { k: "quaff", item: a.g.player.inventory.find((i) => i.sub === "POT_HASTE")!.uid });
  await until("a potion works", () => hasStatus(a.g.player, "hasted"));
  check(hasStatus(p, "hasted") && a.g.player.inventory.find((i) => i.sub === "POT_HASTE")?.quantity === 1, "and is used up");
  const body = a.g.player.equip.body!;
  act(a.g, { k: "remove", item: body.uid });
  await until("armour comes off", () => !a.g.player.equip.body, 8);
  act(a.g, { k: "drop", item: body.uid });
  await until("and can be dropped", () => a.g.level.items.some((i) => i.item.uid === body.uid) && !a.g.player.inventory.some((i) => i.uid === body.uid));
  await until("where others see it", () => b.g.level.items.some((i) => i.item.uid === body.uid));
  act(a.g, { k: "take", item: body.uid });
  await until("and picked up again", () => a.g.player.inventory.some((i) => i.uid === body.uid));
  const scroll = newItem("scroll", "SCR_ENCHANT_ARMOUR");
  p.inventory.push(scroll);
  let target = "";
  a.conn.on.target = (m) => { target = m.kind; act(a.g, { k: "target", kind: m.kind, item: body.uid }); };
  await until("a scroll turns up", () => a.g.player.inventory.some((i) => i.uid === scroll.uid));
  act(a.g, { k: "read", item: scroll.uid });
  await until("a scroll asks what to work on, and does", () => target && (a.g.player.inventory.find((i) => i.uid === body.uid)?.plus ?? 0) > body.plus - 0.5 && !a.g.player.inventory.some((i) => i.uid === scroll.uid));

  // a fight
  p.status.delete("hasted");
  const rat = foe(a, "rat", tileX(p), tileY(p) - 2), hits: string[] = [];
  let lies: number | undefined;
  a.g.hooks.sfx = (e) => { hits.push(e.k); if (e.k === "monDie") lies = e.lies?.id; };
  a.each = (g) => { const m = g.level.monsters.find((o) => o.uid === rat.uid); if (m) g.player.yaw = Math.atan2(-(m.px - g.player.px), -(m.py - g.player.py)); g.updateAim(g.player.yaw); g.playerAttack(); };
  await until("a rat can be killed", () => rat.dead, 15);
  await until("which everybody sees", () => !a.g.level.monsters.some((m) => m.uid === rat.uid) && !b.g.level.monsters.some((m) => m.uid === rat.uid));
  await until("what it left on the floor is the same for everybody", () => { const own = JSON.stringify(real(a).level.marks?.stains); return own && [a, b].every((c) => JSON.stringify(c.g.level.marks?.stains) === own) && real(a).level.marks!.remains.length === b.g.level.marks!.remains.length; });
  check(lies !== undefined && real(a).level.marks!.remains.some((r) => r.id === lies), `and whoever saw it knows which body it is (${lies})`);
  a.each = undefined;
  // A minotaur's headbutt can be what kills it: that is a wound without a blow.
  check(hits.includes("swing") && (hits.includes("hit") || hits.includes("wound")) && hits.includes("monDie"), `and hears (${[...new Set(hits)].join()})`);
  await until("and learns from", () => a.g.player.xp > 0 && b.g.player.xp > 0, 2);

  // resting, and teleporting to each other
  // (once the last blow has arrived)
  await sleep(800);
  p.hp = 1;
  real(a).lastFight = -99;
  act(a.g, { k: "rest" });
  await until("you sit down", () => a.g.sitting?.phase === "sit");
  check(hasStatus(p, "sitting"), "which the server knows");
  await until("and recover", () => a.g.player.hp > 2, 10);
  a.each = walk(0, 1);
  await until("walking makes you get up", () => !a.g.sitting);
  a.each = undefined;
  p.hp = p.maxHp;
  real(b).world.run(real(b), () => real(b).enterLevel("BRANCH_DUNGEON", 2, { kind: "down", idx: 0 }));
  await until("somebody changes levels", () => b.g.level.key === "BRANCH_DUNGEON:2");
  check(b.g.player.px === real(b).player.px, "and is where the stairs lead");
  for (const m of [...real(b).level.monsters]) if (!m.avatarOf) real(b).level.removeMonster(m);
  real(a).lastFight = -99;
  act(a.g, { k: "recall", who: b.g.player.uid });
  await until("you can teleport to an ally", () => a.g.level.key === "BRANCH_DUNGEON:2", 8);
  check(Math.hypot(a.g.player.px - b.g.player.px, a.g.player.py - b.g.player.py) < 6, "and are beside them");

  // a dropped connection
  const uid = a.g.player.uid, game = a.g;
  (a.conn as unknown as { ws: WebSocket }).ws.terminate();
  await until("the server notices", () => real(a).away, 2);
  await until("you are back by yourself", () => a.conn.connected && !real(a).away);
  await sleep(200);
  check(a.g === game && a.g.player.uid === uid && a.starts === 1 && apart(a) < 0.1, "where you were");

  // leaving, and coming back later, even after a restart
  const xp = real(a).player.xp, hp = real(a).player.maxHp;
  a.conn.quit();
  await until("you can leave", () => b.g.mates.length === 1, 3);
  b.bye();
  await until("an empty room is put away", () => !hub.rooms.has(code), 14);
  await stopServer();
  await startServer();
  a.conn.close();
  a.connect();
  await a.ready();
  a.send({ m: "rooms" });
  await until("your rooms are listed", () => a.rooms?.length);
  check(a.rooms![0].code === code && [...a.rooms![0].members].sort().join() === "Ann,Bob", `with their members (${JSON.stringify(a.rooms)})`);
  a.send({ m: "enter", code });
  await until("a saved room can be entered", () => a.starts === 2);
  check(a.g.player.playerName === "Ann" && a.g.player.maxHp === hp && a.g.player.xp === xp && a.g.level.key === "BRANCH_DUNGEON:2", `as you left it (${a.g.level.key}, xp ${a.g.player.xp} of ${xp})`);
  const c = new Client("Cas");
  await c.ready();
  c.send({ m: "enter", code });
  await until("others can join later", () => c.lobby);
  check(c.lobby!.started && c.lobby!.seats.length === 3, "and see who is who");
  c.send({ m: "pick", char: pick("Cas") });
  c.send({ m: "ready", on: true });
  await until("at once", () => c.conn.playing && c.g?.level);
  check(c.g.player.xl === 1 && c.g.level.key === "BRANCH_DUNGEON:1", "from the start");
  a.bye();
  c.bye();
});

await section("following", async () => {
  const a = new Client("Fay"), b = new Client("Gus");
  await coop(a, b);
  arena(a, b);
  await sleep(900);
  check(b.explore!.follow(a.g.player.uid), "you can follow somebody near");
  a.each = walk(1, 0);
  await sleep(1300);
  a.each = walk(0, 1);
  await sleep(500);
  a.each = undefined;
  await sleep(1200);
  const d = Math.hypot(a.g.player.px - b.g.player.px, a.g.player.py - b.g.player.py);
  check(b.explore!.active && d < 2.5, `they stay close (${d.toFixed(1)})`);
  // down the stairs
  const g = real(a), s = g.level.stairs.find((o) => o.feat === F.STAIRS_DOWN)!;
  for (const c of [a, b]) real(c).world.run(real(c), () => real(c).moveActorTo(real(c).player, s.x, s.y + (c === b && g.level.get(s.x, s.y + 1) === F.FLOOR ? 1 : 0)));
  for (const c of [a, b]) for (let i = 0; i < real(c).level.explored.length; i++) real(c).world.mapOf(real(c), real(c).level)[i] = 1;
  await until("both are at the stairs", () => apart(a) < 0.1 && apart(b) < 0.1);
  b.explore!.follow(a.g.player.uid, true);
  await sleep(300);
  a.g.useStairs();
  await until("and follow you down the stairs", () => b.g.level.key === a.g.level.key && a.g.level.key === "BRANCH_DUNGEON:2", 6);
  a.bye();
  b.bye();
});

await section("fliers", async () => {
  const a = new Client("Ray"), b = new Client("Sal");
  await coop(a, b);
  arena(a, b);
  // A balcony at the edge of the arena, and something on its way in to it.
  const g = real(a), l = g.level;
  l.balconies.push({ x: 30, y: 26, dx: 0, dy: 1 });
  l.incoming = [{ id: "MONS_BAT", b: l.balconies.length - 1, from: g.time, at: g.time + 1.5 }];
  await until("both see it coming", () => a.g.level.incoming?.length === 1 && b.g.level.incoming?.[0]?.id === "MONS_BAT");
  check(Math.abs(b.g.level.incoming![0].at - l.incoming[0].at) < 1e-6, "and when it will land");
  await until("it lands on the ledge", () => l.monsters.some((m) => m.def.id === "MONS_BAT" && m.tx === 30 && m.ty === 28), 4);
  check(!l.incoming?.length, "and is no longer on its way");
  await until("the others see it land", () => !b.g.level.incoming?.length && b.g.level.monsters.some((m) => m.def.id === "MONS_BAT"));
  a.bye();
  b.bye();
});

await section("hardcore", async () => {
  const a = new Client("Hal"), b = new Client("Ida"), code = await coop(a, b, true);
  arena(a, b);
  const kill = (c: Client) => real(c).world.run(real(c), () => real(c).damagePlayer(9999, "a test"));
  kill(a);
  await until("death is the end", () => a.ended, 2);
  check(a.ended!.again, "but the others go on");
  await until("what they had lies there", () => b.g.level.items.length > 3);
  await until("and you can make a new character", () => a.lobby?.started && a.lobby.seats.some((s) => s.you && !s.ready), 5);
  a.send({ m: "pick", char: pick("Hal the Second") });
  a.send({ m: "ready", on: true });
  await until("who joins them", () => a.starts === 2);
  kill(b);
  await until("again", () => b.ended);
  [...hub.rooms.get(code)!.members.values()].filter((m) => m.g && !m.g.over).forEach((m) => m.g!.world.run(m.g!, () => m.g!.damagePlayer(9999, "a test")));
  a.ended = undefined;
  await until("when all are dead it is over", () => a.ended && !a.ended.again && !hub.rooms.has(code), 6);
  check(!hub.store.hasRoom(code), "for good");
  a.bye();
  b.bye();
});

await section("adventure", async () => {
  const a = new Client("Jon"), b = new Client("Kim");
  await Promise.all([a.ready(), b.ready()]);
  a.send({ m: "play", mode: "pve", char: pick("Jon") });
  await until("you get into a public world", () => a.starts);
  b.send({ m: "play", mode: "pve", char: pick("Kim", "SP_SPRIGGAN", "JOB_ENCHANTER") });
  await until("and so do others", () => b.starts);
  check(a.g.code === b.g.code, "the same one");
  real(a).player.gold = 77;
  real(a).world.run(real(a), () => real(a).damagePlayer(9999, "a test"));
  await until("dying isn't the end", () => a.g.over === "dead");
  await until("you wake at the entrance", () => !a.g.over && a.g.player.hp === a.g.player.maxHp && a.g.level.key === "BRANCH_DUNGEON:1", 6);
  check(real(a).player.gold === 0 && a.g.lastDeath, "without your gold");
  real(a).player.gold = 55;
  a.conn.quit();
  a.send({ m: "chars", mode: "pve" });
  await until("your character is kept", () => a.chars?.length === 1 && b.g.mates.length === 1, 14);
  a.send({ m: "play", mode: "pve", id: a.chars![0].id });
  await until("and can be played again", () => a.starts === 2 && a.g?.level);
  check(a.g.player.gold === 55 && a.g.player.playerName === "Jon", "as it was");
  b.send({ m: "play", mode: "pve", id: a.chars![0].id });
  await sleep(200);
  check(b.starts === 1, "but not by others");
  b.send({ m: "play", mode: "pvp", id: a.chars![0].id });
  a.conn.quit();
  // With an enemy near they stay a little longer.
  await until("out of the dungeon", () => b.g.mates.length === 1, 14);
  a.send({ m: "play", mode: "pvp", id: a.chars![0].id });
  await until("nor in another mode", () => a.nos.length);
  a.bye();
  b.bye();
});

await section("versus", async () => {
  const a = new Client("Lia"), b = new Client("Max");
  await Promise.all([a.ready(), b.ready()]);
  a.send({ m: "play", mode: "pvp", char: pick("Lia") });
  await until("Lia is in", () => a.starts);
  b.send({ m: "play", mode: "pvp", char: pick("Max") });
  await until("Max is in", () => b.starts);
  arena(a, b);
  for (const c of [a, b]) { const g = real(c); g.world.run(g, () => { g.learn(60); g.player.recalc(); g.player.hp = g.player.maxHp = 30; }); }
  await until("at level 2 they can fight", () => a.g.player.pvp && b.g.player.pvp);
  const [ga, gb] = [real(a), real(b)];
  ga.world.run(ga, () => ga.moveActorTo(ga.player, 24, 26));
  gb.world.run(gb, () => gb.moveActorTo(gb.player, 25, 26));
  a.each = (g) => { const m = g.level.monsters.find((o) => o.uid === b.g?.player.uid); if (m) g.player.yaw = Math.atan2(-(m.px - g.player.px), -(m.py - g.player.py)); g.updateAim(g.player.yaw); g.playerAttack(); };
  await until("to the death", () => b.ended, 40);
  a.each = undefined;
  check(b.ended?.cause.includes("Lia") && b.ended.points! > 0, `which is told (${b.ended?.cause}, ${b.ended?.points} points)`);
  await until("everything is left behind", () => a.g.level.items.length > 2);
  check(ga.player.marks.get("pvp_kills") === 1 && ga.player.marks.get("pvp_points")! >= 100, "the winner scores");
  b.send({ m: "chars", mode: "pvp" });
  await until("the dead are gone", () => b.chars && !b.chars.length);
  const t = performance.now();
  a.conn.quit();
  await until("who leaves stays for half a minute", () => !hub.rooms.get([...hub.rooms.keys()].find((k) => hub.rooms.get(k)!.mode === "pvp")!)!.world.games.length, 33);
  check(performance.now() - t > 28_000, "and not less");
  a.send({ m: "scores" });
  await until("there is a table of scores", () => a.scores?.length === 2);
  check(a.scores![0].name === "Lia" && a.scores![0].kills === 1 && a.scores![0].alive && a.scores![0].you && !a.scores![1].alive, JSON.stringify(a.scores));
  a.bye();
  b.bye();
});

await section("talking", async () => {
  const a = new Client("Tam"), b = new Client("Uma");
  const heard: (Heard & { to: string; uid: number; mood: string; n: number })[] = [], texts: string[] = [];
  for (const c of [a, b]) {
    c.conn.on.chat = (m) => texts.push(`${c.name}<${m.name}: ${m.text}`);
    c.conn.on.voice = (d) => { const v = unpackVoice(d)!; heard.push({ to: c.name, uid: v.uid, ...v.heard, mood: v.feeling.mood, n: v.pieces.reduce((n, p) => n + p.length, 0) }); };
  }
  const speak = (c: Client) => c.conn.sendVoice(packVoice([new Uint8Array(60).fill(7), new Uint8Array(50), new Uint8Array(300)], { mood: "angry", k: 0.8 }));
  await coop(a, b);
  a.send({ m: "chat", text: "  hello\n\u202e <b>you</b>\u0000  " });
  await until("both get the text", () => texts.length === 2);
  check(texts.every((t) => t.endsWith("<Tam: hello <b>you</b>")), `tidied: ${texts}`);
  a.send({ m: "chat", text: " \u200b " });
  a.send({ m: "chat", text: { x: 1 } } as never);
  a.send({ m: "chat", text: "x".repeat(5000) });
  await until("a long one is cut", () => texts.length === 4);
  check(texts[3].length === "Uma<Tam: ".length + 160, `empty ones are dropped, long ones cut: ${texts[3].length}`);
  for (let i = 0; i < 8; i++) a.send({ m: "chat", text: `${i}` });
  await until("nobody can fill the log", () => a.nos.some((n) => n.includes("too fast")));
  check(texts.length < 12 && a.conn.connected, "but stays connected");

  speak(a);
  await sleep(200);
  check(!heard.length, "nobody hears voices who hasn't asked for them");
  a.conn.listen(true);
  b.conn.listen(true);
  await sleep(100);
  speak(a);
  await until("the group hears you", () => heard.length);
  check(heard.length === 1 && heard[0].to === "Uma" && heard[0].uid === a.g.player.uid && heard[0].loud >= 0.2 && heard[0].mood === "angry" && heard[0].n === 410, JSON.stringify(heard));
  heard.length = 0;
  for (let i = 0; i < 60; i++) speak(a);
  await sleep(300);
  check(heard.length > 20 && heard.length < 50 && a.conn.connected, `too much speech is left out: ${heard.length}`);

  // spells: by a key they take time, said aloud they go off at once
  const gb = real(b), full = gb.player.mp;
  b.g.castSpell(0);
  await until("a spell takes time", () => gb.casting);
  check(gb.player.mp === full, "before it goes off");
  await until("and then goes off", () => !gb.casting && gb.player.mp < full);
  await until("the hands are free again", () => gb.player.attackCooldown <= 0 && b.g.player.attackCooldown <= 0 && !b.g.casting);
  await sleep(400);
  gb.player.mp = full;
  b.g.castSpell(0, true);
  let charged = false;
  await until("said aloud it goes off", () => { charged ||= !!gb.casting; return gb.player.mp < full; });
  check(!charged && gb.player.attackCooldown > 0.2, `at once, and only then takes its time (${gb.player.attackCooldown.toFixed(2)} s)`);
  // after a fight, or with a foe in sight, they would have to stay for a while
  arena(a, b);
  for (const c of [a, b]) real(c).lastFight = -99;
  a.send({ m: "quit" }); b.send({ m: "quit" });
  await sleep(200);

  // in public only those who are near
  a.starts = b.starts = 0;
  a.conn.game = b.conn.game = undefined;
  a.send({ m: "play", mode: "pve", char: pick("Tam") });
  await until("one is in public", () => a.starts, 20);
  b.send({ m: "play", mode: "pve", char: pick("Uma"), code: a.g.code });
  await until("and the other", () => b.starts);
  arena(a, b);
  await sleep(1500);
  heard.length = 0;
  speak(a);
  await until("near", () => heard.length);
  const near = heard[0]?.loud, words: string[] = [], logged = texts.length;
  for (const c of [a, b]) c.conn.on.words = (m) => words.push(`${c.name}<${m.uid === a.g.player.uid}: ${m.text}`);
  a.send({ m: "words", text: " magic\n dart " });
  await until("what is said can be read", () => words.length);
  await sleep(200);
  check(words.join() === "Uma<true: magic dart" && texts.length === logged, `by others, and not as chat: ${words}`);
  words.length = 0;
  check(near > 0.35 && heard[0].direct && !heard[0].afar, `loud: ${JSON.stringify(heard[0])}`);
  const place = async (x: number) => { const g = real(b); g.world.run(g, () => { g.moveActorTo(g.player, x, 26); }); await sleep(200); heard.length = 0; speak(a); await sleep(200); };
  addStatus(real(a).player, "silenced", 1.5);
  await place(26);
  a.send({ m: "words", text: "hush" });
  await sleep(200);
  check(!words.length, "silence leaves no words");
  check(heard[0]?.below < 400 && heard[0].loud < near * 0.6, `muffled by silence: ${JSON.stringify(heard[0])}`);
  real(a).player.status.delete("silenced");
  await place(34);
  check(heard[0]?.loud > 0.02 && heard[0].loud < near * 0.5, `fainter: ${heard[0]?.loud}`);
  { const g = real(a); g.world.run(g, () => { g.moveActorTo(g.player, 19, 26); }); }
  await place(38);
  check(!heard.length, "not far away");
  a.send({ m: "words", text: "far" });
  await sleep(200);
  check(!words.length, "nor can it be read there");
  a.bye(); b.bye();
});

await section("nonsense", async () => {
  const a = new Client("Nic");
  await a.ready();
  a.send({ m: "play", mode: "pve", char: { name: "<b>x</b>\u0000", species: "SP_HUMAN", job: "JOB_FIGHTER", weapon: "constructor" } });
  await until("odd names are tidied", () => a.starts);
  check(a.g.player.playerName === "bxb", a.g.player.playerName);
  const junk: unknown[] = [null, 0, "x", [], {}, NaN, -1, 1e99, "__proto__", "constructor", { x: 1 }, [1, 2, 3, 4, 5], true, "SPELL_FIREBALL", "SP_HUMAN"];
  const kinds = ["attack", "fire", "interact", "pickup", "close", "stairs", "rest", "stand", "equip", "remove", "quaff", "read", "evoke", "quiver", "throw", "drop", "take", "cast", "memorise", "ability", "join", "train", "spellup", "target", "acquire", "buy", "chest", "door", "trap", "bar", "recall", "invite", "accept", "decline", "convoy", "halt", "leaveParty", "toString"];
  const names = ["item", "slot", "spell", "id", "god", "skill", "i", "kind", "scroll", "choice", "x", "y", "cell", "slots", "sel", "seen", "who", "goal"], any = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];
  for (let i = 0; i < 1500; i++) {
    const c: Record<string, unknown> = { k: any(kinds) };
    for (const n of names) if (Math.random() < 0.6) c[n] = Math.random() < 0.3 ? any(a.g?.player.inventory ?? [])?.uid : any(junk);
    a.send({ m: "do", c } as never);
    if (i % 10 === 0) a.send(Object.fromEntries([["m", any(["at", "say", "pick", "ready", "begin", "enter", "play", "chars", "hello", "do", "delete", "ping", "chat", "voice", "words"])], ["text", any(junk)], ["hear", any(junk)], ["a", any(junk)], ["c", any(junk)], ["id", any(junk)], ["char", any(junk)], ["code", any(junk)], ["mode", any(junk)], ["v", any(junk)], ["t", any(junk)]]) as never);
    if (i % 25 === 0) await sleep(420);
  }
  check(a.conn.connected && hub.rooms.size > 0, "the server puts up with anything");
  // a flood gets you thrown out
  const ws = (a.conn as unknown as { ws: WebSocket }).ws;
  for (let i = 0; i < 400; i++) ws.send("{\"m\":\"ping\",\"t\":1}");
  await until("but not with a flood", () => ws.readyState >= 2);
  a.bye();
});

await section("market", async () => {
  const a = new Client("Mia"), b = new Client("Noa");
  await coop(a, b);
  arena(a, b);
  const g = real(a), l = g.level, heard: [string, string, boolean][] = [];
  for (const c of [a, b]) c.g.hooks.sfx = (e) => { if (e.k === "talk") heard.push([c.name, e.text, !!e.m && e.voice.rate > 0 && !!e.clip]); };
  let opened = 0;
  a.conn.game!.onShop = () => { opened++; };
  a.each = (n) => { n.player.yaw = 0; n.updateAim(0); };
  g.world.run(g, () => { g.moveActorTo(g.player, 25, 25); l.set(25, 24, F.SHOP); l.shopSpecs.set(l.idx(25, 24), "distillery shop"); staffShops(g); g.updateVisibility(); });
  const shop = l.shops.get(l.idx(25, 24))!, seller = l.monsterAt(25, 24)!, seen = (c: Client) => c.g.level.monsters.find((m) => m.uid === seller.uid), theirs = (c: Client) => c.g.level.shops.get(l.idx(25, 24));
  await until("both see who keeps the shop, and what it has", () => [a, b].every((c) => seen(c) && isKeeper(seen(c)!) && theirs(c)?.type === "distillery" && onDisplay(theirs(c)!).length === onDisplay(shop).length));
  await sleep(400);
  heard.length = 0;
  a.send({ m: "chat", text: "Hello! Who are you?" });
  await until("who answers is heard by both", () => ["Mia", "Noa"].every((n) => heard.some((h) => h[0] === n && h[2])));
  g.player.gold = 1e5;
  const n = shop.stock.length;
  a.g.interact();
  await until("the shop opens", () => opened);
  a.g.buyFromShop(theirs(a)!, 0);
  await until("and sells", () => shop.stock.length === n - 1);
  await until("which both see on the counter", () => [a, b].every((c) => onDisplay(theirs(c)!).map((i) => i.uid).join() === onDisplay(shop).map((i) => i.uid).join()));
  a.g.playerAttack();
  await sleep(600);
  check(isKeeper(seller) && seller.hp === seller.maxHp, "one blow is only a question");
  a.g.playerAttack();
  await until("another closes the shop for everybody", () => !isKeeper(seller) && [a, b].every((c) => c.g.level.get(25, 24) === F.ABANDONED_SHOP));
  a.bye(); b.bye();
});

await section("spectating", async () => {
  const a = new Client("Pia"), b = new Client("Quinn"), w = new Client("Wim"), code = await coop(a, b);
  await w.ready();
  const list = async () => { w.players = undefined; w.send({ m: "players" }); await until("the list of players comes", () => w.players); return w.players!; };
  let l = await list();
  const pia = l.find((p) => p.name === "Pia")!;
  check(pia && pia.mode === "coop" && pia.xl === 1 && /Dungeon/.test(pia.place) && pia.title === "Minotaur Fighter" && pia.watched === 0 && l.some((p) => p.name === "Quinn"), `the list says who is playing, and where (${JSON.stringify(pia)})`);
  check(!JSON.stringify(l).includes(code), "but not the code of a private room");
  arena(a, b);
  foe(a, "orc", 30, 26).hp = 1000;
  a.said = [];
  w.send({ m: "watch", id: pia.id });
  await until("somebody watches", () => w.starts === 1);
  const eq = () => Math.hypot(w.g.player.px - real(a).player.px, w.g.player.py - real(a).player.py);
  check(w.g.watching === pia.id && w.g.code === "" && w.g.player.playerName === "Pia" && w.g.player.uid === a.g.player.uid, "through the eyes of the one they chose");
  await until("who sees that", () => a.g.watched === 1);
  check(b.g.watched === 0, "and nobody else does");
  check(real(a).world.games.length === 2 && roomOf(a).members.size === 2, "spectators aren't in the dungeon");
  await until("they have the same things", () => JSON.stringify(w.g.player.inventory.map((i) => i.uid)) === JSON.stringify(a.g.player.inventory.map((i) => i.uid)) && w.g.player.equip.weapon?.uid === a.g.player.equip.weapon?.uid);
  await until("and see the same creatures", () => a.g.level.monsters.every((m) => w.g.level.monsters.some((o) => o.uid === m.uid)) && w.g.level.monsters.some((m) => m.def.name === "orc"));

  // following
  a.each = (g, dt) => { g.player.yaw += dt * 1.5; g.player.pitch = -0.3; g.movePlayer(0, 1, dt); };
  await sleep(900);
  check(w.g.walks, "they walk along");
  a.each = undefined;
  await sleep(500);
  const turn = w.g.player.yaw - a.g.player.yaw;
  check(eq() < 0.06 && Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.03 && Math.abs(w.g.player.pitch + 0.3) < 0.02, `to the same place, looking the same way (${eq().toFixed(2)})`);
  const said: string[] = [], seen: string[] = [];
  w.g.hooks.said = (t) => said.push(t);
  w.g.hooks.swing = (k) => seen.push(k);
  w.g.hooks.sfx = (e) => seen.push(e.k);
  const g = real(a);
  g.world.run(g, () => g.msg("Only Pia reads this.", "white"));
  a.g.playerAttack();
  await until("they see every blow, and read every message", () => seen.includes("melee") && seen.includes("swing") && said.includes("Only Pia reads this."));
  act(a.g, { k: "bar", slots: a.g.player.actionBar.map(() => null), sel: 3, seen: [] });
  await until("and the action bar as it is", () => w.g.player.actionSel === 3 && w.g.player.actionBar.every((s) => !s));

  // nothing to say, nothing to do
  const talk: string[] = [];
  w.conn.on.chat = (m) => talk.push(m.text);
  w.conn.on.voice = () => talk.push("voice");
  w.conn.on.words = (m) => talk.push(m.text);
  w.conn.listen(true);
  b.conn.on.chat = (m) => talk.push(`to Quinn: ${m.text}`);
  a.send({ m: "chat", text: "secret" });
  a.conn.sendVoice(packVoice([new Uint8Array(40)], { mood: "neutral", k: 0 }));
  a.send({ m: "words", text: "whisper" });
  w.send({ m: "chat", text: "look behind you" });
  const x = g.player.px, hp = g.player.inventory.length;
  w.send({ m: "at", a: [g.player.px + 1, g.player.py, 0, 0, w.g.warp] });
  w.send({ m: "do", c: { k: "drop", item: g.player.inventory[0].uid } });
  act(w.g, { k: "drop", item: g.player.inventory[0].uid });
  await sleep(500);
  check(talk.join() === "to Quinn: secret", `they neither hear nor say anything (${talk.join()})`);
  check(g.player.px === x && g.player.inventory.length === hp, "and can't touch anything");

  // elsewhere
  g.world.run(g, () => g.enterLevel("BRANCH_DUNGEON", 2, { kind: "start" }));
  await until("they come along to another floor", () => w.g.level.key === "BRANCH_DUNGEON:2" && eq() < 0.1);
  check((await list()).find((p) => p.name === "Pia")!.watched === 1, "the list counts spectators");

  // a dropped line
  (w.conn as unknown as { ws: WebSocket }).ws.close();
  await until("a lost spectator no longer counts", () => a.g.watched === 0);
  await until("and comes back by themselves", () => a.g.watched === 1 && w.conn.connected);
  await sleep(300);
  check(w.starts === 1 && eq() < 0.1 && w.left === undefined, "to the same picture");

  // two of them; and no more
  const v = new Client("Vic");
  await v.ready();
  v.send({ m: "watch", id: pia.id });
  await until("there are two", () => a.g.watched === 2 && w.g.watched === 2);
  v.conn.quit();
  await until("and one again", () => a.g.watched === 1);
  a.conn.hide(true);
  await until("who isn't wanted is sent away", () => w.left && a.g.watched === 0);
  check(/doesn't allow/.test(w.left!) && !w.conn.playing, "and told why");
  l = await list();
  check(!l.some((p) => p.name === "Pia") && l.some((p) => p.name === "Quinn"), "they aren't on the list any more");
  w.nos = [];
  w.send({ m: "watch", id: pia.id });
  await until("nor can they be watched", () => w.nos.some((n) => /doesn't allow/.test(n)));
  (a.conn as unknown as { ws: WebSocket }).ws.close();
  await sleep(1200);
  check(a.conn.connected && !(await list()).some((p) => p.name === "Pia"), "which isn't forgotten when their line drops");

  // the end
  w.left = undefined;
  w.send({ m: "watch", id: l.find((p) => p.name === "Quinn")!.id });
  await until("they can watch somebody else", () => w.starts === 2 && b.g.watched === 1);
  b.send({ m: "watch", id: pia.id });
  await until("players can't watch", () => b.nos.some((n) => /yourself/.test(n)));
  b.conn.quit();
  await until("until those leave", () => w.left, 14);
  check(/Quinn has left/.test(w.left!), "which they are told");
  a.bye(); b.bye();

  const d = new Client("Dee");
  await d.ready();
  d.send({ m: "play", mode: "pvp", char: pick("Dee") });
  await until("in PvP", () => d.starts);
  const dee = (await list()).find((p) => p.name === "Dee")!;
  check(dee?.mode === "pvp" && dee.room === d.g.code && dee.hardcore, "the list has the room of public games");
  w.left = undefined;
  w.send({ m: "watch", id: dee.id });
  await until("they watch", () => d.g.watched === 1 && w.starts === 3);
  const r = roomOf(d), G = real(d);
  G.world.run(G, () => { G.player.deathCause = "a test"; G.player.hp = 0; G.over = "dead"; });
  await until("a death", () => w.g?.over === "dead");
  await until("and the end", () => w.left, 8);
  check(/Dee has died, killed by a test/.test(w.left!) && r.watchers.size === 0, `of which they are told (${w.left})`);
  w.bye(); v.bye(); d.bye();
});

await section("idle", async () => {
  // Who does nothing is warned, then logged off; who keeps moving isn't; moving after the warning takes it back.
  const a = new Client("Ida"), b = new Client("Ben"), was = hub.afk;
  await coop(a, b);
  hub.afk = { warn: 3000, off: 6000 };
  a.left = b.left = undefined;
  let t = 0;
  b.each = (g, dt) => { t += dt; g.player.yaw = Math.sin(t); };
  await until("the idle one is warned", () => a.afk.some((s) => s > 0), 6);
  check(a.afk.some((s) => s > 0 && s <= 3), `warned with seconds to go (${a.afk})`);
  a.each = (g, dt) => { t += dt; g.player.yaw = Math.cos(t); };
  await until("and moves again", () => a.afk.includes(0), 3);
  check(a.afk.includes(0), "moving takes the warning back");
  a.each = undefined;
  await until("then is logged off", () => a.left, 10);
  check(/10 minutes/.test(a.left ?? ""), `logged off, and told why (${a.left})`);
  check(!b.left && b.conn.playing, "the one who moves stays in");
  hub.afk = was;
  a.bye(); b.bye();
});

await section("finale", async () => {
  /** Out of the dungeon with the Orb: onto the roof, where the finale is hurried along on the server. */
  const outWith = async (c: Client) => {
    const g = real(c), s = g.level.stairs.find((o) => o.feat === F.EXIT_DUNGEON)!;
    g.player.hasOrb = true;
    g.world.run(g, () => g.moveActorTo(g.player, s.x, s.y));
    await until("you stand on the way out", () => apart(c) < 0.1);
    c.g.useStairs();
    await until("and come out on a roof", () => isRoof(real(c).level), 6);
  };
  const hurry = async (c: Client) => {
    const g = real(c);
    for (let i = 0; i < 2400 && g.level.finale && g.level.finale.step !== "over"; i++) { tickFinale(g, 0.05); if (i % 40 === 0) await sleep(5); }
    await until("the card comes", () => c.ended, 8);
  };
  // Private Co-op: everybody there is taken, and everybody has won.
  const a = new Client("Pip"), b = new Client("Quin");
  await coop(a, b);
  await outWith(a);
  check(isRoof(real(b).level), "the others in your party come up with you");
  await hurry(a);
  check(a.ended?.over === "won" && !!a.ended.stats && a.ended.stats.name === "Pip", "you have won, with your card");
  await until("so has your friend", () => b.ended, 6);
  check(b.ended?.over === "won" && b.ended.stats?.name === "Quin" && !b.ended.goOn, `so has your friend, with their own card (${b.ended?.over})`);
  check(a.ended!.stats!.lost >= 1, `and you lost them on the way (${a.ended!.stats!.lost})`);
  a.bye();
  b.bye();
  // Public Co-op: only you go, and you go on afterwards.
  const c = new Client("Rue"), d = new Client("Sol");
  await Promise.all([c.ready(), d.ready()]);
  c.send({ m: "play", mode: "pve", char: pick("Rue") });
  await until("in a public world", () => c.starts);
  d.send({ m: "play", mode: "pve", char: pick("Sol", "SP_SPRIGGAN", "JOB_ENCHANTER") });
  await until("with somebody else", () => d.starts);
  await outWith(c);
  check(!isRoof(real(d).level), "nobody else is taken up");
  await hurry(c);
  check(c.ended?.over === "won" && !!c.ended.goOn && !!c.ended.stats, "you have won, and may go on");
  await until("back at the mouth of the dungeon", () => !c.g.over && c.g.level?.key === "BRANCH_DUNGEON:1", 6);
  check(!real(c).player.hasOrb && real(c).player.marks.get("orbs") === 1 && !d.ended, "without the Orb, which is counted; the other plays on");
  c.bye();
  d.bye();
});

await stopServer();
for (const f of [FILE, `${FILE}-wal`, `${FILE}-shm`]) rmSync(f, { force: true });
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
