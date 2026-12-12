// Players that the computer plays: coming and going, following, fighting, gear, and whether every kind of character copes.
// Runs a room without a network, as fast as it goes. Usage: npx tsx tools/bot-test.ts [how many random parties]
import { readFileSync } from "node:fs";
import { Store } from "../server/db";
import { type Link, type Member } from "../server/member";
import { Room } from "../server/room";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { distance, hostileTo, tileX, tileY } from "../src/game/actor";
import { runCommand } from "../src/game/commands";
import { AutoExplore } from "../src/game/explore";
import type { Game } from "../src/game/game";
import { newItem } from "../src/game/items";
import { Monster } from "../src/game/monster";
import { generateShop, itemPrice } from "../src/game/shops";
import { MATE_TOPICS } from "../src/game/lines";
import { giveOrders } from "../src/game/orders";
import { hireOf, isMerc, makeMerc, placeMercs } from "../src/game/mercs";
import { provoke } from "../src/game/keepers";
import { standUp, toggleRest } from "../src/game/social";
import { talkTo } from "../src/game/talk";
import type { ToClient } from "../src/net/protocol";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: unknown, what: string) => { if (process.env.SHOW) console.log(ok ? "ok  " : "FAIL", what); if (!ok) { fails++; if (!process.env.SHOW) console.log("FAIL", what); } };
const DT = 0.05;
type Lobby = Extract<ToClient, { m: "lobby" }>;

class Screen implements Link {
  hears = false; shy = false; lobby?: Lobby;
  send(m: ToClient): void { if (m.m === "lobby") this.lobby = m; }
  voice(): void { /* deaf */ }
}
const store = new Store(":memory:");
let n = 0;
function open(hardcore = false, bots = 1) {
  const room = new Room(`T${++n}`, "coop", hardcore, store), screen = new Screen(), me = room.attach("ann", screen);
  me.pick = { name: "Ann", species: "SP_MINOTAUR", job: "JOB_FIGHTER", weapon: "WPN_WAR_AXE" };
  me.ready = true;
  for (let i = 0; i < bots; i++) check(!room.addBot(me), "a bot comes");
  return { room, screen, me };
}
function run(room: Room, secs: number, ok?: () => unknown, each?: () => void): boolean {
  for (let t = 0; t < secs; t += DT) { each?.(); room.tick(DT); if (ok?.()) return true; }
  return !ok;
}
function arena(...gs: Game[]): void {
  const l = gs[0].level;
  for (let y = 18; y < 34; y++) for (let x = 18; x < 48; x++) { l.set(x, y, F.FLOOR); l.traps.delete(l.idx(x, y)); }
  for (const m of [...l.monsters]) if (!m.avatarOf) l.removeMonster(m);
  l.items = [];
  gs.forEach((g, i) => g.world.run(g, () => { g.moveActorTo(g.player, 24 + i * 2, 26); g.updateVisibility(); }));
}
const foe = (g: Game, name: string, x: number, y: number) => { const m = new Monster(DATA.monsterByName.get(name)!, x, y); g.level.placeMonster(m, x, y); m.state = "hunt"; return m; };

// --- the lobby
{
  const { room, screen, me } = open(false, 3);
  check(room.full && room.addBot(me) === "The room is full.", "four is all there is room for");
  check(screen.lobby?.seats.length === 4 && screen.lobby.seats.filter((s) => s.bot && s.ready && s.online && s.title).length === 3, "the lobby shows them, ready");
  check(new Set(screen.lobby!.seats.map((s) => s.name)).size === 4, "with names of their own");
  room.dropBot(screen.lobby!.seats.find((s) => s.bot)!.bot!, "Ann");
  room.dropBot("ann", "Bob");
  check(screen.lobby?.seats.length === 3 && !room.full, "a bot can be removed, and nobody else");
  check(!room.start(me) && me.g && room.bots.every((b) => b.g?.bot), "the game starts with them");
  room.detach(me, true);
  check(!room.members.size && room.saved.size === 3, "they leave with the last person");
  const kept = store.room(room.code)!, again = new Room(room.code, "coop", false, store, kept), back = again.attach("ann", new Screen());
  again.coopIn(back);
  check(again.bots.length === 2 && again.bots.every((b) => b.g?.bot && b.name), "and are back with the first");
  again.detach(back, true);
  store.quitRoom(room.code, "ann");
  check(!store.hasRoom(room.code), "a room with only bots in it is gone");
}

// --- company, gifts, and being sent away
{
  const { room, me } = open();
  room.bots[0].pick = { name: "Edda", species: "SP_HUMAN", job: "JOB_FIGHTER", weapon: "WPN_FALCHION" };
  room.start(me);
  const a = me.g!, b = room.bots[0].g!;
  arena(a, b);
  const go = (x: number) => a.world.run(a, () => { a.updateVisibility(); a.walk(Math.sign(x + 0.5 - a.player.px), 0, DT); });
  run(room, 8, () => a.player.px > 42, () => go(43));
  run(room, 3);
  check(distance(a.player, b.player) < 2.5, `it follows (${distance(a.player, b.player).toFixed(1)})`);
  const coat = Object.assign(newItem("armour", "ARM_CHAIN_MAIL"), { plus: 2 }), cure = newItem("potion", "POT_HEAL_WOUNDS"), gold = newItem("gold", "gold", 50), cloak = newItem("armour", "ARM_CLOAK");
  a.level.dropItem(gold, 40, 26);
  a.level.dropItem(cloak, 39, 26);
  for (const [i, it] of [coat, cure].entries()) { it.dropped = true; a.level.dropItem(it, 40, 24 + i); }
  check(run(room, 20, () => b.player.equip.body === coat && b.player.inventory.some((i) => i.sub === "POT_HEAL_WOUNDS")), "it takes what is dropped for it, and puts it on");
  check(!b.player.equip.cloak, "but leaves what it finds to others at first");
  check(run(room, 40, () => b.player.equip.cloak === cloak) && b.player.gold === 0, "and takes only what is of use to it");
  b.player.hp = 5;
  const rat = foe(b, "ogre", tileX(b.player) + 2, tileY(b.player));
  check(run(room, 4, () => !b.player.inventory.some((i) => i.sub === "POT_HEAL_WOUNDS")), "it drinks when it is in danger");
  b.world.run(b, () => b.level.removeMonster(rat));
  // Travelling needs only the people.
  run(room, 6);
  a.world.run(a, () => runCommand(a, { k: "convoy", goal: "explore" }));
  check(a.world.convoy?.going, "it agrees to travel");
  const trip = a.world.convoy!.id;
  a.world.run(a, () => { runCommand(a, { k: "halt" }); runCommand(a, { k: "convoy", goal: "explore" }); });
  check(a.world.convoy?.going && a.world.convoy.id !== trip, "stopping and starting at once is a new journey");
  a.world.run(a, () => runCommand(a, { k: "convoy", goal: "down" }));
  check(a.world.convoy?.going && a.world.convoy.goal === "down", "and asking again is never ignored");
  a.world.convoy = undefined;
  // Stairs: on foot, and by magic.
  const down = a.level.stairs.find((s) => s.feat === F.STAIRS_DOWN)!;
  a.world.run(a, () => a.moveActorTo(a.player, down.x, down.y));
  b.player.hp = b.player.maxHp;
  b.world.run(b, () => { const at = b.freeSpotNear(down.x, down.y, 2, true)!; b.moveActorTo(b.player, at[0], at[1]); b.updateVisibility(); });
  run(room, 1);
  a.world.run(a, () => a.useStairs());
  check(run(room, 6, () => b.level === a.level), "it takes the stairs after you");
  a.world.run(a, () => a.enterLevel("BRANCH_DUNGEON", 4, { kind: "shaft" }));
  a.player.maxHp = a.player.hp = 9999;
  check(run(room, 60, () => b.level === a.level, () => { b.player.hp = b.player.maxHp; }), "and teleports to you when it has lost you");
  const bag = b.player.inventory.length, lying = a.level.items.length;
  a.player.xp = 2000;
  check(!room.addBot(me) && room.bots[1].g!.player.xl > 5 && room.bots[1].g!.level === a.level, "one that comes later is as experienced, and where you are");
  room.dropBot(b.bot!.id, "Ann");
  const left = a.level.items.length - lying;
  check(left >= 2 && left < bag && !a.world.games.includes(b) && a.level.items.some((i) => i.item === coat), "sent away, it leaves only what it got here");
}

// --- its own business: a shop, an altar, a chest, scrolls, powers, and talk
{
  const { room, me } = open(false, 2);
  room.bots[0].pick = { name: "Edda", species: "SP_HUMAN", job: "JOB_FIGHTER", weapon: "WPN_FALCHION" };
  room.bots[1].pick = { name: "Ivo", species: "SP_HUMAN", job: "JOB_FIGHTER", weapon: "WPN_FALCHION" };
  room.start(me);
  const a = me.g!, b = room.bots[0].g!, c = room.bots[1].g!, l = a.level, said: { t: number; text: string; who: string }[] = [];
  const sfx = a.hooks.sfx;
  a.hooks.sfx = (e) => { sfx?.(e); if (e.k === "talk") said.push({ t: a.time, text: e.text, who: e.m!.name(true) }); };
  arena(a, b, c);
  const gold = newItem("gold", "gold", 400);
  l.dropItem(gold, tileX(a.player), tileY(a.player));
  a.world.run(a, () => a.autoPickup());
  check(a.player.gold >= 400 && b.player.gold >= 200, "bots find gold of their own when you do");

  l.set(30, 24, F.SHOP);
  const shop = a.world.run(a, () => generateShop(a, 30, 24, undefined)), cure = newItem("potion", "POT_HEAL_WOUNDS"), junk = newItem("potion", "POT_MOONSHINE");
  shop.type = "general";
  shop.stock = [cure, junk];
  l.shops.set(l.idx(30, 24), shop);
  b.player.gold = c.player.gold = itemPrice(cure, shop) + 5;
  run(room, 15);
  check(shop.stock.length === 2, "people have the first go at a shop");
  const buys = () => [b, c].filter((g) => g.player.inventory.includes(cure) || g.player.inventory.some((i) => i.sub === cure.sub));
  check(run(room, 40, () => buys().length) && buys().some((g) => g.player.gold === 5) && shop.stock.length === 1, "then a bot buys what it has use for, and pays");
  l.set(30, 24, F.FLOOR);

  l.set(22, 29, F.ALTAR); l.altars.set(l.idx(22, 29), "Trog");
  l.set(24, 29, F.ALTAR); l.altars.set(l.idx(24, 29), "Ru");
  for (const g of [b, c]) g.player.god = null;
  check(run(room, 40, () => b.player.god && c.player.god) && b.player.god === "Trog", `they pray at an altar that suits them (${b.player.god}, ${c.player.god})`);
  check(a.player.god !== "Trog", "and only they");
  const before = said.length;
  run(room, 300);
  check(said.length - before < 14, `they don't talk all the time (${said.length - before} in five minutes)`);

  l.chests = [{ x: 27, y: 23, dx: 0, dy: 1, open: false, enchanted: false, level: 1 } as never];
  check(run(room, 60, () => l.chests![0].open), "a chest that nobody opens is opened");
  l.items = [];

  const w = b.player.equip.weapon!, plus = w.plus, en = newItem("scroll", "SCR_ENCHANT_WEAPON");
  b.player.addItem(en);
  check(run(room, 20, () => w.plus === plus + 1), "it reads what makes its weapon better");
  const wish = newItem("scroll", "SCR_ACQUIREMENT");
  b.player.addItem(wish);
  check(run(room, 20, () => !b.player.inventory.includes(wish)), "and makes a wish");

  // A god's help in a hard fight.
  b.player.faith.piety = 120;
  b.player.hp = b.player.maxHp = c.player.hp = c.player.maxHp = 300;
  const og = foe(b, "ogre", tileX(b.player) + 2, tileY(b.player));
  og.hp = og.maxHp = 900;
  check(run(room, 30, () => b.player.abilityCd.has("INV_TROG_BROTHERS_IN_ARMS") || b.player.abilityCd.has("INV_TROG_BERSERK"), () => { a.player.hp = a.player.maxHp; }), "it calls on its god");
  b.world.run(b, () => { for (const m of [...l.monsters]) if (!m.avatarOf) l.removeMonster(m); });
  run(room, 40);

  // Talking to them.
  const n = said.length;
  a.world.run(a, () => talkTo(a, "Hello Edda"));
  check(run(room, 4, () => said.length > n) && said[n].who === "Edda", `called by name, it answers (${said[n]?.who}: ${said[n]?.text})`);
  const k = said.length;
  for (let i = 0; i < 6; i++) { a.world.run(a, () => talkTo(a, "nice weather")); run(room, 0.5); }
  run(room, 4);
  check(said.length - k <= 2, `but not to every word (${said.length - k} of 6)`);
  console.log(said.map((s) => `${Math.round(s.t)} ${s.who}: ${s.text}`).join("\n"));
}

// --- what it takes by itself, and what it is told
{
  const { room, me } = open(false, 2);
  room.bots[0].pick = { name: "Edda", species: "SP_HUMAN", job: "JOB_FIGHTER", weapon: "WPN_FALCHION" };
  room.bots[1].pick = { name: "Ivo", species: "SP_HUMAN", job: "JOB_FIGHTER", weapon: "WPN_FALCHION" };
  room.start(me);
  const a = me.g!, b = room.bots[0].g!, c = room.bots[1].g!, l = a.level;
  arena(a, b, c);
  const say = (text: string) => a.world.run(a, () => talkTo(a, text));
  const has = (g: Game, it: { uid: number }) => g.player.inventory.some((i) => i.uid === it.uid);
  const sword = Object.assign(newItem("weapon", "WPN_FALCHION"), { plus: 4 }), ring = newItem("jewellery", "RING_PROTECTION");
  l.dropItem(sword, 30, 26);
  l.dropItem(ring, 29, 27);
  check(run(room, 15, () => has(b, sword) || has(c, sword)), "an upgrade lying about is soon taken");
  check(run(room, 40) && !has(b, ring) && !has(c, ring), "but what is rare is left to you, if you could use it");

  say("Edda, pick up the ring");
  check(run(room, 15, () => has(b, ring)), "told, it picks something up");
  run(room, 10);
  check(has(b, ring), "and keeps it");
  say("Edda wear the ring");
  check(run(room, 10, () => b.player.equip.ring1 === ring || b.player.equip.ring2 === ring), "and puts it on when told");

  const dag = newItem("weapon", "WPN_DAGGER"), cure = newItem("potion", "POT_MOONSHINE"), fog = newItem("scroll", "SCR_NOISE"), mace = newItem("weapon", "WPN_MACE");
  l.dropItem(dag, 29, 25); l.dropItem(cure, 30, 28); l.dropItem(fog, 28, 29); l.dropItem(mace, 31, 26);
  say("Ivo, loot");
  check(run(room, 30, () => [dag, cure, fog, mace].every((i) => has(c, i))), "told to loot, it takes everything near");
  run(room, 10);
  check([dag, cure, fog, mace].every((i) => has(c, i)), "and keeps it");
  say("Ivo give me the dagger");
  check(run(room, 20, () => !has(c, dag) && l.items.some((f) => f.item === dag)), "it hands over what you ask for");
  const at = l.items.find((f) => f.item === dag)!;
  check(Math.hypot(at.x + 0.5 - a.player.px, at.y + 0.5 - a.player.py) < 3, `at your feet (${at.x},${at.y} vs ${a.player.px.toFixed(1)},${a.player.py.toFixed(1)}; ivo ${c.player.px.toFixed(1)},${c.player.py.toFixed(1)})`);
  run(room, 15);
  check(!has(c, dag), "and doesn't take it back");
  say("Ivo, drop the mace");
  check(run(room, 5, () => !has(c, mace)), "it drops what you tell it to");
  say("Ivo wield the dagger");
  check(run(room, 20, () => c.player.equip.weapon === dag), "it wields what you tell it to, from the floor");
  run(room, 70);
  check(c.player.equip.weapon === dag, "and keeps to it");

  const seen = a.messages.length;
  say("what have you got?");
  check(a.messages.slice(seen).some((m) => /^(Edda|Ivo) has \d+ gold/.test(m.text)), "it says what it carries");

  say("wait here");
  run(room, 1);
  const go = (x: number) => a.world.run(a, () => { a.updateVisibility(); a.walk(Math.sign(x + 0.5 - a.player.px), 0, DT); });
  const from = [b, c].map((g) => [g.player.px, g.player.py]);
  run(room, 8, () => a.player.px > 44, () => go(45));
  run(room, 4);
  check([b, c].every((g, i) => Math.hypot(g.player.px - from[i][0], g.player.py - from[i][1]) < 2.5), "told to wait, they stay");
  say("follow me");
  check(run(room, 15, () => [b, c].every((g) => distance(g.player, a.player) < 3.5)), `told to follow, they come (${[b, c].map((g) => distance(g.player, a.player).toFixed(1))})`);

  // Resting together, they talk now and then.
  const talk: { t: number; text: string; who: string }[] = [], sfx = a.hooks.sfx;
  a.hooks.sfx = (e) => { sfx?.(e); if (e.k === "talk") talk.push({ t: a.time, text: e.text, who: e.m!.name(true) }); };
  const opening = new Set(MATE_TOPICS.flatMap((t) => t.turns[0])), sore = () => { for (const g of [a, b, c]) g.player.hp = Math.min(g.player.hp, Math.floor(g.player.maxHp / 2)); for (const m of [...l.monsters]) if (m.team === "hostile") l.removeMonster(m); };
  sore();
  for (const g of [a, b, c]) g.world.run(g, () => toggleRest(g));
  run(room, 600, undefined, sore);
  const talks = talk.filter((s) => opening.has(s.text));
  check([a, b, c].every((g) => g.sitting), "they rest with you");
  check(talks.length >= 1 && talks.length <= 8, `resting, they talk among themselves now and then (${talks.length} times in ten minutes: ${talks.map((s) => `${Math.round(s.t)} ${s.who}: ${s.text}`).join(" / ")})`);
  for (const g of [a, b, c]) g.world.run(g, () => standUp(g));
  a.hooks.sfx = sfx;

  const quiet = a.world.run(a, () => giveOrders(a, "let's get going"));
  check(quiet === undefined, "words that only sound like an order are talk");
  check(a.world.run(a, () => giveOrders(a, "take the stairs")) === undefined, "and so is an order with nothing to do it to");
}

// --- mercenaries: met about the dungeon, hired for gold, gone for good when they die
{
  const { room, me } = open(false, 1);
  room.start(me);
  const a = me.g!, b = room.bots[0].g!, l = a.level;
  arena(a, b);
  let made = 0;
  for (let i = 0; i < 30; i++) { const n = l.monsters.length; a.world.run(a, () => placeMercs(a)); made += l.monsters.length - n; }
  check(made > 3 && l.monsters.filter(isMerc).length === made, `they turn up now and then (${made} on 30 floors)`);
  for (const m of l.monsters.filter(isMerc)) l.removeMonster(m);
  const merc = a.world.run(a, () => makeMerc(a, 34, 26, []))!;
  merc.marks.set("merc_xl", 9);
  const h = hireOf(merc)!;
  check(!!merc && !hostileTo(a.player, merc) && !hostileTo(merc, a.player) && a.world.run(a, () => a.findTarget(20, 3)) !== merc, "they are at peace with you");
  const og = foe(a, "goblin", 37, 26);
  check(run(room, 20, () => !og.alive() || og.hp < og.maxHp), "and fight what is not");
  b.world.run(b, () => { for (const m of [...l.monsters]) if (!m.avatarOf && !isMerc(m)) l.removeMonster(m); });
  run(room, 10);
  check(merc.alive() && Math.hypot(merc.tx - 34, merc.ty - 26) <= 4, "then they stay where they were");
  // Left alone, they pace about, and mend.
  merc.hp = 1;
  a.world.run(a, () => a.moveActorTo(a.player, 20, 20));
  b.world.run(b, () => b.moveActorTo(b.player, 21, 20));
  const spots = new Set<string>();
  run(room, 60, undefined, () => spots.add(`${merc.tx},${merc.ty}`));
  check(spots.size > 2 && Math.hypot(merc.tx - 34, merc.ty - 26) <= 4.5, `left alone, they pace about near where they were (${spots.size} places)`);
  check(merc.hp === merc.maxHp, `and mend (${merc.hp} of ${merc.maxHp})`);
  // Come by, and they have a word for you, and make way.
  const heard: string[] = [], sfx = a.hooks.sfx;
  a.hooks.sfx = (e) => { sfx?.(e); if (e.k === "talk" && e.m === merc) heard.push(e.text); };
  a.world.run(a, () => { a.moveActorTo(a.player, merc.tx - 3, merc.ty); a.updateVisibility(); });
  check(run(room, 10, () => heard.length), `they hail you when you come by (${heard[0]})`);
  const at = [merc.tx, merc.ty];
  // Right up against them, and kept there: the bot standing in for you would wander off.
  a.world.run(a, () => { a.player.px = merc.px - 0.55; a.player.py = merc.py; a.updateVisibility(); });
  check(run(room, 4, () => merc.tx !== at[0] || merc.ty !== at[1], () => { if (merc.tx === at[0] && merc.ty === at[1]) { a.player.px = merc.px - 0.55; a.player.py = merc.py; } }), "and step out of your way");
  a.hooks.sfx = sfx;

  a.player.gold = h.price + 7;
  const face = () => a.world.run(a, () => { a.moveActorTo(a.player, merc.tx - 1, merc.ty); a.player.yaw = Math.atan2(a.player.px - merc.px, a.player.py - merc.py); a.updateAim(a.player.yaw); a.updateVisibility(); });
  face();
  a.world.run(a, () => a.interact());
  check(a.messages[a.messages.length - 1].text.includes(`${h.price} gold`) && room.bots.length === 1, `E once: they say what they ask (${a.messages[a.messages.length - 1].text})`);
  const stood = [merc.px, merc.py];
  a.world.run(a, () => a.interact());
  const hired = room.bots.find((o) => o.name === h.name)?.g;
  check(!!hired && room.bots.length === 2 && a.player.gold === 7 && !l.monsters.includes(merc), "E again: they join, and are paid");
  check(!!hired && hired.player.xl === h.xl && hired.player.species.id === h.species && hired.player.job.id === h.job && hired.level === a.level && Math.hypot(hired.player.px - stood[0], hired.player.py - stood[1]) < 2.5, `as who they were, where they were (level ${hired?.player.xl} of ${h.xl})`);
  run(room, 10);
  check(!!hired && distance(hired.player, a.player) < 4, "and come along");

  // A full group hires nobody.
  room.addBot(me); room.addBot(me);
  const more = a.world.run(a, () => makeMerc(a, 30, 22, []))!;
  a.player.gold = 99999;
  a.world.run(a, () => { a.moveActorTo(a.player, 29, 22); a.player.yaw = Math.atan2(a.player.px - more.px, a.player.py - more.py); a.updateAim(a.player.yaw); a.updateVisibility(); a.interact(); a.interact(); });
  check(room.bots.length === 3 && l.monsters.includes(more) && a.player.gold === 99999, `nor when the group is full (${a.messages[a.messages.length - 1].text})`);
  // Attacked, they are enemies.
  a.world.run(a, () => provoke(a, more));
  check(more.team === "hostile" && hostileTo(more, a.player), "attacked, they turn on you");
  a.world.run(a, () => l.removeMonster(more));

  // Who dies in your pay is gone.
  const sword = newItem("weapon", "WPN_LONG_SWORD");
  hired!.player.addItem(sword);
  hired!.world.run(hired!, () => hired!.damagePlayer(99999, "a test"));
  check(run(room, 5, () => !room.bots.some((o) => o.name === h.name)) && !room.names.has([...room.names.keys()].find((k) => room.names.get(k) === h.name) ?? "-"), "a mercenary who dies is gone for good");
  check(l.items.some((f) => f.item === sword), "and leaves what they had");
  run(room, 40);
  check(!room.bots.some((o) => o.name === h.name) && !a.world.games.some((g) => g.player.playerName === h.name), "and doesn't come back");
}

// --- below you, they climb back up the stairs; they don't come by magic
{
  const { room, me } = open(false, 1);
  room.start(me);
  const a = me.g!, b = room.bots[0].g!;
  b.world.run(b, () => b.enterLevel("BRANCH_DUNGEON", 2, { kind: "down", idx: 0 }));
  let magic = false;
  run(room, 30, undefined, () => { if (b.recall && b.level !== a.level) magic = true; for (const m of [...b.level.monsters]) if (!m.avatarOf) b.level.removeMonster(m); });
  check(!magic, "a bot below you doesn't teleport to you");
  check(run(room, 240, () => b.level === a.level, () => { for (const m of [...b.level.monsters]) if (!m.avatarOf) b.level.removeMonster(m); }), `it climbs back up to you (${b.level.key})`);
}

// --- hardcore: everybody but bots is dead
{
  const { room, me, screen } = open(true);
  room.start(me);
  const a = me.g!;
  a.world.run(a, () => a.damagePlayer(9999, "a test"));
  run(room, 4);
  check(!me.g && !room.closed && room.names.has("ann") && screen.lobby?.started, "in Hardcore the room goes on with the bot");
  me.pick = { name: "Ann", species: "SP_MINOTAUR", job: "JOB_FIGHTER", weapon: "WPN_WAR_AXE" };
  room.ready(me, true);
  check(me.g && run(room, 40, () => room.bots[0].g!.level === me.g!.level), "which a new character can join");
  const b = room.bots[0].g!;
  b.world.run(b, () => b.damagePlayer(9999, "a test"));
  run(room, 4);
  check(!room.bots.length && me.g && !room.closed, "a dead bot is gone");
}

// --- every background fights, in a fair fight beside somebody who does nothing
for (const job of Object.keys(DATA.jobs)) {
  const { room, me } = open();
  room.bots[0].pick = { name: "Edda", species: pickOf(job), job, weapon: "WPN_MACE" };
  room.start(me);
  const a = me.g!, b = room.bots[0].g!;
  arena(a, b);
  let won = 0;
  for (let i = 0; i < 4; i++) {
    const m = foe(b, ["rat", "jackal", "kobold", "goblin"][i], Math.floor(b.player.px) + 5, 26);
    a.player.hp = a.player.maxHp;
    if (run(room, 40, () => !m.alive() || b.over, () => { a.player.hp = a.player.maxHp; })) won += b.over ? 0 : 1;
    if (b.over) break;
    b.player.hp = b.player.maxHp;
    b.player.mp = b.player.maxMp;
  }
  if (won < 4) console.log(`  ${job} (${b.player.species.name}): ${won} of 4${b.over ? ", died" : ""}`);
  check(won >= 3 || b.over, `${job} fights`);
}
function pickOf(job: string): string { return Object.values(DATA.species).find((s) => s.recommendedJobs.some((j) => j.toLowerCase() === DATA.jobs[job].name.toLowerCase()))?.id ?? "SP_HUMAN"; }

// --- whole parties at random, behind somebody who explores
const parties = Number(process.argv[2] ?? 4);
for (let k = 0; k < parties; k++) {
  const { room, me } = open(false, 3);
  room.start(me);
  const ex = new AutoExplore(me.g!), far: number[] = [];
  const members: Member[] = room.bots, deaths = new Map(members.map((m) => [m, 0])), dead = new Set<Member>();
  let bored = 0;
  const t0 = performance.now();
  run(room, 600, undefined, () => {
    const g = me.g!, p = g.player;
    for (const m of members) if (m.g?.over) { if (!dead.has(m)) { dead.add(m); deaths.set(m, deaths.get(m)! + 1); } } else dead.delete(m);
    if (g.over) return;
    p.hp = Math.max(p.hp, p.maxHp * 0.5);
    g.world.run(g, () => {
      const foes = g.visibleHostiles().sort((x, y) => distance(x, p) - distance(y, p));
      if (foes.length) {
        const t = foes[0];
        ex.stop();
        p.yaw = Math.atan2(p.px - t.px, p.py - t.py);
        g.updateAim(p.yaw);
        if (distance(t, p) > 1.4) ex.goTo(t.tx, t.ty, DT); else g.playerAttack();
        return;
      }
      if (!ex.active && (bored -= DT) < 0) {
        bored = 1.5;
        if (g.level.get(tileX(p), tileY(p)) === F.STAIRS_DOWN && Math.random() < 0.5) { g.useStairs(); return; }
        if (Math.random() < 0.7) ex.start();
        if (!ex.active) ex.start("down");
      }
      ex.update(DT);
    });
    for (const m of members) if (m.g && !m.g.over) far.push(m.g.level === g.level ? distance(m.g.player, p) : 99);
  });
  far.sort((x, y) => x - y);
  const near = far.filter((d) => d < 10).length / far.length;
  console.log(`party ${k + 1}: ${me.g!.placeName()}, level ${me.g!.player.xl}; together ${Math.round(near * 100)}%; ${((performance.now() - t0) / 12000).toFixed(2)} ms a step; ${members.map((m) => `${m.g?.player.god ? `${m.g.player.god}'s ` : ""}${m.g?.player.species.name} ${m.g?.player.job.name} ${m.g?.player.xl} (${m.g?.player.kills} kills, ${deaths.get(m)} deaths)`).join(", ")}`);
  if (me.g!.level.depth === 1) console.log("  stuck:", me.g!.visibleHostiles().map((m) => m.name(false)).join(), me.g!.messages.slice(-4).map((x) => x.text).join(" | "));
  check(near > 0.75, "they stay together");
  check(!room.errors, `nothing goes wrong (${room.errors})`);
}
console.log(fails ? `${fails} failed` : "ok");
process.exit(fails ? 1 : 0);
