// What a spell's missile looks like in flight, from what it is called: stone arrows and iron shot are stone and iron, a
// crystal spear is a spear of crystal, an icicle a shard of ice, a bolt a streak of its element, lightning crackles, the
// dark things are dark. How hard it hits sets how big and bright it is, how much it leaves behind it, and how it ends:
// the spells you learn late should look like it.
import * as THREE from "three";
import { TILE } from "../constants";
import type { Projectile } from "../game/spells";
import { COLS, elementOf, type Element } from "./vfxpresets";
import type { VfxPresets } from "./vfxpresets";
import { R, V, pickc, randUnit, rr } from "./vfxcore";

export type Body =
  | "orb" | "dart" | "streak" | "flame" | "fireball" | "lightning" | "dark" | "stone" | "iron" | "crystal" | "ice"
  | "arrow" | "shards" | "blob" | "gas" | "water";

export interface Look {
  body: Body;
  el: Element;
  colour: number;
  /** 0 (a first spell) to 1 (the strongest there are), from the damage it can do. */
  tier: number;
  /** What it is made of, for solid things. */
  stuff?: number;
  /** Little lights that circle it. */
  motes: number;
}

const has = (n: string, ...w: string[]) => w.some((x) => n.includes(x));

export function lookOf(p: Projectile): Look {
  const n = p.name.toLowerCase(), el = elementOf(p.flavour), max = (p.dice?.n ?? 1) * (p.dice?.s ?? 4);
  const tier = Math.max(0, Math.min(1, (max - 6) / 54 + (p.explode ? 0.15 : 0)));
  const look = (body: Body, extra: Partial<Look> = {}): Look => ({ body, el, colour: p.colour, tier, motes: 0, ...extra });
  if (has(n, "crystal spear", "crystallising")) return look("crystal", { stuff: 0xe8f8ff, colour: 0xc8f0ff });
  if (has(n, "iron shot", "harpoon", "flashing steel")) return look("iron", { stuff: 0x5a5e66 });
  if (has(n, "stone arrow")) return look("arrow", { stuff: 0x8a8478 });
  if (has(n, "poison arrow", "pyre arrow", "sting")) return look("arrow", { stuff: has(n, "pyre") ? 0x402010 : 0x406030 });
  if (has(n, "mass of rock", "rock shard", "tremor")) return look("stone", { stuff: 0x807466 });
  if (has(n, "splinter", "thorn", "spikes", "barb", "sand", "shard of hardened shadow")) return look("shards", { stuff: has(n, "metal") ? 0x9aa4b0 : has(n, "shadow") ? 0x301040 : has(n, "sand") ? 0xc0a070 : 0x6a4a2a });
  if (has(n, "shard of ice", "icicle", "frigid ice", "hail", "blighted ice", "iceblast")) return look("ice", { stuff: 0xd0f0ff });
  if (has(n, "lightning", "electricity", "zap", "living lightning", "shadowy lightning")) return look("lightning", { colour: has(n, "shadow") ? 0xc060ff : p.colour });
  if (has(n, "magma", "lava")) return look("blob", { stuff: 0x401008, colour: 0xff5010 });
  if (has(n, "acid", "sludge", "mud", "splash of poison", "sticky flame", "pie")) return look("blob", { stuff: has(n, "mud", "pie") ? 0x5a4028 : undefined });
  if (has(n, "torrent of water", "primal")) return look("water");
  if (has(n, "fumes", "cloud", "vapour", "gas", "dust", "steam", "stinking")) return look("gas");
  if (has(n, "fireball", "great blast of fire", "damnation", "ghostly fireball")) return look("fireball", { motes: 0, colour: has(n, "ghostly") ? 0x60e0ff : p.colour });
  if (has(n, "orb of", "mystic blast", "shadowball", "prism", "concoction", "rupture", "gravity", "nullifying")) return look("orb", { motes: 3 + Math.round(tier * 3) });
  if (el === "neg" || has(n, "shadow", "death", "drain")) return look("dark");
  if (has(n, "magic dart", "slug dart", "momentum", "foxfire")) return look(has(n, "foxfire") ? "flame" : "dart");
  if (el === "fire" && !p.beam) return look("flame");
  if (p.beam) return look("streak");
  return look("orb", { motes: tier > 0.45 ? 2 : 0 });
}

// Shapes are shared between missiles; their stuff is each one's own.
const GEO = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, make: () => THREE.BufferGeometry) => GEO.get(k) ?? (GEO.set(k, make()), GEO.get(k)!);

export interface ProjView {
  root: THREE.Object3D;
  /** Turned to face the way it goes. */
  body: THREE.Object3D;
  halo?: THREE.Sprite;
  extras: THREE.Sprite[];
  look: Look;
  mats: THREE.Material[];
  last: THREE.Vector3;
  spin: number;
}

/** A missile of magic, as `look` says. */
export function buildProjectile(p: Projectile, look: Look, glow: THREE.Texture, pos: THREE.Vector3): ProjView {
  const root = new THREE.Group(), body = new THREE.Group(), mats: THREE.Material[] = [], extras: THREE.Sprite[] = [];
  root.add(body);
  const k = 1 + look.tier * 0.9, s = p.size * k, col = new THREE.Color(look.colour);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, scale?: [number, number, number], at?: [number, number, number]) => {
    mats.push(m);
    const x = new THREE.Mesh(g, m);
    if (scale) x.scale.set(...scale);
    if (at) x.position.set(...at);
    body.add(x);
    return x;
  };
  const hot = (c: THREE.Color | number, opacity = 0.95) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const sprite = (c: number, size: number, opacity = 0.9) => {
    const m = new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity });
    mats.push(m);
    const sp = new THREE.Sprite(m);
    sp.scale.setScalar(size);
    return sp;
  };
  const solid = (c: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.1, flatShading: true, ...o });
  const white = col.clone().lerp(new THREE.Color(0xffffff), 0.6);
  let halo: THREE.Sprite | undefined = sprite(look.colour, s * 8, 0.85);
  switch (look.body) {
    case "dart":
      add(geo("dart", () => new THREE.SphereGeometry(1, 8, 6)), hot(white), [s * 0.45, s * 0.45, s * 2.2]);
      halo.scale.setScalar(s * 6);
      break;
    case "streak":
      // A bolt: a long hot streak with its glow drawn out behind it.
      // A thin white-hot thread at the heart of it, and its glow drawn out behind, fading.
      add(geo("orb", () => new THREE.SphereGeometry(1, 10, 8)), hot(white, 0.6), [s * 0.22, s * 0.22, s * (2.5 + look.tier * 2)]);
      for (let i = 0; i <= 5; i++) { const t = sprite(i ? look.colour : 0xffffff, s * (4.5 - i * 0.6), 0.75 - i * 0.11); t.position.z = -s * i * (0.9 + look.tier * 0.6); body.add(t); }
      halo.scale.setScalar(s * 7);
      break;
    case "flame":
    case "fireball":
      add(geo("orb", () => new THREE.SphereGeometry(1, 10, 8)), hot(new THREE.Color(0xfff0c0)), [s * 0.55, s * 0.55, s * 0.55]);
      // Tongues of fire that flicker about the heart of it.
      for (let i = 0; i < (look.body === "fireball" ? 6 : 3); i++) {
        const t = sprite(pickc(look.colour === 0x60e0ff ? [0x60e0ff, 0xa0f0ff, 0x3080ff] : COLS.fire), s * rr(3, 5), 0.8);
        extras.push(t);
        root.add(t);
      }
      if (look.body === "fireball") halo.scale.setScalar(s * 8);
      break;
    case "lightning":
      add(geo("orb", () => new THREE.SphereGeometry(1, 10, 8)), hot(0xffffff), [s * 0.35, s * 0.35, s * 0.35]);
      halo.scale.setScalar(s * 5);
      break;
    case "dark":
      // Darkness with a rim of its own light: drawn normally, so it hides what is behind it.
      add(geo("orb", () => new THREE.SphereGeometry(1, 10, 8)), new THREE.MeshBasicMaterial({ color: 0x08000c }), [s * 0.8, s * 0.8, s * 0.8]);
      add(geo("orb", () => new THREE.SphereGeometry(1, 10, 8)), hot(col, 0.5), [s * 1.15, s * 1.15, s * 1.15]);
      halo.scale.setScalar(s * 9);
      break;
    case "stone":
      for (let i = 0; i < 3; i++) add(geo("rock", () => new THREE.DodecahedronGeometry(1, 0)), solid(look.stuff ?? 0x807466), [s * 0.9, s * 0.75, s * 0.8].map((v) => v * rr(0.6, 1.1)) as [number, number, number], [rr(-1, 1) * s, rr(-1, 1) * s, rr(-1, 1) * s]);
      halo = undefined;
      break;
    case "iron":
      add(geo("ball", () => new THREE.SphereGeometry(1, 12, 9)), solid(look.stuff ?? 0x5a5e66, { metalness: 0.8, roughness: 0.35, flatShading: false }), [s * 1.1, s * 1.1, s * 1.1]);
      halo = sprite(0x90c0ff, s * 4, 0.35);
      break;
    case "crystal": {
      const L = 3 + look.tier * 3;
      add(geo("crystal", () => new THREE.OctahedronGeometry(1, 0)), solid(look.stuff ?? 0xe8f8ff, { transparent: true, opacity: 0.75, emissive: new THREE.Color(0x60b0ff), emissiveIntensity: 0.6, metalness: 0.2, roughness: 0.15 }), [s * 0.7, s * 0.7, s * L]);
      add(geo("crystal", () => new THREE.OctahedronGeometry(1, 0)), hot(0xc0e8ff, 0.5), [s * 0.35, s * 0.35, s * L * 0.9]);
      halo.scale.setScalar(s * 7);
      break;
    }
    case "ice":
      add(geo("crystal", () => new THREE.OctahedronGeometry(1, 0)), solid(look.stuff ?? 0xd0f0ff, { transparent: true, opacity: 0.8, emissive: new THREE.Color(0x4080c0), emissiveIntensity: 0.5, roughness: 0.2 }), [s * 0.6, s * 0.6, s * 2.4]);
      halo.scale.setScalar(s * 6);
      break;
    case "arrow": {
      const wood = solid(0x6a4a2a);
      add(geo("shaft", () => new THREE.CylinderGeometry(1, 1, 1, 5).rotateX(Math.PI / 2)), wood, [s * 0.12, s * 0.12, s * 4], [0, 0, -s * 1.5]);
      add(geo("head", () => new THREE.ConeGeometry(1, 1, 4).rotateX(Math.PI / 2)), solid(look.stuff ?? 0x8a8478), [s * 0.4, s * 0.4, s * 1.2], [0, 0, s * 0.8]);
      halo = look.el === "earth" || look.el === "magic" ? undefined : sprite(look.colour, s * 5, 0.6);
      break;
    }
    case "shards":
      for (let i = 0; i < 6; i++) add(geo("shard", () => new THREE.TetrahedronGeometry(1, 0)), solid(look.stuff ?? 0x6a4a2a, { metalness: look.stuff === 0x9aa4b0 ? 0.8 : 0.1 }), [s * 0.35, s * 0.25, s * 0.9], [rr(-1.5, 1.5) * s, rr(-1, 1) * s, rr(-2, 2) * s]);
      halo = undefined;
      break;
    case "blob": {
      const lava = look.stuff === 0x401008;
      add(geo("blob", () => new THREE.IcosahedronGeometry(1, 1)), solid(look.stuff ?? look.colour, { emissive: new THREE.Color(lava ? 0xff4010 : look.colour), emissiveIntensity: lava ? 0.9 : 0.4, roughness: 0.3, flatShading: false }), [s * 1.1, s * 1.1, s * 1.1]);
      halo.scale.setScalar(s * 6);
      break;
    }
    case "water":
      add(geo("blob", () => new THREE.IcosahedronGeometry(1, 1)), new THREE.MeshStandardMaterial({ color: 0x4080e0, transparent: true, opacity: 0.7, roughness: 0.1, emissive: new THREE.Color(0x103060) }), [s * 1.4, s * 1.4, s * 2]);
      halo.scale.setScalar(s * 6);
      break;
    case "gas":
      // Nothing solid: a puff that billows as it goes.
      for (let i = 0; i < 4; i++) { const t = sprite(look.colour, s * rr(5, 8), 0.35); extras.push(t); root.add(t); }
      halo = undefined;
      break;
    default:
      add(geo("orb", () => new THREE.SphereGeometry(1, 10, 8)), hot(white), [s * 0.7, s * 0.7, s * 0.7]);
      halo.scale.setScalar(s * (7 + look.tier * 2));
  }
  for (let i = 0; i < look.motes; i++) { const t = sprite(0xffffff, s * 1.6, 0.9); extras.push(t); root.add(t); }
  if (halo) root.add(halo);
  root.position.copy(pos);
  return { root, body, halo, extras, look, mats, last: pos.clone(), spin: R() * 6 };
}

/** It moves on: turned the way it goes, flickering, spinning and leaving its trail. `pos` is above the ground (see vfx). */
export function animateProjectile(v: ProjView, p: Projectile, pos: THREE.Vector3, lift: number, dt: number, time: number, vfx: VfxPresets): void {
  const L = v.look, s = p.size * (1 + L.tier * 0.9), t = L.tier;
  v.root.position.set(pos.x, pos.y + lift, pos.z);
  const ahead = v.root.position.clone().add(V(p.dx, 0, p.dy));
  v.body.lookAt(ahead);
  v.spin += dt;
  if (v.halo) v.halo.material.opacity = 0.7 + Math.random() * 0.3;
  switch (L.body) {
    case "stone": case "shards": v.body.rotateZ(v.spin * 9); v.body.rotateX(v.spin * 5); break;
    case "crystal": case "ice": case "arrow": v.body.rotateZ(v.spin * 6); break;
    case "blob": case "water": { const w = 1 + Math.sin(time * 22) * 0.12; v.body.scale.set(w, 2 - w, 1 + (w - 1) * 2); break; }
    case "dark": { const w = 1 + Math.sin(time * 9) * 0.1; v.body.scale.setScalar(w); break; }
  }
  // What flickers about it.
  v.extras.forEach((e, i) => {
    if (L.body === "gas") {
      e.position.set(Math.sin(time * 2 + i * 1.7) * s * 1.5, Math.cos(time * 1.6 + i) * s, Math.sin(time * 1.3 + i * 2.3) * s * 1.5);
      e.material.rotation += dt * (i % 2 ? 1 : -1);
    } else if (L.body === "flame" || L.body === "fireball") {
      e.position.copy(randUnit().multiplyScalar(s * (L.body === "fireball" ? 0.9 : 0.5)));
      e.scale.setScalar(s * rr(2.5, L.body === "fireball" ? 7 : 4.5));
      e.material.opacity = rr(0.5, 0.95);
    } else {
      // Motes, circling.
      const a = time * (5 + t * 4) + (i / v.extras.length) * Math.PI * 2, r = s * (2.2 + t);
      e.position.set(Math.cos(a) * r, Math.sin(a * 1.3) * r * 0.5, Math.sin(a) * r);
    }
  });
  // The trail, as much more of it as it is strong.
  const from = v.last, to = pos, more = 1 + t * 1.5;
  const at = () => from.clone().lerp(to, R());
  const C = COLS[L.el];
  switch (L.body) {
    case "lightning":
      // A crackling bolt back along its path every frame, forks off it, the stronger the more.
      vfx.arc(from.clone().sub(V(p.dx, 0, p.dy).multiplyScalar(TILE * (0.8 + t * 0.8))), to.clone(), 0xd8ecff, 0.07, 0.008 + t * 0.008, 0.3 + t * 0.2);
      for (let i = 0; i < 1 + t * 3; i++) if (R() < dt * 20) vfx.arc(at(), at().add(randUnit().multiplyScalar(0.3 + t * 0.6)), pickc(C), 0.07, 0.006, 0.4);
      break;
    case "fireball":
      for (let i = 0; i < 3 * more; i++) vfx.emit({ p: at().add(randUnit().multiplyScalar(s)), v: randUnit().multiplyScalar(0.6), life: rr(0.3, 0.6), size: s * rr(1.5, 3), size1: 0.02, colour: pickc(L.colour === 0x60e0ff ? [0x60e0ff, 0xa0f0ff] : C), grav: -1.5 });
      if (R() < 0.5) vfx.emit({ p: at(), v: V(0, 0.5, 0), life: rr(0.8, 1.4), size: s * 2, size1: s * 5, colour: 0x2a2018, alpha: 0.35 }, true);
      break;
    case "dark":
      for (let i = 0; i < 2 * more; i++) vfx.emit({ p: at().add(randUnit().multiplyScalar(s * 0.6)), v: randUnit().multiplyScalar(0.2), life: rr(0.5, 0.9), size: s * 1.6, size1: s * 3.5, colour: 0x0c0010, alpha: 0.6 }, true);
      // What it has drained being drawn in after it.
      if (R() < dt * 12 * more) vfx.implode(to.clone(), C, 3, 0.5 + t * 0.4, 0.3, 0.04);
      break;
    case "stone": case "shards": case "iron":
      if (R() < dt * 20) vfx.emit({ p: at(), v: randUnit().multiplyScalar(0.2), life: rr(0.3, 0.6), size: s * 0.8, size1: s * 2, colour: L.body === "iron" ? 0x707880 : 0x8a7a68, alpha: 0.3 }, true);
      break;
    case "crystal": case "ice":
      for (let i = 0; i < 2 * more; i++) vfx.emit({ p: at().add(randUnit().multiplyScalar(s * 0.5)), v: randUnit().multiplyScalar(0.3), life: rr(0.3, 0.7), size: s * rr(0.2, 0.5), size1: 0.01, colour: pickc([0xffffff, 0xc0f0ff, 0x90d0ff]), grav: 1 });
      break;
    case "blob":
      // It drips as it flies.
      if (R() < dt * 16) vfx.emit({ p: to.clone(), v: V(rr(-0.2, 0.2), 0, rr(-0.2, 0.2)), life: 0.6, size: s * 0.4, size1: s * 0.2, colour: L.stuff === 0x401008 ? 0xff6020 : L.colour, grav: 8 });
      break;
    case "water":
      for (let i = 0; i < 2; i++) vfx.emit({ p: at(), v: randUnit().multiplyScalar(0.6), life: rr(0.3, 0.6), size: s * 0.3, size1: 0.02, colour: pickc(COLS.water), grav: 6 });
      break;
    case "gas":
      for (let i = 0; i < 2 * more; i++) vfx.emit({ p: at().add(randUnit().multiplyScalar(s * 1.5)), v: randUnit().multiplyScalar(0.4), life: rr(0.6, 1.2), size: s * 2, size1: s * 6, colour: L.colour, alpha: 0.18 });
      break;
  }
  // The strongest leave a shimmer of their own colour behind them as well.
  if (t > 0.4 && !["stone", "shards", "iron", "gas", "arrow"].includes(L.body))
    for (let i = 0; i < (t - 0.4) * 10; i++) vfx.emit({ p: at().add(randUnit().multiplyScalar(s * 0.8)), v: randUnit().multiplyScalar(0.15), life: rr(0.4, 0.8), size: s * rr(0.4, 0.9), size1: 0.01, colour: pickc([L.colour, 0xffffff]) });
  v.last.copy(pos);
}

/** It is gone: the stronger, the bigger the end of it. */
export function endProjectile(v: ProjView, vfx: VfxPresets): void {
  const L = v.look, at = v.last.clone();
  if (L.body === "stone" || L.body === "shards" || L.body === "iron" || L.body === "arrow") return;
  vfx.flare(at, L.colour, 0.5 + L.tier * 1.6, 0.2 + L.tier * 0.2, 0.9);
  if (L.tier > 0.3) vfx.ring(at, L.colour, 0.05, 0.4 + L.tier * 1.4, 0.3 + L.tier * 0.2, 0.8, false);
  if (L.tier > 0.6) vfx.ring(at, 0xffffff, 0.05, 0.3 + L.tier, 0.25, 0.6, false, 0.05);
}

export function disposeProjectile(v: ProjView): void {
  v.root.parent?.remove(v.root);
  for (const m of v.mats) m.dispose();
}
