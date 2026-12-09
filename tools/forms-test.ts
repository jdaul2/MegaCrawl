// Shapeshifting: putting a talisman on and taking it off, what the form melds, what it does to you, and that it keeps.
// Usage: npx tsx tools/forms-test.ts
import { readFileSync } from "node:fs";
import { TURN_SECONDS } from "../src/constants";
import { DATA, loadData } from "../src/data";
import { planDungeon } from "../src/dungeon/population";
import { ABILITIES } from "../src/game/abilities";
import { playerMeleeDamage } from "../src/game/combat";
import { formOf, isMelded } from "../src/game/forms";
import { Game } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { equipItem, quaff, unequipItem } from "../src/game/itemuse";
import { Monster } from "../src/game/monster";
import { Player } from "../src/game/player";
import { deserializeGame, serializeGame } from "../src/game/save";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
let fails = 0;
const check = (ok: unknown, what: string) => { if (process.env.SHOW) console.log(ok ? "ok  " : "FAIL", what); if (!ok) { fails++; if (!process.env.SHOW) console.log("FAIL", what); } };

resetIdentification();
const g = new Game(new Player("Shifter", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER), planDungeon());
const p = g.player;
const rest = () => { p.actionCooldown = 0; p.attackCooldown = 0; };
const give = (cls: Parameters<typeof newItem>[0], sub: string) => { const it = newItem(cls, sub); p.inventory.push(it); return it; };
const shift = (lv: number) => { p.skills.shapeshifting.level = lv; p.recalc(); };

// Dressed for a fight.
rest();
const helm = give("armour", "ARM_HELMET"), boots = give("armour", "ARM_BOOTS");
if (!p.equip.weapon) { equipItem(g, give("weapon", "WPN_MACE"), undefined, true); rest(); }
if (!p.equip.body) { equipItem(g, give("armour", "ARM_LEATHER_ARMOUR"), undefined, true); rest(); }
equipItem(g, helm, undefined, true); rest();
equipItem(g, boots, undefined, true); rest();
const body = p.equip.body, weapon = p.equip.weapon;
check(body && weapon && p.equip.helmet === helm && p.equip.boots === boots, "the fighter is dressed and armed");

// --- statue form: body, gloves and boots meld; the helmet and the weapon stay.
shift(25);
const ac0 = p.armourClass(), ev0 = p.evasion(), hp0 = p.maxHp;
const statue = give("talisman", "TALISMAN_STATUE");
equipItem(g, statue, undefined, true); rest();
check(formOf(p)?.enum === "statue" && p.status.has("form_statue"), "putting on the talisman makes you a statue");
check(!p.equip.body && !p.equip.boots && isMelded(p, body!) && isMelded(p, boots), "your armour and boots meld into you");
check(p.equip.helmet === helm && p.equip.weapon === weapon, "your helmet and weapon stay as they were");
check(p.armourClass() > ac0 + 10, `a statue is much harder to hurt (AC ${ac0} -> ${p.armourClass()})`);
check(p.evasion() < ev0, `and slower to get out of the way (EV ${ev0} -> ${p.evasion()})`);
check(p.maxHp > hp0, `and has more health (${hp0} -> ${p.maxHp})`);
rest();
equipItem(g, boots, undefined, true);
check(!p.equip.boots, "you can't put on what is melded");

// Taking it off gives you yourself back.
rest();
unequipItem(g, statue, true); rest();
check(!formOf(p) && ![...p.status.keys()].some((k) => k.startsWith("form_")), "taking it off ends the form");
check(p.equip.body === body && p.equip.boots === boots && p.equip.helmet === helm, "and your gear is as you left it");
check(p.armourClass() === ac0 && p.maxHp === hp0, "and so are your AC and health");

// Short of the skill, the form costs health.
shift(25);
equipItem(g, statue, undefined, true); rest();
const full = p.maxHp;
unequipItem(g, statue, true); rest();
shift(12);
equipItem(g, statue, undefined, true); rest();
check(p.maxHp < full, `a statue five levels short has less health (${full} -> ${p.maxHp})`);
unequipItem(g, statue, true); rest();

// --- dragon form: everything melds, fists hit hard, and it breathes fire.
shift(25);
const dragon = give("talisman", "TALISMAN_DRAGON");
equipItem(g, dragon, undefined, true); rest();
check(!p.equip.weapon && !p.equip.body && !p.equip.helmet && isMelded(p, weapon!), "a dragon has no hands for a sword, nor a head for a helmet");
check(p.size() === "SIZE_GIANT", "and is giant");
const rat = new Monster(DATA.monsterByName.get("rat")!, p.tx + 1, p.ty);
let most = 0;
for (let i = 0; i < 200; i++) most = Math.max(most, playerMeleeDamage(p, rat, undefined, false).dmg);
check(most > 20, `its claws hit hard (up to ${most})`);
const breath = ABILITIES.find((a) => a.id === "ABIL_DRAGON_BREATH")!;
check(breath.has(p), "a dragon can breathe fire");
check(!ABILITIES.find((a) => a.id === "ABIL_DRAGON_BREATH")!.has(new Player("Plain", DATA.species.SP_HUMAN, DATA.jobs.JOB_FIGHTER)), "nobody else can");

// Swapping one talisman for another goes straight from one form to the next.
const spider = give("talisman", "TALISMAN_SPIDER");
equipItem(g, spider, undefined, true); rest();
check(formOf(p)?.enum === "spider" && p.status.has("form_spider") && !p.status.has("form_dragon"), "putting on another talisman changes you into that");
check(ABILITIES.find((a) => a.id === "ABIL_SPIDER_JUMP")!.has(p), "a spider can leap");
unequipItem(g, spider, true); rest();
check(p.equip.weapon === weapon && p.equip.body === body, "and taking that off gives you everything back");

// --- death form: no potions.
shift(27);
const death = give("talisman", "TALISMAN_DEATH");
equipItem(g, death, undefined, true); rest();
const pot = give("potion", "POT_CURING");
quaff(g, pot);
check(p.inventory.includes(pot), "the dead don't drink");

// --- inkwell: only small spells.
unequipItem(g, death, true); rest();
const ink = give("talisman", "TALISMAN_INKWELL");
equipItem(g, ink, undefined, true); rest();
const blocked = (g as unknown as { castBlocked(id: string): string | undefined }).castBlocked.bind(g);
const big = Object.values(DATA.spells).find((s) => s.level >= 6)!, small = Object.values(DATA.spells).find((s) => s.level === 1)!;
check(/./.test(blocked(big.id) ?? ""), "a walking scroll can't cast big spells");
check(!/scroll/i.test(blocked(small.id) ?? ""), "but small ones are fine");

// --- it keeps.
for (let i = 0; i < 20; i++) g.update(TURN_SECONDS);
const h = deserializeGame(JSON.parse(JSON.stringify(serializeGame(g))));
check(formOf(h.player)?.enum === "walking_scroll" && h.player.status.has("form_walking_scroll"), "a saved game keeps your form");
check(h.player.inventory.some((i) => i.uid === body!.uid && isMelded(h.player, i)), "and what is melded into you");
rest();
unequipItem(h, h.player.equip.talisman!, true);
check(h.player.equip.body?.uid === body!.uid && h.player.equip.weapon?.uid === weapon!.uid, "and gives it back when you change back");

// --- every talisman has a form.
for (const id of Object.keys(DATA.items.talismans ?? {})) {
  const t = newItem("talisman", id);
  p.inventory.push(t);
  shift(27); rest();
  equipItem(g, t, undefined, true); rest();
  check(formOf(p) && p.equip.talisman === t, `${id} gives a form`);
  unequipItem(g, t, true); rest();
}

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
