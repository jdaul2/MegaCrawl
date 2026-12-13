// The end, as seen on the top of the tower (game/finale.ts tells what happens; this shows it): the moon coming nearer, the
// beams from its eyes, what it says written under it, the other moons far off, and the dark at the very end. Whoever has
// been struck down looks on through the eyes of the one who brought the Orb.
import * as THREE from "three";
import { EYE_HEIGHT, TILE } from "../constants";
import { isRoof, moonWay } from "../dungeon/roof";
import { FURY_SECS, LEAVE_SECS, LINES, NEARER, NEAR_SECS, SAYS, type FinaleEvent } from "../game/finale";
import type { Game } from "../game/game";
import { MOON_FIRE, MOON_NEAR, MOON_TALK, OTHERS_T } from "./sky";
import { themeOf } from "./themes";
import type { Vfx } from "./vfx";

/** Where the eyes are in the moon's picture (see sky.ts), from its middle, as fractions of its radius. */
const EYE = [[-0.3282, 0.1926], [0.3282, 0.1926]] as const;
const BEAM_SECS = 0.55;
const PURPLE = 0xb050ff, GOLD = 0xffd070;

interface Beam { group: THREE.Group; core: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial; t: number }
/** The charged Orb's light, where a beam is turned aside. */
interface Ward { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; t: number }

/** A shell of gold light: bright at its rim and clear in the middle, so what is behind it still shows. */
function wardMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { op: { value: 1 }, col: { value: new THREE.Color(GOLD) } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float op; uniform vec3 col; varying vec3 vN; varying vec3 vV;
      void main() { float r = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = (pow(r, 3.0) * 1.1 + 0.04) * op; gl_FragColor = vec4(col * a, a); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
}

export class FinaleView {
  /** Puts nothing on the page: drawn for a video (ui/mp4.ts). */
  quiet = false;
  /** Whose end it is, or -1 when there is none going on. */
  holder = -1;
  /** You yourself were struck down, and look on. */
  culled = false;
  private nearT = -1;
  private othersT = -1;
  private talkLeft = 0;
  private dark = 0;
  private darkFrom = -1;
  private time = 0;
  private beams: Beam[] = [];
  private wards: Ward[] = [];
  /** The other ending: the Orb is charged. */
  private good = false;
  private furyLeft = 0;
  private furyT = 0;
  private leaveT = -1;
  private caption?: HTMLDivElement;
  private veil?: HTMLDivElement;
  private captionLeft = 0;

  constructor(private scene: THREE.Scene, private vfx: Vfx, private ground: (x: number, y: number) => number) {}

  /** The moon's radius as the sky draws it now (the tangent of its angle). */
  private radius(): number {
    const sky = themeOf("BRANCH_ROOF").outlook![0];
    return Math.tan(Math.acos(1 - sky.sunSize)) * MOON_NEAR.value;
  }

  /** The ways from the eye to the moon's two eyes. */
  private eyes(): THREE.Vector3[] {
    const d = new THREE.Vector3(...moonWay()), rt = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(rt, d), r = this.radius();
    return EYE.map(([x, y]) => d.clone().addScaledVector(rt, x * r).addScaledVector(up, y * r).normalize());
  }

  event(e: FinaleEvent, g: Game, eye: THREE.Vector3): void {
    switch (e.s) {
      case "begin":
        this.reset();
        this.holder = e.holder;
        this.good = !!e.ward;
        if (!this.quiet) document.body.classList.add("finale");
        break;
      case "near": this.nearT = 0; break;
      case "say":
        this.talkLeft = SAYS[e.n!] ?? 2;
        this.say(LINES[e.n!] ?? "");
        break;
      case "others": this.othersT = 0; break;
      case "beam": {
        const me = e.uid === g.player.uid;
        if (me && e.player && e.ward) { this.atMe(eye, 1); return; }
        if (me && e.player) { this.culled = true; this.vfx.screenFlash(0xd090ff, 0.95, 0.9); this.vfx.jolt(0.4); return; }
        const x = e.x!, y = e.y!, to = new THREE.Vector3(x * TILE, this.ground(x, y) + 0.9, y * TILE);
        if (e.ward) { this.fire(eye, to, 1, 1.2); break; }
        this.fire(eye, to);
        // A player's body is gone in the same moment; a monster bursts as it dies (vfxcombat.ts).
        if (e.player) {
          const m = g.level.monsters.find((o) => o.uid === e.uid);
          if (m) this.vfx.onEvent({ k: "monDie", m, dmg: m.maxHp * 3, src: null, kind: "moonbeam" }, () => ({ top: EYE_HEIGHT, mid: EYE_HEIGHT * 0.6 }));
        }
        break;
      }
      case "fury": this.furyLeft = 6; this.furyT = 0; break;
      case "leave": this.leaveT = 0; break;
      case "end": {
        if (e.ward) { this.atMe(eye, 1.4); break; }
        // At you: down out of its eyes and into your chest, and then nothing.
        const to = eye.clone().add(new THREE.Vector3(0, -0.55, 0));
        this.fire(eye, to, 1.6);
        this.vfx.screenFlash(0xe0b0ff, 1, 0.35);
        this.vfx.jolt(0.6);
        this.darkFrom = 0.3;
        break;
      }
    }
  }

  /** At you, with the Orb charged: the beams stop short in a blaze of its light. */
  private atMe(eye: THREE.Vector3, width: number): void {
    const d = new THREE.Vector3(...moonWay());
    this.fire(eye, eye.clone().addScaledVector(d, 3), width, 1.6);
    this.vfx.screenFlash(0xffe0a0, 0.55 * width, 0.4);
    this.vfx.jolt(0.35 * width);
  }

  /** Two beams from its eyes to `to`; `ward`: turned aside that far short of it, in a sphere of gold light. */
  private fire(eye: THREE.Vector3, to: THREE.Vector3, width = 1, ward = 0): void {
    MOON_FIRE.value = 1;
    const target = to.clone();
    if (ward) {
      const mat = wardMaterial();
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(ward, 32, 20), mat);
      mesh.position.copy(target);
      this.scene.add(mesh);
      this.wards.push({ mesh, mat, t: 0 });
    }
    for (const d of this.eyes()) {
      const from = eye.clone().addScaledVector(d, 36);
      const end = ward ? target.clone().addScaledVector(from.clone().sub(target).normalize(), ward) : target;
      const len = from.distanceTo(end), mid = from.clone().add(end).multiplyScalar(0.5);
      to = end;
      const core = new THREE.MeshBasicMaterial({ color: 0xffe8ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
      const glow = new THREE.MeshBasicMaterial({ color: PURPLE, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
      const group = new THREE.Group();
      group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035 * width, 0.05 * width, len, 6, 1, true), core));
      group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.13 * width, 0.2 * width, len, 8, 1, true), glow));
      group.position.copy(mid);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      this.scene.add(group);
      this.beams.push({ group, core, glow, t: 0 });
    }
    const at = new THREE.Vector3(to.x, to.y - this.ground(to.x / TILE, to.z / TILE), to.z);
    this.vfx.flare(at, ward ? GOLD : PURPLE, 3.2, 0.6);
    this.vfx.light(at, ward ? GOLD : PURPLE, 9, 10, 0.6);
    this.vfx.spray(at, { cols: ward ? [0xffe8a0, 0xffc040, 0xffffff, 0xd090ff] : [0xe0a0ff, 0xb050ff, 0xffffff], n: 40, speed: [1, 5], life: [0.3, 0.8], size: [0.04, 0.1], drag: 2, up: 0.6 });
    this.vfx.jolt(0.25);
  }

  private say(text: string): void {
    if (this.quiet) return;
    const el = (this.caption ??= Object.assign(document.createElement("div"), { id: "moonsays" }));
    if (!el.isConnected) document.body.appendChild(el);
    el.textContent = text;
    el.classList.add("on");
    this.captionLeft = Math.max(2.5, text.length * 0.07) + 1.2;
  }

  /** Each frame: the moon's looks, the beams, the dark, and where a fallen one's eye is. */
  frame(dt: number, g: Game, camera: THREE.PerspectiveCamera): void {
    if (this.holder >= 0 && !isRoof(g.level) && !g.over) this.reset();
    if (this.holder < 0) return;
    this.time += dt;
    if (this.nearT >= 0) this.nearT += dt;
    const k = this.nearT < 0 ? 0 : Math.min(1, this.nearT / NEAR_SECS), ease = k * k * (3 - 2 * k);
    MOON_NEAR.value = 1 + (NEARER - 1) * ease;
    // Again and again at you, and nothing comes of it.
    if (this.furyLeft > 0 && (this.furyT -= dt) <= 0) {
      this.furyLeft--;
      this.furyT = FURY_SECS / 6;
      this.atMe(camera.position, 1.2 + (6 - this.furyLeft) * 0.15);
    }
    // And then it goes: back, and further, and smaller, until it is only a moon.
    if (this.leaveT >= 0) {
      this.leaveT += dt;
      const q = Math.min(1, this.leaveT / LEAVE_SECS), e2 = q * q * (3 - 2 * q);
      MOON_NEAR.value = NEARER + (0.6 - NEARER) * e2;
      this.dark = Math.max(0, (q - 0.7) / 0.3) * 0.85;
    }
    for (const w of [...this.wards]) {
      w.t += dt;
      const f = w.t / 0.9;
      w.mesh.scale.setScalar(0.85 + 0.25 * Math.min(1, f * 3));
      w.mat.uniforms.op.value = Math.max(0, 1 - f) * (0.8 + 0.2 * Math.random());
      if (f >= 1) { this.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mat.dispose(); this.wards.splice(this.wards.indexOf(w), 1); }
    }
    if (this.othersT >= 0) this.othersT += dt;
    OTHERS_T.value = this.othersT;
    // Its lips move with the words: never quite in time, never quite still.
    this.talkLeft = Math.max(0, this.talkLeft - dt);
    MOON_TALK.value = this.talkLeft > 0 ? Math.max(0, 0.45 + 0.35 * Math.sin(this.time * 17) + 0.25 * Math.sin(this.time * 29.7)) * Math.min(1, this.talkLeft * 4) : 0;
    MOON_FIRE.value = Math.max(0, MOON_FIRE.value - dt * 1.6);
    for (const b of [...this.beams]) {
      b.t += dt;
      const f = b.t / BEAM_SECS, w = f < 0.12 ? f / 0.12 : 1;
      b.group.scale.set(w, 1, w);
      b.core.opacity = Math.max(0, 1 - f) * (0.8 + 0.2 * Math.random());
      b.glow.opacity = 0.55 * Math.max(0, 1 - f);
      if (f >= 1) {
        this.scene.remove(b.group);
        b.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
        b.core.dispose();
        b.glow.dispose();
        this.beams.splice(this.beams.indexOf(b), 1);
      }
    }
    if (this.captionLeft > 0 && (this.captionLeft -= dt) <= 0) this.caption?.classList.remove("on");
    if (this.darkFrom >= 0) {
      this.darkFrom -= dt;
      if (this.darkFrom <= 0) { this.darkFrom = -1; this.dark = 1; }
    }
    // A veil over the page, which a video being made (quiet) doesn't have.
    if (!this.quiet) {
      const veil = (this.veil ??= Object.assign(document.createElement("div"), { id: "moonveil" }));
      if (!veil.isConnected) {
        // Under the menus, so that the card at the end is seen over it.
        const menus = document.getElementById("overlay");
        if (menus) menus.before(veil);
        else document.body.appendChild(veil);
      }
      veil.style.opacity = String(this.dark);
      // The good end fades to light, not dark.
      veil.style.background = this.good ? "radial-gradient(circle at 50% 40%, #fff6e0, #ffd890 60%, #c89850)" : "";
    }
    // Looking on through the eyes of whoever brought the Orb.
    if (this.culled) {
      const h = g.level.monsters.find((m) => m.uid === this.holder);
      if (h) {
        const [mx, my, mz] = moonWay(), toMoon = Math.atan2(-mx, -mz), yaw = h.yaw ?? toMoon;
        // Looking up at the moon when facing it, as they must be.
        const facing = Math.cos(yaw - toMoon), pitch = Math.max(0, facing) * Math.asin(my) * 0.9;
        camera.position.set(h.px * TILE, this.ground(h.px, h.py) + EYE_HEIGHT, h.py * TILE);
        camera.rotation.set(pitch, yaw, 0);
      }
    }
  }

  /** Off the roof (or back at the title): everything as it was. */
  reset(): void {
    this.holder = -1;
    this.culled = false;
    this.nearT = this.othersT = this.darkFrom = this.leaveT = -1;
    this.good = false;
    this.furyLeft = 0;
    for (const w of this.wards) { this.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mat.dispose(); }
    this.wards = [];
    this.talkLeft = this.dark = this.captionLeft = 0;
    MOON_NEAR.value = 1;
    MOON_TALK.value = MOON_FIRE.value = 0;
    OTHERS_T.value = -1;
    this.caption?.classList.remove("on");
    if (this.veil) this.veil.style.opacity = "0";
    document.body.classList.remove("finale");
    for (const b of this.beams) this.scene.remove(b.group);
    this.beams = [];
  }
}
