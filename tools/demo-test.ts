// Recordings (.dem): a game played alone is recorded, then played back into a game that only looks on, which must end up the same.
// Usage: npx tsx tools/demo-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { command } from "../src/game/cheats";
import { Game, type SfxEvent } from "../src/game/game";
import { forceArtefact, newItem, resetIdentification } from "../src/game/items";
import { tileX, tileY } from "../src/game/actor";
import type { Shop } from "../src/game/shops";
import { Player } from "../src/game/player";
import { Recorder, Replayer, readDemo } from "../src/net/demo";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: unknown, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

const g = new Game(new Player("Rec", DATA.species.SP_MINOTAUR, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player;
g.hooks.confirm = (_t, _y, _n, then) => then();
let heard = 0;
const sounds = (e: SfxEvent) => { void e; heard++; };
g.hooks.sfx = sounds;
command(g, "/cheats 1");
command(g, "/god");

let shopOpened = 0;
g.hooks.openShop = () => { shopOpened++; };
const rec = new Recorder(g, 100e6);
const dt = 1 / 60;
let opened = false, shop: Shop | undefined;
for (let i = 0; i < 60 * 12; i++) {
  // Turning and walking about, a fight, something given, an inventory opened, and a floor further down.
  p.yaw += 0.01;
  if (i === 60) command(g, "/spawn orc:2");
  if (i === 120) command(g, "/killall");
  if (i === 200) command(g, "/give heal_wounds:3");
  if (i === 260) { g.menu = { k: "inventory" }; opened = true; }
  if (i === 300) g.menu = null;
  // A shop of its own, opened as the game opens one, and looked at.
  if (i === 320) {
    const x = tileX(p), y = tileY(p), stock = [newItem("potion", "POT_HEAL_WOUNDS"), newItem("scroll", "SCR_TELEPORTATION")];
    shop = { x, y, type: "general", name: "Test Emporium", keeper: "Testo", greed: 10, stock } as unknown as Shop;
    g.level.shops.set(g.level.idx(x, y), shop);
    g.hooks.openShop?.(shop);
    g.menu = { k: "shop", x, y };
  }
  if (i === 370) g.menu = null;
  if (i === 400) command(g, "/warp d:3");
  // What goes on the time track: a named monster killed, an artefact, a rune, the Orb, and death.
  if (i === 460) command(g, "/spawn sigmund");
  if (i === 480) command(g, "/killall");
  if (i === 500) { const it = newItem("weapon", "WPN_LONG_SWORD"); forceArtefact(it, 10); p.addItem(it); }
  if (i === 540) command(g, "/runes:1");
  if (i === 580) command(g, "/orb");
  if (i === 680) { command(g, "/god"); g.damagePlayer(99999, "test"); }
  g.update(dt);
  rec.frame(dt);
}
const heardBefore = heard;
const d = await rec.stop();
check(heardBefore > 0 && g.hooks.sfx === sounds, `the game's own sounds were heard while recording (${heardBefore}), and its hooks are as they were`);
check(d.secs > 11.9 && d.size > 1000, `12 seconds recorded, ${Math.round(d.size / 1000)} KB gzipped`);

const want = { level: g.level.key, x: p.px, y: p.py, yaw: p.yaw, hp: p.hp, xl: p.xl, heal: p.inventory.find((i) => i.sub === "POT_HEAL_WOUNDS")?.quantity, kills: p.kills, msgs: g.messages.map((m) => m.text) };
const { header, lines } = await readDemo(d.blob);
check(header.title.startsWith("Rec the Minotaur Fighter") && lines.length >= 12 * 29, `the file reads back: "${header.title}", ${lines.length} snapshots`);
const r = Replayer.start(header, lines), w = r.g;
check(w.level?.key === "BRANCH_DUNGEON:1", "the replay is on its first floor before its screen is made");
let menuSeen = false, played = 0;
w.hooks.sfx = () => { played++; };
let stockSeen = 0;
w.onMenu = (m) => { if (m?.k === "inventory") menuSeen = true; };
w.onShop = (s) => { stockSeen = Math.max(stockSeen, s.stock.length); };
for (let i = 0; i < 60 * 14 && !r.done; i++) { r.frame(dt); w.update(dt); }
for (let i = 0; i < 30; i++) w.update(dt);
const q = w.player;
check(r.done && w.watching === "replay", "played to the end, only looking on");
check(w.level.key === want.level, `on the same floor (${w.level.key})`);
check(Math.hypot(q.px - want.x, q.py - want.y) < 0.2 && Math.abs(Math.atan2(Math.sin(q.yaw - want.yaw), Math.cos(q.yaw - want.yaw))) < 0.1, "where the player stood, looking the same way");
check(q.hp === want.hp && q.xl === want.xl && q.kills === want.kills, `the same health, level and kills (${q.hp}/${want.hp}, ${q.kills}/${want.kills})`);
check(q.inventory.find((i) => i.sub === "POT_HEAL_WOUNDS")?.quantity === want.heal, "the same things in the pack");
check(opened && menuSeen, "the inventory opened is seen opened");
check(shopOpened === 1, "the game's own shop screen still opens while recording");
check(stockSeen === 2, `a shop opened shows what it sells (${stockSeen} things)`);
check(played > 0, `sounds play (${played})`);
check(want.msgs.slice(-3).every((t) => w.messages.some((m) => m.text === t)), "the same messages in the log");

// The time track.
const kinds = r.marks.map((m) => `${m.k}@${m.t.toFixed(1)}`).join(" ");
const at = (k: string) => r.marks.find((m) => m.k === k);
check(/Down to D:3/.test(at("stairs")?.label ?? "") && Math.abs(at("stairs")!.t - 400 / 60) < 0.1, `going down the stairs is marked (${at("stairs")?.label})`);
// D:3 may have a unique of its own, which /killall kills too.
const uniques = r.marks.filter((m) => m.k === "unique");
check(uniques.some((m) => /Sigmund/.test(m.label)), `killing a named monster is marked (${uniques.map((m) => m.label).join(", ")})`);
check(!!at("artefact") && !!at("rune") && !!at("orb") && /Died/.test(at("death")?.label ?? ""), `an artefact, a rune, the Orb and death are marked: ${kinds}`);
check(r.marks.length - uniques.length === 5, `and nothing else (${kinds})`);

// Going back and forth.
const heardNow = played;
r.seek(3);
check(w.level.key === "BRANCH_DUNGEON:1" && !w.player.inventory.some((i) => i.sub === "POT_HEAL_WOUNDS") && !w.over && Math.abs(r.clock - 3) < 0.01, `back to 0:03: the first floor, before the potions were given (${w.level.key})`);
check(played === heardNow && w.hooks.sfx !== undefined && w.onMenu !== undefined, "nothing heard on the way, and the screen's hooks still there");
r.seek(7.5);
check(w.level.key === "BRANCH_DUNGEON:3" && w.player.inventory.some((i) => i.sub === "POT_HEAL_WOUNDS"), "forward to 0:07: down on D:3 with the potions");
r.seek(2);
r.speed = 4;
for (let i = 0; i < 60; i++) { r.frame(dt); w.update(dt * r.speed); }
check(Math.abs(r.clock - 6) < 0.05, `four times as fast: a second later it is at ${r.clock.toFixed(2)} s`);
r.speed = 1;
r.paused = true;
const still = r.clock;
for (let i = 0; i < 30; i++) r.frame(dt);
check(r.clock === still, "paused, it stays where it is");
r.seek(r.secs);
check(r.done && w.over === "dead" && w.level.key === want.level, "to the very end again");

// Not past its limit.
// The file's size comes from gzip as it gives out bytes, between frames.
// A living player in a busy dungeon, so there is something to write.
const g2 = new Game(new Player("Rec", DATA.species.SP_MINOTAUR, DATA.jobs.JOB_FIGHTER), planDungeon());
command(g2, "/god");
const small = new Recorder(g2, 20000);
for (let i = 0; i < 60 * 120 && !small.full; i++) { g2.player.yaw += 0.05; if (i % 300 === 0) command(g2, "/spawn orc:3"); g2.update(dt); small.frame(dt); if (i % 30 === 0) await new Promise((res) => setTimeout(res, 0)); }
check(small.full, `a recording knows when it has reached its limit (${small.size} bytes)`);
await small.stop();

await readDemo(new Blob(["nonsense"])).then(() => check(false, "nonsense is refused"), (e) => check(/isn't a MegaCrawl recording/.test(String(e)), "nonsense is refused"));

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
