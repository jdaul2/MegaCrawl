"""
Extracts Dungeon Crawl Stone Soup 0.34 game data into JSON for MegaCrawl.

Sources:
  * DCSS C++ source (sparse clone in _src/dcss) -- compiled-in tables
    (monsters YAML, spells, zaps, monster spellbooks, populations, branches,
    item properties, species, jobs, unrandarts).
  * The installed game's dat/ folder (../dat) -- vault/level .des files and
    description text.

Usage:  python tools/extract.py
Output: public/data/*.json
"""
import glob
import json
import os
import re
import sys

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "_src", "dcss", "crawl-ref", "source")
DAT = os.path.normpath(os.path.join(ROOT, "..", "dat"))
OUT = os.path.join(ROOT, "public", "data")
TAG_MAJOR_VERSION = 34


def read(path):
    with open(path, encoding="utf8", errors="replace") as f:
        return f.read()


def write_json(name, obj):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf8") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)
    print(f"  wrote {name} ({os.path.getsize(path) // 1024} KB)")


# ---------------------------------------------------------------------------
# Minimal C preprocessing / initializer parsing
# ---------------------------------------------------------------------------

def strip_comments(text):
    out, i, n = [], 0, len(text)
    while i < n:
        c = text[i]
        if c == '"' or (c == "'" and re.match(r"'(\\.|[^'\\])'", text[i:i + 4])):
            q = c
            j = i + 1
            while j < n and text[j] != q:
                j += 2 if text[j] == "\\" else 1
            out.append(text[i:j + 1])
            i = j + 1
        elif text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
        elif text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
        else:
            out.append(c)
            i += 1
    return "".join(out)


def eval_cond(cond):
    cond = cond.strip()
    m = re.match(r"TAG_MAJOR_VERSION\s*(==|>=|<=|>|<|!=)\s*(\d+)$", cond)
    if m:
        a, op, b = TAG_MAJOR_VERSION, m.group(1), int(m.group(2))
        return eval(f"{a} {op} {b}")
    if cond.startswith("defined"):
        return False
    return True


def preprocess(text):
    """Evaluate #if/#else/#endif with TAG_MAJOR_VERSION=34; drop other
    directives. Joins backslash-continued lines first."""
    text = text.replace("\\\r\n", " ").replace("\\\n", " ")
    out, stack = [], []  # stack of (active, taken)
    for line in text.split("\n"):
        s = line.strip()
        if s.startswith("#"):
            d = s[1:].strip()
            parent = all(a for a, _ in stack)
            if d.startswith("ifdef") or d.startswith("ifndef"):
                v = d.startswith("ifndef") and parent
                stack.append((v, v))
            elif d.startswith("if"):
                v = eval_cond(d[2:]) and parent
                stack.append((v, v))
            elif d.startswith("elif"):
                _, taken = stack[-1]
                parent = all(x for x, _ in stack[:-1])
                v = (not taken) and eval_cond(d[4:]) and parent
                stack[-1] = (v, taken or v)
            elif d.startswith("else"):
                _, taken = stack[-1]
                parent = all(x for x, _ in stack[:-1])
                stack[-1] = ((not taken) and parent, True)
            elif d.startswith("endif"):
                stack.pop()
            continue
        if all(a for a, _ in stack):
            out.append(line)
    return "\n".join(out)


def clean_source(path):
    return preprocess(strip_comments(read(path)))


def find_initializer(text, marker):
    """Return text inside the outermost braces following marker."""
    i = text.find(marker)
    if i < 0:
        raise ValueError(f"marker not found: {marker}")
    j = text.find("{", i + len(marker))
    depth, k = 0, j
    while k < len(text):
        c = text[k]
        if c == "'" and re.match(r"'(\\.|[^'\\])'", text[k:k + 4]):
            k += text[k:k + 4].index("'", 1) + 1
            continue
        if c == '"':
            k += 1
            while text[k] != '"':
                k += 2 if text[k] == "\\" else 1
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return text[j + 1:k]
        k += 1
    raise ValueError("unbalanced")


def split_top(s, sep=","):
    """Split s on sep at nesting depth 0 (braces, parens, angle brackets)."""
    parts, depth, cur, i = [], 0, [], 0
    while i < len(s):
        c = s[i]
        if c == "'" and re.match(r"'(\\.|[^'\\])'", s[i:i + 4]):
            j = i + s[i:i + 4].index("'", 1) + 1
            cur.append(s[i:j])
            i = j
            continue
        if c == '"':
            j = i + 1
            while s[j] != '"':
                j += 2 if s[j] == "\\" else 1
            cur.append(s[i:j + 1])
            i = j + 1
            continue
        if c in "{(<":
            depth += 1
        elif c in "})>":
            depth -= 1
        if c == sep and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(c)
        i += 1
    tail = "".join(cur).strip()
    if tail:
        parts.append(tail)
    return parts


def unbrace(s):
    s = s.strip()
    if s.startswith("{") and s.endswith("}"):
        return s[1:-1]
    return s


def to_int(s, default=0):
    s = s.strip()
    try:
        return int(s)
    except ValueError:
        m = re.match(r"^\(?\s*(-?\d+)\s*\)?$", s)
        return int(m.group(1)) if m else default


def cstr(s):
    parts = re.findall(r'"((?:[^"\\]|\\.)*)"', s)
    return "".join(parts) if parts else s.strip()


def enum_list(text, enum_name):
    body = find_initializer(text, f"enum {enum_name}")
    names = []
    for part in split_top(body):
        part = part.strip()
        if not part:
            continue
        name = part.split("=")[0].strip()
        if "=" in part:
            rhs = part.split("=")[1].strip()
            if re.match(r"^[A-Z_]+$", rhs):
                continue  # alias, no new value
        names.append(name)
    return names


def parse_flags(expr):
    return [x.strip().split("::")[-1] for x in expr.split("|")
            if x.strip() and x.strip().split("::")[-1] not in ("none", "0")]


# ---------------------------------------------------------------------------
# Monsters
# ---------------------------------------------------------------------------

def extract_monsters():
    mons = {}
    for f in sorted(glob.glob(os.path.join(SRC, "dat", "mons", "*.yaml"))):
        d = yaml.safe_load(read(f))
        if not isinstance(d, dict) or "name" not in d:
            continue
        if d.get("enum"):
            enum = "MONS_" + str(d["enum"]).upper()
        else:
            enum = "MONS_" + d["name"].upper().replace(" ", "_")
        flags = d.get("flags") or []
        hol = d.get("holiness") or ["natural"]
        if isinstance(hol, str):
            hol = [hol]
        mons[enum] = {
            "id": enum,
            "name": d["name"],
            "glyph": d.get("glyph", {}).get("char", "?"),
            "colour": d.get("glyph", {}).get("colour", "lightgray"),
            "hd": d.get("hd", 1),
            "hp10x": d.get("hp_10x", 10),
            "ac": d.get("ac", 0),
            "ev": d.get("ev", 0),
            "will": d.get("will", 0),
            "willPerHd": bool(d.get("will_per_hd", False)),
            "exp": d.get("exp", 0),
            "speed": d.get("speed", 10),
            "energy": d.get("energy") or {},
            "attacks": [
                {"type": a.get("type", "hit"), "damage": a.get("damage", 0),
                 "flavour": a.get("flavour")} for a in (d.get("attacks") or [])
            ],
            "flags": flags,
            "resists": d.get("resists") or {},
            "holiness": hol,
            "intelligence": d.get("intelligence", "animal"),
            "size": d.get("size", "medium"),
            "shape": d.get("shape", "humanoid"),
            "uses": d.get("uses", "nothing"),
            "spells": d.get("spells"),
            "habitat": d.get("habitat", "land"),
            "genus": d.get("genus"),
            "shout": d.get("shout"),
            "unique": "unique" in flags,
        }
    write_json("monsters.json", mons)
    return mons


# ---------------------------------------------------------------------------
# Spells, zaps, monster spellbooks
# ---------------------------------------------------------------------------

def extract_spells():
    text = clean_source(os.path.join(SRC, "spl-data.h"))
    body = find_initializer(text, "spelldata[] =")
    spells = {}

    def rng(x):
        x = x.strip()
        return 7 if x == "LOS_RADIUS" else to_int(x, 7)

    for entry in split_top(body):
        f = split_top(unbrace(entry))
        if len(f) < 9 or not f[0].startswith("SPELL_"):
            continue
        spells[f[0]] = {
            "id": f[0],
            "name": cstr(f[1]),
            "schools": parse_flags(f[2]),
            "flags": parse_flags(f[3]),
            "level": to_int(f[4]),
            "powerCap": to_int(f[5]),
            "minRange": rng(f[6]),
            "maxRange": rng(f[7]),
        }

    ztext = clean_source(os.path.join(SRC, "spl-zap.cc"))
    for a, b in re.findall(r"\{\s*(SPELL_\w+)\s*,\s*(ZAP_\w+)\s*\}", ztext):
        if a in spells:
            spells[a]["zap"] = b
    write_json("spells.json", spells)
    return spells


def parse_calc(s):
    s = s.strip()
    if s == "nullptr":
        return None
    m = re.match(r"new\s+(\w+)\s*<([^>]*)>", s)
    if not m:
        return None
    kind = m.group(1)

    def v(a):
        a = a.strip()
        return 1500 if a == "AUTOMATIC_HIT" else to_int(a)
    args = [v(a) for a in m.group(2).split(",")]
    if kind == "tohit_calculator":
        while len(args) < 3:
            args.append(0 if len(args) == 1 else 1)
        return {"k": "tohit", "add": args[0], "mn": args[1], "md": args[2]}
    if kind in ("dicedef_calculator", "calcdice_calculator"):
        return {"k": "dice" if kind.startswith("dicedef") else "calc",
                "n": args[0], "add": args[1], "mn": args[2], "md": args[3]}
    return {"k": kind}


def extract_zaps():
    text = clean_source(os.path.join(SRC, "zap-data.h"))
    body = find_initializer(text, "zap_data[] =")
    zaps = {}
    for entry in split_top(body):
        entry = entry.strip()
        m = re.match(r"_mon_hex_zap\(\s*(ZAP_\w+)\s*,\s*(BEAM_\w+)", entry)
        if m:
            zaps[m.group(1)] = {"id": m.group(1), "name": "", "ench": True,
                                "flavour": m.group(2), "mdam": None, "pdam": None, "phit": None,
                                "mhit": {"k": "tohit", "add": 0, "mn": 1, "md": 1},
                                "colour": "magenta", "beam": False, "explode": False}
            continue
        f = split_top(unbrace(entry))
        if len(f) < 12 or not f[0].startswith("ZAP_"):
            continue
        zaps[f[0]] = {
            "id": f[0],
            "name": cstr(f[1]),
            "pdam": parse_calc(f[2]),
            "phit": parse_calc(f[3]),
            "mdam": parse_calc(f[4]),
            "mhit": parse_calc(f[5]),
            "colour": f[6].strip().lower(),
            "ench": f[7].strip() == "true",
            "flavour": f[8].strip(),
            "beam": f[10].strip() == "true",
            "explode": f[11].strip() == "true",
        }
    write_json("zaps.json", zaps)
    return zaps


def extract_mon_spellbooks():
    text = clean_source(os.path.join(SRC, "mon-spell.h"))
    body = find_initializer(text, "mspell_list[] =")
    books = {}
    for entry in split_top(body):
        f = split_top(unbrace(entry))
        if len(f) < 2 or not f[0].startswith("MST_"):
            continue
        slots = []
        for sp, fq, fl in re.findall(r"\{\s*(SPELL_\w+)\s*,\s*(\d+)\s*,\s*([^}]*)\}", f[1]):
            slots.append({"spell": sp, "freq": int(fq), "flags": [x.strip() for x in fl.split("|")]})
        books[f[0][4:].lower()] = slots
    write_json("monspells.json", books)
    return books


# ---------------------------------------------------------------------------
# Branches & populations
# ---------------------------------------------------------------------------

def extract_branches():
    btext = clean_source(os.path.join(SRC, "branch-type.h"))
    order = [b for b in enum_list(btext, "branch_type")
             if b.startswith("BRANCH_") and not b.startswith(("BRANCH_FIRST", "BRANCH_LAST"))]
    text = clean_source(os.path.join(SRC, "branch-data.h"))
    body = find_initializer(text, "branches[NUM_BRANCHES] =")
    branches = {}
    for entry in split_top(body):
        f = split_top(unbrace(entry))
        if len(f) < 13:
            continue
        branches[f[0]] = {
            "id": f[0], "parent": f[1], "minDepth": to_int(f[2]), "maxDepth": to_int(f[3]),
            "depth": to_int(f[4]), "absDepth": to_int(f[5]),
            "flags": parse_flags(f[6]),
            "shortName": cstr(f[10]), "longName": cstr(f[11]), "abbrev": cstr(f[12]),
            "floorColour": f[14].strip().lower() if len(f) > 14 else "lightgrey",
            "rockColour": f[15].strip().lower() if len(f) > 15 else "brown",
        }

    raw = strip_comments(read(os.path.join(SRC, "mon-pick-data.h")))
    macro_m = re.search(r"#define POP_DEPTHS\s*\\\s*(\{.*?\n\})", raw, re.S)
    macro = macro_m.group(1).replace("\\", "") if macro_m else "{}"
    raw = raw[:macro_m.start()] + raw[macro_m.end():] if macro_m else raw
    ptext = preprocess(raw).replace("POP_DEPTHS", macro)
    body = find_initializer(ptext, "population[] =")
    for idx, entry in enumerate(split_top(body)):
        if idx >= len(order):
            break
        rows = []
        for r in split_top(unbrace(entry)):
            rf = split_top(unbrace(r))
            if len(rf) == 5:
                rows.append({"min": to_int(rf[0]), "max": to_int(rf[1]), "rarity": to_int(rf[2]),
                             "shape": rf[3].strip(), "mon": rf[4].strip()})
        if order[idx] in branches:
            branches[order[idx]]["population"] = rows
    write_json("branches.json", {"order": order, "branches": branches})
    return branches


# ---------------------------------------------------------------------------
# Items
# ---------------------------------------------------------------------------

def name_switch(text):
    out = {}
    for a, b in re.findall(r"case\s+(\w+)\s*:\s*return\s+\"([^\"]*)\"", text):
        out.setdefault(a, b)
    return out


def brand_list(expr, named):
    expr = expr.strip()
    if expr in named:
        return named[expr]
    if not expr.startswith("{"):
        return []
    out = []
    for t in split_top(unbrace(expr)):
        tf = split_top(unbrace(t))
        if len(tf) == 2:
            out.append([tf[0].strip(), to_int(tf[1])])
    return out


def extract_items():
    raw = strip_comments(read(os.path.join(SRC, "item-prop.cc")))

    def dragon(m):
        idn, name, ac, evp, prc, res = [x.strip() for x in split_top(m.group(1))]
        return ("{ ARM_%s_DRAGON_ARMOUR, %s \" dragon scales\", %s, %s, %s, SLOT_BODY_ARMOUR, "
                "SIZE_LITTLE, SIZE_GIANT, false, 37, {}, %s }" % (idn, name, ac, evp, prc, res))
    raw = re.sub(r"#if TAG_MAJOR_VERSION == 34\s*\n#define DRAGON_ARMOUR.*?#endif", "", raw, flags=re.S)
    raw = re.sub(r"DRAGON_ARMOUR\(((?:[^()]|\([^()]*\))*)\)", dragon, raw)
    text = preprocess(raw)

    named = {}
    for nm, body in re.findall(r"static const vector<(?:ego|brand)_weight_tuple> (\w+) = \{(.*?)\};", text, re.S):
        named[nm] = brand_list("{" + body + "}", {})

    removed = set(re.findall(r"\{\s*OBJ_\w+\s*,\s*(\w+)\s*\}", find_initializer(text, "removed_items =")))

    weapons = {}
    for e in split_top(find_initializer(text, "Weapon_prop[] =")):
        f = split_top(unbrace(e))
        if len(f) < 12:
            continue
        name = cstr(f[1])
        if name.startswith(("old ", "removed")) or f[0] in removed:
            continue
        weapons[f[0]] = {
            "id": f[0], "name": name, "dam": to_int(f[2]), "hit": to_int(f[3]), "speed": to_int(f[4]),
            "skill": f[5].strip(), "min2h": f[6].strip(), "min1h": f[7].strip(),
            "damType": f[8].strip(), "commonness": to_int(f[9]), "acquire": to_int(f[10]),
            "price": to_int(f[11]),
            "brands": brand_list(f[12], named) if len(f) > 12 else [],
        }

    armour = {}
    for e in split_top(find_initializer(text, "Armour_prop[] =")):
        f = split_top(unbrace(e))
        if len(f) < 10:
            continue
        name = cstr(f[1])
        if name.startswith("removed") or f[0] in removed:
            continue
        armour[f[0]] = {
            "id": f[0], "name": name, "ac": to_int(f[2]), "ev": to_int(f[3]), "price": to_int(f[4]),
            "slot": f[5].strip(), "fitMin": f[6].strip(), "fitMax": f[7].strip(),
            "mundane": f[8].strip() == "true", "acquire": to_int(f[9]),
            "egos": brand_list(f[10], named) if len(f) > 10 else [],
            "flags": parse_flags(f[11]) if len(f) > 11 else [],
        }

    staves = {}
    for e in split_top(find_initializer(text, "Staff_prop[] =")):
        f = split_top(unbrace(e))
        if len(f) < 6 or f[0] in removed:
            continue
        staves[f[0]] = {"id": f[0], "name": "staff of " + cstr(f[1]), "skill": f[2].strip(),
                        "damMult": to_int(f[3]), "ac": f[4].split("::")[-1].strip(), "flavour": f[5].strip()}

    missiles = {}
    for e in split_top(find_initializer(text, "Missile_prop[] =")):
        f = split_top(unbrace(e))
        if len(f) < 5 or f[0] in ("MI_NEEDLE", "MI_ARROW", "MI_BOLT", "MI_SLUG", "MI_SLING_BULLET"):
            continue
        missiles[f[0]] = {"id": f[0], "name": cstr(f[1]), "dam": to_int(f[2]), "mulch": to_int(f[3]),
                          "price": to_int(f[4])}

    def rarity_map(var):
        body = find_initializer(text, var)
        return dict(re.findall(r"\{\s*(\w+)\s*,\s*(RARITY_\w+)\s*\}", body))

    names = name_switch(clean_source(os.path.join(SRC, "item-name.cc")))
    pot_w = {"RARITY_VERY_COMMON": 192, "RARITY_COMMON": 105, "RARITY_UNCOMMON": 67, "RARITY_RARE": 35,
             "RARITY_VERY_RARE": 2}
    scr_w = {"RARITY_VERY_COMMON": 200, "RARITY_COMMON": 100, "RARITY_UNCOMMON": 36, "RARITY_RARE": 15,
             "RARITY_VERY_RARE": 9}
    potions = {k: {"id": k, "name": "potion of " + names.get(k, k[4:].lower()), "weight": pot_w[v]}
               for k, v in rarity_map("_potion_rarity =").items()}
    scrolls = {k: {"id": k, "name": "scroll of " + names.get(k, k[4:].lower()), "weight": scr_w[v]}
               for k, v in rarity_map("_scroll_rarity =").items()}

    etext = clean_source(os.path.join(SRC, "item-prop-enum.h"))
    # makeitem.cc _random_wand_subtype (set members share their slot's weight)
    wand_w = {"WAND_FLAME": 14, "WAND_ICEBLAST": 14 / 3, "WAND_ROOTS": 14 / 3, "WAND_WARPING": 14 / 3,
              "WAND_CHARMING": 7, "WAND_PARALYSIS": 7, "WAND_ACID": 3, "WAND_LIGHT": 3,
              "WAND_QUICKSILVER": 3, "WAND_POLYMORPH": 7, "WAND_MINDBURST": 7, "WAND_DIGGING": 5}
    wands = {w: {"id": w, "name": "wand of " + names.get(w, w[5:].lower()), "weight": wand_w[w]}
             for w in enum_list(etext, "wand_type") if w in wand_w}

    jewel = {}
    for j in enum_list(etext, "jewellery_type"):
        if j in removed or not j.startswith(("RING_", "AMU_")):
            continue
        n = names.get(j)
        if not n or n == "obsoleteness":
            continue
        kind = "ring" if j.startswith("RING_") else "amulet"
        jewel[j] = {"id": j, "name": f"{kind} of {n}", "kind": kind}

    misc = {mi: {"id": mi, "name": names[mi]} for mi in enum_list(etext, "misc_item_type")
            if mi not in removed and mi in names}

    talismans = {}
    for t in enum_list(etext, "talisman_type"):
        if t in removed or t.startswith("NUM_"):
            continue
        talismans[t] = {"id": t, "name": t[len("TALISMAN_"):].lower().replace("_", " ") + " talisman"}

    btext = clean_source(os.path.join(SRC, "book-data.h"))
    book_enum = [b for b in enum_list(clean_source(os.path.join(SRC, "book-type.h")), "book_type")
                 if b.startswith("BOOK_")]
    templates = split_top(find_initializer(btext, "spellbook_templates[] ="))
    books = {}
    for i, t in enumerate(templates):
        if i >= len(book_enum):
            break
        bid = book_enum[i]
        sp = [x.strip() for x in split_top(unbrace(t)) if x.strip().startswith("SPELL_")]
        if bid in removed or not sp:
            continue
        books[bid] = {"id": bid, "name": "book of " + names.get(bid, bid[5:].lower().replace("_", " ")),
                      "spells": sp}

    items = {
        "classWeights": {"OBJ_STAVES": 10, "OBJ_TALISMANS": 25, "OBJ_JEWELLERY": 45, "OBJ_MISSILES": 46,
                         "OBJ_WANDS": 70, "OBJ_BOOKS": 155, "OBJ_ARMOUR": 212, "OBJ_WEAPONS": 212,
                         "OBJ_POTIONS": 176, "OBJ_SCROLLS": 270, "OBJ_GOLD": 440},
        "weapons": weapons, "armour": armour, "staves": staves, "missiles": missiles,
        "potions": potions, "scrolls": scrolls, "wands": wands, "jewellery": jewel,
        "misc": misc, "talismans": talismans, "books": books,
        "weaponBrandNames": {k: v for k, v in names.items() if k.startswith("SPWPN_")},
        "armourEgoNames": {k: v for k, v in names.items() if k.startswith("SPARM_")},
    }
    write_json("items.json", items)
    return items


# ---------------------------------------------------------------------------
# Species / jobs / unrandarts
# ---------------------------------------------------------------------------

def extract_species_jobs():
    species = {}
    for f in sorted(glob.glob(os.path.join(SRC, "dat", "species", "*.yaml"))):
        d = yaml.safe_load(read(f))
        if not isinstance(d, dict) or "name" not in d or d.get("TAG_MAJOR_VERSION"):
            continue
        if d.get("difficulty") is False:
            continue
        species[d["enum"]] = {
            "id": d["enum"], "name": d["name"], "difficulty": d.get("difficulty"),
            "aptitudes": d.get("aptitudes", {}), "str": d.get("str", 8), "int": d.get("int", 8),
            "dex": d.get("dex", 8), "size": d.get("size", "medium"),
            "levelupStats": d.get("levelup_stats"), "recommendedJobs": d.get("recommended_jobs", []),
            "mutations": {str(k): v for k, v in (d.get("mutations") or {}).items()},
        }
    drac = {}
    for f in sorted(glob.glob(os.path.join(SRC, "dat", "species", "draconian-*.yaml"))):
        d = yaml.safe_load(read(f))
        colour = os.path.basename(f)[len("draconian-"):-5]
        if colour == "base" or not isinstance(d, dict):
            continue
        drac[colour] = {str(k): v for k, v in (d.get("mutations") or {}).items()}
    if "SP_BASE_DRACONIAN" in species:
        species["SP_BASE_DRACONIAN"]["draconianMutations"] = drac
    jobs = {}
    for f in sorted(glob.glob(os.path.join(SRC, "dat", "jobs", "*.yaml"))):
        d = yaml.safe_load(read(f))
        if not isinstance(d, dict) or "name" not in d:
            continue
        jobs[d["enum"]] = {
            "id": d["enum"], "name": d["name"], "category": d.get("category"),
            "str": d.get("str", 0), "int": d.get("int", 0), "dex": d.get("dex", 0),
            "equipment": d.get("equipment", []), "weaponChoice": d.get("weapon_choice", "none"),
            "skills": d.get("skills", {}), "spells": d.get("spells", []),
        }
    write_json("species.json", species)
    write_json("jobs.json", jobs)


def extract_unrands():
    text = read(os.path.join(SRC, "art-data.txt"))
    arts, cur = [], None
    for line in text.split("\n"):
        line = line.rstrip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^([A-Z_]+):\s*(.*)$", line)
        if not m:
            continue
        k, v = m.group(1), m.group(2).strip()
        if k == "NAME":
            cur = {"name": v}
            arts.append(cur)
        elif cur is not None:
            if k in ("OBJ", "PLUS", "COLOUR", "BRAND", "BOOL", "TYPE", "INSCRIP", "FALLBACK"):
                cur[k.lower()] = v
            elif k in ("AC", "EV", "STR", "INT", "DEX", "SLAY", "FIRE", "COLD", "ELEC", "POISON",
                       "LIFE", "WILL", "STEALTH", "HP", "MP", "REGEN", "SEEINV", "FLY", "RMUT",
                       "CORRODE", "SH", "RAMPAGE"):
                cur.setdefault("props", {})[k] = v
    arts = [a for a in arts if "deleted" not in a.get("bool", "") and "nogen" not in a.get("bool", "")
            and "obj" in a]
    write_json("unrands.json", arts)


# ---------------------------------------------------------------------------
# Descriptions (installed dat/descript)
# ---------------------------------------------------------------------------

def extract_descriptions():
    out = {}
    for fname in ("monsters.txt", "items.txt", "spells.txt", "features.txt", "unrand.txt", "branches.txt", "gods.txt", "ability.txt"):
        p = os.path.join(DAT, "descript", fname)
        if not os.path.exists(p):
            continue
        for block in read(p).split("%%%%"):
            lines = [l for l in block.strip("\n").split("\n") if not l.startswith("#")]
            if not lines or not lines[0].strip():
                continue
            body = "\n".join(lines[1:]).strip()
            if body:
                out.setdefault(lines[0].strip().lower(), body)
    write_json("descriptions.json", out)


# ---------------------------------------------------------------------------
# Vaults (.des)
# ---------------------------------------------------------------------------

LIST_KEYS = {"MONS", "ITEM", "SUBST", "NSUBST", "SHUFFLE", "KFEAT", "KMONS", "KITEM", "KMASK",
             "TAGS", "CLEAR", "COLOUR", "FTILE", "RTILE", "TILE", "MARKER", "LFLAGS", "KPROP"}
LUA_OPENERS = ("{{", "lua {{", "prelude {{", "epilogue {{", "validate {{", "veto {{")


def parse_des_file(path):
    text = read(path)
    vaults, default_depth, cur = [], None, None
    in_map = in_lua = False
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        raw = lines[i].rstrip("\r")
        i += 1
        if in_map:
            if raw.strip() == "ENDMAP":
                in_map = False
            else:
                cur["map"].append(raw)
            continue
        s = raw.strip()
        if in_lua:
            if "}}" in s:
                in_lua = False
            continue
        if s.startswith(LUA_OPENERS):
            if cur is not None:
                cur["lua"] = True
            in_lua = "}}" not in s
            continue
        if not s or s.startswith("#") or s.startswith("--"):
            continue
        if s.startswith(":"):
            if cur is not None:
                cur["lua"] = True
            continue
        if s.lower().startswith("default-depth:"):
            default_depth = s.split(":", 1)[1].strip()
            continue
        if s == "MAP":
            if cur is not None:
                in_map = True
            continue
        m = re.match(r"^([A-Z_]+):\s*(.*)$", s)
        if not m:
            continue
        key, val = m.group(1), m.group(2).strip()
        while val.endswith("\\") and i < len(lines):
            val = val[:-1].rstrip() + " " + lines[i].strip()
            i += 1
        if key == "NAME":
            cur = {"name": val, "map": [], "depth": default_depth,
                   "file": os.path.relpath(path, DAT).replace("\\", "/")}
            vaults.append(cur)
            continue
        if cur is None:
            continue
        if key in LIST_KEYS:
            cur.setdefault(key.lower(), []).append(val)
        elif key == "DEPTH":
            cur["depth"] = val
        else:
            cur[key.lower()] = val
    return vaults


def extract_vaults():
    all_v = []
    for f in sorted(glob.glob(os.path.join(DAT, "des", "**", "*.des"), recursive=True)):
        rel = os.path.relpath(f, DAT).replace("\\", "/")
        if rel.startswith(("des/test", "des/tutorial", "des/sprint")):
            continue
        all_v.extend(parse_des_file(f))
    keep = []
    for v in all_v:
        v["tags"] = " ".join(v.get("tags", [])).split()
        if v["map"] or v["name"].startswith("uniq_"):
            keep.append(v)
    write_json("vaults.json", keep)
    print(f"  {len(keep)} vaults kept of {len(all_v)}")


# ---------------------------------------------------------------------------
# Mutations (mutation-data.h)
# ---------------------------------------------------------------------------

def extract_mutations():
    src = read(os.path.join(SRC, "mutation-data.h"))
    body = src[src.index("static const mutation_def mut_data[] ="):]
    body = body[body.index("{") + 1:]
    strs = lambda s: re.findall(r'"((?:[^"\\]|\\.)*)"', s)
    out = {}
    for p in re.split(r"\n\{ (?=MUT_)", body)[1:]:
        m = re.match(r"(MUT_\w+),\s*(\d+),\s*(\d+),\s*([^,\n]+?),\s*\n", p)
        if not m:
            continue
        mid, weight, levels, flags = m.group(1), int(m.group(2)), int(m.group(3)), m.group(4)
        rest = p[m.end():]
        nm = re.match(r'\s*"((?:[^"\\]|\\.)*)"', rest)
        name = nm.group(1) if nm else mid.lower()
        rest = rest[nm.end():] if nm else rest
        groups = re.findall(r'\{((?:\s*"(?:[^"\\]|\\.)*"\s*,?\s*)+)\}', rest)
        get = lambda i: strs(groups[i]) if len(groups) > i else []
        n = max(1, levels)
        out[mid] = {"id": mid, "weight": weight, "levels": levels,
                    "flags": [f.strip().replace("mutflag::", "") for f in flags.split("|") if "mutflag" in f],
                    "name": name, "have": [h for h in get(0) if h][:n], "gain": get(1)[:n], "lose": get(2)[:n]}
    write_json("mutations.json", out)


def main():
    if not os.path.isdir(SRC):
        sys.exit(f"DCSS source not found at {SRC}")
    print("Extracting DCSS data ->", OUT)
    extract_monsters()
    extract_spells()
    extract_zaps()
    extract_mon_spellbooks()
    extract_branches()
    extract_items()
    extract_species_jobs()
    extract_unrands()
    extract_descriptions()
    extract_mutations()
    extract_vaults()
    print("done")


if __name__ == "__main__":
    main()
