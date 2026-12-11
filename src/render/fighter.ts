// How others fight: their hands and weapons follow the same strokes as yours do in first person (see swing.ts), and the arms
// bend to keep up. Works for every body whose arms hang from its shoulders.
import * as THREE from "three";
import type { Item } from "../game/items";
import type { Monster } from "../game/monster";
import type { Parts } from "./bodykit";
import { Arm, PUNCH_SECONDS, type Pose, strokesFor } from "./swing";
import { type Hold, READY } from "./weapons";

/** What a body tells about an arm: where its elbow is, and how the two halves lie while it hangs. */
export interface Limb { fore: THREE.Group; upper: THREE.Vector3; lower: THREE.Vector3 }

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = v3(0, 1, 0);
/** The right shoulder as seen from your eyes. Your weapon is held higher than that, or you wouldn't see it. */
const SHOULDER = v3(0.26, -0.1, 0.02);
/** Arm's length in first person. */
const REACH = 0.8;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const c = clamp(x); return c * c * (3 - 2 * c); };
const flipped = (p: Pose): Pose => ({ pos: [-p.pos[0], p.pos[1], p.pos[2]], rot: [p.rot[0], -p.rot[1], -p.rot[2]] });

function frame(dir: THREE.Vector3, lead: THREE.Vector3): THREE.Quaternion {
  const z = dir.clone().negate().normalize(), y = lead.clone().addScaledVector(z, -lead.dot(z)).normalize(), x = y.clone().cross(z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

class Hand {
  readonly arm: Arm;
  /** Stands for what you would see in your hand: its place and turn, from where your eyes would be. */
  readonly held = new THREE.Object3D();
  readonly limb: Limb;
  readonly grip?: THREE.Object3D;
  readonly hold?: Hold;
  readonly pose: Pose;
  /** Turns what is held from how it was built. */
  private readonly built = new THREE.Quaternion();
  private readonly gripRest = new THREE.Quaternion();

  constructor(readonly joint: THREE.Object3D, readonly side: 1 | -1) {
    this.arm = new Arm(side, true);
    this.limb = joint.userData.limb as Limb;
    this.grip = joint.userData.grip as THREE.Object3D | undefined;
    this.hold = this.grip?.userData.hold as Hold | undefined;
    const pose = this.hold?.pose ?? READY;
    this.pose = side > 0 || this.hold?.left ? pose : flipped(pose);
    if (this.hold) {
      this.arm.blade = this.hold.blade;
      this.built.copy(frame(v3(0, 0, -1), this.hold.edge)).invert();
    }
    if (this.grip) this.gripRest.copy(this.grip.quaternion);
  }

  private turned(v: THREE.Vector3): THREE.Vector3 { return v3(v.x * (this.hold?.left ? 1 : this.side), v.y, v.z).applyQuaternion(this.held.quaternion); }
  /** Where the weapon points. */
  get dir(): THREE.Vector3 { return this.turned(this.arm.blade.axis); }

  /** From first person to the space the arm hangs in, as seen from the shoulder. */
  place(p: THREE.Vector3): THREE.Vector3 {
    const len = this.limb.upper.length() + this.limb.lower.length();
    return p.clone().sub(v3(SHOULDER.x * this.side, SHOULDER.y, SHOULDER.z)).multiplyScalar(len / REACH);
  }

  /** Bends the arm so that the hand is at `to` (from the shoulder), by `k` from how it hangs. */
  bend(to: THREE.Vector3, k: number, body: THREE.Quaternion): void {
    const { fore, upper, lower } = this.limb, a = upper.length(), b = lower.length(), hang = this.joint.quaternion.clone();
    fore.quaternion.identity();
    if (this.grip) this.grip.quaternion.copy(this.gripRest);
    if (k <= 0.001) return;
    const goal = to.clone().applyQuaternion(body), d = Math.max(Math.abs(a - b) + 0.02, Math.min((a + b) * 0.995, goal.length() || 0.01));
    goal.normalize();
    // The elbow points down, out and a little back.
    const pole = v3(this.side * 0.55, -1, 0.35).applyQuaternion(body);
    pole.addScaledVector(goal, -pole.dot(goal)).normalize();
    const along = (a * a - b * b + d * d) / (2 * d), out = Math.sqrt(Math.max(0, a * a - along * along));
    const elbow = goal.clone().multiplyScalar(along).addScaledVector(pole, out), rest = goal.clone().multiplyScalar(d).sub(elbow).normalize();
    const qa = new THREE.Quaternion().setFromUnitVectors(upper.clone().normalize(), elbow.normalize());
    const qf = new THREE.Quaternion().setFromUnitVectors(lower.clone().normalize(), rest.applyQuaternion(qa.clone().invert()));
    this.joint.quaternion.slerpQuaternions(hang, qa, k);
    fore.quaternion.slerp(qf, k);
    if (!this.grip || !this.hold) return;
    const want = body.clone().multiply(frame(this.dir, this.turned(this.arm.blade.edge))).multiply(this.built);
    want.premultiply(this.joint.quaternion.clone().multiply(fore.quaternion).invert());
    this.grip.quaternion.slerp(want, k);
  }
}

export class Fighter {
  private readonly right: Hand;
  private readonly left: Hand;
  private readonly weapon?: Item;
  private readonly ranged: boolean;
  /** A sling's cords and pouch, which are whirled round the hand. */
  private readonly sling?: THREE.Object3D;
  /** Seconds since a shot, throw or spell began, and how long it takes. */
  private other?: { how: "shoot" | "throw" | "cast"; t: number; dur: number };
  private leftNext = false;
  private second?: { in: number; secs: number; weight: number };
  private bob = 0;
  private brace = 0;
  private charge = 0;
  private glow?: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  /** For the rest of the body: which way it turns, and how far it leans into the blow. */
  twist = 0;
  lunge = 0;

  /** Only for bodies with arms that hang. */
  static of(P: Parts, m: Monster): Fighter | undefined { return P.arms.length > 1 && P.arms[0].userData.limb && P.arms[1].userData.limb ? new Fighter(P, m) : undefined; }

  private constructor(P: Parts, private m: Monster) {
    this.left = new Hand(P.arms[0], -1);
    this.right = new Hand(P.arms[1], 1);
    this.weapon = m.inv.weapon;
    this.ranged = !!this.right.hold?.ranged;
    this.sling = this.right.grip?.getObjectByName("sling");
  }

  private get set() {
    const s = strokesFor(this.weapon, !!this.right.hold?.thrust);
    // Only players' axes go right round.
    return s === "cleave" && !this.m.avatarOf ? "heavy" : s;
  }
  private get offWeapon(): boolean { return !!this.left.hold && !this.left.hold.left; }

  /** An attack begins, with so many seconds until the next one. */
  strike(secs: number, how?: "shoot" | "throw" | "cast"): void {
    if (how) {
      this.other = { how, t: 0, dur: Math.min(how === "shoot" ? 0.7 : 0.5, Math.max(0.3, secs)) };
      return;
    }
    this.other = undefined;
    const set = this.set, fist = set === "fist", you = !!this.m.avatarOf;
    // As in Renderer.startBlow. Monsters strike in less time than they wait.
    if (fist) secs = Math.min(secs, you ? PUNCH_SECONDS : 0.34);
    const weight = fist ? 0 : you ? clamp((secs - 0.5) / 0.9) : set === "heavy" || set === "pole" ? 0.5 : 0.2;
    const left = fist && this.leftNext && !this.left.hold, h = left ? this.left : this.right;
    this.leftNext = !this.leftNext;
    const delay = h.arm.swing(set, h.held, secs, weight, 0);
    if (this.offWeapon) this.second = { in: delay * 1.1, secs: Math.max(0.2, secs - delay * 1.1), weight };
  }

  /** A blow is caught with the shield. */
  block(): void { this.brace = 0.35; }

  /**
   * Moves the arms, which must hang as they would without any of this. `guard`: how far what they hold is kept ready in front,
   * as players do; others only raise their arms to strike.
   */
  update(dt: number, guard: number, moving: boolean): void {
    const { left, right, m } = this, fist = !this.weapon && !left.hold;
    this.bob += dt * (moving ? 9 : 2);
    this.brace = Math.max(0, this.brace - dt);
    if (this.second && (this.second.in -= dt) <= 0) {
      left.arm.swing(strokesFor(left.hold!.item, left.hold!.thrust), left.held, this.second.secs, this.second.weight, 0);
      this.second = undefined;
    }
    const o = this.other;
    if (o && (o.t += dt) >= o.dur) this.other = undefined;
    // Raised at once, held for a while, and lowered again.
    const on = o ? smooth(o.t / 0.08) * smooth((o.dur - o.t) / 0.25) : 0, thrown = o?.how === "throw" ? clamp(o.t / o.dur / 0.5) : 0;

    for (const h of [right, left]) {
      const amp = moving ? 0.012 : 0.004, [x, y, z] = h.pose.pos;
      h.held.position.set(x + h.side * Math.cos(this.bob * 0.5) * amp, y + Math.abs(Math.sin(this.bob * 0.5)) * amp, z);
      h.held.rotation.set(...h.pose.rot);
      h.arm.update(h.held, dt);
    }
    // A cleave goes right round: the whole body turns, with the weapon held out.
    const busy = left.arm.busy && (!right.arm.busy || left.arm.t < right.arm.t) ? left : right, spin = right.arm.turned;
    if (spin) {
      right.held.position.applyAxisAngle(Y, -spin);
      right.held.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(Y, -spin));
    }
    const arm = busy.arm, far = arm.away;
    this.twist = spin || (arm.thrusting ? busy.side * (arm.done * 0.5 - 0.2) : -arm.move.x * (arm.done * 0.5 - 0.22)) * far;
    this.lunge = far * arm.done;

    let kr = this.weapon || fist ? Math.max(guard, right.arm.away) : right.arm.away, kl = left.hold || fist ? Math.max(guard, left.arm.away) : 0;
    if (this.brace > 0) {
      const k = this.brace / 0.35, up = Math.min(1, k * 1.8), jar = Math.sin(k * 40) * k * 0.012;
      left.held.position.add(v3(up * 0.14 + jar, up * 0.12, -up * 0.1));
      kl = Math.max(kl, up);
    }
    const to = (h: Hand, x: number, y: number, z: number, k: number) => h.held.position.lerp(v3(x, y, z), k);
    if (this.sling) {
      this.sling.rotation.x = 0;
      this.sling.getObjectByName("bullet")!.visible = true;
    }
    if (o?.how === "shoot" && this.sling) {
      // A sling is whirled round once above the shoulder and let go of as the arm drives forward; the empty pouch flies on
      // and falls back to hang.
      const w = Math.min(0.2, o.dur * 0.4), a = clamp(o.t / w), after = Math.max(0, o.t - w), fwd = smooth(after / 0.12);
      to(right, 0.3 - 0.16 * fwd, 0.08 + 0.08 * Math.sin(a * Math.PI) - 0.16 * fwd, -0.3 - 0.45 * fwd, on);
      right.held.quaternion.slerp(new THREE.Quaternion(), on);
      kr = Math.max(kr, on);
      // How far round from hanging, past the back and over the top.
      const go = Math.PI + 0.4, turn = o.t < w ? (Math.PI * 2 + go) * a * a : go + (Math.PI * 2 - go) * smooth(after / Math.max(0.05, o.dur - w));
      this.sling.rotation.x = -turn;
      this.sling.getObjectByName("bullet")!.visible = o.t < w;
    } else if (o?.how === "shoot") {
      // The weapon is held out, and jumps back with the shot; the other hand is at the string.
      const kick = Math.sin(Math.PI * clamp(o.t / 0.25)) * 0.08;
      to(right, 0.12, -0.08, -0.78 + kick, on);
      right.held.quaternion.slerp(new THREE.Quaternion(), on);
      to(left, 0.06, -0.1, -0.42 + kick, on);
      kr = Math.max(kr, on);
      kl = Math.max(kl, on);
    } else if (o?.how === "throw") {
      const a = smooth(thrown);
      to(right, 0.36 - a * 0.22, 0.28 - a * 0.36, 0.12 - a * 0.95, on);
      kr = Math.max(kr, on);
    }
    const colour = m.casting;
    this.charge = colour !== undefined ? Math.min(1, this.charge + dt * 1.5) : Math.max(0, this.charge - dt * 4);
    const cast = Math.max(smooth(this.charge * 3), o?.how === "cast" ? on : 0);
    if (cast > 0) {
      // Magic gathers in the left hand, and leaves it with a push.
      const push = o?.how === "cast" ? on * 0.22 : 0;
      to(left, -0.2 + push * 0.4, -0.16 + push * 0.3, -0.56 - push, cast);
      kl = Math.max(kl, cast);
      if (!this.weapon && !m.avatarOf) { to(right, 0.2, -0.12, -0.56 - push, cast); kr = Math.max(kr, cast); }
    }
    this.shine(colour, o?.how === "cast" ? o.t / o.dur : 1);

    const body = right.joint.parent!.quaternion.clone().invert(), at = right.place(right.held.position);
    right.bend(at, kr, body);
    // Long weapons are held with both hands, if the other one is free.
    if (right.hold?.both && !left.hold && m.avatarOf && cast <= 0 && !o) {
      const p = at.clone().addScaledVector(right.dir, right.hold.both * (right.grip!.children[0]?.scale.x ?? 1));
      left.bend(p.add(right.joint.position.clone().sub(left.joint.position).applyQuaternion(body.clone().invert())), kr, body);
    } else left.bend(left.place(left.held.position), kl, body);
  }

  private shine(colour: number | undefined, gone: number): void {
    const lit = colour !== undefined || gone < 1;
    if (!lit) { if (this.glow) this.glow.visible = false; return; }
    if (!this.glow) {
      if (colour === undefined) return;
      this.glow = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      this.glow.position.copy(this.left.limb.lower).multiplyScalar(1.2);
      this.left.limb.fore.add(this.glow);
    }
    this.glow.visible = true;
    if (colour !== undefined) this.glow.material.color.setHex(colour);
    this.glow.material.opacity = colour !== undefined ? 0.2 + 0.7 * this.charge : 0.9 * (1 - gone);
    this.glow.scale.setScalar(colour !== undefined ? 0.4 + 0.6 * this.charge : 1 + gone * 2);
  }
}
