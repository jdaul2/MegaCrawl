// Seeing yourself from outside: a camera that the mouse turns around you and the wheel moves closer or further away. Your body is
// the one other players see. You yourself still look where you looked before, so all that belongs to your eyes and hands stays with
// the first camera, and only the picture is taken with this one.
import * as THREE from "three";
import { TILE } from "../constants";
import { Avatar } from "../game/avatar";
import type { Game } from "../game/game";
import { MonsterView, outfit } from "./monsters";

const NEAREST = 1.1, FURTHEST = 7;
/** What the camera keeps between itself and walls, floors and ceilings. */
const ROOM = 0.24;

/** The space it may move in, in world units. */
export interface Space {
  solid(tx: number, ty: number): boolean;
  floor(x: number, z: number): number;
  ceiling(x: number, z: number): number;
}

/** Whether a ball of radius ROOM has room at a place. */
function free(s: Space, x: number, y: number, z: number): boolean {
  if (y < s.floor(x, z) + ROOM || y > s.ceiling(x, z) - ROOM) return false;
  for (let ty = Math.floor((z - ROOM) / TILE); ty <= Math.floor((z + ROOM) / TILE); ty++) for (let tx = Math.floor((x - ROOM) / TILE); tx <= Math.floor((x + ROOM) / TILE); tx++) {
    if (!s.solid(tx, ty)) continue;
    const dx = x - Math.max(tx * TILE, Math.min(x, (tx + 1) * TILE)), dz = z - Math.max(ty * TILE, Math.min(z, (ty + 1) * TILE));
    if (dx * dx + dz * dz < ROOM * ROOM) return false;
  }
  return true;
}

/** How far one gets from `from` along `dir` before something is in the way. Close to the start there may be a wall at one's shoulder already. */
export function clearance(s: Space, from: THREE.Vector3, dir: THREE.Vector3, far: number): number {
  const step = 0.05;
  let d = 0, out = false;
  for (let t = step; t <= far; t += step) {
    const ok = free(s, from.x + dir.x * t, from.y + dir.y * t, from.z + dir.z * t);
    if (!ok && (out || t > ROOM * 2)) break;
    out ||= ok;
    if (ok) d = t;
  }
  return d;
}

export class Outside {
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 40);
  /** Whether it is wanted. */
  on = false;
  private yaw = 0;
  private pitch = 0;
  /** Where the wheel has put it, and where it is. */
  private far = 3.2;
  private at = 0;
  private body?: Avatar;
  view?: MonsterView;

  constructor(private scene: THREE.Scene) {
    this.camera.rotation.order = "YXZ";
  }

  /** The picture is taken from outside, also while the camera is still on its way back. */
  get shows(): boolean { return this.on || this.at > 0.4; }

  /** It begins behind your back. */
  enter(yaw: number, pitch: number): void {
    if (this.on) return;
    if (!this.shows) { this.yaw = yaw; this.pitch = Math.min(0, pitch) * 0.5 - 0.25; this.at = 0.4; }
    this.on = true;
  }

  turn(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = Math.max(-1.45, Math.min(1.2, this.pitch - dy));
  }

  zoom(dir: number): void {
    this.far = Math.max(NEAREST, Math.min(FURTHEST, this.far * (dir > 0 ? 1.15 : 1 / 1.15)));
  }

  /** You strike, shoot or throw. */
  act(kind: "melee" | "shoot" | "cast" | "throw", secs: number): void {
    if (!this.body) return;
    this.body.attackAnim = Math.max(0.2, secs);
    this.body.attackHow = kind === "melee" ? undefined : kind;
  }

  /** Your body, as it is now; `base`: the floor below it. */
  show(g: Game, dt: number, time: number, base: number, lift: number, shade: (v: MonsterView, base: number) => void): void {
    if (!this.shows) {
      if (this.view) { this.view.root.visible = false; if (this.view.shadow) this.view.shadow.mesh.visible = false; }
      return;
    }
    if (this.body?.avatarOf !== g || this.body.lord !== g.player) { this.drop(); this.body = new Avatar(g); }
    const m = this.body, p = g.player;
    let v = this.view;
    if (!v || v.weapon !== m.inv.weapon || v.outfit !== outfit(m)) {
      this.clear();
      v = this.view = new MonsterView(m);
      v.own = true;
      v.parts.root.rotation.y = p.yaw;
      this.scene.add(v.root);
    }
    m.casting = g.casting?.colour;
    v.update(dt, time, this.camera.position, true, { x: p.px - Math.sin(p.yaw) * 3, y: p.py - Math.cos(p.yaw) * 3 }, false);
    m.attackAnim = Math.max(0, m.attackAnim - dt);
    v.root.position.y = base + v.rise + lift;
    shade(v, base);
    // From too close one would see its inside.
    v.root.visible = this.at > 0.75;
  }

  place(g: Game, s: Space, dt: number, base: number, lift: number, eye: THREE.PerspectiveCamera): void {
    if (!this.shows) { this.at = 0; return; }
    const p = g.player, c = this.camera, top = this.view?.heights.top ?? 1.7;
    c.rotation.set(this.pitch, this.yaw, 0);
    const from = new THREE.Vector3(p.px * TILE, 0, p.py * TILE), dir = new THREE.Vector3(0, 0, 1).applyEuler(c.rotation);
    from.y = Math.min(base + lift + Math.max(0.6, top * 0.78), s.ceiling(from.x, from.z) - ROOM - 0.02);
    const want = this.on ? this.far : 0, room = clearance(s, from, dir, Math.max(this.at, want));
    // Out and back smoothly, but never a moment behind a wall.
    this.at = Math.min(room, this.at + (want - this.at) * (1 - Math.exp(-dt * (this.on ? 9 : 16))));
    c.position.copy(from).addScaledVector(dir, this.at);
    if (c.fov !== eye.fov || c.aspect !== eye.aspect) { c.fov = eye.fov; c.aspect = eye.aspect; c.updateProjectionMatrix(); }
    c.updateMatrixWorld(true);
  }

  clear(): void {
    if (!this.view) return;
    this.scene.remove(this.view.root);
    this.view.dispose();
    this.view = undefined;
  }

  private drop(): void {
    this.clear();
    this.body = undefined;
  }
}
