// How a monster ends, depending on what killed it: frozen and shattered, burnt to a smoking husk, dissolved, withered...
// `fateOf` decides; `playFate` adds the particles. The body itself is changed by MonsterView (see LOOKS).
import type * as THREE from "three";
import { hasStatus } from "../game/actor";
import type { Item } from "../game/items";
import type { Monster } from "../game/monster";
import { type Innards, innards } from "./gore";
import { R, V, pickc, randUnit, rr } from "./vfxcore";
import type { VfxCombat } from "./vfxcombat";
import { elementOf } from "./vfxpresets";

export type Fate = "ice" | "char" | "shock" | "toxic" | "acid" | "wither" | "light" | "arcane" | "stone";

export interface Look {
  /** What the body's own colours are multiplied by, and the glow added to them. */
  tint: [number, number, number];
  glow: number;
  power: number;
  /** Seconds until the change is complete. */
  turn: number;
  /** Seconds the remains stay. */
  stay: number;
  /** It doesn't fall over. */
  stands?: boolean;
}
export const LOOKS: Record<Fate, Look> = {
  ice: { tint: [0.3, 0.5, 0.62], glow: 0x5fa8d0, power: 0.5, turn: 0.22, stay: 0.75, stands: true },
  stone: { tint: [0.3, 0.3, 0.3], glow: 0x6a655c, power: 0.4, turn: 0.15, stay: 0.6, stands: true },
  char: { tint: [0.035, 0.03, 0.028], glow: 0xff3c04, power: 1, turn: 0.4, stay: 7 },
  shock: { tint: [0.14, 0.13, 0.14], glow: 0xb0d0ff, power: 1.3, turn: 0.5, stay: 3.2 },
  toxic: { tint: [0.3, 0.72, 0.2], glow: 0x2c8a10, power: 0.32, turn: 0.5, stay: 4.5 },
  acid: { tint: [0.55, 0.62, 0.18], glow: 0x7a9010, power: 0.4, turn: 0.4, stay: 1.9, stands: true },
  wither: { tint: [0.2, 0.18, 0.22], glow: 0x4c4452, power: 0.45, turn: 0.6, stay: 2 },
  light: { tint: [1, 1, 1], glow: 0xfff0b8, power: 1.5, turn: 0.6, stay: 1.1, stands: true },
  arcane: { tint: [0.5, 0.4, 0.6], glow: 0xc060ff, power: 1.4, turn: 0.35, stay: 0.4, stands: true },
};

const BRANDS: Record<string, Fate> = {
  FLAMING: "char", FOUL_FLAME: "char", FREEZING: "ice", ELECTROCUTION: "shock", VENOM: "toxic", ACID: "acid", DRAINING: "wither",
  PAIN: "wither", VAMPIRISM: "wither", REAPING: "wither", DISTORTION: "arcane",
};
const STAVES: Record<string, Fate> = { STAFF_FIRE: "char", STAFF_COLD: "ice", STAFF_AIR: "shock", STAFF_ALCHEMY: "toxic", STAFF_DEATH: "wither", STAFF_CONJURATION: "arcane" };
const ANY: Fate[] = ["ice", "char", "shock", "toxic", "acid", "wither", "arcane"];
/** Kinds of damage that are plain force, however they were caused. */
const FORCE = /^(melee|aux|headbutt|spines|frag|execution|demonic touch|constrict|gravity|finale|overload|explode)$/;

/** `kind` is what damageMonster was told: a sort of damage, then a colon and more about it. */
export function fateOf(m: Monster, kind: string, weapon: Item | undefined): Fate | undefined {
  if (hasStatus(m, "petrified")) return "stone";
  // Spirits, living flames and the like have nothing to burn or freeze.
  if (innards(m).glow) return undefined;
  const [what, more = ""] = kind.split(":");
  const brand = (b: string): Fate | undefined => {
    const n = b.replace(/^SP(WPN|MSL)_/, "");
    if (n === "CHAOS") return ANY[Math.floor(R() * ANY.length)];
    if (n === "HOLY_WRATH") return m.def.holiness.some((h) => h === "undead" || h === "demonic") ? "light" : undefined;
    if (n === "POISONED" || n === "CURARE") return "toxic";
    return BRANDS[n];
  };
  if (what === "missile") return brand(more);
  if (what === "melee") return weapon?.cls === "staff" ? STAVES[weapon.sub] : brand(weapon?.brand ?? "");
  if (FORCE.test(what)) return undefined;
  const flavour = what === "bolt" || what === "explosion" ? more : what;
  if (/MMISSILE/.test(flavour)) {
    // The flavour Crawl uses for anything without an element of its own.
    if (what === "bolt" || what === "explosion") return "arcane";
    if (/hail|ice/.test(more)) return "ice";
    if (/smit/.test(more)) return "light";
    return /mystic|radiat|sprite|magic|reaction|aura|apocalypse|shadow/.test(more) ? "arcane" : undefined;
  }
  if (/bog/i.test(flavour)) return "toxic";
  if (/agony|anguish/i.test(flavour)) return "wither";
  switch (elementOf(flavour.toUpperCase())) {
    case "fire": return "char";
    case "cold": return "ice";
    case "elec": return "shock";
    case "poison": return "toxic";
    case "acid": return "acid";
    case "neg": return "wither";
    case "holy": case "light": return "light";
    case "chaos": return ANY[Math.floor(R() * ANY.length)];
    case "magic": return /DESTR|DISINT|ENERGY|CRYSTALLISING|WARP|VIOLET|FORCE/i.test(flavour) ? "arcane" : undefined;
    default: return undefined;
  }
}

const chips = (cols: number[], shape: "chip" | "meat" | "bone" = "chip"): Innards => ({ cols, wet: false, hard: false, glow: false, shatters: true, chunks: [{ shape, cols }] });
const ICE = chips([0xb8e4ff, 0xe0f6ff, 0x86c0e8]), STONE = chips([0x8c8478, 0x6c665c, 0xa8a094]), COAL = chips([0x16120f, 0x241c16, 0x0c0a09]), ASH = chips([0x6a625a, 0x8a8278]);

/**
 * The particles of a death at c (relative to the floor). `violent` blows tear the body apart at once. Returns the seconds
 * after which the body comes to pieces, if it does.
 */
export function playFate(v: VfxCombat, m: Monster, fate: Fate, c: THREE.Vector3, dir: THREE.Vector3, top: number, violent: boolean, wait: number): number | undefined {
  const size = Math.max(0.5, Math.min(2.2, m.sizeScale())), n = (k: number) => Math.round(k * (0.5 + size * 0.5));
  // Where the body ends up once it has fallen.
  const far = 0.45 + Math.min(1, top * 0.4), rest = V(c.x + dir.x * far, 0.2, c.z + dir.z * far);
  const at = (t: number, f: () => void) => v.after(wait + t, f);
  const during = (from: number, to: number, every: number, f: (k: number) => void) => {
    for (let t = from; t < to; t += every) at(t + R() * every * 0.5, () => f((t - from) / (to - from)));
  };
  const over = (p: THREE.Vector3, r = 0.35) => p.clone().add(V(rr(-r, r) * size, 0, rr(-r, r) * size));
  const body = () => V(c.x + rr(-0.25, 0.25) * size, rr(0.1, top), c.z + rr(-0.25, 0.25) * size);
  const tear = (t: number, stuff: Innards, count: number, force: number) => at(t, () => {
    v.onBurst?.(m, dir, undefined);
    v.gore.gib(v.lift(c), dir, stuff, n(count), 0.09 + 0.06 * size, force);
  });
  switch (fate) {
    case "ice": {
      const t = violent ? 0.12 : 0.62;
      at(0, () => {
        v.spray(c, { cols: [0xe8f8ff, 0xa0e0ff], n: n(26), speed: [0.2, 0.9], life: [0.4, 0.9], size: [0.05, 0.1], drag: 2, spread: 0.3 * size });
        v.ring(V(c.x, 0.05, c.z), 0xc0ecff, 0.1, 1.1 * size, 0.5, 0.8);
        v.gore.stain(c.x, c.z, 1.1 + size * 0.5, 0xa8cfe0, 0.5);
      });
      during(0.05, t, 0.06, () => v.emit({ p: body(), v: V(0, -0.15, 0), life: 0.7, size: 0.22, size1: 0.5, colour: 0xd0f0ff, alpha: 0.22 }));
      tear(t, ICE, 34, 1.2);
      at(t, () => {
        v.flare(c, 0xd8f4ff, 1.5 * size, 0.2);
        v.light(c, 0x90d0ff, 5, 7, 0.3);
        v.spray(c, { cols: [0xffffff, 0xc8ecff, 0x90ccf4], n: n(60), speed: [1.5, 5], life: [0.3, 0.8], size: [0.03, 0.07], grav: 7, drag: 1 });
        v.spray(c, { cols: [0xd0ecff], n: n(12), speed: [0.4, 1.4], life: [0.8, 1.6], size: [0.35, 0.6], grow: 2, alpha: 0.25, drag: 1.6 });
      });
      return wait + t;
    }
    case "stone": {
      tear(0.35, STONE, 30, 0.9);
      at(0.35, () => v.spray(c, { cols: [0x8a8278, 0x6a645a], n: n(16), speed: [0.4, 1.4], life: [0.8, 1.5], size: [0.3, 0.5], grow: 2, norm: true, alpha: 0.5, drag: 1.5 }));
      return wait + 0.35;
    }
    case "char": {
      at(0, () => {
        v.spray(c, { cols: [0xff4a10, 0xff8a20, 0xffc040], n: n(40), speed: [0.4, 1.6], life: [0.4, 0.9], size: [0.14, 0.3], grow: 0.1, grav: -2.2, drag: 2, spread: 0.3 * size });
        v.light(c, 0xff7020, 6, 8, 0.7);
        v.gore.stain(c.x, c.z, 1.1 + size * 0.6, 0x0c0908, 0.6);
      });
      // Flames lick over the body, then it lies there glowing and smoking.
      const p = violent ? V(c.x, 0.1, c.z) : rest;
      during(0.05, 0.9, 0.04, () => v.emit({ p: violent ? over(p, 0.8) : body(), v: V(0, rr(0.5, 1.3), 0), life: rr(0.3, 0.6), size: rr(0.12, 0.24), size1: 0.02, colour: pickc([0xff5a18, 0xff9a30, 0xffd060]), grav: -0.8 }));
      during(0.3, 6.2, 0.13, (k) => v.emit({ p: over(p, violent ? 0.7 : 0.4), v: V(rr(-0.08, 0.08), rr(0.4, 0.75), rr(-0.08, 0.08)), life: rr(1.4, 2.4), size: rr(0.12, 0.22), size1: rr(0.5, 0.8), colour: pickc([0x4a4440, 0x5c5550, 0x6c645e]), alpha: 0.55 * (1 - k * 0.7) }, true));
      during(0.6, 4.5, 0.2, (k) => { if (R() > k) v.emit({ p: over(p, 0.4), v: V(rr(-0.2, 0.2), rr(0.5, 1.2), rr(-0.2, 0.2)), life: rr(0.7, 1.4), size: 0.035, size1: 0.008, colour: pickc([0xff7020, 0xffb040]) }); });
      if (violent) {
        tear(0.03, COAL, 26, 1.3);
        at(0.03, () => v.gore.spark(v.lift(c), V(0, 0.8, 0).add(dir), n(26), 1, [0xffe080, 0xffa030, 0xff5010], [1, 5]));
        return wait + 0.03;
      }
      // At last it falls to ash.
      at(6.3, () => {
        v.gore.gib(v.lift(rest), V(0, 0.1, 0), COAL, n(10), 0.07, 0.35);
        v.spray(rest, { cols: [0x5a524c, 0x3a3430], n: n(10), speed: [0.1, 0.5], life: [0.8, 1.4], size: [0.2, 0.35], grow: 1.8, norm: true, alpha: 0.45, drag: 1.5, flat: true });
      });
      return undefined;
    }
    case "shock": {
      at(0, () => { v.flare(c, 0xd0e4ff, 2 * size, 0.2); v.light(c, 0xb0d0ff, 8, 10, 0.55); });
      during(0, 0.6, 0.05, () => {
        const a = body();
        v.arc(a, R() < 0.5 ? body() : V(a.x + rr(-0.9, 0.9), 0.02, a.z + rr(-0.9, 0.9)), pickc([0xffffff, 0xb0d4ff, 0x90b0ff]), 0.09, 0.014, 0.16);
        v.emit({ p: body(), v: randUnit().multiplyScalar(2.4), life: 0.2, size: 0.05, size1: 0.01, colour: 0xe0f0ff, drag: 4 });
      });
      during(0.4, 2.8, 0.12, (k) => v.emit({ p: over(k < 0.15 ? c : rest), v: V(0, rr(0.4, 0.8), 0), life: rr(1, 1.8), size: 0.14, size1: 0.5, colour: pickc([0x5c5a60, 0x6c6a72]), alpha: 0.5 * (1 - k) }, true));
      during(0.8, 2.4, 0.4, () => v.arc(over(rest), over(rest), 0xa0c4ff, 0.08, 0.008, 0.1));
      at(0.2, () => v.gore.stain(c.x, c.z, 0.8 + size * 0.4, 0x141216, 0.4));
      if (violent) { tear(0.3, COAL, 18, 1.2); return wait + 0.3; }
      return undefined;
    }
    case "toxic": {
      at(0, () => v.spray(c, { cols: [0x60ff30, 0x90e050], n: n(20), speed: [0.3, 1], life: [0.6, 1.2], size: [0.06, 0.12], up: 0.4, drag: 1.5, alpha: 0.8, spread: 0.3 }));
      during(0.1, 4.2, 0.1, (k) => v.emit({ p: over(k < 0.15 ? c : rest, 0.5), v: V(rr(-0.15, 0.15), rr(0.12, 0.35), rr(-0.15, 0.15)), life: rr(1.4, 2.2), size: rr(0.2, 0.35), size1: rr(0.7, 1.1), colour: pickc([0x70b038, 0x8cc840, 0x508a28]), alpha: 0.3 * (1 - k * 0.6) }));
      during(0.7, 3.6, 0.22, () => v.emit({ p: over(rest).setY(0.15), v: V(0, rr(0.15, 0.35), 0), life: rr(0.4, 0.7), size: 0.04, size1: 0.11, colour: 0xa8f060, alpha: 0.8 }));
      at(0.6, () => v.gore.stain(rest.x, rest.z, 0.9 + size * 0.6, 0x2f5a14, 1.8));
      if (violent) {
        // Too much of it: the body swells until it bursts.
        tear(0.4, chips([0x5a8a2c, 0x3c6a1c, 0x86a848], "meat"), 20, 1.1);
        at(0.4, () => { v.gore.spurt(v.lift(c), V(0, 1, 0), n(40), [0x6aa030, 0x4a7a20, 0x90c850], [1, 4], 1); v.explosion("poison", c, 0x80d040, 0.7); });
        return wait + 0.4;
      }
      return undefined;
    }
    case "acid": {
      during(0, 1.5, 0.045, (k) => {
        const h = top * (1 - k);
        v.emit({ p: V(c.x + rr(-0.3, 0.3) * size, rr(0.05, Math.max(0.15, h)), c.z + rr(-0.3, 0.3) * size), v: V(rr(-0.1, 0.1), rr(0.6, 1.1), rr(-0.1, 0.1)), life: rr(0.9, 1.5), size: rr(0.15, 0.28), size1: rr(0.6, 0.9), colour: pickc([0xd8e0c0, 0xe8ecd8, 0xb8c890]), alpha: 0.32 }, true);
        v.emit({ p: V(c.x + rr(-0.3, 0.3) * size, Math.max(0.1, h * R()), c.z + rr(-0.3, 0.3) * size), v: V(rr(-0.5, 0.5), rr(0.2, 0.9), rr(-0.5, 0.5)), life: 0.5, size: 0.06, size1: 0.03, colour: pickc([0xd0ff30, 0xa0e000]), grav: 5 });
      });
      at(0.15, () => v.gore.stain(c.x, c.z, 1.1 + size * 0.8, 0x6f7a14, 1.3));
      at(0.7, () => { for (let i = 0; i < 3; i++) v.gore.stain(c.x + rr(-0.8, 0.8), c.z + rr(-0.8, 0.8), rr(0.3, 0.7), 0x86961c, 0.8); });
      // The pool goes on fizzing. Only the bones resist a little longer.
      during(1.4, 4, 0.12, (k) => v.emit({ p: V(c.x + rr(-0.6, 0.6) * size, 0.05, c.z + rr(-0.6, 0.6) * size), v: V(0, rr(0.3, 0.6), 0), life: rr(0.7, 1.2), size: 0.1, size1: 0.45, colour: 0xd8e0c0, alpha: 0.25 * (1 - k) }, true));
      const real = innards(m);
      at(1.1, () => v.gore.gib(v.lift(V(c.x, 0.25, c.z)), V(0, 0.1, 0), real.chunks.some((x) => x.shape === "bone") ? chips([0xb8b070, 0x98904c], "bone") : chips([0x8a8c40, 0x6c6e2c]), n(6), 0.08, 0.3));
      return undefined;
    }
    case "wither": {
      at(0, () => {
        v.implode(c, [0x9030c0, 0x6018a0, 0xd060ff], n(26), 1.1 * size, 0.45, 0.07);
        v.light(c, 0x8020c0, 4, 7, 0.6);
      });
      during(0.1, 1.7, 0.05, (k) => v.emit({ p: k < 0.3 ? body() : over(rest, 0.5), v: V(rr(-0.3, 0.3), rr(0.05, 0.4), rr(-0.3, 0.3)), life: rr(0.8, 1.5), size: rr(0.05, 0.12), size1: 0.2, colour: pickc([0x4a4450, 0x2c2430, 0x6a6470]), alpha: 0.5 }, true));
      // What was alive in it leaves.
      for (let i = 0; i < 24; i++) at(0.35 + i * 0.03, () => v.emit({ p: V(c.x + Math.sin(i * 0.6) * 0.16, c.y + i * 0.07, c.z + Math.cos(i * 0.6) * 0.16), v: V(0, 0.35, 0), life: 0.7, size: 0.16, size1: 0.03, colour: pickc([0xc8b0ff, 0x9060e0]), alpha: 0.7 }));
      at(1.55, () => v.gore.gib(v.lift(rest), V(0, 0.1, 0), ASH, n(12), 0.06, 0.4));
      at(0.8, () => v.gore.stain(rest.x, rest.z, 0.8 + size * 0.5, 0x2a262c, 0.9));
      if (violent) { tear(0.35, ASH, 24, 0.9); return wait + 0.35; }
      return undefined;
    }
    case "light": {
      at(0, () => { v.pillar(V(c.x, 0.02, c.z), 0xfff0a0, 0.35 * size, top + 1.4, 0.9, 0.7); v.light(c, 0xffe8a0, 8, 10, 0.9); });
      during(0, 1, 0.025, (k) => v.emit({ p: V(c.x + rr(-0.3, 0.3) * size, top * (1 - k) * R() + top * k, c.z + rr(-0.3, 0.3) * size), v: V(rr(-0.15, 0.15), rr(0.6, 1.6), rr(-0.15, 0.15)), life: rr(0.6, 1.2), size: rr(0.04, 0.09), size1: 0.01, colour: pickc([0xfff0a0, 0xffffff, 0xffd040]) }));
      at(0.9, () => { v.flare(c, 0xfff4d0, 2.2 * size, 0.3); v.ring(V(c.x, 0.05, c.z), 0xfff0a0, 0.1, 1.6 * size, 0.5); });
      return undefined;
    }
    case "arcane": {
      at(0, () => v.implode(c, [0xff60ff, 0xb080ff, 0xffffff], n(30), 1 * size, 0.33, 0.06));
      during(0, 0.35, 0.03, () => v.arc(body(), body(), pickc([0xff80ff, 0xc0a0ff]), 0.07, 0.01, 0.12));
      at(0.36, () => {
        v.onBurst?.(m, V(0, 0, 0), undefined, true);
        v.sphere(c, 0xd890ff, 0.9 * size, 0.25, 0.5);
        v.flare(c, 0xf0c0ff, 2.2 * size, 0.25);
        v.light(c, 0xc060ff, 7, 9, 0.4);
        v.ring(c, 0xe0a0ff, 0.1, 1.4 * size, 0.4, 0.9, false);
        v.spray(c, { cols: [0xff60ff, 0xb080ff, 0xffc0ff, 0xffffff], n: n(110), speed: [0.4, 3.2], life: [0.5, 1.5], size: [0.04, 0.1], drag: 2.2, spread: 0.3 * size, grav: -0.3 });
        v.gore.stain(c.x, c.z, 0.9 + size * 0.4, 0x241030, 0.3);
      });
      return wait + 0.36;
    }
  }
}
