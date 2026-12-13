// The desktop build (desktop/main.cjs, for Steam): what it gives the game, if the game runs in it.
// Imported before anything else (main.ts), so that localStorage holds what is in the files before anybody reads it.

export interface Desktop {
  platform: string;
  kv: { all(): Record<string, string>; set(k: string, v: string): void; remove(k: string): void };
  save: { read(): Promise<{ summary: string; data: Uint8Array } | null>; write(summary: string, data: Uint8Array): Promise<void>; remove(): Promise<void> };
  /** Full screen or a window; without an argument it only says which. */
  fullscreen(on?: boolean): boolean;
  quit(): void;
  /** What to do before the window closes; it closes when the promise settles, or after 5 seconds. */
  onClosing(fn: (() => Promise<void>) | null): void;
}

export const DESKTOP: Desktop | undefined = typeof window !== "undefined" ? (window as unknown as { megacrawlDesktop?: Desktop }).megacrawlDesktop : undefined;

// What the game keeps in localStorage goes into a file as well, which Steam Cloud carries to the player's other machines.
// The file is what counts: localStorage starts each time as a copy of it.
if (DESKTOP) {
  const kv = DESKTOP.kv, set = Storage.prototype.setItem, remove = Storage.prototype.removeItem, clear = Storage.prototype.clear;
  try {
    clear.call(localStorage);
    for (const [k, v] of Object.entries(kv.all())) set.call(localStorage, k, v);
  } catch { /* the defaults this time */ }
  Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
    set.call(this, k, v);
    if (this === localStorage) kv.set(k, String(v));
  };
  Storage.prototype.removeItem = function (this: Storage, k: string) {
    remove.call(this, k);
    if (this === localStorage) kv.remove(k);
  };
  Storage.prototype.clear = function (this: Storage) {
    if (this === localStorage) for (let i = this.length - 1; i >= 0; i--) kv.remove(this.key(i)!);
    clear.call(this);
  };
}
