// What creatures say, and when. With "print": samples of everything, to read.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { spawnMonster } from "../src/dungeon/builder";
import { F } from "../src/dungeon/feature";
import { planDungeon } from "../src/dungeon/population";
import { addStatus } from "../src/game/actor";
import { Game, type SfxEvent } from "../src/game/game";
import { newItem, resetIdentification } from "../src/game/items";
import { JOKES, PRAISE, QUARRELS, RULES, type Situation, TOPICS } from "../src/game/lines";
import type { Monster } from "../src/game/monster";
import { read } from "../src/game/itemuse";
import { Player } from "../src/game/player";
import { clipKey, clipOf } from "../src/game/voiced";
import { converse, fallIn, kindOf, lineFor, ownName, rivalOf, speaks, talkTo, voiceSpec } from "../src/game/talk";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();
const print = process.argv.includes("print");
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails++; };
type Talk = Extract<SfxEvent, { k: "talk" }>;

function hall(species = "SP_HUMAN"): { g: Game; p: Player; said: Talk[] } {
  const g = new Game(new Player("Zebulon", DATA.species[species], DATA.jobs.JOB_FIGHTER), planDungeon()), p = g.player, l = g.level, said: Talk[] = [];
  for (const m of [...l.monsters]) l.removeMonster(m);
  l.traps.clear();
  for (let y = 5; y < 35; y++) for (let x = 5; x < 45; x++) l.set(x, y, F.FLOOR);
  p.px = 20.5; p.py = 20.5;
  p.hp = p.maxHp = 5000;
  g.aimX = 1; g.aimY = 0;
  g.hooks.sfx = (e) => { if (e.k === "talk") said.push(e); };
  return { g, p, said };
}
function put(g: Game, id: string, x: number, y: number, state: Monster["state"] = "wander", team: Monster["team"] = "hostile"): Monster {
  const m = spawnMonster(g.level, DATA.monsters[id], x, y, 1)!;
  m.state = state; m.team = team;
  g.updateVisibility();
  return m;
}
const run = (g: Game, secs: number, each?: () => void) => { for (let t = 0; t < secs && !g.over; t += 0.05) { each?.(); g.update(0.05); } };
const bad = (s: string) => !s || /[{}[\]|@_]|undefined|  |^\s|\bnull\b/.test(s) || /Zebulon/.test(s);

// ------------------------------------------------------------------ falling out, and making up
{
  let fights = 0, words = 0, dead = 0, low = 1, left = 0, unseen = 0, laughs = 0, kind = 0;
  const kinds = new Set<string>(), id = (n: string) => DATA.monsterByName.get(n)!.id;
  for (const who of ["orc", "goblin", "ogre", "gnoll", "naga"]) for (let n = 0; n < 6; n++) {
    const { g, p, said } = hall(), a = put(g, id(who), 9, 9), b = put(g, id(who), 10 + (n % 3), 9);
    let blows = 0, squared = false;
    p.px = 9.5; p.py = 30.5;
    p.status.set("invisible", 999);
    g.hooks.sfx = (e) => { if (e.k === "talk") said.push(e); if (e.k === "monAttack") blows++; };
    if (!fallIn(g, a, b, "quarrel")) continue;
    kinds.add(who);
    run(g, 45, () => { squared ||= rivalOf(a) === b.uid && rivalOf(b) === a.uid; low = Math.min(low, a.hp / a.maxHp, b.hp / b.maxHp); });
    if (blows) { fights++; if (!squared && a.state === "wander" && b.state === "wander") unseen++; } else words++;
    if (!a.alive() || !b.alive()) dead++;
    if (rivalOf(a) || rivalOf(b)) left++;
  }
  console.log("     fights", fights, "only words", words, "lowest", low.toFixed(2), "left", left, "unseen", unseen, "dead", dead, "among", [...kinds].join());
  check(fights > 4 && words > 1, "quarrels come to blows, and sometimes don't");
  check(dead === 0 && low >= 0.5 && left === 0 && unseen === 0, "nobody is badly hurt, and it ends");
  for (let n = 0; n < 30; n++) {
    const { g, said } = hall(), who = id(["orc", "goblin", "ogre"][n % 3]), a = put(g, who, 9, 9), b = put(g, who, 10, 9);
    g.player.status.set("invisible", 999);
    if (!fallIn(g, a, b, n % 2 ? "joke" : "praise")) continue;
    run(g, 14);
    if (n % 2 && said.some((e) => e.mood === "laugh")) laughs++;
    if (n % 2 === 0 && said.length) kind++;
  }
  check(laughs > 3 && kind > 3, `they joke and laugh, and thank each other (${laughs}, ${kind})`);
}

// ------------------------------------------------------------------ who speaks
{
  const { g } = hall(), yes: string[] = [];
  let x = 6, y = 6;
  for (const d of Object.values(DATA.monsters)) {
    const m = spawnMonster(g.level, d, x, y, 1);
    if (!m) continue;
    if (speaks(m)) yes.push(`${d.name} (${kindOf(m)}, ${ownName(m)}, ${voiceSpec(m).actor} ${voiceSpec(m).rate.toFixed(2)})`);
    g.level.removeMonster(m);
    if (++x > 40) { x = 6; y = y > 30 ? 6 : y + 1; }
  }
  if (print) console.log(yes.join("\n"));
  const has = (n: string) => yes.some((s) => s.startsWith(`${n} (`));
  check(["orc", "goblin", "ogre", "naga", "deep elf archer", "Sigmund"].every(has), `${yes.length} kinds speak, orcs and Sigmund among them`);
  check(!["jackal", "fungus", "iron golem", "ooze", "zombie", "rat", "adder"].some(has), "animals, plants and golems don't");
}

// ------------------------------------------------------------------ the words
{
  const wrong: string[] = [], mute: string[] = [], unheard = new Set<string>(), on = [...new Set(RULES.map((r) => r.on))];
  for (const sp of ["SP_HUMAN", "SP_KOBOLD", "SP_FELID", "SP_OCTOPODE"]) for (const id of ["MONS_ORC", "MONS_GOBLIN", "MONS_OGRE", "MONS_NAGA", "MONS_DEEP_ELF_ARCHER", "MONS_VAMPIRE", "MONS_SIGMUND", "MONS_HUMAN"]) {
    const { g } = hall(sp);
    for (const team of ["hostile", "player"] as const) for (const x of [id, "MONS_ORC"]) g.damageMonster(put(g, x, 24, 24, "hunt", team), 9999, null, "melee");
    for (const s of on as Situation[]) {
      const m = put(g, id, 22, 20, "hunt", s.startsWith("ally") ? "player" : "hostile"), n = put(g, "MONS_ORC", 22, 21, "hunt", m.team), got = new Set<string>();
      for (let i = 0; i < 12; i++) {
        const l = lineFor(g, m, s);
        if (!l) { mute.push(`${id} ${s}`); break; }
        got.add(l.text);
        const a = voiceSpec(m).actor;
        // Only some of them keep shops.
        if (!(s.startsWith("shop") && /goblin|ogre|undead|demon/.test(a)) && !clipOf(a, clipKey(l.heard))) unheard.add(`${a}: ${l.heard}`);
        if (bad(l.text)) wrong.push(`${s}: ${l.text}`);
      }
      if (print && sp === "SP_HUMAN") console.log(`${id.slice(5).toLowerCase()} ${s}: ${[...got].slice(0, 6).join(" / ")}`);
      g.level.removeMonster(m); g.level.removeMonster(n);
    }
  }
  check(!wrong.length, `every line is whole ${wrong.slice(0, 5).join(" ~ ")}`);
  check(!mute.length, `nobody is ever at a loss for words ${[...new Set(mute)].slice(0, 12).join(", ")}`);
  check(!unheard.size, `everything has been recorded (${unheard.size} missing) ${[...unheard].slice(0, 6).join(" ~ ")}`);
  check([...TOPICS, ...QUARRELS, ...JOKES, ...PRAISE].every((t) => t.turns.every((x) => x.length === t.turns[0].length) && (!t.moods || t.moods.length === t.turns.length)), "each conversation has all its parts");
}

// ------------------------------------------------------------------ among themselves
{
  let talks = 0, whole = true;
  const heard = new Set<string>();
  for (const id of ["MONS_ORC", "MONS_OGRE", "MONS_DEEP_ELF_ARCHER", "MONS_GOBLIN", "MONS_GNOLL"]) for (let i = 0; i < 6; i++) {
    const { g, p, said } = hall(), a = put(g, id, 26, 20), b = put(g, id, 27, 21);
    // Nobody can see you.
    addStatus(p, "invisible", 9999);
    run(g, 0.1);
    if (!converse(g, a, b)) continue;
    talks++;
    run(g, 40);
    if (said.some((s) => bad(s.text))) whole = false;
    if (said.length < 2 || said[0].m === said[1].m || said[0].to !== said[1].m) whole = false;
    const key = said.map((s) => `${ownName(s.m!)}: ${s.text}`).join(" | ");
    if (print && !heard.has(key)) console.log(`  ${id.slice(5).toLowerCase()} ${key}`);
    heard.add(key);
  }
  check(talks === 30 && whole, `those who don't know of you talk to each other, by turns (${talks}, ${heard.size} different)`);
}

// ------------------------------------------------------------------ in the game
{
  const counts = { notice: 0, fight: 0, over: 0 };
  for (let i = 0; i < 20; i++) {
    const { g, said } = hall(), m = put(g, "MONS_ORC", 23, 20), n = put(g, "MONS_ORC", 23, 21);
    for (const o of [m, n]) o.maxHp = o.hp = 400;
    const ends: [number, number][] = [];
    let t = 0;
    const was = g.hooks.sfx!;
    g.hooks.sfx = (e) => { was(e); if (e.k === "talk") ends.push([t, t + e.secs]); };
    run(g, 6, () => { t += 0.05; });
    if (said.length) counts.notice++;
    run(g, 25, () => { t += 0.05; g.player.hp = 5000; if (g.player.attackCooldown <= 0) g.playerAttack(); });
    counts.fight += said.length;
    counts.over += ends.filter((e, j) => j && e[0] < ends[j - 1][1] - 0.05).length;
    if (print && i < 5) console.log(`  fight ${i}: ${said.map((s) => s.text).join(" | ")}`);
  }
  check(counts.notice >= 14, `most say something when they find you (${counts.notice} of 20)`);
  check(counts.fight / 20 > 1.5 && counts.fight / 20 < 9, `now and then in a fight, not all the time (${(counts.fight / 20).toFixed(1)} in half a minute)`);
  check(counts.over < counts.fight * 0.2, `they seldom interrupt each other (${counts.over})`);
}
{
  let voiced = 0, sad = 0;
  for (let i = 0; i < 30; i++) {
    const { g, said } = hall(), a = put(g, "MONS_ORC", 22, 20, "hunt"), b = put(g, "MONS_ORC", 23, 21, "hunt");
    run(g, 0.2);
    const before = said.length;
    g.damageMonster(a, 999, g.player, "melee");
    b.hp = b.maxHp = 500;
    run(g, 8, () => { g.player.hp = 5000; });
    const after = said.slice(before);
    if (after.some((s) => s.m === a)) voiced++;
    if (after.some((s) => s.m === b)) sad++;
    if (print && i < 8) console.log(`  death of ${ownName(a)}: ${after.map((s) => `${ownName(s.m!)}: ${s.text}`).join(" | ")}`);
  }
  check(!voiced, `the dead say nothing (${voiced} of 30)`);
  check(sad > 20, `and their companions don't take it silently (${sad} of 30)`);
}
{
  // Gravely hurt, they say what may be their last words, aloud and only once, even if they were in the middle of something.
  let grave = 0, twice = 0, early = 0;
  const END = new Set(RULES.filter((r) => r.on === "lastwords" || r.on === "dying").flatMap((r) => r.say)), ends = (t: string) => END.has(t) || /help me|hurt bad|run\.\.\.|avenge me/i.test(t);
  for (let i = 0; i < 40; i++) {
    const { g, said } = hall(), m = put(g, "MONS_HUMAN", 22, 20, "hunt");
    m.maxHp = m.hp = 100;
    run(g, 1.5);
    g.damageMonster(m, 30, g.player, "melee");
    run(g, 0.2);
    early += said.filter((s) => ends(s.text)).length;
    g.damageMonster(m, 35, g.player, "melee");
    run(g, 0.2);
    const n = said.filter((s) => s.m === m && ends(s.text)).length;
    if (n) grave++;
    g.damageMonster(m, 10, g.player, "melee");
    run(g, 3, () => { g.player.hp = 5000; });
    if (said.filter((s) => s.m === m && ends(s.text)).length > 1) twice++;
    if (print && i < 8) console.log(`  gravely hurt: ${said.map((s) => s.text).join(" | ")}`);
  }
  check(grave > 25 && !early && !twice, `most have last words when they are gravely hurt, and once (${grave} of 40, ${early} too early, ${twice} twice)`);
}
{
  const answer = (text: string, team: Monster["team"], silent = false): string => {
    const { g, said } = hall(), m = put(g, "MONS_ORC", 22, 20, "hunt", team);
    if (silent) addStatus(m, "silenced", 999);
    m.maxHp = m.hp = 500;
    run(g, 0.1);
    said.length = 0;
    talkTo(g, text);
    run(g, 1.5);
    return said.map((s) => s.text).join(" | ");
  };
  for (const t of ["hello there", "where are the stairs?", "who are you?", "please spare me", "i will kill you", "thank you", "attack!", "the weather is fine"]) {
    const a = answer(t, "hostile"), b = answer(t, "player");
    if (print) console.log(`  "${t}": enemy "${a}", friend "${b}"`);
    check(!!a && !!b, `"${t}" is answered by both enemy and friend`);
  }
  check(!answer("hello there", "hostile", true), "not by whoever is silenced");
}
// ------------------------------------------------------------------ a scroll of noise
{
  let woke = 0, asked = 0, quiet = 0, horns = 0, many = 0;
  const heard = new Set<string>(), hushed = /\b(what|hear|horn|trumpets|noise|loud|racket|ears?|announces|stirs|close|came from|wake|awake|silence|look)\b/i;
  for (let i = 0; i < 30; i++) {
    const { g, p, said } = hall(), all = [put(g, "MONS_ORC", 30, 20, "asleep"), put(g, i % 2 ? "MONS_OGRE" : "MONS_DEEP_ELF_ARCHER", 12, 22, "asleep"), put(g, "MONS_JACKAL", 20, 32, "asleep")], sfx = g.hooks.sfx!;
    for (const m of all) m.maxHp = m.hp = 500;
    g.hooks.sfx = (e) => { if (e.k === "horn") horns++; sfx(e); };
    const s = newItem("scroll", "SCR_NOISE");
    p.inventory.push(s);
    read(g, s);
    if (all.every((m) => m.state !== "asleep")) woke++;
    run(g, 1.4);
    if (!said.length) quiet++;
    run(g, 5);
    if (said[0] && hushed.test(said[0].text)) asked++;
    if (said.length > 1) many++;
    said.forEach((x) => heard.add(x.text));
  }
  if (print) console.log([...heard].map((t) => `  noise: ${t}`).join("\n"));
  check(horns === 30 && woke === 30, `a scroll of noise is heard, and wakes everybody near (${woke} of 30)`);
  check(quiet === 30 && asked > 27 && many > 9, `then they wonder what that was (${asked} of 30; ${many} times more than one)`);
}
console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
