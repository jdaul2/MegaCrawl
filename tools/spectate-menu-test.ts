// Spectators see the menu the player has open, and the shop they are in; the player's own view is not told it.
// Usage: npx tsx tools/spectate-menu-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { isCommand, runCommand } from "../src/game/commands";
import { Game } from "../src/game/game";
import { Player } from "../src/game/player";
import { RULES, World } from "../src/game/world";
import { View } from "../src/net/view";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };

const g = new Game(new Player("Shopper", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), new World(planDungeon(), RULES.pve));
g.world.run(g, () => g.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" }));
const own = new View(g), fan = new View(g, own);
const snap = (v: View) => g.world.run(g, () => v.snap(0, 1)) as unknown as Record<string, unknown> & { g?: Record<string, unknown>; shop?: { x: number } };
snap(own); snap(fan);
// A shop by the player.
const l = g.level, x = Math.floor(g.player.px) + 1, y = Math.floor(g.player.py);
l.set(x, y, F.SHOP);
const shop = g.shopAt(x, y)!;
own.shop = shop;
const cmd = { k: "menu", menu: { k: "shop", x, y, sel: 2, extra: "x".repeat(5000) } };
check(isCommand(cmd), "a menu is a command the server takes");
check(!isCommand({ k: "menu", menu: { k: "shop" }, evil: { a: 1 } }), "but nothing else of that shape");
g.world.run(g, () => runCommand(g, cmd as never));
check(g.menu?.k === "shop" && g.menu.x === x && !("extra" in g.menu), "only what makes sense of it is kept");
const a = JSON.stringify(snap(fan)), b = JSON.stringify(snap(own));
check(a.includes('"menu":{"k":"shop"') && a.includes(`"shop":{`), "the spectator is told the menu and the shop");
check(!b.includes('"menu"'), "the player is not told their own menu");
g.world.run(g, () => runCommand(g, { k: "menu", menu: null } as never));
check(JSON.stringify(snap(fan)).includes('"menu":null'), "and the spectator is told when it closes");
g.world.run(g, () => runCommand(g, { k: "menu", menu: { k: "options" } } as never));
check(g.menu === null, "the options aren't shown to anyone");
console.log(fails ? `${fails} failed` : "all good");
process.exit(fails ? 1 : 0);
