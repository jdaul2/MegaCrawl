// While a level is being made or drawn for the first time: the view blurs, and a small word says why.
// It stays until the new level has been drawn smoothly for a few frames, so the stutter of the first frames is hidden too.

let el: HTMLDivElement | undefined;
let shownAt = 0, deadline = 0, smooth = 0;
/** The new level is there; now it only has to draw smoothly. */
let arrived = false;

function element(): HTMLDivElement {
  if (el) return el;
  el = document.createElement("div");
  el.id = "busy";
  el.innerHTML = `<span>Loading...</span>`;
  document.body.appendChild(el);
  return el;
}

export const isBusy = (): boolean => !!el?.classList.contains("on");

/** Blur the view. `arrivedAlready`: what it waits for has happened, and only the drawing is left. */
export function busy(text = "Loading...", arrivedAlready = false): void {
  const e = element();
  e.firstElementChild!.textContent = text;
  if (!isBusy()) shownAt = performance.now();
  e.classList.add("on");
  deadline = performance.now() + 12000;
  arrived = arrivedAlready;
  smooth = 0;
}

/** What it waited for is there. */
export function arrivedNow(): void {
  if (isBusy()) { arrived = true; smooth = 0; }
}

export function unbusy(): void {
  el?.classList.remove("on");
}

/** Each frame, with the milliseconds since the last. */
export function busyFrame(ms: number): void {
  if (!isBusy()) return;
  const now = performance.now();
  smooth = arrived && ms < 50 ? smooth + 1 : 0;
  if (smooth >= 5 && now - shownAt > 250 || now > deadline) unbusy();
}
