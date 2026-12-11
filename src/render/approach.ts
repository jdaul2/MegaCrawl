// Fliers on their way in from the sky to a balcony (game/arrivals.ts): seen far out first, gliding nearer until they land
// on the ledge, where the creature itself takes over.
//
// Out beyond the air around a balcony everything is hidden by the painted sky (outlook.ts). So one that is further off
// than that is drawn smaller and nearer, on the same line of sight from the eye: from here it looks just the same.
import * as THREE from "three";
import { TILE } from "../constants";
import { DATA } from "../data";
import { AIR_DOWN } from "./terrain";
import { AIR_OUT, AIR_SIDE, type Balcony, balconyCell } from "../dungeon/balcony";
import type { Level } from "../dungeon/level";
import { Monster } from "../game/monster";
import { MonsterView } from "./monsters";
import type { Terrain } from "./terrain";

/** Where it sets off from: tiles out from the ledge, and to the side; and world units above it. */
const OUT = 40, SIDE = 16, UP = 12;

interface Flight { m: Monster; v: MonsterView; b: Balcony; from: number; at: number; seed: number }

const hash = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

export class Approaches {
  private flights = new Map<string, Flight>();
  /** Those that have just landed, by balcony: which way they faced, until when. */
  private landed = new Map<number, { yaw: number; until: number }>();

  constructor(private scene: THREE.Scene) {}

  update(dt: number, time: number, level: Level, terrain: Terrain | undefined, cam: THREE.Vector3): void {
    const want = new Set<string>();
    for (const a of level.incoming ?? []) {
      const b = level.balconies[a.b], def = DATA.monsters[a.id];
      if (!b || !def || !terrain) continue;
      const key = `${a.id}:${a.b}:${a.from}`;
      want.add(key);
      let f = this.flights.get(key);
      if (!f) {
        const [x, y] = balconyCell(b, 2, 0), m = new Monster(def, x, y);
        m.state = "wander";
        const v = new MonsterView(m);
        this.scene.add(v.root);
        f = { m, v, b, from: a.from, at: a.at, seed: a.from * 7.31 + a.b };
        this.flights.set(key, f);
      }
      this.fly(f, dt, time, terrain, cam);
    }
    for (const [key, f] of this.flights) {
      if (want.has(key)) continue;
      // It has landed: the creature itself turns up on the ledge now.
      this.landed.set(level.balconies.indexOf(f.b), { yaw: f.v.parts.root.rotation.y, until: time + 3 });
      this.drop(key, f);
    }
  }

  /** A creature that has just turned up on a ledge faces the way it was flying. */
  handOver(level: Level, m: Monster, v: MonsterView, time: number): void {
    for (const [i, l] of this.landed) {
      const b = level.balconies[i];
      if (!b || l.until < time) { this.landed.delete(i); continue; }
      const [x, y] = balconyCell(b, 2, 0);
      if (Math.abs(m.px - (x + 0.5)) <= 1.6 && Math.abs(m.py - (y + 0.5)) <= 1.6) { v.parts.root.rotation.y = l.yaw; this.landed.delete(i); return; }
    }
  }

  clear(): void {
    for (const [key, f] of this.flights) this.drop(key, f);
    this.landed.clear();
  }

  private drop(key: string, f: Flight): void {
    this.scene.remove(f.v.root);
    f.v.dispose();
    this.flights.delete(key);
  }

  private fly(f: Flight, dt: number, time: number, T: Terrain, cam: THREE.Vector3): void {
    const { b, m, v } = f, [cx, cy] = balconyCell(b, 2, 0);
    // Quickly at first, slowing as it comes in to land; weaving and rising and falling on the way.
    const k = Math.max(0, Math.min(1, (time - f.from) / Math.max(0.1, f.at - f.from))), left = (1 - k) ** 1.5;
    const side = (hash(f.seed) < 0.5 ? -1 : 1) * (0.4 + 0.6 * hash(f.seed + 1)) * SIDE, up = (hash(f.seed + 2) - 0.25) * UP;
    const out = OUT * left + 0.3 * Math.sin(time * 0.7 + f.seed) * left;
    const across = side * left ** 1.3 + Math.sin(time * 0.45 + f.seed * 3) * 3 * left;
    m.px = cx + 0.5 + b.dx * out - b.dy * across;
    m.py = cy + 0.5 + b.dy * out + b.dx * across;
    v.update(dt, time, cam, true, undefined, false);
    const floor = T.rest(cx + 0.5, cy + 0.5, false);
    v.root.position.y = floor + up * left ** 1.2 + Math.sin(time * 1.3 + f.seed) * 0.4 * left;
    v.root.scale.setScalar(1);
    // Beyond the air around the balcony: nearer and smaller, on the same line of sight.
    const p = v.root.position, d = p.clone().sub(cam), far = d.length();
    const exit = this.exit(b, T, cam, d.clone().divideScalar(far || 1));
    if (exit === undefined) { v.root.visible = false; return; }
    if (far > exit - 0.2) {
      const s = Math.max(0.001, (exit - 0.2) / (far + v.top + 1));
      p.copy(cam).addScaledVector(d, s);
      v.root.scale.setScalar(s);
    }
  }

  /** How far from the eye a line of sight leaves the air around a balcony, if it passes through it. */
  private exit(b: Balcony, T: Terrain, o: THREE.Vector3, d: THREE.Vector3): number | undefined {
    const [ax, ay] = balconyCell(b, 1, 0), [cx, cy] = balconyCell(b, 2, 0), floor = T.ground(cx + 0.5, cy + 0.5);
    // In the balcony's own terms: out from the face of the wall, to the side, and up (as outlook.ts draws its sky).
    const fx = (ax + 0.5 + b.dx * 0.5) * TILE, fz = (ay + 0.5 + b.dy * 0.5) * TILE;
    const ou = (o.x - fx) * b.dx + (o.z - fz) * b.dy, os = -(o.x - fx) * b.dy + (o.z - fz) * b.dx;
    const du = d.x * b.dx + d.z * b.dy, ds = -d.x * b.dy + d.z * b.dx;
    const w = (AIR_SIDE + 0.5) * TILE, slabs: [number, number, number, number][] = [
      [ou, du, 0, (AIR_OUT - 1) * TILE], [os, ds, -w, w], [o.y, d.y, floor - AIR_DOWN, T.ceiling(cx, cy)],
    ];
    let lo = 0, hi = Infinity;
    for (const [p, v, a, z] of slabs) {
      if (Math.abs(v) < 1e-9) { if (p < a || p > z) return undefined; continue; }
      const t0 = (a - p) / v, t1 = (z - p) / v;
      lo = Math.max(lo, Math.min(t0, t1));
      hi = Math.min(hi, Math.max(t0, t1));
    }
    return lo < hi ? hi : undefined;
  }
}
