// The stains a floor keeps (game/marks.ts), laid over its unevenness. All of them are one mesh with one picture, so they cost a single
// draw call. Blood dries and darkens, frost melts to a puddle that dries up; both are worked out from how old they are.
import * as THREE from "three";
import { TILE } from "../constants";
import { MAX_STAINS, type Stain, type StainLook } from "../game/marks";
import type { Level } from "../dungeon/level";
import { type Ground, splatCanvas } from "./gore";

/** Points along each side of the patch one lies on. */
const SIDE = 7, POINTS = SIDE * SIDE;
const LIFT = 0.014, CELL = 128, COLS = 4, ROWS = 2;
/** Seconds between looks at how old they are. */
const AGEING = 4;
export const MELTS = 45, MELTED = 90;
const DRIES = 300, GONE = 240;

/** Scorched ground is black in the picture already: this is the colour of the ash around it. */
const ASHES = 0x9a9088;

/** Where each look is in the picture; the first three are splashes. */
const PICTURE: Record<StainLook, number> = { blood: 0, slick: 1, scorch: 3, frost: 4, dust: 5, grit: 5, burn: 6, pits: 7 };
const STRENGTH: Record<StainLook, number> = { blood: 0.85, slick: 0.6, scorch: 0.8, frost: 0.7, dust: 0.75, grit: 0.85, burn: 0.65, pits: 0.8 };

function picture(): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = CELL * COLS;
  cv.height = CELL * ROWS;
  const c = cv.getContext("2d")!;
  let s = 4711;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const cell = (i: number, draw: () => void) => {
    c.save();
    c.translate((i % COLS) * CELL, Math.floor(i / COLS) * CELL);
    c.beginPath();
    c.rect(2, 2, CELL - 4, CELL - 4);
    c.clip();
    c.fillStyle = c.strokeStyle = "#fff";
    draw();
    c.restore();
  };
  const dot = (x: number, y: number, r: number, a = 1) => { c.globalAlpha = a; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
  const soft = (r: number, stops: [number, number][]) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, r);
    for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
    c.globalAlpha = 1;
    c.fillStyle = g;
    c.fillRect(0, 0, CELL, CELL);
    c.fillStyle = "#fff";
  };
  for (let i = 0; i < 3; i++) cell(i, () => c.drawImage(splatCanvas(i + 1), 0, 0));
  // Scorched: black in the middle, thinning out in licks, with a rim of pale ash so that it shows on dark stone too.
  cell(3, () => {
    const ash = () => { const a = rnd() * 6.3, d = 30 + rnd() * 24; c.fillStyle = rnd() < 0.4 ? "#fff" : "#999"; dot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 0.7 + rnd() * 2, 0.7); };
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 54);
    for (const [at, v, a] of [[0, 10, 1], [0.5, 16, 0.95], [0.72, 70, 0.6], [1, 120, 0]]) g.addColorStop(at, `rgba(${v},${v},${v},${a})`);
    c.fillStyle = g;
    c.fillRect(0, 0, CELL, CELL);
    c.fillStyle = "#141414";
    for (let i = 0; i < 26; i++) {
      const a = rnd() * 6.3, far = 30 + rnd() * 28;
      for (let d = 18; d < far; d += 4) dot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 7 * (1 - d / (far + 6)) + 1, 0.22);
    }
    for (let i = 0; i < 130; i++) ash();
  });
  // Frost: a ragged rime, with needles growing every way from many places.
  cell(4, () => {
    for (let i = 0; i < 34; i++) {
      const a = rnd() * 6.3, d = rnd() ** 0.8 * 40;
      dot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 6 + rnd() * 11, 0.16);
    }
    for (let i = 0; i < 46; i++) {
      const a = rnd() * 6.3, d = rnd() ** 0.7 * 42, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, way = a + (rnd() - 0.5) * 2.4, far = 7 + rnd() * 13;
      c.globalAlpha = 0.35 + rnd() * 0.45;
      c.lineWidth = 0.8 + rnd() * 1.2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(way) * far, y + Math.sin(way) * far);
      for (const k of [0.35, 0.65]) for (const w of [-0.8, 0.8]) {
        const bx = x + Math.cos(way) * far * k, by = y + Math.sin(way) * far * k, n = far * (1 - k) * 0.6;
        c.moveTo(bx, by);
        c.lineTo(bx + Math.cos(way + w) * n, by + Math.sin(way + w) * n);
      }
      c.stroke();
    }
  });
  // Dust and grit: specks, thicker towards the middle.
  cell(5, () => {
    soft(44, [[0, 0.5], [1, 0]]);
    for (let i = 0; i < 260; i++) {
      const a = rnd() * 6.3, d = rnd() ** 0.8 * 56;
      dot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 0.8 + rnd() * 2, 0.45 + rnd() * 0.5);
    }
  });
  // Burnt in by light or magic: a ring with rays.
  cell(6, () => {
    soft(50, [[0, 0.35], [0.55, 0.3], [0.68, 0.95], [0.8, 0.25], [1, 0]]);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283, far = i % 2 ? 48 : 58;
      c.globalAlpha = 0.7;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(64 + Math.cos(a) * 30, 64 + Math.sin(a) * 30);
      c.lineTo(64 + Math.cos(a) * far, 64 + Math.sin(a) * far);
      c.stroke();
    }
  });
  // Eaten away: many small holes that run together.
  cell(7, () => {
    soft(40, [[0, 0.7], [0.7, 0.4], [1, 0]]);
    for (let i = 0; i < 70; i++) {
      const a = rnd() * 6.3, d = rnd() ** 0.7 * 52;
      dot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5 + rnd() * 4 * (1 - d / 70), 0.8);
    }
  });
  return cv;
}

interface Slot { id: number; v: number; s: Stain; /** Seconds since it was first seen; less than nothing while it waits. */ age: number; from: number; done: boolean; shade: string }

export class MarksView {
  readonly mesh: THREE.Mesh;
  private slots: (Slot | undefined)[] = new Array<Slot | undefined>(MAX_STAINS).fill(undefined);
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private uv: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private level?: Level;
  private agedAt = -Infinity;
  private shown = "";
  private readonly c = new THREE.Color();
  private readonly dark = new THREE.Color();

  constructor() {
    const n = MAX_STAINS * POINTS, geo = new THREE.BufferGeometry(), index: number[] = [];
    const attr = (name: string, size: number) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    this.pos = attr("position", 3);
    this.nor = attr("normal", 3);
    this.uv = attr("uv", 2);
    this.col = attr("color", 4);
    for (let i = 0; i < MAX_STAINS; i++) for (let y = 0; y < SIDE - 1; y++) for (let x = 0; x < SIDE - 1; x++) {
      const a = i * POINTS + y * SIDE + x;
      index.push(a, a + SIDE, a + 1, a + 1, a + SIDE, a + SIDE + 1);
    }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: new THREE.CanvasTexture(picture()), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.6,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Each frame. What was there on arrival is simply there; what comes later spreads. `show`: "full", "dry" (no blood) or "off". */
  update(level: Level, ground: Ground, time: number, dt: number, show: string): void {
    const fresh = level !== this.level, all = show === "off" ? [] : level.marks?.stains ?? [];
    if (fresh || show !== this.shown) {
      this.level = level;
      this.shown = show;
      for (let i = 0; i < this.slots.length; i++) if (this.slots[i]) this.empty(i);
      this.agedAt = -Infinity;
      for (const s of all) if (this.wanted(s)) this.put(s, Infinity);
    } else {
      const now = new Map(all.map((s) => [s.id, s]));
      const had = new Set<number>();
      this.slots.forEach((o, i) => {
        if (!o) return;
        const s = now.get(o.id);
        if (!s) { this.empty(i); return; }
        had.add(o.id);
        o.s = s;
        if ((s.v ?? 0) !== o.v) { o.from = this.across(o); o.v = s.v ?? 0; o.age = -0.3; o.done = false; }
      });
      for (const s of all) if (!had.has(s.id) && this.wanted(s)) this.put(s, -0.3);
    }
    const ages = Math.abs(time - this.agedAt) > AGEING;
    if (ages) this.agedAt = time;
    let any = false;
    this.slots.forEach((o, i) => {
      if (!o) return;
      any = true;
      if (!o.done) { o.age += dt; this.lay(i, o, ground); }
      if (!o.done || ages) this.tint(i, o, ground, time);
      if (o.age > 1.6) o.done = true;
    });
    this.mesh.visible = any;
  }

  private wanted(s: Stain): boolean { return this.shown !== "dry" || s.look !== "blood"; }

  private put(s: Stain, age: number): void {
    const i = this.slots.indexOf(undefined);
    if (i >= 0) this.slots[i] = { id: s.id, v: s.v ?? 0, s, age, from: 0, done: false, shade: "" };
  }

  private empty(i: number): void {
    this.slots[i] = undefined;
    for (let k = 0; k < POINTS; k++) this.pos.setXYZ(i * POINTS + k, 0, -100, 0);
    this.pos.needsUpdate = true;
  }

  /** How wide it is now, in tiles. */
  private across(o: Slot): number {
    const k = Math.sqrt(Math.max(0, Math.min(1, o.age / 1.6)));
    return o.from + (o.s.size - o.from) * k;
  }

  private lay(i: number, o: Slot, g: Ground): void {
    const s = o.s, w = this.across(o) * TILE, a = (s.id * 2.399) % 6.283, ca = Math.cos(a), sa = Math.sin(a), cx = s.x * TILE, cz = s.y * TILE;
    const pic = PICTURE[s.look] + (s.look === "blood" || s.look === "slick" ? (s.id % (s.look === "blood" ? 3 : 2)) : 0), px = pic % COLS, py = Math.floor(pic / COLS);
    const home = g.height(cx, cz), e = 0.15;
    for (let k = 0; k < POINTS; k++) {
      const u = (k % SIDE) / (SIDE - 1), v = Math.floor(k / SIDE) / (SIDE - 1), lx = (u - 0.5) * w, lz = (v - 0.5) * w;
      const x = cx + lx * ca - lz * sa, z = cz + lx * sa + lz * ca, at = i * POINTS + k, inside = !g.solid(x, z);
      this.pos.setXYZ(at, x, (inside ? g.height(x, z) : home) + LIFT + (s.id % 9) * 0.0006, z);
      const nx = inside ? g.height(x - e, z) - g.height(x + e, z) : 0, nz = inside ? g.height(x, z - e) - g.height(x, z + e) : 0, d = Math.hypot(nx, 2 * e, nz);
      this.nor.setXYZ(at, nx / d, (2 * e) / d, nz / d);
      this.uv.setXY(at, (px + u) / COLS, 1 - (py + v) / ROWS);
    }
    this.pos.needsUpdate = this.nor.needsUpdate = this.uv.needsUpdate = true;
  }

  private tint(i: number, o: Slot, g: Ground, time: number): void {
    const s = o.s, old = Math.max(0, time - s.t), c = this.c.setHex(s.look === "scorch" ? ASHES : s.colour);
    let alpha = STRENGTH[s.look];
    if (s.look === "blood") {
      const k = Math.min(1, old / DRIES);
      c.lerp(this.dark.copy(c).multiplyScalar(0.3), k);
      alpha -= 0.15 * k;
    } else if (s.look === "frost" && old > MELTS) {
      const k = Math.min(1, (old - MELTS) / (MELTED - MELTS));
      c.lerp(this.dark.setHex(0x1c262c), k);
      alpha = (alpha + (0.4 - alpha) * k) * (1 - Math.max(0, Math.min(1, (old - MELTED) / (GONE - MELTED))));
    }
    const shade = `${c.getHex()}:${alpha.toFixed(2)}`;
    if (o.done && shade === o.shade) return;
    o.shade = shade;
    for (let k = 0; k < POINTS; k++) {
      const at = i * POINTS + k, x = this.pos.getX(at), z = this.pos.getZ(at);
      // Nothing lies on water.
      this.col.setXYZW(at, c.r, c.g, c.b, g.solid(x, z) || g.dry(x, z) ? alpha : 0);
    }
    this.col.needsUpdate = true;
  }
}
