// Starting kits: every species and background starts wearing only armour its body can take.
import { readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { resetIdentification } from "../src/game/items";
import { Player, armourBlock } from "../src/game/player";

const dir = new URL("../public/data/", import.meta.url);
await loadData(undefined, async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), "utf8")));
resetIdentification();

let fails = 0, n = 0;
for (const sp of Object.values(DATA.species)) {
  for (const job of Object.values(DATA.jobs)) {
    const p = new Player("t", sp, job);
    n++;
    for (const [slot, it] of Object.entries(p.equip)) {
      if (!it || it.cls !== "armour") continue;
      const why = armourBlock(p, it.sub);
      if (why) { fails++; console.log("FAIL", sp.name, job.name, slot, it.sub, why); }
    }
    if (sp.id === "SP_ARMATAUR" && job.id === "JOB_FIGHTER") console.log("Armataur fighter wears", Object.values(p.equip).filter((i) => i?.cls === "armour").map((i) => i!.sub).join(", "));
  }
}
console.log(`${n} starts checked, ${fails} misfits`);
process.exit(fails ? 1 : 0);
