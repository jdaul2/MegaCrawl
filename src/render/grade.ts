// What a state of mind does to what you see: drifting off to sleep darkens and blurs the view, being held fast drains it
// of colour and frosts the edges, and berserk rage leaves nothing but red. One pass over the finished picture, and only
// while one of them is there; otherwise the scene is drawn straight to the screen as before.
import * as THREE from "three";

export interface GradeLevels {
  /** 0..1: how far asleep. */
  sleep: number;
  /** 0..1: held fast. */
  held: number;
  /** 0..1: berserk. */
  rage: number;
  /** 0..1: carrying the Orb of Zot. */
  orb: number;
}

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
uniform sampler2D tScene; uniform vec2 uTexel; uniform float uSleep, uHeld, uRage, uOrb, uTime;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  // Asleep: it blurs, more and more.
  float r = uSleep * 14.0;
  if (r > 0.3) {
    vec3 s = c; float n = 1.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982 + 0.39;
      vec2 o = vec2(cos(a), sin(a)) * uTexel * r;
      s += texture2D(tScene, vUv + o).rgb + texture2D(tScene, vUv + o * 0.45).rgb;
      n += 2.0;
    }
    c = s / n;
  }
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec2 d = vUv - 0.5; float edge = smoothstep(0.22, 0.75, length(d * vec2(1.25, 1.0)));
  // Berserk: whatever is red stays red, and the rest goes grey.
  float red = clamp((c.r - max(c.g, c.b)) / max(c.r, 0.02) * 1.6, 0.0, 1.0);
  vec3 rage = mix(vec3(grey) * vec3(1.0, 0.9, 0.9), c * vec3(1.25, 0.85, 0.85), red);
  c = mix(c, rage, uRage);
  // Held fast: colour drains to a cold grey, and frost creeps in at the edges with a slow pulse.
  vec3 cold = vec3(grey) * vec3(0.82, 0.92, 1.12);
  c = mix(c, cold, uHeld * 0.75);
  float pulse = 0.85 + 0.15 * sin(uTime * 2.2);
  c = mix(c, vec3(0.32, 0.42, 0.62) * (grey + 0.15), edge * uHeld * 0.7 * pulse);
  // The Orb of Zot: a purple glow at the edges, slowly breathing.
  float orbEdge = smoothstep(0.42, 0.95, length(d * vec2(1.25, 1.0)));
  c = mix(c, c * vec3(0.85, 0.7, 1.1), orbEdge * uOrb * 0.7);
  c += vec3(0.3, 0.04, 0.46) * orbEdge * orbEdge * uOrb * (0.7 + 0.3 * sin(uTime * 1.3));
  // Asleep: the dark closes in from the edges, then over everything.
  c *= 1.0 - uSleep * 0.82;
  c *= 1.0 - edge * uSleep * 0.9;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Grade {
  private target?: THREE.WebGLRenderTarget;
  private readonly mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    uniforms: { tScene: { value: null }, uTexel: { value: new THREE.Vector2() }, uSleep: { value: 0 }, uHeld: { value: 0 }, uRage: { value: 0 }, uOrb: { value: 0 }, uTime: { value: 0 } },
  });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new THREE.Vector2();

  constructor() {
    this.quad.frustumCulled = false;
  }

  private warmTarget?: THREE.WebGLRenderTarget;
  /** Drawn into a picture rather than onto the screen, every material needs its shader made again, and all of them at
   * once the first time you fall asleep or into a rage stops everything for seconds. Made beforehand, in the background. */
  warm(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const t = (this.warmTarget ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })), was = r.getRenderTarget();
    r.setRenderTarget(t);
    void r.compileAsync(scene, camera).catch(() => {});
    r.setRenderTarget(was);
    void r.compileAsync(this.quad, this.cam).catch(() => {});
  }

  /** Draws the scene, through the grade if any of it is there. */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, l: GradeLevels, time: number): void {
    if (l.sleep < 0.005 && l.held < 0.005 && l.rage < 0.005 && l.orb < 0.005) {
      // Nothing to grade: its memory isn't kept for nothing.
      if (this.target) { this.target.dispose(); this.target = undefined; }
      r.render(scene, camera);
      return;
    }
    r.getDrawingBufferSize(this.size);
    if (!this.target || this.target.width !== this.size.x || this.target.height !== this.size.y) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, { type: THREE.HalfFloatType, samples: 4 });
    }
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    const u = this.mat.uniforms;
    u.tScene.value = this.target.texture;
    u.uTexel.value.set(1 / this.size.x, 1 / this.size.y);
    u.uSleep.value = l.sleep;
    u.uHeld.value = l.held;
    u.uRage.value = l.rage;
    u.uOrb.value = l.orb;
    u.uTime.value = time;
    r.render(this.quad, this.cam);
  }
}
