// What happens when scenery is smashed: each kind comes apart into what it was made of.
import * as THREE from "three";
import { TILE } from "../constants";
import type { Prop } from "../game/props";
import type { Innards, Shape } from "../game/innards";
import type { VfxCombat } from "./vfxcombat";
import { elementOf } from "./vfxpresets";
import { R, V, pickc, randUnit, rr } from "./vfxcore";

const WOOD = [0x7a4c26, 0x5a3418, 0x96643a], IRON = [0x5c6068, 0x8c94a0, 0x42464c], STONE = [0x7c746a, 0x5c564e, 0x948a7e], BONE = [0xd8ccb0, 0xc4b694, 0xe8e0cc];
const LEAF = [0x4c8a28, 0x2f5c1c, 0x7aa83c], GOO = [0x9ac83c, 0xc8e070, 0x6c9420];

interface Stuff {
  chunks: [Shape, number[], number][];
  /** Size of the pieces. */
  size: number;
  /** The heights it comes apart at. */
  y: [number, number];
  dust?: number[];
  /** Liquid that splashes out and stains. */
  wet?: number[];
  sparks?: boolean;
  extra?: "pages" | "leaves" | "glitter" | "mist" | "spores" | "gas" | "smoke" | "coins" | "cloth" | "web";
}

const STUFF: Record<string, Stuff> = {
  barrel: { chunks: [["scrap", WOOD, 20], ["scrap", IRON, 4]], size: 0.22, y: [0.1, 0.6], wet: [0x8a5020, 0xa86a28, 0x6a3c18], dust: [0x8a7050] },
  crate: { chunks: [["scrap", WOOD, 30]], size: 0.2, y: [0.1, 0.6], dust: [0x9a8260, 0x7a6448] },
  coffer: { chunks: [["scrap", WOOD, 14], ["scrap", IRON, 6]], size: 0.2, y: [0.1, 0.4], dust: [0x8a7050], extra: "coins" },
  urn: { chunks: [["chip", [0x9a5a38, 0xb87048, 0x7a4428], 26]], size: 0.11, y: [0.1, 0.5], dust: [0xa08a78, 0x786858] },
  bones: { chunks: [["bone", BONE, 18]], size: 0.17, y: [0.05, 0.25], dust: [0xb0a488] },
  skulls: { chunks: [["bone", BONE, 8], ["chip", BONE, 18]], size: 0.13, y: [0.05, 0.4], dust: [0xb0a488] },
  rubble: { chunks: [["chip", STONE, 20]], size: 0.15, y: [0.05, 0.25], dust: STONE, sparks: true },
  rocks: { chunks: [["chip", STONE, 24]], size: 0.18, y: [0.05, 0.4], dust: STONE, sparks: true },
  stalagmite: { chunks: [["chip", STONE, 28]], size: 0.18, y: [0.1, 1], dust: STONE, sparks: true },
  sarcophagus: { chunks: [["chip", STONE, 34], ["scrap", [0xb8a478, 0x8c7a54], 8]], size: 0.2, y: [0.1, 1.6], dust: [0xb0a488, ...STONE], sparks: true },
  plaque: { chunks: [["chip", STONE, 16]], size: 0.14, y: [1.3, 1.8], dust: STONE, sparks: true },
  crystal: { chunks: [["chip", [0xb0a0ff, 0x90e0ff, 0xe8e0ff], 26]], size: 0.13, y: [0.1, 0.7], extra: "glitter" },
  ice: { chunks: [["chip", [0xc8ecff, 0xe8f8ff, 0x9ad0f0], 26]], size: 0.14, y: [0.1, 0.6], extra: "mist" },
  coral: { chunks: [["chip", [0xe07870, 0xf0a090, 0xc85868], 18], ["scrap", [0xe07870, 0xf0a090], 8]], size: 0.13, y: [0.1, 0.5], dust: [0xd0b0a0] },
  mushrooms: { chunks: [["meat", [0xd8c8a0, 0x60c8a0, 0xb0a080], 18]], size: 0.11, y: [0.1, 0.4], extra: "spores" },
  candles: { chunks: [["meat", [0xe8dcb8, 0xf4ecd0], 12]], size: 0.06, y: [0.05, 0.25], extra: "smoke" },
  grass: { chunks: [], size: 0.1, y: [0.05, 0.4], extra: "leaves" },
  reeds: { chunks: [["scrap", [0x8a8a40, 0x6a7830], 10]], size: 0.2, y: [0.1, 0.9], extra: "leaves" },
  vines: { chunks: [["scrap", [0x4a5a24, 0x6a4a28], 8]], size: 0.18, y: [0.8, 2.2], extra: "leaves" },
  roots: { chunks: [["scrap", [0x6a4a28, 0x54391e], 18]], size: 0.24, y: [0.6, 2], dust: [0x6a5238] },
  eggs: { chunks: [["chip", [0xe8e4d4, 0xd0ccb8], 14]], size: 0.09, y: [0.1, 0.4], wet: [0xc8d090, 0xe0e8b0, 0x9aa858], extra: "web" },
  pustule: { chunks: [["meat", [0x7aa03a, 0x9a7a4a, 0x5c7a28], 14]], size: 0.11, y: [0.05, 0.35], wet: GOO, extra: "gas" },
  bookcase: { chunks: [["scrap", WOOD, 22], ["scrap", [0x8a2c28, 0x2c4a7a, 0x3a6a3a, 0xe8dcc0], 14]], size: 0.2, y: [0.2, 1.8], dust: [0xa09880], extra: "pages" },
  rack: { chunks: [["scrap", WOOD, 12], ["scrap", IRON, 10], ["scrap", WOOD, 6]], size: 0.22, y: [0.3, 1.5], dust: [0x8a7050], sparks: true },
  shield: { chunks: [["scrap", IRON, 10], ["scrap", WOOD, 6]], size: 0.18, y: [1.3, 1.8], sparks: true },
  chains: { chunks: [["scrap", IRON, 20]], size: 0.07, y: [0.9, 2.1], sparks: true },
  banner: { chunks: [["scrap", WOOD, 3]], size: 0.2, y: [1.1, 2.2], extra: "cloth" },
};

/** How it sounds: an event and the pitch it's played at. */
export const CRASH: Record<string, [string, number][]> = {
  barrel: [["hit_heavy", 0.9], ["step_wood", 0.6]], crate: [["hit_heavy", 1], ["step_wood", 0.7]], coffer: [["hit_heavy", 0.9], ["pickup_gold", 0.9]], bookcase: [["hit_heavy", 0.8], ["pickup_book", 0.9]],
  rack: [["hit_heavy", 1], ["hit_armour", 0.8]], urn: [["missile_wall", 1.5], ["pickup_gem", 0.6]], bones: [["step_wood", 1.5]], skulls: [["step_wood", 1.3], ["missile_wall", 1.2]],
  crystal: [["pickup_gem", 0.8], ["cast_ice", 1.3]], ice: [["cast_ice", 1.1]], mushrooms: [["hit_flesh", 1.2]], candles: [["pickup", 0.8]], grass: [["step_grass", 1.1]], reeds: [["step_grass", 0.9]],
  vines: [["step_grass", 0.8]], roots: [["step_wood", 1]], eggs: [["mon_slime", 1.5]], pustule: [["mon_slime", 1.1]], shield: [["hit_armour", 0.9]], chains: [["hit_armour", 1.3]], banner: [["step_grass", 0.6]],
};

export function smash(v: VfxCombat, p: Prop, dir: THREE.Vector3, how: string, broken: boolean, accent: number): void {
  const s = STUFF[p.kind] ?? STUFF.rubble, x = p.x * TILE, z = p.y * TILE;
  // Away from the wall it stands against, whatever hit it.
  const room = V((p.cx + 0.5) * TILE - x, 0, (p.cy + 0.5) * TILE - z).normalize();
  const out = room.clone().addScaledVector(dir, 0.5).setY(0.5).normalize();
  const at = () => V(x + rr(-0.22, 0.22), rr(...s.y), z + rr(-0.22, 0.22)), mid = V(x, (s.y[0] + s.y[1]) / 2, z).addScaledVector(room, 0.12);
  const k = broken ? 1 : 0.2;
  for (const [shape, cols, n] of s.chunks) {
    const what: Innards = { cols: s.wet ?? cols, wet: false, hard: false, glow: false, shatters: false, chunks: [{ shape, cols }] };
    for (let i = 0; i < Math.ceil(n * k); i++) v.gore.gib(v.lift(at().addScaledVector(room, 0.15)), out, what, 1, s.size * (broken ? 1 : 0.6), 0.75);
  }
  if (s.sparks) v.gore.spark(v.lift(mid), out, broken ? 18 : 12, 0.9);
  const el = how === "melee" || /MISSILE/.test(how) ? undefined : elementOf(how);
  if (!broken) {
    v.spray(mid, { cols: s.dust ?? [0x908070], n: 5, speed: [0.2, 0.8], life: [0.4, 0.8], size: [0.1, 0.2], grow: 2, norm: true, alpha: 0.35, drag: 2 });
    return;
  }
  if (s.dust) for (let i = 0; i < 12; i++) v.spray(at(), { cols: s.dust, n: 1, speed: [0.3, 1.2], life: [0.7, 1.5], size: [0.2, 0.36], grow: 2.4, norm: true, alpha: 0.4, drag: 2, dir: out, cone: 1 });
  if (s.wet) {
    v.gore.spurt(v.lift(mid), out, 46, s.wet, [1, 3.6], 0.9, 1.2);
    v.gore.stain(x + room.x * 0.35, z + room.z * 0.35, 1.3, s.wet[0], 0.4);
    for (let i = 0; i < 3; i++) v.gore.stain(x + room.x * 0.5 + rr(-0.6, 0.6), z + room.z * 0.5 + rr(-0.6, 0.6), rr(0.3, 0.6), pickc(s.wet), 0.2);
  }
  const fall = (cols: number[], n: number, size: [number, number], life: [number, number], speed: number, up: number) => {
    // Light things drift down slowly, swaying.
    for (let i = 0; i < n; i++) {
      const q = at(), w = out.clone().multiplyScalar(rr(0.3, 1) * speed).add(randUnit().multiplyScalar(0.5 * speed));
      v.emit({ p: q, v: V(w.x, Math.abs(w.y) + rr(0, up), w.z), life: rr(...life), size: rr(...size), size1: size[0], colour: pickc(cols), grav: 1.3, drag: 1.7, alpha: 1.6, swirl: { cx: q.x + rr(-0.3, 0.3), cz: q.z + rr(-0.3, 0.3), w: rr(-2.5, 2.5) } }, true);
    }
  };
  switch (s.extra) {
    case "pages":
      fall([0xf4ecd8, 0xe8dcc0, 0xfffaf0], 46, [0.08, 0.14], [1.4, 2.8], 1.8, 1.8);
      v.gore.gib(v.lift(mid), out, { cols: [], wet: false, hard: false, glow: false, shatters: false, chunks: [{ shape: "scrap", cols: [0xf4ecd8, 0xe8dcc0] }] }, 12, 0.11, 0.9);
      break;
    case "leaves": fall(LEAF, p.kind === "grass" ? 40 : 30, [0.05, 0.1], [0.9, 1.9], 1.5, 1.4); break;
    case "cloth":
      fall([accent, accent, 0xd0b060], 34, [0.08, 0.17], [1.1, 2.2], 1, 0.6);
      v.gore.gib(v.lift(mid), out, { cols: [], wet: false, hard: false, glow: false, shatters: false, chunks: [{ shape: "scrap", cols: [accent] }] }, 12, 0.18, 0.4);
      break;
    case "glitter":
      v.flare(mid, 0xd0c0ff, 1.8, 0.25);
      v.light(mid, 0xb0a0ff, 5, 7, 0.5);
      v.ring(V(x, 0.05, z), 0xb0a0ff, 0.1, 1.5, 0.45);
      v.spray(mid, { cols: [0xb0a0ff, 0x90e0ff, 0xffffff], n: 60, speed: [0.8, 3], life: [0.5, 1.4], size: [0.02, 0.06], grav: 2, drag: 1 });
      break;
    case "mist":
      v.spray(mid, { cols: [0xc0e8ff, 0xe8f8ff], n: 12, speed: [0.2, 0.8], life: [0.9, 1.8], size: [0.3, 0.5], grow: 2, alpha: 0.22, drag: 1.4 });
      v.spray(mid, { cols: [0xffffff, 0xa0e0ff], n: 36, speed: [0.8, 2.6], life: [0.4, 1], size: [0.02, 0.045], grav: 3 });
      break;
    case "spores":
      v.spray(mid, { cols: [0x80ffc0, 0xc0ff90, 0xe0e0a0], n: 60, speed: [0.2, 1], life: [1.4, 3], size: [0.02, 0.05], up: 0.4, drag: 1.4, spread: 0.25 });
      v.spray(mid, { cols: [0x80b060, 0xa0a860], n: 9, speed: [0.2, 0.6], life: [1.2, 2.2], size: [0.3, 0.5], grow: 2, alpha: 0.2, norm: true, drag: 1.2 });
      break;
    case "gas": v.spray(mid, { cols: [0x80c030, 0xa0d040, 0x60901c], n: 14, speed: [0.2, 0.7], life: [1.4, 2.6], size: [0.3, 0.55], grow: 2, alpha: 0.24, up: 0.3, drag: 1.2 }); break;
    case "smoke": for (let i = 0; i < 12; i++) v.after(i * 0.07, () => v.emit({ p: at(), v: V(rr(-0.05, 0.05), rr(0.4, 0.8), rr(-0.05, 0.05)), life: rr(0.9, 1.7), size: 0.06, size1: 0.3, colour: 0x888890, alpha: 0.4 }, true)); break;
    case "coins":
      v.gore.spark(v.lift(mid), V(0, 1, 0), 16, 0.8, [0xffd860, 0xfff0b0], [1, 3]);
      v.gore.gib(v.lift(mid), out, { cols: [], wet: false, hard: true, glow: false, shatters: false, chunks: [{ shape: "scrap", cols: [0xffc830, 0xe0a020] }] }, 14, 0.05, 0.8);
      break;
    case "web": v.spray(mid, { cols: [0xe8e8e8, 0xc8c8c8], n: 26, speed: [0.4, 1.6], life: [0.6, 1.3], size: [0.02, 0.05], drag: 2.5, alpha: 0.6 }); break;
  }
  if (el) {
    v.impact(el, mid, 0.8);
    // Burning things go on smouldering for a while.
    if (el === "fire" && s.chunks.some(([, c]) => c === WOOD) || el === "fire" && (s.extra === "leaves" || s.extra === "cloth")) {
      for (let i = 0; i < 26; i++) v.after(i * 0.12 * (1 + R() * 0.3), () => {
        const q = V(x + room.x * 0.3 + rr(-0.35, 0.35), 0.05, z + room.z * 0.3 + rr(-0.35, 0.35));
        v.emit({ p: q, v: V(0, rr(0.5, 1), 0), life: rr(0.3, 0.6), size: rr(0.08, 0.16), size1: 0.02, colour: pickc([0xff5a10, 0xff9a20, 0xffd060]) });
        if (i % 3 === 0) v.emit({ p: q.clone().setY(0.3), v: V(0, 0.6, 0), life: 1.4, size: 0.15, size1: 0.5, colour: 0x3c3834, alpha: 0.4 }, true);
      });
      v.gore.stain(x + room.x * 0.2, z + room.z * 0.2, 1.1, 0x100c0a, 0.4);
    }
  }
}
