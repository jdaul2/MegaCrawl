// Scrolls of acquirement: every species, under several gods, is offered usable items; backing out and saving keep the offer; taking one uses the scroll.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { acquirable, acquire, acquirementOffer } from "../src/game/acquire";
import { Game } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { equipItem, read } from "../src/game/itemuse";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));

let fails = 0, offers = 0;
const seen: Record<string, number> = {};
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };

resetIdentification();
const jobs = [DATA.jobs.JOB_FIGHTER, DATA.jobs.JOB_CONJURER].filter(Boolean);
for (const sp of Object.values(DATA.species)) for (const job of jobs) {
  const g = new Game(new Player("T", sp, job), planDungeon()), p = g.player;
  for (const god of [null, "Trog", "Zin", "Cheibriados"]) for (let i = 0; i < 5; i++) {
    p.god = god;
    p.acquireOffer = undefined;
    const o = acquirementOffer(p);
    offers++;
    const who = `${sp.name} ${job.name} of ${god}`;
    check(o.length === 4 || (sp.name === "Felid" && o.length >= 3), `${who}: ${o.length} on offer (${o.map((x) => x.cls)})`);
    check(o.filter((x) => x.cls === "gold").length === 1 && new Set(o.map((x) => x.cls)).size === o.length, `${who}: one gold, distinct classes`);
    for (const it of o) {
      seen[it.cls] = (seen[it.cls] ?? 0) + 1;
      check(it.cls === "gold" ? it.quantity > 0 : acquirable(p, it), `${who}: ${it.sub} not allowed`);
      // What the game itself says when you try to put it on.
      if (["weapon", "armour", "staff", "jewellery"].includes(it.cls)) {
        const before = { ...p.equip };
        for (const k of Object.keys(p.equip)) delete (p.equip as Record<string, unknown>)[k];
        p.inventory.push(it);
        equipItem(g, it);
        check(Object.values(p.equip).includes(it), `${who}: can't equip ${it.sub}`);
        p.inventory.splice(p.inventory.indexOf(it), 1);
        for (const k of Object.keys(p.equip)) delete (p.equip as Record<string, unknown>)[k];
        Object.assign(p.equip, before);
      }
    }
  }
}

const g = new Game(new Player("T", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
const s = newItem("scroll", "SCR_ACQUIREMENT");
s.quantity = 2;
g.player.inventory.push(s);
const r = read(g, s);
check(r.needsTarget === "acquirement" && r.scroll === s && s.quantity === 2, "reading asks first and uses nothing up");
const offer = acquirementOffer(g.player);
check(acquirementOffer(g.player) === offer, "the offer stays the same after backing out");
const h = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
check(h.player.acquireOffer?.map((x) => x.uid).join() === offer.map((x) => x.uid).join(), "the offer survives saving");
const hs = h.player.inventory.find((x) => x.sub === "SCR_ACQUIREMENT")!;
for (const at of [0, 3]) {
  const c = acquirementOffer(h.player)[at], n = hs.quantity;
  check(acquire(h, hs, c), "taking works");
  check(h.level.items.some((f) => f.item === c) && !h.player.acquireOffer, "the item lies at your feet and the rest is gone");
  check(n === 2 ? hs.quantity === 1 : !h.player.inventory.includes(hs), "one scroll used");
  check(!acquire(h, hs, c), "can't take twice");
}
console.log(`${offers} offers`, seen, fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
