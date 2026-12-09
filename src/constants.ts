export const GXM = 80;
export const GYM = 70;
export const LOS_RADIUS = 7;
/** World units per dungeon tile. */
export const TILE = 2;
export const WALL_HEIGHT = 3;
export const EYE_HEIGHT = 1.55;
/** How much higher you are while flying. */
export const FLY_LIFT = 0.35;
/** Real seconds per Crawl turn (10 aut). */
export const TURN_SECONDS = 0.4;
export const AUT_SECONDS = TURN_SECONDS / 10;
/** Melee/ranged attacks (player and monsters) take this many times longer than Crawl's delay; movement is unaffected. */
export const ATTACK_TIME_MULT = 2;

/** Crawl's 16 console colours plus a few element colours. */
export const COLOURS: Record<string, number> = {
  black: 0x303040,
  blue: 0x3050d0,
  green: 0x30a030,
  cyan: 0x30a0a0,
  red: 0xc03030,
  magenta: 0xa030a0,
  brown: 0xa06a20,
  lightgray: 0xb8b8b8,
  lightgrey: 0xb8b8b8,
  darkgray: 0x707070,
  darkgrey: 0x707070,
  lightblue: 0x6a8cff,
  lightgreen: 0x60f060,
  lightcyan: 0x70ffff,
  lightred: 0xff6060,
  lightmagenta: 0xff70ff,
  yellow: 0xffff50,
  white: 0xffffff,
};

export function colourOf(name: string | undefined, fallback = 0xb8b8b8): number {
  if (!name) return fallback;
  const key = name.toLowerCase().replace(/^etc_/, "");
  if (key in COLOURS) return COLOURS[key];
  // ETC_* elemental colours
  if (key.includes("fire")) return 0xff7030;
  if (key.includes("ice") || key.includes("cold")) return 0x9fdfff;
  if (key.includes("elec") || key.includes("air")) return 0xd0f0ff;
  if (key.includes("earth")) return 0xa07040;
  if (key.includes("poison")) return 0x80ff40;
  if (key.includes("holy")) return 0xfff0a0;
  if (key.includes("unholy") || key.includes("dark")) return 0x7030a0;
  if (key.includes("elven")) return 0x80b080;
  if (key.includes("gold")) return 0xffd040;
  if (key.includes("silver")) return 0xd8d8e8;
  if (key.includes("iron")) return 0x8a8a9a;
  if (key.includes("bone")) return 0xe8e0c8;
  if (key.includes("blood")) return 0xa01010;
  if (key.includes("water")) return 0x4080ff;
  if (key.includes("jewel") || key.includes("magic") || key.includes("random") || key.includes("mutagenic")) return 0xd060ff;
  if (key.includes("tree")) return 0x40a040;
  if (key.includes("death")) return 0x606060;
  if (key.includes("undef")) return 0xc0c0c0;
  return fallback;
}
