// Market stalls: a counter under a striped awning, a board that says what is sold, and on it what there is. A closed one is bare and boarded up.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Item } from "../game/items";
import type { ShopType } from "../game/shops";
import { itemMesh } from "./itemmodels";
import { stuff } from "./surface";
import { hash2 } from "./terrain";

/** Upright boards `w` wide, `h` high and `d` thick, each a little different and dark at its edges. */
export function planks(w: number, h: number, d: number): THREE.BufferGeometry {
  const n = Math.max(2, Math.round(w / 0.3)), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const own = 0.8 + 0.3 * hash2(i, 7), b = w / n, g = new THREE.BoxGeometry(b, h, d * (0.86 + 0.14 * hash2(i, 3)), 4, 1, 1), p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) c.fill(own * (Math.abs(p.getX(v)) > b * 0.45 ? 0.3 : 1) * (p.getY(v) > 0 ? 1 : 0.7), v * 3, v * 3 + 3);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    parts.push(g.translate(-w / 2 + b * (i + 0.5), 0, 0));
  }
  return mergeGeometries(parts)!;
}

/** The cloth of each trade, and what its board says. */
const TRADES: Record<ShopType, [number, string]> = {
  weapon: [0xb03a2c, "WEAPONS"], "antique weapon": [0x7c3428, "OLD WEAPONS"], armour: [0x3a62a8, "ARMOUR"], "antique armour": [0x34506e, "OLD ARMOUR"], antiques: [0x7a5a34, "ANTIQUES"],
  jewellery: [0x8a3a96, "JEWELLERY"], book: [0x2e7058, "BOOKS"], distillery: [0x3f9a4a, "POTIONS"], scroll: [0xc08a2c, "SCROLLS"], general: [0xc8642a, "GENERAL STORE"],
};
const CREAM = 0xd8c8a4, WOOD = 0x8a5a2a, DARK = 0x5a3618;
/** Height of the counter and where it stands; the customer is at +z. */
const TOP = 0.92, FRONT = 0.7, DEEP = 0.46;
/** Too long to lie on a counter in numbers: these hang on the wall behind it first. */
const LONG = new Set<Item["cls"]>(["weapon", "staff", "armour"]);

function board(text: string): THREE.CanvasTexture {
  const c = document.createElement("canvas"), x = c.getContext("2d")!;
  c.width = 512;
  c.height = 96;
  x.fillStyle = "#6a4422";
  x.fillRect(0, 0, 512, 96);
  x.fillStyle = "#4c2e14";
  for (const y of [0, 46, 90]) x.fillRect(0, y, 512, 6);
  x.font = "bold 66px Georgia, serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillStyle = "#2a1608";
  x.fillText(text, 258, 53, 480);
  x.fillStyle = "#f4dc9c";
  x.fillText(text, 256, 50, 480);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Stall {
  readonly group = new THREE.Group();
  /** Where its lantern hangs, if it is open. */
  readonly lamp = new THREE.Vector3(0.78, 1.72, 1.02);
  private goods = new THREE.Group();
  private shown = "";
  private kept: { dispose(): void }[] = [];

  constructor(type: ShopType, readonly open: boolean, seed: number) {
    const [colour, word] = TRADES[type] ?? TRADES.general, keep = <T extends { dispose(): void }>(x: T): T => { this.kept.push(x); return x; };
    const faded = (c: number) => (open ? c : new THREE.Color(c).lerp(new THREE.Color(0x5a5248), 0.6).getHex());
    const boards = keep(stuff("wood", faded(WOOD), { vertexColors: true })), wood = keep(stuff("wood", faded(DARK))), cloth = keep(stuff("cloth", faded(new THREE.Color(colour).multiplyScalar(0.72).getHex()), { side: THREE.DoubleSide })), pale = keep(stuff("cloth", faded(CREAM), { side: THREE.DoubleSide }));
    const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = this.group): THREE.Mesh => { const o = new THREE.Mesh(keep(g), m); o.position.set(x, y, z); to.add(o); return o; };
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

    // Counter, half walls at the sides, and shelves behind.
    put(planks(1.84, TOP - 0.06, DEEP - 0.1), boards, 0, (TOP - 0.06) / 2, FRONT);
    put(box(1.98, 0.08, DEEP + 0.06), wood, 0, TOP - 0.04, FRONT);
    put(box(1.98, 0.07, 0.06), wood, 0, 0.1, FRONT + DEEP / 2 - 0.03);
    for (const s of [-1, 1]) put(planks(1.36, 0.8, 0.06), boards, s * 0.93, 0.4, -0.2).rotation.y = Math.PI / 2;
    put(planks(1.86, 2.1, 0.06), boards, 0, 1.05, -0.93);
    for (const y of [1.12, 1.66]) put(box(1.8, 0.05, 0.26), wood, 0, y, -0.78);
    for (const s of [-1, 1]) {
      put(box(0.09, 2.5, 0.09), wood, s * 0.94, 1.25, -0.9);
      put(box(0.09, open || s < 0 ? 2.12 : 1.75, 0.09), wood, s * 0.94, (open || s < 0 ? 2.12 : 1.75) / 2, 0.88);
    }

    // The awning: strips of two colours from the back down to the front, with a scalloped edge. On a closed stall it hangs down on one side.
    const roof = new THREE.Group(), N = 9, w = 2.16 / N, run = 2.26, drop = 0.42, len = Math.hypot(run, drop), tilt = Math.atan2(drop, run), cut = open ? 99 : Math.floor(hash2(seed, 3) * 3) + 3, strips: [THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], []];
    for (let i = 0; i < N; i++) {
      if (i === cut) continue;
      const x = -1.08 + w * (i + 0.5), to = strips[i % 2], lap = new THREE.CylinderGeometry(w / 2, w / 2, 0.02, 10, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.9, 1);
      to.push(box(w, 0.025, len).rotateX(tilt).translate(x, 2.5 - drop / 2, 0.14), box(w, 0.1, 0.02).translate(x, 2.04, 1.27), lap.rotateZ(Math.PI).translate(x, 1.995, 1.27));
    }
    for (const [i, m] of [cloth, pale].entries()) put(mergeGeometries(strips[i].map((g) => g.toNonIndexed()))!, m, 0, 0, 0, roof);
    put(box(2.1, 0.07, 0.07), wood, 0, 2.07, 1.2, roof);
    put(box(2.1, 0.07, 0.07), wood, 0, 2.46, -0.94, roof);
    if (!open) { roof.rotation.z = -0.13; roof.position.set(0, -0.12, 0); }
    this.group.add(roof);

    // What it says over the counter.
    const sign = keep(new THREE.MeshStandardMaterial({ map: keep(board(open ? word : "CLOSED")), roughness: 0.9 })), plain = wood, face = put(box(open ? 1.5 : 1.1, open ? 0.28 : 0.24, 0.05), plain, 0, open ? 2.3 : 1.2, open ? 1.3 : 1.02);
    face.material = [plain, plain, plain, plain, sign, plain] as unknown as THREE.Material;
    if (open) {
      for (const s of [-1, 1]) put(box(0.04, 0.2, 0.04), wood, s * 0.6, 2.12, 1.28);
      // A runner of the same cloth, and a lantern.
      put(box(1.5, 0.02, DEEP + 0.1), cloth, 0, TOP + 0.01, FRONT);
      put(box(1.5, 0.22, 0.015), cloth, 0, TOP - 0.1, FRONT + DEEP / 2 + 0.05);
      put(box(1.5, 0.03, 0.018), pale, 0, TOP - 0.17, FRONT + DEEP / 2 + 0.052);
      const iron = keep(stuff("metal", 0x3a3630)), glass = keep(new THREE.MeshBasicMaterial({ color: 0xffc868 })), L = this.lamp;
      put(box(0.015, 0.2, 0.015), iron, L.x, L.y + 0.22, L.z);
      put(new THREE.ConeGeometry(0.1, 0.08, 6), iron, L.x, L.y + 0.12, L.z);
      put(new THREE.CylinderGeometry(0.065, 0.055, 0.15, 6), glass, L.x, L.y, L.z);
      put(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 6), iron, L.x, L.y - 0.085, L.z);
    } else {
      // Boards nailed across, and an empty crate.
      const plank = keep(stuff("wood", faded(WOOD)));
      face.rotation.z = -0.06;
      for (const s of [-1, 1]) { const b = put(box(2.1, 0.15, 0.04), plank, 0, 1.22 + s * 0.04, 0.95 + s * 0.02); b.rotation.z = s * 0.36; }
      const crate = put(planks(0.5, 0.4, 0.4), boards, -0.4, TOP + 0.2, FRONT - 0.02);
      crate.rotation.set(0, 0.5, 0);
    }
    this.group.add(this.goods);
  }

  /** Puts out what is there now; does nothing if it is the same as before. */
  show(items: Item[]): void {
    const key = items.map((i) => `${i.uid}.${i.quantity}`).join();
    if (!this.open || key === this.shown) return;
    this.shown = key;
    this.clear();
    // Long things hang on the wall, as far as there is room; the rest lies on the counter, and what doesn't fit there stands on the shelves.
    const hung = items.filter((i) => LONG.has(i.cls)).slice(0, items.some((i) => !LONG.has(i.cls)) ? 4 : 3), rest = items.filter((i) => !hung.includes(i)), table = rest.slice(0, 5), shelf = rest.slice(5);
    const fit = (it: Item, w: number, h: number, d: number): { o: THREE.Group; size: THREE.Vector3 } => {
      const o = new THREE.Group(), m = itemMesh(it), b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3());
      // Long things lie along the counter.
      if (s.z > s.x) { m.rotation.y = Math.PI / 2; b.setFromObject(m); b.getSize(s); }
      const k = Math.min(1.25, w / Math.max(0.01, s.x), h / Math.max(0.01, s.y), d / Math.max(0.01, s.z)), c = b.getCenter(new THREE.Vector3());
      m.position.sub(new THREE.Vector3(c.x, b.min.y, c.z));
      o.add(m);
      o.scale.setScalar(k);
      this.goods.add(o);
      return { o, size: s.multiplyScalar(k) };
    };
    table.forEach((it, i) => {
      const step = 1.5 / table.length, { o } = fit(it, Math.min(0.8, step * (LONG.has(it.cls) ? 1.25 : 0.92)), 0.42, DEEP * 0.95);
      o.position.set(-0.75 + step * (i + 0.5), TOP + 0.022, FRONT + (i % 2 ? 0.03 : -0.02));
      o.rotation.y = (hash2(it.uid, 5) - 0.5) * 0.35;
    });
    shelf.forEach((it, i) => fit(it, 0.4, 0.4, 0.24).o.position.set((i % 2 ? 1 : -1) * 0.62, i < 2 ? 1.145 : 1.685, -0.78));
    hung.forEach((it, i) => {
      // Turned up against the boards, beside whoever stands there.
      const { o, size } = fit(it, 0.95, 9, 0.5), side = i % 2 ? 1 : -1, flat = size.y < size.z || it.cls !== "armour";
      if (it.cls === "armour") { o.scale.multiplyScalar(Math.min(1, 0.52 / Math.max(size.x, size.y))); o.position.set(side * 0.6, i < 2 ? 1.145 : 1.685, -0.76); return; }
      if (flat) o.rotation.set(Math.PI / 2, 0, 0);
      const turn = new THREE.Group();
      turn.add(o);
      turn.rotation.z = side * (i < 2 ? 1.25 : 0.9);
      turn.position.set(side * (i < 2 ? 0.66 : 0.36), i < 2 ? 1.5 : 1.8, -0.62);
      this.goods.add(turn);
    });
  }

  private clear(): void {
    this.goods.traverse((x) => {
      (x.userData.release as (() => void) | undefined)?.();
      if (!(x instanceof THREE.Mesh)) return;
      if (!x.geometry.userData.shared) x.geometry.dispose();
      for (const m of [x.material as THREE.Material | THREE.Material[]].flat()) m.dispose();
    });
    this.goods.clear();
  }

  dispose(): void {
    this.clear();
    for (const k of this.kept) k.dispose();
  }
}
