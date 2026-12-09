// Area spells, drawn over the ground they really cover: storms that rage over a spot, auras that go with you, and waves that
// roll outwards. Started by Game.vfx("area:<look>:<radius in tiles>:<seconds>[:follow]").
import * as THREE from "three";
import { TILE } from "../constants";
import type { VfxCombat } from "./vfxcombat";
import { COLS } from "./vfxpresets";
import { R, V, pickc, randUnit, rr } from "./vfxcore";

const WAVES: Record<string, { cols: number[]; ring: number; puff: number; norm?: boolean; alpha: number; high: number }> = {
  "wave-fire": { cols: COLS.fire, ring: 0xff6020, puff: 0xff7020, alpha: 0.35, high: 1.3 },
  "wave-cold": { cols: COLS.cold, ring: 0xa0e0ff, puff: 0xc0e8ff, alpha: 0.2, high: 1.5 },
  "wave-force": { cols: [0xff80ff, 0xd0a0ff, 0xffffff], ring: 0xe090ff, puff: 0xc070ff, alpha: 0.18, high: 1.6 },
  "wave-toxic": { cols: [0x80ff30, 0xc0ff60, 0x50c020], ring: 0x80ff40, puff: 0x60a020, alpha: 0.22, high: 1.2 },
  "wave-earth": { cols: [0x9a8a74, 0x6a5c4c, 0xb8a890], ring: 0xc0a880, puff: 0x8a7a66, norm: true, alpha: 0.45, high: 0.9 },
  "wave-dark": { cols: [0x9030d0, 0x5010a0, 0xc070ff], ring: 0x8020c0, puff: 0x140820, norm: true, alpha: 0.5, high: 1.6 },
  "wave-mind": { cols: [0xff80c0, 0xffd070, 0xff60ff], ring: 0xff80d0, puff: 0xc050a0, alpha: 0.14, high: 1.7 },
  "wave-rage": { cols: [0xff3020, 0xff8040, 0xff6080], ring: 0xff3030, puff: 0xa01010, alpha: 0.2, high: 1.6 },
  "wave-warp": { cols: [0x80a0ff, 0xa080ff, 0xffffff], ring: 0x90a0ff, puff: 0x5050c0, alpha: 0.18, high: 1.7 },
  "wave-shock": { cols: COLS.elec, ring: 0xc0e0ff, puff: 0x80b0ff, alpha: 0.16, high: 1.4 },
};

const ANGLES = 40;

export class Field {
  private t = 0;
  /** How far it gets in each direction before a wall stops it. */
  private reach: number[] = [];
  private measured = -9;
  private pulse = 0;
  private theirs: boolean;

  constructor(private v: VfxCombat, private look: string, private x: number, private z: number, private r: number, private dur: number, private follow: boolean) {
    const w = WAVES[look], c = V(x, 0.06, z);
    this.theirs = !!v.other;
    if (w) {
      v.ring(c, w.ring, 0.3, r, dur, 0.9);
      v.ring(c, w.ring, 0.2, r * 0.8, dur, 0.5, true, dur * 0.15);
      v.light(V(x, 1, z), w.ring, 7, r * 1.8, dur + 0.2);
      if (look === "wave-earth") v.jolt(0.1);
    } else if (look === "hail") v.light(V(x, 2, z), 0xa0d8ff, 5, r * 2.2, dur);
    else if (look === "firestorm") v.light(V(x, 1.2, z), 0xff7020, 12, r * 2.5, dur);
  }

  private measure(): void {
    this.measured = this.t;
    const g = this.v.gore.ground;
    for (let i = 0; i < ANGLES; i++) {
      const a = (i / ANGLES) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      let d = 0;
      while (d < this.r && !g.solid(this.x + dx * (d + 0.25), this.z + dz * (d + 0.25))) d += 0.25;
      this.reach[i] = Math.min(this.r, d);
    }
  }

  private spot(a: number, d: number, y: number): THREE.Vector3 | undefined {
    const i = Math.floor((((a / (Math.PI * 2)) % 1 + 1) % 1) * ANGLES);
    return d <= this.reach[i] ? V(this.x + Math.cos(a) * d, y, this.z + Math.sin(a) * d) : undefined;
  }

  /** Somewhere in it, evenly spread over its area, if no wall is in the way. */
  private any(y: number, k = 1): THREE.Vector3 | undefined {
    return this.spot(rr(0, Math.PI * 2), Math.sqrt(R()) * this.r * k, y);
  }

  /** Returns false when it is over. */
  update(dt: number): boolean {
    this.t += dt;
    if (this.t >= this.dur) return false;
    const v = this.v;
    if (this.follow) { this.x = v.camera.position.x; this.z = v.camera.position.z; }
    if (this.t - this.measured > (this.follow ? 0.25 : 9)) this.measure();
    const k = this.t / this.dur, area = Math.PI * this.r * this.r, fade = Math.min(1, (this.dur - this.t) / 0.5);
    // `n` per second for each square metre, if the whole area is in it.
    const each = (n: number, f: () => void) => { for (let i = Math.min(60, Math.floor(n * area * fade * dt + R())); i > 0; i--) f(); };
    const beat = (secs: number) => { this.pulse += dt; if (this.pulse < secs) return false; this.pulse = 0; return true; };
    const w = WAVES[this.look];
    if (w) {
      // The front rolls outwards and leaves a thinning trail.
      const front = this.r * Math.min(1, 1 - (1 - k) ** 1.6);
      for (let n = Math.min(90, Math.ceil(front * 340 * dt)); n > 0; n--) {
        const a = rr(0, Math.PI * 2), p = this.spot(a, Math.max(0.3, front - rr(0, 0.5)), rr(0.05, w.high));
        if (!p) continue;
        const out = V(Math.cos(a), 0, Math.sin(a));
        v.emit({ p, v: out.clone().multiplyScalar(rr(0.8, 2.4)).setY(rr(0, 0.7)), life: rr(0.3, 0.7), size: rr(0.1, 0.22), size1: 0.03, colour: pickc(w.cols), drag: 2 }, w.norm && R() < 0.7);
        if (n % 3 === 0) v.emit({ p: p.clone().setY(p.y * 0.7), v: out.multiplyScalar(1.2), life: rr(0.5, 1), size: rr(0.4, 0.7), size1: 1.1, colour: w.puff, alpha: w.alpha, drag: 1.5 }, w.norm);
      }
      if (this.look === "wave-shock" && beat(0.05)) for (let i = 0; i < 3; i++) { const a = rr(0, 6.28), p = this.spot(a, front, 0.5), q = this.spot(a + 0.5, front, rr(0.2, 1.4)); if (p && q) v.arc(p, q, 0xc0e0ff, 0.12, 0.012); }
      return true;
    }
    switch (this.look) {
      case "hail": {
        // A dark cloud, and hailstones hammering down out of it.
        each(1.5, () => { const p = this.any(rr(2.3, 2.85)); if (p) v.emit({ p, v: V(rr(-0.3, 0.3), 0, rr(-0.3, 0.3)), life: rr(0.8, 1.4), size: rr(1.1, 1.8), size1: 1.9, colour: pickc([0x4a5668, 0x66748a, 0x363f50]), alpha: 1 }, true); });
        each(6.5, () => {
          const p = this.any(rr(2.3, 2.8));
          if (!p) return;
          const speed = rr(9, 13), life = p.y / speed, lean = V(rr(-0.6, 0.1), 0, rr(-0.6, 0.1));
          v.gore.spark(v.lift(p), lean.clone().multiplyScalar(0.08).setY(-1), 1, 0.02, [0xe8f6ff, 0xb0dcff], [speed, speed]);
          v.emit({ p, v: lean.clone().setY(-speed), life: life * 1.3, size: rr(0.14, 0.3), size1: 0.16, colour: 0xe8f6ff, alpha: 1.4 });
          v.after(life, () => {
            const f = V(p.x + lean.x * life, 0.05, p.z + lean.z * life);
            v.spray(f, { cols: [0xffffff, 0xb0e0ff], n: 3, speed: [1, 2.6], up: 1.4, life: [0.2, 0.45], size: [0.04, 0.08], grav: 9 });
            if (R() < 0.07) v.gore.gib(v.lift(f.setY(0.1)), V(0, 0.7, 0), { cols: [], wet: false, hard: true, glow: false, shatters: false, chunks: [{ shape: "chip", cols: [0xe0f2ff, 0xb8dcf4] }] }, 1, rr(0.05, 0.1), 0.6);
          });
        });
        each(0.35, () => { const p = this.any(rr(0.1, 0.5)); if (p) v.emit({ p, v: V(rr(-0.4, 0.4), 0.05, rr(-0.4, 0.4)), life: rr(0.7, 1.3), size: 0.6, size1: 1.2, colour: 0xc0e4ff, alpha: 0.16 }); });
        if (beat(0.45)) { v.ring(V(this.x, 0.05, this.z), 0xa0e0ff, this.r * 0.9, this.r, 0.45, 0.5); v.light(V(this.x, 2, this.z), 0xb0dcff, rr(3, 7), this.r * 2, 0.25); if (!this.theirs) v.jolt(0.015); }
        break;
      }
      case "firestorm":
        each(6, () => { const p = this.any(rr(0.05, 0.6)); if (p) v.emit({ p, v: V(rr(-0.4, 0.4), rr(1.4, 3.6), rr(-0.4, 0.4)), life: rr(0.45, 0.95), size: rr(0.5, 1), size1: 0.1, colour: pickc([0xff4a08, 0xff7010, 0xffa030]), alpha: 0.6, swirl: { cx: this.x, cz: this.z, w: 1.6 } }); });
        each(1.6, () => { const p = this.any(rr(2, 2.8)); if (p) v.gore.spark(v.lift(p), V(rr(-0.2, 0.2), -1, rr(-0.2, 0.2)), 1, 0.05, [0xffd080, 0xff8030], [7, 11]); });
        each(0.7, () => { const p = this.any(rr(1.6, 2.8)); if (p) v.emit({ p, v: V(0, 0.4, 0), life: rr(0.9, 1.6), size: 1.1, size1: 2, colour: 0x2a2420, alpha: 0.9 }, true); });
        if (beat(0.3)) v.light(V(this.x, 1.2, this.z), pickc([0xff6020, 0xff9030]), rr(6, 11), this.r * 2.2, 0.35);
        break;
      case "vortex": {
        // A funnel, wide at the top, with snow whipped round it.
        each(6, () => {
          const y = rr(0.05, 2.8), d = this.r * (0.25 + (0.75 * y) / 2.8) * rr(0.55, 1), p = this.spot(rr(0, Math.PI * 2), d, y);
          if (p) v.emit({ p, v: V(0, rr(0.1, 0.9), 0), life: rr(0.5, 1.1), size: rr(0.1, 0.22), size1: 0.06, colour: pickc(COLS.cold), alpha: 1.3, swirl: { cx: this.x, cz: this.z, w: 7 - d * 0.6 } });
        });
        each(1.6, () => { const y = rr(0.2, 2.7), p = this.spot(rr(0, Math.PI * 2), this.r * (0.08 + (0.6 * y) / 2.8) * rr(0.8, 1.1), y); if (p) v.emit({ p, life: rr(0.6, 1.1), size: 1, size1: 1.6, colour: pickc([0x90b8d8, 0xb8d8f0, 0x7098c0]), alpha: 0.42, swirl: { cx: this.x, cz: this.z, w: 4 } }); });
        if (beat(0.35)) { v.ring(V(this.x, 0.05, this.z), 0xb0e8ff, this.r, this.r * 0.25, 0.5, 0.6); v.light(V(this.x, 1.4, this.z), 0xa0dcff, 4, this.r * 2, 0.4); }
        break;
      }
      case "toxic":
        each(0.6, () => { const p = this.any(rr(0.1, 2)); if (p) v.emit({ p, v: randUnit().multiplyScalar(0.25), life: rr(0.7, 1.4), size: rr(0.08, 0.16), size1: 0.02, colour: pickc([0x80ff30, 0xc0ff60]) }); });
        each(0.07, () => { const p = this.any(rr(0.1, 1.4)); if (p) v.emit({ p, life: rr(1, 1.8), size: 1.2, size1: 2, colour: 0x60b020, alpha: 0.25 }); });
        if (beat(0.4)) v.ring(V(this.x, 0.06, this.z), 0x80ff40, 0.4, this.r, 0.9, 0.55);
        break;
      case "silence": {
        // Everything hangs still inside it. It shrinks as it fades.
        const r = this.r * (1 - k);
        each(0.5 * (1 - k), () => { const p = this.any(rr(0.1, 2.6), 1 - k); if (p) v.emit({ p, v: V(0, -0.04, 0), life: rr(1, 2), size: 0.07, size1: 0.04, colour: 0xd0d8e8, alpha: 0.9 }); });
        for (let n = Math.floor(r * 26 * dt + R()); n > 0; n--) { const p = this.spot(rr(0, Math.PI * 2), r, rr(0.05, 2.4)); if (p) v.emit({ p, life: rr(0.5, 1), size: 0.07, size1: 0.02, colour: 0xb0b8d0, alpha: 0.6 }); }
        if (beat(1) && r > 0.8) v.ring(V(this.x, 0.06, this.z), 0xa8b0c8, r, r * 0.96, 1, 0.45);
        break;
      }
      case "mud": {
        const r = 1 - k;
        each(0.9 * r, () => { const p = this.any(0.04, r); if (p) v.emit({ p, v: V(0, rr(0.1, 0.4), 0), life: rr(0.5, 1), size: rr(0.2, 0.4), size1: 0.5, colour: pickc([0x8a6238, 0x6a4c2c, 0xa8845a]), alpha: 1.2 }, true); });
        each(0.7 * r, () => { const p = this.any(0.12, r); if (p) v.emit({ p, life: 1.8, size: 1.4, size1: 1.8, colour: 0x5a4024, alpha: 1 }, true); });
        if (beat(0.6)) v.ring(V(this.x, 0.05, this.z), 0x9a7a50, 0.3, this.r * r, 0.8, 0.4);
        break;
      }
      case "frost": {
        // Ice on the walls: it creeps and crackles where the reach ends at one.
        for (let n = Math.floor(260 * fade * dt + R()); n > 0; n--) {
          const i = (R() * ANGLES) | 0, d = this.reach[i];
          if (d >= this.r - 0.1) continue;
          const a = ((i + R()) / ANGLES) * Math.PI * 2, p = V(this.x + Math.cos(a) * d, rr(0.05, 2.6), this.z + Math.sin(a) * d);
          if (R() < 0.35) v.emit({ p, v: V(-Math.cos(a) * 0.1, -0.15, -Math.sin(a) * 0.1), life: rr(0.9, 1.6), size: 0.9, size1: 1.4, colour: 0x90c8f0, alpha: 0.35 });
          else v.emit({ p, life: rr(0.5, 1.3), size: rr(0.1, 0.2), size1: 0.05, colour: pickc(COLS.cold) });
        }
        break;
      }
      case "warp":
        each(0.35, () => { const p = this.any(rr(0.2, 2.2)); if (p) v.emit({ p, life: rr(0.4, 0.9), size: rr(0.08, 0.18), size1: 0.02, colour: pickc([0x80a0ff, 0xa080ff, 0xffffff]), swirl: { cx: this.x, cz: this.z, w: rr(1, 4) } }); });
        if (beat(0.8)) v.ring(V(this.x, 1, this.z), 0x90a0ff, this.r, 0.4, 0.9, 0.35);
        break;
      case "leaves":
        each(0.35, () => { const p = this.any(rr(1.5, 2.8)); if (p) v.emit({ p, v: V(rr(-0.5, 0.5), -0.5, rr(-0.5, 0.5)), life: rr(1.6, 2.6), size: 0.08, size1: 0.07, colour: pickc([0x70b040, 0x4c8a28, 0xa0c850]), alpha: 1.2, swirl: { cx: p.x + 0.3, cz: p.z, w: rr(-2, 2) } }, true); });
        break;
      case "bog":
        each(2.5, () => { const p = this.any(rr(1, 2)); if (p) v.gore.spurt(v.lift(p), V(rr(-0.2, 0.2), -1, rr(-0.2, 0.2)), 1, [0x5a7a24, 0x7a9a30, 0x3c5418], [2, 5], 0.2, 1.6); });
        break;
      default: return false;
    }
    return true;
  }
}
