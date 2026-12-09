// Treasure chests: the model, the lid swinging open, and what an enchanted one gives off.
import * as THREE from "three";
import { TILE } from "../constants";
import { type Chest, chestSpot } from "../game/chests";
import { decorMaterial } from "./decor";
import { Kit, type Proto } from "./props";
import type { Vfx } from "./vfx";
import { R, V, pickc, rr } from "./vfxcore";

const W = 0.92, D = 0.5, H = 0.36, HINGE = 0.05;
/** How far back the lid leans when open. */
const OPEN = 1.25;
const RUNES = [0xff70ff, 0x70c8ff, 0xffd860];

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
  for (const x of [-0.33, 0.33]) k.box(0.08, H + 0.01, D + 0.025, band, [x, H / 2, mid]);
  // Covers the bands where they'd show inside.
  k.box(W - 0.09, 0.02, D - 0.09, 0x140c08, [0, H - 0.012, mid]);
  k.box(W + 0.02, 0.045, 0.05, band, [0, H - 0.02, front - 0.015]);
  k.box(0.16, 0.16, 0.035, lock, [0, H - 0.08, front + 0.015]).box(0.03, 0.06, 0.01, 0x201810, [0, H - 0.09, front + 0.035]);
  for (const x of [-1, 1]) k.box(0.03, 0.04, 0.18, band, [x * (W / 2 + 0.02), H * 0.65, mid]);
  const l = new Kit(), r = D / 2;
  const half = (w: number, rad: number, c: number, x: number) => l.add(new THREE.CylinderGeometry(rad, rad, w, 12, 1, false, 0, Math.PI), c, [x, 0.01, r], [0, 0, Math.PI / 2], [0.85, 1, 1]);
  half(W, r, wood, 0);
  // The inside of the lid, seen once it is open.
  l.box(W - 0.02, 0.02, D - 0.02, enchanted ? 0x5a2c90 : 0x4a2c16, [0, 0.005, r]).box(W - 0.14, 0.012, D - 0.14, enchanted ? 0x8a50d0 : 0x6a1c20, [0, -0.008, r]);
  for (const x of [-0.33, 0.33]) half(0.08, r + 0.015, band, x);
  for (const x of [-1, 1]) half(0.05, r + 0.012, band, x * (W / 2 - 0.02));
  l.box(W + 0.02, 0.05, 0.04, band, [0, 0.02, D - 0.005]).box(0.12, 0.1, 0.04, lock, [0, 0.01, D + 0.02]);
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

let wood: THREE.MeshStandardMaterial | undefined;
const protos = new Map<boolean, { base: Proto; lid: Proto }>();

export class ChestView {
  readonly root = new THREE.Group();
  private lid = new THREE.Group();
  private glowMat?: THREE.MeshBasicMaterial;
  /** Seconds since it was opened; undefined while closed. */
  private t?: number;
  private spot: THREE.Vector3;

  constructor(private chest: Chest, floor: (x: number, z: number) => number) {
    let p = protos.get(chest.enchanted);
    if (!p) protos.set(chest.enchanted, (p = build(chest.enchanted)));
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
    this.lid.position.set(0, H, HINGE);
    this.root.add(this.lid);
    const x = (chest.x + 0.5 + chest.dx * 0.5) * TILE, z = (chest.y + 0.5 + chest.dy * 0.5) * TILE;
    this.root.position.set(x - chest.dx * 0.04, floor(x - chest.dx * 0.3, z - chest.dy * 0.3), z - chest.dy * 0.04);
    this.root.scale.setScalar(1.2);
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
      this.lid.rotation.x = -OPEN * (k < 1 ? k * k * (3 - 2 * k) : 1 - Math.max(0, Math.sin((t - 0.38) * 16)) * 0.09 * Math.exp(-(t - 0.38) * 5));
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
