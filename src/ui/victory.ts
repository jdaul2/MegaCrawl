// The card of a won run: who you were and what you did on the way, drawn on a canvas so that it can be saved as a
// picture. Every win is kept in this browser, to be looked at again from the main menu.
import { DATA } from "../data";
import { SKILLS } from "../game/actor";
import { playerAbilities } from "../game/abilities";
import type { Game } from "../game/game";
import { effectWords } from "../game/effects";
import { ID, itemName, skillName } from "../game/items";
import { mutationLines } from "../game/mutations";
import { EQUIP_SLOTS } from "../game/player";
import { pietyDescription } from "../game/religion";
import type { RunKit, RunStats } from "../game/tally";
import { esc } from "./charpick";
import { itemColour } from "./itemcolour";
import { abilityIcon, dollLayers, itemIcon, spellIcon } from "./tiles";

const KEY = "megacrawl.victories";
const KEEP = 100;
const W = 1200;
const SERIF = "Georgia, 'Times New Roman', serif", SANS = "'Segoe UI', Tahoma, Arial, sans-serif";

/** Every run won in this browser, newest first. */
export function victories(): RunStats[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

/** Keeps a won run. The same run is not kept twice. */
export function keepVictory(s: RunStats): void {
  const all = victories();
  if (all.some((v) => v.when === s.when && v.name === s.name)) return;
  all.unshift(s);
  // Should the browser's room run out, the oldest go first.
  for (let n = Math.min(all.length, KEEP); n > 0; n--) {
    try { localStorage.setItem(KEY, JSON.stringify(all.slice(0, n))); return; } catch { /* full */ }
  }
}

const SLOT_NAMES: Record<string, string> = { weapon: "Weapon", offhand: "Off hand", body: "Body", cloak: "Cloak", helmet: "Head", gloves: "Hands", boots: "Feet", amulet: "Amulet", ring1: "Ring", ring2: "Ring", talisman: "Talisman" };

/** What you were at the end, with its names and pictures. */
export function runKit(g: Game): RunKit {
  const p = g.player, worn = new Set(EQUIP_SLOTS.map((s) => p.equip[s]?.uid).filter((u) => u !== undefined));
  const res = (k: string) => { const r = p.resist(k); return r > 0 ? "+".repeat(r) : r < 0 ? "x" : "."; };
  const has = (it: Parameters<typeof itemName>[0]) => ({ name: itemName(it), colour: itemColour(it, p, { inPack: false }), icon: itemIcon(it), does: effectWords(it, ID.isKnown(it)) });
  return {
    doll: dollLayers(p),
    traits: [["Health", String(p.maxHp)], ["Magic", String(p.maxMp)], ["AC", String(p.armourClass())], ["EV", String(p.evasion())], ["SH", String(p.shield())],
      ["Str", String(p.str())], ["Int", String(p.int())], ["Dex", String(p.dex())], ["Will", String(p.willpower())], ["Stealth", String(p.stealth())]],
    resists: `rFire ${res("fire")}   rCold ${res("cold")}   rElec ${res("elec")}   rPois ${res("poison")}   rNeg ${res("neg")}   rCorr ${res("acid")}   SInv ${p.seeInvisible() ? "+" : "."}`,
    faith: p.god ? pietyDescription(p) : "",
    runes: [...p.runes],
    equip: EQUIP_SLOTS.flatMap((s) => { const it = p.equip[s]; return it ? [{ slot: SLOT_NAMES[s] ?? s, ...has(it) }] : []; }),
    pack: p.inventory.filter((it) => !worn.has(it.uid)).map(has),
    spells: p.spells.map((id) => ({ name: DATA.spells[id]?.name ?? id, icon: spellIcon(id) })),
    abilities: playerAbilities(p).map((a) => ({ name: a.name, icon: abilityIcon(a.icon) })),
    skills: SKILLS.map((s) => [skillName(s).replace(/^./, (c) => c.toUpperCase()), Math.round(p.skills[s].level * 10) / 10] as [string, number]).filter(([, l]) => l >= 1).sort((a, b) => b[1] - a[1]),
    muts: mutationLines(p),
  };
}

const clock = (secs: number): string => {
  const s = Math.floor(secs), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
};
const num = (n: number): string => Math.round(n).toLocaleString("en-US");
const day = (t: number): string => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

/** What the card says of the run, as label and value, in columns. */
function rows(s: RunStats): [string, string][][] {
  return [
    [["Time in the dungeon", clock(s.secs)], ["Deepest", s.deepest], ["Runes", num(s.runes)], ["Gold found", num(s.gold)], ["Ground covered", `${num(s.walked)} paces`], ["Items picked up", num(s.items)]],
    [["Monsters slain", num(s.kills)], ["Uniques slain", num(s.uniques)], ["Damage dealt", num(s.dealt)], ["Biggest blow", num(s.biggest)], ["Damage taken", num(s.taken)], ["Times fallen", num(s.deaths)]],
    [["Spells cast", num(s.spells)], ["Potions drunk", num(s.potions)], ["Scrolls read", num(s.scrolls)], ["Wands zapped", num(s.wands)], ["Allies lost", num(s.lost)], ["Orbs of Zot", num(s.orbs)]],
  ];
}

const pics = new Map<string, Promise<HTMLImageElement | null>>();
function pic(src: string): Promise<HTMLImageElement | null> {
  let p = pics.get(src);
  if (!p) {
    p = new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    pics.set(src, p);
  }
  return p;
}

/** The card, drawn once its pictures have come. */
export async function drawCard(s: RunStats): Promise<HTMLCanvasElement> {
  const k = s.kit;
  const srcs = k ? [...k.doll, ...k.equip.flatMap((e) => e.icon), ...k.pack.flatMap((e) => e.icon), ...[...k.spells, ...k.abilities].flatMap((e) => (e.icon ? [e.icon] : []))] : [];
  const got = new Map<string, HTMLImageElement>();
  await Promise.all([...new Set(srcs)].map(async (u) => { const i = await pic(u); if (i?.naturalWidth) got.set(u, i); }));
  // What is on the card, on a sheet long enough for anything, and then as long as it needed to be.
  const ink = document.createElement("canvas");
  ink.width = W; ink.height = 7000;
  const x = ink.getContext("2d")!;
  x.imageSmoothingEnabled = false;
  const icon = (layers: string[], ax: number, ay: number, size: number) => {
    for (const l of layers) { const i = got.get(l); if (i) x.drawImage(i, 0, 0, i.naturalWidth, i.naturalHeight, ax, ay, size, size); }
  };
  const text = (t: string, ax: number, ay: number, font: string, colour: string, w = 2000) => { x.font = font; x.fillStyle = colour; x.fillText(fit(x, t, w), ax, ay); };
  const L = 70, R = W - 70;
  // Who.
  let left = L;
  if (k?.doll.length) {
    x.fillStyle = "rgba(0,0,0,0.45)";
    x.beginPath(); x.ellipse(L + 80, 222, 52, 9, 0, 0, Math.PI * 2); x.fill();
    icon(k.doll, L, 70, 160);
    left = L + 190;
  }
  text("Victory", left, 110, `bold 54px ${SERIF}`, "#f0c850");
  text(`${s.name} the ${s.title}`, left, 160, `30px ${SERIF}`, "#e8e8f4", R - 220 - left);
  text(`Level ${s.xl}${s.god ? ` · worshipper of ${s.god}` : ""} · ${s.mode} · ${day(s.when)}`, left, 196, `19px ${SANS}`, "#a8acc8", R - 220 - left);
  text(`Escaped with the ${s.good ? "awakened " : ""}Orb of Zot${s.orbs > 1 ? `, for the ${ordinal(s.orbs)} time` : ""}.`, left, 236, `italic 21px ${SERIF}`, s.good ? "#ffe08a" : "#cfa8ff", R - 220 - left);
  if (s.good) text("The moon could not touch you.", left, 264, `italic 19px ${SERIF}`, "#e8c870", R - 220 - left);
  let y = s.good ? 292 : 268;
  const head = (t: string) => {
    x.strokeStyle = "rgba(200,162,74,0.5)"; x.lineWidth = 1; x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke();
    if (t) { text(t, L, y + 40, `bold 25px ${SERIF}`, "#f0c850"); y += 58; } else y += 20;
  };
  const cols = (n: number) => (R - L) / n;
  // A list in columns, filled down each.
  const list = <T>(items: T[], n: number, rowH: number, draw: (it: T, ax: number, ay: number, w: number) => void) => {
    const per = Math.ceil(items.length / n), w = cols(n);
    items.forEach((it, i) => draw(it, L + Math.floor(i / per) * w, y + (i % per) * rowH, w - 18));
    y += per * rowH + 14;
  };
  // The same for items, under whose names stands what they do, in as many lines as it takes.
  type Thing = { name: string; does?: string[] };
  const DOES = `14px ${SANS}`;
  const things = <T extends Thing>(items: T[], n: number, rowH: number, indent: number, draw: (it: T, ax: number, ay: number, w: number) => void) => {
    const w = cols(n) - 18;
    x.font = DOES;
    const all = items.map((it) => { const does = it.does?.length ? wrap(x, it.does.join("; "), w - indent) : []; return { it, does, h: rowH + does.length * 18 + (does.length ? 4 : 0) }; });
    const per = all.reduce((sum, a) => sum + a.h, 0) / n;
    let col = 0, at = 0, most = 0;
    for (const a of all) {
      if (col < n - 1 && at > 0 && at + a.h / 2 > per) { col++; at = 0; }
      const ax = L + col * cols(n), ay = y + at;
      draw(a.it, ax, ay, w);
      a.does.forEach((t, i) => text(t, ax + indent, ay + rowH + 6 + i * 18, DOES, "#9fc6b4"));
      most = Math.max(most, (at += a.h));
    }
    y += most + 14;
  };
  // What.
  head("");
  rows(s).forEach((col, i) => col.forEach(([kk, v], j) => {
    const cx = L + i * cols(3), cy = y + 32 + j * 64;
    text(kk.toUpperCase(), cx, cy, `17px ${SERIF}`, "#8f93b4");
    text(v, cx, cy + 32, `bold 27px ${SANS}`, "#f2f2fa", cols(3) - 30);
  }));
  y += 6 * 64 + 20;
  if (k) {
    head("Character");
    k.traits.forEach(([kk, v], i) => {
      const cx = L + (i % 5) * cols(5), cy = y + 22 + Math.floor(i / 5) * 54;
      text(kk.toUpperCase(), cx, cy, `16px ${SERIF}`, "#8f93b4");
      // Cards kept from before stealth was a whole number.
      text(/^\d+\.\d+$/.test(v) ? String(Math.round(Number(v))) : v, cx, cy + 28, `bold 24px ${SANS}`, "#f2f2fa");
    });
    y += 2 * 54 + 16;
    text(k.resists, L, y + 8, `18px ${SANS}`, "#c8cce0");
    y += 36;
    if (k.faith) { text(k.faith, L, y + 8, `18px ${SANS}`, "#c8cce0", R - L); y += 32; }
    if (k.runes.length) { text(`Runes: ${k.runes.join(", ")}`, L, y + 8, `18px ${SANS}`, "#c8cce0", R - L); y += 32; }
    y += 10;
    if (k.equip.length) {
      head("Equipment");
      things(k.equip, 2, 44, 132, (e, ax, ay, w) => {
        text(e.slot, ax, ay + 26, `16px ${SERIF}`, "#8f93b4");
        icon(e.icon, ax + 88, ay, 36);
        text(e.name, ax + 132, ay + 26, `19px ${SANS}`, e.colour, w - 132);
      });
    }
    if (k.pack.length) {
      head("Inventory");
      things(k.pack, 3, 38, 40, (e, ax, ay, w) => { icon(e.icon, ax, ay, 32); text(e.name, ax + 40, ay + 23, `16px ${SANS}`, e.colour, w - 40); });
    }
    const magic = [...k.spells.map((m) => ({ ...m, kind: "spell" })), ...k.abilities.map((m) => ({ ...m, kind: "ability" }))];
    if (magic.length) {
      head(k.spells.length && k.abilities.length ? "Spells and abilities" : k.spells.length ? "Spells" : "Abilities");
      list(magic, 3, 38, (m, ax, ay, w) => { if (m.icon) icon([m.icon], ax, ay, 32); text(m.name, ax + 40, ay + 23, `17px ${SANS}`, m.kind === "spell" ? "#c8d4ff" : "#ffe0a0", w - 40); });
    }
    if (k.skills.length) {
      head("Skills");
      list(k.skills, 4, 30, ([n, l], ax, ay, w) => {
        text(n, ax, ay + 20, `17px ${SANS}`, "#d8dcf0", w - 50);
        x.textAlign = "right"; text(l.toFixed(1), ax + w, ay + 20, `bold 17px ${SANS}`, "#f2f2fa"); x.textAlign = "left";
      });
    }
    if (k.muts.length) {
      head("Mutations");
      list(k.muts, 2, 28, (m, ax, ay, w) => text(m, ax, ay + 20, `16px ${SANS}`, "#b8f0b8", w));
    }
  }
  const H = Math.max(760, y + 70);
  // The night behind it all, and the frame.
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const b = c.getContext("2d")!;
  const sky = b.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#070a18"); sky.addColorStop(Math.min(0.65, 500 / H), "#141a34"); sky.addColorStop(1, "#262a48");
  b.fillStyle = sky; b.fillRect(0, 0, W, H);
  let seed = (s.when % 100000) + 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 160 * (H / 760); i++) {
    b.globalAlpha = 0.2 + rnd() * 0.5;
    b.fillStyle = "#dfe6ff";
    b.fillRect(rnd() * W, rnd() * H, rnd() < 0.15 ? 2 : 1, rnd() < 0.15 ? 2 : 1);
  }
  b.globalAlpha = 1;
  // The Orb, in the corner.
  const ox = W - 120, oy = 120;
  const glow = b.createRadialGradient(ox, oy, 4, ox, oy, 110);
  glow.addColorStop(0, "rgba(255,190,255,0.55)"); glow.addColorStop(0.35, "rgba(200,80,255,0.25)"); glow.addColorStop(1, "rgba(120,40,200,0)");
  b.fillStyle = glow; b.fillRect(ox - 120, oy - 120, 240, 240);
  const orb = b.createRadialGradient(ox - 14, oy - 16, 4, ox, oy, 46);
  orb.addColorStop(0, "#fff0ff"); orb.addColorStop(0.3, "#e08cff"); orb.addColorStop(0.8, "#7a2ab0"); orb.addColorStop(1, "#3a0e5c");
  b.fillStyle = orb; b.beginPath(); b.arc(ox, oy, 46, 0, Math.PI * 2); b.fill();
  b.strokeStyle = "#c8a24a"; b.lineWidth = 3; b.strokeRect(18, 18, W - 36, H - 36);
  b.strokeStyle = "rgba(200,162,74,0.45)"; b.lineWidth = 1; b.strokeRect(28, 28, W - 56, H - 56);
  if (s.cheated) {
    // Across it all, from corner to corner, behind the words.
    b.save();
    b.translate(W / 2, H / 2);
    b.rotate(-Math.atan2(H, W));
    b.textAlign = "center"; b.textBaseline = "middle";
    b.font = `bold 100px ${SANS}`;
    b.font = `bold ${Math.round(100 * Math.min((Math.hypot(W, H) * 0.8) / b.measureText("CHEATER").width, 4.6))}px ${SANS}`;
    b.fillStyle = "rgba(255,60,60,0.2)";
    b.fillText("CHEATER", 0, 0);
    b.restore();
  }
  b.drawImage(ink, 0, 0, W, H, 0, 0, W, H);
  b.fillStyle = "#6c7092"; b.font = `16px ${SERIF}`; b.textAlign = "right";
  b.fillText("MEGACRAWL", W - 52, H - 48);
  return c;
}

/** Shortens text to a width. */
function fit(x: CanvasRenderingContext2D, t: string, w: number): string {
  if (x.measureText(t).width <= w) return t;
  while (t.length > 1 && x.measureText(t + "…").width > w) t = t.slice(0, -1);
  return t + "…";
}

/** Breaks text into lines of a width, between words. */
function wrap(x: CanvasRenderingContext2D, t: string, w: number): string[] {
  const out: string[] = [];
  for (const word of t.split(" ")) {
    const last = out[out.length - 1];
    if (last !== undefined && x.measureText(`${last} ${word}`).width <= w) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}

/** Saves a card as a picture. */
export async function saveCard(s: RunStats, card?: HTMLCanvasElement): Promise<void> {
  const c = card ?? await drawCard(s);
  c.toBlob((b) => {
    if (!b) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = `megacrawl-victory-${s.name.replace(/[^\w-]+/g, "_")}-${new Date(s.when).toISOString().slice(0, 10)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, "image/png");
}

/** Puts the card into an element made for it, once it is drawn. */
export function mountCard(el: Element | null, s: RunStats): void {
  if (!el) return;
  void drawCard(s).then((c) => { c.className = "wincard"; if (el.isConnected) el.replaceChildren(c); });
}

/** The main menu's list of wins. */
export function victoriesHtml(open: number): string {
  const all = victories();
  if (!all.length) return `<div class="sub">Victories</div><div class="box"><div class="dim">No wins in this browser yet.</div></div><div class="start"><button data-go="main">Back</button></div>`;
  const list = all.map((v, i) => `<tr${i === open ? ' class="on"' : ""}><td><b>${esc(v.name)}</b> the ${esc(v.title)}</td><td class="dim">level ${v.xl} · ${esc(v.mode)} · ${esc(day(v.when))}</td><td><button data-win="${i}">${i === open ? "Shown" : "Show"}</button></td></tr>`).join("");
  return `<div class="sub">Victories</div>
    <div class="box"><table class="list">${list}</table></div>
    <div class="start">${all[open] ? `<button data-winsave="${open}">Save picture</button>` : ""}<button data-go="main">Back</button></div>
    ${all[open] ? `<div class="box wincard-box"><div class="wincard-at"></div></div>` : ""}`;
}
