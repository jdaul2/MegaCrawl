// Artefact weapons: what each one looks like. Crawl's fixed artefacts have designs of their own; random artefacts get one put
// together from their name, brand and properties, always the same for the same item. weapons.ts builds the plain part
// (haft, grip, hand) and calls `forgeHead` and `adorn` for the rest; vfx.ts draws the auras.
import * as THREE from "three";
import type { Item } from "../game/items";

export type Aura = "fire" | "frost" | "spark" | "venom" | "acid" | "blood" | "shadow" | "holy" | "rune" | "song" | "leaves" | "warp" | "chaos" | "water" | "wind" | "petals" | "toxic" | "dust" | "gold" | "stars" | "soul";
type Extra = "gem" | "wings" | "skull" | "runes" | "shards" | "halo" | "eye" | "spikes" | "vines" | "chains" | "flames" | "ribbon" | "teeth" | "crystals";
export type Head = "plain" | "wave" | "leaf" | "serrated" | "katana" | "cleaver" | "crystal" | "twin" | "triple" | "cutlass" | "needle" | "fang"
  | "bearded" | "crescent" | "double" | "jagged" | "flanged" | "star" | "bone" | "orb" | "sun" | "hammer" | "gear" | "knot"
  | "glaive" | "scythe" | "trident" | "spear" | "lance" | "moons" | "gnarled" | "lash";

export interface Design {
  /** Colours: the metal, the haft or grip, and the light. */
  metal: number;
  haft: number;
  glow: number;
  head: Head;
  extras: Extra[];
  aura: Aura;
  /** How much larger than life. */
  size?: number;
}

const d = (metal: number, haft: number, glow: number, head: Head, aura: Aura, extras: Extra[], size = 1.08): Design => ({ metal, haft, glow, head, aura, extras, size });

/** Crawl's own artefacts, by name. */
export const UNRANDS: Record<string, Design> = {
  "Singing Sword": d(0xf0d080, 0x7a1c30, 0xffd860, "twin", "song", ["wings", "gem"]),
  "Wrath of Trog": d(0x8a1414, 0x2a0a08, 0xff2010, "double", "blood", ["spikes", "skull", "chains"], 1.2),
  "mace of Variability": d(0xb0a0d0, 0x40305c, 0xff50ff, "star", "chaos", ["shards", "gem"]),
  "glaive of Prune": d(0x8a4aa0, 0x3a1a44, 0xc060e0, "glaive", "frost", ["gem", "ribbon"]),
  "staff of Olgreb": d(0x6ab040, 0x2c4a1c, 0x60ff30, "gnarled", "venom", ["eye", "vines"]),
  "Vampire's Tooth": d(0xeee4cc, 0x4a0810, 0xd00020, "fang", "blood", ["gem", "wings"]),
  "scythe of Curses": d(0x3a3844, 0x18141c, 0x9040d0, "scythe", "shadow", ["skull", "chains"], 1.12),
  "sceptre of Torment": d(0xd8b040, 0x3a1008, 0xff5020, "orb", "shadow", ["halo", "spikes"]),
  'eveningstar "Brilliance"': d(0xf4ecd0, 0x8a7a50, 0xffe890, "star", "stars", ["halo", "gem"]),
  'demon blade "Leech"': d(0x2a1016, 0x180608, 0xc01028, "serrated", "blood", ["teeth", "eye"]),
  'scythe "Finisher"': d(0x20242c, 0x0c0e12, 0xd8e0ff, "scythe", "wind", ["runes"], 1.12),
  'greatsling "Punk"': d(0x90c030, 0x3a5018, 0xb0ff30, "plain", "acid", ["spikes"]),
  'longbow "Zephyr"': d(0xe8d890, 0xd8c070, 0xc0f0ff, "plain", "wind", ["wings", "gem"]),
  'giant club "Skullcrusher"': d(0xd8ccb0, 0x4a3018, 0xffb060, "bone", "dust", ["skull", "spikes"], 1.25),
  "glaive of the Guard": d(0xb8ccec, 0x28406c, 0x90c0ff, "glaive", "spark", ["wings", "runes"]),
  "zealot's sword": d(0xfff4d8, 0xb89040, 0xffe890, "leaf", "holy", ["wings", "halo"]),
  'arbalest "Damnation"': d(0x4a1810, 0x200a08, 0xff5010, "plain", "fire", ["spikes", "skull"]),
  "sword of the Dread Knight": d(0x2c3448, 0x10131c, 0x4070ff, "wave", "soul", ["skull", "runes"], 1.15),
  'morningstar "Eos"': d(0xffc890, 0x8a5070, 0xffa0c0, "sun", "spark", ["halo", "gem"]),
  "trident of the Octopus King": d(0x50b0a8, 0x284a5c, 0x40e0d0, "trident", "water", ["vines", "eye"]),
  'mithril axe "Arga"': d(0xe8f4ff, 0xc8b070, 0xd0f0ff, "crescent", "stars", ["wings", "runes"]),
  "Elemental Staff": d(0x707880, 0x38342e, 0xffffff, "gnarled", "chaos", ["shards", "crystals"]),
  'heavy crossbow "Sniper"': d(0x24282c, 0x14171a, 0xff3030, "plain", "shadow", ["eye"]),
  'lance "Wyrmbane"': d(0x70c890, 0x28503c, 0x80ffb0, "lance", "gold", ["teeth", "wings"], 1.12),
  "Spriggan's Knife": d(0xb8f0d8, 0x4c7a34, 0x90ffd0, "leaf", "leaves", ["vines", "gem"]),
  "plutonium sword": d(0x607858, 0x2c3428, 0x70ff40, "triple", "toxic", ["crystals"], 1.1),
  'great mace "Undeadhunter"': d(0xd8dce4, 0x5a4a38, 0xfff0c0, "hammer", "holy", ["runes", "chains"], 1.12),
  'whip "Snakebite"': d(0x5a8a34, 0x24381a, 0x80ff40, "lash", "venom", ["teeth", "eye"]),
  "captain's cutlass": d(0xd8dce8, 0xb88a30, 0x80c8ff, "cutlass", "water", ["gem", "ribbon"]),
  "storm bow": d(0x3c5a94, 0x283c64, 0x90c0ff, "plain", "spark", ["shards", "runes"]),
  "obsidian axe": d(0x18141e, 0x2c1c30, 0xa030ff, "jagged", "shadow", ["shards", "eye"], 1.12),
  "autumn katana": d(0xe8ecf0, 0x8a2818, 0xff8030, "katana", "petals", ["ribbon"]),
  'shillelagh "Devastator"': d(0xd8c8a0, 0x9a7a48, 0xffffc0, "knot", "dust", ["vines", "crystals"], 1.15),
  "dark maul": d(0x1c1a20, 0x100e12, 0x7040a0, "hammer", "shadow", ["runes", "spikes"], 1.2),
  "arc blade": d(0xc0dcff, 0x24304c, 0x90d0ff, "needle", "spark", ["shards"]),
  'demon whip "Spellbinder"': d(0x6040c0, 0x20143c, 0xa070ff, "lash", "rune", ["gem", "runes"]),
  "lajatang of Order": d(0xe4e8f0, 0x8c94a4, 0xf0f8ff, "moons", "stars", ["runes", "halo"]),
  'great mace "Firestarter"': d(0x5a2414, 0x2a120a, 0xff5a10, "flanged", "fire", ["flames", "crystals"], 1.12),
  "Majin-Bo": d(0x5a1c50, 0x241028, 0xff40c0, "gnarled", "soul", ["eye", "wings"]),
  'pair of quick blades "Gyre" and "Gimble"': d(0xa0e8d8, 0x40306c, 0x80ffe0, "twin", "rune", ["gem"]),
  'frozen axe "Frostbite"': d(0xa8dcff, 0x406080, 0x80d0ff, "jagged", "frost", ["crystals", "shards"], 1.15),
  "Maxwell's thermic engine": d(0xb07840, 0x4c3420, 0xff7030, "twin", "fire", ["crystals", "runes"]),
  'demon trident "Rift"': d(0x50308c, 0x1c1030, 0xb060ff, "trident", "warp", ["shards", "halo"]),
  "woodcutter's axe": d(0xb0b4b8, 0x8a5a2c, 0xc8ff90, "bearded", "leaves", ["vines"], 1.15),
  "Throatcutter": d(0x8c1c20, 0x1c0c0c, 0xff3030, "cleaver", "blood", ["teeth"]),
  "staff of the Meek": d(0xf4f0e8, 0xd8d0c0, 0xffffff, "gnarled", "holy", ["ribbon", "halo"]),
  'trishula "Condemnation"': d(0xfff0c0, 0xc89840, 0xfff0a0, "trident", "holy", ["halo", "runes"]),
  "Lochaber axe": d(0x8c949c, 0x3c3028, 0xa0b0c0, "glaive", "dust", ["chains", "teeth"], 1.12),
  "Force Lance": d(0x98a8e0, 0x3c4878, 0xa0b0ff, "lance", "warp", ["halo", "runes"], 1.12),
  "consecrated labrys": d(0xfff0c8, 0xd0a850, 0xffe890, "double", "holy", ["wings", "gem"], 1.15),
  'hand cannon "Mule"': d(0x8a2c34, 0x3c1418, 0xff6040, "plain", "fire", ["skull", "spikes"]),
};

interface Theme { metal: number[]; haft: number[]; glow: number; aura: Aura; extras: Extra[]; heads: Head[] }
const THEMES: Record<string, Theme> = {
  fire: { metal: [0x7a2c18, 0xc06030], haft: [0x2a1008], glow: 0xff5a18, aura: "fire", extras: ["flames", "crystals", "spikes"], heads: ["wave", "serrated"] },
  frost: { metal: [0xa8d8f0, 0xd8f0ff], haft: [0x35506c], glow: 0x80d0ff, aura: "frost", extras: ["crystals", "shards", "gem"], heads: ["crystal", "jagged"] },
  storm: { metal: [0x8098c8, 0xb8cce8], haft: [0x202c4c], glow: 0xa0ccff, aura: "spark", extras: ["shards", "wings", "runes"], heads: ["needle", "crystal"] },
  venom: { metal: [0x5c8a3c, 0x88a860], haft: [0x243418], glow: 0x70ff40, aura: "venom", extras: ["teeth", "vines", "eye"], heads: ["serrated", "fang"] },
  blood: { metal: [0x7c1420, 0x4c1018], haft: [0x18080a], glow: 0xe01030, aura: "blood", extras: ["teeth", "skull", "chains"], heads: ["serrated", "cleaver"] },
  death: { metal: [0x3c3848, 0x5c5468], haft: [0x15121a], glow: 0xa050e0, aura: "shadow", extras: ["skull", "chains", "eye"], heads: ["wave", "serrated"] },
  holy: { metal: [0xfff4d8, 0xf0dca0], haft: [0xa88038], glow: 0xfff0a0, aura: "holy", extras: ["wings", "halo", "gem"], heads: ["leaf", "plain"] },
  gold: { metal: [0xe0b850, 0xf0d488], haft: [0x5c2030, 0x24345c], glow: 0xffd060, aura: "gold", extras: ["gem", "wings", "runes"], heads: ["leaf", "wave"] },
  wyrm: { metal: [0x5c9a70, 0xb08050], haft: [0x2c3a24], glow: 0xffa040, aura: "gold", extras: ["teeth", "wings", "spikes"], heads: ["serrated", "cleaver"] },
  abyss: { metal: [0x4a3080, 0x301c54], haft: [0x140c24], glow: 0xc060ff, aura: "warp", extras: ["shards", "eye", "halo"], heads: ["crystal", "wave"] },
  stars: { metal: [0xc0c8e8, 0x8890c0], haft: [0x1c2044], glow: 0xd0d8ff, aura: "stars", extras: ["halo", "shards", "gem"], heads: ["leaf", "katana"] },
  bone: { metal: [0xe0d4b4, 0xc8b890], haft: [0x4a3c28], glow: 0x80ffc0, aura: "soul", extras: ["skull", "teeth", "spikes"], heads: ["fang", "serrated"] },
  ash: { metal: [0x585450, 0x787068], haft: [0x241c18], glow: 0xff9050, aura: "dust", extras: ["runes", "chains", "crystals"], heads: ["cleaver", "plain"] },
};
const BY_BRAND: Record<string, string> = {
  FLAMING: "fire", FREEZING: "frost", ELECTROCUTION: "storm", VENOM: "venom", ACID: "venom", VAMPIRISM: "blood", DRAINING: "death", PAIN: "death",
  REAPING: "death", HOLY_WRATH: "holy", DISTORTION: "abyss", CHAOS: "abyss", ANTIMAGIC: "stars", PROTECTION: "stars", SPECTRAL: "bone", SPEED: "storm", HEAVY: "ash",
};
const BY_NAME: [RegExp, string][] = [
  [/Frost/, "frost"], [/Flame|Dawn/, "fire"], [/Storm/, "storm"], [/Wyrm/, "wyrm"], [/Serpent/, "venom"], [/Doom|Shadow|Fallen|Dusk/, "death"], [/Ruin|Iron|Ash/, "ash"],
  [/Eclipse/, "stars"], [/Glory/, "gold"], [/Abyss/, "abyss"], [/Sorrow/, "blood"], [/Bones/, "bone"],
];

const known = new Map<string, Design>();

/** The design of an artefact weapon; none for ordinary ones. */
export function designOf(w: Item | undefined): Design | undefined {
  if (!w?.art || w.cls !== "weapon") return undefined;
  const own = UNRANDS[w.art.name];
  if (own) return own;
  const key = `${w.uid}:${w.sub}:${w.brand ?? ""}:${w.art.name}`;
  let r = known.get(key);
  if (r) return r;
  let seed = 7;
  for (const ch of key) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return seed / 4294967296; };
  const any = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  const t = THEMES[BY_BRAND[(w.brand ?? "").replace("SPWPN_", "")] ?? BY_NAME.find(([re]) => re.test(w.art!.name))?.[1] ?? "gold"];
  const first = any(t.extras), rest = t.extras.filter((e) => e !== first);
  r = { metal: any(t.metal), haft: any(t.haft), glow: t.glow, aura: t.aura, head: any(t.heads), extras: rnd() < 0.7 ? [first, any(rest)] : [first], size: 1.04 + rnd() * 0.1 };
  // What it does for you shows too.
  const p = w.art.props;
  if ((p.INT ?? 0) > 0 || (p.MP ?? 0) > 0) r.extras.push("runes");
  if ((p.SLAY ?? 0) > 0 || (p.STR ?? 0) > 0) r.extras.push("spikes");
  if ((p.SEEINV ?? 0) > 0) r.extras.push("eye");
  r.extras = [...new Set(r.extras)].slice(0, 3);
  known.set(key, r);
  return r;
}

// ---------------------------------------------------------------- shapes
export type P2 = [number, number];

/** A flat plate with bevelled edges from an outline of [along the weapon, outwards] points; outwards is +x, or -y for axes. */
export function plate(outline: P2[], thick: number, down = false, bevel = 0.008): THREE.BufferGeometry {
  const s = new THREE.Shape(outline.map(([a, o]) => new THREE.Vector2(o, a)));
  const b = Math.min(bevel, thick * 0.9), g = new THREE.ExtrudeGeometry(s, { depth: thick * 0.3, bevelEnabled: true, bevelSize: b, bevelOffset: -b, bevelThickness: thick * 0.35, bevelSegments: 1 });
  g.translate(0, 0, -thick * 0.15).rotateX(-Math.PI / 2);
  if (down) g.rotateZ(-Math.PI / 2);
  return g;
}

/** Both sides of a blade from the half outline on one side. */
export const mirror = (half: P2[]): P2[] => [...half, ...half.slice().reverse().map(([a, o]) => [a, -o] as P2)];
export const steps = (n: number, f: (k: number) => P2): P2[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));

/**
 * A forged blade along -z from such an outline: sharp edges, a bevel behind them and a shallow hollow down the middle, `t` thick
 * to each side. The outline goes up one side to the point and back down the other.
 */
export function ground(outline: P2[], t: number): THREE.BufferGeometry {
  let top = 0;
  outline.forEach(([a], i) => { if (a > outline[top][0]) top = i; });
  const up = outline.slice(0, top + 1), dn = outline.slice(top).reverse();
  const at = (c: P2[], a: number) => {
    if (a <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) if (a <= c[i][0]) { const [a0, o0] = c[i - 1], [a1, o1] = c[i]; return a1 === a0 ? o1 : o0 + ((o1 - o0) * (a - a0)) / (a1 - a0); }
    return c[c.length - 1][1];
  };
  const along = [...new Set(outline.map(([a]) => a))].sort((a, b) => a - b), end = along[along.length - 1];
  const rows = along.map((a) => {
    const p = at(up, a), q = at(dn, a), l = Math.min(p, q), r = Math.max(p, q), w = r - l, k = Math.min(1, w / (t * 2.2)) * (a === end ? 0 : 1);
    return [[l, 0], [l + w * 0.32, t * k], [l + w * 0.5, t * 0.72 * k], [r - w * 0.32, t * k], [r, 0]].map(([x, y]) => [x, y, -a]);
  });
  const out: number[] = [], tri = (...p: number[][]) => { for (const v of p) out.push(...v); }, flip = (v: number[]) => [v[0], -v[1], v[2]];
  for (let i = 1; i < rows.length; i++) for (let j = 1; j < 5; j++) {
    const a = rows[i - 1][j - 1], b = rows[i - 1][j], c = rows[i][j], d = rows[i][j - 1];
    tri(a, b, c, a, c, d, flip(a), flip(c), flip(b), flip(a), flip(d), flip(c));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

/** Outlines of sword blades, from the guard (0) to the tip (L), about w to each side. */
export function bladeOutline(head: Head, L: number, w: number): P2[] {
  switch (head) {
    case "wave": return mirror([...steps(18, (k) => [k * L * 0.88, w * (0.95 + 0.28 * Math.sin(k * 26)) * (1 - k * 0.25)]), [L, 0.001]]);
    case "leaf": return mirror([...steps(12, (k) => [k * L * 0.96, w * (0.6 + 0.75 * Math.sin(Math.PI * Math.min(1, k * 0.86 + 0.14)) ** 1.5) * (k > 0.85 ? (1.02 - k) * 6 : 1)]), [L, 0.001]]);
    case "serrated": return mirror([...steps(16, (k) => [k * L * 0.86, w * (1.05 - k * 0.25) + (Math.round(k * 16) % 2 ? w * 0.42 : 0)]), [L, 0.001]]);
    case "crystal": return mirror([[0, w * 0.5], [L * 0.14, w * 1.25], [L * 0.3, w * 0.85], [L * 0.52, w * 1.3], [L * 0.68, w * 0.8], [L * 0.8, w * 0.95], [L * 1.04, 0.001]]);
    case "needle": return mirror([[0, w * 0.55], [L * 0.1, w * 0.45], [L * 0.9, w * 0.28], [L * 1.1, 0.001]]);
    case "katana": return [...steps(12, (k) => [k * L * 1.04, w * 0.55 - k * k * w * 1.7] as P2), [L * 1.16, -w * 2.5], ...steps(12, (k) => [(1 - k) * L * 1.06, -w * 0.55 - (1 - k) ** 2 * w * 1.7] as P2)];
    case "cutlass": return [...steps(12, (k) => [k * L * 0.94, w * (0.8 - 1.5 * k * k + 0.9 * Math.sin(k * 3.1))] as P2), [L * 1.04, -w * 2.5], ...steps(10, (k) => [(1 - k) * L * 0.9, -w * 0.8 - (1 - k) ** 2 * w * 1.6] as P2)];
    case "cleaver": return [[0, w * 0.8], [L * 0.16, w * 1.9], [L * 0.75, w * 2.2], [L * 0.94, w * 1.3], [L, -w * 0.2], [L * 0.8, -w * 0.8], [0, -w * 0.7]];
    case "fang": return [...steps(12, (k) => [k * L * 1.02, w * (1.1 * (1 - k) + 1.6 * k * k)] as P2), ...steps(10, (k) => [(1 - k) * L * 0.98, -w * 1.1 * k + (1 - k) ** 2 * w * 1.45] as P2)];
    default: return mirror([[0, w], [L * 0.85, w * 0.85], [L, 0.001]]);
  }
}

/** Outlines of axe heads around the end of the haft: `along` runs towards the tip, 0 being the middle of the head. */
export function axeOutline(head: Head, r: number): P2[] {
  switch (head) {
    case "jagged": return [[-0.035, -0.01], [-r * 0.5, r * 0.45], [-r * 0.95, r * 0.8], [-r * 0.5, r * 0.92], [-r * 0.35, r * 1.22], [-r * 0.05, r * 1.02], [r * 0.3, r * 1.3], [r * 0.42, r * 0.95], [r * 1.05, r * 0.85], [r * 0.45, r * 0.42], [0.035, -0.01]];
    case "bearded": return [[-0.03, -0.01], [-0.05, r * 0.35], [-r * 1.05, r * 0.72], [-r * 0.9, r * 0.98], ...steps(8, (k) => [-r * 0.75 + k * r * 1.3, r * (1 + 0.14 * Math.sin(k * Math.PI))] as P2), [r * 0.7, r * 0.85], [r * 0.3, r * 0.35], [0.035, -0.01]];
    default: {
      // A crescent: horns above and below, drawn in towards the haft.
      const a = 1.12, out = r * 0.36, R0 = r * 0.78;
      return [[-0.03, -0.01], [-r * 0.22, r * 0.4], ...steps(14, (k) => { const t = -a + 2 * a * k; return [Math.sin(t) * R0 * 1.18, out + Math.cos(t) * R0] as P2; }), [r * 0.22, r * 0.4], [0.03, -0.01]];
    }
  }
}

export interface Mats { metal: THREE.MeshStandardMaterial; wood: THREE.Material; glow: THREE.MeshStandardMaterial; dark: THREE.Material }
/** Where the ornaments go, all along -z from the grip: the guard or neck, and the middle, length and half width of the head. */
export interface Anchors { neck: number; mid: number; len: number; wide: number }

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

/** Builds an artefact's head onto a haft or hilt that runs along -z and ends at `end` (swords: the guard). */
export function forgeHead(kind: "sword" | "axe" | "mace" | "pole", o: THREE.Object3D, m: Mats, D: Design, end: number, L: number): Anchors {
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number] = [0, 0, 0], r?: [number, number, number]) => {
    const x = new THREE.Mesh(g, mat);
    x.position.set(...p);
    if (r) x.rotation.set(...r);
    o.add(x);
    return x;
  };
  let head = D.head;
  if (kind === "sword") {
    const w = head === "twin" ? 0.019 : 0.028;
    if (head === "twin" || head === "triple") {
      const xs = head === "twin" ? [-0.032, 0.032] : [-0.05, 0, 0.05];
      for (const x of xs) put(ground(bladeOutline(x ? "leaf" : "plain", L * (x ? 0.94 : 1.1), 0.02), 0.008), m.metal, [x, 0, -end]);
      put(box(0.15, 0.02, 0.03), m.metal, [0, 0, -end - 0.005]);
      put(box(0.13, 0.016, 0.018), m.glow, [0, 0, -end - L * 0.42]);
      return { neck: end, mid: end + L * 0.5, len: L, wide: 0.07 };
    }
    put(ground(bladeOutline(head, L, w), 0.0095), m.metal, [0, 0, -end]);
    // A channel of light down the middle.
    if (head !== "needle") put(box(0.008, 0.019, L * 0.6), m.glow, [head === "katana" || head === "cutlass" ? -w * 0.3 : head === "fang" ? w * 0.45 : head === "cleaver" ? w * 0.4 : 0, 0, -end - L * 0.34]);
    return { neck: end, mid: end + L * 0.5, len: L, wide: w * 1.4 };
  }
  if (kind === "axe") {
    if (!["bearded", "crescent", "double", "jagged"].includes(head)) head = head === "crystal" || head === "serrated" ? "jagged" : head === "cleaver" || head === "fang" ? "bearded" : head === "leaf" || head === "wave" ? "double" : "crescent";
    const r = 0.2, z = -end + 0.07;
    put(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 8).rotateX(Math.PI / 2), m.dark, [0, 0, z]);
    put(plate(axeOutline(head, r), 0.03, true, 0.015), m.metal, [0, 0, z]);
    if (head === "double") put(plate(axeOutline("crescent", r), 0.03, true, 0.015).rotateZ(Math.PI), m.metal, [0, 0, z]);
    else put(new THREE.ConeGeometry(0.022, 0.11, 4), m.metal, [0, 0.07, z]);
    put(new THREE.ConeGeometry(0.02, 0.1, 5).rotateX(-Math.PI / 2), m.metal, [0, 0, -end - 0.04]);
    put(box(0.034, 0.07, 0.014), m.glow, [0, -0.07, z]);
    return { neck: end - 0.02, mid: end - 0.07, len: 0.18, wide: r };
  }
  if (kind === "mace") {
    if (head === "lash") {
      const pts = [[0, 0, 0.04], [0, -0.05, -0.12], [0.08, -0.16, -0.22], [0.16, -0.3, -0.14], [0.12, -0.44, 0.02], [0, -0.5, 0.06]].map(([x, y, z]) => new THREE.Vector3(x, y, -end + z));
      const curve = new THREE.CatmullRomCurve3(pts);
      put(new THREE.TubeGeometry(curve, 30, 0.013, 6), m.metal);
      // Barbs all the way down, and a hooked tip.
      for (let i = 1; i < 9; i++) put(new THREE.ConeGeometry(0.011, 0.045, 4), i % 2 ? m.glow : m.metal, curve.getPoint(i / 9).toArray() as [number, number, number], [i * 1.3, i * 0.9, i]);
      put(new THREE.ConeGeometry(0.022, 0.09, 4), m.glow, pts[5].toArray() as [number, number, number], [0, 0, 1.2]);
      return { neck: end - 0.06, mid: end + 0.05, len: 0.15, wide: 0.04 };
    }
    if (!["star", "bone", "orb", "sun", "hammer", "gear", "knot", "flanged"].includes(head)) head = head === "crystal" ? "star" : head === "cleaver" ? "hammer" : head === "fang" ? "bone" : head === "leaf" ? "sun" : "flanged";
    const z = -end - 0.04;
    if (head === "hammer") {
      put(box(0.1, 0.26, 0.12), m.metal, [0, 0, z]);
      for (const s of [-1, 1]) put(new THREE.CylinderGeometry(0.075, 0.06, 0.05, 6), m.metal, [0, s * 0.145, z]);
      put(box(0.106, 0.2, 0.02), m.glow, [0, 0, z]);
    } else if (head === "knot") {
      put(new THREE.DodecahedronGeometry(0.085, 0), m.wood, [0, 0, z], [0.4, 0.7, 0]);
      for (let i = 0; i < 5; i++) put(new THREE.DodecahedronGeometry(0.038, 0), i % 2 ? m.metal : m.wood, [Math.cos(i * 1.26) * 0.07, Math.sin(i * 1.26) * 0.07, z + (i % 3) * 0.03 - 0.03]);
    } else if (head === "bone") {
      for (const s of [-1, 1]) put(new THREE.SphereGeometry(0.075, 10, 8), m.metal, [s * 0.048, 0, z - 0.02]);
      put(new THREE.CylinderGeometry(0.04, 0.028, 0.16, 8).rotateX(-Math.PI / 2), m.metal, [0, 0, z + 0.07]);
    } else if (head === "orb") {
      put(new THREE.SphereGeometry(0.058, 14, 10), m.glow, [0, 0, z - 0.03]);
      for (let i = 0; i < 4; i++) put(new THREE.TorusGeometry(0.06, 0.009, 5, 14, Math.PI).rotateX(-Math.PI / 2).rotateZ((i * Math.PI) / 4), m.metal, [0, 0, z - 0.03]);
      put(new THREE.ConeGeometry(0.02, 0.1, 5).rotateX(-Math.PI / 2), m.metal, [0, 0, z - 0.13]);
    } else if (head === "sun") {
      put(new THREE.SphereGeometry(0.062, 12, 8), m.glow, [0, 0, z]);
      for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5, l = i % 2 ? 0.07 : 0.11; put(new THREE.ConeGeometry(0.018, l, 4), m.metal, [0, Math.cos(a) * (0.05 + l / 2), z + Math.sin(a) * (0.05 + l / 2)], [a, 0, 0]); }
      put(new THREE.TorusGeometry(0.062, 0.012, 6, 20).rotateY(Math.PI / 2), m.metal, [0, 0, z]);
    } else if (head === "gear" || head === "flanged") {
      put(new THREE.CylinderGeometry(0.04, 0.04, 0.17, 8).rotateX(Math.PI / 2), m.glow, [0, 0, z]);
      for (let i = 0; i < 7; i++) put(plate([[-0.08, 0.03], [-0.045, 0.1], [0.02, 0.115], [0.075, 0.07], [0.1, 0.03]], 0.014, true).rotateZ((i * Math.PI * 2) / 7), m.metal, [0, 0, z]);
      put(new THREE.ConeGeometry(0.032, 0.07, 6).rotateX(-Math.PI / 2), m.metal, [0, 0, z - 0.11]);
    } else {
      put(new THREE.IcosahedronGeometry(0.075, 1), m.metal, [0, 0, z]);
      const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position, seen = new Set<string>();
      for (let i = 0; i < ico.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(ico, i), k = v.toArray().map((x) => x.toFixed(1)).join();
        if (seen.has(k)) continue;
        seen.add(k);
        const c = put(new THREE.ConeGeometry(0.018, 0.085, 5), seen.size % 3 ? m.metal : m.glow, v.clone().multiplyScalar(0.105).add(new THREE.Vector3(0, 0, z)).toArray() as [number, number, number]);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
      }
    }
    return { neck: end - 0.03, mid: end + 0.04, len: 0.17, wide: 0.1 };
  }
  // Pole arms and staves.
  const at = -end;
  if (!["glaive", "scythe", "trident", "spear", "lance", "moons", "gnarled"].includes(head)) head = "spear";
  put(new THREE.CylinderGeometry(0.03, 0.026, 0.09, 8).rotateX(Math.PI / 2), m.dark, [0, 0, at + 0.02]);
  if (head === "trident") {
    put(plate([[0, -0.15], [0.05, -0.13], [0.07, -0.02], [0.07, 0.02], [0.05, 0.13], [0, 0.15], [-0.03, 0.08], [-0.04, -0.08]], 0.03), m.metal, [0, 0, at]);
    for (const x of [-0.12, 0, 0.12]) put(plate(mirror([[0, 0.014], [0.12, 0.014], [0.16, 0.034], [x ? 0.3 : 0.42, 0.001]]), 0.018), m.metal, [x, 0, at - 0.02]);
    put(new THREE.SphereGeometry(0.026, 8, 6), m.glow, [0, 0.012, at - 0.02]);
  } else if (head === "scythe") {
    put(plate([...steps(12, (k) => [0.05 - k * k * 0.22, k * 0.5] as P2), ...steps(12, (k) => [-0.05 - (1 - k) ** 2 * 0.12 + (1 - k) * 0.02, (1 - k) * 0.47] as P2)], 0.016, true).rotateZ(Math.PI), m.metal, [0, 0, at + 0.02]);
    put(box(0.02, 0.22, 0.012), m.glow, [0, 0.12, at + 0.028]);
  } else if (head === "glaive") {
    put(plate([[-0.14, -0.005], [-0.12, 0.06], [0, 0.11], [0.16, 0.13], [0.32, 0.07], [0.42, -0.02], [0.2, -0.012], [0.04, -0.03]], 0.018, true).rotateZ(Math.PI), m.metal, [0, 0, at]);
    put(box(0.021, 0.014, 0.22), m.glow, [0, 0.03, at - 0.12]);
    put(new THREE.ConeGeometry(0.018, 0.12, 4), m.metal, [0, -0.07, at - 0.02], [Math.PI, 0, 0]);
  } else if (head === "lance") {
    put(new THREE.ConeGeometry(0.06, 0.5, 8).rotateX(-Math.PI / 2), m.metal, [0, 0, at - 0.22]);
    for (let i = 0; i < 3; i++) put(new THREE.TorusGeometry(0.058 - i * 0.014, 0.008, 5, 14), m.glow, [0, 0, at - 0.03 - i * 0.11]);
    put(new THREE.ConeGeometry(0.085, 0.09, 8, 1).rotateX(Math.PI / 2), m.metal, [0, 0, at + 0.04]);
  } else if (head === "moons") {
    for (const [z, s] of [[at, 1], [0.16, -1]] as const) {
      const g = plate([...steps(14, (k) => [0.16 * Math.cos(1.9 * (2 * k - 1)) * -1 + 0.1, 0.16 * Math.sin(1.9 * (2 * k - 1))] as P2), ...steps(14, (k) => [0.115 * Math.cos(1.75 * (1 - 2 * k)) * -1 + 0.11, 0.115 * Math.sin(1.75 * (1 - 2 * k))] as P2)], 0.016);
      if (s < 0) g.rotateY(Math.PI);
      put(g, m.metal, [0, 0, z]);
      put(new THREE.SphereGeometry(0.024, 8, 6), m.glow, [0, 0, z]);
    }
  } else if (head === "gnarled") {
    // Twisted fingers of wood closing around a light.
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
      put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.01, 0.06], [0.05, 0], [0.085, -0.07], [0.06, -0.14], [0.02, -0.17]].map(([r, z], j) => new THREE.Vector3((c * r - s * j * 0.008), (s * r + c * j * 0.008), at + z))), 10, 0.011, 5), m.wood);
    }
    put(new THREE.IcosahedronGeometry(0.055, 0), m.glow, [0, 0, at - 0.08]);
    put(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 6).rotateX(Math.PI / 2), m.wood, [0, 0, at - 0.02]);
  } else {
    put(plate(mirror([[0, 0.02], [0.05, 0.055], [0.14, 0.042], [0.36, 0.001]]), 0.022), m.metal, [0, 0, at]);
    put(box(0.01, 0.026, 0.2), m.glow, [0, 0, at - 0.12]);
  }
  return { neck: end - 0.03, mid: end + 0.1, len: 0.3, wide: 0.1 };
}

/** Adds the ornaments. Things that float beside the weapon go into `live`, to be turned by whoever shows it. */
export function adorn(o: THREE.Object3D, m: Mats, D: Design, A: Anchors, flat: "x" | "y", live: THREE.Object3D[]): void {
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], r?: [number, number, number], to: THREE.Object3D = o) => {
    const x = new THREE.Mesh(g, mat);
    x.position.set(...p);
    if (r) x.rotation.set(...r);
    to.add(x);
    return x;
  };
  // The side the weapon's flat faces, and the side it is wide on.
  const side = (n: number, w: number, z: number): [number, number, number] => (flat === "y" ? [w, n, z] : [n, w, z]);
  for (const e of D.extras) {
    switch (e) {
      case "gem":
        put(new THREE.OctahedronGeometry(0.026, 0), m.glow, [0, 0, -A.neck], [0.3, 0.4, 0]);
        put(new THREE.TorusGeometry(0.026, 0.007, 5, 10), m.metal, [0, 0, -A.neck]);
        break;
      case "wings":
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
          const g = plate([[0, 0], [0.02, 0.05], [0.05 + i * 0.02, 0.11 - i * 0.02], [0.02, 0.07], [-0.012, 0.03]], 0.01);
          if (s < 0) g.rotateZ(Math.PI);
          if (flat === "x") g.rotateZ(Math.PI / 2);
          put(g, m.metal, [0, 0, -A.neck + 0.012 - i * 0.016]);
        }
        break;
      case "skull": {
        const z = -A.neck + 0.02, g = new THREE.Group();
        g.position.set(...side(0.034, 0, z));
        if (flat === "y") g.rotation.x = -Math.PI / 2; else g.rotation.set(-Math.PI / 2, Math.PI / 2, 0);
        o.add(g);
        const bone = new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.7 });
        put(new THREE.SphereGeometry(0.034, 10, 8), bone, [0, 0, 0], undefined, g);
        put(box(0.034, 0.028, 0.034), bone, [0, -0.03, 0.006], undefined, g);
        for (const s of [-1, 1]) put(new THREE.SphereGeometry(0.0095, 6, 5), m.glow, [s * 0.013, -0.002, 0.029], undefined, g);
        break;
      }
      case "runes":
        for (let i = 0; i < 6; i++) {
          const z = -A.neck + 0.05 + i * 0.045;
          if (z > 0.06) break;
          put(new THREE.TorusGeometry(0.0235, 0.004, 4, 10, i % 2 ? 4.2 : 5.4), m.glow, [0, 0, z], [0, 0, i * 1.7]);
        }
        break;
      case "shards": {
        const ring = new THREE.Group();
        ring.position.z = -A.mid;
        ring.userData.turn = 1.6;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2, r = A.wide + 0.06 + (i % 2) * 0.02, s = put(new THREE.OctahedronGeometry(0.014 + (i % 3) * 0.004, 0), i % 2 ? m.glow : m.metal, [Math.cos(a) * r, Math.sin(a) * r, (i % 3 - 1) * A.len * 0.3], [a, a, 0], ring);
          s.scale.z = 2.2;
          s.userData.detached = true;
        }
        o.add(ring);
        live.push(ring);
        break;
      }
      case "halo": {
        const ring = new THREE.Group();
        ring.position.z = -A.neck - 0.015;
        ring.userData.turn = -0.8;
        const t = put(new THREE.TorusGeometry(0.085, 0.005, 5, 28), m.glow, [0, 0, 0], undefined, ring);
        t.userData.detached = true;
        for (let i = 0; i < 4; i++) put(new THREE.OctahedronGeometry(0.011, 0), m.glow, [Math.cos(i * 1.571) * 0.085, Math.sin(i * 1.571) * 0.085, 0], undefined, ring).userData.detached = true;
        o.add(ring);
        live.push(ring);
        break;
      }
      case "eye":
        for (const s of [-1, 1]) {
          put(new THREE.SphereGeometry(0.022, 10, 8), m.glow, side(s * 0.014, 0, -A.neck + 0.012));
          put(box(flat === "y" ? 0.006 : 0.008, flat === "y" ? 0.008 : 0.006, 0.03), m.dark, side(s * 0.034, 0, -A.neck + 0.012));
        }
        break;
      case "spikes":
        for (let i = 0; i < 6; i++) {
          const a = i * 1.05, c = put(new THREE.ConeGeometry(0.009, 0.055, 4), m.metal, [Math.cos(a) * 0.038, Math.sin(a) * 0.038, -A.neck + 0.02 + (i % 3) * 0.028]);
          c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), Math.sin(a), -0.4).normalize());
        }
        break;
      case "vines": {
        const z0 = 0.04, z1 = -A.neck, n = 22;
        put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => new THREE.Vector3(Math.cos(i * 0.9) * 0.025, Math.sin(i * 0.9) * 0.025, z0 + ((z1 - z0) * i) / (n - 1)))), 60, 0.005, 4), m.glow, [0, 0, 0]);
        break;
      }
      case "chains":
        // Hangs from the neck of the weapon.
        for (let i = 0; i < 5; i++) put(new THREE.TorusGeometry(0.011, 0.0035, 4, 7), m.dark, [0.02 + i * 0.003, -0.03 - i * 0.017, -A.neck + 0.03], [0, i % 2 ? Math.PI / 2 : 0, 0]);
        break;
      case "flames": {
        // A sheath of fire that licks along the head.
        const fire = new THREE.MeshBasicMaterial({ color: D.glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
        const g = new THREE.Group();
        g.position.z = -A.mid;
        g.userData.flicker = true;
        for (let i = 0; i < 7; i++) {
          const a = i * 0.9, c = put(new THREE.ConeGeometry(0.026, 0.14 + (i % 3) * 0.04, 5), fire, [Math.cos(a) * A.wide * 0.7, Math.sin(a) * A.wide * 0.7, ((i % 4) / 4 - 0.4) * A.len], [-Math.PI / 2 + Math.sin(a) * 0.3, Math.cos(a) * 0.3, 0], g);
          c.userData.detached = true;
        }
        o.add(g);
        live.push(g);
        break;
      }
      case "ribbon": {
        const cloth = new THREE.MeshStandardMaterial({ color: D.glow, roughness: 0.9, side: THREE.DoubleSide });
        put(new THREE.TorusGeometry(0.024, 0.008, 5, 10), cloth, [0, 0, 0.055]);
        for (const s of [-1, 1]) put(plate([[0, 0], [-0.06, 0.02 * s], [-0.15, 0.055 * s], [-0.16, 0.035 * s], [-0.07, -0.004 * s]].map(([a, b]) => [a, b] as P2), 0.006), cloth, [0.02 * s, 0, 0.055]);
        break;
      }
      case "teeth":
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) put(new THREE.ConeGeometry(0.009, 0.06, 5), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.5 }), side(0, s * (0.02 + i * 0.016), -A.neck - 0.015), [-Math.PI / 2, 0, 0]);
        put(flat === "y" ? box(0.12, 0.018, 0.02) : box(0.018, 0.12, 0.02), m.dark, [0, 0, -A.neck + 0.006]);
        break;
      case "crystals":
        for (let i = 0; i < 6; i++) {
          const a = i * 1.05 + 0.4, dir = new THREE.Vector3(Math.cos(a), Math.sin(a), -0.9).normalize(), l = 0.06 + (i % 3) * 0.025;
          const c = put(new THREE.ConeGeometry(0.013, l, 5), m.glow, [dir.x * l * 0.5, dir.y * l * 0.5, -A.neck + dir.z * l * 0.5]);
          c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        }
        break;
    }
  }
}
