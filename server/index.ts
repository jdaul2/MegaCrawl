// MegaCrawl's server: the website, and the games people play together. Settings are environment variables:
//   PORT (8787), HOST (127.0.0.1: only a proxy on the same machine can reach it), DATA_DIR (server-data),
//   SITE_DIR (dist), ORIGINS (pages allowed to connect, separated by commas; the server's own if not set),
//   TRUST_PROXY (1: a proxy such as Caddy says who is calling), BACKUP_HOURS (6; 0: none),
//   GUESTS_PER_HOUR (30: new players from one address), REPLAY_GB (5: room for recordings people share, server/replays.ts)
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { type IncomingMessage, createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { WebSocketServer } from "ws";
import { loadData } from "../src/data";
import { Store } from "./db";
import { Hub } from "./hub";
import { LIMITS, Replays } from "./replays";

const env = process.env;
const PORT = Number(env.PORT ?? 8787), HOST = env.HOST ?? "127.0.0.1";
const SITE = resolve(env.SITE_DIR ?? "dist"), KEEP = resolve(env.DATA_DIR ?? "server-data");
const DATA_JSON = [join(SITE, "data"), resolve("public/data")].find((d) => existsSync(join(d, "monsters.json")));
if (!DATA_JSON) throw new Error("The game's data isn't there. Build the site first: npm run build");

await loadData(undefined, async (n) => JSON.parse(readFileSync(join(DATA_JSON, `${n}.json`), "utf8")));
const store = new Store(join(KEEP, "megacrawl.db"));
const hub = new Hub(store, { guests: Number(env.GUESTS_PER_HOUR) || undefined });
const replays = new Replays(join(KEEP, "replays"), { ...LIMITS, room: (Number(env.REPLAY_GB) || 5) * 1024 ** 3 });

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

const http = createServer((req, res) => {
  let path: string;
  try { path = decodeURIComponent((req.url ?? "/").split("?")[0]); } catch { res.writeHead(400).end(); return; }
  if (path === "/health") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ ok: true, upSeconds: Math.round(process.uptime()), ...hub.stats, ...replays.stats }));
    return;
  }
  if (path === "/api/replays" || path.startsWith("/api/replays/")) { replays.handle(req, res, path, caller(req), welcome(req)); return; }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
  const file = join(SITE, normalize(path === "/" ? "/index.html" : path));
  if (!file.startsWith(SITE + sep) || path.includes("\0") || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { "content-type": "text/plain" }).end("Not found"); return; }
  const at = statSync(file), tag = `"${at.size.toString(36)}-${Math.floor(at.mtimeMs).toString(36)}"`;
  // Files in assets/ have their contents in their name.
  const head = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", etag: tag, "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache", "x-content-type-options": "nosniff" };
  if (req.headers["if-none-match"] === tag) { res.writeHead(304, head).end(); return; }
  res.writeHead(200, { ...head, "content-length": at.size });
  if (req.method === "HEAD") res.end();
  else createReadStream(file).on("error", () => res.destroy()).pipe(res);
});

const allowed = env.ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean);
function welcome(req: IncomingMessage): boolean {
  const from = req.headers.origin;
  if (!from) return true; // not a browser
  if (from === "app://megacrawl") return true; // the desktop game (desktop/main.cjs); no web page can claim this origin
  if (allowed) return allowed.includes(from);
  try { const h = new URL(from).hostname; return h === new URL(`http://${req.headers.host}`).hostname || h === "localhost" || h === "127.0.0.1"; } catch { return false; }
}

// Not compressed: the messages are small, and compressing them took a third of the server's time.
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
http.on("upgrade", (req, socket, head) => {
  if ((req.url ?? "").split("?")[0] !== "/ws" || !welcome(req)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => hub.connect(ws, caller(req)));
});

/** Who is calling: the address the proxy (Caddy) saw, when there is one to trust. */
function caller(req: IncomingMessage): string {
  const proxied = env.TRUST_PROXY === "1" ? String(req.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim() : "";
  return proxied || req.socket.remoteAddress || "";
}

hub.run();
http.listen(PORT, HOST, () => console.log(`MegaCrawl listens on http://${HOST}:${PORT}, with its data in ${KEEP}`));

// Copies on the same machine, a week of them; deploy/backup.sh takes them elsewhere.
const hours = Number(env.BACKUP_HOURS ?? 6);
if (hours > 0) setInterval(() => {
  const dir = join(KEEP, "backups");
  mkdirSync(dir, { recursive: true });
  store.backup(join(dir, `megacrawl-${new Date().toISOString().slice(0, 13).replace("T", "-")}.db`)).then(() => {
    for (const f of readdirSync(dir).sort().slice(0, -Math.ceil((24 / hours) * 7))) rmSync(join(dir, f));
  }, (e) => console.error("backup failed:", e));
}, hours * 3600_000).unref();

// A line a minute for the log, while anybody is there.
setInterval(() => { if (hub.sessions.size) console.log(JSON.stringify(hub.stats)); }, 60_000).unref();

let stopping = false;
async function stop(why: string, code = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.log(`${why}: saving and stopping.`);
  await hub.stop();
  store.close();
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));
process.on("uncaughtException", (e) => { console.error(e); void stop("Uncaught exception", 1); });
process.on("unhandledRejection", (e) => console.error("unhandled:", e));
