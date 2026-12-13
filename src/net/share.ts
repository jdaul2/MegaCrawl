// Recordings shared through the game's server (server/replays.ts): one sent gives a link; a link (or the code in it) pasted under
// Replays fetches it and keeps it here for good. The server keeps them only until it needs the room, the oldest first.
// Only the code is taken from what is pasted: a recording is only ever fetched from the game's own server.
import { serverUrl } from "../ui/options";
import { type DemoRecord, demoSecs, keepDemo, readDemo, setDemoLink, wholeFile } from "./demo";

/** The most a recording sent to the server may be. */
export const SHARE_MOST = 5 * 1024 * 1024;
/** The most one fetched may unpack to (the server refuses more). */
const UNPACKED = 300 * 1024 * 1024;
const CODE = /^[A-Za-z0-9_-]{22}$/;

/** The game's server, over HTTP: the same place online play goes. */
export function apiBase(): string {
  const u = new URL(serverUrl());
  u.protocol = u.protocol === "wss:" ? "https:" : "http:";
  return u.origin;
}

/** The link to a recording sent. */
export const shareLink = (code: string) => `${apiBase()}/?replay=${code}`;

/** The code in a link, or the code itself; undefined if there is none. */
export function shareCode(text: string): string | undefined {
  const t = text.trim();
  if (CODE.test(t)) return t;
  const m = /[?&]replay=([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/.exec(t);
  return m?.[1];
}

async function why(r: Response): Promise<string> {
  try { const j = (await r.json()) as { error?: unknown }; if (typeof j.error === "string") return j.error.slice(0, 300); } catch { /* none given */ }
  return `the server said ${r.status}`;
}

/** Sends a recording; gives its link, which is also kept with it. */
export async function shareDemo(d: DemoRecord): Promise<string> {
  const blob = await wholeFile(d);
  if (blob.size > SHARE_MOST) throw new Error(`it is ${(blob.size / 1e6).toFixed(1)} MB, and a recording sent to the server can be ${SHARE_MOST / 1024 / 1024} MB at most`);
  let r: Response;
  try { r = await fetch(`${apiBase()}/api/replays`, { method: "POST", body: blob, headers: { "content-type": "application/octet-stream" } }); }
  catch { throw new Error("the server couldn't be reached"); }
  if (!r.ok) throw new Error(await why(r));
  const { code } = (await r.json()) as { code?: unknown };
  if (typeof code !== "string" || !CODE.test(code)) throw new Error("the server's answer made no sense");
  const link = shareLink(code);
  await setDemoLink(d.id, link).catch(() => undefined);
  return link;
}

/** Fetches a shared recording by its link or code, checks it, and keeps it here for good. */
export async function fetchShared(text: string): Promise<DemoRecord> {
  const code = shareCode(text);
  if (!code) throw new Error("that isn't a link to a recording, nor its code");
  let r: Response;
  try { r = await fetch(`${apiBase()}/api/replays/${code}`); }
  catch { throw new Error("the server couldn't be reached"); }
  if (!r.ok) throw new Error(await why(r));
  if (Number(r.headers.get("content-length")) > SHARE_MOST) throw new Error("it is bigger than any recording the server keeps");
  // Read no more than a shared recording can be, whatever is sent.
  const reader = r.body!.getReader(), parts: Uint8Array<ArrayBuffer>[] = [];
  let n = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > SHARE_MOST) { void reader.cancel(); throw new Error("it is bigger than any recording the server keeps"); }
    parts.push(value as Uint8Array<ArrayBuffer>);
  }
  const blob = new Blob(parts, { type: "application/octet-stream" });
  const { header, lines } = await readDemo(blob, UNPACKED);
  const now = Date.now();
  const d: DemoRecord = { id: `demo:${now}`, title: String(header.title).slice(0, 300), made: now, secs: demoSecs(lines), size: blob.size, build: String(header.build).slice(0, 64), blob, link: shareLink(code), linked: now };
  await keepDemo(d);
  return d;
}
