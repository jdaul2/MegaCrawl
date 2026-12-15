// What each branch is dressed with: architecture, light fixtures, props, floor stains, fog and drifting particles.
// Purely visual; see decor.ts for how it is placed.
import { MOON_AT } from "../dungeon/roof";

export type FixtureKind = "torch" | "lantern" | "candles" | "mushrooms" | "crystal";
export type FloorProp = "barrel" | "crate" | "urn" | "bones" | "skulls" | "rubble" | "rocks" | "stalagmite" | "mushrooms" | "crystal" | "ice"
  | "candles" | "grass" | "reeds" | "coral" | "eggs" | "pustule" | "sarcophagus" | "bookcase" | "rack" | "coffer";
export type WallProp = "banner" | "chains" | "vines" | "roots" | "shield" | "plaque";
export type CeilProp = "stalactite" | "hangingChain" | "hangingVine" | "icicles" | "slimeDrip" | "cocoon";

export type Weighted<T> = [T, number][];

/** Particles that drift through the air around the camera. */
export interface Motes {
  colour: number;
  n: number;
  size: number;
  alpha: number;
  /** World units per second. */
  vel: [number, number, number];
  sway: number;
  /** 0 = steady, 1 = blinks fully on and off (fireflies). */
  blink?: number;
  /** Glowing (additive) rather than solid. */
  glow?: boolean;
}

/** What can be heard outside (see audio/ambience.ts). */
export type Air = "day" | "night" | "marsh" | "sea" | "hell" | "void" | "ice" | "waste";

/** An open sky instead of a ceiling. */
export interface Sky {
  air: Air;
  zenith: number;
  /** Also the colour of the distance fog. */
  horizon: number;
  sun: number;
  /** Azimuth and elevation in degrees. */
  sunAt: [number, number];
  sunSize: number;
  stars: number;
  /** Cover, 0 (clear) to 1 (overcast). */
  clouds: number;
  cloud: number;
  /** Clouds wind around the zenith. */
  swirl?: number;
  /** The moon has a face; over Zot it is nearer, and it knows what you carry. */
  moonFace?: boolean | "zot";
  /** What is about, far off: shooting stars and torches in the mountains, bats, or birds and something larger. */
  life?: "night" | "twilight" | "morning";
  /** Strength of the sunlight and of the general skylight. */
  power: number;
  ambient: number;
  /** Distance at which the fog closes. */
  far: number;
}

export interface Theme {
  sky?: Sky;
  /** Indoors: what may lie outside the windows and balconies in the outermost walls. One is picked per level. */
  outlook?: Sky[];
  /** Height of the steps or hills in the floor (world units). */
  relief?: number;
  /** Masonry (plinths, cornices, pilasters, ceiling beams) instead of rough rock. */
  built: boolean;
  fog: number;
  fixture: FixtureKind;
  light: number;
  /** Fixtures are at least this many tiles apart. */
  spacing: number;
  accent: number;
  floor: Weighted<FloorProp>;
  floorDensity: number;
  wall: Weighted<WallProp>;
  wallDensity: number;
  ceil: Weighted<CeilProp>;
  ceilDensity: number;
  /** Chance of a cobweb in a ceiling corner. */
  webs: number;
  motes: Motes;
  mist?: { colour: number; alpha: number };
  /** Floor stains: colour and chance per floor cell. */
  stains: [number, number][];
  /** Shafts of light falling through cracks in the ceiling. */
  shafts?: number;
  /** Water dripping from the ceiling. */
  drips?: boolean;
}

const dust = (colour = 0xffe0b0, alpha = 0.35): Motes => ({ colour, n: 260, size: 0.018, alpha, vel: [0.05, -0.02, 0.03], sway: 0.25, glow: true });
const embers = (colour: number, n = 260): Motes => ({ colour, n, size: 0.028, alpha: 0.9, vel: [0.12, 0.45, 0.05], sway: 0.35, blink: 0.4, glow: true });
const snow = (colour = 0xe8f6ff): Motes => ({ colour, n: 420, size: 0.03, alpha: 0.7, vel: [0.15, -0.45, 0.1], sway: 0.3 });
const fireflies = (colour: number, n = 90): Motes => ({ colour, n, size: 0.05, alpha: 0.9, vel: [0.08, 0.03, 0.06], sway: 0.9, blink: 1, glow: true });
const ash = (colour = 0x9a9490): Motes => ({ colour, n: 320, size: 0.028, alpha: 0.5, vel: [0.1, -0.2, 0.06], sway: 0.4 });

const MOONLIT: Sky = {
  air: "night", zenith: 0x060a1c, horizon: 0x18233c, sun: 0xb8c8f0, sunAt: [35, 38], sunSize: 0.0016, moonFace: true, life: "night", stars: 1, clouds: 0.42, cloud: 0x1c2438, power: 1.1, ambient: 1.1, far: 26,
};
const BURNING: Sky = {
  air: "hell", zenith: 0x1c0403, horizon: 0x6a1a08, sun: 0xff5a20, sunAt: [60, 14], sunSize: 0.004, stars: 0, clouds: 0.72, cloud: 0x2c0c08, power: 1.2, ambient: 1, far: 26,
};
const MOONRISE: Sky = { ...MOONLIT, zenith: 0x0c1636, horizon: 0x3a5078, sunAt: [250, 26], sunSize: 0.003, cloud: 0x2c3a5c, power: 1.4 };
const DAY: Sky = {
  air: "day", zenith: 0x2c62a8, horizon: 0xa8c4d4, sun: 0xfff0c8, sunAt: [130, 38], sunSize: 0.0016, life: "morning", stars: 0, clouds: 0.5, cloud: 0xdce4ea, power: 2.4, ambient: 1.6, far: 32,
};
const DUSK: Sky = {
  air: "night", zenith: 0x24305c, horizon: 0xd08048, sun: 0xffa050, sunAt: [285, 16], sunSize: 0.003, life: "twilight", stars: 0.25, clouds: 0.52, cloud: 0xb0644c, power: 2, ambient: 1.3, far: 32,
};
const OVERCAST: Sky = { ...DAY, zenith: 0x58707c, horizon: 0xa4b4a8, sun: 0xf0f0d0, sunAt: [40, 45], clouds: 0.8, cloud: 0x98a8a4, power: 1.7 };
const ASTRAL: Sky = {
  air: "void", zenith: 0x0a0420, horizon: 0x4a1c80, sun: 0xb070ff, sunAt: [200, 40], sunSize: 0.004, stars: 1.4, clouds: 0.6, cloud: 0x4c1c80, swirl: 1, power: 1.5, ambient: 1, far: 26,
};

/** Over Zot. */
const ZOT_MOON: Sky = { ...ASTRAL, moonFace: "zot", sunAt: [200, 14], sunSize: 0.0064 };
/** Over the top of the tower at the end (game/finale.ts): a clear night, the moon low over the cloud. */
const ROOF_NIGHT: Sky = { ...MOONLIT, zenith: 0x040714, horizon: 0x182240, sunAt: MOON_AT, sunSize: 0.002, clouds: 0.22, cloud: 0x1a2236, power: 1.4, ambient: 1.25 };

const DUNGEON: Theme = {
  outlook: [DUSK, DAY, MOONRISE],
  built: true, fog: 0x040406, fixture: "torch", light: 0xff9040, spacing: 3, accent: 0x7a2020,
  floor: [["barrel", 4], ["crate", 4], ["rubble", 5], ["bones", 3], ["urn", 3]], floorDensity: 0.17,
  wall: [["banner", 3], ["chains", 3], ["shield", 1]], wallDensity: 0.1,
  ceil: [["hangingChain", 1]], ceilDensity: 0.012, webs: 0.3,
  motes: dust(), stains: [[0x2a2018, 0.06], [0x3a0c08, 0.015], [0x24351a, 0.05]], drips: true,
};

const CAVE: Theme = {
  ...DUNGEON, built: false,
  floor: [["rocks", 6], ["stalagmite", 4], ["bones", 2], ["rubble", 2]], floorDensity: 0.26,
  wall: [["roots", 2]], wallDensity: 0.09, ceil: [["stalactite", 1]], ceilDensity: 0.12, webs: 0.1,
};

const HELL: Theme = {
  ...DUNGEON, fog: 0x120302, light: 0xff5020, accent: 0x801010,
  floor: [["skulls", 5], ["bones", 4], ["rubble", 3]], floorDensity: 0.22,
  wall: [["chains", 4], ["banner", 2]], wallDensity: 0.2, ceil: [["hangingChain", 1]], ceilDensity: 0.04, webs: 0,
  outlook: [BURNING], motes: embers(0xff7030), stains: [[0x4a0c06, 0.1], [0x100806, 0.1]], drips: false,
};

const CRYPT: Theme = {
  ...DUNGEON, outlook: [MOONRISE], fog: 0x05070a, fixture: "candles", light: 0x80e0a0, accent: 0x303048,
  floor: [["sarcophagus", 4], ["bones", 4], ["urn", 4], ["skulls", 2], ["candles", 2]], floorDensity: 0.2,
  wall: [["plaque", 4], ["chains", 1]], wallDensity: 0.14, webs: 0.65,
  motes: dust(0xc0d8e0, 0.3), mist: { colour: 0x7890a0, alpha: 0.05 }, stains: [[0x15181c, 0.1], [0x300c0c, 0.02]], drips: false,
};

const ICE: Theme = {
  ...CAVE, outlook: [{ ...DAY, air: "ice", zenith: 0x3878b0, horizon: 0xc0dcec }, MOONRISE], fog: 0x0a141c, fixture: "crystal", light: 0x80d8ff, accent: 0x80c0e0,
  floor: [["ice", 6], ["rocks", 2]], floorDensity: 0.26, wall: [], wallDensity: 0, ceil: [["icicles", 1]], ceilDensity: 0.16, webs: 0,
  motes: snow(), mist: { colour: 0xb0d8f0, alpha: 0.05 }, stains: [[0xd8f0ff, 0.12]], drips: false,
};

const FIRE: Theme = {
  ...HELL, built: false, floor: [["rocks", 5], ["stalagmite", 4], ["skulls", 2]], floorDensity: 0.23, ceil: [["stalactite", 1]], ceilDensity: 0.1,
};

const ARCANE: Theme = {
  ...DUNGEON, outlook: [ASTRAL], fog: 0x0a0512, fixture: "crystal", light: 0xb060ff, accent: 0x502080,
  floor: [["crystal", 4], ["bookcase", 2], ["urn", 2], ["rubble", 1]], floorDensity: 0.14,
  wall: [["banner", 3], ["plaque", 2]], wallDensity: 0.14, ceil: [], ceilDensity: 0, webs: 0,
  motes: fireflies(0xc080ff, 150), stains: [[0x3a1858, 0.05]], drips: false,
};

/** How much light is left that comes from nowhere in particular: every three floors down the main dungeon there is less of it. */
const DIMMER = [1, 0.82, 0.68, 0.56, 0.47], DEPTHS = 0.42;
export const daylight = (branch: string, depth: number): number =>
  branch === "BRANCH_DUNGEON" ? DIMMER[Math.max(0, Math.min(DIMMER.length - 1, Math.floor((depth - 1) / 3)))] : branch === "BRANCH_DEPTHS" ? DEPTHS : 1;

const THEMES: Record<string, Theme> = {
  BRANCH_DUNGEON: DUNGEON,
  BRANCH_DEPTHS: {
    ...DUNGEON, outlook: [MOONRISE, ASTRAL, DUSK], fog: 0x060408, accent: 0x402050, floor: [["rubble", 5], ["bones", 4], ["skulls", 2], ["urn", 2], ["rack", 2]],
    webs: 0.35, motes: dust(0xd0b0ff), mist: { colour: 0x605070, alpha: 0.03 },
  },
  BRANCH_TEMPLE: {
    ...DUNGEON, outlook: [DAY, { ...DAY, zenith: 0x4878a8, horizon: 0xf0d8a0, sun: 0xffe090, sunAt: [130, 24] }], fog: 0x080a08, fixture: "candles", light: 0xffc070, accent: 0x806020, floor: [["candles", 5], ["urn", 4], ["grass", 4]],
    wall: [["vines", 5], ["banner", 3]], wallDensity: 0.34, ceil: [["hangingVine", 1]], ceilDensity: 0.04, webs: 0,
    motes: dust(0xfff0b0, 0.6), stains: [[0x2a4a1c, 0.1]], shafts: 0xffe8b0, drips: false,
  },
  BRANCH_VAULTS: {
    ...DUNGEON, fixture: "lantern", light: 0xffc060, accent: 0x204080, floor: [["crate", 5], ["barrel", 3], ["coffer", 3], ["rack", 3], ["bookcase", 1]],
    wall: [["banner", 4], ["shield", 3]], wallDensity: 0.2, ceil: [], webs: 0.05, stains: [[0x1a1a20, 0.05]], drips: false,
  },
  BRANCH_ELF: {
    ...DUNGEON, outlook: [{ ...MOONRISE, zenith: 0x0a2440, horizon: 0x3c8088, stars: 1.3 }], fog: 0x060a10, fixture: "crystal", light: 0x90c8ff, accent: 0x206050, floor: [["bookcase", 4], ["urn", 4], ["crystal", 2], ["rack", 1]],
    wall: [["banner", 5], ["vines", 1]], wallDensity: 0.24, ceil: [], webs: 0, motes: fireflies(0x90d8ff, 110), stains: [], drips: false,
  },
  BRANCH_ORC: {
    ...CAVE, accent: 0x7a3010, floor: [["rocks", 5], ["barrel", 3], ["crate", 3], ["rack", 2], ["bones", 4], ["skulls", 1]], floorDensity: 0.23,
    wall: [["banner", 3], ["shield", 3], ["chains", 1]], wallDensity: 0.12, stains: [[0x3a0c08, 0.04], [0x2a2018, 0.08]], drips: false,
  },
  BRANCH_LAIR: {
    ...CAVE, outlook: [OVERCAST, DAY], fog: 0x060c06, fixture: "mushrooms", light: 0x60ffb0, accent: 0x305020, floor: [["grass", 8], ["rocks", 4], ["mushrooms", 2], ["bones", 2]], floorDensity: 0.42,
    wall: [["vines", 4], ["roots", 4]], wallDensity: 0.35, ceil: [["hangingVine", 3], ["stalactite", 1]], ceilDensity: 0.12, webs: 0.05,
    motes: fireflies(0xc8ff70), stains: [[0x24401a, 0.18], [0x2a2010, 0.08]], shafts: 0xc8e8a0,
  },
  BRANCH_SWAMP: {
    sky: { air: "marsh", zenith: 0x2a3a34, horizon: 0x52604a, sun: 0xd8d890, sunAt: [110, 22], sunSize: 0.002, stars: 0, clouds: 0.78, cloud: 0x4a5848, power: 0.7, ambient: 1.4, far: 26 },
    relief: 0.45,
    ...CAVE, fog: 0x0a120a, fixture: "mushrooms", light: 0x90ff60, accent: 0x304020, floor: [["reeds", 8], ["grass", 5], ["mushrooms", 2], ["rocks", 2]], floorDensity: 0.45,
    wall: [["vines", 4], ["roots", 5]], wallDensity: 0.35, ceil: [["hangingVine", 1]], ceilDensity: 0.14, webs: 0.1,
    motes: fireflies(0xd8ff60, 130), mist: { colour: 0x90a880, alpha: 0.07 }, stains: [[0x1c2c10, 0.2]], shafts: 0xa8c890,
  },
  BRANCH_SHOALS: {
    sky: { air: "sea", zenith: 0x2060b8, horizon: 0x9cc4dc, sun: 0xffe0a0, sunAt: [140, 32], sunSize: 0.0014, life: "morning", stars: 0, clouds: 0.5, cloud: 0xe8eef4, power: 2.6, ambient: 1.9, far: 34 },
    relief: 0.65,
    ...CAVE, fog: 0x08101a, fixture: "lantern", light: 0xffd890, accent: 0x205080, floor: [["coral", 5], ["rocks", 4], ["barrel", 1], ["crate", 1], ["grass", 2]], floorDensity: 0.23,
    wall: [], wallDensity: 0, ceil: [["stalactite", 1]], ceilDensity: 0.03, webs: 0,
    motes: dust(0xd0f0ff, 0.5), mist: { colour: 0xa0c0d0, alpha: 0.03 }, stains: [[0xe8d8a0, 0.06]], shafts: 0xc0e0ff, drips: false,
  },
  BRANCH_SNAKE: {
    ...DUNGEON, outlook: [OVERCAST, DUSK], fog: 0x050a06, light: 0x90ff50, accent: 0x307030, floor: [["urn", 5], ["bones", 3], ["rubble", 2], ["eggs", 3]],
    wall: [["banner", 3], ["vines", 3], ["plaque", 1]], wallDensity: 0.2, motes: dust(0xc0ffa0), stains: [[0x2a4a1c, 0.06]],
  },
  BRANCH_SPIDER: {
    ...CAVE, outlook: [MOONRISE], fog: 0x060608, fixture: "mushrooms", light: 0xb080ff, accent: 0x404040, floor: [["eggs", 6], ["rocks", 5], ["bones", 4]], floorDensity: 0.29,
    wall: [["roots", 2]], ceil: [["cocoon", 3], ["stalactite", 2]], ceilDensity: 0.07, webs: 0.95, motes: dust(0xd8d8e0, 0.4), stains: [[0xb0b0b0, 0.05]], drips: false,
  },
  BRANCH_SLIME: {
    ...CAVE, outlook: undefined, fog: 0x081008, fixture: "mushrooms", light: 0x60ff40, accent: 0x408020, floor: [["pustule", 8], ["bones", 1]], floorDensity: 0.33,
    wall: [], wallDensity: 0, ceil: [["slimeDrip", 1]], ceilDensity: 0.14, webs: 0,
    motes: { colour: 0x90ff60, n: 160, size: 0.035, alpha: 0.5, vel: [0.03, 0.2, 0.02], sway: 0.3, glow: true }, mist: { colour: 0x60a040, alpha: 0.04 }, stains: [[0x4a9a20, 0.15]],
  },
  BRANCH_CRYPT: CRYPT,
  BRANCH_TOMB: {
    ...CRYPT, outlook: [{ ...DAY, air: "waste", zenith: 0x5080a8, horizon: 0xe0c890, cloud: 0xe8dcc0, clouds: 0.3, power: 2.8 }], fog: 0x0c0905, fixture: "torch", light: 0xffa850, accent: 0x806020, floor: [["sarcophagus", 6], ["urn", 6], ["coffer", 1], ["skulls", 1]],
    wall: [["plaque", 5], ["banner", 1]], webs: 0.3, motes: dust(0xffd890, 0.5), mist: undefined, stains: [[0xb09050, 0.1]],
  },
  BRANCH_ZOT: { ...ARCANE, outlook: [ZOT_MOON] },
  BRANCH_ROOF: {
    ...DUNGEON, outlook: [ROOF_NIGHT], fog: 0x0a1020, relief: 0, floor: [], floorDensity: 0, wall: [], wallDensity: 0, ceil: [], ceilDensity: 0, webs: 0,
    motes: { ...dust(0xb8c4ff, 0.18), n: 60 }, stains: [], drips: false,
  },
  BRANCH_VESTIBULE: HELL,
  BRANCH_DIS: { ...HELL, outlook: [{ ...BURNING, zenith: 0x141210, horizon: 0x6a4418, sun: 0xffa040, cloud: 0x2c2018 }], fog: 0x0a0806, light: 0xffa040, accent: 0x505860, floor: [["rack", 3], ["skulls", 3], ["rubble", 2], ["coffer", 1]] },
  BRANCH_GEHENNA: { ...FIRE, sky: BURNING, relief: 0.8 },
  BRANCH_COCYTUS: { ...ICE, sky: { ...MOONLIT, air: "ice", zenith: 0x04101e, horizon: 0x28485c, cloud: 0x2c6068, clouds: 0.5, stars: 1.3, ambient: 1.3 }, relief: 0.6 },
  BRANCH_TARTARUS: { ...CRYPT, outlook: [{ ...MOONLIT, air: "void", horizon: 0x202c60, sun: 0x8090ff, swirl: 0.5, clouds: 0.6 }], fog: 0x05060e, light: 0x7090ff, motes: { ...ash(0x8090c0), glow: true, alpha: 0.35 }, mist: { colour: 0x5060a0, alpha: 0.06 } },
  BRANCH_PANDEMONIUM: {
    sky: { air: "hell", zenith: 0x22021a, horizon: 0x641038, sun: 0xff60a0, sunAt: [200, 24], sunSize: 0.005, stars: 0.4, clouds: 0.62, cloud: 0x3c0824, swirl: 0.6, power: 1.2, ambient: 1.1, far: 26 },
    ...ARCANE, fog: 0x100408, light: 0xff4080, accent: 0x801040, floor: [["crystal", 4], ["skulls", 4], ["rubble", 2]], motes: embers(0xff60c0, 200) },
  BRANCH_ABYSS: {
    sky: { air: "void", zenith: 0x05010e, horizon: 0x2a0f48, sun: 0x9050ff, sunAt: [0, 70], sunSize: 0.0005, stars: 1.4, clouds: 0.6, cloud: 0x32125c, swirl: 1.4, power: 0.8, ambient: 1, far: 24 },
    relief: 1,
    ...ARCANE, built: false, fog: 0x08040e, light: 0x9050ff, floor: [["crystal", 3], ["rocks", 4], ["pustule", 2]], wall: [["roots", 1]], wallDensity: 0.17,
    ceil: [["stalactite", 1]], ceilDensity: 0.06, mist: { colour: 0x604090, alpha: 0.05 },
  },
  BRANCH_VOLCANO: { ...FIRE, sky: BURNING, relief: 0.8 },
  BRANCH_CRUCIBLE: FIRE,
  BRANCH_ICE_CAVE: ICE,
  BRANCH_OSSUARY: { ...CRYPT, outlook: undefined, floor: [["bones", 6], ["skulls", 6], ["urn", 3]], floorDensity: 0.26, light: 0xffa850, fixture: "torch" },
  BRANCH_NECROPOLIS: { ...CRYPT, sky: MOONLIT },
  BRANCH_BAILEY: { ...DUNGEON, sky: MOONLIT, accent: 0x203870, floor: [["barrel", 4], ["crate", 4], ["rack", 3], ["grass", 3]], webs: 0, drips: false },
  BRANCH_ARENA: {
    ...DUNGEON, accent: 0x802020, floor: [["rack", 4], ["bones", 3], ["rubble", 2]], webs: 0, drips: false,
    sky: { air: "day", zenith: 0x24305c, horizon: 0xc07848, sun: 0xffa050, sunAt: [75, 12], sunSize: 0.003, life: "twilight", stars: 0.2, clouds: 0.5, cloud: 0xb06850, power: 2, ambient: 1.3, far: 32 },
  },
  BRANCH_SEWER: {
    ...DUNGEON, outlook: undefined, fog: 0x060a05, fixture: "lantern", light: 0xc0e060, floor: [["barrel", 3], ["bones", 3], ["rubble", 3], ["mushrooms", 3]],
    wall: [["chains", 2], ["vines", 3]], mist: { colour: 0x708050, alpha: 0.05 }, stains: [[0x2a3a10, 0.2]],
  },
  BRANCH_BAZAAR: { ...DUNGEON, fixture: "lantern", light: 0xffc870, accent: 0x803080, floor: [["crate", 5], ["barrel", 4], ["urn", 5], ["coffer", 3]], floorDensity: 0.26, wallDensity: 0.34, wall: [["banner", 1]], webs: 0, drips: false },
  BRANCH_TROVE: { ...DUNGEON, outlook: undefined, fixture: "lantern", light: 0xffd060, accent: 0x806010, floor: [["coffer", 6], ["urn", 3]], motes: dust(0xffe080, 0.7), webs: 0, drips: false },
  BRANCH_WIZLAB: ARCANE,
  BRANCH_DESOLATION: {
    sky: { air: "waste", zenith: 0x7090a8, horizon: 0xd0c8b0, sun: 0xfff4d8, sunAt: [160, 50], sunSize: 0.0018, stars: 0, clouds: 0.35, cloud: 0xe0dcd0, power: 2.6, ambient: 1.8, far: 32 }, relief: 1,
    ...CAVE, fog: 0x0e0c08, floor: [["rocks", 4], ["bones", 4], ["rubble", 3]], ceil: [], ceilDensity: 0, motes: { ...ash(0xd8c8a0), vel: [0.9, -0.1, 0.4] }, stains: [[0xd0c090, 0.1]], drips: false },
};

/** Ziggurats, labyrinths and gauntlets have no outside. */
const SEALED: Theme = { ...DUNGEON, outlook: undefined };

export function themeOf(branch: string): Theme {
  return THEMES[branch] ?? SEALED;
}

/** What a floor of the Dungeon has been (game/folk.ts) shows in what stands about there. */
const FOLK: Record<string, Partial<Theme>> = {
  warren: {
    light: 0xff8030, accent: 0x5a6a20, floor: [["bones", 6], ["barrel", 4], ["crate", 3], ["skulls", 2], ["rubble", 3]], floorDensity: 0.24,
    wall: [["banner", 4], ["shield", 3], ["roots", 1]], wallDensity: 0.14, webs: 0.15, stains: [[0x2a2018, 0.14], [0x3a0c08, 0.05], [0x3a3418, 0.06]],
  },
  cellar: {
    fog: 0x04080a, fixture: "lantern", light: 0xffb060, floor: [["barrel", 8], ["crate", 4], ["mushrooms", 2], ["rubble", 1]], floorDensity: 0.23,
    wall: [["vines", 3], ["chains", 2]], wallDensity: 0.12, webs: 0.4, mist: { colour: 0x708890, alpha: 0.05 }, stains: [[0x121a1c, 0.2], [0x24351a, 0.12]], drips: true,
  },
  garrison: {
    accent: 0x24406c, floor: [["rack", 6], ["crate", 5], ["barrel", 3], ["rubble", 3]], floorDensity: 0.2,
    wall: [["shield", 5], ["banner", 5], ["chains", 1]], wallDensity: 0.2, webs: 0.55, stains: [[0x2a2018, 0.05], [0x3a0c08, 0.03]], drips: false,
  },
  chapel: {
    fixture: "candles", light: 0xffd090, accent: 0x5a2a6a, floor: [["candles", 5], ["urn", 5], ["bones", 2], ["rubble", 2]], floorDensity: 0.16,
    wall: [["plaque", 5], ["banner", 3]], wallDensity: 0.18, webs: 0.45, motes: dust(0xfff0d0, 0.5), shafts: 0xc8d0ff, stains: [[0x1c1a20, 0.05]], drips: false,
  },
  mine: {
    built: false, fixture: "lantern", light: 0xffc070, accent: 0x6a4a20, floor: [["rocks", 6], ["rubble", 6], ["crate", 3], ["barrel", 2]], floorDensity: 0.3,
    wall: [["roots", 2], ["chains", 2]], wallDensity: 0.08, ceil: [["hangingChain", 2], ["stalactite", 2]], ceilDensity: 0.05, webs: 0.25,
    motes: ash(0xa89c88), stains: [[0x2a241c, 0.14]], drips: false,
  },
};

/** The Orb of Zot is on its way out, and the dungeon knows; and how low the torches have burned on a floor long known, 1 being new. Both
 * are set by the renderer. */
export const UNREST = { on: false, low: 1 };

/** How a floor looks: its branch, what it has been, and whether the Orb is carried through it. What stands where never hangs on the Orb. */
export function themeFor(l: { branch: string; folk?: string }): Theme {
  let t = themeOf(l.branch);
  if (l.folk && FOLK[l.folk]) t = { ...t, ...FOLK[l.folk] };
  if (UNREST.on && l.branch !== "BRANCH_ROOF") t = { ...t, light: 0xa048ff, accent: 0x502080, motes: embers(0xb060ff, 200), shafts: t.shafts === undefined ? undefined : 0xa060ff };
  return t;
}

/** The sky over a floor: its own, or the one seen from its windows (the same for everyone); none if it is sealed in. */
export function skyOver(branch: string, depth: number): Sky | undefined {
  const t = themeOf(branch);
  if (t.sky) return t.sky;
  const o = t.outlook;
  if (!o) return undefined;
  let h = ((depth * 7 + branch.length) * 73856093) ^ ((branch.charCodeAt(7) + depth) * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return o[Math.floor((((h ^ (h >>> 16)) >>> 0) / 4294967296) * o.length)];
}

/** The skies to be seen from indoors; none for open branches and those that are sealed in. */
export function outlooks(branch: string): Sky[] | undefined {
  const t = themeOf(branch);
  return t.sky ? undefined : t.outlook;
}
