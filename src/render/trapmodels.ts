// Traps as things that stand in the dungeon rather than pictures on the floor: a plate, a pit, a bell, a rune circle with
// a stone hung over it. Each moves a little by itself, and more when it goes off (`since`: seconds since it last did).
import * as THREE from "three";
import { TILE } from "../constants";
import type { TrapType } from "../game/traps";
import { stuff } from "./surface";

export interface TrapModel {
  group: THREE.Group;
  animate(time: number, since: number): void;
  dispose(): void;
}

/** The colour of the magic in each of the magical traps. */
const MAGIC: Partial<Record<TrapType, number>> = {
  teleport: 0x60b0ff, dispersal: 0xd080ff, tyrant: 0xff4030, archmage: 0x8070ff, harlequin: 0xff60c0, devourer: 0x60d040, zot: 0xff40ff, golubria: 0xb060ff,
};

let glowTex: THREE.Texture | undefined;
function glow(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.4, "rgba(255,255,255,0.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (glowTex = new THREE.CanvasTexture(c));
}

/** Knocks the corners of a shape about, by where each is, so that faces meeting at a corner still meet. */
function rough(geo: THREE.BufferGeometry, amount: number, which: (v: THREE.Vector3) => boolean): THREE.BufferGeometry {
  const pos = geo.getAttribute("position"), v = new THREE.Vector3();
  const h = (x: number, y: number, z: number, k: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k * 19.3) * 43758.5453; return s - Math.floor(s) - 0.5; };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (!which(v)) continue;
    const [x, y, z] = [v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000);
    pos.setXYZ(i, v.x + h(x, y, z, 1) * amount * 2, v.y + h(x, y, z, 2) * amount, v.z + h(x, y, z, 3) * amount * 2);
  }
  geo.computeVertexNormals();
  return geo;
}

let runeTex: THREE.Texture | undefined;
/** A circle of runes, white on nothing, to be tinted. */
function runes(): THREE.Texture {
  if (runeTex) return runeTex;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d")!;
  x.strokeStyle = "white"; x.lineCap = "round";
  x.lineWidth = 6; x.beginPath(); x.arc(128, 128, 118, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 3; x.beginPath(); x.arc(128, 128, 92, 0, Math.PI * 2); x.stroke();
  // Marks between the rings, and a star inside.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = 105, s = 7;
    x.save(); x.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); x.rotate(a + (i % 3));
    x.lineWidth = 3; x.beginPath(); x.moveTo(-s, -s); x.lineTo(s, s * (i % 2 ? 1 : -0.2)); x.moveTo(0, -s); x.lineTo(0, s); x.stroke(); x.restore();
  }
  x.lineWidth = 4; x.beginPath();
  for (let i = 0; i <= 5; i++) { const a = (i * 2 * Math.PI * 2) / 5 - Math.PI / 2; const px = 128 + Math.cos(a) * 88, py = 128 + Math.sin(a) * 88; if (i) x.lineTo(px, py); else x.moveTo(px, py); }
  x.stroke();
  return (runeTex = new THREE.CanvasTexture(c));
}

export function buildTrap(type: TrapType, seed: number): TrapModel {
  const group = new THREE.Group(), bin: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => { bin.push(o); return o; };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number] = [0, 0, 0], parent: THREE.Object3D = group) => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.position.set(...at);
    parent.add(m);
    return m;
  };
  const stone = keep(stuff("stone", 0x77746e, { flatShading: true }, 1.2)), dark = keep(stuff("stone", 0x45423e, { flatShading: true }));
  const iron = keep(stuff("metal", 0x55565c, {}, 1.4)), brass = keep(stuff("metal", 0xb08a48, {}, 2)), wood = keep(stuff("wood", 0x6a4a2a));
  const lit = (colour: number, opacity = 0.9) => keep(new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const halo = (colour: number, size: number, y: number) => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glow(), color: colour, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })));
    s.scale.set(size, size, 1); s.position.y = y; group.add(s);
    return s;
  };
  const r = (k: number) => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  let animate: (time: number, since: number) => void = () => {};
  const fired = (since: number, secs: number) => (since < secs ? 1 - since / secs : 0);
  const P = TILE;

  switch (type) {
    case "plate": case "net": {
      // A square of stone set into the floor, a little proud of it, with a groove round it; the net trap has its net coiled above.
      const plate = mesh(new THREE.BoxGeometry(P * 0.62, 0.06, P * 0.62), stone, [0, 0.03, 0]);
      mesh(new THREE.BoxGeometry(P * 0.7, 0.02, P * 0.7), dark, [0, 0.01, 0]);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 6), iron, [dx * P * 0.24, 0.065, dz * P * 0.24], plate.parent!);
      let net: THREE.Mesh | undefined;
      if (type === "net") {
        // Rope mesh, folded up and hung on a hook from the dark above, which drops when it goes off.
        const g = new THREE.PlaneGeometry(P * 0.9, P * 0.9, 6, 6);
        net = mesh(g, keep(new THREE.MeshStandardMaterial({ color: 0xa08a60, wireframe: true })), [0, 2.4, 0]);
        net.rotation.x = -Math.PI / 2;
        net.scale.setScalar(0.25);
        mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.2, 4), wood, [0, 3, 0]);
      }
      animate = (_t, since) => {
        const k = fired(since, 1.2);
        plate.position.y = 0.03 - 0.035 * Math.min(1, k * 3);
        if (net) {
          const f = Math.min(1, since / 0.45);
          net.position.y = since < 3 ? 2.4 - 2.2 * f : 2.4;
          net.scale.setScalar(since < 3 ? 0.25 + 0.75 * f : 0.25);
        }
      };
      break;
    }
    case "shaft": {
      // Where the floor has given way. The floor isn't drawn over a shaft (world.ts), so it has walls of its own that go
      // down into the black, and a ragged lip of cracked flagstones round the top, sagging towards the hole.
      const H = P / 2, D = 3.4;
      // Rough rock walls, lit near the top and lost in the dark below.
      const walls = rough(new THREE.BoxGeometry(P, D, P, 4, 6, 4), 0.07, (v) => v.y < D / 2 - 0.01);
      const tint: number[] = [], wp = walls.getAttribute("position");
      for (let i = 0; i < wp.count; i++) {
        const down = D / 2 - wp.getY(i), f = Math.max(0, 1 - down / 1.4) ** 1.8 * (0.5 + r(i % 23 + 40) * 0.15);
        tint.push(f, f * 0.94, f * 0.86);
      }
      walls.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3));
      mesh(walls, keep(stuff("stone", 0x8a8378, { flatShading: true, vertexColors: true, side: THREE.BackSide }, 1.2)), [0, -D / 2, 0]);
      // The lip: three slabs to a side, each hinged at its outer edge so it can sag and drop.
      const lip = [0x534d45, 0x433f38, 0x5c5246].map((c) => keep(stuff("stone", c, { flatShading: true }, 1.2)));
      const slabs: { pivot: THREE.Object3D; rest: number; weak: number }[] = [];
      for (let side = 0; side < 4; side++) for (let j = 0; j < 3; j++) {
        const k = side * 3 + j, a = (side * Math.PI) / 2, back = 0.08, reach = 0.14 + r(k + 20) * 0.26, w = reach + back;
        const len = (P + back * 2) / 3 - 0.03, along = (j - 1) * (P + back * 2) / 3 + (r(k + 60) - 0.5) * 0.04;
        const pivot = new THREE.Group();
        pivot.rotation.order = "YXZ";
        pivot.rotation.y = a + (r(k + 40) - 0.5) * 0.12;
        pivot.position.set(Math.sin(a) * (H + back) + Math.cos(a) * along, 0.02 + r(k + 80) * 0.03, Math.cos(a) * (H + back) - Math.sin(a) * along);
        group.add(pivot);
        // Chipped along the edge over the hole.
        const box = new THREE.BoxGeometry(len, 0.11, w, 4, 1, 2), gp = box.getAttribute("position");
        for (let i = 0; i < gp.count; i++) if (gp.getZ(i) < -w / 2 + 0.001) gp.setZ(i, gp.getZ(i) + Math.abs(Math.sin(gp.getX(i) * 7.3 + k * 2.1)) * Math.min(0.14, w * 0.5));
        const geo = rough(box, 0.03, () => true);
        mesh(geo, lip[Math.floor(r(k + 100) * 3)], [0, -0.03, -w / 2], pivot);
        const rest = -0.04 - r(k + 120) * 0.12;
        pivot.rotation.x = rest;
        slabs.push({ pivot, rest, weak: (k + Math.floor(r(140) * 12)) % 5 === 0 ? 0.5 + r(k + 160) * 0.35 : 0.06 });
      }
      // Cracks running out across the floor from the lip, and a little rubble.
      const crack = keep(new THREE.MeshBasicMaterial({ color: 0x15110d, polygonOffset: true, polygonOffsetFactor: -2 }));
      for (let i = 0; i < 7; i++) {
        const a = r(i + 180) * Math.PI * 2, d = H + 0.05 + r(i + 190) * 0.1, l = 0.15 + r(i + 200) * 0.25;
        const c = mesh(new THREE.BoxGeometry(0.03, 0.004, l), crack, [Math.sin(a) * (d + l / 2), 0.003, Math.cos(a) * (d + l / 2)]);
        c.rotation.y = a + (r(i + 210) - 0.5) * 0.6;
      }
      for (let i = 0; i < 5; i++) {
        const a = r(i + 220) * Math.PI * 2, d = H * 1.15 + r(i + 230) * 0.25;
        mesh(new THREE.DodecahedronGeometry(0.04 + r(i + 240) * 0.06, 0), lip[i % 3], [Math.sin(a) * d, 0.03, Math.cos(a) * d]).rotation.set(r(i) * 3, r(i + 1) * 3, 0);
      }
      // Stones that break off the lip and fall when something treads on it; not there otherwise.
      const falling: { m: THREE.Mesh; x: number; z: number; ix: number; iz: number; delay: number; spin: number }[] = [];
      for (let i = 0; i < 9; i++) {
        const a = r(i + 250) * Math.PI * 2, d = H - 0.15 - r(i + 260) * 0.2;
        const m = mesh(new THREE.DodecahedronGeometry(0.05 + r(i + 270) * 0.07, 0), lip[i % 3]);
        m.visible = false;
        falling.push({ m, x: Math.sin(a) * d, z: Math.cos(a) * d, ix: -Math.sin(a) * (0.2 + r(i + 280) * 0.5), iz: -Math.cos(a) * (0.2 + r(i + 280) * 0.5), delay: r(i + 290) * 0.35, spin: 4 + r(i + 300) * 8 });
      }
      // Grit trickling in from the lip all the while, and much more when it gives.
      const GRIT = 60, gritPos = new Float32Array(GRIT * 3), gritCol = new Float32Array(GRIT * 3);
      const gritGeo = keep(new THREE.BufferGeometry());
      gritGeo.setAttribute("position", new THREE.BufferAttribute(gritPos, 3));
      gritGeo.setAttribute("color", new THREE.BufferAttribute(gritCol, 3));
      const grit = new THREE.Points(gritGeo, keep(new THREE.PointsMaterial({ size: 0.035, vertexColors: true })));
      grit.frustumCulled = false;
      group.add(grit);
      // A cloud of dust that billows up out of the hole.
      const puff = [...Array(14)].map((_, i) => {
        const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glow(), color: i % 2 ? 0xb3a284 : 0x8c7d66, transparent: true, depthWrite: false })));
        s.visible = false;
        group.add(s);
        return { s, a: (i / 14) * Math.PI * 2 + r(i + 310), rise: 1.2 + r(i + 320) * 1.1, out: 0.6 + r(i + 330) * 0.8, size: 1.3 + r(i + 340) * 1.2 };
      });
      animate = (time, since) => {
        const t = since;
        // The lip shudders, and the weak slabs drop sharply and then settle back.
        const shake = t < 0.6 ? (1 - t / 0.6) * 0.08 : 0;
        slabs.forEach((s, i) => {
          const drop = t < 3 ? s.weak * (1 - Math.exp(-14 * t)) * Math.exp(-1.6 * t) : 0;
          s.pivot.rotation.x = s.rest - drop + Math.sin(t * 47 + i * 1.7) * shake;
        });
        falling.forEach((f) => {
          const u = t - f.delay, y = 0.03 - 3.6 * u * u;
          f.m.visible = u > 0 && y > -D + 0.3;
          if (!f.m.visible) return;
          f.m.position.set(f.x + f.ix * u, y, f.z + f.iz * u);
          f.m.rotation.set(u * f.spin, u * f.spin * 0.7, 0);
        });
        const burst = t < 2.5;
        for (let i = 0; i < GRIT; i++) {
          const heavy = i >= 18;
          // A few fall all the time, slowly; the rest only just after it gives, fast.
          const ph = heavy ? (burst ? Math.min(1, (t - r(i + 400) * 0.6) / 1.4) : -1) : (time * 0.35 + r(i + 400)) % 1;
          const a = r(i + 410) * Math.PI * 2, d = H * (0.72 + r(i + 420) * 0.2), y = 0.02 - (heavy ? ph * ph * 3.2 : ph * 2.2);
          const lit = ph < 0 || ph >= 1 ? 0 : Math.max(0, 1 - (0.02 - y) / 2) * (heavy ? 0.85 : 0.6);
          gritPos.set(lit ? [Math.sin(a) * d * (1 - ph * 0.15), y, Math.cos(a) * d * (1 - ph * 0.15)] : [0, -D, 0], i * 3);
          gritCol.set([0.62 * lit, 0.55 * lit, 0.45 * lit], i * 3);
        }
        gritGeo.getAttribute("position").needsUpdate = true;
        gritGeo.getAttribute("color").needsUpdate = true;
        for (const p of puff) {
          const u = (t - 0.05) / 2.2;
          p.s.visible = u > 0 && u < 1;
          if (!p.s.visible) continue;
          const e = 1 - (1 - u) ** 3, d = 0.15 + e * p.out;
          p.s.position.set(Math.sin(p.a) * d, -0.35 + e * p.rise, Math.cos(p.a) * d);
          p.s.scale.setScalar(0.4 + e * p.size);
          p.s.material.opacity = 0.8 * (1 - u) ** 1.3 * Math.min(1, u * 12);
        }
      };
      break;
    }
    case "alarm": {
      // A brass bell on an iron bracket, rung by a striker when something treads near.
      const post = mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.75, 6), iron, [0, 0.37, 0]);
      mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.06, 8), dark, [0, 0.03, 0]);
      const arm = mesh(new THREE.BoxGeometry(0.34, 0.04, 0.04), iron, [0.15, 0.74, 0]);
      void post; void arm;
      const pivot = new THREE.Group();
      pivot.position.set(0.3, 0.72, 0);
      group.add(pivot);
      const bell = mesh(new THREE.LatheGeometry([[0, 0.03], [0.05, 0.03], [0.07, -0.04], [0.08, -0.14], [0.12, -0.2], [0.12, -0.22], [0, -0.22]].map(([x, y]) => new THREE.Vector2(x, y)), 10), brass, [0, 0, 0], pivot);
      void bell;
      animate = (time, since) => {
        const k = fired(since, 3);
        pivot.rotation.z = Math.sin(time * 1.3 + seed) * 0.03 + k * Math.sin(since * 38) * 0.5;
      };
      break;
    }
    case "web": {
      // Strands stretched from the floor to the air, sticky and catching the light.
      const pts: number[] = [], spokes = 8, y = 0.25;
      for (let i = 0; i < spokes; i++) {
        const a = (i / spokes) * Math.PI * 2, R = P * (0.42 + r(i) * 0.08);
        pts.push(0, y + 0.35, 0, Math.cos(a) * R, y - 0.2 + r(i + 3) * 0.4, Math.sin(a) * R);
      }
      for (let ring = 1; ring <= 4; ring++) for (let i = 0; i < spokes; i++) {
        const f = ring / 5, a0 = (i / spokes) * Math.PI * 2, a1 = ((i + 1) / spokes) * Math.PI * 2;
        pts.push(Math.cos(a0) * P * 0.44 * f, y + 0.35 - f * 0.4, Math.sin(a0) * P * 0.44 * f, Math.cos(a1) * P * 0.44 * f, y + 0.35 - f * 0.4, Math.sin(a1) * P * 0.44 * f);
      }
      const web = new THREE.LineSegments(keep(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))), keep(new THREE.LineBasicMaterial({ color: 0xe8e8f0, transparent: true, opacity: 0.6 })));
      group.add(web);
      animate = (time, since) => { web.scale.y = 1 + Math.sin(time * 1.7 + seed) * 0.05 + fired(since, 1) * Math.sin(since * 20) * 0.3; web.rotation.y = Math.sin(time * 0.5 + seed) * 0.05; };
      break;
    }
    default: {
      // The magical ones: a circle of runes on a low dais, and a stone that hangs turning over it, each in its colour.
      const colour = MAGIC[type] ?? 0xffffff;
      mesh(new THREE.CylinderGeometry(P * 0.42, P * 0.46, 0.06, 12), dark, [0, 0.03, 0]);
      const circle = mesh(new THREE.PlaneGeometry(P * 0.8, P * 0.8), keep(new THREE.MeshBasicMaterial({ map: runes(), color: colour, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })), [0, 0.065, 0]);
      circle.rotation.x = -Math.PI / 2;
      const shape = type === "devourer" ? new THREE.TorusKnotGeometry(0.1, 0.035, 40, 6) : type === "harlequin" ? new THREE.IcosahedronGeometry(0.13, 0)
        : type === "golubria" ? new THREE.TorusGeometry(0.16, 0.03, 6, 20) : type === "zot" ? new THREE.OctahedronGeometry(0.17, 0) : new THREE.OctahedronGeometry(0.13, 0);
      const gem = mesh(shape, keep(new THREE.MeshStandardMaterial({ color: colour, emissive: new THREE.Color(colour), emissiveIntensity: 0.8, roughness: 0.3, metalness: 0.2, flatShading: true })), [0, 0.8, 0]);
      const motes: THREE.Mesh[] = [];
      for (let i = 0; i < 4; i++) motes.push(mesh(new THREE.SphereGeometry(0.025, 5, 4), lit(colour), [0, 0.5, 0]));
      const aura = halo(colour, 1.2, 0.75);
      animate = (time, since) => {
        const k = fired(since, 1.5);
        circle.rotation.z = time * (type === "golubria" ? 0.8 : 0.25);
        (circle.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.25 * Math.sin(time * 2 + seed) + k * 0.4;
        gem.position.y = 0.8 + Math.sin(time * 1.6 + seed) * 0.06 + k * 0.3;
        gem.rotation.set(time * 0.7, time * 1.1, 0);
        gem.scale.setScalar(1 + k * 0.8);
        if (type === "harlequin") (gem.material as THREE.MeshStandardMaterial).emissive.setHSL((time * 0.3) % 1, 1, 0.5);
        motes.forEach((m, i) => { const a = time * 1.4 + (i * Math.PI) / 2; m.position.set(Math.cos(a) * 0.32, 0.45 + Math.sin(time * 2 + i) * 0.15, Math.sin(a) * 0.32); });
        aura.material.opacity = 0.3 + 0.15 * Math.sin(time * 2.4 + seed) + k * 0.7;
        aura.scale.setScalar(1.2 + k * 1.5);
      };
      break;
    }
  }
  return { group, animate, dispose: () => bin.forEach((o) => o.dispose()) };
}
