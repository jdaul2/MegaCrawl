import { realpathSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  // Opened as "d:\..." the project's real path is still "D:\...". Vite changes how it resolves paths on Windows shortly
  // after starting, so a build could bundle modules twice, once per spelling (and leave one copy of DATA unloaded).
  root: realpathSync.native(process.cwd()),
  base: "./",
  // `npm run server` beside `npm run dev`: online play goes through the same address.
  server: { port: 5173, open: false, proxy: { "/ws": { target: "ws://127.0.0.1:8787", ws: true } } },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
