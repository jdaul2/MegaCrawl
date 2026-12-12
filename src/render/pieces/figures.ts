// Models of set pieces (see ../pieceview.ts): these take the place of the plain ones there. The figures and the big
// pieces: statues, the stone victims, the idol, the shade, the tablet and the worn mark.
import * as THREE from "three";
import type { Piece } from "../../game/setpieces";
import { type Build, BONE, OLD_BONE, DARK_BONE, HOLLOW, V, along, ball, box, cyl, drawing, geo, glow, glowMat, mat, mesh, rag } from "../piecekit";

type V3 = THREE.Vector3;

// ------------------------------------------------------------------ helpers

const q = (n: number) => Math.round(n * 100) / 100;

/** A limb from a to b, ra thick at a and rb at b. */
function limb(g: THREE.Object3D, a: V3, b: V3, ra: number, rb: number, m: THREE.Material, n = 6): THREE.Mesh {
  const o = along(mesh(cyl(rb, ra, q(a.distanceTo(b)), n), m), a, b);
  g.add(o);
  return o;
}

/** A lathe for a robe: rings of (radius, height), pleated in folds that are deepest at the hem; `jag` tears the hem. */
function robeGeo(k: string, prof: number[][], depth: number, seg = 16, jag = 0): THREE.BufferGeometry {
  return geo(`robe:${k}`, () => {
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg);
    const p = g.attributes.position, y0 = prof[0][1], y1 = prof[prof.length - 1][1];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z), low = 1 - (y - y0) / (y1 - y0);
      const f = 1 + depth * low * low * Math.cos(a * seg / 2) * (0.7 + 0.3 * Math.sin(a * 3));
      const tear = jag && y - y0 < 0.02 && Math.hypot(x, z) > 0.01 ? -jag * (0.3 + 0.7 * Math.abs(Math.sin(a * 5.3 + 1))) * (Math.cos(a * seg / 2) > 0 ? 1 : 0.4) : 0;
      p.setXYZ(i, x * f, y + tear, z * f);
    }
    g.computeVertexNormals();
    return g;
  });
}

type Grip = "open" | "point" | "rest" | "claw";
/** A hand at the wrist: fingers along `dir`, palm facing `palm`; `thumb` +1 for a right hand, -1 for a left. */
function hand(g: THREE.Object3D, wrist: V3, dir: V3, palm: V3, m: THREE.Material, grip: Grip, thumb: number, s = 1, long = 1): void {
  const h = new THREE.Group();
  h.add(mesh(box(0.085, 0.095, 0.035), m, 0, 0.045, 0));
  for (let i = 0; i < 4; i++) {
    const x = thumb * (1.5 - i) * 0.022, len = [0.075, 0.085, 0.08, 0.065][i] * long;
    if (grip === "open" || (grip === "point" && i === 0)) {
      h.add(mesh(box(0.019, q(len), 0.02), m, x * (grip === "open" ? 1.15 : 1), 0.095 + len / 2, 0, 0, 0, grip === "open" ? -x * 2 : 0));
    } else if (grip === "claw") {
      // Bent at the knuckle, and a hooked nail on the end.
      const a = V(x * 1.2, 0.09, 0), b = V(x * 1.5, 0.09 + len * 0.6, 0.02), c = V(x * 1.6, 0.09 + len * 0.95, 0.06 * long);
      h.add(along(mesh(box(0.018, q(len * 0.62), 0.019), m), a, b), along(mesh(box(0.015, q(len * 0.45), 0.016), m), b, c));
      h.add(along(mesh(geo("nail", () => new THREE.ConeGeometry(0.009, 0.04, 3)), m), c, c.clone().add(V(0, 0.01, 0.035))));
    } else {
      // Curled into the palm, more for "point".
      const k = grip === "point" ? 1.35 : 0.8;
      h.add(mesh(box(0.019, q(len * 0.5), 0.02), m, x, 0.095 + len * 0.22, 0.008, k * 0.4, 0, 0));
      h.add(mesh(box(0.018, q(len * 0.45), 0.019), m, x, 0.095 + len * 0.42, 0.012 + len * 0.35 * k, k * 1.1, 0, 0));
    }
  }
  h.add(mesh(box(0.022, 0.06, 0.024), m, thumb * 0.05, 0.035, 0.018, 0.3, 0, -thumb * (grip === "open" ? 0.8 : 0.4)));
  const y = dir.clone().normalize(), z = palm.clone().addScaledVector(y, -palm.dot(y)).normalize(), x = y.clone().cross(z);
  h.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  h.position.copy(wrist);
  h.scale.setScalar(s);
  g.add(h);
}

/** An arm in a wide sleeve: shoulder to elbow to wrist, the sleeve belling out to the cuff. */
function sleevedArm(g: THREE.Object3D, sh: V3, el: V3, wr: V3, m: THREE.Material, inner: THREE.Material, flare = 0.12, r = 0.07): V3 {
  limb(g, sh, el, r, r * 1.05, m);
  g.add(mesh(ball(r * 1.1, 6), m, el.x, el.y, el.z));
  const d = wr.clone().sub(el).normalize();
  limb(g, el, wr, r * 1.1, flare, m, 7);
  // The dark inside of the cuff, and the wrist coming out of it.
  g.add(along(mesh(cyl(flare * 0.85, flare * 0.85, 0.01, 7), inner), wr.clone().addScaledVector(d, -0.004), wr.clone().addScaledVector(d, 0.006)));
  limb(g, wr.clone().addScaledVector(d, -0.03), wr.clone().addScaledVector(d, 0.04), r * 0.5, r * 0.45, m, 5);
  return wr.clone().addScaledVector(d, 0.035);
}

/** A cap of a sphere with a face cut out of its front: a hood. */
function hoodGeo(r: number, open: number): THREE.BufferGeometry[] {
  return [
    geo(`hoodtop${r}`, () => new THREE.SphereGeometry(r, 10, 3, 0, Math.PI * 2, 0, Math.PI * 0.3)),
    geo(`hoodband${r},${open}`, () => new THREE.SphereGeometry(r, 10, 4, Math.PI / 2 + open / 2, Math.PI * 2 - open, Math.PI * 0.3, Math.PI * 0.45)),
  ];
}

const rubble = () => geo("rubble", () => new THREE.DodecahedronGeometry(0.06, 0));

/** A skull, facing +z, about r across: the jaw hanging `open`. (As pieceview.ts draws one.) */
function skull(r: number, open: number, m: THREE.Material, dark: THREE.Material, teeth: THREE.Material): THREE.Group {
  const s = new THREE.Group();
  const cran = mesh(ball(r, 9), m, 0, 0, -r * 0.12);
  cran.scale.set(0.92, 0.95, 1.12);
  s.add(cran);
  s.add(mesh(box(r * 1.55, r * 0.28, r * 0.5), m, 0, -r * 0.12, r * 0.62));
  s.add(mesh(box(r * 1.25, r * 0.55, r * 0.55), m, 0, -r * 0.5, r * 0.55));
  for (const x of [-1, 1]) {
    s.add(mesh(ball(r * 0.3, 6), dark, x * r * 0.36, -r * 0.3, r * 0.78));
    s.add(mesh(box(r * 0.3, r * 0.2, r * 0.6), m, x * r * 0.62, -r * 0.5, r * 0.4, 0, x * 0.35, 0));
  }
  const nose = mesh(geo("nose", () => new THREE.ConeGeometry(0.5, 1, 3)), dark, 0, -r * 0.55, r * 0.84, Math.PI, 0, 0);
  nose.scale.set(r * 0.22, r * 0.3, r * 0.1);
  s.add(nose);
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

// ------------------------------------------------------------------ the statue

/** A carved robed figure on a stepped plinth, facing +z: one arm out pointing ahead, or a hand raised as it speaks. */
function statue(pose: "point" | "speak"): THREE.Group {
  const f = new THREE.Group(), m = mat(0x9a948a), base = mat(0x77726a), dark = mat(0x4e4a44), moss = mat(0x55603f);
  // The plinth: a foot, a die and a moulded cap, cracked and chipped, bits of it on the floor.
  f.add(mesh(box(1.0, 0.1, 1.0), base, 0, 0.05, 0), mesh(box(0.9, 0.06, 0.9), base, 0, 0.13, 0), mesh(box(0.8, 0.26, 0.8), base, 0, 0.29, 0));
  f.add(mesh(box(0.88, 0.05, 0.88), base, 0, 0.445, 0), mesh(box(0.94, 0.05, 0.94), base, 0, 0.49, 0));
  f.add(mesh(box(0.012, 0.2, 0.01), dark, 0.18, 0.3, 0.401, 0, 0, 0.35), mesh(box(0.012, 0.12, 0.01), dark, 0.23, 0.2, 0.401, 0, 0, -0.4));
  f.add(mesh(box(0.01, 0.16, 0.012), dark, -0.401, 0.32, -0.1, 0.5, 0, 0));
  // A corner broken off the cap: the darker stone beneath, and the piece lying by the foot.
  f.add(mesh(box(0.14, 0.06, 0.14), dark, 0.42, 0.49, 0.42, 0, 0.3, 0));
  const chunk = mesh(box(0.13, 0.06, 0.12), base, 0.6, 0.03, 0.5, 0.2, 0.7, 0.1);
  f.add(chunk);
  for (const [x, z, s] of [[-0.58, 0.35, 1], [-0.5, 0.6, 0.6], [0.62, -0.3, 0.8]]) { const r = mesh(rubble(), base, x, 0.03 * s, z, x, z, 0); r.scale.setScalar(s); f.add(r); }
  for (const [x, z] of [[-0.42, -0.38], [-0.38, 0.4]]) { const p = mesh(ball(0.09, 5), moss, x, 0.5, z); p.scale.set(1.2, 0.25, 1); f.add(p); }
  const P = 0.51, body = new THREE.Group();
  body.position.y = P;
  f.add(body);
  // The robe, pleated to the floor, and a short cape over broad shoulders.
  const robe = mesh(robeGeo("statue", [[0, 0], [0.37, 0], [0.37, 0.07], [0.33, 0.3], [0.27, 0.6], [0.23, 0.82], [0.24, 0.95], [0.27, 1.12], [0.27, 1.22], [0.2, 1.33], [0.09, 1.4], [0, 1.41]], 0.13), m);
  robe.scale.set(1, 1, 0.78);
  const cape = mesh(robeGeo("statuecape", [[0, -0.01], [0.38, 0], [0.37, 0.05], [0.3, 0.2], [0.15, 0.32], [0, 0.33]], 0.12, 14), m, 0, 1.03, -0.01);
  cape.scale.set(1, 1, 0.75);
  body.add(robe, cape);
  for (const x of [-0.1, 0.1]) body.add(mesh(box(0.1, 0.07, 0.15), m, x, 0.035, 0.29));
  // A cord belt, knotted, its ends hanging; a stole down the front.
  const belt = mesh(geo("sbelt", () => new THREE.TorusGeometry(0.245, 0.024, 4, 14)), m, 0, 0.83, 0, Math.PI / 2, 0, 0);
  belt.scale.set(1, 0.8, 1);
  body.add(belt, mesh(ball(0.035, 5), m, 0.07, 0.82, 0.19));
  for (const [x, l] of [[0.06, 0.3], [0.09, 0.24]]) body.add(along(mesh(cyl(0.012, 0.015, l, 4), m), V(x, 0.8, 0.2), V(x + 0.03, 0.8 - l, 0.22)));
  for (const x of [-1, 1]) body.add(along(mesh(box(0.08, 0.72, 0.025), m), V(x * 0.11, 1.2, 0.2), V(x * 0.1, 0.5, 0.25)));
  // The head: a hooded, bearded old face with deep-set eyes, the mouth open if it speaks.
  body.add(mesh(cyl(0.055, 0.065, 0.12, 6), m, 0, 1.44, 0.01));
  const head = new THREE.Group();
  head.position.set(0, 1.57, 0.02);
  body.add(head);
  const skullm = mesh(ball(0.12, 8), m);
  skullm.scale.set(0.88, 1.08, 0.98);
  head.add(skullm);
  head.add(mesh(box(0.18, 0.035, 0.06), m, 0, 0.035, 0.1, -0.25, 0, 0));
  for (const x of [-1, 1]) {
    head.add(mesh(box(0.045, 0.022, 0.02), dark, x * 0.042, 0.008, 0.105));
    head.add(mesh(box(0.05, 0.03, 0.05), m, x * 0.06, -0.025, 0.085, 0, x * 0.4, 0));
  }
  head.add(mesh(box(0.032, 0.07, 0.045), m, 0, -0.025, 0.12, 0.3, 0, 0));
  head.add(mesh(box(0.1, 0.022, 0.03), m, 0, -0.065, 0.115, 0, 0, 0));
  head.add(mesh(box(pose === "speak" ? 0.05 : 0.045, pose === "speak" ? 0.025 : 0.008, 0.02), dark, 0, -0.085, 0.11));
  const beard = mesh(geo("sbeard", () => new THREE.ConeGeometry(0.095, 0.32, 6)), m, 0, -0.24, 0.08, Math.PI + 0.25, 0, 0);
  beard.scale.set(1, 1, 0.55);
  head.add(beard);
  const [top, band] = hoodGeo(0.16, 1.9), side = mat(0x9a948a, { side: THREE.DoubleSide });
  const hood = new THREE.Group();
  hood.add(mesh(top, side), mesh(band, side));
  hood.add(mesh(geo("hoodrim", () => new THREE.TorusGeometry(0.135, 0.022, 4, 10, Math.PI * 1.25)), m, 0, -0.01, 0.1, 0, 0, -Math.PI * 0.125));
  hood.position.set(0, 0.02, -0.02);
  hood.scale.set(1, 1.12, 1.05);
  head.add(hood);
  body.add(mesh(cyl(0.13, 0.22, 0.24, 8), m, 0, 1.38, -0.07));
  // The arms, in wide sleeves; big hands.
  const R = V(-0.31, 1.27, 0), L = V(0.31, 1.27, 0);
  if (pose === "point") {
    const w = sleevedArm(body, R, V(-0.33, 1.29, 0.3), V(-0.33, 1.31, 0.58), m, dark);
    hand(body, w, V(0, 0.02, 1), V(0, -1, 0), m, "point", 1, 1.3);
    const w2 = sleevedArm(body, L, V(0.36, 1.0, 0.02), V(0.22, 0.86, 0.2), m, dark);
    hand(body, w2, V(-0.4, -0.5, 0.6), V(-0.3, 0, -1), m, "rest", -1, 1.3);
  } else {
    const w = sleevedArm(body, R, V(-0.43, 1.1, 0.12), V(-0.42, 1.46, 0.24), m, dark);
    hand(body, w, V(-0.05, 1, 0.12), V(0, 0, 1), m, "open", 1, 1.3);
    const w2 = sleevedArm(body, L, V(0.37, 0.98, 0.1), V(0.15, 1.1, 0.25), m, dark);
    hand(body, w2, V(-1, 0.3, 0), V(0, 0, -1), m, "rest", -1, 1.3);
  }
  return f;
}

// ------------------------------------------------------------------ the victim

/** An adventurer turned to stone in the middle of cowering: crouched, one knee down, arms up over the head. Faces +z. */
function victim(p: number): THREE.Group {
  const f = new THREE.Group(), m = mat(0x8c8478), dark = mat(0x4a4640), base = mat(0x6e6a62), side = mat(0x8c8478, { side: THREE.DoubleSide });
  // A rough rock it stands on, broken off round the feet.
  const rock = mesh(cyl(0.44, 0.5, 0.22, 7), base, 0, 0.11, 0);
  rock.scale.set(1, 1, 0.9);
  f.add(rock, mesh(cyl(0.3, 0.42, 0.05, 7), base, 0.05, 0.245, -0.03, 0, 0.4, 0));
  for (const [x, z, s] of [[0.52, 0.2, 1.2], [-0.45, -0.4, 0.8], [0.3, -0.55, 0.7]]) { const r = mesh(rubble(), base, x, 0.04 * s, z, z, x, 0); r.scale.setScalar(s); f.add(r); }
  const B = 0.27, lean = [0, 0.06, -0.04][p] ?? 0;
  // Legs: the right foot planted, the left knee down and the foot behind; boots.
  const legs = [[V(-0.11, B + 0.5, -0.12), V(-0.18, B + 0.5, 0.22), V(-0.15, B + 0.09, 0.1)], [V(0.11, B + 0.5, -0.12), V(0.18, B + 0.12, 0.12), V(0.16, B + 0.12, -0.3)]];
  for (const [i, [h, k, a]] of legs.entries()) {
    limb(f, h, k, 0.095, 0.075, m);
    f.add(mesh(ball(0.078, 6), m, k.x, k.y, k.z));
    limb(f, k, a, 0.07, 0.06, m);
    const top = k.clone().lerp(a, 0.45);
    limb(f, top, a, 0.08, 0.078, m);
    const foot = i === 0 ? mesh(box(0.11, 0.08, 0.24), m, a.x, a.y - 0.04, a.z + 0.08) : mesh(box(0.11, 0.08, 0.22), m, a.x, a.y - 0.05, a.z - 0.06, 0.9, 0, 0);
    f.add(foot);
  }
  // The body, flinching back; a tunic over the hips, a belt with its pouch, a cloak down the back.
  const hip = V(0, B + 0.54, -0.12), neck = V(0.03, B + 0.98, -0.2 + lean);
  const chest = mesh(ball(0.22, 7), m);
  chest.position.copy(hip.clone().lerp(neck, 0.62));
  chest.scale.set(1.05, 1.15, 0.72);
  chest.rotation.x = -0.1;
  f.add(chest);
  limb(f, hip, hip.clone().lerp(neck, 0.5), 0.17, 0.16, m, 7);
  const skirt = mesh(robeGeo("tunic", [[0.26, -0.15], [0.25, -0.12], [0.19, 0.08], [0.15, 0.2]], 0.1, 12), m, hip.x, hip.y, hip.z);
  skirt.scale.set(1, 1, 0.85);
  f.add(skirt);
  const belt = mesh(geo("vbelt", () => new THREE.TorusGeometry(0.17, 0.025, 4, 12)), m, hip.x, hip.y + 0.12, hip.z, Math.PI / 2, 0, 0);
  f.add(belt, mesh(box(0.09, 0.1, 0.06), m, 0.15, hip.y + 0.04, hip.z + 0.1, 0, 0.6, 0));
  // A scabbard at the hip, and the sword it dropped, lying on the rock.
  f.add(along(mesh(box(0.05, 0.45, 0.03), m), V(-0.22, hip.y + 0.06, hip.z - 0.04), V(-0.27, hip.y - 0.22, hip.z - 0.36)));
  const sword = new THREE.Group();
  sword.add(mesh(box(0.05, 0.012, 0.6), m, 0, 0, 0.3), mesh(box(0.18, 0.025, 0.035), m, 0, 0, 0), mesh(cyl(0.016, 0.016, 0.1, 5), m, 0, 0, -0.06, Math.PI / 2, 0, 0));
  sword.position.set(0.2, 0.282, 0.05);
  sword.rotation.y = -0.6;
  f.add(sword);
  const cloak = rag(0.5, 0.85, p + 2, side);
  cloak.position.set(0, neck.y - 0.02, neck.z - 0.12);
  cloak.rotation.set(0.42, Math.PI, 0);
  f.add(cloak);
  // Arms flung up over the head, palms out against whatever it saw.
  const shoulders = [V(-0.23, neck.y - 0.05, neck.z), V(0.23, neck.y - 0.05, neck.z)];
  const elbows = [V(-0.36, neck.y + 0.12, neck.z + 0.24), V(0.35, neck.y + 0.17, neck.z + 0.2)];
  const wrists = [V(-0.1, neck.y + 0.36, neck.z + 0.34), V(0.12, neck.y + 0.41, neck.z + 0.3)];
  for (let i = 0; i < 2; i++) {
    const s = shoulders[i], e = elbows[i], w = wrists[i], x = i ? 1 : -1;
    f.add(mesh(ball(0.1, 6), m, s.x, s.y, s.z));
    limb(f, s, e, 0.08, 0.068, m);
    f.add(mesh(ball(0.068, 6), m, e.x, e.y, e.z));
    limb(f, e, w, 0.062, 0.05, m);
    limb(f, e.clone().lerp(w, 0.5), w, 0.07, 0.066, m);
    hand(f, w, w.clone().sub(e).normalize().add(V(-x * 0.3, 0.6, 0.2)), V(0, 0.2, 1), m, "claw", -x, 1.4);
  }
  // The head, tipped back to look up under its arms: eyes wide, brows up, the mouth open in a scream.
  const head = new THREE.Group();
  head.position.set(0.02, neck.y + 0.13, neck.z + 0.06);
  head.rotation.set(-0.15, 0.15, -0.12);
  f.add(head, mesh(cyl(0.05, 0.06, 0.12, 6), m, 0, neck.y + 0.04, neck.z + 0.02));
  const sk = mesh(ball(0.11, 8), m);
  sk.scale.set(0.9, 1.08, 1);
  head.add(sk);
  for (const x of [-1, 1]) {
    head.add(mesh(ball(0.024, 5), dark, x * 0.04, 0.015, 0.093));
    head.add(mesh(box(0.05, 0.016, 0.02), m, x * 0.042, 0.052, 0.095, 0, 0, x * -0.35));
    head.add(mesh(box(0.04, 0.05, 0.04), m, x * 0.065, -0.03, 0.07, 0, x * 0.4, 0));
  }
  head.add(mesh(box(0.028, 0.05, 0.035), m, 0, -0.01, 0.11, 0.3, 0, 0));
  const mouth = mesh(ball(0.03, 6), dark, 0, -0.065, 0.098);
  mouth.scale.set(1, 1.5, 0.5);
  head.add(mouth, mesh(box(0.07, 0.04, 0.06), m, 0, -0.115, 0.07));
  if (p === 0) {
    // A dented helm with a nose guard.
    head.add(mesh(geo("vhelm", () => new THREE.SphereGeometry(0.125, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2)), m, 0, 0.015, -0.005));
    head.add(mesh(geo("vhelmrim", () => new THREE.TorusGeometry(0.125, 0.014, 4, 12)), m, 0, 0.015, -0.005, Math.PI / 2, 0, 0), mesh(box(0.02, 0.07, 0.02), m, 0, 0.0, 0.125));
  } else if (p === 1) {
    // A hood thrown half back.
    const [top, band] = hoodGeo(0.14, 2.3), hood = new THREE.Group();
    hood.add(mesh(top, side), mesh(band, side));
    hood.position.set(0, 0.0, -0.04);
    hood.rotation.x = -0.5;
    head.add(hood);
  } else {
    // Wild hair in carved locks, swept back.
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.42, lock = mesh(geo("lock", () => new THREE.ConeGeometry(0.04, 0.16, 4)), m, Math.sin(a) * 0.08, 0.07 - Math.abs(a) * 0.04, -0.05 - Math.cos(a) * 0.03, -1.9, 0, -a * 0.6);
      head.add(lock);
    }
    const cap = mesh(ball(0.115, 7), m, 0, 0.025, -0.02);
    cap.scale.set(1, 0.8, 1);
    head.add(cap);
  }
  return f;
}

// ------------------------------------------------------------------ the idol

/** A squat thing in a carved alcove: cross-legged, pot-bellied, horned, clawed hands on its knees; its face rubbed smooth. */
function idol(g: THREE.Group): void {
  const st = mat(0x6e675c), back = mat(0x2a241e), m = mat(0x8a7f68), worn = mat(0xb4a88c), dark = mat(0x4a4236), wax = mat(0xe2d6b8);
  // The alcove: a sill on a base, pillars either side, an arch of wedge stones and a lintel over it.
  g.add(mesh(box(1.0, 1.8, 0.24), back, 0, 1.55, 0.12));
  g.add(mesh(box(1.44, 0.6, 0.52), st, 0, 0.3, 0.26), mesh(box(1.52, 0.1, 0.6), st, 0, 0.65, 0.3));
  for (const x of [-1, 1]) {
    g.add(mesh(box(0.22, 1.7, 0.5), st, x * 0.61, 1.55, 0.25), mesh(box(0.28, 0.08, 0.54), st, x * 0.61, 0.74, 0.27), mesh(box(0.28, 0.08, 0.54), st, x * 0.61, 2.36, 0.27));
    g.add(mesh(box(0.26, 0.42, 0.48), st, x * 0.6, 2.58, 0.24));
  }
  for (let i = 0; i <= 6; i++) {
    const a = (Math.PI * i) / 6, k = i === 3 ? 1.25 : 1;
    g.add(mesh(box(0.25, 0.2 * k, 0.5), st, Math.cos(a) * 0.6, 2.06 + Math.sin(a) * 0.6, 0.25, 0, 0, a + Math.PI / 2));
  }
  g.add(mesh(box(1.5, 0.16, 0.56), st, 0, 2.83, 0.28));
  // Its seat, and the idol on it.
  const y0 = 0.7, z0 = 0.36;
  g.add(mesh(cyl(0.34, 0.37, 0.07, 9), dark, 0, y0 + 0.035, z0));
  const knees = [V(-0.28, y0 + 0.13, z0 + 0.2), V(0.28, y0 + 0.13, z0 + 0.2)];
  for (const [i, k] of knees.entries()) {
    const x = i ? 1 : -1;
    limb(g, V(x * 0.1, y0 + 0.16, z0 - 0.02), k, 0.1, 0.085, m);
    g.add(mesh(ball(0.085, 6), m, k.x, k.y, k.z));
    limb(g, k, V(-x * 0.08, y0 + 0.09, z0 + 0.26 + x * 0.02), 0.075, 0.065, m);
    g.add(mesh(box(0.1, 0.06, 0.15), m, -x * 0.12, y0 + 0.08, z0 + 0.27, 0, x * 1.2, 0));
  }
  const belly = mesh(ball(0.25, 8), m, 0, y0 + 0.32, z0 + 0.03);
  belly.scale.set(1.1, 0.95, 0.95);
  const chest = mesh(ball(0.22, 7), m, 0, y0 + 0.52, z0 - 0.02);
  chest.scale.set(1.35, 0.8, 0.8);
  g.add(belly, chest, mesh(ball(0.02, 4), dark, 0, y0 + 0.3, z0 + 0.265));
  // Long arms from high shoulders, the hands clawed over the knees.
  for (const i of [0, 1]) {
    const x = i ? 1 : -1, sh = V(x * 0.27, y0 + 0.6, z0 - 0.04), el = V(x * 0.4, y0 + 0.38, z0 + 0.02), wr = V(x * 0.31, y0 + 0.26, z0 + 0.2);
    g.add(mesh(ball(0.11, 6), m, sh.x, sh.y, sh.z));
    limb(g, sh, el, 0.075, 0.065, m);
    g.add(mesh(ball(0.065, 6), m, el.x, el.y, el.z));
    limb(g, el, wr, 0.065, 0.05, m);
    hand(g, wr, V(0, -0.6, 1), V(0, -1, -0.3), m, "claw", -x, 1.6, 1.2);
  }
  // A row of beads over the chest.
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.28; g.add(mesh(ball(0.028, 5), dark, Math.sin(a) * 0.2, y0 + 0.5 - Math.cos(a) * 0.1 + 0.08, z0 + 0.17 + Math.cos(a) * 0.02)); }
  // The head: big, sunk between the shoulders, a heavy jaw with tusks, horns sweeping up; the face worn to a polish.
  const head = new THREE.Group();
  head.position.set(0, y0 + 0.78, z0 + 0.02);
  g.add(head);
  const hd = mesh(ball(0.2, 8), m);
  hd.scale.set(1.12, 1, 0.95);
  head.add(hd);
  const face = mesh(ball(0.16, 7), worn, 0, -0.02, 0.07);
  face.scale.set(1, 1, 0.8);
  head.add(face, mesh(box(0.3, 0.06, 0.1), m, 0, 0.06, 0.14, -0.2, 0, 0));
  for (const x of [-1, 1]) head.add(mesh(ball(0.04, 5), mat(0x8e8470), x * 0.06, 0.01, 0.18));
  const nose = mesh(ball(0.045, 5), worn, 0, -0.03, 0.2);
  nose.scale.set(1.1, 0.8, 0.8);
  head.add(nose, mesh(box(0.3, 0.09, 0.15), m, 0, -0.13, 0.1), mesh(box(0.22, 0.02, 0.02), dark, 0, -0.1, 0.18));
  for (const x of [-1, 1]) {
    head.add(mesh(geo("tusk", () => new THREE.ConeGeometry(0.022, 0.1, 4)), wax, x * 0.1, -0.06, 0.16, -0.2, 0, x * -0.2));
    // A horn in pieces, each a little thinner, curling up and out.
    const pts = [V(x * 0.15, 0.1, -0.02), V(x * 0.27, 0.16, -0.05), V(x * 0.34, 0.28, -0.04), V(x * 0.34, 0.4, 0.02), V(x * 0.28, 0.48, 0.07)];
    for (let i = 0; i < 4; i++) limb(head, pts[i], pts[i + 1], 0.055 - i * 0.012, 0.045 - i * 0.012, i % 2 ? dark : m, 6);
    head.add(mesh(ball(0.05, 5), m, x * 0.19, 0.03, 0.0));
  }
  for (let i = -1; i <= 1; i++) head.add(mesh(geo("crest", () => new THREE.ConeGeometry(0.035, 0.14, 4)), dark, i * 0.07, 0.2 - Math.abs(i) * 0.02, -0.04, -0.3, 0, -i * 0.25));
  // Stubs of candles on the sill, long burned out, their wax run down.
  for (const [x, z, h] of [[-0.45, 0.5, 0.1], [-0.38, 0.54, 0.05], [0.42, 0.52, 0.08]]) {
    g.add(mesh(cyl(0.024, 0.028, h, 6), wax, x, 0.7 + h / 2, z));
    const run = mesh(ball(0.04, 5), wax, x + 0.01, 0.705, z);
    run.scale.set(1.2, 0.25, 1);
    g.add(run);
  }
  const h = glow(0xffe08a, 1.6, 0.25);
  h.position.set(0, 1.6, 0.55);
  g.add(h);
}

// ------------------------------------------------------------------ the shade

/** A tall black thing in a torn hooded robe, hanging off the floor: rags trailing, long arms with claws, two coals for eyes. */
function shade(g: THREE.Group): (t: number) => void {
  const body = new THREE.Group(), m = mat(0x0c0a0a), m2 = mat(0x141010, { side: THREE.DoubleSide }), black = mat(0x000000);
  body.add(mesh(robeGeo("shade", [[0, 0.3], [0.44, 0.3], [0.42, 0.55], [0.33, 1.0], [0.25, 1.42], [0.3, 1.66], [0.24, 1.8], [0.1, 1.88], [0, 1.9]], 0.16, 14, 0.25), m));
  // Rags round the hem and from the shoulders, each to stir on its own.
  const rags: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2, r = rag(0.2 + (i % 3) * 0.04, 0.4 + (i % 4) * 0.08, i, m2);
    r.position.set(Math.sin(a) * 0.38, 0.55, Math.cos(a) * 0.38);
    r.rotation.set(0.1, a, 0);
    rags.push(r);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5, r = rag(0.24, 0.55 + (i % 2) * 0.2, i + 20, m2);
    r.position.set(Math.sin(a) * 0.29, 1.72, Math.cos(a) * 0.26);
    r.rotation.set(0.22, a, 0);
    rags.push(r);
  }
  body.add(...rags);
  // The hood, tall and pointed, tipped forward over a face that isn't there.
  body.add(mesh(ball(0.25, 8), m, 0, 1.95, -0.02));
  body.add(mesh(geo("shadepeak", () => new THREE.ConeGeometry(0.22, 0.5, 8)), m, 0, 2.17, -0.08, -0.45, 0, 0));
  const voidm = mesh(ball(0.16, 8), black, 0, 1.92, 0.12);
  voidm.scale.set(1, 1.15, 0.7);
  body.add(voidm, mesh(geo("shaderim", () => new THREE.TorusGeometry(0.16, 0.045, 4, 10)), m, 0, 1.93, 0.17, -0.15, 0, 0));
  for (const s of [-1, 1]) {
    const eye = mesh(ball(0.035, 5), glowMat(0xff4020, 1), s * 0.065, 1.95, 0.24, 0, 0, s * 0.35);
    eye.scale.set(1.5, 0.6, 1);
    const shine = glow(0xff3010, 0.22, 0.6);
    shine.position.set(s * 0.065, 1.95, 0.27);
    body.add(eye, shine);
  }
  // Long thin arms hanging forward, sleeves in tatters, clawed fingers.
  for (const s of [-1, 1]) {
    const sh = V(s * 0.31, 1.68, 0), el = V(s * 0.42, 1.22, 0.12), wr = V(s * 0.34, 0.9, 0.3);
    limb(body, sh, el, 0.08, 0.06, m);
    limb(body, el, wr, 0.07, 0.035, m);
    const sl = rag(0.16, 0.45, s + 9, m2);
    sl.position.copy(el).add(V(0, -0.02, 0));
    sl.rotation.set(0.5, s * 0.3, 0);
    rags.push(sl);
    body.add(sl);
    hand(body, wr, V(-s * 0.1, -1, 0.35), V(s * 0.3, 0, -1), m, "claw", s, 1.4, 1.7);
  }
  g.add(body);
  return (t) => {
    body.rotation.z = Math.sin(t * 0.6) * 0.06;
    body.position.z = Math.sin(t * 0.4) * 0.2;
    rags.forEach((r, i) => { r.rotation.x = 0.15 + Math.sin(t * 1.3 + i * 1.7) * 0.12; });
  };
}

// ------------------------------------------------------------------ the tablet

/** A stele on a base against the wall: its top corner broken away, chipped, cracked, rows of writing cut into it. */
function tablet(g: THREE.Group, ctx: Parameters<Build>[1]): void {
  const st = mat(0x7a746a), base = mat(0x625d55), moss = mat(0x55603f);
  g.add(mesh(box(1.34, 0.38, 0.44), base, 0, 0.19, 0.22), mesh(box(1.24, 0.07, 0.38), base, 0, 0.415, 0.2));
  const slab = geo("stele", () => {
    const s = new THREE.Shape(), pts = [[-0.55, 0], [0.55, 0], [0.56, 0.7], [0.53, 0.76], [0.56, 0.82], [0.55, 1.25], [0.47, 1.42], [0.32, 1.58], [0.12, 1.66], [0.02, 1.62], [-0.06, 1.5], [-0.14, 1.53], [-0.24, 1.4], [-0.32, 1.42], [-0.44, 1.3], [-0.52, 1.28], [-0.56, 1.1], [-0.55, 0.4], [-0.53, 0.35], [-0.555, 0.3]];
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    return new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.025, bevelSegments: 1 });
  });
  g.add(mesh(slab, st, 0, 0.45, 0.03));
  // The broken-off corner, and chips, on the floor.
  const piece = mesh(geo("stelebit", () => new THREE.DodecahedronGeometry(0.16, 0)), st, -0.62, 0.08, 0.6, 0.5, 0.3, 0.2);
  piece.scale.set(1.2, 0.5, 0.9);
  g.add(piece);
  for (const [x, z, s] of [[-0.35, 0.6, 0.8], [0.5, 0.55, 0.6], [-0.75, 0.35, 0.5]]) { const r = mesh(rubble(), st, x, 0.03 * s, z, x, z, 0); r.scale.setScalar(s); g.add(r); }
  for (const [x, z] of [[-0.5, 0.42], [0.45, 0.44]]) { const p = mesh(ball(0.1, 5), moss, x, 0.4, z); p.scale.set(1.3, 0.25, 0.8); g.add(p); }
  // The writing: rows of cut marks, each shadowed above and caught by the light below, and a crack through them.
  const t = drawing(ctx, 0.92, 1.2, 192, (c, W, H) => {
    let seed = 11;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 18; y < H - 14; y += 15) {
      let x = 14 + r() * 6;
      const end = W - 14 - ((y * 7) % 26);
      while (x < end) {
        const l = Math.min(end - x, 6 + r() * 24);
        c.fillStyle = "rgba(30,26,22,0.85)"; c.fillRect(x, y, l, 3);
        c.fillStyle = "rgba(200,192,176,0.35)"; c.fillRect(x, y + 3, l, 1.5);
        x += l + 5 + r() * 4;
      }
    }
    c.strokeStyle = "rgba(24,20,16,0.95)"; c.lineWidth = 2.5; c.beginPath();
    c.moveTo(W * 0.42, 0); c.lineTo(W * 0.47, H * 0.12); c.lineTo(W * 0.4, H * 0.24); c.lineTo(W * 0.5, H * 0.4); c.lineTo(W * 0.46, H * 0.52); c.lineTo(W * 0.56, H * 0.7);
    c.moveTo(W * 0.4, H * 0.24); c.lineTo(W * 0.3, H * 0.31);
    c.stroke();
  });
  t.position.set(0, 1.27, 0.196);
  g.add(t);
}

// ------------------------------------------------------------------ the mark

/** A groove worn into the floor: polished smooth round its edge, dark in the bottom; it glows when the shadow finds it. */
function mark(pc: Piece, g: THREE.Group): (t: number) => void {
  const ragged = (k: string, r: number, n: number, seed: number) => geo(`mark${k}`, () => {
    const s = new THREE.Shape();
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, w = r * (1 + 0.07 * Math.sin(a * 5 + seed) + 0.04 * Math.sin(a * 11)); i ? s.lineTo(Math.cos(a) * w, Math.sin(a) * w) : s.moveTo(Math.cos(a) * w, Math.sin(a) * w); }
    return new THREE.ShapeGeometry(s);
  });
  const rim = mesh(ragged("rim", 0.5, 18, 1), mat(0x37322c), 0, 0.012, 0, -Math.PI / 2);
  rim.scale.set(0.75, 1.55, 1);
  const groove = mesh(ragged("groove", 0.5, 16, 3), mat(0x241f1a), 0, 0.018, 0, -Math.PI / 2);
  groove.scale.set(0.5, 1.4, 1);
  const deep = mesh(ragged("deep", 0.5, 12, 5), mat(0x15110d), 0, 0.022, 0, -Math.PI / 2);
  deep.scale.set(0.26, 1.05, 1);
  g.add(rim, groove, deep);
  // Chips and grit kicked out of it.
  for (const [x, z, s] of [[0.34, 0.5, 0.5], [-0.3, -0.6, 0.4], [0.38, -0.3, 0.35]]) { const r = mesh(rubble(), mat(0x5a544c), x, 0.015, z, x, z, 0); r.scale.set(s, s * 0.5, s); g.add(r); }
  const shine = glow(0xffc040, 1.2, 0);
  shine.position.y = 0.1;
  g.add(shine);
  return () => {
    const on = !!pc.s.done;
    (groove.material as THREE.MeshStandardMaterial) = on ? mat(0x241f1a, { emissive: 0x403000 }) : mat(0x241f1a);
    (deep.material as THREE.MeshStandardMaterial) = on ? mat(0x15110d, { emissive: 0x684800 }) : mat(0x15110d);
    shine.material.opacity = on ? 0.35 : 0;
  };
}

// ------------------------------------------------------------------ the builders

export const MODELS: Partial<Record<Piece["kind"], Build>> = {
  statue(pc, ctx, g) { g.add(statue(pc.s.pose === "speak" ? "speak" : "point")); },
  victim(pc, ctx, g) { const f = victim(Number(pc.s.p) || 0); f.rotation.y = Math.PI; g.add(f); },
  idol(pc, ctx, g) { idol(g); },
  shade(pc, ctx, g) { return shade(g); },
  tablet(pc, ctx, g) { tablet(g, ctx); },
  mark(pc, ctx, g) { return mark(pc, g); },
};
