import { showArrival } from "./ui/arrival";
import { DESKTOP } from "./desktop"; // first: the desktop build fills localStorage from its files before anything reads it
import { cheated } from "./game/cheats";
import { runStats } from "./game/tally";
import { keepVictory, runKit } from "./ui/victory";
import { AudioDirector } from "./audio/director";
import { SOUND } from "./audio/sound";
import { DATA, loadData } from "./data";
import { planDungeon } from "./dungeon/population";
import { loadPictures } from "./files";
import { Game } from "./game/game";
import { resetIdentification } from "./game/items";
import { Player } from "./game/player";
import { Renderer } from "./render/renderer";
import { Hud, Overlays, describeLook } from "./ui/hud";
import { Input } from "./ui/input";
import { Title, comeBack } from "./ui/title";
import { carve } from "./ui/graves";
import { ActionBar } from "./ui/actionbar";
import { Chat } from "./ui/chat";
import { initActionBar } from "./game/actionbar";
import { AutoExplore } from "./game/explore";
import { respawn } from "./game/respawn";
import { continueAfterLoad, deleteSave, loadSave, playOnFrom, saveGame, takeContinue } from "./game/save";
import { tileX, tileY } from "./game/actor";
import { act } from "./game/commands";
import type { Connection } from "./net/client";
import { NetGame } from "./net/mirror";
import { type Replayer, Replayer as Replay, getDemo, listDemos, readDemo, setPendingReplay, takePendingReplay, timeText } from "./net/demo";
import { Demos } from "./ui/demos";
import { ReplayBar, SPEEDS } from "./ui/replaybar";
import { type Mp4Job, mp4Job } from "./ui/mp4";
import { Mp4Form, Mp4Sign } from "./ui/mp4form";
import { F } from "./dungeon/feature";
import { loadDungeonTiles, loadTiles } from "./ui/tiles";
import { arrivedNow, busy, busyFrame, isBusy, unbusy } from "./ui/busy";
import { introShowing, showIntro } from "./ui/intro";
import { Tutor } from "./ui/tutorial";
import { OPTIONS } from "./ui/options";
import { TouchControls, touchWanted } from "./ui/touch";
import { hostileTo } from "./game/actor";

async function boot(): Promise<void> {
  const loading = document.getElementById("loading")!;
  try {
    await loadData((m) => (loading.textContent = m));
    await loadPictures();
    await loadTiles();
    loading.textContent = "Loading dungeon tiles...";
    await loadDungeonTiles();
  } catch (e) {
    loading.textContent = String(e);
    return;
  }
  const save = await loadSave();
  /** A recording kept in the browser, played: from the Replays screen, or after /replay has loaded the page again. */
  const playDemo = async (id: string) => {
    const d = await getDemo(id);
    if (!d) throw new Error("it is no longer kept in this browser");
    const { header, lines } = await readDemo(d.blob);
    const r = Replay.start(header, lines);
    document.getElementById("title")!.style.display = "none";
    startGame(r.g, undefined, { r, id });
  };
  const failed = (e: unknown) => `The recording couldn't be played: ${e instanceof Error ? e.message : e}`;
  let replayFailed = "";
  // "Play from here" in a replay: straight into the game.
  if (takeContinue() && save) {
    try { const g = await save.load(); document.getElementById("title")!.style.display = "none"; startGame(g); return; } catch { /* the main menu, which says so */ }
  }
  const pending = takePendingReplay();
  if (pending) {
    try { await playDemo(pending); return; } catch (e) { replayFailed = failed(e); }
  }
  const title = new Title({
    solo(choice, hardcore) {
      resetIdentification();
      const player = new Player(choice.name, DATA.species[choice.species], DATA.jobs[choice.job], choice.weapon);
      initActionBar(player);
      const game = new Game(player, planDungeon());
      game.hardcore = hardcore;
      startGame(game);
      showIntro(game);
    },
    online: (game, conn) => {
      startGame(game, conn);
      // A character new to the dungeon hears what it came for.
      if (!(game instanceof NetGame && game.watching) && game.player.xp === 0 && game.player.kills === 0) showIntro(game);
    },
    replay: (id) => { playDemo(id).catch((e) => title.show(failed(e))); },
    cont: save ? {
      summary: save.summary,
      onContinue: async () => { try { startGame(await save.load()); } catch (e) { title.show(`Couldn't load the saved game: ${e}`); } },
    } : undefined,
  });
  if (replayFailed) title.show(replayFailed);
}

/** `conn`: the game runs on a server, and `game` is the picture of it. `replay`: a recording played back into a game that only looks on. */
function startGame(game: Game, conn?: Connection, replay?: { r: Replayer; id: string }): void {
  {
    const player = game.player;
    const canvas = document.getElementById("view") as HTMLCanvasElement;
    const renderer = new Renderer(canvas, game);
    const hud = new Hud(game);
    hud.attach(game);
    const overlays = new Overlays(game, hud);
    const input = new Input(canvas);
    /** Only looking through the eyes of somebody else. */
    const watching = game instanceof NetGame && !!game.watching;
    /** Played here, and kept here: not online, nor a recording being watched. */
    const solo = !conn && !watching;
    input.free = watching;
    input.touch = touchWanted();
    document.body.classList.toggle("spectator", watching);
    void SOUND.init();
    const audio = new AudioDirector(game);
    audio.ambience.surroundings = () => renderer.surroundings;
    renderer.onThunder = (delay, loud) => setTimeout(() => SOUND.play("thunder", { volume: 0.5 + 0.5 * loud, rate: 0.8 + Math.random() * 0.3, lowpass: 2500 }), delay * 1000);
    overlays.onOpen = () => audio.ui("ui_open");
    // Back to the game: the mouse is taken again, rather than waiting for a click on the view.
    overlays.onClose = () => { audio.ui("ui_close"); queueMicrotask(() => { if (!overlays.open && !game.over && !watching) input.capture(); }); };
    overlays.onAction = () => audio.ui("ui_select");
    overlays.onError = () => audio.ui("ui_error");
    game.hooks.openShop = (s) => overlays.showShop(s);
    game.hooks.openAltar = (god) => overlays.showGod(god, true);
    game.hooks.openWaypoints = () => overlays.show("waypoints");
    game.hooks.choose = (title, opts, cb) => overlays.select(title, opts, (v) => cb(typeof v === "string" ? v : undefined));
    game.hooks.askTarget = (kind, scroll) => overlays.askReadTarget(kind, scroll);
    const actionBar = new ActionBar(game);
    actionBar.onError = () => audio.ui("ui_error");
    actionBar.onAssign = () => audio.ui("ui_select");
    const explore = new AutoExplore(game);
    const net = game instanceof NetGame && conn ? together(game, conn, overlays, explore) : undefined;
    const chat = new Chat(game, watching ? undefined : net && conn, renderer, {
      heard: () => audio.ui("ui_select"),
      // Alone, the world waits until you have found the word.
      typing: (on) => { if (!net && !autoPaused) game.paused = on; },
      mayCast: () => { if (overlays.open || game.over) return false; explore.stop(); return true; },
    });
    if (net) net.chat = chat;
    // Tips about the controls, for those new to them (ui/tutorial.ts). Not for those only watching.
    const tutor = watching ? undefined : new Tutor({ game, overlays, hud, explore, renderer, input, chat, net: !!net });
    const sounds = game.hooks.sfx;
    game.hooks.sfx = (e) => { if (e.k === "talk" && e.m && chat.isMuted(e.m.uid)) return; sounds?.(e); if (e.k === "arrive" && e.who === game.player.uid) showArrival(e.branch); if (e.k === "talk") chat.creature(e); };
    const prevHurt = game.hooks.playerHurt;
    game.hooks.playerHurt = (d) => { prevHurt?.(d); explore.stop(); };
    // A monster interrupting autoexplore pauses the game (like Crawl's --more--) until a key or click.
    const pausedBanner = document.getElementById("paused")!;
    if (net) pausedBanner.textContent = "Click to play (the game goes on without you; Esc: options and main menu, P: party)";
    if (touchWanted()) pausedBanner.textContent = net ? "Tap to play (the game goes on without you)" : "Paused: tap to play";
    const pausedText = pausedBanner.textContent ?? "";
    let autoPaused = false;
    const resumeAutoPause = () => {
      autoPaused = false;
      game.paused = false;
      pausedBanner.textContent = pausedText;
      input.lmb = input.rmb = input.rmbPressed = input.lmbPressed = false;
    };
    // Nothing pauses the game by itself any more: what would have is said in the log, and autoexplore stops.
    const autoPause = (text: string) => {
      if (!solo || overlays.open || game.over) return;
      explore.stop();
      game.msg(text, "yellow");
    };
    explore.onStop = (reason) => {
      net?.stopped();
      if (reason !== "monster") return;
      const m = game.visibleHostiles()[0];
      const who = m ? m.name(false) : "A monster";
      if (net) { game.msg(`${who[0].toUpperCase()}${who.slice(1)} comes into view.`, "yellow"); return; }
      autoPause(`${who[0].toUpperCase()}${who.slice(1)} comes into view.`);
    };
    // Dropping into the low-HP state (same 25% threshold as the warning banner) pauses once; re-arms after healing.
    let wasLow = false;
    const checkLowHp = () => {
      const p = game.player;
      const low = p.hp > 0 && p.hp < p.maxHp * 0.25;
      if (low && !wasLow) autoPause(`LOW HITPOINT WARNING (${p.hp}/${p.maxHp})`);
      wasLow = low;
    };
    window.addEventListener("wheel", (e) => {
      if (watching || overlays.open || game.over || !(input.locked || debug)) return;
      if (renderer.outside.on) { renderer.outside.zoom(e.deltaY); return; }
      tutor?.did("bar");
      actionBar.wheel(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
    // Autosave: on every level change, every 30 s of play, and when the tab is hidden or closed.
    // Normal Mode: you lie there for a moment and then wake at the entrance.
    let waking = 0;
    const wake = () => {
      clearTimeout(waking);
      waking = 0;
      if (!respawn(game)) return;
      pausedBanner.textContent = pausedText;
      input.lmb = input.rmb = input.rmbPressed = input.lmbPressed = false;
      autosave();
    };
    const autosave = () => { if (solo && !game.over) void saveGame(game).catch((e) => console.warn("save failed", e)); };
    const prevLevel = game.hooks.levelChanged;
    let levels = 0;
    game.hooks.levelChanged = () => {
      levels++;
      prevLevel?.();
      autosave();
      // The new level is there: the blur stays until it draws smoothly.
      if (isBusy()) arrivedNow(); else busy("Loading...", true);
    };
    // Taking the stairs: the view blurs first, and the level is made once that has been drawn.
    const takeStairs = game.useStairs.bind(game);
    let stairsPending = false;
    game.useStairs = () => {
      if (stairsPending || game.over) return;
      stairsPending = true;
      busy();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        stairsPending = false;
        const was = levels;
        takeStairs();
        // Not taken after all (no runes, say), or the server didn't move us.
        if (!net) { if (levels === was) unbusy(); } else setTimeout(() => { if (levels === was) unbusy(); }, 3000);
      }));
    };
    busy("Loading...", true);
    let lastSave = game.time;
    setInterval(() => { if (game.time - lastSave >= 30 && !overlays.open && !game.visibleHostiles().length) { lastSave = game.time; autosave(); } }, 5000);
    // Leaving while dead doesn't undo the death.
    const leave = () => { if (waking) wake(); else autosave(); };
    document.addEventListener("visibilitychange", () => { if (document.hidden) leave(); });
    window.addEventListener("pagehide", leave);
    // The desktop window waits for the save before it closes; a page being left can't be made to wait.
    DESKTOP?.onClosing(async () => {
      if (waking) wake();
      await demos?.finish();
      if (solo && !game.over) await saveGame(game).catch((e) => console.warn("save failed", e));
    });
    autosave();
    (window as unknown as { megacrawl: unknown }).megacrawl = { game, renderer, hud, overlays, audio, sound: SOUND, input, actionBar, explore, tutor, data: DATA };
    canvas.addEventListener("click", () => void SOUND.init());

    const debug = new URLSearchParams(location.search).has("debug");
    // Esc opens the options, from where you can also go to the main menu. While the mouse is captured browsers keep the key
    // to themselves and only release the mouse; some then send the key as well, which mustn't close the menu again.
    let menuAt = -Infinity;
    const openMenu = () => {
      if (overlays.open || (game.over && !watching)) return;
      if (autoPaused) resumeAutoPause();
      if (!(net && explore.following)) explore.stop();
      overlays.show("options");
    };
    /** Esc closed a menu. The browser won't give the mouse back for Esc (it isn't a gesture), so it waits for the next
     * key or click; until then nothing is paused, and the lock let go of on the way isn't a call for the main menu. */
    let escClosed = -1e9, resting = false;
    document.addEventListener("pointerlockchange", () => {
      if (input.locked) resting = false;
      // Esc put the intro away: nothing more.
      if (!input.locked && introShowing()) { escClosed = performance.now(); resting = true; return; }
      // Esc while typing: only that ends.
      if (!input.locked && chat.typing) { chat.close(); return; }
      // The mouse may come back as the menu closes and be let go again at once for that same Esc: still no pause.
      if (performance.now() - escClosed < 600) { if (!input.locked && !overlays.open) resting = true; return; }
      // Switching to another window releases the mouse too.
      if (input.locked || overlays.open || !document.hasFocus()) return;
      openMenu();
      menuAt = performance.now();
    });
    overlays.resume = () => { overlays.close(); input.capture(); };
    // Notes, pages and the like are read in a box of their own.
    game.hooks.listing = (text) => { if (!watching) overlays.listing(text); };
    game.hooks.confirm = (text, yes, no, then) => overlays.select(text, [{ key: "y", label: yes, value: "y" }, { key: "n", label: no, value: "n" }], (v) => { if (v === "y") then(); });
    game.hooks.read = (text) => { if (!watching && !overlays.open) overlays.select(text, [{ key: "e", label: "Put it away", value: "" }], () => {}); };
    // /record, /stop and /replay (ui/demos.ts). What is open is recorded too, as spectators are shown it.
    const demos = solo ? new Demos(game, () => overlays.toMain?.()) : undefined;
    if (demos) {
      game.hooks.demo = (k, a) => demos.handle(k, a);
      overlays.onShown = (m) => { game.menu = m; };
    }
    // A replay's time track, while it is paused (ui/replaybar.ts).
    const pauseReplay = (on: boolean) => {
      if (!replay) return;
      if (!on && videoSound?.needsSound) { bar?.say("The video is recording the game's sound, so the replay waits until it is done (or cancelled)."); return; }
      replay.r.paused = on;
      replayHint = 0;
      bar?.show(on);
    };
    const bar = replay ? new ReplayBar(replay.r, () => pauseReplay(false)) : undefined;
    // A clip of the replay made into a video (ui/mp4form.ts). One with the game's sound records what is heard, so meanwhile the
    // replay stands still and is silent.
    let videoSound: Mp4Job | undefined;
    if (replay && bar) bar.onClip = (from, to) => {
      void listDemos().catch(() => []).then((all) => {
        const demos = all.filter((d) => d.id === replay.id);
        const shown = Mp4Form.show({ demos, id: replay.id, from, to, onStart: (j) => {
          new Mp4Sign(j);
          if (j.s.audioBps > 0) { pauseReplay(true); audio.stop(); videoSound = j; }
        } });
        if (!shown) bar.say("This recording isn't kept in the browser any more, so a video can't be made of it here.");
      });
    };
    // Playing on from the last save in the recording at or before this moment.
    if (replay && bar) bar.onFromHere = () => {
      const r = replay.r, k = r.saveBefore(r.clock);
      if (!k) {
        bar.say(r.hasSaves ? "Nothing was kept before this moment to play from: go on a little." : "This recording was made before games could be played on from a replay.");
        return;
      }
      void loadSave().then((cur) => {
        const ago = r.clock - k.t, s = k.save.summary;
        const when = `${timeText(k.t)}${ago >= 1 ? `, the nearest moment kept before this (${Math.round(ago)} s earlier)` : ""}`;
        const lose = cur ? ` Your saved game, ${cur.summary.name} (level ${cur.summary.xl}, ${cur.summary.place}), is replaced by it and can't be got back.` : "";
        overlays.select(`Play on from ${when}, as ${s.name}, level ${s.xl}, on ${s.place}?${lose} The game counts as one where cheats were used.`,
          [{ key: "y", label: "Play from here", value: "y" }, { key: "n", label: "Stay in the replay", value: "n" }], (v) => {
            if (v !== "y") return;
            bar.say("Getting the game ready...");
            void playOnFrom(k.save, `You play on from ${timeText(k.t)} in a recording.`).then(() => { continueAfterLoad(true); location.reload(); },
              (e) => bar.say(`The game couldn't be made from the recording: ${e instanceof Error ? e.message : e}`));
          });
      });
    };
    if (replay) {
      const ng = game as NetGame;
      ng.onMenu = (m) => overlays.mirror(m);
      ng.onSelf = () => { overlays.stale = true; };
      ng.onShop = (s) => { overlays.shopChanged(s); if (ng.menu?.k === "shop" && !overlays.open) overlays.mirror(ng.menu); };
    }
    overlays.toMain = () => {
      if (net) { net.quit(); return; }
      // Out of a replay nothing is saved: the game it left was saved before it began.
      if (replay) { location.reload(); return; }
      void (async () => { await demos?.finish(); await saveGame(game); })().then(() => location.reload(), (e) => overlays.select(`The game couldn't be saved (${e}). Leave anyway?`,
        [{ key: "n", label: "Stay", value: "stay" }, { key: "y", label: "Leave without saving", value: "leave" }], (v) => { if (v === "leave") location.reload(); }));
    };
    // Autoexplore is a Shift *tap*, so Shift held for '>' / '<' doesn't trigger it.
    let shiftTap = false;
    /** X was pressed in the game, and not in a menu. */
    let xDown = false;
    /** Explore by yourself, or stop. */
    const exploreToggle = () => {
      if (overlays.open || game.over || !(input.locked || debug)) return;
      if (explore.active) explore.stop(net ? undefined : "You stop exploring.");
      else if (net) net.travel("explore");
      else explore.start();
      tutor?.did("explore");
    };
    /** '>' / '<': take the stairs you're on, otherwise travel to the nearest known ones. */
    const stairs = (down: boolean) => {
      const g = game, f = g.level.get(tileX(g.player), tileY(g.player));
      const onShaft = g.level.traps.get(g.level.idx(tileX(g.player), tileY(g.player)))?.type === "shaft";
      const onIt = down ? f === F.STAIRS_DOWN || f === F.BRANCH_DOWN || onShaft : f === F.STAIRS_UP || f === F.BRANCH_UP || f === F.EXIT_DUNGEON;
      if (onIt) g.useStairs();
      else if (net) net.travel(down ? "down" : "up");
      else explore.start(down ? "down" : "up");
    };
    /** What can be done in the game, by a key or by a button on the screen (ui/touch.ts). */
    const cmds = {
      inventory: () => overlays.show("inventory"),
      spells: () => overlays.show("spells"),
      skills: () => overlays.show("skills"),
      character: () => overlays.show("character"),
      help: () => overlays.show("help"),
      potions: () => overlays.show("inventory", "potions"),
      usable: () => overlays.show("inventory", "usable"),
      party: () => overlays.show("party"),
      god: () => overlays.showGod(game.player.god ?? "", false),
      interact: () => {
        // The thing whose name shows over it: go and pick up that one.
        const uid = renderer.lookedLoot;
        if (uid === undefined || !explore.fetch(uid)) game.interact();
      },
      pickup: () => game.pickUp(),
      fire: () => game.fireQuiver(),
      close: () => { if (!game.closeDoorNear()) game.msg("There's no open door nearby.", "darkgrey"); },
      look: () => describeLook(game),
      map: () => { hud.bigMap = !hud.bigMap; hud.drawMinimap(); },
      rest: () => {
        const g = game;
        if (net) act(g, { k: "rest" });
        else if (g.timeScale > 1) { g.timeScale = 1; g.msg("You stop resting.", "lightgrey"); }
        else if (g.visibleHostiles().length) g.msg("You cannot rest with enemies nearby!", "lightred");
        else if (g.player.hp >= g.player.maxHp && g.player.mp >= g.player.maxMp) g.msg("You are already fully rested.", "darkgrey");
        else { g.timeScale = 10; g.msg("You start resting.", "lightgrey"); }
      },
      explore: exploreToggle,
      down: () => stairs(true),
      up: () => stairs(false),
      menu: () => openMenu(),
      chat: () => { input.keys.clear(); chat.open(); },
      mute: () => game.msg(SOUND.toggleMute() ? "Sound muted." : "Sound on.", "darkgrey"),
    };
    /** The same as the key for it would do, from a button on the screen. */
    const run = (c: Cmd) => {
      if (autoPaused) { resumeAutoPause(); return; }
      if (c === "menu") { cmds.menu(); return; }
      if (watching) { if (c === "map") cmds.map(); return; }
      if (game.over || overlays.open) return;
      if (explore.active && c !== "explore") explore.stop();
      tutor?.ran(c);
      cmds[c]();
    };
    input.onKeyUp = (e) => {
      if (e.code === "KeyV") chat.hold(false);
      if (e.key !== "Shift" || !shiftTap) return;
      shiftTap = false;
      exploreToggle();
    };
    input.onKey = (e) => {
      if (e.key !== "Shift") shiftTap = false;
      if (e.key === "Escape" && (!overlays.open || performance.now() - menuAt < 250)) { openMenu(); return; }
      if (e.key === "Escape" && overlays.open) { escClosed = performance.now(); resting = true; }
      else if (resting && !overlays.open && !input.locked) { resting = false; input.capture(); }
      if (autoPaused) { resumeAutoPause(); return; }
      if (e.code === "KeyS" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (solo && !game.over) void saveGame(game).then(() => game.msg("Game saved.", "lightgrey"), (err) => game.msg(`Save failed: ${err}`, "lightred"));
        return;
      }
      if (overlays.handleKey(e)) return;
      if (tutor?.key(e)) return;
      if (watching && e.code === "KeyQ" && !overlays.open) { net?.list(); return; }
      // Talking interrupts nothing.
      if (!watching && !e.ctrlKey && !e.metaKey && !e.altKey && !game.over) {
        if (e.code === "KeyV") { chat.hold(true); return; }
        if (e.code === "KeyY" && chat.allow()) return;
        if (e.key === "Enter" || e.code === "KeyT") { e.preventDefault(); input.keys.clear(); chat.open(); return; }
      }
      // Like Crawl, any keypress interrupts autoexplore.
      if (explore.active && e.key !== "Shift") explore.stop();
      if (e.code === "KeyN") { cmds.mute(); return; }
      if (e.code === "Minus" || e.code === "Equal" || e.code === "NumpadAdd" || e.code === "NumpadSubtract") {
        const v = SOUND.changeVolume(e.code === "Minus" || e.code === "NumpadSubtract" ? -0.1 : 0.1);
        game.msg(`Volume ${Math.round(v * 100)}%.`, "darkgrey");
        return;
      }
      if (replay && bar) {
        const r = replay.r;
        if (e.code === "Space") { pauseReplay(!r.paused); return; }
        if (e.code === "ArrowLeft" || e.code === "ArrowRight") { bar.seek(r.clock + (e.code === "ArrowLeft" ? -5 : 5)); return; }
        if (e.code === "BracketLeft" || e.code === "BracketRight") {
          const i = SPEEDS.indexOf(r.speed) + (e.code === "BracketLeft" ? -1 : 1);
          r.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i))];
          bar.update(true);
          return;
        }
      }
      if (watching) { if (e.key === "Alt") { hud.bigMap = !hud.bigMap; hud.drawMinimap(); } return; }
      if (game.over) return;
      if (e.key === "^") { cmds.god(); return; }
      const menuKeys = ["KeyI", "KeyZ", "KeyM", "KeyC", "F1", "KeyH", "Tab", "AltLeft", "AltRight", "KeyQ", "KeyU", "KeyP"];
      if (!input.locked && !debug && !menuKeys.includes(e.code)) return;
      switch (e.code) {
        case "KeyI": case "Tab": cmds.inventory(); break;
        case "KeyZ": cmds.spells(); break;
        case "KeyM": cmds.skills(); break;
        case "KeyC": cmds.character(); break;
        case "F1": case "KeyH": cmds.help(); break;
        case "KeyQ": cmds.potions(); break;
        case "KeyX": xDown = true; break;
        case "KeyU": cmds.usable(); break;
        case "KeyP": cmds.party(); break;
        case "KeyE": cmds.interact(); break;
        case "KeyG": cmds.pickup(); break;
        case "Comma": if (!e.shiftKey) cmds.pickup(); break;
        case "KeyF": cmds.fire(); break;
        case "KeyO": cmds.close(); break;
        case "ShiftLeft": case "ShiftRight": shiftTap = true; break;
        case "KeyL": cmds.look(); break;
        case "AltLeft": case "AltRight": cmds.map(); break;
        case "KeyR": cmds.rest(); break;
        default:
          if (/^Digit[0-9]$/.test(e.code)) {
            const n = Number(e.code.slice(5));
            actionBar.activate(n === 0 ? 9 : n - 1);
          }
      }
      if (e.key === ">" || e.key === "<") stairs(e.key === ">");
    };
    // Played by touch: the stick, the view to drag, and buttons for the keys.
    const touch = input.touch ? new TouchControls({ game, input, hud, overlays, renderer, explore, chat, actionBar, run, watching, net: !!net }) : undefined;

    /** Aiming with a thumb is hard: attacking turns you, quickly but not at once, towards the nearest foe roughly in front. */
    const aimHelp = (dt: number) => {
      const p = game.player, cone = 0.75;
      let best: { yaw: number; score: number } | undefined;
      for (const m of game.level.monsters) {
        if (!game.seen.has(m.uid) || !m.alive() || !hostileTo(p, m) || m.isFirewood()) continue;
        const dx = m.px - p.px, dy = m.py - p.py, d = Math.hypot(dx, dy);
        if (d > 8 || d < 0.05) continue;
        const yaw = Math.atan2(-dx, -dy), off = Math.abs(Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)));
        if (off > cone) continue;
        const score = off * 2 + d * 0.15;
        if (!best || score < best.score) best = { yaw, score };
      }
      if (!best) return;
      const k = Math.min(1, dt * 9), turn = Math.atan2(Math.sin(best.yaw - p.yaw), Math.cos(best.yaw - p.yaw));
      p.yaw += turn * k;
      game.updateAim(p.yaw);
    };
    let last = performance.now();
    let gameOverShown = false, buried = false, replayEnded = false;
    // How to work a replay, for a moment at its start.
    let replayHint = replay ? performance.now() + 5000 : 0;
    if (replay) pausedBanner.textContent = "Replay: Space pauses and shows the time track; Esc for the menu";
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      busyFrame(now - last);
      last = now;
      const p = game.player;
      let moving = false;
      const active = input.locked || debug || watching;
      const out = renderer.outside;
      if (!input.down("KeyX")) xDown = false;
      if (!(out.on = out.on && xDown && active && !overlays.open) && xDown && active && !overlays.open && !game.over) {
        // On a staircase its arch is at your back: you are seen from the front.
        const f = game.level.get(tileX(p), tileY(p)), stairs = [F.STAIRS_UP, F.STAIRS_DOWN, F.BRANCH_UP, F.BRANCH_DOWN, F.EXIT_DUNGEON].includes(f);
        out.enter(p.yaw + (stairs ? 2.6 : 0), p.pitch);
      }
      document.body.classList.toggle("outside", out.shows);
      const look = (mx: number, my: number) => {
        if (out.on) { out.turn(mx, my); return; }
        // Asleep or held fast, you can't so much as turn your head.
        if (p.status.has("paralysed") && (p.status.get("paralysed") ?? 0) > 0) return;
        p.yaw -= mx;
        p.pitch = Math.max(-1.35, Math.min(1.35, p.pitch - my));
      };
      pausedBanner.classList.toggle("hidden", !waking && !(replay && now < replayHint));
      if (watching) {
        input.consumeMouse();
        moving = (game as NetGame).walks;
      } else if (autoPaused) {
        // Look around freely; a click resumes (and is swallowed so it doesn't attack).
        const [mx, my] = input.consumeMouse();
        look(mx, my);
        game.updateAim(p.yaw);
        if (input.lmbPressed || input.rmbPressed) resumeAutoPause();
      } else if (!overlays.open && !game.over && active) {
        const [mx, my] = input.consumeMouse();
        look(mx, my);
        game.updateAim(p.yaw);
        const clamp = (v: number) => Math.max(-1, Math.min(1, v));
        const fw = clamp((input.down("KeyW", "ArrowUp") ? 1 : 0) - (input.down("KeyS", "ArrowDown") ? 1 : 0) + input.moveY);
        const st = clamp((input.down("KeyD", "ArrowRight") ? 1 : 0) - (input.down("KeyA", "ArrowLeft") ? 1 : 0) + input.moveX);
        if (fw || st) {
          explore.stop();
          const rx = Math.cos(p.yaw), ry = -Math.sin(p.yaw);
          let vx = fw * game.aimX + st * rx, vy = fw * game.aimY + st * ry;
          const len = Math.hypot(vx, vy);
          vx /= len; vy /= len;
          // The stick pushed part of the way walks slower.
          game.movePlayer(vx, vy, dt * Math.min(1, Math.hypot(fw, st)));
          moving = true;
          if (game.timeScale > 1) game.timeScale = 1;
        }
        if (input.touch && OPTIONS.aimAssist && (input.lmb || input.rmb) && !out.on) aimHelp(dt);
        if (input.lmb) { explore.stop(); game.playerAttack(); }
        if (explore.active) {
          explore.update(dt);
          moving = explore.active && game.exploreFast;
        }
        if (input.rmbPressed) {
          explore.stop();
          tutor?.did("bar");
          if (!actionBar.activateSelected()) game.fireQuiver();
        } else if (input.rmb && !p.actionBar[p.actionSel]) game.fireQuiver();
        input.rmbPressed = false;
      } else {
        input.consumeMouse();
        // With others you walk on while you look at your things.
        if (net && !game.over && explore.active && explore.following) explore.update(dt);
      }
      replay?.r.frame(dt);
      // A replay's world goes as fast as it plays, and stands still while it is paused.
      const gdt = replay ? (replay.r.paused ? 0 : dt * replay.r.speed) : dt;
      if (net || active || overlays.open || game.over) game.update(gdt);
      demos?.frame(dt);
      bar?.update();
      if (replay && !replay.r.done) replayEnded = false;
      else if (replay && !replayEnded && !replay.r.paused) {
        replayEnded = true;
        setTimeout(() => overlays.select(`The recording is over (${timeText(replay.r.secs)}).`, [{ key: "t", label: "Back to the time track", value: "t" }, { key: "r", label: "Watch it again from the start", value: "r" }, { key: "m", label: "Main menu", value: "m" }], (v) => {
          if (v === "t") { pauseReplay(true); return; }
          if (v === "r") setPendingReplay(replay.id);
          location.reload();
        }), 1500);
      }
      net?.frame(dt);
      if (!autoPaused) checkLowHp();
      // While a video is made of a replay that stands still, the screen keeps what it shows, and the computer draws only the video.
      if (!(replay?.r.paused && mp4Job()?.busy)) renderer.render(gdt, moving);
      chat.frame();
      hud.update(dt);
      touch?.frame(dt);
      tutor?.frame(dt);
      actionBar.update(dt);
      if (videoSound && !videoSound.needsSound) { videoSound = undefined; audio.again(); }
      if (!videoSound) audio.update(net || (active && !overlays.open) ? dt : 0);
      if (game.over === "dead" && !watching && !buried) {
        // The first death of each character carves its stone in the graveyard (ui/graves.ts).
        buried = true;
        carve({ key: `${p.playerName}|${p.species.id}|${p.job.id}`, name: p.playerName, title: `${p.species.name} ${p.job.name}, level ${p.xl}`, cause: p.deathCause ? `Killed by ${p.deathCause}` : "Died", place: game.placeName() });
      }
      if (game.over === "dead" && !game.hardcore) {
        if (!waking) {
          explore.stop();
          pausedBanner.textContent = watching ? `${p.playerName} has died, killed by ${p.deathCause || "something"}, and will wake on the first floor...` : `You have died, killed by ${p.deathCause || "something"}. You will wake on the first floor...`;
          waking = !solo ? 1 : window.setTimeout(wake, 3000);
        }
      } else if (!solo && waking && !game.over) {
        // The server has woken you.
        waking = 0;
        pausedBanner.textContent = pausedText;
        input.lmb = input.rmb = input.rmbPressed = input.lmbPressed = false;
      } else if (solo && game.over && !gameOverShown) {
        gameOverShown = true;
        void deleteSave();
        if (game.over === "won") { overlays.winStats = { ...runStats(game, game.hardcore ? "Single Player Hardcore" : "Single Player Casual"), kit: runKit(game) }; if (!cheated(game)) keepVictory(overlays.winStats); }
        setTimeout(() => overlays.show("gameover"), game.over === "dead" ? 1500 : 300);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}

/** What a button on the screen can ask for: the same as the keys (see `cmds` in startGame). */
export type Cmd = "inventory" | "spells" | "skills" | "character" | "help" | "potions" | "usable" | "party" | "god" | "interact" | "pickup" | "fire"
  | "close" | "look" | "map" | "rest" | "explore" | "down" | "up" | "menu" | "chat" | "mute";

/** How many seconds you wait for bots to get well or catch up, before you go on without. */
const BOT_WAIT = 20;

/** What is different with other players: the server's questions, following, travelling as a group, and leaving. */
function together(game: NetGame, conn: Connection, overlays: Overlays, explore: AutoExplore) {
  const mode = game.world.rules!.mode, banner = document.getElementById("netstatus")!;
  const watching = game.watching, home = watching ? "spectate" : mode;
  // Loading the page again goes back into the game.
  comeBack(watching ? `watch:${watching}` : "resume");
  const away = (to: string) => { comeBack(to); location.reload(); };
  overlays.party = {
    following: () => explore.following,
    follow: (uid) => { explore.follow(uid); },
    leave: () => { conn.quit(); away(mode); },
    again: () => away(`coop:${game.code}`),
    addBot: () => conn.send({ m: "addbot" }),
    dropBot: (id) => conn.send({ m: "dropbot", id }),
    ping: () => conn.ping,
    muted: (uid) => !!it.chat?.isMuted(uid),
    mute: (uid) => it.chat?.mute(uid),
  };
  conn.on = {
    status: (why) => { banner.textContent = why ?? ""; banner.classList.toggle("hidden", !why); },
    ask: (m) => overlays.select(m.title, m.opts, (v) => conn.send({ m: "say", id: m.id, v: typeof v === "string" ? v : undefined })),
    target: (m) => overlays.askReadTarget(m.kind, game.player.inventory.find((i) => i.uid === m.scroll)),
    shop: (m) => overlays.showShop(m.shop),
    altar: (m) => overlays.showGod(m.god, true),
    waypoints: () => overlays.show("waypoints"),
    chat: (m) => it.chat?.say(m.uid, m.name, m.text),
    words: (m) => it.chat?.spoken(m.uid, m.text),
    voice: (d) => it.chat?.voice(d),
    end: (m) => {
      overlays.ended = m;
      if (m.stats && !watching) { m.stats.kit = runKit(game); keepVictory(m.stats); }
      comeBack(m.over === "dead" && m.again ? `coop:${game.code}` : mode);
      setTimeout(() => overlays.show("gameover"), m.over === "dead" ? 1800 : 300);
    },
    left: (why) => { afkBanner(0); if (!overlays.ended) over(why ?? "You have left the game."); },
    afk: (secs) => {
      afkBanner(secs);
      if (secs > 0) game.msg(`You have been idle for 9 minutes. Move, or you will be logged off in ${secs} seconds.`, "lightred");
    },
    no: (why, fatal) => { if (fatal || watching) over(why); else game.msg(why, "lightred"); },
    // Put back into the room as somebody else: that takes a fresh page.
    start: (g) => { if (g !== game) location.reload(); },
  };
  const over = (why: string) => {
    comeBack(home);
    banner.classList.add("hidden");
    overlays.select(why, [{ key: "m", label: watching ? "Back to the list of players" : "Main menu", value: "menu" }], () => location.reload());
  };
  game.onSelf = () => { overlays.stale = true; };
  game.onShop = (s) => { overlays.shopChanged(s); if (watching && game.menu?.k === "shop" && !overlays.open) overlays.mirror(game.menu); };
  if (watching) game.onMenu = (m) => overlays.mirror(m);
  else {
    // Those watching you see what you have open.
    let told = "null";
    overlays.onShown = (m) => { const j = JSON.stringify(m); if (j !== told) { told = j; act(game, { k: "menu", menu: m }); } };
  }

  explore.leader = (uid) => game.mates.find((m) => m.uid === uid && !m.over);
  // People are waited for until they are there and well. Bots catch up by themselves: they only get some time to rest, and only
  // while exploring, for some can't (they see a plant, say, or don't heal).
  let patience = BOT_WAIT, waitAt = 0;
  explore.wait = () => {
    const p = game.player, late = game.mates.filter((m) => m.uid !== p.uid && !m.over && !m.away
      && (m.level !== game.level.key ? !m.bot : m.hp < m.maxHp || m.mp < m.maxMp || m.sitting || Math.hypot(m.x + 0.5 - p.px, m.y + 0.5 - p.py) > 6));
    const dt = Math.max(0, Math.min(1, game.time - waitAt)), people = late.filter((m) => !m.bot);
    waitAt = game.time;
    if (!late.length) patience = BOT_WAIT;
    const bots = !explore.goal && patience > 0 && late.length > people.length;
    if (bots) patience -= dt;
    const who = bots ? late : people;
    game.held = who.map((m) => m.name).join(", ");
    return who.length > 0;
  };
  const sign = document.getElementById("spectating")!;
  if (watching) {
    sign.classList.remove("hidden");
    sign.innerHTML = `Spectating <b></b><button>Stop</button><small></small>`;
    sign.querySelector("b")!.textContent = `${game.player.playerName} the ${game.player.species.name} ${game.player.job.name}`;
    sign.querySelector("button")!.onclick = () => it.list();
  }
  let convoy = false, begun = 0, bar = "", barT = 0;
  const it = {
    chat: undefined as Chat | undefined,
    /** To the main menu. */
    quit(): void { conn.quit(); away("main"); },
    /** Enough of watching: somebody else, perhaps. */
    list(): void { conn.quit(); away("spectate"); },
    /** Explore or go to the stairs: in a private group only all together. */
    travel(goal: "explore" | "down" | "up"): void {
      if (mode === "coop") act(game, { k: "convoy", goal });
      else explore.start(goal === "explore" ? null : goal);
    },
    /** Walking by itself has ended, for whatever reason. */
    stopped(): void {
      game.held = "";
      if (!convoy) return;
      convoy = false;
      if (game.convoy) act(game, { k: "halt" });
    },
    frame(dt: number): void {
      if (watching) {
        conn.tick();
        const text = `${game.watched > 1 ? `${game.watched} spectators · ` : ""}Q: list of players · Alt: map · Esc: options`, small = sign.querySelector("small")!;
        if (small.textContent !== text) small.textContent = text;
        return;
      }
      const c = game.convoy;
      if (c?.going && c.id !== begun) {
        begun = c.id;
        // What ends here is the last journey, not this one.
        convoy = false;
        explore.stop();
        if (c.leader === game.player.uid) { explore.start(c.goal === "explore" ? null : c.goal); explore.leading = explore.active; } else explore.follow(c.leader, true);
        convoy = explore.active;
        if (!convoy) act(game, { k: "halt" });
      } else if (!c?.going && convoy) { convoy = false; explore.stop(); }
      conn.tick();
      overlays.refresh();
      if ((barT -= dt) > 0) return;
      barT = 1;
      const p = game.player, now = JSON.stringify([p.actionBar, p.actionSel]);
      if (now !== bar) { if (bar) act(game, { k: "bar", slots: p.actionBar, sel: p.actionSel, seen: [...p.barSeen] }); bar = now; }
    },
  };
  return it;
}

void boot();

/** A warning at the top of the screen, counting down to being logged off for doing nothing; 0 takes it away. */
let afkTick: number | undefined;
function afkBanner(secs: number): void {
  let el = document.getElementById("afk");
  window.clearInterval(afkTick);
  if (secs <= 0) { el?.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "afk"; document.body.appendChild(el); }
  const until = Date.now() + secs * 1000, box = el;
  const show = () => { box.textContent = `You are idle. Move, or you will be logged off in ${Math.max(0, Math.ceil((until - Date.now()) / 1000))} seconds.`; };
  show();
  afkTick = window.setInterval(show, 1000);
}
