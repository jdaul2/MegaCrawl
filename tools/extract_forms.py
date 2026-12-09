# Crawl's shapes (dat/forms/*.yaml) as public/data/forms.json, for the forms that talismans give.
# They are read from the git checkout in _src/dcss, which has them even where its sparse checkout leaves them out.
# usage: python tools/extract_forms.py
import json, os, subprocess, yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DCSS = os.path.join(ROOT, "_src", "dcss")
DIR = "crawl-ref/source/dat/forms/"

def git(*args):
    return subprocess.run(["git", *args], cwd=DCSS, capture_output=True, text=True, encoding="utf8", check=True).stdout

# Fields the game uses; the rest are for Crawl's own descriptions and tiles.
KEEP = ["enum", "short_name", "long_name", "description", "talisman", "skill", "melds", "resists", "str", "dex", "size", "hp_mod", "hp_skill_penalty_mult",
        "ac", "ev", "body_ac_mult", "unarmed", "unarmed_name", "unarmed_verbs", "unarmed_brand", "unarmed_colour", "offhand_punch", "can_fly", "can_swim",
        "can_cast", "move_speed", "equivalent_mons", "holiness", "fakemuts", "badmuts", "special_damage", "special_damage_name", "hand_name"]

forms = {}
for path in git("ls-tree", "--name-only", "HEAD", DIR).split():
    if "deprecated" in path:
        continue
    d = yaml.safe_load(git("show", f"HEAD:{path}"))
    f = {k: d[k] for k in KEEP if k in d}
    # Muts are pairs of a name and what it means; what it means is enough.
    for k in ("fakemuts", "badmuts"):
        if k in f:
            f[k] = [m[1] if isinstance(m, list) else str(m) for m in f[k]]
    forms[d["enum"]] = f

# The protean talisman gives flux form.
if "flux" in forms and not forms["flux"].get("talisman"):
    forms["flux"]["talisman"] = "protean"
out = os.path.join(ROOT, "public", "data", "forms.json")
with open(out, "w", encoding="utf8") as fh:
    json.dump(forms, fh, separators=(",", ":"))
print(len(forms), "forms,", sum(1 for f in forms.values() if f.get("talisman")), "from talismans ->", out)
