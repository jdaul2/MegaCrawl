// Solid debris from combat: gibs, bone and stone chips, flying drops, spark streaks, and the stains they leave on floors and walls.
// Everything here is pooled and instanced, and works in real world coordinates.
import * as THREE from "three";
import { colourOf } from "../constants";
import type { Monster } from "../game/monster";
import { R, V, pickc, randUnit, rr } from "./vfxcore";

/** What comes out of a monster when it's struck. */
export interface Innards {
  /** Colours of the spray. */
  cols: number[];
  /** Leaves stains. */
  wet: boolean;
  /** Striking it throws sparks. */
  hard: boolean;
  /** Glowing motes instead of drops (ghosts, living flame). */
  glow: boolean;
  /** Always bursts when killed instead of falling over. */
  shatters: boolean;
  chunks: { shape: Shape; cols: number[] }[];
}
export type Shape = "meat" | "bone" | "chip" | "scrap";

const BONE = [0xd8ccb0, 0xc4b694, 0xe8e0cc];
const shades = (c: number): number[] => [0.75, 1, 1.25].map((k) => new THREE.Color(c).multiplyScalar(k).getHex());
const make = (o: Partial<Innards> & Pick<Innards, "cols">): Innards => ({ wet: false, hard: false, glow: false, shatters: false, chunks: [], ...o });
const known = new Map<string, Innards>();

export function innards(m: Monster): Innards {
  let r = known.get(m.def.id);
  if (!r) known.set(m.def.id, (r = innardsOf(m)));
  return r;
}

function innardsOf(m: Monster): Innards {
  const d = m.def, n = d.name, own = colourOf(d.colour, 0xa0a0a0), is = (h: string) => d.holiness.includes(h);
  const solid = (c: number, hard = true) => make({ cols: shades(c), hard, shatters: true, chunks: [{ shape: "chip", cols: shades(c) }] });
  const blood = (cols: number[], meat: number[]) => make({ cols, wet: true, chunks: [{ shape: "meat", cols: meat }, { shape: "meat", cols: meat }, ...(d.flags.includes("no_skeleton") ? [] : [{ shape: "bone" as const, cols: BONE }])] });
  if (/fire elemental|fire vortex|ember|inferno|orb of fire|foxfire|shooting star|blazeheart core/.test(n)) return make({ cols: [0xff4a10, 0xff8a20, 0xffe080], glow: true, shatters: true });
  if (/ball lightning|air elemental|twister|thermic dynamo|battlesphere|living spell|will-o|^orb of|globe of|vortex|maelstrom|wretched star/.test(n)) return make({ cols: [own, 0xffffff], glow: true, shatters: true });
  if (!/ghost (moth|crab)/.test(n) && (d.glyph === "W" || /ghost|phantom|spectral|wraith|soul wisp|lost soul|bound soul|shadow puppet/.test(n))) return make({ cols: [0x80ffe0, 0xc0fff0, own], glow: true, shatters: true });
  if (/water elemental|wellspring/.test(n)) return make({ cols: [0x60a0ff, 0xc0e0ff, 0x4080e0], shatters: true });
  if (is("nonliving")) {
    if (/weapon|blade|armour|iron|platinum|quicksilver|clockwork|machine|alembic|peacekeeper|cannon|mortar|turret|electric golem|phalanx|bomb|spire/.test(n)) {
      return make({ cols: [0x9098a4, 0xc0c8d4], hard: true, shatters: true, chunks: [{ shape: "scrap", cols: [0x8c94a0, 0xb0b8c4, 0x5c6068] }] });
    }
    if (/ tome$/.test(n)) return make({ cols: [0xe8dcc0, 0xf4ecd8], shatters: true, chunks: [{ shape: "scrap", cols: [0xe8dcc0, 0xf4ecd8, own] }] });
    if (/ice|rime|frost/.test(n)) return solid(0xb8e4ff, false);
    if (/crystal|prism|diamond|glass|tesseract/.test(n)) return solid(0xa8e8e0);
    if (/tree|dummy/.test(n)) return solid(0x7a5530, false);
    if (/tentacle|horror|starspawn|starcursed|zyme|worldbinder|wyrmhole/.test(n)) return make({ cols: [0x50206a, 0x7a3090, 0x2c1040], wet: true, chunks: [{ shape: "meat", cols: [0x6a2c80, 0x40184e] }] });
    if (/gargoyle|golem|statue|nargun|earth|debris|boulder|ushabti|salt|obelisk|Vv|Roxanne|undertaker/.test(n)) return solid(0x8c8478);
    return solid(own);
  }
  if (/haunted armour|undying armoury/.test(n)) return make({ cols: [0x9098a4, 0xc0c8d4], hard: true, shatters: true, chunks: [{ shape: "scrap", cols: [0x8c94a0, 0xb0b8c4, 0x5c6068] }] });
  if (is("plant")) return make({ cols: [0x4c7a24, 0x6c9c34, 0x305018], chunks: [{ shape: "scrap", cols: [0x4c8a28, 0x2f5c1c] }, { shape: "scrap", cols: [0x6a4a28, 0x54391e] }] });
  if (d.glyph === "J" || d.shape === "blob" || /ooze|slime|slymdra/.test(n)) return make({ cols: shades(own), wet: true, shatters: true, chunks: [{ shape: "meat", cols: shades(own) }] });
  if (/skelet|skull|bone|lich$|halazid|Murray|ancient champion|antique champion/.test(n)) return make({ cols: BONE, shatters: true, chunks: [{ shape: "bone", cols: BONE }, { shape: "chip", cols: BONE }] });
  if (/mummy|Khufu|Menkaure/.test(n)) return make({ cols: [0xb8a478, 0x8c7a54], chunks: [{ shape: "scrap", cols: [0xc8b488, 0xa08c60] }, { shape: "bone", cols: BONE }] });
  if (/simulacrum/.test(n)) return solid(0xb8e4ff, false);
  if (is("undead")) return blood([0x3c0c10, 0x2a1408, 0x4c1a14], [0x5a4a38, 0x4a2c24]);
  if (/insect|arachnid|centipede|snail/.test(d.shape)) return make({ cols: [0x9aa828, 0x6c8020, 0xb8c04c], wet: true, chunks: [{ shape: "chip", cols: shades(own) }, { shape: "meat", cols: [0x8c9430, 0x68742c] }] });
  if (is("demonic")) return blood([0x78000c, 0x3c0010, 0xa02010], [0x64101a, 0x3a0c14]);
  return blood([0x900010, 0x6a0008, 0xb01020], [0x8a1c1c, 0x6a1014, 0xa04038]);
}

/** Where debris can go. */
export interface Ground {
  /** Floor height at world (x, z). */
  height(x: number, z: number): number;
  solid(x: number, z: number): boolean;
  /** Solid up to a flat wall at the edge of its tile (not a statue or a door). */
  wall(x: number, z: number): boolean;
  /** Dry floor that can be stained. */
  dry(x: number, z: number): boolean;
}

interface Bit {
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; spinRate: number;
  size: number; t: number; life: number; colour: THREE.Color; rest: boolean;
  /** Drips these colours as it flies. */
  trail?: number[];
}

const Z = V(0, 0, 1), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = V(), tmpV = V(), tmpC = new THREE.Color();

/** One instanced mesh of tumbling or streaking bits. */
class Bits {
  readonly mesh: THREE.InstancedMesh;
  private bits: (Bit | undefined)[];
  private next = 0;

  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, private n: number,
    private o: { grav: number; bounce: number; stretch?: number; additive?: boolean; stick?: boolean }) {
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.bits = new Array<Bit | undefined>(n).fill(undefined);
    this.clear();
    scene.add(this.mesh);
  }

  add(p: THREE.Vector3, v: THREE.Vector3, size: number, colour: number, life: number, trail?: number[]): void {
    const i = this.next;
    this.next = (i + 1) % this.n;
    const b: Bit = { p: p.clone(), v: v.clone(), q: new THREE.Quaternion().setFromAxisAngle(randUnit(), R() * 6), spin: randUnit(), spinRate: rr(4, 16), size, t: 0, life, colour: new THREE.Color(colour), rest: false, trail };
    this.bits[i] = b;
    this.mesh.setColorAt(i, b.colour);
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.visible = true;
  }

  update(dt: number, g: Ground, landed?: (b: Bit, speed: number) => void, flying?: (b: Bit) => void): void {
    if (!this.mesh.visible || dt <= 0) return;
    let alive = 0;
    const drop = (i: number) => { this.bits[i] = undefined; this.mesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0)); };
    for (let i = 0; i < this.n; i++) {
      const b = this.bits[i];
      if (!b) continue;
      b.t += dt;
      if (b.t >= b.life) { drop(i); continue; }
      alive++;
      const k = b.t / b.life;
      if (!b.rest) {
        b.v.y -= this.o.grav * dt;
        // Bounce off walls one axis at a time.
        const x = b.p.x + b.v.x * dt, z = b.p.z + b.v.z * dt;
        if (g.solid(x, b.p.z)) b.v.x *= -0.4; else b.p.x = x;
        if (g.solid(b.p.x, z)) b.v.z *= -0.4; else b.p.z = z;
        b.p.y += b.v.y * dt;
        const floor = g.height(b.p.x, b.p.z) + b.size * 0.35;
        if (b.p.y < floor && b.v.y < 0) {
          const speed = -b.v.y;
          b.p.y = floor;
          landed?.(b, speed);
          if (this.o.stick) { drop(i); continue; }
          b.v.set(b.v.x * 0.6, speed * this.o.bounce, b.v.z * 0.6);
          b.spinRate *= 0.5;
          if (speed < 0.8) b.rest = true;
        } else flying?.(b);
        if (!this.o.stretch) b.q.premultiply(tmpQ.setFromAxisAngle(b.spin, b.spinRate * dt));
      }
      if (this.o.stretch) {
        const sp = b.v.length(), w = b.size * (1 - k * 0.6);
        tmpQ.setFromUnitVectors(Z, sp > 1e-4 ? tmpV.copy(b.v).divideScalar(sp) : Z);
        this.mesh.setMatrixAt(i, tmpM.compose(b.p, tmpQ, tmpS.set(w, w, b.size + sp * this.o.stretch)));
      } else this.mesh.setMatrixAt(i, tmpM.compose(b.p, b.q, tmpS.setScalar(b.size * Math.min(1, (1 - k) * 6))));
      if (this.o.additive) this.mesh.setColorAt(i, tmpC.copy(b.colour).multiplyScalar((1 - k) * (1 - k)));
    }
    this.mesh.visible = alive > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.o.additive) this.mesh.instanceColor!.needsUpdate = true;
  }

  clear(): void {
    this.bits.fill(undefined);
    for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = false;
  }
}

/** A ragged splat: one blob with fingers and loose drops around it. */
export function splatCanvas(seed: number, colour = "#fff"): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const c = cv.getContext("2d")!;
  let s = seed * 7919 + 13;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  c.fillStyle = colour;
  const dot = (x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
  dot(64, 64, 20);
  for (let i = 0; i < 16; i++) {
    const a = rnd() * 6.3, len = 18 + rnd() * 34;
    for (let d = 10; d < len; d += 3) dot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, Math.max(1.2, 9 * (1 - d / len) + 1.5));
    if (rnd() < 0.7) dot(64 + Math.cos(a) * (len + 5), 64 + Math.sin(a) * (len + 5), 1.5 + rnd() * 3);
  }
  return cv;
}

const STAINS = 70;

/** Stains on floors and walls. The oldest make way for new ones. */
class Stains {
  private sets: { mesh: THREE.InstancedMesh; next: number }[] = [];
  private growing: { mesh: THREE.InstancedMesh; i: number; p: THREE.Vector3; q: THREE.Quaternion; size: number; t: number; dur: number }[] = [];

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let v = 0; v < 3; v++) {
      const mat = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(splatCanvas(v + 1)), transparent: true, opacity: 0.85, depthWrite: false, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.InstancedMesh(geo, mat, STAINS);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(STAINS * 3).fill(1), 3);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.sets.push({ mesh, next: 0 });
      scene.add(mesh);
    }
    this.clear();
  }

  add(p: THREE.Vector3, normal: THREE.Vector3, size: number, colour: number, grow = 0.08): void {
    const s = this.sets[(R() * this.sets.length) | 0], i = s.next;
    s.next = (i + 1) % STAINS;
    const q = new THREE.Quaternion().setFromUnitVectors(Z, normal).multiply(new THREE.Quaternion().setFromAxisAngle(Z, R() * 6.3));
    this.growing = this.growing.filter((x) => x.mesh !== s.mesh || x.i !== i);
    this.growing.push({ mesh: s.mesh, i, p: p.clone().addScaledVector(normal, rr(0.008, 0.02)), q, size, t: 0, dur: grow });
    s.mesh.setColorAt(i, new THREE.Color(colour));
    s.mesh.instanceColor!.needsUpdate = true;
    s.mesh.visible = true;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.growing = this.growing.filter((x) => {
      x.t += dt;
      const k = Math.min(1, x.t / x.dur);
      x.mesh.setMatrixAt(x.i, tmpM.compose(x.p, x.q, tmpS.setScalar(x.size * (0.25 + 0.75 * Math.sqrt(k)))));
      x.mesh.instanceMatrix.needsUpdate = true;
      return k < 1;
    });
  }

  clear(): void {
    this.growing = [];
    for (const s of this.sets) {
      for (let i = 0; i < STAINS; i++) s.mesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
      s.mesh.instanceMatrix.needsUpdate = true;
      s.mesh.visible = false;
      s.next = 0;
    }
  }
}

function lump(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.8 + 0.3 * Math.sin(x * 9 + 1) * Math.cos(y * 8 + z * 7);
    p.setXYZ(i, x * k * 1.25, y * k * 0.8, z * k);
  }
  g.computeVertexNormals();
  return g;
}

const bone = (): THREE.BufferGeometry => new THREE.LatheGeometry(
  [[0, -0.75], [0.17, -0.7], [0.2, -0.6], [0.09, -0.45], [0.08, 0], [0.09, 0.45], [0.2, 0.6], [0.17, 0.7], [0, 0.75]].map(([x, y]) => new THREE.Vector2(x, y)), 7);

interface Limb { o: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; rate: number; r: number; t: number; trail?: number[]; mats: THREE.Material[];
  /** Its long axis, and how it will lie once it stops. */
  long: THREE.Vector3; lie?: THREE.Quaternion }
const LIMB_LIFE = 9;

export class Gore {
  private limbs: Limb[] = [];
  private solids: Record<Shape, Bits>;
  private sparks: Bits;
  private drops: Bits;
  private stains: Stains;
  ground: Ground = { height: () => 0, solid: () => false, wall: () => false, dry: () => true };

  constructor(private scene: THREE.Scene) {
    const lit = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const tumble = { grav: 11, bounce: 0.35 };
    this.solids = {
      meat: new Bits(scene, lump(), lit({ roughness: 0.3 }), 90, { grav: 11, bounce: 0.2 }),
      bone: new Bits(scene, bone(), lit({ roughness: 0.7 }), 70, tumble),
      chip: new Bits(scene, new THREE.TetrahedronGeometry(0.6), lit({ roughness: 0.8, flatShading: true }), 110, tumble),
      scrap: new Bits(scene, new THREE.BoxGeometry(1, 0.08, 0.6), lit({ roughness: 0.4, metalness: 0.3 }), 70, tumble),
    };
    this.sparks = new Bits(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false }), 320,
      { grav: 9, bounce: 0.45, stretch: 0.022, additive: true });
    this.drops = new Bits(scene, new THREE.SphereGeometry(0.5, 6, 5), lit({ roughness: 0.2 }), 420, { grav: 10, bounce: 0, stretch: 0.02, stick: true });
    this.stains = new Stains(scene);
  }

  /** `dir` is the way they fly and `cone` how far they stray from it (0 is a jet, 2 is every direction). */
  spark(p: THREE.Vector3, dir: THREE.Vector3, n: number, cone = 0.8, cols = [0xffffff, 0xffe080, 0xffa030], speed: [number, number] = [2, 7]): void {
    for (let i = 0; i < n; i++) this.sparks.add(p, dir.clone().addScaledVector(randUnit(), cone).normalize().multiplyScalar(rr(...speed)), rr(0.006, 0.012), pickc(cols), rr(0.18, 0.55));
  }

  spurt(p: THREE.Vector3, dir: THREE.Vector3, n: number, cols: number[], speed: [number, number] = [1.2, 4.5], cone = 0.45, size = 1): void {
    for (let i = 0; i < n; i++) this.drops.add(p, dir.clone().addScaledVector(randUnit(), cone).normalize().multiplyScalar(rr(...speed)), rr(0.015, 0.045) * size, pickc(cols), 2.5);
  }

  gib(p: THREE.Vector3, dir: THREE.Vector3, what: Innards, n: number, size: number, power = 1): void {
    if (!what.chunks.length) return;
    for (let i = 0; i < n; i++) {
      const c = what.chunks[(R() * what.chunks.length) | 0];
      const v = dir.clone().multiplyScalar(rr(0.5, 2.6) * power).add(randUnit().multiplyScalar(rr(0.8, 3.2) * power));
      v.y = Math.abs(v.y) * 0.6 + rr(0.6, 2.4) * power;
      const at = p.clone().add(randUnit().multiplyScalar(size * 1.5 * R()));
      this.solids[c.shape].add(this.ground.solid(at.x, at.z) ? p : at, v, size * rr(0.5, 1.2), pickc(c.cols), rr(9, 16), what.wet ? what.cols : undefined);
    }
  }

  /** Tear a piece off a monster's model and send it flying. */
  limb(o: THREE.Object3D, dir: THREE.Vector3, trail?: number[]): void {
    this.scene.attach(o);
    // Only what can be seen: a hidden weapon still in the hand (it fell as an item of its own) would stretch the box far from
    // the flesh, and that would come to rest on its middle, in the air.
    o.updateMatrixWorld(true);
    const box = new THREE.Box3(), part = new THREE.Box3(), seen = (x: THREE.Object3D) => {
      if (!x.visible) return;
      if (x instanceof THREE.Mesh) {
        if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
        box.union(part.copy(x.geometry.boundingBox as THREE.Box3).applyMatrix4(x.matrixWorld));
      }
      for (const ch of x.children) seen(ch);
    };
    seen(o);
    if (box.isEmpty()) box.setFromObject(o);
    const c = box.getCenter(V()), size = box.getSize(V());
    // Tumble around its own middle, not the joint it hung from, and in materials of its own.
    const pivot = new THREE.Group(), mats: THREE.Material[] = [];
    pivot.position.copy(c);
    this.scene.add(pivot);
    pivot.attach(o);
    const own = new Map<THREE.Material, THREE.Material>();
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const was = m.material as THREE.MeshStandardMaterial;
      let mine = own.get(was);
      if (!mine) {
        mine = was.clone();
        if (was.userData.init && !was.userData.fate) { (mine as THREE.MeshStandardMaterial).emissive.setHex(was.userData.baseEmissive ?? 0); (mine as THREE.MeshStandardMaterial).emissiveIntensity = was.userData.baseIntensity ?? 0; }
        // Embers and lightning don't last in what's been torn off.
        if (was.userData.fate) (mine as THREE.MeshStandardMaterial).emissiveIntensity *= (mine as THREE.MeshStandardMaterial).emissive.r > 0.9 ? 0.08 : 1;
        own.set(was, mine);
        mats.push(mine);
      }
      m.material = mine;
    });
    const v = dir.clone().multiplyScalar(rr(0.8, 2.6)).add(randUnit().setY(0).multiplyScalar(rr(0.8, 2.8)));
    v.y = rr(1.2, 3.4);
    this.limbs.push({ o: pivot, v, spin: randUnit(), rate: rr(5, 13), r: Math.max(0.03, Math.min(size.x, size.y, size.z) * 0.45), t: 0, trail, mats,
      long: size.x > size.y && size.x > size.z ? V(1, 0, 0) : size.y > size.z ? V(0, 1, 0) : V(0, 0, 1) });
    while (this.limbs.length > 40) this.dropLimb(this.limbs.shift()!);
  }

  private dropLimb(l: Limb): void {
    this.scene.remove(l.o);
    l.o.traverse((m) => { if (m instanceof THREE.Mesh && !m.geometry.userData.shared) m.geometry.dispose(); });
    for (const m of l.mats) m.dispose();
  }

  private moveLimbs(dt: number): void {
    const g = this.ground;
    this.limbs = this.limbs.filter((l) => {
      l.t += dt;
      if (l.t > LIMB_LIFE) { this.dropLimb(l); return false; }
      const p = l.o.position;
      // Sinks away at the end.
      if (l.t > LIMB_LIFE - 1) p.y -= dt * l.r * 2.5;
      if (l.lie) { l.o.quaternion.slerp(l.lie, Math.min(1, dt * 12)); return true; }
      l.v.y -= 11 * dt;
      const x = p.x + l.v.x * dt, z = p.z + l.v.z * dt;
      if (g.solid(x, p.z)) l.v.x *= -0.35; else p.x = x;
      if (g.solid(p.x, z)) l.v.z *= -0.35; else p.z = z;
      p.y += l.v.y * dt;
      l.o.quaternion.premultiply(tmpQ.setFromAxisAngle(l.spin, l.rate * dt));
      if (l.trail && l.t < 0.8 && R() < dt * 45) this.drops.add(p, l.v.clone().multiplyScalar(0.25), rr(0.015, 0.035), pickc(l.trail), 1.5);
      const floor = g.height(p.x, p.z) + l.r;
      if (p.y < floor && l.v.y < 0) {
        const speed = -l.v.y;
        p.y = floor;
        if (l.trail && speed > 1) this.stain(p.x, p.z, rr(0.25, 0.5), pickc(l.trail));
        l.v.set(l.v.x * 0.5, speed * 0.28, l.v.z * 0.5);
        l.rate *= 0.45;
        if (speed < 1) {
          const a = l.long.clone().applyQuaternion(l.o.quaternion), flat = a.clone().setY(0);
          if (flat.lengthSq() < 0.01) flat.set(1, 0, 0);
          l.lie = new THREE.Quaternion().setFromUnitVectors(a, flat.normalize()).multiply(l.o.quaternion);
        }
      }
      return true;
    });
  }

  stain(x: number, z: number, size: number, colour: number, grow?: number): void {
    const g = this.ground;
    if (!g.dry(x, z)) return;
    const e = 0.2, n = V(g.height(x - e, z) - g.height(x + e, z), 2 * e, g.height(x, z - e) - g.height(x, z + e)).normalize();
    this.stains.add(V(x, g.height(x, z), z), n, size, colour, grow);
  }

  /** Splash whatever wall lies within `reach` of p in direction d. `cell` is the width of a tile. */
  splash(p: THREE.Vector3, d: THREE.Vector3, reach: number, size: number, colour: number, cell: number): void {
    const hit = this.wall(p, d, reach, cell);
    if (hit) this.stains.add(hit.p, hit.n, size, colour);
  }

  /** First wall from p along d: where, and which way it faces. Walls stand exactly on cell edges. */
  wall(p: THREE.Vector3, d: THREE.Vector3, reach: number, cell: number): { p: THREE.Vector3; n: THREE.Vector3 } | null {
    const step = 0.05, q = p.clone();
    for (let t = 0; t < reach; t += step) {
      const px = Math.floor(q.x / cell), pz = Math.floor(q.z / cell);
      q.addScaledVector(d, step);
      if (!this.ground.solid(q.x, q.z)) continue;
      if (!this.ground.wall(q.x, q.z)) return null;
      const cx = Math.floor(q.x / cell), cz = Math.floor(q.z / cell);
      if (cx !== px) return { p: V(Math.max(cx, px) * cell, q.y, q.z), n: V(px - cx, 0, 0) };
      if (cz !== pz) return { p: V(q.x, q.y, Math.max(cz, pz) * cell), n: V(0, 0, pz - cz) };
      return null;
    }
    return null;
  }

  update(dt: number): void {
    const g = this.ground;
    this.moveLimbs(dt);
    this.sparks.update(dt, g);
    this.drops.update(dt, g, (b) => { if (R() < 0.22) this.stain(b.p.x, b.p.z, rr(0.08, 0.24), b.colour.getHex()); });
    for (const s of Object.values(this.solids)) {
      s.update(dt, g, (b, speed) => { if (b.trail && speed > 1.5) this.stain(b.p.x, b.p.z, b.size * rr(1.6, 3), pickc(b.trail)); },
        (b) => { if (b.trail && b.t < 0.7 && R() < dt * 22) this.drops.add(b.p, b.v.clone().multiplyScalar(0.3), rr(0.012, 0.03), pickc(b.trail), 1.5); });
    }
    this.stains.update(dt);
  }

  clear(): void {
    for (const l of this.limbs) this.dropLimb(l);
    this.limbs = [];
    this.sparks.clear();
    this.drops.clear();
    for (const s of Object.values(this.solids)) s.clear();
    this.stains.clear();
  }
}
