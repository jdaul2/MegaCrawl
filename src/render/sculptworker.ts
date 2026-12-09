// Models and textures are made here while the game goes on; see crew.ts.
import { grainOf } from "./graincore";
import type { Job } from "./crew";
import { bake } from "./lightcore";
import { type Cast, cast } from "./sculptcore";

const scope = self as unknown as { onmessage: (e: MessageEvent<{ id: number; job: Job }>) => void; postMessage(m: unknown, t: Transferable[]): void };
scope.onmessage = ({ data: { id, job } }) => {
  if ("grain" in job) {
    const work = grainOf(job.grain);
    scope.postMessage({ id, work }, [work.buffer as ArrayBuffer]);
    return;
  }
  if ("bake" in job) {
    const work = bake(job.bake);
    scope.postMessage({ id, work }, [work.light.buffer as ArrayBuffer, work.from.buffer as ArrayBuffer]);
    return;
  }
  const work = cast(job.shapes, job.pieces);
  scope.postMessage({ id, work }, work.filter((c): c is Cast => !!c).flatMap((c) => Object.values(c).map((a: Float32Array | Uint32Array) => a.buffer as ArrayBuffer)));
};
