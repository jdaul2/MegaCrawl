// The vines of an entangling weapon: they shoot up around whatever it holds, and wither when they let go.
import * as THREE from "three";
import { stuff } from "./surface";

let shared: { stems: THREE.BufferGeometry[]; leaf: THREE.BufferGeometry } | undefined;

/** Three stems that wind up around a body of radius 1 and height 1, and a leaf. */
function shapes(): NonNullable<typeof shared> {
  if (shared) return shared;
  const stems = [0, 1, 2].map((i) => {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 22; k++) {
      const t = k / 22, a = i * 2.1 + t * (5.5 + i) * (i === 1 ? -1 : 1), r = 1.25 - 0.4 * Math.sin(Math.min(1, t * 1.5) * Math.PI / 2);
      pts.push(new THREE.Vector3(Math.cos(a) * r, t * (1 - i * 0.14), Math.sin(a) * r));
    }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.075, 6);
    // Thinner towards the tip.
    const p = g.attributes.position, c = new THREE.CatmullRomCurve3(pts);
    for (let v = 0; v < p.count; v++) {
      const t = Math.floor(v / 7) / 60, m = c.getPointAt(Math.min(1, t)), k = 1 - t * 0.75;
      p.setXYZ(v, m.x + (p.getX(v) - m.x) * k, m.y + (p.getY(v) - m.y) * k, m.z + (p.getZ(v) - m.z) * k);
    }
    g.computeVertexNormals();
    g.userData.shared = true;
    return g;
  });
  const leaf = new THREE.SphereGeometry(1, 6, 4);
  leaf.scale(0.13, 0.025, 0.07);
  leaf.userData.shared = true;
  shared = { stems, leaf };
  return shared;
}

function build(): THREE.Group {
  const { stems, leaf } = shapes(), g = new THREE.Group();
  const bark = stuff("wood", 0x3f6a22, {}, 2), green = stuff("chitin", 0x5f9a30, {}, 2);
  for (const s of stems) {
    g.add(new THREE.Mesh(s, bark));
    const p = s.attributes.position;
    for (let k = 4; k < 58; k += 7) {
      const l = new THREE.Mesh(leaf, green), v = k * 7;
      l.position.set(p.getX(v) * 1.06, p.getY(v), p.getZ(v) * 1.06);
      l.rotation.set(0.5, k * 1.7, 0.4);
      g.add(l);
    }
  }
  g.name = "vines";
  return g;
}

/** Keeps the vines around a monster's model in step with whether it is held. */
export function updateVines(root: THREE.Group | THREE.Object3D, held: boolean, top: number, size: number, rise: number, dt: number): void {
  let v = root.getObjectByName("vines");
  if (!v) {
    if (!held) return;
    v = build();
    v.userData.grown = 0;
    root.add(v);
  }
  const grown = v.userData.grown = Math.max(0, Math.min(1, v.userData.grown + (held ? dt / 0.25 : -dt / 0.4)));
  if (grown <= 0) {
    root.remove(v);
    const done = new Set<THREE.Material>();
    v.traverse((o) => { if (o instanceof THREE.Mesh) done.add(o.material as THREE.Material); });
    for (const m of done) m.dispose();
    return;
  }
  const r = 0.3 + 0.2 * size, e = 1 - (1 - grown) ** 2;
  v.position.y = -rise;
  v.scale.set(r * (1.3 - 0.3 * e), Math.max(0.01, (Math.min(top * 0.75, 2.2) + rise) * e), r * (1.3 - 0.3 * e));
}
