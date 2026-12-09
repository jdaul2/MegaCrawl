// The sky: a gradient with drifting clouds, stars and a sun or moon. A dome for outdoor branches, and a material for the
// surfaces that close windows and balconies indoors (outlook.ts).
import * as THREE from "three";
import type { Sky } from "./themes";

const VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The same sky on any surface: coloured by the direction from the camera. */
const PORTAL_VERT = `
varying vec3 vDir;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vDir = p.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const FRAG = `
uniform vec3 uZenith, uHorizon, uSun, uCloud, uSunDir;
uniform float uTime, uSunSize, uStars, uClouds, uSwirl;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  // The haze stays level with the fog up to the height of distant cliffs, so they fade into it.
  vec3 c = mix(uHorizon, uZenith, pow(clamp((h - 0.1) / 0.9, 0.0, 1.0), 0.65));
  float s = max(dot(d, uSunDir), 0.0);
  // Stars sit on a grid of direction cells; each twinkles at its own rate.
  if (uStars > 0.0) {
    vec2 g = vec2(atan(d.z, d.x) * 45.0, d.y * 75.0), cell = floor(g);
    float r = hash(cell);
    vec2 o = fract(g) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
    float star = step(0.93, r) * smoothstep(0.16, 0.0, length(o)) * (0.65 + 0.35 * sin(uTime * (1.0 + r * 3.0) + r * 90.0));
    c += vec3(0.85, 0.9, 1.0) * star * uStars * smoothstep(0.05, 0.35, h);
  }
  c += uSun * (smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.8, s) * 1.6 + pow(s, 180.0) * 0.5 + pow(s, 10.0) * 0.14);
  if (uClouds > 0.0) {
    vec2 p = d.xz / (h + 0.18) * 1.3;
    float a = uSwirl * length(p) * 0.9 - uTime * 0.02 * uSwirl;
    p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p + vec2(uTime * 0.012, uTime * 0.006);
    float n = fbm(p + fbm(p * 1.7) * 0.6);
    float m = smoothstep(1.0 - uClouds, 1.0 - uClouds + 0.35, n) * smoothstep(0.02, 0.25, h);
    c = mix(c, uCloud * (0.7 + 0.6 * n) + uSun * pow(s, 6.0) * 0.25, m * 0.85);
  }
  #ifdef LAND
  // Two ranges of mountains over a valley full of haze.
  vec2 a = normalize(d.xz + vec2(1e-5));
  float e = d.y / length(d.xz);
  float ridge = 0.02 + 0.2 * (fbm(a * 5.0 + 3.0) - 0.3), near = -0.07 + 0.24 * (fbm(a * 9.0 + 11.0) - 0.3);
  vec3 dark = uZenith * 0.45 + uHorizon * 0.12;
  float snow = smoothstep(0.015, 0.0, ridge - e) * 0.18;
  c = mix(c, mix(uHorizon, dark, 0.5) + uSun * snow, smoothstep(-0.0015, 0.0015, ridge - e));
  c = mix(c, mix(uHorizon, dark, 0.82), smoothstep(-0.0015, 0.0015, near - e));
  c = mix(c, uHorizon * 0.62, (1.0 - smoothstep(-0.42, -0.03, e)) * 0.85);
  #endif
  // Not tone-mapped: fog isn't either, and distant cliffs have to fade into exactly the horizon's colour.
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

function uniformsOf(sky: Sky): Record<string, THREE.IUniform> {
  const col = (c: number) => ({ value: new THREE.Color(c) });
  return {
    uZenith: col(sky.zenith), uHorizon: col(sky.horizon), uSun: col(sky.sun), uCloud: col(sky.cloud), uSunDir: { value: sunDirection(sky) },
    uTime: { value: 0 }, uSunSize: { value: sky.sunSize }, uStars: { value: sky.stars }, uClouds: { value: sky.clouds }, uSwirl: { value: sky.swirl ?? 0 },
  };
}

export function skyPortalMaterial(sky: Sky): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: PORTAL_VERT, fragmentShader: FRAG, defines: { LAND: "" }, side: THREE.DoubleSide, toneMapped: false, uniforms: uniformsOf(sky) });
}

export class SkyDome {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;

  constructor(sky: Sky) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 20), new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, toneMapped: false, depthWrite: false, depthTest: false,
      uniforms: uniformsOf(sky),
    }));
    this.mesh.renderOrder = -100;
    this.mesh.frustumCulled = false;
  }

  update(time: number, cam: THREE.Vector3): void {
    this.mesh.position.copy(cam);
    this.mesh.material.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export function sunDirection(sky: Sky): THREE.Vector3 {
  const [az, el] = sky.sunAt.map((d) => (d * Math.PI) / 180);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}
