// Combat effects: blows, blood, gibs, sparks, the arcs of claws and blades, and what being hit looks like.
import * as THREE from "three";
import { TILE } from "../constants";
import { DATA } from "../data";
import type { Actor } from "../game/actor";
import type { SfxEvent } from "../game/game";
import { type Fate, bursts as burstsOf, fateOf } from "../game/fate";
import { type Innards, innards } from "../game/innards";
import type { Item } from "../game/items";
import type { Monster } from "../game/monster";
import { smash } from "./breakage";
import { playFate } from "./fates";
import { Gore, splatCanvas } from "./gore";
import type { Design } from "./legends";
import { SPIN } from "./swing";
import { R, V, pickc, randUnit, rr } from "./vfxcore";
import { COLS, type Element, VfxPresets, elementOf } from "./vfxpresets";

/** What blood is drawn as by those who would rather not see any. */
const DRY = { cols: [0x8a8278, 0x6a645a, 0xa09888], wet: false, chunks: [] };

export type Heights = (a: Actor) => { top: number; mid: number };
type Touch = "blade" | "blunt" | "pierce" | "fist";

/** How a weapon wounds. */
export function touchOf(w: Item | undefined): Touch {
  if (!w) return "fist";
  const d = w.cls === "weapon" ? DATA.items.weapons[w.sub] : undefined;
  if (!d) return "blunt";
  if (d.damType.startsWith("DAMV_PIERCING")) return "pierce";
  return ["SK_SHORT_BLADES", "SK_LONG_BLADES", "SK_AXES", "SK_POLEARMS"].includes(d.skill) ? "blade" : "blunt";
}

const BRAND_ELEMENT: Record<string, Element> = {
  FLAMING: "fire", FREEZING: "cold", ELECTROCUTION: "elec", VENOM: "poison", ACID: "acid", HOLY_WRATH: "holy",
  DRAINING: "neg", PAIN: "neg", REAPING: "neg", CHAOS: "chaos", DISTORTION: "magic", ANTIMAGIC: "magic", SPECTRAL: "water",
};
/** Colours a weapon's brand adds to its blows. */
function brandCols(w: Item | undefined): number[] | undefined {
  const e = BRAND_ELEMENT[(w?.brand ?? "").replace("SPWPN_", "")];
  return e && COLS[e];
}

/** Colours of the numbers for magic, light enough to read. */
const TALLY: Partial<Record<Element, number>> = {
  fire: 0xff9040, cold: 0xa0e0ff, elec: 0xc8e0ff, poison: 0x80ff50, acid: 0xd8ff50, neg: 0xd080ff, holy: 0xfff4b0, earth: 0xe0c8a0, water: 0x80b8ff, chaos: 0xff90d0, magic: 0xffa0ff,
};

/** Too far away to be worth drawing (tiles). */
const FAR = 11;

const ARC_HALF = 1.15;

export class VfxCombat extends VfxPresets {
  readonly gore: Gore;
  /** The player's current blow: its direction of travel in the world, and seconds until it lands. Set by the renderer. */
  blow: { dir: THREE.Vector3; delay: number; colour: number; round: number; design?: Design } = { dir: V(0, 0, -1), delay: 0, colour: 0xe8f0ff, round: 0 };
  /** Monsters that burst when they died, so no body is left to fall, and in how many seconds. */
  readonly burst = new WeakMap<Monster, number>();
  /** Monsters that met a special end, and in how many seconds it begins. */
  readonly fate = new WeakMap<Monster, { fate: Fate; delay: number; dir: THREE.Vector3 }>();
  /** Told when a blow is felt, so the renderer can move the camera, weapon and victim. */
  onBlow?: (what: "land" | "clang" | "wall" | "kill", strength: number) => void;
  /** Blood is shown (an option). */
  bloody = true;
  onHurt?: (from: Actor | undefined, strength: number) => void;
  onBlock?: () => void;
  /** Somebody else's shield. */
  onBlocked?: (who: Actor) => void;
  onDodge?: (m: Monster, x: number, z: number, moved: boolean) => void;
  onWound?: (m: Monster, dir: THREE.Vector3, strength: number) => void;
  onBurst?: (m: Monster, dir: THREE.Vector3, drip?: number[], vanish?: boolean) => void;
  private later: { t: number; f: () => void }[] = [];
  private struck = false;
  private arcGeo = new THREE.RingGeometry(0.72, 1, 28, 1, -ARC_HALF, ARC_HALF * 2);
  private arcMat = new THREE.ShaderMaterial({
    uniforms: { k: { value: 0 }, col: { value: new THREE.Color() }, thin: { value: 0 }, power: { value: 1 } },
    vertexShader: "varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec2 p; uniform float k, thin, power; uniform vec3 col;
      void main(){
        float a = atan(p.y, p.x) / ${ARC_HALF.toFixed(2)}, r = (length(p) - 0.72) / 0.28;
        float head = -1.0 + 2.4 * min(1.0, k * 2.2), behind = head - a;
        float body = behind < 0.0 ? 0.0 : exp(-behind * 1.6);
        float taper = 1.0 - a * a, inner = 1.0 - taper * mix(0.95, 0.45, thin);
        float edge = smoothstep(inner, 1.0, r) * (1.0 - smoothstep(0.93, 1.0, r));
        gl_FragColor = vec4(mix(col, vec3(1.0), edge * 0.6), body * edge * taper * (1.0 - k * k) * power);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  private lens: { el: HTMLDivElement; a: number }[] = [];
  private lensNext = 0;

  constructor(scene: THREE.Scene, canvas: HTMLCanvasElement) {
    super(scene, canvas);
    this.gore = new Gore(scene);
    this.arcGeo.userData.shared = true;
    // Never seen: it lets the arcs' shader be compiled before the first fight.
    const warm = new THREE.Mesh(this.arcGeo, this.arcMat);
    warm.visible = false;
    scene.add(warm);
    const url = [4, 5, 6].map((s) => splatCanvas(s, "#8a0410").toDataURL());
    for (let i = 0; i < 9; i++) {
      const el = document.createElement("div");
      el.style.cssText = `position:fixed;pointer-events:none;opacity:0;background:url(${url[i % 3]}) center/100% 100%;filter:blur(1.5px);`;
      canvas.after(el);
      this.lens.push({ el, a: 0 });
    }
  }

  /** A piece of scenery is gone. */
  onProp?: (id: number) => void;
  /** A trap has gone off, at a cell. */
  onTrap?: (x: number, y: number) => void;
  /** A lever has lifted a stretch of wall. */
  onLever?: (x: number, y: number) => void;
  /** The colour a kind of wall is drawn in on this level. */
  wallColour?: (f: number) => number;
  /** How high the ceiling is over an open cell, if there is one over it. */
  ceilingAt?: (x: number, y: number) => number | undefined;
  /** The branch's colour, for its banners. */
  accent = 0x802020;

  /** The dungeon shakes: the view with it, and dust and grit come down from the ceiling round about, if there is one. */
  quake(power: number): void {
    this.jolt(0.12 + power * 0.2);
    for (const t of [0.6, 1.3, 2]) this.after(t * (1 + power), () => this.jolt(0.06 + power * 0.1));
    // Wherever there is a ceiling near you.
    const cx = Math.floor(this.playerX), cy = Math.floor(this.playerY), under: [number, number, number][] = [];
    for (let y = cy - 5; y <= cy + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) {
      const top = Math.hypot(x - cx, y - cy) <= 5.5 ? this.ceilingAt?.(x, y) : undefined;
      if (top !== undefined) under.push([x, y, top]);
    }
    for (let i = 0; i < Math.min(under.length, 10 + power * 18); i++) {
      const [x0, y0, top] = under.splice(Math.floor(R() * under.length), 1)[0], x = x0 + rr(0.15, 0.85), y = y0 + rr(0.15, 0.85);
      this.after(rr(0.1, 2.4), () => {
        const p = V(x * TILE, top - 0.05, y * TILE);
        // A sifting of dust that hangs and spreads as it falls...
        this.spray(p, { cols: [0xa89e8c, 0x8f8574, 0x766d60], n: 8, speed: [0.05, 0.3], dir: V(0, -1, 0), cone: 0.4, life: [2.4, 3.6], size: [0.25, 0.55], grow: 2.4, grav: 0.4, alpha: 0.5, drag: 0.7, spread: 0.4, norm: true });
        // ...and grit that drops straight down.
        this.spray(p, { cols: [0x5a5248, 0x4a443c, 0x6a6052], n: 3 + Math.round(power * 4), speed: [0, 0.2], dir: V(0, -1, 0), cone: 0.2, life: [0.7, 1.1], size: [0.025, 0.05], grow: 1, grav: 7, drag: 0.1, spread: 0.3 });
      });
    }
  }

  /** Run f in t seconds of play. */
  after(t: number, f: () => void): void {
    if (t <= 0) f();
    else {
      const other = this.other;
      this.later.push({ t, f: other ? () => this.as(other, f) : f });
    }
  }

  /** Seconds until the current blow reaches a monster. A cleave comes round to those beside and behind you later. */
  private reach(m: { px: number; py: number }): number {
    const b = this.blow;
    if (!b.round) return b.delay;
    const f = this.fwd(), x = m.px - this.playerX, z = m.py - this.playerY;
    const turn = Math.atan2(x * f.z - z * f.x, x * f.x + z * f.z);
    return Math.max(0.02, b.delay + ((turn < -1.7 ? turn + Math.PI * 2 : turn) / SPIN) * b.round);
  }

  private near(a: { px: number; py: number }): boolean {
    return Math.hypot(a.px - this.playerX, a.py - this.playerY) < FAR;
  }

  /** The same point in real world coordinates, for debris. */
  private real(p: THREE.Vector3): THREE.Vector3 { return this.lift(p); }

  /**
   * A crescent of light sweeping across at c, facing the camera. `roll` turns it: 0 sweeps upwards on the right-hand side.
   */
  protected crescent(c: THREE.Vector3, size: number, roll: number, colour: number, dur: number, thin = false, power = 1): void {
    const mat = this.arcMat.clone();
    (mat.uniforms.col.value as THREE.Color).setHex(colour, THREE.LinearSRGBColorSpace);
    mat.uniforms.thin.value = thin ? 1 : 0;
    mat.uniforms.power.value = power;
    const m = new THREE.Mesh(this.arcGeo, mat);
    // Centre the arc itself, not the circle it is part of.
    const pivot = new THREE.Group();
    m.position.x = -0.8 * size;
    m.scale.setScalar(size);
    pivot.add(m);
    pivot.position.copy(this.lift(c));
    this.addTransient(pivot, dur, (k) => {
      mat.uniforms.k.value = k;
      pivot.quaternion.copy(this.camera.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), roll));
    });
  }

  /** Screen roll for something moving along a world direction. */
  private rollOf(dir: THREE.Vector3): number {
    const v = dir.clone().applyQuaternion(this.camera.quaternion.clone().invert());
    return Math.atan2(v.y, v.x) - Math.PI / 2;
  }

  private gap(m: Actor, h: Heights): THREE.Vector3 {
    // The near side of the monster, where a blow lands.
    const c = V(m.px * TILE, h(m).mid, m.py * TILE), to = V(this.playerX * TILE - c.x, 0, this.playerY * TILE - c.z), d = to.length();
    return d < 0.01 ? c : c.addScaledVector(to, Math.min(0.32, d * 0.3) / d);
  }

  // ---------------------------------------------------------------- events
  combatEvent(e: SfxEvent, h: Heights): void {
    switch (e.k) {
      case "swing": {
        // Swinging at nothing next to a wall strikes the wall.
        this.struck = false;
        const w = e.weapon;
        if (!w) break;
        if (this.blow.round) {
          // The air the axe cuts, all the way round.
          const c = V(this.camera.position.x, 0, this.camera.position.z), f = this.fwd(), from = Math.atan2(f.z, f.x) + 1.7, col = this.blow.colour;
          for (let i = 0; i < 48; i++) {
            const k = i / 48, a = from - k * Math.PI * 2, r = rr(1.5, 2.1);
            this.after(this.blow.delay * 0.4 + k * this.blow.round, () => this.emit({ p: V(c.x + Math.cos(a) * r, rr(0.85, 1.15), c.z + Math.sin(a) * r), v: V(Math.sin(a) * 2.5, 0, -Math.cos(a) * 2.5), life: rr(0.15, 0.3), size: rr(0.04, 0.09), size1: 0.01, colour: col, alpha: 0.55, drag: 3 }));
          }
        }
        this.after(this.blow.delay, () => {
          if (this.struck) return;
          const p = this.camera.position.clone().add(V(0, -0.15, 0)), d = this.fwd();
          const hit = this.gore.wall(p, d, 1.5, TILE);
          if (!hit) return;
          this.gore.spark(hit.p, hit.n.clone().multiplyScalar(0.6).add(this.blow.dir), 16, 0.6);
          this.flare(this.flat(hit.p), 0xffc060, 0.35, 0.1);
          this.spray(this.flat(hit.p), { cols: [0x8a8078, 0x605850], n: 4, speed: [0.2, 0.6], life: [0.4, 0.8], size: [0.1, 0.18], grow: 2, norm: true, alpha: 0.35, drag: 2 });
          this.onBlow?.("wall", 0.4);
        });
        break;
      }
      case "hit": if (!e.target.isPlayer && (e.by === undefined || this.near(e.target))) this.strikeMonster(e.target as Monster, e.dmg, e.weapon, !!e.stab, h, e.by !== undefined); break;
      case "wound": if (this.near(e.m)) this.wound(e.m, e.dmg, e.src, e.kind, h, e.by !== undefined); break;
      case "monDie": if (this.near(e.m)) this.death(e.m, e.dmg ?? 0, e.src ?? null, e.kind ?? "", h, e); break;
      case "block": {
        const c = e.who.isPlayer ? this.anchor(0.6, 0.2) : V(e.who.px * TILE, h(e.who).mid, e.who.py * TILE);
        const out = e.who.isPlayer ? this.fwd() : randUnit();
        this.gore.spark(this.real(c), out.setY(0.5).normalize(), 26, 1);
        this.flare(c, 0xffe0a0, 0.7, 0.14);
        this.ring(c, 0xfff0c0, 0.05, 0.45, 0.2, 0.7, false);
        this.light(c, 0xffc060, 3, 5, 0.15);
        if (e.who.isPlayer) this.onBlock?.(); else this.onBlocked?.(e.who);
        break;
      }
      case "dodge": {
        // The blow still goes where it was.
        if (e.by === undefined) this.struck = true;
        if (!this.near(e.m)) break;
        this.onDodge?.(e.m, e.dx, e.dy, e.moved);
        const c = V(e.m.px * TILE, 0, e.m.py * TILE), size = Math.min(1.5, e.m.sizeScale());
        if (!e.m.flies() && !e.m.stationary()) this.spray(c.clone().setY(0.12), { cols: [0x6a6058, 0x50483f], n: 7, speed: [0.5, 1.4], life: [0.35, 0.7], size: [0.12, 0.22], grow: 2, flat: true, norm: true, alpha: 0.35, drag: 2.5, dir: V(-e.dx, 0.1, -e.dy), cone: 0.5 });
        // Streaks of rushing air where it was.
        for (let i = 0; i < 9; i++) this.emit({ p: V(c.x + rr(-0.25, 0.25) * size, rr(0.3, 0.3 + h(e.m).top * 0.8), c.z + rr(-0.25, 0.25) * size), v: V(e.dx * rr(2, 3.5), 0, e.dy * rr(2, 3.5)), life: rr(0.12, 0.24), size: 0.05, size1: 0.01, colour: 0xc8d4e0, alpha: 0.35, drag: 3 });
        break;
      }
      case "trapGo": this.onTrap?.(e.x, e.y); break;
      case "lever": this.onLever?.(e.doorX, e.doorY); break;
      case "crumble": {
        const at = { px: e.x + 0.5, py: e.y + 0.5 };
        if (!this.near(at)) break;
        // From the face toward you: the wall may stand a moment longer while the level is rebuilt.
        const to = V(this.playerX - at.px, 0, this.playerY - at.py), d = to.length() || 1;
        to.divideScalar(d);
        const x = (at.px + to.x * Math.min(0.6, d * 0.5)) * TILE, z = (at.py + to.z * Math.min(0.6, d * 0.5)) * TILE;
        const colour = this.wallColour?.(e.f) ?? 0x8a6a45, stone = new THREE.Color(colour), dark = stone.clone().multiplyScalar(0.55).getHex(), mid = stone.clone().multiplyScalar(0.8).getHex();
        // Lumps of the wall break out of it and tumble to the floor, as rubble does when it is smashed...
        const rubble = { cols: [colour, mid, dark], wet: false, hard: false, glow: false, shatters: false, chunks: [{ shape: "chip" as const, cols: [colour, mid, dark] }] };
        for (const y of [0.4, 1.2, 2, 2.6]) this.gore.gib(this.lift(V(x + rr(-0.3, 0.3), y, z + rr(-0.3, 0.3))), to.clone().setY(0.35).normalize(), rubble, 5, 0.17, 0.8);
        this.gore.spark(this.lift(V(x, 1.4, z)), to, 10, 0.6);
        // ...and dust billows out after them, and hangs a while.
        this.spray(V(x, 1.4, z), { cols: [0x9a9080, 0x857b6c, mid], n: 18, speed: [0.5, 1.6], up: 0.2, dir: to, cone: 1.2, life: [1.8, 3], size: [0.6, 1.1], grow: 2.6, alpha: 0.6, drag: 1.4, spread: 1, norm: true });
        this.spray(V(x, 0.3, z), { cols: [0x8a8172, 0x746b5e], n: 12, speed: [1, 2.2], life: [1.2, 2], size: [0.4, 0.7], grow: 2.4, flat: true, alpha: 0.5, drag: 2.2, spread: 0.6, norm: true });
        break;
      }
      case "prop": {
        const mine = e.how === "melee" && e.by === undefined, at = { px: e.prop.x, py: e.prop.y };
        if (mine) this.struck = true;
        this.after(mine ? this.reach(at) : 0, () => {
          if (e.broken) this.onProp?.(e.id);
          if (this.near(at)) smash(this, e.prop, V(e.dx, 0, e.dy), e.how, e.broken, this.accent);
          if (mine) this.onBlow?.(e.broken ? "land" : "wall", e.broken ? 0.5 : 0.4);
        });
        break;
      }
      case "monAttack": if (e.target && this.near(e.m)) this.monsterStrike(e.m, e.target, e.type, h); break;
      case "playerHurt": this.hurt(e.dmg, e.max, e.from); break;
      case "missileHit": {
        if (!e.wall || !this.near({ px: e.x, py: e.y })) break;
        this.gore.spark(this.real(V(e.x * TILE, 1.24, e.y * TILE)), V(0, 0.4, 0), 12, 1);
        break;
      }
      case "explosion": {
        if (!this.near({ px: e.x, py: e.y })) break;
        const c = this.real(V(e.x * TILE, 0.4, e.y * TILE));
        this.gore.spark(c, V(0, 1, 0), 26, 1, undefined, [3, 9]);
        this.gore.gib(c, V(0, 0.6, 0), { cols: [], wet: false, hard: true, glow: false, shatters: false, chunks: [{ shape: "chip", cols: [0x6a625a, 0x4c4640, 0x847a70] }] }, 12, 0.07, 1.4);
        break;
      }
    }
  }

  /** What an artefact adds to a blow; see vfx.ts. */
  protected legend(_d: Design, _c: THREE.Vector3, _dir: THREE.Vector3, _size: number, _big: boolean): void {}

  /** The player's weapon meets a monster. */
  private strikeMonster(m: Monster, dmg: number, w: Item | undefined, stab: boolean, h: Heights, theirs = false): void {
    if (!theirs) this.struck = true;
    const c = theirs ? V(m.px * TILE, h(m).mid, m.py * TILE) : this.gap(m, h), dir = theirs ? randUnit().setY(-0.3).normalize() : this.blow.dir.clone(), touch = touchOf(w), stuff = this.stuffOf(m);
    const frac = dmg / Math.max(1, m.maxHp), big = stab || frac > 0.35 || dmg >= 20, strength = Math.min(1, 0.3 + frac * 0.8 + dmg / 60);
    const brand = brandCols(w);
    const size = Math.min(1.3, 0.5 + m.sizeScale() * 0.25) * (big ? 1.25 : 1);
    this.after(theirs ? 0.12 : this.reach(m), () => {
      if (dmg <= 0) {
        // Turned by armour or hide.
        this.gore.spark(this.real(c), dir.clone().negate().setY(0.4), 18, 0.9);
        this.flare(c, 0xffe0a0, 0.4, 0.1);
        if (!theirs) this.onBlow?.("clang", 0.5);
        return;
      }
      const col = brand ? brand[0] : theirs ? 0xe8f0ff : this.blow.colour;
      if (touch === "blade") this.crescent(c, size, this.rollOf(dir), col, 0.22, true, 1.3);
      else if (touch === "pierce") {
        this.flare(c, col, 0.5 * size, 0.1);
        this.ring(c, col, 0.02, 0.3 * size, 0.16, 0.9, false);
      } else {
        this.flare(c, 0xfff0d0, 0.9 * size, 0.12);
        this.ring(c, 0xffe8c0, 0.05, (touch === "blunt" ? 0.75 : 0.45) * size, 0.22, 0.8, false);
        this.spray(c, { cols: [0xffffff, 0xffe0a0], n: 10, speed: [2, 4.5], life: [0.08, 0.2], size: [0.03, 0.06], drag: 5 });
      }
      if (stuff.hard || (m.inv.armour && touch !== "fist")) this.gore.spark(this.real(c), dir.clone().setY(dir.y + 0.4), stuff.hard ? 30 : 12, 0.8);
      if (brand) this.spray(c, { cols: brand, n: big ? 26 : 14, speed: [1, 3.2], life: [0.2, 0.5], size: [0.04, 0.09], drag: 3, dir, cone: 0.9 });
      if (big) {
        this.light(c, col, 4, 6, 0.18);
        if (!theirs) this.jolt(0.03);
      }
      if (!theirs && this.blow.design && w?.art) this.legend(this.blow.design, c, dir, size, big);
      if (!theirs) this.onBlow?.("land", strength);
    });
  }

  /** The damage as a number that rises from whoever is hit: yours large, that of others small and grey. */
  private tally(m: Monster, dmg: number, src: Actor | null, kind: string, h: Heights, theirs: boolean): void {
    const n = Math.round(dmg), venom = kind === "poison", mine = !theirs && !!src?.isPlayer;
    if (n <= 0) return;
    const magic = /^(bolt|explosion|BEAM_)/.test(kind) && !/MISSILE/.test(kind), frac = dmg / Math.max(1, m.maxHp), big = mine && (frac > 0.35 || dmg >= 20);
    const colour = venom ? 0x80ff50 : !mine ? 0xb8bcc4 : magic ? TALLY[elementOf(kind.toUpperCase())] ?? 0xffffff : big ? 0xffb030 : 0xffffff;
    const size = mine ? 0.3 + Math.min(0.2, frac * 0.25) : 0.2;
    this.after(mine && kind === "melee" ? this.reach(m) : 0, () => {
      const c = V(m.px * TILE, h(m).top * 0.9, m.py * TILE), to = this.camera.position.clone().sub(this.lift(c)).setY(0), far = to.length();
      // In front of the body, and as easy to read from afar.
      if (far > 0.01) c.addScaledVector(to, Math.min(0.5, far * 0.35) / far);
      this.number(c, String(n), colour, size * Math.max(1, far / 4.5), big);
    });
  }

  /** Blood, or whatever a monster has instead, flies from a wound. */
  private wound(m: Monster, dmg: number, src: Actor | null, kind: string, h: Heights, theirs: boolean): void {
    this.tally(m, dmg, src, kind, h, theirs);
    kind = kind.split(":")[0];
    const melee = kind === "melee", phys = melee || ["missile", "aux", "headbutt", "spines", "frag", "execution", "demonic touch"].includes(kind);
    // Fire, poison and the like only make it flash.
    if (!phys) { this.onWound?.(m, V(), 0); return; }
    const mine = kind !== "missile" && kind !== "frag" && !!src?.isPlayer;
    const stuff = this.stuffOf(m), c = mine ? this.gap(m, h) : V(m.px * TILE, h(m).mid, m.py * TILE);
    const away = src && src !== m ? V(m.px - src.px, 0, m.py - src.py).normalize() : randUnit().setY(0);
    // Blades carry the spray along with them; everything else knocks it out of the back.
    const dir = mine ? away.clone().multiplyScalar(0.7).add(this.blow.dir) : away.clone();
    dir.y += 0.35;
    dir.normalize();
    const frac = Math.min(1, dmg / Math.max(1, m.maxHp)), n = Math.round(Math.min(46, 8 + dmg * 0.9 + frac * 22));
    this.after(mine ? this.reach(m) : 0, () => {
      this.onWound?.(m, away, Math.min(1, 0.35 + frac));
      if (stuff.glow) {
        this.spray(c, { cols: stuff.cols, n, speed: [0.8, 3], life: [0.3, 0.8], size: [0.04, 0.1], drag: 2.5, dir, cone: 0.9 });
        return;
      }
      const p = this.real(c);
      if (stuff.wet) {
        this.gore.spurt(p, dir, n, stuff.cols);
        // A little comes back at whoever struck.
        this.gore.spurt(p, away.clone().negate().setY(0.5), Math.round(n / 4), stuff.cols, [0.8, 2.4], 0.6);
        this.spray(c, { cols: stuff.cols, n: 5 + Math.round(frac * 8), speed: [0.4, 1.6], life: [0.2, 0.45], size: [0.1, 0.22], grow: 1.8, norm: true, alpha: 0.5, dir, cone: 0.6, drag: 3 });
        for (let i = 0; i < 1 + frac * 4; i++) this.gore.splash(p, dir.clone().addScaledVector(randUnit(), 0.35).normalize(), 2.6, rr(0.25, 0.5 + frac * 0.6), pickc(stuff.cols), TILE);
        if (frac > 0.3) this.arterial(m, stuff.cols, h);
      } else {
        this.spray(c, { cols: stuff.cols, n: 7, speed: [0.4, 1.4], life: [0.3, 0.7], size: [0.1, 0.2], grow: 2, norm: true, alpha: 0.45, dir, cone: 0.8, drag: 2 });
      }
      // Hard things lose splinters with every blow; flesh only to heavy ones.
      const bits = stuff.wet ? (frac > 0.25 ? 1 + Math.round(frac * 4) : 0) : 3 + Math.round(frac * 7);
      this.gore.gib(p, dir, stuff, bits, 0.05, 0.9);
    });
  }

  /** A bad wound keeps pumping for a moment. */
  private arterial(m: Monster, cols: number[], h: Heights): void {
    const side = randUnit().setY(0.9).normalize();
    for (let i = 1; i <= 5; i++) {
      this.after(i * 0.13, () => {
        if (!m.alive()) return;
        this.gore.spurt(this.real(V(m.px * TILE, h(m).mid + 0.1, m.py * TILE)), side, 8 - i, cols, [1.4, 2.8], 0.2);
      });
    }
  }

  private stuffOf(m: Monster): Innards {
    const s = innards(m);
    return this.bloody || !s.wet ? s : { ...s, ...DRY };
  }

  /** A pool where something died, unless the floor keeps one itself (game/marks.ts). */
  pool(m: Monster, x: number, z: number, size: number, colour: number, grow?: number): void {
    if (!this.marked.has(m)) this.gore.stain(x, z, size, colour, grow);
  }
  private marked = new WeakSet<Monster>();

  private death(m: Monster, dmg: number, src: Actor | null, kind: string, h: Heights, told: { fate?: Fate | ""; burst?: boolean; marked?: boolean }): void {
    if (/banish|slimify|dismiss/.test(kind)) return;
    if (told.marked) this.marked.add(m);
    const stuff = this.stuffOf(m), hh = h(m), size = m.sizeScale(), mine = kind === "melee" && !!src?.isPlayer;
    const c = V(m.px * TILE, hh.mid, m.py * TILE);
    const dir = src && src !== m ? V(m.px - src.px, 0, m.py - src.py).normalize() : V();
    if (mine) dir.multiplyScalar(0.8).addScaledVector(this.blow.dir, 0.6);
    const over = dmg / Math.max(1, m.maxHp);
    const violent = over > 0.7 || /explo|overload/.test(kind), fate = told.fate === undefined ? fateOf(m, kind, src?.weapon()) : told.fate || undefined;
    if (fate) {
      const delay = mine ? this.reach(m) : 0;
      dir.setY(0);
      if (dir.lengthSq() < 0.01) dir.copy(randUnit()).setY(0);
      dir.normalize();
      this.fate.set(m, { fate, delay, dir });
      const apart = playFate(this, m, fate, c, dir, hh.top, violent, delay);
      if (apart !== undefined) this.burst.set(m, apart);
      if (mine) this.after(delay, () => this.onBlow?.("kill", Math.min(1, 0.5 + size * 0.25)));
      return;
    }
    const bursts = told.burst ?? burstsOf(m, kind, dmg);
    if (bursts) this.burst.set(m, mine ? this.reach(m) : 0);
    if (m.summonedFor > 0 && !fate) this.after(0.05, () => this.smoke(m.px, m.py, 0.8));
    this.after(mine ? this.reach(m) : 0, () => {
      const p = this.real(c);
      if (mine) this.onBlow?.("kill", Math.min(1, 0.5 + size * 0.25));
      if (stuff.glow) {
        this.spray(c, { cols: stuff.cols, n: 50, speed: [0.6, 3.5], life: [0.4, 1.1], size: [0.05, 0.13], drag: 2, up: 0.5 });
        this.ring(c, stuff.cols[0], 0.1, 1.1 * Math.max(0.7, size), 0.4, 0.8, false);
        this.flare(c, stuff.cols[0], 1.6 * Math.max(0.6, size), 0.25);
        this.light(c, stuff.cols[0], 4, 7, 0.35);
        return;
      }
      if (bursts) this.onBurst?.(m, dir, stuff.wet ? stuff.cols : undefined);
      const chunks = Math.round((bursts ? 16 : 4) * Math.min(2, 0.6 + size * 0.6));
      this.gore.gib(p, dir, stuff, chunks, 0.08 + 0.07 * Math.min(1.8, size), bursts ? 1.25 : 0.8);
      if (stuff.hard) this.gore.spark(p, V(0, 0.5, 0).add(dir), 24, 1);
      if (stuff.wet) {
        this.gore.spurt(p, dir.clone().setY(0.7).normalize(), bursts ? 70 : 34, stuff.cols, [1, bursts ? 6 : 4], bursts ? 1 : 0.6);
        this.spray(c, { cols: stuff.cols, n: bursts ? 22 : 8, speed: [0.5, 2.2], life: [0.3, 0.7], size: [0.15, 0.35], grow: 2, norm: true, alpha: 0.5, drag: 2.5 });
        for (let i = 0; i < (bursts ? 9 : 4); i++) this.gore.splash(p, randUnit().setY(rr(-0.2, 0.5)).add(dir).normalize(), 3, rr(0.35, 1), pickc(stuff.cols), TILE);
        // A pool spreads where it fell.
        const x = c.x + dir.x * 0.5, z = c.z + dir.z * 0.5;
        this.after(bursts ? 0.1 : 0.5, () => this.pool(m, x, z, 0.8 + size * 0.7, stuff.cols[1 % stuff.cols.length], 1.6));
        if (bursts) for (let i = 0; i < 4; i++) this.gore.stain(c.x + rr(-0.9, 0.9), c.z + rr(-0.9, 0.9), rr(0.3, 0.8), pickc(stuff.cols));
      }
      this.spray(V(c.x, 0.2, c.z), { cols: [0x5a5048, 0x403830], n: 8, speed: [0.3, 1], life: [0.8, 1.4], size: [0.3, 0.5], grow: 2, flat: true, norm: true, alpha: 0.4, drag: 1.5 });
    });
  }

  /** The path of a monster's claws, teeth or weapon. */
  private monsterStrike(m: Monster, t: Actor, type: string, h: Heights): void {
    const a = V(m.px * TILE, h(m).mid, m.py * TILE), b = t.isPlayer ? V(t.px * TILE, 1.25, t.py * TILE) : V(t.px * TILE, h(t).mid, t.py * TILE);
    const d = b.clone().sub(a), len = d.length();
    if (len < 0.05) return;
    const c = a.clone().addScaledVector(d, t.isPlayer ? Math.min(0.5, 0.75 / len) : 0.6), s = Math.min(1.1, 0.35 + m.sizeScale() * 0.3), side = R() < 0.5 ? 1 : -1;
    const w = m.inv.weapon, touch = touchOf(w);
    this.after(0.07, () => {
      if (w && !m.rangedWeapon() && type !== "bite") {
        const col = brandCols(w)?.[0] ?? 0xd8e4f4;
        if (touch === "pierce") this.streak(a, b, col);
        else this.crescent(c, s * 1.15, side * rr(1.2, 2.6), col, 0.24, touch === "blade", 0.8);
        return;
      }
      switch (type) {
        case "claw": case "pounce": {
          const roll = side * rr(1.9, 2.7), across = V(Math.cos(roll), Math.sin(roll), 0).applyQuaternion(this.camera.quaternion);
          for (let i = -1; i <= 1; i++) this.crescent(c.clone().addScaledVector(across, i * 0.13 * (s + 0.4)), s * (1 - Math.abs(i) * 0.12), roll, 0xffd8c0, 0.22 + i * 0.02, true, 0.8);
          break;
        }
        case "bite":
          // Two rows of teeth closing.
          this.crescent(c.clone().add(V(0, s * 0.2, 0)), s * 0.7, Math.PI / 2, 0xfff0e0, 0.18, true, 0.7);
          this.crescent(c.clone().add(V(0, -s * 0.2, 0)), s * 0.7, -Math.PI / 2, 0xfff0e0, 0.18, true, 0.7);
          break;
        case "sting": case "gore": case "peck": this.streak(a, b, 0xf0f0d0); break;
        case "constrict": case "touch": case "engulf": case "spore": break;
        case "tail_slap": case "tentacle_slap": case "trunk_slap": this.crescent(c, s * 1.4, side * Math.PI / 2 + rr(-0.3, 0.3), 0xb0a898, 0.3, false, 0.5); break;
        default: this.crescent(c, s, side * rr(1.3, 2.4), 0xc8c0b4, 0.22, false, 0.45);
      }
    });
  }

  /** A quick line from a to b, for stabs and stings. */
  private streak(a: THREE.Vector3, b: THREE.Vector3, colour: number): void {
    const d = b.clone().sub(a);
    for (let i = 0; i < 14; i++) {
      const k = i / 14;
      this.emit({ p: a.clone().addScaledVector(d, 0.2 + k * 0.5), v: d.clone().multiplyScalar(0.8), life: 0.1 + k * 0.08, size: 0.03 + k * 0.03, size1: 0.005, colour });
    }
  }

  /** You are hit: blood leaves you, and some of it lands on your eyes. */
  private hurt(dmg: number, max: number, from?: Actor): void {
    const s = Math.min(1, dmg / Math.max(1, max) * 3);
    this.onHurt?.(from, 0.25 + s * 0.75);
    if (from) {
      const p = this.real(this.anchor(0.55, 0.35)), away = V(from.px - this.playerX, 0, from.py - this.playerY).normalize();
      if (this.bloody) this.gore.spurt(p, away.setY(0.5).normalize(), 6 + Math.round(s * 22), [0x900010, 0xb01020], [1, 3.5], 0.8, 0.35);
      if (this.bloody) this.gore.stain(this.playerX * TILE + rr(-0.5, 0.5), this.playerY * TILE + rr(-0.5, 0.5), rr(0.15, 0.3 + s * 0.4), 0x7a0010);
    }
    if (s < 0.15 || !this.bloody) return;
    // Which side of the screen the blow came from.
    const f = this.fwd(), dx = from ? from.px - this.playerX : 0, dy = from ? from.py - this.playerY : 0;
    const right = from ? (dx * -f.z + dy * f.x) / (Math.hypot(dx, dy) || 1) : 0;
    for (let i = 0; i < 1 + Math.round(s * 4); i++) {
      const l = this.lens[this.lensNext++ % this.lens.length], size = rr(8, 14 + s * 16), edge = R() < 0.5 + right * 0.5 ? 1 : -1;
      const x = 50 + edge * rr(24, 48), y = rr(4, 92);
      l.a = rr(0.45, 0.8);
      l.el.style.width = l.el.style.height = `${size}vh`;
      l.el.style.left = `calc(${x}vw - ${size / 2}vh)`;
      l.el.style.top = `calc(${y}vh - ${size / 2}vh)`;
      l.el.style.transform = `rotate(${(R() * 360) | 0}deg)`;
    }
  }

  // ---------------------------------------------------------------- running
  updateCombat(dt: number): void {
    if (dt <= 0) return;
    const due: (() => void)[] = [];
    this.later = this.later.filter((l) => { l.t -= dt; if (l.t > 0) return true; due.push(l.f); return false; });
    for (const f of due) f();
    this.gore.update(dt);
    for (const l of this.lens) {
      if (l.a <= 0) continue;
      l.a = Math.max(0, l.a - dt * 0.6);
      l.el.style.opacity = Math.min(0.7, l.a).toFixed(2);
    }
  }

  override clear(): void {
    super.clear();
    this.gore.clear();
    this.later = [];
  }
}
