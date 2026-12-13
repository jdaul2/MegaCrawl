# MegaCrawl on Steam

The desktop game is the web game in its own window (Electron): [desktop/main.cjs](../desktop/main.cjs) opens it, [desktop/preload.cjs](../desktop/preload.cjs) gives it its files, and [src/desktop.ts](../src/desktop.ts) is where the game uses them. It doesn't use the Steamworks SDK.

## Building

```powershell
python tools/build_steam.py wss://<server>/ws          # Windows: dist-steam/win-unpacked/MegaCrawl.exe
python tools/build_steam.py wss://<server>/ws win linux # and Linux: dist-steam/linux-unpacked/megacrawl
```

Run `dist-steam/win-unpacked/MegaCrawl.exe` to try it. It starts full screen; F11 or Alt+Enter, or Options, switch to a window. Ctrl+Shift+I (developer tools) only works in an unpacked run. Add `--remote-debugging-port=9333` to drive it from outside, as the automated tests do with the browser.

The server lets the desktop game in by itself (origin `app://megacrawl`, [server/index.ts](../server/index.ts)) once it runs a version from after this was added. The server address is built in: a new address needs a new build.

Built on Windows, the Linux files lose their "executable" mark, which SteamPipe then can't know about. After the first upload, check that the Linux build starts (on a Linux machine or a Steam Deck in desktop mode, with the Steam client on the beta branch). If it doesn't, build and upload the Linux depot from Linux or WSL. Until then the Deck can run the Windows build through Proton (**Installation > General**: leave out the Linux launch option, and Steam offers Proton by itself).

## What it keeps, and where

| | Windows | Linux |
|---|---|---|
| Settings (everything the web game keeps in localStorage) | `%APPDATA%\MegaCrawl\save\settings.json` | `~/.config/MegaCrawl/save/settings.json` |
| The saved single-player game | `...\save\game.json.gz` + `game-summary.json` | same folder |
| Window size, full screen | `%APPDATA%\MegaCrawl\window.json` (not synced) | `~/.config/MegaCrawl/window.json` |

Each file is written to `name.tmp` first and then renamed, so a crash leaves the last good copy. On closing the window (Alt+F4, the X, Steam's *Stop*), the game saves before it goes, giving up after 5 s.

## Steamworks settings (on partner.steamgames.com)

- **Installation > General**: launch option 1: executable `MegaCrawl.exe`, OS Windows. Launch option 2: executable `megacrawl`, OS Linux + SteamOS.
- **Depots**: the Windows depot is app id + 1 and the Linux depot app id + 2, which is how Steamworks numbers them unless you change it. `tools/steam_upload.py` uses those numbers.
- **Cloud > Steam Cloud Settings**: byte quota 50 MB, files 20. **Auto-Cloud** root paths:
  - Root `WinAppDataRoaming`, subdirectory `MegaCrawl/save`, pattern `*.json*`, OS Windows.
  - Root `LinuxXdgConfigHome`, subdirectory `MegaCrawl/save`, pattern `*.json*`, OS Linux. Add a root override so a save from Windows also lands here.
- **Steam Input**: until the game reads controllers itself, publish a layout made in the Steam client's controller configurator (*Keyboard (WASD) and Mouse* as a starting point: right stick or trackpad = mouse look, right trigger = left click, left trigger = right click, bumpers = mouse wheel, A = E, B = Esc, X = Shift (autoexplore), Y = Tab, d-pad = 1–4, back = Alt (map)). Then set it as the official layout under **Application > Steam Input**.

## Uploading

```powershell
python tools/steam_upload.py <app id> <steam login> beta --desc "what changed"
```

This writes `steam/output/app_build.vdf` and runs `steamcmd`, which asks for the password and the Steam Guard code. The build goes to the `beta` branch (make it under **SteamPipe > Builds** first, with a password so only testers get it). Try it from the Steam client on that branch, then make it live on the default branch from the Steamworks site.

## Before release

- [ ] Steamworks partner account, app fee paid, tax and bank forms done (the 30-day wait starts at payment)
- [ ] Own domain for the server, and a build made with it
- [ ] Clean Windows machine: install from Steam, play, quit, saves come back; Steam Cloud between two machines
- [ ] Steam Deck (Proton, or the Linux build): controller layout, text readable at 1280x800
- [ ] Store page: capsules (920x430, 462x174, 1232x706, 748x896, 600x900), library hero 3840x1240 and logo, 5+ screenshots at 1920x1080, trailer
- [ ] Store text names Dungeon Crawl Stone Soup as what MegaCrawl is based on (not an official Crawl product), links the source, names the GPL
- [ ] Content survey (violence, gore); AI disclosure (the creature voices are generated with Qwen3-TTS and Chatterbox)
- [ ] Coming Soon page up at least 2 weeks before release
