// Recordings (.dem): a game played alone is recorded, then played back into a game that only looks on, which must end up the same.
// Usage: npx tsx tools/demo-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { command } from "../src/game/cheats";
import { Game, type SfxEvent } from "../src/game/game";
import { resetIdentification } from "../src/game/items";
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

const rec = new Recorder(g, 100e6);
const dt = 1 / 60;
let opened = false;
for (let i = 0; i < 60 * 12; i++) {
  // Turning and walking about, a fight, something given, an inventory opened, and a floor further down.
  p.yaw += 0.01;
  if (i === 60) command(g, "/spawn orc:2");
  if (i === 120) command(g, "/killall");
  if (i === 200) command(g, "/give heal_wounds:3");
  if (i === 260) { g.menu = { k: "inventory" }; opened = true; }
  if (i === 300) g.menu = null;
  if (i === 400) command(g, "/warp d:3");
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
w.onMenu = (m) => { if (m?.k === "inventory") menuSeen = true; };
for (let i = 0; i < 60 * 14 && !r.done; i++) { r.frame(dt); w.update(dt); }
for (let i = 0; i < 30; i++) w.update(dt);
const q = w.player;
check(r.done && w.watching === "replay", "played to the end, only looking on");
check(w.level.key === want.level, `on the same floor (${w.level.key})`);
check(Math.hypot(q.px - want.x, q.py - want.y) < 0.2 && Math.abs(Math.atan2(Math.sin(q.yaw - want.yaw), Math.cos(q.yaw - want.yaw))) < 0.1, "where the player stood, looking the same way");
check(q.hp === want.hp && q.xl === want.xl && q.kills === want.kills, `the same health, level and kills (${q.hp}/${want.hp}, ${q.kills}/${want.kills})`);
check(q.inventory.find((i) => i.sub === "POT_HEAL_WOUNDS")?.quantity === want.heal, "the same things in the pack");
check(opened && menuSeen, "the inventory opened is seen opened");
check(played > 0, `sounds play (${played})`);
check(want.msgs.slice(-3).every((t) => w.messages.some((m) => m.text === t)), "the same messages in the log");

// Not past its limit.
// The file's size comes from gzip as it gives out bytes, between frames.
const small = new Recorder(g, 20000);
for (let i = 0; i < 60 * 120 && !small.full; i++) { p.yaw += 0.05; if (i % 300 === 0) command(g, "/spawn orc:3"); g.update(dt); small.frame(dt); if (i % 30 === 0) await new Promise((res) => setTimeout(res, 0)); }
check(small.full, `a recording knows when it has reached its limit (${small.size} bytes)`);
await small.stop();

await readDemo(new Blob(["nonsense"])).then(() => check(false, "nonsense is refused"), (e) => check(/isn't a MegaCrawl recording/.test(String(e)), "nonsense is refused"));

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
