// The pieces of puzzles, scenes and mysteries (game/setpieces.ts), as small models that move with their state. Built
// from plain shapes in flat colours, like the rest of the scenery. A piece on a wall stands with its back to the wall's
// face at z = 0, facing +z into the room; one on the floor stands at the middle of its cell.
import * as THREE from "three";
import { TILE, WALL_HEIGHT } from "../constants";
import { F, isSolid } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import type { Piece } from "../game/setpieces";
import { WALLED, beam } from "../game/setpieces";
import { CONSTELLATIONS } from "../game/mysteries";
import type { Item } from "../game/items";
import { decorMaterial } from "./decor";
import { itemMesh } from "./itemmodels";
import { buildProp } from "./props";
import { SEEN, type Build, OLD_BONE, type PieceCtx, STONE, DARK, WOOD, IRON, BRASS, BONE, CLOTH, DARK_BONE, HOLLOW, RUST, LEATHER, RAG, UP, V, along, arrow, ball, box, cyl, drawing, geo, glow, glowMat, longBone, mat, mesh, rag, torus, tube } from "./piecekit";
export type { PieceCtx } from "./piecekit";
import { MODELS as MECHANISMS } from "./pieces/mechanisms";
import { MODELS as FIGURES } from "./pieces/figures";
import { MODELS as PLACES } from "./pieces/places";
import { MODELS as SCENES } from "./pieces/scenes";

export { SEEN } from "./piecekit";

export interface PieceView {
  group: THREE.Group;
  update(time: number, dt: number): void;
}



// ------------------------------------------------------------------ the models


/** A simple robed figure, about the height of a person; `arms`: how they are held. */
function figure(colour: number, arms: "point" | "speak" | "fear"): THREE.Group {
  const f = new THREE.Group(), m = mat(colour);
  f.add(mesh(box(0.9, 0.3, 0.9), mat(0x6e6a62), 0, 0.15, 0));
  f.add(mesh(cyl(0.18, 0.42, 1.5, 7), m, 0, 1.05, 0));
  f.add(mesh(ball(0.2, 7), m, 0, 2.0, 0));
  const arm = (side: number, rx: number, rz: number) => { const a = mesh(cyl(0.07, 0.07, 0.7, 5), m, side * 0.3, 1.55, 0, rx, 0, rz); a.geometry.translate(0, 0, 0); f.add(a); };
  if (arms === "point") { arm(1, Math.PI / 2, 0); arm(-1, 0, -0.2); f.children[f.children.length - 2].position.set(0.25, 1.65, 0.35); }
  else if (arms === "speak") { arm(1, -0.6, -0.5); arm(-1, 0, 0.2); }
  else { arm(1, 0, -2.6); arm(-1, 0, 2.6); f.children[f.children.length - 2].position.set(0.35, 2.1, 0); f.children[f.children.length - 1].position.set(-0.35, 2.1, 0); }
  return f;
}

function bellShape(r: number): THREE.BufferGeometry {
  return geo(`bell${r}`, () => new THREE.LatheGeometry([[0, -r * 0.05], [r * 1.05, 0], [r, r * 0.15], [r * 0.72, r * 0.6], [r * 0.6, r * 1.1], [r * 0.45, r * 1.3], [0, r * 1.35]].map(([a, b]) => new THREE.Vector2(a, b)), 10));
}

/** A skull, facing +z, about r across: the jaw hanging `open`. */
function skull(r: number, open: number, m: THREE.Material, dark: THREE.Material): THREE.Group {
  const s = new THREE.Group(), teeth = mat(0xe8dcbc);
  const cran = mesh(ball(r, 9), m, 0, 0, -r * 0.12);
  cran.scale.set(0.92, 0.95, 1.12);
  s.add(cran);
  // Brow and cheekbones, the face below them, and the hollows.
  s.add(mesh(box(r * 1.55, r * 0.28, r * 0.5), m, 0, -r * 0.12, r * 0.62));
  s.add(mesh(box(r * 1.25, r * 0.55, r * 0.55), m, 0, -r * 0.5, r * 0.55));
  for (const x of [-1, 1]) {
    s.add(mesh(ball(r * 0.3, 6), dark, x * r * 0.36, -r * 0.3, r * 0.78));
    s.add(mesh(box(r * 0.3, r * 0.2, r * 0.6), m, x * r * 0.62, -r * 0.5, r * 0.4, 0, x * 0.35, 0));
  }
  const nose = mesh(geo("nose", () => new THREE.ConeGeometry(0.5, 1, 3)), dark, 0, -r * 0.55, r * 0.84, Math.PI, 0, 0);
  nose.scale.set(r * 0.22, r * 0.3, r * 0.1);
  s.add(nose);
  // Upper teeth, and the jaw with its own.
  for (let i = 0; i < 6; i++) s.add(mesh(box(r * 0.13, r * 0.2, r * 0.12), teeth, (i - 2.5) * r * 0.16, -r * 0.84, r * 0.74 - Math.abs(i - 2.5) * r * 0.05));
  const jaw = new THREE.Group();
  jaw.add(mesh(box(r * 1.05, r * 0.22, r * 0.75), m, 0, -r * 0.12, r * 0.38));
  for (const x of [-1, 1]) jaw.add(mesh(box(r * 0.18, r * 0.55, r * 0.25), m, x * r * 0.5, r * 0.12, 0.02));
  for (let i = 0; i < 6; i++) jaw.add(mesh(box(r * 0.13, r * 0.18, r * 0.12), teeth, (i - 2.5) * r * 0.15, r * 0.02, r * 0.7 - Math.abs(i - 2.5) * r * 0.05));
  jaw.position.set(0, -r * 0.82, r * 0.05);
  jaw.rotation.x = open;
  s.add(jaw);
  return s;
}

/** Spine, ribcage, shoulders and hips, from the pelvis `hip` up to the neck `neck`. */
function trunk(g: THREE.Group, hip: THREE.Vector3, neck: THREE.Vector3, m: THREE.Material, d: THREE.Material): void {
  // The spine bows back a little: a knuckle of bone for each vertebra.
  const back = hip.clone().lerp(neck, 0.5).add(V(0, 0, -0.07)), curve = new THREE.QuadraticBezierCurve3(hip, back, neck);
  for (let i = 0; i <= 12; i++) { const p = curve.getPoint(i / 12); g.add(mesh(box(0.07, 0.035, 0.06), i % 2 ? d : m, p.x, p.y, p.z - 0.02)); }
  // Ribs: pairs from the spine round to the breastbone, sloping down to the front, widest in the middle.
  const top = curve.getPoint(0.84), low = curve.getPoint(0.44), fwd = 0.17;
  for (let i = 0; i < 6; i++) {
    const k = i / 5, at = top.clone().lerp(low, k), w = 0.12 + 0.07 * Math.sin(Math.PI * (0.25 + k * 0.6)), drop = 0.05 + k * 0.04;
    for (const x of [-1, 1]) g.add(tube([V(at.x + x * 0.03, at.y, at.z - 0.03), V(at.x + x * w, at.y - drop * 0.3, at.z + fwd * 0.2), V(at.x + x * w * 0.92, at.y - drop * 0.8, at.z + fwd * 0.75), V(at.x + x * 0.04, at.y - drop * 1.25, at.z + fwd)], 0.014, m, 7));
  }
  const s0 = top.clone().add(V(0, -0.02, fwd + 0.01)), s1 = low.clone().add(V(0, -0.08, fwd + 0.01));
  g.add(along(mesh(box(0.05, s0.distanceTo(s1), 0.025), m), s0, s1));
  // Collarbones and shoulder blades.
  const sh = curve.getPoint(0.92);
  for (const x of [-1, 1]) {
    g.add(tube([V(sh.x, sh.y, sh.z + 0.1), V(sh.x + x * 0.1, sh.y + 0.01, sh.z + 0.08), V(sh.x + x * 0.2, sh.y, sh.z + 0.01)], 0.014, m, 4));
    g.add(mesh(box(0.11, 0.15, 0.025), m, sh.x + x * 0.11, sh.y - 0.08, sh.z - 0.08, 0.15, x * -0.35, 0));
  }
  // The pelvis: two wings of bone and the bowl between them.
  for (const x of [-1, 1]) { const w = mesh(ball(0.09, 6), m, hip.x + x * 0.09, hip.y + 0.04, hip.z, 0, x * 0.5, 0); w.scale.set(1, 1.1, 0.45); g.add(w); }
  g.add(mesh(torus(0.085, 0.022, Math.PI), m, hip.x, hip.y - 0.02, hip.z + 0.02, Math.PI, 0, 0));
}

/** Where a skeleton's joints are, for one pose: each limb from its root to the hand or foot. */
interface Joints { hip: THREE.Vector3; neck: THREE.Vector3; head: THREE.Vector3; nod: number; legs: THREE.Vector3[][]; arms: THREE.Vector3[][] }

const STANDING: Joints = {
  hip: V(0, 0.98, -0.02), neck: V(0, 1.6, 0.08), head: V(0, 1.78, 0.12), nod: 0.12,
  // The right leg forward and bent, the left braced behind.
  legs: [[V(0.11, 0.95, 0), V(0.17, 0.54, 0.2), V(0.19, 0.11, 0.22)], [V(-0.11, 0.95, 0), V(-0.15, 0.53, -0.15), V(-0.2, 0.11, -0.4)]],
  // The sword arm up and back, the shield arm across the front.
  arms: [[V(0.21, 1.55, 0.03), V(0.38, 1.8, -0.04), V(0.33, 2.06, 0.1)], [V(-0.21, 1.55, 0.03), V(-0.37, 1.27, 0.08), V(-0.33, 1.17, 0.32)]],
};
const SITTING: Joints = {
  hip: V(0, 0.28, -0.1), neck: V(0, 0.86, -0.02), head: V(0, 1.03, 0.02), nod: 0.35,
  legs: [[V(0.11, 0.25, -0.08), V(0.15, 0.52, 0.32), V(0.16, 0.08, 0.55)], [V(-0.11, 0.25, -0.08), V(-0.22, 0.2, 0.36), V(-0.25, 0.08, 0.78)]],
  // One hand in the lap; the other raised, as if to wave.
  arms: [[V(0.19, 0.8, -0.03), V(0.36, 0.95, 0.06), V(0.4, 1.25, 0.14)], [V(-0.19, 0.8, -0.03), V(-0.24, 0.52, 0.06), V(-0.1, 0.4, 0.26)]],
};

/** Bones by the joints, with hands, and a skull. */
function bones(j: Joints, m: THREE.Material, d: THREE.Material, hollow: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  trunk(g, j.hip, j.neck, m, d);
  for (const [a, b, c] of j.legs) {
    longBone(g, a, b, 0.032, m);
    longBone(g, b, c, 0.026, m);
    g.add(mesh(ball(0.04, 5), d, b.x, b.y + 0.01, b.z + 0.035));
  }
  for (const [a, b, c] of j.arms) {
    longBone(g, a, b, 0.024, m);
    longBone(g, b, c, 0.02, m, false);
    // A hand: fingers on from the wrist, curled round whatever it holds, or nothing.
    const h = c.clone().sub(b).normalize();
    for (let i = 0; i < 4; i++) g.add(along(mesh(cyl(0.011, 0.009, 0.08, 4), m), c.clone().add(V((i - 1.5) * 0.022, 0, 0)), c.clone().addScaledVector(h, 0.08).add(V((i - 1.5) * 0.024, 0, 0.01))));
  }
  longBone(g, j.neck, j.head.clone().add(V(0, -0.1, -0.03)), 0.022, d, false);
  const sk = skull(0.13, 0.5, m, hollow);
  sk.position.copy(j.head);
  sk.rotation.x = j.nod;
  g.add(sk);
  return g;
}

/** The last stand's fighter: in rotted boots and a torn tabard, notched sword raised, broken shield up, arrows in it. */
function lastStand(g: THREE.Group): void {
  const m = mat(OLD_BONE), d = mat(DARK_BONE), hollow = mat(HOLLOW), j = STANDING;
  g.add(bones(j, m, d, hollow));
  const leather = mat(LEATHER), rust = mat(RUST, { metal: true }), steel = mat(0x9a9aa2, { metal: true }), brass = mat(BRASS, { metal: true });
  const cloth = mat(RAG, { side: THREE.DoubleSide }), red = mat(0x5e2a22, { side: THREE.DoubleSide });
  // Boots, split and dried, round the shins and feet.
  for (const [, knee, foot] of j.legs) {
    const top = knee.clone().lerp(foot, 0.45);
    g.add(along(mesh(cyl(0.065, 0.055, top.distanceTo(foot), 6), leather), top, foot));
    g.add(mesh(box(0.12, 0.09, 0.26), leather, foot.x, 0.05, foot.z + 0.07, 0, foot.x * 0.4, 0));
  }
  // A belt and its pouch; a tabard torn to strips, front and back; the rag of a cloak from the shoulders.
  g.add(mesh(torus(0.15, 0.025), leather, j.hip.x, j.hip.y + 0.08, j.hip.z, Math.PI / 2 - 0.08, 0, 0));
  g.add(mesh(box(0.1, 0.1, 0.05), leather, j.hip.x + 0.14, j.hip.y + 0.02, j.hip.z + 0.1, 0, 0.6, 0));
  const front = rag(0.24, 0.42, 1, red);
  front.position.set(0, j.hip.y + 0.08, 0.15);
  front.rotation.x = -0.25;
  const rear = rag(0.28, 0.5, 2, red);
  rear.position.set(0, j.hip.y + 0.08, -0.13);
  rear.rotation.set(0.15, Math.PI, 0);
  g.add(front, rear);
  for (const x of [-1, 1]) {
    const cloak = rag(0.2, 0.85 - x * 0.12, 3 + x, cloth);
    cloak.position.set(x * 0.11, j.neck.y - 0.04, -0.13);
    cloak.rotation.set(0.24, Math.PI, x * 0.06);
    g.add(cloak);
  }
  // A rusted iron cap, knocked askew, and a shoulder plate on the shield side.
  const helm = new THREE.Group();
  helm.add(mesh(geo("helm", () => new THREE.SphereGeometry(0.15, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2)), rust, 0, 0.02, -0.02));
  helm.add(mesh(torus(0.15, 0.018), rust, 0, 0.02, -0.02, Math.PI / 2, 0, 0));
  helm.position.copy(j.head).add(V(0.01, 0.02, 0));
  helm.rotation.set(j.nod - 0.1, 0.1, -0.18);
  g.add(helm);
  const sh = j.arms[1][0], pauldron = mesh(geo("paul", () => new THREE.SphereGeometry(0.1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2)), rust, sh.x - 0.02, sh.y + 0.01, sh.z, 0, 0, 0.45);
  pauldron.scale.set(1, 0.8, 1.15);
  g.add(pauldron);
  // The sword, notched, held up and back over the head.
  const [, elbow, wrist] = j.arms[0], sword = new THREE.Group(), blade = new THREE.Shape();
  for (const [x, y] of [[0.035, 0], [0.035, 0.42], [0.022, 0.46], [0.035, 0.5], [0.03, 0.82], [0, 0.95], [-0.03, 0.82], [-0.035, 0.3], [-0.024, 0.27], [-0.035, 0.24], [-0.035, 0]]) blade.lineTo(x, y);
  sword.add(new THREE.Mesh(geo("blade", () => new THREE.ExtrudeGeometry(blade, { depth: 0.012, bevelEnabled: false }).translate(0, 0.06, -0.006)), steel));
  sword.add(mesh(box(0.26, 0.035, 0.05), brass, 0, 0.05, 0), mesh(cyl(0.018, 0.018, 0.16, 5), leather, 0, -0.04, 0), mesh(ball(0.032, 5), brass, 0, -0.13, 0));
  const up = V(-0.3, 0.82, -0.48).normalize(), grip = wrist.clone().addScaledVector(wrist.clone().sub(elbow).normalize(), 0.05);
  sword.position.copy(grip).addScaledVector(up, 0.04);
  sword.quaternion.setFromUnitVectors(UP, up);
  // The bones of the hand closed round the grip.
  const fist = mesh(ball(0.045, 6), m, grip.x, grip.y, grip.z);
  fist.scale.set(1, 1.3, 1);
  fist.quaternion.copy(sword.quaternion);
  g.add(sword, fist);
  // The shield on the other arm: a painted round of planks with a piece broken out of it, two arrows in it.
  const hand = j.arms[1][2], shield = new THREE.Group(), start = 0.5, arc = Math.PI * 1.62;
  shield.add(mesh(geo("shieldface", () => new THREE.CylinderGeometry(0.33, 0.33, 0.035, 12, 1, false, start, arc)), mat(0x6a3a26), 0, 0, 0, Math.PI / 2, 0, 0));
  shield.add(mesh(geo("shieldrim", () => new THREE.TorusGeometry(0.33, 0.016, 4, 12, arc)), rust, 0, 0, 0, 0, 0, start - Math.PI / 2));
  shield.add(mesh(ball(0.07, 6), rust, 0, 0, 0.03));
  for (let i = -2; i <= 2; i++) shield.add(mesh(box(0.008, 0.6, 0.01), mat(0x3a2418), i * 0.11, 0, 0.02));
  shield.add(arrow(V(0.12, 0.14, 0.02), V(-0.2, -0.3, -1), 0.38), arrow(V(-0.15, -0.1, 0.02), V(0.3, -0.1, -1), 0.3));
  shield.position.copy(hand).add(V(-0.02, 0, 0.06));
  shield.rotation.set(-0.1, -0.55, 0.2);
  g.add(shield);
  // One more in the ribs.
  g.add(arrow(V(0.06, 1.33, 0.14), V(-0.15, -0.35, -1), 0.42));
  // Old blood, dried into the floor, and spent arrows round about.
  const stain = mesh(cyl(0.7, 0.7, 0.01, 10), mat(0x2a1410), 0.1, 0.006, 0.15);
  stain.scale.set(1, 1, 0.7);
  g.add(stain);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.3 + 0.4, r = 0.6 + (i % 3) * 0.35, x = Math.cos(a) * r, z = Math.sin(a) * r + 0.6;
    if (i % 2) g.add(arrow(V(x, 0.02, z), V(Math.cos(a + 1), -0.6, Math.sin(a + 1)), 0.32));
    else g.add(mesh(cyl(0.011, 0.011, 0.3, 4), mat(0x5a4632), x, 0.012, z, Math.PI / 2, 0, a));
  }
}

function skeleton(pose: string): THREE.Group {
  const s = new THREE.Group();
  if (pose === "sit") s.add(bones(SITTING, mat(OLD_BONE), mat(DARK_BONE), mat(HOLLOW)));
  else lastStand(s);
  return s;
}

/** A beast that died in the fight, long since dried out: on its side, the hide rotted off its ribs. `c` says which. */
function carcass(c: number): THREE.Group {
  const g = new THREE.Group(), kind = c % 4;
  const hide = mat([0x4a3a2a, 0x48523a, 0x5a4a3e, 0x3e2e26][kind]), m = mat(OLD_BONE), dark = mat(HOLLOW), ivory = mat(0xeee2c4);
  const len = [1.1, 1.0, 0.75, 1.15][kind], fat = [0.3, 0.24, 0.27, 0.38][kind];
  const body = mesh(ball(1, 8), hide, 0, fat * 0.75, 0);
  body.scale.set(fat * 1.1, fat * 0.8, len * 0.55);
  g.add(body);
  // Ribs across the flank that is uppermost, where the hide has rotted through.
  for (let i = 0; i < 6; i++) g.add(mesh(torus(fat * 0.95, 0.02, Math.PI), m, 0, fat * 0.72, -len * 0.2 + i * len * 0.09, 0, 0, 0.2));
  // The head: a skull with its jaw open, and what it bit with.
  const head = new THREE.Group(), snout = [0.32, 0.36, 0.2, 0.3][kind];
  const cran = mesh(ball(0.13, 7), m);
  cran.scale.set(1, kind === 1 ? 0.6 : 0.85, 1.1);
  head.add(cran);
  head.add(mesh(geo(`snout${kind}`, () => new THREE.ConeGeometry(0.08, snout, 6).rotateX(Math.PI / 2)), m, 0, -0.02, snout / 2 + 0.06));
  head.add(mesh(geo(`jaw${kind}`, () => new THREE.ConeGeometry(0.06, snout, 5).rotateX(Math.PI / 2)), m, 0, -0.08, snout / 2 + 0.04, 0.45, 0, 0));
  for (const x of [-1, 1]) {
    head.add(mesh(ball(0.035, 5), dark, x * 0.07, 0.03, 0.08));
    if (kind !== 2) head.add(mesh(geo("fang", () => new THREE.ConeGeometry(0.014, 0.07, 4)), ivory, x * 0.035, -0.07, snout * 0.75 + 0.06, Math.PI, 0, 0));
    if (kind === 0) head.add(mesh(geo("ear", () => new THREE.ConeGeometry(0.04, 0.12, 3)), hide, x * 0.07, 0.11, -0.03, -0.3, 0, x * -0.3));
    if (kind === 3) head.add(mesh(torus(0.08, 0.016, Math.PI * 0.8), ivory, x * 0.08, -0.04, snout * 0.6, 0, Math.PI / 2, x > 0 ? 0 : Math.PI));
  }
  if (kind === 2) head.add(mesh(box(0.04, 0.06, 0.02), mat(0xd8b060), 0, -0.06, snout + 0.06));
  head.position.set(0, fat * 0.6, len * 0.55 + 0.08);
  head.rotation.set(0.2, 0, 0.9);
  g.add(head);
  // Legs stiff and out to one side, as they fell.
  for (const [z, fr] of [[len * 0.32, 1], [len * 0.24, -1], [-len * 0.3, 1], [-len * 0.38, -1]] as const) {
    const a = V(fat * 0.4, fat * 0.35, z), knee = V(fat + 0.18, 0.1, z + fr * 0.12), foot = V(fat + 0.42, 0.06, z + fr * 0.02);
    longBone(g, a, knee, kind === 2 ? 0.016 : 0.025, hide, false);
    longBone(g, knee, foot, kind === 2 ? 0.012 : 0.018, m, false);
    for (let k = -1; k <= 1; k++) g.add(along(mesh(geo("claw", () => new THREE.ConeGeometry(0.008, 0.05, 3)), dark), foot, foot.clone().add(V(0.05, -0.02, k * 0.02))));
  }
  // The tail.
  const tl = [0.5, 0.9, 0.7, 0.2][kind], tz = -len * 0.55;
  g.add(tube([V(0, fat * 0.6, tz), V(0.15, 0.06, tz - tl * 0.4), V(-0.05, 0.03, tz - tl * 0.8), V(0.12, 0.03, tz - tl)], [0.05, 0.05, 0.015, 0.03][kind], kind === 2 ? mat(0x9a7a6a) : hide, 8));
  const stain = mesh(cyl(0.6, 0.6, 0.008, 9), mat(0x24140e), 0.1, 0.005, 0);
  stain.scale.set(1, 1, 1.4);
  g.add(stain);
  return g;
}

/** The scenery's own pile of bones (props.ts), moved from against a wall to the middle of the cell. */
let bonesGeo: THREE.BufferGeometry | undefined, decorMat: THREE.Material | undefined;
function bonePile(n: number): THREE.Group {
  bonesGeo ??= buildProp("bones", { rock: 0x808080, light: 0xffffff, accent: 0x808080 }).solid!.translate(-0.05, 0, -0.28);
  decorMat ??= decorMaterial();
  const p = new THREE.Group();
  // A bigger pile is the same one again, turned about.
  for (let i = 0; i <= n; i++) p.add(mesh(bonesGeo, decorMat, Math.sin(i * 2.1) * 0.2 * Math.min(i, 1), 0, Math.cos(i * 2.1) * 0.2 * Math.min(i, 1), 0, i * 2.4, 0));
  p.scale.setScalar(1.3);
  return p;
}

/** A floor item's own model, as it would lie on the floor; given back with the level. */
function lying(ctx: PieceCtx, cls: Item["cls"], sub: string): THREE.Object3D {
  const o = itemMesh({ uid: 0, cls, sub, quantity: 1, plus: 0 });
  // Let go of it as renderer.ts does a floor item.
  ctx.track({ dispose: () => o.traverse((x) => {
    (x.userData.release as (() => void) | undefined)?.();
    if (!(x instanceof THREE.Mesh)) return;
    if (!x.geometry.userData.shared) x.geometry.dispose();
    for (const m of [x.material].flat() as THREE.Material[]) m.dispose();
  }) });
  return o;
}

const BUILD: Partial<Record<Piece["kind"], Build>> = {
  seal(pc, ctx, g) {
    const slab = mesh(box(1.7, 2.7, 0.06), mat(0x7e786e), 0, 1.35, 0.03);
    const frame = mesh(box(1.9, 0.2, 0.12), mat(0x5e584f), 0, 2.75, 0.06);
    const emblem = drawing(ctx, 0.9, 0.9, 128, (c, W, H) => {
      c.strokeStyle = "rgba(40,34,28,0.9)"; c.lineWidth = 6;
      c.beginPath(); c.arc(W / 2, H / 2, W * 0.42, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 5;
      const k = String(pc.s.glyph);
      c.beginPath();
      if (k === "scales") { c.moveTo(W / 2, 25); c.lineTo(W / 2, 100); c.moveTo(30, 45); c.lineTo(98, 45); c.moveTo(30, 45); c.lineTo(22, 70); c.lineTo(40, 70); c.closePath(); c.moveTo(98, 45); c.lineTo(88, 70); c.lineTo(106, 70); c.closePath(); }
      else if (k === "ear") { c.arc(68, 60, 22, Math.PI * 0.9, Math.PI * 2.4); c.moveTo(66, 80); c.quadraticCurveTo(60, 98, 74, 96); }
      else if (k === "eye") { c.moveTo(24, 64); c.quadraticCurveTo(64, 26, 104, 64); c.quadraticCurveTo(64, 102, 24, 64); c.moveTo(78, 64); c.arc(64, 64, 14, 0, Math.PI * 2); }
      else if (k === "sun") { c.moveTo(78, 64); c.arc(64, 64, 14, 0, Math.PI * 2); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; c.moveTo(64 + Math.cos(a) * 22, 64 + Math.sin(a) * 22); c.lineTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40); } }
      else if (k === "hand") { c.moveTo(48, 100); c.lineTo(46, 52); c.moveTo(58, 100); c.lineTo(58, 36); c.moveTo(70, 100); c.lineTo(72, 38); c.moveTo(82, 100); c.lineTo(84, 50); c.moveTo(44, 100); c.lineTo(86, 100); }
      else if (k === "notes") { for (const [x, y] of [[36, 76], [54, 52], [72, 66], [90, 44]]) { c.moveTo(x + 7, y); c.arc(x, y, 7, 0, Math.PI * 2); } }
      else if (k === "hands") { c.moveTo(28, 90); c.lineTo(28, 40); c.moveTo(100, 90); c.lineTo(100, 40); c.moveTo(28, 64); c.lineTo(100, 64); }
      else if (k === "dial") { c.moveTo(64, 64); c.lineTo(64, 28); c.moveTo(64, 64); c.lineTo(92, 78); }
      else if (k === "wave") { for (const y of [50, 70, 90]) { c.moveTo(24, y); c.quadraticCurveTo(44, y - 12, 64, y); c.quadraticCurveTo(84, y + 12, 104, y); } }
      else if (k === "stars") { for (const r of [16, 28, 40]) { c.moveTo(64 + r, 64); c.arc(64, 64, r, 0, Math.PI * 2); } }
      else { c.moveTo(44, 100); c.lineTo(44, 40); c.quadraticCurveTo(64, 20, 84, 40); c.lineTo(84, 100); }
      c.stroke();
    });
    emblem.position.set(0, 1.9, 0.07);
    g.add(slab, frame, emblem);
    let word: THREE.Mesh | undefined;
    const cell = ctx.level.idx(pc.x, pc.y);
    return (t) => {
      g.visible = ctx.level.feat[cell] !== F.FLOOR;
      if (pc.s.word && !word && !pc.s.done) {
        word = drawing(ctx, 1.5, 0.45, 256, (c, W, H) => { c.font = "bold 60px serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.shadowColor = "#6fd0ff"; c.shadowBlur = 18; c.fillStyle = "#bfefff"; c.fillText(String(pc.s.word).toUpperCase(), W / 2, H / 2); }, { glow: true });
        word.position.set(0, 1.1, 0.08);
        g.add(word);
      }
      if (word) (word.material as THREE.MeshBasicMaterial).opacity = 0.7 + Math.sin(t * 3) * 0.25;
    };
  },
  plate(pc, ctx, g) {
    const p = mesh(box(1.3, 0.1, 1.3), mat(0x7a7268), 0, 0.03, 0);
    g.add(p, mesh(box(1.5, 0.04, 1.5), mat(0x4a443c), 0, 0.0, 0));
    return () => { p.position.y = 0.03 - 0.06 * Math.min(1, Number(pc.s.w) / Math.max(1, Number(pc.s.need))); };
  },
  gauge(pc, ctx, g) {
    g.add(mesh(cyl(0.42, 0.42, 0.06, 16), mat(BRASS, { metal: true }), 0, 1.6, 0.03, Math.PI / 2));
    g.add(mesh(cyl(0.36, 0.36, 0.02, 16), mat(0xe8dfc8), 0, 1.6, 0.07, Math.PI / 2));
    const ang = (r: number) => -2.2 + (4.4 * Math.min(1.4, r)) / 1.4;
    const notch = mesh(box(0.04, 0.12, 0.02), mat(0xb03020), 0, 0, 0.09);
    notch.position.set(Math.sin(ang(1)) * 0.3, 1.6 + Math.cos(ang(1)) * 0.3, 0.09);
    notch.rotation.z = -ang(1);
    const needle = new THREE.Group();
    needle.add(mesh(box(0.025, 0.3, 0.01), mat(0x202020), 0, 0.15, 0));
    needle.position.set(0, 1.6, 0.095);
    g.add(notch, needle);
    let a = ang(0);
    return (_t, dt) => { const want = ang(Number(pc.s.w) / Math.max(1, Number(pc.s.need))); a += (want - a) * Math.min(1, dt * 4); needle.rotation.z = -a; };
  },
  candle(pc, ctx, g) {
    g.add(mesh(cyl(0.2, 0.28, 0.9, 7), mat(IRON, { metal: true }), 0, 0.45, 0), mesh(cyl(0.07, 0.07, 0.5, 7), mat(0xeee4cc), 0, 1.15, 0));
    const flame = mesh(geo("flame", () => new THREE.ConeGeometry(0.05, 0.16, 6)), glowMat(0xffc060, 0.95), 0, 1.5, 0), light = glow(0xffb050, 0.9, 0.6);
    light.position.y = 1.5;
    g.add(flame, light);
    return (t) => {
      const shake = 1 - Number(pc.s.q);
      flame.position.x = Math.sin(t * 23) * 0.03 * shake;
      flame.rotation.z = Math.sin(t * 17) * 0.5 * shake;
      flame.scale.y = 1 + Math.sin(t * 31) * 0.3 * shake;
      if (pc.s.done) flame.visible = light.visible = false;
    };
  },
  brazier(pc, ctx, g) {
    for (const a of [0, 2.1, 4.2]) g.add(mesh(cyl(0.03, 0.03, 0.9, 4), mat(IRON, { metal: true }), Math.sin(a) * 0.2, 0.42, Math.cos(a) * 0.2, Math.cos(a) * 0.2, 0, -Math.sin(a) * 0.2));
    g.add(mesh(geo("bowl", () => new THREE.CylinderGeometry(0.45, 0.25, 0.25, 9, 1, true)), mat(IRON, { metal: true, side: THREE.DoubleSide }), 0, 0.9, 0));
    const coals = mesh(cyl(0.4, 0.4, 0.05, 9), mat(0x2a1a12, { emissive: 0x401000 }), 0, 0.95, 0);
    const fire = new THREE.Group(), light = glow(0xff8030, 2.4, 0.6);
    for (let i = 0; i < 5; i++) fire.add(mesh(geo("fire", () => new THREE.ConeGeometry(0.14, 0.5, 5)), glowMat(i % 2 ? 0xff9030 : 0xffd060, 0.85), Math.sin(i * 2.4) * 0.18, 1.15, Math.cos(i * 2.4) * 0.18));
    light.position.y = 1.3;
    g.add(coals, fire, light);
    return (t) => {
      const lit = !!Number(pc.s.lit);
      fire.visible = light.visible = lit;
      (coals.material as THREE.MeshStandardMaterial) = lit ? mat(0x2a1a12, { emissive: 0x401000 }) : mat(0x222222);
      if (lit) fire.children.forEach((f, i) => { f.scale.y = 0.8 + Math.sin(t * 9 + i * 2) * 0.3; });
    };
  },
  crack(pc, ctx, g) {
    g.add(mesh(box(0.08, 0.9, 0.02), glowMat(0xfff3c0, 0.95), 0, 1.4, 0.02), glow(0xfff0b0, 1.2, 0.8));
    (g.children[1] as THREE.Sprite).position.set(0, 1.4, 0.1);
    // The beam is drawn in the room, not on the wall: in world space under the level's group.
    const beamGroup = new THREE.Group();
    let drawn = "";
    g.userData.world = beamGroup;
    return (t) => {
      const path = String(pc.s.path || beam(ctx.level, pc.pz!).path);
      if (path !== drawn) {
        drawn = path;
        beamGroup.clear();
        const pts = path.split(";").filter(Boolean).map((p) => p.split(",").map(Number));
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
          const sx = i === 0 ? ax + 0.5 + pc.dx! * 0.5 : ax + 0.5, sy = i === 0 ? ay + 0.5 + pc.dy! * 0.5 : ay + 0.5;
          const ex = bx + 0.5 - (i === pts.length - 2 ? Math.sign(bx - ax) * 0.5 : 0), ey = by + 0.5 - (i === pts.length - 2 ? Math.sign(by - ay) * 0.5 : 0);
          const len = Math.hypot(ex - sx, ey - sy) * TILE;
          const m = new THREE.Mesh(box(0.07, 0.07, 1), glowMat(0xfff3a0, 0.8));
          m.scale.z = len;
          m.position.set(((sx + ex) / 2) * TILE, ctx.gy(ax, ay) + 1.4, ((sy + ey) / 2) * TILE);
          m.rotation.y = Math.atan2(ex - sx, ey - sy);
          beamGroup.add(m);
        }
      }
      for (const m of beamGroup.children) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(t * 5) * 0.15;
    };
  },
  mirror(pc, ctx, g) {
    g.add(mesh(box(0.9, 0.3, 0.9), mat(0x6e6a62), 0, 0.15, 0), mesh(cyl(0.15, 0.25, 1.1, 6), mat(STONE), 0, 0.85, 0));
    const turn = new THREE.Group();
    turn.add(mesh(geo("mframe", () => new THREE.TorusGeometry(0.42, 0.05, 5, 16)), mat(BRASS, { metal: true }), 0, 0, 0));
    turn.add(mesh(geo("mglass", () => new THREE.CircleGeometry(0.4, 16)), new THREE.MeshStandardMaterial({ color: 0xcfe6f2, metalness: 1, roughness: 0.05, side: THREE.DoubleSide }), 0, 0, 0.01));
    turn.position.y = 1.75;
    g.add(turn);
    g.rotation.y = 0;
    // Facing the way it sends the light on: between where light comes from and where it goes.
    const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    let a = 0;
    return (_t, dt) => {
      const [dx, dy] = D[Number(pc.s.dir) % 4], want = Math.atan2(dx, dy) - Math.PI / 4;
      let d = want - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      a += d * Math.min(1, dt * 5);
      turn.rotation.y = a;
    };
  },
  altarstone(pc, ctx, g) {
    g.add(mesh(box(1.3, 0.9, 0.9), mat(0x857c70), 0, 0.45, 0), mesh(box(1.45, 0.12, 1.05), mat(0x9a9284), 0, 0.95, 0));
    const shine = glow(0xffe08a, 1.6, 0);
    shine.position.y = 1.3;
    g.add(shine);
    return (t) => { shine.material.opacity = pc.s.done ? 0.5 + Math.sin(t * 2) * 0.2 : 0.12 + Math.sin(t * 1.3) * 0.06; };
  },
  bell(pc, ctx, g) {
    const r = 0.38 - Number(pc.s.pitch) * 0.05, swing = new THREE.Group();
    swing.add(mesh(cyl(0.015, 0.015, 0.6, 4), mat(IRON), 0, -0.3, 0));
    const b = mesh(bellShape(r), mat(0xc99a3e, { metal: true }), 0, -0.6 - r * 1.35, 0);
    swing.add(b, mesh(ball(0.06, 6), mat(0x7a5a2a), 0, -0.6 - r * 1.25, 0));
    swing.position.y = WALL_HEIGHT - 0.05;
    g.add(swing);
    let seen = Number(pc.s.rung), at = -99;
    return (t) => {
      if (Number(pc.s.rung) !== seen) { seen = Number(pc.s.rung); at = t; }
      const k = t - at;
      swing.rotation.x = k < 3 ? Math.sin(k * 9) * 0.35 * Math.exp(-k * 1.2) : 0;
    };
  },
  pull(pc, ctx, g) {
    const h = pc.s.under ? 0.85 : 1.25;
    g.add(mesh(box(0.42, 0.72, 0.06), mat(0x77767e, { metal: true }), 0, h, 0.03), mesh(box(0.07, 0.56, 0.02), mat(0x080808), 0, h, 0.065));
    const arm = new THREE.Group();
    arm.add(mesh(cyl(0.03, 0.034, 0.5, 6), mat(0x9a99a2, { metal: true }), 0, 0.25, 0), mesh(cyl(0.06, 0.06, 0.16, 8), mat(0xa86a34), 0, 0.55, 0));
    arm.position.set(0, h, 0.08);
    g.add(arm);
    let a = 0.55;
    return (_t, dt) => { const want = Number(pc.s.down) || pc.s.done ? Math.PI - 0.55 : 0.55; a += Math.sign(want - a) * Math.min(Math.abs(want - a), dt * 7); arm.rotation.x = a; };
  },
  dial(pc, ctx, g) {
    const sky = pc.s.ring !== undefined;
    g.add(mesh(cyl(0.45, 0.45, 0.08, 18), mat(sky ? 0x2a3050 : 0x6a645a, { metal: sky }), 0, 1.5, 0.04, Math.PI / 2));
    const face = new THREE.Group();
    face.position.set(0, 1.5, 0.09);
    if (sky) {
      face.add(drawing(ctx, 0.84, 0.84, 128, (c, W) => {
        c.fillStyle = "#e8c070";
        CONSTELLATIONS.forEach((_n, i) => { const a = (i / CONSTELLATIONS.length) * Math.PI * 2; for (let k = 0; k <= i % 3 + 1; k++) { c.beginPath(); c.arc(W / 2 + Math.sin(a) * (40 - k * 9), W / 2 - Math.cos(a) * (40 - k * 9), 4, 0, 6.3); c.fill(); } });
        c.strokeStyle = "#e8c070"; c.lineWidth = 3; c.beginPath(); c.moveTo(W / 2, 6); c.lineTo(W / 2, 20); c.stroke();
      }));
    } else face.add(mesh(box(0.04, 0.36, 0.02), mat(0x202020), 0, 0.16, 0));
    g.add(face);
    let a = 0;
    return (t, dt) => {
      if (sky) { const want = -(Number(pc.s.c) / CONSTELLATIONS.length) * Math.PI * 2; a += (want - a) * Math.min(1, dt * 6); face.rotation.z = a; }
      else { const k = t - Number(pc.s.at); face.rotation.z = k >= 0 && k < 1.8 ? -(k / 1.8) * Math.PI * 2 : 0; }
    };
  },
  lantern(pc, ctx, g) {
    g.add(mesh(box(0.4, 0.06, 0.4), mat(IRON, { metal: true }), 0, 0.03, 0), mesh(box(0.32, 0.5, 0.32), glowMat(0xffd070, 0.85), 0, 0.32, 0), mesh(geo("lroof", () => new THREE.ConeGeometry(0.28, 0.22, 4)), mat(IRON, { metal: true }), 0, 0.68, 0, 0, Math.PI / 4));
    const halo = glow(0xffc060, 3, 0.55);
    halo.position.y = 0.4;
    const light = new THREE.PointLight(0xffc070, 6, 9, 1.6);
    light.position.y = 0.6;
    g.add(halo, light);
    return () => { g.position.set((pc.x + 0.5) * TILE, ctx.gy(pc.x, pc.y), (pc.y + 0.5) * TILE); };
  },
  statue(pc, ctx, g) { g.add(figure(0x9a948a, pc.s.pose === "speak" ? "speak" : "point")); },
  victim(pc, ctx, g) { const f = figure(0x8c8478, "fear"); f.rotation.y = Math.PI; g.add(f); },
  mark(pc, ctx, g) {
    const m = mesh(geo("groove", () => new THREE.CircleGeometry(0.5, 10)), mat(0x241f1a), 0, 0.02, 0, -Math.PI / 2);
    m.scale.set(0.5, 1.4, 1);
    g.add(m);
    return (t) => { (m.material as THREE.MeshStandardMaterial) = pc.s.done ? mat(0x241f1a, { emissive: 0x403000 }) : mat(0x241f1a); };
  },
  valve(pc, ctx, g) {
    g.add(mesh(cyl(0.08, 0.08, 0.3, 6), mat(IRON, { metal: true }), 0, 1.1, 0.15, Math.PI / 2));
    const wheel = new THREE.Group();
    wheel.add(mesh(torus(0.35, 0.04), mat(0x8a3a20, { metal: true })));
    for (let i = 0; i < 3; i++) wheel.add(mesh(box(0.7, 0.04, 0.04), mat(0x8a3a20, { metal: true }), 0, 0, 0, 0, 0, (i * Math.PI) / 3));
    wheel.position.set(0, 1.1, 0.3);
    g.add(wheel, mesh(cyl(0.07, 0.07, 1.4, 6), mat(0x6a5040, { metal: true }), 0.4, 0.9, 0.06, 0, 0, Math.PI / 2));
    return (t) => { const k = t - Number(pc.s.t); wheel.rotation.z = Number(pc.s.t) >= 0 ? -Math.min(1, Math.max(0, k) / 2) * Math.PI * 3 : 0; };
  },

  // ------------------------------------------------ scenes
  skeleton(pc, ctx, g) { g.add(skeleton(String(pc.s.pose))); },
  corpse(pc, ctx, g) {
    g.add(carcass(Number(pc.s.c)));
    g.rotation.y = Number(pc.s.r) * 0.8;
  },
  lamp(pc, ctx, g) {
    // An iron lantern: a base, four posts, panes of smoky glass, a roof and a ring to carry it by; a flame inside.
    const iron = mat(0x34302c, { metal: true }), l = new THREE.Group();
    l.add(mesh(box(0.28, 0.04, 0.28), iron, 0, 0.02, 0), mesh(box(0.24, 0.03, 0.24), iron, 0, 0.36, 0));
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) l.add(mesh(box(0.025, 0.34, 0.025), iron, x * 0.12, 0.19, z * 0.12));
    for (let i = 0; i < 4; i++) l.add(mesh(geo("pane", () => new THREE.PlaneGeometry(0.22, 0.3)), glowMat(0xffc060, 0.35), Math.sin((i * Math.PI) / 2) * 0.115, 0.19, Math.cos((i * Math.PI) / 2) * 0.115, 0, (i * Math.PI) / 2, 0));
    l.add(mesh(geo("lroof", () => new THREE.ConeGeometry(0.2, 0.16, 4)), iron, 0, 0.45, 0, 0, Math.PI / 4), mesh(torus(0.06, 0.012), iron, 0, 0.58, 0));
    l.add(mesh(cyl(0.035, 0.04, 0.06, 6), mat(0xd8d0b8), 0, 0.07, 0));
    const flame = mesh(geo("flame", () => new THREE.ConeGeometry(0.035, 0.12, 6)), glowMat(0xffd890, 0.95), 0, 0.16, 0);
    l.add(flame);
    l.rotation.y = 0.4;
    g.add(l);
    const h = glow(0xffb050, 2.4, 0.6);
    h.position.y = 0.22;
    g.add(h);
    return (t) => {
      const f = Math.sin(t * 7) * 0.5 + Math.sin(t * 13.3) * 0.3 + Math.sin(t * 23.1) * 0.2;
      h.material.opacity = 0.52 + f * 0.1;
      flame.scale.set(1 + f * 0.08, 1 + f * 0.2, 1 + f * 0.08);
    };
  },
  bedroll(pc, ctx, g) { g.add(mesh(box(0.8, 0.1, 1.7), mat(CLOTH), 0, 0.05, 0), mesh(cyl(0.16, 0.16, 0.8, 7), mat(0x7a6a4a), 0, 0.16, 0.75, 0, 0, Math.PI / 2)); },
  ashes(pc, ctx, g) {
    g.add(mesh(cyl(0.5, 0.55, 0.05, 9), mat(0x2a2622), 0, 0.02, 0));
    for (let i = 0; i < 4; i++) g.add(mesh(cyl(0.05, 0.05, 0.7, 5), mat(0x1a1410), 0, 0.08, 0, Math.PI / 2, i * 0.8, 0.1));
    for (let i = 0; i < 7; i++) g.add(mesh(ball(0.1, 5), mat(0x5a544c), Math.sin(i * 0.9) * 0.62, 0.06, Math.cos(i * 0.9) * 0.62));
  },
  /** Tied off on the balcony and run out over the edge: down into the cloud, or cut a little way down. */
  rope(pc, ctx, g) {
    // Knotted round the handrail (decor.ts: the rail is TILE / 2 - 0.12 out, its top about 1.06 up), then over and down the outside of the ledge.
    const r = mat(0x8a7450), rail = TILE / 2 - 0.12, out = TILE / 2 + 0.14, top = 1.07, drop = Number(pc.s.cut) ? 2.4 : 40;
    g.add(mesh(torus(0.1, 0.04, Math.PI * 2), r, 0, top - 0.04, rail, 0, Math.PI / 2, 0), mesh(ball(0.07, 6), r, 0, top - 0.14, rail - 0.06));
    g.add(mesh(cyl(0.032, 0.032, out - rail, 5), r, 0, top, (rail + out) / 2, Math.PI / 2, 0, 0));
    g.add(mesh(cyl(0.032, 0.032, drop, 5), r, 0, top - drop / 2, out));
    // Slack left coiled on the floor, and the length from it up to the knot.
    for (let i = 0; i < 3; i++) g.add(mesh(torus(0.22 - i * 0.03, 0.035, Math.PI * 2), r, 0.25, 0.03 + i * 0.05, rail - 0.55, Math.PI / 2, 0, 0));
    const a = new THREE.Vector3(0.25, 0.14, rail - 0.55), b = new THREE.Vector3(0, top - 0.06, rail - 0.04), up = mesh(cyl(0.035, 0.035, a.distanceTo(b), 5), r, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    up.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(up);
    if (Number(pc.s.cut)) for (let i = 0; i < 3; i++) g.add(mesh(cyl(0.012, 0.004, 0.14, 3), r, Math.sin(i * 2.1) * 0.02, top - drop - 0.05, out + Math.cos(i * 2.1) * 0.02, 0.3 * Math.cos(i * 2.1), 0, 0.3 * Math.sin(i * 2.1)));
  },
  note(pc, ctx, g) { g.add(mesh(box(0.3, 0.01, 0.4), mat(0xe2d4b0), 0, 0.02, 0, 0, 0.4)); },
  page(pc, ctx, g) {
    const p = mesh(box(0.3, 0.01, 0.4), mat(0xd8caa4), 0, 0.12, 0, 0, 0.7);
    g.add(p);
    return (t) => { p.position.y = 0.12 + Math.sin(t * 1.3 + pc.x) * 0.02; p.rotation.y = 0.7 + Math.sin(t * 0.4 + pc.y) * 0.2; };
  },
  drag(pc, ctx, g) {
    for (const s of [-0.15, 0.15]) { const m = mesh(geo("streak", () => new THREE.PlaneGeometry(0.12, 1)), mat(0x1a1612), s, 0.015, -TILE * 1.3, -Math.PI / 2); m.scale.y = TILE * 2.6; g.add(m); }
    g.rotation.y += Math.PI;
  },
  pot(pc, ctx, g) {
    g.add(mesh(geo("pot", () => new THREE.CylinderGeometry(0.5, 0.38, 0.6, 10)), mat(0x34343a, { metal: true }), 0, 0.5, 0));
    const soup = mesh(cyl(0.46, 0.46, 0.03, 10), mat(0x7aa04a, { emissive: 0x203010 }), 0, 0.78, 0);
    const fire = glow(0xff7020, 1.8, 0.7);
    fire.position.y = 0.15;
    g.add(soup, fire);
    for (let i = 0; i < 3; i++) g.add(mesh(cyl(0.03, 0.03, 0.9, 4), mat(IRON), Math.sin(i * 2.1) * 0.5, 0.4, Math.cos(i * 2.1) * 0.5, Math.cos(i * 2.1) * 0.15, 0, -Math.sin(i * 2.1) * 0.15));
    return (t) => { soup.scale.set(1, 1 + Math.abs(Math.sin(t * 6)) * 2, 1); fire.material.opacity = 0.55 + Math.sin(t * 11) * 0.1; };
  },
  board(pc, ctx, g) {
    const b = drawing(ctx, 1.3, 0.9, 256, (c, W, H) => {
      c.fillStyle = "#5a3a22"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#e6dcc4"; c.font = "bold 26px sans-serif"; c.textAlign = "center";
      const words = (pc.text ?? "").replace(/.*“|”.*/g, "").split(/(?<=\.) /);
      words.forEach((w, i) => c.fillText(w.slice(0, 22), W / 2, 50 + i * 40));
    });
    b.position.set(0, 1.7, 0.03);
    g.add(b);
  },
  claws(pc, ctx, g) {
    for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) { const m = mesh(geo("scratch", () => new THREE.PlaneGeometry(0.05, 0.8)), mat(0x141210), -0.4 + k * 0.6 + i * 0.12, 0.016, -0.3 - k * 0.6, -Math.PI / 2, 0, 0.3); g.add(m); }
  },
  bar(pc, ctx, g) {
    const bar = mesh(box(2.2, 0.22, 0.2), mat(0x4a3220), 0, 1.4, 0.25);
    g.add(bar, mesh(box(0.15, 0.4, 0.3), mat(IRON, { metal: true }), -0.95, 1.4, 0.2), mesh(box(0.15, 0.4, 0.3), mat(IRON, { metal: true }), 0.95, 1.4, 0.2));
    return (_t, dt) => { if (Number(pc.s.up)) { bar.rotation.z = Math.min(1.4, bar.rotation.z + dt * 3); bar.position.x = Math.min(0.9, bar.position.x + dt * 2); } };
  },
  shelf(pc, ctx, g) {
    g.add(mesh(box(1.8, 2.4, 0.45), mat(0x4a3220), 0, 1.2, 0.22));
    const cols = [0x7a2f2a, 0x2f4a6a, 0x5a6a3a, 0x8a6a42, 0x5a3a5a];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) if ((i + r + Number(pc.s.r)) % 4 !== 0 || r === 2) g.add(mesh(box(0.15, 0.5, 0.3), mat(cols[(i * 3 + r) % 5]), -0.75 + i * 0.18, 0.55 + r * 0.75, 0.3, 0, 0, r === 0 ? (i % 3) * 0.15 : 0));
  },
  chalk(pc, ctx, g) {
    const n = Number(pc.s.n), d = drawing(ctx, 1.6, 1.1, 256, (c, W, H) => {
      c.strokeStyle = "rgba(240,236,224,0.85)"; c.lineWidth = 4; c.lineCap = "round";
      const man = (x: number, y: number, s: number) => { c.beginPath(); c.arc(x, y - 30 * s, 8 * s, 0, 6.3); c.moveTo(x, y - 22 * s); c.lineTo(x, y + 6 * s); c.moveTo(x - 12 * s, y - 12 * s); c.lineTo(x + 12 * s, y - 12 * s); c.moveTo(x, y + 6 * s); c.lineTo(x - 8 * s, y + 24 * s); c.moveTo(x, y + 6 * s); c.lineTo(x + 8 * s, y + 24 * s); c.stroke(); };
      man(60, 110, 1.2); man(100, 112, 1.1); man(135, 122, 0.7);
      if (n === 0) { c.beginPath(); c.arc(215, 40, 18, 0, 6.3); c.stroke(); c.strokeRect(180, 80, 50, 50); }
      if (n >= 1) { c.beginPath(); c.moveTo(200, 150); c.lineTo(205, 20); c.lineTo(230, 25); c.lineTo(228, 150); c.stroke(); c.beginPath(); c.arc(216, 30, 4, 0, 6.3); c.stroke(); }
      if (n >= 2) { c.beginPath(); c.arc(128, 60, 50, 0, 6.3); c.stroke(); c.beginPath(); c.arc(128, 60, 14, 0, 6.3); c.fill(); for (let i = 0; i < 8; i++) { const a = i * 0.8; c.moveTo(128 + Math.cos(a) * 50, 60 + Math.sin(a) * 50); c.quadraticCurveTo(128 + Math.cos(a + 0.4) * 90, 60 + Math.sin(a + 0.4) * 90, 128 + Math.cos(a) * 120, 60 + Math.sin(a) * 120); } c.stroke(); }
    });
    d.position.set(0, 1.1, 0.02);
    g.add(d);
  },
  sign(pc, ctx, g) {
    g.add(mesh(box(0.06, 0.06, 0.7), mat(IRON, { metal: true }), 0, 2.45, 0.35));
    const s = new THREE.Group(), p = drawing(ctx, 1.2, 0.5, 256, (c, W, H) => { c.fillStyle = "#6b4a2e"; c.fillRect(0, 0, W, H); c.strokeStyle = "#3a2a1a"; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8); c.fillStyle = "#f6c050"; c.font = "bold 30px serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(pc.s.name), W / 2, H / 2); });
    p.position.y = -0.35;
    const back = mesh(box(1.2, 0.5, 0.04), mat(WOOD), 0, -0.35, -0.03);
    s.add(back, p);
    s.position.set(0, 2.42, 0.62);
    g.add(s);
    return (t) => { s.rotation.x = Math.sin(t * 0.7 + pc.x) * 0.05; };
  },
  bones(pc, ctx, g) { g.add(bonePile(Number(pc.s.n))); },
  table(pc, ctx, g) {
    g.add(mesh(box(1.6, 0.08, 0.9), mat(WOOD), 0, 0.8, 0));
    for (const [x, z] of [[-0.7, -0.35], [0.7, -0.35], [-0.7, 0.35], [0.7, 0.35]]) g.add(mesh(box(0.08, 0.8, 0.08), mat(WOOD), x, 0.4, z));
    for (const x of [-0.45, 0, 0.45]) g.add(mesh(cyl(0.14, 0.12, 0.03, 8), mat(0xd8d0c0), x, 0.86, 0));
  },

  barrier(pc, ctx, g) {
    const sheet = mesh(box(TILE * 0.98, WALL_HEIGHT * 0.98, 0.04), glowMat(0x7fd0ff, 0.3), 0, WALL_HEIGHT / 2, -TILE / 2);
    g.add(sheet);
    let seen = Number(pc.s.knocks), at = -99;
    return (t) => {
      if (Number(pc.s.knocks) !== seen) { seen = Number(pc.s.knocks); at = t; }
      const k = t - at;
      (sheet.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(t * 2) * 0.06 + (k < 1.4 ? 0.4 * Math.exp(-k * 3) + (k > 0.9 ? 0.3 * Math.exp(-(k - 0.9) * 4) : 0) : 0);
    };
  },
  shade(pc, ctx, g) {
    const body = new THREE.Group(), m = mat(0x0c0a0a);
    body.add(mesh(cyl(0.15, 0.55, 2.1, 7), m, 0, 1.05, 0), mesh(ball(0.3, 7), m, 0, 2.2, 0));
    for (const s of [-1, 1]) body.add(mesh(ball(0.05, 5), glowMat(0xff4020, 1), s * 0.1, 2.25, 0.27));
    g.add(body);
    return (t) => { body.rotation.z = Math.sin(t * 0.6) * 0.06; body.position.z = Math.sin(t * 0.4) * 0.2; };
  },
  gear(pc, ctx, g) {
    // A shield laid face up, a sword across it and a helmet on top: the same models as the things themselves.
    const pile = new THREE.Group(), shield = lying(ctx, "armour", "ARM_KITE_SHIELD"), sword = lying(ctx, "weapon", "WPN_LONG_SWORD"), helm = lying(ctx, "armour", "ARM_HELMET");
    pile.add(shield);
    const top = new THREE.Box3().setFromObject(shield).max.y;
    sword.position.set(0.04, top - 0.05, -0.16);
    sword.rotation.y = 1.15;
    helm.position.set(-0.03, top - 0.04, 0.14);
    helm.rotation.y = 2.8;
    pile.add(sword, helm);
    pile.scale.setScalar(1.5);
    g.add(pile);
    g.rotation.y += Number(pc.s.v) * 0.3;
  },
  bowl(pc, ctx, g) {
    g.add(mesh(geo("obowl", () => new THREE.CylinderGeometry(0.3, 0.18, 0.15, 9)), mat(0x8a7a5a), 0, 0.08, 0));
    const stuff = mesh(cyl(0.27, 0.27, 0.02, 9), mat([0xc99a3e, 0x7a2f2a, 0x7fc27a, 0xe6dcc4][Number(pc.s.c) % 4]), 0, 0.15, 0);
    g.add(stuff);
    return () => { stuff.visible = !!Number(pc.s.full); };
  },
  idol(pc, ctx, g) {
    g.add(mesh(box(1.0, 1.6, 0.3), mat(0x2a241e), 0, 1.4, 0.1));
    const f = figure(0x9a8f7a, "speak");
    f.scale.setScalar(0.55);
    f.position.set(0, 0.7, 0.3);
    const h = glow(0xffe08a, 1.6, 0.25);
    h.position.set(0, 1.6, 0.4);
    g.add(f, h);
  },

  // ------------------------------------------------ mysteries
  mappiece(pc, ctx, g) {
    g.add(drawing(ctx, 0.5, 0.4, 128, (c, W, H) => { c.fillStyle = "#d8c8a0"; c.beginPath(); c.moveTo(4, 8); c.lineTo(W - 10, 2); c.lineTo(W - 2, H - 12); c.lineTo(14, H - 2); c.fill(); c.strokeStyle = "#7a5a30"; c.lineWidth = 3; c.beginPath(); c.moveTo(20, 30); c.lineTo(60, 30); c.lineTo(60, 70); c.lineTo(100, 70); c.stroke(); }));
    g.children[0].rotation.x = -Math.PI / 2;
    g.children[0].position.y = 0.02;
  },
  xmark(pc, ctx, g) {
    const x = drawing(ctx, 0.9, 0.9, 64, (c, W) => { c.strokeStyle = "rgba(230,220,200,0.55)"; c.lineWidth = 6; c.beginPath(); c.moveTo(10, 10); c.lineTo(W - 10, W - 10); c.moveTo(W - 10, 10); c.lineTo(10, W - 10); c.stroke(); });
    x.rotation.x = -Math.PI / 2;
    x.position.y = 0.02;
    const hole = mesh(cyl(0.45, 0.35, 0.03, 9), mat(0x0c0a08), 0, 0.015, 0), heap = mesh(ball(0.35, 6), mat(0x5a4632), 0.7, 0, 0);
    heap.scale.y = 0.5;
    g.add(x, hole, heap);
    return () => { const dug = !!pc.s.dug; g.visible = SEEN.by(pc); x.visible = !dug; hole.visible = heap.visible = dug; };
  },
  bigbell(pc, ctx, g) {
    const w = mat(WOOD);
    g.add(mesh(box(0.2, 2.8, 0.2), w, -0.85, 1.4, 0), mesh(box(0.2, 2.8, 0.2), w, 0.85, 1.4, 0), mesh(box(2.0, 0.22, 0.24), w, 0, 2.75, 0));
    const swing = new THREE.Group();
    swing.add(mesh(bellShape(0.62), mat(0xb8893a, { metal: true }), 0, -0.95, 0));
    swing.position.y = 2.65;
    const shine = glow(0xffd060, 2.4, 0);
    shine.position.y = 1.9;
    g.add(swing, shine);
    let seen = Number(pc.s.rung), at = -99;
    return (t) => {
      if (Number(pc.s.rung) !== seen) { seen = Number(pc.s.rung); at = t; }
      const k = t - at;
      swing.rotation.x = k < 5 ? Math.sin(k * 5) * 0.3 * Math.exp(-k * 0.7) : 0;
      shine.material.opacity = pc.s.rung ? 0.25 + Math.sin(t * 1.5) * 0.1 : 0;
    };
  },
  tablet(pc, ctx, g) {
    g.add(mesh(box(1.2, 1.5, 0.15), mat(0x7a746a), 0, 1.4, 0.08));
    const t = drawing(ctx, 1.0, 1.2, 128, (c, W, H) => { c.strokeStyle = "rgba(40,34,28,0.8)"; c.lineWidth = 3; for (let y = 14; y < H - 10; y += 14) { c.beginPath(); c.moveTo(10, y); c.lineTo(W - 10 - ((y * 7) % 30), y); c.stroke(); } });
    t.position.set(0, 1.4, 0.16);
    g.add(t);
  },
  journal(pc, ctx, g) { g.add(mesh(box(0.32, 0.06, 0.42), mat(0x5a2a1a), 0, 0.03, 0, 0, 0.5), mesh(box(0.3, 0.05, 0.4), mat(0xe2d4b0), 0.005, 0.035, 0, 0, 0.5)); },
  stars(pc, ctx, g) {
    const n = Number(pc.s.c), d = drawing(ctx, TILE * 2.4, TILE * 2.4, 256, (c, W) => {
      const gr = c.createRadialGradient(W / 2, W / 2, 10, W / 2, W / 2, W / 2);
      gr.addColorStop(0, "rgba(30,40,90,0.95)"); gr.addColorStop(1, "rgba(14,21,48,0)");
      c.fillStyle = gr; c.fillRect(0, 0, W, W);
      let seed = 7 + n * 13;
      const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      c.fillStyle = "#fff3c0";
      for (let i = 0; i < 40; i++) { c.beginPath(); c.arc(30 + r() * (W - 60), 30 + r() * (W - 60), 1 + r() * 1.5, 0, 6.3); c.fill(); }
      const pts = Array.from({ length: 5 + (n % 3) }, () => [50 + r() * (W - 100), 50 + r() * (W - 100)]);
      c.strokeStyle = "rgba(255,243,192,0.7)"; c.lineWidth = 2; c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      for (const [x, y] of pts) { c.beginPath(); c.arc(x, y, 4, 0, 6.3); c.fill(); }
    });
    d.rotation.x = Math.PI / 2;
    // On the ceiling itself, however high the room: the lowest of it over the cells the painting spans.
    let top = Infinity;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const c = ctx.ceiling(pc.x + ox, pc.y + oy); if (Number.isFinite(c) && !isSolid(ctx.level.get(pc.x + ox, pc.y + oy))) top = Math.min(top, c); }
    d.position.y = (Number.isFinite(top) ? top - ctx.gy(pc.x, pc.y) : WALL_HEIGHT) - 0.04;
    g.add(d);
  },
};

/** Statues, mirrors and altars stand in a cell of their own: the level's own statue isn't drawn there. */
export const OWN_STATUE = new Set<Piece["kind"]>(["mirror", "statue", "victim", "altarstone", "runetable"]);

export function buildPiece(pc: Piece, ctx: PieceCtx): PieceView | undefined {
  const make = MECHANISMS[pc.kind] ?? FIGURES[pc.kind] ?? SCENES[pc.kind] ?? PLACES[pc.kind] ?? BUILD[pc.kind];
  if (!make) return undefined;
  const g = new THREE.Group();
  const update = make(pc, ctx, g) ?? (() => {});
  const wall = WALLED.has(pc.kind) && pc.dx !== undefined;
  if (wall) {
    const fx = pc.x + pc.dx!, fy = pc.y + pc.dy!;
    g.position.set((pc.x + 0.5 + pc.dx! * 0.5) * TILE, ctx.gy(fx, fy), (pc.y + 0.5 + pc.dy! * 0.5) * TILE);
    g.rotation.y = Math.atan2(pc.dx!, pc.dy!);
  } else {
    g.position.set((pc.x + 0.5) * TILE, ctx.gy(pc.x, pc.y), (pc.y + 0.5) * TILE);
    g.rotation.y += pc.dx !== undefined ? Math.atan2(pc.dx, pc.dy!) : 0;
  }
  return { group: g, update };
}
