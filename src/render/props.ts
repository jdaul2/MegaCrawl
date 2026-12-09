// Low-poly scenery models. Each is baked into one vertex-coloured geometry (plus one for its glowing parts) so a
// whole level's worth can be drawn as a single instanced mesh.
//
// Wall and floor props stand with their back to the wall at z = 0 and reach at most ~0.55 into the room: the player's
// collision circle never gets closer than that, so scenery can be walk-through without anyone walking through it.
// Ceiling props hang down from y = 0.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CeilProp, FixtureKind, FloorProp, WallProp } from "./themes";

export type PropKind = FloorProp | WallProp | CeilProp | `fix:${FixtureKind}`;

export interface Proto {
  solid?: THREE.BufferGeometry;
  glow?: THREE.BufferGeometry;
}

export interface Palette {
  /** Average colour of the branch's walls. */
  rock: number;
  light: number;
  accent: number;
}

type V3 = [number, number, number];

export class Kit {
  /** `stone`: the colour of stone here; whatever has it in any shade is painted as stone, all else with the grain of wood. */
  constructor(private stone?: number) {}

  private solid: THREE.BufferGeometry[] = [];
  private glow: THREE.BufferGeometry[] = [];
  private seed = 1;

  /** Repeatable pseudo-random number in [a, b). */
  r(a = 0, b = 1): number {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0;
    return a + (((this.seed >>> 8) & 0xffff) / 65536) * (b - a);
  }

  add(geo: THREE.BufferGeometry, colour: number, pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1], glow = false): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    g.computeVertexNormals(); // non-indexed, so this gives flat facets
    const c = new THREE.Color(colour);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2).fill(this.stony(colour) ? 0 : 1), 2));
    (glow ? this.glow : this.solid).push(g);
    return this;
  }

  private stony(c: number): boolean {
    if (this.stone === undefined) return false;
    const share = (x: number) => { const v = [x >> 16, (x >> 8) & 255, x & 255], s = v[0] + v[1] + v[2] + 1; return v.map((y) => y / s); }, a = share(c), b = share(this.stone);
    return a.every((v, i) => Math.abs(v - b[i]) < 0.025);
  }

  box(w: number, h: number, d: number, colour: number, pos: V3, rot?: V3, glow = false): this {
    return this.add(new THREE.BoxGeometry(w, h, d), colour, pos, rot, undefined, glow);
  }
  cyl(r1: number, r2: number, h: number, colour: number, pos: V3, rot?: V3, seg = 8, glow = false): this {
    return this.add(new THREE.CylinderGeometry(r1, r2, h, seg), colour, pos, rot, undefined, glow);
  }
  ball(r: number, colour: number, pos: V3, scale?: V3, glow = false): this {
    return this.add(new THREE.SphereGeometry(r, 8, 6), colour, pos, undefined, scale, glow);
  }
  rock(r: number, colour: number, pos: V3, scale: V3 = [1, 1, 1]): this {
    return this.add(new THREE.IcosahedronGeometry(r, 0), colour, pos, [this.r(0, 6), this.r(0, 6), this.r(0, 6)], scale);
  }

  done(): Proto {
    const merge = (a: THREE.BufferGeometry[]) => {
      if (!a.length) return undefined;
      const m = mergeGeometries(a);
      for (const g of a) g.dispose();
      return m;
    };
    return { solid: merge(this.solid), glow: merge(this.glow) };
  }
}

function tint(c: number, f: number): number {
  const ch = (s: number) => Math.min(255, Math.max(0, Math.round(((c >> s) & 255) * f)));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

const WOOD = 0x6a4526, DARKWOOD = 0x452c18, IRON = 0x50545c, BONE = 0xc8bc9c, WAX = 0xe0d4b0, LEAF = 0x3f6a28, GOLD = 0xc89830;

function skull(k: Kit, x: number, y: number, z: number, s = 1): void {
  k.ball(0.09 * s, BONE, [x, y + 0.09 * s, z], [1, 0.95, 1.1]);
  k.box(0.09 * s, 0.05 * s, 0.07 * s, BONE, [x, y + 0.025 * s, z + 0.06 * s]);
  for (const e of [-1, 1]) k.ball(0.024 * s, 0x100c08, [x + e * 0.035 * s, y + 0.09 * s, z + 0.085 * s]);
}

const spikes = (k: Kit, colour: number, n: number, h: [number, number], r: [number, number], glow = false): void => {
  for (let i = 0; i < n; i++) {
    const hh = k.r(...h), lean = k.r(-0.35, 0.35);
    k.add(new THREE.ConeGeometry(k.r(...r), hh, 5), tint(colour, k.r(0.75, 1.15)), [k.r(-0.35, 0.35), hh * 0.46, k.r(0.16, 0.36)], [k.r(0, 0.25), 0, lean], undefined, glow);
  }
};

const mushrooms = (k: Kit, light: number, n: number, big: number): void => {
  for (let i = 0; i < n; i++) {
    const h = k.r(0.12, 0.34) * big, r = h * k.r(0.35, 0.5), x = k.r(-0.4, 0.4), z = k.r(0.15, 0.38);
    k.cyl(r * 0.22, r * 0.32, h, 0xb0a890, [x, h / 2, z], undefined, 6);
    k.add(new THREE.SphereGeometry(r, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), tint(light, 0.6), [x, h * 0.92, z], undefined, [1, 0.75, 1], true);
  }
};

const BUILD: Record<PropKind, (k: Kit, p: Palette) => void> = {
  barrel: (k) => {
    k.cyl(0.2, 0.24, 0.32, WOOD, [0, 0.48, 0.28], undefined, 10).cyl(0.24, 0.2, 0.32, WOOD, [0, 0.16, 0.28], undefined, 10);
    k.cyl(0.235, 0.245, 0.05, IRON, [0, 0.4, 0.28], undefined, 10).cyl(0.245, 0.235, 0.05, IRON, [0, 0.24, 0.28], undefined, 10);
    k.cyl(0.18, 0.18, 0.02, DARKWOOD, [0, 0.645, 0.28], undefined, 10);
  },
  crate: (k) => {
    const crate = (s: number, x: number, y: number, z: number, ry: number) => {
      k.box(s * 0.94, s * 0.94, s * 0.94, WOOD, [x, y + s / 2, z], [0, ry, 0]);
      const c = Math.cos(ry), sn = Math.sin(ry), h = s / 2 - 0.025;
      for (const [a, b] of [[-h, -h], [-h, h], [h, -h], [h, h]]) k.box(0.055, s, 0.055, DARKWOOD, [x + a * c + b * sn, y + s / 2, z - a * sn + b * c], [0, ry, 0]);
      for (const yy of [0.03, s - 0.03]) k.box(s, 0.055, s, DARKWOOD, [x, y + yy, z], [0, ry, 0]);
    };
    crate(0.46, -0.1, 0, 0.27, 0.05);
    crate(0.28, 0.32, 0, 0.22, 0.4);
    crate(0.26, -0.08, 0.46, 0.25, -0.3);
  },
  coffer: (k) => {
    k.box(0.6, 0.26, 0.36, WOOD, [0, 0.13, 0.24]);
    k.add(new THREE.CylinderGeometry(0.18, 0.18, 0.6, 10, 1, false, 0, Math.PI), tint(WOOD, 0.85), [0, 0.26, 0.24], [0, 0, Math.PI / 2]);
    for (const x of [-0.24, 0, 0.24]) k.box(0.05, 0.28, 0.38, IRON, [x, 0.14, 0.24]);
    k.box(0.09, 0.1, 0.03, GOLD, [0, 0.23, 0.435]);
  },
  urn: (k, p) => {
    const clay = 0x9a5a38;
    const prof = [[0.08, 0], [0.16, 0.12], [0.19, 0.28], [0.13, 0.42], [0.08, 0.48], [0.12, 0.54]].map(([x, y]) => new THREE.Vector2(x, y));
    k.add(new THREE.LatheGeometry(prof, 10), clay, [-0.12, 0, 0.26]);
    k.cyl(0.085, 0.085, 0.02, 0x140c08, [-0.12, 0.49, 0.26]);
    k.cyl(0.193, 0.193, 0.05, p.accent, [-0.12, 0.27, 0.26], undefined, 10);
    k.add(new THREE.LatheGeometry(prof, 10), tint(clay, 0.75), [0.26, 0, 0.22], undefined, [0.7, 0.65, 0.7]);
  },
  bones: (k) => {
    skull(k, -0.2, 0, 0.3);
    for (let i = 0; i < 5; i++) {
      const x = k.r(-0.1, 0.35), z = k.r(0.15, 0.42), a = k.r(0, 3);
      k.cyl(0.018, 0.018, 0.28, BONE, [x, 0.02, z], [Math.PI / 2, 0, a], 5);
    }
    for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.1, 0.011, 4, 8, Math.PI), BONE, [0.1 + i * 0.055, 0.0, 0.28], [0, Math.PI / 2, 0]);
  },
  skulls: (k) => {
    for (const x of [-0.27, -0.09, 0.09, 0.27]) skull(k, x, 0, 0.26 + k.r(-0.04, 0.06));
    for (const x of [-0.17, 0.01, 0.19]) skull(k, x, 0.15, 0.22);
    for (const x of [-0.08, 0.1]) skull(k, x, 0.3, 0.19);
    k.box(0.6, 0.14, 0.18, tint(BONE, 0.5), [0, 0.07, 0.11]);
    k.box(0.4, 0.3, 0.12, tint(BONE, 0.5), [0, 0.15, 0.07]);
  },
  rubble: (k, p) => {
    for (let i = 0; i < 9; i++) {
      const s = k.r(0.06, 0.2);
      k.box(s * 1.4, s, s, tint(p.rock, k.r(0.7, 1.25)), [k.r(-0.5, 0.5), s * 0.4, k.r(0.1, 0.42)], [k.r(-0.3, 0.3), k.r(0, 3), k.r(-0.3, 0.3)]);
    }
  },
  rocks: (k, p) => {
    for (let i = 0; i < 6; i++) {
      const s = k.r(0.1, 0.3);
      k.rock(s, tint(p.rock, k.r(0.75, 1.15)), [k.r(-0.6, 0.6), s * 0.25, k.r(0.02, 0.45 - s * 0.4)], [1.2, 0.8, 0.9]);
    }
  },
  stalagmite: (k, p) => {
    spikes(k, p.rock, 5, [0.25, 1.0], [0.08, 0.17]);
    k.rock(0.3, tint(p.rock, 0.85), [0, 0, 0.2], [1.5, 0.35, 0.8]);
  },
  mushrooms: (k, p) => mushrooms(k, p.light, 6, 1),
  crystal: (k, p) => {
    spikes(k, tint(p.light, 0.5), 6, [0.25, 0.85], [0.05, 0.1], true);
    k.rock(0.28, tint(p.rock, 0.8), [0, 0, 0.22], [1.5, 0.35, 0.8]);
  },
  ice: (k) => {
    spikes(k, 0xa8d8f0, 7, [0.2, 0.95], [0.06, 0.14]);
    k.rock(0.3, 0xc8e8f8, [0, 0, 0.2], [1.6, 0.3, 0.8]);
  },
  candles: (k) => {
    for (const [x, z, h] of CANDLES) {
      k.cyl(0.03, 0.034, h, WAX, [x, h / 2, z], undefined, 7);
      k.cyl(0.055, 0.065, 0.02, tint(WAX, 0.85), [x, 0.01, z], undefined, 8);
      k.ball(0.016, 0xffd890, [x, h + 0.03, z], [1, 2, 1], true);
    }
  },
  grass: (k) => {
    for (let i = 0; i < 22; i++) {
      const h = k.r(0.12, 0.38);
      k.add(new THREE.ConeGeometry(0.018, h, 3), tint(LEAF, k.r(0.7, 1.4)), [k.r(-0.65, 0.65), h * 0.48, k.r(0.05, 0.45)], [k.r(-0.1, 0.4), k.r(0, 3), k.r(-0.35, 0.35)]);
    }
  },
  reeds: (k) => {
    for (let i = 0; i < 12; i++) {
      const h = k.r(0.5, 1.2), x = k.r(-0.55, 0.55), z = k.r(0.1, 0.4);
      k.cyl(0.008, 0.013, h, tint(0x66803a, k.r(0.7, 1.2)), [x, h / 2, z], undefined, 4);
      if (i % 2) k.cyl(0.028, 0.028, 0.15, 0x5a3a1c, [x, h, z], undefined, 6);
    }
  },
  coral: (k) => {
    for (let i = 0; i < 9; i++) {
      const h = k.r(0.15, 0.5), x = k.r(-0.35, 0.35), l = k.r(-0.5, 0.5);
      k.cyl(0.02, 0.05, h, [0xd07060, 0xe0a070, 0xb06090][i % 3], [x, h * 0.44, k.r(0.15, 0.35)], [k.r(-0.1, 0.3), 0, l], 5);
    }
    k.rock(0.2, 0x8a8070, [0, 0, 0.24], [2, 0.4, 0.9]);
    k.add(new THREE.SphereGeometry(0.09, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xe8d8c0, [0.48, 0, 0.36], undefined, [1.2, 0.6, 1]);
  },
  eggs: (k) => {
    for (let i = 0; i < 7; i++) {
      const s = k.r(0.07, 0.14);
      k.ball(s, tint(0xc8c4b0, k.r(0.8, 1.1)), [k.r(-0.35, 0.35), s * 0.9, k.r(0.15, 0.36)], [0.8, 1.2, 0.8]);
    }
    k.ball(0.3, 0x8a8880, [0, 0, 0.24], [1.5, 0.15, 0.8]);
  },
  pustule: (k, p) => {
    for (let i = 0; i < 6; i++) {
      const s = k.r(0.07, 0.2);
      k.ball(s, i % 3 ? 0x4a8a30 : tint(p.light, 0.5), [k.r(-0.45, 0.45), s * 0.35, k.r(0.1, 0.34)], [1.2, 0.85, 1], i % 3 === 0);
    }
  },
  sarcophagus: (k, p) => {
    const s = tint(p.rock, 1.15);
    // Stands upright in the wall: a stone slab with a carved figure.
    k.box(0.85, 1.9, 0.2, tint(s, 0.75), [0, 0.95, 0.1]).box(0.95, 0.14, 0.32, s, [0, 0.07, 0.16]).box(0.95, 0.12, 0.28, s, [0, 1.94, 0.14]);
    k.box(0.46, 0.9, 0.14, s, [0, 0.72, 0.24]).box(0.6, 0.32, 0.14, s, [0, 1.25, 0.24]);
    k.ball(0.15, s, [0, 1.58, 0.24], [1, 1.2, 0.8]);
    k.box(0.4, 0.07, 0.06, p.accent, [0, 1.2, 0.32], [0, 0, 0.5]).box(0.4, 0.07, 0.06, p.accent, [0, 1.2, 0.33], [0, 0, -0.5]);
  },
  bookcase: (k) => {
    k.box(1.1, 1.9, 0.04, DARKWOOD, [0, 0.95, 0.02]);
    for (const x of [-0.54, 0.54]) k.box(0.06, 1.95, 0.3, WOOD, [x, 0.975, 0.15]);
    for (let s = 0; s < 5; s++) {
      k.box(1.1, 0.05, 0.3, WOOD, [0, 0.05 + s * 0.465, 0.15]);
      if (s === 4) break;
      let x = -0.49;
      while (x < 0.42) {
        const w = k.r(0.04, 0.085), h = k.r(0.24, 0.37);
        if (k.r() > 0.14) k.box(w * 0.92, h, 0.2, [0x7a2a20, 0x28486a, 0x3a5a30, 0x6a5020, 0x50306a][Math.floor(k.r(0, 5))], [x + w / 2, 0.075 + s * 0.465 + h / 2, 0.13]);
        x += w;
      }
    }
  },
  rack: (k) => {
    for (const x of [-0.45, 0.45]) k.box(0.07, 1.25, 0.1, DARKWOOD, [x, 0.625, 0.14]);
    for (const y of [0.35, 1.05]) k.box(0.97, 0.07, 0.08, WOOD, [0, y, 0.14]);
    for (const x of [-0.28, 0]) {
      k.cyl(0.018, 0.018, 1.7, WOOD, [x, 0.85, 0.21], [-0.04, 0, 0], 6);
      k.add(new THREE.ConeGeometry(0.045, 0.22, 4), IRON, [x, 1.78, 0.17]);
    }
    k.cyl(0.02, 0.02, 1.2, WOOD, [0.27, 0.6, 0.21], undefined, 6).box(0.2, 0.2, 0.03, IRON, [0.34, 1.08, 0.21]);
  },

  banner: (k, p) => {
    k.cyl(0.022, 0.022, 0.9, GOLD, [0, 2.45, 0.08], [0, 0, Math.PI / 2], 6);
    for (const x of [-0.36, 0.36]) k.box(0.03, 0.03, 0.1, IRON, [x, 2.45, 0.04]);
    k.box(0.7, 1.15, 0.015, p.accent, [0, 1.87, 0.07]);
    for (const x of [-0.23, 0, 0.23]) k.add(new THREE.ConeGeometry(0.117, 0.22, 3), p.accent, [x, 1.2, 0.07], [Math.PI, 0, 0], [1, 1, 0.06]);
    for (const x of [-0.32, 0.32]) k.box(0.03, 1.15, 0.02, GOLD, [x, 1.87, 0.072]);
    k.add(new THREE.TorusGeometry(0.14, 0.02, 4, 12), GOLD, [0, 1.95, 0.08], undefined, [1, 1, 0.4]);
    k.box(0.03, 0.42, 0.02, GOLD, [0, 1.95, 0.082]).box(0.3, 0.03, 0.02, GOLD, [0, 1.95, 0.082]);
  },
  chains: (k) => {
    for (const x of [-0.28, 0.28]) {
      k.box(0.1, 0.1, 0.06, IRON, [x, 2.1, 0.03]);
      for (let i = 0; i < 8; i++) k.add(new THREE.TorusGeometry(0.035, 0.01, 4, 6), IRON, [x, 2.03 - i * 0.055, 0.07], [0, i % 2 ? Math.PI / 2 : 0, 0]);
      k.add(new THREE.TorusGeometry(0.07, 0.016, 5, 10), IRON, [x, 1.54, 0.07]);
    }
  },
  vines: (k) => {
    for (let i = 0; i < 6; i++) {
      const x = k.r(-0.8, 0.8), len = k.r(0.8, 2.2);
      k.cyl(0.012, 0.018, len, tint(LEAF, 0.55), [x, 3 - len / 2, 0.03], undefined, 4);
      for (let y = 0.1; y < len; y += 0.15) k.box(0.13, 0.1, 0.012, tint(LEAF, k.r(0.7, 1.35)), [x + k.r(-0.07, 0.07), 3 - y, 0.05], [k.r(-0.5, 0.2), k.r(-0.5, 0.5), k.r(-0.8, 0.8)]);
    }
  },
  roots: (k) => {
    for (let i = 0; i < 5; i++) {
      let x = k.r(-0.7, 0.7), y = 3, r = k.r(0.035, 0.07);
      for (let j = 0; j < 5; j++) {
        const nx = x + k.r(-0.2, 0.2), ny = y - k.r(0.25, 0.5), l = Math.hypot(nx - x, ny - y);
        k.cyl(r, r * 0.75, l * 1.08, 0x4a3420, [(x + nx) / 2, (y + ny) / 2, 0.02], [0, 0, Math.atan2(nx - x, y - ny)], 5);
        x = nx; y = ny; r *= 0.75;
      }
    }
  },
  shield: (k, p) => {
    for (const s of [-1, 1]) k.box(0.05, 1.1, 0.02, 0xa0a4ac, [0, 1.95, 0.03], [0, 0, s * 0.75]).box(0.22, 0.04, 0.03, GOLD, [s * 0.27, 1.66, 0.03], [0, 0, s * 0.75]);
    k.cyl(0.3, 0.3, 0.05, p.accent, [0, 1.95, 0.065], [Math.PI / 2, 0, 0], 14);
    k.add(new THREE.TorusGeometry(0.3, 0.028, 5, 16), IRON, [0, 1.95, 0.08]);
    k.ball(0.08, IRON, [0, 1.95, 0.09], [1, 1, 0.6]);
  },
  plaque: (k, p) => {
    const s = tint(p.rock, 1.2);
    k.box(0.9, 0.7, 0.06, s, [0, 1.75, 0.03]).box(0.78, 0.58, 0.02, tint(s, 0.6), [0, 1.75, 0.062]);
    for (let r = 0; r < 4; r++) for (let x = -0.32; x < 0.3; x += 0.09) if (k.r() > 0.2) k.box(0.05, k.r(0.04, 0.08), 0.015, s, [x, 1.94 - r * 0.13, 0.075], [0, 0, k.r(-0.5, 0.5)]);
  },

  stalactite: (k, p) => {
    for (let i = 0; i < 5; i++) {
      const h = k.r(0.2, 0.75);
      k.add(new THREE.ConeGeometry(k.r(0.07, 0.15), h, 5), tint(p.rock, k.r(0.55, 0.9)), [k.r(-0.5, 0.5), -h * 0.47, k.r(-0.5, 0.5)], [Math.PI, k.r(0, 3), 0]);
    }
    k.rock(0.5, tint(p.rock, 0.6), [0, 0, 0], [1.2, 0.2, 1.2]);
  },
  icicles: (k) => {
    for (let i = 0; i < 9; i++) {
      const h = k.r(0.15, 0.7);
      k.add(new THREE.ConeGeometry(k.r(0.03, 0.08), h, 5), tint(0xb8e0f4, k.r(0.8, 1.1)), [k.r(-0.6, 0.6), -h * 0.47, k.r(-0.6, 0.6)], [Math.PI, 0, 0]);
    }
  },
  slimeDrip: (k) => {
    for (let i = 0; i < 5; i++) {
      const h = k.r(0.2, 0.7), x = k.r(-0.5, 0.5), z = k.r(-0.5, 0.5);
      k.cyl(0.07, 0.02, h, 0x4a9a2c, [x, -h / 2, z], undefined, 6).ball(0.045, 0x70c840, [x, -h, z]);
    }
    k.ball(0.5, 0x3c7a24, [0, 0, 0], [1.2, 0.12, 1.2]);
  },
  hangingChain: (k) => {
    for (let i = 0; i < 13; i++) k.add(new THREE.TorusGeometry(0.045, 0.012, 4, 6), IRON, [0, -0.05 - i * 0.07, 0], [0, i % 2 ? Math.PI / 2 : 0, 0]);
    k.add(new THREE.TorusGeometry(0.08, 0.018, 5, 8, Math.PI * 1.4), IRON, [0, -1.0, 0]);
  },
  hangingVine: (k) => {
    for (let i = 0; i < 4; i++) {
      const x = k.r(-0.6, 0.6), z = k.r(-0.6, 0.6), len = k.r(0.4, 1.1);
      k.cyl(0.012, 0.008, len, tint(LEAF, 0.5), [x, -len / 2, z], undefined, 4);
      for (let y = 0.08; y < len; y += 0.13) k.box(0.1, 0.07, 0.01, tint(LEAF, k.r(0.7, 1.3)), [x + k.r(-0.05, 0.05), -y, z], [k.r(-0.6, 0.6), k.r(0, 3), k.r(-0.6, 0.6)]);
    }
  },
  cocoon: (k) => {
    k.cyl(0.008, 0.008, 0.5, 0xc8c8c8, [0, -0.25, 0], undefined, 4);
    k.ball(0.17, 0xb8b4a8, [0, -0.78, 0], [0.9, 2, 0.9]);
    for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.15, 0.012, 4, 10), 0xd8d4c8, [0, -0.6 - i * 0.12, 0], [Math.PI / 2 + k.r(-0.3, 0.3), 0, 0]);
  },

  "fix:torch": (k) => {
    k.box(0.12, 0.26, 0.04, IRON, [0, 1.72, 0.02]).box(0.04, 0.04, 0.2, IRON, [0, 1.72, 0.12]);
    k.cyl(0.04, 0.025, 0.5, WOOD, [0, 1.82, 0.22], [0.12, 0, 0], 7);
    k.cyl(0.065, 0.045, 0.1, IRON, [0, 2.06, 0.25], [0.12, 0, 0], 8);
    k.ball(0.05, 0xff9a40, [0, 2.12, 0.255], undefined, true);
  },
  "fix:lantern": (k, p) => {
    k.box(0.1, 0.2, 0.04, IRON, [0, 2.3, 0.02]).box(0.035, 0.035, 0.28, IRON, [0, 2.36, 0.15]).cyl(0.01, 0.01, 0.14, IRON, [0, 2.29, 0.26], undefined, 4);
    k.add(new THREE.ConeGeometry(0.14, 0.1, 4), IRON, [0, 2.2, 0.26], [0, Math.PI / 4, 0]).box(0.2, 0.03, 0.2, IRON, [0, 1.9, 0.26]);
    for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.box(0.02, 0.26, 0.02, IRON, [x * 0.085, 2.03, 0.26 + z * 0.085]);
    k.box(0.13, 0.23, 0.13, p.light, [0, 2.03, 0.26], undefined, true);
  },
  "fix:candles": (k, p) => {
    // A stone ledge carrying candles.
    k.box(0.75, 0.09, 0.3, tint(p.rock, 1.2), [0, 1.45, 0.15]).box(0.5, 0.12, 0.18, tint(p.rock, 0.95), [0, 1.35, 0.09]);
    for (const [x, z, h] of CANDLES) k.cyl(0.028, 0.032, h * 0.8, WAX, [x, 1.495 + h * 0.4, z * 0.5], undefined, 7).ball(0.016, p.light, [x, 1.52 + h * 0.8, z * 0.5], [1, 2, 1], true);
  },
  "fix:mushrooms": (k, p) => mushrooms(k, p.light, 9, 1.7),
  "fix:crystal": (k, p) => {
    k.rock(0.2, tint(p.rock, 0.9), [0, 1.75, 0], [1.3, 1, 0.6]);
    for (let i = 0; i < 7; i++) {
      const a = k.r(-1.1, 1.1), h = k.r(0.25, 0.55);
      k.add(new THREE.ConeGeometry(0.05, h, 5), tint(p.light, k.r(0.5, 0.9)), [Math.sin(a) * h * 0.45, 1.75 + Math.cos(a) * h * 0.45, 0.12], [0.35, 0, -a], undefined, true);
    }
  },
};

/** Candle positions (x, z, height), shared with the flames placed on them. */
export const CANDLES: V3[] = [[-0.25, 0.3, 0.16], [-0.13, 0.22, 0.28], [0, 0.32, 0.21], [0.12, 0.22, 0.33], [0.26, 0.28, 0.14]];

export function buildProp(kind: PropKind, p: Palette): Proto {
  const k = new Kit(p.rock);
  BUILD[kind](k, p);
  return k.done();
}

/** Pushes a shape about and paints it: `to` gives the new place, `colour` what it is there. */
function reshape(g: THREE.BufferGeometry, to: (v: THREE.Vector3) => void, colour: (v: THREE.Vector3, c: THREE.Color) => void): THREE.BufferGeometry {
  const p = g.attributes.position, v = new THREE.Vector3(), c = new THREE.Color(), out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    to(v);
    p.setXYZ(i, v.x, v.y, v.z);
    colour(v, c);
    out.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}
const bare = (g: THREE.BufferGeometry) => mergeVertices(g.deleteAttribute("uv").deleteAttribute("normal"), 1e-3);

/** Leafy crown of a tree whose trunk top is at the origin: heavy hanging clumps, nearly black below and bright on top. */
export function buildCrown(): THREE.BufferGeometry {
  const deep = new THREE.Color(0x12280f), mid = new THREE.Color(0x3f7a2a), top = new THREE.Color(0x8fb83c), parts: THREE.BufferGeometry[] = [];
  for (const [x, y, z, r] of [[0, 1.02, 0, 0.62], [0.58, 0.55, 0.12, 0.54], [-0.5, 0.62, 0.36, 0.5], [-0.18, 0.5, -0.58, 0.54], [0.3, 0.36, 0.6, 0.42], [0.42, 0.85, -0.4, 0.4], [-0.68, 0.3, -0.2, 0.36]]) {
    let light = 0;
    parts.push(reshape(bare(new THREE.IcosahedronGeometry(1, 3)), (v) => {
      // Boughs hang in points all round, like thatch.
      const a = Math.atan2(v.z, v.x), lobe = Math.abs(Math.sin(a * 2.5 + x * 9)) ** 0.7, down = Math.max(0, 0.25 - v.y), up = v.y;
      const k = 1 + 0.13 * Math.sin(v.y * 8 + a * 3 + z * 7) + 0.16 * lobe * (1 - Math.abs(v.y));
      v.set(x + v.x * r * k * 1.08, y + (v.y * 0.8 - down * 0.65 * lobe) * r, z + v.z * r * k * 1.08);
      light = up + 0.35 * (y - 0.6) + 0.16 * (Math.hypot(v.x, v.z) - 0.6);
    }, (_v, c) => void (light < 0.1 ? c.copy(deep).lerp(mid, Math.max(0, (light + 0.75) / 0.85)) : c.copy(mid).lerp(top, Math.min(1, (light - 0.1) / 1.1)))));
  }
  return mergeGeometries(parts)!;
}

/** A gnarled trunk with deep furrows, clawing roots and thick boughs, `h` tall. */
export function buildTrunk(h: number): THREE.BufferGeometry {
  const bark = new THREE.Color(0x6a4a2c), dark = new THREE.Color(0x1c1210), parts: THREE.BufferGeometry[] = [];
  const bough = (line: V3[], r0: number, r1: number, sides: number, flare = 0) => {
    const at = new THREE.CatmullRomCurve3(line.map((p) => new THREE.Vector3(...p))), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m = new THREE.Vector3();
    let f = 0;
    parts.push(reshape(bare(new THREE.CylinderGeometry(1, 1, 1, sides, line.length * 2, true)), (v) => {
      const t = Math.min(1, Math.max(0, v.y + 0.5)), a = Math.atan2(v.z, v.x);
      at.getPoint(t, m);
      q.setFromUnitVectors(up, at.getTangent(t));
      f = Math.cos(a * Math.floor(sides / 2) + t * 2.5);
      const r = (r0 + (r1 - r0) * t + flare * (1 - t) ** 5) * (1 + 0.16 * f);
      v.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(q).add(m);
    }, (v, c) => void c.copy(dark).lerp(bark, Math.min(1, 0.45 + 0.4 * f + 0.35 * Math.min(1, v.y)))));
  };
  bough([[0, -0.05, 0], [0.07, h * 0.3, 0.03], [-0.06, h * 0.65, -0.03], [0.02, h * 1.05, 0]], 0.25, 0.15, 12, 0.16);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + 0.3, l = 0.5 + 0.16 * Math.sin(i * 2.7), at = (r: number, y: number, t = 0): V3 => [Math.cos(a + t) * r, y, Math.sin(a + t) * r];
    bough([at(0.12, 0.42), at(0.3, 0.2), at(l * 0.85, 0.09, 0.15), at(l * 1.25, -0.06, 0.4)], 0.12, 0.025, 6);
  }
  for (const [a, l] of [[0.2, 0.62], [2.3, 0.6], [4.3, 0.5]]) bough([[0, h * 0.72, 0], [Math.cos(a) * l * 0.5, h * 0.9, Math.sin(a) * l * 0.5], [Math.cos(a) * l, h * 1.22, Math.sin(a) * l]], 0.1, 0.05, 6);
  return mergeGeometries(parts)!;
}

/** A plain vertex-coloured box or rock, for trim and boulders. */
export function buildBlock(w: number, h: number, d: number, pos: V3, colour: number): THREE.BufferGeometry {
  return new Kit(colour).box(w, h, d, colour, pos).done().solid!;
}

export { tint };
