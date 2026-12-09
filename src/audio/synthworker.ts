// Makes the ambience loops away from the main thread, so that the game doesn't stutter.
import { type BedKind, type LoopKind, makeLoop } from "./synth";

export interface LoopWanted { kind: LoopKind | BedKind; channels: number; rate: number }
export interface LoopMade { kind: LoopKind | BedKind; rate: number; data: Float32Array<ArrayBuffer>[] }

const port = self as unknown as { onmessage: (e: MessageEvent<LoopWanted>) => void; postMessage(m: LoopMade, move: Transferable[]): void };
port.onmessage = (e) => {
  const { kind, channels, rate } = e.data, data = Array.from({ length: channels }, (_, i) => makeLoop(kind, rate, i + 1));
  port.postMessage({ kind, rate, data }, data.map((d) => d.buffer));
};
