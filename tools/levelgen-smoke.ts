// Headless smoke test: generate whole dungeons and verify every level's stairs are mutually reachable.
// Usage: npx tsx tools/levelgen-smoke.ts [runs]   (MAP=1 prints D:1, VERBOSE=1 prints every level)
import { readFileSync } from "node:fs";
import { loadData } from "../src/data";
import { buildLevel } from "../src/dungeon/builder";
import { planDungeon } from "../src/dungeon/population";
import { F, isSolid } from "../src/dungeon/feature";
import { resetIdentification } from "../src/game/items";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();

const glyph: Record<number, string> = {
  [F.FLOOR]: ".", [F.DOOR]: "+", [F.STAIRS_DOWN]: ">", [F.STAIRS_UP]: "<", [F.EXIT_DUNGEON]: "<",
  [F.BRANCH_DOWN]: "}", [F.BRANCH_UP]: "{", [F.SHALLOW_WATER]: "~", [F.DEEP_WATER]: "w", [F.LAVA]: "l",
  [F.TREE]: "t", [F.STATUE]: "8", [F.ALTAR]: "_", [F.FOUNTAIN]: "T", [F.TRAP]: "^", [F.GRATE]: "#", [F.PERMAROCK]: "X",
};
const walk = (f: F) => !(f <= F.SLIMY_WALL || f === F.DEEP_WATER || f === F.LAVA || f === F.STATUE ||
  f === F.FOUNTAIN || f === F.DRY_FOUNTAIN || f === F.GRATE || f === F.SEALED_DOOR);

const runs = Number(process.argv[2] ?? 3);
let errors = 0, levels = 0, maxMons = 0, maxMs = 0;
for (let run = 0; run < runs; run++) {
  const plan = planDungeon();
  const ctx = { plan, placedUniques: new Set<string>() };
  for (const [id, b] of plan) {
    // Pandemonium is endless; a few regions are enough.
    for (let d = 1; d <= (id === "BRANCH_PANDEMONIUM" ? 6 : b.levels); d++) {
      const t0 = performance.now();
      const l = buildLevel(ctx, id, d);
      const dt = performance.now() - t0;
      levels++;
      maxMons = Math.max(maxMons, l.monsters.length);
      maxMs = Math.max(maxMs, dt);
      const s0 = l.stairs[0];
      const dist = l.distanceMap(s0.x, s0.y, walk, 999);
      const unreachable = l.stairs.filter((s) => dist[l.idx(s.x, s.y)] < 0).length;
      // Diagonal-only gaps between walls can't be walked through in 3D.
      const open = (x: number, y: number) => { const f = l.get(x, y); return !isSolid(f) || f === F.DOOR || f === F.RUNED_DOOR; };
      let squeezes = 0;
      for (let y = 1; y < l.h - 2; y++) for (let x = 1; x < l.w - 2; x++) {
        if ((open(x, y) && open(x + 1, y + 1) && !open(x + 1, y) && !open(x, y + 1)) || (open(x + 1, y) && open(x, y + 1) && !open(x, y) && !open(x + 1, y + 1))) squeezes++;
      }
      if (unreachable || squeezes) errors++;
      if (unreachable || squeezes || process.env.VERBOSE)
        console.log(`${id}:${d} ${dt.toFixed(0)}ms mons=${l.monsters.length} items=${l.items.length} unreachable=${unreachable} squeezes=${squeezes} vaults=[${l.vaultNames.join(", ")}]`);
      if (process.env.MAP && run === 0 && id === "BRANCH_DUNGEON" && d === 1) {
        for (let y = 0; y < l.h; y++) {
          let row = "";
          for (let x = 0; x < l.w; x++) {
            const m = l.monsterAt(x, y);
            row += m ? m.def.glyph : l.items.some((i) => i.x === x && i.y === y) ? "%" : glyph[l.get(x, y)] ?? "#";
          }
          console.log(row);
        }
      }
    }
  }
}
console.log(`${levels} levels, max monsters/level=${maxMons}, slowest=${maxMs.toFixed(0)}ms`);
console.log(errors ? `FAIL: ${errors} levels with unreachable stairs or diagonal squeezes` : "OK: all stairs reachable, no diagonal squeezes");
process.exit(errors ? 1 : 0);
