// A concept sheet for a low-poly look: exaggerated proportions, few triangles, painted textures.
// Run `npm run dev` and open /tools/concept.html.
import * as THREE from "three";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let seed = 7;
const R = (a = 0, b = 1) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return a + (((seed >>> 8) & 0xffff) / 65536) * (b - a); };

// ------------------------------------------------------------------ painted textures

function paint(n: number, f: (x: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas"), x = c.getContext("2d")!;
  c.width = c.height = n;
  f(x);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const blot = (x: CanvasRenderingContext2D, n: number, cx: number, cy: number, rx: number, ry: number, col: string, a: number) => {
  x.globalAlpha = a;
  x.fillStyle = col;
  for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { x.beginPath(); x.ellipse(cx + dx, cy + dy, rx, ry, 0, 0, 7); x.fill(); }
  x.globalAlpha = 1;
};
/** Across: the underside at both edges, the back in the middle. Down: along the limb. */
const hide = paint(256, (x) => {
  const g = x.createLinearGradient(0, 0, 256, 0);
  for (const [k, c] of [[0, "#b9b56a"], [0.1, "#8f9a4c"], [0.17, "#1b4038"], [0.3, "#235c40"], [0.42, "#3f9440"], [0.5, "#6fc43e"], [0.58, "#3f9440"], [0.7, "#1f5a46"], [0.83, "#1b3c44"], [0.9, "#8f9a4c"], [1, "#b9b56a"]] as const) g.addColorStop(k, c);
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) blot(x, 256, R(40, 216), R(0, 256), R(2, 8), R(2, 5), ["#12302e", "#1e4a58", "#3d8a3a", "#86cc46"][Math.floor(R(0, 4))], R(0.1, 0.32));
  // Folds across the back: a dark stroke with a light one under it.
  for (let i = 0; i < 8; i++) for (let u = 44; u < 212; u += 3) {
    const y = i * 32 + 10 + 9 * Math.sin(((u - 44) / 168) * Math.PI) + R(-1, 1);
    blot(x, 256, u, y, 3, 2.6, "#0d2622", 0.55);
    blot(x, 256, u, y + 6, 3, 2, "#a6e45c", 0.3);
  }
  for (let i = 0; i < 26; i++) {
    const u = R(70, 186), v = R(0, 256), r = R(3, 6.5);
    blot(x, 256, u + 1, v + 2, r + 1.5, r + 1.5, "#0d2a26", 0.6);
    blot(x, 256, u, v, r, r, "#5aa83e", 0.9);
    blot(x, 256, u - r * 0.3, v - r * 0.35, r * 0.45, r * 0.4, "#d4f58c", 0.85);
  }
  // Two rows of suckers.
  for (let i = 0; i < 8; i++) for (const u of [11, 245]) {
    const v = i * 32 + 16;
    blot(x, 256, u, v, 11, 12, "#4a4a24", 0.75);
    blot(x, 256, u, v - 1, 9, 10, "#dcd79a", 1);
    blot(x, 256, u, v + 1, 5, 6, "#5c3426", 0.95);
    blot(x, 256, u, v + 2, 2.6, 3, "#240f10", 1);
  }
});
const iris = paint(256, (x) => {
  const g = x.createRadialGradient(128, 128, 20, 128, 128, 128);
  for (const [k, c] of [[0, "#ffe23c"], [0.34, "#f2c010"], [0.55, "#d98a06"], [0.7, "#8e4204"], [0.75, "#3c1404"], [0.8, "#a8742c"], [0.9, "#8a3a1c"], [1, "#3a100a"]] as const) g.addColorStop(k, c);
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  x.lineCap = "round";
  const line = (a: number, r: number, b: number, q: number) => { x.moveTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); x.lineTo(128 + Math.cos(b) * q, 128 + Math.sin(b) * q); };
  for (let i = 0; i < 150; i++) {
    const a = R(0, 6.283), r = R(22, 50);
    x.strokeStyle = ["#fff07a", "#b85c04", "#ffcf20", "#7a3404"][i % 4];
    x.globalAlpha = R(0.25, 0.7);
    x.lineWidth = R(1, 3);
    x.beginPath();
    line(a, r, a, Math.min(r + R(16, 40), 90));
    x.stroke();
  }
  x.globalAlpha = 0.8;
  x.strokeStyle = "#8c1c10";
  for (let i = 0; i < 26; i++) {
    let a = i * 0.2417 + R(-0.1, 0.1), r = 128;
    x.lineWidth = R(1.2, 3);
    x.beginPath();
    while (r > 99) { const b = a + R(-0.07, 0.07); line(a, r, b, r - 8); a = b; r -= 8; }
    x.stroke();
  }
  // A slit. The light in the eye is painted on, as it was then.
  x.globalAlpha = 1;
  const slit = (c: string, w: number, h: number) => { x.fillStyle = c; x.beginPath(); x.moveTo(128, 128 - h); x.quadraticCurveTo(128 + w * 2, 128, 128, 128 + h); x.quadraticCurveTo(128 - w * 2, 128, 128, 128 - h); x.fill(); };
  slit("#5a2204", 23, 80);
  slit("#060202", 15, 72);
  x.fillStyle = "#fffdf0";
  x.beginPath();
  for (const [a, b] of [[76, 112], [104, 98], [111, 112], [88, 130]]) x.lineTo(a, b);
  x.fill();
  x.globalAlpha = 0.45;
  x.beginPath();
  x.ellipse(170, 168, 16, 6, -0.5, 0, 7);
  x.fill();
});

// ------------------------------------------------------------------ the model

const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
const ROOT = new THREE.Color(0x4a6474), MID = new THREE.Color(0xa8c0bc), TIP = new THREE.Color().setRGB(2.3, 1.75, 1.2);
const tint = (t: number) => (t < 0.5 ? ROOT.clone().lerp(MID, t / 0.5) : MID.clone().lerp(TIP, ((t - 0.5) / 0.5) ** 1.3));
function vertex(p: THREE.Vector3, u: number, v: number, c: THREE.Color): void { pos.push(p.x, p.y, p.z); uv.push(u, v); col.push(c.r, c.g, c.b); }

interface Arm { pts: THREE.Vector3[]; r: number; sides: number; steps: number; curl: THREE.Vector3; coil: number; turns: number; fat?: number; /** The hook bends backwards: the suckers are outside it. */ back?: boolean }
/** A limb through `pts` that ends in a hook towards `curl`. */
function arm(a: Arm): void {
  const c = new THREE.CatmullRomCurve3(a.pts, false, "centripetal"), path = Array.from({ length: a.steps }, (_, i) => c.getPointAt(i / (a.steps - 1)));
  const T = c.getTangentAt(1), axis = T.clone().cross(a.curl).normalize(), n = Math.max(4, Math.round(a.turns * 6.5));
  let p = path[path.length - 1].clone(), len = a.coil;
  for (let i = 0; i < n; i++) { T.applyAxisAngle(axis, (a.turns * 6.283) / n); p = p.clone().addScaledVector(T, len); len *= 0.87; path.push(p); }
  const L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + path[i].distanceTo(path[i - 1]));
  const at = (i: number) => path[Math.min(path.length - 1, Math.max(0, i))], dir = (i: number) => at(i + 1).clone().sub(at(i - 1)).normalize();
  // The frame is set at the hook, so that the suckers are inside it, and carried back to the root.
  const side: THREE.Vector3[] = [];
  let b = axis.clone().multiplyScalar(a.back ? -1 : 1);
  for (let i = path.length - 1; i >= 0; i--) { const t = dir(i); b = b.clone().addScaledVector(t, -b.dot(t)).normalize(); side[i] = b; }
  const all = L[L.length - 1], first = pos.length / 3, m = a.sides + 1, rings = path.length - 1;
  path.forEach((q, i) => {
    const t = dir(i), k = L[i] / all, r = a.r * ((1 - k) ** (a.fat ?? 1.15) * 0.93 + 0.07) * (i % 2 && k < 0.7 ? 1.05 : 0.97), under = t.clone().cross(side[i]).negate();
    if (i === rings) { vertex(q.clone().addScaledVector(t, r), 0.5, L[i] * 0.55, tint(1)); return; }
    for (let s = 0; s <= a.sides; s++) { const w = (s / a.sides) * 6.283, d = under.clone().multiplyScalar(Math.cos(w)).addScaledVector(side[i], Math.sin(w) * 1.06); vertex(q.clone().addScaledVector(d, r), s / a.sides, L[i] * 0.55, tint(k)); }
  });
  for (let i = 0; i < rings - 1; i++) for (let s = 0; s < a.sides; s++) { const x = first + i * m + s; idx.push(x, x + 1, x + m, x + 1, x + m + 1, x + m); }
  for (let s = 0; s < a.sides; s++) { const x = first + (rings - 1) * m + s; idx.push(x, x + 1, first + rings * m); }
}
const both = (f: (s: number) => void) => { f(-1); f(1); };

const C = V(0, 1.66, 0.1), E = V(0, 1.6, -0.5), RE = 0.74;
// Arms that slap and crush: far too big for it.
both((s) => arm({ pts: [V(s * 0.55, 1.8, 0.2), V(s * 1.25, 2.4, 0.1), V(s * 2.05, 2.45 + s * 0.14, -0.3), V(s * 2.5, 1.65 + s * 0.2, -0.85), V(s * 2.35, 0.95 + s * 0.22, -1.3)], r: 0.5, sides: 7, steps: 10, curl: V(-s, 0.25, -0.35), coil: 0.32, turns: 0.85, fat: 0.85 }));
// It stands on four more, knees out, the ends bent up off the ground.
both((s) => {
  arm({ pts: [V(s * 0.5, 1.15, -0.05), V(s * 1.05, 1.15, -0.45), V(s * 1.4, 0.45, -0.85), V(s * 1.6, 0.13, -1.25)], r: 0.38, sides: 6, steps: 8, curl: V(s * 0.1, 1, 0.1), coil: 0.22, turns: 0.7, back: true });
  arm({ pts: [V(s * 0.45, 1.25, 0.6), V(s * 1.15, 1.2, 0.85), V(s * 1.6, 0.42, 1.1), V(s * 1.95, 0.13, 1.3)], r: 0.38, sides: 6, steps: 8, curl: V(0, 1, 0), coil: 0.22, turns: 0.75, back: true });
});
// A mane that never lies down.
([[-0.5, 2.3, 0.3, -1.15, 3.3, 0.35, -1], [0.1, 2.45, 0.35, 0.3, 3.65, 0.4, 1], [0.52, 2.25, 0.4, 1.3, 3.15, 0.6, 1], [-0.22, 2.35, 0.6, -0.5, 3.2, 1.15, -1], [0.3, 2.1, 0.9, 0.75, 2.6, 1.6, 1], [-0.45, 1.95, 0.9, -1.1, 2.2, 1.55, -1]] as const).forEach(([x, y, z, X, Y, Z, s], i) =>
  arm({ pts: [V(x * 0.8, y - 0.35, z), V(x * 1.15 - s * 0.08, y + (Y - y) * 0.4, z + (Z - z) * 0.3), V(X, Y, Z)], r: 0.26 + 0.04 * (i % 2), sides: 5, steps: 6, curl: V(s, i === 1 ? 0.1 : 0, i > 2 ? 0.5 : -0.35), coil: 0.2, turns: 0.72 }));
// The rim of the eye is roots too: they start at its edge, cling to it, and then let go.
([[-1.0, 0.55, 1.0], [-0.52, 0.72, 1.25], [0.02, 0.8, 1.0], [0.5, 0.74, 1.35], [0.98, 0.52, 1.05], [-0.95, -0.5, 0.75], [-0.45, -0.75, 1.0], [0.12, -0.86, 0.8], [0.6, -0.68, 1.05], [1.08, -0.42, 0.7]] as const).forEach(([az, el, len], i) => {
  const on = (e: number, q: number, a = az) => E.clone().add(V(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(RE * q)), up = el > 0, s = Math.sign(az) || 1, a = az * 1.12;
  const free = on(el * (up ? 1.75 : 1.8), 1.5, a), out = V(Math.sin(a) * 0.9, up ? 0.75 : -0.35, up ? -0.25 : -0.75).normalize();
  arm({ pts: [on(up ? el * 0.95 : el * 1.25, 0.84), on(up ? el * 1.3 : el * 1.45, 1.2), free, free.clone().addScaledVector(out, 0.42 * len)], r: 0.17, sides: 5, steps: 6, curl: V(s * (up ? 1 : 0.8), up ? -0.5 : 0.7, up ? -0.8 : -0.3), coil: 0.13 * len, turns: 0.75, fat: 0.8, back: i % 3 === 1 });
});
// The body is only what holds the eye and the roots together.
{
  const W = 12, H = 8, first = pos.length / 3;
  for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
    const u = (0.5 - j / H) * Math.PI, a = (i / W) * 6.283, d = V(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)), lump = 1 + 0.06 * Math.sin(a * 4 + j) * Math.cos(u);
    vertex(C.clone().add(V(d.x * 1.0 * lump, d.y * 0.95 * lump, d.z * 1.05)), 0.22 + 0.56 * Math.abs(((i / W) * 2) - 1), (j / H) * 1.5, ROOT.clone().lerp(MID, 0.25 + 0.4 * Math.max(0, d.y)));
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = first + j * (W + 1) + i; if (j) idx.push(x, x + W + 1, x + 1); if (j < H - 1) idx.push(x + 1, x + W + 1, x + W + 2); }
}
/** Lids: a heavy one that scowls, and a pouch. */
function lid(edge: (k: number) => number, end: number, lip: number, light: number): void {
  const W = 12, prof: [number, number][] = [[0, 0.97], [0, 1 + lip * 0.75], [0.14, 1 + lip], [0.42, 1 + lip * 0.55], [1, 1]], first = pos.length / 3;
  for (const [t, r] of prof) for (let i = 0; i <= W; i++) {
    const k = (i / W) * 2 - 1, az = k * 1.95, shut = edge(Math.min(1, Math.abs(k) * 1.5)), e = shut + (end - shut) * t, q = RE * (1 + (r - 1) * (1 - 0.45 * k * k) * (i % 2 ? 1.12 : 0.88));
    vertex(E.clone().add(V(Math.sin(az) * Math.cos(e) * q, Math.sin(e) * q, -Math.cos(az) * Math.cos(e) * q)), 0.28 + 0.3 * t, (i / W) * 1.6 + 0.04, r < 1 ? ROOT.clone().multiplyScalar(0.35) : tint(light * (t < 0.2 ? 1 : 0.45) * (i % 2 ? 1 : 0.7)));
  }
  for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < W; i++) { const x = first + j * (W + 1) + i, y = x + W + 1; if (end > 0) idx.push(x, y, x + 1, x + 1, y, y + 1); else idx.push(x, x + 1, y, x + 1, y + 1, y); }
}
lid((k) => 0.4 * (1 - Math.abs(k) ** 3.2) - 0.2 * (1 - Math.abs(k)) ** 1.3, 1.5, 0.26, 0.5);
lid((k) => -0.66 * (1 - Math.abs(k) ** 2.4), -1.45, 0.14, 0.4);

const geo = new THREE.BufferGeometry();
geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
geo.setIndex(idx);
geo.computeVertexNormals();
const ball = new THREE.SphereGeometry(RE * 0.985, 14, 9), bp = ball.attributes.position;
for (let i = 0; i < bp.count; i++) ball.attributes.uv.setXY(i, 0.5 - bp.getX(i) / (RE * 2.02), 0.5 + (bp.getY(i) + 0.03) / (RE * 2.02));
const skin = new THREE.MeshLambertMaterial({ map: hide, vertexColors: true }), eye = new THREE.MeshLambertMaterial({ map: iris, emissive: 0xffffff, emissiveMap: iris, emissiveIntensity: 0.45 });
const tris = (idx.length + ball.index!.count) / 3;

function beast(wire = false): THREE.Group {
  const g = new THREE.Group(), grey = new THREE.MeshLambertMaterial({ color: 0x8a8f96, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), b = new THREE.Mesh(geo, wire ? grey : skin), e = new THREE.Mesh(ball, wire ? grey : eye);
  e.position.copy(E);
  g.add(b, e);
  if (wire) for (const m of [b, e]) { const l = new THREE.LineSegments(new THREE.WireframeGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x15181c })); l.position.copy(m.position); g.add(l); }
  return g;
}
/** Somebody 1.8 tall, for size. */
function person(): THREE.Group {
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0x6a707a });
  const p = (top: number, h: number, foot: number, x: number, y: number) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(top, foot, h, 7), m); b.position.set(x, y, 0); g.add(b); };
  p(0.21, 0.6, 0.14, 0, 1.18);
  p(0.1, 0.24, 0.085, 0, 1.67);
  both((s) => { p(0.1, 0.88, 0.06, s * 0.1, 0.44); p(0.06, 0.66, 0.045, s * 0.27, 1.12); });
  return g;
}

// ------------------------------------------------------------------ the sheet

const W = 2400, H = 1640, r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(W, H);
r.domElement.id = "c";
document.body.prepend(r.domElement);
r.setClearColor(0x23262c);
r.clear();
r.setScissorTest(true);
interface View { dir: THREE.Vector3; up?: THREE.Vector3; at: THREE.Vector3; tall: number; persp?: boolean; wire?: boolean; man?: THREE.Vector3 }
function view(x: number, y: number, w: number, h: number, o: View): void {
  const s = new THREE.Scene(), cam = o.persp ? new THREE.PerspectiveCamera(34, w / h, 0.1, 60) : new THREE.OrthographicCamera((-o.tall * w) / h / 2, (o.tall * w) / h / 2, o.tall / 2, -o.tall / 2, 0.1, 60);
  s.background = new THREE.Color(0x343840);
  if (o.up) cam.up.copy(o.up);
  cam.position.copy(o.at).addScaledVector(o.dir.clone().normalize(), o.persp ? o.tall / 2 / Math.tan((17 * Math.PI) / 180) : 20);
  cam.lookAt(o.at);
  const key = new THREE.DirectionalLight(0xfff0d0, 2.7), rim = new THREE.DirectionalLight(0x6fb0d0, 1.3);
  key.position.set(3, 6, -5);
  rim.position.set(-5, 2, 4);
  s.add(new THREE.HemisphereLight(0xdfeaf0, 0x3a3c50, 1.9), key, rim, beast(o.wire), new THREE.GridHelper(14, 14, 0x565c68, 0x464b55));
  if (o.man) { const p = person(); p.position.copy(o.man); s.add(p); }
  r.setViewport(x, H - y - h, w, h);
  r.setScissor(x, H - y - h, w, h);
  r.render(s, cam);
}
view(40, 110, 1040, 760, { dir: V(0, 0, -1), at: V(0.28, 1.92, 0), tall: 4.75, man: V(3.2, 0, 0) });
view(1100, 110, 630, 760, { dir: V(1, 0, 0), at: V(0, 1.92, -0.05), tall: 4.75 });
view(1750, 110, 610, 760, { dir: V(0, 1, 0), up: V(0, 0, 1), at: V(0, 0, 0.1), tall: 7 });
view(40, 890, 1080, 710, { dir: V(-0.55, 0.16, -1), at: V(0.1, 1.72, -0.2), tall: 5.0, persp: true });
view(1140, 890, 620, 710, { dir: V(-0.55, 0.16, -1), at: V(0.1, 1.8, -0.2), tall: 6.7, persp: true, wire: true });

const o = document.getElementById("o")!;
const text = (x: number, y: number, t: string, c: string, w = 0) => { const d = document.createElement("div"); d.className = `t ${c}`; d.textContent = t; d.style.cssText = `left:${x}px;top:${y}px;${w ? `width:${w}px` : ""}`; o.append(d); };
const img = (src: string, x: number, y: number, n: number) => { const i = new Image(); i.src = src; i.style.cssText = `left:${x}px;top:${y}px;width:${n}px;height:${n}px`; o.append(i); return i; };
text(40, 34, "Tentacled monstrosity", "h");
text(1750, 48, `${tris} triangles, two 256 px painted textures, one grid square = 1 m`, "s");
text(60, 122, "Front", "v");
text(1120, 122, "Side", "v");
text(1770, 122, "Top", "v");
text(60, 902, "Three-quarter", "v");
text(1160, 902, "Wireframe", "v");
text(1790, 886, "Reference icon", "v");
text(1990, 886, "Textures", "v");
const pictures = [img("./concept-ref.png", 1790, 926, 180), img((hide.image as HTMLCanvasElement).toDataURL(), 1990, 926, 180), img((iris.image as HTMLCanvasElement).toDataURL(), 2180, 926, 180)];
["#0f2a26", "#1e4a58", "#2f7a3a", "#6fc43e", "#d4f58c", "#b9b56a", "#f2c010", "#8e4204"].forEach((c, i) => { const d = document.createElement("div"); d.className = "sw"; d.style.cssText = `left:${1790 + i * 72}px;top:1130px;background:${c}`; o.append(d); });
[
  ["Eye", "Far too large for the body, half under a heavy brow. More limbs sprout straight from its rim, as in the icon."],
  ["Arms", "Two slapping limbs, as thick as a person at the root, reach wider than it is tall."],
  ["Body", "Almost none: a sack behind the eye, where the roots meet."],
  ["Hooks", "Every limb ends in the icon's curl. Dark at the root and lime at the tip, so the outline reads in a dim corridor."],
].forEach(([a, b], i) => { text(1790, 1216 + i * 94, a, "v"); text(1790, 1246 + i * 94, b, "s", 570); });
await Promise.all(pictures.map((p) => p.decode()));
document.title = "ready";
