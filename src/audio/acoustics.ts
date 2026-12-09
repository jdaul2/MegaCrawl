// How a voice gets from one place to another: straight, around corners, through doors or through the wall, and what the room
// it is spoken in adds. The server works it out, since it knows where everybody is and the listeners mustn't. Positions are in
// tiles; a tile is two metres.
import { F } from "../dungeon/feature";
import type { Level } from "../dungeon/level";

export interface Way {
  /** 0 to 1, and what is left of the high and the low tones, in Hz (0: all of the low ones). */
  loud: number; below: number; above: number;
  /** Where it seems to come from: the speaker, or the corner or door it comes by. `direct`: nothing is in between. */
  x: number; y: number; direct: boolean;
  /** How far the walls are from whoever speaks, in tiles, and how much they throw back, 0 to 1. */
  room: number; echo: number;
  /** How far it has come, in tiles. */
  far: number;
}

const HIGH = 16000;
/** Up to this far a voice is as loud as it gets; from there on half as loud at twice the distance. */
const CLOSE = 1.5;
const DOORS = new Set<F>([F.DOOR, F.RUNED_DOOR, F.SEALED_DOOR]);
const R2 = Math.SQRT2, clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Where a voice can go: through the air, and with a loss through closed doors. */
const passes = (l: Level, x: number, y: number) => l.inBounds(x, y) && (!l.opaque(x, y) || DOORS.has(l.get(x, y)));

function cells(x0: number, y0: number, x1: number, y1: number, f: (x: number, y: number) => void): void {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1));
  let lx = NaN, ly = NaN;
  for (let i = 0; i <= n; i++) {
    const x = Math.floor(x0 + ((x1 - x0) * i) / n), y = Math.floor(y0 + ((y1 - y0) * i) / n);
    if (x !== lx || y !== ly) f((lx = x), (ly = y));
  }
}

export interface Speaker { px: number; py: number; yaw: number }

/** One voice, for whoever hears it. */
export class Acoustics {
  /** Distances from the speaker along the ways that sound can take, and where each cell is reached from. */
  private dist: Float32Array;
  private from: Int32Array;
  private room: number;
  private echo: number;

  constructor(private l: Level, private s: Speaker, reach = 60) {
    const w = l.w, n = w * l.h;
    this.dist = new Float32Array(n).fill(Infinity);
    this.from = new Int32Array(n).fill(-1);
    // Cells in rings of half a tile: near enough in order.
    const rings: number[][] = [], start = l.idx(Math.floor(s.px), Math.floor(s.py));
    const put = (i: number, d: number) => (rings[Math.floor(d * 2)] ??= []).push(i);
    this.dist[start] = 0;
    put(start, 0);
    for (let r = 0; r < rings.length && r < reach * 2; r++) for (const i of rings[r] ?? []) {
      const d = this.dist[i], x = i % w, y = Math.floor(i / w);
      if (Math.floor(d * 2) !== r) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || !passes(l, x + dx, y + dy) || (dx && dy && !passes(l, x + dx, y) && !passes(l, x, y + dy))) continue;
        const j = l.idx(x + dx, y + dy), e = d + (dx && dy ? R2 : 1) + (l.opaque(x + dx, y + dy) ? 5 : 0);
        if (e < this.dist[j] - 1e-3) { this.dist[j] = e; this.from[j] = i; put(j, e); }
      }
    }
    [this.room, this.echo] = this.survey();
  }

  /** Feels for the walls; leaves and scenery swallow sound. */
  private survey(): [number, number] {
    const { l, s } = this, N = 24, FAR = 14;
    let sum = 0, soft = 0;
    for (let i = 0; i < N; i++) {
      const a = ((i + 0.5) / N) * Math.PI * 2;
      let t = 0.25, f = F.FLOOR as F;
      for (; t < FAR; t += 0.25) { const x = Math.floor(s.px + Math.cos(a) * t), y = Math.floor(s.py + Math.sin(a) * t); if (l.opaque(x, y)) { f = l.get(x, y); break; } }
      sum += t;
      if (f === F.TREE) soft++;
    }
    const room = sum / N, things = [...(l.props?.keys() ?? [])].filter((k) => !l.broken?.has(k) && Math.hypot(((k >> 2) % l.w) + 0.5 - s.px, Math.floor((k >> 2) / l.w) + 0.5 - s.py) < room).length;
    const hard = (1 - soft / N) * (1 - Math.min(0.45, (things / (Math.PI * room * room)) * 1.6));
    return [room, hard * clamp(0.22 + (room - 1) * 0.13)];
  }

  /** What somebody there hears of it. */
  to(px: number, py: number): Way {
    const { l, s } = this, d = Math.hypot(px - s.px, py - s.py);
    let walls = 0, doors = 0;
    const here = [Math.floor(px), Math.floor(py), Math.floor(s.px), Math.floor(s.py)];
    cells(s.px, s.py, px, py, (x, y) => {
      if (!l.opaque(x, y) || (x === here[0] && y === here[1]) || (x === here[2] && y === here[3])) return;
      if (DOORS.has(l.get(x, y))) doors++; else walls++;
    });
    const straight = this.along([[s.px, s.py], [px, py]], d, doors);
    straight.direct = !walls && !doors;
    if (!walls) return straight;
    // Through the stone only a deep murmur is left.
    const through = { ...straight, loud: straight.loud * 0.16 ** Math.min(4, Math.sqrt(walls)), below: Math.min(straight.below, 420 / Math.sqrt(walls)) };
    const path = this.path(px, py);
    if (!path) return through;
    let length = 0, closed = 0;
    const seen = new Set<number>();
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
      cells(a[0], a[1], b[0], b[1], (x, y) => { const c = l.idx(x, y); if (l.opaque(x, y) && DOORS.has(l.get(x, y)) && !seen.has(c)) { seen.add(c); closed++; } });
    }
    const around = this.along(path, length, closed);
    return around.loud > through.loud ? around : through;
  }

  /** The way round, pulled tight. */
  private path(px: number, py: number): [number, number][] | undefined {
    const { l, s } = this, w = l.w;
    let i = l.idx(Math.floor(px), Math.floor(py));
    if (!Number.isFinite(this.dist[i])) return undefined;
    const raw: [number, number][] = [[px, py]];
    while (this.from[i] >= 0) { i = this.from[i]; raw.push([(i % w) + 0.5, Math.floor(i / w) + 0.5]); }
    raw[raw.length - 1] = [s.px, s.py];
    raw.reverse();
    const free = (a: [number, number], b: [number, number]) => { let ok = true; cells(a[0], a[1], b[0], b[1], (x, y) => { if (!passes(l, x, y)) ok = false; }); return ok; };
    const out = [raw[0]];
    for (let k = 0; k < raw.length - 1;) {
      let n = k + 1;
      while (n + 1 < raw.length && free(raw[k], raw[n + 1])) n++;
      out.push(raw[n]);
      k = n;
    }
    return out;
  }

  private along(p: [number, number][], length: number, doors: number): Way {
    const first = p[1], last = p[p.length - 2], s = this.s;
    let loud = Math.min(1, CLOSE / Math.max(0.1, length)), below = HIGH / (1 + length / 14), above = 0;
    // A mouth speaks forwards, the high tones more than the low ones.
    const dx = first[0] - s.px, dy = first[1] - s.py, n = Math.hypot(dx, dy);
    const front = n < 0.3 ? 1 : (1 + (-Math.sin(s.yaw) * dx - Math.cos(s.yaw) * dy) / n) / 2;
    loud *= 0.55 + 0.45 * front;
    below *= 0.22 + 0.78 * front;
    // Around corners the low tones bend more easily.
    for (let i = 1; i < p.length - 1; i++) {
      const a = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]), b = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]);
      const bend = clamp(Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) / (Math.PI / 2));
      loud *= 1 - 0.4 * bend;
      below *= 1 - 0.5 * bend;
    }
    // A closed door is a board that hums along in the middle tones.
    for (let i = 0; i < doors; i++) { loud *= 0.4; below = Math.min(below * 0.5, 950); above = Math.max(above, 190); }
    return { loud, below: Math.max(150, below), above, x: last[0], y: last[1], direct: false, room: this.room, echo: this.echo, far: length };
  }
}

/** In a silence spell hardly anything comes out, or in. */
export function hushed(w: Way): Way { return { ...w, loud: w.loud * 0.45, below: Math.min(w.below, 340), echo: 0 }; }

/** How long a room goes on sounding, in seconds (Sabine's formula, bare stone, three metres high). */
export function reverberation(room: number, height = 3): number {
  const r = room * 2, volume = Math.PI * r * r * height, surface = 2 * Math.PI * r * (r + height);
  return (0.161 * volume) / (surface * 0.09);
}
