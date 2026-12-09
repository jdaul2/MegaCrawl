// What the player says, as words: the browser's own speech recognition. On this device if the browser can, and only with the
// player's leave through the service of whoever makes the browser, which then hears what is spoken.

/** `local`: only on this device. */
export type Recognise = "off" | "local" | "online";

interface Result { isFinal: boolean; length: number; [i: number]: { transcript: string } }
interface Recogniser extends EventTarget {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number; processLocally?: boolean; phrases?: unknown;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: Result } }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track?: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
}
interface Maker {
  new (): Recogniser;
  available?(o: { langs: string[]; processLocally: boolean }): Promise<"available" | "downloading" | "downloadable" | "unavailable">;
  install?(o: { langs: string[]; processLocally: boolean }): Promise<boolean>;
}
const W = globalThis as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker; SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown };
const LANG = "en-US", LOCAL = { langs: [LANG], processLocally: true };

/** The only rate at which Edge's online service understands anything: at others it answers with nothing. */
const EAR = 16000;

export class Listener {
  /** Ways it may have been meant, the likeliest first. `n` is the same while it is the same utterance. Nothing at all: it was not understood. */
  onWords?: (said: string[], final: boolean, n: number) => void;
  onNote?: (text: string, bad: boolean) => void;
  /** Words to expect. */
  hints: () => string[] = () => [];
  /** It could be done, but only online, and the player hasn't allowed that. */
  needsLeave = false;
  private mode: Recognise = "off";
  private rec?: Recogniser;
  private track?: MediaStreamTrack;
  private ear?: { of: MediaStreamTrack; ctx: AudioContext; src: AudioNode; track: MediaStreamTrack };
  private wanted = false;
  private starting = false;
  private on?: "local" | "online";
  private hinted = true;
  private told = false;
  private n = 0;
  private troubles = 0;

  set(mode: Recognise): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.on = undefined;
    this.needsLeave = false;
    this.told = false;
    this.troubles = 0;
    this.rec?.abort();
  }

  /** Whether there is any chance of it. */
  get possible(): boolean { return this.mode !== "off" && this.troubles < 4 && !!(W.SpeechRecognition ?? W.webkitSpeechRecognition); }

  /** Somebody speaks into this. */
  begin(track: MediaStreamTrack): void {
    this.track = track;
    if (this.wanted) return;
    this.wanted = true;
    void this.start();
  }

  /** They have finished; the last words are still to come. */
  end(): void {
    this.wanted = false;
    const r = this.rec;
    // It can take seconds to finish; who speaks again before that gets another one.
    this.rec = undefined;
    try { r?.stop(); } catch { /* it hadn't begun */ }
  }

  /** The microphone as the recogniser wants it. */
  private hearing(of: MediaStreamTrack): MediaStreamTrack {
    if (this.ear?.of === of) { void this.ear.ctx.resume(); return this.ear.track; }
    const ctx = this.ear?.ctx ?? new AudioContext({ sampleRate: EAR });
    this.ear?.src.disconnect();
    this.ear?.track.stop();
    void ctx.resume();
    const src = ctx.createMediaStreamSource(new MediaStream([of])), to = new MediaStreamAudioDestinationNode(ctx, { channelCount: 1, channelCountMode: "explicit" });
    src.connect(to);
    this.ear = { of, ctx, src, track: to.stream.getAudioTracks()[0] };
    return this.ear.track;
  }

  private note(text: string, bad = false): void { if (!this.told) { this.told = true; this.onNote?.(text, bad); } }

  /** Where it can be done. */
  private async where(): Promise<"local" | "online" | undefined> {
    const S = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!S) { this.note("This browser can't recognise speech, so spells have to be typed (Enter) instead of spoken."); return undefined; }
    let state = "unavailable";
    try { state = (await S.available?.(LOCAL)) ?? "unavailable"; } catch { /* not here */ }
    if (state === "available") return "local";
    if ((state === "downloadable" || state === "downloading") && S.install) {
      this.note("Your browser is fetching its speech recognition, once. After that you can cast spells by saying their names.");
      try { if (await S.install(LOCAL)) return "local"; } catch { /* not allowed, or no connection */ }
    }
    if (this.mode === "online") return "online";
    this.needsLeave = true;
    return undefined;
  }

  private async start(): Promise<void> {
    if (this.rec || this.starting || !this.possible) return;
    this.starting = true;
    const mode = this.mode, on = this.on ?? (await this.where());
    this.starting = false;
    if (mode !== this.mode) { if (this.wanted) void this.start(); return; }
    if (!on) { this.troubles = 9; return; }
    this.on = on;
    if (!this.wanted || this.track?.readyState !== "live") return;
    const S = (W.SpeechRecognition ?? W.webkitSpeechRecognition)!, r = new S(), first = (this.n += 1000);
    let any = false, failed = false;
    r.lang = LANG;
    r.continuous = r.interimResults = true;
    r.maxAlternatives = 5;
    if (on === "local") r.processLocally = true;
    // (the online services don't take hints, and stop if they get any)
    if (on === "local" && this.hinted && W.SpeechRecognitionPhrase) try { r.phrases = this.hints().slice(0, 100).map((h) => new W.SpeechRecognitionPhrase!(h, 6)); } catch { this.hinted = false; }
    r.onresult = (e) => {
      this.troubles = 0;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i], said = Array.from({ length: x.length }, (_, j) => x[j].transcript.trim()).filter(Boolean);
        // Silence is answered with an empty text.
        if (said.length) { any = true; this.onWords?.(said, x.isFinal, first + i); }
      }
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      if (e.error === "phrases-not-supported") { this.hinted = false; return; }
      this.troubles++;
      failed = true;
      if (e.error === "network") this.note("The browser's speech service can't be reached, so spells can't be spoken just now. You can type their names (Enter).", true);
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "language-not-supported") { this.troubles = 9; this.told = false; this.note("The browser doesn't let the game recognise speech here. You can type a spell's name instead (Enter).", true); }
    };
    r.onend = () => {
      if (this.rec !== r) { if (!any && !failed) this.onWords?.([], true, first); return; }
      this.rec = undefined;
      // It stops by itself after a while.
      if (this.wanted) setTimeout(() => { if (this.wanted) void this.start(); }, 150 * (1 + this.troubles * 4));
    };
    this.rec = r;
    try { r.start(this.hearing(this.track)); } catch { this.rec = undefined; this.troubles++; }
  }
}
