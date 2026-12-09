import { DATA, type MonsterDef, type VaultDef } from "../data";
import { pick, rand, shuffle, weighted } from "../rng";
import { F, glyphFeature, namedFeature } from "./feature";

/** Branch abbreviation used in DEPTH: specs, e.g. "D", "Lair", "Orc". */
export function branchAbbrev(branchId: string): string {
  return DATA.branches[branchId]?.abbrev ?? "D";
}

/**
 * Does a des DEPTH: spec cover this level?
 * Supports "D:2-12", "D:4-", "Lair", "Orc:$", "1-50", "!Elf:$", "D:$" etc.
 */
export function depthMatches(spec: string | null | undefined, branchId: string, depth: number): boolean {
  if (!spec) return false;
  const abbrev = branchAbbrev(branchId).toLowerCase();
  const maxDepth = DATA.branches[branchId]?.depth ?? 1;
  let matched = false;
  for (let tok of spec.split(",")) {
    tok = tok.trim();
    if (!tok) continue;
    let neg = false;
    if (tok.startsWith("!")) {
      neg = true;
      tok = tok.slice(1);
    }
    let br: string | null = null;
    let range = tok;
    const ci = tok.indexOf(":");
    if (ci >= 0) {
      br = tok.slice(0, ci).toLowerCase();
      range = tok.slice(ci + 1);
    } else if (/^[A-Za-z]/.test(tok)) {
      br = tok.toLowerCase();
      range = "";
    }
    if (br === "dungeon") br = "d";
    if (br && br !== abbrev && br !== "*") continue;
    let inRange = true;
    if (range) {
      const parseN = (s: string, dflt: number) => {
        s = s.trim();
        if (s === "$") return maxDepth;
        if (s === "") return dflt;
        if (s.startsWith("$-")) return maxDepth - parseInt(s.slice(2), 10);
        const n = parseInt(s, 10);
        return isNaN(n) ? dflt : n;
      };
      if (range.includes("-") && !range.startsWith("$-")) {
        const [a, b] = range.split("-");
        inRange = depth >= parseN(a, 1) && depth <= parseN(b, 99);
      } else {
        inRange = depth === parseN(range, depth);
      }
    }
    if (!inRange) continue;
    if (neg) return false;
    matched = true;
  }
  return matched;
}

export interface MonSpec {
  options: { name: string; weight: number; def?: MonsterDef; random?: "level" | "ood" }[];
  awake: boolean;
  band: boolean;
  patrolling: boolean;
}

export interface ItemSpec {
  options: { text: string; weight: number }[];
}

export type Cell =
  | { kind: "feat"; f: F; shop?: string; trap?: string; altar?: string }
  | { kind: "keep" }
  | { kind: "floor"; mon?: MonSpec; item?: ItemSpec | "random" | "good" | "star" | "gold"; entry?: boolean; rune?: boolean; orb?: boolean };

export interface PreparedVault {
  def: VaultDef;
  w: number;
  h: number;
  cells: Cell[][];
}

const NOT_MONSTER_WORDS = new Set(["nothing", "generate_awake", "patrolling", "band", "never_corpse", "spectral", "seen", "submerged"]);

function parseWeightTokens(s: string): { name: string; weight: number; awake: boolean; band: boolean; patrol: boolean } {
  let weight = 10;
  let awake = false, band = false, patrol = false;
  const parts = s.split(";")[0].trim().split(/\s+/);
  const keep: string[] = [];
  for (const p of parts) {
    const m = /^w:(\d+)$/.exec(p);
    if (m) { weight = parseInt(m[1], 10); continue; }
    if (p === "generate_awake" || p === "awake") { awake = true; continue; }
    if (p === "band") { band = true; continue; }
    if (p === "patrolling") { patrol = true; continue; }
    if (/^\w+:/.test(p)) continue; // hp:, hd:, col:, tile:, etc.
    if (NOT_MONSTER_WORDS.has(p)) continue;
    keep.push(p);
  }
  return { name: keep.join(" ").toLowerCase(), weight, awake, band, patrol };
}

export function parseMonSpec(text: string): MonSpec {
  const spec: MonSpec = { options: [], awake: false, band: false, patrolling: false };
  for (const alt of text.split("/")) {
    const t = parseWeightTokens(alt);
    if (t.awake) spec.awake = true;
    if (t.band) spec.band = true;
    if (t.patrol) spec.patrolling = true;
    let name = t.name.replace(/^(a|an|the) /, "");
    if (!name || name === "nothing") {
      spec.options.push({ name: "nothing", weight: t.weight });
      continue;
    }
    if (name === "random" || name.startsWith("random_") || name.startsWith("place:") || name === "any") {
      spec.options.push({ name, weight: t.weight, random: "level" });
      continue;
    }
    if (name === "ood" || name === "8" || name === "9") {
      spec.options.push({ name, weight: t.weight, random: "ood" });
      continue;
    }
    name = name.replace(/ (zombie|skeleton|simulacrum|spectre)$/, "").replace(/^(dancing weapon|spectral) /, "");
    const def = DATA.monsterByName.get(name) ?? DATA.monsterByName.get(name.replace(/s$/, ""));
    if (def) spec.options.push({ name, weight: t.weight, def });
    else spec.options.push({ name, weight: t.weight, random: "level" });
  }
  return spec;
}

export function chooseMonDef(spec: MonSpec): { def?: MonsterDef; random?: "level" | "ood" } | undefined {
  const o = weighted(spec.options.map((x) => [x, x.weight] as const));
  if (!o || o.name === "nothing") return undefined;
  return { def: o.def, random: o.random };
}

function parseItemSpec(text: string): ItemSpec {
  const options = text.split("/").map((alt) => {
    let weight = 10;
    const m = /w:(\d+)/.exec(alt);
    if (m) weight = parseInt(m[1], 10);
    return { text: alt.replace(/w:\d+/, "").trim().toLowerCase(), weight };
  });
  return { options };
}

/** Parse "abc = xyz:20 ." style right-hand side into weighted glyph choices. */
function parseGlyphChoices(rhs: string): [string, number][] {
  const out: [string, number][] = [];
  const s = rhs.trim();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === " " || c === "\t") continue;
    let w = 10;
    if (s[i + 1] === ":") {
      const m = /^:(\d+)/.exec(s.slice(i + 1));
      if (m) {
        w = parseInt(m[1], 10);
        i += m[0].length;
      }
    }
    out.push([c, w]);
  }
  return out;
}

function splitList(lines: string[] | undefined, sep = ","): string[] {
  if (!lines) return [];
  const out: string[] = [];
  for (const l of lines) for (const p of l.split(sep)) if (p.trim()) out.push(p.trim());
  return out;
}

function applyShuffle(grid: string[][], lines: string[] | undefined): void {
  for (const line of lines ?? []) {
    for (const part of line.split(",")) {
      const groups = part.split("/").map((g) => g.trim()).filter(Boolean);
      if (groups.length < 2) continue;
      const shuffled = shuffle([...groups]);
      const map = new Map<string, string>();
      groups.forEach((g, gi) => {
        for (let i = 0; i < g.length; i++) map.set(g[i], shuffled[gi][i] ?? g[i]);
      });
      for (const row of grid) for (let x = 0; x < row.length; x++) {
        const r = map.get(row[x]);
        if (r !== undefined) row[x] = r;
      }
    }
  }
}

function applySubst(grid: string[][], lines: string[] | undefined): void {
  for (const part of splitList(lines)) {
    const m = /^(.+?)\s*([=:])\s*(.*)$/.exec(part);
    if (!m) continue;
    const lhs = m[1].replace(/\s/g, "");
    const once = m[2] === ":";
    const choices = parseGlyphChoices(m[3]);
    if (!choices.length) continue;
    const fixed = once ? weighted(choices)! : undefined;
    for (const row of grid) for (let x = 0; x < row.length; x++) {
      if (lhs.includes(row[x])) row[x] = fixed ?? weighted(choices)!;
    }
  }
}

function applyNsubst(grid: string[][], lines: string[] | undefined): void {
  for (const line of lines ?? []) {
    for (const part of line.split(",")) {
      const m = /^(.+?)\s*=\s*(.*)$/.exec(part.trim());
      if (!m) continue;
      const lhs = m[1].replace(/\s/g, "");
      const cells: [number, number][] = [];
      grid.forEach((row, y) => row.forEach((c, x) => { if (lhs.includes(c)) cells.push([x, y]); }));
      shuffle(cells);
      let ci = 0;
      for (const seg of m[2].split("/")) {
        const sm = /^\s*(\*|\d+)\s*([=:])\s*(.*)$/.exec(seg);
        let count: number, rhs: string;
        if (sm) {
          count = sm[1] === "*" ? cells.length - ci : parseInt(sm[1], 10);
          rhs = sm[3];
        } else {
          count = 1;
          rhs = seg;
        }
        const choices = parseGlyphChoices(rhs);
        if (!choices.length) continue;
        const fixed = sm && sm[2] === ":" ? weighted(choices)! : undefined;
        for (let k = 0; k < count && ci < cells.length; k++, ci++) {
          const [x, y] = cells[ci];
          grid[y][x] = fixed ?? weighted(choices)!;
        }
      }
    }
  }
}

function parseKeyed(lines: string[] | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const l of lines ?? []) {
    const m = /^(\S+)\s*=\s*(.*)$/.exec(l.trim());
    if (!m) continue;
    for (const ch of m[1]) map.set(ch, m[2]);
  }
  return map;
}

function rotateGrid(g: string[][]): string[][] {
  const h = g.length, w = g[0].length;
  const out: string[][] = [];
  for (let x = 0; x < w; x++) {
    const row: string[] = [];
    for (let y = h - 1; y >= 0; y--) row.push(g[y][x]);
    out.push(row);
  }
  return out;
}

export function prepareVault(def: VaultDef): PreparedVault | undefined {
  if (!def.map.length) return undefined;
  const width = Math.max(...def.map.map((l) => l.length));
  let grid = def.map.map((l) => l.padEnd(width, " ").split(""));

  applyShuffle(grid, def.shuffle);
  applySubst(grid, def.subst);
  applyNsubst(grid, def.nsubst);

  const tags = def.tags;
  if (!tags.includes("no_rotate") && def.orient !== "encompass" && rand() < 0.5) {
    grid = rotateGrid(grid);
    if (rand() < 0.5) grid = rotateGrid(rotateGrid(grid));
  }
  if (!tags.includes("no_hmirror") && rand() < 0.5) grid = grid.map((r) => r.reverse());
  if (!tags.includes("no_vmirror") && rand() < 0.5) grid.reverse();

  const kfeat = parseKeyed(def.kfeat);
  const kmons = parseKeyed(def.kmons);
  const kitem = parseKeyed(def.kitem);
  const mons = splitList(def.mons).map(parseMonSpec);
  const items = splitList(def.item).map(parseItemSpec);
  const ITEM_GLYPHS = "defghijk";

  const cells: Cell[][] = grid.map((row) =>
    row.map((c): Cell => {
      if (kfeat.has(c)) {
        const opts = kfeat.get(c)!.split("/").map((s) => s.replace(/w:\d+/, "").trim());
        const choice = pick(opts);
        const f = namedFeature(choice);
        const cell: Cell = f !== undefined ? { kind: "feat", f, shop: f === F.SHOP ? choice : undefined, trap: f === F.TRAP ? choice : undefined, altar: f === F.ALTAR ? choice : undefined } : { kind: "floor" };
        if (kmons.has(c) && cell.kind === "floor") cell.mon = parseMonSpec(kmons.get(c)!);
        return cell;
      }
      if (kmons.has(c) || kitem.has(c)) {
        const cell: Cell = { kind: "floor" };
        if (kmons.has(c)) cell.mon = parseMonSpec(kmons.get(c)!);
        if (kitem.has(c)) cell.item = parseItemSpec(kitem.get(c)!);
        return cell;
      }
      if (c === " ") return { kind: "keep" };
      if (c === "@") return { kind: "floor", entry: true };
      if (c === ".") return { kind: "floor" };
      if (c >= "1" && c <= "7") {
        const spec = mons[c.charCodeAt(0) - 49];
        return { kind: "floor", mon: spec ?? { options: [{ name: "random", weight: 10, random: "level" }], awake: false, band: false, patrolling: false } };
      }
      if (c === "0") return { kind: "floor", mon: { options: [{ name: "random", weight: 10, random: "level" }], awake: false, band: false, patrolling: false } };
      if (c === "8" || c === "9") return { kind: "floor", mon: { options: [{ name: "ood", weight: 10, random: "ood" }], awake: false, band: false, patrolling: false } };
      if (c === "%") return { kind: "floor", item: "random" };
      if (c === "*") return { kind: "floor", item: "good" };
      if (c === "|") return { kind: "floor", item: "star" };
      if (c === "$") return { kind: "floor", item: "gold" };
      const ii = ITEM_GLYPHS.indexOf(c);
      if (ii >= 0) return { kind: "floor", item: items[ii] ?? "random" };
      if (c === "O") return { kind: "floor", rune: true };
      if (c === "Z") return { kind: "floor", orb: true };
      const f = glyphFeature(c);
      if (f !== undefined) return { kind: "feat", f };
      return { kind: "floor" };
    }),
  );
  return { def, w: cells[0]?.length ?? 0, h: cells.length, cells };
}

const EXCLUDED_TAGS = ["layout", "arrival", "dummy", "unrand", "no_dump_unused", "ruin_abyss", "ruin_lair", "abyss",
  "pan", "serial", "vaults_empty", "vaults_hard", "vaults_room", "temple_overflow", "uniq", "luniq_stairs_unused",
  // Pandemonium lords' domains are placed only with their rune (builder.ts).
  "uniq_mnoleg", "uniq_lom_lobon", "uniq_cerebov", "uniq_gloorx_vloq"];

function tagExcluded(tags: string[], name = ""): boolean {
  if (/^(serial_|index_necropolis|portal_|mu_enter_wizlab|bzr_entry)/.test(name)) return true;
  return tags.some((t) => EXCLUDED_TAGS.some((e) => t === e || t.startsWith(e + "_")) || t.startsWith("the_grid") || t.startsWith("vaults_orient"));
}

export function vaultWeight(v: VaultDef): number {
  if (v.weight) return parseInt(v.weight, 10) || 10;
  if (v.chance) return 3;
  return 10;
}

/** Normal (non-encompass) vaults usable on this level. */
export function candidateVaults(branchId: string, depth: number, opts: { maxW: number; maxH: number; extra?: boolean }): VaultDef[] {
  return DATA.vaults.filter((v) => {
    if (!v.map.length || v.place || (v as { subvault?: unknown }).subvault) return false;
    if (v.orient === "encompass") return false;
    if (tagExcluded(v.tags, v.name)) return false;
    if (opts.extra !== undefined && v.tags.includes("extra") !== opts.extra) return false;
    const w = Math.max(...v.map.map((l) => l.length));
    if (w > opts.maxW || v.map.length > opts.maxH) return false;
    return depthMatches(v.depth, branchId, depth);
  });
}

export function placeVaults(branchId: string, depth: number): VaultDef[] {
  return DATA.vaults.filter((v) => v.place && v.map.length && depthMatches(v.place, branchId, depth));
}

export function arrivalVaults(): VaultDef[] {
  return DATA.vaults.filter((v) => v.tags.includes("arrival") && v.map.length && Math.max(...v.map.map((l) => l.length)) <= 30 && v.map.length <= 24);
}

export function pickVault(list: VaultDef[]): VaultDef | undefined {
  return weighted(list.map((v) => [v, vaultWeight(v)] as const));
}

export interface UniqueSpot {
  name: string;
  monsters: string[];
}

/** Unique placement table from des/builder/uniques.des */
export function uniquesFor(branchId: string, depth: number): MonsterDef[] {
  const out: MonsterDef[] = [];
  for (const v of DATA.vaults) {
    if (!v.name.startsWith("uniq_") || v.name.startsWith("uniq_dummy")) continue;
    if (!depthMatches(v.depth, branchId, depth)) continue;
    for (const m of splitList(v.mons)) {
      for (const alt of m.split("/")) {
        const n = parseWeightTokens(alt).name;
        const def = DATA.monsterByName.get(n);
        if (def && def.unique) out.push(def);
      }
    }
    if (!v.mons) {
      const guess = DATA.monsterByName.get(v.name.slice(5).replace(/_/g, " "));
      if (guess?.unique) out.push(guess);
    }
  }
  return out;
}

export function itemSpecText(spec: ItemSpec): string | undefined {
  const o = weighted(spec.options.map((x) => [x, x.weight] as const));
  return o?.text;
}
