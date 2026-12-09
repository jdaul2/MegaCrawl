"""Takes the colours of every monster from its icon, for the models: python tools/build_palette.py
Writes src/render/palette.ts (colours, for the game) and tools/icons.json (which picture belongs to whom, for the gallery)."""
import json
import os
import re

from PIL import Image

ROOT = "_src/dcss/crawl-ref/source/rltiles"
monsters = json.load(open("public/data/monsters.json", encoding="utf8"))


def icons():
    found = {}
    folder = ""
    for name in ["dc-mon.txt", "dc-demon.txt", "dc-tentacles.txt", "dc-zombie.txt"]:
        for line in open(f"{ROOT}/{name}", encoding="utf8"):
            line = line.split("#")[0].strip()
            if line.startswith("%sdir"):
                folder = line.split()[1]
            elif line and not line.startswith("%"):
                file, *ids = line.split()
                path = f"{ROOT}/{folder}/{file}.png"
                for i in ids:
                    if i in monsters and i not in found and os.path.exists(path):
                        found[i] = path
    return found


def lin(v):
    v /= 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def lab(p):
    r, g, b = (lin(v) for v in p[:3])
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    x, y, z = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
    return (116 * y - 16, 500 * (x - y), 200 * (y - z))


def colours(path):
    """Up to three colours, the most common first; each as it is where light falls on it."""
    im = Image.open(path).convert("RGBA")
    px = [p[:3] for p in im.getdata() if p[3] > 128 and max(p[:3]) > 38]
    if not px:
        return None
    labs = [lab(p) for p in px]
    # Shade is the same paint: lightness counts for little.
    key = [(l * 0.35, a, b) for l, a, b in labs]
    dist = lambda a, b: sum((x - y) ** 2 for x, y in zip(a, b))
    mid = [key[0]]
    while len(mid) < 5:
        mid.append(max(key, key=lambda k: min(dist(k, m) for m in mid)))
    for _ in range(12):
        own = [min(range(len(mid)), key=lambda i: dist(k, mid[i])) for k in key]
        for i in range(len(mid)):
            g = [k for k, o in zip(key, own) if o == i]
            if g:
                mid[i] = tuple(sum(v) / len(g) for v in zip(*g))
    groups = []
    for i in range(len(mid)):
        g = sorted((p for p, o in zip(px, own) if o == i), key=lambda p: sum(p))
        if g:
            lit = g[int(len(g) * 0.5): max(int(len(g) * 0.5) + 1, int(len(g) * 0.92))]
            c = [round(sum(v) / len(lit)) for v in zip(*lit)]
            groups.append((len(g), c, mid[i]))
    groups.sort(key=lambda g: -g[0])
    out = [groups[0]]
    for g in groups[1:]:
        if g[0] >= len(px) * 0.07 and len(out) < 3 and all(dist(g[2], o[2]) > 250 for o in out):
            out.append(g)
    return ["%02x%02x%02x" % tuple(g[1]) for g in out]


found = icons()
lines = []
for i, path in sorted(found.items()):
    c = colours(path)
    if c:
        lines.append(f"{re.sub('^MONS_', '', i)}:{','.join(c)}")
with open("src/render/palette.ts", "w", encoding="utf8", newline="\n") as f:
    f.write("// The colours of each monster's icon, the most common first. Made by tools/build_palette.py.\n")
    f.write("const TEXT = `\n" + "\n".join(lines) + "\n`;\n\n")
    f.write("/** By the monster's id, without MONS_. */\nexport const PALETTE: Map<string, number[]> = new Map(TEXT.trim().split(\"\\n\").map((l) => { const [id, c] = l.split(\":\"); return [id, c.split(\",\").map((h) => parseInt(h, 16))]; }));\n")
json.dump({k: v for k, v in sorted(found.items())}, open("tools/icons.json", "w"), indent=0)
missing = [i for i in monsters if i not in found]
print(len(found), "of", len(monsters), "; without:", " ".join(m[5:] for m in missing)[:3000])
