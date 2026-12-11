export const enum F {
  ROCK = 0,
  STONE,
  METAL,
  CRYSTAL,
  PERMAROCK,
  TREE,
  CLEAR_ROCK,
  CLEAR_STONE,
  CLEAR_PERMAROCK,
  SLIMY_WALL,
  FLOOR,
  DOOR,
  OPEN_DOOR,
  RUNED_DOOR,
  SEALED_DOOR,
  STAIRS_DOWN,
  STAIRS_UP,
  EXIT_DUNGEON,
  BRANCH_DOWN,
  BRANCH_UP,
  SHALLOW_WATER,
  DEEP_WATER,
  LAVA,
  STATUE,
  FOUNTAIN,
  DRY_FOUNTAIN,
  ALTAR,
  SHOP,
  TRAP,
  GRATE,
  ORB_PEDESTAL,
  ABANDONED_SHOP,
  /** A fountain whose water heals all; see fountains.ts. */
  BLESSED_FOUNTAIN,
  /** A platform to travel between floors by; see waypoints.ts. */
  WAYPOINT,
  COUNT,
}

interface FeatProps {
  name: string;
  solid: boolean;
  opaque: boolean;
  colour: number;
}

const P: FeatProps[] = [];
function def(f: F, name: string, solid: boolean, opaque: boolean, colour = 0x808080) {
  P[f] = { name, solid, opaque, colour };
}
def(F.ROCK, "rock wall", true, true, 0x8a6a45);
def(F.STONE, "stone wall", true, true, 0x8d8d8d);
def(F.METAL, "metal wall", true, true, 0x6f86a0);
def(F.CRYSTAL, "crystal wall", true, true, 0x6af07a);
def(F.PERMAROCK, "permanent rock wall", true, true, 0x4a3c30);
def(F.TREE, "tree", true, true, 0x2f7a2f);
def(F.CLEAR_ROCK, "translucent rock wall", true, false, 0x9fd8ff);
def(F.CLEAR_STONE, "translucent stone wall", true, false, 0xbfe8ff);
def(F.CLEAR_PERMAROCK, "translucent permanent rock wall", true, false, 0x9fbfff);
def(F.SLIMY_WALL, "slime covered rock wall", true, true, 0x4fcf4f);
def(F.FLOOR, "floor", false, false, 0x707070);
def(F.DOOR, "closed door", true, true, 0x8b5a2b);
def(F.OPEN_DOOR, "open door", false, false, 0x8b5a2b);
def(F.RUNED_DOOR, "runed door", true, true, 0xb07cff);
def(F.SEALED_DOOR, "sealed door", true, true, 0x707070);
def(F.STAIRS_DOWN, "stone staircase leading down", false, false, 0xe0e0e0);
def(F.STAIRS_UP, "stone staircase leading up", false, false, 0xe0e0e0);
def(F.EXIT_DUNGEON, "staircase leading out of the dungeon", false, false, 0xffd060);
def(F.BRANCH_DOWN, "branch entrance", false, false, 0xffa040);
def(F.BRANCH_UP, "branch exit", false, false, 0xffa040);
def(F.SHALLOW_WATER, "shallow water", false, false, 0x3f7fcf);
def(F.DEEP_WATER, "deep water", true, false, 0x1f3f9f);
def(F.LAVA, "lava", true, false, 0xff5010);
def(F.STATUE, "granite statue", true, false, 0x9a9a9a);
def(F.FOUNTAIN, "fountain", true, false, 0x5fafff);
def(F.DRY_FOUNTAIN, "dry fountain", true, false, 0x8a8a8a);
def(F.ALTAR, "altar", false, false, 0xffffff);
def(F.SHOP, "shop", true, false, 0xffd700);
def(F.TRAP, "trap", false, false, 0xc03030);
def(F.GRATE, "iron grate", true, false, 0x5a6a7a);
def(F.ORB_PEDESTAL, "pedestal", false, false, 0xffd060);
def(F.ABANDONED_SHOP, "abandoned shop", true, false, 0x806040);
def(F.BLESSED_FOUNTAIN, "blessed fountain", true, false, 0xfff0a0);
def(F.WAYPOINT, "waypoint", false, false, 0x60d0ff);

export function featProps(f: F): FeatProps {
  return P[f];
}
export function isSolid(f: F): boolean {
  return P[f].solid;
}
export function isOpaque(f: F): boolean {
  return P[f].opaque;
}
/** Wall-type features rendered as full-height blocks. */
export function isWallLike(f: F): boolean {
  return f <= F.SLIMY_WALL && f !== F.TREE;
}
export function isStairs(f: F): boolean {
  return f === F.STAIRS_DOWN || f === F.STAIRS_UP || f === F.EXIT_DUNGEON || f === F.BRANCH_DOWN || f === F.BRANCH_UP;
}
/** Passable for a land walker (closed doors count when the walker can open them). */
export function isWalkable(f: F, canOpenDoors = true): boolean {
  if (f === F.DOOR) return canOpenDoors;
  return !P[f].solid;
}

/** Default .des glyph -> feature (see docs/develop/levels/syntax.txt). */
export function glyphFeature(c: string): F | undefined {
  switch (c) {
    case "x": return F.ROCK;
    case "c": return F.STONE;
    case "v": return F.METAL;
    case "b": return F.CRYSTAL;
    case "X": return F.PERMAROCK;
    case "t": return F.TREE;
    case "m": return F.CLEAR_ROCK;
    case "n": return F.CLEAR_STONE;
    case "o": return F.CLEAR_PERMAROCK;
    case "+": return F.DOOR;
    case "=": return F.RUNED_DOOR;
    case "W": return F.SHALLOW_WATER;
    case "w": return F.DEEP_WATER;
    case "l": return F.LAVA;
    case "G": return F.STATUE;
    case "T": case "U": case "V": return F.FOUNTAIN;
    case "Y": return F.DRY_FOUNTAIN;
    case "B": case "C": case "_": return F.ALTAR;
    case "#": return F.GRATE;
    case "^": case "~": return F.TRAP;
    case ">": case "}": case ")": case "]": return F.STAIRS_DOWN;
    case "<": case "{": case "(": case "[": return F.STAIRS_UP;
    default: return undefined;
  }
}

/** Map a des feature name (KFEAT / SUBST targets) to a feature. */
export function namedFeature(name: string): F | undefined {
  const n = name.trim().toLowerCase().replace(/\s+/g, "_");
  if (n.length === 1) return glyphFeature(n);
  if (n.includes("stairs_down")) return F.STAIRS_DOWN;
  if (n.includes("stairs_up")) return F.STAIRS_UP;
  if (n.includes("altar")) return F.ALTAR;
  if (n.includes("fountain")) return n.includes("dry") ? F.DRY_FOUNTAIN : F.FOUNTAIN;
  if (n.includes("trap") || n.includes("web") || n === "shaft") return F.TRAP;
  if (n.includes("abandoned_shop")) return F.ABANDONED_SHOP;
  if (n.includes("shop") || n.includes("store") || n.includes("antique") || n.includes("emporium")) return F.SHOP;
  if (n.includes("deep_water")) return F.DEEP_WATER;
  if (n.includes("shallow_water")) return F.SHALLOW_WATER;
  if (n.includes("lava")) return F.LAVA;
  if (n.includes("tree") || n.includes("mangrove")) return F.TREE;
  if (n.includes("statue") || n.includes("idol")) return F.STATUE;
  if (n.includes("grate")) return F.GRATE;
  if (n.includes("runed")) return F.RUNED_DOOR;
  if (n.includes("open_door")) return F.OPEN_DOOR;
  if (n.includes("door")) return F.DOOR;
  if (n.includes("crystal")) return F.CRYSTAL;
  if (n.includes("metal")) return F.METAL;
  if (n.includes("clear")) return F.CLEAR_STONE;
  if (n.includes("permarock")) return F.PERMAROCK;
  if (n.includes("stone_wall")) return F.STONE;
  if (n.includes("rock_wall")) return F.ROCK;
  if (n.includes("slimy")) return F.SLIMY_WALL;
  if (n.includes("floor") || n.includes("arch") || n.includes("enter") || n.includes("exit") || n.includes("portal"))
    return F.FLOOR;
  return undefined;
}
