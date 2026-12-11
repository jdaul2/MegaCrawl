// What the server keeps: accounts, characters, co-op rooms and the PvP scores, in one SQLite file. Everybody starts as a guest
// with a secret token in their browser; a real login can be attached to the same account later (the `login` column).
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { CharInfo, RoomInfo, ScoreRow } from "../src/net/protocol";
import type { Period, Ranked } from "../src/game/world";

/** How many a leaderboard shows: to be on it is to place. */
export const SHOWN = 50;
/** When a leaderboard's period began. */
export function since(p: Period, now = Date.now()): number {
  if (p === "all") return 0;
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  if (p === "week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.getTime();
}

export interface Score { points: number; xl: number; depth: number; runes: number; kills: number }

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const pack = (v: unknown) => gzipSync(JSON.stringify(v), { level: 4 });
const unpack = (b: Buffer) => JSON.parse(gunzipSync(b).toString()) as unknown;
/** Players that the computer plays. They have no account of their own, and only a place in their room. */
export const isBot = (account: string) => account.startsWith("bot:");
export const newId = (bytes = 9) => randomBytes(bytes).toString("base64url");

/** Codes to read out to each other: no letters or digits that are easily mixed up. */
export function newCode(): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return [...randomBytes(6)].map((b) => abc[b % abc.length]).join("");
}

export class Store {
  private db: Database.Database;

  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    const db = (this.db = new Database(file));
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
    db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, login TEXT UNIQUE, created INTEGER NOT NULL, seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS characters (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), mode TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL, xl INTEGER NOT NULL,
        place TEXT NOT NULL, played INTEGER NOT NULL, data BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS characters_by_account ON characters(account, mode);
      CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, hardcore INTEGER NOT NULL, place TEXT NOT NULL, played INTEGER NOT NULL, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS members (code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE, account TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (code, account));
      CREATE TABLE IF NOT EXISTS scores (id TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL, points INTEGER NOT NULL, xl INTEGER NOT NULL, depth INTEGER NOT NULL,
        runes INTEGER NOT NULL, kills INTEGER NOT NULL, alive INTEGER NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS scores_by_points ON scores(points DESC);
      CREATE TABLE IF NOT EXISTS slain (killer TEXT NOT NULL, victim TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (killer, victim));
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    // Scores from before there was more than one leaderboard are PvP's.
    if (!(db.prepare("PRAGMA table_info(scores)").all() as { name: string }[]).some((c) => c.name === "mode")) db.exec("ALTER TABLE scores ADD COLUMN mode TEXT NOT NULL DEFAULT 'pvp'");
    db.exec("CREATE INDEX IF NOT EXISTS scores_by_mode ON scores(mode, points DESC)");
    db.pragma("foreign_keys = ON");
  }

  close(): void { this.db.close(); }
  /** A copy of the whole database that can be taken while the server runs. */
  async backup(to: string): Promise<void> { await this.db.backup(to); }
  /** Several changes at once, or none. */
  all(fn: () => void): void { this.db.transaction(fn)(); }

  get(k: string): string | undefined { return (this.db.prepare("SELECT v FROM meta WHERE k = ?").get(k) as { v: string } | undefined)?.v; }
  set(k: string, v: string): void { this.db.prepare("INSERT INTO meta VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").run(k, v); }

  // ------------------------------------------------------------------ accounts

  /** The account a token belongs to. */
  account(token: string): string | undefined {
    const a = this.db.prepare("SELECT id FROM accounts WHERE token = ?").get(hash(token)) as { id: string } | undefined;
    if (a) this.db.prepare("UPDATE accounts SET seen = ? WHERE id = ?").run(Date.now(), a.id);
    return a?.id;
  }

  newAccount(): { id: string; token: string } {
    const id = newId(), token = newId(24), now = Date.now();
    this.db.prepare("INSERT INTO accounts (id, token, created, seen) VALUES (?, ?, ?, ?)").run(id, hash(token), now, now);
    return { id, token };
  }

  // ------------------------------------------------------------------ characters

  characters(account: string, mode: string): CharInfo[] {
    return this.db.prepare("SELECT id, name, title, xl, place, played FROM characters WHERE account = ? AND mode = ? ORDER BY played DESC").all(account, mode) as CharInfo[];
  }

  character(id: string, account: string, mode: string): unknown {
    const c = this.db.prepare("SELECT data FROM characters WHERE id = ? AND account = ? AND mode = ?").get(id, account, mode) as { data: Buffer } | undefined;
    return c && unpack(c.data);
  }

  saveCharacter(account: string, mode: string, c: Omit<CharInfo, "played">, data: unknown): void {
    this.db.prepare(`INSERT INTO characters (id, account, mode, name, title, xl, place, played, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET title = excluded.title, xl = excluded.xl, place = excluded.place, played = excluded.played, data = excluded.data`)
      .run(c.id, account, mode, c.name, c.title, c.xl, c.place, Date.now(), pack(data));
  }

  deleteCharacter(id: string, account: string): void { this.db.prepare("DELETE FROM characters WHERE id = ? AND account = ?").run(id, account); }

  // ------------------------------------------------------------------ co-op rooms

  rooms(account: string): RoomInfo[] {
    const rows = this.db.prepare("SELECT r.code, r.hardcore, r.place, r.played FROM rooms r JOIN members m ON m.code = r.code WHERE m.account = ? ORDER BY r.played DESC").all(account) as (RoomInfo & { hardcore: unknown })[];
    const names = this.db.prepare("SELECT name FROM members WHERE code = ?").pluck();
    return rows.map((r) => ({ ...r, hardcore: !!r.hardcore, members: names.all(r.code) as string[] }));
  }

  room(code: string): { hardcore: boolean; data: unknown; members: Map<string, string> } | undefined {
    const r = this.db.prepare("SELECT hardcore, data FROM rooms WHERE code = ?").get(code) as { hardcore: number; data: Buffer } | undefined;
    if (!r) return undefined;
    const m = this.db.prepare("SELECT account, name FROM members WHERE code = ?").all(code) as { account: string; name: string }[];
    return { hardcore: !!r.hardcore, data: unpack(r.data), members: new Map(m.map((x) => [x.account, x.name])) };
  }

  hasRoom(code: string): boolean { return !!this.db.prepare("SELECT 1 FROM rooms WHERE code = ?").get(code); }

  saveRoom(code: string, hardcore: boolean, place: string, members: Map<string, string>, data: unknown): void {
    const blob = pack(data);
    this.all(() => {
      this.db.prepare(`INSERT INTO rooms VALUES (?, ?, ?, ?, ?) ON CONFLICT (code) DO UPDATE SET place = excluded.place, played = excluded.played, data = excluded.data`).run(code, hardcore ? 1 : 0, place, Date.now(), blob);
      this.db.prepare("DELETE FROM members WHERE code = ?").run(code);
      const add = this.db.prepare("INSERT INTO members VALUES (?, ?, ?)");
      for (const [a, n] of members) add.run(code, a, n);
    });
  }

  deleteRoom(code: string): void { this.db.prepare("DELETE FROM rooms WHERE code = ?").run(code); }
  /** Leave a saved room for good; it goes when nobody is left but bots. */
  quitRoom(code: string, account: string): void {
    this.db.prepare("DELETE FROM members WHERE code = ? AND account = ?").run(code, account);
    this.db.prepare("DELETE FROM rooms WHERE code = ? AND NOT EXISTS (SELECT 1 FROM members WHERE code = rooms.code AND account NOT LIKE 'bot:%')").run(code);
  }

  // ------------------------------------------------------------------ PvP

  saveScore(id: string, account: string, mode: Ranked, name: string, title: string, s: Score, alive: boolean): void {
    this.db.prepare(`INSERT INTO scores (id, account, name, title, points, xl, depth, runes, kills, alive, at, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET
      points = excluded.points, xl = excluded.xl, depth = excluded.depth, runes = excluded.runes, kills = excluded.kills, alive = excluded.alive, at = excluded.at`)
      .run(id, account, name, title, s.points, s.xl, s.depth, s.runes, s.kills, alive ? 1 : 0, Date.now(), mode);
  }

  /** The best of a leaderboard. A week begins on Monday, and a day at midnight, in UTC. */
  scores(account: string, mode: Ranked = "pvp", period: Period = "all", n = SHOWN): ScoreRow[] {
    const rows = this.db.prepare("SELECT account, name, title, points, xl, depth, runes, kills, alive FROM scores WHERE mode = ? AND points > 0 AND at >= ? ORDER BY points DESC, at LIMIT ?")
      .all(mode, since(period), n) as (ScoreRow & { account: string; alive: unknown })[];
    return rows.map(({ account: a, ...r }, i) => ({ ...r, rank: i + 1, alive: !!r.alive, you: a === account }));
  }

  /** Where a score stands on each of a mode's leaderboards. */
  ranks(mode: Ranked, points: number): Record<Period, number> {
    const at = (p: Period) => 1 + (this.db.prepare("SELECT COUNT(*) AS n FROM scores WHERE mode = ? AND points > ? AND at >= ?").get(mode, points, since(p)) as { n: number }).n;
    return { all: at("all"), week: at("week"), day: at("day") };
  }

  /** One player kills another. Returns how often that has happened before, in the last week or so. */
  slay(killer: string, victim: string): number {
    const week = 7 * 86400e3, now = Date.now();
    const had = this.db.prepare("SELECT n, at FROM slain WHERE killer = ? AND victim = ?").get(killer, victim) as { n: number; at: number } | undefined;
    const before = had && now - had.at < week ? had.n : 0;
    this.db.prepare("INSERT INTO slain VALUES (?, ?, ?, ?) ON CONFLICT (killer, victim) DO UPDATE SET n = excluded.n, at = excluded.at").run(killer, victim, before + 1, now);
    return before;
  }
}
