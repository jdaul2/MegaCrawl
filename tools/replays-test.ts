// The server's shared recordings (server/replays.ts): kept and given back, and everything that should be refused, refused.
// npx tsx tools/replays-test.ts
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { LIMITS, Replays } from "../server/replays";

let failed = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

const dir = mkdtempSync(join(tmpdir(), "replays-"));
const limits = { ...LIMITS, most: 200_000, room: 500_000, keepFree: 0, unpacked: 5_000_000, perTen: 100, perDay: 1000, allHour: 1000, allHourBytes: 1e9, fetchTen: 1000, fetchAllHour: 10000, slowest: 1500 };
let store = new Replays(dir, limits);
let who = "1.1.1.1", welcome = true;
const server = createServer((req, res) => {
  const path = (req.url ?? "/").split("?")[0];
  store.handle(req, res, path, who, welcome);
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
const port = (server.address() as { port: number }).port;

/** A call to the server: status and body. `len`: a content-length to claim instead of the real one. */
function call(method: string, path: string, body?: Buffer, o: { len?: number; slow?: boolean } = {}): Promise<{ status: number; body: Buffer; head: Record<string, unknown> }> {
  return new Promise((ok) => {
    const headers: Record<string, string> = { "content-type": "application/octet-stream" };
    if (body && o.len !== -1) headers["content-length"] = String(o.len ?? body.length);
    if (o.len === -1) headers["transfer-encoding"] = "chunked";
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (c: Buffer) => parts.push(c));
      res.on("end", () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(parts), head: res.headers }));
      res.on("error", () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(parts), head: res.headers }));
    });
    req.on("error", () => ok({ status: -1, body: Buffer.alloc(0), head: {} }));
    if (o.slow && body) { req.write(body.subarray(0, 10)); return; }
    if (body) req.end(body); else req.end();
  });
}

const header = (extra: object = {}) => JSON.stringify({ kind: "megacrawl-demo", v: 2, build: "test", made: 1, title: "Tester the Human Fighter", start: { m: "start" }, ...extra });
const demo = (lines: number, extra: object = {}) => gzipSync(`${header(extra)}\n${Array.from({ length: lines }, (_, i) => JSON.stringify([i / 30, { n: i, r: Math.random() }])).join("\n")}\n`);

// Kept and given back.
const one = demo(100);
const sent = await call("POST", "/api/replays", one);
const code = (JSON.parse(sent.body.toString() || "{}") as { code?: string }).code ?? "";
check(sent.status === 201 && /^[A-Za-z0-9_-]{22}$/.test(code), `a recording is kept under a code (${sent.status} ${code})`);
const got = await call("GET", `/api/replays/${code}`);
check(got.status === 200 && got.body.equals(one), "and given back the same");
check(got.head["content-disposition"] === `attachment; filename="megacrawl-${code}.dem"` && got.head["x-content-type-options"] === "nosniff", "as a file to save, never as a page");

// Refused.
check((await call("GET", "/api/replays/AAAAAAAAAAAAAAAAAAAAAA")).status === 404, "an unknown code: not found");
check((await call("GET", "/api/replays/../../etc/passwd")).status === 404, "a path for a code: not found");
check((await call("GET", `/api/replays/${code}.dem`)).status === 404, "a code with more on it: not found");
check((await call("POST", "/api/replays", Buffer.from("hello there, not a recording at all"))).status === 422, "not gzip: refused");
check((await call("POST", "/api/replays", gzipSync("just some text\nand more\n"))).status === 422, "gzip, but not a recording: refused");
check((await call("POST", "/api/replays", gzipSync(`${header({ kind: "something-else" })}\n`))).status === 422, "another kind of file: refused");
check((await call("POST", "/api/replays", gzipSync(`${header({ title: "x".repeat(400) })}\n`))).status === 422, "a title too long: refused");
check((await call("POST", "/api/replays", one.subarray(0, one.length - 30))).status === 422, "cut short: refused");
const bomb = gzipSync(Buffer.concat([Buffer.from(`${header()}\n`), Buffer.alloc(20_000_000, 32)]));
check(bomb.length < limits.most, `a small file (${bomb.length} bytes)...`);
check((await call("POST", "/api/replays", bomb)).status === 422, "...that unpacks to far too much: refused");
const big = Buffer.concat([demo(10), Buffer.alloc(limits.most, 1)]);
check((await call("POST", "/api/replays", big)).status === 413, "too big: refused before it is read");
check((await call("POST", "/api/replays", big, { len: 1000 })).status !== 201, "more than it said it would be: refused");
check((await call("POST", "/api/replays", one, { len: -1 })).status === 411, "no size given: refused");
check((await call("POST", "/api/replays", one, { slow: true })).status === 408, "one that never finishes arriving: given up on");
check((await call("PUT", "/api/replays", one)).status === 405, "not POST: refused");
check((await call("DELETE", `/api/replays/${code}`)).status === 405, "nobody can delete one");
welcome = false;
check((await call("POST", "/api/replays", one)).status === 403 && (await call("GET", `/api/replays/${code}`)).status === 403, "from another website: refused");
welcome = true;
check(!readdirSync(dir).some((f) => f.endsWith(".part")), "nothing half-written left behind");

// How often.
store = new Replays(dir, { ...limits, perTen: 3 });
who = "2.2.2.2";
const tries: number[] = [];
for (let i = 0; i < 5; i++) tries.push((await call("POST", "/api/replays", demo(20))).status);
check(tries.join() === "201,201,201,429,429", `one address can send so many (${tries.join()})`);
who = "3.3.3.3";
check((await call("POST", "/api/replays", demo(20))).status === 201, "another address still can");
store = new Replays(dir, { ...limits, fetchTen: 2 });
const fetches: number[] = [];
for (let i = 0; i < 3; i++) fetches.push((await call("GET", `/api/replays/${code}`)).status);
check(fetches.join() === "200,200,429", `and fetch so many (${fetches.join()})`);
store = new Replays(dir, { ...limits, allHour: 1 });
who = "4.4.4.4";
check((await call("POST", "/api/replays", demo(20))).status === 201 && (await call("POST", "/api/replays", demo(20))).status === 503, "everybody together can send so many");

// Room: the oldest go first.
rmSync(dir, { recursive: true, force: true });
store = new Replays(dir, { ...limits, room: 100_000 });
const codes: string[] = [];
for (let i = 0; i < 8; i++) {
  const r = await call("POST", "/api/replays", demo(1500, { made: i }));
  codes.push((JSON.parse(r.body.toString()) as { code: string }).code);
  await new Promise((ok) => setTimeout(ok, 15));
}
const kept = await Promise.all(codes.map(async (c) => (await call("GET", `/api/replays/${c}`)).status));
const firstKept = kept.indexOf(200);
check(firstKept > 0 && kept.slice(firstKept).every((s) => s === 200) && kept.slice(0, firstKept).every((s) => s === 404), `when there is no room the oldest go first (${kept.join()})`);
check(store.stats.replays < 8 && store.stats.replays >= 4, `and they come to no more than the room (${store.stats.replays} kept)`);
// Again after the server starts again.
const again = new Replays(dir, limits);
check(again.stats.replays === store.stats.replays, "the server knows them again when it starts again");

server.close();
rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
