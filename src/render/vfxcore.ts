// Core VFX engine: pooled GPU point-sprite particles (additive glow + alpha-blended smoke),
// short-lived meshes (shockwave rings, light pillars, lightning arcs, fireballs),
// flash lights, camera shake and full-screen tints.
import * as THREE from "three";

export const R = Math.random;
export const rr = (a: number, b: number): number => a + R() * (b - a);
export const pickc = (a: number[]): number => a[(R() * a.length) | 0];
export const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
export function randUnit(): THREE.Vector3 {
  const u = R() * 2 - 1, a = R() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return V(Math.cos(a) * s, u, Math.sin(a) * s);
}

export interface Emit {
  p: THREE.Vector3;
  v?: THREE.Vector3;
  life: number;
  size: number;
  size1?: number;
  colour: number;
  alpha?: number;
  /** Positive pulls down, negative makes it rise (units/s²). */
  grav?: number;
  /** Velocity damping per second. */
  drag?: number;
  /** Orbit around a vertical axis (rad/s). */
  swirl?: { cx: number; cz: number; w: number };
}

export interface Spray {
  cols: number[];
  n: number;
  speed?: [number, number];
  life: [number, number];
  size: [number, number];
  /** End size as a multiple of the start size. */
  grow?: number;
  grav?: number;
  drag?: number;
  up?: number;
  spread?: number;
  alpha?: number;
  norm?: boolean;
  dir?: THREE.Vector3;
  cone?: number;
  flat?: boolean;
  swirl?: number;
}

const VERT = `
attribute float aSize;
attribute vec4 aCol;
uniform float uScale;
varying vec4 vCol;
void main() {
  vCol = aCol;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(0.08, -mv.z);
  gl_PointSize = min(aSize * uScale / d, uScale * 0.6);
  vCol.a *= 1.0 - smoothstep(7.0, 18.0, d);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
varying vec4 vCol;
uniform float uHot;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * (1.0 - r);
  vec3 c = mix(vCol.rgb, vec3(1.0), uHot * smoothstep(0.55, 1.0, 1.0 - r) * 0.6);
  gl_FragColor = vec4(c, vCol.a * a);
}`;

class Pool {
  readonly points: THREE.Points;
  readonly mat: THREE.ShaderMaterial;
  private pos: Float32Array;
  private col: Float32Array;
  private siz: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private a0: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private sw: Float32Array;
  private next = 0;
  private active = 0;

  constructor(private n: number, additive: boolean) {
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    this.siz = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.s0 = new Float32Array(n);
    this.s1 = new Float32Array(n);
    this.a0 = new Float32Array(n);
    this.grav = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.sw = new Float32Array(n * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aCol", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 }, uHot: { value: additive ? 1 : 0 } },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }

  emit(e: Emit): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    if (this.life[i] <= 0) this.active++;
    this.pos.set([e.p.x, e.p.y, e.p.z], i * 3);
    this.vel.set([e.v?.x ?? 0, e.v?.y ?? 0, e.v?.z ?? 0], i * 3);
    // raw sRGB: the shader writes colours straight out
    this.col.set([((e.colour >> 16) & 255) / 255, ((e.colour >> 8) & 255) / 255, (e.colour & 255) / 255, 0], i * 4);
    this.age[i] = 0;
    this.life[i] = Math.max(0.01, e.life);
    this.s0[i] = e.size;
    this.s1[i] = e.size1 ?? e.size;
    this.a0[i] = e.alpha ?? 1;
    this.grav[i] = e.grav ?? 0;
    this.drag[i] = e.drag ?? 0;
    this.sw.set(e.swirl ? [e.swirl.cx, e.swirl.cz, e.swirl.w] : [0, 0, 0], i * 3);
  }

  update(dt: number, scale: number): void {
    this.mat.uniforms.uScale.value = scale;
    if (!this.active) return;
    const { pos, vel, col, siz } = this;
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.life[i] = 0;
        siz[i] = 0;
        col[i * 4 + 3] = 0;
        continue;
      }
      alive++;
      const t = this.age[i] / this.life[i];
      const k = Math.max(0, 1 - this.drag[i] * dt);
      const j = i * 3;
      vel[j] *= k; vel[j + 1] = vel[j + 1] * k - this.grav[i] * dt; vel[j + 2] *= k;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      const w = this.sw[j + 2];
      if (w) {
        const cx = this.sw[j], cz = this.sw[j + 1], a = w * dt, c = Math.cos(a), s = Math.sin(a);
        const dx = pos[j] - cx, dz = pos[j + 2] - cz;
        pos[j] = cx + dx * c - dz * s;
        pos[j + 2] = cz + dx * s + dz * c;
      }
      siz[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      col[i * 4 + 3] = this.a0[i] * Math.min(1, this.age[i] / 0.04) * (1 - t);
    }
    this.active = alive;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aCol.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.siz.fill(0);
    this.active = 0;
    this.points.geometry.attributes.aSize.needsUpdate = true;
  }
}

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Transient {
  o: THREE.Object3D;
  t: number;
  dur: number;
  delay: number;
  step: (k: number) => void;
}

export class VfxCore {
  add = new Pool(4000, true);
  norm = new Pool(1500, false);
  /** Camera shake amplitude (world units), decays each frame. */
  shake = 0;
  /** While showing what another player does: where they are, in tiles. It doesn't shake your camera or colour your screen. */
  other?: { x: number; y: number };
  jolt(s: number): void { if (!this.other) this.shake = Math.max(this.shake, s); }
  camera!: THREE.Camera;
  /** Floor height at world (x, z). Effects are written as if the floor were flat at y = 0 and lifted onto it here. */
  ground: (x: number, z: number) => number = () => 0;
  private transients: Transient[] = [];
  private lights: { l: THREE.PointLight; t: number; dur: number; i0: number }[] = [];
  private flashEl: HTMLDivElement;
  private vigEl: HTMLDivElement;
  private vig = "";
  private flashA = 0;
  private flashDecay = 1;
  private ringTex: THREE.Texture;
  private glowTex: THREE.Texture;
  private fadeTex: THREE.Texture;
  private ringGeo = new THREE.PlaneGeometry(2, 2);
  private pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
  private sphereGeo = new THREE.SphereGeometry(1, 20, 14);

  constructor(protected scene: THREE.Scene, canvas: HTMLCanvasElement) {
    scene.add(this.add.points, this.norm.points);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 8, 1.5);
      scene.add(l);
      this.lights.push({ l, t: 1, dur: 1, i0: 0 });
    }
    this.ringTex = canvasTex(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.62, "rgba(255,255,255,0.05)");
      g.addColorStop(0.86, "rgba(255,255,255,1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    });
    this.glowTex = canvasTex(64, 64, (c) => {
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.3, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    });
    this.fadeTex = canvasTex(4, 64, (c) => {
      const g = c.createLinearGradient(0, 64, 0, 0);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.5, "rgba(255,255,255,0.4)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect(0, 0, 4, 64);
    });
    const mk = () => {
      const d = document.createElement("div");
      d.style.cssText = "position:fixed;inset:0;pointer-events:none;";
      canvas.after(d);
      return d;
    };
    this.vigEl = mk();
    this.flashEl = mk();
    this.flashEl.style.opacity = "0";
  }

  get glowTexture(): THREE.Texture { return this.glowTex; }

  lift(p: THREE.Vector3): THREE.Vector3 {
    return V(p.x, p.y + this.ground(p.x, p.z), p.z);
  }

  /** The reverse, for points taken from the scene (the camera, your hand, the weapon). */
  flat(p: THREE.Vector3): THREE.Vector3 {
    return V(p.x, p.y - this.ground(p.x, p.z), p.z);
  }

  emit(e: Emit, norm = false): void {
    (norm ? this.norm : this.add).emit({ ...e, p: this.lift(e.p) });
  }

  spray(c: THREE.Vector3, s: Spray): void {
    for (let i = 0; i < s.n; i++) {
      let d: THREE.Vector3;
      if (s.dir) d = s.dir.clone().add(randUnit().multiplyScalar(s.cone ?? 0.5)).normalize();
      else {
        d = randUnit();
        if (s.flat) { d.y = 0; d.normalize(); }
      }
      const v = d.multiplyScalar(s.speed ? rr(s.speed[0], s.speed[1]) : 0);
      v.y += s.up ?? 0;
      const p = c.clone();
      if (s.spread) p.add(randUnit().multiplyScalar(s.spread * R()));
      const size = rr(s.size[0], s.size[1]);
      this.emit({
        p, v, life: rr(s.life[0], s.life[1]), size, size1: size * (s.grow ?? 0.3), colour: pickc(s.cols),
        alpha: s.alpha ?? 1, grav: s.grav, drag: s.drag, swirl: s.swirl ? { cx: c.x, cz: c.z, w: s.swirl * (R() < 0.5 && s.swirl < 0 ? -1 : 1) } : undefined,
      }, s.norm);
    }
  }

  /** Particles that rush inward to c. */
  implode(c: THREE.Vector3, cols: number[], n: number, r: number, life: number, size: number): void {
    for (let i = 0; i < n; i++) {
      const d = randUnit().multiplyScalar(r * rr(0.6, 1));
      const l = life * rr(0.8, 1.2);
      this.emit({ p: c.clone().add(d), v: d.clone().multiplyScalar(-1 / l), life: l, size, size1: size * 1.6, colour: pickc(cols) });
    }
  }

  protected addTransient(o: THREE.Object3D, dur: number, step: (k: number) => void, delay = 0): void {
    o.visible = delay <= 0;
    this.scene.add(o);
    this.transients.push({ o, t: -delay, dur, delay, step });
    if (delay <= 0) step(0);
  }

  private basic(colour: number, map: THREE.Texture | null, opacity: number): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color: colour, map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  }

  /** Expanding shockwave ring; flat on the floor, or a billboard facing the camera. */
  ring(c: THREE.Vector3, colour: number, r0: number, r1: number, dur: number, opacity = 0.9, floor = true, delay = 0): void {
    const m = new THREE.Mesh(this.ringGeo, this.basic(colour, this.ringTex, opacity));
    m.position.copy(this.lift(c));
    if (floor) m.rotation.x = -Math.PI / 2;
    const mat = m.material as THREE.MeshBasicMaterial;
    this.addTransient(m, dur, (k) => {
      const e = 1 - (1 - k) * (1 - k);
      m.scale.setScalar(Math.max(0.01, r0 + (r1 - r0) * e));
      mat.opacity = opacity * (1 - k);
      if (!floor) m.quaternion.copy(this.camera.quaternion);
    }, delay);
  }

  /** Vertical column of light rising from the floor at c. */
  pillar(c: THREE.Vector3, colour: number, radius: number, height: number, dur: number, opacity = 0.6): void {
    const m = new THREE.Mesh(this.pillarGeo, this.basic(colour, this.fadeTex, opacity));
    const y0 = this.lift(c).y;
    const mat = m.material as THREE.MeshBasicMaterial;
    this.addTransient(m, dur, (k) => {
      const grow = Math.min(1, k * 5);
      m.scale.set(radius * (1 - k * 0.4), height * grow, radius * (1 - k * 0.4));
      m.position.set(c.x, y0 + (height * grow) / 2, c.z);
      mat.opacity = opacity * (k < 0.2 ? 1 : 1 - (k - 0.2) / 0.8);
    });
  }

  /** Expanding glowing sphere (fireballs, novas). */
  sphere(c: THREE.Vector3, colour: number, r: number, dur: number, opacity = 0.8): void {
    const m = new THREE.Mesh(this.sphereGeo, this.basic(colour, null, opacity));
    m.position.copy(this.lift(c));
    const mat = m.material as THREE.MeshBasicMaterial;
    this.addTransient(m, dur, (k) => {
      m.scale.setScalar(Math.max(0.01, r * (0.25 + 0.75 * Math.sqrt(k))));
      mat.opacity = opacity * (1 - k) * (1 - k);
    });
  }

  /** Soft glowing billboard. */
  flare(c: THREE.Vector3, colour: number, size: number, dur: number, opacity = 1): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    s.position.copy(this.lift(c));
    this.addTransient(s, dur, (k) => {
      s.scale.setScalar(size * (0.6 + 0.4 * k));
      s.material.opacity = opacity * (1 - k);
    });
  }

  private figures = new Map<string, THREE.CanvasTexture>();
  /** A short text as a picture, white with a dark edge; the newest are kept. */
  private figure(text: string): THREE.CanvasTexture {
    let t = this.figures.get(text);
    if (t) this.figures.delete(text);
    else {
      const c = document.createElement("canvas"), g = c.getContext("2d")!, font = "900 52px 'Trebuchet MS', 'Segoe UI', sans-serif";
      g.font = font;
      c.width = Math.ceil(g.measureText(text).width) + 20;
      c.height = 64;
      g.font = font;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      g.lineWidth = 10;
      g.strokeStyle = "#000";
      g.strokeText(text, c.width / 2, 34);
      g.fillStyle = "#fff";
      g.fillText(text, c.width / 2, 34);
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.userData.wide = c.width / c.height;
      if (this.figures.size >= 80) { const [k, old] = this.figures.entries().next().value!; old.dispose(); this.figures.delete(k); }
    }
    this.figures.set(text, t);
    return t;
  }

  /** A number that pops out at c, drifts up and fades. */
  number(c: THREE.Vector3, text: string, colour: number, size: number, big: boolean): void {
    const map = this.figure(text), s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: colour, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    const from = this.lift(c), aside = V(1, 0, 0).applyQuaternion(this.camera.quaternion).multiplyScalar(rr(-0.35, 0.35)), up = rr(0.5, 0.75);
    s.renderOrder = 20;
    this.addTransient(s, big ? 1.25 : 0.95, (k) => {
      const e = 1 - (1 - k) ** 3, peak = big ? 1.6 : 1.25;
      const h = size * (k < 0.12 ? 0.5 + (k / 0.12) * (peak - 0.5) : 1 + (peak - 1) * Math.max(0, 1 - (k - 0.12) / 0.15));
      s.position.copy(from).addScaledVector(aside, e);
      s.position.y += up * e;
      s.scale.set(h * (map.userData.wide as number), h, 1);
      s.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    });
  }

  /** Jagged lightning bolt from a to b. */
  arc(from: THREE.Vector3, to: THREE.Vector3, colour: number, dur: number, radius = 0.02, jag = 0.18): void {
    const a = this.lift(from), b = this.lift(to);
    const n = Math.max(3, Math.round(a.distanceTo(b) * 4));
    const path = new THREE.CurvePath<THREE.Vector3>();
    let prev = a.clone();
    const len = a.distanceTo(b);
    for (let i = 1; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      if (i < n) p.add(randUnit().multiplyScalar(jag * len / n * 2.2));
      path.add(new THREE.LineCurve3(prev, p));
      prev = p;
    }
    const core = new THREE.Mesh(new THREE.TubeGeometry(path, n * 2, radius, 4, false), this.basic(0xffffff, null, 1));
    const glow = new THREE.Mesh(new THREE.TubeGeometry(path, n * 2, radius * 3.5, 5, false), this.basic(colour, null, 0.4));
    const g = new THREE.Group();
    g.add(core, glow);
    this.addTransient(g, dur, (k) => {
      const f = (1 - k) * (0.6 + R() * 0.4);
      (core.material as THREE.MeshBasicMaterial).opacity = f;
      (glow.material as THREE.MeshBasicMaterial).opacity = 0.4 * f;
    });
  }

  light(c: THREE.Vector3, colour: number, intensity: number, distance: number, dur: number): void {
    let best = this.lights[0];
    for (const l of this.lights) if (l.t / l.dur >= best.t / best.dur) best = l;
    best.l.position.copy(this.lift(c));
    best.l.color.setHex(colour);
    best.l.distance = distance;
    best.i0 = intensity;
    best.t = 0;
    best.dur = dur;
    best.l.intensity = intensity;
  }

  screenFlash(colour: number, alpha: number, dur: number): void {
    if (alpha < this.flashA || this.other) return;
    this.flashEl.style.background = `#${colour.toString(16).padStart(6, "0")}`;
    this.flashA = alpha;
    this.flashDecay = alpha / Math.max(0.05, dur);
  }

  /** Persistent full-screen tint (status effects); null clears. */
  setVignette(css: string | null): void {
    const v = css ?? "";
    if (v === this.vig) return;
    this.vig = v;
    this.vigEl.style.boxShadow = v;
  }

  clear(): void {
    this.add.clear();
    this.norm.clear();
    for (const t of this.transients) this.dispose(t.o);
    this.transients = [];
  }

  private dispose(o: THREE.Object3D): void {
    this.scene.remove(o);
    o.traverse((x) => {
      if (x instanceof THREE.Mesh || x instanceof THREE.Sprite) {
        if (x instanceof THREE.Mesh && x.geometry !== this.ringGeo && x.geometry !== this.pillarGeo && x.geometry !== this.sphereGeo && !x.geometry.userData.shared) x.geometry.dispose();
        (x.material as THREE.Material).dispose();
      }
    });
  }

  updateCore(dt: number, viewportH: number, fov: number): void {
    const scale = viewportH / (2 * Math.tan((fov * Math.PI) / 360));
    this.add.update(dt, scale);
    this.norm.update(dt, scale);
    this.transients = this.transients.filter((t) => {
      t.t += dt;
      if (t.t < 0) return true;
      t.o.visible = true;
      const k = t.t / t.dur;
      if (k >= 1) { this.dispose(t.o); return false; }
      t.step(k);
      return true;
    });
    for (const l of this.lights) {
      if (l.t >= l.dur) { l.l.intensity = 0; continue; }
      l.t += dt;
      const k = Math.min(1, l.t / l.dur);
      l.l.intensity = l.i0 * (1 - k) * (1 - k);
    }
    if (this.flashA > 0) {
      this.flashA = Math.max(0, this.flashA - this.flashDecay * dt);
      this.flashEl.style.opacity = this.flashA.toFixed(3);
    }
    this.shake = Math.max(0, this.shake - dt * 0.6);
  }
}
