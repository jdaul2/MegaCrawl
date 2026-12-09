// A bow in your own hands: the left one holds it, the right one draws the string. A shot leaves at once, so the string is
// pulled the rest of the way in an instant and let go; then the hand fetches the next arrow, nocks it and draws again, for as
// long as the attack takes. If you don't shoot, it is eased to a half draw.
import * as THREE from "three";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const part = (t: number, a: number, b: number) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

/** How far it is drawn while you wait, how long that is after a full draw, and how long the last pull takes from there. */
const EASED = 0.45, HELD = 0.7, SNAP = 0.1;
/** What a shot consists of, as parts of its time: following through, reaching for an arrow, bringing it to the string, drawing. */
const FOLLOW = 0.1, REACH = 0.32, NOCK = 0.56, DRAWN = 0.96;
/** Where the string hand gets its arrows, and how they point there. */
const QUIVER = V(0.3, -0.5, 0.3), UPWARDS = V(-0.25, 0.75, -0.6).normalize();

export interface BowShape {
  /** From the grip to each tip, where the string is at rest, and where the grip is (z). */
  h: number; tipZ: number; belly: number;
  /** How far the string is pulled. */
  pull: number;
  /** The height at which the arrow lies. */
  rest: number;
}

export class BowRig {
  private draw = EASED;
  private since = 99;
  private secs = 1;
  private from = EASED;
  private tossT = 9;
  private strings: THREE.Mesh[];
  private limbs: { m: THREE.Mesh; at: THREE.Vector3; base?: Float32Array }[] = [];
  private bent = -1;

  /** bow: its parts, with the tips along y. arrow: along -z from its nock. hand: the one at the string. */
  constructor(private bow: THREE.Group, private arrow: THREE.Object3D, private hand: THREE.Object3D, private s: BowShape, string: THREE.Material) {
    bow.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      // Limbs bend; what is tied to them goes along.
      const limb = m.geometry instanceof THREE.TubeGeometry;
      this.limbs.push({ m, at: m.position.clone(), base: limb ? Float32Array.from(m.geometry.attributes.position.array) : undefined });
      if (limb) m.frustumCulled = false;
    });
    this.strings = [1, -1].map(() => new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 1, 5), string));
    bow.add(...this.strings, arrow);
    this.update(0);
  }

  shoot(secs: number): void {
    this.from = Math.max(0, this.draw);
    this.since = 0;
    this.secs = secs;
  }

  /** Something else is thrown: the string hand does it. */
  toss(): void { this.tossT = 0; }

  /** Bent by the string: the tips come back and closer together. */
  private flex(y: number, z: number, d: number): [number, number] {
    const u = Math.min(1.1, Math.abs(y) / this.s.h), k = u * u * d;
    return [y * (1 - 0.07 * k), z + 0.095 * k];
  }

  update(dt: number): void {
    const { s } = this;
    this.since += dt;
    this.tossT += dt;
    const snap = SNAP * (1 - this.from), t = this.since - snap, k = t / Math.max(0.2, this.secs - snap);
    /** 1 while the hand is at the string, and how far it is on its way to the arrows. */
    let off = 0, away = 0, after = 0, loaded = true;
    if (t < 0) this.draw = this.from + (1 - this.from) * (this.since / snap);
    else if (k < NOCK) {
      // The string swings back and forth.
      this.draw = -0.09 * Math.exp(-11 * t) * Math.cos(70 * t);
      after = part(k, 0, FOLLOW) * (1 - part(k, FOLLOW, REACH));
      away = part(k, FOLLOW * 0.6, REACH) * (1 - part(k, REACH, NOCK));
      off = 1 - part(k, REACH, NOCK);
      loaded = k > REACH;
    } else this.draw = part(k, NOCK, DRAWN) * (1 - (1 - EASED) * part(this.since - this.secs, HELD, HELD + 0.7));
    const at = V(0, s.rest, s.tipZ + s.pull * this.draw), string = at.clone();
    if (t >= 0 && k < NOCK) {
      // It is let go at full draw, and opens backwards.
      const full = V(0.03 * after, s.rest, s.tipZ + s.pull * (1 + 0.14 * after));
      at.lerpVectors(V(0, s.rest, s.tipZ), k < REACH ? full : V(0, s.rest, s.tipZ), 1).lerp(QUIVER, away);
    }
    const aim = V(-0.02, s.rest, s.belly).sub(at).normalize();
    if (k < NOCK && t >= 0) aim.copy(V(-0.02, s.rest, s.belly).sub(V(0, s.rest, s.tipZ)).normalize()).lerp(UPWARDS, off).normalize();
    if (this.tossT < 0.5) {
      const a = part(this.tossT, 0, 0.12) * (1 - part(this.tossT, 0.3, 0.5)), b = part(this.tossT, 0.1, 0.24);
      at.lerp(V(0.25 + 0.2 * b, 0.12 + 0.12 * (1 - b), 0.4 - 0.75 * b), a);
      string.z = s.tipZ;
      this.draw = 0;
      loaded = false;
    }
    this.arrow.visible = loaded;
    this.arrow.position.copy(at);
    this.arrow.quaternion.setFromUnitVectors(V(0, 0, -1), aim);
    this.hand.position.copy(at).add(V(0.004, -0.012, 0.004)).multiplyScalar(this.bow.scale.x);
    // The elbow rises as the arm draws.
    const up = Math.max(0, this.draw);
    this.hand.userData.elbow = [0.5 + 0.1 * up, -0.55 + 0.17 * up, 0.1 + 0.1 * up];

    if (Math.abs(this.draw - this.bent) > 1e-3) {
      this.bent = this.draw;
      for (const { m, at: p, base } of this.limbs) {
        if (!base) { const [y, z] = this.flex(p.y, p.z, this.draw); m.position.set(p.x, y, z); continue; }
        const q = m.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < q.count; i++) { const [y, z] = this.flex(base[i * 3 + 1], base[i * 3 + 2], this.draw); q.setXYZ(i, base[i * 3], y, z); }
        q.needsUpdate = true;
      }
    }
    this.strings.forEach((m, i) => {
      const [y, z] = this.flex(i ? -s.h : s.h, s.tipZ, this.draw), tip = V(0, y, z), d = string.clone().sub(tip), len = d.length();
      m.position.copy(tip).add(string).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(V(0, 1, 0), d.divideScalar(len));
      m.scale.y = len;
    });
  }
}
