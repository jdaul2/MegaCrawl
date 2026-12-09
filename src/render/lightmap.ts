// Baked light on the screen: every lit material looks up the light where it is, in a grid that lightcore.ts worked out for the
// level. So creatures and things have it too, wherever they go.
import * as THREE from "three";
import { ask } from "./crew";
import { type Bake, type Baked, BRIGHTEST, FINE, LAYER } from "./lightcore";

function volume(px: Uint8Array, x: number, y: number, z: number): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(px as Uint8Array<ArrayBuffer>, x, y, z);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
/** The same for all materials. `bakedOn` is 0 while there is nothing yet. */
export const shared = {
  bakedLight: { value: volume(new Uint8Array([0, 0, 0, 255]), 1, 1, 1) },
  bakedFrom: { value: volume(new Uint8Array([128, 128, 128, 255]), 1, 1, 1) },
  bakedBase: { value: new THREE.Vector3() },
  bakedSize: { value: new THREE.Vector3(1, 1, 1) },
  bakedOn: { value: 0 },
  /** 1 near the surface, less in the depths. */
  bakedDim: { value: 1 },
};

const { ShaderChunk } = THREE, swap = (chunk: "lights_pars_begin" | "lights_fragment_begin", from: string, to: string) => {
  if (!ShaderChunk[chunk].includes(from)) throw new Error(`three.js has changed: ${from}`);
  ShaderChunk[chunk] = ShaderChunk[chunk].replace(from, () => to);
};
ShaderChunk.lights_pars_begin += `
uniform sampler3D bakedLight; uniform sampler3D bakedFrom; uniform vec3 bakedBase; uniform vec3 bakedSize; uniform float bakedOn; uniform float bakedDim;
`;
// The place and the way the surface faces, in the world; it is looked up a little in front of the surface.
swap("lights_fragment_begin", "vec3 geometryClearcoatNormal = vec3( 0.0 );", `vec3 geometryClearcoatNormal = vec3( 0.0 );
vec3 bakedN = normalize( normal * mat3( viewMatrix ) );
vec3 bakedP = ( cameraPosition - vViewPosition * mat3( viewMatrix ) + bakedN * 0.22 - bakedBase ) / bakedSize;
vec4 bakedA = texture( bakedLight, bakedP ), bakedB = texture( bakedFrom, bakedP );
vec3 bakedD = bakedB.rgb * 2.0 - 1.0;
float bakedOne = min( 1.0, length( bakedD ) );
// Light from one side leaves the other dark; light from everywhere doesn't.
vec3 bakedSum = bakedA.rgb * bakedA.rgb * ${BRIGHTEST.toFixed(1)} * bakedOn;
vec3 bakedIn = bakedSum * ( 0.55 * ( 1.0 - bakedOne ) + 0.12 + 0.95 * max( 0.0, dot( bakedN, bakedD ) ) );
// Right beside a lamp it doesn't get any brighter.
bakedIn /= 1.0 + 0.14 * max( bakedIn.r, max( bakedIn.g, bakedIn.b ) );
// Corners are dark, and so is what the sun doesn't reach.
float bakedSun = mix( 1.0, bakedA.a, bakedOn ), bakedOpen = mix( 1.0, ( smoothstep( 0.15, 0.95, bakedB.a ) * 0.85 + 0.28 ) * ( 0.62 + 0.38 * bakedA.a ), bakedOn );
#ifdef TILE_GLOW
// Tiles shine by themselves, or they'd be too dark; as much as there is light on them.
totalEmissiveRadiance *= mix( vec3( bakedDim ), bakedOpen * ( GLOOM * bakedDim + 0.7 * bakedIn ), bakedOn );
#endif
`);
swap("lights_fragment_begin", "getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= bakedSun;");
swap("lights_fragment_begin", "getAmbientLightIrradiance( ambientLightColor );", "getAmbientLightIrradiance( ambientLightColor ) * bakedOpen + bakedIn;");
swap("lights_fragment_begin", "irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );", "irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal ) * bakedOpen;");

// Every material gets them, also those that change their shaders themselves.
type Hook = THREE.Material["onBeforeCompile"];
const hooks = new WeakMap<THREE.Material, Hook>(), plain: Hook = () => {};
Object.defineProperty(THREE.Material.prototype, "onBeforeCompile", {
  configurable: true,
  get(this: THREE.Material): Hook {
    const own = hooks.get(this) ?? plain;
    const f: Hook = (s, r) => {
      if (s.fragmentShader.includes("lights_pars_begin")) Object.assign(s.uniforms, shared);
      own.call(this, s, r);
    };
    f.toString = () => own.toString();
    return f;
  },
  set(this: THREE.Material, f: Hook) { hooks.set(this, f); },
});

/** For tiles and scenery that shine by themselves: only as much as there is light. `gloom`: what is left in the dark. */
export function glowsWithLight<M extends THREE.MeshStandardMaterial>(m: M, gloom = 0.72): M {
  m.defines = { ...m.defines, TILE_GLOW: "", GLOOM: gloom.toFixed(2) };
  return m;
}

let owner: object | undefined;
/** Has the light of a level worked out, and shows it when it is there. `whose`: what it belongs to; while that stays the same the old light stays too. */
export function light(whose: object, b: Bake): void {
  if (owner !== whose) { owner = whose; shared.bakedOn.value = 0; ready = false; }
  waiting = b;
  if (!busy) begin();
}
/** One at a time, and always the newest: what was asked for in between no longer matters. */
function begin(): void {
  const b = waiting!, whose = owner;
  waiting = undefined;
  busy = true;
  ask({ bake: b }, (w) => {
    busy = false;
    if (whose === owner) show(b, w as Baked);
    if (waiting) begin();
  });
}
function show(b: Bake, { nx, ny, nz, base, light, from }: Baked): void {
  const step = b.tile / FINE;
  shared.bakedLight.value.dispose();
  shared.bakedFrom.value.dispose();
  shared.bakedLight.value = volume(light, nx, ny, nz);
  shared.bakedFrom.value = volume(from, nx, ny, nz);
  shared.bakedBase.value.set(0, base, 0);
  shared.bakedSize.value.set(nx * step, ny * LAYER, nz * step);
  ready = true;
}
let ready = false, busy = false, waiting: Bake | undefined;
/** It comes up softly. */
export function brighten(dt: number): void {
  if (ready) shared.bakedOn.value = Math.min(1, shared.bakedOn.value + dt * 3);
}
