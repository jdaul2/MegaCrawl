"""
Builds the desktop game for Steam: dist-steam/win-unpacked/ (and linux-unpacked/), each a folder to upload as a depot.

Usage:  python tools/build_steam.py wss://play.example.com/ws [win] [linux]
        (no platform named: Windows only)

The server has to let the desktop game in: add app://megacrawl to ORIGINS in /etc/megacrawl.env, see deploy/README.md.
Uploading: steam/README.md.
"""
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
STAGE = os.path.join(ROOT, "steam-stage")
OUT = os.path.join(ROOT, "dist-steam")


def main():
    args = sys.argv[1:]
    if not args or not args[0].startswith("wss://"):
        sys.exit(__doc__)
    server, platforms = args[0], [a for a in args[1:]] or ["win"]
    if any(p not in ("win", "linux") for p in platforms):
        sys.exit(__doc__)
    package = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf8"))

    # The game, the same as on the web, with its server built in.
    shutil.rmtree(STAGE, ignore_errors=True)
    env = {**os.environ, "VITE_SERVER": server}
    subprocess.run(f'npx tsc --noEmit && npx vite build --outDir "{os.path.join(STAGE, "game")}" --emptyOutDir', shell=True, check=True, cwd=ROOT, env=env)
    # The browser-only bits are no use here.
    for n in ("manifest.webmanifest",):
        p = os.path.join(STAGE, "game", n)
        if os.path.exists(p):
            os.remove(p)

    # The window around it.
    for n in ("main.cjs", "preload.cjs", "icon.png"):
        shutil.copy(os.path.join(ROOT, "desktop", n), STAGE)
    with open(os.path.join(STAGE, "package.json"), "w", encoding="utf8") as f:
        json.dump({
            "name": "megacrawl",
            "productName": "MegaCrawl",
            "version": game_version(package["version"]),
            "description": package["description"],
            "license": package["license"],
            "author": "the MegaCrawl authors",
            "main": "main.cjs",
        }, f, indent=2)

    # The licence goes with the game, and where its source is.
    legal = os.path.join(STAGE, "legal")
    os.makedirs(legal)
    for n in ("LICENSE", "NOTICE"):
        shutil.copy(os.path.join(ROOT, n), os.path.join(legal, n + ".txt"))
    with open(os.path.join(legal, "SOURCE.txt"), "w") as f:
        f.write("MegaCrawl is free software under the GNU GPL v2 or later (LICENSE.txt).\nIts source: https://github.com/jdaul2/MegaCrawl\n")

    shutil.rmtree(OUT, ignore_errors=True)
    flags = " ".join(f"--{p}" for p in platforms)
    subprocess.run(f'npx electron-builder --dir {flags} --config desktop/electron-builder.json', shell=True, check=True, cwd=ROOT)

    for p in platforms:
        folder = os.path.join(OUT, f"{p}-unpacked")
        size = sum(os.path.getsize(os.path.join(d, n)) for d, _, ns in os.walk(folder) for n in ns)
        print(f"{folder}: {size / 1e6:.0f} MB")


def game_version(base):
    """The same number the main menu shows: major.minor from package.json, then the count of commits."""
    try:
        count = subprocess.run("git rev-list --count HEAD", shell=True, check=True, cwd=ROOT, capture_output=True, text=True).stdout.strip()
        major, minor = base.split(".")[:2]
        return f"{major}.{minor}.{count}"
    except Exception:
        return base


if __name__ == "__main__":
    main()
