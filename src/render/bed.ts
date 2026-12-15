// How creatures lie when they sleep: on their side, their back or their front, with their legs folded under them, or slumped,
// whichever their body allows. And with their eyes closed.
import * as THREE from "three";
import { TILE } from "../constants";
import type { Monster } from "../game/monster";
import { type Parts, sph } from "./bodykit";

/** "belly": as it stands, but with its legs folded. */
type How = "side" | "back" | "front" | "belly" | "slump" | "none";

/** Seconds it takes to lie down, and to get up. */
const DOWN = 0.9, UP = 0.3;

/** A body that goes along the ground rather than up from it: a beast, not a person. It lies down flat, and falls on its side. */
export function lengthwise(m: Monster, tall: number, long: number): boolean {
  return !/^(humanoid|centaur|naga)/.test(m.def.shape) && long > tall * 0.9;
}

function howOf(m: Monster, P: Parts, tall: number, long: number, wide: number): How {
  // Wings would be in the way, and the broad ones would roll over.
  const person = (): How => P.wings.length ? "front" : P.legs.length === 2 && (wide > 0.42 * tall || m.uid % 3 === 0) ? "back" : "side";
  const s = m.def.shape;
  if (m.avatarOf || m.rooted() || m.def.habitat === "water" || s === "fish") return "none";
  if (/^(blob|orb|snail|fungus|plant)$/.test(s)) return "slump";
  if (/^humanoid/.test(s)) return person();
  // Four legs and a long back: down on its belly, never tipped up on end.
  if (lengthwise(m, tall, long) && !/^(snake|centipede)/.test(s)) return "belly";
  if (/^(naga|snake|centaur)/.test(s)) return "side";
  if (/^(quadruped|arachnid|insect|bat|bird|centipede)/.test(s)) return "belly";
  return P.legs.length > 2 || P.wings.length || tall < long ? "belly" : P.legs.length === 2 ? person() : "slump";
}

/** Between a creature's place and its model. */
export class Bed {
  readonly group = new THREE.Group();
  /** 0: on its feet. 1: lies. */
  k = 0;
  readonly how: How;
  /** How far its side (or back, or front) is from its middle, how high its belly is, and how high it is when it lies. */
  private side: number;
  /** A beast's body, longer than it is tall, and half as wide as it is (see `lengthwise`). */
  readonly long: boolean;
  get flank(): number { return this.side; }
  /** From nose to tail. */
  readonly length: number;
  private belly: number;
  private flat: number;
  private roll: number;
  private yaw?: number;
  private fresh = true;
  private lids?: THREE.Mesh[];

  /** `P.root` has its size but isn't turned yet. */
  constructor(private m: Monster, private P: Parts, private lift: number, private tall: number) {
    const legs = new Set<THREE.Object3D>(P.legs), limbs = new Set<THREE.Object3D>([...P.arms, ...P.wings]), b = new THREE.Box3(), trunk = new THREE.Box3(), upright = new THREE.Box3();
    P.root.updateMatrixWorld(true);
    const visit = (o: THREE.Object3D, leg: boolean) => {
      if (limbs.has(o)) return;
      leg ||= legs.has(o);
      if (o instanceof THREE.Mesh && o.visible) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        b.copy(o.geometry.boundingBox as THREE.Box3).applyMatrix4(o.matrixWorld);
        upright.union(b);
        if (!leg) trunk.union(b);
      }
      for (const c of o.children) visit(c, leg);
    };
    visit(P.root, false);
    if (upright.isEmpty()) upright.set(new THREE.Vector3(-0.2, lift, -0.2), new THREE.Vector3(0.2, lift + 0.4, 0.2));
    if (trunk.isEmpty()) trunk.copy(upright);
    // How far out it reaches below the head: where big ears make the head much the wider, it can't lie on its side without
    // floating on them, so it lies on its back.
    let flank = 0;
    const y1 = upright.min.y + (upright.max.y - upright.min.y) * 0.72, v = new THREE.Vector3();
    const reach = (o: THREE.Object3D) => {
      if (limbs.has(o)) return;
      const pos = o instanceof THREE.Mesh && o.visible ? (o.geometry as THREE.BufferGeometry).attributes.position : undefined;
      if (pos) for (let i = 0; i < pos.count; i++) if (v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).y < y1) flank = Math.max(flank, Math.abs(v.x));
      for (const c of o.children) reach(c);
    };
    reach(P.root);
    const at = new THREE.Vector3(), shoulders = P.arms.length > 1 ? P.arms[1].getWorldPosition(at).x * 2 : 0;
    const how = howOf(m, P, upright.max.y - upright.min.y, upright.max.z - upright.min.z, shoulders);
    this.length = upright.max.z - upright.min.z;
    this.long = lengthwise(m, upright.max.y - upright.min.y, upright.max.z - upright.min.z);
    this.how = how === "side" && flank > 0 && Math.max(upright.max.x, -upright.min.x) > flank * 1.4 ? "back" : how;
    // Whoever has a weapon lies on that side, so that it rests on the floor too.
    this.roll = ((m.inv.weapon || m.uid % 2 ? -1 : 1) * Math.PI) / 2;
    const arm = P.arms[this.roll < 0 ? 1 : 0]?.getWorldPosition(new THREE.Vector3());
    // Cloaks, tails and noses don't keep a body off the floor.
    if (this.how === "back" || this.how === "front") { this.roll = this.how === "back" ? Math.PI / 2 : -Math.PI / 2; this.side = Math.min(this.how === "back" ? upright.max.z : -upright.min.z, tall * 0.15); }
    else this.side = Math.max(this.roll < 0 ? upright.max.x : -upright.min.x, arm ? Math.abs(arm.x) * 0.95 : 0);
    this.belly = Math.max(0, trunk.min.y - lift, m.def.shape === "arachnid" && !/scorpion/.test(m.def.name) ? tall * 0.55 : 0);
    this.flat = this.over ? this.side + Math.min(tall * 0.25, this.how === "back" ? -upright.min.z : upright.max.z) : this.how === "side" ? this.side + (this.roll < 0 ? -upright.min.x : upright.max.x) : this.how === "belly" ? tall - this.belly : this.how === "slump" ? tall * 0.72 : tall;
  }

  /** Falls over backwards or forwards. */
  private get over(): boolean { return this.how === "back" || this.how === "front"; }
  private get ease(): number { return this.k * this.k * (3 - 2 * this.k); }
  /** How high the top of it is above the floor. */
  get top(): number { const k = this.ease; return (this.tall + this.lift) * (1 - k) + this.flat * k; }

  /** For its shadow: from where, in which direction and how far it has lain down. */
  get lain(): { x: number; z: number; k: number; dx: number; dz: number; tall: number } | undefined {
    if ((this.how !== "side" && !this.over) || this.k <= 0) return undefined;
    const p = this.group.position, [x, z] = this.way();
    return { x: p.x, z: p.z, k: Math.sin((this.ease * Math.PI) / 2), dx: x, dz: z, tall: this.tall };
  }

  /** Where its head goes (world x, z). */
  private way(): [number, number] {
    const y = this.P.root.rotation.y, s = Math.sign(this.roll);
    return this.over ? [Math.sin(y) * s, Math.cos(y) * s] : [-Math.cos(y) * s, Math.sin(y) * s];
  }

  /** The way it is turned already, or else the nearest that keeps its head out of the wall. */
  private choose(free: (x: number, z: number) => boolean): number {
    const across = this.how === "side", at = this.P.root.rotation.y, half = (across || this.over ? this.tall / 2 : 0.8) + 0.1, x = this.m.px * TILE, z = this.m.py * TILE;
    let best = at, most = -1;
    for (let i = 0; i < 16; i++) {
      const y = at + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8, dx = across ? Math.cos(y) : Math.sin(y), dz = across ? -Math.sin(y) : Math.cos(y);
      let n = 0;
      for (const s of [-1, -0.6, 0.6, 1]) if (free(x + dx * half * s, z + dz * half * s)) n++;
      if (n > most) { most = n; best = y; }
      if (n === 4) break;
    }
    return best;
  }

  /** On the floor, with its middle where its feet were. */
  private centre(a: number): void {
    const [x, z] = this.way(), s = Math.abs(Math.sin(a));
    this.group.position.set(-x * s * this.tall / 2, this.side * s, -z * s * this.tall / 2);
  }

  private close(shut: boolean): void {
    if (!this.lids) {
      this.lids = [];
      const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>(), eyes: THREE.Object3D[] = [];
      this.P.body.traverse((o) => { if (o.userData.eye) eyes.push(o); });
      for (const o of eyes) {
        const { r, lid } = o.userData.eye as { r: number; lid: THREE.MeshStandardMaterial };
        let m = mats.get(lid);
        if (!m) { m = new THREE.MeshStandardMaterial({ color: lid.color.clone().multiplyScalar(0.72), roughness: 0.8 }); mats.set(lid, m); this.P.mats.push(m); }
        const ball = new THREE.Mesh(sph(r), m);
        o.add(ball);
        this.lids.push(ball);
      }
    }
    for (const l of this.lids) l.visible = shut;
  }

  /** After the limbs have been moved as usual. `free`: whether there is room at a place in the world. */
  update(dt: number, time: number, asleep: boolean, free: (x: number, z: number) => boolean): void {
    const P = this.P, G = this.group, r = P.root.rotation;
    if (this.how === "none") return;
    if (!asleep) this.yaw = undefined;
    else if (this.yaw === undefined) this.yaw = this.choose(free);
    // It was asleep before you came.
    if (this.fresh) { this.fresh = false; if (this.yaw !== undefined) { this.k = 1; r.y = this.yaw; } }
    this.k = Math.max(0, Math.min(1, this.k + (asleep ? dt / DOWN : -dt / UP)));
    if (this.yaw !== undefined) { const d = this.yaw - r.y; r.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 5); }
    const k = this.ease, y = r.y;
    P.root.position.y = this.lift * (1 - k);
    G.position.set(0, 0, 0);
    G.quaternion.identity();
    G.scale.setScalar(1);
    if (this.lids || k > 0) this.close(k > 0.5);
    if (k <= 0) { if (this.over) P.arms.forEach((o) => { o.rotation.y = 0; }); return; }
    const to = (o: THREE.Object3D, x: number, z = o.rotation.z) => { o.rotation.x += (x - o.rotation.x) * k; o.rotation.z += (z - o.rotation.z) * k; };
    const breath = 1 + Math.sin(time * 1.7 + this.m.uid) * 0.012 * k;
    P.wings.forEach((w, i) => to(w, w.rotation.x, (i % 2 ? -1 : 1) * 0.35));
    G.scale.setScalar(breath);
    if (this.how === "side") {
      const a = this.roll * k, under = this.roll < 0 ? 1 : 0;
      G.quaternion.setFromAxisAngle(new THREE.Vector3(Math.sin(y), 0, Math.cos(y)), a);
      this.centre(a);
      // Curled up a little, with the lower arm out in front.
      P.arms.forEach((o, i) => to(o, i % 2 === under ? 1.25 : 0.6, (i % 2 ? 1 : -1) * (i % 2 === under ? 0 : -0.45)));
      if (P.legs.length === 2) P.legs.forEach((o, i) => to(o, i % 2 === under ? 0.3 : 0.75));
    } else if (this.over) {
      const a = this.roll * k;
      G.quaternion.setFromAxisAngle(new THREE.Vector3(Math.cos(y), 0, -Math.sin(y)), a);
      this.centre(a);
      // Arms and legs apart, and what the hand holds flat on the floor.
      P.arms.forEach((o, i) => {
        const s = i % 2 ? 1 : -1;
        o.rotation.y = 0;
        o.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (-s * Math.PI) / 2, s * (this.how === "back" ? 0.5 : 0.8), "ZYX")), k);
      });
      if (P.legs.length === 2) P.legs.forEach((o, i) => to(o, this.how === "back" ? 0.06 : 0, (i % 2 ? 1 : -1) * 0.14));
    } else if (this.how === "belly") {
      G.position.y = -this.belly * 0.95 * k;
      // Forelegs to the front, hind legs to the back. Those of insects bend by themselves.
      if (!/arachnid|insect|centipede/.test(this.m.def.shape)) P.legs.forEach((o) => to(o, o.position.z <= 0 ? 1.4 : -1.4));
    } else G.scale.set(1 + 0.12 * k, (1 - 0.28 * k) * breath, 1 + 0.12 * k);
  }
}
