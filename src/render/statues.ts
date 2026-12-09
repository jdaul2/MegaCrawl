// Statues: the same figures that walk the dungeon, carved in stone and standing on a plinth. Each design is made once, as a
// single shape that any number of statues share.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Item } from "../game/items";
import { Kit } from "./bodykit";
import { type Figure, figure } from "./humanoids";
import { sculpt } from "./sculpt";
import { surface } from "./surface";

const held = (sub: string): Item => ({ uid: -1, cls: "weapon", sub, quantity: 1, plus: 0 }) as Item;
const DESIGNS: [Figure, Item?][] = [
  [{ dress: "armour", hat: "helmet", bulk: 1.2, hands: 1.7, fore: 1.4, chest: 1.3, cape: 0x707070, feet: 1.5 }, held("WPN_GREAT_SWORD")],
  [{ dress: "robe", hat: "hood", skin: 0x909090, bulk: 1.1, hands: 1.8, beard: 0xb0b0b0, stoop: 0.12 }, held("WPN_QUARTERSTAFF")],
  [{ dress: "bare", stone: true, face: "dragon", horns: "curled", wings: "bat", tail: "devil", claws: true, bulk: 1.35, hands: 1.9, fore: 1.4, stoop: 0.3, span: 0.8 }],
];
export const STATUES = DESIGNS.length;

const made: ({ geo?: THREE.BufferGeometry; waiting: ((g: THREE.BufferGeometry) => void)[] } | undefined)[] = [];

/** Calls back with the shape of design `n`, 2 high and facing -z, as soon as it is there. It is shared: don't dispose of it. */
export function statue(n: number, then: (g: THREE.BufferGeometry) => void): void {
  let e = made[n];
  if (e) { if (e.geo) then(e.geo); else e.waiting.push(then); return; }
  const mine = made[n] = e = { waiting: [then] } as NonNullable<(typeof made)[number]>;
  const k = new Kit(0x8c8c8c), [f, w] = DESIGNS[n], P = figure(k, f, w);
  sculpt(P, () => {
    mine.geo = cast(P.root);
    for (const m of P.mats) m.dispose();
    for (const t of mine.waiting.splice(0)) t(mine.geo);
  });
}

/** Everything in `root` as one shape in shades of grey. */
function cast(root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const back = root.matrixWorld.clone().invert(), parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh, mat = m.material as THREE.MeshStandardMaterial;
    if (!m.isMesh || !m.visible || !mat.isMeshStandardMaterial || (mat.transparent && mat.opacity < 0.9)) return;
    const from = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), g = new THREE.BufferGeometry(), at = back.clone().multiply(m.matrixWorld), n = from.attributes.position.count;
    for (const a of ["position", "normal"]) g.setAttribute(a, from.attributes[a].clone());
    g.applyMatrix4(at);
    const own = from.attributes.rest !== undefined, l = 0.62 + 0.45 * Math.sqrt(0.3 * mat.color.r + 0.6 * mat.color.g + 0.1 * mat.color.b);
    g.setAttribute("rest", own ? from.attributes.rest.clone() : g.attributes.position.clone());
    g.setAttribute("restN", own ? from.attributes.restN.clone() : g.attributes.normal.clone());
    g.setAttribute("occ", own ? from.attributes.occ.clone() : new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [0, 0.6, 0.4][i % 3]), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(l), 3));
    // Mirrored parts are inside out.
    if (at.determinant() < 0) for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) for (let i = 0; i < n; i += 3) for (let c = 0; c < 3; c++) { const x = a.getComponent(i + 1, c); a.setComponent(i + 1, c, a.getComponent(i + 2, c)); a.setComponent(i + 2, c, x); }
    parts.push(g);
    from.dispose();
  });
  const all = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  all.computeBoundingBox();
  const b = all.boundingBox!, s = 2 / Math.max(1.2, Math.min(b.max.y, 2.4) - b.min.y);
  all.translate(0, -b.min.y, 0).scale(s, s, s);
  all.computeBoundingSphere();
  return all;
}

export const statueMaterial = (): THREE.MeshStandardMaterial => surface(new THREE.MeshStandardMaterial({ color: 0x9a9ca4, vertexColors: true, roughness: 1, side: THREE.DoubleSide }), "bone");
