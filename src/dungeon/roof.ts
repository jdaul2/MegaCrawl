// The top of a tower: three cells by three under the open sky, with a railing all round, high over the sea of cloud.
// Those who escape with the Orb of Zot find themselves here (game/finale.ts). Everything else on the map is permanent rock,
// drawn as open air (render/terrain.ts), so the only way off is the one the moon has in mind.
import { GXM, GYM } from "../constants";
import { F } from "./feature";
import { Level } from "./level";

export const ROOF = "BRANCH_ROOF";
/** The middle cell of the roof. */
export const ROOF_X = Math.floor(GXM / 2), ROOF_Y = Math.floor(GYM / 2);
/** How far around it the open air is drawn, in cells. */
export const ROOF_AIR = 5;

export const isRoof = (l: { branch: string } | undefined): boolean => l?.branch === ROOF;
/** One of the nine cells of the roof. */
export const onRoof = (x: number, y: number): boolean => Math.abs(x - ROOF_X) <= 1 && Math.abs(y - ROOF_Y) <= 1;
/** Open air around the roof: solid to the game, not drawn as a wall. */
export const roofAir = (x: number, y: number): boolean => !onRoof(x, y) && Math.max(Math.abs(x - ROOF_X), Math.abs(y - ROOF_Y)) <= ROOF_AIR;

/** Where the moon hangs over the roof: degrees round (as sky.ts reads `sunAt`) and up. Between two of the spires. */
export const MOON_AT: [number, number] = [187, 21];

/** The seed of the sky seen from a floor (render/outlook.ts). */
export const skySeed = (branch: string, depth: number): number => depth * 13 + branch.length * 7;

/** The spires of rock far off in the sky of a floor: the shader's azimuth (atan(z, x), radians), half width at the
 *  foot and height of the top (radians). */
export interface Spire { az: number; w: number; top: number }
const fract = (x: number) => x - Math.floor(x);
export function spires(seed: number): Spire[] {
  const s = seed % 97;
  return [0, 1, 2, 3, 4].map((k) => ({
    az: 6.2832 * fract(Math.sin((k + s) * 12.9898) * 43758.5453),
    w: 0.012 + 0.018 * fract(k * 0.618 + s * 0.31),
    top: 0.02 + 0.09 * fract(k * 0.37 + s * 0.71),
  }));
}

/** The towers round about, as seen from the roof: the very spires of the sky over the first floor. Each has a moon
 *  over it (its radius), how far off it is (for when the sound arrives) and the seconds into `others` at which its
 *  moon fires. */
const FAR = [520, 380, 640, 300, 450], SHOTS = [[1.2, 5.1], [2.4, 6.4], [0.6, 3.9], [3.1, 7.0], [1.8, 4.6]];
export const TOWERS: (Spire & { r: number; dist: number; shots: number[] })[] = spires(skySeed("BRANCH_DUNGEON", 1)).map((s, k) => ({ ...s, r: 0.012 + s.w * 0.9, dist: FAR[k], shots: SHOTS[k] }));

/** The way to the moon, as (x, y, z) with y up and z along the map's rows. */
export function moonWay(): [number, number, number] {
  const [az, el] = MOON_AT.map((d) => (d * Math.PI) / 180);
  return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
}

export function buildRoof(depth: number): Level {
  const l = new Level(ROOF, depth);
  l.wallFeat = F.STONE;
  l.feat.fill(F.PERMAROCK);
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) l.set(ROOF_X + x, ROOF_Y + y, F.FLOOR);
  l.arrival = [ROOF_X, ROOF_Y];
  l.dirty = true;
  return l;
}
