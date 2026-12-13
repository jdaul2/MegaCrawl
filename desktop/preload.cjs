// What the desktop build gives the game, as window.megacrawlDesktop (src/desktop.ts): its files and its window, nothing more.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

let closing = null;
// The window is closing (Alt+F4, Steam's Stop): the game saves first, and then says so.
ipcRenderer.on("app:closing", async () => {
  try { if (closing) await closing(); } finally { ipcRenderer.send("app:closed"); }
});

contextBridge.exposeInMainWorld("megacrawlDesktop", {
  platform: process.platform,
  kv: {
    all: () => ipcRenderer.sendSync("kv:all"),
    set: (k, v) => { ipcRenderer.sendSync("kv:set", String(k), String(v)); },
    remove: (k) => { ipcRenderer.sendSync("kv:remove", String(k)); },
  },
  save: {
    read: () => ipcRenderer.invoke("save:read"),
    write: (summary, data) => ipcRenderer.invoke("save:write", summary, data),
    remove: () => ipcRenderer.invoke("save:remove"),
  },
  fullscreen: (on) => ipcRenderer.sendSync("window:fullscreen", on),
  quit: () => ipcRenderer.send("app:quit"),
  onClosing: (fn) => { closing = typeof fn === "function" ? fn : null; },
});
