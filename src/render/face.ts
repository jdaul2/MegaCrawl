// A face that shows what somebody feels and says: pupils, lids, brows and mouth. Players have one, and creatures that speak; it is built into the
// head by humanoids.ts and creatures.ts, and told what to do by ui/chat.ts.
import * as THREE from "three";
import { CALM, type Feeling, type Mood, type Shape } from "../net/mood";
import { type Kit, type V3, dome, shade, sph } from "./bodykit";

/** Where things are on the head; it looks along -z. */
export interface FaceSpec {
  skin: number;
  /** `glow`: eyes without pupils or lids, that burn. */
  eyes: { y: number; z: number; spread: number; r: number; colour?: number; glow?: number };
  /** `z`: if not just in front of the eyes. */
  brows?: { colour: number; y?: number; z?: number; w?: number };
  /** `bow`: how far the corners are behind the middle. `glow`: light inside instead of teeth. */
  mouth?: { y: number; z: number; w: number; bow: number; size?: number; glow?: number; tilt?: number };
  /** The lower jaw, a joint that has been built already, and how far it opens (radians). */
  jaw?: { joint: THREE.Object3D; open: number };
}

interface Look {
  /** Brows: up, inner ends down (angry) or up (sad), and one higher than the other. */
  brow: number; frown: number; odd: number;
  /** Lids: how far the upper one is down and the lower one up, 0 to 1. Pupils: size, and where they go. */
  lid: number; low: number; pupil: number; gx: number; gy: number;
  /** Mouth: corners up or down, open, wide, and how much of the teeth shows. */
  curve: number; open: number; wide: number; teeth: number;
  /** Head: nods, shakes or trembles; and leans forwards (down). */
  shake: number; nod: number; lean: number;
}
const REST: Look = { brow: 0, frown: 0, odd: 0, lid: 0.22, low: 0, pupil: 1, gx: 0, gy: 0, curve: 0.12, open: 0, wide: 1, teeth: 0, shake: 0, nod: 0, lean: 0 };
const LOOKS: Record<Mood, Partial<Look>> = {
  neutral: {},
  happy: { brow: 0.45, lid: 0.18, low: 0.5, pupil: 1.2, curve: 1, wide: 1.25, open: 0.1, teeth: 0.5, lean: -0.05 },
  laugh: { brow: 0.6, lid: 0.62, low: 0.85, pupil: 1.1, curve: 1.15, wide: 1.3, open: 0.75, teeth: 1, nod: 1, lean: -0.16 },
  sad: { brow: 0.25, frown: -1, lid: 0.5, low: 0.1, pupil: 1.15, gy: -0.6, curve: -1, wide: 0.85, lean: 0.2 },
  angry: { brow: -0.65, frown: 1.1, lid: 0.35, low: 0.25, pupil: 0.72, curve: -0.65, wide: 1.1, open: 0.16, teeth: 1, shake: 0.25, lean: 0.12 },
  scared: { brow: 0.85, frown: -0.85, lid: -0.1, low: -0.1, pupil: 0.5, curve: -0.6, wide: 1.2, open: 0.2, teeth: 0.8, shake: 1, lean: -0.08 },
  shocked: { brow: 1.25, frown: -0.1, lid: -0.2, low: -0.2, pupil: 0.45, curve: 0, wide: 0.6, open: 0.95, lean: -0.16 },
  disgusted: { brow: -0.35, frown: 0.55, odd: 0.5, lid: 0.5, low: 0.55, pupil: 0.85, gx: 0.4, curve: -0.85, wide: 0.95, open: 0.08, teeth: 0.3, lean: -0.1 },
  thoughtful: { brow: 0.25, odd: 1, lid: 0.28, gx: 0.6, gy: 0.75, curve: -0.12, wide: 0.75, lean: -0.04 },
};
const KEYS = Object.keys(REST) as (keyof Look)[];
/** Points along the lips. */
const N = 13;

export class Face {
  private now: Look = { ...REST };
  private feeling: Feeling = CALM;
  private shape?: Shape;
  private t = Math.random() * 9;
  private blink = 1 + Math.random() * 3;
  private gaze = { x: 0, y: 0, in: 1 };
  private eyes: { side: number; pupil?: THREE.Object3D; upper?: THREE.Object3D; lower?: THREE.Object3D; ball: THREE.Object3D; brow?: THREE.Object3D }[] = [];
  private lips?: THREE.BufferGeometry;
  private teeth?: THREE.BufferGeometry;
  private tongue?: THREE.Object3D;
  private rest: THREE.Euler;

  constructor(k: Kit, readonly head: THREE.Object3D, private spec: FaceSpec) {
    this.rest = head.rotation.clone();
    k.plain = true;
    const { eyes: e, brows: b, mouth: m } = spec, lidM = k.mat(shade(spec.skin, 0.82));
    for (const side of [-1, 1]) {
      const at: V3 = [side * e.spread, e.y, e.z], ball = k.joint(head, at);
      if (e.glow !== undefined) {
        k.put(ball, sph(1), k.glow(e.glow, 1.5), [0, 0, 0], [0, 0, 0], [e.r, e.r, e.r * 0.6]);
        this.eyes.push({ side, ball });
      } else {
        const iris = e.colour && e.colour !== 0xfff4e0 ? e.colour : 0x5a7a9a;
        k.put(ball, sph(e.r), k.mat(0xffffff, { roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.22 }), [0, 0, 0]);
        // Turns in the eye, so that it stays on the ball wherever it looks.
        const pupil = k.joint(ball, [0, 0, 0]);
        k.put(pupil, sph(1), k.mat(shade(iris, 0.75), { roughness: 0.2, emissive: iris, emissiveIntensity: 0.35 }), [0, 0, -e.r * 0.62], [0, 0, 0], [e.r * 0.6, e.r * 0.6, e.r * 0.42]);
        k.put(pupil, sph(1), k.mat(0x0a0808, { roughness: 0.1 }), [0, 0, -e.r * 0.8], [0, 0, 0], [e.r * 0.36, e.r * 0.36, e.r * 0.3]);
        const upper = k.joint(ball, [0, 0, 0]), lower = k.joint(ball, [0, 0, 0]);
        k.put(upper, dome(1), lidM, [0, 0, 0], [0, 0, 0], e.r * 1.12);
        k.put(lower, dome(1), lidM, [0, 0, 0], [Math.PI, 0, 0], e.r * 1.1);
        this.eyes.push({ side, ball, pupil, upper, lower });
      }
      if (b) {
        const w = b.w ?? e.r * 2.5, j = k.joint(head, [side * e.spread * 1.05, 0, 0]);
        for (const q of [-1, 0, 1]) k.put(j, sph(1), k.mat(b.colour, {}, "hair"), [side * q * w * 0.27, -q * q * e.r * 0.13, (q * side * side + 1) * w * 0.07], [0, side * -0.25 * (q + 1), -side * q * 0.2], [w * 0.25, e.r * (0.2 - q * 0.04), e.r * 0.26]);
        j.position.set(side * e.spread * 1.05, b.y ?? e.y + e.r * 1.7, b.z ?? e.z - e.r * 0.75);
        j.userData.y = j.position.y;
        this.eyes[this.eyes.length - 1].brow = j;
      }
    }
    if (m) {
      const g = k.joint(head, [0, m.y, m.z], [m.tilt ?? 0, 0, 0]), strip = () => {
        const s = new THREE.BufferGeometry(), idx: number[] = [];
        s.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 6), 3));
        s.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(Array.from({ length: N * 2 }, () => [0, 0, -1]).flat()), 3));
        for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
        s.setIndex(idx);
        return s;
      };
      const inside = m.glow !== undefined ? k.glow(m.glow, 1.4, { side: THREE.DoubleSide }) : k.mat(0x2a0a0c, { side: THREE.DoubleSide, roughness: 0.5 });
      this.lips = strip();
      k.joint(g, [0, 0, 0]).add(new THREE.Mesh(this.lips, inside));
      if (m.glow === undefined) {
        this.teeth = strip();
        k.joint(g, [0, 0, -0.003]).add(new THREE.Mesh(this.teeth, k.mat(0xf4efdc, { side: THREE.DoubleSide, roughness: 0.35 })));
        this.tongue = k.joint(g, [0, 0, -0.002]);
        k.put(this.tongue, sph(1), k.mat(0xb0404a), [0, 0, 0], [0, 0, 0], [m.w * 0.27, 0.012, 0.005]);
      }
    }
    k.plain = false;
    this.draw(this.now);
  }

  /** What they feel, and the shape of their mouth while they speak. To be said again in every frame in which it is so. */
  drive(f: Feeling, shape?: Shape): void { this.feeling = f; this.shape = shape; }

  /** Its eyes are closed. */
  asleep = false;

  update(dt: number): void {
    const f = this.feeling, want = { ...REST }, look = LOOKS[f.mood], s = this.shape;
    this.t += dt;
    for (const k of KEYS) want[k] += ((look[k] ?? REST[k]) - REST[k]) * f.k;
    if (s) {
      // The words shape the mouth, the feeling pulls at its corners.
      want.open = Math.max(want.open * 0.3, s.open * (0.75 + 0.35 * f.k));
      want.wide *= s.wide;
      want.teeth = Math.max(want.teeth, s.open > 0.05 && s.wide > 1.1 ? 0.7 : 0.35);
      want.nod = Math.max(want.nod, 0);
      want.lean += s.open * 0.035;
      want.brow += s.open * 0.12;
    }
    // Eyes wander a little, and lids close now and then.
    if ((this.gaze.in -= dt) < 0) this.gaze = Math.random() < 0.6 ? { x: 0, y: 0, in: 1 + Math.random() * 3 } : { x: Math.random() * 1.2 - 0.6, y: Math.random() * 0.6 - 0.3, in: 0.4 + Math.random() };
    want.gx += this.gaze.x * (1 - 0.7 * f.k);
    want.gy += this.gaze.y * (1 - 0.7 * f.k);
    if ((this.blink -= dt) < 0) this.blink = 2 + Math.random() * 4;
    for (const k of KEYS) {
      const fast = k === "open" || k === "wide" ? 26 : k === "gx" || k === "gy" ? 20 : f.mood === "shocked" ? 18 : 9;
      this.now[k] += (want[k] - this.now[k]) * Math.min(1, dt * fast);
    }
    this.draw(this.now, this.asleep ? 1 : this.blink < 0.13 ? 1 - Math.abs(this.blink / 0.065 - 1) : 0);
    // Until somebody says otherwise.
    this.feeling = CALM;
    this.shape = undefined;
  }

  private draw(l: Look, blink = 0): void {
    const { eyes: e, mouth: m, jaw } = this.spec, t = this.t;
    for (const x of this.eyes) {
      if (x.pupil) {
        x.pupil.rotation.set(l.gy * 0.42, -l.gx * 0.5, 0);
        x.pupil.scale.set(l.pupil, l.pupil, 1);
        // Half a ball of skin above and one below: at 0 each ends at the middle of the eye.
        const shut = (k: number) => -1.05 + 1.2 * k;
        x.upper!.rotation.set(-shut(Math.max(l.lid, blink * 1.05)), 0, x.side * l.frown * 0.22);
        x.lower!.rotation.set(shut(Math.max(l.low * 0.75, blink * 0.4)), 0, 0);
      } else {
        // Flames narrow and flare instead.
        x.ball.scale.set(0.8 + l.pupil * 0.2 + Math.max(0, l.brow) * 0.15, Math.max(0.12, (1.3 - l.lid - Math.max(0, l.low) * 0.5 + Math.max(0, l.brow) * 0.25) * (1 - blink * 0.85)), 1);
        x.ball.rotation.z = x.side * l.frown * 0.45;
        x.ball.position.x = x.side * e.spread + l.gx * e.r * 0.4;
      }
      if (x.brow) {
        x.brow.position.y = (x.brow.userData.y as number) + e.r * (l.brow * 0.6 - Math.max(0, l.frown) * 0.25 + (x.side > 0 ? l.odd * 0.8 : -l.odd * 0.15));
        x.brow.rotation.z = x.side * (l.frown * 0.5 + (x.side > 0 ? l.odd * 0.12 : 0));
      }
    }
    if (jaw) jaw.joint.rotation.x = -(l.open + l.teeth * 0.06) * jaw.open;
    if (m) this.drawMouth(l, m);
    const h = this.head, r = this.rest;
    h.rotation.x = r.x - l.lean + l.nod * Math.sin(t * 24) * 0.05;
    h.rotation.y = r.y + l.shake * Math.sin(t * 37) * 0.022;
    h.rotation.z = r.z + l.odd * 0.07 + l.shake * Math.sin(t * 29) * 0.012;
  }

  private drawMouth(l: Look, m: NonNullable<FaceSpec["mouth"]>): void {
    const size = m.size ?? 1, w = (m.w / 2) * (0.35 + 0.65 * l.wide), open = l.open * 0.036 * size, lip = this.lips!.attributes.position as THREE.BufferAttribute, tooth = this.teeth?.attributes.position as THREE.BufferAttribute | undefined;
    const at = (u: number) => l.curve * 0.024 * size * (u * u - 0.35), top = (u: number) => at(u) + (open * 0.55 + 0.0045 * size) * Math.sqrt(Math.max(0, 1 - u * u)) + 0.0012, low = (u: number) => at(u) - (open * 1.45 + 0.0045 * size) * Math.sqrt(Math.max(0, 1 - u * u)) - 0.0012;
    const shown = Math.min(1, l.teeth) * Math.min(1, open / (0.01 * size));
    for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * 2 - 1, x = u * w, z = m.bow * u * u * (w / (m.w / 2)) ** 2, a = top(u), b = low(u);
      lip.setXYZ(i * 2, x, a, z);
      lip.setXYZ(i * 2 + 1, x, b, z);
      if (!tooth) continue;
      const c = u * 0.86, a2 = top(c) - 0.002;
      tooth.setXYZ(i * 2, c * w, a2, m.bow * c * c);
      tooth.setXYZ(i * 2 + 1, c * w, a2 - Math.max(0, Math.min((a2 - low(c)) * 0.7, 0.013 * size)) * shown, m.bow * c * c);
    }
    lip.needsUpdate = true;
    if (tooth) tooth.needsUpdate = true;
    if (this.tongue) { this.tongue.position.y = low(0) + 0.012 * size; this.tongue.scale.set(l.wide, Math.max(0.001, Math.min(1, (open - 0.014 * size) / (0.014 * size))), 1); this.tongue.visible = open > 0.016 * size; }
    this.lips!.boundingSphere ??= new THREE.Sphere(new THREE.Vector3(), 0.3);
    if (this.teeth) this.teeth.boundingSphere ??= new THREE.Sphere(new THREE.Vector3(), 0.3);
  }
}
