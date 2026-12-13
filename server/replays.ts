// Recordings (.dem files, src/net/demo.ts) put on the server to be shared by a link (src/net/share.ts): POST /api/replays gives a
// code, GET /api/replays/<code> gives the file back. They aren't kept for good: when all of them come to more than the room set
// aside, the oldest go first. Anybody can call this, so everything is limited: the size of one, how often one address and everybody
// together may send or fetch, how many are taken in at once and for how long, what one may unpack to, and the disk kept free.
import { randomBytes } from "node:crypto";
import { createReadStream, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { rename, statfs, unlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { createGunzip } from "node:zlib";

export interface ReplayLimits {
  /** Bytes one file may be. */
  most: number;
  /** Bytes all of them may come to; past that the oldest go. */
  room: number;
  /** Bytes of disk left free whatever happens. */
  keepFree: number;
  /** What one file may unpack to: more is not a recording but something made to fill the memory. */
  unpacked: number;
  /** Sent from one address: so many in ten minutes, and in a day. */
  perTen: number;
  perDay: number;
  /** Sent by everybody in an hour: so many, and so many bytes. */
  allHour: number;
  allHourBytes: number;
  /** Fetched by one address in ten minutes, and by everybody in an hour. */
  fetchTen: number;
  fetchAllHour: number;
  /** Taken in at once. */
  atOnce: number;
  /** Milliseconds a file may take to arrive. */
  slowest: number;
}

export const LIMITS: ReplayLimits = {
  most: 5 * 1024 * 1024, room: 5 * 1024 ** 3, keepFree: 2 * 1024 ** 3, unpacked: 300 * 1024 * 1024,
  perTen: 5, perDay: 20, allHour: 300, allHourBytes: 1024 ** 3, fetchTen: 60, fetchAllHour: 3000, atOnce: 4, slowest: 30_000,
};

const CODE = /^[A-Za-z0-9_-]{22}$/;
const TEN = 600_000, HOUR = 3_600_000, DAY = 86_400_000;

/** Times something was done, by whom, forgotten once they are too old to matter. */
class Count {
  private seen = new Map<string, { t: number; n: number }[]>();
  private swept = 0;

  /** How many (weighed by `n`) `who` has done in the last `ms`. */
  sum(who: string, ms: number, now = Date.now()): number {
    return (this.seen.get(who) ?? []).reduce((a, x) => a + (x.t > now - ms ? x.n : 0), 0);
  }

  add(who: string, n = 1, now = Date.now()): void {
    const l = this.seen.get(who) ?? [];
    l.push({ t: now, n });
    this.seen.set(who, l);
    // Now and then, everybody's old ones are forgotten.
    if (now - this.swept > TEN) {
      this.swept = now;
      for (const [k, v] of this.seen) { const keep = v.filter((x) => x.t > now - DAY); if (keep.length) this.seen.set(k, keep); else this.seen.delete(k); }
    }
  }
}

type Reply = (code: number, body: unknown, head?: Record<string, string>) => void;

export class Replays {
  /** The oldest first. */
  private files: { code: string; size: number; at: number }[] = [];
  /** Each one's size, by code. */
  private codes = new Map<string, number>();
  private total = 0;
  private busy = 0;
  private sent = new Count();
  private sentBytes = new Count();
  private fetched = new Count();

  constructor(private dir: string, private limits: ReplayLimits = LIMITS) {
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) {
      const code = f.replace(/\.dem$/, "");
      if (f.endsWith(".dem") && CODE.test(code)) { const s = statSync(join(dir, f)); this.files.push({ code, size: s.size, at: s.mtimeMs }); }
      else if (f.endsWith(".part")) rmSync(join(dir, f), { force: true });
    }
    this.files.sort((a, b) => a.at - b.at);
    for (const f of this.files) { this.codes.set(f.code, f.size); this.total += f.size; }
  }

  get stats(): { replays: number; replayMb: number } { return { replays: this.files.length, replayMb: Math.round(this.total / 1e6) }; }

  /** `who`: the caller's address. `welcome`: whether the page calling may (or it isn't a page). */
  handle(req: IncomingMessage, res: ServerResponse, path: string, who: string, welcome: boolean): void {
    const origin = req.headers.origin;
    const cors: Record<string, string> = origin && welcome ? { "access-control-allow-origin": origin, vary: "Origin" } : {};
    const reply: Reply = (code, body, head = {}) => {
      if (res.headersSent) return;
      const text = JSON.stringify(body);
      res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...cors, ...head, "content-length": String(Buffer.byteLength(text)) });
      res.end(text);
    };
    if (!welcome) { reply(403, { error: "Not from this page." }); req.resume(); return; }
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...cors, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" }).end();
      return;
    }
    if (path === "/api/replays" && req.method === "POST") { void this.take(req, res, who, reply); return; }
    const code = path.slice("/api/replays/".length);
    if (path.startsWith("/api/replays/") && (req.method === "GET" || req.method === "HEAD")) { this.give(req, res, code, who, reply, cors); return; }
    reply(405, { error: "Not that way." });
    req.resume();
  }

  /** A file sent: checked, kept under a new code, and the oldest let go if there is no room. */
  private async take(req: IncomingMessage, res: ServerResponse, who: string, reply: Reply): Promise<void> {
    const L = this.limits, now = Date.now(), len = Number(req.headers["content-length"]);
    const refuse = (code: number, error: string, head?: Record<string, string>) => {
      reply(code, { error }, { connection: "close", ...head });
      // What is still coming isn't read.
      setTimeout(() => req.destroy(), 100).unref();
    };
    if (!Number.isInteger(len) || len <= 0) return refuse(411, "The size of the file has to be given.");
    if (len > L.most) return refuse(413, `A recording sent here can be ${L.most / 1024 / 1024} MB at most.`);
    if (this.sent.sum(who, TEN, now) >= L.perTen || this.sent.sum(who, DAY, now) >= L.perDay) return refuse(429, "You have sent a lot of recordings lately. Try again later.", { "retry-after": "600" });
    if (this.sent.sum("*", HOUR, now) >= L.allHour || this.sentBytes.sum("*", HOUR, now) + len > L.allHourBytes) return refuse(503, "Lots of recordings are being sent just now. Try again in a while.", { "retry-after": "900" });
    if (this.busy >= L.atOnce) return refuse(503, "The server is busy taking in other recordings. Try again in a minute.", { "retry-after": "60" });
    this.busy++;
    // Counted when it begins, so that failing ones count too.
    this.sent.add(who, 1, now);
    this.sent.add("*", 1, now);
    this.sentBytes.add("*", len, now);
    let part = "";
    try {
      const body = await this.read(req, len);
      const bad = await this.check(body);
      if (bad) return refuse(422, bad);
      const free = await statfs(this.dir).then((s) => s.bavail * s.bsize, () => 0);
      if (free < L.keepFree + body.length) return refuse(507, "The server has no room for recordings just now.");
      let code = randomBytes(16).toString("base64url");
      while (this.codes.has(code)) code = randomBytes(16).toString("base64url");
      part = join(this.dir, `${code}.part`);
      await writeFile(part, body, { flag: "wx" });
      await rename(part, join(this.dir, `${code}.dem`));
      part = "";
      this.files.push({ code, size: body.length, at: Date.now() });
      this.codes.set(code, body.length);
      this.total += body.length;
      await this.makeRoom();
      console.log(`replay ${code} kept: ${body.length} bytes; ${this.files.length} kept, ${Math.round(this.total / 1e6)} MB`);
      reply(201, { code });
    } catch (e) {
      const why = (e as Error).message;
      if (why === "too big") return refuse(413, `A recording sent here can be ${L.most / 1024 / 1024} MB at most.`);
      if (why === "too slow") return refuse(408, "The recording took too long to arrive.");
      if (why !== "gone") console.error("replay upload failed:", e);
      if (!res.headersSent) refuse(500, "The recording couldn't be kept.");
    } finally {
      this.busy--;
      if (part) await unlink(part).catch(() => undefined);
    }
  }

  /** The body, no more than it said it would be, and not too slowly. */
  private read(req: IncomingMessage, len: number): Promise<Buffer> {
    return new Promise((ok, fail) => {
      const chunks: Buffer[] = [];
      let n = 0, over = false;
      // Told so before the line is cut (take() cuts it).
      const timer = setTimeout(() => { over = true; req.pause(); fail(new Error("too slow")); }, this.limits.slowest);
      req.on("data", (c: Buffer) => {
        if (over) return;
        n += c.length;
        if (n > len || n > this.limits.most) { over = true; clearTimeout(timer); fail(new Error("too big")); req.pause(); return; }
        chunks.push(c);
      });
      req.on("end", () => { clearTimeout(timer); if (over) return; if (n !== len) fail(new Error("gone")); else ok(Buffer.concat(chunks)); });
      req.on("error", () => { clearTimeout(timer); if (!over) { over = true; fail(new Error("gone")); } });
      req.on("aborted", () => { clearTimeout(timer); if (!over) { over = true; fail(new Error("gone")); } });
    });
  }

  /** Why it isn't a recording, or "" if it is: gzip, whole, unpacking to no more than it should, with the header a recording has. */
  check(body: Buffer): Promise<string> {
    if (body.length < 20 || body[0] !== 0x1f || body[1] !== 0x8b) return Promise.resolve("That isn't a MegaCrawl recording.");
    return new Promise((ok) => {
      const z = createGunzip();
      let n = 0, head = "", headDone = false, finished = false;
      const end = (why: string) => { if (finished) return; finished = true; z.removeAllListeners("data"); z.destroy(); ok(why); };
      z.on("data", (c: Buffer) => {
        n += c.length;
        if (n > this.limits.unpacked) { end("That recording unpacks to far more than any recording."); return; }
        if (headDone) return;
        const at = c.indexOf(10);
        head += c.subarray(0, at < 0 ? c.length : at).toString("utf8");
        if (at >= 0) headDone = true;
        else if (head.length > 65536) end("That isn't a MegaCrawl recording.");
      });
      z.on("error", () => end("That recording is damaged: it may not have been finished."));
      z.on("end", () => {
        let h: { kind?: unknown; v?: unknown; title?: unknown; start?: unknown; build?: unknown } | undefined;
        try { h = JSON.parse(head) as typeof h; } catch { /* not one */ }
        const ok2 = headDone && h?.kind === "megacrawl-demo" && typeof h.v === "number" && typeof h.title === "string" && h.title.length <= 300 && typeof h.build === "string" && h.build.length <= 64
          && !!h.start && typeof h.start === "object";
        end(ok2 ? "" : "That isn't a MegaCrawl recording.");
      });
      z.end(body);
    });
  }

  /** While they come to more than the room for them, the oldest go. */
  private async makeRoom(): Promise<void> {
    while (this.total > this.limits.room && this.files.length > 1) {
      const f = this.files.shift()!;
      this.codes.delete(f.code);
      this.total -= f.size;
      await unlink(join(this.dir, `${f.code}.dem`)).catch(() => undefined);
    }
  }

  private give(req: IncomingMessage, res: ServerResponse, code: string, who: string, reply: Reply, cors: Record<string, string>): void {
    const L = this.limits, now = Date.now();
    if (this.fetched.sum(who, TEN, now) >= L.fetchTen) { reply(429, { error: "You have fetched a lot of recordings lately. Try again in a few minutes." }, { "retry-after": "300" }); return; }
    if (this.fetched.sum("*", HOUR, now) >= L.fetchAllHour) { reply(503, { error: "Lots of recordings are being fetched just now. Try again in a while." }, { "retry-after": "600" }); return; }
    if (!CODE.test(code) || !this.codes.has(code)) {
      reply(404, { error: "There is no recording with that code. Recordings sent to the server go after a while, the oldest first, to make room for new ones." });
      return;
    }
    this.fetched.add(who, 1, now);
    this.fetched.add("*", 1, now);
    const size = this.codes.get(code) ?? 0;
    res.writeHead(200, {
      "content-type": "application/octet-stream", "content-length": String(size), "content-disposition": `attachment; filename="megacrawl-${code}.dem"`,
      "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff", ...cors,
    });
    if (req.method === "HEAD") { res.end(); return; }
    createReadStream(join(this.dir, `${code}.dem`)).on("error", () => res.destroy()).pipe(res);
  }
}
