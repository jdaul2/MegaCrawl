// Workers that make models and textures while the game goes on. Without any, the same is done here, one thing at a time.
import { type Surface, grainOf } from "./graincore";
import { type Bake, type Baked, bake } from "./lightcore";
import { type Cast, type Piece, type Shape, cast } from "./sculptcore";

export type Job = { shapes: Shape[]; pieces: Piece[] } | { grain: Surface } | { bake: Bake };
export type Work = (Cast | undefined)[] | Uint8Array | Baked;
export const perform = (j: Job): Work => ("grain" in j ? grainOf(j.grain) : "bake" in j ? bake(j.bake) : cast(j.shapes, j.pieces));

/** `now`: everything is done at once (for the gallery and tests). */
export const crew = { now: typeof Worker === "undefined" };
interface Hand { w: Worker; busy: number }
const hands: Hand[] = [], orders = new Map<number, { job: Job; done: (w: Work) => void }>();
let serial = 0, alone = false;
/** Does nothing but light, which would otherwise wait for all the models of a new level. */
let lamplighter: Hand | undefined;

export function ask(job: Job, done: (w: Work) => void): void {
  if (crew.now) { done(perform(job)); return; }
  const id = ++serial;
  orders.set(id, { job, done });
  const lit = "bake" in job;
  if (!alone && lit) lamplighter ??= hire();
  else if (!alone && hands.length < Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 2))) { const h = hire(); if (h) hands.push(h); }
  const h = lit ? lamplighter : hands.length ? hands.reduce((a, b) => (b.busy < a.busy ? b : a)) : undefined;
  if (alone || !h) { if (orders.size === 1) setTimeout(next, 0); return; }
  h.busy++;
  h.w.postMessage({ id, job });
}
function hire(): Hand | undefined {
  try {
    const h = { w: new Worker(new URL("./sculptworker.ts", import.meta.url), { type: "module" }), busy: 0 };
    h.w.onmessage = ({ data }: MessageEvent<{ id: number; work: Work }>) => {
      h.busy--;
      const o = orders.get(data.id);
      orders.delete(data.id);
      o?.done(data.work);
    };
    h.w.onerror = () => fail();
    return h;
  } catch { fail(); return undefined; }
}
function fail(): void {
  if (alone) return;
  alone = true;
  for (const h of hands.splice(0)) h.w.terminate();
  lamplighter?.w.terminate();
  lamplighter = undefined;
  setTimeout(next, 0);
}
function next(): void {
  const [first] = orders;
  if (!first) return;
  orders.delete(first[0]);
  first[1].done(perform(first[1].job));
  if (orders.size) setTimeout(next, 50);
}
