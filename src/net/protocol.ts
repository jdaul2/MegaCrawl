// What the server and the browser say to each other, as JSON.
import type { RunStats } from "../game/tally";
import type { Cmd } from "../game/commands";
import type { Message, ReadTarget } from "../game/game";
import type { Item } from "../game/items";
import type { Shop } from "../game/shops";
import type { Period, Public, Ranked, Rules } from "../game/world";

/** Raised whenever old pages can no longer talk to the server. */
export const PROTOCOL = 2;

export type Mode = Rules["mode"];
/** A character to be made. */
export interface NewChar { name: string; species: string; job: string; weapon?: string }
/** One that exists. */
export interface CharInfo { id: string; name: string; title: string; xl: number; place: string; played: number }
export interface RoomInfo { code: string; hardcore: boolean; members: string[]; place: string; played: number }
/** `bot`: played by the computer, and how to name it when it has to go. */
export interface LobbySeat { name: string; title?: string; ready: boolean; host: boolean; online: boolean; you: boolean; bot?: string }
export interface ScoreRow { rank: number; name: string; title: string; points: number; xl: number; depth: number; runes: number; kills: number; alive: boolean; you: boolean }

/** Somebody who can be watched. `id` is only good for that. `room`: none if it is private. */
export interface WatchInfo { id: string; name: string; title: string; xl: number; place: string; mode: Mode; room?: string; hardcore: boolean; watched: number }

export type ToServer =
  /** Who you are: the token of a guest or account, if you have one. `shy`: nobody may watch you play. */
  | { m: "hello"; v: number; token?: string; shy?: boolean }
  | { m: "shy"; on: boolean }
  /** Who can be watched, and watching one of them until "quit". */
  | { m: "players" }
  | { m: "watch"; id: string }
  /** The server's lists: your characters of a mode, your co-op rooms, the best of PvP. */
  | { m: "chars"; mode: Public }
  | { m: "rooms" }
  | { m: "scores"; mode?: Ranked; period?: Period }
  | { m: "delete"; id: string }
  /** Private Co-op: make a room, enter one, pick a character, and begin. */
  | { m: "create"; hardcore: boolean }
  | { m: "enter"; code: string }
  | { m: "pick"; char: NewChar }
  | { m: "ready"; on: boolean }
  | { m: "begin" }
  /** A player that the computer plays comes, with a character at random, or goes: before the game or during it. */
  | { m: "addbot" }
  | { m: "dropbot"; id: string }
  /** Public modes: play an existing character or a new one, in the fullest room or the one with this code. */
  | { m: "play"; mode: Public; id?: string; char?: NewChar; code?: string }
  /** Back to the menu. */
  | { m: "quit" }
  /** Where you are: position, yaw and pitch, and the number of the last warp you know of. */
  | { m: "at"; a: [number, number, number, number, number] }
  /** Snapshots have arrived, up to this one. */
  | { m: "got"; n: number }
  | { m: "do"; c: Cmd }
  /** The answer to a question. */
  | { m: "say"; id: number; v?: string }
  /** To everybody in the room. What you speak comes as bytes instead; see speech.ts. */
  | { m: "chat"; text: string }
  /** What your browser understood of what you said aloud: for those who can hear you. */
  | { m: "words"; text: string }
  /** Whether you want to hear the others' voices. */
  | { m: "voice"; hear: boolean }
  | { m: "ping"; t: number };

export type ToClient =
  /** `resume`: your character is still in the dungeon, and you are back in it. `online`: how many play in public. */
  | { m: "welcome"; token: string; resume: boolean; online: Record<Public, number> }
  | { m: "no"; why: string; fatal?: boolean }
  | { m: "chars"; mode: Public; list: CharInfo[] }
  | { m: "rooms"; list: RoomInfo[] }
  | { m: "scores"; mode: Ranked; period: Period; list: ScoreRow[] }
  | { m: "players"; list: WatchInfo[] }
  | { m: "lobby"; code: string; hardcore: boolean; started: boolean; seats: LobbySeat[] }
  /** `watch`: you only look on; this is whom you asked for. */
  | { m: "start"; watch?: string; mode: Mode; code: string; uid: number; rules: Rules; char: { name: string; species: string; job: string; bar: unknown[]; sel: number; seen: string[] } }
  | { m: "s"; s: Snap }
  | { m: "ask"; id: number; title: string; opts: { key: string; label: string; value: string }[] }
  | { m: "target"; kind: ReadTarget; scroll?: number }
  | { m: "shop"; shop: Shop }
  | { m: "altar"; god: string }
  /** You are at a waypoint: show where you can go from it. */
  | { m: "waypoints" }
  /** The character is gone for good, or has won. `again`: the room goes on, and takes a new character. */
  /** `stats`: what they did, for the card of a win. `goOn`: the character carries on (PvE Public Co-op), so the card only closes. */
  | { m: "end"; over: string; cause: string; title: string; xl: number; place: string; again: boolean; points?: number; rank?: number; mode?: Mode; ranks?: Record<Period, number>; stats?: RunStats; goOn?: boolean }
  | { m: "chat"; uid: number; name: string; text: string }
  | { m: "words"; uid: number; text: string }
  | { m: "left"; why?: string }
  /** Nothing done for a long while: logged off in `secs` unless something is; 0, the warning is over. */
  | { m: "afk"; secs: number }
  | { m: "pong"; t: number };

/** Somebody's condition, for the party list and the map. */
export interface Mate {
  uid: number; name: string; title: string; xl: number; hp: number; maxHp: number; mp: number; maxMp: number;
  place: string; level: string; x: number; y: number; over: boolean; away: boolean; ally: boolean; pvp: boolean; invited?: boolean; sitting?: boolean;
  /** As in LobbySeat. */
  bot?: string;
}

/** A creature: only what has changed since the last time. */
export interface MonSnap {
  u: number;
  /** Its kind, or a whole definition where that isn't Crawl's own. */
  d?: string | Record<string, unknown>;
  x?: number; y?: number; h?: number; hm?: number; t?: string; s?: string;
  w?: Item | null; a?: Item | null; st?: string[]; n?: string; f?: number; gx?: number; gy?: number; sm?: boolean;
  /** Seen, not just glimpsed. */
  v?: boolean;
  /** A blow begins, and takes this long. */
  an?: number;
  /** And isn't a blow, but this. */
  ah?: "shoot" | "throw" | "cast";
  /** The player it serves. */
  lo?: number;
  /** Players. */
  p?: { name: string; species: string; job: string; xl: number; pvp: boolean; party: number; hat: string; off: Item | null; cloak?: string; hands?: string; feet?: string };
  yw?: number;
  /** Colour of the spell they are getting ready, or -1. */
  ca?: number;
}
export interface ProjSnap { id: number; x: number; y: number; z: number; dx: number; dy: number; v: number; c: number; sz: number; fl: string; n: string; en?: boolean; b?: boolean; it?: Item; la?: boolean; o?: number; br?: string }

export interface Snap {
  /** Its number; see "got". */
  n: number;
  t: number;
  /** Where you are according to the server, and the number of the last warp (being put elsewhere). */
  me: [number, number, number, number];
  /** For those who look on: up or down. */
  pt?: number;
  /** A new level, and all that is known of it. */
  l?: unknown;
  /** Changed cells, and newly explored ones as runs: first, how many, ... */
  f?: number[];
  x?: number[];
  p?: Record<string, unknown>;
  g?: Record<string, unknown>;
  m?: MonSnap[];
  mx?: number[];
  i?: unknown[];
  ix?: number[];
  pr?: ProjSnap[];
  px?: number[];
  e?: unknown[];
  s?: unknown[];
  /** Clouds and markers by cell: what is there, or null. */
  c?: [number, string | null][];
  k?: [number, string | null][];
  tr?: [number, unknown][];
  ch?: number[];
  /** Pieces of puzzles and scenes that have changed, whole, by index; puzzles solved since. */
  pc?: [number, unknown][];
  pz?: number[];
  /** Stains and remains (game/marks.ts): new or changed ones, and the ids of those that are gone. */
  mk?: { s?: unknown[]; r?: unknown[]; x?: number[] };
  /** The weather blowing in: its kind ("" for none) and until when. */
  wx?: [string, number];
  /** Fliers on their way in from the sky, whenever that changes: as level.incoming. */
  ar?: { id: string; b: number; from: number; at: number }[];
  o?: unknown[];
  msg?: [Message["text"], Message["colour"]][];
  /** The others: what has changed about them, and who has gone. `all`: forget whom you knew. */
  mates?: { all?: boolean; on: (Partial<Mate> & { uid: number })[]; off?: number[] };
  shop?: Shop;
}
