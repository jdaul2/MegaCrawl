// Soft shadows on the floor under creatures. They follow its unevenness, and grow fainter and wider the higher somebody is above it.
import * as THREE from "three";

/** Squares along each side of the patch that lies on the floor. */
const N = 8;
/** How dark it is at most. */
const DARK = 0.8;

let texture: THREE.Texture | undefined;
function soft(): THREE.Texture {
  if (texture) return texture;
  const size = 64, px = new Uint8Array(size * size * 4);
  // Dark to about where the feet are, then fading.
  const stops = [[0, 1], [0.35, 0.9], [0.55, 0.6], [0.75, 0.25], [0.9, 0.06], [1, 0]];
  for (let y = 0, i = 3; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const r = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31), k = Math.max(1, stops.findIndex(([at]) => r <= at)), [r0, a0] = stops[k - 1], [r1, a1] = stops[k];
    px[i] = 255 * (a0 + (a1 - a0) * (r - r0) / (r1 - r0));
  }
  texture = new THREE.DataTexture(px, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class Shadow {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private key = "";

  /** `wide`, `long`: half of what it covers, sideways and from front to back. */
  constructor(private wide: number, private long: number) {
    const mat = new THREE.MeshBasicMaterial({ map: soft(), transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, N, N), mat);
    // Its corners are where they are in the world.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  /**
   * Below (x, z), turned by `yaw`. `up`: height above the floor. `strength`: 0 to 1. `fallen`: how far it has fallen over, from
   * 0 to 1, in which direction, and how tall it was.
   */
  update(x: number, z: number, yaw: number, up: number, strength: number, ground: (x: number, z: number) => number, fallen?: { k: number; x: number; z: number; tall: number }): void {
    const a = DARK * strength / (1 + Math.max(0, up) * 0.9), grow = 1 + Math.min(1.2, Math.max(0, up) * 0.3);
    this.mesh.visible = a > 0.02;
    if (!this.mesh.visible) return;
    this.mesh.material.opacity = a;
    let w = this.wide * grow, l = this.long * grow;
    if (fallen && fallen.k > 0) {
      // It lies there at its full length.
      const half = (fallen.tall / 2) * fallen.k;
      x += fallen.x * half;
      z += fallen.z * half;
      yaw += Math.atan2(Math.sin(Math.atan2(fallen.x, fallen.z) - yaw), Math.cos(Math.atan2(fallen.x, fallen.z) - yaw)) * fallen.k;
      l += (Math.max(l, fallen.tall * 0.65) - l) * fallen.k;
    }
    const key = `${x.toFixed(3)} ${z.toFixed(3)} ${yaw.toFixed(2)} ${w.toFixed(2)} ${l.toFixed(2)}`;
    if (key === this.key) return;
    this.key = key;
    const at = this.mesh.geometry.attributes.position as THREE.BufferAttribute, s = Math.sin(yaw), c = Math.cos(yaw);
    for (let j = 0, i = 0; j <= N; j++) for (let k = 0; k <= N; k++, i++) {
      // Rows towards the front, so that the faces look up.
      const u = (k / N - 0.5) * 2 * w, v = (j / N - 0.5) * 2 * l, px = x + u * c + v * s, pz = z - u * s + v * c;
      at.setXYZ(i, px, ground(px, pz) + 0.015, pz);
    }
    at.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
