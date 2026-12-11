// Weather that blows in from outside: rain, storms, snow and mist, now and then, on floors that open onto the sky or lie
// under it. Only the floor's state is kept here (level.weather); the renderer and the ears make the rest of it.
import { randomRange, weighted } from "../rng";
import type { Game } from "./game";

export type WeatherKind = "rain" | "storm" | "snow" | "fog";

/** What can blow in where, and how often each. Branches not here are sealed from the sky, or have no weather of this kind. */
const KINDS: Record<string, [WeatherKind, number][]> = {
  BRANCH_DUNGEON: [["rain", 5], ["storm", 2], ["fog", 2], ["snow", 1]],
  BRANCH_DEPTHS: [["storm", 3], ["rain", 2], ["fog", 2]],
  BRANCH_TEMPLE: [["rain", 3], ["fog", 1]],
  BRANCH_VAULTS: [["rain", 3], ["storm", 2], ["snow", 1]],
  BRANCH_ELF: [["rain", 3], ["snow", 2], ["fog", 1]],
  BRANCH_ORC: [["rain", 3], ["storm", 2], ["fog", 1]],
  BRANCH_LAIR: [["rain", 4], ["storm", 1], ["fog", 2]],
  BRANCH_SWAMP: [["rain", 3], ["fog", 4], ["storm", 1]],
  BRANCH_SHOALS: [["rain", 3], ["storm", 3], ["fog", 2]],
  BRANCH_SNAKE: [["rain", 2], ["fog", 2]],
  BRANCH_SPIDER: [["rain", 2], ["fog", 3]],
  BRANCH_CRYPT: [["fog", 3], ["rain", 2], ["storm", 1]],
  BRANCH_BAILEY: [["rain", 3], ["storm", 2]],
  BRANCH_NECROPOLIS: [["fog", 4], ["rain", 1]],
  BRANCH_DESOLATION: [["storm", 2], ["fog", 1]],
  BRANCH_COCYTUS: [["snow", 5]],
  BRANCH_ICE_CAVE: [["snow", 3]],
};

/** Seconds of calm between spells of weather, and how long a spell lasts. */
const CALM: [number, number] = [240, 720], SPELL: [number, number] = [70, 220];

/** What is blowing in on the floor now, if anything. */
export function weatherNow(g: Game): WeatherKind | undefined {
  const w = g.level.weather;
  return w?.kind && w.until > g.time ? (w.kind as WeatherKind) : undefined;
}

/** Once for each floor that is being played on. */
export function tickWeather(g: Game): void {
  const l = g.level, kinds = KINDS[l.branch];
  if (!kinds) return;
  const w = l.weather;
  // A new floor: calm for a while, though not always long.
  if (!w) { l.weather = { kind: "", until: g.time + randomRange(30, CALM[1]) }; return; }
  if (g.time < w.until) return;
  l.weather = w.kind ? { kind: "", until: g.time + randomRange(...CALM) } : { kind: weighted(kinds) ?? "rain", until: g.time + randomRange(...SPELL) };
}
