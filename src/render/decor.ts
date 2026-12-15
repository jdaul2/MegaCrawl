// Dresses a level with architecture, props, light fixtures and drifting particles, following the branch's theme.
//
// All of it is visual: nothing here collides, blocks sight or is saved. Every choice is made per cell from a hash of its
// position, so a level always looks the same and digging a wall only changes the scenery around it. Props are instanced
// (one draw call per kind) and particles are animated entirely in their vertex shaders.
import { ROOF_X, ROOF_Y, isRoof } from "../dungeon/roof";
import { ladderUp, stairFacing } from "../dungeon/stairs";
import { STAIR_COLOURS } from "./stairs";
import { doorwayAt } from "../dungeon/doors";
import * as THREE from "three";
import { glowsWithLight } from "./lightmap";
import { surface } from "./surface";
import { GXM, GYM, TILE, WALL_HEIGHT } from "../constants";
import { balconyCell } from "../dungeon/balcony";
import { F, isStairs, isWallLike } from "../dungeon/feature";
import { chestAt } from "../game/chests";
import type { Spot } from "../audio/places";
import type { Level } from "../dungeon/level";
import { CANDLES, type Palette, type PropKind, buildBlock, buildProp, tint } from "./props";
import { type Terrain, hash2, terrainOf } from "./terrain";
import { Outlook } from "./outlook";
import { BLEEDS, bleeding } from "../game/folk";
import { type FixtureKind, type Motes, type Theme, UNREST, type Weighted, themeFor, themeOf } from "./themes";
import { loosen, swaying } from "./sway";

/** Point lights shared by all the fixtures of a level. Constant, so that shaders never recompile. */
const LIGHTS = 6;
/** They only make the light flicker; the rest of it is baked (lightmap.ts). */
const FLICKER = 0.3, BAKED = 1.9;
/** Beams and the pilasters under them repeat every this many tiles. */
const BAY = 4;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

function choose<T>(list: Weighted<T>, h: number): T | undefined {
  let r = h * list.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of list) if ((r -= w) < 0) return v;
  return undefined;
}

/** Instances of one geometry; heavy ones are split into map chunks so that those out of view are skipped. */
export function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Matrix4[], colour?: (i: number) => THREE.Color): THREE.InstancedMesh[] {
  const tris = (geo.index?.count ?? geo.attributes.position.count) / 3;
  const size = tris * at.length > 15000 ? 14 * TILE : Infinity;
  const chunks = new Map<string, number[]>();
  at.forEach((m, i) => {
    const k = `${Math.floor(m.elements[12] / size)},${Math.floor(m.elements[14] / size)}`;
    const c = chunks.get(k);
    if (c) c.push(i);
    else chunks.set(k, [i]);
  });
  return [...chunks.values()].map((ids) => {
    const mesh = new THREE.InstancedMesh(geo, mat, ids.length);
    mesh.userData.ids = ids;
    ids.forEach((id, i) => {
      mesh.setMatrixAt(i, at[id]);
      if (colour) mesh.setColorAt(i, colour(id));
    });
    return mesh;
  });
}

/** One side of a floor cell that borders a wall. */
interface Face {
  x: number;
  y: number;
  dx: number;
  dy: number;
  dir: number;
}

interface LightSpot {
  pos: THREE.Vector3;
  colour: number;
  power: number;
  cx: number;
  cy: number;
  phase: number;
}

// ---------------------------------------------------------------- particles

const FADE = "smoothstep(0.15, 0.9, d) * (1.0 - smoothstep(9.0, 19.0, d))";
const SPRITE_FRAG = `
varying vec4 vCol;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * (1.0 - r);
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
}`;

/** Looping particles with fixed origins: flames, embers, drips, fountain jets. */
const EMIT_VERT = `
attribute vec3 aVel;
attribute vec4 aCol;
attribute vec4 aLife; // duration, phase, gravity, sway
attribute vec2 aSize;
uniform float uTime, uScale;
varying vec4 vCol;
void main() {
  float k = fract(uTime / aLife.x + aLife.y);
  float t = k * aLife.x;
  vec3 p = position + aVel * t;
  p.y -= 0.5 * aLife.z * t * t;
  p.x += sin(uTime * 5.0 + aLife.y * 40.0) * aLife.w * k;
  p.z += cos(uTime * 4.3 + aLife.y * 57.0) * aLife.w * k;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(0.08, -mv.z);
  gl_PointSize = min(mix(aSize.x, aSize.y, k) * uScale / d, uScale * 0.5);
  vCol = aCol;
  vCol.a *= smoothstep(0.0, 0.12, k) * (1.0 - k) * ${FADE};
  gl_Position = projectionMatrix * mv;
}`;

/** Particles in a box that wraps around the camera, so a few hundred fill the whole level. */
const MOTE_VERT = `
attribute vec2 aRnd;
uniform float uTime, uScale, uSize, uSway, uBlink, uAlpha, uBase;
uniform vec3 uVel, uBox, uCam, uCol;
varying vec4 vCol;
void main() {
  vec3 p = position * uBox + uVel * uTime * (0.6 + aRnd.x * 0.8);
  p.x += sin(uTime * 0.5 + aRnd.x * 50.0) * uSway;
  p.z += cos(uTime * 0.4 + aRnd.y * 50.0) * uSway;
  p.xz = mod(p.xz - uCam.xz + uBox.xz * 0.5, uBox.xz) - uBox.xz * 0.5;
  float edge = 1.0 - smoothstep(0.38, 0.5, max(abs(p.x) / uBox.x, abs(p.z) / uBox.z));
  p.xz += uCam.xz;
  p.y = mod(p.y, uBox.y);
  float h = p.y / uBox.y;
  edge *= smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.9, 1.0, h));
  p.y += uBase;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(0.08, -mv.z);
  gl_PointSize = min(uSize * (0.6 + aRnd.y * 0.8) * uScale / d, uScale);
  float b = mix(1.0, smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(uTime * (1.2 + aRnd.x * 1.5) + aRnd.y * 40.0)), uBlink);
  float near = smoothstep(uSize * 1.2, uSize * 2.4 + 0.4, d);
  vCol = vec4(uCol, uAlpha * b * edge * near * (1.0 - smoothstep(7.0, 15.0, d)));
  gl_Position = projectionMatrix * mv;
}`;

interface Emitted {
  p: [number, number, number];
  v: [number, number, number];
  life: number;
  phase: number;
  size: [number, number];
  colour: number;
  alpha: number;
  grav?: number;
  sway?: number;
}

/** Colours go straight to the screen in these shaders (as in vfxcore), so keep them in sRGB. */
const srgb = (c: number): [number, number, number] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

let glowTex: THREE.Texture | undefined, shaftTex: THREE.Texture | undefined, webTex: THREE.Texture | undefined, rippleTex: THREE.Texture | undefined;

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft round glow, black at the edges (for additive blending). */
const glowTexture = () => (glowTex ??= canvasTexture(64, 64, (c) => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
}));

const shaftTexture = () => (shaftTex ??= canvasTexture(64, 64, (c) => {
  // Streaks around the shaft, fading out towards the floor.
  for (let x = 0; x < 64; x++) {
    const a = 0.35 + 0.65 * Math.abs(Math.sin((x / 64) * Math.PI * 4) * Math.sin((x / 64) * Math.PI * 6 + 1));
    const g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(x, 0, 1, 64);
  }
}));

/** A quarter web anchored in the top left corner. */
const webTexture = () => (webTex ??= canvasTexture(128, 128, (c) => {
  c.strokeStyle = "rgba(225,225,235,0.8)";
  c.lineWidth = 1.2;
  const spokes = [0, 0.18, 0.38, 0.6, 0.82, 1].map((k) => (k * Math.PI) / 2);
  const reach = [126, 108, 118, 96, 114, 126];
  spokes.forEach((a, i) => { c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * reach[i], Math.sin(a) * reach[i]); c.stroke(); });
  c.lineWidth = 0.8;
  for (let r = 0.14; r < 0.95; r += 0.115) {
    c.beginPath();
    spokes.forEach((a, i) => {
      const x = Math.cos(a) * reach[i] * r, y = Math.sin(a) * reach[i] * r;
      if (!i) { c.moveTo(x, y); return; }
      const m = (a + spokes[i - 1]) / 2, q = ((reach[i] + reach[i - 1]) / 2) * r * 0.86;
      c.quadraticCurveTo(Math.cos(m) * q, Math.sin(m) * q, x, y);
    });
    c.stroke();
  }
}));

/** Tileable web of bright ripples, scrolled over water and lava. */
export function rippleTexture(): THREE.Texture {
  return (rippleTex ??= (() => {
    const S = 64, N = 12;
    const t = canvasTexture(S, S, (c) => {
      const img = c.createImageData(S, S);
      const pts = Array.from({ length: N }, (_, i) => [hash2(i, 91) * S, hash2(i, 17) * S]);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let a = 1e9, b = 1e9;
        for (const [px, py] of pts) {
          const dx = Math.min(Math.abs(x - px), S - Math.abs(x - px)), dy = Math.min(Math.abs(y - py), S - Math.abs(y - py));
          const d = Math.hypot(dx, dy);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        const v = 70 + 185 * Math.max(0, 1 - (b - a) / 5) ** 2;
        img.data.set([v, v, v, 255], (y * S + x) * 4);
      }
      c.putImageData(img, 0, 0);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })());
}

/** Average colour of a canvas texture, as sRGB hex. */
export function averageColour(t: THREE.Texture | null, fallback: number): number {
  const cv = t?.image as HTMLCanvasElement | undefined;
  const d = cv?.getContext?.("2d")?.getImageData(0, 0, cv.width, cv.height).data;
  if (!d) return fallback;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return n ? (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n) : fallback;
}

/** For scenery: coloured by its vertices. */
export function decorMaterial(): THREE.MeshStandardMaterial {
  const m = surface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), "stone", { loose: true, scale: 1.3, mixed: true }), painted = m.onBeforeCompile;
  // Self-lit as much as the Crawl tiles around it (world.ts TILE_GLOW), or it would look black beside them.
  m.onBeforeCompile = (s, r) => {
    painted.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * 0.45;");
  };
  m.customProgramCacheKey = () => "decorSolid";
  return glowsWithLight(m);
}

// ---------------------------------------------------------------- decor

/** What hangs loose, and what grows. */
const HANGS = new Set<PropKind>(["banner", "hangingChain", "chains", "vines", "roots"]), GROWS = new Set<PropKind>(["grass", "reeds", "fern"] as PropKind[]);

export class LevelDecor {
  readonly group = new THREE.Group();
  readonly theme: Theme;
  private disposables: { dispose(): void }[] = [];
  private inst = new Map<PropKind, THREE.Matrix4[]>();
  private blocks: { key: string; geo: () => THREE.BufferGeometry; at: THREE.Matrix4[] }[] = [];
  private emitted: Emitted[] = [];
  private spots: LightSpot[] = [];
  /** Fixtures and candles that can be heard. */
  readonly sounds: Spot[] = [];
  private glows: THREE.Matrix4[] = [];
  private lights: { l: THREE.PointLight; spot?: LightSpot; k: number }[] = [];
  private pickT = 0;
  private uniforms: Record<string, THREE.IUniform>[] = [];
  private faces: Face[] = [];
  private fixtures = new Set<string>();
  private shafts: [number, number][] = [];
  /** The ways into branches, which spread a little into the floor around them. */
  private bleeds: { x: number; y: number; to: string }[] = [];
  /** Breakable props: which one a matrix places, and where each is drawn. */
  private propOf = new Map<THREE.Matrix4, number>();
  private drawn = new Map<number, { mesh: THREE.InstancedMesh; i: number }[]>();
  /** The flames and glow of those that have any. */
  private lit = new Map<number, [number, number]>();
  private emitCol?: THREE.BufferAttribute;

  constructor(private level: Level, private pal: { rock: number }, private terrain: Terrain, private outlook?: Outlook, plan = false, later = false) {
    // Not the terrain's: that is kept while the light changes.
    this.theme = themeFor(level);
    // `later`: made a step at a time with make(), by whoever asked for it.
    if (!later) for (const _ of this.make(plan)) { /* all at once */ }
  }

  /** Its making, step by step: it yields where it is a good place to stop for a frame. */
  *make(plan = false): Generator<void> {
    const level = this.level, pal = this.pal, terrain = this.terrain, outlook = this.outlook;
    this.bleeds = bleeding(level);
    // Trim is cut from the branch's own rock, but light enough to stand out from very dark walls.
    const c = pal.rock, lum = (((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11) || 1;
    // Dressed stone is greyer than the tiles' vivid average; cave rock stays closer to it.
    const grey = this.theme.built ? 0.65 : 0.35;
    const mix = (s: number) => Math.round(((c >> s) & 255) * (1 - grey) + lum * grey);
    this.pal = { rock: tint((mix(16) << 16) | (mix(8) << 8) | mix(0), Math.max(1, 88 / lum)) };
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (!this.open(x, y)) continue;
      DIRS.forEach(([dx, dy], dir) => {
        const f = level.get(x + dx, y + dy);
        if (isWallLike(f) && f !== F.CLEAR_ROCK && f !== F.CLEAR_STONE && f !== F.CLEAR_PERMAROCK) this.faces.push({ x, y, dx, dy, dir });
      });
    }
    yield;
    const used = this.theme.built ? this.masonry() : this.roughRock();
    yield;
    for (const k of outlook?.openings.keys() ?? []) used.add(k);
    // Nothing hangs or stands on the wall behind a staircase.
    for (const f of this.faces) if (isStairs(level.get(f.x, f.y))) used.add(this.faceKey(f));
    this.dressOpenings();
    this.doorFrames();
    yield;
    this.placeFixtures(used);
    this.placeProps(used);
    if (plan) return;
    yield;
    this.placeCeiling();
    this.placeFeatures();
    yield;
    this.flush();
    yield;
    this.addWebs();
    this.addShafts();
    this.addEmitters();
    this.addMotes(this.theme.motes, terrain.sky ? 6 : 4.5);
    const mist = this.theme.mist;
    if (mist) this.addMotes({ colour: mist.colour, alpha: mist.alpha, n: 110, size: 2.6, vel: [0.12, 0, 0.07], sway: 0.6 }, 0.9);
    for (let i = 0; i < LIGHTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 12, 1.5);
      this.lights.push({ l, k: 0 });
      this.group.add(l);
    }
  }

  /** Only works out where the breakable scenery stands, for a server that draws nothing. */
  static plan(level: Level): void {
    const t = terrainOf(level), o = Outlook.of(level, t);
    new LevelDecor(level, { rock: 0x808080 }, t, o, true);
    o?.dispose();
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

  /** Anything that isn't a wall (trees and doors are handled separately). */
  private open(x: number, y: number): boolean {
    const f = this.level.get(x, y);
    return !isWallLike(f) && f !== F.TREE && !this.door(x, y) && !this.terrain.deck(x, y);
  }

  private door(x: number, y: number): boolean {
    const f = this.level.get(x, y);
    return f === F.DOOR || f === F.OPEN_DOOR || f === F.RUNED_DOOR || f === F.SEALED_DOOR;
  }

  private wall(x: number, y: number): boolean {
    return isWallLike(this.level.get(x, y)) && !this.terrain.air(x, y);
  }

  /** Stands something against a wall: +z points into the room. `side` slides it along the wall. */
  private against(f: Face, side = 0, scale = 1, flip = false): THREE.Matrix4 {
    const a = Math.atan2(-f.dx, -f.dy);
    const x = (f.x + 0.5 + f.dx * 0.5) * TILE + Math.cos(a) * side, z = (f.y + 0.5 + f.dy * 0.5) * TILE - Math.sin(a) * side;
    return new THREE.Matrix4().makeRotationY(a)
      .setPosition(x, this.terrain.groundAt(x - f.dx * 0.2, z - f.dy * 0.2), z)
      .scale(new THREE.Vector3(flip ? -scale : scale, scale, scale));
  }

  /** A strip along the foot (or the top) of a wall, sheared to follow the slope. */
  private strip(f: Face, atTop = false): THREE.Matrix4 {
    const a = Math.atan2(-f.dx, -f.dy), T = this.terrain;
    const mx = f.x + 0.5 + f.dx * 0.5, my = f.y + 0.5 + f.dy * 0.5, rx = Math.cos(a) * 0.5, ry = -Math.sin(a) * 0.5;
    const h = (s: number) => {
      const cx = Math.round(mx + rx * s), cy = Math.round(my + ry * s);
      return atTop ? T.top(f.x, f.y, cx, cy) : T.cornerFloor(cx, cy);
    };
    const l = h(-1), r = h(1);
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(mx * TILE, (l + r) / 2, my * TILE);
    m.elements[1] = (r - l) / TILE;
    return m;
  }

  /** Moves something built against a wall of standard height up to the actual top of this one. */
  private raise(m: THREE.Matrix4, f: Face): THREE.Matrix4 {
    m.elements[13] = Math.max(m.elements[13], this.terrain.ceiling(f.x, f.y) - WALL_HEIGHT);
    return m;
  }

  private put(kind: PropKind, m: THREE.Matrix4): void {
    const a = this.inst.get(kind);
    if (a) a.push(m);
    else this.inst.set(kind, [m]);
  }

  private block(key: string, geo: () => THREE.BufferGeometry, m: THREE.Matrix4): void {
    let b = this.blocks.find((x) => x.key === key);
    if (!b) this.blocks.push((b = { key, geo, at: [] }));
    b.at.push(m);
  }

  private faceKey(f: Face): string {
    return `${f.x},${f.y},${f.dir}`;
  }

  // ---------------------------------------------------------------- architecture

  /** Plinths, cornices, and ceiling beams resting on pilasters. Returns the faces that are taken. */
  private masonry(): Set<string> {
    const used = new Set<string>();
    const H = WALL_HEIGHT, c = this.pal.rock;
    const light = tint(c, 1.25), dark = tint(c, 0.85);
    const T = this.terrain, D = 0.09;
    /** Over a doorway lower than the room, the wall goes on above it up to the ceiling, and so does the cornice. */
    const header = (ox: number, oy: number, wx: number, wy: number) => this.door(wx, wy) && T.ceiling(wx, wy) < T.ceiling(ox, oy) - 0.05;
    const runs = (ox: number, oy: number, wx: number, wy: number) => this.wall(wx, wy) || header(ox, oy, wx, wy);
    /** The cornice along one face, a little longer or shorter at either end, so that it meets the next round a corner
     *  without a notch (outside) or two tops on one another (inside). Only those along x change: the others run the full tile. */
    const cornice = (f: Face) => {
      const a = Math.atan2(-f.dx, -f.dy), rx = Math.round(Math.cos(a)), ry = Math.round(-Math.sin(a));
      const end = (s: number) => {
        const ox = f.x + rx * s, oy = f.y + ry * s;
        if (!f.dy) return 0;
        if (!this.open(ox, oy)) return this.wall(ox, oy) ? -D : 0;
        return !runs(ox, oy, ox + f.dx, oy + f.dy) && this.open(ox + f.dx, oy + f.dy) ? D : 0;
      };
      const l = end(-1), r = end(1), m = this.strip(f, true);
      if (l || r) m.multiply(new THREE.Matrix4().makeTranslation((r - l) / 2, 0, 0)).multiply(new THREE.Matrix4().makeScale((TILE + l + r) / TILE, 1, 1));
      this.block("cornice", () => buildBlock(TILE, 0.14, D, [0, -0.07, D / 2], light), m);
    };
    for (const f of this.faces) {
      if (this.outlook?.openings.get(this.faceKey(f))?.kind !== "overlook") this.block("plinth", () => buildBlock(TILE, 0.22, 0.07, [0, 0.11, 0.035], dark), this.strip(f));
      const top = this.strip(f, true);
      cornice(f);
      // Battlements where the walls stand against the sky.
      if (this.terrain.sky) this.block("merlon", () => buildBlock(TILE * 0.5, 0.55, 0.3, [0, 0.27, -0.1], c), top);
    }
    if (!T.sky) for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (!this.open(x, y)) continue;
      DIRS.forEach(([dx, dy], dir) => { if (header(x, y, x + dx, y + dy)) cornice({ x, y, dx, dy, dir }); });
    }
    this.addSteps(light);
    // Beams cross rooms and corridors from west to east on every BAY-th row, and from north to south in corridors that run east-west.
    const span = (x: number, y: number, dx: number, dy: number) => {
      let n = 0;
      while (n < 12 && this.open(x + dx * n, y + dy * n)) n++;
      if (!n || n >= 12 || !this.wall(x - dx, y - dy) || !this.wall(x + dx * n, y + dy * n)) return;
      // Not lengthwise along a passage.
      let sides = 0;
      for (let i = 0; i < n; i++) if (this.wall(x + dx * i + dy, y + dy * i + dx) || this.wall(x + dx * i - dy, y + dy * i - dx)) sides++;
      if (sides > n / 2 && n > 1) return;
      // A beam needs one flat ceiling above it.
      const top = this.terrain.ceiling(x, y);
      for (let i = 1; i < n; i++) if (Math.abs(this.terrain.ceiling(x + dx * i, y + dy * i) - top) > 0.01) return;
      const len = n * TILE;
      const m = new THREE.Matrix4().makeRotationY(dx ? 0 : Math.PI / 2).setPosition((x + (dx * n) / 2 + (dx ? 0 : 0.5)) * TILE, top - H, (y + (dy * n) / 2 + (dy ? 0 : 0.5)) * TILE);
      m.scale(new THREE.Vector3(len, 1, 1));
      this.block("beam", () => buildBlock(1, 0.24, 0.34, [0, H - 0.12, 0], dark), m);
      for (const end of [0, 1]) {
        const ex = x + (end ? dx * (n - 1) : 0), ey = y + (end ? dy * (n - 1) : 0), s = end ? 1 : -1;
        const f: Face = { x: ex, y: ey, dx: dx * s, dy: dy * s, dir: DIRS.findIndex(([a, b]) => a === dx * s && b === dy * s) };
        const at = this.against(f);
        const tall = at.clone().scale(new THREE.Vector3(1, (top - at.elements[13]) / H, 1));
        this.block("pilaster", () => buildBlock(0.36, H, 0.16, [0, H / 2, 0.08], c), tall);
        this.block("pilasterBase", () => buildBlock(0.5, 0.34, 0.24, [0, 0.17, 0.12], light), at);
        this.block("capital", () => buildBlock(0.5, 0.2, 0.28, [0, H - 0.34, 0.14], light), this.raise(at.clone(), f));
        used.add(this.faceKey(f));
      }
    };
    if (!this.terrain.sky) for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (!this.open(x, y)) continue;
      if (y % BAY === 1 && this.wall(x - 1, y)) span(x, y, 1, 0);
      if (x % BAY === 1 && this.wall(x, y - 1) && this.wall(x, y + 1)) span(x, y, 0, 1);
    }
    return used;
  }

  /** Where a masonry floor ramps straight up or down, lay a flight of steps over the slope. */
  private addSteps(colour: number): void {
    const T = this.terrain, N = 4;
    /** Height at the start of a cell's flight and its rise, if the cell is an even ramp along one axis. */
    const ramp = (x: number, y: number) => {
      if (!this.level.inBounds(x, y) || this.level.get(x, y) !== F.FLOOR) return null;
      const nw = T.cornerFloor(x, y), ne = T.cornerFloor(x + 1, y), sw = T.cornerFloor(x, y + 1), se = T.cornerFloor(x + 1, y + 1);
      const ew = (ne + se - nw - sw) / 2, ns = (sw + se - nw - ne) / 2;
      const alongX = Math.abs(ew) > Math.abs(ns), rise = alongX ? ew : ns;
      if (Math.abs(rise) < 0.22 || Math.abs(alongX ? ns : ew) > 0.05 || Math.abs(nw + se - ne - sw) > 0.06) return null;
      return { alongX, rise, from: alongX ? (nw + sw) / 2 : (nw + ne) / 2 };
    };
    /** Steps run from wall to wall; a lone tread in the open would look like a grate. */
    const spans = (x: number, y: number, alongX: boolean) => [-1, 1].every((d) => {
      for (let n = 1; ; n++) {
        const cx = alongX ? x : x + d * n, cy = alongX ? y + d * n : y;
        if (!this.open(cx, cy)) return true;
        if (ramp(cx, cy)?.alongX !== alongX) return false;
      }
    });
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const r = ramp(x, y);
      if (!r || !spans(x, y, r.alongX)) continue;
      const { alongX, rise, from } = r;
      for (let i = 0; i < N; i++) {
        const k = (i + 0.5) / N, h = from + rise * k;
        const at = new THREE.Matrix4().makeRotationY(alongX ? Math.PI / 2 : 0).setPosition((x + (alongX ? k : 0.5)) * TILE, h, (y + (alongX ? 0.5 : k)) * TILE);
        this.block("step", () => buildBlock(TILE, 0.3, TILE / N, [0, -0.1, 0], tint(colour, 0.3)), at);
        // A worn, paler edge on the downhill side makes each tread readable in the dark.
        this.block("nosing", () => buildBlock(TILE, 0.04, 0.06, [0, 0.045, 0], tint(colour, 0.75)), at.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -Math.sign(rise) * (TILE / N / 2 - 0.03))));
      }
    }
  }

  /** Boulders along the foot and the top of the walls break up the straight edges of a cave. */
  private roughRock(): Set<string> {
    const c = this.pal.rock;
    const geo = (f: number) => () => {
      const g = new THREE.IcosahedronGeometry(0.5, 0);
      const col = new THREE.Color(tint(c, f));
      g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [col.r, col.g, col.b]).flat(), 3));
      return g;
    };
    for (const f of this.faces) {
      const s = f.x * 4 + f.dir, t = f.y * 4 + f.dir;
      for (let i = 0; i < 4; i++) {
        const h = hash2(s * 5 + i, t * 3 + 11), h2 = hash2(s + 7, t * 7 + i);
        const top = i >= 2;
        if (h < (top ? 0.25 : 0.35) || (!top && isStairs(this.level.get(f.x, f.y)))) continue;
        const m = this.strip(f, top).multiply(new THREE.Matrix4().makeTranslation((h2 - 0.5) * TILE * 0.9, 0, 0));
        const size = 0.5 + h * 0.6;
        m.multiply(new THREE.Matrix4().compose(
          new THREE.Vector3(),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(h * 6, h2 * 6, h * 11)),
          new THREE.Vector3(size, size * 0.8, size * 0.75)));
        this.block(`boulder${i % 2}`, geo(i % 2 ? 0.8 : 0.95), m);
      }
    }
    return new Set();
  }

  /** Frames and bars for the windows, railings for overlooks and balconies, and dust in the light. */
  private dressOpenings(): void {
    const view = this.outlook;
    if (!view) return;
    const built = this.theme.built, c = tint(this.pal.rock, 1.3), wood = 0x5a4028, rail = built ? tint(c, 0.85) : wood;
    const M = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
    const frame = (f: { dx: number; dy: number }, p: THREE.Vector3) => new THREE.Matrix4().makeRotationY(Math.atan2(-f.dx, -f.dy)).setPosition(p);
    /** A railing along local x, centred, one tile wide (scaled to `len`). */
    const railing = (m: THREE.Matrix4, len: number) => {
      const wide = new THREE.Matrix4().makeScale(len / TILE, 1, 1);
      this.block("handrail", () => buildBlock(TILE, built ? 0.12 : 0.1, built ? 0.24 : 0.12, [0, 0.94, 0], rail), m.clone().multiply(wide));
      this.block("railFoot", () => buildBlock(TILE, built ? 0.14 : 0.09, built ? 0.22 : 0.08, [0, built ? 0.07 : 0.45, 0], tint(rail, 0.85)), m.clone().multiply(wide));
      const n = Math.round(len / (built ? 0.29 : 0.5));
      for (let i = 0; i < n; i++) this.block("baluster", () => {
        const g = built
          ? new THREE.LatheGeometry([[0.07, 0], [0.07, 0.06], [0.035, 0.1], [0.085, 0.3], [0.035, 0.62], [0.05, 0.68], [0.07, 0.72], [0.07, 0.78]].map(([r, y]) => new THREE.Vector2(r, y + 0.12)), 7)
          : new THREE.CylinderGeometry(0.045, 0.055, 0.96, 5).translate(0, 0.46, 0);
        const k = new THREE.Color(tint(rail, 0.95));
        g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [k.r, k.g, k.b]).flat(), 3));
        return g;
      }, m.clone().multiply(M(((i + 0.5) / n - 0.5) * len, 0, 0)));
    };
    const newel = (m: THREE.Matrix4) => {
      this.block("newel", () => buildBlock(0.3, 1.12, 0.3, [0, 0.56, 0], rail), m);
      this.block("newelCap", () => buildBlock(0.4, 0.1, 0.4, [0, 1.16, 0], tint(rail, 1.12)), m);
    };
    for (const o of view.openings.values()) {
      if (o.kind === "hole") continue;
      const m = this.against({ x: o.x, y: o.y, dx: o.dx, dy: o.dy, dir: o.dir }), y0 = m.elements[13], half = o.s[o.s.length - 1], n = o.s.length - 1;
      const sill = o.lo[0] - y0, spring = o.hi[0] - y0, peak = Math.max(...o.hi) - y0;
      // Jambs, and the stones of the arch laid along its curve.
      for (const s of [-1, 1]) this.block("openJamb", () => buildBlock(0.15, 1, 0.14, [0, 0.5, 0.02], c), m.clone().multiply(M(s * (half + 0.06), sill, 0)).scale(new THREE.Vector3(1, spring - sill, 1)));
      for (let i = 0; i < n; i++) {
        const ax = o.s[i], ay = o.hi[i] - y0, bx = o.s[i + 1], by = o.hi[i + 1] - y0, len = Math.hypot(bx - ax, by - ay), r = Math.atan2(by - ay, bx - ax);
        this.block(`voussoir${i % 2}`, () => buildBlock(1, 0.16, i % 2 ? 0.14 : 0.18, [0, 0.07, 0.02], tint(c, i % 2 ? 0.92 : 1.05)),
          m.clone().multiply(M((ax + bx) / 2, (ay + by) / 2, 0)).multiply(new THREE.Matrix4().makeRotationZ(r)).scale(new THREE.Vector3(len * 1.15, 1, 1)));
      }
      this.block("openKey", () => buildBlock(0.2, 0.3, 0.24, [0, 0.1, 0.03], tint(c, 1.15)), m.clone().multiply(M(0, peak, 0)));
      if (o.kind === "overlook") {
        railing(m.clone().multiply(M(0, sill, -0.3)), half * 2);
        continue;
      }
      // Its top a little above the bottom of the opening, not on it, where the two would show through each other.
      this.block("openSill", () => buildBlock(half * 2 + 0.4, 0.12, 0.34, [0, -0.04, 0.04], tint(c, 1.1)), m.clone().multiply(M(0, sill, 0)));
      // A mullion and transoms, as high as the arch allows at each place.
      const bar = 0x24262c;
      this.block("mullion", () => buildBlock(0.055, 1, 0.07, [0, 0.5, -0.3], bar), m.clone().multiply(M(0, sill, 0)).scale(new THREE.Vector3(1, peak - sill, 1)));
      for (const s of [-1, 1]) this.block("windowBar", () => buildBlock(0.025, 1, 0.03, [0, 0.5, -0.3], bar), m.clone().multiply(M(s * half * 0.5, sill, 0)).scale(new THREE.Vector3(1, spring - sill + 0.2, 1)));
      for (let y = sill + 0.45; y < spring + 0.05; y += 0.45) this.block("transom", () => buildBlock(half * 2, 0.03, 0.04, [0, 0, -0.3], bar), m.clone().multiply(M(0, y, 0)));
    }
    for (const b of this.level.balconies ?? []) {
      const [x, y] = balconyCell(b, 2, 0), gy = this.terrain.ground(x + 0.5, y + 0.5), [ax, ay] = balconyCell(b, 1, 0);
      // Local frame: x along the wall, z from the middle of the ledge back towards the room.
      const m = frame(b, new THREE.Vector3((x + 0.5) * TILE, gy, (y + 0.5) * TILE)), w = 1.5 * TILE - 0.12, d = TILE / 2 - 0.12;
      for (const i of [-1, 0, 1]) railing(m.clone().multiply(M(i * ((w * 2) / 3), 0, -d)), (w * 2) / 3);
      for (const s of [-1, 1]) {
        railing(m.clone().multiply(M(s * w, 0, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)), d * 2);
        for (const z of [-d, d]) newel(m.clone().multiply(M(s * w, 0, z)));
        newel(m.clone().multiply(M((s * w) / 3, 0, -d)));
      }
      this.block("ledge", () => buildBlock(TILE * 3 + 0.3, 0.35, TILE + 0.2, [0, -0.2, -0.1], tint(c, 0.8)), m);
      // The archway: posts, brackets and a lintel on both faces of the wall.
      const top = this.terrain.ceiling(ax, ay) - gy, post = built ? tint(c, 0.8) : wood;
      for (const z of [TILE / 2 + 0.1, TILE * 1.5 - 0.1]) {
        const a = m.clone().multiply(M(0, 0, z));
        this.block("archLintel", () => buildBlock(TILE * 3, 0.3, 0.36, [0, -0.15, 0], tint(post, 1.05)), a.clone().multiply(M(0, top, 0)));
        for (const s of [-1, 1]) {
          const e = a.clone().multiply(M(s * (TILE * 1.5 - 0.16), 0, 0));
          this.block("archPost", () => buildBlock(0.32, 1, 0.36, [0, 0.5, 0], post), e.clone().scale(new THREE.Vector3(1, top, 1)));
          this.block("archFoot", () => buildBlock(0.44, 0.3, 0.46, [0, 0.15, 0], tint(post, 0.9)), e);
          this.block(`archBrace${s}`, () => buildBlock(0.2, 1.05, 0.26, [0, 0, 0], tint(post, 0.95)), e.clone().multiply(M(-s * 0.45, top - 0.62, 0)).multiply(new THREE.Matrix4().makeRotationZ(s * 0.85)));
        }
      }
    }
    if (isRoof(this.level)) {
      // The top of the tower: a railing all round, and the tower's walls going down into the dark below.
      const gy = this.terrain.ground(ROOF_X + 0.5, ROOF_Y + 0.5), mid = new THREE.Vector3((ROOF_X + 0.5) * TILE, gy, (ROOF_Y + 0.5) * TILE), w = 1.5 * TILE - 0.12;
      for (const [dx, dy] of DIRS) {
        const m = frame({ dx, dy }, mid);
        for (const i of [-1, 0, 1]) railing(m.clone().multiply(M(i * ((w * 2) / 3), 0, -w)), (w * 2) / 3);
        for (const i of [-1, 1, 3]) newel(m.clone().multiply(M((i * w) / 3, 0, -w)));
      }
      const side = TILE * 3, at = new THREE.Matrix4().makeTranslation(mid.x, gy, mid.z), stone = tint(c, 0.75);
      this.block("towerCap", () => buildBlock(side + 0.7, 0.45, side + 0.7, [0, -0.22, 0], tint(c, 0.9)), at);
      this.block("towerShaft", () => buildBlock(side + 0.3, 30, side + 0.3, [0, -15.4, 0], stone), at);
      for (let k = 1; k <= 3; k++) this.block("towerCourse", () => buildBlock(side + 0.6, 0.3, side + 0.6, [0, 0, 0], tint(c, 0.85)), at.clone().multiply(M(0, -k * 8, 0)));
      for (const [dx, dy] of DIRS) for (let k = 0; k < 3; k++) {
        const m = frame({ dx, dy }, new THREE.Vector3(mid.x, gy - 4.5 - k * 8, mid.z));
        this.block("towerSlit", () => buildBlock(0.32, 1.5, 0.12, [0, 0, 0], 0x07070c), m.clone().multiply(M(0, 0, -(side / 2 + 0.16))));
      }
    }
    for (const b of view.beams) {
      const mid = b.outline.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(b.outline.length);
      const reach = Math.max(0.5, (mid.y - b.floor) / -b.dir.y), n = Math.round(10 * b.strength);
      for (let i = 0; i < n; i++) {
        const h = (k: number) => hash2(i * 17 + k, b.cx * 31 + b.cy * 7 + k), from = b.outline[Math.floor(h(1) * b.outline.length)];
        const p = mid.clone().lerp(from, h(2) * 0.85).addScaledVector(b.dir, h(3) * reach * 0.9);
        this.emitted.push({ p: [p.x, p.y, p.z], v: [(h(4) - 0.5) * 0.08, -0.03, (h(5) - 0.5) * 0.08], life: 6 + h(6) * 5, phase: h(7), size: [0.03, 0.03], colour: b.colour, alpha: 0.8, sway: 0.08 });
      }
    }
    for (const s of view.lights) this.spots.push({ ...s, phase: -1 });
  }

  private doorFrames(): void {
    const c = tint(this.pal.rock, 1.3);
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (!this.door(x, y)) continue;
      // A frame around the whole doorway, if it stands between walls.
      const { alongX, cells } = doorwayAt(this.level, x, y), n = cells.length, dx = alongX ? 1 : 0, dy = 1 - dx, mid = n / 2;
      if (cells[0][0] !== x || cells[0][1] !== y || !this.wall(x - dx, y - dy) || !this.wall(x + n * dx, y + n * dy)) continue;
      const m = new THREE.Matrix4().makeRotationY(alongX ? 0 : Math.PI / 2).setPosition((x + (alongX ? mid : 0.5)) * TILE, this.terrain.ground(x + 0.5, y + 0.5), (y + (alongX ? 0.5 : mid)) * TILE);
      for (const s of [-1, 1]) {
        this.block(`jamb${s}:${n}`, () => buildBlock(0.14, WALL_HEIGHT, 0.5, [s * (n * TILE / 2 - 0.07), WALL_HEIGHT / 2, 0], c), m);
        this.block(`jambFoot${s}:${n}`, () => buildBlock(0.2, 0.3, 0.6, [s * (n * TILE / 2 - 0.1), 0.15, 0], tint(c, 0.85)), m);
      }
      this.block(`doorHead:${n}`, () => buildBlock(n * TILE, 0.26, 0.5, [0, WALL_HEIGHT - 0.13, 0], c), m);
      this.block("keystone", () => buildBlock(0.3, 0.38, 0.58, [0, WALL_HEIGHT - 0.19, 0], tint(c, 1.15)), m);
    }
  }

  // ---------------------------------------------------------------- lights

  private flame(p: THREE.Vector3, colour: number, size: number, n: number): void {
    const hot = new THREE.Color().setHex(colour, THREE.LinearSRGBColorSpace).lerp(new THREE.Color(1, 1, 0.85), 0.45).getHex(THREE.LinearSRGBColorSpace);
    for (let i = 0; i < n; i++) {
      const h = hash2(i * 13 + Math.round(p.x * 8), Math.round(p.z * 8) + i);
      this.emitted.push({
        p: [p.x + (h - 0.5) * size * 0.5, p.y, p.z + (hash2(i, Math.round(p.x * 9)) - 0.5) * size * 0.5], v: [0, size * (2.2 + h * 1.6), 0],
        life: 0.45 + h * 0.3, phase: i / n + h * 0.1, size: [size * 1.5, size * 0.35], colour: i % 3 ? colour : hot, alpha: 0.75, sway: size * 0.25,
      });
    }
  }

  /** A steady soft halo. */
  private halo(p: THREE.Vector3, colour: number, size: number, alpha: number): void {
    for (let i = 0; i < 3; i++) this.emitted.push({ p: [p.x, p.y, p.z], v: [0, 0, 0], life: 2.4, phase: i / 3, size: [size, size], colour, alpha: alpha * UNREST.low });
  }

  private placeFixtures(used: Set<string>): void {
    const { fixture, light, spacing } = this.theme;
    // A face gets the fixture if its score beats every other candidate within `spacing` tiles.
    const score = new Float32Array(GXM * GYM);
    const best = new Map<number, Face>();
    for (const f of this.faces) {
      if (this.level.get(f.x, f.y) !== F.FLOOR || used.has(this.faceKey(f)) || this.besideDoor(f.x, f.y)) continue;
      const s = 0.01 + hash2(f.x * 31 + f.dir, f.y * 17 + 5), i = f.y * GXM + f.x;
      if (s > score[i]) { score[i] = s; best.set(i, f); }
    }
    for (const [i, f] of best) {
      let top = true;
      for (let oy = -spacing; oy <= spacing && top; oy++) for (let ox = -spacing; ox <= spacing; ox++) {
        const x = f.x + ox, y = f.y + oy;
        if ((ox || oy) && this.level.inBounds(x, y) && score[y * GXM + x] > score[i]) { top = false; break; }
      }
      if (!top) continue;
      used.add(this.faceKey(f));
      this.fixtures.add(this.faceKey(f));
      const m = this.against(f);
      this.put(`fix:${fixture}`, m);
      this.lightFixture(fixture, m, light, f);
    }
  }

  private hear(kind: Spot["kind"], p: THREE.Vector3, h: number, cx: number, cy: number, prop?: number): void {
    this.sounds.push({ kind, x: p.x / TILE, y: p.z / TILE, h: h / TILE, cx, cy, prop });
  }

  private lightFixture(kind: FixtureKind, m: THREE.Matrix4, light: number, f: Face): void {
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
    const y = kind === "mushrooms" ? 0.45 : kind === "candles" ? 1.8 : kind === "crystal" ? 1.95 : 2.15;
    if (kind === "torch") {
      this.flame(at(0, 2.14, 0.26), light, 0.15 * (0.4 + 0.6 * UNREST.low), 9);
      // Sparks drifting up.
      for (let i = 0; i < 2; i++) { const p = at(0, 2.2, 0.26); this.emitted.push({ p: [p.x, p.y, p.z], v: [0, 0.4, 0], life: 1.6 + i * 0.5, phase: hash2(f.x, f.y + i), size: [0.03, 0.01], colour: 0xffc060, alpha: 1, sway: 0.18 }); }
    } else if (kind === "candles") for (const [x, z, h] of CANDLES) this.flame(at(x, 1.52 + h * 0.8, z * 0.5), light, 0.045, 3);
    if (kind !== "mushrooms") this.hear(kind === "torch" ? "fire" : kind === "crystal" ? "crystal" : "candle", at(0, y, 0.28), y, f.x, f.y);
    this.halo(at(0, y, 0.28), light, kind === "torch" ? 1.5 : 1.1, 0.13);
    const g = m.clone();
    g.multiply(new THREE.Matrix4().makeTranslation(0, y * (kind === "mushrooms" ? 1 : 0.92), 0.012));
    this.glows.push(g);
    this.spots.push({ pos: at(0, y + 0.1, 0.5), colour: light, power: kind === "mushrooms" ? 8 : (kind === "torch" ? 13 : 10) * UNREST.low, cx: f.x, cy: f.y, phase: hash2(f.x, f.y) * 50 });
  }

  // ---------------------------------------------------------------- props

  private besideDoor(x: number, y: number): boolean {
    return DIRS.some(([dx, dy]) => this.door(x + dx, y + dy));
  }

  /** Puts up a prop that can be broken, unless it already has been. `reach` is how far its middle is from the wall. */
  private breakable(f: Face, kind: PropKind, m: THREE.Matrix4, reach: number): boolean {
    const id = (f.y * GXM + f.x) * 4 + f.dir, l = this.level;
    if (l.broken?.has(id)) return false;
    const c = new THREE.Vector3(0, 0, reach).applyMatrix4(m);
    l.props!.set(id, { kind, x: c.x / TILE, y: c.z / TILE, cx: f.x, cy: f.y });
    this.propOf.set(m, id);
    this.put(kind, m);
    return true;
  }

  /** Takes a broken prop out of the scene. */
  breakProp(id: number): void {
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { mesh, i } of this.drawn.get(id) ?? []) {
      mesh.setMatrixAt(i, none);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.drawn.delete(id);
    const e = this.lit.get(id);
    if (!e || !this.emitCol) return;
    for (let i = e[0]; i < e[1]; i++) this.emitCol.setW(i, 0);
    this.emitCol.needsUpdate = true;
  }

  /** What a cell is dressed as: the nearer the way into a branch, the likelier as that. */
  private dress(x: number, y: number, h: number): Theme {
    for (const s of this.bleeds) {
      const k = 1 - Math.hypot(s.x - x, s.y - y) / BLEEDS;
      if (k > 0 && h < k * 1.5) return themeOf(s.to);
    }
    return this.theme;
  }

  private placeProps(used: Set<string>): void {
    this.level.props = new Map();
    const standing = new Set<number>();
    for (const f of this.faces) {
      if (used.has(this.faceKey(f)) || this.level.get(f.x, f.y) !== F.FLOOR || this.besideDoor(f.x, f.y) || chestAt(this.level, f.x, f.y)) continue;
      const s = f.x * 4 + f.dir, i = f.y * GXM + f.x;
      const side = (hash2(s + 3, f.y * 11) - 0.5) * 0.5, size = 0.85 + hash2(s * 3, f.y + 29) * 0.3, flip = hash2(f.y * 5, s) < 0.5;
      const h = hash2(s * 7 + 1, f.y * 13 + 3), t = this.dress(f.x, f.y, hash2(s * 11 + 2, f.y * 17 + 9));
      if (h < t.floorDensity) {
        if (standing.has(i)) continue;
        const kind = choose(t.floor, hash2(s + 19, f.y * 3 + 41));
        if (!kind) continue;
        standing.add(i);
        // Tall furniture keeps its size and stays centred on its stretch of wall.
        const tall = kind === "bookcase" || kind === "sarcophagus" || kind === "rack";
        const m = this.against(f, tall ? 0 : side, tall ? 1 : Math.min(1.1, size), flip);
        if (!this.breakable(f, kind, m, 0.28)) continue;
        const from = this.emitted.length;
        if (kind === "candles") this.hear("candle", new THREE.Vector3(0, 0, 0.28).applyMatrix4(m), 0.4, f.x, f.y, i * 4 + f.dir);
        if (kind === "candles") for (const [x, z, ch] of CANDLES) this.flame(new THREE.Vector3(x, ch + 0.02, z).applyMatrix4(m), t.light, 0.045, 3);
        else if (kind === "mushrooms" || kind === "crystal") this.halo(new THREE.Vector3(0, 0.35, 0.3).applyMatrix4(m), t.light, 0.9, 0.1);
        if (this.emitted.length > from) this.lit.set(i * 4 + f.dir, [from, this.emitted.length]);
      } else if (h > 1 - t.wallDensity) {
        const kind = choose(t.wall, hash2(s + 23, f.y * 5 + 7));
        if (kind) this.breakable(f, kind, kind === "vines" || kind === "roots" ? this.raise(this.against(f), f) : this.against(f, side * 0.3), 0.08);
      }
    }
  }

  private placeCeiling(): void {
    if (this.terrain.sky) return;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const t = this.dress(x, y, hash2(x * 13 + 4, y * 5 + 8));
      if (!this.open(x, y) || ladderUp(this.level, x, y) || hash2(x * 3 + 5, y * 7 + 2) >= t.ceilDensity) continue;
      // Beams run along these rows in masonry branches.
      if (this.theme.built && (y % BAY === 1 || x % BAY === 1)) continue;
      const kind = choose(t.ceil, hash2(x + 61, y * 3));
      if (!kind) continue;
      const s = 0.8 + hash2(y, x * 5) * 0.5;
      this.put(kind, new THREE.Matrix4().makeRotationY(hash2(x, y * 9) * 6.28).scale(new THREE.Vector3(s, s, s)).setPosition((x + 0.5) * TILE, this.terrain.ceiling(x, y) + 0.05, (y + 0.5) * TILE));
    }
  }

  /** Life for the level's real features: fountains, altars, lava, portals, dripping water. */
  private placeFeatures(): void {
    const l = this.level;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const f = l.get(x, y), cx = (x + 0.5) * TILE, cz = (y + 0.5) * TILE;
      const h = hash2(x * 11, y * 5 + 1), gy = this.terrain.ground(x + 0.5, y + 0.5);
      if (f === F.FOUNTAIN || f === F.BLESSED_FOUNTAIN) {
        const holy = f === F.BLESSED_FOUNTAIN;
        for (let i = 0; i < 30; i++) {
          const a = i * 2.4, v = 0.42 + hash2(i, x) * 0.22;
          this.emitted.push({ p: [cx, gy + 1.3, cz], v: [Math.cos(a) * v, 1.5, Math.sin(a) * v], life: 1.0, phase: i / 30 + hash2(i, y) * 0.2, size: [0.05, 0.08], colour: holy ? 0xfff0c0 : 0xa0d0ff, alpha: holy ? 0.9 : 0.75, grav: 4.6 });
        }
        if (holy) {
          // Motes of light rise from it and drift away, and it lights the room around it.
          for (let i = 0; i < 26; i++) {
            const a = i * 2.4, r = 0.2 + hash2(i, x + y) * 0.6;
            this.emitted.push({ p: [cx + Math.cos(a) * r, gy + 0.5, cz + Math.sin(a) * r], v: [Math.cos(a) * 0.05, 0.45 + hash2(y, i) * 0.3, Math.sin(a) * 0.05], life: 3 + hash2(i, y) * 1.5, phase: i / 26, size: [0.05, 0.01], colour: 0xffe8a0, alpha: 0.95, sway: 0.25 });
          }
          this.spots.push({ pos: new THREE.Vector3(cx, gy + 1.4, cz), colour: 0xffe2a0, power: 7, cx: x, cy: y, phase: h * 50 });
        }
      } else if (f === F.ALTAR) {
        for (const [ox, oz] of [[-0.7, -0.4], [0.7, -0.4], [-0.7, 0.4], [0.7, 0.4]]) {
          const m = new THREE.Matrix4().makeTranslation(cx + ox, gy, cz + oz);
          this.block("altarCandle", () => buildBlock(0.05, 0.96, 0.05, [0, 0.48, 0], 0xe0d4b0), m);
          this.flame(new THREE.Vector3(cx + ox, gy + 0.98, cz + oz), 0xffb050, 0.06, 4);
        }
        this.spots.push({ pos: new THREE.Vector3(cx, gy + 1.5, cz), colour: 0xffc070, power: 7, cx: x, cy: y, phase: h * 50 });
      } else if (f === F.LAVA) {
        if (h < 0.5) this.emitted.push({ p: [cx + (h - 0.25) * 3, this.terrain.surfaceAt(x, y), cz + (hash2(y, x) - 0.5) * 1.6], v: [0.05, 0.5 + h, 0], life: 2.2 + h * 2, phase: hash2(x, y), size: [0.06, 0.015], colour: 0xff8030, alpha: 1, sway: 0.3 });
        // And the air over it wavers.
        if (hash2(x * 5, y * 3) < 0.5) this.emitted.push({ p: [cx, this.terrain.surfaceAt(x, y) + 0.15, cz], v: [0, 0.55, 0], life: 3 + h, phase: hash2(y, x * 3), size: [0.5, 1.1], colour: 0xff6a30, alpha: 0.07, sway: 0.5 });
        if (x % 3 === 1 && y % 3 === 1) this.spots.push({ pos: new THREE.Vector3(cx, this.terrain.surfaceAt(x, y) + 0.8, cz), colour: 0xff5018, power: 11, cx: x, cy: y, phase: h * 50 });
      } else if (f === F.STAIRS_DOWN || f === F.STAIRS_UP || f === F.EXIT_DUNGEON) {
        const [dx, dy] = stairFacing(l, x, y), colour = STAIR_COLOURS[f === F.STAIRS_DOWN ? "down" : f === F.STAIRS_UP ? "up" : "exit"];
        this.spots.push({ pos: new THREE.Vector3(cx + dx * 0.95, gy + 1.15, cz + dy * 0.95), colour, power: 4, cx: x, cy: y, phase: h * 50 });
      } else if (f === F.BRANCH_DOWN || f === F.BRANCH_UP) {
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4, r = 0.5 + hash2(i, x) * 0.5;
          this.emitted.push({ p: [cx + Math.cos(a) * r, gy + 0.1, cz + Math.sin(a) * r], v: [-Math.cos(a) * r * 0.3, 0.8, -Math.sin(a) * r * 0.3], life: 2.6, phase: i / 14, size: [0.07, 0.02], colour: 0xffc070, alpha: 0.8 });
        }
      }
      // What drifts through the air of a branch drifts out of it.
      const near = this.bleeds.length && this.open(x, y) ? this.dress(x, y, hash2(x * 29 + 3, y * 31 + 5)) : this.theme;
      if (near !== this.theme && h < 0.5) for (let i = 0; i < 2; i++) {
        const m = near.motes, r = (k: number) => hash2(x * 3 + i * 7 + k, y * 5 + k * 3);
        this.emitted.push({ p: [cx + (r(1) - 0.5) * 2, gy + 0.3 + r(2) * 1.8, cz + (r(3) - 0.5) * 2], v: [m.vel[0], m.vel[1], m.vel[2]], life: 4 + r(4) * 3, phase: r(5), size: [m.size * 1.3, m.size * 1.3], colour: m.colour, alpha: Math.min(0.9, m.alpha * 1.2), sway: 0.3 });
      }
      if (this.theme.drips && !this.terrain.sky && this.open(x, y) && hash2(x * 17, y * 23) < 0.025) {
        // Falls for a fraction of its cycle, then waits below the floor.
        this.emitted.push({ p: [cx + (h - 0.5), this.terrain.ceiling(x, y), cz + (hash2(y, x) - 0.5)], v: [0, 0, 0], life: 2.5 + h * 3, phase: h, size: [0.035, 0.035], colour: 0x90b8d8, alpha: 0.9, grav: 9 });
      }
    }
  }

  // ---------------------------------------------------------------- scene objects

  private flush(): void {
    const t = this.theme;
    const solid = this.track(decorMaterial());
    const hung = this.track(swaying(decorMaterial(), 0.3)), onWall = this.track(swaying(decorMaterial(), 0.3, true)), grown = this.track(swaying(decorMaterial(), 0.22));
    const glow = this.track(new THREE.MeshBasicMaterial({ vertexColors: true }));
    const pal: Palette = { rock: this.pal.rock, light: t.light, accent: t.accent };
    const add = (geo: THREE.BufferGeometry | undefined, mat: THREE.Material, at: THREE.Matrix4[], own = at) => {
      if (!geo || !at.length) return;
      for (const mesh of instanced(this.track(geo), mat, at)) {
        this.group.add(this.track(mesh));
        (mesh.userData.ids as number[]).forEach((n, i) => {
          const id = this.propOf.get(own[n]);
          if (id === undefined) return;
          const a = this.drawn.get(id);
          if (a) a.push({ mesh, i });
          else this.drawn.set(id, [{ mesh, i }]);
        });
      }
    };
    for (const [kind, at] of this.inst) {
      const p = buildProp(kind, pal), hangs = HANGS.has(kind), soft = kind === "hangingChain" || kind === "roots" ? hung : hangs ? onWall : GROWS.has(kind) ? grown : solid;
      if (soft !== solid && p.solid) loosen(p.solid, hangs);
      // Mirrored instances need their own mesh: the winding order flips with the sign of the matrix.
      const plain = at.filter((m) => m.determinant() > 0), flipped = at.filter((m) => m.determinant() < 0);
      add(p.solid, soft, plain);
      add(p.glow, glow, plain);
      if (flipped.length) {
        const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
        const unflipped = flipped.map((m) => m.clone().multiply(mirror));
        add(p.solid, soft, unflipped, flipped);
        add(p.glow, glow, unflipped, flipped);
      }
    }
    for (const b of this.blocks) add(b.geo(), solid, b.at);
    if (this.glows.length) {
      add(new THREE.PlaneGeometry(TILE, TILE), this.track(new THREE.MeshBasicMaterial({
        map: glowTexture(), color: t.light, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
      })), this.glows);
    }
    this.inst.clear();
    this.propOf.clear();
    this.blocks = [];
  }

  private addWebs(): void {
    if (this.terrain.sky) return;
    const at: THREE.Matrix4[] = [];
    const eu = new THREE.Euler(), q = new THREE.Quaternion();
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (!this.open(x, y)) continue;
      for (let d = 0; d < 4; d++) {
        const [ax, ay] = DIRS[d], [bx, by] = DIRS[(d + 1) % 4];
        if (!this.wall(x + ax, y + ay) || !this.wall(x + bx, y + by) || hash2(x * 4 + d, y * 9 + 2) >= this.theme.webs) continue;
        // A vertical sheet stretched diagonally out of the corner, hung from the ceiling.
        const s = 0.7 + hash2(x + d, y * 5) * 0.5;
        const ix = -(ax + bx), iy = -(ay + by);
        q.setFromEuler(eu.set(0, Math.atan2(-iy, ix), 0));
        at.push(new THREE.Matrix4().compose(new THREE.Vector3((x + 0.5 + (ax + bx) * 0.5) * TILE, this.terrain.ceiling(x, y) - 0.02, (y + 0.5 + (ay + by) * 0.5) * TILE), q, new THREE.Vector3(s, s, s)));
      }
    }
    if (!at.length) return;
    const geo = this.track(loosen(new THREE.PlaneGeometry(1, 1, 2, 2).translate(0.5, -0.5, 0), true));
    const mesh = this.track(new THREE.InstancedMesh(geo, this.track(swaying(new THREE.MeshStandardMaterial({ map: webTexture(), transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, emissive: 0x303038 }), 0.2)), at.length));
    at.forEach((m, i) => mesh.setMatrixAt(i, m));
    this.group.add(mesh);
  }

  private addShafts(): void {
    if (this.theme.shafts === undefined || this.terrain.sky) return;
    for (let y = 2; y < GYM - 2; y++) for (let x = 2; x < GXM - 2; x++) {
      if (hash2(x * 5 + 9, y * 3 + 4) > 0.035) continue;
      let clear = true;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (!this.open(x + ox, y + oy)) clear = false;
      if (clear && this.shafts.every(([sx, sy]) => Math.hypot(sx - x, sy - y) > 5)) this.shafts.push([x, y]);
    }
    if (!this.shafts.length) return;
    const geo = this.track(new THREE.CylinderGeometry(0.35, 0.95, 1, 14, 1, true).translate(0, 0.5, 0));
    const mat = this.track(new THREE.MeshBasicMaterial({ map: shaftTexture(), color: this.theme.shafts, transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
    const mesh = this.track(new THREE.InstancedMesh(geo, mat, this.shafts.length));
    this.shafts.forEach(([x, y], i) => {
      const gy = this.terrain.ground(x + 0.5, y + 0.5);
      const m = new THREE.Matrix4().makeRotationY(hash2(x, y) * 6).scale(new THREE.Vector3(1, this.terrain.ceiling(x, y) + 0.3 - gy, 1));
      mesh.setMatrixAt(i, m.setPosition((x + 0.5) * TILE, gy, (y + 0.5) * TILE));
      this.spots.push({ pos: new THREE.Vector3((x + 0.5) * TILE, gy + 1.6, (y + 0.5) * TILE), colour: this.theme.shafts!, power: 7, cx: x, cy: y, phase: -1 });
    });
    this.group.add(mesh);
  }

  private points(geo: THREE.BufferGeometry, vert: string, uniforms: Record<string, THREE.IUniform>, additive: boolean): void {
    const u = { uTime: { value: 0 }, uScale: { value: 600 }, ...uniforms };
    this.uniforms.push(u);
    const mat = this.track(new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: SPRITE_FRAG, uniforms: u, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    const pts = new THREE.Points(this.track(geo), mat);
    pts.frustumCulled = false;
    pts.renderOrder = 1;
    this.group.add(pts);
  }

  private addEmitters(): void {
    const e = this.emitted;
    if (!e.length) return;
    const geo = new THREE.BufferGeometry();
    const attr = (name: string, n: number, get: (x: Emitted) => number[]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(e.flatMap(get), n));
    attr("position", 3, (x) => x.p);
    attr("aVel", 3, (x) => x.v);
    attr("aCol", 4, (x) => [...srgb(x.colour), x.alpha]);
    attr("aLife", 4, (x) => [x.life, x.phase, x.grav ?? 0, x.sway ?? 0]);
    attr("aSize", 2, (x) => x.size);
    this.emitCol = geo.attributes.aCol as THREE.BufferAttribute;
    this.points(geo, EMIT_VERT, {}, true);
    this.emitted = [];
  }

  private addMotes(m: Motes, height: number): void {
    const geo = new THREE.BufferGeometry();
    const pos: number[] = [], rnd: number[] = [];
    for (let i = 0; i < m.n; i++) {
      pos.push(hash2(i, 1), hash2(i, 2), hash2(i, 3));
      rnd.push(hash2(i, 4), hash2(i, 5));
    }
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("aRnd", new THREE.Float32BufferAttribute(rnd, 2));
    this.points(geo, MOTE_VERT, {
      uSize: { value: m.size }, uSway: { value: m.sway }, uBlink: { value: m.blink ?? 0 }, uAlpha: { value: m.alpha },
      uVel: { value: new THREE.Vector3(...m.vel) }, uBox: { value: new THREE.Vector3(24, height, 24) }, uBase: { value: 0 }, uCam: { value: new THREE.Vector3() }, uCol: { value: new THREE.Vector3(...srgb(m.colour)) },
    }, !!m.glow);
  }

  // ---------------------------------------------------------------- floor painting

  /** Contact shadows along walls, stains, and the pools of light under the fixtures, baked into the floor texture. */
  paintFloor(ctx: CanvasRenderingContext2D, px: number): void {
    for (const _ of this.paintingFloor(ctx, px)) { /* all at once */ }
  }

  /** The floor painted a few rows at a time: it yields between them. */
  *paintingFloor(ctx: CanvasRenderingContext2D, px: number): Generator<void> {
    const l = this.level;
    const side = document.createElement("canvas"), corner = document.createElement("canvas");
    for (const c of [side, corner]) { c.width = c.height = px; }
    const grad = (g: CanvasGradient) => { g.addColorStop(0, "rgba(0,0,0,0.62)"); g.addColorStop(0.5, "rgba(0,0,0,0.2)"); g.addColorStop(1, "rgba(0,0,0,0)"); return g; };
    const sc = side.getContext("2d")!, cc = corner.getContext("2d")!;
    sc.fillStyle = grad(sc.createLinearGradient(0, 0, 0, px * 0.5));
    sc.fillRect(0, 0, px, px);
    cc.fillStyle = grad(cc.createRadialGradient(0, 0, 0, 0, 0, px * 0.5));
    cc.fillRect(0, 0, px, px);
    const stamp = (c: HTMLCanvasElement, x: number, y: number, quarter: number) => {
      ctx.save();
      ctx.translate((x + 0.5) * px, (y + 0.5) * px);
      ctx.rotate((quarter * Math.PI) / 2);
      ctx.drawImage(c, -px / 2, -px / 2);
      ctx.restore();
    };
    const css = (c: number, a: number) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (x === 0 && y % 12 === 11) yield;
      if (l.get(x, y) !== F.FLOOR) continue;
      this.dress(x, y, hash2(x * 19 + 6, y * 23 + 1)).stains.forEach(([c, chance], k) => {
        if (hash2(x * 7 + k * 31, y * 11 + k) >= chance) return;
        // A speckled blotch that thins out towards its edge, kept inside its cell so it never climbs under a wall.
        ctx.fillStyle = css(c, 0.4);
        for (let i = 0; i < 70; i++) {
          const a = hash2(x + i, y * 3 + k) * 6.28, r = (hash2(x * 3 + k, y + i) ** 1.3) * px * 0.48, s = r < px * 0.2 ? 3 : 2;
          ctx.fillRect(Math.round((x + 0.5) * px + Math.cos(a) * r), Math.round((y + 0.5) * px + Math.sin(a) * r * 0.8), s, s);
        }
      });
    }
    yield;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      if (x === 0 && y % 12 === 11) yield;
      if (this.wall(x, y) || l.get(x, y) === F.LAVA) continue;
      for (let d = 0; d < 4; d++) {
        const [ax, ay] = DIRS[d], [bx, by] = DIRS[(d + 3) % 4];
        if (this.wall(x + ax, y + ay)) stamp(side, x, y, d);
        else if (!this.wall(x + bx, y + by) && this.wall(x + ax + bx, y + ay + by)) stamp(corner, x, y, d);
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    // Light from windows lies on the floor in their shape.
    for (const b of this.outlook?.beams ?? []) {
      const pts = b.outline.map((p) => p.clone().addScaledVector(b.dir, Math.max(0, p.y - b.floor) / -b.dir.y));
      const path = (grow: number) => {
        const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length, mz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
        ctx.beginPath();
        for (const p of pts) ctx.lineTo(((mx + (p.x - mx) * grow) / TILE) * px, ((mz + (p.z - mz) * grow) / TILE) * px);
        ctx.closePath();
      };
      ctx.save();
      ctx.beginPath();
      for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) {
        const x = b.cx + ox, y = b.cy + oy;
        if (!this.wall(x, y) && l.los(b.cx, b.cy, x, y)) ctx.rect(x * px, y * px, px, px);
      }
      ctx.clip();
      for (const [grow, a] of [[1.25, 0.06], [1.12, 0.08], [1, 0.14], [0.9, 0.1]]) { path(grow); ctx.fillStyle = css(b.colour, a * b.strength); ctx.fill(); }
      ctx.restore();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- per frame

  /** `dt` drives the light fades; `viewScale` is pixels per world unit at distance 1. */
  update(dt: number, time: number, cam: THREE.Vector3, viewScale: number): void {
    for (const u of this.uniforms) {
      u.uTime.value = time;
      u.uScale.value = viewScale;
      (u.uCam?.value as THREE.Vector3 | undefined)?.copy(cam);
      if (u.uBase) u.uBase.value = this.terrain.groundAt(cam.x, cam.z);
    }
    this.pickT -= dt;
    if (this.pickT <= 0) {
      this.pickT = 0.2;
      this.pickLights(cam);
    }
    for (const s of this.lights) {
      const on = s.spot && this.wanted.has(s.spot);
      s.k = Math.max(0, Math.min(1, s.k + (on ? dt : -dt) * 2.5));
      if (!s.spot) continue;
      const p = s.spot.phase;
      const flicker = p < 0 ? 1 : 0.9 + 0.07 * Math.sin(time * 11 + p) + 0.06 * Math.sin(time * 17.3 + p * 2) + 0.05 * Math.sin(time * 5.1 + p * 3);
      s.l.intensity = s.spot.power * s.k * flicker * FLICKER;
      if (s.k <= 0 && !on) s.spot = undefined;
    }
  }

  /** Something that shines and isn't part of the scenery. */
  addLight(pos: THREE.Vector3, colour: number, power: number, cx: number, cy: number): void { this.spots.push({ pos, colour, power, cx, cy, phase: hash2(cx, cy) * 50 }); }

  /** Everything that shines, for baking: x, y, z, r, g, b of each. */
  shining(): Float32Array {
    const c = new THREE.Color();
    return Float32Array.from(this.spots.flatMap((s) => { c.setHex(s.colour).multiplyScalar(s.power * BAKED); return [s.pos.x, s.pos.y, s.pos.z, c.r, c.g, c.b]; }));
  }

  private wanted = new Set<LightSpot>();

  /** Give the real lights to the nearest fixtures in view (unshadowed lights would shine through walls otherwise). */
  private pickLights(cam: THREE.Vector3): void {
    const px = Math.floor(cam.x / TILE), py = Math.floor(cam.z / TILE);
    const near = this.spots
      .map((s) => ({ s, d: (s.pos.x - cam.x) ** 2 + (s.pos.z - cam.z) ** 2 }))
      .filter((o) => o.d < (9 * TILE) ** 2)
      .sort((a, b) => a.d - b.d);
    this.wanted.clear();
    for (const { s } of near) {
      if (this.wanted.size >= LIGHTS) break;
      if (this.level.los(px, py, s.cx, s.cy, 9)) this.wanted.add(s);
    }
    for (const s of this.wanted) {
      if (this.lights.some((l) => l.spot === s)) continue;
      const free = this.lights.find((l) => !l.spot);
      if (!free) break; // one is still fading out; try again shortly
      free.spot = s;
      free.k = 0;
      free.l.position.copy(s.pos);
      free.l.color.setHex(s.colour);
    }
  }
}
