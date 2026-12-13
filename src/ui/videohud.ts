// The HUD drawn into a video (ui/mp4.ts), when it is asked for. The page's HUD (ui/hud.ts) is made of the page's own elements,
// which a video of the canvas doesn't have: this draws the same things, laid out alike, onto the frame itself. Your health and
// the rest top left, the buffs along the top, the map top right, the messages bottom left, and what you aim at and are casting
// in the middle. Not the action bar, the menus or the pointer, which are about using the game rather than watching it.
import { GXM, GYM, colourOf } from "../constants";
import { DATA } from "../data";
import { placeName } from "../dungeon/population";
import { hostileTo } from "../game/actor";
import type { Game } from "../game/game";
import { itemName } from "../game/items";
import { godDef, pietyStars, xomMood } from "../game/religion";
import { waypointName } from "../game/waypoints";
import { NetGame } from "../net/mirror";
import { CSS, DEBUFFS, STATUS_LABELS, drawMap, fmtTime, statusIconUrls } from "./hud";
import { itemColour } from "./itemcolour";

const PANEL = "rgba(10, 10, 16, 0.78)", BORDER = "#4a4a5a", ACCENT = "#e0c070", FONT = "'Segoe UI', Tahoma, sans-serif";

/** Pictures by address, loaded once; drawn when they have come. */
const pics = new Map<string, HTMLImageElement>();
function pic(url: string): HTMLImageElement | undefined {
  let i = pics.get(url);
  if (!i) { i = new Image(); i.src = url; pics.set(url, i); }
  return i.complete && i.naturalWidth ? i : undefined;
}

export class VideoHud {
  /** The map, drawn at its own size and then scaled onto the frame; only every few frames, as on the page. */
  private map = document.createElement("canvas");
  private mapTimer = 0;
  /** The longest time left seen for each status: its whole length, for the shade that sweeps over its icon. */
  private buffMax = new Map<string, number>();

  constructor(private g: Game) {
    this.map.width = GXM * 3;
    this.map.height = GYM * 3;
  }

  /** Over what is already on ctx (the picture of the dungeon), W x H. */
  draw(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number): void {
    const g = this.g, p = g.player, u = H / 760;
    ctx.save();
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    // Low on health: the edges glow red, as on the page.
    if (p.hp > 0 && p.hp < p.maxHp * 0.25) {
      const a = 0.25 + Math.sin(performance.now() / 200) * 0.1, grad = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
      grad.addColorStop(0, "rgba(160, 0, 0, 0)");
      grad.addColorStop(1, `rgba(160, 0, 0, ${a * 2})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
    this.stats(ctx, u);
    this.buffs(ctx, W, u);
    this.minimap(ctx, W, u, dt);
    this.messages(ctx, W, H, u);
    this.middle(ctx, W, H, u);
    ctx.restore();
  }

  private font(ctx: CanvasRenderingContext2D, px: number, bold = false): void { ctx.font = `${bold ? "bold " : ""}${px}px ${FONT}`; }

  /** Text with a dark edge, readable over anything. */
  private text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, colour: string, u: number): number {
    ctx.lineJoin = "round";
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
    ctx.strokeText(s, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  }

  private box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, u: number, border = BORDER): void {
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  /** Spans of text in their colours, one after another; returns the width. */
  private spans(ctx: CanvasRenderingContext2D, parts: [string, string][], x: number, y: number, u: number): number {
    let at = x;
    for (const [s, c] of parts) at += this.text(ctx, s, at, y, c, u);
    return at - x;
  }

  private stats(ctx: CanvasRenderingContext2D, u: number): void {
    const g = this.g, p = g.player, x = 10 * u, y = 10 * u, w = 300 * u, pad = 9 * u, line = 19 * u;
    const w8 = p.equip.weapon, god = p.god;
    const rows = 7 + (god ? 1 : 0);
    this.box(ctx, x, y, w, pad * 2 + rows * line - 4 * u, u);
    let at = y + pad;
    this.font(ctx, 14 * u, true);
    this.text(ctx, `${p.playerName} the ${p.species.name} ${p.job.name}`, x + pad, at, "#fff", u);
    at += line;
    const bar = (frac: number, colour: string, label: string) => {
      const bw = w - pad * 2, bh = 13 * u;
      ctx.fillStyle = "#222";
      ctx.fillRect(x + pad, at + 2 * u, bw, bh);
      ctx.fillStyle = colour;
      ctx.fillRect(x + pad, at + 2 * u, bw * Math.max(0, Math.min(1, frac)), bh);
      ctx.strokeStyle = "#444";
      ctx.lineWidth = Math.max(1, u);
      ctx.strokeRect(x + pad, at + 2 * u, bw, bh);
      this.font(ctx, 11.5 * u, true);
      this.text(ctx, label, x + pad + 4 * u, at + 2.5 * u, "#fff", u);
      at += line;
    };
    const hpCol = p.hp < p.maxHp / 4 ? "#c02020" : p.hp < p.maxHp / 2 ? "#c0a020" : "#20a020";
    bar(p.maxHp > 0 ? p.hp / p.maxHp : 0, hpCol, `HP ${p.hp}/${p.maxHp}${p.drainedHp ? ` (-${p.drainedHp})` : ""}`);
    bar(p.maxMp > 0 ? p.mp / p.maxMp : 0, "#3050d0", `MP ${p.mp}/${p.maxMp}`);
    bar(p.xpProgress(), "#806020", `XL ${p.xl}  (${Math.floor(p.xpProgress() * 100)}% to next)`);
    this.font(ctx, 13 * u);
    const L = "#c8c8c8", B = "#ffffff";
    this.spans(ctx, [["AC ", L], [`${p.armourClass()}`, B], ["  EV ", L], [`${p.evasion()}`, B], ["  SH ", L], [`${p.shield()}`, B], ["   Str ", L], [`${p.str()}`, B], [" Int ", L], [`${p.int()}`, B], [" Dex ", L], [`${p.dex()}`, B]], x + pad, at, u);
    at += line;
    this.spans(ctx, [["Wp: ", L], [w8 ? itemName(w8) : "Unarmed", w8 ? itemColour(w8, p, { inPack: false }) : "#fff"]], x + pad, at, u);
    at += line;
    this.spans(ctx, [[`Gold ${p.gold}  Runes ${p.runes.length}`, L], ...(p.hasOrb ? [["  ORB", "#ffd700"]] as [string, string][] : []), [`  Time ${Math.floor(g.time)}s`, L]], x + pad, at, u);
    at += line;
    if (god) this.spans(ctx, [["God: ", L], [god, godDef(god)?.colour ?? "#fff"], [" ", L], god === "Xom" ? [`(${xomMood(p.faith.piety)})`, "#9a9a9a"] : [pietyStars(p), "#ffd060"]], x + pad, at, u);
  }

  /** An icon for each status along the top, the shade sweeping over it as it runs out, and the time left. */
  private buffs(ctx: CanvasRenderingContext2D, W: number, u: number): void {
    const p = this.g.player, shown: [string, number, [string, string]][] = [];
    for (const [k, v] of p.status) {
      if (k.startsWith("_") || !(v > 0) || k === "shooting") continue;
      const lab = STATUS_LABELS[k] ?? (k.startsWith("form_") ? [k.slice(5) + " form", "#80ff80"] as [string, string] : undefined);
      if (!lab) continue;
      if (v > (this.buffMax.get(k) ?? 0) + 0.05) this.buffMax.set(k, v);
      shown.push([k, v, lab]);
    }
    for (const k of [...this.buffMax.keys()]) if (!(p.status.get(k)! > 0)) this.buffMax.delete(k);
    if (!shown.length) return;
    const s = 36 * u, gap = 4 * u, perRow = Math.max(1, Math.floor((W * 0.46 + gap) / (s + gap)));
    shown.slice(0, perRow * 2).forEach(([k, v, lab], i) => {
      const row = Math.floor(i / perRow), inRow = Math.min(perRow, shown.length - row * perRow), col = i % perRow;
      const x = W / 2 - (inRow * (s + gap) - gap) / 2 + col * (s + gap), y = 10 * u + row * (s + gap);
      const timed = k !== "poison" && k !== "measured_pace", max = this.buffMax.get(k) ?? v;
      ctx.fillStyle = "rgba(10, 10, 14, 0.8)";
      ctx.fillRect(x, y, s, s);
      const imgs = statusIconUrls(k).map(pic);
      ctx.imageSmoothingEnabled = false;
      if (imgs.length && imgs.every(Boolean)) for (const im of imgs) ctx.drawImage(im!, x, y, s, s);
      else {
        this.font(ctx, 10 * u, true);
        ctx.textAlign = "center";
        this.text(ctx, lab[0].length > 7 ? lab[0].slice(0, 7) : lab[0], x + s / 2, y + s / 2 - 6 * u, lab[1], u);
        ctx.textAlign = "left";
      }
      ctx.imageSmoothingEnabled = true;
      const gone = timed && max > 0 ? Math.max(0, Math.min(1, 1 - v / max)) : 0;
      if (gone > 0) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.68)";
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, s, s);
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(x + s / 2, y + s / 2);
        ctx.arc(x + s / 2, y + s / 2, s, -Math.PI / 2, -Math.PI / 2 + gone * Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = DEBUFFS.has(k) ? "#b02a2a" : "#3a8a3a";
      ctx.lineWidth = 2 * u;
      ctx.strokeRect(x + u, y + u, s - 2 * u, s - 2 * u);
      const t = timed ? fmtTime(v) : k === "measured_pace" ? String(Math.round(v)) : String(Math.max(1, Math.round(v / 4)));
      if (t) {
        this.font(ctx, 11 * u, true);
        ctx.textAlign = "center";
        this.text(ctx, t, x + s / 2, y + s - 13 * u, "#fff", u);
        ctx.textAlign = "left";
      }
    });
  }

  private minimap(ctx: CanvasRenderingContext2D, W: number, u: number, dt: number): void {
    const g = this.g, mw = 240 * u, mh = 210 * u, x = W - 10 * u - mw, y = 10 * u;
    this.mapTimer -= dt;
    if (this.mapTimer <= 0) {
      this.mapTimer = g.level.branch === "BRANCH_ABYSS" ? 0.07 : 0.2;
      const m = this.map.getContext("2d")!;
      drawMap(m, g, 3, this.map.width, this.map.height, false);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.9;
    ctx.drawImage(this.map, x, y, mw, mh);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.strokeStyle = BORDER;
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeRect(x + 0.5, y + 0.5, mw - 1, mh - 1);
    // Where you are, under it.
    const place = `${DATA.branches[g.level.branch]?.longName ?? ""} — ${placeName(g.level.branch, g.level.depth)}`;
    this.box(ctx, x, y + mh + 4 * u, mw, 21 * u, u);
    this.font(ctx, 13 * u);
    ctx.textAlign = "center";
    this.text(ctx, this.fit(ctx, place, mw - 8 * u), x + mw / 2, y + mh + 7.5 * u, ACCENT, u);
    ctx.textAlign = "left";
  }

  /** s, shortened with an ellipsis to fit in w. */
  private fit(ctx: CanvasRenderingContext2D, s: string, w: number): string {
    if (ctx.measureText(s).width <= w) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(s.slice(0, mid) + "…").width <= w) lo = mid; else hi = mid - 1; }
    return s.slice(0, lo) + "…";
  }

  /** The last messages, older ones fainter, bottom left; long ones over more than one line. */
  private messages(ctx: CanvasRenderingContext2D, W: number, H: number, u: number): void {
    const g = this.g, w = Math.min(760 * u, W * 0.6), line = 18 * u, most = 9;
    this.font(ctx, 13.5 * u);
    const lines: [string, string, number][] = [];
    for (const m of g.messages.slice(-most)) {
      const op = Math.max(0.35, Math.min(1, 1.4 - (g.time - m.t) / 12)), colour = CSS[m.colour] ?? m.colour;
      let rest = m.text + (m.count > 1 ? ` x${m.count}` : "");
      while (rest) {
        let cut = rest.length;
        if (ctx.measureText(rest).width > w) {
          cut = rest.lastIndexOf(" ", Math.floor(rest.length * w / ctx.measureText(rest).width));
          while (cut > 0 && ctx.measureText(rest.slice(0, cut)).width > w) cut = rest.lastIndexOf(" ", cut - 1);
          if (cut <= 0) cut = Math.max(1, Math.floor(rest.length * w / ctx.measureText(rest).width));
        }
        lines.push([rest.slice(0, cut), colour, op]);
        rest = rest.slice(cut).trimStart();
      }
    }
    const kept = lines.slice(-most), bottom = H - 80 * u;
    kept.forEach(([s, c, op], i) => {
      ctx.globalAlpha = op;
      this.text(ctx, s, 10 * u, bottom - (kept.length - i) * line, c, u);
    });
    ctx.globalAlpha = 1;
  }

  /** What you aim at, under the middle of the screen, and the bar of a spell being cast below it. */
  private middle(ctx: CanvasRenderingContext2D, W: number, H: number, u: number): void {
    const g = this.g, t = g.aimTarget, cx = W / 2, cy = H / 2;
    ctx.textAlign = "center";
    if (t) {
      const frac = t.hp / t.maxHp;
      const health = frac >= 1 ? "unharmed" : frac > 0.75 ? "lightly wounded" : frac > 0.5 ? "moderately wounded" : frac > 0.25 ? "heavily wounded" : "almost dead";
      const state = t.rooted() ? "" : t.state === "asleep" ? ", asleep" : t.state === "wander" && t.team === "hostile" ? ", unaware" : t.state === "flee" ? ", fleeing" : "";
      const ally = t.team !== "player" ? "" : hostileTo(g.player, t) ? "" : ", ally";
      const col = `#${colourOf(t.def.colour, 0xc0c0c0).toString(16).padStart(6, "0")}`;
      this.font(ctx, 13.5 * u);
      const parts: [string, string][] = [[`${t.def.glyph} `, col], [`${t.name(false)} `, "#e8e8e8"], [`(${health}${state}${ally})`, "#9a9a9a"]];
      ctx.textAlign = "left";
      const total = parts.reduce((n, [s]) => n + ctx.measureText(s).width, 0);
      this.spans(ctx, parts, cx - total / 2, cy + 22 * u, u);
      ctx.textAlign = "center";
    }
    const net = g instanceof NetGame ? g : undefined, to = (uid: number) => net?.mates.find((m) => m.uid === uid)?.name ?? "an ally";
    const c = g.casting ? { ...g.casting, what: DATA.spells[g.casting.id].name }
      : g.recall ? { ...g.recall, colour: 0x6080ff, what: `Teleporting to ${to(g.recall.to)}` }
      : g.waypointCast ? { ...g.waypointCast, colour: 0x60d0ff, what: `Travelling to ${waypointName(g.waypointCast.key)}` } : undefined;
    if (c) {
      const bw = 220 * u, bh = 18 * u, x = cx - bw / 2, y = cy + 90 * u;
      this.box(ctx, x, y, bw, bh, u);
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = `#${c.colour.toString(16).padStart(6, "0")}`;
      ctx.fillRect(x + u, y + u, (bw - 2 * u) * Math.max(0, Math.min(1, 1 - c.t / c.dur)), bh - 2 * u);
      ctx.globalAlpha = 1;
      this.font(ctx, 12 * u);
      this.text(ctx, c.what, cx, y + 2.5 * u, "#fff", u);
    }
    ctx.textAlign = "left";
  }
}
