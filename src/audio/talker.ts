// Creatures speaking aloud, with what has been recorded for them (tools/voices). It comes from where they stand, around corners
// and through doors, echoes like the place they are in, and is the deeper the larger they are.
import { DATA } from "../data";
import type { Level } from "../dungeon/level";
import type { SfxEvent } from "../game/game";
import { speaks, voiceSpec } from "../game/talk";
import { type Actor, clipOf } from "../game/voiced";
import type { Mood } from "../net/mood";
import { OPTIONS } from "../ui/options";
import { Acoustics } from "./acoustics";
import { SOUND } from "./sound";
import { Throat } from "./throat";

type Talk = Extract<SfxEvent, { k: "talk" }>;
/** Where you are, and which way you look. */
interface Ear { px: number; py: number; dx: number; dy: number }
interface Line { throat: Throat; src: AudioBufferSourceNode; fade: GainNode; e: Talk; began: number }

const TONE: Partial<Record<Mood, number>> = { angry: 1.1, sad: 0.85, thoughtful: 0.88 };
/** Whoever would begin later than this, in ms, because the recording had to be fetched, says nothing. */
const LATE = 1500;
/** You should hear at once who it is: less echo than voices have, and more of a left and a right. */
const ECHO = 0.25, ASIDE = 0.75;
/** How often it is worked out anew how a voice gets to you, and what to have ready; in seconds. */
const MOVE = 0.08, LOOK = 2;

export class Talker {
  private files = new Map<Actor, Promise<ArrayBuffer | undefined>>();
  private lines = new Set<Line>();
  private turn = 0;
  /** What each of them was last about to say: until the recording is there, it can still be dropped. */
  private next = new Map<number, Talk>();
  private sinceMove = 0;
  private sinceLook = LOOK;
  /** What is above a place: how much of it is sky, 0 to 1, and how high the ceiling is. */
  place: (x: number, y: number) => { open: number; height: number } = () => ({ open: 0, height: 3 });

  /** All that one actor has recorded. If it can't be had, it is tried again the next time. */
  private file(a: Actor): Promise<ArrayBuffer | undefined> {
    let p = this.files.get(a);
    if (!p) {
      const size = Object.values(DATA.voices[a] ?? {}).reduce((n, [at, len]) => Math.max(n, at + len), 0);
      this.files.set(a, p = fetch(`./voices/${a}.bin?${size}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).catch(() => { this.files.delete(a); return undefined; }));
    }
    return p;
  }

  /** False if nobody has recorded it. */
  say(e: Talk, level: Level, ear: Ear): boolean {
    if (OPTIONS.npcVoice !== "aloud") return true;
    const a = e.voice.actor, clip = clipOf(a, e.clip), ctx = SOUND.ctx;
    if (!clip) return false;
    if (!ctx || ctx.state !== "running") return true;
    // Nobody says two things at once.
    if (e.m) { this.hush(e.m.uid); this.next.set(e.m.uid, e); }
    const turn = this.turn, asked = performance.now(), [at, len] = clip;
    void this.file(a).then((f) => f && ctx.decodeAudioData(f.slice(at, at + len))).then((buffer) => {
      if (e.m) {
        if (this.next.get(e.m.uid) !== e) return;
        this.next.delete(e.m.uid);
      }
      if (!buffer || turn !== this.turn || performance.now() - asked > LATE || (e.m && !e.m.alive())) return;
      const throat = new Throat(ctx), src = ctx.createBufferSource(), fade = ctx.createGain(), l: Line = { throat, src, fade, e, began: performance.now() };
      src.buffer = buffer;
      src.playbackRate.value = e.voice.rate;
      src.connect(fade).connect(throat.input);
      this.move(l, level, ear);
      this.lines.add(l);
      // The room goes on for a while.
      src.onended = () => { this.lines.delete(l); setTimeout(() => throat.close(), 2500); };
      src.start();
    }).catch((x: unknown) => console.warn("voice:", x));
    return true;
  }

  private move(l: Line, level: Level, ear: Ear): void {
    const e = l.e, m = e.m, x = m?.alive() ? m.px : e.x, y = m?.alive() ? m.py : e.y;
    // Nobody knows which way they face when they say it: towards whoever it is meant for.
    const to = e.to ?? ear, way = new Acoustics(level, { px: x, py: y, yaw: Math.atan2(x - to.px, y - to.py) }, 24).to(ear.px, ear.py), { open, height } = this.place(Math.floor(x), Math.floor(y));
    const from = way.direct ? { x, y } : way, vx = from.x - ear.px, vy = from.y - ear.py, far = Math.hypot(vx, vy), right = far > 0.1 ? (vy * ear.dx - vx * ear.dy) / far : 0;
    l.throat.place({ ...way, echo: way.echo * ECHO }, (e.loud ? 1.95 : 1.4) * (TONE[e.mood] ?? 1) * OPTIONS.npcVolume, from, open, height, right * ASIDE);
  }

  /** Every frame. */
  update(dt: number, level: Level, ear: Ear): void {
    for (const l of this.lines) if (l.e.m && !l.e.m.alive()) this.end(l);
    if ((this.sinceMove += dt) > MOVE) {
      this.sinceMove = 0;
      for (const l of this.lines) this.move(l, level, ear);
    }
    if ((this.sinceLook += dt) < LOOK || OPTIONS.npcVoice !== "aloud" || !SOUND.ctx) return;
    this.sinceLook = 0;
    for (const m of level.monsters) {
      if (Math.hypot(m.px - ear.px, m.py - ear.py) > 30 || !speaks(m)) continue;
      const a = voiceSpec(m).actor;
      if (DATA.voices[a]) void this.file(a);
    }
  }

  private end(l: Line): void {
    const t = l.fade.context.currentTime;
    l.fade.gain.setTargetAtTime(0, t, 0.03);
    l.src.stop(t + 0.15);
    this.lines.delete(l);
  }

  /** They stop in the middle of it. */
  hush(uid: number): void { this.next.delete(uid); for (const l of this.lines) if (l.e.m?.uid === uid) this.end(l); }

  /** Everybody does. */
  stop(): void { this.turn++; this.next.clear(); for (const l of this.lines) this.end(l); }

  /** Who speaks now; for tests. */
  get speaking(): { uid?: number; actor: Actor; rate: number }[] { return [...this.lines].map((l) => ({ uid: l.e.m?.uid, actor: l.e.voice.actor, rate: l.e.voice.rate })); }
}

export const TALKER = new Talker();
