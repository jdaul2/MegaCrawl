"""
What Crawl's named characters say: public/data/speech.json, from dat/database/monspeak.txt of an installed Crawl.

Usage:  python tools/extract_speech.py [monspeak.txt]
Only words that are spoken aloud are kept, and only lines that make sense without Crawl's own variables.
{"Sigmund": {"": ["Look into my eyes.", ...], "killed": [...], "triumphant": [...], "fleeing": [...], "friendly": [...]}}
"""
import json
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SITUATIONS = {"": "", "killed": "killed", "triumphant": "triumphant", "fleeing": "fleeing", "friendly": "friendly"}
PLAIN = {"@to_foe@": "", "@at_foe@": "", "@foe,@": "", "@player_only@": "", "@The_monster@": "", "@the_monster@": ""}


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "dat", "database", "monspeak.txt")
    with open(path, encoding="utf8") as f:
        text = f.read()
    db = {}
    for block in text.split("%%%%"):
        lines = [ln for ln in block.strip("\n").split("\n") if not ln.startswith("#")]
        while lines and not lines[0].strip():
            lines.pop(0)
        if not lines:
            continue
        entries = []
        for part in re.split(r"\n\s*\n", "\n".join(lines[1:])):
            part = "\n".join(ln for ln in part.split("\n") if not re.match(r"w:\d+$", ln.strip())).strip()
            if part:
                entries.append(part)
        db[lines[0].strip().lower()] = entries

    def spoken(key, seen=()):
        out = []
        for e in db.get(key.lower(), []):
            whole = re.fullmatch(r"@([^@]+)@", e)
            if whole and whole.group(1).lower() in db and whole.group(1) not in seen:
                out += spoken(whole.group(1), (*seen, key))
                continue
            if e.startswith("%"):
                continue
            # Short lists of other words go in as they are: [a|b].
            for _ in range(3):
                e = re.sub(r"@(_[^@]+_)@", lambda m: alternatives(m.group(1)), e)
            for a, b in PLAIN.items():
                e = e.replace(a, b)
            for line in e.split("\n"):
                if line.startswith(("VISUAL", "SPELL", "ENCHANT", "WARN")):
                    continue
                q = " ".join(re.findall(r'"([^"]+)"', line)).strip()
                q = re.sub(r"\s+", " ", q)
                if 3 < len(q) <= 150 and "@" not in q and "{{" not in q and "__" not in q:
                    out.append(q)
        return out

    def alternatives(key):
        v = db.get(key.lower())
        if not v or len(v) > 12 or any("\n" in x or len(x) > 40 or "{{" in x for x in v):
            return f"@{key}@"
        return "[" + "|".join(v) + "]" if len(v) > 1 else v[0]

    with open(os.path.join(ROOT, "public", "data", "monsters.json"), encoding="utf8") as f:
        mons = json.load(f)
    names = [m["name"] for m in (mons.values() if isinstance(mons, dict) else mons) if m.get("unique")]
    out = {}
    for n in dict.fromkeys(names):
        got = {}
        for prefix, name in SITUATIONS.items():
            keys = [f"{prefix} {n}", f"{n} {prefix}"] if prefix else [n, f"_{n.replace(' ', '_')}_common_", f"_{n.replace(' ', '_')}_medium_", f"_{n.replace(' ', '_')}_rare_"]
            lines = list(dict.fromkeys(x for k in keys for x in spoken(k.strip())))
            lines = [x.replace("", n.split()[0]) for x in lines]
            if lines:
                got[name] = lines
        if got:
            out[n] = got
    with open(os.path.join(ROOT, "public", "data", "speech.json"), "w", encoding="utf8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(len(out), "characters,", sum(len(v) for x in out.values() for v in x.values()), "lines")


if __name__ == "__main__":
    main()
