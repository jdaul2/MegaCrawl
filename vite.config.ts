import { execSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { defineConfig } from "vite";
import { markSpoilers } from "./tools/spoilers";

/** The version, and what changed in each commit, from git when the game is built: shown in the main menu. */
function buildInfo(): { version: string; commit: string; date: string; log: { h: string; d: string; s: string; b: string[] }[] } {
  const base = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version.split(".").slice(0, 2).join(".");
  try {
    const git = (args: string) => execSync(`git ${args}`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const count = git("rev-list --count HEAD"), commit = git("rev-parse --short HEAD");
    // Each commit: its short hash, its day, its subject, and the points listed under it. Who made it is left out. What gives a secret away is marked ||like this||.
    const log = git("log -n 400 --date=short --format=%x1e%h%x1f%ad%x1f%s%x1f%b").split("\x1e").filter(Boolean).map((c) => {
      const [h, d, s, body] = c.split("\x1f");
      // A point may go on over the lines after it, indented.
      const b: string[] = [];
      let on = false;
      for (const l of (body ?? "").split("\n")) {
        if (l.startsWith("- ")) { b.push(l.slice(2).trim()); on = true; }
        else if (on && /^\s+\S/.test(l)) b[b.length - 1] += ` ${l.trim()}`;
        else on = false;
      }
      return { h, d, s: markSpoilers(s.trim()), b: b.map(markSpoilers) };
    });
    return { version: `${base}.${count}`, commit, date: log[0]?.d ?? "", log };
  } catch {
    return { version: `${base}.0`, commit: "", date: "", log: [] };
  }
}

export default defineConfig({
  // Opened as "d:\..." the project's real path is still "D:\...". Vite changes how it resolves paths on Windows shortly
  // after starting, so a build could bundle modules twice, once per spelling (and leave one copy of DATA unloaded).
  root: realpathSync.native(process.cwd()),
  define: { __MEGACRAWL_BUILD__: JSON.stringify(buildInfo()) },
  base: "./",
  // `npm run server` beside `npm run dev`: online play goes through the same address.
  server: { port: 5173, open: false, proxy: { "/ws": { target: "ws://127.0.0.1:8787", ws: true } } },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
