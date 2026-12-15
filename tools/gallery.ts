// Look at monster models side by side. Run `npm run dev` and open /tools/gallery.html?names=iguana,MONS_SIGMUND (names or ids) or ?glyph=l,
// optionally with &armed, &own (what they carry in the game), &act=walk or strike, &asleep, &angle=degrees and &cols=n. Every model is drawn at the same height, whatever its size in the game.
// ?players shows how players see each other, in all species and various gear; &gear=n moves the gear on to the next species.
// ?moves=SP_HUMAN shows what one of them does, moment by moment: blows with various weapons (&stroke=n: the next ones), shooting, casting...
// ?items shows everything that can lie on the floor; &cls=weapon,armour: only those.
// ?faces shows the heads: &species=SP_TROLL in all moods, otherwise everybody in one, &mood=angry; &say=0.8 opens the mouth.
import * as THREE from "three";
import { DATA, loadData } from "../src/data";
import type { Game } from "../src/game/game";
import type { Item } from "../src/game/items";
import { Monster } from "../src/game/monster";
import { MOODS, type Mood } from "../src/net/mood";
import { crew } from "../src/render/crew";
import { itemMesh } from "../src/render/itemmodels";
import { MonsterView } from "../src/render/monsters";
import { sculptStats } from "../src/render/sculpt";
import icons from "./icons.json";

await loadData(undefined, async (n) => (await fetch(`/data/${n}.json`)).json());
const q = new URLSearchParams(location.search), names = q.get("names")?.split(","), glyphs = q.get("glyph");
const seen = new Set<string>();
crew.now = true;
const thing = (cls: string, sub: string): Item => ({ uid: 1, cls, sub, quantity: 1, plus: 0 }) as Item;
const GEAR: { weapon?: string; body?: string; helmet?: string; offhand?: string; cloak?: string; boots?: string; gloves?: string }[] = [
  { weapon: "WPN_LONG_SWORD", body: "ARM_SCALE_MAIL", offhand: "ARM_KITE_SHIELD", helmet: "ARM_HELMET", boots: "ARM_BOOTS" },
  { weapon: "WPN_STAFF", body: "ARM_ROBE", helmet: "ARM_HAT", cloak: "ARM_CLOAK" },
  { weapon: "WPN_SHORTBOW", body: "ARM_LEATHER_ARMOUR", cloak: "ARM_CLOAK", gloves: "ARM_GLOVES", boots: "ARM_BOOTS" },
  { weapon: "WPN_WAR_AXE", body: "ARM_PLATE_ARMOUR", offhand: "ARM_BUCKLER", gloves: "ARM_GLOVES", cloak: "ARM_CLOAK" },
  {},
  { weapon: "WPN_SPEAR", body: "ARM_FIRE_DRAGON_ARMOUR", offhand: "ARM_TOWER_SHIELD", helmet: "ARM_HELMET" },
];
const species = Object.keys(DATA.species).filter((s) => !/DRACONIAN/.test(s) || s === "SP_BASE_DRACONIAN");
function someone(id: string, i: number): Monster {
  const g = GEAR[(i + Number(q.get("gear") ?? 0)) % GEAR.length], m = new Monster({ ...DATA.monsters.MONS_HUMAN, name: DATA.species[id].name }, 0, 0);
  const wear = (s?: string) => (s ? thing("armour", s) : undefined);
  m.inv = { weapon: g.weapon ? thing("weapon", g.weapon) : undefined, armour: wear(g.body) };
  m.avatarOf = { player: { playerName: DATA.species[id].name, species: DATA.species[id], job: { id: "" }, equip: { helmet: wear(g.helmet), offhand: wear(g.offhand), cloak: wear(g.cloak), boots: wear(g.boots), gloves: wear(g.gloves) } } } as unknown as Game;
  return m;
}
/** A movement: what is held, how long until the next attack, and what else it is if not a blow. */
const MOVES: [string, string | undefined, number, ("shoot" | "throw" | "cast" | "walk" | "sit" | "block")?, string?][] = [
  ["fists", undefined, 1], ["dagger", "WPN_DAGGER", 0.8], ["long sword", "WPN_LONG_SWORD", 1.1], ["mace", "WPN_MACE", 1.2], ["war axe", "WPN_WAR_AXE", 1.3], ["spear", "WPN_SPEAR", 1.1], ["halberd", "WPN_HALBERD", 1.4], ["staff", "WPN_QUARTERSTAFF", 1.2],
  ["shoot", "WPN_SHORTBOW", 1.2, "shoot"], ["throw", undefined, 1, "throw"], ["cast", undefined, 1, "cast"], ["walk", "WPN_LONG_SWORD", 1, "walk", "ARM_KITE_SHIELD"], ["block", "WPN_LONG_SWORD", 0.5, "block", "ARM_KITE_SHIELD"], ["sit", undefined, 1, "sit"],
];
const STEPS = [0, 0.05, 0.1, 0.15, 0.22, 0.32, 0.45, 0.65], mover = q.get("moves");
const players = mover ? MOVES.flatMap(([name, w, , , off]) => STEPS.map(() => {
  const m = someone(mover, 4);
  m.def = { ...m.def, name };
  m.inv.weapon = w ? thing("weapon", w) : undefined;
  if (off) (m.avatarOf!.player.equip as { offhand?: Item }).offhand = thing("armour", off);
  // The same again as a monster.
  if (q.has("monster")) m.avatarOf = undefined;
  return m;
})) : q.has("faces") && q.has("species") ? MOODS.map((mood) => { const m = someone(q.get("species")!, 4); m.def = { ...m.def, name: mood }; return m; })
  : q.has("faces") || q.has("players") ? species.map(someone) : undefined;
/** Puts somebody at one moment of a movement. */
function pose(v: MonsterView, i: number): void {
  const m = v.m, [, , secs, how] = MOVES[Math.floor(i / STEPS.length)], at = STEPS[i % STEPS.length], eye = new THREE.Vector3(0, 1, -5);
  const run = (t: number) => { for (; t > 0; t -= 0.01) { if (how === "walk") m.py -= 0.03; m.attackAnim = Math.max(0, m.attackAnim - 0.01); v.update(0.01, 1.3, eye, true); } };
  const strike = () => { m.attackAnim = m.avatarOf ? secs : 0.4; m.attackHow = how === "shoot" || how === "throw" || how === "cast" ? how : undefined; };
  run(0.1);
  for (let n = Number(q.get("stroke") ?? 0); n > 0; n--) { strike(); run(secs + 0.1); }
  if (how === "sit") m.status.set("sitting", 9);
  else if (how === "block") v.block();
  else if (how === "cast" && at < 0.3) { m.casting = 0xff6020; run(at * 2); return; }
  else if (how !== "walk") { if (how === "cast") { m.casting = 0xff6020; run(0.6); m.casting = undefined; } strike(); }
  run(at + 0.005);
}
const things = q.has("items") ? ([["weapon", "weapons"], ["staff", "staves"], ["armour", "armour"], ["missile", "missiles"], ["potion", "potions"], ["scroll", "scrolls"], ["wand", "wands"], ["jewellery", "jewellery"], ["misc", "misc"], ["talisman", "talismans"], ["book", "books"]] as const)
  .filter(([c]) => !q.has("cls") || q.get("cls")!.split(",").includes(c)).flatMap(([c, d]) => Object.keys(DATA.items[d]).map((s) => ({ ...thing(c, s), quantity: 4 })))
  .concat(q.has("cls") && !q.get("cls")!.includes("gold") ? [] : [...[1, 12, 80].map((n) => ({ ...thing("gold", "GOLD"), quantity: n })), { ...thing("gem", "gem"), colour: 0x40a0ff }, { ...thing("rune", "rune"), colour: 0xc040ff }, { ...thing("rune", "rune 2"), colour: 0x40e080 }, thing("orb", "orb")]) : undefined;
const defs = ((things?.map((t) => ({ name: t.sub })) as unknown as Monster["def"][]) ?? players?.map((m) => m.def)) ?? (names ? names.map((n) => (DATA.monsters[n] ?? Object.values(DATA.monsters).find((d) => d.name === n))!) : Object.values(DATA.monsters).filter((d) => !glyphs || glyphs.includes(d.glyph)))
  .filter((d) => d && (things || names || (!seen.has(d.name) && seen.add(d.name)))).slice(Number(q.get("from") ?? 0), Number(q.get("from") ?? 0) + Number(q.get("n") ?? 40));
const cols = Number(q.get("cols") ?? 8), W = innerWidth, cell = W / cols, rows = Math.ceil(defs.length / cols), H = rows * cell;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(W, H);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.toneMappingExposure = 1.15;
r.setScissorTest(true);
document.body.append(r.domElement);
defs.forEach((d, i) => {
  const s = new THREE.Scene();
  s.background = new THREE.Color(i % 2 ? 0x3a3e4a : 0x343844);
  s.add(new THREE.HemisphereLight(0xe0e8ff, 0x605040, 1.6));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.position.set(2, 4, -3);
  s.add(sun);
  if (things) { const o = itemMesh(things[i + Number(q.get("from") ?? 0)]); o.rotation.y = (Number(q.get("angle") ?? 35) * Math.PI) / 180; s.add(o); show(s, o, i, d.name); return; }
  const m = players?.[i] ?? new Monster(d, 0, 0);
  m.state = q.has("asleep") ? "asleep" : "wander";
  if (q.has("armed")) m.inv.weapon = { uid: 1, cls: "weapon", sub: "WPN_LONG_SWORD", quantity: 1, plus: 0 };
  if (q.has("own")) for (let n = 0; n < 9 && !m.inv.weapon; n++) m.equip(9);
  const v = new MonsterView(m);
  if (mover) pose(v, i);
  else v.update(0.016, 1.3, new THREE.Vector3(0, 1, -5), true);
  // In the middle of a step or of a blow, &at=seconds into it.
  if (q.has("act")) { if (q.get("act") === "strike") { m.attackAnim = 0.4; } for (let t = Number(q.get("at") ?? 0.2); t > 0; t -= 0.01) { if (q.get("act") === "walk") m.py -= 0.03; m.attackAnim = Math.max(0, m.attackAnim - 0.01); v.update(0.01, 1.3, new THREE.Vector3(0, 1, -5), true); } }
  if (q.has("faces")) for (let n = 0; n < 60; n++) {
    v.parts.face?.drive({ mood: (q.has("species") ? d.name : q.get("mood") ?? "happy") as Mood, k: 1 }, q.has("say") ? { open: Number(q.get("say")), wide: Number(q.get("wide") ?? 1) } : undefined);
    v.parts.face?.update(0.02);
  }
  v.root.traverse((c) => { if (c instanceof THREE.Sprite) c.visible = false; });
  v.root.position.set(0, 0, 0);
  s.add(v.root);
  if (q.has("asleep")) {
    // Turned as a whole, on a floor that hides what is below it.
    v.root.rotation.y = (Number(q.get("angle") ?? 40) * Math.PI) / 180 - v.parts.root.rotation.y;
    s.add(new THREE.Mesh(new THREE.CircleGeometry(5, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5a5448 })));
  } else v.parts.root.rotation.y = (Number(q.get("angle") ?? 40) * Math.PI) / 180;
  show(s, v.parts.root, i, d.name, v);
});
/** Draws one of them in its place. */
function show(s: THREE.Scene, o: THREE.Object3D, i: number, name: string, v?: MonsterView): void {
  const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), R = b.getBoundingSphere(new THREE.Sphere()).radius;
  const cam = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
  cam.position.set(c.x, c.y + R * (v ? 0.9 : 2.1), c.z - R * (v ? 3.1 : 2.7));
  cam.lookAt(c);
  if (q.has("faces") && v?.parts.face) {
    s.updateMatrixWorld(true);
    const at = v.parts.face.head.getWorldPosition(new THREE.Vector3()), size = v.parts.face.head.getWorldScale(new THREE.Vector3()).x;
    cam.position.set(at.x, at.y + 0.1 * size, at.z - 1.25 * size);
    cam.lookAt(at);
  }
  const x = (i % cols) * cell, y = Math.floor(i / cols) * cell;
  r.setViewport(x, H - y - cell, cell, cell);
  r.setScissor(x, H - y - cell, cell, cell);
  r.render(s, cam);
  const l = document.createElement("span");
  l.textContent = name;
  l.style.left = `${x + cell / 2}px`;
  l.style.top = `${y + 4}px`;
  document.getElementById("l")!.append(l);
  // What it looks like in the original.
  const id = (defs[i] as { id?: string }).id, src = id && (icons as Record<string, string>)[id];
  if (src && !players) { const p = document.createElement("img"); p.src = `/${src}`; p.style.cssText = `position:absolute;left:${x + 4}px;top:${y + 4}px;height:${Math.min(96, cell * 0.3)}px;image-rendering:pixelated`; document.getElementById("l")!.append(p); }
}
console.log(`${sculptStats.made} made, ${(sculptStats.ms / sculptStats.made).toFixed(0)} ms and ${(sculptStats.triangles / sculptStats.made).toFixed(0)} triangles each`);
await Promise.all([...document.images].map((p) => p.decode().catch(() => undefined)));
document.title = "ready";
