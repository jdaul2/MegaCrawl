// Caught in a net or a web: what hangs in front of your eyes. The strands nearest to them are large, dark and out of focus, those
// a little further off can be made out, and little light comes through. It swings behind when you turn your head.

export type Snare = "net" | "web";
const W = 1600, H = 1000;

type P = [number, number];
const rr = (a: number, b: number) => a + Math.random() * (b - a);

/** A slow random bulge, so that nothing hangs straight. */
function drape(size: number): (x: number, y: number) => P {
  const waves = Array.from({ length: 5 }, () => [rr(1, 3.2) / W, rr(1, 3.2) / W, rr(0, 7), rr(0, 7), rr(0.4, 1)]);
  return (x, y) => {
    let dx = 0, dy = 0;
    for (const [fx, fy, a, b, k] of waves) {
      dx += Math.sin((x * fx + y * fy) * 6.28 + a) * k * size;
      dy += Math.cos((y * fx - x * fy) * 6.28 + b) * k * size;
    }
    // Drawn tight over the face, and slack towards the sides.
    const u = x / W - 0.5, v = y / H - 0.5, bulge = 0.86 + 0.3 / (1 + 2 * (u * u + v * v));
    return [W / 2 + (x - W / 2) * bulge + dx, H / 2 + (y - H / 2) * bulge + dy + 60 * Math.min(1, u * u)];
  };
}

/** Rope in diamonds, knotted where it crosses. */
function net(c: CanvasRenderingContext2D, cell: number, thick: number, tones: [string, string, string]): void {
  const at = drape(cell * 0.2), n = Math.ceil((W + H) / cell) + 2, knot = (i: number, j: number): P => at(W / 2 + ((i - j) * cell) * 0.62, H / 2 + ((i + j) * cell) * 0.5);
  const rope = (a: P, b: P) => {
    const mx = (a[0] + b[0]) / 2 + rr(-0.06, 0.06) * cell, my = (a[1] + b[1]) / 2 + rr(0, 0.12) * cell;
    const line = (w: number, style: string, off = 0, dash: number[] = []) => {
      c.beginPath();
      c.moveTo(a[0] + off, a[1] + off);
      c.quadraticCurveTo(mx + off, my + off, b[0] + off, b[1] + off);
      c.lineWidth = w;
      c.strokeStyle = style;
      c.setLineDash(dash);
      c.stroke();
    };
    line(thick * 1.5, tones[0], thick * 0.25);
    line(thick, tones[1]);
    // The twist of the strands.
    line(thick * 0.5, tones[2], -thick * 0.18, [thick * 0.55, thick * 0.6]);
  };
  c.lineCap = "round";
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const a = knot(i, j);
    if (a[0] < -cell * 2 || a[0] > W + cell * 2 || a[1] < -cell * 2 || a[1] > H + cell * 2) continue;
    rope(a, knot(i + 1, j));
    rope(a, knot(i, j + 1));
  }
  c.setLineDash([]);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const [x, y] = knot(i, j);
    if (x < -cell || x > W + cell || y < -cell || y > H + cell) continue;
    for (const [r, style, off] of [[1.15, tones[0], 0.2], [0.95, tones[1], 0], [0.45, tones[2], -0.3]] as [number, string, number][]) {
      c.beginPath();
      c.ellipse(x + off * thick, y + off * thick, thick * r, thick * r * 0.8, rr(-0.5, 0.5), 0, 7);
      c.fillStyle = style;
      c.fill();
    }
  }
}

/** Threads that run out from a few places, with others sagging between them. */
function web(c: CanvasRenderingContext2D, hubs: number, thick: number, alpha: number): void {
  const shade = (a: number) => `rgba(${206 + rr(-12, 12) | 0},${210 + rr(-12, 12) | 0},${214 + rr(-12, 12) | 0},${a})`;
  c.lineCap = "round";
  for (let h = 0; h < hubs; h++) {
    const x = W * (hubs === 1 ? rr(0.35, 0.65) : (h + rr(0.1, 0.9)) / hubs), y = H * rr(0.1, 0.9), spokes = Array.from({ length: 15 }, (_, i) => (i + rr(-0.3, 0.3)) / 15 * Math.PI * 2);
    const far = spokes.map(() => rr(0.5, 1.1) * W * 0.75), sag = rr(0.78, 0.9);
    for (const [i, a] of spokes.entries()) {
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * far[i] * 0.5 + rr(-20, 20), y + Math.sin(a) * far[i] * 0.5 + rr(0, 40), x + Math.cos(a) * far[i], y + Math.sin(a) * far[i]);
      c.lineWidth = thick * rr(0.8, 1.5);
      c.strokeStyle = shade(alpha);
      c.stroke();
    }
    for (let r = 18, gap = 18; r < W * 0.8; r += gap *= 1.11) for (const [i, a] of spokes.entries()) {
      const j = (i + 1) % spokes.length, b = spokes[j] + (j ? 0 : Math.PI * 2), m = (a + b) / 2, q = r * rr(0.95, 1.05);
      // Torn here and there.
      if (r > far[i] || r > far[j] || Math.random() < 0.12) continue;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      c.quadraticCurveTo(x + Math.cos(m) * q * sag, y + Math.sin(m) * q * sag + 6, x + Math.cos(b) * r, y + Math.sin(b) * r);
      c.lineWidth = thick * rr(0.4, 0.9);
      c.strokeStyle = shade(alpha * rr(0.45, 0.9));
      c.stroke();
    }
    const g = c.createRadialGradient(x, y, 0, x, y, 130);
    g.addColorStop(0, shade(alpha * 0.8));
    g.addColorStop(1, "rgba(210,214,218,0)");
    c.fillStyle = g;
    c.fillRect(x - 130, y - 130, 260, 260);
  }
  // Loose ends, and what has gathered in them.
  for (let i = 0; i < 26; i++) {
    const x = rr(0, W), y = rr(-40, H);
    c.beginPath();
    c.moveTo(x, y);
    c.bezierCurveTo(x + rr(-80, 80), y + rr(20, 140), x + rr(-80, 80), y + rr(60, 200), x + rr(-60, 60), y + rr(80, 320));
    c.lineWidth = thick * rr(0.5, 1.4);
    c.strokeStyle = shade(alpha * rr(0.3, 0.8));
    c.stroke();
  }
}

interface Layer { el: HTMLCanvasElement; /** How far it swings. */ swing: number }

export class SnareView {
  private root?: HTMLDivElement;
  private layers: Layer[] = [];
  private kind?: Snare;
  /** 0: gone, 1: all over you. */
  private on = 0;
  private t = 0;
  private sway = [0, 0, 0, 0];
  private last = [0, 0];

  constructor(private canvas: HTMLCanvasElement) {}

  private build(kind: Snare): void {
    this.root?.remove();
    const root = this.root = document.createElement("div"), layer = (blur: number, opacity: number, swing: number, draw: (c: CanvasRenderingContext2D) => void) => {
      const el = document.createElement("canvas");
      el.width = W; el.height = H;
      el.style.cssText = `position:absolute;left:-9%;top:-9%;width:118%;height:118%;opacity:${opacity};filter:blur(${blur}vmin);will-change:transform`;
      draw(el.getContext("2d")!);
      root.append(el);
      return { el, swing };
    };
    root.className = "snare";
    root.style.cssText = "position:fixed;inset:0;overflow:hidden;pointer-events:none;will-change:opacity;"
      + `background:radial-gradient(ellipse at 50% 48%, rgba(6,5,4,${kind === "net" ? 0.3 : 0.2}) 0%, rgba(6,5,4,0.5) 55%, rgba(4,3,3,0.86) 100%);backdrop-filter:blur(${kind === "net" ? 1.2 : 2}px)`;
    this.layers = kind === "net"
      ? [layer(0.16, 0.95, 14, (c) => net(c, 170, 11, ["rgba(8,5,3,0.75)", "#43331f", "#7d6440"])), layer(0.95, 0.88, 34, (c) => net(c, 470, 40, ["rgba(4,3,2,0.8)", "#1d150c", "#33261a"]))]
      : [layer(0.1, 0.75, 12, (c) => web(c, 3, 2.4, 0.6)), layer(0.75, 0.6, 32, (c) => web(c, 1, 15, 0.5))];
    this.canvas.after(root);
    this.kind = kind;
  }

  /** Each frame; `yaw` and `pitch` are where you look, in radians. */
  update(dt: number, kind: Snare | undefined, yaw: number, pitch: number): void {
    if (!kind && this.on <= 0) return;
    if (kind && (kind !== this.kind || this.on <= 0)) {
      this.build(kind);
      this.on = this.t = 0;
      this.sway = [0, 0, 0, 0];
      this.last = [yaw, pitch];
    }
    // It falls on you at once, and is thrown off a little more slowly.
    this.on = kind ? Math.min(1, this.on + dt * 5) : Math.max(0, this.on - dt * 2.5);
    this.t += dt;
    if (this.on <= 0) { this.root?.remove(); this.root = undefined; this.layers = []; this.kind = undefined; return; }
    const s = this.sway, turn = Math.atan2(Math.sin(yaw - this.last[0]), Math.cos(yaw - this.last[0])), h = Math.min(dt, 0.05);
    s[2] += turn * 9 - (s[0] * 60 + s[2] * 7) * h;
    s[3] += (pitch - this.last[1]) * 9 - (s[1] * 60 + s[3] * 7) * h;
    for (const i of [0, 1]) s[i] = Math.max(-1.6, Math.min(1.6, s[i] + s[i + 2] * h));
    this.last = [yaw, pitch];
    const k = this.on * (2 - this.on), breath = Math.sin(this.t * 1.7);
    this.root!.style.opacity = String(Math.min(1, k * 1.4));
    for (const l of this.layers) {
      const x = s[0] * l.swing + Math.sin(this.t * 0.6) * l.swing * 0.12, y = s[1] * l.swing + breath * l.swing * 0.1 - (1 - k) * (kind ? 420 : 260);
      l.el.style.transform = `translate(${(x / 10).toFixed(2)}vmin,${(y / 10).toFixed(2)}vmin) scale(${(1 + breath * 0.004 + (1 - k) * 0.15).toFixed(4)}) rotate(${(s[0] * 0.5).toFixed(2)}deg)`;
    }
  }

  clear(): void {
    this.root?.remove();
    this.root = undefined;
    this.on = 0;
    this.kind = undefined;
  }
}
