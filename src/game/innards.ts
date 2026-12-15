// What creatures are made of: what comes out of them when they are struck, and what they leave behind. Nothing from three.js, since
// the game itself needs it for the marks it keeps (marks.ts).
import { colourOf } from "../constants";
import type { Monster } from "./monster";

/** What comes out of a monster when it's struck. */
export interface Innards {
  /** Colours of the spray. */
  cols: number[];
  /** Leaves stains. */
  wet: boolean;
  /** Striking it throws sparks. */
  hard: boolean;
  /** Glowing motes instead of drops (ghosts, living flame). */
  glow: boolean;
  /** Always bursts when killed instead of falling over. */
  shatters: boolean;
  chunks: { shape: Shape; cols: number[] }[];
}
export type Shape = "meat" | "bone" | "chip" | "scrap";

const BONE = [0xd8ccb0, 0xc4b694, 0xe8e0cc];
const linear = (v: number) => (v < 0.04045 ? v * 0.0773993808 : Math.pow(v * 0.9478672986 + 0.0521327014, 2.4));
const srgb = (v: number) => (v < 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 0.41666) - 0.055);
/** Darker, the same and lighter, multiplied as three.js would. */
export const shades = (c: number): number[] => [0.75, 1, 1.25].map((k) =>
  [16, 8, 0].reduce((a, s) => a | (Math.round(Math.max(0, Math.min(1, srgb(linear(((c >> s) & 255) / 255) * k))) * 255) << s), 0));
const make = (o: Partial<Innards> & Pick<Innards, "cols">): Innards => ({ wet: false, hard: false, glow: false, shatters: false, chunks: [], ...o });
const known = new Map<string, Innards>();

export function innards(m: Monster): Innards {
  let r = known.get(m.def.id);
  if (!r) known.set(m.def.id, (r = innardsOf(m)));
  return r;
}

function innardsOf(m: Monster): Innards {
  const d = m.def, n = d.name, own = colourOf(d.colour, 0xa0a0a0), is = (h: string) => d.holiness.includes(h);
  const solid = (c: number, hard = true) => make({ cols: shades(c), hard, shatters: true, chunks: [{ shape: "chip", cols: shades(c) }] });
  const blood = (cols: number[], meat: number[]) => make({ cols, wet: true, chunks: [{ shape: "meat", cols: meat }, { shape: "meat", cols: meat }, ...(d.flags.includes("no_skeleton") ? [] : [{ shape: "bone" as const, cols: BONE }])] });
  if (/fire elemental|fire vortex|ember|inferno|orb of fire|foxfire|shooting star|blazeheart core/.test(n)) return make({ cols: [0xff4a10, 0xff8a20, 0xffe080], glow: true, shatters: true });
  if (/ball lightning|air elemental|twister|thermic dynamo|battlesphere|living spell|will-o|^orb of|globe of|vortex|maelstrom|wretched star/.test(n)) return make({ cols: [own, 0xffffff], glow: true, shatters: true });
  if (!/ghost (moth|crab)/.test(n) && (d.glyph === "W" || /ghost|phantom|spectral|wraith|soul wisp|lost soul|bound soul|shadow puppet/.test(n))) return make({ cols: [0x80ffe0, 0xc0fff0, own], glow: true, shatters: true });
  if (/water elemental|wellspring/.test(n)) return make({ cols: [0x60a0ff, 0xc0e0ff, 0x4080e0], shatters: true });
  if (is("nonliving")) {
    if (/weapon|blade|armour|iron|platinum|quicksilver|clockwork|machine|alembic|peacekeeper|cannon|mortar|turret|electric golem|phalanx|bomb|spire/.test(n)) {
      return make({ cols: [0x9098a4, 0xc0c8d4], hard: true, shatters: true, chunks: [{ shape: "scrap", cols: [0x8c94a0, 0xb0b8c4, 0x5c6068] }] });
    }
    if (/ tome$/.test(n)) return make({ cols: [0xe8dcc0, 0xf4ecd8], shatters: true, chunks: [{ shape: "scrap", cols: [0xe8dcc0, 0xf4ecd8, own] }] });
    if (/ice|rime|frost/.test(n)) return solid(0xb8e4ff, false);
    if (/crystal|prism|diamond|glass|tesseract/.test(n)) return solid(0xa8e8e0);
    if (/tree|dummy/.test(n)) return solid(0x7a5530, false);
    if (/tentacle|horror|starspawn|starcursed|zyme|worldbinder|wyrmhole/.test(n)) return make({ cols: [0x50206a, 0x7a3090, 0x2c1040], wet: true, chunks: [{ shape: "meat", cols: [0x6a2c80, 0x40184e] }] });
    if (/gargoyle|golem|statue|nargun|earth|debris|boulder|ushabti|salt|obelisk|Vv|Roxanne|undertaker/.test(n)) return solid(0x8c8478);
    return solid(own);
  }
  if (/haunted armour|undying armoury/.test(n)) return make({ cols: [0x9098a4, 0xc0c8d4], hard: true, shatters: true, chunks: [{ shape: "scrap", cols: [0x8c94a0, 0xb0b8c4, 0x5c6068] }] });
  if (is("plant")) return make({ cols: [0x4c7a24, 0x6c9c34, 0x305018], chunks: [{ shape: "scrap", cols: [0x4c8a28, 0x2f5c1c] }, { shape: "scrap", cols: [0x6a4a28, 0x54391e] }] });
  if (d.glyph === "J" || d.shape === "blob" || /ooze|slime|slymdra/.test(n)) return make({ cols: shades(own), wet: true, shatters: true, chunks: [{ shape: "meat", cols: shades(own) }] });
  if (/skelet|skull|bone|lich$|halazid|Murray|ancient champion|antique champion/.test(n)) return make({ cols: BONE, shatters: true, chunks: [{ shape: "bone", cols: BONE }, { shape: "chip", cols: BONE }] });
  if (/mummy|Khufu|Menkaure/.test(n)) return make({ cols: [0xb8a478, 0x8c7a54], chunks: [{ shape: "scrap", cols: [0xc8b488, 0xa08c60] }, { shape: "bone", cols: BONE }] });
  if (/simulacrum/.test(n)) return solid(0xb8e4ff, false);
  if (is("undead")) return blood([0x3c0c10, 0x2a1408, 0x4c1a14], [0x5a4a38, 0x4a2c24]);
  if (/insect|arachnid|centipede|snail/.test(d.shape)) return make({ cols: [0x9aa828, 0x6c8020, 0xb8c04c], wet: true, chunks: [{ shape: "chip", cols: shades(own) }, { shape: "meat", cols: [0x8c9430, 0x68742c] }] });
  if (is("demonic")) return blood([0x78000c, 0x3c0010, 0xa02010], [0x64101a, 0x3a0c14]);
  return blood([0x900010, 0x6a0008, 0xb01020], [0x8a1c1c, 0x6a1014, 0xa04038]);
}
