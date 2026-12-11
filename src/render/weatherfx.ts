// Weather blowing in (game/weather.ts): rain and snow falling past every window and balcony on the floor, splashing on the
// sills and ledges, mist creeping over them, and lightning. The drops are moved on the graphics card, so every opening has
// them at once for next to nothing; the sky beyond the openings has its own, further off (sky.ts).
import * as THREE from "three";
import { TILE } from "../constants";
import { AIR_OUT, AIR_SIDE, balconyCell } from "../dungeon/balcony";
import type { Level } from "../dungeon/level";
import { type Opening, type Outlook, at } from "./outlook";
import { AIR_DOWN, AIR_UP, type Terrain } from "./terrain";

interface Emitter {
  /** A window, a ledge, or all around you under the sky. */
  kind: "window" | "ledge" | "open";
  /** The middle of it, the way in, sideways, its half width, how far it reaches outwards, and its heights. */
  mid: THREE.Vector3; inward: THREE.Vector3; side: THREE.Vector3; half: number; out: number; lo: number; hi: number; floor: number;
}

const MIST = 80;
/** How dark the sky outside gets. */
const GLOOM: Record<string, number> = { rain: 0.55, storm: 0.85, snow: 0.45, fog: 0.6 };
/** How many of the drops fall. */
const DENSITY: Record<string, number> = { rain: 0.7, storm: 1, snow: 0.6 };
const rr = (a: number, b: number) => a + Math.random() * (b - a);

function softDot(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Each drop is a quad: where it falls (x, z), the top and bottom of its fall, and some chance. It falls straight down.
const DROP_VERT = `
attribute vec2 aCorner;
attribute vec4 aA;
attribute vec4 aB;
uniform float uTime, uK, uSnow, uDensity, uSpeed;
uniform vec3 uCam;
varying vec2 vUv;
varying float vA;
#include <fog_pars_vertex>
void main() {
  float seed = aB.x, r = aB.y;
  vec3 p = vec3(aA.x, 0.0, aA.y);
  float top = aA.z, bot = aA.w;
  // Under the sky the drops are all around you wherever you go.
  if (aB.z > 0.5) { p.xz = uCam.xz + mod(p.xz - uCam.xz + aB.w, 2.0 * aB.w) - aB.w; top += uCam.y; bot += uCam.y; }
  float span = max(top - bot, 0.1);
  float speed = mix(mix(9.5, 13.0, r), mix(0.8, 1.4, r), uSnow) * uSpeed;
  p.y = top - mod(uTime * speed + seed * 97.0, span);
  float a = smoothstep(top, top - 0.8, p.y) * step(fract(seed * 13.71), uDensity);
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-5, 0.0, 0.0));
  if (uSnow > 0.5) {
    p.x += sin(uTime * 0.9 + seed * 40.0) * 0.22;
    p.z += cos(uTime * 0.7 + seed * 23.0) * 0.22;
    vec3 up = normalize(cross(toCam, right));
    float size = 0.035 + 0.025 * r;
    p += right * aCorner.x * size + up * (aCorner.y * 2.0 - 1.0) * size;
  } else {
    // At least a pixel or so wide however far off, and longer the faster it falls; the head at the bottom.
    float w = max(0.011, dist * 0.0016);
    p += right * aCorner.x * w + vec3(0.0, aCorner.y * (0.28 + speed * 0.035), 0.0);
    a *= smoothstep(0.4, 2.5, dist);
  }
  vUv = aCorner;
  vA = a * uK;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const DROP_FRAG = `
uniform vec3 uColor;
uniform float uSnow, uOpacity;
varying vec2 vUv;
varying float vA;
#include <fog_pars_fragment>
void main() {
  float a;
  if (uSnow > 0.5) a = smoothstep(1.0, 0.15, length(vec2(vUv.x, vUv.y * 2.0 - 1.0)));
  else a = pow(1.0 - abs(vUv.x), 1.5) * (1.0 - vUv.y) * (0.6 + 0.4 * smoothstep(0.25, 0.0, vUv.y));
  gl_FragColor = vec4(uColor, a * vA * uOpacity);
  if (gl_FragColor.a < 0.004) discard;
  #include <fog_fragment>
}`;

// A splash: a ring spreading on the floor, each time a little way off from the last.
const SPLASH_VERT = `
attribute vec2 aCorner;
attribute vec4 aA;
uniform float uTime, uK, uDensity;
varying vec2 vUv;
varying float vPh, vA;
#include <fog_pars_vertex>
float h1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float seed = aA.w, per = 0.4 + 0.5 * h1(seed * 3.1);
  float tt = uTime / per + seed * 11.0, cyc = floor(tt);
  vPh = fract(tt);
  vec3 p = vec3(aA.x + (h1(cyc * 1.3 + seed * 7.0) - 0.5) * 0.6, aA.z + 0.02, aA.y + (h1(cyc * 2.7 + seed * 5.0) - 0.5) * 0.6);
  vA = uK * step(h1(cyc * 0.37 + seed * 3.3), uDensity);
  p.xz += aCorner * 0.17;
  vUv = aCorner;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const SPLASH_FRAG = `
uniform vec3 uColor;
varying vec2 vUv;
varying float vPh, vA;
#include <fog_pars_fragment>
void main() {
  float r = length(vUv);
  float ring = smoothstep(0.13, 0.0, abs(r - (0.15 + 0.8 * vPh))) * (1.0 - vPh);
  float hit = smoothstep(0.35, 0.0, r) * (1.0 - smoothstep(0.0, 0.18, vPh));
  gl_FragColor = vec4(uColor, (ring * 0.8 + hit * 0.9) * vA);
  if (gl_FragColor.a < 0.004) discard;
  #include <fog_fragment>
}`;

/** Quads for many little things: a corner per vertex, and each quad's own attributes repeated over its four. */
class Quads {
  corner: number[] = []; a: number[] = []; b: number[] = []; index: number[] = [];
  constructor(private corners: [number, number][]) {}
  add(a: [number, number, number, number], b: [number, number, number, number] = [0, 0, 0, 0]): void {
    const n = this.corner.length / 2;
    for (const c of this.corners) { this.corner.push(...c); this.a.push(...a); this.b.push(...b); }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  get count(): number { return this.corner.length / 8; }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("aCorner", new THREE.Float32BufferAttribute(this.corner, 2));
    g.setAttribute("aA", new THREE.Float32BufferAttribute(this.a, 4));
    g.setAttribute("aB", new THREE.Float32BufferAttribute(this.b, 4));
    // Unused by the shaders, but three.js counts the vertices by it.
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((this.corner.length / 2) * 3), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** The sill of an opening, or its top, at a position across it. */
function edgeAt(o: Opening, s: number, which: "lo" | "hi"): number {
  const e = o[which];
  for (let i = 1; i < o.s.length; i++) if (s <= o.s[i]) { const k = (s - o.s[i - 1]) / (o.s[i] - o.s[i - 1] || 1); return e[i - 1] + (e[i] - e[i - 1]) * k; }
  return e[e.length - 1];
}

export interface WeatherNow { gloom: number; flash: number; rain: number; snow: number; mist: number }

export class WeatherFx {
  readonly group = new THREE.Group();
  private emitters: Emitter[] = [];
  private drops?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private splashes?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private mist: THREE.Points;
  private mistPos = new Float32Array(MIST * 3);
  private mistVel = new Float32Array(MIST * 3);
  private mistLife = new Float32Array(MIST);
  private kind = "";
  private k = 0;
  private time = 0;
  private flash = 0;
  private nextBolt = 6;
  private frees: (() => void)[] = [];
  /** Thunder after lightning: how long after, and how loud. */
  thunder?: (delay: number, loud: number) => void;

  constructor(level: Level, terrain: Terrain, outlook: Outlook | undefined, outdoors: boolean) {
    const drops = new Quads([[-1, 0], [1, 0], [1, 1], [-1, 1]]), splashes = new Quads([[-1, -1], [1, -1], [1, 1], [-1, 1]]);
    const chance = (): [number, number] => [Math.random(), Math.random()];
    for (const o of outlook?.openings.values() ?? []) {
      const inward = new THREE.Vector3(-o.dx, 0, -o.dy), side = new THREE.Vector3(-o.dy, 0, o.dx), floor = terrain.ground(o.x + 0.5, o.y + 0.5);
      const half = Math.max(...o.s.map(Math.abs));
      this.emitters.push({ kind: "window", mid: at(o, 0, 0, -0.3), inward, side, half, out: 0, lo: Math.min(...o.lo), hi: Math.max(...o.hi), floor });
      // Water running off the head of the opening at its outer end, and splashing on the sill.
      const n = Math.ceil(half * 2 * 9);
      for (let i = 0; i < n; i++) {
        const s = rr(-half + 0.05, half - 0.05), lo = edgeAt(o, s, "lo"), hi = edgeAt(o, s, "hi");
        if (hi - lo < 0.3) continue;
        const p = at(o, s, 0, -o.depth + rr(0.04, 0.16));
        drops.add([p.x, p.z, hi - 0.02, lo], [...chance(), 0, 0]);
      }
      for (let i = 0; i < Math.ceil(half * 4); i++) {
        const s = rr(-half + 0.15, half - 0.15), p = at(o, s, 0, -rr(0.12, o.depth - 0.08));
        splashes.add([p.x, p.z, edgeAt(o, s, "lo"), Math.random() * 100]);
      }
    }
    if (outlook) for (const b of level.balconies ?? []) {
      const [x, y] = balconyCell(b, 1, 0), floor = terrain.ground(x + 0.5, y + 0.5);
      const e: Emitter = { kind: "ledge", mid: at({ x, y, dx: b.dx, dy: b.dy }, 0, 0, 0), inward: new THREE.Vector3(-b.dx, 0, -b.dy), side: new THREE.Vector3(-b.dy, 0, b.dx),
        half: (AIR_SIDE + 0.5) * TILE, out: (AIR_OUT - 1) * TILE, lo: floor, hi: floor + AIR_UP, floor };
      this.emitters.push(e);
      const place = (s: number, o: number) => new THREE.Vector3(e.mid.x + e.side.x * s - e.inward.x * o, 0, e.mid.z + e.side.z * s - e.inward.z * o);
      // From the outer edge of the archway outwards, over the ledge and the air on either side, and on down past it.
      const n = Math.round(e.half * 2 * e.out * 7);
      for (let i = 0; i < n; i++) {
        const s = rr(-e.half, e.half), o = rr(0.15, e.out), p = place(s, o);
        const onLedge = Math.abs(s) <= 1.5 * TILE && o < 2 * TILE;
        drops.add([p.x, p.z, e.hi, onLedge ? floor : floor - AIR_DOWN], [...chance(), 0, 0]);
      }
      for (let i = 0; i < 70; i++) { const p = place(rr(-1.4, 1.4) * TILE, rr(0.15, 1.9) * TILE); splashes.add([p.x, p.z, floor, Math.random() * 100]); }
    }
    if (outdoors) {
      this.emitters.push({ kind: "open", mid: new THREE.Vector3(), inward: new THREE.Vector3(1, 0, 0), side: new THREE.Vector3(0, 0, 1), half: 13, out: 13, lo: 0, hi: 7, floor: 0 });
      for (let i = 0; i < 4000; i++) drops.add([rr(-14, 14), rr(-14, 14), 9, -1.8], [...chance(), 1, 14]);
    }
    if (drops.count) {
      const g = drops.geometry(), m = new THREE.ShaderMaterial({
        vertexShader: DROP_VERT, fragmentShader: DROP_FRAG, transparent: true, depthWrite: false, fog: true,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
          uTime: { value: 0 }, uK: { value: 0 }, uSnow: { value: 0 }, uDensity: { value: 1 }, uSpeed: { value: 1 }, uCam: { value: new THREE.Vector3() },
          uColor: { value: new THREE.Color() }, uOpacity: { value: 0.5 },
        }]),
      });
      this.drops = new THREE.Mesh(g, m);
      this.frees.push(() => { g.dispose(); m.dispose(); });
    }
    if (splashes.count) {
      const g = splashes.geometry(), m = new THREE.ShaderMaterial({
        vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, transparent: true, depthWrite: false, fog: true,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uK: { value: 0 }, uDensity: { value: 1 }, uColor: { value: new THREE.Color(0xe4ecf6) } }]),
      });
      this.splashes = new THREE.Mesh(g, m);
      this.frees.push(() => { g.dispose(); m.dispose(); });
    }
    const dot = softDot();
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(this.mistPos, 3));
    const mm = new THREE.PointsMaterial({ color: 0xc8d0d8, size: 2.4, map: dot, transparent: true, opacity: 0.08, depthWrite: false });
    this.mist = new THREE.Points(mg, mm);
    for (const o of [this.drops, this.splashes, this.mist]) if (o) { o.frustumCulled = false; o.visible = false; this.group.add(o); }
    this.frees.push(() => { mg.dispose(); mm.dispose(); dot.dispose(); });
  }

  get any(): boolean { return this.emitters.length > 0; }

  /** `kind`: what blows in now, if anything. Returns how dark it is outside, the lightning, and how hard it rains, snows or mists. */
  update(dt: number, cam: THREE.Vector3, kind: string | undefined): WeatherNow {
    if (kind && kind !== this.kind && this.k < 0.05) this.kind = kind;
    const want = kind && kind === this.kind ? 1 : 0;
    this.k += Math.sign(want - this.k) * Math.min(Math.abs(want - this.k), dt / 8);
    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.time += dt;
    const on = this.k > 0.01 && this.emitters.length > 0, wet = this.kind === "rain" || this.kind === "storm", snow = this.kind === "snow";
    if (this.drops) this.drops.visible = on && (wet || snow);
    if (this.splashes) this.splashes.visible = on && wet;
    this.mist.visible = on && this.kind === "fog";
    if (!on) return { gloom: 0, flash: 0, rain: 0, snow: 0, mist: 0 };
    if (this.kind === "storm" && (this.nextBolt -= dt) <= 0) {
      this.nextBolt = rr(7, 24);
      this.flash = rr(0.7, 1.2);
      if (this.near(cam).length > 0) this.thunder?.(rr(0.3, 2.2), rr(0.5, 1) * this.k);
    }
    const density = DENSITY[this.kind] ?? 0;
    if (this.drops?.visible) {
      const u = this.drops.material.uniforms;
      u.uTime.value = this.time; u.uK.value = this.k; u.uSnow.value = snow ? 1 : 0; u.uDensity.value = density;
      u.uSpeed.value = this.kind === "storm" ? 1.15 : 1; (u.uCam.value as THREE.Vector3).copy(cam);
      u.uOpacity.value = snow ? 0.9 : this.kind === "storm" ? 0.85 : 0.75;
      (u.uColor.value as THREE.Color).setHex(snow ? 0xf4f8ff : 0xd0dbe8).lerp(new THREE.Color(1, 1, 1), Math.min(1, this.flash));
    }
    if (this.splashes?.visible) {
      const u = this.splashes.material.uniforms;
      u.uTime.value = this.time; u.uK.value = this.k; u.uDensity.value = density;
    }
    if (this.mist.visible) this.drift(dt, this.near(cam));
    return { gloom: GLOOM[this.kind] * this.k, flash: this.flash, rain: wet ? density * this.k : 0, snow: snow ? density * this.k : 0, mist: this.kind === "fog" ? this.k : 0 };
  }

  private near(cam: THREE.Vector3): Emitter[] {
    return this.emitters.filter((e) => e.kind === "open" || Math.hypot(e.mid.x - cam.x, e.mid.z - cam.z) < 36);
  }

  /** Mist: big soft puffs hanging in the openings, only just creeping in. */
  private drift(dt: number, near: Emitter[]): void {
    const p = this.mistPos, v = this.mistVel;
    for (let i = 0; i < MIST; i++) {
      const j = i * 3;
      if ((this.mistLife[i] -= dt) <= 0) {
        const e = near[i % Math.max(1, near.length)];
        if (!e || i > MIST * this.k) { p[j + 1] = -1e4; this.mistLife[i] = 1; continue; }
        const s = rr(-e.half, e.half);
        p[j] = e.mid.x + e.side.x * s; p[j + 1] = e.kind === "window" ? rr(e.lo, e.hi) : e.floor + rr(0.3, 2); p[j + 2] = e.mid.z + e.side.z * s;
        const along = rr(-0.25, 0.25), inn = rr(0.03, 0.12);
        v[j] = e.inward.x * inn + e.side.x * along; v[j + 1] = -rr(0, 0.04); v[j + 2] = e.inward.z * inn + e.side.z * along;
        this.mistLife[i] = rr(6, 10);
      }
      p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
    }
    this.mist.geometry.getAttribute("position").needsUpdate = true;
  }

  dispose(): void {
    for (const d of this.frees) d();
    this.group.clear();
  }
}
