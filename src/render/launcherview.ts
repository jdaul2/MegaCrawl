// The Spike Launcher spell: an iron-bound battery of spikes in every open side of the wall it was built into.
import * as THREE from "three";
import { TILE } from "../constants";
import type { Ongoing } from "../game/magic";
import type { Launcher } from "../game/spellbook_b";
import { stuff } from "./surface";
import { Kit, type Proto } from "./props";
import type { Vfx } from "./vfx";
import { V, rr } from "./vfxcore";

const IRON = 0x585c66, DARK = 0x24262c, STEEL = 0x8e949f, BRASS = 0xb88a40, EMBER = 0xffa040;
/** Its middle above the floor, half its size, and how far it stands out from the wall. */
const Y = 1.15, S = 0.52, OUT = 0.14;
const HOLES: [number, number][] = [[-0.25, 0.22], [0.25, 0.22], [0, 0], [-0.25, -0.22], [0.25, -0.22]];

function build(): { frame: Proto; spike: Proto } {
  const k = new Kit();
  k.box(S * 2, S * 2, OUT, IRON, [0, 0, OUT / 2]);
  k.box(S * 1.72, S * 1.72, 0.02, DARK, [0, 0, OUT + 0.004]);
  for (const s of [-1, 1]) {
    k.box(S * 2 + 0.08, 0.11, OUT + 0.06, IRON, [0, s * (S - 0.03), (OUT + 0.06) / 2]).box(0.11, S * 2 + 0.08, OUT + 0.06, IRON, [s * (S - 0.03), 0, (OUT + 0.06) / 2]);
    // Claws that hold on to the masonry.
    for (const t of [-1, 1]) {
      k.box(0.3, 0.1, 0.07, IRON, [s * (S + 0.1), t * S * 0.6, 0.035], [0, 0, s * t * 0.35]);
      k.add(new THREE.OctahedronGeometry(0.045), BRASS, [s * (S - 0.03), t * (S - 0.03), OUT + 0.07]);
    }
    // Cogs at the sides, and the slit the magic shows through.
    k.add(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 10), BRASS, [s * (S + 0.02), 0, OUT * 0.8], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; k.box(0.045, 0.06, 0.05, BRASS, [s * (S + 0.02) + Math.sin(a) * 0.14, Math.cos(a) * 0.14, OUT * 0.8], [0, 0, -a]); }
    k.box(0.42, 0.028, 0.012, EMBER, [0, s * 0.37, OUT + 0.018], undefined, true);
  }
  for (const [x, y] of HOLES) {
    k.add(new THREE.TorusGeometry(0.085, 0.024, 6, 12), STEEL, [x, y, OUT + 0.02]);
    k.add(new THREE.TorusGeometry(0.06, 0.009, 5, 12), EMBER, [x, y, OUT + 0.028], undefined, undefined, true);
  }
  const s = new Kit();
  s.cyl(0.042, 0.042, 0.3, IRON, [0, 0, -0.08], [Math.PI / 2, 0, 0], 6).add(new THREE.ConeGeometry(0.058, 0.26, 6), STEEL, [0, 0, 0.19], [Math.PI / 2, 0, 0]);
  return { frame: k.done(), spike: s.done() };
}

let parts: { frame: Proto; spike: Proto } | undefined;
let solid: THREE.MeshStandardMaterial | undefined;

export class LauncherView {
  readonly root = new THREE.Group();
  private sides: { g: THREE.Group; spikes: THREE.Mesh[]; dx: number; dy: number }[] = [];
  private glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  private age = 0;
  private shots = 0;
  /** Seconds since it last fired, and the side that did. */
  private since = 9;
  private side = 0;
  private flying: { m: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];

  constructor(private o: Ongoing, private floor: (x: number, z: number) => number, vfx: Vfx) {
    parts ??= build();
    solid ??= stuff("metal", 0xffffff, { vertexColors: true }, 2);
    const d = o.data as Launcher;
    for (const geo of [parts.frame.solid, parts.frame.glow, parts.spike.solid]) if (geo) geo.userData.shared = true;
    for (const [dx, dy] of d.sides) {
      const g = new THREE.Group(), x = (d.x + 0.5 + dx * 0.5) * TILE, z = (d.y + 0.5 + dy * 0.5) * TILE;
      g.position.set(x, this.floor(x + dx * 0.3, z + dy * 0.3) + Y, z);
      g.rotation.y = Math.atan2(dx, dy);
      g.add(new THREE.Mesh(parts.frame.solid, solid), new THREE.Mesh(parts.frame.glow, this.glow));
      const spikes = HOLES.map(([hx, hy]) => { const s = new THREE.Mesh(parts!.spike.solid, solid); s.position.set(hx, hy, 0); g.add(s); return s; });
      this.root.add(g);
      this.sides.push({ g, spikes, dx, dy });
      this.rubble(g.position, dx, dy, vfx);
    }
  }

  private rubble(p: THREE.Vector3, dx: number, dy: number, vfx: Vfx): void {
    const at = vfx.flat(p.clone()).add(V(dx * 0.15, 0, dy * 0.15)), dir = V(dx, 0.2, dy).normalize();
    vfx.spray(at, { cols: [0xa09888, 0x807868, 0x605a50], n: 34, speed: [0.8, 2.6], life: [0.4, 0.9], size: [0.04, 0.1], dir, cone: 0.8, grav: 6, norm: true });
    vfx.spray(at, { cols: [0xa09888, 0x8a8274], n: 12, speed: [0.3, 1], life: [0.7, 1.4], size: [0.25, 0.45], grow: 2, dir, cone: 0.9, norm: true, alpha: 0.35, drag: 2 });
    vfx.light(at, EMBER, 4, 5, 0.5);
  }

  update(dt: number, time: number, vfx: Vfx): void {
    const d = this.o.data as Launcher;
    this.age += dt;
    this.since += dt;
    if (d.shots !== this.shots) {
      this.shots = d.shots;
      this.since = 0;
      const to = V(d.tx * TILE, 0, d.ty * TILE);
      // The side that faces the target fires.
      let best = -9;
      this.sides.forEach((s, i) => { const k = (d.tx - d.x - 0.5) * s.dx + (d.ty - d.y - 0.5) * s.dy; if (k > best) { best = k; this.side = i; } });
      const s = this.sides[this.side];
      to.y = this.floor(to.x, to.z) + 0.95;
      for (const i of [this.shots % 5, (this.shots + 2) % 5]) {
        const m = new THREE.Mesh(parts!.spike.solid, solid!), from = s.spikes[i].getWorldPosition(new THREE.Vector3());
        this.root.add(m);
        m.position.copy(from);
        m.lookAt(to);
        this.flying.push({ m, from, to, t: 0 });
      }
      const at = vfx.flat(s.g.position.clone()).add(V(s.dx * 0.3, 0, s.dy * 0.3));
      vfx.spray(at, { cols: [0xffe0a0, EMBER], n: 18, speed: [1.5, 4], life: [0.12, 0.3], size: [0.02, 0.05], dir: V(s.dx, 0, s.dy), cone: 0.5, drag: 2 });
      vfx.light(at, EMBER, 4, 4, 0.2);
    }
    // It pushes its way out of the wall, and folds up again in its last moments.
    const out = Math.min(1, this.age / 0.35, Math.max(0, this.o.dur - this.o.t) / 0.4), e = 1 - (1 - out) ** 3;
    this.sides.forEach((s, n) => {
      s.g.scale.set(0.6 + 0.4 * e, 0.6 + 0.4 * e, Math.max(0.01, e));
      // Spikes wait half out of their holes; after a shot they are drawn back and pushed out anew.
      const t = n === this.side ? this.since : 9, p = t < 0.06 ? 0.42 : Math.min(0.17, -0.12 + Math.max(0, t - 0.06) * 0.95);
      s.spikes.forEach((m, i) => { m.position.z = p + 0.012 * Math.sin(time * 5 + i * 1.7); });
    });
    this.glow.color.setScalar(0.65 + 0.2 * Math.sin(time * 4) + Math.max(0, 0.6 - this.since * 2));
    this.flying = this.flying.filter((f) => {
      f.t += dt / 0.11;
      if (f.t >= 1) { this.root.remove(f.m); return false; }
      f.m.position.lerpVectors(f.from, f.to, f.t);
      return true;
    });
    if (Math.random() < dt * 3) {
      const s = this.sides[Math.floor(Math.random() * this.sides.length)];
      if (s) vfx.emit({ p: vfx.flat(s.g.position.clone()).add(V(s.dx * 0.2 + s.dy * rr(-0.4, 0.4), rr(-0.4, 0.4), s.dy * 0.2 + s.dx * rr(-0.4, 0.4))), v: V(0, 0.25, 0), life: rr(0.5, 0.9), size: 0.035, size1: 0.005, colour: EMBER });
    }
  }

  /** It comes apart. */
  gone(vfx: Vfx): void {
    for (const s of this.sides) this.rubble(s.g.position, s.dx, s.dy, vfx);
  }

  dispose(): void { this.glow.dispose(); }
}
