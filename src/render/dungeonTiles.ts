// Crawl's level tiles for walls, floors and liquids (tileview.cc tile_default_flv).
import * as THREE from "three";
import { F } from "../dungeon/feature";
import { dungeonTile } from "../ui/tiles";

interface Flavour { wall: string; floor: string; hue?: number }

// Zot/Dis/Gehenna walls are hue-shifted copies of the blue WALL_ZOT tile, as in Crawl.
const FLV: Record<string, Flavour> = {
  BRANCH_DUNGEON: { wall: "WALL_NORMAL", floor: "FLOOR_NORMAL" },
  BRANCH_DEPTHS: { wall: "WALL_NORMAL", floor: "FLOOR_GREY_DIRT_B" },
  BRANCH_VAULTS: { wall: "WALL_VAULT", floor: "FLOOR_VAULT" },
  BRANCH_TEMPLE: { wall: "WALL_VINES", floor: "FLOOR_VINES" },
  BRANCH_ELF: { wall: "WALL_HALL", floor: "FLOOR_HALL" },
  BRANCH_TARTARUS: { wall: "WALL_COBALT_ROCK", floor: "FLOOR_BLACK_COBALT" },
  BRANCH_CRYPT: { wall: "ROCK_WALL_CRYPT", floor: "FLOOR_CRYPT" },
  BRANCH_TOMB: { wall: "WALL_UNDEAD", floor: "FLOOR_TOMB" },
  BRANCH_VESTIBULE: { wall: "WALL_HELL", floor: "FLOOR_CAGE" },
  BRANCH_DIS: { wall: "WALL_ZOT", floor: "FLOOR_IRON", hue: -60 },
  BRANCH_GEHENNA: { wall: "WALL_ZOT", floor: "FLOOR_ROUGH_RED", hue: 120 },
  BRANCH_COCYTUS: { wall: "WALL_ICE", floor: "FLOOR_FROZEN" },
  BRANCH_ORC: { wall: "WALL_ORC", floor: "FLOOR_ORC" },
  BRANCH_LAIR: { wall: "WALL_LAIR", floor: "FLOOR_LAIR" },
  BRANCH_SLIME: { wall: "WALL_SLIME", floor: "FLOOR_SLIME" },
  BRANCH_SNAKE: { wall: "WALL_SNAKE", floor: "FLOOR_MOSAIC" },
  BRANCH_SWAMP: { wall: "WALL_SWAMP", floor: "FLOOR_SWAMP" },
  BRANCH_SHOALS: { wall: "WALL_SHOALS", floor: "FLOOR_SAND" },
  BRANCH_SPIDER: { wall: "WALL_SPIDER", floor: "FLOOR_SPIDER" },
  BRANCH_ZOT: { wall: "WALL_ZOT", floor: "FLOOR_TOMB", hue: -180 },
  BRANCH_ABYSS: { wall: "WALL_ABYSS", floor: "FLOOR_NERVES" },
};

export function branchFlavour(branch: string): Flavour {
  return FLV[branch] ?? FLV.BRANCH_DUNGEON;
}

/** Which tile a wall feature uses on this branch (rock walls take the branch's flavour). */
export function wallTileKey(f: F, branch: string): { key: string; hue?: number } {
  switch (f) {
    case F.STONE: return { key: "DNGN_STONE_WALL" };
    case F.METAL: return { key: "DNGN_METAL_WALL" };
    case F.CRYSTAL: return { key: "DNGN_CRYSTAL_WALL" };
    case F.PERMAROCK: case F.CLEAR_PERMAROCK: return { key: f === F.CLEAR_PERMAROCK ? "DNGN_TRANSPARENT_WALL" : "WALL_PERMAROCK" };
    case F.SLIMY_WALL: return { key: "WALL_SLIME" };
    case F.CLEAR_ROCK: return { key: "DNGN_TRANSPARENT_WALL" };
    case F.CLEAR_STONE: return { key: "DNGN_TRANSPARENT_STONE" };
    default: {
      const flv = branchFlavour(branch);
      return { key: flv.wall, hue: flv.hue };
    }
  }
}

/**
 * Crawl weights the first few variants of a tile far above the rest (%weight 100/10/5);
 * pick deterministically per cell with roughly that bias.
 */
export function pickVariant(n: number, h: number): number {
  if (n <= 1) return 0;
  const common = Math.min(4, n);
  if (h < 0.85 || n === common) return Math.min(common - 1, Math.floor((h / (n === common ? 1 : 0.85)) * common));
  return Math.min(n - 1, common + Math.floor(((h - 0.85) / 0.15) * (n - common)));
}

const texCache = new Map<string, THREE.Texture>();

/** How many pixels become of one, and how much of a tile's contrast is left. */
const FINER = 4, CONTRAST = 0.7;
/** Each point gets the mean of the calmest of the four squares around it: noise turns into flat patches with clean edges. */
function calm(px: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = new Float32Array(px.length), n = (r + 1) ** 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = 1e12;
    const o = (y * w + x) * 4;
    for (let c = 0; c < 4; c++) {
      const sx = c & 1 ? 0 : -r, sy = c & 2 ? 0 : -r, sum = [0, 0, 0, 0];
      let sq = 0;
      for (let j = 0; j <= r; j++) for (let i = 0; i <= r; i++) {
        const p = (((y + sy + j + h) % h) * w + ((x + sx + i + w) % w)) * 4, l = px[p] + px[p + 1] + px[p + 2];
        for (let k = 0; k < 4; k++) sum[k] += px[p + k];
        sq += l * l;
      }
      const v = sq / n - ((sum[0] + sum[1] + sum[2]) / n) ** 2;
      if (v < best) { best = v; for (let k = 0; k < 4; k++) out[o + k] = sum[k] / n; }
    }
  }
  return out;
}

const flats = new WeakMap<CanvasImageSource, HTMLCanvasElement>();
/** One of Crawl's tiles as if painted with a broad brush, to go with the models. It still joins up with itself. */
function flat(img: HTMLImageElement): HTMLCanvasElement {
  const hit = flats.get(img);
  if (hit) return hit;
  const w = img.naturalWidth, h = img.naturalHeight, W = w * FINER, H = h * FINER, c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = w;
  c.height = h;
  g.drawImage(img, 0, 0);
  const small = calm(Float32Array.from(g.getImageData(0, 0, w, h).data), w, h, 1), mean = [0, 0, 0];
  let seen = 0;
  for (let i = 0; i < small.length; i += 4) { const a = small[i + 3]; seen += a; for (let k = 0; k < 3; k++) mean[k] += small[i + k] * a; }
  const big = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / FINER - 0.5 + w, v = (y + 0.5) / FINER - 0.5 + h, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    for (let k = 0; k < 4; k++) {
      const at = (i: number, j: number) => small[(((y0 + j) % h) * w + ((x0 + i) % w)) * 4 + k];
      big[(y * W + x) * 4 + k] = (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
    }
  }
  const done = calm(big, W, H, 5), out = g.createImageData(W, H);
  for (let i = 0; i < done.length; i += 4) {
    for (let k = 0; k < 3; k++) { const m = mean[k] / (seen || 1); out.data[i + k] = m + (done[i + k] - m) * CONTRAST; }
    out.data[i + 3] = done[i + 3];
  }
  c.width = W;
  c.height = H;
  g.putImageData(out, 0, 0);
  flats.set(img, c);
  return c;
}

/** Texture for one tile variant, optionally hue-rotated; `repeatY` tiles it up a tall wall face. */
export function tileTexture(key: string, variant: number, hue = 0, repeatY = 1): THREE.Texture | null {
  const imgs = dungeonTile(key);
  if (!imgs.length) return null;
  const v = Math.min(variant, imgs.length - 1);
  const ck = `${key}:${v}:${hue}:${repeatY}`;
  const hit = texCache.get(ck);
  if (hit) return hit;
  const img = flat(imgs[v]);
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d")!;
  if (hue) g.filter = `hue-rotate(${hue}deg)`;
  g.drawImage(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, repeatY);
  texCache.set(ck, t);
  return t;
}

/** Draw a tile variant into a 2D canvas (for the big floor texture). */
export function drawTile(g: CanvasRenderingContext2D, key: string, h: number, x: number, y: number, size: number, hue = 0): boolean {
  const imgs = dungeonTile(key);
  if (!imgs.length) return false;
  const img = flat(imgs[pickVariant(imgs.length, h)]);
  if (hue) g.filter = `hue-rotate(${hue}deg)`;
  g.drawImage(img, x, y, size, size);
  if (hue) g.filter = "none";
  return true;
}
