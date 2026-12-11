// A few words at the very beginning of a character's game: what they came for and what it takes. It doesn't stop the game:
// it stays until E or Esc puts it away (those two keys then do nothing else), so it isn't lost to a stray key.
import type { Game } from "../game/game";

let up = false;
/** The intro is on screen: an Esc that lets go of the mouse is for it, not a call for the menu. */
export const introShowing = () => up;

export function showIntro(g: Game): void {
  const p = g.player, box = document.createElement("div");
  box.id = "intro";
  box.innerHTML = `<div class="intro-head">${esc(p.playerName)} the ${esc(p.species.name)} ${esc(p.job.name)}</div>
    <p>Far below, in the deepest vault of the Realm of Zot, lies the <b>Orb of Zot</b>. Many have gone down for it. Few came back.</p>
    <p>The way into Zot is sealed. It opens only to one who carries <b>three runes of Zot</b>, taken from the guardians of the dungeon's deepest branches. Find them, take the Orb, and carry it back up into daylight.</p>
    <div class="intro-foot">Press <b>E</b> or <b>Esc</b> to put this away · F1 or H for help</div>`;
  document.body.appendChild(box);
  up = true;
  const away = () => {
    up = false;
    box.classList.add("gone");
    removeEventListener("keydown", go, true);
    document.removeEventListener("pointerlockchange", letGo);
    setTimeout(() => box.remove(), 900);
  };
  const go = (e: KeyboardEvent) => {
    if (e.code !== "KeyE" && e.code !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    away();
  };
  // With the mouse held, the browser keeps Esc for itself and only lets go of the mouse.
  const letGo = () => { if (!document.pointerLockElement && document.hasFocus()) away(); };
  addEventListener("keydown", go, true);
  document.addEventListener("pointerlockchange", letGo);
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
