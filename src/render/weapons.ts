// Weapon models, shared by the first-person view, items on the floor and the monsters that wield (or are) them.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DATA } from "../data";
import type { Item } from "../game/items";
import { type ArmsMats, OTHERWORLDLY, STAFF_LIGHT, axe, gauntlet, haft as haftOf, hilt, mace, pole as poleHead, sword as swordModel, swordOf, wizardStaff } from "./arms";
import { BowRig } from "./bowrig";
import { SlingRig } from "./slingrig";
import { surface } from "./surface";
import { type Design, type Mats, adorn, designOf, forgeHead } from "./legends";
import { BRAND_COLOUR } from "./vfx";

export type Pose = { pos: [number, number, number]; rot: [number, number, number] };

/** A held weapon in its own space: the way it points, the side that cuts, and its length from the hand. */
export interface Blade { axis: THREE.Vector3; edge: THREE.Vector3; len: number }

/** How a weapon is held, for those who hold it in another hand than yours. */
export interface Hold {
  item?: Item; pose: Pose; blade: Blade; thrust: boolean;
  /** The side that cuts in `bareWeapon`, where it points along -z. */
  edge: THREE.Vector3;
  ranged?: boolean;
  /** How far up the shaft the other hand goes. */
  both?: number;
  /** A shield: what `pose` says is for the left hand. */
  left?: boolean;
}
/** Where your hands are when nothing else is said. */
export const READY: Pose = { pos: [0.32, -0.3, -0.55], rot: [0.15, 0.2, -0.45] };

/** Holy weapons: their blade is nothing but white light. */
export function radiant(w: Item | undefined): boolean {
  if (w?.cls !== "weapon") return false;
  return w.brand && w.brand !== "SPWPN_NORMAL" ? w.brand === "SPWPN_HOLY_WRATH" : ["WPN_EUDEMON_BLADE", "WPN_SACRED_SCOURGE", "WPN_TRISHULA"].includes(w.sub);
}

let haloTex: THREE.CanvasTexture | undefined;
/** A soft white glow all along the parts made of light. */
function addHalo(g: THREE.Object3D, light: THREE.Material): void {
  if (typeof document === "undefined") return;
  if (!haloTex) {
    const c = document.createElement("canvas"), x = c.getContext("2d")!;
    c.width = c.height = 64;
    const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,252,240,0.4)");
    r.addColorStop(1, "rgba(255,248,225,0)");
    x.fillStyle = r;
    x.fillRect(0, 0, 64, 64);
    haloTex = new THREE.CanvasTexture(c);
  }
  const mat = new THREE.SpriteMaterial({ map: haloTex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), parts: THREE.Mesh[] = [];
  g.traverse((o) => { if (o instanceof THREE.Mesh && o.material === light) parts.push(o); });
  for (const o of parts) {
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox!, size = b.getSize(new THREE.Vector3()), axis = size.z >= size.x && size.z >= size.y ? "z" : size.x >= size.y ? "x" : "y", long = size[axis];
    // Spikes and the like are within the glow of what they sit on.
    if (long < 0.07) continue;
    const n = Math.max(1, Math.round(long / 0.07));
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(mat);
      b.getCenter(s.position);
      s.position[axis] = b.min[axis] + (long * (i + 0.5)) / n;
      s.scale.setScalar(Math.max(0.24, (long / n) * 2));
      // It takes up no room when a weapon is laid down.
      Object.assign(s, { boundingBox: new THREE.Box3() });
      o.add(s);
    }
  }
}

/** Builds a held weapon (or an empty hand) for the right hand. `both`: whether the left hand is free to help with a bow, polearm or staff; left out if nobody sees it in your hands. */
export function weaponModel(w: Item | undefined, both?: boolean): {
  g: THREE.Group; metal: THREE.MeshStandardMaterial; glowMeshes: THREE.Mesh[]; glowCol: number; glowBase: number;
  brand: string; plus: number; pose: Pose; thrust: boolean; blade: Blade; edge: THREE.Vector3;
  /** Artefacts: how it looks, and its floating parts (see `animateWeapon`). */
  design?: Design; live: THREE.Object3D[];
  /** A bow in both hands, or a sling in yours. */
  bow?: BowRig | SlingRig;
} {
  const ctx: Ranged = { pose: READY, both };
  const blade: Blade = { axis: new THREE.Vector3(0, 0, -1), edge: new THREE.Vector3(0, 1, 0), len: 0.08 };
  const bareEdge = blade.edge.clone();
  const aim = (part: THREE.Object3D, len: number, twist?: THREE.Object3D) => {
    if (twist) bareEdge.set(1, 0, 0); else bareEdge.copy(blade.edge);
    blade.len = len;
    blade.axis.applyQuaternion(part.quaternion);
    // Swords cut with the flat axis of the blade, axes with the side their head is on.
    if (twist) blade.edge.set(1, 0, 0).applyQuaternion(twist.quaternion);
    blade.edge.applyQuaternion(part.quaternion);
  };
  const D = designOf(w), live: THREE.Object3D[] = [];
  const g = new THREE.Group();
  let lead: THREE.Group | undefined;
  const alien = D ? undefined : OTHERWORLDLY[w?.sub ?? ""];
  // Dull things are wood or leather; what has light in it stays plain.
  const M = (color: number, metalness: number, roughness: number) => {
    const m = new THREE.MeshStandardMaterial({ color, metalness, roughness }), kind = metalness ? "metal" : roughness === 0.9 ? "leather" : roughness === 0.75 ? "wood" : undefined;
    return kind ? surface(m, kind, { loose: true, scale: 1.8, along: true }) : m;
  };
  const holy = radiant(w), metal = holy ? M(0xffffff, 0, 1) : M(D?.metal ?? alien?.metal ?? 0x8e94a2, D ? 0.65 : 0.85, 0.27);
  const wood = M(D?.haft ?? alien?.haft ?? 0x4c3626, 0, 0.75);
  // Brands glow in their element's colour; positive enchantment glows a cool blue that
  // brightens with each plus; artefacts get a golden sheen.
  const brand = w?.brand && w.brand !== "SPWPN_NORMAL" ? w.brand : "";
  const plus = w?.cls === "weapon" ? Math.max(0, w.plus) : 0;
  const glowCol = holy ? 0xffffff : D ? D.glow : brand ? BRAND_COLOUR[brand] ?? 0x8040c0 : plus > 0 ? 0x5078d0 : w?.art ? 0xc09030 : 0;
  const glowBase = holy ? 3 : D ? 0.14 + plus * 0.01 : brand ? 0.3 + plus * 0.03 : plus > 0 ? Math.min(0.4, 0.08 + plus * 0.04) : w?.art ? 0.2 : 0;
  if (glowCol) metal.emissive = new THREE.Color(glowCol);
  if (holy) metal.emissiveIntensity = glowBase;
  const fine: Mats | undefined = D && {
    metal, wood, glow: new THREE.MeshStandardMaterial({ color: D.glow, emissive: new THREE.Color(D.glow), emissiveIntensity: 1.1, roughness: 0.3 }),
    dark: new THREE.MeshStandardMaterial({ color: new THREE.Color(D.metal).multiplyScalar(0.35), metalness: 0.7, roughness: 0.4 }),
  };
  // Enchantment shows in the engravings first.
  const lit = holy ? 0xffe8a0 : glowCol || alien?.light;
  const inlay = fine ? fine.glow : M(lit || 0x4a4e5a, lit ? 0 : 0.8, 0.45);
  if (!D && lit) { inlay.emissive = new THREE.Color(lit); inlay.emissiveIntensity = holy ? 1.6 : glowCol ? 0.5 + glowBase * 1.6 : 0.8; }
  const arms: ArmsMats = { metal, wood, inlay, dark: fine?.dark ?? M(0x4a4c56, 0.8, 0.42), trim: D ? (holy ? M(D.metal, 0.65, 0.27) : metal) : M(alien?.trim ?? 0xb08a48, 0.85, 0.35), leather: M(D ? new THREE.Color(D.haft).multiplyScalar(0.7).getHex() : alien ? alien.haft : 0x2c201a, 0, 0.9) };
  if (!lit) arms.engraved = arms.trim;
  if (holy) arms.light = metal;
  const hand = gauntlet();
  g.add(hand);
  const sk = w?.cls === "weapon" ? DATA.items.weapons[w.sub]?.skill : w?.cls === "staff" ? "SK_STAVES" : undefined;
  const thrust = w?.cls === "weapon" && (DATA.items.weapons[w.sub]?.damType ?? "").startsWith("DAMV_PIERCING");
  const name = w?.title === "hammer" ? "WPN_HAMMER" : w?.sub ?? "";
  if (!w) {
    hand.scale.setScalar(1.3);
    hand.rotation.x = Math.PI / 2;
  } else if (sk === "SK_RANGED_WEAPONS") {
    hand.rotation.x = Math.PI / 2;
    buildRanged(g, name, arms, ctx);
    lead = ctx.lead;
    if (D && fine) {
      const bow = /BOW/.test(name) && !/CROSSBOW/.test(name), outer = new THREE.Group(), deco = new THREE.Group();
      // Ornaments run up a bow's limb, or along the stock.
      if (bow) { deco.rotation.x = Math.PI / 2; deco.position.z = -0.05; }
      outer.add(deco);
      g.add(outer);
      adorn(deco, fine, D, bow ? { neck: 0.085, mid: 0.02, len: 0.5, wide: 0.12 } : /SLING/.test(name) ? { neck: 0.02, mid: 0.05, len: 0.1, wide: 0.05 } : { neck: 0.2, mid: 0.25, len: 0.3, wide: 0.12 }, "y", live);
    }
  } else if (sk === "SK_STAVES" || sk === "SK_POLEARMS") {
    // Built along -Z from the grip, then tilted, so every part sits on the shaft.
    const pole = new THREE.Group();
    // Spears are held overhand at the shoulder: the thumb towards the butt, which is out of sight behind you.
    const spear = thrust && sk === "SK_POLEARMS";
    const L = 0.8, back = spear && both !== undefined ? 0.6 : 0.12;
    if (name !== "WPN_LAJATANG" && name !== "WPN_QUARTERSTAFF") haftOf(pole, arms, L, back, 0.019);
    else {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.02, L + back, 8).rotateX(Math.PI / 2), wood);
      shaft.position.z = (back - L) / 2;
      pole.add(shaft);
    }
    // Heads with one cutting side are built with it up, and held with it down.
    const head = new THREE.Group(), cuts = D ? D.head === "glaive" || D.head === "scythe" : /HALBERD|GLAIVE|BARDICHE|SCYTHE/.test(name);
    if (cuts) { head.rotation.z = Math.PI; blade.edge.set(0, -1, 0); }
    pole.add(head);
    if (D && fine) adorn(head, fine, D, forgeHead("pole", head, fine, D, L, 0.3), D.head === "glaive" || D.head === "scythe" ? "x" : "y", live);
    else if (w.cls === "staff") {
      const c = STAFF_LIGHT[name] ?? 0xa060ff, light = M(c, 0, 0.2);
      light.emissive = new THREE.Color(c);
      light.emissiveIntensity = 0.9;
      wizardStaff(pole, arms, L, light, live);
    } else poleHead(head, arms, name, L, back);
    if (spear) ctx.pose = { pos: [0.29, -0.1, -0.34], rot: [-0.1, 0.3, 0] };
    else pole.rotation.set(0.3, -0.02, 0.3);
    aim(pole, 1.15);
    // Overhand: the back of the hand on top, the wrist on the outer side and the thumb towards the butt.
    const grip = (thumbBack: boolean, roll: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, thumbBack ? Math.PI : 0, roll, "YXZ"));
    hand.quaternion.copy(pole.quaternion).multiply(grip(true, spear ? 1.1 : 1.45));
    hand.userData.elbow = [0.5, -0.5, 0.1];
    pole.position.set(0, spear ? 0 : 0.02, 0);
    g.add(pole);
    if (both) {
      const left = gauntlet();
      left.userData.left = true;
      left.quaternion.copy(spear ? grip(true, 2.3) : grip(false, -2.4));
      left.position.z = spear ? -0.19 : -0.26;
      const mirror = new THREE.Group();
      mirror.scale.x = -1;
      mirror.add(left);
      lead = new THREE.Group();
      lead.position.copy(pole.position);
      lead.quaternion.copy(pole.quaternion);
      lead.add(mirror);
      g.add(lead);
    }
  } else if (sk === "SK_AXES" || sk === "SK_MACES_FLAILS") {
    const haft = new THREE.Group();
    const long = /BATTLEAXE|EXECUTIONERS|GREAT_MACE|GIANT/.test(name), L = long ? 0.58 : 0.5;
    haftOf(haft, arms, L, 0.1, 0.019);
    if (D && fine) adorn(haft, fine, D, forgeHead(sk === "SK_AXES" ? "axe" : "mace", haft, fine, D, L, 0), "x", live);
    else (sk === "SK_AXES" ? axe : mace)(haft, arms, name, L);
    haft.rotation.set(0.7, 0, 0.15);
    if (sk === "SK_AXES") blade.edge.set(0, -1, 0);
    aim(haft, L + 0.08);
    hand.quaternion.copy(haft.quaternion);
    g.add(haft);
  } else {
    // blades
    const long = sk === "SK_LONG_BLADES";
    const len = D ? (long ? 0.5 : 0.3) : swordOf(name).L - 0.05;
    // Built along -Z from pommel to tip (grip in the hand, guard, blade), then tilted up as one piece.
    const sword = new THREE.Group();
    // Held with the cutting edge facing forward, away from you (the angle at which the blade, seen
    // from the camera, is closest to edge-on), so the forward chop leads with the edge.
    const edge = new THREE.Group();
    // Artefacts show more of their flat, where the beauty is.
    edge.rotation.z = D ? -0.1 : -0.22;
    edge.userData.edgeTwist = true;
    sword.add(edge);
    if (D && fine) {
      hilt(edge, arms, long ? "cross" : "short", /GREAT|TRIPLE|DOUBLE/.test(name));
      adorn(edge, fine, D, forgeHead("sword", edge, fine, D, 0.07, len + 0.07), "y", live);
    } else swordModel(edge, arms, name);
    sword.rotation.x = 1.0;
    aim(sword, len + 0.14, edge);
    hand.quaternion.copy(sword.quaternion);
    g.add(sword);
  }
  const glowMeshes: THREE.Mesh[] = [];
  g.traverse((o) => { if (o instanceof THREE.Mesh && (o.material === metal || ((D || glowCol) && o.material === inlay && !o.userData.detached))) glowMeshes.push(o); });
  if (D?.size) for (const ch of g.children) if (ch !== hand && ch !== lead) ch.scale.setScalar(D.size);
  g.position.set(0.26, -0.25, -0.5);
  if (holy) addHalo(g, metal);
  const pose = ctx.pose;
  return { g, metal, glowMeshes, glowCol, glowBase, brand, plus, pose, thrust, blade, edge: bareEdge, design: D, live, bow: ctx.bow };
}

/** Turns an artefact's floating parts and lets its fire flicker. */
export function animateWeapon(live: THREE.Object3D[], time: number): void {
  for (const o of live) {
    if (o.userData.turn) o.rotation.z = time * o.userData.turn;
    if (o.userData.flicker) o.children.forEach((c, i) => c.scale.set(1, 0.75 + 0.45 * Math.abs(Math.sin(time * (7 + i) + i * 2)), 1));
  }
}

/** What building a launcher needs and leaves. `lead`: the left hand. */
interface Ranged { pose: Pose; both?: boolean; bow?: BowRig | SlingRig; lead?: THREE.Group }

/** First-person launchers: an upright bow with a nocked arrow, crossbows, a sling or a hand cannon. */
function buildRanged(g: THREE.Group, name: string, m: ArmsMats, ctx: Ranged): void {
  const { wood, metal, leather, trim, dark, inlay } = m;
  const tube = (pts: [number, number, number][], r: number, mat: THREE.Material) =>
    new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 24, r, 6), mat);
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 5), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(m);
    return m;
  };
  const stringMat = new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.9 });
  const fletch = new THREE.MeshStandardMaterial({ color: 0xc03020, roughness: 0.8, side: THREE.DoubleSide });
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // A projectile resting on the weapon, pointing forward (-z); hidden briefly after each shot.
  const ammo = (z0: number, z1: number, y: number, bolt: boolean, feathers = 0.05) => {
    const a = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, z0 - z1, 5).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a6a40 }));
    shaft.position.set(0, y, (z0 + z1) / 2);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 5).rotateX(-Math.PI / 2), metal);
    head.position.set(0, y, z1 - 0.02);
    a.add(shaft, head);
    for (const rz of [0, Math.PI / 2]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(bolt ? 0.02 : 0.03, 0.07), fletch);
      f.rotation.set(Math.PI / 2, 0, rz, "ZYX");
      f.position.set(0, y, z0 - feathers);
      a.add(f);
    }
    a.userData.ammo = true;
    g.add(a);
  };
  if (/BOW/.test(name) && !/CROSSBOW/.test(name)) {
    // Held upright in the bow hand: limbs curve away from the archer and the string sits at the tips.
    const h = name === "WPN_LONGBOW" ? 0.46 : name === "WPN_ORCBOW" ? 0.38 : 0.34;
    const tipZ = 0.07, belly = -0.05;
    const limb: [number, number, number][] = [
      [0, h, tipZ], [0, h * 0.82, tipZ - 0.06], [0, h * 0.45, belly - 0.005], [0, 0, belly],
      [0, -h * 0.45, belly - 0.005], [0, -h * 0.82, tipZ - 0.06], [0, -h, tipZ],
    ];
    g.add(tube(limb, name === "WPN_ORCBOW" ? 0.016 : 0.012, wood));
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.1, 8), leather);
    grip.position.set(0, 0, belly);
    g.add(grip);
    const orc = name === "WPN_ORCBOW";
    for (const s of [1, -1]) {
      // Horn tips, a thicker and reinforced belly, and bindings where the limbs meet the grip.
      g.add(tube([[0, s * h * 0.93, tipZ - 0.022], [0, s * h, tipZ], [0, s * (h + 0.025), tipZ - 0.012], [0, s * (h + 0.034), tipZ - 0.035]], 0.0095, orc ? dark : trim));
      g.add(tube([[0, s * 0.05, belly - 0.002], [0, s * h * 0.3, belly - 0.006], [0, s * h * 0.62, belly + 0.018]], orc ? 0.021 : 0.0165, wood));
      for (const k of [0.17, 0.4, 0.66]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(orc ? 0.023 : 0.019, orc ? 0.023 : 0.019, 0.018, 8), k === 0.4 ? inlay : leather);
        b.position.set(0, s * h * k, belly + (k > 0.5 ? 0.022 : -0.005));
        g.add(b);
      }
      if (orc) for (const k of [0.3, 0.52]) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.06, 5).rotateX(-Math.PI / 2), metal);
        c.position.set(0, s * h * k, belly - 0.035);
        g.add(c);
      }
    }
    if (ctx.both) {
      const hand = g.children[0], bow = new THREE.Group();
      bow.add(...g.children.slice(1));
      g.add(bow);
      const rest = 0.05, size = 1.1;
      ammo(0.012, -0.6, 0, false, 0.115);
      const arrow = g.children[g.children.length - 1];
      // The arrow lies on the knuckle of the hand that holds the bow.
      const left = gauntlet();
      left.userData.left = true;
      left.rotation.x = Math.PI / 2;
      const mirror = ctx.lead = new THREE.Group();
      mirror.position.set(0, -0.015, belly);
      mirror.scale.set(-size, size, size);
      mirror.add(left);
      g.add(mirror);
      hand.scale.setScalar(size * 0.95);
      ctx.bow = new BowRig(bow, arrow, hand, { h, tipZ, belly, pull: 0.32 + h * 0.15, rest }, stringMat);
      g.scale.setScalar(0.66);
      ctx.pose = { pos: [0.15, -0.15, -0.72], rot: [0.04, 0.38, -0.3] };
      return;
    }
    rod(V(0, h, tipZ), V(0, -h, tipZ), 0.0025, stringMat);
    ammo(tipZ + 0.005, -0.55, 0.012, false);
    // Smaller and further out than melee weapons so the whole bow stays in view; the hand wraps the grip.
    g.scale.setScalar(0.62);
    const hand = g.children[0];
    hand.position.set(0, 0, belly);
    hand.scale.setScalar(0.75);
    ctx.pose = { pos: [0.24, -0.15, -0.62], rot: [0.02, 0.3, -0.16] };
  } else if (/CROSSBOW|ARBALEST/.test(name)) {
    const big = name !== "WPN_HAND_CROSSBOW";
    const len = big ? 0.55 : 0.35, w = big ? 0.24 : 0.16;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, len), wood);
    stock.position.set(0, 0, -len / 2 + 0.08);
    g.add(stock);
    const front = -len + 0.1;
    const prod = tube([[-w, 0.02, front + 0.07], [-w * 0.55, 0.02, front - 0.005], [0, 0.02, front - 0.02], [w * 0.55, 0.02, front - 0.005], [w, 0.02, front + 0.07]], 0.011, metal);
    g.add(prod);
    const latch = V(0, 0.03, front + 0.22);
    rod(V(-w, 0.02, front + 0.07), latch, 0.0025, stringMat);
    rod(V(w, 0.02, front + 0.07), latch, 0.0025, stringMat);
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => { const q = new THREE.Mesh(geo, mat); q.position.set(x, y, z); g.add(q); };
    // A butt, a rail for the bolt, plates on the sides, a stirrup, and bindings around the prod.
    part(new THREE.BoxGeometry(0.05, 0.085, 0.11), wood, 0, -0.016, 0.1);
    part(new THREE.BoxGeometry(0.053, 0.09, 0.012), dark, 0, -0.016, 0.158);
    part(new THREE.BoxGeometry(0.02, 0.01, len * 0.75), dark, 0, 0.028, front + len * 0.37);
    for (const s of [-1, 1]) {
      part(new THREE.BoxGeometry(0.006, 0.03, len * 0.4), trim, s * 0.024, 0, front + len * 0.42);
      part(new THREE.BoxGeometry(0.004, 0.006, len * 0.34), inlay, s * 0.0275, 0, front + len * 0.42);
      part(new THREE.SphereGeometry(0.014, 7, 5), trim, s * w, 0.02, front + 0.07);
      part(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 8).rotateZ(Math.PI / 2), leather, s * w * 0.5, 0.02, front - 0.004);
    }
    part(new THREE.BoxGeometry(0.06, 0.05, 0.035), dark, 0, 0.008, front - 0.005);
    if (big) part(new THREE.TorusGeometry(0.034, 0.006, 5, 14).rotateX(Math.PI / 2), dark, 0, 0, front - 0.05);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.02), metal);
    trigger.position.set(0, -0.045, 0.0);
    g.add(trigger);
    const shots = name === "WPN_TRIPLE_CROSSBOW" ? [-0.03, 0, 0.03] : [0];
    for (const x of shots) {
      const before = g.children.length;
      ammo(front + 0.22, front - 0.04, 0.04, true);
      g.children.slice(before).forEach((c) => { c.position.x += x; });
    }
    g.children[0].position.set(0, -0.055, 0.03);
    ctx.pose = { pos: [0.22, -0.26, -0.42], rot: [0.06, 0.05, 0] };
  } else if (/CANNON/.test(name)) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.42, 10, 1, true).rotateX(Math.PI / 2), metal);
    barrel.position.set(0, 0.04, -0.24);
    (barrel.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.03, 10), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    bore.position.set(0, 0.04, -0.44);
    bore.rotation.y = Math.PI;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.008, 6, 14), metal);
    ring.position.set(0, 0.04, -0.44);
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.14), wood);
    butt.position.set(0, 0.0, 0.03);
    g.add(barrel, bore, ring, butt);
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0) => { const q = new THREE.Mesh(geo, mat); q.position.set(x, y, z); q.rotation.x = rx; g.add(q); };
    // Hoops around the barrel, the wooden bed under it, and the lock with its smouldering match.
    for (const z of [-0.06, -0.18, -0.32]) part(new THREE.CylinderGeometry(0.046, 0.046, 0.022, 12).rotateX(Math.PI / 2), z === -0.18 ? inlay : trim, 0, 0.04, z);
    part(new THREE.SphereGeometry(0.043, 10, 8), dark, 0, 0.04, -0.03);
    part(new THREE.BoxGeometry(0.046, 0.04, 0.32), wood, 0, 0.0, -0.17);
    part(new THREE.BoxGeometry(0.014, 0.05, 0.016), dark, 0.03, 0.085, -0.035, -0.5);
    part(new THREE.SphereGeometry(0.008, 6, 5), new THREE.MeshStandardMaterial({ color: 0xff8030, emissive: 0xff5010, emissiveIntensity: 1.2 }), 0.03, 0.11, -0.048);
    g.children[0].position.set(0, -0.06, 0.02);
    // Where the shot comes out, and where the powder is lit.
    const spot = (what: string, x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.name = what; o.position.set(x, y, z); g.add(o); };
    spot("muzzle", 0, 0.04, -0.47);
    spot("pan", 0.035, 0.1, -0.05);
    ctx.pose = { pos: [0.22, -0.26, -0.42], rot: [0.05, 0.05, 0] };
  } else if (ctx.both !== undefined) {
    // Sling in your own hand: it swings on its cords, and is whipped round to shoot (see slingrig.ts).
    ctx.bow = new SlingRig(g, g.children[0], leather, metal);
    ctx.pose = { pos: [0.28, -0.12, -0.5], rot: [0.1, 0.1, -0.1] };
  } else {
    // Sling in others' hands: two cords hanging straight down from the hand to a pouch holding a bullet. Others whirl it
    // round the hand (see fighter.ts), so it is kept apart.
    const sling = new THREE.Group(), pouch = V(0, -0.22, 0);
    sling.name = "sling";
    sling.add(tube([[-0.012, 0, 0], [-0.02, -0.1, -0.008], [pouch.x - 0.02, pouch.y, pouch.z]], 0.003, leather));
    sling.add(tube([[0.012, 0, 0], [0.024, -0.1, 0.006], [pouch.x + 0.02, pouch.y, pouch.z]], 0.003, leather));
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), leather);
    cup.position.copy(pouch);
    const bullet = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), metal);
    bullet.position.copy(pouch).add(V(0, 0.005, 0));
    bullet.name = "bullet";
    sling.add(cup, bullet);
    g.add(sling);
    ctx.pose = { pos: [0.28, -0.12, -0.5], rot: [0.1, 0.1, -0.1] };
  }
}


/** The weapon without the hand, untilted: grip at the origin, pointing along -Z. */
export function bareWeapon(item: Item): THREE.Group {
  const m = weaponModel(item);
  const g = m.g;
  g.remove(g.children[0]);
  g.position.set(0, 0, 0);
  // Melee models are tilted up as one piece to be held; here they lie along their length.
  for (const c of g.children) if (c instanceof THREE.Group && !c.userData.ammo) c.rotation.set(0, 0, 0);
  for (const c of g.children) if (c.userData.ammo) c.visible = true;
  g.traverse((c) => { if (c.userData.edgeTwist) c.rotation.set(0, 0, 0); });
  if (m.glowCol) m.metal.emissiveIntensity = 0.4 + m.glowBase;
  // A sling's cords swing, so it isn't melted.
  const out = m.live.length || g.getObjectByName("sling") ? g : melt(g);
  if (out !== g && radiant(item)) addHalo(out, m.metal);
  const sk = item.cls === "weapon" ? DATA.items.weapons[item.sub]?.skill : "";
  out.userData.hold = { item, pose: m.pose, blade: m.blade, thrust: m.thrust, edge: m.edge, ranged: sk === "SK_RANGED_WEAPONS", both: sk === "SK_POLEARMS" || sk === "SK_STAVES" || item.cls === "staff" ? (m.thrust ? 0.19 : 0.26) : undefined } satisfies Hold;
  return out;
}

/** One mesh per material: monsters and floors have many weapons, and these don't move by themselves. */
function melt(g: THREE.Group): THREE.Group {
  g.updateMatrixWorld(true);
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : (o.geometry as THREE.BufferGeometry).clone();
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
    geo.applyMatrix4(o.matrixWorld);
    const mat = o.material as THREE.Material;
    if (!by.has(mat)) by.set(mat, []);
    by.get(mat)!.push(geo);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of by) out.add(new THREE.Mesh(mergeGeometries(geos), mat));
  return out;
}

/**
 * A dropped weapon: the same model you hold in first person, without the hand, untilted and
 * laid flat on the floor (resting on its lowest point, centred on the square).
 */
export function floorWeapon(item: Item): THREE.Object3D {
  const g = bareWeapon(item);
  const holder = new THREE.Group();
  holder.add(g);
  holder.scale.setScalar(1.25);
  // Lay it on its widest side so tall parts (axe blades, bow limbs) rest flat.
  let box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > size.x) g.rotation.z = Math.PI / 2;
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  const outer = new THREE.Group();
  holder.position.set(-c.x, -box.min.y + 0.01, -c.z);
  outer.add(holder);
  return outer;
}
