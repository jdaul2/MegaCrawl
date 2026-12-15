// The name of a branch, large across the view for a few seconds, the first time you set foot in it.
import { DATA } from "../data";
import { isBusy } from "./busy";

let turn = 0;

/** Shown once the new floor can be seen. */
export function showArrival(branch: string): void {
  const name = DATA.branches[branch]?.longName, mine = ++turn;
  if (!name) return;
  document.getElementById("arrival")?.remove();
  const el = document.createElement("div"), b = document.createElement("b");
  el.id = "arrival";
  b.textContent = name[0].toUpperCase() + name.slice(1);
  el.append(b);
  document.body.append(el);
  const after = (ms: number, f: () => void) => setTimeout(() => { if (mine === turn) f(); }, ms);
  const begin = () => {
    if (isBusy()) { after(150, begin); return; }
    after(500, () => { el.classList.add("on"); after(4200, () => { el.classList.remove("on"); after(1800, () => el.remove()); }); });
  };
  after(250, begin);
}
