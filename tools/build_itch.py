"""
Builds the game for itch.io, which takes at most 1000 files: dist-itch/ and megacrawl-itch.zip. All pictures go into one file.

Usage:  python tools/build_itch.py wss://play.example.com/ws
The server has to let itch.io's pages in: ORIGINS in /etc/megacrawl.env, see deploy/README.md.
"""
import base64
import json
import os
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "dist-itch")
ZIP = os.path.join(ROOT, "megacrawl-itch.zip")


def files(top):
    for folder, _, names in os.walk(top):
        for n in sorted(names):
            path = os.path.join(folder, n)
            yield path, os.path.relpath(path, OUT).replace(os.sep, "/")


def main():
    if len(sys.argv) != 2 or not sys.argv[1].startswith("wss://"):
        sys.exit(__doc__)
    env = {**os.environ, "VITE_SERVER": sys.argv[1], "VITE_PACKED": "1"}
    subprocess.run("npx tsc --noEmit && npx vite build --outDir dist-itch --emptyOutDir", shell=True, check=True, cwd=ROOT, env=env)
    pictures = {}
    for d in ("tiles", "menu"):
        for path, name in files(os.path.join(OUT, d)):
            if name.endswith(".png"):
                with open(path, "rb") as f:
                    pictures[name] = base64.b64encode(f.read()).decode()
                os.remove(path)
    with open(os.path.join(OUT, "pictures.json"), "w") as f:
        json.dump(pictures, f, separators=(",", ":"))
    # The licence goes with the game, and where its source is.
    for n in ("LICENSE", "NOTICE"):
        shutil.copy(os.path.join(ROOT, n), os.path.join(OUT, n + ".txt"))
    with open(os.path.join(OUT, "SOURCE.txt"), "w") as f:
        f.write("MegaCrawl is free software under the GNU GPL v2 or later (LICENSE.txt).\nIts source: https://github.com/jdaul2/MegaCrawl\n")
    all_files = list(files(OUT))
    assert len(all_files) <= 1000, f"{len(all_files)} files are too many for itch.io"
    with zipfile.ZipFile(ZIP, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for path, name in all_files:
            z.write(path, name)
    print(f"{ZIP}: {len(all_files)} files, {os.path.getsize(ZIP) / 1e6:.1f} MB, {len(pictures)} pictures in one of them")


if __name__ == "__main__":
    main()
