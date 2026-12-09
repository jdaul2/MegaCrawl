// Crawl-style random helpers (see crawl-ref/source/random.cc), seeded.

let state = (Date.now() ^ 0x9e3779b9) >>> 0;

export function seed(s: number): void {
  state = s >>> 0 || 1;
}

/** mulberry32 */
export function rand(): number {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 0 .. max-1 */
export function random2(max: number): number {
  if (max <= 1) return 0;
  return Math.floor(rand() * max);
}

/** inclusive range */
export function randomRange(lo: number, hi: number): number {
  if (hi < lo) [lo, hi] = [hi, lo];
  return lo + random2(hi - lo + 1);
}

export function random2avg(max: number, rolls: number): number {
  let sum = random2(max);
  for (let i = 0; i < rolls - 1; i++) sum += random2(max + 1);
  return Math.floor(sum / rolls);
}

export function oneChanceIn(n: number): boolean {
  return n <= 1 || random2(n) === 0;
}

export function xChanceInY(x: number, y: number): boolean {
  if (x <= 0) return false;
  if (x >= y) return true;
  return random2(y) < x;
}

export function coinflip(): boolean {
  return rand() < 0.5;
}

/** num dice of size `size` */
export function rollDice(num: number, size: number): number {
  let total = 0;
  if (size <= 0) return 0;
  for (let i = 0; i < num; i++) total += 1 + random2(size);
  return total;
}

export function pick<T>(arr: readonly T[]): T {
  return arr[random2(arr.length)];
}

export function weighted<T>(entries: ReadonlyArray<readonly [T, number]>): T | undefined {
  let total = 0;
  for (const [, w] of entries) total += Math.max(0, w);
  if (total <= 0) return undefined;
  let r = rand() * total;
  for (const [v, w] of entries) {
    if (w <= 0) continue;
    r -= w;
    if (r < 0) return v;
  }
  return entries[entries.length - 1][0];
}

export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = random2(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Crawl dice_def / calc_dice: distribute `max` damage over `num` dice. */
export function calcDice(num: number, max: number): { num: number; size: number } {
  if (num <= 0) return { num: 0, size: 0 };
  if (max <= num) return { num: max, size: 1 };
  return { num, size: Math.max(1, Math.round(max / num)) };
}

export function stepdown(value: number, step: number): number {
  // crawl stepdown(): logarithmic softcap
  return step * Math.log2(1 + value / step);
}
