// What models are made of, seen from near: skin, fur, scales, cloth, leather, metal, wood and so on. Each has a small tiling
// texture, made once, with relief and stains in it. It is laid on from three sides, so models need no texture coordinates.
import * as THREE from "three";
import { ask } from "./crew";
import { GRAIN, type Surface } from "./graincore";

export type { Surface } from "./graincore";

interface Look {
  /** Repeats in one unit of length, how strongly light and shade are painted on, and how much the colour drifts between warm and cold. */
  size: number; paint: number; stain: number;
  /** Painted reflections, as metal and wet things have them. */
  shine: number;
  roughness: number;
  /** Light on the edges. */
  rim: number;
  /** Backs darker than bellies. */
  belly?: number;
}
/** Surfaces are mostly flat colour: how much is left of the strokes and of the stains. */
const STROKES = 0.4, STAINS = 0.35;
const LOOKS: Record<Surface, Look> = {
  skin: { size: 1.4, paint: 0.6, stain: 0.5, shine: 0.06, roughness: 0.9, rim: 0.4 },
  fur: { size: 1.7, paint: 0.85, stain: 0.5, shine: 0, roughness: 1, rim: 0.5, belly: 0.45 },
  hair: { size: 2, paint: 0.9, stain: 0.4, shine: 0.1, roughness: 1, rim: 0.35 },
  scale: { size: 1.6, paint: 0.85, stain: 0.5, shine: 0.1, roughness: 0.9, rim: 0.4, belly: 0.5 },
  chitin: { size: 1.5, paint: 0.6, stain: 0.45, shine: 0.3, roughness: 0.8, rim: 0.45 },
  cloth: { size: 1.3, paint: 0.7, stain: 0.35, shine: 0, roughness: 1, rim: 0.3 },
  leather: { size: 1.8, paint: 0.75, stain: 0.45, shine: 0.1, roughness: 0.95, rim: 0.25 },
  metal: { size: 1.5, paint: 0.6, stain: 0.35, shine: 1, roughness: 0.7, rim: 0.3 },
  mail: { size: 2, paint: 1, stain: 0.35, shine: 0.5, roughness: 0.8, rim: 0.2 },
  wood: { size: 1.7, paint: 0.85, stain: 0.5, shine: 0, roughness: 1, rim: 0.2 },
  bone: { size: 1.7, paint: 0.7, stain: 0.6, shine: 0.05, roughness: 1, rim: 0.3 },
  stone: { size: 1.1, paint: 0.8, stain: 0.45, shine: 0, roughness: 1, rim: 0.2 },
  slime: { size: 1.1, paint: 0.45, stain: 0.35, shine: 0.6, roughness: 0.5, rim: 0.9 },
  paper: { size: 1.9, paint: 0.5, stain: 0.5, shine: 0, roughness: 1, rim: 0.15 },
  leaf: { size: 1.1, paint: 1, stain: 0.5, shine: 0, roughness: 1, rim: 0.25 },
  glass: { size: 1.1, paint: 0.2, stain: 0.1, shine: 0.9, roughness: 0.3, rim: 0.9 },
};

// ------------------------------------------------------------------ textures

const made = new Map<Surface, THREE.DataTexture>();
/** Painted light in red and green, height in blue, large stains in alpha: even at first, until it has been worked out. */
function grain(s: Surface): THREE.DataTexture {
  const hit = made.get(s);
  if (hit) return hit;
  const px = new Uint8Array(GRAIN * GRAIN * 4).fill(128), t = new THREE.DataTexture(px, GRAIN, GRAIN);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  made.set(s, t);
  ask({ grain: s }, (r) => { px.set(r as Uint8Array); t.needsUpdate = true; });
  return t;
}

let sheen: THREE.DataTexture | undefined;
/** Something for metal to reflect: torchlight on one side, cold light on the other, dark below. */
export function reflections(): THREE.Texture {
  if (sheen) return sheen;
  const w = 128, h = 64, px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const up = y / (h - 1), a = (x / w) * Math.PI * 2;
    const spot = (at: number, high: number, size: number) => Math.exp(-((1 - Math.cos(a - at)) * 2 + ((up - high) * 4) ** 2) / size);
    const warm = spot(1, 0.66, 0.16) + 0.5 * spot(2.7, 0.6, 0.05), cold = spot(4, 0.75, 0.22) + 0.4 * spot(5.5, 0.62, 0.04), base = 18 + 60 * up ** 2 + 34 * Math.exp(-(((up - 0.52) * 16) ** 2));
    px.set([base + 235 * warm + 110 * cold, base + 180 * warm + 140 * cold, base * 1.1 + 110 * warm + 190 * cold, 255].map((v) => Math.min(255, v)), (y * w + x) * 4);
  }
  sheen = new THREE.DataTexture(px, w, h);
  sheen.mapping = THREE.EquirectangularReflectionMapping;
  sheen.colorSpace = THREE.SRGBColorSpace;
  sheen.magFilter = sheen.minFilter = THREE.LinearFilter;
  sheen.needsUpdate = true;
  return sheen;
}

// ------------------------------------------------------------------ materials

const VERT = `
varying vec3 vRest; varying vec3 vRestN; varying vec3 vOcc;
uniform float looseScale;
#ifdef MIXED
varying float vWood;
#endif
#ifndef LOOSE
attribute vec3 rest; attribute vec3 restN; attribute vec3 occ;
#endif`;
const VERT_AT = `
#ifdef MIXED
vWood = uv.x;
#endif
#ifdef LOOSE
vRest = position * looseScale; vRestN = normal; vOcc = vec3(0.0, 0.6, 0.4);
#else
vRest = rest; vRestN = restN; vOcc = occ;
#endif`;
const FRAG = `
varying vec3 vRest; varying vec3 vRestN; varying vec3 vOcc;
uniform sampler2D grainMap;
#ifdef MIXED
varying float vWood; uniform sampler2D grainWood;
vec4 strokes(vec2 q) { return vWood > 0.5 ? texture2D(grainWood, q) : texture2D(grainMap, q); }
#else
#define strokes(q) texture2D(grainMap, q)
#endif
uniform vec4 grainA; uniform vec4 grainB;
vec4 grainT;
void readGrain() {
  vec3 p = vRest, n = normalize(vRestN + 1e-5);
  // Hair and scales run along the body.
  if (grainB.z > 0.5) { p = p.xzy; n = n.xzy; }
  vec3 w = pow(abs(n), vec3(7.0)); w /= w.x + w.y + w.z;
  p *= grainA.x;
  grainT = strokes(p.zy) * w.x + strokes(p.xz) * w.y + strokes(p.xy) * w.z;
  p *= 0.31;
  grainT.a = texture2D(grainMap, p.zy + 0.37).a * w.x + texture2D(grainMap, p.xz + 0.11).a * w.y + texture2D(grainMap, p.xy + 0.73).a * w.z;
}`;

/**
 * Makes a material look painted, as `s`. `loose`: for geometry that `sculpt` hasn't prepared; `scale` is its size in the world.
 * `along`: it lies along z rather than hangs down. `mixed`: where `uv.x` is 1 it is wood instead.
 */
export function surface<M extends THREE.MeshStandardMaterial>(m: M, s: Surface, o: { loose?: boolean; scale?: number; along?: boolean; mixed?: boolean } = {}): M {
  const L = LOOKS[s];
  const uniforms = {
    grainMap: { value: grain(s) }, grainA: { value: new THREE.Vector4(L.size, L.paint * STROKES, L.stain * STAINS, L.shine) },
    grainB: { value: new THREE.Vector4(L.rim, L.belly ?? 0, o.along ? 1 : 0, 0) }, looseScale: { value: o.scale ?? 1 }, ...(o.mixed ? { grainWood: { value: grain("wood") } } : {}),
  };
  m.userData.surface = s;
  // Light is painted on; what metal shows isn't around it.
  m.metalness = 0;
  if (o.mixed) m.defines = { ...m.defines, MIXED: "" };
  if (o.loose) m.defines = { ...m.defines, LOOSE: "" };
  m.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, uniforms);
    p.vertexShader = p.vertexShader.replace("#include <common>", `#include <common>${VERT}`).replace("#include <begin_vertex>", `#include <begin_vertex>${VERT_AT}`);
    p.fragmentShader = p.fragmentShader.replace("#include <common>", `#include <common>${FRAG}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
  readGrain();
  float dent = 1.0 - vOcc.x, up = normalize(vRestN + 1e-5).y, stroke = (grainT.r - 0.5) * 2.0;
  vec3 own = diffuseColor.rgb * (1.0 - 0.38 * min(1.0, grainA.w));
  // Shade is a richer, colder version of the colour; light a paler, warmer one.
  float tone = grainA.y * stroke + 0.36 * up + 0.75 * (vOcc.y - 0.55) + 0.35 * (vOcc.z - 0.45);
  tone -= grainB.y * 0.9 * up * (up > 0.0 ? 0.55 : 1.0);
  vec3 deep = own * mix(own, vec3(1.0), 0.25) * vec3(0.5, 0.52, 0.72), pale = own * vec3(1.45, 1.32, 1.12) + 0.035;
  diffuseColor.rgb = tone < 0.0 ? mix(own, deep, min(1.0, -tone * 1.25)) : mix(own, pale, min(1.25, tone * 1.15));
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.72, 0.92, 1.14), vec3(1.2, 1.02, 0.82), smoothstep(0.3, 0.7, grainT.a)), grainA.z * 0.7);
  // Folds are painted nearly black.
  diffuseColor.rgb *= mix(vec3(0.16, 0.13, 0.2), vec3(1.0), pow(dent, 1.35));`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
  vec3 eyeward = normalize(vViewPosition);
  float edge = 1.0 - saturate(dot(normal, eyeward));
  vec3 lit = reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * 0.7;
  reflectedLight.indirectDiffuse += smoothstep(0.55, 0.95, edge) * grainB.x * dent * lit * vec3(0.85, 1.0, 1.25);
  if (grainA.w > 0.0) {
    // A picture of a bright sky over dark ground, wrapped around the thing: how metal was done when nothing could reflect.
    vec3 bounce = reflect(-eyeward, normal);
    float sky = bounce.y + 0.08 * stroke + 0.1 * (grainT.a - 0.5), band = smoothstep(0.02, 0.16, sky) * (1.0 - 0.6 * smoothstep(0.3, 0.75, sky)), spot = smoothstep(0.8, 0.97, dot(normal, normalize(vec3(-0.35, 0.6, 0.72))) + 0.05 * stroke);
    reflectedLight.indirectDiffuse *= 1.0 - 0.45 * min(1.0, grainA.w) * smoothstep(0.05, -0.3, sky);
    reflectedLight.indirectDiffuse += grainA.w * dent * (band * 0.62 * lit + spot * (lit * 1.1 + 0.1 * dot(lit, vec3(0.6))));
  }`);
  };
  m.customProgramCacheKey = () => "painted";
  // A copy would come without the paint.
  m.clone = () => surface((Object.getPrototypeOf(m) as M).clone.call(m) as M, s, o);
  return m;
}
/** The usual roughness of it. */
export const roughnessOf = (s: Surface): number => LOOKS[s].roughness;

/** A thing's material, for geometry that is used as it is. */
export function stuff(s: Surface, color: number, extra: THREE.MeshStandardMaterialParameters = {}, scale = 1): THREE.MeshStandardMaterial {
  return surface(new THREE.MeshStandardMaterial({ color, roughness: LOOKS[s].roughness, ...extra }), s, { loose: true, scale });
}
