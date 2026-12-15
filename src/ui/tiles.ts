// Crawl item icons and paper-doll layers (public domain RLTiles, see public/tiles/).
import { picture } from "../files";
import type { Item } from "../game/items";
import { ID } from "../game/items";
import { KEY_COLOURS } from "../game/keys";
import type { Player } from "../game/player";

interface TileData {
  items: Record<string, string>;
  generic: Record<string, string>;
  doll: Record<string, { part: string; path: string }>;
  base: Record<string, string>;
  appear: Record<string, Record<string, string>>;
  spells?: Record<string, string>;
  abilities?: Record<string, string>;
  dngn?: Record<string, string[]>;
}

let T: TileData | null = null;

/** Icons of spells that aren't Crawl's (data.ts). Pick Lock's is drawn by tools/icon_pick_lock.py. */
export const OWN_SPELL_ICONS: Record<string, string> = { SPELL_PICK_LOCK: "gui/gui_spells_forgecraft_pick_lock.png" };

export async function loadTiles(): Promise<void> {
  try {
    const r = await fetch("./data/tiles.json");
    if (r.ok) T = await r.json();
  } catch {
    T = null;
  }
  if (T?.spells) T.spells = { ...OWN_SPELL_ICONS, ...T.spells };
  // Warm the cache so the doll draws immediately the first time the inventory opens.
  if (T) for (const p of [...Object.values(T.base), ...Object.values(T.doll).map((d) => d.path)]) void img(url(p));
}

const url = (p: string) => picture(`tiles/${p}`);
/** A picture of the tiles, by its path under tiles/. */
export const tileUrl = url;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Pick an appearance tile whose name occurs in `desc`, else a stable hashed one. */
function appearance(kind: string, desc: string): string | undefined {
  const set = T?.appear[kind];
  if (!set) return undefined;
  const names = Object.keys(set).sort((a, b) => b.length - a.length);
  const d = desc.toLowerCase();
  const hit = names.find((n) => d.includes(n) || (n === "silver" && d.includes("silvery")) || (n === "wood" && d.includes("wooden")));
  return set[hit ?? names[hash(desc) % names.length]];
}

/** Image layers (bottom to top) for an item icon; empty if no tile is known. */
export function itemIcon(item: Item, forceKnown = false): string[] {
  if (item.cls === "key") return [keyIcon(item.sub)];
  if (!T) return [];
  const known = forceKnown || (ID ? ID.isKnown(item) : true);
  const app = ID?.appearance.get(item.sub) ?? item.sub;
  // Something called otherwise has its own picture, where there is one (the Forgewright's hammer).
  const ov = item.title === "hammer" ? "item/item_weapon_hammer1.png" : T.items[item.sub];
  const layers: (string | undefined)[] = [];
  switch (item.cls) {
    case "potion":
      layers.push(appearance("potion", app) ?? T.generic.potion, known ? ov : undefined);
      break;
    case "scroll":
      layers.push(appearance("scroll", app) ?? T.generic.scroll, known ? ov : undefined);
      break;
    case "wand":
      layers.push(appearance("wand", app) ?? T.generic.wand, known ? ov : undefined);
      break;
    case "jewellery": {
      const amulet = item.sub.startsWith("AMU_");
      layers.push(appearance(amulet ? "amulet" : "ring", app) ?? T.generic[amulet ? "amulet" : "ring"], known ? ov : undefined);
      break;
    }
    case "staff":
      layers.push(appearance("staff", item.sub) ?? T.generic.staff, ov);
      break;
    case "book":
      if (item.sub === "BOOK_PARCHMENT") layers.push(T.generic.parchment);
      else if (item.sub === "BOOK_MANUAL") layers.push(T.generic.manual);
      else layers.push(appearance("book", item.sub) ?? T.generic.book);
      break;
    case "gold": case "rune": case "orb": case "gem":
      layers.push(T.generic[item.cls]);
      break;
    default:
      layers.push(ov);
  }
  return layers.filter((x): x is string => !!x).map(url);
}

const keyIcons = new Map<string, string>();
/**
 * Crawl has no keys, so they are drawn here, in its manner: 32 pixels, outlined, lit from the top left. A big old key across
 * the tile, its bow at the bottom left with knobs round its back, and a toothed bit at the top right.
 */
function keyIcon(sub: string): string {
  const hit = keyIcons.get(sub);
  if (hit) return hit;
  const S = 32, c = KEY_COLOURS[sub] ?? 0xe8b84a, iron = sub === "KEY_IRON", base = iron ? 0x56566a : c;
  const rgb = (x: number): [number, number, number] => [x >> 16, (x >> 8) & 255, x & 255];
  const mixc = (a: number, b: number, t: number): [number, number, number] => { const p = rgb(a), q = rgb(b); return [0, 1, 2].map((i) => Math.round(p[i] + (q[i] - p[i]) * t)) as [number, number, number]; };
  const teeth = [7.5, 4.5, 6.8, 3.8, 6];
  const inKey = (px: number, py: number): boolean => {
    const dx = px - 16.5, dy = py - 15.5, u = (dx - dy) / Math.SQRT2, v = (dx + dy) / Math.SQRT2;
    const bu = u + 11.5, r = Math.hypot(bu, v);
    if (r < 7.6 && r > 4.4) return true;
    if (r < 1.9) return true;
    for (const t of [Math.PI, Math.PI - 0.95, Math.PI + 0.95]) if (Math.hypot(bu - Math.cos(t) * 8.6, v - Math.sin(t) * 8.6) < 2) return true;
    if (Math.abs(u + 2.8) < 1.3 && Math.abs(v) < 2.9) return true;
    if (u > -4.5 && u < 14 && Math.abs(v) < 1.45) return true;
    if (u > 12.6 && u < 15 && Math.abs(v) < 2.1) return true;
    if (u > 6 && u < 12.5 && v > 0) { const i = Math.min(4, Math.floor((u - 6) / 1.3)); return v < teeth[i]; }
    return false;
  };
  const inside: boolean[] = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let n = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (inKey(x + (i + 0.5) / 4, y + (j + 0.5) / 4)) n++;
    inside.push(n >= 8);
  }
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < S && y < S && inside[y * S + x];
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const ctx = cv.getContext("2d")!, img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let col: [number, number, number] | undefined;
    if (at(x, y)) {
      const lit = !at(x - 1, y) || !at(x, y - 1) || !at(x - 1, y - 1), dim = !at(x + 1, y) || !at(x, y + 1) || !at(x + 1, y + 1);
      col = lit && !dim ? mixc(base, 0xffffff, iron ? 0.4 : 0.45) : dim && !lit ? mixc(base, 0x000000, 0.45) : mixc(base, (x + y) < 30 ? 0xffffff : 0x000000, Math.abs(x + y - 30) / 120);
    } else if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) col = mixc(base, 0x000000, 0.85);
    if (!col) continue;
    img.data.set([...col, 255], (y * S + x) * 4);
  }
  ctx.putImageData(img, 0, 0);
  // A glint on the bow.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(4, 19, 1, 1);
  const url = cv.toDataURL();
  keyIcons.set(sub, url);
  return url;
}

/** Paper-doll layers for the player, bottom to top (Crawl's drawing order). */
export function dollLayers(p: Player): string[] {
  if (!T) return [];
  const out: string[] = [];
  const base = T.base[p.species.id] ?? T.base.SP_HUMAN;
  if (base) out.push(base);
  const e = p.equip;
  const layer = (sub: string | undefined) => (sub ? T!.doll[sub]?.path : undefined);
  const order: (string | undefined)[] = [
    layer(e.cloak?.sub),
    layer(e.boots?.sub),
    layer(e.body?.sub),
    e.gloves ? layer("ARM_GLOVES") : undefined,
    e.weapon ? (e.weapon.cls === "staff" ? layer("__staff") : layer(e.weapon.sub)) : undefined,
    layer(e.offhand?.sub),
    layer(e.helmet?.sub),
  ];
  for (const l of order) if (l) out.push(l);
  return out.map(url);
}

const imgCache = new Map<string, HTMLImageElement>();
function img(src: string): Promise<HTMLImageElement> {
  const hit = imgCache.get(src);
  if (hit?.complete) return Promise.resolve(hit);
  return new Promise((res) => {
    const i = hit ?? new Image();
    if (!hit) {
      i.src = src;
      imgCache.set(src, i);
    }
    if (i.complete) res(i);
    else {
      i.addEventListener("load", () => res(i), { once: true });
      i.addEventListener("error", () => res(i), { once: true });
    }
  });
}

/** Draw the paper doll (32x32 tiles, scaled with nearest-neighbour) into a canvas. */
export async function drawDoll(canvas: HTMLCanvasElement, p: Player): Promise<void> {
  const layers = await Promise.all(dollLayers(p).map(img));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // soft floor shadow
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.ellipse(canvas.width / 2, canvas.height * 0.92, canvas.width * 0.28, canvas.height * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const l of layers) if (l.naturalWidth) ctx.drawImage(l, 0, 0, l.naturalWidth, l.naturalHeight, 0, 0, canvas.width, canvas.height);
}

export function tilesLoaded(): boolean {
  return T !== null;
}

export function spellIcon(id: string): string | undefined {
  const p = T?.spells?.[id];
  return p ? url(p) : undefined;
}

export function abilityIcon(key: string): string | undefined {
  const p = T?.abilities?.[key];
  return p ? url(p) : undefined;
}

const dngnImgs = new Map<string, HTMLImageElement[]>();

/** Preload Crawl's wall/floor/liquid tiles so levels can be painted synchronously. */
export async function loadDungeonTiles(): Promise<void> {
  if (!T?.dngn) return;
  await Promise.all(Object.entries(T.dngn).map(async ([k, paths]) => {
    const imgs = await Promise.all(paths.map((p) => img(url(p))));
    dngnImgs.set(k, imgs.filter((i) => i.naturalWidth > 0));
  }));
}

/** Loaded variants of a dungeon tile (e.g. "WALL_NORMAL"); empty if unavailable. */
export function dungeonTile(key: string): HTMLImageElement[] {
  return dngnImgs.get(key) ?? [];
}
