// What people say to each other: how text is tidied, how far a voice carries, and how sound is packed for the way.

import type { Way } from "../audio/acoustics";
import { CALM, type Feeling, MOODS } from "./mood";

/** Letters in a message, and tiles a voice carries among strangers. */
export const CHAT_MAX = 160, EARSHOT = 16;
/** Bytes of sound that may come at once: 60 ms of it are about 200. */
export const VOICE_MAX = 1500;

/** One line, without invisible signs or ones that turn the writing around; empty if nothing is left. */
export function cleanText(t: unknown): string {
  if (typeof t !== "string") return "";
  const plain = t.slice(0, CHAT_MAX * 4).normalize("NFC").replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u200b\u2060\ufeff\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    // A few marks above a letter are writing; a heap of them covers the screen.
    .replace(/(\p{M}{3})\p{M}+/gu, "$1");
  return [...plain.replace(/ +/g, " ").trim()].slice(0, CHAT_MAX).join("").trim();
}

// To the server: 1, the speaker's feeling (which, and how strongly), and then pieces of sound, each after its length in two
// bytes. From the server: 1, who speaks (four bytes), how it is to be heard, and the rest of the same.
const KIND = 1, HEAD = 15;

export function packVoice(pieces: Uint8Array[], f: Feeling = CALM): Uint8Array {
  const out = new Uint8Array(3 + pieces.reduce((n, p) => n + 2 + p.length, 0));
  out[0] = KIND;
  out[1] = MOODS.indexOf(f.mood);
  out[2] = Math.round(f.k * 255);
  let at = 3;
  for (const p of pieces) {
    out[at] = p.length >> 8;
    out[at + 1] = p.length & 255;
    out.set(p, at + 2);
    at += 2 + p.length;
  }
  return out;
}

export const isVoice = (d: Uint8Array) => d.length >= 3 && d.length <= VOICE_MAX && d[0] === KIND;

/** How a voice is heard: see audio/acoustics.ts. `afar`: by magic, from another floor. */
export type Heard = Omit<Way, "far"> & { afar: boolean };

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
/** From 80 Hz up, 32 steps to the octave. */
const fromHz = (hz: number) => (hz <= 0 ? 0 : Math.max(1, byte(32 * Math.log2(hz / 80)))), toHz = (b: number) => (b ? 80 * 2 ** (b / 32) : 0);

/** On the server: the same from somebody, for somebody. */
export function voiceFrom(uid: number, h: Heard, d: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEAD + d.length - 1), v = new DataView(out.buffer);
  out[0] = KIND;
  v.setUint32(1, uid);
  // Fainter voices need finer steps.
  out[5] = byte(Math.sqrt(h.loud) * 255);
  out[6] = fromHz(h.below);
  out[7] = fromHz(h.above);
  v.setUint16(8, Math.max(0, Math.min(65535, Math.round(h.x * 256))));
  v.setUint16(10, Math.max(0, Math.min(65535, Math.round(h.y * 256))));
  out[12] = byte(h.room * 16);
  out[13] = byte(h.echo * 255);
  out[14] = (h.afar ? 1 : 0) | (h.direct ? 2 : 0);
  out.set(d.subarray(1), HEAD);
  return out;
}

export function unpackVoice(d: Uint8Array): { uid: number; heard: Heard; feeling: Feeling; pieces: Uint8Array[] } | undefined {
  if (d.length < HEAD + 2 || d[0] !== KIND) return undefined;
  const pieces: Uint8Array[] = [], v = new DataView(d.buffer, d.byteOffset);
  for (let at = HEAD + 2; at + 2 < d.length;) {
    const n = (d[at] << 8) | d[at + 1];
    if (!n || at + 2 + n > d.length) break;
    pieces.push(d.subarray(at + 2, at + 2 + n));
    at += 2 + n;
  }
  return {
    uid: v.getUint32(1), pieces, feeling: { mood: MOODS[d[HEAD]] ?? "neutral", k: d[HEAD + 1] / 255 },
    heard: { loud: (d[5] / 255) ** 2, below: toHz(d[6]), above: toHz(d[7]), x: v.getUint16(8) / 256, y: v.getUint16(10) / 256, room: d[12] / 16, echo: d[13] / 255, afar: !!(d[14] & 1), direct: !!(d[14] & 2) },
  };
}
