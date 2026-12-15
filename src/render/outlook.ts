// Windows and balconies in the outermost walls of indoor levels, and the daylight, moonlight or hellglow they let in.
//
// Windows are only drawn: the wall stays solid. Balconies are part of the level (dungeon/balcony.ts). Behind every opening
// stands a surface painted with the sky as seen in each pixel's direction. It looks infinitely far away, yet it hides
// whatever other rooms lie behind it. As in decor.ts, everything is chosen by a hash of its position.
import { ROOF_X, ROOF_Y, isRoof, moonWay, skySeed } from "../dungeon/roof";
import * as THREE from "three";
import { GXM, GYM, TILE, WALL_HEIGHT } from "../constants";
import { AIR_OUT, AIR_SIDE, balconyCell, facesOut } from "../dungeon/balcony";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { WALLED } from "../game/setpieces";
import { skyPortalMaterial, sunDirection } from "./sky";
import { AIR_DOWN, AIR_UP, type Terrain, hash2 } from "./terrain";
import { type Sky, outlooks, skyOver } from "./themes";

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
/** Pilasters stand on every 4th tile (BAY in decor.ts); windows go in the three between them. */
const BAY = 4;
/** Rough openings are at least this many tiles apart. */
const CAVE_SPACING = 6;

export interface Opening {
  /** The floor cell in front of it and the direction out. */
  x: number; y: number; dx: number; dy: number; dir: number;
  /** An overlook reaches down to the floor and has a railing. */
  kind: "window" | "overlook" | "hole";
  /** Outline: for each position along the wall (world units from the middle, see `at`) the lower and upper edge. */
  s: number[]; lo: number[]; hi: number[];
  depth: number;
  /** Carries the light for its group. */
  lead: boolean;
}

/** Light falling in: an outline in the plane of the wall, swept along `dir` until it meets the floor. */
export interface Beam { outline: THREE.Vector3[]; dir: THREE.Vector3; floor: number; colour: number; strength: number; cx: number; cy: number }
export interface SkyLight { pos: THREE.Vector3; colour: number; power: number; cx: number; cy: number }

/** A point in front of a wall: `s` along it, `h` up (absolute), `z` into the room (negative: into the wall). */
export function at(f: { x: number; y: number; dx: number; dy: number }, s: number, h: number, z: number): THREE.Vector3 {
  return new THREE.Vector3((f.x + 0.5 + f.dx * 0.5) * TILE - f.dy * s - f.dx * z, h, (f.y + 0.5 + f.dy * 0.5) * TILE + f.dx * s - f.dy * z);
}

interface Mesh { pos: number[]; uv: number[]; col: number[] }

/**
 * A wall face from corner A to B with an opening cut into it, and the inner sides of the opening. `rows` are the shading
 * steps from the floor (0) to the ceiling (1).
 */
export function cutWall(b: Mesh, o: Opening, A: readonly [number, number], B: readonly [number, number], lo: [number, number], hi: [number, number], rows: [number, number][], tone: number): void {
  const a0 = at(o, 0, 0, 0), ux = B[0] - A[0], uy = B[1] - A[1];
  /** Position along the wall as a fraction from A to B. */
  const t = (s: number) => { const p = at(o, s, 0, 0); return (p.x / TILE - A[0]) * ux + (p.z / TILE - A[1]) * uy; };
  const shade = (k: number) => {
    for (let i = 1; i < rows.length; i++) if (k <= rows[i][0]) return rows[i - 1][1] + (rows[i][1] - rows[i - 1][1]) * ((k - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]));
    return rows[rows.length - 1][1];
  };
  const floor = (q: number) => lo[0] + (lo[1] - lo[0]) * q, span = (q: number) => hi[0] + (hi[1] - hi[0]) * q - floor(q);
  const vert = (q: number, k: number) => {
    const h = floor(q) + span(q) * k, c = shade(k) * tone;
    b.pos.push((A[0] + ux * q) * TILE, h, (A[1] + uy * q) * TILE);
    b.uv.push(1 - q, h / TILE);
    b.col.push(c, c, c);
  };
  /** The part of the wall between two positions, from heights l to h (given at each end). */
  const piece = (q0: number, q1: number, l0: number, l1: number, h0: number, h1: number) => {
    const frac = (q: number, h: number) => Math.max(0, Math.min(1, (h - floor(q)) / span(q)));
    const a = frac(q0, l0), c = frac(q1, l1), d = frac(q0, h0), e = frac(q1, h1);
    for (let i = 1; i < rows.length; i++) {
      const k0 = rows[i - 1][0], k1 = rows[i][0], clip = (k: number, from: number, to: number) => Math.max(from, Math.min(to, k));
      const p0 = clip(k0, a, d), p1 = clip(k1, a, d), r0 = clip(k0, c, e), r1 = clip(k1, c, e);
      if (p1 - p0 < 1e-5 && r1 - r0 < 1e-5) continue;
      vert(q0, p0); vert(q0, p1); vert(q1, r0);
      vert(q1, r0); vert(q0, p1); vert(q1, r1);
    }
  };
  const cols = o.s.map((s, i) => ({ q: t(s), l: o.lo[i], h: o.hi[i] })).sort((x, y) => x.q - y.q);
  const first = cols[0], last = cols[cols.length - 1], LOW = -1e3, HIGH = 1e3;
  piece(0, first.q, LOW, LOW, HIGH, HIGH);
  piece(last.q, 1, LOW, LOW, HIGH, HIGH);
  for (let i = 1; i < cols.length; i++) {
    const p = cols[i - 1], n = cols[i];
    piece(p.q, n.q, LOW, LOW, p.l, n.l);
    piece(p.q, n.q, p.h, n.h, HIGH, HIGH);
  }
  // The sides of the hole, brightest towards the outside.
  const mid = at(o, 0, (Math.min(...o.lo) + Math.max(...o.hi)) / 2, -o.depth / 2);
  const inner = (s0: number, h0: number, s1: number, h1: number) => {
    const p = [at(o, s0, h0, 0), at(o, s1, h1, 0), at(o, s1, h1, -o.depth), at(o, s0, h0, -o.depth)];
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    const order = n.dot(mid.clone().sub(p[0])) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const len = Math.hypot(s1 - s0, h1 - h0) / TILE, uv = [[0, 0], [len, 0], [len, o.depth / TILE], [0, o.depth / TILE]];
    for (const i of order) {
      const c = i > 1 ? 1.5 : 0.95;
      b.pos.push(p[i].x, p[i].y, p[i].z);
      b.uv.push(uv[i][0] + (a0.x + a0.z) * 0.1, uv[i][1]);
      b.col.push(c, c, c);
    }
  };
  const n = o.s.length - 1;
  for (let i = 1; i <= n; i++) { inner(o.s[i - 1], o.lo[i - 1], o.s[i], o.lo[i]); inner(o.s[i - 1], o.hi[i - 1], o.s[i], o.hi[i]); }
  for (const i of [0, n]) if (o.hi[i] - o.lo[i] > 0.01) inner(o.s[i], o.lo[i], o.s[i], o.hi[i]);
}

export class Outlook {
  readonly group = new THREE.Group();
  readonly openings = new Map<string, Opening>();
  readonly beams: Beam[] = [];
  readonly lights: SkyLight[] = [];
  readonly sky: Sky;
  readonly sun: THREE.Vector3;
  private disposables: { dispose(): void }[] = [];
  private mat?: THREE.ShaderMaterial;
  /** Wall cells with a window in them. */
  private cells = new Set<number>();

  /** Undefined where a level has no outside. */
  static of(level: Level, terrain: Terrain): Outlook | undefined {
    const sky = outlooks(level.branch) && skyOver(level.branch, level.depth);
    return sky ? new Outlook(level, terrain, sky) : undefined;
  }

  private constructor(private level: Level, private terrain: Terrain, sky: Sky) {
    this.sky = sky;
    this.sun = sunDirection(this.sky);
    // The top of the tower has no walls to put windows in: the sky is all round it.
    if (isRoof(level)) { /* below */ } else if (terrain.theme.built) this.planMasonry();
    else this.planCave();
    const quads: number[] = [], faces: number[] = [];
    /** The outer face of the wall an opening is in, and its floor: for the fortress outside (sky.ts). */
    let face = [0, 0, 0, 0];
    const faceOf = (f: { x: number; y: number; dx: number; dy: number }, out: number, floor: number) => { const p = at(f, 0, 0, -out); face = [f.dx, f.dy, f.dx * p.x + f.dy * p.z, floor]; };
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => { for (const p of [a, b, c, a, c, d]) { quads.push(p.x, p.y, p.z); faces.push(...face); } };
    let lowest = Infinity;
    for (const o of this.openings.values()) {
      faceOf(o, TILE, terrain.ground(o.x + 0.5, o.y + 0.5));
      lowest = Math.min(lowest, face[3]);
      this.cells.add(level.idx(o.x + o.dx, o.y + o.dy));
      const l = Math.min(...o.lo) - 0.02, h = Math.max(...o.hi) + 0.02, s0 = o.s[0] - 0.02, s1 = o.s[o.s.length - 1] + 0.02, z = -o.depth;
      quad(at(o, s0, l, z), at(o, s1, l, z), at(o, s1, h, z), at(o, s0, h, z));
      const outline = [...o.s.map((s, i) => at(o, s, o.lo[i], 0)), ...o.s.map((s, i) => at(o, s, o.hi[i], 0)).reverse()];
      this.light(o, outline, terrain.ground(o.x + 0.5, o.y + 0.5), o.kind === "overlook" ? 1.2 : 1, o.lead ? (o.kind === "overlook" ? 1.2 : 0.9) : 0);
    }
    for (const b of level.balconies ?? []) {
      const [ax, ay] = balconyCell(b, 1, 0), arch = { x: ax, y: ay, dx: b.dx, dy: b.dy };
      const [dx, dy] = balconyCell(b, 2, 0), floor = terrain.ground(dx + 0.5, dy + 0.5);
      faceOf(arch, 0, floor);
      lowest = Math.min(lowest, floor);
      // Just inside the walls of whatever lies beyond.
      const w = (AIR_SIDE + 0.5) * TILE - 0.04, z = -(AIR_OUT - 1) * TILE + 0.04, l = floor - AIR_DOWN, h = terrain.ceiling(dx, dy);
      const p = (s: number, y: number, d: number) => at(arch, s, y, d);
      quad(p(-w, l, z), p(w, l, z), p(w, h, z), p(-w, h, z));
      for (const s of [-w, w]) quad(p(s, l, 0), p(s, l, z), p(s, h, z), p(s, h, 0));
      for (const y of [l, h]) quad(p(-w, y, 0), p(w, y, 0), p(w, y, z), p(-w, y, z));
      const e = 1.5 * TILE, top = terrain.ceiling(ax, ay), foot = terrain.ground(ax + 0.5, ay + 0.5);
      this.light(arch, [p(-e, foot, 0), p(e, foot, 0), p(e, top, 0), p(-e, top, 0)], foot, 1, 1.3);
      // The sky lights the ledge from above.
      this.lights.push({ pos: p(0, floor + WALL_HEIGHT + 0.8, -TILE * 0.8), colour: this.skyColour(0.35), power: 6 + this.sky.power * 3, cx: dx, cy: dy });
    }
    if (isRoof(level)) {
      // A box round the roof, well beyond the railing and the tower's own walls, and no face of a fortress on it.
      const floor = terrain.ground(ROOF_X + 0.5, ROOF_Y + 0.5), cx = (ROOF_X + 0.5) * TILE, cz = (ROOF_Y + 0.5) * TILE, R = 15, lo = floor - 24, hi = floor + 22;
      face = [0, 0, 0, floor];
      lowest = floor;
      const P = (x: number, y: number, z: number) => new THREE.Vector3(cx + x * R, y, cz + z * R);
      for (const a of [-1, 1]) {
        quad(P(a, lo, -1), P(a, lo, 1), P(a, hi, 1), P(a, hi, -1));
        quad(P(-1, lo, a), P(1, lo, a), P(1, hi, a), P(-1, hi, a));
      }
      for (const y of [lo, hi]) quad(P(-1, y, -1), P(1, y, -1), P(1, y, 1), P(-1, y, 1));
      // The moon lights the roof.
      const [mx, my, mz] = moonWay();
      this.lights.push({ pos: new THREE.Vector3(cx + mx * 6, floor + 2 + my * 6, cz + mz * 6), colour: this.skyColour(0.55), power: 9 + this.sky.power * 3, cx: ROOF_X, cy: ROOF_Y });
    }
    if (!quads.length) return;
    // From the top of the tower, the same spires as over the first floor.
    const seed = isRoof(level) ? skySeed("BRANCH_DUNGEON", 1) : skySeed(level.branch, level.depth);
    this.mat = this.track(skyPortalMaterial(this.sky, {
      map: [0, 0, GXM * TILE, GYM * TILE], above: Math.max(0, level.depth - 1), xBand: level.cartoBelow ?? 0, built: !!terrain.theme.built,
      cloudY: lowest - 58 - hash2(seed, 3) * 14, stone: terrain.theme.built ? 0x8c8478 : 0x6c5c4c, seed: seed % 97, roof: isRoof(level),
    }));
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(quads, 3));
    geo.setAttribute("aFace", new THREE.Float32BufferAttribute(faces, 4));
    const mesh = new THREE.Mesh(geo, this.mat);
    this.group.add(mesh);
    this.addBeams();
  }

  /** Is this wall cell pierced by a window (nothing sticks to it)? */
  pierced(x: number, y: number): boolean {
    return this.level.inBounds(x, y) && this.cells.has(this.level.idx(x, y));
  }

  get(x: number, y: number, dx: number, dy: number): Opening | undefined {
    return this.openings.get(`${x},${y},${DIRS.findIndex(([a, b]) => a === dx && b === dy)}`);
  }

  update(time: number): void {
    if (this.mat) this.mat.uniforms.uTime.value = time;
  }

  /** The colour of the stone the outside of the fortress is built of. */
  stone(hex: number): void {
    this.mat?.uniforms.uStone.value.setHex(hex).multiplyScalar(1.15);
  }

  /** The texture of the level's walls, for the outside of them. */
  wall(tex: THREE.Texture | null): void {
    if (!this.mat) return;
    this.mat.uniforms.uWall.value = tex;
    this.mat.uniforms.uHasWall.value = tex ? 1 : 0;
  }

  /** Weather outside: how overcast (0 to 1), lightning, and how hard it rains, snows or mists (0 to 1). */
  weather(w: { gloom: number; flash: number; rain: number; snow: number; mist: number }): void {
    if (!this.mat) return;
    const u = this.mat.uniforms;
    u.uGloom.value = w.gloom; u.uFlash.value = w.flash; u.uRain.value = w.rain; u.uSnow.value = w.snow; u.uMist.value = w.mist;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.group.clear();
  }

  private track<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  // ---------------------------------------------------------------- where

  private eligible(x: number, y: number, dx: number, dy: number): boolean {
    const l = this.level, T = this.terrain;
    // Boards, signs, dials and the like hang on a wall, not across a window.
    if (l.pieces?.some((p) => p.x === x + dx && p.y === y + dy && WALLED.has(p.kind))) return false;
    if (!l.inBounds(x, y) || l.get(x, y) !== F.FLOOR || T.deck(x, y) || !facesOut(l, x, y, dx, dy)) return false;
    const f = l.get(x + dx, y + dy);
    if (f === F.CLEAR_ROCK || f === F.CLEAR_STONE || f === F.CLEAR_PERMAROCK) return false;
    // Not in a wall that a balcony's surroundings already take up, nor around a corner from one.
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (T.air(x + dx + ox, y + dy + oy) || T.deck(x + ox, y + oy)) return false;
    return !(l.balconies ?? []).some((b) => Math.hypot(b.x - x, b.y - y) < 4);
  }

  private planMasonry(): void {
    const pointed = hash2(this.level.depth, this.level.branch.length * 3) < 0.5;
    DIRS.forEach(([dx, dy], dir) => {
      const along = dx ? GYM : GXM, across = dx ? GXM : GYM;
      for (let line = 1; line < across - 1; line++) for (let mid = BAY - 1; mid < along; mid += BAY) {
        const h = hash2(mid * 13 + dir * 5, line * 17 + this.level.depth * 3);
        if (h > 0.15) continue;
        const cell = (i: number): [number, number] => (dx ? [line, mid + i] : [mid + i, line]);
        const fit = [-1, 0, 1].filter((i) => this.eligible(...cell(i), dx, dy));
        if (!fit.includes(0)) continue;
        const all = fit.length === 3, kind = all && h < 0.055 ? "overlook" : "window";
        for (const i of all && h < 0.1 ? fit : [0]) this.add(...cell(i), dir, kind, i === 0, pointed);
      }
    });
  }

  private planCave(): void {
    const score = new Map<number, { x: number; y: number; dir: number; v: number }>();
    for (let y = 1; y < GYM - 1; y++) for (let x = 1; x < GXM - 1; x++) DIRS.forEach(([dx, dy], dir) => {
      if (!this.eligible(x, y, dx, dy)) return;
      const v = hash2(x * 29 + dir * 3, y * 23 + 11), k = y * GXM + x;
      if (v > (score.get(k)?.v ?? 0)) score.set(k, { x, y, dir, v });
    });
    for (const c of score.values()) {
      if (hash2(c.x + 5, c.y * 3 + 1) < 0.35) continue;
      let best = true;
      for (let oy = -CAVE_SPACING; oy <= CAVE_SPACING && best; oy++) for (let ox = -CAVE_SPACING; ox <= CAVE_SPACING; ox++) {
        if ((score.get((c.y + oy) * GXM + c.x + ox)?.v ?? 0) > c.v) { best = false; break; }
      }
      if (best) this.add(c.x, c.y, c.dir, "hole", true, false);
    }
  }

  private add(x: number, y: number, dir: number, kind: Opening["kind"], lead: boolean, pointed: boolean): void {
    const T = this.terrain, [dx, dy] = DIRS[dir];
    const half = kind === "overlook" ? 0.8 : kind === "window" ? 0.52 : 0.6 + hash2(x, y * 7) * 0.25;
    const ends = [-1, 1].map((s) => { const p = at({ x, y, dx, dy }, s, 0, 0); return [Math.round(p.x / TILE), Math.round(p.z / TILE)] as const; });
    const base = Math.max(...ends.map((c) => T.cornerFloor(...c))), roof = Math.min(...ends.map((c) => T.top(x, y, ...c)));
    const o: Opening = { x, y, dx, dy, dir, kind, s: [], lo: [], hi: [], depth: kind === "window" ? 0.5 : 0.8, lead };
    const peak = Math.min(roof - 0.3, base + (kind === "overlook" ? 3.5 : 4.2));
    const sill = base + (kind === "overlook" ? 0.02 : kind === "window" ? 0.95 : 0.55 + hash2(x * 5, y) * 0.4);
    const rise = Math.min(half * (pointed ? 1.5 : 1), (peak - sill) * 0.6), N = 14;
    for (let i = 0; i <= N; i++) {
      // Closer together towards the sides, where an arch is steepest.
      const u = -Math.cos((i / N) * Math.PI), rough = (k: number) => hash2(x * 31 + i * 7 + k, y * 37 + dir) - 0.5;
      o.s.push(u * half);
      if (kind === "hole") {
        const r = Math.sqrt(Math.max(0, 1 - u * u)), mid = sill + (peak - sill) * 0.4;
        const end = i === 0 || i === N ? 0 : 1;
        o.lo.push(mid - ((mid - sill) * r ** 0.6 + rough(0) * 0.22) * end);
        o.hi.push(mid + ((peak - mid) * 0.85 * r ** 0.7 + rough(50) * 0.3) * end);
        if (o.hi[i] < o.lo[i]) o.hi[i] = o.lo[i];
      } else {
        o.lo.push(sill);
        o.hi.push(peak - rise + rise * (pointed ? 1 - Math.abs(u) ** 1.7 : Math.sqrt(Math.max(0, 1 - u * u))));
      }
    }
    this.openings.set(`${x},${y},${dir}`, o);
  }

  // ---------------------------------------------------------------- light

  private skyColour(k: number): number {
    const c = new THREE.Color(this.sky.horizon).lerp(new THREE.Color(this.sky.sun), k), top = Math.max(c.r, c.g, c.b);
    return c.multiplyScalar(0.9 / top).getHex();
  }

  /** The sun or moon shines straight in through openings that face it; the others admit a softer glow from the sky. */
  private light(f: { x: number; y: number; dx: number; dy: number }, outline: THREE.Vector3[], floor: number, beam: number, power: number): void {
    const s = this.sun, lit = s.x * f.dx + s.z * f.dy > 0.3;
    const flat = lit ? new THREE.Vector3(-s.x, 0, -s.z).normalize() : new THREE.Vector3(-f.dx, 0, -f.dy);
    const el = lit ? Math.max(0.5, Math.min(0.85, Math.asin(s.y))) : 0.95;
    const dir = flat.multiplyScalar(Math.cos(el)).setY(-Math.sin(el));
    const colour = this.skyColour(lit ? 0.85 : 0.25);
    this.beams.push({ outline, dir, floor, colour, strength: beam * (lit ? 1 : 0.5) * (0.55 + this.sky.power * 0.2), cx: f.x, cy: f.y });
    if (power) this.lights.push({ pos: at(f, 0, floor + 1.9, 0.7), colour, power: power * (lit ? 1.25 : 1) * (6 + this.sky.power * 4), cx: f.x, cy: f.y });
  }

  private addBeams(): void {
    const pos: number[] = [], col: number[] = [], c = new THREE.Color();
    for (const b of this.beams) {
      c.setHex(b.colour).multiplyScalar(b.strength * 0.085);
      const end = b.outline.map((p) => p.clone().addScaledVector(b.dir, Math.max(0, p.y - b.floor) / -b.dir.y));
      const top = Math.max(...b.outline.map((p) => p.y)) - b.floor;
      const put = (p: THREE.Vector3) => { const k = Math.max(0, (p.y - b.floor) / top) ** 1.3; pos.push(p.x, p.y, p.z); col.push(c.r * k, c.g * k, c.b * k); };
      for (let i = 0; i < b.outline.length; i++) {
        const j = (i + 1) % b.outline.length, p = b.outline[i], q = b.outline[j];
        if (p.distanceToSquared(q) < 1e-6) continue;
        put(p); put(q); put(end[i]);
        put(end[i]); put(q); put(end[j]);
      }
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mat = this.track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    // Thins out close to the eye, so that walking through the light doesn't blind you, and into the distance.
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("void main() {", "varying float vDist; void main() {").replace("#include <project_vertex>", `#include <project_vertex>
        vDist = length(mvPosition.xyz);`);
      s.fragmentShader = s.fragmentShader.replace("void main() {", "varying float vDist; void main() {").replace("#include <opaque_fragment>", `outgoingLight *= smoothstep(0.4, 5.0, vDist) * (1.0 - smoothstep(13.0, 24.0, vDist));
        #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => "skyBeam";
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }
}
