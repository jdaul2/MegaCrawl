// Item/spell/status VFX presets (potions, scrolls, enchantments, buffs, weapon auras).
import * as THREE from "three";
import { TILE, WALL_HEIGHT } from "../constants";
import type { Actor } from "../game/actor";
import type { Effect, SfxEvent } from "../game/game";
import { Field } from "./fields";
import type { Design } from "./legends";
import { type Emit, R, V, pickc, randUnit, rr } from "./vfxcore";
import { type Heights, VfxCombat } from "./vfxcombat";
import { COLS, schoolCols } from "./vfxpresets";

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
/** Same hue as the floor potion model. */
export function potionColour(sub: string): number {
  return new THREE.Color().setHSL(hashStr(sub + "p"), 0.75, 0.5).getHex();
}

export const BRAND_COLOUR: Record<string, number> = {
  SPWPN_FLAMING: 0xff4010, SPWPN_FREEZING: 0x60c0ff, SPWPN_ELECTROCUTION: 0xc0e0ff, SPWPN_VENOM: 0x40ff40,
  SPWPN_HOLY_WRATH: 0xffffff, SPWPN_DRAINING: 0x8020a0, SPWPN_VAMPIRISM: 0xa00020, SPWPN_PROTECTION: 0x6090ff,
  SPWPN_SPEED: 0xffff80, SPWPN_HEAVY: 0xa08060, SPWPN_CHAOS: 0xff40ff, SPWPN_DISTORTION: 0x8040ff, SPWPN_PAIN: 0x600080,
  SPWPN_ANTIMAGIC: 0x202080, SPWPN_SPECTRAL: 0x80ffff, SPWPN_REAPING: 0x404060, SPWPN_ACID: 0xc0ff30,
  SPWPN_ENTANGLING: 0x50a030, SPWPN_VALOUR: 0xffe9a0, SPWPN_SUNDERING: 0xffa040, SPWPN_DEVIOUS: 0x9060c0, SPWPN_REBUKE: 0x90b0e0,
};

export class Vfx extends VfxCombat {
  // ---------------------------------------------------------------- bursts
  protected hex(x: number, y: number, c: number): void {
    const cols = [c, 0xe0a0ff, 0xffffff];
    this.around(x, y, 22, [0.3, 0.5], [0.3, 1.6], (p) => this.emit({ p, v: V(0, 0.8, 0), life: rr(0.5, 0.9), size: 0.06, size1: 0.01, colour: pickc(cols), swirl: { cx: x * TILE, cz: y * TILE, w: 5 } }));
    this.implode(this.at(x, y, 1.0), cols, 10, 0.6, 0.3, 0.05);
  }

  protected heal(x: number, y: number): void {
    const cols = [0x60ff60, 0xc0ffc0, 0xffffff];
    this.pillar(this.feet(x, y), 0x60ff80, this.isSelf(x, y) ? 1.0 : 0.5, 2.4, 0.9, 0.45);
    this.around(x, y, 30, [0.2, 0.55], [0.1, 1.2], (p) => this.emit({ p, v: V(0, rr(0.8, 1.6), 0), life: rr(0.7, 1.2), size: rr(0.05, 0.09), size1: 0.02, colour: pickc(cols), swirl: { cx: p.x, cz: p.z, w: 0 } }));
    if (this.isSelf(x, y)) this.screenFlash(0x40ff60, 0.18, 0.6);
  }

  protected blink(x: number, y: number): void {
    const c = this.at(x, y, 1.0);
    this.implode(c, [0xc080ff, 0xffffff, 0x8040ff], 24, 1.0, 0.25, 0.06);
    this.spray(c, { cols: [0xc080ff, 0xffffff], n: 14, speed: [1, 3], life: [0.2, 0.4], size: [0.04, 0.07], drag: 4 });
    this.flare(c, 0xc080ff, 1.4, 0.25);
    if (this.isSelf(x, y)) this.screenFlash(0xc080ff, 0.25, 0.3);
  }

  protected teleport(x: number, y: number): void {
    const f = this.feet(x, y);
    this.pillar(f, 0x6080ff, 0.6, WALL_HEIGHT, 0.8, 0.6);
    this.around(x, y, 40, [0.2, 0.7], [0, 2.2], (p) => this.emit({ p, v: V(0, 1.5, 0), life: rr(0.5, 0.9), size: 0.06, size1: 0.01, colour: pickc([0x80a0ff, 0xffffff, 0x4060ff]), swirl: { cx: f.x, cz: f.z, w: 6 } }));
    this.ring(f, 0x6080ff, 0.1, 1.6, 0.5);
    this.light(V(f.x, 1.2, f.z), 0x6080ff, 5, 8, 0.6);
  }

  /** A god takes notice: a column of light in the god's colour, rings and rising motes. */
  protected divine(x: number, y: number, c: number, size: number): void {
    const f = this.feet(x, y);
    const self = this.isSelf(x, y);
    this.pillar(f, c, (self ? 0.9 : 0.6) * size, WALL_HEIGHT * 1.6, 1.1, 0.5);
    this.ring(f, c, 0.2, 1.8 * size, 0.8, 0.9);
    this.ring(V(f.x, 0.05, f.z), 0xffffff, 1.6 * size, 0.2, 0.7, 0.5, true, 0.1);
    this.around(x, y, Math.round(40 * size), [0.1, 0.9 * size], [0, 2.6], (p) => this.emit({ p, v: V(0, rr(-1.8, -0.6), 0), life: rr(0.6, 1.1), size: rr(0.04, 0.08), size1: 0.02, colour: pickc([c, 0xffffff, 0xfff0c0]) }));
    this.light(V(f.x, 1.6, f.z), c, 6 * size, 9, 0.8);
    if (self) this.screenFlash(c, 0.2, 0.6);
  }

  protected summon(x: number, y: number, c: number): void {
    const f = this.feet(x, y);
    this.ring(f, c, 0.2, 1.2, 0.7, 0.9);
    this.ring(f, c, 1.0, 0.2, 0.6, 0.6, true, 0.1);
    this.around(x, y, 26, [0.1, 0.6], [0, 0.3], (p) => this.emit({ p, v: V(0, rr(1.2, 2.4), 0), life: rr(0.5, 0.9), size: 0.06, size1: 0.01, colour: pickc([c, 0xffffff]) }));
    this.spray(V(f.x, 0.4, f.z), { cols: [0x404040, 0x303030], n: 6, speed: [0.3, 0.8], life: [0.6, 1.1], size: [0.3, 0.45], grow: 2, norm: true, alpha: 0.45 });
  }

  protected smoke(x: number, y: number, s: number): void {
    const c = this.isSelf(x, y) ? V(this.camera.position.x, 1.0, this.camera.position.z) : V(x * TILE, 0.9, y * TILE);
    this.spray(c, { cols: [0x8a8a8a, 0x6a6a6a, 0xa0a0a0], n: Math.round(8 * s), speed: [0.3, 1.0 * s], life: [1.0, 2.0], size: [0.35, 0.6], grow: 2.4, drag: 1.2, up: 0.3, norm: true, alpha: 0.45, spread: 0.4 * s });
  }

  protected wind(x: number, y: number): void {
    const f = this.feet(x, y);
    this.ring(V(f.x, 1.0, f.z), 0xc0f0ff, 0.3, 5, 0.5, 0.6);
    for (let i = 0; i < 60; i++) {
      const a = rr(0, Math.PI * 2), d = V(Math.cos(a), 0, Math.sin(a));
      this.emit({ p: V(f.x + d.x * 0.6, rr(0.3, 2), f.z + d.z * 0.6), v: d.multiplyScalar(rr(6, 10)), life: rr(0.25, 0.45), size: 0.05, size1: 0.02, colour: 0xe0f8ff, alpha: 0.5, drag: 2 });
    }
  }

  protected torment(x: number, y: number): void {
    const f = this.feet(x, y);
    this.ring(f, 0x8000a0, 0.3, 14, 0.9, 0.9);
    this.ring(V(f.x, 1.2, f.z), 0x400060, 0.3, 10, 0.8, 0.6);
    this.around(x, y, 40, [0.5, 3], [0.2, 2], (p) => this.emit({ p, v: V(0, -0.5, 0), life: rr(0.6, 1.0), size: 0.08, size1: 0.02, colour: pickc(COLS.neg) }));
    this.jolt(0.08);
  }

  // ---------------------------------------------------------------- potions
  private bubbles(colour: number, n = 12): void {
    const c = this.anchor(0.55, 0.4);
    this.spray(c, { cols: [colour, 0xffffff], n, speed: [0.1, 0.4], up: 0.6, life: [0.5, 1.0], size: [0.02, 0.05], grow: 1.3, alpha: 0.8, spread: 0.12 });
  }

  /** Motes rising around you. */
  private rise(cols: number[], n: number, speed: [number, number], swirl = 0, r: [number, number] = [0.4, 1.2], size = 0.06): void {
    const cx = this.camera.position.x, cz = this.camera.position.z;
    this.around(this.playerX, this.playerY, n, r, [0, 1.4], (p) => this.emit({ p, v: V(0, rr(speed[0], speed[1]), 0), life: rr(0.8, 1.5), size: size * rr(0.7, 1.3), size1: size * 0.2, colour: pickc(cols), swirl: swirl ? { cx, cz, w: swirl } : undefined }));
  }

  /** Particles that rush past the camera (speed / haste). */
  private streaks(cols: number[], n: number): void {
    if (this.other) { this.rise(cols, n, [1, 2.5]); return; }
    const d = V();
    this.camera.getWorldDirection(d);
    const right = V().crossVectors(d, V(0, 1, 0)).normalize();
    for (let i = 0; i < n; i++) {
      const p = this.flat(this.camera.position.clone().addScaledVector(d, rr(2, 4)).addScaledVector(right, rr(-1.6, 1.6)).add(V(0, rr(-1.2, 1), 0)));
      this.emit({ p, v: d.clone().multiplyScalar(-rr(7, 11)), life: rr(0.25, 0.4), size: 0.04, size1: 0.02, colour: pickc(cols), alpha: 0.8 });
    }
  }

  protected potion(sub: string): void {
    const pc = potionColour(sub);
    const x = this.playerX, y = this.playerY;
    const f = this.feet(x, y);
    this.bubbles(pc);
    const flash = (c: number, a = 0.2, d = 0.6) => this.screenFlash(c, a, d);
    switch (sub) {
      case "POT_CURING":
        this.rise([0x80ff80, 0xc0ffc0], 26, [0.6, 1.2]);
        flash(0x60ff60, 0.12);
        break;
      case "POT_HEAL_WOUNDS":
        this.pillar(f, 0x80ffa0, 1.1, 3, 1.1, 0.5);
        this.rise([0x60ff60, 0xffffff, 0xa0ffa0], 50, [1, 2], 2);
        this.ring(f, 0x80ff80, 0.2, 2.2, 0.6);
        flash(0x40ff60, 0.28);
        break;
      case "POT_HASTE":
        this.streaks([0xffff80, 0xffffff, 0xffd040], 60);
        this.ring(f, 0xffe060, 0.2, 2.5, 0.45);
        flash(0xffe060, 0.2, 0.4);
        break;
      case "POT_MIGHT":
        this.ring(f, 0xff5020, 0.2, 3.5, 0.5);
        this.rise(COLS.fire, 40, [1.5, 3], 0, [0.3, 1]);
        flash(0xff4020, 0.22, 0.5);
        this.jolt(0.06);
        break;
      case "POT_BRILLIANCE": {
        const c = this.anchor(1.0, -0.1);
        for (let i = 0; i < 40; i++) {
          const a = rr(0, Math.PI * 2), r = rr(0.3, 0.6);
          this.emit({ p: V(c.x + Math.cos(a) * r, c.y + rr(-0.2, 0.3), c.z + Math.sin(a) * r), life: rr(0.8, 1.4), size: 0.04, size1: 0.01, colour: pickc([0x80a0ff, 0xc080ff, 0xffffff]), swirl: { cx: c.x, cz: c.z, w: 3 } });
        }
        flash(0x8080ff, 0.18);
        break;
      }
      case "POT_ENLIGHTENMENT":
        this.pillar(f, 0xfff0c0, 1.2, WALL_HEIGHT, 1.4, 0.45);
        this.rise([0xffffff, 0xfff0a0], 60, [0.4, 1], 0.5, [0.4, 3]);
        flash(0xffffff, 0.3, 0.8);
        break;
      case "POT_ATTRACTION":
        this.implode(V(f.x, 1.0, f.z), [0xff40ff, 0xffa0ff], 60, 5, 0.6, 0.08);
        this.ring(f, 0xff40ff, 4, 0.3, 0.6);
        flash(0xff40ff, 0.15);
        break;
      case "POT_CANCELLATION":
        this.ring(V(f.x, 1.0, f.z), 0xffffff, 0.3, 6, 0.5, 0.8);
        this.ring(f, 0xc0c0c0, 0.3, 6, 0.6);
        this.spray(V(f.x, 1.0, f.z), { cols: [0xffffff, 0xc0c0c0], n: 50, speed: [3, 6], life: [0.3, 0.6], size: [0.04, 0.07], flat: true, drag: 2 });
        flash(0xffffff, 0.35, 0.35);
        break;
      case "POT_AMBROSIA":
        this.pillar(f, 0xffc0e0, 1.0, 3, 1.2, 0.45);
        this.rise([0xffd040, 0xffa0d0, 0xffffff], 50, [0.6, 1.4], 2.5);
        flash(0xffa0d0, 0.22);
        break;
      case "POT_INVISIBILITY":
        this.rise([0x80c0ff, 0xc0e0ff], 40, [0.2, 0.5], 0, [0.3, 0.9], 0.05);
        this.ring(V(f.x, 1.0, f.z), 0x80c0ff, 0.2, 2, 0.6, 0.5);
        flash(0x6090ff, 0.3, 0.8);
        break;
      case "POT_MOONSHINE":
        this.rise([0xd0a040, 0xffe080], 30, [0.3, 0.8], -2);
        flash(0xc08030, 0.28, 1.0);
        break;
      case "POT_EXPERIENCE":
        this.pillar(f, 0xffd040, 1.0, WALL_HEIGHT, 1.4, 0.6);
        this.rise([0xffd040, 0xffffff, 0xfff0a0], 80, [1.2, 2.4], 1.5);
        this.ring(f, 0xffd040, 0.2, 3, 0.7);
        flash(0xffd040, 0.3, 0.8);
        break;
      case "POT_MAGIC":
        this.implode(V(f.x, 1.2, f.z), [0x4080ff, 0x80c0ff, 0xffffff], 50, 3, 0.5, 0.07);
        this.ring(f, 0x4080ff, 2.5, 0.2, 0.5);
        flash(0x4080ff, 0.25);
        break;
      case "POT_BERSERK_RAGE":
        this.rise([0xff2010, 0xff6020, 0xffa040], 60, [2, 3.5], 0, [0.3, 1]);
        this.ring(f, 0xff2010, 0.2, 4, 0.5);
        flash(0xff0000, 0.4, 0.7);
        this.jolt(0.1);
        break;
      case "POT_MUTATION":
        this.rise([0x60ff40, 0xc040ff, 0x40ffc0], 50, [0.4, 1.2], -5);
        flash(0x80ff40, 0.2);
        break;
      case "POT_RESISTANCE": {
        const c = V(f.x, 1.0, f.z);
        [COLS.fire, COLS.cold, COLS.elec, COLS.poison].forEach((cols, k) => {
          for (let i = 0; i < 14; i++) {
            const a = (k / 4) * Math.PI * 2 + rr(-0.4, 0.4), r = rr(0.7, 0.9);
            this.emit({ p: V(c.x + Math.cos(a) * r, c.y + rr(-0.5, 0.6), c.z + Math.sin(a) * r), life: rr(1, 1.5), size: 0.06, size1: 0.02, colour: pickc(cols), swirl: { cx: c.x, cz: c.z, w: 2.5 } });
          }
        });
        flash(0xffffff, 0.12);
        break;
      }
      case "POT_LIGNIFY":
        for (let i = 0; i < 40; i++) {
          const p = this.anchor(rr(0.6, 2), 0).add(V(rr(-1, 1), rr(1.3, 2), rr(-1, 1)));
          this.emit({ p, v: V(rr(-0.3, 0.3), -0.8, rr(-0.3, 0.3)), life: rr(1.2, 2), size: 0.06, size1: 0.04, colour: pickc([0x50a030, 0x80c040, 0x8a5a2a]), swirl: { cx: p.x + 0.2, cz: p.z, w: 2 } }, true);
        }
        flash(0x6a4020, 0.3, 0.8);
        break;
      default:
        flash(pc, 0.12);
    }
  }

  // ---------------------------------------------------------------- scrolls
  protected scroll(sub: string): void {
    const x = this.playerX, y = this.playerY;
    const f = this.feet(x, y);
    const c = this.anchor(0.6, 0.3);
    // The scroll crumbles: parchment flakes with burning edges, and a glyph flash.
    this.spray(c, { cols: [0xeee0b0, 0xd8c890], n: 14, speed: [0.2, 0.6], up: 0.4, life: [0.6, 1.1], size: [0.02, 0.04], grow: 0.6, drag: 1, spread: 0.1, norm: true });
    this.spray(c, { cols: [0xff9030, 0xffd060], n: 10, speed: [0.2, 0.6], up: 0.5, life: [0.3, 0.7], size: [0.015, 0.03], drag: 1, spread: 0.1 });
    const glyph = (col: number) => { this.ring(c, col, 0.03, 0.18, 0.5, 0.8, false); this.flare(c, col, 0.35, 0.35); };
    switch (sub) {
      case "SCR_IDENTIFY":
        glyph(0x80c0ff);
        this.spray(c, { cols: [0x80c0ff, 0xffffff], n: 20, speed: [0.3, 1], life: [0.5, 0.9], size: [0.02, 0.04], drag: 2 });
        break;
      case "SCR_TELEPORTATION":
        glyph(0x6080ff);
        this.rise([0x6080ff, 0xa0c0ff], 40, [0.2, 0.6], 4, [0.5, 0.9]);
        this.screenFlash(0x4060ff, 0.18, 0.6);
        break;
      case "SCR_BLINKING": glyph(0xc080ff); break;
      case "SCR_FEAR":
        glyph(0xff2020);
        this.ring(f, 0xa00000, 0.3, 15, 0.8, 0.9);
        this.ring(V(f.x, 1.3, f.z), 0x600000, 0.3, 12, 0.7, 0.6);
        this.screenFlash(0x400000, 0.4, 0.8);
        break;
      case "SCR_NOISE":
        glyph(0xffff60);
        for (let i = 0; i < 4; i++) this.ring(V(f.x, 1.3, f.z), 0xffff80, 0.3, 10, 0.7, 0.6, true, i * 0.15);
        this.jolt(0.08);
        break;
      case "SCR_SUMMONING":
        glyph(0x60ff90);
        this.ring(f, 0x60ff90, 2.0, 2.0, 0.9, 0.8);
        this.ring(f, 0x60ff90, 0.2, 2.0, 0.6, 0.8);
        break;
      case "SCR_BUTTERFLIES":
        glyph(0xffa0ff);
        this.rise([0xff80c0, 0x80c0ff, 0xffff80, 0x80ff80, 0xffa040], 50, [0.2, 0.6], -2, [0.3, 1.5], 0.07);
        break;
      case "SCR_TORMENT": glyph(0x8000a0); this.torment(x, y); break;
      case "SCR_IMMOLATION":
        glyph(0xff6020);
        this.impact("fire", this.anchor(0.9, 0.2), 2.5);
        this.ring(f, 0xff6020, 0.3, 4, 0.5);
        this.screenFlash(0xff5010, 0.4, 0.6);
        this.jolt(0.1);
        break;
      case "SCR_POISON":
        glyph(0x60ff30);
        this.spray(V(f.x, 1.0, f.z), { cols: [0x60c030, 0x80e040, 0x408020], n: 40, speed: [0.5, 2], life: [1.2, 2.0], size: [0.4, 0.7], grow: 1.8, drag: 1.2, alpha: 0.25, spread: 1 });
        this.screenFlash(0x40a020, 0.25, 0.8);
        break;
      case "SCR_REVELATION":
        glyph(0xa0d0ff);
        this.ring(f, 0xa0d0ff, 0.3, 30, 1.4, 0.9);
        this.ring(f, 0xffffff, 0.3, 20, 1.0, 0.5, true, 0.2);
        this.screenFlash(0xa0d0ff, 0.25, 0.7);
        break;
      case "SCR_FOG": glyph(0xa0a0a0); break;
      case "SCR_ACQUIREMENT": {
        glyph(0xffd040);
        this.pillar(f, 0xffd040, 0.5, WALL_HEIGHT, 1.2, 0.7);
        const top = this.anchor(1.2, -1.5);
        this.spray(top, { cols: [0xffd040, 0xffffff], n: 50, speed: [0.2, 0.8], life: [0.8, 1.4], size: [0.03, 0.06], grav: 1.5, spread: 0.6 });
        this.screenFlash(0xffd040, 0.2, 0.6);
        break;
      }
      case "SCR_VULNERABILITY":
        glyph(0xc040c0);
        this.around(x, y, 40, [0.3, 2], [1.5, 2.5], (p) => this.emit({ p, v: V(0, -1.2, 0), life: rr(0.8, 1.3), size: 0.06, size1: 0.02, colour: pickc([0xc040c0, 0x802080]) }));
        this.screenFlash(0x802080, 0.2, 0.6);
        break;
      case "SCR_SILENCE":
        glyph(0xc0c0c0);
        this.ring(V(f.x, 1.2, f.z), 0xc0c0d0, 7, 0.3, 0.8, 0.6, true);
        this.screenFlash(0x202030, 0.35, 0.9);
        break;
      case "book":
        this.spray(c, { cols: [0xa0c0ff, 0xffffff, 0xc0a0ff], n: 30, speed: [0.3, 1], up: 0.3, life: [0.6, 1.2], size: [0.02, 0.04], drag: 1.5 });
        glyph(0xa0c0ff);
        break;
      default: glyph(0xffe0a0);
    }
  }

  protected enchant(kind: string, colour: number): void {
    const f = this.feet(this.playerX, this.playerY);
    if (kind === "armour") {
      this.pillar(f, 0xe0e8ff, 0.9, 2.6, 1.0, 0.5);
      this.rise([0xffffff, 0xc0d0ff], 40, [0.4, 1], 1.5, [0.3, 0.8]);
      this.screenFlash(0xe0e8ff, 0.25, 0.6);
      return;
    }
    this.weaponFlash = { colour, t: 1.2 };
    this.spray(this.anchor(0.55, 0.25).add(V(0.15, 0, 0)), { cols: [colour, 0xffffff], n: 30, speed: [0.5, 1.5], life: [0.4, 0.8], size: [0.02, 0.04], drag: 2 });
    this.screenFlash(colour, 0.15, 0.5);
  }

  protected buff(status: string, x: number, y: number): void {
    const self = this.isSelf(x, y);
    const f = this.feet(x, y);
    const up = (cols: number[], n: number, sp: [number, number], swirl = 0) =>
      this.around(x, y, n, [0.25, 0.6], [0, 1.4], (p) => this.emit({ p, v: V(0, rr(sp[0], sp[1]), 0), life: rr(0.6, 1.1), size: 0.06, size1: 0.01, colour: pickc(cols), swirl: swirl ? { cx: f.x, cz: f.z, w: swirl } : undefined }));
    const tint = (c: number, a = 0.18) => { if (self) this.screenFlash(c, a, 0.5); };
    switch (status) {
      case "hasted": case "swift":
        up([0xffff80, 0xffffff], 30, [1.5, 3], 6);
        if (self) this.streaks([0xffff80, 0xffffff], 40);
        tint(0xffe060);
        break;
      case "might": case "berserk":
        up(COLS.fire, 36, [1.5, 3]);
        this.ring(f, status === "berserk" ? 0xff1010 : 0xff6020, 0.2, 2.2, 0.45);
        tint(status === "berserk" ? 0xff0000 : 0xff4020, 0.25);
        break;
      case "invisible":
        up([0x80c0ff, 0xc0e0ff], 30, [0.2, 0.6]);
        tint(0x6090ff, 0.25);
        break;
      case "deflect":
        this.ring(this.at(x, y, 1.0), 0x60e0ff, 0.2, 1.4, 0.5, 0.7, false);
        up([0x60e0ff, 0xffffff], 20, [0.4, 1], 4);
        tint(0x60e0ff, 0.12);
        break;
      case "ozocubu":
        up(COLS.cold, 40, [0.2, 0.6], 3);
        this.ring(f, 0xa0e0ff, 0.2, 1.8, 0.5);
        tint(0xa0e0ff, 0.25);
        break;
      default:
        up([0xff80ff, 0xffffff], 24, [0.8, 1.6], 3);
        tint(0xff80ff, 0.12);
    }
  }

  // ---------------------------------------------------------------- area spells
  private fields: Field[] = [];

  override play(e: Effect): void {
    if (!e.style?.startsWith("area:")) { super.play(e); return; }
    const [, look, r, secs, follow] = e.style.split(":");
    this.fields.push(new Field(this, look, e.x * TILE, e.y * TILE, (Number(r) + 0.5) * TILE, Number(secs), !!follow));
  }

  override clear(): void {
    super.clear();
    this.fields = [];
  }

  // ---------------------------------------------------------------- events
  /** Particles drawn into the casting hand while a spell charges. */
  castCharge(colour: number): void {
    this.implode(this.hand, [colour, 0xffffff], 16, 0.35, 0.25, 0.03);
  }

  /**
   * Black powder: a tongue of fire and sparks out of the muzzle, then a bank of smoke that rolls forward, rises and hangs about.
   * `pan`: the priming flashes there. `far`: somebody else's, seen from outside.
   */
  gunshot(at: THREE.Vector3, d: THREE.Vector3, pan?: THREE.Vector3, far = false): void {
    const k = far ? 2 : 1, fire = [0xffffff, 0xfff0b0, 0xffc050, 0xff8020], grey = [0xd8d4cc, 0xbcb8b0, 0xa09c96];
    this.flare(at, 0xffe8b0, 0.9 * k, 0.12);
    this.flare(at.clone().addScaledVector(d, 0.2 * k), 0xff9030, 1.7 * k, 0.2, 0.9);
    this.light(at, 0xffb050, 34, 15, 0.26);
    this.spray(at, { cols: fire, n: 46, speed: [1.5 * k, 9 * k], life: [0.07, 0.2], size: [0.07 * k, 0.17 * k], dir: d, cone: 0.24, drag: 9 });
    this.spray(at, { cols: [0xffe090, 0xffa030], n: 18, speed: [3, 9], life: [0.2, 0.5], size: [0.012 * k, 0.022 * k], dir: d, cone: 0.35, drag: 4, grav: 5 });
    this.spray(at, { cols: grey, n: 34, speed: [0.8, 6], life: [0.9, 2.2], size: [0.1 * k, 0.2 * k], grow: 4.5, dir: d, cone: 0.34, drag: 4.5, up: 0.12, grav: -0.2, norm: true, alpha: 0.75 });
    // What hangs in the air afterwards.
    this.after(0.08, () => this.spray(at.clone().addScaledVector(d, 0.5), { cols: grey, n: 16, speed: [0.15, 0.7], life: [2, 3.8], size: [0.3, 0.5], grow: 3, drag: 1.5, up: 0.14, norm: true, alpha: 0.4, spread: 0.4 }));
    if (pan) {
      this.flare(pan, 0xffc060, 0.16, 0.1);
      this.spray(pan, { cols: fire, n: 8, speed: [0.4, 1.2], up: 0.8, life: [0.08, 0.2], size: [0.012, 0.025], drag: 3 });
      this.spray(pan, { cols: grey, n: 5, speed: [0.05, 0.2], up: 0.35, life: [0.6, 1.1], size: [0.03, 0.05], grow: 3.5, drag: 1, norm: true, alpha: 0.6 });
    }
    if (!far) this.jolt(0.07);
  }

  onEvent(e: SfxEvent, heights: Heights): void {
    switch (e.k) {
      case "gunshot": {
        const h = heights(e.m), r = 0.45 + h.top * 0.22;
        this.gunshot(V(e.m.px * TILE + e.dx * r, h.mid * 1.2, e.m.py * TILE + e.dy * r), V(e.dx, 0, e.dy), undefined, true);
        break;
      }
      case "cast": {
        const cols = schoolCols(e.schools);
        if (e.caster.isPlayer) {
          const d = V();
          this.camera.getWorldDirection(d);
          this.spray(this.hand, { cols, n: 22, speed: [1, 3.5], life: [0.25, 0.5], size: [0.02, 0.045], dir: d, cone: 0.5, drag: 3 });
          this.ring(this.hand, cols[0], 0.02, 0.3, 0.3, 0.9, false);
          this.light(this.hand, cols[0], 3, 5, 0.3);
        } else {
          const h = heights(e.caster).top;
          const cx = e.caster.px * TILE, cz = e.caster.py * TILE;
          for (let i = 0; i < 28; i++) {
            const a = rr(0, Math.PI * 2), r = rr(0.35, 0.6) * Math.max(1, h / 1.6);
            this.emit({ p: V(cx + Math.cos(a) * r, rr(0.2, h), cz + Math.sin(a) * r), v: V(0, 1, 0), life: rr(0.4, 0.8), size: 0.06, size1: 0.01, colour: pickc(cols), swirl: { cx, cz, w: 6 } });
          }
          this.ring(V(cx, 0.05, cz), cols[0], 0.2, 1.2, 0.5, 0.8);
          this.light(V(cx, h, cz), cols[0], 3, 6, 0.4);
        }
        break;
      }
      case "orbTaken": this.jolt(0.45); this.quake(1); break;
      case "quake": this.quake(e.power); break;
      case "levelUp": {
        const f = this.feet(this.playerX, this.playerY);
        this.pillar(f, 0xffd040, 1.2, WALL_HEIGHT, 1.5, 0.55);
        this.rise([0xffd040, 0xffffff, 0xfff0a0], 70, [1, 2.2], 2);
        this.ring(f, 0xffd040, 0.2, 4, 0.8);
        this.screenFlash(0xffd040, 0.3, 1.0);
        break;
      }
      default: this.combatEvent(e, heights);
    }
  }

  // ---------------------------------------------------------------- continuous
  /**
   * Weapon glow particles: brands give their element's particles; positive enchantment adds
   * sparkles (more with higher plusses), artefacts golden glints.
   */
  weaponAura(meshes: THREE.Mesh[], brand: string | undefined, plus: number, art: Design | undefined, dt: number): void {
    if (!meshes.length) return;
    const pt = () => {
      const m = meshes[(R() * meshes.length) | 0];
      const bb = m.geometry.boundingBox ?? (m.geometry.computeBoundingBox(), m.geometry.boundingBox!);
      return this.flat(m.localToWorld(V(rr(bb.min.x, bb.max.x), rr(bb.min.y, bb.max.y), rr(bb.min.z, bb.max.z))));
    };
    const count = (rate: number) => Math.floor(rate * dt + R());
    const b = brand && brand !== "SPWPN_NORMAL" ? brand : "";
    const bc = BRAND_COLOUR[b] ?? 0xff80ff;
    const S = 0.018;
    if (b) {
      for (let i = count(b === "SPWPN_FLAMING" ? 50 : 26); i > 0; i--) {
        const p = pt();
        switch (b) {
          case "SPWPN_FLAMING": this.emit({ p, v: V(rr(-0.05, 0.05), rr(0.2, 0.5), rr(-0.05, 0.05)), life: rr(0.25, 0.5), size: S * 1.6, size1: 0.003, colour: pickc(COLS.fire), grav: -0.8 }); break;
          case "SPWPN_FREEZING": this.emit({ p, v: V(0, -0.08, 0), life: rr(0.5, 0.9), size: S, size1: S * 1.5, colour: pickc(COLS.cold), alpha: 0.7 }); break;
          case "SPWPN_ELECTROCUTION":
            this.emit({ p, v: randUnit().multiplyScalar(0.6), life: rr(0.06, 0.14), size: S, size1: 0.003, colour: pickc(COLS.elec), drag: 6 });
            if (R() < 0.08) this.arc(p, pt(), 0xc0e0ff, 0.07, 0.003, 0.25);
            break;
          case "SPWPN_VENOM": case "SPWPN_ACID": this.emit({ p, v: V(0, -0.05, 0), life: rr(0.5, 0.9), size: S, size1: S * 0.6, colour: pickc(b === "SPWPN_ACID" ? COLS.acid : COLS.poison), grav: 1.5, alpha: 0.8 }); break;
          case "SPWPN_DRAINING": case "SPWPN_PAIN": case "SPWPN_REAPING":
            this.emit({ p, v: V(0, 0.15, 0), life: rr(0.5, 0.9), size: S * 1.4, size1: S * 2.5, colour: pickc(COLS.neg), alpha: 0.6 });
            break;
          case "SPWPN_VAMPIRISM": this.emit({ p, v: V(0, -0.05, 0), life: rr(0.5, 0.9), size: S, size1: S * 0.5, colour: pickc([0xc00020, 0xff2040]), grav: 1.2 }); break;
          case "SPWPN_HOLY_WRATH": this.emit({ p, v: V(0, 0.2, 0), life: rr(0.6, 1), size: S * 1.2, size1: 0.003, colour: pickc([0xffffff, 0xffffff, 0xfff4c8]) }); break;
          case "SPWPN_CHAOS": this.emit({ p, v: randUnit().multiplyScalar(0.2), life: rr(0.3, 0.6), size: S, size1: 0.003, colour: pickc(COLS.chaos) }); break;
          case "SPWPN_SPEED": this.emit({ p, life: 0.25, size: S, size1: 0.003, colour: 0xffffa0, alpha: 0.6 }); break;
          default: this.emit({ p, v: randUnit().multiplyScalar(0.1), life: rr(0.4, 0.7), size: S, size1: 0.003, colour: pickc([bc, 0xffffff]) });
        }
      }
    }
    if (plus > 0) for (let i = count(plus * 2.5); i > 0; i--) this.emit({ p: pt(), life: rr(0.3, 0.6), size: S * 1.2, size1: 0.002, colour: pickc([0xc0d8ff, 0xffffff]) });
    if (!art) return;
    for (let i = count(34); i > 0; i--) this.auraMote(art, pt(), 1);
    for (let i = count(5); i > 0; i--) this.emit({ p: pt(), life: rr(0.3, 0.6), size: S * 1.6, size1: 0.002, colour: pickc([art.glow, 0xffffff]) });
    if (art.aura === "spark" && R() < dt * 5) this.arc(pt(), pt(), 0xc0e0ff, 0.08, 0.003, 0.25);
    // Now and then a gleam runs over it.
    if (R() < dt * 0.6) this.flare(pt(), art.glow, 0.16, 0.35, 0.8);
  }

  /** One particle of an artefact's aura, at scale k (1 for the weapon in your hand). */
  private auraMote(d: Design, p: THREE.Vector3, k: number): void {
    const s = 0.018 * k, e = (o: Partial<Emit> & { life: number }, norm = false) => this.emit({ p, size: s, size1: 0.003, colour: d.glow, ...o }, norm);
    const drift = (v: number) => randUnit().multiplyScalar(v * k);
    switch (d.aura) {
      case "fire": e({ v: V(rr(-0.06, 0.06), rr(0.25, 0.6), rr(-0.06, 0.06)).multiplyScalar(k), life: rr(0.3, 0.6), size: s * 2, colour: pickc(COLS.fire), grav: -0.8 * k }); break;
      case "frost": e({ v: V(rr(-0.03, 0.03), -0.12, rr(-0.03, 0.03)).multiplyScalar(k), life: rr(0.6, 1.1), size: s * 1.3, size1: s * 3, colour: pickc(COLS.cold), alpha: 0.45 }); break;
      case "spark": e({ v: drift(0.9), life: rr(0.06, 0.16), colour: pickc(COLS.elec), drag: 6 }); break;
      case "venom": case "acid": e({ v: V(0, -0.05, 0), life: rr(0.5, 0.9), size: s * 1.2, size1: s * 0.7, colour: pickc(d.aura === "acid" ? COLS.acid : COLS.poison), grav: 1.5 * k, alpha: 0.85 }); break;
      case "blood": e({ v: V(0, -0.04, 0), life: rr(0.5, 0.9), size: s * 1.2, size1: s * 0.5, colour: pickc([0xb00018, 0xff2040]), grav: 1.4 * k }); break;
      case "shadow":
        e({ v: drift(0.06).setY(0.14 * k), life: rr(0.6, 1.1), size: s * 2.4, size1: s * 5, colour: 0x0c0612, alpha: 0.5 }, true);
        if (R() < 0.4) e({ v: V(0, 0.1 * k, 0), life: rr(0.4, 0.8), size: s * 1.2 });
        break;
      case "holy": e({ v: V(0, 0.22 * k, 0), life: rr(0.6, 1.1), size: s * 1.2, colour: pickc(COLS.holy) }); break;
      case "rune": case "stars": e({ life: rr(0.4, 1), v: drift(0.04), size: s * (R() < 0.15 ? 2.2 : 1), colour: pickc([d.glow, 0xffffff]) }); break;
      case "song": {
        // Notes rise in a wavering line.
        const t = performance.now() / 300;
        e({ v: V(Math.sin(t) * 0.2, 0.28, Math.cos(t) * 0.2).multiplyScalar(k), life: rr(0.7, 1.2), size: s * 1.3, colour: pickc([0xffd860, 0xfff4c0, 0xffa0c0]) });
        break;
      }
      case "leaves": case "petals": if (R() < 0.45) e({ v: V(rr(-0.2, 0.2), rr(-0.1, 0.12), rr(-0.2, 0.2)).multiplyScalar(k), life: rr(0.9, 1.6), size: s * 1.3, size1: s * 1.1, colour: pickc(d.aura === "leaves" ? [0x70b040, 0xa0d060, 0xc8ff90] : [0xff8030, 0xe04020, 0xffb050]), grav: 0.15 * k, alpha: 0.9 }, true); break;
      case "warp": { const o = randUnit().multiplyScalar(0.1 * k); e({ p: p.clone().add(o), v: o.multiplyScalar(-2.5), life: 0.38, colour: pickc([d.glow, 0xffffff, 0x6040ff]) }); break; }
      case "chaos": e({ v: drift(0.25), life: rr(0.3, 0.7), size: s * 1.3, colour: pickc(COLS.chaos) }); break;
      case "water": e({ v: V(rr(-0.05, 0.05), -0.03, rr(-0.05, 0.05)), life: rr(0.5, 0.9), size: s * 1.1, size1: s * 0.6, colour: pickc([0x60a0ff, 0xb0f0ff, 0x40e0d0]), grav: 1.1 * k, alpha: 0.8 }); break;
      case "wind": e({ v: V(rr(0.2, 0.5), rr(-0.05, 0.05), 0).applyQuaternion(this.camera.quaternion).multiplyScalar(k), life: rr(0.25, 0.5), size: s * 0.9, colour: pickc([0xd8f4ff, 0xffffff]), alpha: 0.55 }); break;
      case "toxic": e({ v: V(0, 0.1 * k, 0), life: rr(0.6, 1.2), size: s * 2.6, size1: s * 4, colour: pickc([0x70ff40, 0xb0ff60]), alpha: 0.2 }); break;
      case "dust": if (R() < 0.6) e({ v: V(0, -0.05, 0), life: rr(0.5, 1), size: s * 1.6, size1: s * 3, colour: pickc([0x8a7a64, 0xb0a084]), alpha: 0.35 }, true); break;
      case "soul": e({ v: drift(0.05).setY(0.2 * k), life: rr(0.6, 1.1), size: s * 1.8, colour: pickc([d.glow, 0xd0ffff]), alpha: 0.6, swirl: { cx: p.x, cz: p.z + 0.03 * k, w: 5 } }); break;
      case "gold": e({ life: rr(0.3, 0.7), v: V(0, 0.05 * k, 0), size: s * 1.3, colour: pickc([d.glow, 0xffffff, 0xffd040]) }); break;
    }
  }

  /** An artefact's blow lands: a burst of its own nature. */
  protected override legend(d: Design, c: THREE.Vector3, dir: THREE.Vector3, size: number, big: boolean): void {
    for (let i = 0; i < (big ? 44 : 26); i++) this.auraMote(d, c.clone().addScaledVector(randUnit(), 0.35 * size * R()), 4);
    this.spray(c, { cols: [d.glow, 0xffffff], n: big ? 30 : 16, speed: [1.5, 4.5], life: [0.2, 0.5], size: [0.03, 0.07], drag: 3, dir, cone: 1 });
    this.ring(c, d.glow, 0.05, 0.9 * size, 0.28, 0.9, false);
    this.light(c, d.glow, 4, 6, 0.25);
    // The stronger ones do it justice.
    if (big) {
      this.flare(c, d.glow, 1.8 * size, 0.2);
      this.ring(V(c.x, 0.05, c.z), d.glow, 0.2, 2 * size, 0.45);
    }
    switch (d.aura) {
      case "spark": for (let i = 0; i < 3; i++) this.arc(c, c.clone().add(randUnit().multiplyScalar(rr(0.5, 1.1))), 0xc0e0ff, 0.16, 0.012); break;
      case "fire": case "frost": case "acid": case "venom": this.impact(d.aura === "frost" ? "cold" : d.aura === "venom" ? "poison" : d.aura, c, 0.7); break;
      case "holy": this.pillar(V(c.x, 0.03, c.z), d.glow, 0.22, 2.6, 0.4, 0.5); break;
      case "shadow": case "soul": case "warp": this.implode(c, [d.glow, 0x201030, 0xffffff], 18, 0.9, 0.3, 0.05); break;
      case "song": for (let i = 0; i < 3; i++) this.ring(c, pickc([0xffd860, 0xff90c0, 0xa0d0ff]), 0.05, (1 + i * 0.5) * size, 0.35 + i * 0.1, 0.6, false, i * 0.08); break;
      case "dust": this.impact("earth", c, 0.8); break;
      default: break;
    }
  }

  /** An artefact weapon lying on the floor. */
  floorAura(d: Design, p: THREE.Vector3, dt: number): void {
    for (let n = Math.floor(9 * dt + R()); n > 0; n--) this.auraMote(d, p.clone().add(V(rr(-0.3, 0.3), rr(0.05, 0.2), rr(-0.3, 0.3))), 2.4);
    if (R() < dt * 4) this.emit({ p: V(p.x + rr(-0.08, 0.08), 0.1, p.z + rr(-0.08, 0.08)), v: V(0, 0.9, 0), life: 1.1, size: 0.05, size1: 0.01, colour: d.glow, alpha: 0.7 });
  }

  /** Occasional glint over an enchanted / branded / artefact item on the floor. */
  glint(p: THREE.Vector3, colour: number, dt: number, rate = 3): void {
    if (R() > rate * dt) return;
    this.emit({ p: p.clone().add(V(rr(-0.25, 0.25), rr(0.05, 0.3), rr(-0.25, 0.25))), v: V(0, 0.25, 0), life: rr(0.5, 0.9), size: 0.05, size1: 0.005, colour: pickc([colour, 0xffffff]) });
  }

  /** Ongoing status visuals on a monster. */
  statusAura(a: Actor, h: number, dt: number): void {
    const has = (s: string) => (a.status.get(s) ?? 0) > 0;
    const cx = a.px * TILE, cz = a.py * TILE;
    const at = (y0: number, y1: number, r = 0.35) => { const ang = rr(0, Math.PI * 2); return V(cx + Math.cos(ang) * r, rr(y0, y1), cz + Math.sin(ang) * r); };
    const chance = (rate: number) => R() < rate * dt;
    if ((has("berserk") || has("might")) && chance(14)) this.emit({ p: at(0.1, h), v: V(0, 1, 0), life: 0.5, size: 0.06, size1: 0.01, colour: pickc(has("berserk") ? [0xff1010, 0xff4020] : COLS.fire), grav: -0.5 });
    if (has("hasted") && chance(10)) this.emit({ p: at(0.1, h), v: V(0, 1.5, 0), life: 0.4, size: 0.05, size1: 0.01, colour: 0xffff80, swirl: { cx, cz, w: 7 } });
    if (has("poison") && chance(5)) this.emit({ p: at(h * 0.5, h), v: V(0, 0.4, 0), life: 0.8, size: 0.06, size1: 0.1, colour: pickc(COLS.poison), alpha: 0.7 });
    if (has("confused") && chance(10)) this.emit({ p: at(h + 0.15, h + 0.25, 0.2), life: 0.6, size: 0.05, size1: 0.02, colour: pickc([0xff80ff, 0xffff80]), swirl: { cx, cz, w: 5 } });
    if (has("slowed") && chance(5)) this.emit({ p: at(h * 0.6, h), v: V(0, -0.4, 0), life: 0.8, size: 0.05, size1: 0.02, colour: 0x6080c0, alpha: 0.7 });
    if ((has("paralysed") || has("petrified")) && chance(5)) this.emit({ p: at(0.1, h), life: 0.8, size: 0.06, size1: 0.02, colour: 0xa0a0a0, alpha: 0.6 });
    if (has("netted") && chance(4)) this.emit({ p: at(0.1, h), life: 0.6, size: 0.04, colour: 0xffffff, alpha: 0.5 });
    if (has("entangled") && chance(6)) this.emit({ p: at(0.1, h * 0.6, 0.45), v: V(0, -0.2, 0), life: 0.8, size: 0.05, size1: 0.03, colour: pickc([0x3c7020, 0x68a030]), grav: 0.6, alpha: 0.9 });
    if (has("vitrified") && chance(8)) this.emit({ p: at(0.1, h), life: 0.35, size: 0.06, size1: 0.005, colour: pickc([0xffffff, 0xb0e8ff]) });
    if (has("afraid") && chance(4)) this.emit({ p: at(h, h + 0.2, 0.15), v: V(0, -0.3, 0), life: 0.6, size: 0.04, colour: 0x80a0ff, grav: 3 });
  }

  /** Ambient particles for a spell cloud on one cell (world centre wx, wz). */
  cloud(type: string, wx: number, wz: number, dt: number): void {
    if (type === "fog") {
      // Thick smoke that hangs in the air.
      for (let n = Math.floor(4.5 * dt + R()); n > 0; n--) {
        this.emit({ p: V(wx + rr(-1, 1), rr(0.15, 2.3), wz + rr(-1, 1)), v: V(rr(-0.12, 0.12), rr(-0.03, 0.06), rr(-0.12, 0.12)), life: rr(2.6, 4), size: rr(2, 2.8), size1: 3.6, colour: pickc([0x58585e, 0x62626a, 0x4e4e56]), alpha: 1.7 }, true);
      }
      return;
    }
    const rate = type === "fire" ? 26 : type === "bog" ? 9 : 14;
    for (let n = Math.floor(rate * dt + R()); n > 0; n--) {
      const p = V(wx + rr(-0.9, 0.9), 0, wz + rr(-0.9, 0.9));
      switch (type) {
        case "freezing": p.y = rr(0.2, 1.6); this.emit({ p, v: V(rr(-0.2, 0.2), rr(-0.1, 0.2), rr(-0.2, 0.2)), life: rr(1, 1.8), size: rr(0.8, 1.3), size1: 1.6, colour: pickc([0x90c8f0, 0xb8e0ff, 0x70a8d8]), alpha: 0.36 }); break;
        case "fire": p.y = rr(0.1, 0.6); this.emit({ p, v: V(rr(-0.2, 0.2), rr(0.8, 1.8), rr(-0.2, 0.2)), life: rr(0.4, 0.8), size: rr(0.35, 0.6), size1: 0.06, colour: pickc([0xff4a08, 0xff7010, 0xffa030]), alpha: 0.75, grav: -0.6 }); break;
        case "mephitic": case "poison": p.y = rr(0.2, 1.4); this.emit({ p, v: V(rr(-0.15, 0.15), rr(0, 0.2), rr(-0.15, 0.15)), life: rr(1.2, 2), size: rr(0.8, 1.3), size1: 1.6, colour: pickc([0x70a030, 0x88b838, 0x50a028]), alpha: 0.36 }); break;
        case "miasma": p.y = rr(0.2, 1.4); this.emit({ p, v: V(rr(-0.15, 0.15), rr(0, 0.15), rr(-0.15, 0.15)), life: rr(1.2, 2), size: rr(0.9, 1.4), size1: 1.7, colour: pickc([0x3c4822, 0x505c28]), alpha: 0.8 }, true); break;
        case "bog": p.y = 0.05; this.emit({ p, v: V(0, rr(0.1, 0.3), 0), life: rr(0.6, 1.1), size: rr(0.12, 0.24), size1: 0.3, colour: pickc([0x70a030, 0xa0c850]), alpha: 0.9 }); break;
        case "blastmote": p.y = rr(0.6, 1.6); this.emit({ p, v: V(rr(-0.1, 0.1), rr(-0.1, 0.1), rr(-0.1, 0.1)), life: rr(0.7, 1.4), size: rr(0.12, 0.22), size1: 0.04, colour: pickc([0xff9030, 0xffd080]) }); break;
      }
    }
    if (type === "bog") for (let n = Math.floor(4 * dt + R()); n > 0; n--) this.emit({ p: V(wx + rr(-0.8, 0.8), 0.12, wz + rr(-0.8, 0.8)), life: 1.8, size: 1.5, size1: 1.9, colour: pickc([0x48661e, 0x3a5218]), alpha: 1.1 }, true);
  }

  /** Sigils of binding and Golubria's passages. */
  marker(kind: string, wx: number, wz: number, dt: number): void {
    const col = kind === "sigil" ? [0xc060ff, 0xff80ff] : [0x80a0ff, 0xffffff, 0x6060ff];
    for (let n = Math.floor((kind === "sigil" ? 10 : 18) * dt + R()); n > 0; n--) {
      const a = rr(0, Math.PI * 2), r = kind === "sigil" ? 0.7 : rr(0.2, 0.6);
      this.emit({ p: V(wx + Math.cos(a) * r, kind === "sigil" ? 0.05 : rr(0.2, 2), wz + Math.sin(a) * r), v: V(0, kind === "sigil" ? 0.15 : 0.6, 0), life: rr(0.6, 1), size: 0.06, size1: 0.02, colour: pickc(col), swirl: { cx: wx, cz: wz, w: kind === "sigil" ? 1.2 : 4 } });
    }
  }

  /** Full-screen tints for the player's own long-lasting statuses. */
  playerVignette(has: (s: string) => boolean): void {
    const v: string[] = [];
    if (has("berserk")) v.push("inset 0 0 160px 50px rgba(200,0,0,0.45)");
    else if (has("might")) v.push("inset 0 0 140px 30px rgba(255,80,20,0.18)");
    if (has("hasted")) v.push("inset 0 0 120px 20px rgba(255,230,90,0.16)");
    if (has("invisible")) v.push("inset 0 0 200px 80px rgba(90,140,255,0.3)");
    if (has("poison")) v.push("inset 0 0 140px 30px rgba(60,200,40,0.22)");
    if (has("confused")) v.push("inset 0 0 160px 40px rgba(200,60,220,0.22)");
    if (has("ozocubu")) v.push("inset 0 0 120px 25px rgba(160,220,255,0.2)");
    if (has("slowed")) v.push("inset 0 0 140px 30px rgba(40,60,140,0.25)");
    this.setVignette(v.length ? v.join(",") : null);
  }

  /** Each frame: move the casting point, run the simulation. */
  update(dt: number, viewportH: number, fov: number): void {
    if (this.weaponFlash) {
      this.weaponFlash.t -= dt;
      if (this.weaponFlash.t <= 0) this.weaponFlash = null;
    }
    if (dt > 0) this.fields = this.fields.filter((f) => f.update(dt));
    this.updateCombat(dt);
    this.updateCore(dt, viewportH, fov);
  }
}
