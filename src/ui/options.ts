// The player's settings, kept in the browser. Shown from the main menu and from the help screen.
import { SOUND } from "../audio/sound";
import { DESKTOP } from "../desktop";

const KEY = "megacrawl-options";

export const OPTIONS = { remains: "full", sensitivity: 1, invertY: false, fov: 75, resolution: 1, noSpectators: false, voiceHear: true, voiceEcho: false, voiceSpeak: "hold", voiceVolume: 1, incant: "local", npcVoice: "aloud", npcVolume: 1, painVoice: "low", spoilers: false, server: "", tutorial: true, touch: "auto", aimAssist: true, touchLook: 1, recordMB: 100, autoRecord: true };

/** The game's own server: the one this build was made for, or the one that served the page. */
export function defaultServer(): string {
  const own = import.meta.env.VITE_SERVER as string | undefined;
  if (own) return own;
  const u = new URL("ws", location.href);
  u.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  u.search = u.hash = "";
  return u.href;
}
/** A server's address as it may be written: ws:// or wss://, and a host. */
export const goodServer = (s: string): boolean => { try { const u = new URL(s); return (u.protocol === "ws:" || u.protocol === "wss:") && !!u.host; } catch { return false; } };
/** Where online play goes: the one in the options if it is a proper address, else the game's own. */
export const serverUrl = (): string => (goodServer(OPTIONS.server.trim()) ? OPTIONS.server.trim() : defaultServer());
try {
  const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
  for (const k of Object.keys(OPTIONS) as (keyof typeof OPTIONS)[]) if (typeof s[k] === typeof OPTIONS[k]) (OPTIONS as Record<string, unknown>)[k] = s[k];
} catch { /* the defaults will do */ }

/** What the tips about the controls (ui/tutorial.ts) have done: whether the player has been asked if they want them, and which have been shown. */
const TIPS_KEY = "megacrawl-tutorial";
export const TIPS: { asked: boolean; seen: string[] } = { asked: false, seen: [] };
try {
  const t = JSON.parse(localStorage.getItem(TIPS_KEY) ?? "{}") as Partial<typeof TIPS>;
  if (typeof t.asked === "boolean") TIPS.asked = t.asked;
  if (Array.isArray(t.seen)) TIPS.seen = t.seen.filter((x) => typeof x === "string");
} catch { /* from the beginning */ }
export function keepTips(): void { try { localStorage.setItem(TIPS_KEY, JSON.stringify(TIPS)); } catch { /* for this time only */ } }

const watchers: (() => void)[] = [];
/** Calls back now and whenever something changes. */
export function onOptions(fn: () => void): void { watchers.push(fn); fn(); }

const slider = (k: string, label: string, min: number, max: number, step: number, v: number, show: string) =>
  `<label><span>${label}</span><input type="range" data-opt="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><b>${show}</b></label>`;
const tick = (k: string, label: string, on: boolean) => `<label><span>${label}</span><input type="checkbox" data-opt="${k}"${on ? " checked" : ""}></label>`;
const choice = (k: string, label: string, v: string, of: [string, string][]) =>
  `<label><span>${label}</span><select data-opt="${k}">${of.map(([x, t]) => `<option value="${x}"${x === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>`;
const SHOW: Record<string, (v: number) => string> = {
  volume: (v) => `${Math.round(v * 100)}%`, sensitivity: (v) => `${v.toFixed(2)}x`, touchLook: (v) => `${v.toFixed(2)}x`, fov: (v) => `${v}°`, resolution: (v) => `${Math.round(v * 100)}%`, voiceVolume: (v) => `${Math.round(v * 100)}%`, npcVolume: (v) => `${Math.round(v * 100)}%`, recordMB: (v) => `${v} MB`,
};

export function optionsHtml(): string {
  const o = OPTIONS;
  return `<div class="options">
    ${slider("volume", "Volume", 0, 1, 0.1, SOUND.volume, SHOW.volume(SOUND.volume))}
    ${tick("muted", "Mute all sound", SOUND.muted)}
    ${slider("sensitivity", "Mouse sensitivity", 0.2, 3, 0.05, o.sensitivity, SHOW.sensitivity(o.sensitivity))}
    ${tick("invertY", "Invert vertical look", o.invertY)}
    ${slider("fov", "Field of view", 60, 100, 1, o.fov, SHOW.fov(o.fov))}
    ${slider("resolution", "Picture sharpness (lower is faster)", 0.4, 1, 0.05, o.resolution, SHOW.resolution(o.resolution))}
    ${DESKTOP ? `${tick("fullscreen", "Full screen (also F11 or Alt+Enter)", DESKTOP.fullscreen())}` : ""}
    ${choice("remains", "Blood and marks left by fights", o.remains, [["full", "All of them"], ["dry", "No blood"], ["off", "None"]])}
    <h3>Touch screen</h3>
    ${choice("touch", "Controls on the screen", o.touch, [["auto", "On phones (automatic)"], ["on", "Always"], ["off", "Never"]])}
    ${tick("aimAssist", "Help with aiming: attacking turns you towards the nearest foe in front", o.aimAssist)}
    ${slider("touchLook", "Speed of looking around with a finger", 0.3, 3, 0.05, o.touchLook, SHOW.sensitivity(o.touchLook))}
    <div class="hint">Changing whether the controls show takes effect when the page is loaded again.</div>
    ${choice("painVoice", "Your cries when you are hurt", o.painVoice, [["low", "Deep voice"], ["high", "High voice"], ["off", "Off"]])}
    <h3>Tutorial</h3>
    ${tick("tutorial", "Show tips about the controls as you play", o.tutorial)}
    <label><span></span><button type="button" data-reset-tips>Show all the tips again</button></label>
    <div class="hint" data-tips-hint>One at a time, when they fit what you are doing, and never in a fight. A tip goes once you have done what it says, or when you press Backspace.</div>
    <h3>What creatures say</h3>
    ${choice("npcVoice", "Their speech", o.npcVoice, [["aloud", "Aloud and above their heads"], ["written", "Only above their heads"], ["off", "Only in the message log"]])}
    ${slider("npcVolume", "Volume of their voices", 0, 1.5, 0.1, o.npcVolume, SHOW.npcVolume(o.npcVolume))}
    <h3>Recording <small>(/record, /stop, /replay)</small></h3>
    ${slider("recordMB", "Largest a recording may grow", 10, 2000, 10, o.recordMB, SHOW.recordMB(o.recordMB))}
    <div class="hint">A recording stops by itself when its file reaches this size. A minute of play usually takes well under a megabyte.</div>
    ${tick("autoRecord", "Always record your latest runs, for a while", o.autoRecord)}
    <div class="hint">Each game played here is recorded until it ends or you leave it, and the last three are kept under Replays, so a run you didn't think to record can still be watched and kept. Keep one there and it stays.</div>
    <h3>Spectators <small>(when playing with others)</small></h3>
    ${tick("noSpectators", "Disallow Spectators", o.noSpectators)}
    <div class="hint">Otherwise anybody can pick you from the list under Spectate in the main menu, and sees what you see. They don't hear or read what players say to each other. You see how many are watching.</div>
    <h3>Voice chat <small>(when playing with others)</small></h3>
    ${tick("voiceHear", "Hear the others", o.voiceHear)}
    ${slider("voiceVolume", "Volume of voices", 0, 2, 0.1, o.voiceVolume, SHOW.voiceVolume(o.voiceVolume))}
    ${choice("voiceSpeak", "Speak", o.voiceSpeak, [["hold", "While V is held"], ["open", "Always (open microphone)"], ["off", "Off"]])}
    ${tick("voiceEcho", "Hear your own voice as others hear it", o.voiceEcho)}
    <div class="hint">You hear it a moment later, with your character's voice and the echo of the place, like somebody who stands two steps in front of you. Use headphones, or the microphone may pick it up again. It also works when you play alone.</div>
    <h3>Cast spells by saying their names</h3>
    ${choice("incant", "Type the name, or say it aloud", o.incant, [["local", "Both, on this device"], ["online", "Both, online service"], ["typed", "Only typed"], ["off", "Off"]])}
    <div class="hint">"Online service": if this device can't recognise speech, your browser sends what you say to the company that makes it, such as Google or Microsoft. Others who can hear you see what was understood above your head.</div>
    <h3>Online server</h3>
    <label><span>Server address</span><input type="text" data-opt="server" spellcheck="false" autocomplete="off" placeholder="${esc(defaultServer())}" value="${esc(o.server)}"><button type="button" data-reset-server>Reset to default</button></label>
    <div class="hint" data-server-hint>${serverHint(o.server)}</div>
  </div>`;
}

export function setOption(k: keyof typeof OPTIONS, v: unknown): void {
  (OPTIONS as Record<string, unknown>)[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(OPTIONS)); } catch { /* for this time only */ }
  for (const w of watchers) w();
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
function serverHint(s: string): string {
  const t = s.trim();
  if (!t) return `The game's own server: ${esc(defaultServer())}. Write another address here to play on a server somebody else runs. It is used the next time you go online.`;
  return goodServer(t) ? `Online play goes to ${esc(t)}, from the next time you go online. "Reset to default" goes back to the game's own server.`
    : `<span style="color:#ff8080">That isn't a server address: it starts with wss:// (or ws://), like ${esc(defaultServer())}. Until it is one, the game's own server is used.</span>`;
}

export function bindOptions(root: HTMLElement): void {
  const again = root.querySelector<HTMLButtonElement>("[data-reset-tips]");
  if (again) again.onclick = () => {
    TIPS.seen = [];
    TIPS.asked = true;
    keepTips();
    setOption("tutorial", true);
    const box = root.querySelector<HTMLInputElement>("[data-opt=tutorial]"), hint = root.querySelector("[data-tips-hint]");
    if (box) box.checked = true;
    if (hint) hint.textContent = "The tips start again from the first, once you are back in the game.";
  };
  const reset = root.querySelector<HTMLButtonElement>("[data-reset-server]");
  if (reset) reset.onclick = () => {
    setOption("server", "");
    const box = root.querySelector<HTMLInputElement>("[data-opt=server]"), hint = root.querySelector("[data-server-hint]");
    if (box) box.value = "";
    if (hint) hint.innerHTML = serverHint("");
  };
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-opt]").forEach((el) => {
    el.oninput = () => {
      const k = el.dataset.opt!, v = el instanceof HTMLSelectElement || el.type === "text" ? el.value : el.type === "checkbox" ? el.checked : Number(el.value);
      if (k === "server") { setOption("server", (v as string).trim()); const hint = root.querySelector("[data-server-hint]"); if (hint) hint.innerHTML = serverHint(v as string); return; }
      if (k === "volume") { SOUND.changeVolume((v as number) - SOUND.volume); const m = root.querySelector<HTMLInputElement>("[data-opt=muted]"); if (m) m.checked = false; }
      else if (k === "muted") { if (SOUND.muted !== v) SOUND.toggleMute(); }
      else if (k === "fullscreen") { if (DESKTOP && el instanceof HTMLInputElement) el.checked = DESKTOP.fullscreen(v as boolean); }
      else {
        // Turning the tips on or off is the answer to the question they would have asked.
        if (k === "tutorial") { TIPS.asked = true; keepTips(); }
        setOption(k as keyof typeof OPTIONS, v);
      }
      if (SHOW[k] && el.nextElementSibling) el.nextElementSibling.textContent = SHOW[k](Number(v));
    };
  });
}
