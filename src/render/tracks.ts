// Footprints: whoever has walked through blood, water or a swamp leaves a dozen or so, fainter and fainter. Only for the eye, and
// only where somebody is looking: each screen makes its own from how everybody moves.
import * as THREE from "three";
import { TILE } from "../constants";
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import type { Ground } from "./gore";

const MAX = 240, STRIDE = 0.34, LIFT = 0.02;
/** How long they can be seen, in seconds. */
const LASTS = { blood: 120, wet: 14, mud: 60 };
type Stuff = keyof typeof LASTS;
export type Foot = "boot" | "bare" | "paw" | "hoof";
const FEET: Foot[] = ["boot", "bare", "paw", "hoof"];

interface Walker { x: number; y: number; far: number; left: boolean; stuff?: Stuff; colour: number; n: number; seen: number }
interface Print { at: number; stuff: Stuff; strength: number }

/** What somebody of a shape walks on; nothing if they leave no prints. */
export function footOf(shape: string, name: string): Foot | undefined {
  if (/^centaur/.test(shape) || /yak|sheep|apis|elephant|catoblepas|minotaur|faun|satyr|horse|hog/.test(name)) return "hoof";
  if (/^humanoid/.test(shape)) return /ogre|troll|giant|gnoll|kobold|goblin|draconian|felid|zombie|ghoul/.test(name) ? "bare" : "boot";
  if (/^quadruped|^misc/.test(shape)) return "paw";
  return undefined;
}

function picture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#fff";
  const spot = (x: number, y: number, rx: number, ry: number) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 7); c.fill(); };
  spot(32, 22, 11, 16); spot(32, 50, 9, 9);
  spot(96, 28, 11, 13); spot(96, 50, 8, 9);
  for (let i = 0; i < 5; i++) spot(86 + i * 5, 9 + Math.abs(i - 1.5) * 1.5, 2.6, 3.6);
  spot(160, 42, 13, 11);
  for (const [x, y] of [[145, 25], [154, 15], [166, 15], [175, 25]]) spot(x, y, 5, 7);
  spot(216, 32, 7, 18); spot(232, 32, 7, 18);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class TracksView {
  readonly mesh: THREE.Mesh;
  private walkers = new Map<number, Walker>();
  private prints: (Print | undefined)[] = new Array<Print | undefined>(MAX).fill(undefined);
  private next = 0;
  private level?: Level;
  private time = 0;
  private tintAt = 0;
  private readonly pos: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;

  constructor() {
    const geo = new THREE.BufferGeometry(), index: number[] = [], up = new Float32Array(MAX * 12);
    for (let i = 0; i < MAX * 4; i++) up[i * 3 + 1] = 1;
    const attr = (name: string, size: number) => { const a = new THREE.BufferAttribute(new Float32Array(MAX * 4 * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.pos = attr("position", 3);
    this.uv = attr("uv", 2);
    this.col = attr("color", 4);
    geo.setAttribute("normal", new THREE.BufferAttribute(up, 3));
    for (let i = 0; i < MAX; i++) index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3);
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: picture(), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Each frame, before anybody `walk`s. */
  update(level: Level, dt: number, show: string): void {
    this.time += dt;
    if (level !== this.level || show === "off") {
      this.level = level;
      this.walkers.clear();
      this.prints.fill(undefined);
      this.mesh.visible = false;
    }
    if (this.time - this.tintAt < 0.25) return;
    this.tintAt = this.time;
    let any = false;
    this.prints.forEach((p, i) => {
      if (!p) return;
      const k = 1 - (this.time - p.at) / LASTS[p.stuff];
      for (let j = 0; j < 4; j++) this.col.setW(i * 4 + j, Math.max(0, p.strength * Math.min(1, k * 1.5)));
      if (k <= 0) this.prints[i] = undefined; else any = true;
    });
    this.col.needsUpdate = true;
    this.mesh.visible = any;
    for (const [id, w] of this.walkers) if (this.time - w.seen > 5) this.walkers.delete(id);
  }

  /** Somebody is at (x, y), in tiles. `size`: the length of a foot, in world units. */
  walk(id: number, x: number, y: number, foot: Foot, size: number, ground: Ground, show: string, muddy: boolean): void {
    const l = this.level;
    if (!l || show === "off") return;
    let w = this.walkers.get(id);
    if (!w) this.walkers.set(id, w = { x, y, far: 0, left: false, colour: 0, n: 0, seen: 0 });
    w.seen = this.time;
    const dx = x - w.x, dy = y - w.y, d = Math.hypot(dx, dy);
    if (d < 0.02) return;
    w.x = x;
    w.y = y;
    // Blinked, or shoved.
    if (d > 0.8) return;
    const f = l.get(Math.floor(x), Math.floor(y));
    if (f === F.SHALLOW_WATER) { w.stuff = muddy ? "mud" : "wet"; w.colour = muddy ? 0x2a2414 : 0x141c20; w.n = 12; w.far = 0; return; }
    const pool = show === "full" ? l.marks?.stains.find((s) => s.look === "blood" && s.size > 0.35 && Math.hypot(s.x - x, s.y - y) < s.size * 0.32) : undefined;
    if (pool) { w.stuff = "blood"; w.colour = pool.colour; w.n = 12; }
    w.far += d;
    if (w.far < STRIDE || !w.stuff || w.n <= 0) return;
    w.far = 0;
    w.left = !w.left;
    if (f === F.FLOOR) this.put(x, y, dx / d, dy / d, w, foot, size, ground);
    w.n--;
  }

  private put(x: number, y: number, dx: number, dy: number, w: Walker, foot: Foot, size: number, g: Ground): void {
    const i = this.next, s = w.left ? 1 : -1, long = size / 2, wide = size * 0.5, cx = x * TILE - dy * s * size * 0.42, cz = y * TILE + dx * s * size * 0.42;
    if (g.solid(cx, cz)) return;
    this.next = (i + 1) % MAX;
    const c = new THREE.Color(w.colour), k = FEET.indexOf(foot), home = g.height(cx, cz);
    for (let j = 0; j < 4; j++) {
      const a = j % 2 ? 1 : -1, b = j < 2 ? 1 : -1, px = cx + dx * b * long - dy * a * wide, pz = cz + dy * b * long + dx * a * wide;
      this.pos.setXYZ(i * 4 + j, px, (g.solid(px, pz) ? home : g.height(px, pz)) + LIFT + (i % 7) * 0.0005, pz);
      this.uv.setXY(i * 4 + j, (k + (a * s > 0 ? 1 : 0)) / 4, j < 2 ? 1 : 0);
      this.col.setXYZW(i * 4 + j, c.r, c.g, c.b, 0);
    }
    this.pos.needsUpdate = this.uv.needsUpdate = this.col.needsUpdate = true;
    this.prints[i] = { at: this.time, stuff: w.stuff!, strength: 0.75 * (w.n / 12) };
    this.tintAt = 0;
  }
}
