// First-person melee: the strokes a weapon alternates between, the trail the blade leaves, and the camera's recoil.
// All directions are in camera space: x right, y up, -z ahead.
import * as THREE from "three";
import { DATA } from "../data";
import type { Item } from "../game/items";
import type { Blade } from "./weapons";

type V3 = [number, number, number];
export interface Pose { pos: V3; rot: V3 }

interface Stroke {
  /** Which way the weapon travels halfway through. */
  move: THREE.Vector3;
  /** Where it points at that moment. */
  aim: THREE.Vector3;
  /** Axis it turns around (slashes). */
  axis: THREE.Vector3;
  /** Angles before and after the middle. */
  from: number;
  to: number;
  /** Hand position halfway, and how far the hand itself travels. */
  at: THREE.Vector3;
  travel: number;
  thrust: boolean;
  /** The weapon goes right round you: the hands circle too. */
  spin?: boolean;
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function slash(mx: number, my: number, from: number, to: number, at: V3, travel = 0.2, aim: V3 = [0, 0.12, -1]): Stroke {
  const a = v3(...aim).normalize(), m = v3(mx, my, 0);
  // The motion is at a right angle to the blade.
  m.addScaledVector(a, -m.dot(a)).normalize();
  return { move: m, aim: a, axis: a.clone().cross(m).normalize(), from, to, at: v3(...at), travel, thrust: false };
}

/** How far round from the front a cleave starts (radians). */
const SPIN_FRONT = 1.75;
/** How far it goes in all: a full turn, and on until it is back in view. */
export const SPIN = Math.PI * 2 + 0.95;

/** A cleave: from behind your right shoulder across the front, behind your back, and round to where it began. `tilt` slants it. */
function cleave(tilt: number, at: number): Stroke {
  const s = slash(-1, tilt, -SPIN_FRONT, SPIN - SPIN_FRONT, [0, at, 0], 0, [0, 0, -1]);
  return { ...s, spin: true };
}

function thrust(aim: V3, at: V3, travel: number): Stroke {
  const a = v3(...aim).normalize();
  return { move: a, aim: a, axis: v3(0, 1, 0), from: 0, to: 0, at: v3(...at), travel, thrust: true };
}

const STROKES = {
  blade: [
    slash(-1, -0.6, -1.5, 1.2, [0.08, -0.16, -0.5]),
    slash(1, 0.15, -1.5, 1.25, [0.06, -0.2, -0.5]),
    slash(-0.12, -1, -1.35, 0.75, [0.1, -0.06, -0.48]),
    slash(-0.9, 0.55, -1.3, 1.25, [0.1, -0.18, -0.5]),
    slash(0.8, -0.7, -1.4, 1.15, [0.02, -0.14, -0.5]),
  ],
  heavy: [
    slash(-0.15, -1, -1.6, 0.35, [0.12, -0.04, -0.48], 0.2),
    slash(-1, -0.25, -1.6, 1.2, [0.08, -0.18, -0.48], 0.26),
    slash(0.9, -0.5, -1.5, 1.15, [0.04, -0.12, -0.48], 0.26),
  ],
  cleave: [cleave(-0.12, -0.2), cleave(0.14, -0.24), cleave(-0.28, -0.14)],
  pole: [
    slash(-1, -0.35, -0.95, 0.85, [0.14, -0.2, -0.3], 0.22),
    slash(1, 0.1, -0.95, 0.85, [0.1, -0.22, -0.3], 0.22),
    slash(-0.1, -1, -0.9, 0.5, [0.14, -0.14, -0.3], 0.2),
  ],
  pierce: [
    thrust([-0.1, 0.16, -1], [0.16, -0.17, -0.55], 0.36),
    thrust([-0.22, 0.3, -1], [0.22, -0.28, -0.52], 0.34),
    slash(-1, -0.15, -0.9, 0.9, [0.12, -0.18, -0.55], 0.16),
    thrust([-0.04, -0.02, -1], [0.12, -0.1, -0.55], 0.38),
  ],
  // Overhand, from the shoulder.
  spear: [
    thrust([-0.24, -0.06, -1], [0.24, -0.1, -0.42], 0.4),
    thrust([-0.28, -0.18, -1], [0.26, -0.04, -0.42], 0.4),
    thrust([-0.22, 0.02, -1], [0.23, -0.14, -0.42], 0.42),
  ],
  fist: [
    thrust([-0.22, 0.14, -1], [0.14, -0.17, -0.62], 0.36),
    thrust([-0.7, 0.2, -1], [0.1, -0.15, -0.62], 0.34),
    thrust([-0.12, 0.8, -1], [0.1, -0.2, -0.6], 0.32),
  ],
};
export type StrokeSet = keyof typeof STROKES;

/** Punches snap out and back however long it is until the next one. */
export const PUNCH_SECONDS = 0.26;

export function strokesFor(w: Item | undefined, thrust: boolean): StrokeSet {
  const sk = w?.cls === "weapon" ? DATA.items.weapons[w.sub]?.skill : w ? "SK_STAVES" : "";
  if (!w) return "fist";
  if (thrust) return sk === "SK_POLEARMS" ? "spear" : "pierce";
  return sk === "SK_POLEARMS" || sk === "SK_STAVES" ? "pole" : sk === "SK_AXES" ? "cleave" : sk === "SK_MACES_FLAILS" ? "heavy" : "blade";
}

/**
 * Seconds at which the wind-up ends, the blow lands, the blow ends and the arm starts to come back. Heavier weapons take
 * longer to get moving and longer to stop. Whatever is left of the attack's delay is spent bringing the weapon back, so it
 * is at rest exactly when it can be swung again.
 */
interface Timing { wound: number; impact: number; struck: number; back: number }
function timing(total: number, weight: number, spin = false): Timing {
  const wound = 0.04 + 0.1 * weight, struck = wound + (spin ? 0.36 + 0.16 * weight : 0.12 + 0.12 * weight), back = struck + 0.03 + (spin ? 0.06 : 0.15) * weight;
  // Very quick attacks keep at least a third of their time for coming back.
  const k = Math.min(1, (total * (spin ? 0.75 : 0.65)) / back);
  return { wound: wound * k, impact: (wound + (struck - wound) * (spin ? spinTime(SPIN_FRONT / SPIN) : 0.3)) * k, struck: struck * k, back: back * k };
}
/** When a cleave is u of the way round, as a fraction of the blow; and the reverse. */
const spinTime = (u: number): number => 1 - (1 - u) ** (1 / 1.35);
const spinAt = (x: number): number => 1 - (1 - x) ** 1.35;
const smooth = (x: number): number => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const SEGS = 26;
/** Seconds of the small dip with which a weapon comes to rest. */
const SETTLE = 0.22;

/** One hand's weapon. `side` is 1 for the right hand and -1 for the left, which mirrors everything. */
export class Arm {
  /** How much of the attack's delay has passed. */
  t = 1;
  private dur = 0.35;
  private time = timing(0.35, 0);
  private weight = 0;
  /** Seconds the weapon has been stuck in something, taken out of the time it has to come back. */
  private stuck = 0;
  private settle = 0;
  private turn = -1;
  private stroke = STROKES.blade[0];
  private startPos = v3(0, 0, 0);
  private startQ = new THREE.Quaternion();
  private hold = 0;
  private local = new THREE.Quaternion();
  blade: Blade = { axis: v3(0, 0, -1), edge: v3(0, 1, 0), len: 0.1 };
  readonly trail!: THREE.Mesh;
  private pos!: Float32Array;
  private fade!: Float32Array;

  /** `bare`: without a trail, for the arms of others. */
  constructor(private side: 1 | -1, private bare = false) {
    if (bare) return;
    this.pos = new Float32Array(SEGS * 2 * 3);
    this.fade = new Float32Array(SEGS * 2 * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("fade", new THREE.BufferAttribute(this.fade, 2).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < SEGS - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.trail = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { col: { value: new THREE.Color(0xffffff) }, power: { value: 1 } },
      vertexShader: "attribute vec2 fade; varying vec2 f; void main(){ f = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      // Brightest at the blade's tip and where it has just been.
      fragmentShader: "varying vec2 f; uniform vec3 col; uniform float power; void main(){ float e = f.y * f.y; float rim = smoothstep(0.8, 0.97, f.y) * (1.0 - smoothstep(0.97, 1.0, f.y)); gl_FragColor = vec4(mix(col, vec3(1.0), rim * 0.7), f.x * (f.y * e * 0.85 + rim * 0.9) * power); }",
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    }));
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.trail.renderOrder = 20;
  }

  get busy(): boolean { return this.t < 1; }
  /** How far it is from rest: 1 throughout the blow. */
  away = 0;
  /** How much of the blow is done. */
  get done(): number { return this.t < 1 ? this.progress(this.t * this.dur - this.stuck) : 0; }
  /** How far round a cleave is (radians, to the left); 0 for other strokes. It ends where it began. */
  get turned(): number {
    const s = this.stroke;
    if (!s.spin || this.t >= 1) return 0;
    const t = this.t * this.dur - this.stuck, at = s.from + (s.to - s.from) * this.progress(t);
    return t < this.time.wound ? s.from * this.away : at + (Math.PI * 2 - at) * (1 - this.away);
  }

  /**
   * Start the next stroke in the set, from wherever the weapon is now, to be back at rest after `seconds`. `weight` goes from
   * 0 (a dagger) to 1 (a great axe). Returns the seconds until the blow lands.
   */
  swing(set: StrokeSet, held: THREE.Object3D | undefined, seconds: number, weight: number, colour: number, power = 1): number {
    const list = STROKES[set];
    this.turn = (this.turn + 1) % list.length;
    const s = list[this.turn], k = this.side, flip = (v: THREE.Vector3) => v3(v.x * k, v.y, v.z);
    const move = flip(s.move), aim = flip(s.aim);
    this.stroke = { ...s, move, aim, at: flip(s.at), axis: aim.clone().cross(move).normalize() };
    this.dur = seconds;
    this.weight = weight;
    this.time = timing(seconds, weight, s.spin);
    this.t = this.hold = this.stuck = this.settle = 0;
    if (held) { this.startPos.copy(held.position); this.startQ.copy(held.quaternion); }
    if (!this.bare) {
      const u = (this.trail.material as THREE.ShaderMaterial).uniforms;
      (u.col.value as THREE.Color).setHex(colour, THREE.LinearSRGBColorSpace);
      u.power.value = power;
    }
    // Orientation of the model's own axes, inverted: undone before turning the blade to where the stroke wants it.
    const a = flip(this.blade.axis), e = flip(this.blade.edge);
    this.local = Arm.frame(a, e).invert();
    return this.time.impact;
  }

  /** Direction the weapon moves at the moment of impact. */
  get move(): THREE.Vector3 { return this.stroke.move; }
  get thrusting(): boolean { return this.stroke.thrust; }
  /** Seconds a cleave takes to go right round you; 0 for other strokes. */
  get round(): number { return this.stroke.spin ? this.time.struck - this.time.wound : 0; }

  /** The blow has landed: the weapon bites for a moment before it goes on. */
  bite(seconds: number): void {
    if (this.t * this.dur - this.stuck < this.time.struck) this.hold = Math.max(this.hold, seconds);
  }

  private static frame(dir: THREE.Vector3, lead: THREE.Vector3): THREE.Quaternion {
    const z = dir.clone().negate().normalize(), y = lead.clone().addScaledVector(z, -lead.dot(z)).normalize(), x = y.clone().cross(z);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }

  /** Hand position, blade direction and leading edge, u of the way through the blow. */
  private at(u: number): { pos: THREE.Vector3; dir: THREE.Vector3; lead: THREE.Vector3 } {
    const s = this.stroke;
    if (s.thrust) return { pos: s.at.clone().addScaledVector(s.aim, s.travel * (u - 0.35)), dir: s.aim.clone(), lead: v3(0, 1, 0) };
    const dir = s.aim.clone().applyAxisAngle(s.axis, s.from + (s.to - s.from) * u);
    if (s.spin) return { pos: s.at.clone().addScaledVector(dir, 0.4), dir, lead: s.axis.clone().cross(dir) };
    const pos = s.at.clone().addScaledVector(s.move, s.travel * (u * 2 - 1));
    pos.z -= 0.1 * Math.sin(Math.PI * u);
    return { pos, dir, lead: s.axis.clone().cross(dir) };
  }

  /** The blow starts fast and runs out of steam. */
  private progress(t: number): number {
    const { wound, struck } = this.time, x = Math.max(0, Math.min(1, (t - wound) / (struck - wound))), w = this.weight;
    if (this.stroke.spin) return spinAt(x);
    // A light blade is at full speed at once; a heavy one gathers speed first.
    return 1 - (1 - x ** (1 + w * 0.5)) ** (1.8 + w * 0.3);
  }

  /** Moves the held model, which must already be in its resting pose. */
  update(o: THREE.Object3D, dt: number): void {
    if (this.t >= 1) {
      // It comes to rest with a small dip, felt more the heavier it is.
      if (this.settle <= 0) return;
      this.settle = Math.max(0, this.settle - dt);
      const k = 1 - this.settle / SETTLE, dip = Math.sin(Math.PI * 2 * k) * (1 - k);
      o.position.y -= dip * (0.012 + 0.022 * this.weight);
      o.rotateX(dip * -(0.03 + 0.05 * this.weight));
      return;
    }
    this.t = Math.min(1, this.t + dt / this.dur);
    if (this.hold > 0) { this.hold -= dt; this.stuck += dt; }
    if (this.t >= 1) { if (!this.bare) this.trail.visible = false; this.away = 0; this.settle = SETTLE; return; }
    const { wound, struck, back } = this.time, w = this.weight, t = this.t * this.dur - this.stuck;
    const restP = o.position.clone(), restQ = o.quaternion.clone();
    const p = this.at(this.progress(t));
    // Carried on by its own weight after the blow, and sinking until the arms have it under control.
    const over = this.stroke.thrust || this.stroke.spin ? 0 : smooth((t - struck) / (back - struck)) * w;
    if (over > 0) {
      p.dir.applyAxisAngle(this.stroke.axis, over * 0.15);
      p.lead.applyAxisAngle(this.stroke.axis, over * 0.15);
      p.pos.addScaledVector(this.stroke.move, over * 0.05).y -= over * 0.07;
    }
    const q = Arm.frame(p.dir, p.lead).multiply(this.local);
    if (t < wound) {
      const k = this.away = smooth(t / wound);
      o.position.lerpVectors(this.startPos, p.pos, k);
      o.quaternion.slerpQuaternions(this.startQ, q, k);
    } else {
      // Hauled back: slow to start moving again if heavy, and there when the delay is over.
      const x = Math.max(0, (t - back) / (this.dur - this.stuck - back)), k = smooth(x ** (1 + w * 0.2));
      this.away = 1 - k;
      o.position.lerpVectors(p.pos, restP, k);
      o.position.y -= Math.sin(Math.PI * k) * (0.03 + 0.07 * w);
      o.quaternion.slerpQuaternions(q, restQ, k);
    }
    if (!this.bare) this.drawTrail(t);
  }

  private drawTrail(t: number): void {
    const { wound, struck } = this.time, len = (0.15 + 0.09 * this.weight) * (this.stroke.spin ? 0.9 : 1), end = Math.min(t, struck), start = Math.max(wound, t - len);
    this.trail.visible = end - start > 0.002;
    if (!this.trail.visible) return;
    const s = this.stroke, L = this.blade.len;
    for (let i = 0; i < SEGS; i++) {
      const ti = start + ((end - start) * i) / (SEGS - 1), p = this.at(this.progress(ti)), a = Math.max(0, 1 - (t - ti) / len) * Math.min(1, i / 4);
      const tip = p.pos.clone().addScaledVector(p.dir, L * 1.04);
      // A thrust leaves a thin streak behind the point; a slash fills the sweep of the blade.
      const base = s.thrust ? tip.clone().add(v3(0, -0.035, 0)) : p.pos.clone().addScaledVector(p.dir, L * 0.3);
      if (s.thrust) tip.y += 0.012;
      this.pos.set([base.x, base.y, base.z, tip.x, tip.y, tip.z], i * 6);
      this.fade.set([a, 0, a, 1], i * 4);
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.geometry.attributes.fade.needsUpdate = true;
  }
}

/** Small spring-loaded camera movements. They only change what you see, never where you aim. */
export class Recoil {
  /** Pitch, yaw, roll (radians) and sideways, up, back (world units). */
  readonly x = [0, 0, 0, 0, 0, 0];
  private v = [0, 0, 0, 0, 0, 0];
  private scale = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.2 : 1;

  kick(pitch: number, yaw: number, roll: number, side = 0, up = 0, back = 0): void {
    [pitch, yaw, roll, side, up, back].forEach((k, i) => {
      const max = i < 3 ? 2.2 : 2.5;
      this.v[i] = Math.max(-max, Math.min(max, this.v[i] + k * this.scale));
    });
  }

  update(dt: number): void {
    const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) / 0.005)), h = Math.min(dt, 0.1) / n;
    for (let s = 0; s < n; s++) for (let i = 0; i < 6; i++) {
      this.v[i] += (-210 * this.x[i] - 19 * this.v[i]) * h;
      this.x[i] += this.v[i] * h;
    }
  }

  apply(cam: THREE.Camera): void {
    const [p, y, r, sx, sy, sz] = this.x;
    cam.rotation.x += p;
    cam.rotation.y += y;
    cam.rotation.z += r;
    const yaw = cam.rotation.y;
    cam.position.x += Math.cos(yaw) * sx + Math.sin(yaw) * sz;
    cam.position.z += -Math.sin(yaw) * sx + Math.cos(yaw) * sz;
    cam.position.y += sy;
  }
}
