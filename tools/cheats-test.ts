// Commands and cheats typed into the chat in single player. Usage: npx tsx tools/cheats-test.ts
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { absDepth, planDungeon } from "../src/dungeon/population";
import { ABILITIES } from "../src/game/abilities";
import { cheated, command } from "../src/game/cheats";
import { isRoof } from "../src/dungeon/roof";
import { Game } from "../src/game/game";
import { ID, resetIdentification } from "../src/game/items";
import { Player } from "../src/game/player";
import { decodeGraph, encodeGraph } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } else console.log("ok  ", what); };
const g = new Game(new Player("Tester", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player;
let listed = "";
g.hooks.listing = (t) => { listed = t; };
const last = () => g.messages[g.messages.length - 1]?.text ?? "";
const run = (t: string) => { listed = ""; command(g, t); return listed || last(); };

check(/\/cheats/.test(run("/?")) && !/\/god/.test(listed), "/? lists the commands, not the cheats");
check(/\/god/.test(run("/cheats?")) && /\/spawn/.test(listed), "/cheats? lists the cheats");
check(/cheat/.test(run("/god")) && !g.cheats?.god, "cheats need /cheats 1 first");
let asked = "";
g.hooks.confirm = (text, _yes, _no, then) => { asked = text; if (!/Victories/.test(text)) then(); };
run("/cheats 1");
check(!g.cheats?.on && /doesn't count/.test(asked), "turning them on asks first, warning that a win won't count; no is no");
g.hooks.confirm = (_t, _y, _n, then) => then();
run("/cheats 1");
check(!!g.cheats?.on && !!g.cheats.used && cheated(g), "/cheats 1 turns them on, once you say yes");

run("/god");
const hp = p.hp;
g.damagePlayer(500, "test");
check(p.hp === hp && !g.over, "god mode: no harm");
run("/god");
run("/buddah");
g.damagePlayer(500, "test");
check(p.hp === 1 && !g.over, "buddha (and buddah): never below 1");
run("/heal");
check(p.hp === p.maxHp, "/heal");
run("/buddha");

run("/spawn orc_warrior:3");
const orcs = g.level.monsters.filter((m) => m.def.id === "MONS_ORC_WARRIOR");
check(orcs.length === 3 && orcs.every((m) => m.team === "hostile"), `/spawn orc_warrior:3 (${last()})`);
check(/orc_warrior/.test(run("/spawn? orc")), "/spawn? searches");
run("/invisible");
for (let i = 0; i < 400; i++) g.update(0.05);
check(!g.over && p.hp === p.maxHp, "invisible: orcs beside you never strike");
run("/invisible");
run("/ally ogre");
check(g.level.monsters.some((m) => m.def.id === "MONS_OGRE" && m.team === "player"), "/ally");
run("/killall");
check(!g.level.monsters.some((m) => m.team === "hostile" && m.alive() && !m.isFirewood()), "/killall");

run("/skill fighting:20");
check(Math.floor(p.skills.fighting.level) === 20, "/skill fighting:20");
run("/skill all:5");
check(Math.floor(p.skills.necromancy.level) === 5, "/skill all:5");
check(/maces_and_flails/.test(run("/skill?")), "/skill? lists the keys");

const n0 = p.inventory.length;
run("/give heal_wounds:3");
check(p.inventory.some((i) => i.sub === "POT_HEAL_WOUNDS" && i.quantity === 3), `/give heal_wounds:3 (${last()})`);
run("/give long sword");
check(p.inventory.some((i) => i.sub === "WPN_LONG_SWORD"), "/give long sword, by its name");
run("/give potions#1:2");
check(p.inventory.length > n0 + 1, "/give potions#1:2, by number");
run("/give wand_of_flame");
check(p.inventory.some((i) => i.sub === "WAND_FLAME" && (i.charges ?? 0) > 0), "/give a wand, with charges");
check(/potions/.test(run("/give?")) && /1\. /.test(run("/give? potions")) && /wand_flame/.test(run("/give? flame")), "/give? kinds, a numbered kind, a search");
check(/could be/.test(run("/give potion")), "a word that fits many says so");
const gold = p.gold;
run("/gold 500");
check(p.gold === gold + 500, "/gold");

run("/learn magic_dart");
check(p.spells.includes("SPELL_MAGIC_DART"), "/learn a spell");
run("/forget magic dart");
check(!p.spells.includes("SPELL_MAGIC_DART"), "/forget it");
const hop = ABILITIES.find((a) => a.id === "ABIL_HOP")!;
run("/learn hop");
check(hop.has(p), "/learn an ability you couldn't have");
run("/forget hop");
check(!hop.has(p), "/forget it");
check(/magic_dart/.test(run("/learn?")), "/learn? lists spells");

run("/xl 10");
check(p.xl === 10, `/xl 10 (${p.xl})`);
run("/identify");
check(Object.keys(DATA.items.potions).every((id) => ID.known.has(id)), "/identify");

check(/lair/.test(run("/warp?")), "/warp? lists branches");
run("/warp lair:2");
check(g.level.branch === "BRANCH_LAIR" && g.level.depth === 2, `/warp lair:2 (${last()})`);
run("/warp d:3");
check(g.level.branch === "BRANCH_DUNGEON" && g.level.depth === 3, "/warp d:3");
run("/warp d:99");
check(g.level.depth === 3 && /floors 1 to/.test(last()), "a floor past the bottom isn't gone to");
run("/mutate horns");
check((p.mutations.MUT_HORNS ?? 0) > 0, `/mutate horns (${last()})`);
run("/unknown");
check(/no command/.test(last()), "an unknown command says so");

// Somebody else at random, on a floor that suits them.
{
  const uid = p.uid, name = p.playerName;
  run("/randomize 18 minotaur berserker");
  check(g.player === p && p.uid === uid && p.playerName === name, "/randomize changes who you are, not the player object, its uid or name");
  check(p.xl === 18 && p.species.id === "SP_MINOTAUR" && p.job.id === "JOB_BERSERKER", `/randomize 18 minotaur berserker keeps what is typed (${last()})`);
  check(p.skill("axes") + p.skill("maces_and_flails") + p.skill("polearms") + p.skill("long_blades") + p.skill("short_blades") + p.skill("staves") + p.skill("unarmed_combat") >= 8 && p.skill("fighting") >= 6, `a level 18 berserker can fight (fighting ${p.skill("fighting").toFixed(1)})`);
  check(Math.abs(absDepth(g.level.branch, g.level.depth) - 18) <= 4, `on a floor that suits level 18 (${g.level.branch}:${g.level.depth})`);
  check(p.hp === p.maxHp && p.maxHp > 60, `whole, with a level 18's health (${p.maxHp})`);
  check(/isn't one/.test(run("/randomize zzz")), "a word that is no species or background says so");
  const seen = new Set<string>();
  let bad = "";
  for (let i = 0; i < 40; i++) {
    run("/randomize");
    seen.add(p.species.id);
    const deep = absDepth(g.level.branch, g.level.depth);
    if (p.xl < 2 || !p.alive() || g.level.branch === "BRANCH_TEMPLE" || Math.abs(deep - [0, 0, 1, 2, 3, 3, 4, 5, 6, 7, 9, 10, 11, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 26, 27, 29, 30][p.xl]) > 5 && g.level.branch !== "BRANCH_PANDEMONIUM")
      bad ||= `XL ${p.xl} ${p.species.name} ${p.job.name} at ${g.level.branch}:${g.level.depth}`;
    if (Object.entries(p.equip).some(([, it]) => it && !p.inventory.includes(it))) bad ||= "wears something not in the pack";
  }
  check(!bad && seen.size >= 10, `forty rolls: all sound, ${seen.size} species (${bad || last()})`);
}

// Kept in the save.
run("/god");
const back = decodeGraph(JSON.parse(JSON.stringify(encodeGraph({ c: g.cheats, granted: ["x"] })))) as { c: typeof g.cheats };
check(!!back.c?.on && !!back.c?.god, "cheats survive a save");

run("/cheats 0");
check(!g.cheats?.on && cheated(g), "turned off again, they have still been used");
asked = "";
g.hooks.confirm = (text, _y, _n, then) => { asked = text; then(); };
run("/cheats 1");
check(!asked && !!g.cheats?.on, "and turning them on again doesn't ask again");
run("/end");
check(isRoof(g.level) && p.hasOrb && !!g.level.finale, "/end goes straight to the end");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
