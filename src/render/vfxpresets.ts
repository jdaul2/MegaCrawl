// VFX presets: turns game effect styles (see Game.effectBurst / Game.vfx) and events into
// particles, rings, pillars, arcs and screen tints.
import * as THREE from "three";
import { EYE_HEIGHT, TILE, WALL_HEIGHT } from "../constants";
import type { Effect } from "../game/game";
import type { Projectile } from "../game/spells";
import { R, V, VfxCore, pickc, randUnit, rr } from "./vfxcore";

export type Element = "fire" | "cold" | "elec" | "poison" | "neg" | "acid" | "holy" | "earth" | "web" | "water" | "chaos" | "light" | "magic";

export function elementOf(f: string): Element {
  if (/STEAM|WATER|SPLASH/.test(f)) return "water";
  if (/FIRE|LAVA|FLAME|IMMOLAT|STICKY|BOLT_OF_MAGMA/.test(f)) return "fire";
  if (/COLD|ICE|FREEZ|FROST/.test(f)) return "cold";
  if (/ELEC|THUNDER|LIGHTNING/.test(f)) return "elec";
  if (/POISON|MEPHITIC|MIASMA|VENOM/.test(f)) return "poison";
  if (/NEG|PAIN|DRAIN|TORMENT|VAMP|DEVASTAT|NECRO|DEATH/.test(f)) return "neg";
  if (/ACID|CORRO/.test(f)) return "acid";
  if (/HOLY|SMIT|BLESS/.test(f)) return "holy";
  if (/FRAG|^BEAM_MISSILE|STONE|ROCK|CRYSTAL|DIG|PETRIF|EARTH/.test(f)) return "earth";
  if (/ENSNARE|WEB|NET/.test(f)) return "web";
  if (/CHAOS|DISTORT|BANISH|BLINK|TELEPORT/.test(f)) return "chaos";
  if (/LIGHT|DAZZL/.test(f)) return "light";
  return "magic";
}

export const COLS: Record<Element, number[]> = {
  fire: [0xff4a10, 0xff8a20, 0xffc040, 0xffe8a0],
  cold: [0xa0e0ff, 0xe8f8ff, 0x70b0ff],
  elec: [0xffffff, 0xc8e4ff, 0x90b0ff],
  poison: [0x60ff30, 0xa0ff60, 0x40c020],
  neg: [0x9030c0, 0x6018a0, 0xd060ff],
  acid: [0xd0ff30, 0xa0e000, 0xf0ff80],
  holy: [0xfff0a0, 0xffffff, 0xffd040],
  earth: [0xa09080, 0x807060, 0xc0b0a0],
  web: [0xffffff, 0xe0e0e0],
  water: [0x60a0ff, 0xc0e0ff, 0x4080e0],
  chaos: [0xff4040, 0x40ff40, 0x4040ff, 0xffff40, 0xff40ff, 0x40ffff],
  light: [0xffffff, 0xffffc0],
  magic: [0xff60ff, 0xb080ff, 0xffc0ff],
};
const LIGHT: Record<Element, number> = {
  fire: 0xff7020, cold: 0x80c0ff, elec: 0xc0d8ff, poison: 0x60ff30, neg: 0x8020c0, acid: 0xc0ff30, holy: 0xffe080,
  earth: 0x806050, web: 0x808080, water: 0x4080ff, chaos: 0xff60ff, light: 0xffffff, magic: 0xff60ff,
};

const SCHOOL: Record<string, number[]> = {
  fire: COLS.fire, ice: COLS.cold, air: COLS.elec, earth: [0xc09060, 0xe0c090, 0x907050], alchemy: COLS.poison,
  necromancy: COLS.neg, conjuration: COLS.magic, hexes: [0xc060ff, 0xe0a0ff, 0x8040c0],
  summoning: [0x60ff90, 0xa0ffc0, 0x30c060], translocation: [0xa080ff, 0xd0c0ff, 0x6060ff], forgecraft: [0xffa040, 0xffd080, 0xc06020],
};
export function schoolCols(schools: string[]): number[] {
  const cs = schools.flatMap((s) => SCHOOL[s.toLowerCase()] ?? []);
  return cs.length ? cs : [0xffffff, 0xc0c0ff];
}

export class VfxPresets extends VfxCore {
  /** Player position (tile coordinates) and the left-hand casting point, set each frame by the renderer. */
  playerX = 0;
  playerY = 0;
  hand = V();
  /** Set when an enchant scroll should flash the wielded weapon. */
  weaponFlash: { colour: number; t: number } | null = null;

  /** Shows something that another player did at (x, y), as it looks from outside. */
  as(other: { x: number; y: number } | undefined, f: () => void): void {
    const was = this.other, x = this.playerX, y = this.playerY;
    this.other = other;
    if (other) { this.playerX = other.x; this.playerY = other.y; }
    f();
    this.other = was;
    this.playerX = x;
    this.playerY = y;
  }

  protected isSelf(x: number, y: number): boolean {
    if (this.other) return false;
    return Math.hypot(x - this.playerX, y - this.playerY) < 0.35;
  }

  /** Camera forward on the floor plane. */
  protected fwd(): THREE.Vector3 {
    const d = V();
    this.camera.getWorldDirection(d);
    d.y = 0;
    return d.lengthSq() < 1e-6 ? V(0, 0, -1) : d.normalize();
  }

  /** A point just in front of the camera (where effects on yourself are visible). */
  protected anchor(ahead = 0.7, down = 0.25): THREE.Vector3 {
    if (this.other) return V(this.other.x * TILE, EYE_HEIGHT - down, this.other.y * TILE);
    const d = V();
    this.camera.getWorldDirection(d);
    return this.flat(this.camera.position.clone().addScaledVector(d, ahead).add(V(0, -down, 0)));
  }

  /** World centre for an effect at tile coords (x, y): in front of the camera if it's on you. */
  protected at(x: number, y: number, h = EYE_HEIGHT * 0.7): THREE.Vector3 {
    return this.isSelf(x, y) ? this.anchor(0.9, 0.35) : V(x * TILE, h, y * TILE);
  }

  /** Spawn n particles around (x, y) on a circle; for yourself they're biased into view. */
  protected around(x: number, y: number, n: number, r: [number, number], h: [number, number], f: (p: THREE.Vector3, out: THREE.Vector3) => void): void {
    const self = this.isSelf(x, y);
    const cx = self ? this.camera.position.x : x * TILE, cz = self ? this.camera.position.z : y * TILE;
    const fw = this.fwd();
    const base = Math.atan2(fw.z, fw.x);
    for (let i = 0; i < n; i++) {
      const a = self ? base + rr(-1.0, 1.0) : rr(0, Math.PI * 2);
      const out = V(Math.cos(a), 0, Math.sin(a));
      const rad = rr(r[0], r[1]) * (self ? 1.4 : 1);
      f(V(cx + out.x * rad, rr(h[0], h[1]), cz + out.z * rad), out);
    }
  }

  protected feet(x: number, y: number): THREE.Vector3 {
    return this.isSelf(x, y) ? V(this.camera.position.x, 0.04, this.camera.position.z) : V(x * TILE, 0.04, y * TILE);
  }

  impact(el: Element, c: THREE.Vector3, scale = 1, colour?: number): void {
    const n = (k: number) => Math.max(1, Math.round(k * Math.min(3, scale)));
    const C = COLS[el];
    switch (el) {
      case "fire":
        this.spray(c, { cols: C, n: n(18), speed: [0.8, 2.8], life: [0.35, 0.8], size: [0.08, 0.17], grow: 0.15, grav: -1.8, drag: 2.5 });
        this.spray(c, { cols: [0x302820, 0x201a14], n: n(4), speed: [0.2, 0.6], life: [0.8, 1.4], size: [0.25, 0.4], grow: 2.4, up: 0.7, drag: 1, norm: true, alpha: 0.5 });
        this.flare(c, 0xff8030, 0.9 * scale, 0.25);
        break;
      case "cold":
        this.spray(c, { cols: C, n: n(16), speed: [1.5, 3.8], life: [0.3, 0.6], size: [0.04, 0.08], grow: 0.5, grav: 6, drag: 1.5 });
        this.spray(c, { cols: [0xc0e8ff], n: n(5), speed: [0.2, 0.5], life: [0.6, 1.0], size: [0.3, 0.45], grow: 2, alpha: 0.25, drag: 1 });
        this.flare(c, 0xa0d8ff, 0.7 * scale, 0.2);
        break;
      case "elec":
        this.spray(c, { cols: C, n: n(20), speed: [3, 7], life: [0.12, 0.3], size: [0.04, 0.07], grow: 0.2, drag: 6, grav: 4 });
        for (let i = 0; i < n(3); i++) this.arc(c, c.clone().add(randUnit().multiplyScalar(rr(0.4, 0.9) * Math.min(2, scale))), pickc(C), 0.15, 0.01);
        this.flare(c, 0xc0e0ff, 1.0 * scale, 0.15);
        break;
      case "poison":
        this.spray(c, { cols: C, n: n(12), speed: [0.2, 0.8], life: [0.6, 1.2], size: [0.06, 0.12], grow: 1.2, up: 0.6, drag: 1.5, alpha: 0.8 });
        this.spray(c, { cols: [0x306010], n: n(6), speed: [0.2, 0.5], life: [0.8, 1.4], size: [0.35, 0.55], grow: 2, alpha: 0.35, drag: 1 });
        break;
      case "neg":
        this.implode(c, C, n(18), 0.9 * Math.max(1, scale), 0.35, 0.07);
        this.spray(c, { cols: [0x100018, 0x200028], n: n(5), speed: [0.2, 0.6], life: [0.7, 1.2], size: [0.3, 0.5], grow: 1.8, norm: true, alpha: 0.6, drag: 1 });
        this.flare(c, 0x8020c0, 0.8 * scale, 0.3);
        break;
      case "acid":
        this.spray(c, { cols: C, n: n(16), speed: [1, 2.6], life: [0.4, 0.8], size: [0.05, 0.09], grow: 0.6, grav: 7, drag: 0.5 });
        this.spray(c, { cols: [0x80a020], n: n(4), speed: [0.2, 0.4], life: [0.6, 1], size: [0.3, 0.4], grow: 1.8, alpha: 0.3, up: 0.4 });
        break;
      case "holy":
        this.spray(c, { cols: C, n: n(18), speed: [0.4, 1.6], life: [0.6, 1.1], size: [0.05, 0.1], grow: 0.3, grav: -0.8, drag: 1.5 });
        this.ring(c, 0xfff0a0, 0.1, 0.9 * scale, 0.4, 0.7, false);
        this.flare(c, 0xfff0c0, 1.1 * scale, 0.3);
        break;
      case "earth":
        this.spray(c, { cols: C, n: n(12), speed: [1.5, 3.5], life: [0.4, 0.8], size: [0.05, 0.1], grow: 0.9, grav: 9, norm: true });
        this.spray(c, { cols: [0x806a50, 0x6a5a48], n: n(5), speed: [0.3, 0.8], life: [0.6, 1.1], size: [0.25, 0.4], grow: 2, norm: true, alpha: 0.45, drag: 1.5 });
        break;
      case "web":
        this.spray(c, { cols: C, n: n(14), speed: [1, 2], life: [0.4, 0.8], size: [0.025, 0.04], grow: 1, grav: 2, drag: 2, alpha: 0.7 });
        this.ring(c, 0xe0e0e0, 0.1, 0.6, 0.35, 0.5, false);
        break;
      case "water":
        this.spray(c, { cols: C, n: n(16), speed: [1, 3], life: [0.4, 0.8], size: [0.05, 0.09], grow: 0.6, grav: 8, drag: 0.5 });
        this.spray(c, { cols: [0xd0e8ff], n: n(5), speed: [0.2, 0.5], life: [0.6, 1.0], size: [0.3, 0.45], grow: 2, alpha: 0.25, up: 0.4 });
        break;
      case "chaos":
        this.spray(c, { cols: C, n: n(20), speed: [0.6, 2.4], life: [0.4, 0.8], size: [0.05, 0.1], grow: 0.4, drag: 2, swirl: -4 });
        break;
      case "light":
        this.flare(c, 0xffffff, 2 * scale, 0.3);
        this.spray(c, { cols: C, n: n(14), speed: [1, 3], life: [0.2, 0.4], size: [0.04, 0.07], drag: 3 });
        break;
      default: {
        const cols = colour !== undefined ? [colour, 0xffffff] : C;
        this.spray(c, { cols, n: n(16), speed: [0.8, 2.4], life: [0.3, 0.6], size: [0.05, 0.09], grow: 0.3, drag: 3 });
        this.ring(c, colour ?? 0xff60ff, 0.1, 0.55 * scale, 0.3, 0.7, false);
        this.flare(c, colour ?? 0xff60ff, 0.8 * scale, 0.2);
      }
    }
    this.light(c, LIGHT[el], 3 * Math.min(2, scale), 6, 0.3);
  }

  explosion(el: Element, c: THREE.Vector3, colour: number, size: number): void {
    const r = size * TILE * 0.55;
    const C = COLS[el];
    // A quick bright flash, then a billowing ball of large soft particles.
    this.sphere(c, el === "fire" ? 0xffe080 : 0xffffff, r * 0.6, 0.18, 0.7);
    this.sphere(c, colour, r * 0.9, 0.3, 0.25);
    this.flare(c, el === "fire" ? 0xffd080 : colour, r * 3, 0.45);
    this.spray(c, { cols: C, n: 34, speed: [0.8, 3], life: [0.35, 0.75], size: [r * 0.35, r * 0.6], grow: 1.5, drag: 3.5, spread: r * 0.35, alpha: 0.55, grav: el === "fire" ? -1.2 : 0 });
    this.impact(el, c, size * 1.6, colour);
    this.spray(c, { cols: C, n: 40, speed: [2, 6], life: [0.4, 0.9], size: [0.08, 0.16], grow: 0.2, drag: 3, grav: el === "fire" ? -1 : 2 });
    this.spray(c, { cols: [0x282018, 0x1a1612, 0x302a24], n: 14, speed: [0.4, 1.4], life: [1.0, 1.8], size: [0.4, 0.7], grow: 2.2, up: 0.5, drag: 1.2, norm: true, alpha: 0.55, spread: r * 0.5 });
    this.ring(V(c.x, 0.05, c.z), colour, 0.2, r * 1.5, 0.55, 0.9);
    this.light(c, LIGHT[el], 10, 14, 0.6);
    const d = this.camera.position.distanceTo(c);
    this.jolt(Math.min(0.18, 0.5 * size / Math.max(2, d)));
    if (d < r * 1.3) this.screenFlash(colour, 0.35, 0.4);
  }

  /** Direct-damage spells that hit without a projectile (smite, airstrike, eruption...). */
  strike(flavour: string, spell: string, c: THREE.Vector3, from?: THREE.Vector3): void {
    const el = elementOf(flavour);
    const floor = V(c.x, 0.04, c.z);
    switch (spell) {
      case "SPELL_AIRSTRIKE":
        this.arc(V(c.x + rr(-0.3, 0.3), WALL_HEIGHT, c.z + rr(-0.3, 0.3)), c, 0xc0e0ff, 0.3, 0.025, 0.12);
        this.ring(floor, 0xc0e0ff, 0.1, 1.2, 0.4);
        break;
      case "SPELL_SMITING":
        this.pillar(floor, 0xfff0a0, 0.45, WALL_HEIGHT, 0.6, 0.8);
        this.impact("holy", c, 1.2);
        return;
      case "SPELL_ERUPTION":
        this.pillar(floor, 0xff6020, 0.55, 2.6, 0.6, 0.8);
        this.spray(floor, { cols: COLS.fire, n: 40, speed: [0.5, 1.5], up: 4, life: [0.5, 1], size: [0.08, 0.15], grow: 0.2, grav: 3, spread: 0.4 });
        this.ring(floor, 0xff6020, 0.2, 1.5, 0.5);
        break;
      case "SPELL_SLEETSTRIKE":
        for (let i = 0; i < 30; i++) this.emit({ p: V(c.x + rr(-0.6, 0.6), rr(2.2, 3), c.z + rr(-0.6, 0.6)), v: V(rr(-0.5, 0.5), -7, rr(-0.5, 0.5)), life: 0.3, size: 0.05, size1: 0.03, colour: pickc(COLS.cold) });
        break;
      case "SPELL_LRD":
        this.impact("earth", c, 2);
        this.ring(floor, 0xc0a080, 0.2, 1.6, 0.4);
        this.jolt(0.05);
        return;
      case "SPELL_SCORCH":
        this.pillar(floor, 0xff6020, 0.35, 1.6, 0.4, 0.6);
        break;
      case "SPELL_BRAIN_BITE":
        this.implode(c, [0xff60c0, 0xc040ff], 18, 0.8, 0.3, 0.05);
        break;
      default:
        if (from && el === "elec") this.arc(from, c, 0xc0e0ff, 0.25, 0.018);
        else if (from) {
          const n = Math.round(from.distanceTo(c) * 6);
          for (let i = 0; i < n; i++) {
            const p = from.clone().lerp(c, i / n);
            this.emit({ p, life: 0.18 + (i / n) * 0.15, size: 0.07, size1: 0.02, colour: pickc(COLS[el]) });
          }
        }
    }
    this.impact(el, c, 1);
  }

  /** Trail for a moving projectile between its last and current positions. */
  trail(p: Projectile, from: THREE.Vector3, to: THREE.Vector3, dt: number): void {
    const dist = from.distanceTo(to);
    if (p.launcher || p.item) {
      if (p.name === "bullet") for (let i = Math.round(dist * 2 + R()); i > 0; i--) this.emit({ p: from.clone().lerp(to, R()), v: V(0, 0.1, 0), life: rr(0.4, 0.8), size: 0.05, size1: 0.14, colour: 0xb8b4ac, alpha: 0.22 }, true);
      if (R() < dt * 40) this.emit({ p: to.clone(), life: 0.18, size: 0.03, size1: 0.01, colour: 0xd0d0d0, alpha: 0.35 });
      return;
    }
    const el = elementOf(p.flavour);
    const n = Math.min(12, Math.max(1, Math.round(dist * 10 + R())));
    const C = p.ench ? [p.colour, 0xffffff] : el === "magic" ? [p.colour, 0xffffff] : COLS[el];
    for (let i = 0; i < n; i++) {
      const at = from.clone().lerp(to, R());
      const j = randUnit().multiplyScalar(p.size * 0.6);
      at.add(j);
      switch (el) {
        case "fire":
          this.emit({ p: at, v: randUnit().multiplyScalar(0.4), life: rr(0.25, 0.5), size: p.size * rr(1.2, 2.2), size1: 0.01, colour: pickc(C), grav: -1.5 });
          if (R() < 0.15) this.emit({ p: at.clone(), v: V(0, 0.5, 0), life: 0.8, size: 0.2, size1: 0.45, colour: 0x2a2018, alpha: 0.35 }, true);
          break;
        case "cold":
          this.emit({ p: at, v: randUnit().multiplyScalar(0.3), life: rr(0.3, 0.6), size: p.size * rr(0.5, 1.2), size1: p.size * 2, colour: pickc(C), alpha: 0.6, grav: 0.5 });
          break;
        case "elec":
          this.emit({ p: at, v: randUnit().multiplyScalar(2), life: rr(0.08, 0.18), size: p.size * 0.7, size1: 0.01, colour: pickc(C), drag: 5 });
          if (R() < dt * 6) this.arc(to, to.clone().add(randUnit().multiplyScalar(0.5)), 0xc0e0ff, 0.08, 0.008);
          break;
        case "neg":
          this.emit({ p: at, v: randUnit().multiplyScalar(0.3), life: rr(0.3, 0.6), size: p.size * 1.5, size1: p.size * 2.5, colour: 0x180020, alpha: 0.5 }, true);
          this.emit({ p: at.clone(), life: rr(0.2, 0.4), size: p.size, size1: 0.01, colour: pickc(C) });
          break;
        case "poison": case "acid":
          this.emit({ p: at, v: randUnit().multiplyScalar(0.3), life: rr(0.3, 0.7), size: p.size * rr(0.6, 1.2), size1: p.size * 1.8, colour: pickc(C), alpha: 0.6, grav: el === "acid" ? 2 : -0.4 });
          break;
        case "earth":
          this.emit({ p: at, v: randUnit().multiplyScalar(0.3), life: rr(0.25, 0.5), size: p.size * 1.2, size1: p.size * 2.5, colour: 0x8a7a68, alpha: 0.4 }, true);
          break;
        default:
          this.emit({ p: at, v: randUnit().multiplyScalar(0.25), life: rr(0.2, 0.45), size: p.size * rr(0.5, 1.1), size1: 0.01, colour: pickc(C) });
      }
    }
  }

  /** Effects coming from Game.effects (bursts with a style tag, and pure "fx"). */
  play(e: Effect): void {
    if (e.kind === "flash") { this.screenFlash(e.colour, 0.3, 0.45); return; }
    const s = e.style ?? "";
    const [kind, a, b] = s.split(":");
    const c = this.at(e.x, e.y);
    const from = e.x2 !== undefined && e.y2 !== undefined ? (this.isSelf(e.x2, e.y2) ? this.hand.clone() : V(e.x2 * TILE, EYE_HEIGHT * 0.7, e.y2 * TILE)) : undefined;
    if (this.isSelf(e.x, e.y) && e.kind === "burst" && !["heal", "blink", "teleport", "summon", "smoke", "miscast", "divine"].includes(kind)) {
      // Something hit you: tint the screen in its element's colour.
      this.screenFlash(e.colour, 0.22, 0.35);
    }
    switch (kind) {
      case "explode": this.explosion(elementOf(a), V(e.x * TILE, EYE_HEIGHT * 0.7, e.y * TILE), e.colour, e.size); return;
      case "strike": this.strike(a, b, c, from); return;
      case "missile":
        this.spray(c, { cols: [0xe0e0e0, 0xffffc0], n: 6, speed: [1, 3], life: [0.1, 0.25], size: [0.03, 0.05], drag: 4 });
        this.spray(c, { cols: [0x807060], n: 3, speed: [0.2, 0.5], life: [0.4, 0.7], size: [0.12, 0.2], grow: 2, norm: true, alpha: 0.4 });
        return;
      case "hex": this.hex(e.x, e.y, e.colour); return;
      case "heal": this.heal(e.x, e.y); return;
      case "blink": this.blink(e.x, e.y); return;
      case "teleport": this.teleport(e.x, e.y); return;
      case "summon": this.summon(e.x, e.y, e.colour); return;
      case "divine": this.divine(e.x, e.y, e.colour, Math.max(0.6, e.size)); return;
      case "smoke": this.smoke(e.x, e.y, e.size); return;
      case "miscast":
        this.spray(c, { cols: [0x804080, 0x402040, 0xff60ff], n: 18, speed: [0.5, 2], life: [0.3, 0.7], size: [0.04, 0.08], drag: 2, grav: 2 });
        this.spray(c, { cols: [0x201020], n: 4, speed: [0.2, 0.5], life: [0.6, 1], size: [0.2, 0.3], grow: 2, norm: true, alpha: 0.5 });
        return;
      case "cloud":
        this.spray(c, { cols: [0x60c030, 0x80e040, 0x408020], n: 30, speed: [0.3, 1.2], life: [1.0, 1.8], size: [0.4, 0.7], grow: 1.8, drag: 1.2, alpha: 0.3, spread: 0.8 });
        this.impact("poison", c, 1.5);
        return;
      case "potion": this.potion(a); return;
      case "scroll": this.scroll(a); return;
      case "enchant": this.enchant(a, e.colour); return;
      case "buff": this.buff(a, e.x, e.y); return;
      case "wind": this.wind(e.x, e.y); return;
      case "torment": this.torment(e.x, e.y); return;
    }
    if (e.kind === "burst") this.impact(elementOf(s), c, Math.max(1, e.size * 2.6), e.colour);
  }

  // Implemented in vfx.ts
  protected hex(_x: number, _y: number, _c: number): void {}
  protected heal(_x: number, _y: number): void {}
  protected blink(_x: number, _y: number): void {}
  protected teleport(_x: number, _y: number): void {}
  protected summon(_x: number, _y: number, _c: number): void {}
  protected divine(_x: number, _y: number, _c: number, _s: number): void {}
  protected smoke(_x: number, _y: number, _s: number): void {}
  protected potion(_sub: string): void {}
  protected scroll(_sub: string): void {}
  protected enchant(_kind: string, _c: number): void {}
  protected buff(_status: string, _x: number, _y: number): void {}
  protected wind(_x: number, _y: number): void {}
  protected torment(_x: number, _y: number): void {}
}
