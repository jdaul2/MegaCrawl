// What hangs loose, or grows, moves when somebody passes close by or something goes off near it: banners, chains, webs, vines, grass.
import * as THREE from "three";

const RINGS = 3;
/** Who passes: x, z, how briskly, and the time; what went off: x, z, how long ago, how strong. Shared by everything that sways. */
const shared = { uWho: { value: new THREE.Vector4(0, 0, 0, 0) }, uBlast: { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 99, 0)) } };
const last = { x: 0, z: 0 };
let turn = 0;

/** Each frame: where you are, in world units. */
export function stir(dt: number, x: number, z: number): void {
  const w = shared.uWho.value, v = dt > 0 ? Math.min(1, Math.hypot(x - last.x, z - last.z) / dt / 5) : 0;
  w.x = last.x = x;
  w.y = last.z = z;
  // It is stirred at once, and takes a while to hang still again.
  w.z += (v - w.z) * Math.min(1, dt * (v > w.z ? 8 : 1.1));
  w.w += dt;
  for (const b of shared.uBlast.value) b.z += dt;
}

/** Something went off, in world units. */
export function gust(x: number, z: number, power: number): void { shared.uBlast.value[turn++ % RINGS].set(x, z, 0, power); }

/** How loose each point of a shape is: the further from where it hangs (or grows), the more. */
export function loosen(g: THREE.BufferGeometry, hangs: boolean): THREE.BufferGeometry {
  if (g.attributes.aLoose) return g;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!, p = g.attributes.position, a = new Float32Array(p.count), h = Math.max(0.01, max.y - min.y);
  for (let i = 0; i < p.count; i++) { const k = (p.getY(i) - min.y) / h; a[i] = (hangs ? 1 - k : k) ** 1.5; }
  g.setAttribute("aLoose", new THREE.BufferAttribute(a, 1));
  return g;
}

/** Lets an instanced material sway. `far`: how far its loose end goes, in world units. `wall`: it hangs on a wall behind it (its own -z), and only swings out from that. */
export function swaying<M extends THREE.MeshStandardMaterial>(m: M, far: number, wall = false): M {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey?.() ?? "";
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
attribute float aLoose;
uniform vec4 uWho;
uniform vec4 uBlast[${RINGS}];
vec2 swayAt(vec2 at) {
  vec2 d = at - uWho.xy;
  float near = exp(-dot(d, d) * 0.35) * uWho.z, t = uWho.w;
  vec2 o = vec2(sin(t * 0.9 + at.x * 1.7 + at.y), cos(t * 0.7 + at.y * 1.9)) * 0.05;
  o += normalize(d + vec2(0.001)) * near * (0.55 + 0.45 * sin(t * 6.5 + at.x * 3.0));
  for (int i = 0; i < ${RINGS}; i++) {
    vec2 b = at - uBlast[i].xy;
    float a = uBlast[i].z - length(b) * 0.06;
    if (a > 0.0 && a < 4.0) o += normalize(b + vec2(0.001)) * uBlast[i].w * exp(-dot(b, b) * 0.02 - a * 1.5) * cos(a * 8.0) * 1.6;
  }
  return o;
}`).replace("#include <project_vertex>", `vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelMatrix * mvPosition;
#ifdef USE_INSTANCING
vec2 swayPin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
#else
vec2 swayPin = mvPosition.xz;
#endif
vec2 swayBy = swayAt(swayPin) * aLoose * ${far.toFixed(2)};${wall ? `
#ifdef USE_INSTANCING
vec2 swayOut = normalize((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xz);
float swayIn = dot(swayBy, swayOut);
swayBy += swayOut * (abs(swayIn) - swayIn);
#endif` : ""}
mvPosition.xz += swayBy;
mvPosition.y += dot(swayBy, swayBy) * 0.5 * step(0.5, aLoose);
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => `${key}sway${far}${wall}`;
  return m;
}
