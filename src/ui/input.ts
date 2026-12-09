import { OPTIONS } from "./options";

export class Input {
  keys = new Set<string>();
  private mdx = 0;
  private mdy = 0;
  lmb = false;
  rmb = false;
  rmbPressed = false;
  /** Set on a fresh left click (cleared by whoever consumes it). */
  lmbPressed = false;
  onKey?: (e: KeyboardEvent) => void;
  onKeyUp?: (e: KeyboardEvent) => void;
  /** The mouse stays the browser's: there is nothing to aim. */
  free = false;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      // Tab/F1/Alt are game keys: stop focus changes, browser help and the Alt menu bar.
      if (e.code === "Tab" || e.code === "F1" || e.key === "Alt") e.preventDefault();
      if (!e.repeat) this.onKey?.(e);
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => {
      if (e.key === "Alt") e.preventDefault();
      this.keys.delete(e.code);
      this.onKeyUp?.(e);
    });
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.lmb = this.rmb = false;
    });
    canvas.addEventListener("click", () => {
      this.capture();
    });
    window.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.mdx += e.movementX;
      this.mdy += e.movementY;
    });
    window.addEventListener("mousedown", (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.lmb = true; this.lmbPressed = true; }
      if (e.button === 2) { this.rmb = true; this.rmbPressed = true; }
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.lmb = false;
      if (e.button === 2) this.rmb = false;
    });
    window.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Browsers refuse for a moment after Esc; a click on the view does it then. */
  capture(): void {
    if (!this.locked && !this.free) void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  consumeMouse(): [number, number] {
    const k = 0.0022 * OPTIONS.sensitivity, r: [number, number] = [this.mdx * k, this.mdy * k * (OPTIONS.invertY ? -1 : 1)];
    this.mdx = this.mdy = 0;
    return r;
  }

  down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }
}
