// A waypoint: a low eight-sided dais of old stone with a ring of runes cut into it, four short posts, and a crystal hanging
// over the middle. Asleep, the runes are dark and the crystal dull. Woken (by you), the runes glow, turn slowly, and a pale
// column of light stands over it.
import * as THREE from "three";
import { stuff } from "./surface";

const GLOW = new THREE.Color(0x60d0ff), DARK = new THREE.Color(0x1c2632);

let runeTex: THREE.Texture | undefined, beamTex: THREE.Texture | undefined;
/** A ring of runes: white on clear, to be tinted. */
function runes(): THREE.Texture {
  if (runeTex) return runeTex;
  const c = document.createElement("canvas"), n = 256;
  c.width = c.height = n;
  const x = c.getContext("2d")!;
  x.translate(n / 2, n / 2);
  x.strokeStyle = "white";
  x.lineCap = "round";
  x.lineWidth = 5;
  for (const r of [92, 124]) { x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.stroke(); }
  x.lineWidth = 4;
  // Sixteen marks between the circles, each a few strokes of its own.
  let s = 7;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 16; i++) {
    x.save();
    x.rotate((i / 16) * Math.PI * 2);
    x.translate(0, -108);
    x.beginPath();
    for (let k = 0; k < 3; k++) {
      const ax = (rnd() - 0.5) * 16, ay = (rnd() - 0.5) * 18, bx = (rnd() - 0.5) * 16, by = (rnd() - 0.5) * 18;
      x.moveTo(ax, ay);
      x.lineTo(bx, by);
    }
    x.stroke();
    x.restore();
  }
  // A star in the middle, where the crystal points.
  x.lineWidth = 3;
  x.beginPath();
  for (let i = 0; i <= 8; i++) {
    const a = (i * 3 * Math.PI * 2) / 8;
    if (i) x.lineTo(Math.sin(a) * 52, -Math.cos(a) * 52);
    else x.moveTo(0, -52);
  }
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return (runeTex = t);
}

/** Light strongest at the foot, fading upwards in faint streaks. */
function beam(): THREE.Texture {
  if (beamTex) return beamTex;
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const x = c.getContext("2d")!;
  for (let i = 0; i < 64; i++) {
    const a = 0.3 + 0.7 * Math.abs(Math.sin(i * 0.7) * Math.sin(i * 0.23 + 2));
    const g = x.createLinearGradient(0, 64, 0, 0);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(i, 0, 1, 64);
  }
  return (beamTex = new THREE.CanvasTexture(c));
}

export class WaypointModel {
  group = new THREE.Group();
  /** 0 asleep, 1 awake; eases between. */
  private k = 0;
  private flare = 0;
  private first = true;
  private own: { dispose(): void }[] = [];
  private runeMat: THREE.MeshBasicMaterial;
  private gemMat: THREE.MeshStandardMaterial;
  private capMat: THREE.MeshStandardMaterial;
  private beamMat: THREE.MeshBasicMaterial;
  private haloMat: THREE.MeshBasicMaterial;
  private ring: THREE.Mesh;
  private gem: THREE.Mesh;
  private column: THREE.Mesh;

  constructor(private phase: number) {
    const t = <T extends { dispose(): void }>(o: T) => (this.own.push(o), o);
    const stone = t(stuff("stone", 0x7a808c, { flatShading: true }, 1.3)), dark = t(stuff("stone", 0x5a5e68, { flatShading: true }, 1.3));
    // The dais: a broad step and a narrower top, both eight-sided.
    const lathe = (pts: [number, number][], n: number) => t(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n));
    const dais = new THREE.Mesh(lathe([[0.94, 0], [0.94, 0.07], [0.82, 0.09], [0.8, 0.17], [0, 0.17]], 8), stone);
    dais.rotation.y = Math.PI / 8;
    this.group.add(dais);
    this.runeMat = t(new THREE.MeshBasicMaterial({ map: runes(), color: DARK.clone(), transparent: true, depthWrite: false }));
    this.ring = new THREE.Mesh(t(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2)), this.runeMat);
    this.ring.position.y = 0.175;
    this.group.add(this.ring);
    // A glow on the stone under the runes, when awake.
    this.haloMat = t(new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const halo = new THREE.Mesh(t(new THREE.CircleGeometry(0.78, 24).rotateX(-Math.PI / 2)), this.haloMat);
    halo.position.y = 0.172;
    this.group.add(halo);
    // Four short posts at the corners, each capped with a shard.
    this.capMat = t(new THREE.MeshStandardMaterial({ color: 0x40607a, emissive: GLOW, emissiveIntensity: 0, flatShading: true }));
    const post = t(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 4)), cap = t(new THREE.OctahedronGeometry(0.075).scale(1, 1.7, 1));
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, r = 0.8;
      const p = new THREE.Mesh(post, dark);
      p.position.set(Math.cos(a) * r, 0.25, Math.sin(a) * r);
      p.rotation.y = a;
      const c = new THREE.Mesh(cap, this.capMat);
      c.position.set(Math.cos(a) * r, 0.6, Math.sin(a) * r);
      this.group.add(p, c);
    }
    // The crystal over the middle.
    this.gemMat = t(new THREE.MeshStandardMaterial({ color: 0x3a5a70, emissive: GLOW, emissiveIntensity: 0, flatShading: true, transparent: true, opacity: 0.92 }));
    this.gem = new THREE.Mesh(t(new THREE.OctahedronGeometry(0.17).scale(1, 1.8, 1)), this.gemMat);
    this.gem.position.y = 1.15;
    this.group.add(this.gem);
    // The column of light, only when awake.
    this.beamMat = t(new THREE.MeshBasicMaterial({ map: beam(), color: 0xa0e4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.column = new THREE.Mesh(t(new THREE.CylinderGeometry(0.5, 0.62, 2.6, 18, 1, true)), this.beamMat);
    this.column.position.y = 0.17 + 1.3;
    this.column.visible = false;
    this.group.add(this.column);
  }

  /** `lit`: woken by whoever looks. Wakes with a flare. */
  animate(time: number, dt: number, lit: boolean): void {
    // Already awake when first seen: no flare for it.
    if (this.first) { this.first = false; this.k = lit ? 1 : 0; }
    const was = this.k;
    this.k += Math.sign((lit ? 1 : 0) - this.k) * Math.min(Math.abs((lit ? 1 : 0) - this.k), dt * 1.5);
    if (lit && was === 0 && dt > 0) this.flare = 1;
    this.flare = Math.max(0, this.flare - dt * 0.8);
    const k = this.k, pulse = 0.85 + 0.15 * Math.sin(time * 2.2 + this.phase), f = this.flare;
    this.runeMat.color.copy(DARK).lerp(GLOW, k * pulse).multiplyScalar(1 + f * 0.8);
    this.haloMat.opacity = k * (0.12 + 0.06 * Math.sin(time * 1.7 + this.phase)) + f * 0.35;
    this.capMat.emissiveIntensity = k * (0.8 + 0.3 * Math.sin(time * 3 + this.phase)) + f;
    this.gemMat.emissiveIntensity = 0.08 + k * (1.1 + 0.3 * pulse) + f;
    this.ring.rotation.y += dt * 0.15 * k;
    this.gem.rotation.y += dt * (0.3 + 0.9 * k);
    this.gem.position.y = 1.15 + Math.sin(time * 1.3 + this.phase) * 0.06 * (0.3 + k);
    this.column.visible = k > 0.01;
    this.beamMat.opacity = k * (0.22 + 0.08 * Math.sin(time * 1.9 + this.phase)) + f * 0.4;
    this.column.scale.set(1 + f * 0.4, 1, 1 + f * 0.4);
  }

  dispose(): void {
    for (const o of this.own) o.dispose();
    this.own = [];
  }
}
