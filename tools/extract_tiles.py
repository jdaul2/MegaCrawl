"""
Extracts Dungeon Crawl Stone Soup item icons and paper-doll layers for MegaCrawl.

Crawl's tiles are public domain (RLTiles / CC0). Sources, from a sparse clone of the
DCSS 0.34 source in _src/dcss:
  rltiles/dc-item.txt     item icon file  <- TILE_* enum names
  rltiles/dc-player.txt   doll part files <- TILEP_<PART>_* enum names
  tilepick-p.cc           item sub-type   -> TILEP doll tile, species -> base tile

Output:
  public/tiles/item/*.png, public/tiles/doll/*.png
  public/data/tiles.json  { items: {SUB: path}, doll: {SUB: {part, path}}, base: {SP_X: path},
                            generic: {class: path} }

Usage: python tools/extract_tiles.py
"""
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "_src", "dcss", "crawl-ref", "source")
RL = os.path.join(SRC, "rltiles")
OUT = os.path.join(ROOT, "public", "tiles")
DATA = os.path.join(ROOT, "public", "data")


def parse_index(path, prefix, parts=False):
    """Parse an rltiles .txt index: returns {ENUM: relative_png_path}."""
    out = {}
    sdir = ""
    ctg = ""
    with open(path, encoding="utf8", errors="replace") as f:
        for raw in f:
            line = raw.split("#", 1)[0].strip()
            if not line:
                continue
            if line.startswith("%"):
                bits = line.split()
                if bits[0] == "%sdir":
                    sdir = bits[1] if len(bits) > 1 else ""
                elif bits[0] == "%parts_ctg" and parts:
                    ctg = bits[1]
                elif bits[0] == "%syn" and len(bits) > 1 and last:
                    name = f"{prefix}_{ctg + '_' if ctg else ''}{bits[1]}"
                    out.setdefault(name, last)
                continue
            bits = line.split()
            file = bits[0]
            rel = f"{sdir}/{file}.png" if sdir else f"{file}.png"
            last = rel
            if len(bits) > 1:
                name = f"{prefix}_{ctg + '_' if ctg else ''}{bits[1]}"
                out.setdefault(name, rel)
    return out


# Level tiles: Crawl's per-branch wall/floor (tileview.cc tile_default_flv) plus special walls and liquids.
DNGN_TILES = [
    "WALL_NORMAL", "WALL_VAULT", "WALL_VINES", "WALL_HALL", "WALL_COBALT_ROCK", "ROCK_WALL_CRYPT", "WALL_UNDEAD",
    "WALL_HELL", "WALL_ZOT", "WALL_ICE", "WALL_ORC", "WALL_LAIR", "WALL_SLIME", "WALL_SNAKE",
    "WALL_SWAMP", "WALL_SHOALS", "WALL_SPIDER", "WALL_ABYSS", "WALL_PERMAROCK",
    "DNGN_STONE_WALL", "DNGN_METAL_WALL", "DNGN_CRYSTAL_WALL", "DNGN_TRANSPARENT_WALL", "DNGN_TRANSPARENT_STONE",
    "FLOOR_NORMAL", "FLOOR_GREY_DIRT_B", "FLOOR_VAULT", "FLOOR_VINES", "FLOOR_HALL", "FLOOR_BLACK_COBALT", "FLOOR_CRYPT",
    "FLOOR_TOMB", "FLOOR_CAGE", "FLOOR_IRON", "FLOOR_ROUGH_RED", "FLOOR_FROZEN", "FLOOR_ORC", "FLOOR_LAIR", "FLOOR_SLIME",
    "FLOOR_MOSAIC", "FLOOR_SWAMP", "FLOOR_SAND", "FLOOR_SPIDER", "FLOOR_NERVES",
    "DNGN_SHALLOW_WATER", "DNGN_DEEP_WATER", "DNGN_LAVA",
]


def parse_variants(names):
    """rltiles .txt -> {ENUM: [file, variant files...]}; lines without an enum continue the previous entry."""
    out, sdir, cur = {}, "", None
    for name in names:
        for raw in open(os.path.join(RL, name), encoding="utf8", errors="replace"):
            line = raw.split("#", 1)[0].strip()
            if not line:
                continue
            bits = line.split()
            if bits[0].startswith("%"):
                if bits[0] == "%sdir":
                    sdir = bits[1] if len(bits) > 1 else ""
                cur = None if bits[0] in ("%sdir", "%variation", "%repeat") else cur
                continue
            rel = f"{sdir}/{bits[0]}.png" if sdir else f"{bits[0]}.png"
            if len(bits) > 1:
                cur = []
                for enum in bits[1:]:
                    out.setdefault(enum, cur)
                cur.append(rel)
            elif cur is not None:
                cur.append(rel)
    return out


def parse_switches(text):
    """Map `case X: ... tile = TILEP_Y` / `return TILEP_Y` inside switch statements."""
    out = {}
    pending = []
    for tok in re.finditer(r"case\s+(\w+)\s*:|(?:tile\s*=|return)\s*(TILEP_\w+)|break;|return\b", text):
        if tok.group(1):
            pending.append(tok.group(1))
        elif tok.group(2):
            for p in pending:
                out.setdefault(p, tok.group(2))
            pending = []
        else:
            pending = []
    return out


def main():
    items_idx = parse_index(os.path.join(RL, "dc-item.txt"), "TILE")
    doll_idx = parse_index(os.path.join(RL, "dc-player.txt"), "TILEP", parts=True)
    pick = open(os.path.join(SRC, "tilepick-p.cc"), encoding="utf8", errors="replace").read()

    fn_parts = {
        "tilep_equ_weapon": "hand1", "tilep_equ_shield": "hand2", "tilep_equ_armour": "body",
        "tilep_equ_cloak": "cloak", "tilep_equ_helm": "helm", "tilep_equ_boots": "boots",
    }
    doll = {}
    for fn, part in fn_parts.items():
        m = re.search(r"tileidx_t " + fn + r"\(.*?\n\}\n", pick, re.S)
        if not m:
            continue
        for sub, tile in parse_switches(m.group(0)).items():
            if tile in doll_idx and (sub.startswith("WPN_") or sub.startswith("ARM_")):
                doll[sub] = {"part": part, "path": doll_idx[tile]}
    if "TILEP_ARM_NORMAL" in doll_idx:
        doll["ARM_GLOVES"] = {"part": "gloves", "path": doll_idx["TILEP_ARM_NORMAL"]}
    for st, tile in (("staff", "TILEP_HAND1_STAFF_LARGE"),):
        if tile in doll_idx:
            doll["__staff"] = {"part": "hand1", "path": doll_idx[tile]}

    m = re.search(r"tileidx_t tilep_species_to_base_tile\(.*?\n\}\n", pick, re.S)
    base = {}
    for sp, tile in parse_switches(m.group(0)).items():
        if sp.startswith("SP_") and tile in doll_idx:
            base[sp] = doll_idx[tile]

    items = json.load(open(os.path.join(DATA, "items.json"), encoding="utf8"))
    icon = {}
    missing = []

    def want(sub, *cands):
        for c in cands:
            if c in items_idx:
                icon[sub] = items_idx[c]
                return
        missing.append(sub)

    for sub in items["weapons"]:
        want(sub, f"TILE_{sub}")
    for sub in items["armour"]:
        a = sub[4:]
        want(sub, f"TILE_{sub}", f"TILE_ARM_{a}", f"TILE_THELM_{a}", f"TILE_ARM_{a.replace('_ARMOUR', '')}")
    for sub in items["missiles"]:
        want(sub, f"TILE_{sub}", f"TILE_{sub}0", f"TILE_MI_{sub[3:]}0")
    for sub in items["wands"]:
        want(sub, f"TILE_I_{sub}", f"TILE_{sub}", "TILE_WAND_OFFSET")
    for sub in items["potions"]:
        want(sub, f"TILE_I_{sub}", f"TILE_{sub}")
    for sub in items["scrolls"]:
        want(sub, f"TILE_I_{sub}", f"TILE_{sub}")
    for sub in items["jewellery"]:
        want(sub, f"TILE_I_{sub}", f"TILE_{sub}")
    for sub in items["staves"]:
        want(sub, f"TILE_I_{sub}", f"TILE_{sub}", "TILE_STAFF_OFFSET")
    for sub in items["misc"]:
        want(sub, f"TILE_{sub}", f"TILE_MISC_{sub[5:]}")
    for sub in items["talismans"]:
        want(sub, f"TILE_{sub}", f"TILE_TALISMAN_{sub[9:]}", *(["TILE_TALISMAN_SNAKE"] if sub == "TALISMAN_SERPENT" else []))

    generic = {}
    def first_path(pred):
        for k, v in items_idx.items():
            if pred(k, v):
                return k
        return None
    helm = first_path(lambda k, v: "headgear/helmet" in v)
    if helm:
        icon["ARM_HELMET"] = items_idx[helm]
        if "ARM_HELMET" in missing:
            missing.remove("ARM_HELMET")
    parch = first_path(lambda k, v: k.startswith("TILE_PARCHMENT") and "multi" not in v)
    for cls, cands in {
        "potion": ["TILE_POTION_OFFSET", "TILE_POT_CLEAR"], "scroll": ["TILE_SCROLL"],
        "wand": ["TILE_WAND_OFFSET"], "ring": ["TILE_RING_NORMAL_OFFSET"], "amulet": ["TILE_AMU_NORMAL_OFFSET"],
        "book": ["TILE_BOOK"], "parchment": [parch or "TILE_BOOK"],
        "gold": ["TILE_GOLD10", "TILE_GOLD05", "TILE_GOLD01"], "rune": ["TILE_MISC_RUNE_OF_ZOT"], "orb": ["TILE_ORB"],
        "gem": ["TILE_GEM_DUNGEON"], "staff": ["TILE_STAFF_OFFSET"], "manual": ["TILE_BOOK_MANUAL"],
    }.items():
        for c in cands:
            if c in items_idx:
                generic[cls] = items_idx[c]
                break

    # Copy only the files we use, flattening paths. Folders further down (dngn/altars, dngn/traps) aren't made here: keep them.
    for sub in ("item", "doll", "gui", "dngn"):
        d = os.path.join(OUT, sub)
        for f in os.listdir(d) if os.path.isdir(d) else []:
            if os.path.isfile(os.path.join(d, f)):
                os.remove(os.path.join(d, f))
    used = {}

    def copy(rel):
        if rel in used:
            return used[rel]
        src = os.path.join(RL, rel)
        if not os.path.exists(src):
            return None
        name = rel.replace("/", "_")
        sub = "doll" if rel.startswith("player/") else "gui" if rel.startswith("gui/") else "dngn" if rel.startswith("dngn/") else "item"
        dst_dir = os.path.join(OUT, sub)
        os.makedirs(dst_dir, exist_ok=True)
        shutil.copyfile(src, os.path.join(dst_dir, name))
        used[rel] = f"{sub}/{name}"
        return used[rel]

    out = {
        "items": {k: p for k, v in icon.items() if (p := copy(v))},
        "generic": {k: p for k, v in generic.items() if (p := copy(v))},
        "doll": {k: {"part": v["part"], "path": p} for k, v in doll.items() if (p := copy(v["path"]))},
        "base": {k: p for k, v in base.items() if (p := copy(v))},
        "appear": {},
    }
    # Unidentified-appearance tiles (potion colours, ring/amulet materials, wand gems...)
    for kind in ("potion", "ring", "amulet", "wand", "scroll", "book", "staff"):
        d = os.path.join(RL, "item", kind)
        names = sorted(f[:-4] for f in os.listdir(d)
                       if f.endswith(".png") and not f.startswith("i-") and f[:-4] not in ("unknown", "book_of_the_dead"))
        out["appear"][kind] = {n.replace("gem_", "").replace("scroll-", "").replace("_", " "): copy(f"item/{kind}/{n}.png")
                               for n in names}
    # Spell, ability and god-invocation icons for the action bar.
    def gui_index(txt, prefix_in, prefix_out):
        res, sdir = {}, ""
        for line in open(os.path.join(RL, txt), encoding="utf8"):
            parts = line.split()
            if not parts or parts[0].startswith("#"):
                continue
            if parts[0] == "%sdir":
                sdir = parts[1]
                continue
            if parts[0].startswith("%"):
                continue
            for enum in parts[1:]:
                key = prefix_out + (enum[len(prefix_in):] if enum.startswith(prefix_in) else enum)
                p = copy(f"{sdir}/{parts[0]}.png")
                if p and key not in res:
                    res[key] = p
        return res
    variants = parse_variants(["dc-wall.txt", "dc-floor.txt", "dc-feat.txt"])
    out["dngn"] = {}
    for enum in DNGN_TILES:
        files = [p for v in variants.get(enum, [])[:12] if (p := copy(v))]
        if files:
            out["dngn"][enum] = files
        else:
            print("no dungeon tile:", enum)
    print(f"dungeon tiles {len(out['dngn'])} ({sum(len(v) for v in out['dngn'].values())} variants)")
    out["spells"] = gui_index("dc-spells.txt", "", "SPELL_")
    out["abilities"] = gui_index("dc-abilities.txt", "ABILITY_", "ABIL_")
    inv = os.path.join(RL, "gui", "invocations")
    for fn in sorted(os.listdir(inv)):
        if fn.endswith(".png"):
            out["abilities"]["INV_" + fn[:-4].upper()] = copy(f"gui/invocations/{fn}")
    # Many spells and abilities use a tile of another name (Mercury Arrow: STING); Crawl's own tables say which.
    def tile(name):
        return out["abilities"].get("ABIL_" + name[len("ABILITY_"):]) if name.startswith("ABILITY_") else out["spells"].get("SPELL_" + name)
    table = open(os.path.join(SRC, "spl-data.h"), encoding="utf8").read()
    spells = {m[1]: p for m in re.finditer(r"^\s*(SPELL_\w+),[^{}]*?TILEG_(\w+)", table, re.M) if (p := tile(m[2]))}
    picks = open(os.path.join(SRC, "tilepick.cc"), encoding="utf8", errors="replace").read()
    fn = re.search(r"tileidx_t tileidx_ability\(.*?\n\}\n", picks, re.S)[0]
    abilities, cases = {}, []
    for m in re.finditer(r"case\s+(ABIL_\w+)\s*:|return\s+TILEG_(\w+)", fn):
        if m[1]:
            cases.append(m[1])
        else:
            abilities.update({c: p for c in cases if (p := tile(m[2]))})
            cases = []
    out["spells"].update(spells)
    out["abilities"].update(abilities)
    print(f"spell icons {len(out['spells'])}, ability icons {len(out['abilities'])}")
    with open(os.path.join(DATA, "tiles.json"), "w", encoding="utf8") as f:
        json.dump(out, f, indent=0)
    shutil.copyfile(os.path.join(RL, "license.txt"), os.path.join(OUT, "LICENSE-rltiles.txt"))
    print(f"item icons {len(out['items'])}, generic {len(out['generic'])}, doll layers {len(out['doll'])}, "
          f"species bases {len(out['base'])}, files {len(used)}")
    print("no icon:", ", ".join(missing))
    print("generic:", sorted(out["generic"]))


if __name__ == "__main__":
    main()
