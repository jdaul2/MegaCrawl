// What build this is, and what has changed: put in by vite.config.ts from git when the game is built.
declare const __MEGACRAWL_BUILD__: { version: string; commit: string; date: string; log: { h: string; d: string; s: string; b: string[] }[] } | undefined;

export const BUILD = typeof __MEGACRAWL_BUILD__ === "undefined" ? { version: "dev", commit: "", date: "", log: [] } : __MEGACRAWL_BUILD__;
