// The sky: a gradient with drifting clouds, stars and a sun or moon. A dome for outdoor branches, and a material for the
// surfaces that close windows and balconies indoors (outlook.ts).
import * as THREE from "three";
import { TILE } from "../constants";
import type { Sky } from "./themes";
import { picture } from "../files";

/** The moon with a face (concepts/moon-faces-real.html, baked): a crescent, its dark side watching. Loaded once, shared. */
let moonFace: THREE.Texture | undefined;
function moonTexture(): THREE.Texture | null {
  // The server plans the windows too, and has no pictures to load.
  if (typeof document === "undefined") return null;
  if (!moonFace) {
    moonFace = new THREE.TextureLoader().load(picture("sky/moon-face.png"));
    moonFace.colorSpace = THREE.SRGBColorSpace;
  }
  return moonFace;
}
/** How far the face moon's lids are down, 0 open to 1 shut: one value shared by every sky that shows it. */
const MOON_BLINK: THREE.IUniform<number> = { value: 0 };
/** Seconds looked at so far, and how many until the next blink: it blinks rarely, and only while you watch it. */
let watched = 0, nextBlink = 10 + Math.random() * 14, blinking = -1;
const BLINK_SECS = 0.42;
/** How long you have looked at it without looking away, until the first time it was a whole second. */
let stared = 0, stung = false;

/** Each frame: `toward` the way the camera faces, `moon` the way to a moon with a face (none: nothing to blink).
 *  True the once, the first time you have looked at it for a second. */
export function watchMoon(dt: number, toward: THREE.Vector3, moon: THREE.Vector3 | undefined): boolean {
  const on = !!moon && toward.dot(moon) >= Math.cos((14 * Math.PI) / 180);
  let first = false;
  if (!stung) {
    stared = on ? stared + dt : 0;
    if (stared >= 1) first = stung = true;
  }
  if (blinking >= 0) {
    blinking += dt;
    // Down fast, a beat shut, up slower.
    const t = blinking / BLINK_SECS;
    MOON_BLINK.value = t < 0.25 ? t / 0.25 : t < 0.45 ? 1 : Math.max(0, 1 - (t - 0.45) / 0.55);
    if (t >= 1) { blinking = -1; MOON_BLINK.value = 0; }
    return first;
  }
  if (on && (watched += dt) >= nextBlink) { watched = 0; nextBlink = 10 + Math.random() * 14; blinking = 0; }
  return first;
}

/** How much of the baked picture's width the disc fills (it was rendered with a margin for the lumps on its rim). */
const MOON_FRAME = 1.12;

const VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The same sky on any surface: coloured by the direction from the camera. `aFace`: the outer face of the wall the opening is in. */
const PORTAL_VERT = `
attribute vec4 aFace;
varying vec3 vDir;
varying vec4 vFace;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vDir = p.xyz - cameraPosition;
  vFace = aFace;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const FRAG = `
#define MOON_FRAME ${MOON_FRAME.toFixed(3)}
uniform vec3 uZenith, uHorizon, uSun, uCloud, uSunDir;
uniform float uTime, uSunSize, uStars, uClouds, uSwirl, uMoon, uBlink, uLife;
uniform sampler2D uMoonTex;
varying vec3 vDir;
#ifdef LAND
varying vec4 vFace;
/** The level's ground plan (world units), floors above this one, the floor below with the Cartographer's X (0: none), built or rock. */
uniform vec4 uMap;
uniform float uAbove, uXBand, uBuilt, uCloudY, uGloom, uFlash, uSeed, uRain, uSnow, uMist;
uniform vec3 uStone;
/** The walls' own texture, so that the outside of the walls near you is the same stone as the wall beside the ledge. */
uniform sampler2D uWall;
uniform float uHasWall, uTile;
#endif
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
float hash1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
/** An angle brought into -pi to pi. */
float turn(float a) { return mod(a + 3.14159, 6.28318) - 3.14159; }
/** A bird or a bat far off, q (radians) from it: two wings of half-span w, raised by flap (-1 to 1). */
float wings(vec2 q, float w, float flap) {
  float x = abs(q.x) / w;
  if (x > 1.0) return 0.0;
  float th = max(w * 0.24 * (1.0 - 0.5 * x), 0.0008);
  return smoothstep(th, th * 0.35, abs(q.y - flap * x * w * 0.55)) * smoothstep(1.0, 0.7, x);
}
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  // The haze stays level with the fog up to the height of distant cliffs, so they fade into it.
  vec3 c = mix(uHorizon, uZenith, pow(clamp((h - 0.1) / 0.9, 0.0, 1.0), 0.65));
  float s = max(dot(d, uSunDir), 0.0);
  // Which way, round and up, in radians: for what moves about far off.
  float azm = atan(d.z, d.x), elv = asin(clamp(d.y, -1.0, 1.0));
  // Stars sit on a grid of direction cells; each twinkles at its own rate.
  if (uStars > 0.0) {
    vec2 g = vec2(atan(d.z, d.x) * 45.0, d.y * 75.0), cell = floor(g);
    float r = hash(cell);
    vec2 o = fract(g) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
    float star = step(0.93, r) * smoothstep(0.16, 0.0, length(o)) * (0.65 + 0.35 * sin(uTime * (1.0 + r * 3.0) + r * 90.0));
    c += vec3(0.85, 0.9, 1.0) * star * uStars * smoothstep(0.05, 0.35, h);
  }
  // At night, now and then a shooting star.
  if (abs(uLife - 1.0) < 0.5) {
    for (int k = 0; k < 2; k++) {
      float P = k == 0 ? 11.0 : 17.0, n = floor(uTime / P) + float(k) * 101.0, t = mod(uTime, P);
      if (hash1(n) > 0.45 || t > 0.9) continue;
      float life = t / 0.9, th = -0.25 - 0.9 * hash1(n + 3.0);
      vec2 dir = vec2(cos(th) * (hash1(n + 4.0) < 0.5 ? -1.0 : 1.0), sin(th));
      vec2 q = vec2(turn(azm - hash1(n + 1.0) * 6.28318) * cos(elv), elv - 0.35 - 0.5 * hash1(n + 2.0)) - dir * life * 0.3;
      float along = -dot(q, dir), tail = 0.08 * min(1.0, life * 4.0);
      if (along > tail || along < -0.004) continue;
      float across = abs(q.x * dir.y - q.y * dir.x);
      float a = smoothstep(0.0013, 0.0003, across) * pow(1.0 - clamp(along / tail, 0.0, 1.0), 1.5) + smoothstep(0.003, 0.0, length(q)) * 0.6;
      c += vec3(1.0, 0.95, 0.85) * a * sin(3.14159 * life) * 1.6 * smoothstep(0.05, 0.3, h);
    }
  }
  if (uMoon > 0.0) {
    // The moon with a face: a picture on the sky, facing you, upright. It hides the stars and the glow behind it.
    c += uSun * pow(s, 10.0) * 0.1;
    vec3 rt = normalize(cross(uSunDir, abs(uSunDir.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), up = cross(rt, uSunDir);
    float k = dot(d, uSunDir);
    vec2 m = vec2(dot(d, rt), dot(d, up)) / max(k, 1e-3) / uMoon;
    vec2 tuv = m / (2.0 * MOON_FRAME) + 0.5;
    if (k > 0.0 && all(greaterThan(tuv, vec2(0.0))) && all(lessThan(tuv, vec2(1.0)))) {
      vec4 t = texture2D(uMoonTex, tuv);
      // The lids: where the eyes are in the picture, the skin just above each one drawn down over it.
      if (uBlink > 0.0) {
        vec2 e = vec2(abs(tuv.x - 0.5) - 0.1465, tuv.y - 0.586);
        float a = 1.0 - pow(e.x / 0.07, 2.0);
        if (a > 0.0) {
          float top = 0.027 * sqrt(a), edge = mix(top, -top * 1.45 - 0.004, uBlink);
          if (e.y > edge && e.y < top + 0.004) {
            vec3 skin = texture2D(uMoonTex, vec2(tuv.x, 0.586 + top + 0.01)).rgb;
            t.rgb = skin * (0.45 + 0.55 * smoothstep(0.0, 0.008, e.y - edge)) * (0.85 + 0.15 * (e.y - edge) / (2.0 * top + 1e-4));
          }
        }
      }
      c = mix(c, t.rgb * mix(vec3(1.0), uSun, 0.3) * 1.3, t.a);
    }
  } else {
    c += uSun * (smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.8, s) * 1.6 + pow(s, 180.0) * 0.5 + pow(s, 10.0) * 0.14);
  }
  if (uClouds > 0.0) {
    vec2 p = d.xz / (h + 0.18) * 1.3;
    float a = uSwirl * length(p) * 0.9 - uTime * 0.02 * uSwirl;
    p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p + vec2(uTime * 0.012, uTime * 0.006);
    float n = fbm(p + fbm(p * 1.7) * 0.6);
    float m = smoothstep(1.0 - uClouds, 1.0 - uClouds + 0.35, n) * smoothstep(0.02, 0.25, h);
    c = mix(c, uCloud * (0.7 + 0.6 * n) + uSun * pow(s, 6.0) * 0.25, m * 0.85);
  }
  // In the morning, at the very edge of seeing, now and then something long rises out of the haze in coils and goes on.
  if (uLife > 2.5) {
    float P = 150.0, span = 60.0, n = floor(uTime / P), t = mod(uTime, P);
    if (hash1(n + 9.0) < 0.6 && t < span) {
      float sv = t / span, side = hash1(n + 10.0) < 0.5 ? -1.0 : 1.0, L = 0.2;
      float x = turn(azm - hash1(n + 11.0) * 6.28318 - side * sv * 0.12);
      if (abs(x) < L) {
        float K = 38.0, ph = x * side * K - uTime * 0.5, y = 0.05 + 0.045 * sin(ph), slope = 0.045 * K * cos(ph);
        float th = 0.0095 * (x * side > 0.0 ? smoothstep(L, L * 0.85, abs(x)) : smoothstep(L, L * 0.25, abs(x)));
        float a = smoothstep(th, th * 0.5, abs(elv - y) / sqrt(1.0 + slope * slope)) * smoothstep(0.0, 0.04, y);
        c = mix(c, mix(uHorizon, uZenith * 0.4 + uHorizon * 0.35, 0.55), a * 0.68 * smoothstep(0.0, 0.15, sv) * smoothstep(1.0, 0.85, sv));
      }
    }
  }
  // Far off, now and then: a swarm of bats at dusk, a flock of birds in the morning.
  if (uLife > 1.5) {
    bool bats = uLife < 2.5;
    for (int f = 0; f < 2; f++) {
      float P = bats ? (f == 0 ? 37.0 : 53.0) : (f == 0 ? 47.0 : 71.0), span = bats ? 22.0 : 32.0;
      float n = floor(uTime / P) + float(f) * 57.0, t = mod(uTime, P);
      if (hash1(n) > 0.75 || t > span) continue;
      float sv = t / span, side = hash1(n + 1.0) < 0.5 ? -1.0 : 1.0;
      float ca = hash1(n + 2.0) * 6.28318 + side * (sv - 0.5) * (bats ? 0.5 : 0.4);
      float ce = bats ? 0.05 + 0.06 * hash1(n + 3.0) + 0.03 * sin(uTime * 0.4 + n) : 0.07 + 0.1 * hash1(n + 3.0) + 0.01 * sin(uTime * 0.3 + n);
      vec2 rel = vec2(turn(azm - ca), elv - ce);
      if (abs(rel.x) > 0.16 || abs(rel.y) > 0.07) continue;
      float a = 0.0;
      for (int i = 0; i < 26; i++) {
        if (!bats && i >= 9) break;
        float fi = float(i), r1 = hash1(n * 3.1 + fi), r2 = hash1(n * 5.7 + fi * 1.3), r3 = hash1(fi * 7.9 + n);
        vec2 o = bats
          ? vec2((r1 - 0.5) * 0.1 + 0.012 * sin(uTime * (1.3 + r2 * 2.0) + fi), (r2 - 0.5) * 0.04 + 0.008 * sin(uTime * (2.1 + r3 * 2.5) + fi * 2.0))
          : vec2((r1 - 0.5) * 0.09, (r2 - 0.5) * 0.03 + 0.003 * sin(uTime * 0.7 + fi));
        float w = bats ? 0.0038 + 0.0016 * r3 : 0.0055 + 0.002 * r3;
        float flap = bats ? sin(uTime * (17.0 + 6.0 * r3) + fi * 3.0) : (fract(uTime * 0.09 + r1) < 0.35 ? 0.35 : sin(uTime * (6.0 + 2.0 * r3) + fi * 2.0));
        a = max(a, wings(rel - o, w, flap));
      }
      c = mix(c, mix(uHorizon, uZenith * 0.25, bats ? 0.8 : 0.6), a * (bats ? 0.9 : 0.75) * smoothstep(0.0, 0.08, sv) * smoothstep(1.0, 0.92, sv));
    }
  }
  #ifdef LAND
  // Weather: the sky closes in and darkens.
  c = mix(c, uCloud * 0.55 + uHorizon * 0.15, uGloom * 0.7 * smoothstep(-0.05, 0.2, h));
  // Two ranges of mountains far away, rising out of a sea of cloud.
  vec2 a = normalize(d.xz + vec2(1e-5));
  float e = d.y / length(d.xz);
  float ridge = 0.02 + 0.2 * (fbm(a * 5.0 + 3.0) - 0.3), near = -0.07 + 0.24 * (fbm(a * 9.0 + 11.0) - 0.3);
  vec3 dark = uZenith * 0.45 + uHorizon * 0.12;
  float snow = smoothstep(0.015, 0.0, ridge - e) * 0.18;
  c = mix(c, mix(uHorizon, dark, 0.5) + uSun * snow, smoothstep(-0.0015, 0.0015, ridge - e));
  c = mix(c, mix(uHorizon, dark, 0.82), smoothstep(-0.0015, 0.0015, near - e));
  // At night, now and then a light far up in the mountains, moving slowly along: somebody out there with a torch.
  if (abs(uLife - 1.0) < 0.5) {
    for (int k = 0; k < 3; k++) {
      float fk = float(k), P = 64.0 + fk * 23.0, n = floor(uTime / P) + fk * 31.0 + uSeed, u = mod(uTime, P) / P;
      if (hash1(n) > 0.6) continue;
      float ta = hash1(n + 1.0) * 6.28318 + (hash1(n + 2.0) < 0.5 ? -1.0 : 1.0) * (u - 0.5) * 0.1, dx = turn(azm - ta);
      if (abs(dx) > 0.02) continue;
      vec2 at = vec2(cos(ta), sin(ta));
      float te = 0.01 + 0.2 * (fbm(at * 5.0 + 3.0) - 0.3) - 0.016 * hash1(n + 3.0) + 0.0012 * sin(u * 60.0);
      // Not where the nearer range is in front of it, nor down in the cloud.
      if (te < -0.07 + 0.24 * (fbm(at * 9.0 + 11.0) - 0.3) + 0.002 || te < -0.015) continue;
      float r = length(vec2(dx, e - te)), fl = 0.6 + 0.4 * noise(vec2(uTime * 7.0, fk * 13.0));
      c += vec3(1.0, 0.55, 0.2) * (smoothstep(0.0024, 0.0008, r) * 1.8 + exp(-r / 0.0055) * 0.45) * fl * smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u) * (1.0 - uGloom * 0.6);
    }
  }
  vec3 o = cameraPosition;
  // The sea of cloud the fortress stands in: lit from above, darker in its folds, fading into the haze far off.
  if (d.y < 0.0) {
    float tc = (uCloudY - o.y) / d.y;
    vec2 pc = (o.xz + d.xz * tc) * 0.011 + vec2(uTime * 0.004, uTime * 0.0025);
    float nc = fbm(pc + fbm(pc * 2.3) * 0.5);
    vec3 sea = uCloud * (0.45 + 0.65 * nc) * (1.0 - uGloom * 0.45) + uSun * pow(s, 8.0) * 0.18 * nc;
    sea = mix(sea, uHorizon, 1.0 - exp(-tc / 900.0));
    // Where the mountains' feet go into it.
    c = mix(c, sea, smoothstep(-0.025, -0.045, e + (nc - 0.5) * 0.02));
  }
  // Spires of rock far off, standing out of the cloud, one of them with a light at the top.
  for (int k = 0; k < 5; k++) {
    float fk = float(k), az = 6.2832 * fract(sin((fk + uSeed) * 12.9898) * 43758.5453);
    float w = 0.012 + 0.018 * fract(fk * 0.618 + uSeed * 0.31), top = 0.02 + 0.09 * fract(fk * 0.37 + uSeed * 0.71);
    float da = abs(mod(atan(d.z, d.x) - az + 3.14159, 6.28318) - 3.14159);
    float k1 = clamp((e + 0.045) / (top + 0.045), 0.0, 1.0);
    float width = w * (1.0 - 0.75 * k1) * (0.85 + 0.3 * fbm(vec2(e * 60.0, fk)));
    if (e < top && e > -0.05 && da < width) {
      vec3 rock = mix(uHorizon, dark, 0.65) * (0.8 + 0.4 * smoothstep(-width, width, (atan(d.z, d.x) - az) * dot(uSunDir.xz, vec2(-sin(az), cos(az)))));
      c = mix(c, rock, smoothstep(-0.05, -0.03, e));
      if (k == 0 && top - e < 0.006 && da < 0.0025) c += vec3(1.0, 0.7, 0.35) * (0.6 + 0.4 * sin(uTime * 3.0));
    }
  }
  // The fortress itself: the outer face of these walls, and the floors below, down into the cloud.
  vec2 fn = vFace.xy, tg = vec2(-fn.y, fn.x);
  float fd = vFace.z, fy = vFace.w, FLOOR = 8.0, SP = 16.0;
  float top = fy + 4.2 + uAbove * FLOOR;
  float u0 = dot(fn, o.xz) - fd, du = dot(fn, d.xz), a0 = dot(tg, o.xz), da = dot(tg, d.xz);
  float tHit = 1e9; vec3 nrm = vec3(0.0); float along = 0.0;
  bool built = uBuilt > 0.5;
  vec2 lo = uMap.xy - 3.0, hi = uMap.zw + 3.0;
  if (abs(du) > 1e-4) {
    // The face of the wall, seen from out on a ledge.
    float tw = -u0 / du;
    if (u0 > 0.0 && tw > 0.0) {
      vec3 p = o + d * tw;
      if (p.y < top && all(greaterThan(p.xz, lo)) && all(lessThan(p.xz, hi))) { tHit = tw; nrm = vec3(fn.x, 0.0, fn.y); along = dot(tg, p.xz); }
    }
  }
  if (tHit < 1e8) {
    vec3 p = o + d * tHit;
    float y = p.y, k = floor((fy + 4.2 - y) / FLOOR);
    float yb = y - (fy + 4.2 - (k + 1.0) * FLOOR);
    // Battlements along the top.
    bool gap = built && y > top - 0.9 && fract(along * 0.5) > 0.5;
    if (!gap) {
      vec3 col;
      if (built) {
        vec2 b = vec2(along * 0.85 + step(0.5, fract(y * 1.6)) * 0.5, y * 1.6);
        float mortar = min(smoothstep(0.0, 0.06, fract(b.x)) * smoothstep(1.0, 0.94, fract(b.x)), smoothstep(0.0, 0.1, fract(b.y)) * smoothstep(1.0, 0.9, fract(b.y)));
        float tone = 0.82 + 0.3 * fract(sin(dot(floor(b), vec2(12.9898, 78.233))) * 43758.5453);
        col = uHasWall > 0.5 ? texture2D(uWall, vec2(along / uTile, y / uTile)).rgb * 1.1 : uStone * tone * (0.55 + 0.45 * mortar);
        // A string course at each floor, and its windows, some of them lit.
        if (yb > FLOOR - 0.45) col *= 1.25;
        float wa = abs(fract((along - 4.0) / 8.0) - 0.5) * 8.0;
        if (nrm.x * fn.x + nrm.z * fn.y > 0.5 && wa < 0.55 && yb > 1.7 && yb < 4.2) {
          float r = fract(sin(dot(vec2(k, floor((along - 4.0) / 8.0)), vec2(17.13, 91.7))) * 43758.5453);
          col = r > 0.82 ? vec3(1.0, 0.62, 0.28) * (0.8 + 0.2 * sin(uTime * 2.0 + r * 40.0)) : vec3(0.02, 0.02, 0.03);
        }
        // The Cartographer's mark, cut into the wall of the floor it belongs to.
        if (uXBand > 0.5 && abs(k - uXBand) < 0.5 && nrm.x * fn.x + nrm.z * fn.y > 0.5) {
          float mid = SP * floor(along / SP) + SP * 0.5, lx = along - mid, ly = yb - FLOOR * 0.5;
          if (abs(ly) < 3.0 && (abs(lx - ly * 0.9) < 0.42 || abs(lx + ly * 0.9) < 0.42)) col = vec3(0.42, 0.08, 0.05);
        }
      } else {
        // Rock: a cliff of it, fissured.
        float n2 = fbm(vec2(along * 0.15, y * 0.22)) + 0.4 * fbm(vec2(along * 0.6, y * 0.9));
        col = uHasWall > 0.5 ? texture2D(uWall, vec2(along / uTile, y / uTile)).rgb * (0.75 + 0.5 * n2) : uStone * (0.5 + 0.7 * n2);
      }
      float lit = 0.45 + 0.65 * max(dot(nrm, uSunDir), 0.0) * (1.0 - uGloom * 0.6);
      col *= lit;
      col = mix(col, uHorizon, 1.0 - exp(-tHit / 140.0));
      col = mix(col, uCloud * 0.9, smoothstep(uCloudY + 16.0, uCloudY, y));
      c = col;
    }
  }
  float surf = length(vDir);
  vec3 rc = mix(uHorizon, vec3(0.78, 0.83, 0.9), 0.55) * (1.0 - uGloom * 0.35) + vec3(0.6, 0.65, 0.8) * uFlash;
  // Rain out there, in every direction and at every distance alike. The drops fall along vertical lines fixed in the
  // world, one to a cell of a grid, so they slide past as you move. Each band of distance (each twice as far as the last)
  // has a grid twice as coarse, drops twice as long falling twice as fast, so that every band looks the same from here:
  // as many streaks on the screen, as long, moving as quickly. Each band fades into the next.
  if (uRain > 0.0) {
    float dxz = length(d.xz);
    for (int k = 0; k < 4; k++) {
      float tk = 5.0 * pow(2.0, float(k)), t0 = max(surf, tk * 0.8), t1 = min(min(tHit, tk * 2.5), 160.0);
      if (t0 >= t1) continue;
      float cs = tk * 0.15, speed = max(11.0, tk * 1.4), L = speed * 0.06, P = L / 0.16;
      vec2 q = (o.xz + d.xz * t0) / cs, cell = floor(q), dir = d.xz / max(dxz, 1e-5), st = vec2(dir.x < 0.0 ? -1.0 : 1.0, dir.y < 0.0 ? -1.0 : 1.0);
      vec2 tMax = (cell + max(st, 0.0) - q) / max(abs(dir), 1e-5) * st, tDelta = 1.0 / max(abs(dir), 1e-5);
      // How far along the ray has gone, in cells.
      float run = 0.0, reach = (t1 - t0) * dxz / cs;
      for (int i = 0; i < 20; i++) {
        float r = hash(cell + float(k) * 31.7);
        vec2 rel = (cell + 0.15 + 0.7 * vec2(r, hash(cell * 1.3 + float(k) * 7.1))) * cs - o.xz;
        float tc = dot(rel, d.xz) / max(dxz * dxz, 1e-6);
        if (tc > t0 && tc < t1) {
          float perp = abs(rel.x * dir.y - rel.y * dir.x), w = max(0.012, tc * 0.0017);
          float sp = speed * (0.9 + 0.25 * r), v = (o.y + d.y * tc + uTime * sp) / P + r * 17.0, seg = fract(v) * P;
          float on = step(hash(cell * 0.7 + floor(v) * 1.37 + float(k)), uRain);
          // Fades in and out with the bands either side, and into the murk far off.
          float x = log2(tc / tk), band = (k == 0 ? 1.0 : clamp((x + 0.32) / 0.64, 0.0, 1.0)) * clamp((1.32 - x) / 0.64, 0.0, 1.0);
          float a = on * smoothstep(w, w * 0.2, perp) * smoothstep(L, 0.0, seg) * band * exp(-tc / 70.0) * 0.8;
          c = mix(c, rc, a);
        }
        if (run > reach) break;
        if (tMax.x < tMax.y) { run = tMax.x; tMax.x += tDelta.x; cell.x += st.x; }
        else { run = tMax.y; tMax.y += tDelta.y; cell.y += st.y; }
      }
    }
  }
  // Snow out there: sheets of it parallel to this wall, further and further out, fixed in the world so they slide past as
  // you move; and the far distance lost in the wet or the mist.
  if (uSnow > 0.0 && du > 1e-4) {
    for (int i = 0; i < 8; i++) {
      float fi = float(i), D = 0.5 + pow(fi, 1.75) * 1.4;
      float t = (D - u0) / du;
      if (t < surf || t > tHit) continue;
      vec3 p = o + d * t;
      float al = dot(tg, p.xz), fade = exp(-t / 60.0), a = 0.0;
      {
        float cs = 0.32 + D * 0.07, row = floor((p.y + uTime * (0.9 + 0.1 * fi)) / cs);
        vec2 q = vec2(al + sin(uTime * 0.8 + row * 1.7 + fi) * 0.3, p.y + uTime * (0.9 + 0.1 * fi)) / cs, cell = floor(q);
        vec2 jit = vec2(hash(cell + fi * 3.1), hash(cell + fi * 5.7 + 9.0)) * 0.6 + 0.2;
        float on = step(hash(cell * 1.3 + fi), uSnow * 0.8), rad = max(0.03, t * 0.0016) / cs;
        a = on * smoothstep(rad, rad * 0.3, length(fract(q) - jit)) * 0.9;
      }
      c = mix(c, vec3(0.93, 0.95, 1.0) * (1.0 - uGloom * 0.3), a * fade);
    }
  }
  // Further off still, it's just a grey veil.
  c = mix(c, uCloud * 0.5 + uHorizon * 0.25, (uRain + uSnow) * 0.35 * (1.0 - exp(-min(tHit, 2000.0) / 80.0)));
  if (uMist > 0.0) {
    vec2 mp = vec2(dot(tg, d.xz) / max(du, 0.05), d.y / max(du, 0.05)) * 3.0 + vec2(uTime * 0.05, 0.0);
    float mn = 0.75 + 0.25 * fbm(mp);
    c = mix(c, (uCloud * 0.6 + uHorizon * 0.3) * mn, uMist * (0.45 + 0.45 * (1.0 - exp(-min(tHit, 2000.0) / 30.0))));
  }
  c += vec3(0.75, 0.8, 1.0) * uFlash * (0.4 + 0.6 * h);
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
    // The face moon's angular radius (its tangent), the same as the plain disc's.
    uMoon: { value: sky.moonFace ? Math.tan(Math.acos(1 - sky.sunSize)) : 0 }, uMoonTex: { value: sky.moonFace ? moonTexture() : null }, uBlink: MOON_BLINK,
    uLife: { value: sky.life ? { night: 1, twilight: 2, morning: 3 }[sky.life] : 0 },
  };
}

/** What lies outside a level: its ground plan, how many floors are above it, the floor below with the Cartographer's mark. */
export interface Outside { map: [number, number, number, number]; above: number; xBand: number; built: boolean; cloudY: number; stone: number; seed: number }

export function skyPortalMaterial(sky: Sky, out: Outside): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: PORTAL_VERT, fragmentShader: FRAG, defines: { LAND: "" }, side: THREE.DoubleSide, toneMapped: false,
    uniforms: {
      ...uniformsOf(sky), uMap: { value: new THREE.Vector4(...out.map) }, uAbove: { value: out.above }, uXBand: { value: out.xBand }, uBuilt: { value: out.built ? 1 : 0 },
      uCloudY: { value: out.cloudY }, uGloom: { value: 0 }, uFlash: { value: 0 }, uRain: { value: 0 }, uSnow: { value: 0 }, uMist: { value: 0 }, uSeed: { value: out.seed }, uStone: { value: new THREE.Color(out.stone) },
      uWall: { value: null }, uHasWall: { value: 0 }, uTile: { value: TILE },
    },
  });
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
