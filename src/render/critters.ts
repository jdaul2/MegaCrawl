// Small life that is in nobody's way: rats that bolt from your light (and come to what has lain about for a while), bats that burst
// off the ceiling, fish that scatter, beetles out of a smashed barrel. Only for the eye: each screen has its own, nothing in the
// game knows of them, and they can't be aimed at or hurt.
import * as THREE from "three";
import { TILE } from "../constants";
import { F, isSolid, isWallLike } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { DRIED } from "./bodies";
import { Kit } from "./props";
import type { Terrain } from "./terrain";

type Kind = "rat" | "bat" | "fish" | "beetle";
interface Critter {
  x: number; y: number; h: number;
  vx: number; vy: number; vh: number;
  yaw: number;
  /** Seconds it has been like this, and until it does something else. */
  t: number; next: number;
  fled: boolean;
  /** 0: not there. 1: all there. */
  k: number;
  phase: number;
  size: number;
}

const MOST: Record<Kind, number> = { rat: 5, bat: 14, fish: 12, beetle: 24 };
const RATS = new Set(["BRANCH_DUNGEON", "BRANCH_ORC", "BRANCH_CRYPT", "BRANCH_LAIR", "BRANCH_VAULTS", "BRANCH_DEPTHS", "BRANCH_SEWER", "BRANCH_ELF"]);
const BATS = new Set(["BRANCH_DUNGEON", "BRANCH_LAIR", "BRANCH_CRYPT", "BRANCH_ORC", "BRANCH_DEPTHS", "BRANCH_SPIDER"]);
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const R = Math.random, rr = (a: number, b: number) => a + R() * (b - a);

const MODEL: Record<Kind, () => THREE.BufferGeometry> = {
  rat() {
    const k = new Kit(), fur = 0x2e2722, pink = 0x8a5a50;
    k.ball(0.09, fur, [0, 0.08, -0.02], [0.8, 0.85, 1.5]).ball(0.055, fur, [0, 0.085, 0.13], [0.85, 0.85, 1.3]);
    for (const s of [-1, 1]) k.ball(0.024, pink, [s * 0.036, 0.135, 0.1], [1, 1, 0.4]).box(0.02, 0.05, 0.03, fur, [s * 0.05, 0.02, 0.06]).box(0.02, 0.05, 0.04, fur, [s * 0.05, 0.02, -0.09]);
    k.box(0.014, 0.014, 0.16, pink, [0, 0.05, -0.21]).box(0.01, 0.01, 0.12, pink, [0.02, 0.03, -0.33], [0, -0.3, 0]);
    return k.done().solid!;
  },
  bat() {
    const k = new Kit(), fur = 0x241c20, skin = 0x3a2a30;
    k.ball(0.06, fur, [0, 0, 0], [0.8, 0.9, 1.3]);
    for (const s of [-1, 1]) k.box(0.2, 0.008, 0.13, skin, [s * 0.14, 0.02, 0], [0, 0, s * 0.2]).box(0.16, 0.008, 0.08, skin, [s * 0.3, 0.03, -0.02], [0, s * 0.3, s * -0.15]).box(0.02, 0.05, 0.02, fur, [s * 0.025, 0.06, 0.05]);
    return k.done().solid!;
  },
  fish() {
    const k = new Kit(), back = 0x1c3a44, belly = 0x3c6470;
    k.ball(0.1, back, [0, 0, 0], [0.45, 0.35, 1.6]).box(0.02, 0.03, 0.08, belly, [0.03, 0, -0.19], [0, 0.5, 0]).box(0.02, 0.03, 0.08, belly, [-0.03, 0, -0.19], [0, -0.5, 0]);
    return k.done().solid!;
  },
  beetle() {
    const k = new Kit();
    k.ball(0.035, 0x16120e, [0, 0.02, 0], [0.8, 0.5, 1.15]).box(0.09, 0.006, 0.012, 0x0c0a08, [0, 0.012, 0.015]).box(0.09, 0.006, 0.012, 0x0c0a08, [0, 0.012, -0.015]);
    return k.done().solid!;
  },
};

export class Critters {
  readonly group = new THREE.Group();
  private all: Record<Kind, Critter[]> = { rat: [], bat: [], fish: [], beetle: [] };
  private mesh = new Map<Kind, THREE.InstancedMesh>();
  private level?: Level;
  private look = 1.5;
  private batsIn = 12;
  /** Squeaks and flapping (audio). */
  cry?: (what: string, x: number, y: number, rate: number, volume: number) => void;

  constructor() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: 0x0a0908 });
    for (const kind of Object.keys(MOST) as Kind[]) {
      const m = new THREE.InstancedMesh(MODEL[kind](), mat, MOST[kind]);
      m.count = 0;
      m.frustumCulled = false;
      this.mesh.set(kind, m);
      this.group.add(m);
    }
  }

  private add(kind: Kind, o: Partial<Critter> & { x: number; y: number; h: number }): Critter | undefined {
    if (this.all[kind].length >= MOST[kind]) return undefined;
    const c: Critter = { vx: 0, vy: 0, vh: 0, yaw: R() * 6.28, t: 0, next: rr(0.5, 2), fled: false, k: 0, phase: R() * 10, size: rr(0.85, 1.2), ...o };
    this.all[kind].push(c);
    return c;
  }

  /** Something has been smashed: what lived in it looks for another home. */
  burst(x: number, y: number, h: number): void {
    for (let i = 0, n = 5 + Math.floor(R() * 5); i < n; i++) {
      const a = R() * 6.28, s = rr(0.9, 1.9);
      this.add("beetle", { x: x + Math.cos(a) * 0.1, y: y + Math.sin(a) * 0.1, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, k: 1, fled: true, next: rr(1.1, 2.2) });
    }
  }

  /** A loud noise there: whatever hangs from the ceiling nearby leaves. */
  startle(x: number, y: number, far = 7): void {
    for (const b of this.all.bat) if (!b.fled && Math.hypot(b.x - x, b.y - y) < far) this.fly(b, x, y);
    for (const r of this.all.rat) if (!r.fled && Math.hypot(r.x - x, r.y - y) < far) this.bolt(r, x, y);
  }

  private fly(b: Critter, x: number, y: number): void {
    const a = Math.atan2(b.y - y, b.x - x) + rr(-0.9, 0.9), s = rr(2.6, 4);
    Object.assign(b, { fled: true, t: 0, next: rr(2.2, 3.6), vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: -rr(0.5, 1.2) });
    if (R() < 0.35) this.cry?.("mon_small", b.x, b.y, rr(1.9, 2.4), 0.16);
  }
  private bolt(r: Critter, x: number, y: number): void {
    const a = Math.atan2(r.y - y, r.x - x) + rr(-0.6, 0.6);
    Object.assign(r, { fled: true, t: 0, next: rr(1.3, 2.2), vx: Math.cos(a) * 2.6, vy: Math.sin(a) * 2.6 });
    if (R() < 0.5) this.cry?.("mon_small", r.x, r.y, rr(1.7, 2.1), 0.14);
  }

  /** `px`, `py`: where you are, and `dx`, `dy` the way you look. */
  update(dt: number, l: Level, T: Terrain, px: number, py: number, dx: number, dy: number, time: number): void {
    if (this.level !== l) {
      this.level = l;
      for (const k of Object.keys(this.all) as Kind[]) this.all[k] = [];
      this.look = 0.8;
      this.batsIn = rr(6, 25);
    }
    if (dt > 0) {
      if ((this.look -= dt) <= 0) { this.look = 0.7; this.settle(l, T, px, py, dx, dy); }
      this.batsIn -= dt;
      for (const kind of Object.keys(this.all) as Kind[]) this.all[kind] = this.all[kind].filter((c) => this.live(kind, c, dt, l, T, px, py, dx, dy));
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (const [kind, mesh] of this.mesh) {
      const a = this.all[kind];
      a.forEach((c, i) => {
        const z = c.size * Math.min(1, c.k), still = kind === "bat" && !c.fled, run = c.fled || Math.hypot(c.vx, c.vy) > 0.2;
        p.set(c.x * TILE, c.h + (kind === "rat" && run ? Math.abs(Math.sin(time * 22 + c.phase)) * 0.03 : 0), c.y * TILE);
        // They hang head down with their wings folded, and beat them when they fly.
        q.setFromEuler(e.set(still ? Math.PI * 0.5 : kind === "rat" && !run ? -0.12 * Math.max(0, Math.sin(time * 2 + c.phase)) : 0, c.yaw, kind === "fish" ? 0 : 0, "YXZ"));
        s.set(z * (still ? 0.3 : kind === "bat" ? 0.55 + 0.45 * Math.sin(time * 34 + c.phase) : 1), z, z);
        mesh.setMatrixAt(i, m.compose(p, q, s));
      });
      mesh.count = a.length;
      mesh.visible = a.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Who turns up, out of your sight or far enough away. */
  private settle(l: Level, T: Terrain, px: number, py: number, dx: number, dy: number): void {
    const at = (far: number): [number, number] => { const a = R() * 6.28, d = rr(4.5, far); return [Math.floor(px + Math.cos(a) * d), Math.floor(py + Math.sin(a) * d)]; };
    const unseen = (x: number, y: number) => { const ox = x + 0.5 - px, oy = y + 0.5 - py, d = Math.hypot(ox, oy); return d > 8 || (ox * dx + oy * dy) / d < 0.3 || !l.los(Math.floor(px), Math.floor(py), x, y, 12); };
    if (RATS.has(l.branch) && this.all.rat.length < 3) {
      // What has lain there for a while draws them.
      const old = l.marks?.remains.filter((r) => l.since !== undefined && Math.hypot(r.x - px, r.y - py) < 10 && this.now - r.t > DRIED) ?? [];
      const b = old.length && R() < 0.5 ? old[Math.floor(R() * old.length)] : undefined;
      if (b) { if (unseen(Math.floor(b.x), Math.floor(b.y))) this.add("rat", { x: b.x + rr(-0.3, 0.3), y: b.y + rr(-0.3, 0.3), h: T.standAt(b.x * TILE, b.y * TILE), next: rr(6, 15) }); }
      else if (R() < 0.16) {
        const [x, y] = at(10), w = DIRS.find(([a, c]) => l.inBounds(x, y) && isWallLike(l.get(x + a, y + c)));
        if (w && l.get(x, y) === F.FLOOR && !l.monsterAt(x, y) && unseen(x, y)) { const rx = x + 0.5 + w[0] * 0.36, ry = y + 0.5 + w[1] * 0.36; this.add("rat", { x: rx, y: ry, h: T.standAt(rx * TILE, ry * TILE) }); }
      }
    }
    if (BATS.has(l.branch) && !T.sky && this.batsIn <= 0 && !this.all.bat.length) {
      for (let n = 0; n < 8; n++) {
        const [x, y] = at(10);
        if (!l.inBounds(x, y) || l.get(x, y) !== F.FLOOR || !unseen(x, y) || !T.roofed(x, y) || DIRS.some(([a, b]) => isSolid(l.get(x + a, y + b)))) continue;
        for (let i = 0, k = 5 + Math.floor(R() * 5); i < k; i++) { const bx = x + 0.5 + rr(-0.5, 0.5), by = y + 0.5 + rr(-0.5, 0.5); this.add("bat", { x: bx, y: by, h: T.ceiling(x, y) - 0.12, next: 60 }); }
        this.batsIn = rr(70, 160);
        break;
      }
    }
    if (this.all.fish.length < 6) {
      const [x, y] = at(8), wet = (a: number, b: number) => l.inBounds(a, b) && (l.get(a, b) === F.SHALLOW_WATER || l.get(a, b) === F.DEEP_WATER);
      if (wet(x, y) && DIRS.every(([a, b]) => wet(x + a, y + b)) && (l.branch === "BRANCH_SHOALS" || R() < 0.25)) {
        const yaw = R() * 6.28;
        for (let i = 0, k = 4 + Math.floor(R() * 3); i < k; i++) this.add("fish", { x: x + rr(0.1, 0.9), y: y + rr(0.1, 0.9), h: T.surfaceAt(x, y) + 0.012, yaw, next: rr(3, 8) });
      }
    }
  }

  /** The game's time, for how long something has lain there. */
  now = 0;

  private live(kind: Kind, c: Critter, dt: number, l: Level, T: Terrain, px: number, py: number, dx: number, dy: number): boolean {
    c.t += dt;
    const ox = c.x - px, oy = c.y - py, d = Math.hypot(ox, oy), ending = c.fled && c.t > c.next;
    c.k = ending ? c.k - dt * 4 : Math.min(1, c.k + dt * 3);
    if (c.k <= 0 || d > 15) return false;
    const lit = d < 2.6 || d < 5 && (ox * dx + oy * dy) / d > 0.93;
    const step = (free: (f: F) => boolean): boolean => {
      const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
      let hit = false;
      if (free(l.get(Math.floor(nx), Math.floor(c.y)))) c.x = nx; else { c.vx *= -0.2; hit = true; }
      if (free(l.get(Math.floor(c.x), Math.floor(ny)))) c.y = ny; else { c.vy *= -0.2; hit = true; }
      if (Math.hypot(c.vx, c.vy) > 0.05) c.yaw = Math.atan2(c.vx, c.vy);
      return hit;
    };
    const dry = (f: F) => !isSolid(f) && f !== F.DEEP_WATER && f !== F.SHALLOW_WATER && f !== F.LAVA;
    if (kind === "rat") {
      if (!c.fled && lit) this.bolt(c, px, py);
      if (!c.fled && c.t > c.next) {
        // A short dash along, and then it sits up again.
        const going = Math.hypot(c.vx, c.vy) > 0.2, a = R() * 6.28;
        c.vx = going ? 0 : Math.cos(a) * 1.3;
        c.vy = going ? 0 : Math.sin(a) * 1.3;
        c.t = 0;
        c.next = going ? rr(1, 4) : rr(0.15, 0.4);
      }
      // At a wall it has found its hole.
      if (step(dry) && c.fled && c.t > 0.5) c.next = Math.min(c.next, c.t);
      c.h = T.standAt(c.x * TILE, c.y * TILE);
    } else if (kind === "beetle") {
      if (R() < dt * 5) { const a = Math.atan2(c.vy, c.vx) + rr(-1, 1), s = Math.hypot(c.vx, c.vy); c.vx = Math.cos(a) * s; c.vy = Math.sin(a) * s; }
      step(dry);
      c.h = T.standAt(c.x * TILE, c.y * TILE);
    } else if (kind === "bat") {
      if (!c.fled) { if (d < 3.4 || c.t > c.next) this.fly(c, px, py); return true; }
      const a = Math.atan2(c.vy, c.vx) + Math.sin(c.t * 5 + c.phase) * dt * 5, s = Math.hypot(c.vx, c.vy);
      c.vx = Math.cos(a) * s;
      c.vy = Math.sin(a) * s;
      if (step((f) => !isSolid(f))) { c.vx = -c.vx * 5 + rr(-1, 1); c.vy = -c.vy * 5 + rr(-1, 1); const k = 3 / (Math.hypot(c.vx, c.vy) || 1); c.vx *= k; c.vy *= k; }
      const cx = Math.floor(c.x), cy = Math.floor(c.y), top = T.roofed(cx, cy) ? T.ceiling(cx, cy) - 0.2 : 4, low = T.standAt(c.x * TILE, c.y * TILE) + 1.5;
      c.vh += Math.sin(c.t * 7 + c.phase) * dt * 5;
      c.h = Math.max(low, Math.min(top, c.h + c.vh * dt));
    } else {
      if (!c.fled && d < 2.2) { const a = Math.atan2(oy, ox) + rr(-0.8, 0.8), s = rr(2, 3.2); Object.assign(c, { fled: true, t: 0, next: rr(0.7, 1.3), vx: Math.cos(a) * s, vy: Math.sin(a) * s }); }
      if (!c.fled) { const a = c.yaw + Math.sin(c.t * 0.6 + c.phase * 0.2) * dt * 1.4; c.vx = Math.sin(a) * 0.35; c.vy = Math.cos(a) * 0.35; }
      if (step((f) => f === F.SHALLOW_WATER || f === F.DEEP_WATER) && !c.fled) c.yaw += Math.PI * 0.8;
    }
    return true;
  }
}
