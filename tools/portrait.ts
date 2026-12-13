// Draws one creature's head (or head and shoulders) with a feeling on its face, on a clear background: for icons and promotion.
// Run `npm run dev`, open /tools/portrait.html, then from the console or a script:
//   await portrait({ name: "ogre", mood: "thoughtful", yaw: 25, frame: "head" })  ->  a PNG as a data URL
// yaw: degrees the camera goes round to the creature's left; pitch: degrees it looks up from below (negative: from above).
import * as THREE from "three";
import { loadData } from "../src/data";
import { DATA } from "../src/data";
import { Monster } from "../src/game/monster";
import type { Mood } from "../src/net/mood";
import { MonsterView } from "../src/render/monsters";

await loadData(undefined, async (n) => (await fetch(`/data/${n}.json`)).json());

export interface PortraitOpts {
  name?: string; mood?: Mood; size?: number; yaw?: number; pitch?: number;
  /** "head": the face fills it; "bust": head and shoulders. */
  frame?: "head" | "bust";
  /** How far away, as a share of the usual. */
  zoom?: number;
  /** Light colours: the main one (from above, in front), the one behind that draws the outline, and the sky's. */
  key?: number; rim?: number; sky?: number; ground?: number;
  /** Strength of the outline light. */
  rimPower?: number;
  /** Where the main light comes from, in degrees round to the creature's left. */
  keyYaw?: number;
  /** Milliseconds to wait for the painted skin. */
  wait?: number;
}

const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.toneMapping = THREE.ACESFilmicToneMapping;
r.toneMappingExposure = 1.15;
r.setClearColor(0x000000, 0);
document.body.append(r.domElement);

async function portrait(o: PortraitOpts = {}): Promise<string> {
  const size = o.size ?? 1024, rad = Math.PI / 180;
  r.setSize(size, size, false);
  const d = Object.values(DATA.monsters).find((m) => m.name === (o.name ?? "ogre"))!;
  const m = new Monster(d, 0, 0);
  m.state = "wander";
  const v = new MonsterView(m);
  v.update(0.016, 1.3, new THREE.Vector3(0, 1, -5), true);
  const face = v.parts.face;
  if (!face) throw new Error(`${d.name} has no face`);
  // Long enough for the face to settle into the feeling; a blink is waited out.
  for (let n = 0; n < 90; n++) { face.drive({ mood: o.mood ?? "thoughtful", k: 1 }); face.update(0.02); }
  v.root.traverse((c) => { if (c instanceof THREE.Sprite) c.visible = false; });

  const s = new THREE.Scene();
  s.add(v.root);
  s.updateMatrixWorld(true);
  const at = face.head.getWorldPosition(new THREE.Vector3()), hs = face.head.getWorldScale(new THREE.Vector3()).x;
  const bust = o.frame === "bust", target = at.clone().add(new THREE.Vector3(0, bust ? -0.35 * hs : 0.02 * hs, 0));
  const dist = (bust ? 2.6 : 1.3) * hs * (o.zoom ?? 1), yaw = (o.yaw ?? 20) * rad, pitch = (o.pitch ?? 0) * rad;
  // Where the face looks, flat: the camera stands in front of it and goes round.
  const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(face.head.getWorldQuaternion(new THREE.Quaternion()));
  ahead.y = 0;
  ahead.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  cam.position.copy(target).addScaledVector(ahead, Math.cos(pitch) * dist).add(new THREE.Vector3(0, -Math.sin(pitch) * dist, 0));
  cam.lookAt(target);
  const behind = ahead.clone().negate(), keyFrom = ahead.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), (o.keyYaw ?? 35) * rad - yaw);

  s.add(new THREE.HemisphereLight(o.sky ?? 0xe0e8ff, o.ground ?? 0x504030, 1.3));
  const key = new THREE.DirectionalLight(o.key ?? 0xffe6c0, 2.8);
  key.position.copy(target).addScaledVector(keyFrom, 3).add(new THREE.Vector3(0, 2.5, 0));
  key.target.position.copy(target);
  s.add(key, key.target);
  const rim = new THREE.DirectionalLight(o.rim ?? 0x90b0ff, o.rimPower ?? 3);
  rim.position.copy(target).addScaledVector(behind, 3).add(new THREE.Vector3(0, 1.5, 0));
  rim.target.position.copy(target);
  s.add(rim, rim.target);

  // The painted skin is made in the background; until then the model is plain colour.
  await new Promise((done) => setTimeout(done, o.wait ?? 2500));
  r.render(s, cam);
  const url = r.domElement.toDataURL("image/png");
  v.release?.();
  return url;
}

(window as unknown as { portrait: typeof portrait }).portrait = portrait;
document.title = "ready";
