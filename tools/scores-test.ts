// Leaderboards: one for each ranked mode, for all time, this week and today; old databases keep their PvP scores.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Store, since } from "../server/db";

let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.log("FAIL", what); } };
const dir = mkdtempSync(join(tmpdir(), "scores-")), file = join(dir, "db.sqlite");

// A database from before modes had their own boards.
const old = new Database(file);
old.exec(`CREATE TABLE scores (id TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL, points INTEGER NOT NULL, xl INTEGER NOT NULL, depth INTEGER NOT NULL,
  runes INTEGER NOT NULL, kills INTEGER NOT NULL, alive INTEGER NOT NULL, at INTEGER NOT NULL)`);
old.prepare("INSERT INTO scores VALUES ('old', 'acc0', 'Elder', 'Human Fighter', 900, 9, 5, 0, 2, 0, ?)").run(Date.now() - 30 * 86400e3);
old.close();

const s = new Store(file);
const sc = (points: number) => ({ points, xl: 5, depth: 3, runes: 0, kills: 0 });
s.saveScore("a", "acc1", "hcpve", "Ann", "Elf Wizard", sc(500), true);
s.saveScore("b", "acc2", "hcpve", "Bo", "Orc Berserker", sc(700), false);
s.saveScore("c", "acc3", "pvp", "Cy", "Troll Monk", sc(300), false);

check(s.scores("acc1", "pvp", "all").map((r) => r.name).join() === "Elder,Cy", "PvP keeps its old scores");
check(s.scores("acc1", "pvp", "week").map((r) => r.name).join() === "Cy", "but not this week");
const hc = s.scores("acc1", "hcpve", "day");
check(hc.map((r) => r.name).join() === "Bo,Ann" && hc[1].you && !hc[0].you, "Hardcore Co-op has its own board, and knows you");
const r = s.ranks("hcpve", 600);
check(r.all === 2 && r.week === 2 && r.day === 2, `ranks ${JSON.stringify(r)}`);
check(s.ranks("pvp", 1000).all === 1, "the best of PvP");
const now = Date.UTC(2026, 11, 10, 15), wk = since("week", now), day = since("day", now);
check(new Date(wk).getUTCDay() === 1 && new Date(day).getUTCHours() === 0 && day - wk === 3 * 86400e3, "a week from Monday, a day from midnight");
s.close();
rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
