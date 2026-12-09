// Model audit: builds every procedural model (monsters, floor items, first-person weapons) headless and
// reports any whose parts don't form one connected piece (parts touch when their world bounds overlap).
// Usage: npx tsx tools/model-audit.ts [-v]
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { UNRANDS } from "../src/render/legends";
import { DATA, loadData } from "../src/data";
import type { Item } from "../src/game/items";
import { Monster } from "../src/game/monster";
import { build } from "../src/render/monsters";
import { itemMesh } from "../src/render/itemmodels";
import { Renderer } from "../src/render/renderer";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
const verbose = process.argv.includes("-v");
const TOL = 0.015;

interface Report { name: string; parts: number; groups: string[][] }
const bad: Report[] = [];
let checked = 0;

function describe(m: THREE.Mesh): string {
  const p = new THREE.Vector3();
  m.getWorldPosition(p);
  return `${m.geometry.type.replace("Geometry", "")}@${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`;
}

/** Returns connected groups of meshes. Meshes flagged userData.detached (deliberately floating effects) are skipped. */
function components(root: THREE.Object3D): THREE.Mesh[][] {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh && o.visible && !o.userData.detached) meshes.push(o); });
  const boxes = meshes.map((m) => new THREE.Box3().setFromObject(m, true).expandByScalar(TOL));
  const parent = meshes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  // Sample points: vertices plus triangle centres, in world space.
  const pts = meshes.map((m) => {
    const pos = m.geometry.attributes.position;
    const idx = m.geometry.index;
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
    const tri = idx ? idx.count / 3 : pos.count / 3;
    for (let t = 0; t < tri; t++) {
      const c = new THREE.Vector3();
      for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k));
      out.push(c.multiplyScalar(1 / 3).applyMatrix4(m.matrixWorld));
    }
    return out;
  });
  // Does any sample point of a lie within b's own (oriented) bounding box, grown by TOL in world units?
  const inside = (a: number, b: number) => {
    const mb = meshes[b];
    if (!mb.geometry.boundingBox) mb.geometry.computeBoundingBox();
    const inv = mb.matrixWorld.clone().invert();
    const s = new THREE.Vector3().setFromMatrixScale(mb.matrixWorld);
    const bb = mb.geometry.boundingBox!.clone();
    bb.min.sub(new THREE.Vector3(TOL / s.x, TOL / s.y, TOL / s.z));
    bb.max.add(new THREE.Vector3(TOL / s.x, TOL / s.y, TOL / s.z));
    return pts[a].some((p) => bb.containsPoint(p.clone().applyMatrix4(inv)));
  };
  for (let i = 0; i < meshes.length; i++) for (let j = i + 1; j < meshes.length; j++) {
    if (boxes[i].intersectsBox(boxes[j]) && (inside(i, j) || inside(j, i))) parent[find(i)] = find(j);
  }
  const groups = new Map<number, THREE.Mesh[]>();
  meshes.forEach((m, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(m); });
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

function audit(name: string, root: THREE.Object3D): void {
  checked++;
  const comps = components(root);
  if (comps.length > 1) bad.push({ name, parts: comps.reduce((a, c) => a + c.length, 0), groups: comps.map((c) => c.map(describe)) });
}

// ---------------------------------------------------------------- monsters
const shapes = new Map<string, number>();
for (const def of Object.values(DATA.monsters)) {
  const m = new Monster(def, 5, 5);
  audit(`monster ${def.name} [${def.shape}]`, build(m).root);
  shapes.set(def.shape, (shapes.get(def.shape) ?? 0) + 1);
  if (/humanoid|centaur|naga/.test(def.shape)) {
    m.inv.weapon = { uid: 1, cls: "weapon", sub: "WPN_LONG_SWORD", quantity: 1, plus: 0 };
    audit(`monster ${def.name} [${def.shape}] armed`, build(m).root);
  }
}

// ---------------------------------------------------------------- floor items
const it = (cls: Item["cls"], sub: string, extra: Partial<Item> = {}): Item => ({ uid: 1, cls, sub, quantity: 3, plus: 0, ...extra });
const items: Item[] = [
  ...Object.keys(DATA.items.weapons).map((s) => it("weapon", s)),
  ...Object.keys(DATA.items.armour).map((s) => it("armour", s)),
  ...Object.keys(DATA.items.missiles).map((s) => it("missile", s)),
  ...Object.keys(DATA.items.potions).slice(0, 1).map((s) => it("potion", s)),
  ...Object.keys(DATA.items.scrolls).slice(0, 1).map((s) => it("scroll", s)),
  ...Object.keys(DATA.items.wands).slice(0, 1).map((s) => it("wand", s)),
  ...Object.keys(DATA.items.jewellery).map((s) => it("jewellery", s)),
  ...Object.keys(DATA.items.staves).slice(0, 1).map((s) => it("staff", s)),
  it("book", "BOOK_MINOR_MAGIC"), it("misc", "MISC_BOX_OF_BEASTS"), it("talisman", "TALISMAN_BEAST"),
  it("gold", "gold", { quantity: 40 }), it("gem", "gem", { colour: 0xff0000 }), it("rune", "rune", { colour: 0xff00ff }), it("orb", "orb"),
];
const seenItem = new Set<string>();
for (const item of items) {
  const key = `${item.cls}:${item.sub}`;
  if (seenItem.has(key)) continue;
  seenItem.add(key);
  audit(`item ${key}`, itemMesh(item));
}

// ---------------------------------------------------------------- first-person weapons
// buildViewmodel only needs a few renderer fields, so it runs on a bare object with Renderer's prototype.
const proto = Renderer.prototype as unknown as Record<string, (...a: unknown[]) => void>;
const weapons: (Item | undefined)[] = [undefined, ...Object.keys(DATA.items.weapons).map((s) => it("weapon", s, { quantity: 1 })), it("staff", Object.keys(DATA.items.staves)[0], { quantity: 1 })];
// Crawl's own artefacts, and a few random ones of every kind.
const unrands = DATA.unrands.filter((u) => u.obj?.startsWith("OBJ_WEAPONS"));
for (const u of unrands) {
  if (!UNRANDS[u.name]) bad.push({ name: `no design for ${u.name}`, parts: 0, groups: [] });
  weapons.push(it("weapon", u.obj!.split("/")[1].trim(), { quantity: 1, brand: u.brand, art: { name: u.name, props: {}, bools: [], unrand: true } }));
}
const brands = ["SPWPN_FLAMING", "SPWPN_FREEZING", "SPWPN_VENOM", "SPWPN_VAMPIRISM", "SPWPN_PAIN", "SPWPN_HOLY_WRATH", "SPWPN_DISTORTION", "SPWPN_SPECTRAL", undefined];
for (const s of Object.keys(DATA.items.weapons)) for (let i = 0; i < brands.length * 2; i++) {
  weapons.push(it("weapon", s, { uid: 100 + i, quantity: 1, brand: brands[i % brands.length], art: { name: i % 4 ? "of Glory" : "of the Wyrm", props: i % 3 ? {} : { INT: 2, SLAY: 3, SEEINV: 1 }, bools: [], unrand: false } }));
}
for (const w of weapons) {
  const fake = Object.create(Renderer.prototype) as Record<string, unknown>;
  Object.assign(fake, {
    game: { player: { equip: { weapon: w } } }, viewmodel: new THREE.Group(), vmKey: "", vmWeapon: undefined,
    vmPose: { pos: [0, 0, 0], rot: [0, 0, 0] }, vmGlow: { mats: [], meshes: [], colour: 0, base: 0 }, vmAura: {}, armR: {}, armL: {},
  });
  proto.buildViewmodel.call(fake);
  audit(`viewmodel ${w ? `${w.cls}:${w.sub} ${w.art ? `${w.art.name} ${w.brand ?? ""} ${w.uid}` : ""}` : "unarmed"}`, fake.vmWeapon as THREE.Object3D);
}

for (const b of bad) {
  console.log(`DISCONNECTED ${b.name}: ${b.parts} parts in ${b.groups.length} pieces`);
  if (verbose) b.groups.slice(1).forEach((g) => console.log(`    stray: ${g.join("  ")}`));
}
console.log(`\n${checked} models checked, ${bad.length} disconnected`);
