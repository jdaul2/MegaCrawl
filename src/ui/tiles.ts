// Crawl item icons and paper-doll layers (public domain RLTiles, see public/tiles/).
import { picture } from "../files";
import type { Item } from "../game/items";
import { ID } from "../game/items";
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

export async function loadTiles(): Promise<void> {
  try {
    const r = await fetch("./data/tiles.json");
    if (r.ok) T = await r.json();
  } catch {
    T = null;
  }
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
