import * as THREE from "three";

/** Deterministic hash noise for procedural textures. */
function hash(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function toTex(c: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function shade(base: number, f: number): string {
  const r = Math.max(0, Math.min(255, ((base >> 16) & 255) * f));
  const g = Math.max(0, Math.min(255, ((base >> 8) & 255) * f));
  const b = Math.max(0, Math.min(255, (base & 255) * f));
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

const cache = new Map<string, THREE.Texture>();

export type WallStyle = "rock" | "stone" | "metal" | "crystal" | "permarock" | "slime" | "clear";

export function wallTexture(style: WallStyle, colour: number): THREE.Texture {
  const key = `${style}:${colour}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = shade(colour, 1);
  ctx.fillRect(0, 0, S, S);
  if (style === "stone" || style === "permarock") {
    const rows = 6;
    const bh = S / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (S / 6);
      for (let i = -1; i < 4; i++) {
        const x = i * (S / 3) + off;
        const f = 0.75 + hash(i, r, 7) * 0.4;
        ctx.fillStyle = shade(colour, f * (style === "permarock" ? 0.7 : 1));
        ctx.fillRect(x + 2, r * bh + 2, S / 3 - 4, bh - 4);
      }
    }
  } else if (style === "metal") {
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = shade(colour, 0.7);
      ctx.fillRect(0, y, S, 3);
      for (let x = 8; x < S; x += 32) {
        ctx.fillStyle = shade(colour, 1.3);
        ctx.beginPath();
        ctx.arc(x, y + 10, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (style === "crystal" || style === "clear") {
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = shade(colour, 0.7 + hash(i, 1, 3) * 0.8);
      ctx.beginPath();
      const x = hash(i, 2, 3) * S, y = hash(i, 3, 3) * S;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 20 * hash(i, 4, 3) + 6, y + 30 * hash(i, 5, 3));
      ctx.lineTo(x - 10, y + 25);
      ctx.fill();
    }
  } else {
    // rock / slime: smooth multi-octave value noise
    const img = ctx.createImageData(S, S);
    const vnoise = (x: number, y: number, cell: number, seed: number) => {
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
      const fx = x / cell - gx, fy = y / cell - gy;
      const n = S / cell;
      const h = (a: number, b: number) => hash(((a % n) + n) % n, ((b % n) + n) % n, seed);
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const top = h(gx, gy) * (1 - sx) + h(gx + 1, gy) * sx;
      const bot = h(gx, gy + 1) * (1 - sx) + h(gx + 1, gy + 1) * sx;
      return top * (1 - sy) + bot * sy;
    };
    const r0 = (colour >> 16) & 255, g0 = (colour >> 8) & 255, b0 = colour & 255;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = vnoise(x, y, 32, 1) * 0.5 + vnoise(x, y, 16, 2) * 0.3 + vnoise(x, y, 4, 3) * 0.2;
      const f = 0.62 + n * 0.62;
      const i = (y * S + x) * 4;
      img.data[i] = Math.min(255, r0 * f);
      img.data[i + 1] = Math.min(255, g0 * f);
      img.data[i + 2] = Math.min(255, b0 * f);
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    if (style === "slime") {
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = "rgba(90,255,90,0.35)";
        const x = hash(i, 9, 1) * S;
        ctx.fillRect(x, 0, 3 + hash(i, 8, 1) * 4, S * (0.3 + hash(i, 7, 1) * 0.7));
      }
    }
  }
  const t = toTex(c);
  cache.set(key, t);
  return t;
}

export function noiseTexture(colour: number, scale = 1, key = "noise"): THREE.Texture {
  const k = `${key}:${colour}:${scale}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const S = 64;
  const [c, ctx] = makeCanvas(S, S);
  for (let y = 0; y < S; y += 2) for (let x = 0; x < S; x += 2) {
    ctx.fillStyle = shade(colour, 0.75 + hash(x, y, 3) * 0.5);
    ctx.fillRect(x, y, 2, 2);
  }
  const t = toTex(c, scale);
  cache.set(k, t);
  return t;
}

/** Text sprite (glyphs, labels). */
export function textSprite(text: string, colour: string, size = 64, bg?: string): THREE.Sprite {
  const [c, ctx] = makeCanvas(size * Math.max(1, text.length * 0.6), size);
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.font = `bold ${Math.floor(size * 0.8)}px "DejaVu Sans Mono", Consolas, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = size / 10;
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.strokeText(text, c.width / 2, size / 2 + 2);
  ctx.fillStyle = colour;
  ctx.fillText(text, c.width / 2, size / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true });
  const s = new THREE.Sprite(mat);
  s.scale.set((c.width / c.height) * 0.4, 0.4, 1);
  return s;
}

export function cssColour(hex: number): string {
  return `#${hex.toString(16).padStart(6, "0")}`;
}
