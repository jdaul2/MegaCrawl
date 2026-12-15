// Treasure chests: the model, the lid swinging open, and what an enchanted one gives off.
import * as THREE from "three";
import { TILE } from "../constants";
import { type Chest, chestSpot } from "../game/chests";
import { decorMaterial } from "./decor";
import { Kit, type Proto } from "./props";
import type { Vfx } from "./vfx";
import { R, V, pickc, rr } from "./vfxcore";

const W = 0.92, D = 0.5, H = 0.36, HINGE = 0.05;
/** How far back the lid leans when open; a grand one's is deeper, and leans less. */
const OPEN = 1.25, GRAND_OPEN = 1.1;
/** How far from the wall each stands, so that its open lid doesn't go into it. */
const CLEAR = { plain: 0.13, enchanted: 0.19, grand: 0.27 };
const RUNES = [0xff70ff, 0x70c8ff, 0xffd860];

/** The inside of a chest, from its bottom up to just below the rim: lined all round, so that no light shows between the planks. */
function hollow(k: Kit, from: number, to: number, side: number, floor: number): void {
  const mid = HINGE + D / 2, h = to - from, y = (from + to) / 2, w = W - 0.08, d = D - 0.08, t = 0.006;
  for (const s of [-1, 1]) k.box(w, h, t, side, [0, y, mid + s * (d / 2 - t / 2)]).box(t, h, d - 2 * t, side, [s * (w / 2 - t / 2), y, mid]);
  k.box(w, 0.01, d, floor, [0, from + 0.03, mid]);
}

function build(enchanted: boolean): { base: Proto; lid: Proto } {
  const wood = enchanted ? 0x3a2468 : 0x7a4a24, dark = enchanted ? 0x241444 : 0x5a3418, band = enchanted ? 0xe0b040 : 0x50545c, lock = 0xe8b830;
  const k = new Kit(), mid = HINGE + D / 2, front = HINGE + D;
  // Planks on a frame, hollow inside.
  for (let i = 0; i < 3; i++) {
    const y = 0.05 + (H - 0.05) * ((i + 0.5) / 3), h = (H - 0.05) / 3 - 0.008;
    k.box(W, h, 0.04, i % 2 ? dark : wood, [0, y, front - 0.02]).box(W, h, 0.04, i % 2 ? dark : wood, [0, y, HINGE + 0.02]);
    for (const x of [-1, 1]) k.box(0.04, h, D - 0.08, i % 2 ? wood : dark, [x * (W / 2 - 0.02), y, mid]);
  }
  k.box(W, 0.05, D, dark, [0, 0.025, mid]);
  for (const x of [-1, 1]) for (const z of [HINGE + 0.03, front - 0.03]) k.box(0.1, 0.06, 0.1, band, [x * (W / 2 - 0.03), 0.03, z]);
  for (const x of [-0.33, 0.33]) for (const z of [HINGE, front]) k.box(0.08, H - 0.004, 0.025, band, [x, H / 2 - 0.002, z]);
  hollow(k, 0.05, H - 0.006, 0x1c110a, 0x140c08);
  k.box(W + 0.02, 0.045, 0.05, band, [0, H - 0.0225, front - 0.015]);
  k.box(0.16, 0.16, 0.035, lock, [0, H - 0.08, front + 0.015]).box(0.03, 0.06, 0.01, 0x201810, [0, H - 0.09, front + 0.035]);
  for (const x of [-1, 1]) k.box(0.03, 0.04, 0.18, band, [x * (W / 2 + 0.02), H * 0.65, mid]);
  const l = new Kit(), r = D / 2;
  const half = (w: number, rad: number, c: number, x: number) => l.add(new THREE.CylinderGeometry(rad, rad, w, 12, 1, false, 0, Math.PI), c, [x, 0.01, r], [0, 0, Math.PI / 2], [0.85, 1, 1]);
  half(W, r, wood, 0);
  // The inside of the lid, seen once it is open.
  l.box(W - 0.02, 0.02, D - 0.05, enchanted ? 0x5a2c90 : 0x4a2c16, [0, 0.013, r - 0.012]).box(W - 0.14, 0.012, D - 0.16, enchanted ? 0x8a50d0 : 0x6a1c20, [0, 0.001, r - 0.012]);
  for (const x of [-0.33, 0.33]) half(0.08, r + 0.015, band, x);
  for (const x of [-1, 1]) half(0.05, r + 0.012, band, x * (W / 2 - 0.02));
  l.box(W + 0.02, 0.05, 0.04, band, [0, 0.026, D - 0.005]).box(0.12, 0.1, 0.04, lock, [0, 0.012, D + 0.024]);
  if (enchanted) {
    // Runes along the front and gems on the lid.
    [-0.2, -0.11, 0.2, 0.11].forEach((x, i) => {
      k.box(0.018, 0.12, 0.012, RUNES[i % 3], [x, H * 0.45, front + 0.006], [0, 0, i % 2 ? 0.5 : -0.35], true);
      k.box(0.05, 0.018, 0.012, RUNES[i % 3], [x, H * 0.45 + (i % 2 ? 0.03 : -0.02), front + 0.007], [0, 0, i % 2 ? -0.4 : 0.6], true);
    });
    l.add(new THREE.OctahedronGeometry(0.055), RUNES[0], [0, r * 0.85 + 0.03, r], [0, 0.5, 0], [1, 1, 1], true);
    for (const x of [-0.33, 0.33]) l.add(new THREE.OctahedronGeometry(0.04), RUNES[1], [x, r * 0.62, r + 0.2], [0.6, 0, 0], [1, 1, 1], true);
  }
  return { base: k.done(), lid: l.done() };
}

/** How high the body of a grand chest stands on its feet, and how high its lid is hung. */
const FOOT = 0.07, GH = 0.4, GTOP = FOOT + GH;

/** A grand treasure chest: black-brown wood under heavy gilt, on four ball feet, a round lid, and a great lock plate on the front. */
function buildGrand(): { base: Proto; lid: Proto } {
  const wood = 0x3a2214, dark = 0x22120a, gold = 0xc08a2a, deep = 0x6e4814, hole = 0x0c0806, ruby = 0xe02030;
  const k = new Kit(), mid = HINGE + D / 2, front = HINGE + D, back = HINGE;
  const stud = (p: [number, number, number], face: "z" | "x", s = 1) => k.add(new THREE.SphereGeometry(0.017 * s, 6, 4), gold, p, face === "z" ? [0, 0, 0] : [0, Math.PI / 2, 0], [1, 1, 0.6]);
  // Planks on a frame, hollow inside, on a heavy plinth.
  for (let i = 0; i < 3; i++) {
    const y = FOOT + 0.05 + (GH - 0.05) * ((i + 0.5) / 3), h = (GH - 0.05) / 3 - 0.008;
    k.box(W, h, 0.04, i % 2 ? dark : wood, [0, y, front - 0.02]).box(W, h, 0.04, i % 2 ? dark : wood, [0, y, back + 0.02]);
    for (const x of [-1, 1]) k.box(0.04, h, D - 0.08, i % 2 ? wood : dark, [x * (W / 2 - 0.02), y, mid]);
  }
  k.box(W + 0.05, 0.06, D + 0.05, dark, [0, FOOT + 0.03, mid]);
  k.box(W + 0.07, 0.022, D + 0.07, deep, [0, FOOT + 0.06, mid]);
  // Ball feet in gilt cups.
  for (const x of [-1, 1]) for (const z of [back + 0.05, front - 0.05]) {
    k.add(new THREE.IcosahedronGeometry(0.048, 1), deep, [x * (W / 2 - 0.05), 0.042, z]);
    k.cyl(0.06, 0.04, 0.035, gold, [x * (W / 2 - 0.05), FOOT - 0.005, z], undefined, 8);
  }
  // Broad gilt bands over the front, top and back, studded down the front.
  for (const x of [-0.3, 0.3]) {
    for (const z of [back, front]) {
      k.box(0.085, GH - 0.05, 0.03, gold, [x, FOOT + GH / 2 - 0.02, z]);
      k.box(0.12, 0.024, 0.038, deep, [x, FOOT + 0.082, z]);
    }
    for (let i = 0; i < 4; i++) stud([x, FOOT + 0.13 + i * 0.075, front + 0.017], "z");
  }
  // Gilt corner pieces, an angle up each corner with a cap top and bottom, and studs.
  for (const x of [-1, 1]) for (const z of [back, front]) {
    const sz = z === front ? 1 : -1, cx = x * (W / 2 + 0.004), cz = z + sz * 0.004;
    k.box(0.086, GH - 0.06, 0.016, gold, [x * (W / 2 - 0.032), FOOT + GH / 2 - 0.015, cz]);
    k.box(0.016, GH - 0.06, 0.08, gold, [cx, FOOT + GH / 2 - 0.015, z - sz * 0.035]);
    for (const y of [FOOT + 0.1, FOOT + GH - 0.076]) {
      k.box(0.122, 0.05, 0.02, deep, [x * (W / 2 - 0.044), y, cz + sz * 0.004]);
      k.box(0.02, 0.05, 0.11, deep, [cx + x * 0.004, y, z - sz * 0.05]);
    }
    for (let i = 0; i < 3; i++) { const y = FOOT + 0.16 + i * 0.07; stud([x * (W / 2 - 0.035), y, cz + sz * 0.01], "z"); stud([cx + x * 0.01, y, z - sz * 0.035], "x"); }
  }
  // The rim, gilt all round.
  k.box(W + 0.04, 0.045, 0.05, gold, [0, GTOP - 0.0225, front - 0.007]).box(W + 0.04, 0.045, 0.05, gold, [0, GTOP - 0.0225, back + 0.007]);
  for (const x of [-1, 1]) k.box(0.05, 0.045, D - 0.06, gold, [x * (W / 2 - 0.005), GTOP - 0.0225, mid]);
  hollow(k, FOOT + 0.07, GTOP - 0.05, 0x4a0e18, 0x22120a);
  // The lock plate: a gilt shield with an arched top, a raised edge, studs, and a great keyhole.
  const ly = FOOT + 0.17, lz = front + 0.02, top = ly + 0.08;
  k.box(0.26, 0.17, 0.03, deep, [0, ly - 0.005, lz]);
  k.box(0.23, 0.15, 0.036, gold, [0, ly + 0.005, lz + 0.004]);
  k.add(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 12, 1, false, 0, Math.PI), deep, [0, top, lz], [-Math.PI / 2, -Math.PI / 2, 0], [0.75, 1, 1]);
  k.add(new THREE.CylinderGeometry(0.115, 0.115, 0.036, 12, 1, false, 0, Math.PI), gold, [0, top - 0.0005, lz + 0.004], [-Math.PI / 2, -Math.PI / 2, 0], [0.73, 1, 1]);
  for (const [x, y] of [[-0.09, -0.045], [0.09, -0.045], [-0.085, 0.07], [0.085, 0.07]]) stud([x, ly + y, lz + 0.024], "z", 1.1);
  k.cyl(0.03, 0.03, 0.01, hole, [0, ly + 0.045, lz + 0.019], [Math.PI / 2, 0, 0], 10);
  k.add(new THREE.CylinderGeometry(0.012, 0.024, 0.05, 4), hole, [0, ly + 0.006, lz + 0.021], [0, Math.PI / 4, 0], [1, 1, 1]);
  k.add(new THREE.TorusGeometry(0.037, 0.007, 4, 14), deep, [0, ly + 0.045, lz + 0.024]);
  k.add(new THREE.OctahedronGeometry(0.022), ruby, [0, ly - 0.043, lz + 0.026], [0, 0, 0], [1, 1, 0.6], true);
  // Heavy ring handles at the ends.
  for (const x of [-1, 1]) {
    k.box(0.03, 0.075, 0.11, gold, [x * (W / 2 + 0.015), FOOT + GH * 0.6 + 0.062, mid]);
    k.add(new THREE.TorusGeometry(0.07, 0.013, 5, 14), deep, [x * (W / 2 + 0.035), FOOT + GH * 0.6, mid], [0, Math.PI / 2, 0], [1, 1, 1]);
  }
  // The lid: a full round dome under gilt bands, studded along them, a jewelled boss on top and a hasp hanging over the plate.
  const l = new Kit(), r = D / 2;
  const half = (w: number, rad: number, c: number, x: number) => l.add(new THREE.CylinderGeometry(rad, rad, w, 14, 1, false, 0, Math.PI), c, [x, 0.01, r], [0, 0, Math.PI / 2]);
  half(W, r, wood, 0);
  half(W - 0.16, r + 0.004, dark, 0);
  l.box(W - 0.03, 0.02, D - 0.06, 0x3a1c10, [0, 0.015, r]).box(W - 0.14, 0.012, D - 0.16, 0x701420, [0, 0.003, r]);
  for (const x of [-0.3, 0.3]) {
    half(0.1, r + 0.016, gold, x);
    half(0.12, r + 0.006, deep, x);
    for (let i = 1; i < 6; i++) { const t = (i / 6) * Math.PI, rr = r + 0.022; l.add(new THREE.SphereGeometry(0.017, 6, 4), gold, [x, 0.01 + Math.sin(t) * rr, r + Math.cos(t) * rr]); }
  }
  for (const x of [-1, 1]) { half(0.06, r + 0.012, gold, x * (W / 2 - 0.024)); half(0.022, r + 0.02, deep, x * (W / 2 + 0.004)); }
  l.box(W + 0.044, 0.046, 0.05, gold, [0, 0.026, D - 0.003]).box(W + 0.044, 0.046, 0.05, gold, [0, 0.026, 0.003]);
  // The boss and its stone.
  l.cyl(0.07, 0.085, 0.03, deep, [0, r + 0.02, r], undefined, 8).cyl(0.05, 0.065, 0.03, gold, [0, r + 0.045, r], undefined, 8);
  l.add(new THREE.OctahedronGeometry(0.04), ruby, [0, r + 0.075, r], [0, Math.PI / 4, 0], [1, 0.7, 1], true);
  // The hasp.
  l.box(0.1, 0.034, 0.05, deep, [0, 0.026, D + 0.044]).box(0.075, 0.12, 0.016, gold, [0, -0.036, D + 0.06]).box(0.05, 0.02, 0.02, deep, [0, -0.085, D + 0.062]);
  return { base: k.done(), lid: l.done() };
}

let wood: THREE.MeshStandardMaterial | undefined;
type Look = "plain" | "enchanted" | "grand";
const protos = new Map<Look, { base: Proto; lid: Proto }>();

export class ChestView {
  readonly root = new THREE.Group();
  private lid = new THREE.Group();
  private glowMat?: THREE.MeshBasicMaterial;
  /** Seconds since it was opened; undefined while closed. */
  private t?: number;
  private spot: THREE.Vector3;

  constructor(private chest: Chest, floor: (x: number, z: number) => number) {
    const look: Look = chest.grand ? "grand" : chest.enchanted ? "enchanted" : "plain";
    let p = protos.get(look);
    if (!p) protos.set(look, (p = look === "grand" ? buildGrand() : build(chest.enchanted)));
    const solid = (wood ??= decorMaterial()), glow = (this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true }));
    const part = (o: THREE.Group, q: Proto) => {
      for (const [geo, mat] of [[q.solid, solid], [q.glow, glow]] as const) {
        if (!geo) continue;
        geo.userData.shared = true;
        o.add(new THREE.Mesh(geo, mat));
      }
    };
    part(this.root, p.base);
    part(this.lid, p.lid);
    this.lid.position.set(0, chest.grand ? GTOP : H, HINGE);
    this.root.add(this.lid);
    const x = (chest.x + 0.5 + chest.dx * 0.5) * TILE, z = (chest.y + 0.5 + chest.dy * 0.5) * TILE;
    this.root.position.set(x - chest.dx * CLEAR[look], floor(x - chest.dx * 0.3, z - chest.dy * 0.3), z - chest.dy * CLEAR[look]);
    // A grand one is a good deal bigger.
    this.root.scale.setScalar(chest.grand ? 1.2 * 1.3 : 1.2);
    this.root.rotation.y = Math.atan2(-chest.dx, -chest.dy);
    const [sx, sy] = chestSpot(chest);
    this.spot = V(sx * TILE, 0, sy * TILE);
    if (chest.open) this.t = 9;
  }

  opened(vfx: Vfx): void {
    this.t = 0;
    const c = this.spot.clone().setY(H), out = V(-this.chest.dx, 0.9, -this.chest.dy).normalize();
    if (!this.chest.enchanted) {
      vfx.after(0.15, () => {
        vfx.spray(c, { cols: [0xa09070, 0x80705a], n: 14, speed: [0.3, 1.2], life: [0.6, 1.2], size: [0.15, 0.3], grow: 2, norm: true, alpha: 0.35, drag: 2, spread: 0.3 });
        vfx.spray(c, { cols: [0xffd860, 0xfff0b0], n: 26, speed: [0.6, 2], life: [0.5, 1], size: [0.02, 0.05], dir: out, cone: 0.5, grav: 1.5 });
        vfx.light(c, 0xffc860, 3, 5, 0.6);
        // A grand one shines with what is inside it.
        if (!this.chest.grand) return;
        vfx.spray(c.clone().setY(GTOP), { cols: [0xffd860, 0xfff0b0, 0xffb030], n: 60, speed: [0.8, 2.8], life: [0.6, 1.4], size: [0.03, 0.07], dir: out, cone: 0.6, grav: 1.8 });
        vfx.light(c, 0xffd070, 7, 8, 1.2);
      });
      return;
    }
    // The seals give way one by one, and then it opens.
    for (let i = 0; i < 4; i++) vfx.after(i * 0.1, () => {
      vfx.implode(c, [...RUNES, 0xffffff], 14, 0.9, 0.25, 0.05);
      vfx.ring(V(c.x, 0.05, c.z), RUNES[i % 3], 0.2, 0.8 + i * 0.35, 0.4);
    });
    vfx.after(0.45, () => {
      const f = V(c.x, 0.05, c.z);
      vfx.pillar(f, 0xffe890, 0.5, 5, 2.2, 0.6);
      vfx.pillar(f, 0xff80ff, 0.85, 4, 1.6, 0.3);
      vfx.flare(c, 0xfff0c0, 3, 0.6);
      vfx.ring(f, 0xffd860, 0.2, 4, 0.8);
      vfx.ring(f, 0xff70ff, 0.2, 2.8, 0.8, 0.8, true, 0.12);
      vfx.spray(c, { cols: [...RUNES, 0xffffff], n: 150, speed: [1, 4.5], life: [0.7, 1.9], size: [0.03, 0.09], dir: out, cone: 0.7, grav: 1.6, drag: 0.8 });
      vfx.light(c, 0xffd890, 12, 14, 1.8);
      if (this.chest.theirs) return;
      vfx.screenFlash(0xffe8a0, 0.25, 0.7);
      vfx.jolt(0.04);
    });
  }

  update(dt: number, time: number, vfx: Vfx): void {
    if (this.chest.open && this.t === undefined) this.opened(vfx);
    const magic = this.chest.enchanted;
    if (this.t !== undefined) {
      this.t += dt;
      const t = this.t - (magic ? 0.45 : 0), k = Math.min(1, Math.max(0, t / 0.38));
      // Thrown open, and it bounces off the wall once.
      this.lid.rotation.x = -(this.chest.grand ? GRAND_OPEN : OPEN) * (k < 1 ? k * k * (3 - 2 * k) : 1 - Math.max(0, Math.sin((t - 0.38) * 16)) * 0.09 * Math.exp(-(t - 0.38) * 5));
      if (magic && t < 0) this.lid.rotation.x = -0.05 * R();
    }
    if (!magic) return;
    const lit = this.t === undefined ? 1 : Math.max(0.12, 1 - Math.max(0, this.t - 1) * 0.6);
    this.glowMat!.color.setScalar(lit * (0.75 + 0.25 * Math.sin(time * 3)));
    if (this.t !== undefined && this.t > 2.5) return;
    const near = this.root.position.distanceToSquared(vfx.camera.position);
    if (near > 200) return;
    for (let n = Math.floor(16 * dt + R()); n > 0; n--) {
      const a = rr(0, Math.PI * 2), r = rr(0.35, 0.6);
      vfx.emit({ p: V(this.spot.x + Math.cos(a) * r, rr(0.05, 0.4), this.spot.z + Math.sin(a) * r), v: V(0, rr(0.25, 0.6), 0), life: rr(0.8, 1.6), size: rr(0.03, 0.06), size1: 0.005, colour: pickc([...RUNES, 0xffffff]), swirl: { cx: this.spot.x, cz: this.spot.z, w: 1.6 } });
    }
    if (R() < dt * 1.6) vfx.emit({ p: this.spot.clone().setY(0.4), life: 1.4, size: 1.7, size1: 2.1, colour: 0xa050ff, alpha: 0.22 });
    if (R() < dt * 0.5) vfx.ring(this.spot.clone().setY(0.05), pickc(RUNES), 0.3, 1.1, 1.2, 0.5);
  }

  dispose(): void {
    this.glowMat?.dispose();
  }
}
