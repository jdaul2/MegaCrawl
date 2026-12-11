// A sling in your own hand. The pouch hangs from two cords; a shot whips it round over the top and lets go in front, towards
// the crosshair, and the empty pouch goes slack and swings. The hand then takes another stone and, for as long as the attack
// takes, sets it turning again, ready for the next. If you don't shoot, it winds down and hangs.
import * as THREE from "three";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const part = (t: number, a: number, b: number) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

/** How long the cords are, and how hard the pouch falls (in the view's units). */
const CORD = 0.24, FALL = 12;
/** How long the last whip round takes, and where on its way round the stone leaves: from hanging, past the back and over the top. */
const WHIP = 0.18, LET_GO = Math.PI + 0.4;
/** As parts of the attack: the hand fetches a stone, has it, and starts it turning. */
const FETCH = 0.25, LOADED = 0.45, TURN = 0.6;
/** How fast it turns while you wait, and for how long after the attack is ready. */
const SPIN = 13, HELD = 0.8;
/** The circle it turns in: down (leaning out a little) and back. */
const DOWN = V(0.22, -1, 0).normalize(), BACK = V(0, 0, 1);

export class SlingRig {
  private since = 99;
  private secs = 1;
  private tossT = 9;
  /** The hand (where the cords are tied), and the pouch, with how fast it moves. */
  private at = V();
  private pouch: THREE.Group;
  private p = V(0, -CORD, 0);
  private v = V();
  /** While it is being turned: how far round it is, how fast, and how far from the hand. */
  private driven = false;
  private turn = 0;
  private speed = 0;
  /** The last whip: where it started, how far it goes, and how fast it was turning. */
  private whip = { from: 0, by: 0, w: 0 };
  private released = true;
  private cords: THREE.Mesh[] = [];
  private stone: THREE.Object3D;
  private rest: THREE.Euler;

  /** root: what the sling is built in, with the hand among it. */
  constructor(private root: THREE.Group, private hand: THREE.Object3D, leather: THREE.Material, metal: THREE.Material) {
    this.rest = hand.rotation.clone();
    this.pouch = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), leather);
    (cup.material as THREE.Material).side = THREE.DoubleSide;
    cup.scale.set(1, 0.8, 0.75);
    this.stone = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), metal);
    this.stone.position.y = 0.004;
    this.pouch.add(cup, this.stone);
    // Each cord is a few short pieces, so it can hang slack.
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 1, 5), leather);
      m.frustumCulled = false;
      this.cords.push(m);
    }
    root.add(this.pouch, ...this.cords);
    this.update(0);
  }

  shoot(secs: number): void {
    this.since = 0;
    this.secs = Math.max(0.3, secs);
    this.tossT = 9;
    // Wherever it is, it is caught up and whipped round at least the most of a turn.
    const rel = this.p.clone().sub(this.at), from = Math.atan2(rel.dot(BACK), rel.dot(DOWN)), w = this.driven ? this.speed : 0;
    let by = (((LET_GO - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    while (by < Math.max(4, w * WHIP * 1.2)) by += Math.PI * 2;
    this.whip = { from, by, w };
    this.turn = from;
    this.driven = true;
    this.released = false;
  }

  /** Something else is thrown: the sling hand does it, and the sling hangs. */
  toss(): void { this.tossT = 0; this.let(); }

  /** It is let go of, and falls with how it was moving. */
  private let(keep = 1): void {
    if (!this.driven) return;
    this.driven = false;
    this.v.multiplyScalar(keep);
  }

  update(dt: number): void {
    dt = Math.min(dt, 0.05);
    this.since += dt;
    this.tossT += dt;
    // The rest of the attack is measured from when the stone has gone.
    const k = Math.max(0, this.since - WHIP) / Math.max(0.15, this.secs - WHIP), h = V();
    // The hand goes up and drives forward as it whips, and follows through.
    if (this.since < WHIP) {
      const a = this.since / WHIP;
      h.set(-0.03 * a, 0.05 * Math.sin(Math.PI * a) + 0.02 * a, 0.03 - 0.14 * a * a);
    } else {
      const f = 1 - part(this.since - WHIP, 0.05, 0.4);
      h.set(-0.03 * f, 0.02 * f, (0.03 - 0.14) * f);
    }
    // Then it dips to the belt for another stone.
    const mid = (FETCH + LOADED) / 2, dip = part(k, FETCH, mid) * (1 - part(k, mid, LOADED));
    h.add(V(0.05, -0.12, 0.1).multiplyScalar(dip));
    const loaded = this.since < WHIP || k > mid;
    if (this.tossT < 0.5) {
      const a = part(this.tossT, 0, 0.12) * (1 - part(this.tossT, 0.3, 0.5)), b = part(this.tossT, 0.1, 0.24);
      h.lerp(V(0.04, 0.05 + 0.12 * (1 - b), 0.22 - 0.5 * b), a);
    }
    // While it waits for the next shot it is kept turning; the hand makes small circles.
    const want = this.tossT < 0.5 || this.since < WHIP ? 0 : SPIN * part(k, TURN, 0.9) * (1 - part(this.since - this.secs, HELD, HELD + 0.4));
    if (this.driven && this.since >= WHIP) h.add(V(0, Math.cos(this.turn) * 0.012, -Math.sin(this.turn) * 0.012));
    this.at.copy(h);

    const was = this.p.clone();
    if (this.driven && !this.released) {
      // The whip round: it speeds up all the way to the moment it is let go.
      const a = Math.min(1, this.since / WHIP), { from, by, w } = this.whip, w0 = w * WHIP;
      this.turn = from + w0 * a + (by - w0) * a * a;
      this.place(CORD);
      if (dt > 0) this.v.copy(this.p).sub(was).divideScalar(dt);
      if (a >= 1) {
        // The stone is gone; the empty pouch keeps some of its speed.
        this.released = true;
        this.let(0.35);
      }
    } else if (want > 7 && loaded) {
      if (!this.driven) {
        // Caught up from wherever it hangs, and flicked round.
        const rel = this.p.clone().sub(this.at);
        this.turn = Math.atan2(rel.dot(BACK), rel.dot(DOWN));
        this.speed = 7;
        this.driven = true;
      }
      this.speed += (want - this.speed) * Math.min(1, dt * 3);
      this.turn += this.speed * dt;
      this.place(CORD);
      if (dt > 0) this.v.copy(this.p).sub(was).divideScalar(dt);
    } else {
      this.let();
      this.fall(dt);
    }
    this.stone.visible = loaded && this.tossT >= 0.3;

    this.hand.position.copy(this.at);
    // The wrist cocks back as it whips, and snaps over at the end.
    const flick = this.since < WHIP ? -0.5 * Math.sin((Math.PI * this.since) / WHIP) : 0.35 * (1 - part(this.since - WHIP, 0, 0.3));
    this.hand.rotation.set(this.rest.x + flick, this.rest.y, this.rest.z);
    const up = Math.max(0, this.at.y) * 6 + Math.max(0, -this.at.z) * 3;
    this.hand.userData.elbow = [0.42 - 0.05 * up, -0.52 + 0.12 * up, 0.12 - 0.05 * up];
    this.draw();
  }

  /** On the circle it is being turned in. */
  private place(r: number): void {
    this.p.copy(this.at).addScaledVector(DOWN, Math.cos(this.turn) * r).addScaledVector(BACK, Math.sin(this.turn) * r);
  }

  /** Swinging free on its cords, which can go slack but no longer than they are. */
  private fall(dt: number): void {
    if (dt <= 0) return;
    const q = this.root.getWorldQuaternion(new THREE.Quaternion()).invert(), down = V(0, -1, 0).applyQuaternion(q);
    for (let i = 0; i < 2; i++) {
      const s = dt / 2;
      this.v.addScaledVector(down, FALL * s).multiplyScalar(Math.exp(-1.6 * s));
      this.p.addScaledVector(this.v, s);
      const rel = this.p.clone().sub(this.at), d = rel.length();
      if (d > CORD) {
        rel.divideScalar(d);
        this.p.copy(this.at).addScaledVector(rel, CORD);
        const out = this.v.dot(rel);
        if (out > 0) this.v.addScaledVector(rel, -out);
      }
    }
  }

  private draw(): void {
    const to = this.at.clone().sub(this.p).normalize();
    this.pouch.position.copy(this.p);
    this.pouch.quaternion.setFromUnitVectors(V(0, 1, 0), to);
    const q = this.root.getWorldQuaternion(new THREE.Quaternion()).invert(), down = V(0, -1, 0).applyQuaternion(q);
    [-1, 1].forEach((s, c) => {
      const a = this.at.clone().add(V(s * 0.01, -0.012, 0)), b = V(s * 0.026, 0.01, 0).applyQuaternion(this.pouch.quaternion).add(this.p);
      // The less taut, the more it sags in the middle.
      const d = a.distanceTo(b), sag = Math.sqrt(Math.max(0, CORD * CORD - d * d)) * 0.5;
      const mid = a.clone().add(b).multiplyScalar(0.5).addScaledVector(down, sag);
      const pt = (t: number) => a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(mid, 2 * t * (1 - t)).addScaledVector(b, t * t);
      for (let i = 0; i < 4; i++) {
        const m = this.cords[c * 4 + i], p0 = pt(i / 4), p1 = pt((i + 1) / 4), dir = p1.clone().sub(p0), len = dir.length() || 1e-4;
        m.position.copy(p0).add(p1).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(V(0, 1, 0), dir.divideScalar(len));
        m.scale.y = len + 0.002;
      }
    });
  }
}
