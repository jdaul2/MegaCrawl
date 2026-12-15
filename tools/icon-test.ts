// Every spell in a book and every ability must have an icon, or the action bar shows letters. Usage: npx tsx tools/icon-test.ts
import { existsSync, readFileSync } from "node:fs";
import { DATA, loadData } from "../src/data";
import { ABILITIES } from "../src/game/abilities";
import { OWN_SPELL_ICONS } from "../src/ui/tiles";

const pub = new URL("../public/", import.meta.url);
const json = (n: string) => JSON.parse(readFileSync(new URL(`data/${n}.json`, pub), "utf8"));
await loadData(undefined, async (n) => json(n));

const tiles = json("tiles") as { spells: Record<string, string>; abilities: Record<string, string> };
const bad: string[] = [];
const check = (id: string, path: string | undefined) => { if (!path || !existsSync(new URL(`tiles/${path}`, pub))) bad.push(id); };
const spells = new Set(Object.values((DATA as unknown as { items: { books: Record<string, { spells?: string[] }> } }).items.books).flatMap((b) => b.spells ?? []));
for (const s of spells) check(s, tiles.spells[s] ?? OWN_SPELL_ICONS[s]);
for (const a of ABILITIES) check(a.id, tiles.abilities[a.icon]);
console.log(`${spells.size} spells, ${ABILITIES.length} abilities; without an icon: ${bad.join(", ") || "none"}`);
process.exit(bad.length ? 1 : 0);
