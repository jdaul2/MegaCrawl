// The desktop build (Steam): the game in its own window, without the browser around it.
// The game is the same as on the web, served from app://megacrawl/ out of the game/ folder next to this file.
// What it keeps (the settings, the saved game) goes into files under save/ in the user's data folder, which
// Steam Cloud copies between machines; see steam/README.md.
"use strict";
const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SCHEME = "app", HOST = "megacrawl";
const GAME = path.join(__dirname, "game");

app.setName("MegaCrawl");
// On Linux, Chromium's sandbox needs chrome-sandbox owned by root with the setuid bit, which a Steam install can't give it,
// and without it nothing starts. The window only ever shows the game's own files, so it goes without.
if (process.platform === "linux") app.commandLine.appendSwitch("no-sandbox");
// One copy at a time: two would write over each other's saves.
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

const KEEP = path.join(app.getPath("userData"), "save");
const SETTINGS = path.join(KEEP, "settings.json"), SUMMARY = path.join(KEEP, "game-summary.json"), GAMEFILE = path.join(KEEP, "game.json.gz");
const WINDOW = path.join(app.getPath("userData"), "window.json");
fs.mkdirSync(KEEP, { recursive: true });

/** Written whole or not at all: a crash or a power cut halfway leaves the last good copy. */
function writeSafely(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

/** What the game keeps in localStorage, as text by name. */
const settings = readJson(SETTINGS, {});
ipcMain.on("kv:all", (e) => { e.returnValue = settings; });
ipcMain.on("kv:set", (e, k, v) => {
  if (typeof k === "string" && typeof v === "string") { settings[k] = v; writeSafely(SETTINGS, JSON.stringify(settings)); }
  e.returnValue = true;
});
ipcMain.on("kv:remove", (e, k) => {
  if (typeof k === "string" && k in settings) { delete settings[k]; writeSafely(SETTINGS, JSON.stringify(settings)); }
  e.returnValue = true;
});

ipcMain.handle("save:read", () => {
  try { return { summary: fs.readFileSync(SUMMARY, "utf8"), data: fs.readFileSync(GAMEFILE) }; } catch { return null; }
});
ipcMain.handle("save:write", (_e, summary, data) => {
  if (typeof summary !== "string" || !(data instanceof Uint8Array)) throw new Error("not a saved game");
  // The game first: a summary without its game would offer to continue something that isn't there.
  writeSafely(GAMEFILE, data);
  writeSafely(SUMMARY, summary);
});
ipcMain.handle("save:remove", () => {
  for (const f of [SUMMARY, GAMEFILE]) try { fs.unlinkSync(f); } catch { /* not there */ }
});

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------

let win = null;
const shape = readJson(WINDOW, { fullscreen: true, width: 1600, height: 900 });
function keepShape() {
  if (!win) return;
  const b = win.isFullScreen() ? null : win.getNormalBounds();
  if (b) Object.assign(shape, { x: b.x, y: b.y, width: b.width, height: b.height });
  shape.fullscreen = win.isFullScreen();
  try { writeSafely(WINDOW, JSON.stringify(shape)); } catch { /* the default next time */ }
}

ipcMain.on("window:fullscreen", (e, on) => {
  if (win && typeof on === "boolean") win.setFullScreen(on);
  e.returnValue = win ? win.isFullScreen() : false;
});
ipcMain.on("app:quit", () => { if (win) win.close(); else app.quit(); });

function open() {
  win = new BrowserWindow({
    title: "MegaCrawl",
    width: shape.width, height: shape.height, x: shape.x, y: shape.y,
    minWidth: 960, minHeight: 540,
    fullscreen: !!shape.fullscreen,
    backgroundColor: "#000000",
    // Windows takes the icon from the program itself; Linux needs to be given it.
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Sounds start before the first click, as they do once a page has been played in.
      autoplayPolicy: "no-user-gesture-required",
      backgroundThrottling: false,
    },
  });
  win.removeMenu();
  win.once("ready-to-show", () => win.show());
  // Before it closes, the game is given a moment to save what is being played.
  let saved = false;
  win.on("close", (event) => {
    keepShape();
    if (saved || !win) return;
    event.preventDefault();
    const done = () => { if (saved) return; saved = true; if (win) win.close(); };
    ipcMain.once("app:closed", done);
    setTimeout(done, 5000);
    win.webContents.send("app:closing");
  });
  win.on("closed", () => { win = null; });

  // F11 and Alt+Enter: full screen or a window. Ctrl+Shift+I: the developer tools, only when not packaged.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11" || (input.key === "Enter" && input.alt)) { win.setFullScreen(!win.isFullScreen()); event.preventDefault(); }
    else if (!app.isPackaged && input.key === "I" && input.control && input.shift) win.webContents.toggleDevTools();
  });
  // Links (the source, the credits) open in the player's browser; the game never leaves its own pages.
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://${HOST}/`)) { event.preventDefault(); outside(url); }
  });
  win.loadURL(`${SCHEME}://${HOST}/index.html`);
}

function outside(url) {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());

app.whenReady().then(() => {
  // The game's files, and nothing outside its folder.
  protocol.handle(SCHEME, (req) => {
    const u = new URL(req.url);
    const file = path.normalize(path.join(GAME, decodeURIComponent(u.pathname)));
    if (u.host !== HOST || !file.startsWith(GAME + path.sep)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
  // The microphone (voice chat, spells said aloud), the clipboard (room codes) and pointer lock; nothing else.
  const allowed = new Set(["media", "pointerLock", "clipboard-sanitized-write", "clipboard-read", "fullscreen"]);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  open();
});
