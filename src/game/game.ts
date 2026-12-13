import { count, tallyDealt, tallyEvent, tallyFloor, tallyStep, tallyTaken } from "./tally";
import { type FinaleEvent, beginFinale, heldStill, tickFinale } from "./finale";
import { ROOF_X, ROOF_Y, isRoof } from "../dungeon/roof";
import { formBrand, formCastBlock, formFlies, formMoveMult, formOnHit, formOnHurt, formOnKill, formRegenMult, formVerb } from "./forms";
import type { Cheats } from "./cheats";
import { ladderUp, stairFacing } from "../dungeon/stairs";
import { afterlifeOnArrival, endAfterlife } from "./respawn";
import { doorwayAt, setDoorway } from "../dungeon/doors";
import { ATTACK_TIME_MULT, GXM, TURN_SECONDS } from "../constants";
import { DATA, type MonsterDef } from "../data";
import { type BuildContext, CROWD_CAP, buildLevel, spawnMonster } from "../dungeon/builder";
import { F, featProps, isSolid } from "../dungeon/feature";
import type { Level } from "../dungeon/level";
import { type DungeonPlan, absDepth, branchName, pickMonster, placeName } from "../dungeon/population";
import { oneChanceIn, pick, rand, random2, randomRange, rollDice, xChanceInY } from "../rng";
import { type Actor, type Skill, type Team, addStatus, friendly, putToSleep, hasStatus, hostileTo, mine, rivals, skillKey, tileX, tileY } from "./actor";
import { evade, updateMonster } from "./ai";
import { landing, pursues, resumeHunt } from "./pursuit";
import {
  acReduce, applyBrand, cap, playerMeleeDamage, playerToHit, resistAdjust, testHit, weaponDelaySeconds,
} from "./combat";
import {
  afterHurting, afterMeleeHit, battleNoise, dealtFactor, deviousStab, frenzy, gearTurn, meleeBonus, onGearKill, onSpendMagic, onStruck, onWounded, rampageFactor, reflectProjectile,
  refunds, snipeFactor, spellHealthCost, startSwing, takenFactor,
} from "./gear";
import { type Chest, chestInReach, openChest } from "./chests";
import { type Prop, blastProps, hitProp, propsInReach } from "./props";
import { type Item, ID, isGun, itemName, newItem, shotName } from "./items";
import type { ReadResult } from "./itemuse";
import type { Bot } from "./bot";
import type { Cmd } from "./commands";
import { Monster } from "./monster";
import { trapAt, trapName, triggerTrap, updateTraps } from "./traps";
import {
  type Ongoing, afterPlayerCast, startOngoing, afterPlayerMelee, afterPlayerRanged, beforePlayerMelee, filterPlayerDamage,
  monsterStatusExpired, onMonsterKilled, playerMagic, updateMagic,
  BURNING, setAlight,
} from "./magic";
import type { Player } from "./player";
import {
  altarGod, godDeflects, godForbidsAllies, godSpeedMult, religionAfterMelee, religionOnCast, religionOnExplore, religionOnHurtFoe,
  religionOnKill, religionOnPlayerHit, religionOnStab, religionOnStep, religionTurn,
} from "./religion";
import { type Shop, generateShop, itemPrice, shopIdentifies, shopItemName } from "./shops";
import { castSpellEffect as castEffect } from "./spellbook";
import { abyssShift, banishPlayer, enterAbyss, updateSpecial } from "../dungeon/special";
import { type Projectile, fireGeneric, flavourColour, spellFailure, spellPower } from "./spells";
import {
  mutAbsorbsMissile, mutAfterMelee, mutCheatDeath, mutFilterDamage, mutFlies, mutForbidsSchool, mutLevel, mutLuck, mutMPRegen, mutMeleeMult, mutMoveSpeed,
  mutOnCast, mutOnExplore, mutOnHurt, mutOnKill, mutOnLevelEnter, mutOnNewMonster, mutOnTranslocate, mutPlayerDamaged, mutRegen, mutSpellCost,
  mutPetrifyImmune, mutStatusRate, mutTurn, mutVision, payMagic, tormentFactor,
} from "./mutations";
import { genMods } from "./items";
import { type Floor, PRIVATE, World, crowdFor } from "./world";
import { isKeeper, keeperAhead, meansIt, provoke, shopInReach, staffShops, tickShops } from "./keepers";
import { type Hired, hiredOf, isMerc, mercInReach, offerMerc, placeMercs } from "./mercs";
import { HYDRATED_REGEN, blessFountains, drinkFountain, fountainNear } from "./fountains";
import { leverInReach, placeSecretRoom, pullLever } from "./secrets";
import { tickWeather } from "./weather";
import { tickArrivals } from "./arrivals";
import { keyFrom, lockInReach, placeLocks, unlockDoor } from "./keys";
import { noiseHeard, pieceInReach, placePuzzleRoom, placeRuneTable, placeScenes, shotInto, struck, tickPieces, usePiece } from "./setpieces";
import { placeMysteries } from "./mysteries";
import { type VoiceSpec, shopTalk, talkDeath, talkHurt, talkOn, talkOrb, talkQuake, talkTick, talkWound } from "./talk";
import type { Mood } from "../net/mood";
import { type Recall, SIT_REGEN, type Sitting, standUp, tickSocial } from "./social";
import { crumble } from "./dig";
import { type WaypointCast, placeWaypoint, tickWaypoint, touchWaypoint, waypointNear, waypointOf } from "./waypoints";
import type { IdState } from "./items";
import { apostleYields, beoghOnDeath, beoghOnLeaveLevel, enterCrucible } from "./religion_ext";

export interface Message {
  text: string;
  colour: string;
  t: number;
  count: number;
}

/** The menu a player has open, as those who watch them are shown it (see Overlays.mirror). */
export interface MenuShown { k: string; bag?: string; sel?: number; x?: number; y?: number; god?: string; altar?: 1; title?: string; opts?: string[]; info?: string }

export interface Effect {
  kind: "burst" | "flash" | "ring" | "fx";
  x: number;
  y: number;
  /** Visual style for the renderer's particle presets, e.g. "BEAM_FIRE", "potion:POT_HASTE", "blink". */
  style?: string;
  /** Source point for effects that travel (lightning arcs, smites). */
  x2?: number;
  y2?: number;
  colour: number;
  size: number;
  t: number;
  dur: number;
  /** Only this player sees it. */
  only?: number;
  /** The player who caused it, whose camera may shake. */
  by?: number;
}

/** `by`: another player caused it, not you. */
export type SfxEvent = { by?: number } & (
  | { k: "door"; open: boolean; x: number; y: number }
  | { k: "swing"; heavy?: boolean; weapon?: Item }
  | { k: "hit"; target: Actor; dmg: number; blade?: boolean; weapon?: Item; stab?: boolean }
  /** A monster loses hit points, however it happens. */
  | { k: "wound"; m: Monster; dmg: number; src: Actor | null; kind: string }
  | { k: "block"; who: Actor }
  /** A monster gets out of the way of a blow, towards (dx, dy): to another spot, or just to the side and back. */
  | { k: "dodge"; m: Monster; dx: number; dy: number; moved: boolean }
  | { k: "playerHurt"; dmg: number; max: number; from?: Actor }
  | { k: "monHurt"; m: Monster }
  | { k: "monDie"; m: Monster; dmg?: number; src?: Actor | null; kind?: string }
  | { k: "monShout"; m: Monster }
  | { k: "monAttack"; m: Monster; type: string; target?: Actor }
  | { k: "cast"; caster: Actor; schools: string[]; spell?: string }
  | { k: "miscast" }
  | { k: "teleport"; x: number; y: number }
  | { k: "explosion"; x: number; y: number; size: number }
  | { k: "missileHit"; x: number; y: number; wall: boolean }
  | { k: "throw"; launcher: boolean; gun?: boolean }
  /** Somebody else fires a hand cannon along (dx, dy). */
  | { k: "gunshot"; m: Monster; dx: number; dy: number }
  /** A blast of trumpets, heard from afar. */
  | { k: "horn"; x: number; y: number }
  | { k: "pickup"; item: Item }
  | { k: "trapGo"; x: number; y: number; trap: string }
  | { k: "lever"; x: number; y: number; doorX: number; doorY: number }
  /** A cell of wall gives way, to digging or a blast: falling stone and dust. `f`: the wall it was. */
  | { k: "crumble"; x: number; y: number; f: F }
  /** The Orb of Zot is lifted; and the dungeon shaking after it, `power` 0 to 1. */
  | { k: "orbTaken"; x: number; y: number }
  | { k: "quake"; x: number; y: number; power: number }
  /** Something done to a piece of a puzzle or a scene (see setpieces.ts). */
  | { k: "piece"; x: number; y: number; what: string }
  /** A bell rung: its pitch, 0 (lowest) to 4, or below 0 for the great bells (see mysteries.ts). */
  | { k: "bell"; x: number; y: number; pitch: number }
  | { k: "use"; what: "quaff" | "read" | "wield" | "wear" | "zap" | "slurp" | "heal"; sub?: string }
  | { k: "stairs" }
  | { k: "chest"; chest: Chest }
  /** Scenery is struck by something moving along (dx, dy). */
  | { k: "prop"; id: number; prop: Prop; dx: number; dy: number; how: string; broken: boolean }
  /** Somebody speaks, for so many seconds. */
  | { k: "talk"; m?: Monster; text: string; mood: Mood; to: Actor | null; x: number; y: number; secs: number; loud: boolean; voice: VoiceSpec; clip: string }
  | { k: "levelUp" }
  | { k: "death" }
  | FinaleEvent
);

export interface RenderHooks {
  levelChanged?: () => void;
  swing?: (kind: "melee" | "shoot" | "cast" | "throw", colour?: number) => void;
  playerHurt?: (dmg: number) => void;
  monsterHurt?: (m: Monster) => void;
  monsterDied?: (m: Monster) => void;
  featChanged?: () => void;
  sfx?: (e: SfxEvent) => void;
  /** The renderer's view of the same events (for particles). */
  vfx?: (e: SfxEvent) => void;
  /** An item (snapshot as picked up, before stack merging) entered the pack. */
  pickedUp?: (item: Item) => void;
  /** Something written was read: a note, a page, a tablet. Shown in a box as well as the log. */
  read?: (text: string) => void;
  /** A long list to look through (the cheats' lists): in a box of its own. */
  listing?: (text: string) => void;
  /** A question to say yes or no to: `yes` runs if the answer is yes. */
  confirm?: (text: string, yes: string, no: string, then: () => void) => void;
  openShop?: (shop: Shop) => void;
  /** Show the waypoints you can travel to from the one you are at. */
  openWaypoints?: () => void;
  /** A line for the message log. */
  said?: (text: string, colour: string) => void;
  /** A scroll wants to know what to work on (or which item of its offer you take). */
  askTarget?: (kind: ReadTarget, scroll?: Item) => void;
  /** Something happens to or near another player on the level, told from their view. */
  heard?: (e: SfxEvent, from: Game) => void;
  /** Show an altar (god info and the option to join). */
  openAltar?: (god: string) => void;
  /** Ask the player to pick one option (god gifts, Ru's sacrifices...); undefined = cancelled. */
  choose?: (title: string, opts: { key: string; label: string; value: string }[], cb: (v: string | undefined) => void) => void;
  /** /record, /stop and /replay (ui/demos.ts): only where the game is played on a screen. */
  demo?: (k: "record" | "stop" | "replay", arg: string) => void;
}

export type ReadTarget = NonNullable<ReadResult["needsTarget"]>;
/** `culled`: struck down by the moon at the end, looking on until the holder of the Orb is done (finale.ts). */
export type GameOver = null | "dead" | "won" | "escaped" | "culled";

const ARRIVAL_SAFE_SECONDS = 2.0;
/** Spells that take longer than one turn to cast. */
const CAST_TIME_MULT: Record<string, number> = { SPELL_SANDBLAST: 1.5 };
const PLAYER_RADIUS = 0.28;

/** Measured Pace: seconds without an enemy in sight before it starts, at most how many stacks (1% faster each), and seconds to build them all. */
const PACE_AFTER = 5, PACE_STACKS = 40, PACE_BUILD = 20;

export class Game {
  player: Player;
  world: World;
  level!: Level;
  /** What is in motion on the level, shared with whoever else is there. */
  floor!: Floor;
  messages: Message[] = [];
  hooks: RenderHooks = {};
  /** Seconds until the dungeon shakes again, while you carry the Orb. */
  unrestT = 0;
  /** Where the player was a step ago, for the distance walked (tally.ts). Not saved. */
  lastAt?: [number, number, Level];
  /** Cheats typed into the chat in single player (cheats.ts). */
  cheats?: Cheats;
  /** BFS distance from the player's tile (for monster pathing) */
  flow: Int16Array | null = null;
  flowTile = -1;
  seen = new Set<number>();
  announced = new Set<number>();
  aimX = 1;
  aimY = 0;
  aimTarget: Monster | null = null;
  timeScale = 1;
  /** The spell the player is casting: it goes off when `t` (seconds left) runs out. */
  casting: { id: string; t: number; dur: number; colour: number } | null = null;
  /** Incremented by every player action; channelled spells end when it changes. */
  actSerial = 0;
  lastPlayerCell = -1;
  /** The cell the player last stood on, so a trap goes off once on entering it. */
  lastTrapCell = -1;
  /** Time is fast-forwarded by autoexplore (not resting), so don't treat it as a rest. */
  exploreFast = false;
  /** What menu the player has open, for spectators; nothing to do with the game. */
  menu: MenuShown | null = null;
  over: GameOver = null;
  /** Where you last died in Normal Mode and your things were left (level key and tile): an X on the map. */
  lastDeath?: { level: string; x: number; y: number };
  paused = false;
  /** Set when the game runs on a server: passes on what you want to do instead of doing it (see net/client.ts). */
  remote?: (c: Cmd) => void;
  /** A scroll you have read that waits for an answer. */
  reading?: ReadTarget;
  /** Shared worlds: what this player has identified, resting, teleporting, when they last fought, who wants them in a party. */
  known?: IdState;
  sitting: Sitting | null = null;
  recall: Recall | null = null;
  /** Travelling by waypoint (see waypoints.ts). */
  waypointCast: WaypointCast | null = null;
  lastFight = -99;
  /** When you were last hurt. */
  lastHurt = -99;
  /** Their connection is gone, but they are still there. */
  away = false;
  /** Played by the computer. */
  bot?: Bot;
  invites = new Set<number>();
  /** The player (uid) who killed this one. */
  slayer?: number;
  /** Where the avatar is on the monster grid (see World). */
  avatarCell?: number;
  private visTimer = 0;
  private turnAcc = 0;
  private teleportTimer = 0;
  arrivalTimer = 0;
  private evokerRecharge = 0;

  /** Into a dungeon of your own, or into a world with others. `back`: what they knew, and where they were in this world. */
  constructor(player: Player, where: DungeonPlan | World, back?: { known: IdState; place?: { key: string; x: number; y: number }; maps?: Map<string, Uint8Array> }) {
    this.player = player;
    this.world = where instanceof World ? where : new World(where);
    this.known = back?.known;
    this.world.join(this);
    for (const [k, m] of back?.maps ?? []) { const l = this.world.levels.get(k); if (l) this.world.mapOf(this, l).set(m); }
    if (back?.place) {
      const { key, x, y } = back.place, [branch, depth] = key.split(":");
      this.world.run(this, () => this.enterLevel(branch, Number(depth), { kind: "ally", x, y }));
      this.msg(`Welcome back, ${player.playerName}.`, "white");
      return;
    }
    this.world.run(this, () => this.enterLevel("BRANCH_DUNGEON", 1, { kind: "start" }));
    this.msg(`Welcome, ${player.playerName} the ${player.species.name} ${player.job.name}.`, "white");
    this.msg("Retrieve the Orb of Zot and escape the dungeon! Press F1 or H for help.", "yellow");
  }

  // ---------------------------------------------------------------------
  // Shared with the other players (see world.ts)
  // ---------------------------------------------------------------------

  get plan(): DungeonPlan { return this.world.seats.get(this)?.plan ?? this.world.plan; }
  get levels(): Map<string, Level> { return this.world.seats.get(this)?.levels ?? this.world.levels; }
  get ctx(): BuildContext { return { plan: this.plan, placedUniques: this.world.placedUniques, heldRunes: this.player.runes }; }
  get time(): number { return this.world.time; }
  set time(t: number) { this.world.time = t; }
  get hardcore(): boolean | undefined { return this.world.hardcore; }
  set hardcore(h: boolean | undefined) { this.world.hardcore = h; }
  get ongoing(): Ongoing[] { return this.world.ongoing; }
  set ongoing(o: Ongoing[]) { this.world.ongoing = o; }
  get projectiles(): Projectile[] { return this.floor.projectiles; }
  set projectiles(p: Projectile[]) { this.floor.projectiles = p; }
  get effects(): Effect[] { return this.floor.effects; }
  set effects(e: Effect[]) { this.floor.effects = e; }
  get magicAcc(): number { return this.floor.magicAcc; }
  set magicAcc(t: number) { this.floor.magicAcc = t; }
  get specialT(): number { return this.floor.specialT; }
  set specialT(t: number) { this.floor.specialT = t; }

  // ---------------------------------------------------------------------
  // Messages & effects
  // ---------------------------------------------------------------------

  sfx(e: SfxEvent): void {
    tallyEvent(this, e);
    this.hooks.sfx?.(e);
    this.hooks.vfx?.(e);
    if (this.world.shared) for (const g of this.floor?.games ?? []) if (g !== this) g.hooks.heard?.(e, this);
  }

  /** A monster that has just noticed a foe lets out its Crawl shout. */
  monsterNotices(m: Monster): void {
    if (m.shouted || m.rooted()) return;
    m.shouted = true;
    if (!talkOn(this, m, "notice")) this.sfx({ k: "monShout", m });
  }

  /** You read something written: in the log, and in a box of its own until put away. */
  read(text: string, colour = "lightcyan"): void {
    this.msg(text, colour);
    this.hooks.read?.(text);
  }

  msg(text: string, colour = "lightgrey"): void {
    this.hooks.said?.(text, colour);
    const last = this.messages[this.messages.length - 1];
    if (last && last.text === text && this.time - last.t < 3) {
      last.count++;
      last.t = this.time;
      return;
    }
    this.messages.push({ text, colour, t: this.time, count: 1 });
    if (this.messages.length > 300) this.messages.shift();
  }

  effectBurst(x: number, y: number, colour: number, size: number, style?: string, from?: { px: number; py: number }): void {
    this.effects.push({ kind: "burst", x, y, colour, size, t: 0, dur: 0.45, style, x2: from?.px, y2: from?.py, by: this.culprit() });
  }

  /** A styled visual effect with no gameplay meaning (potions, scrolls, buffs...). */
  vfx(style: string, x: number, y: number, colour = 0xffffff, size = 1): void {
    this.effects.push({ kind: "fx", x, y, colour, size, t: 0, dur: 0.3, style, by: this.culprit() });
  }

  /** The player who is acting now, if it is one of several. */
  private culprit(): number | undefined {
    const a = this.world.acting;
    return a && (a.isPlayer || a.avatarOf) ? a.uid : undefined;
  }

  flash(colour: number): void {
    this.effects.push({ kind: "flash", x: this.player.px, y: this.player.py, colour, size: 1, t: 0, dur: 0.4, only: this.player.uid });
  }

  // ---------------------------------------------------------------------
  // Levels
  // ---------------------------------------------------------------------

  placeName(): string {
    return placeName(this.level.branch, this.level.depth);
  }

  enterLevel(branch: string, depth: number, via: { kind: "start" | "down" | "up" | "branchDown" | "branchUp" | "shaft" | "ally" | "waypoint" | "finale"; idx?: number; from?: string; x?: number; y?: number; /** On foot: enemies beside you can come after you. */ chased?: boolean }): void {
    const p = this.player;
    if (this.level) beoghOnLeaveLevel(this);
    // Allies near you follow, and enemies right beside you (as in Crawl)
    const followers: Monster[] = [], left = this.level, from = new Map<Monster, Level>();
    if (this.level) {
      for (const m of [...this.level.monsters]) {
        // At the end every ally comes, from wherever they are on the floor.
        if (mine(p, m) && (via.kind === "finale" ? !m.avatarOf : Math.hypot(m.px - p.px, m.py - p.py) < 2.6 && !m.stationary()) || via.chased && pursues(this, m, branch)) {
          this.level.removeMonster(m);
          followers.push(m);
        }
      }
      // Those you have paid come wherever you go, from wherever they are: they're told where you went.
      for (const lv of new Set([this.level, ...this.levels.values()])) for (const m of [...lv.monsters]) {
        if (!m.marks.get("hired") || !mine(p, m) || !m.alive() || followers.includes(m)) continue;
        lv.removeMonster(m);
        for (const k of ["merc_stay", "merc_fetch", "merc_lost"]) m.marks.delete(k);
        followers.push(m);
        from.set(m, lv);
      }
    }
    const key = `${branch}:${depth}`;
    let lvl = this.levels.get(key);
    const fresh = !lvl;
    if (!lvl) {
      genMods.artLuck = mutLuck(p);
      // Shared levels are made for however many are playing; places of one's own for one.
      lvl = buildLevel({ ...this.ctx, crowd: PRIVATE.includes(branch) ? 1 : this.world.crowd }, branch, depth);
      this.levels.set(key, lvl);
    }
    placeWaypoint(lvl);
    this.level = lvl;
    const first = this.world.enter(this, lvl);
    tallyFloor(this);
    let arrive: { x: number; y: number } | undefined;
    const st = lvl.stairs;
    switch (via.kind) {
      case "start": arrive = st.find((s) => s.feat === F.EXIT_DUNGEON); break;
      case "down": arrive = st.find((s) => s.feat === F.STAIRS_UP && s.idx === via.idx) ?? st.find((s) => s.feat === F.STAIRS_UP); break;
      case "up": arrive = st.find((s) => s.feat === F.STAIRS_DOWN && s.idx === via.idx) ?? st.find((s) => s.feat === F.STAIRS_DOWN); break;
      case "branchDown": arrive = lvl.arrival ? { x: lvl.arrival[0], y: lvl.arrival[1] } : st.find((s) => s.feat === F.BRANCH_UP); break;
      case "branchUp": {
        arrive = st.find((s) => s.feat === F.BRANCH_DOWN && s.destBranch === via.from);
        // Closed portals and banishment: back to where you left.
        const from = via.from ? this.plan.get(via.from) : undefined;
        if (!arrive && from?.returnX !== undefined && from.returnY !== undefined) arrive = { x: from.returnX, y: from.returnY };
        break;
      }
      case "finale": {
        const taken = (x: number, y: number) => this.floor.games.some((g) => g !== this && Math.floor(g.player.px) === x && Math.floor(g.player.py) === y);
        const at = [[ROOF_X, ROOF_Y], ...[-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [ROOF_X + x, ROOF_Y + y]))].find(([x, y]) => !taken(x, y) && !lvl!.monsterAt(x, y));
        if (at) arrive = { x: at[0], y: at[1] };
        break;
      }
      case "ally": {
        const at = this.freeSpotNear(via.x!, via.y!, 4, true);
        if (at) arrive = { x: at[0], y: at[1] };
        break;
      }
      case "waypoint": {
        const w = waypointOf(lvl), at = w && this.freeSpotNear(w[0], w[1], 3);
        if (at) arrive = { x: at[0], y: at[1] };
        break;
      }
      case "shaft": {
        const spot = lvl.randomFloor((x, y) => !lvl!.traps.has(lvl!.idx(x, y)) && st.every((s) => Math.hypot(s.x - x, s.y - y) > 6));
        if (spot) arrive = { x: spot[0], y: spot[1] };
        break;
      }
    }
    if (!arrive) {
      const spot = lvl.randomFloor((x, y) => st.every((s) => Math.hypot(s.x - x, s.y - y) > 5));
      arrive = spot ? { x: spot[0], y: spot[1] } : st[0] ?? { x: 40, y: 35 };
    }
    // Not into somebody else who has just come.
    if (via.kind === "start" && this.floor.games.some((g) => g !== this && Math.hypot(g.player.px - arrive!.x - 0.5, g.player.py - arrive!.y - 0.5) < 0.8)) {
      const spot = this.freeSpotNear(arrive.x, arrive.y, 3, true);
      if (spot) arrive = { x: spot[0], y: spot[1] };
    }
    // Shove a monster off the arrival square
    const occ = lvl.monsterAt(arrive.x, arrive.y);
    if (occ && !occ.avatarOf) this.displaceMonster(occ);
    p.px = arrive.x + 0.5;
    p.py = arrive.y + 0.5;
    // Off the stairs you look into the room, not at the steps.
    const onto = lvl.get(arrive.x, arrive.y);
    if (onto === F.STAIRS_UP || onto === F.STAIRS_DOWN || onto === F.EXIT_DUNGEON) {
      const [dx, dy] = stairFacing(lvl, arrive.x, arrive.y);
      p.yaw = Math.atan2(-dx, -dy);
      p.pitch = 0;
      this.updateAim(p.yaw);
    }
    const pursuers: Monster[] = [];
    for (const f of followers) {
      const ally = mine(p, f), spot = landing(this, f, arrive.x, arrive.y) ?? (ally ? this.freeSpotNear(arrive.x, arrive.y, f.marks.get("hired") ? 8 : 3) : undefined);
      // No room: it stays where it was.
      if (!spot) { (from.get(f) ?? left).placeMonster(f, f.tx, f.ty); continue; }
      lvl.placeMonster(f, spot[0], spot[1]);
      f.moveT = 1;
      if (!ally) { resumeHunt(this, f); pursuers.push(f); }
    }
    this.casting = null;
    this.waypointCast = null;
    this.flow = null;
    this.flowTile = -1;
    this.seen.clear();
    this.arrivalTimer = ARRIVAL_SAFE_SECONDS;
    if (first) this.floor.wanderT = 90 + random2(90);
    this.lastTrapCell = lvl.idx(arrive.x, arrive.y);
    if (via.kind !== "start" && via.kind !== "finale") {
      const b = DATA.branches[branch];
      if (via.kind === "branchDown" && fresh) {
        this.msg(`You enter ${b?.longName ?? branchName(branch)}.`, "yellow");
        const d = DATA.descriptions[(b?.shortName ?? "").toLowerCase()];
        if (d) this.msg(d.split("\n")[0], "darkgrey");
      } else this.msg(`You arrive at ${this.placeName()}.`, "lightgrey");
      if (fresh && lvl.title) this.msg(lvl.title, "lightmagenta");
      const way = via.kind === "down" ? " down the stairs" : via.kind === "up" ? " up the stairs" : "";
      for (const m of pursuers) this.msg(`${cap(m.name(true))} follows you${way}!`, "lightred");
    }
    p.marks.set("in_abyss", branch === "BRANCH_ABYSS" ? 1 : 0);
    if (via.kind === "branchDown" && branch === "BRANCH_PANDEMONIUM" && fresh) this.msg("You enter the halls of Pandemonium! To return, find a gate leading out.", "lightmagenta");
    for (const s of lvl.stairs) {
      const noise = s.expires !== undefined && s.destBranch && (this.hardcore || !this.levels.has(`${s.destBranch}:1`)) ? this.plan.get(s.destBranch)?.portal?.noise : undefined;
      if (noise) this.msg(noise, "lightcyan");
    }
    if (fresh && waypointOf(lvl)) this.msg("You feel the hum of a waypoint somewhere on this floor.", "lightcyan");
    if (first) this.specialT = 45 + random2(45);
    staffShops(this);
    placeRuneTable(lvl);
    if (fresh && !isRoof(lvl)) { placeMercs(this); blessFountains(this); placeSecretRoom(this); placeLocks(this); placePuzzleRoom(this); placeMysteries(this); placeScenes(this); }
    this.updateVisibility();
    afterlifeOnArrival(this);
    mutOnLevelEnter(this);
    this.hooks.levelChanged?.();
  }

  displaceMonster(m: Monster): void {
    const s = this.freeSpotNear(m.tx, m.ty, 4, true);
    if (s) {
      this.level.moveMonster(m, s[0], s[1]);
      m.px = s[0] + 0.5;
      m.py = s[1] + 0.5;
      m.moveT = 1;
    }
  }

  freeSpotNear(x: number, y: number, r: number, excludeCentre = false): [number, number] | undefined {
    const l = this.level;
    const ptx = tileX(this.player), pty = tileY(this.player);
    for (let d = excludeCentre ? 1 : 0; d <= r; d++) {
      const cands: [number, number][] = [];
      for (let oy = -d; oy <= d; oy++) for (let ox = -d; ox <= d; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== d) continue;
        const nx = x + ox, ny = y + oy;
        if (isSolid(l.get(nx, ny)) || l.monsterAt(nx, ny) || (nx === ptx && ny === pty)) continue;
        cands.push([nx, ny]);
      }
      if (cands.length) return pick(cands);
    }
    return undefined;
  }

  // ---------------------------------------------------------------------
  // Main update
  // ---------------------------------------------------------------------

  update(dtReal: number): void {
    this.world.update(dtReal);
  }

  /** The player's own part of a step: cooldowns, statuses, turns, casting and sight. */
  tickPlayer(dt: number): void {
    const p = this.player;
    if (p.hasOrb && !this.over && !isRoof(this.level) && (this.unrestT -= dt) <= 0) this.unrest();
    tallyStep(this, dt);
    p.attackCooldown = Math.max(0, p.attackCooldown - dt);
    p.actionCooldown = Math.max(0, p.actionCooldown - dt);
    for (const [id, cd] of p.abilityCd) {
      if (cd - dt <= 0) p.abilityCd.delete(id);
      else p.abilityCd.set(id, cd - dt);
    }
    this.arrivalTimer = Math.max(0, this.arrivalTimer - dt);

    this.tickStatuses(p, dt);
    this.measurePace();
    this.resolvePlayerCollision();
    this.turnAcc += dt;
    while (this.turnAcc >= TURN_SECONDS) {
      this.turnAcc -= TURN_SECONDS;
      this.playerTurn();
    }
    this.updateCasting(dt);

    this.visTimer -= dt;
    if (this.visTimer <= 0) {
      this.visTimer = 0.12;
      this.updateVisibility();
    }
    const pt = tileY(p) * GXM + tileX(p);
    if (pt !== this.flowTile || !this.flow) {
      this.flowTile = pt;
      this.flow = this.level.distanceMap(tileX(p), tileY(p), (f) => !isSolid(f) || f === F.DOOR || f === F.DEEP_WATER, 40);
    }
  }

  /** Everything else on the level. Run once a step for each level with players on it. */
  tickFloor(dt: number): void {
    if (this.level.finale) tickFinale(this, dt);
    for (const m of [...this.level.monsters]) {
      if (!m.alive() || m.avatarOf) continue;
      const g = this.world.viewFor(this, m);
      this.world.run(g, () => {
      g.tickStatuses(m, dt);
      if (m.alive()) updateMonster(g, m, dt, g.arrivalTimer > 0);
      }, m);
    }

    this.updateProjectiles(dt);
    updateMagic(this, dt);
    for (const g of [...this.floor.games]) this.world.run(g, () => playerMagic(g));
    updateSpecial(this, dt);
    updateTraps(this, dt);
    tickPieces(this, dt);
    tickWeather(this);
    tickArrivals(this, dt);
    tickShops(this);
    talkTick(this, dt);
    for (const e of this.effects) e.t += dt;
    this.effects = this.effects.filter((e) => e.t < e.dur);
  }

  /** What comes after the level has moved. */
  tickAfter(dt: number): void {
    const p = this.player;
    if (this.world.shared) {
      // Health can be lost in ways that don't go through damagePlayer, when others do it.
      if (p.hp <= 0 && !this.over) { p.hp = 1; this.damagePlayer(1, "another player", true); }
      tickSocial(this, dt);
    }
    tickWaypoint(this, dt);
    if (this.teleportTimer > 0) {
      this.teleportTimer -= dt;
      if (this.teleportTimer <= 0) this.teleportPlayer();
    }

    if (this.floor.host() === this) {
      this.floor.wanderT -= dt;
      if (this.floor.wanderT <= 0) {
        // With more players on the floor they come sooner, but not into a level that is full already.
        this.floor.wanderT = (100 + random2(120)) / crowdFor(this.floor.games.length);
        if (this.level.monsters.length < CROWD_CAP) this.spawnWanderer();
      }
    }
    this.evokerRecharge += dt;
    if (this.evokerRecharge > 60) {
      this.evokerRecharge = 0;
      for (const it of p.inventory) if (it.cls === "misc" && (it.charges ?? 0) < 3) it.charges = (it.charges ?? 0) + 1;
    }

    // Resting
    if (this.timeScale > 1 && !this.exploreFast && (this.visibleHostiles().length > 0 || (p.hp >= p.maxHp && p.mp >= p.maxMp))) {
      if (this.visibleHostiles().length) this.msg("You stop resting: a monster comes into view.", "yellow");
      else this.msg("You feel rested.", "lightgrey");
      this.timeScale = 1;
    }
  }

  /** Poison wears off a little every turn, but only hurts in every other one, beginning with the first. */
  private poisonBites(a: Player | Monster, over: boolean): boolean {
    const rest = a.marks.get("poison_rest") ?? 0;
    a.marks.set("poison_rest", over || rest ? 0 : 1);
    return !rest;
  }

  /** Once per Crawl turn: regeneration, poison. */
  private playerTurn(): void {
    const p = this.player;
    p.turns++;
    const poison = p.status.get("poison") ?? 0;
    if (poison > 0 && !(p.god === "Cheibriados" && random2(2) === 0)) {
      const dmg = Math.max(1, Math.floor(poison / 8));
      p.status.set("poison", Math.max(0, poison - dmg));
      if (this.poisonBites(p, poison <= dmg)) this.damagePlayer(dmg, "poison", true);
    }
    if (!hasStatus(p, "berserk") && poison <= 0 && this.time >= (p.marks.get("no_heal_until") ?? 0)) {
      let rr = Math.floor(p.maxHp / 3);
      if (rr > 20) rr = 20 + Math.floor((rr - 20) / 2);
      rr += 20;
      if (p.hasJewel("AMU_REGENERATION") || p.artProp("REGEN") > 0) rr += 100;
      if (p.equip.body?.sub === "ARM_TROLL_LEATHER_ARMOUR") rr += 60;
      if (p.species.id === "SP_DEEP_ELF" || p.species.id === "SP_MUMMY") rr = Math.floor(rr * 0.75);
      rr = mutRegen(this, rr);
      if (hasStatus(p, "trogs_hand")) rr += 300;
      rr *= formRegenMult(p);
      if (hasStatus(p, "hydrated")) rr *= HYDRATED_REGEN;
      if (this.sitting?.phase === "sit") rr *= SIT_REGEN;
      p.regenHp += rr;
      while (p.regenHp >= 100) {
        p.regenHp -= 100;
        if (p.hp < p.maxHp) p.hp++;
      }
    }
    let mr = 7 + Math.floor(p.maxMp / 2);
    if (p.hasJewel("AMU_MANA_REGENERATION")) mr += 40;
    mr = mutMPRegen(p, mr);
    if (hasStatus(p, "hydrated")) mr *= HYDRATED_REGEN;
    if (this.sitting?.phase === "sit") mr *= SIT_REGEN;
    p.regenMp += mr;
    while (p.regenMp >= 100) {
      p.regenMp -= 100;
      if (p.mp < p.maxMp) p.mp++;
    }
    if (p.drainedHp > 0 && oneChanceIn(10)) {
      p.drainedHp--;
      p.recalc();
    }
    p.exercise("stealth", 0.05);
    religionTurn(this);
    mutTurn(this);
    gearTurn(this);
  }

  /** When you last saw an enemy, for Measured Pace. */
  private foeSeenAt = 0;

  /** Measured Pace: with no enemy in sight for 5 seconds, stacks build over 20 seconds up to 40, each 1% faster on your feet. Seeing one ends it. */
  measurePace(): void {
    const p = this.player;
    if (this.time < this.foeSeenAt || this.level.monsters.some((m) => this.seen.has(m.uid) && hostileTo(p, m) && m.alive() && !m.isFirewood())) this.foeSeenAt = this.time;
    const stacks = Math.max(0, Math.min(PACE_STACKS, Math.ceil(((this.time - this.foeSeenAt - PACE_AFTER) * PACE_STACKS) / PACE_BUILD)));
    if (stacks > 0) p.status.set("measured_pace", stacks);
    else p.status.delete("measured_pace");
  }

  tickStatuses(a: Actor, dt: number): void {
    for (const [k, v] of a.status) {
      // Not durations: poison's strength, and how many stacks of pace.
      if (k === "poison" || k === "measured_pace") continue;
      const nv = v - (a.isPlayer ? dt * mutStatusRate(this.player, k) : dt);
      if (nv <= 0) {
        a.status.delete(k);
        if (a.isPlayer) this.statusExpired(k);
        else monsterStatusExpired(this, a as Monster, k);
        if (!a.isPlayer && k === "charmed" && a.alive()) {
          (a as Monster).team = "hostile";
          a.lord = undefined;
          this.msg(`${cap(a.name(true))} is no longer charmed.`, "yellow");
        }
      } else a.status.set(k, nv);
    }
    if (!a.isPlayer) {
      const m = a as Monster;
      const poison = m.status.get("poison") ?? 0;
      if (poison > 0) {
        const wait = (m.marks.get("poison_t") ?? 0) + dt;
        m.marks.set("poison_t", wait >= TURN_SECONDS ? wait - TURN_SECONDS : wait);
        if (wait >= TURN_SECONDS) {
          const dmg = Math.max(1, Math.floor(poison / 12)), by = m.poisoner, owner = this.world.gameOf(by);
          if (poison > dmg * 2) m.status.set("poison", poison - dmg * 2);
          else { m.status.delete("poison"); m.poisoner = undefined; }
          if (this.poisonBites(m, poison <= dmg * 2)) this.damageMonster(m, dmg, by?.alive() && (!owner || owner.level === this.level) ? by : null, "poison");
          if (!m.alive()) return;
        }
      }
      if (m.summonedFor > 0) {
        m.summonedFor -= dt;
        if (m.summonedFor <= 0) {
          if (this.seen.has(m.uid)) this.msg(`${cap(m.name(true))} disappears in a puff of smoke.`, "darkgrey");
          this.effectBurst(m.px, m.py, 0xa0a0a0, 0.6, "smoke");
          this.removeMonster(m);
        }
      }
    }
  }

  private statusExpired(k: string): void {
    const p = this.player;
    const msgs: Record<string, string> = {
      afterlife: "You are fully among the living again: you slow down and can be seen.", hasted: "You feel yourself slow down.", might: "You feel a little less mighty now.",
      berserk: "You are no longer berserk.", invisible: "You flicker back into view.",
      confused: "You feel less confused.", slowed: "You feel yourself speed up.",
      brilliance: "You feel a little less clever now.", agility: "You feel a little less agile now.",
      resistance: "Your resistance to elements expires.", flying: "You float gracefully downwards.",
      ozocubu: "Your icy armour evaporates.", swift: "You feel sluggish.", paralysed: "You can move again.",
      lignified: "You feel limber again.", corroded: "Your equipment is no longer corroded.",
      heroism: "You feel like a meek peon again.", finesse: "Your hands slow down.", divine_shield: "Your divine shield fades away.",
      divine_vigour: "Your divine vigour fades away.", channel_energy: "You feel less in touch with the magic.", black_torch: "The black torch gutters out.",
      slaughter: "You are no longer a vessel of slaughter.", time_step: "You return to the flow of time.", serpents_lash: "Your supernatural speed fades.",
      heavenly_storm: "The heavenly storm settles.", shackles: "Yredelemnul's grip relaxes.", sanctuary: "The sanctuary fades.", slimify: "Your hands are no longer slimy.",
    };
    if (msgs[k]) this.msg(msgs[k], "lightgrey");
    // Swiftness leaves you sluggish for a while.
    if (k === "swift" && !p.marks.get("no_sluggish")) addStatus(p, "slowed", TURN_SECONDS * 4);
    if (k === "divine_vigour") p.recalc();
    if (k === "form_bat_swarm") { p.recalc(); this.msg("You gather yourself back into one body.", "lightgrey"); }
    // The Vessel of Slaughter ends in Makhleb's Crucible of Flesh.
    if (k === "slaughter" && p.god === "Makhleb") enterCrucible(this);
    if (k === "heavenly_storm") p.marks.delete("storm_slay");
    if (k === "berserk") {
      addStatus(p, "exhausted", 12);
      addStatus(p, "slowed", 6);
      p.recalc();
    }
  }

  // ---------------------------------------------------------------------
  // Visibility
  // ---------------------------------------------------------------------

  canSee(m: Monster): boolean {
    if (!m.alive()) return false;
    const p = this.player;
    if (hasStatus(m, "invisible") && !p.seeInvisible()) return false;
    return this.level.los(tileX(p), tileY(p), m.tx, m.ty, 7.6 + mutVision(p));
  }

  updateVisibility(): void {
    const p = this.player;
    const l = this.level;
    const px = tileX(p), py = tileY(p);
    let fresh = 0;
    const r = 7.6 + mutVision(p), ri = Math.ceil(r);
    for (let y = py - ri; y <= py + ri; y++) for (let x = px - ri; x <= px + ri; x++) {
      if (!l.inBounds(x, y)) continue;
      const i = l.idx(x, y);
      if (l.explored[i]) continue;
      if (l.los(px, py, x, y, r)) { l.explored[i] = 1; fresh++; }
    }
    if (fresh) { religionOnExplore(this, fresh); mutOnExplore(this, fresh); }
    this.seen.clear();
    for (const m of l.monsters) {
      if (this.canSee(m)) {
        this.seen.add(m.uid);
        if (!this.announced.has(m.uid) && !friendly(p, m)) {
          this.announced.add(m.uid);
          const wield = m.inv.weapon ? `, wielding ${itemName(m.inv.weapon, { article: true })}` : "";
          const harmless = m.isFirewood() || isKeeper(m) || isMerc(m);
          this.msg(`${cap(m.name(false))} comes into view${wield}.`, harmless ? "darkgrey" : m.def.unique ? "lightred" : "white");
          mutOnNewMonster(this, m);
          if (this.timeScale > 1 && !harmless) this.timeScale = 1;
        }
      }
    }
  }

  visibleHostiles(): Monster[] {
    return this.level.monsters.filter((m) => this.seen.has(m.uid) && hostileTo(this.player, m) && (m.state !== "asleep" || !!m.avatarOf) && !m.isFirewood());
  }

  // ---------------------------------------------------------------------
  // Player movement
  // ---------------------------------------------------------------------

  playerSpeedTiles(): number {
    const p = this.player;
    let s = 1 / TURN_SECONDS;
    if (hasStatus(p, "hasted") || hasStatus(p, "berserk")) s *= 1.5;
    if (hasStatus(p, "swift")) s *= 1.35;
    if (hasStatus(p, "slowed")) s *= 0.66;
    // Winding up a spell or loosing a ranged attack slows you to 75% while it lasts.
    if (this.casting || hasStatus(p, "shooting")) s *= 0.75;
    for (const it of Object.values(p.equip)) if (it?.brand === "SPARM_PONDEROUSNESS") s *= 0.9;
    s *= formMoveMult(p);
    s *= 1 + (p.status.get("measured_pace") ?? 0) / 100;
    const f = this.level.get(tileX(p), tileY(p));
    const water = (f === F.SHALLOW_WATER || f === F.DEEP_WATER) && !this.playerFlies();
    p.marks.set("in_water", water ? 1 : 0);
    if (f === F.SHALLOW_WATER && water && !["SP_MERFOLK", "SP_OCTOPODE"].includes(p.species.id)) s *= 0.75;
    s *= mutMoveSpeed(p, water);
    return s * godSpeedMult(p);
  }

  playerFlies(): boolean {
    const p = this.player;
    return hasStatus(p, "flying") || mutFlies(p) || formFlies(p) || p.hasJewel("RING_FLIGHT") || p.hasEgo("SPARM_FLYING") || p.artProp("FLY") > 0;
  }

  playerBlockedBy(f: F): boolean {
    if (f === F.DEEP_WATER) return !(this.playerFlies() || ["SP_MERFOLK", "SP_OCTOPODE"].includes(this.player.species.id) || this.player.worships("Beogh", 5));
    if (f === F.LAVA) return !this.playerFlies();
    return isSolid(f);
  }

  /**
   * Push the player's collision circle out of hostile monsters and then out
   * of blocking tiles. Walls are resolved last so they always win, which
   * guarantees the player never ends up overlapping a wall (and stuck).
   */
  resolvePlayerCollision(): void {
    const p = this.player;
    const l = this.level;
    const r = PLAYER_RADIUS;
    for (const m of l.monsters) {
      if (friendly(p, m) || !m.alive()) continue;
      // Plants fill their tile, as far as that leaves room to pass between two that stand corner to corner.
      const mr = m.rooted() ? 0.69 - r : 0.22 + 0.15 * Math.min(1.4, m.sizeScale());
      const dx = p.px - m.px, dy = p.py - m.py;
      const d = Math.hypot(dx, dy);
      const minD = r + mr;
      if (d < minD && d > 0.0001) {
        p.px += (dx / d) * (minD - d);
        p.py += (dy / d) * (minD - d);
      }
    }
    // If the centre itself is inside a blocking tile, snap to the nearest open tile.
    if (this.playerBlockedBy(l.get(Math.floor(p.px), Math.floor(p.py)))) {
      const s = this.nearestOpenTile(Math.floor(p.px), Math.floor(p.py));
      if (s) { p.px = s[0] + 0.5; p.py = s[1] + 0.5; }
      return;
    }
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const tx0 = Math.floor(p.px), ty0 = Math.floor(p.py);
      for (let ty = ty0 - 1; ty <= ty0 + 1; ty++) for (let tx = tx0 - 1; tx <= tx0 + 1; tx++) {
        if (!this.playerBlockedBy(l.get(tx, ty))) continue;
        const cx = Math.max(tx, Math.min(p.px, tx + 1));
        const cy = Math.max(ty, Math.min(p.py, ty + 1));
        const dx = p.px - cx, dy = p.py - cy;
        const d = Math.hypot(dx, dy);
        if (d >= r || d < 1e-6) continue;
        p.px += (dx / d) * (r - d);
        p.py += (dy / d) * (r - d);
        moved = true;
      }
      if (!moved) break;
    }
  }

  private nearestOpenTile(x: number, y: number): [number, number] | undefined {
    for (let d = 1; d <= 6; d++) {
      for (let oy = -d; oy <= d; oy++) for (let ox = -d; ox <= d; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== d) continue;
        if (!this.playerBlockedBy(this.level.get(x + ox, y + oy))) return [x + ox, y + oy];
      }
    }
    return undefined;
  }

  /** Move the player by an input vector (tile units/sec direction, already normalised). */
  movePlayer(vx: number, vy: number, dt: number): void {
    const p = this.player;
    if (this.sitting) { if (vx || vy) standUp(this); return; }
    if (hasStatus(p, "paralysed") || hasStatus(p, "lignified") || hasStatus(p, "netted")
      || hasStatus(p, "immotile") || hasStatus(p, "entangled") || hasStatus(p, "bound") || hasStatus(p, "passwall") || hasStatus(p, "fortress_lock")) return;
    let ix = vx, iy = vy;
    if (hasStatus(p, "confused") && rand() < 0.5) {
      const a = Math.atan2(iy, ix) + (rand() - 0.5) * 2.5;
      const len = Math.hypot(ix, iy);
      ix = Math.cos(a) * len;
      iy = Math.sin(a) * len;
    }
    this.walk(ix, iy, dt);
  }

  /** Go that way, wherever you meant to go. */
  walk(ix: number, iy: number, dt: number): void {
    const p = this.player;
    const speed = this.playerSpeedTiles() * rampageFactor(this, ix, iy) * dt * this.timeScale;
    const l = this.level;
    // Bump-to-open: a closed door just ahead in the movement direction opens.
    if (ix !== 0 || iy !== 0) {
      const ahead = PLAYER_RADIUS + 0.08;
      const tx = Math.floor(p.px + ix * ahead), ty = Math.floor(p.py + iy * ahead);
      const f = l.get(tx, ty);
      if (f === F.DOOR || f === F.RUNED_DOOR) this.openDoor(tx, ty);
    }
    // Sub-step so fast movement can't tunnel through corners.
    const steps = Math.max(1, Math.ceil(speed / 0.1));
    for (let i = 0; i < steps; i++) {
      p.px += (ix * speed) / steps;
      p.py += (iy * speed) / steps;
      this.resolvePlayerCollision();
    }
    if (ix === 0 && iy === 0) this.resolvePlayerCollision();
    if (ix !== 0 || iy !== 0) {
      if (p.equip.body) p.exercise("armour", 0.002);
      this.autoPickup();
    }
    this.stepped();
  }

  /** What happens on entering a new cell. */
  protected stepped(): void {
    const p = this.player, l = this.level, cell = l.idx(tileX(p), tileY(p));
    if (cell !== this.lastTrapCell) {
      if (this.lastTrapCell >= 0) religionOnStep(this, this.lastTrapCell % l.w, Math.floor(this.lastTrapCell / l.w), tileX(p), tileY(p));
      this.lastTrapCell = cell;
      if (l.traps.has(cell)) triggerTrap(this, p, tileX(p), tileY(p));
    }
  }

  openDoor(x: number, y: number): void {
    const f = this.level.get(x, y);
    if (f !== F.DOOR && f !== F.RUNED_DOOR) return;
    setDoorway(this.level, x, y, true);
    this.sfx({ k: "door", open: true, x, y });
    this.msg(f === F.RUNED_DOOR ? "You open the runed door." : "You open the door.", "lightgrey");
    this.noise(x, y, 4);
    this.hooks.featChanged?.();
  }

  closeDoorNear(): boolean {
    const p = this.player;
    const px = tileX(p), py = tileY(p);
    let best: [number, number] | undefined;
    let bestD = 9;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const x = px + ox, y = py + oy;
      if (this.level.get(x, y) !== F.OPEN_DOOR || this.level.monsterAt(x, y)) continue;
      const d = Math.abs(ox - this.aimX) + Math.abs(oy - this.aimY);
      if (d < bestD) { bestD = d; best = [x, y]; }
    }
    if (!best) return false;
    const gate = doorwayAt(this.level, best[0], best[1]).cells;
    if (gate.some(([a, b]) => this.level.itemsAt(a, b).length || this.level.monsterAt(a, b) || (a === px && b === py))) {
      this.msg("There's something blocking the doorway.", "darkgrey");
      return true;
    }
    setDoorway(this.level, best[0], best[1], false);
    this.sfx({ k: "door", open: false, x: best[0], y: best[1] });
    this.msg("You close the door.", "lightgrey");
    this.hooks.featChanged?.();
    return true;
  }

  /** Crawl's default autopickup classes (plus missiles you already carry), but nothing you dropped or with a negative enchantment. */
  wouldAutoPickup(it: Item): boolean {
    if (this.bot) return this.bot.wants(it);
    if (it.dropped || it.plus < 0 || this.hasAlready(it)) return false;
    return ["gold", "potion", "scroll", "wand", "jewellery", "book", "rune", "gem", "orb", "misc", "talisman", "key"].includes(it.cls)
      || (it.cls === "missile" && this.player.inventory.some((i) => i.cls === "missile" && i.sub === it.sub));
  }

  /** Runes and gems come back in public worlds, but one of each is enough. */
  private hasAlready(it: Item): boolean {
    const p = this.player;
    return this.world.shared && (it.cls === "rune" && p.runes.includes(it.sub) || it.cls === "gem" && p.gems.includes(it.sub) || it.cls === "orb" && p.hasOrb);
  }

  autoPickup(): void {
    const p = this.player;
    const x = tileX(p), y = tileY(p);
    const here = this.level.itemsAt(x, y);
    for (const fi of here) {
      if (!this.wouldAutoPickup(fi.item)) continue;
      this.pickUpFloorItem(fi);
    }
  }

  pickUpFloorItem(fi: { item: Item; x: number; y: number }): boolean {
    const p = this.player;
    const it = fi.item;
    if (this.hasAlready(it)) { this.msg(`You already have ${itemName(it, { article: true }).replace(/^an? /, "the ")}.`, "darkgrey"); return false; }
    if (it.cls === "orb") {
      this.msg("You pick up the Orb of Zot! Now escape to the surface!", "yellow");
      this.flash(0xffd700);
      this.sfx({ k: "orbTaken", x: p.px, y: p.py });
      talkOrb(this);
      this.unrestT = 7 + random2(5);
    }
    const snapshot = { ...it }, dropped = it.dropped;
    delete it.dropped;
    if (!p.addItem(it)) {
      if (dropped) it.dropped = true;
      this.msg("You can't carry that many items.", "lightred");
      return false;
    }
    this.level.items = this.level.items.filter((f) => f !== fi);
    this.sfx({ k: "pickup", item: it });
    this.hooks.pickedUp?.(snapshot);
    // In co-op the whole group has it.
    if ((it.cls === "rune" || it.cls === "gem") && this.world.rules?.mode === "coop") for (const o of this.world.games) {
      if (o === this || o.hasAlready(it)) continue;
      o.player.addItem({ ...it });
      o.msg(`${p.playerName} found the ${itemName(it)}!`, "lightmagenta");
    }
    // Bots leave gold to the people, and find some of their own meanwhile.
    if (it.cls === "gold" && !this.bot && this.world.rules?.mode === "coop") for (const o of this.world.games) if (o.bot) o.player.gold += Math.ceil(it.quantity / 2);
    if (it.cls === "gold") this.msg(`You pick up ${it.quantity} gold pieces (${p.gold} total).`, "yellow");
    else if (it.cls === "rune") { this.msg(`You pick up the ${it.sub} rune of Zot! (${p.runes.length} runes)`, "lightmagenta"); this.flash(0xff60ff); }
    else if (it.cls === "gem") this.msg(`You pick up the ${it.sub} gem.`, "lightcyan");
    else if (it.cls !== "orb") {
      const inv = p.inventory.find((i) => i === it || (i.cls === it.cls && i.sub === it.sub && i.quantity > it.quantity)) ?? it;
      this.msg(`${p.letterOf(inv)} - ${itemName(inv)}`, "lightgrey");
    }
    return true;
  }

  /** Mercenaries you have hired, with you on this floor. */
  hired(): Hired[] { return hiredOf(this); }

  pickUp(): void {
    const p = this.player;
    const here = this.level.itemsAt(tileX(p), tileY(p));
    if (!here.length) {
      this.msg("There are no items here.", "darkgrey");
      return;
    }
    for (const fi of here) this.pickUpFloorItem(fi);
  }

  // ---------------------------------------------------------------------
  // Interaction & stairs
  // ---------------------------------------------------------------------

  interact(): void {
    const p = this.player;
    const x = tileX(p), y = tileY(p);
    const f = this.level.get(x, y);
    if (f === F.STAIRS_DOWN || f === F.STAIRS_UP || f === F.EXIT_DUNGEON || f === F.BRANCH_DOWN || f === F.BRANCH_UP || trapAt(this.level, x, y)?.type === "shaft") {
      this.useStairs();
      return;
    }
    // Somebody for hire before what lies about: that has a key of its own.
    const merc = this.bot ? undefined : mercInReach(this);
    if (merc) { offerMerc(this, merc); return; }
    if (this.level.itemsAt(x, y).length) {
      this.pickUp();
      return;
    }
    const chest = chestInReach(this);
    if (chest) { this.openChest(chest); return; }
    if (f === F.ALTAR) { this.kneelAt(x, y); return; }
    const shop = shopInReach(this);
    if (shop?.open) { this.enterShop(shop.x, shop.y); return; }
    if (shop) { this.msg("This shop is closed.", "darkgrey"); return; }
    // look at adjacent features in front
    const fx = Math.floor(p.px + this.aimX * 0.9), fy = Math.floor(p.py + this.aimY * 0.9);
    const ff = this.level.get(fx, fy);
    if (ff === F.ALTAR) { this.kneelAt(fx, fy); return; }
    if (ff === F.DOOR || ff === F.RUNED_DOOR) { this.openDoor(fx, fy); return; }
    const lock = lockInReach(this);
    if (lock) { unlockDoor(this, lock[0], lock[1]); return; }
    if (ff === F.OPEN_DOOR) { this.closeDoorNear(); return; }
    const lever = leverInReach(this);
    if (lever) { pullLever(this, lever[0], lever[1]); return; }
    const piece = pieceInReach(this);
    if (piece) { usePiece(this, piece); return; }
    const gate = waypointNear(this);
    if (gate) { touchWaypoint(this, gate[0], gate[1]); return; }
    const well = fountainNear(this);
    if (well) { drinkFountain(this, well[0], well[1]); return; }
    if (ff === F.STATUE || ff === F.GRATE) {
      this.msg(`You see ${featProps(ff).name.replace(/^(?!an? )/, "a ")}.`, "lightgrey");
      return;
    }
    this.msg("There is nothing here to interact with.", "darkgrey");
  }

  openChest(c: Chest): void {
    if (!this.canAct() || this.player.attackCooldown > 0) return;
    this.player.attackCooldown = TURN_SECONDS;
    this.actSerial++;
    openChest(this, c);
  }

  kneelAt(x: number, y: number): void {
    const god = altarGod(this.level, x, y);
    if (!god) { this.msg("This altar is dedicated to no god.", "darkgrey"); return; }
    if (this.hooks.openAltar) this.hooks.openAltar(god);
    else this.msg(`You kneel at the altar of ${god}.`, "lightgrey");
  }

  /** The shop on (x, y), stocked the first time it's visited. */
  shopAt(x: number, y: number): Shop | undefined {
    const l = this.level;
    if (l.get(x, y) !== F.SHOP) return undefined;
    const i = l.idx(x, y);
    let s = l.shops.get(i);
    if (!s) {
      s = generateShop(this, x, y, l.shopSpecs.get(i));
      l.shops.set(i, s);
    }
    return s;
  }

  enterShop(x: number, y: number): void {
    const s = this.shopAt(x, y);
    if (!s) return;
    const m = this.level.monsterAt(x, y);
    if (this.visibleHostiles().length) { this.msg("Nobody sells you anything with monsters around!", "lightred"); if (m) shopTalk(this, m, "shopDanger"); return; }
    this.msg(`Welcome to ${s.name}!`, "yellow");
    if (m) shopTalk(this, m, "shopBrowse");
    this.hooks.openShop?.(s);
  }

  /** Buy shop.stock[index]; returns a message for failures. */
  buyFromShop(shop: Shop, index: number): boolean {
    const p = this.player;
    const it = shop.stock[index], m = this.level.monsterAt(shop.x, shop.y);
    if (!it) return false;
    if (this.level.get(shop.x, shop.y) !== F.SHOP) { this.msg("The shop is closed.", "lightred"); return false; }
    const price = itemPrice(it, shop);
    if (p.gold < price) { this.msg(`You can't afford that! (${price} gold, you have ${p.gold})`, "lightred"); if (m) shopTalk(this, m, "shopPoor"); return false; }
    const name = shopItemName(it, shop);
    if (!p.addItem(it)) { this.msg("You can't carry that many items.", "lightred"); return false; }
    p.gold -= price;
    shop.stock.splice(index, 1);
    if (shopIdentifies(shop.type)) ID.identify(it);
    this.sfx({ k: "pickup", item: it });
    this.msg(`You buy ${name} for ${price} gold. (${p.letterOf(it)})`, "yellow");
    if (m) shopTalk(this, m, "shopBought");
    return true;
  }

  useStairs(): void {
    const p = this.player;
    const x = tileX(p), y = tileY(p);
    const s = this.level.stairs.find((st) => st.x === x && st.y === y);
    const shaft = trapAt(this.level, x, y);
    if (!s && shaft?.type === "shaft") {
      if (hasStatus(p, "paralysed")) return;
      if (this.playerFlies()) { this.msg("You can't fall through a shaft while flying.", "darkgrey"); return; }
      this.msg("You fall through a shaft!", "yellow");
      this.level.traps.delete(this.level.idx(x, y));
      this.level.set(x, y, F.FLOOR);
      this.sfx({ k: "stairs" });
      this.enterLevel(this.level.branch, Math.min(DATA.branches[this.level.branch]?.depth ?? this.level.depth + 1, this.level.depth + 1), { kind: "shaft" });
      return;
    }
    if (!s) {
      this.msg("You can't go up or down here.", "darkgrey");
      return;
    }
    if (hasStatus(p, "paralysed")) return;
    if (s.feat === F.EXIT_DUNGEON) {
      if (this.world.shared && !p.hasOrb) { this.msg("You won't leave without the Orb of Zot. (P opens the party screen, where you can leave the game.)", "lightgrey"); return; }
      if (p.hasOrb) {
        beginFinale(this);
      } else {
        this.over = "escaped";
        this.msg("You leave the dungeon without the Orb.", "lightgrey");
      }
      return;
    }
    if (!s.destBranch || !s.destDepth) return;
    if (s.feat === F.BRANCH_DOWN) {
      const plan = this.plan.get(s.destBranch);
      if (plan && p.runes.length < plan.runesToEnter) {
        this.msg(`You need at least ${plan.runesToEnter} runes to enter ${DATA.branches[s.destBranch]?.longName}. You have ${p.runes.length}.`, "lightred");
        return;
      }
      if (s.destBranch === "BRANCH_ABYSS") { enterAbyss(this, "You step into the gate."); return; }
      const toll = plan?.portal?.toll;
      if (toll) {
        if (p.gold < toll) { this.msg(`The portal demands a toll of ${toll} gold. You have ${p.gold}.`, "lightred"); return; }
        p.gold -= toll;
        plan.portal!.toll = 0;
        this.msg(`You pay the portal's toll of ${toll} gold.`, "yellow");
      }
      this.enterLevel(s.destBranch, 1, { kind: "branchDown", chased: true });
    } else if (s.feat === F.BRANCH_UP) {
      // Exits lead back to wherever the branch was entered from (portals, the Abyss).
      const here = this.plan.get(this.level.branch);
      this.enterLevel(here?.parent ?? s.destBranch, here?.parent ? here.entryDepth : s.destDepth, { kind: "branchUp", from: this.level.branch, chased: true });
    } else if (s.feat === F.STAIRS_DOWN) {
      this.enterLevel(s.destBranch, s.destDepth, { kind: "down", idx: s.idx, chased: true });
    } else {
      this.enterLevel(s.destBranch, s.destDepth, { kind: "up", idx: s.idx, chased: true });
    }
    this.sfx({ k: "stairs" });
  }

  stairsHere(): { label: string } | undefined {
    const p = this.player;
    const s = this.level.stairs.find((st) => st.x === tileX(p) && st.y === tileY(p));
    if (!s) return undefined;
    if (s.label) return { label: s.expires !== undefined && this.hardcore ? `${s.label} (closes in ${Math.ceil(s.expires)}s)` : s.label };
    if (s.feat === F.STAIRS_DOWN) return { label: `stairs down to ${placeName(s.destBranch!, s.destDepth!)}` };
    if (s.feat === F.STAIRS_UP) return { label: `${ladderUp(this.level, s.x, s.y) ? "ladder" : "stairs"} up to ${placeName(s.destBranch!, s.destDepth!)}` };
    if (s.feat === F.EXIT_DUNGEON && ladderUp(this.level, s.x, s.y)) return { label: "ladder out of the dungeon" };
    return { label: featProps(s.feat).name };
  }

  // ---------------------------------------------------------------------
  // Targeting
  // ---------------------------------------------------------------------

  updateAim(yaw: number): void {
    this.aimX = Math.sin(yaw) * -1;
    this.aimY = Math.cos(yaw) * -1;
    this.aimTarget = this.findTarget(9, 0.16);
  }

  /** Visible hostile monster closest to the crosshair direction. */
  findTarget(maxDist: number, slack: number, includeAllies = false): Monster | null {
    const p = this.player;
    let best: Monster | null = null;
    let bestScore = Infinity;
    for (const m of this.level.monsters) {
      if (!this.seen.has(m.uid) || (!includeAllies && (friendly(p, m) || isKeeper(m) || isMerc(m)))) continue;
      const dx = m.px - p.px, dy = m.py - p.py;
      const d = Math.hypot(dx, dy);
      if (d > maxDist || d < 0.01) continue;
      const along = (dx * this.aimX + dy * this.aimY) / d;
      if (along <= 0) continue;
      const ang = Math.acos(Math.min(1, along));
      const allowed = Math.atan2(m.rooted() ? 0.45 : 0.35 * Math.max(0.8, m.sizeScale()), d) + slack;
      if (ang > allowed) continue;
      // Harmless plants and fungi are only picked when nothing else is near the crosshair.
      const score = ang * 4 + d * 0.05 + (m.isFirewood() ? 5 : 0);
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  aimDirTo(t: Actor | null | undefined): [number, number] {
    const p = this.player;
    if (t) {
      const dx = t.px - p.px, dy = t.py - p.py;
      const d = Math.hypot(dx, dy) || 1;
      return [dx / d, dy / d];
    }
    return [this.aimX, this.aimY];
  }

  // ---------------------------------------------------------------------
  // Player attacks
  // ---------------------------------------------------------------------

  canAct(): boolean {
    const p = this.player;
    if (this.over || heldStill(this)) return false;
    if (hasStatus(p, "paralysed") || hasStatus(p, "time_step")) return false;
    if (this.sitting) { standUp(this); return false; }
    return true;
  }

  /** `sure`: even if it closes a shop (with others, whoever strikes has been asked on their side). */
  playerAttack(sure = false): void {
    const p = this.player;
    if (!this.canAct() || p.attackCooldown > 0) return;
    const w = p.equip.weapon, far = w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS", keeper = this.findTarget(far ? 9 : 1.75, far ? 0.16 : 0.55) ? undefined : keeperAhead(this, far ? 8 : 2);
    if (keeper) {
      if (!(this.world.shared ? sure : meansIt(this, keeper))) return;
      provoke(this, keeper);
      this.updateAim(p.yaw);
    }
    if (w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS") {
      this.playerShoot();
      return;
    }
    const reach = w?.cls === "weapon" && ["SK_POLEARMS"].includes(DATA.items.weapons[w.sub]?.skill ?? "") ? 2.75 : 1.75;
    p.attackCooldown = weaponDelaySeconds(p);
    const target = this.findTarget(reach, 0.55) ?? this.findTarget(reach, 1.2);
    const sunder = !!target && startSwing(this, w);
    this.actSerial++;
    this.hooks.swing?.("melee");
    const heavySkill = ["SK_AXES", "SK_MACES_FLAILS", "SK_POLEARMS", "SK_STAVES"].includes(DATA.items.weapons[w?.sub ?? ""]?.skill ?? "");
    this.sfx({ k: "swing", heavy: heavySkill, weapon: w });
    const axe = w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_AXES";
    // Scenery: whatever you strike at when nobody is in the way. An axe catches all of it on its way round.
    if (!target || axe) {
      for (const id of propsInReach(this, reach, axe)) {
        const pr = this.level.props!.get(id)!, d = Math.hypot(pr.x - p.px, pr.y - p.py) || 1;
        hitProp(this, id, (pr.x - p.px) / d, (pr.y - p.py) / d, "melee", p.attackCooldown > 1 ? 2 : 1);
      }
    }
    if (!target && struck(this, reach)) return;
    if (!target) {
      const chest = chestInReach(this);
      if (chest) openChest(this, chest);
      this.noise(tileX(p), tileY(p), 2);
      return;
    }
    endAfterlife(this);
    battleNoise(this);
    this.playerMeleeHit(target, false, { sunder });
    // Coglins strike with their off-hand weapon too.
    const off = p.equip.offhand;
    if (off?.cls === "weapon" && target.alive()) this.playerMeleeHit(target, false, { weapon: off });
    if (w?.cls === "weapon" && ["SK_AXES"].includes(DATA.items.weapons[w.sub]?.skill ?? "")) {
      // Axes cleave: hit other adjacent hostiles
      for (const m of this.level.monsters) {
        if (m === target || !m.alive() || isKeeper(m) || isMerc(m) || m.team === "player" && !rivals(p, m) || !this.seen.has(m.uid)) continue;
        if (Math.hypot(m.px - p.px, m.py - p.py) < (sunder ? 2.8 : 1.8)) this.playerMeleeHit(m, true, { sunder });
      }
    }
  }

  playerMeleeHit(target: Monster, cleave = false, opts: { forceHit?: boolean; noStab?: boolean; weapon?: Item; sunder?: boolean } = {}): void {
    const p = this.player;
    const w = opts.weapon ?? p.equip.weapon;
    const ws = p.weaponSkill();
    p.exercise(ws, 1);
    p.exercise("fighting", 0.6);
    const stab = !opts.noStab && (target.state === "asleep" || hasStatus(target, "paralysed") || (target.state === "wander" && target.team === "hostile") || deviousStab(p, target, w));
    if (stab) religionOnStab(this);
    const pre = beforePlayerMelee(this, target);
    const toHit = playerToHit(p, w) + (opts.sunder ? 10 : 0);
    const roll = random2(toHit);
    const tname = target.name(true);
    if (target.state === "asleep") target.state = "hunt";
    this.alertMonster(target);
    if (!stab && !opts.forceHit && !pre.forceHit && !testHit(roll, target.evasion(), false)) {
      this.msg(`You miss ${tname}.`, "lightgrey");
      talkOn(this, target, "missed");
      evade(this, target, target.px - p.px, target.py - p.py, true);
      this.noise(tileX(p), tileY(p), 4);
      return;
    }
    let { dmg } = playerMeleeDamage(p, target, w, stab);
    if (pre.slay) dmg += random2(1 + pre.slay);
    if (opts.sunder) dmg *= 3;
    if (cleave) dmg = Math.floor((dmg * 3) / 4);
    dmg = Math.floor(dmg * mutMeleeMult(this, stab));
    if (pre.noDamage) {
      this.msg(`You touch ${tname}.`, "white");
      afterPlayerMelee(this, target, 0);
      return;
    }
    const extra = applyBrand(this, p, target, w?.brand ?? (w ? undefined : formBrand(p)), dmg) + meleeBonus(this, target, w);
    const total = dmg + extra;
    const verb = stab ? (ws === "short_blades" ? "puncture" : "strike") : (!w && formVerb(p, total)) || (total <= 0 ? "hit" : dmg > 15 ? "smash" : "hit");
    this.msg(`You ${verb} ${tname}${total <= 0 ? ", but do no damage." : total >= 12 ? "!!" : total >= 6 ? "!" : "."}${this.harmNote(target, total, p)}`, stab ? "lightgreen" : "white");
    if (w?.art?.bools.includes("vampiric")) p.hp = Math.min(p.maxHp, p.hp + Math.floor(total / 4));
    this.sfx({ k: "hit", target, dmg: total, blade: ["short_blades", "long_blades", "axes"].includes(ws), weapon: w, stab });
    this.damageMonster(target, total, p, "melee");
    if (target.alive()) formOnHit(this, target, total); else formOnKill(this);
    afterPlayerMelee(this, target, total);
    afterMeleeHit(this, target, w, stab);
    religionAfterMelee(this, target, total);
    mutAfterMelee(this, target);
    this.noise(tileX(p), tileY(p), 6);
  }

  playerShoot(): void {
    const p = this.player;
    const w = p.equip.weapon!;
    const wd = DATA.items.weapons[w.sub];
    p.attackCooldown = weaponDelaySeconds(p);
    addStatus(p, "shooting", p.attackCooldown);
    this.hooks.swing?.("shoot");
    this.sfx({ k: "throw", launcher: true, gun: isGun(w) });
    p.exercise("ranged_weapons", 1);
    p.exercise("fighting", 0.2);
    const target = this.aimTarget;
    if (target) endAfterlife(this);
    const [dx, dy] = this.aimDirTo(target);
    const sk = p.skill("ranged_weapons");
    const base = (wd?.dam ?? 6);
    const dmg = () => {
      let d = random2(base + 1);
      d = Math.floor((d * (2500 + random2(Math.floor(sk * 100) + 1))) / 2500);
      d += random2(1 + Math.max(0, w.plus + p.slaying()));
      return w.brand === "SPWPN_HEAVY" ? Math.floor(d * 9 / 5) : d;
    };
    const name = shotName(w.sub);
    const proj = fireGeneric(this, p, {
      dirX: dx, dirY: dy, name, colour: isGun(w) ? 0x4c4c54 : 0xd0c090, speed: 22, size: 0.06, flavour: "BEAM_MISSILE",
      toHit: 15 + Math.floor(p.dex() / 2) + sk + (wd?.hit ?? 0) + w.plus + p.slaying() + (p.hasEgo("SPARM_LIGHT") ? 5 : 0), ac: "normal", brand: w.brand, launcher: true,
      dice: { n: 1, s: 1 },
    });
    proj.power = dmg();
    this.actSerial++;
    afterPlayerRanged(this, target, (fx, fy, ox, oy) => {
      const c = fireGeneric(this, p, { ...proj, dirX: fx, dirY: fy, hits: new Set(), launcher: true });
      c.x = ox; c.y = oy; c.power = dmg(); c.toHit += 20 + (p.marks.get("bullseye_power") ?? 0) / 5;
    });
    this.noise(tileX(p), tileY(p), 3);
  }

  playerThrow(item: Item): void {
    const p = this.player;
    if (!this.canAct() || p.attackCooldown > 0) return;
    if (mutLevel(p, "MUT_NO_GRASPING")) { this.msg("You can't throw things without hands.", "lightred"); return; }
    const md = DATA.items.missiles[item.sub];
    const one = p.removeOne(item);
    if (item.quantity >= 1 && p.inventory.includes(item)) p.quiver = item.uid;
    else {
      const next = p.inventory.find((i) => i.cls === "missile" && i.sub === one.sub);
      p.quiver = next ? next.uid : null;
    }
    p.attackCooldown = (one.sub === "MI_LARGE_ROCK" ? 1.5 : 1.0) * TURN_SECONDS * ATTACK_TIME_MULT * Math.max(0.5, 1 - p.skill("throwing") / 30);
    addStatus(p, "shooting", p.attackCooldown);
    this.hooks.swing?.("throw");
    this.sfx({ k: "throw", launcher: false });
    p.exercise("throwing", 1);
    if (this.aimTarget) endAfterlife(this);
    const [dx, dy] = this.aimDirTo(this.aimTarget);
    const sk = p.skill("throwing"), slay = p.slaying() + (p.hasEgo("SPARM_HURLING") ? 4 : 0);
    const base = (md?.dam ?? 2) + (one.sub === "MI_JAVELIN" ? 0 : 2);
    const proj = fireGeneric(this, p, {
      dirX: dx, dirY: dy, name: itemName({ ...one, quantity: 1 }).replace(/^\+?\d+ /, ""), colour: 0xc0c0c0,
      speed: one.sub === "MI_LARGE_ROCK" ? 12 : 18, size: 0.07, flavour: "BEAM_MISSILE",
      toHit: 15 + Math.floor(p.dex() / 2) + sk + one.plus + slay + (p.hasEgo("SPARM_LIGHT") ? 5 : 0), ac: "normal", item: one, launcher: true, dice: { n: 1, s: 1 },
    });
    let d = random2(base + 1 + Math.floor(sk / 2));
    d = Math.floor((d * (2500 + random2(Math.floor(sk * 100) + 1))) / 2500);
    proj.power = d + random2(1 + Math.max(0, slay));
    proj.brand = one.brand;
  }

  fireQuiver(): void {
    const p = this.player;
    const w = p.equip.weapon;
    if (w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS") {
      this.playerAttack();
      return;
    }
    const q = p.quivered();
    if (!q) {
      const any = p.inventory.find((i) => i.cls === "missile");
      if (!any) {
        this.msg("You have nothing quivered. Select a missile in your inventory (I) to quiver it.", "darkgrey");
        return;
      }
      p.quiver = any.uid;
      this.playerThrow(any);
      return;
    }
    this.playerThrow(q);
  }

  /** Why the player can't cast this spell right now, if anything. */
  private castBlocked(id: string): string | undefined {
    const p = this.player;
    const sp = DATA.spells[id];
    if (hasStatus(p, "berserk")) return "You are too berserk!";
    if (hasStatus(p, "silenced")) return "You cannot cast spells while silenced!";
    if (p.hasFlag("nospell")) return "Something you are wearing keeps you from casting spells.";
    const shape = formCastBlock(p, sp.level);
    if (shape) return shape;
    if (p.hp <= spellHealthCost(p, sp.schools, mutSpellCost(p, sp.level))) return "Your armour would take more health for that spell than you have.";
    const banned = mutForbidsSchool(p, sp.schools);
    if (banned) return `You have sacrificed ${banned} magic.`;
    if (!payMagic(p, mutSpellCost(p, sp.level), true)) return mutLevel(p, "MUT_HP_CASTING") ? "You don't have enough health to cast that spell." : "You don't have enough magic to cast that spell.";
    return undefined;
  }

  /** Start casting: the spell goes off (and is paid for) once the casting time has passed. Said aloud it goes off at once, and the time passes afterwards. */
  castSpell(idx: number, spoken = false): void {
    const p = this.player;
    const id = p.spells[idx];
    if (!id) {
      this.msg("You don't have a spell in that slot.", "darkgrey");
      return;
    }
    if (!this.canAct() || this.casting || p.attackCooldown > 0) return;
    const blocked = this.castBlocked(id);
    if (blocked) { this.msg(blocked, "lightred"); return; }
    // A cast takes one Crawl turn (10 aut, adjusted for haste/slow); you move at 75% speed while casting.
    const dur = TURN_SECONDS * (CAST_TIME_MULT[id] ?? 1) * (hasStatus(p, "hasted") ? 2 / 3 : 1) * (hasStatus(p, "slowed") ? 1.5 : 1);
    p.attackCooldown = dur;
    const colour = flavourColour(DATA.spells[id].schools.join(",").toUpperCase());
    if (spoken) { this.finishCast(id, colour); return; }
    this.casting = { id, t: dur, dur, colour };
    this.actSerial++;
  }

  private updateCasting(dt: number): void {
    const c = this.casting;
    if (!c) return;
    if (this.over) { this.casting = null; return; }
    if (!this.canAct()) {
      this.casting = null;
      this.msg("Your spell is interrupted.", "lightred");
      return;
    }
    c.t -= dt;
    if (c.t > 1e-6) return;
    this.casting = null;
    // Things may have changed during the cast (silence, berserk, drained magic).
    const blocked = this.castBlocked(c.id);
    if (blocked) { this.msg(blocked, "lightred"); return; }
    this.finishCast(c.id, c.colour);
  }

  /** The casting time is over: roll for failure and release the spell at the current aim. */
  private finishCast(id: string, colour: number): void {
    const p = this.player;
    const sp = DATA.spells[id];
    const cost = mutSpellCost(p, sp.level);
    const fail = spellFailure(p, id);
    this.hooks.swing?.("cast", colour);
    if (random2(100) < fail) {
      if (!refunds(p, true)) payMagic(p, Math.max(1, Math.floor(sp.level / 2)));
      this.msg(`You miscast ${sp.name}.`, "lightred");
      this.sfx({ k: "miscast" });
      this.actSerial++;
      this.effectBurst(p.px + this.aimX * 0.6, p.py + this.aimY * 0.6, 0x804080, 0.4, "miscast");
      return;
    }
    const target = this.findTarget(sp.maxRange + 0.5, 0.2);
    const [dx, dy] = this.aimDirTo(target);
    const ok = castEffect({ g: this, caster: p, spell: sp, power: spellPower(p, id), target: target ?? undefined, dirX: dx, dirY: dy });
    this.actSerial++;
    if (ok) {
      const has = (...f: string[]) => f.some((s) => sp.flags.includes(s));
      // Aimed at an enemy, or a hex on all in sight. Whatever else does damage counts once it does.
      if (!has("helpful", "selfench", "aim_at_space", "obj") && (has("dir_or_target", "target") ? !!target : has("WL_check") && this.visibleHostiles().length > 0)) endAfterlife(this);
      afterPlayerCast(this, !sp.flags.includes("helpful") && !sp.flags.includes("selfench") && !sp.flags.includes("escape"));
      this.sfx({ k: "cast", caster: p, schools: sp.schools, spell: id });
      if (refunds(p, false)) this.msg("Your orb returns the magic you spent.", "lightblue");
      else { payMagic(p, cost); onSpendMagic(this, cost); }
      const blood = spellHealthCost(p, sp.schools, cost);
      if (blood) p.hp = Math.max(1, p.hp - blood);
      mutOnCast(this, sp.level, !sp.flags.includes("helpful") && !sp.flags.includes("selfench") && !sp.flags.includes("escape"), sp.schools);
      p.exercise("spellcasting", sp.level * 0.5);
      religionOnCast(this, id);
      for (const s of sp.schools) {
        const k = skillKey(s);
        if (k) p.exercise(k as Skill, sp.level);
      }
      this.noise(tileX(p), tileY(p), sp.noise ?? (sp.flags.includes("silent") ? 0 : 3));
    }
  }

  // ---------------------------------------------------------------------
  // Damage & death
  // ---------------------------------------------------------------------

  actorDistance(a: Actor, b: Actor): number {
    return Math.hypot(a.px - b.px, a.py - b.py);
  }

  willpowerResists(target: Actor, power: number): boolean {
    let will = target.willpower();
    if (will >= 5000) return true;
    if (target.team === "hostile" && this.player.hasEgo("SPARM_GUILE")) will = Math.max(0, will - 40 - this.player.skill("evocations") * 3);
    const adj = power > 30 ? 30 + Math.sqrt(power - 30) * 3 : power;
    const vuln = hasStatus(target, "vulnerable") ? 0.5 : 1;
    const chance = 100 + will * vuln - adj;
    return random2(100) + random2(101) < chance;
  }

  /** The view of the player an avatar stands for, and how `src` looks from there, if `t` is an avatar `src` may harm. */
  private victim(t: Actor, src: Actor | null, fn: (g: Game, src: Actor | undefined) => void): boolean {
    const g = t.avatarOf;
    if (!g) return false;
    const w = this.world;
    if (w.mayHarm(src ?? w.acting, g.player)) {
      const was = g.player.hp, name = g.player.playerName;
      w.run(g, () => fn(g, w.seenBy(g, src)), src ?? null);
      if (src === this.player && g.player.hp < was) this.msg(g.over ? `You kill ${name}!` : `You hurt ${name}. (${was - g.player.hp} damage)`, "white");
    }
    return true;
  }

  applyDamageFrom(src: Actor, target: Actor, raw: number, flavour: string, verb: string): void {
    if (this.victim(target, src, (g, s) => g.applyDamageFrom(s!, g.player, raw, flavour, verb))) return;
    const { dmg, note } = resistAdjust(target, flavour, raw);
    const sname = src.isPlayer ? "You" : cap(src.name(true));
    const tname = target.isPlayer ? "you" : target.name(true);
    const v = src.isPlayer ? verb.replace(/(ch|sh|ss|x)es$/, "$1").replace(/([^s])s$/, "$1") : verb;
    this.msg(`${sname} ${v} ${tname}${note === "resist" ? ", but it resists" : note === "immune" ? ", but it is unaffected" : ""}${dmg > 0 ? "!" : "."}${this.harmNote(target, dmg, src)}`, target.isPlayer ? "lightred" : "white");
    this.sideEffects(src, target, flavour);
    if (target.isPlayer) this.damagePlayer(dmg, src.isPlayer ? "self" : src.name(false));
    else this.damageMonster(target as Monster, dmg, src, flavour);
  }

  sideEffects(src: Actor, target: Actor, flavour: string): void {
    if (this.victim(target, src, (g, s) => g.sideEffects(s!, g.player, flavour))) return;
    if (!target.alive()) return;
    if (flavour === "BEAM_POISON" || flavour === "BEAM_POISON_ARROW") {
      if (target.resist("poison") <= 0) this.poison(target, 2 + random2(4), src);
    } else if (flavour === "BEAM_ACID") {
      if (target.resist("acid") <= 0 && oneChanceIn(2)) addStatus(target, "corroded", 10);
    } else if (flavour === "BEAM_NEG" && target.isPlayer && target.resist("neg") <= 0) {
      this.drainPlayer(1 + random2(3));
    } else if (flavour === "BEAM_STICKY_FLAME") {
      setAlight(target, src, 3);
    } else if (flavour === "BEAM_COLD" && target.isPlayer && mutLevel(this.player, "MUT_COLD_BLOODED") && target.resist("cold") <= 0 && oneChanceIn(3)) {
      addStatus(target, "slowed", TURN_SECONDS * 2);
      this.msg("The cold slows your cold-blooded body.", "lightblue");
    }
  }

  poison(target: Actor, amount: number, src: Actor | null): void {
    if (this.victim(target, src, (g, s) => g.poison(g.player, amount, s ?? null))) return;
    if (target.resist("poison") > 0) return;
    const cur = target.status.get("poison") ?? 0;
    target.status.set("poison", cur + amount * 4);
    if (!target.isPlayer && src) (target as Monster).poisoner = src;
    if (target.isPlayer) this.msg("You are poisoned!", "lightgreen");
    else if (this.seen.has(target.uid)) this.msg(`${cap(target.name(true))} looks ${cur > 0 ? "even sicker" : "sick"}.`, "lightgreen");
  }

  drainPlayer(n: number): void {
    const p = this.player;
    p.drainedHp += n;
    p.recalc();
    this.msg("You feel drained.", "magenta");
  }

  /** Damage after lignification and harm, before guardian spirit. */
  private hardened(dmg: number): number {
    return Math.round((hasStatus(this.player, "lignified") ? Math.floor(dmg / 2) : dmg) * takenFactor(this.player));
  }

  /** Damage the player would actually take after lignification / guardian spirit (no side effects). */
  effectivePlayerDamage(dmg: number): number {
    const p = this.player;
    if (dmg <= 0) return 0;
    dmg = this.hardened(dmg);
    if ((p.hasJewel("AMU_GUARDIAN_SPIRIT") || p.hasEgo("SPARM_SPIRIT_SHIELD")) && p.mp > 0) dmg -= Math.min(p.mp, Math.floor(dmg / 2));
    return dmg;
  }

  /** " (N damage)" suffix for log lines describing hits on the player. */
  dmgNote(dmg: number): string {
    const d = this.effectivePlayerDamage(dmg);
    return d > 0 ? ` (${d} damage)` : "";
  }

  /** The same for whoever is hit: what it does to you, or what you do to a monster. Another player's loss is told by `victim`. */
  harmNote(t: Actor, dmg: number, src: Actor | null): string {
    if (t.isPlayer) return this.dmgNote(dmg);
    if (src !== this.player || t.avatarOf) return "";
    const d = this.dealt(t as Monster, dmg, src);
    return d > 0 ? ` (${d} damage)` : "";
  }

  /** What a monster loses in the end. */
  private dealt(m: Monster, dmg: number, src: Actor | null): number {
    if (dmg <= 0) return 0;
    if (hasStatus(m, "ruin")) dmg = Math.ceil(dmg * 1.3);
    if (hasStatus(m, "duel") && src === this.player) dmg = Math.ceil(dmg * 1.25);
    if (src === this.player) dmg = Math.round(dmg * dealtFactor(this.player));
    if (hasStatus(m, "vitrified")) dmg = Math.ceil(dmg * 1.5);
    return dmg;
  }

  damagePlayer(dmg: number, cause: string, silent = false, from?: Actor): void {
    const p = this.player;
    if (dmg <= 0 || this.over || hasStatus(p, "time_step") || this.cheats?.god) return;
    const before = this.hardened(dmg);
    const eff = this.effectivePlayerDamage(dmg);
    p.mp -= before - eff;
    dmg = filterPlayerDamage(this, mutFilterDamage(this, eff));
    p.hp -= dmg;
    if (dmg > 0) tallyTaken(p, dmg);
    if (this.cheats?.buddha && p.hp < 1) p.hp = 1;
    if (dmg > 0) this.lastHurt = this.time;
    if (this.world.shared && dmg > 0) {
      this.lastFight = this.time;
      if (this.sitting) standUp(this, "You are hurt and scramble to your feet!");
    }
    if (!silent) {
      this.hooks.playerHurt?.(dmg);
      this.sfx({ k: "playerHurt", dmg, max: p.maxHp, from });
    }
    if (p.hp <= 0 && mutCheatDeath(this)) return;
    mutPlayerDamaged(this, dmg);
    if (from && !from.isPlayer) onWounded(this);
    if (p.hp <= 0) {
      p.hp = 0;
      p.deathCause = cause;
      this.slayer = (from?.lord ?? from)?.isPlayer && from?.lord !== p && from !== p ? (from?.lord ?? from)!.uid : undefined;
      this.over = "dead";
      this.msg("You die...", "lightred");
      this.sfx({ k: "death" });
    } else if (p.hp < p.maxHp / 4 && p.hp + dmg >= p.maxHp / 4) {
      this.msg("* * * LOW HITPOINT WARNING * * *", "lightred");
    }
    if (this.timeScale > 1) this.timeScale = 1;
    talkWound(this, dmg, from);
  }

  /** `kind` says what did it, for the looks: a sort of damage ("melee", "BEAM_FIRE"), and maybe a colon and more about it. */
  damageMonster(m: Monster, dmg: number, src: Actor | null, kind: string): void {
    if (!m.alive()) return;
    const by = this.world.behind(src, this.level);
    // What you do to others doesn't touch those who keep shops; that takes intent.
    if ((by || src?.team === "player") && (isKeeper(m) || isMerc(m))) return;
    if (by) {
      // It counts as the deed of the player behind it.
      if (by !== this) { this.world.run(by, () => by.damageMonster(m, dmg, this.world.seenBy(by, src)!, kind)); return; }
      if (dmg > 0 && hostileTo(by.player, m)) { this.lastFight = this.time; this.world.claim(m, by); }
    }
    if (this.victim(m, src, (g, s) => g.damagePlayer(dmg, s ? s.name(false) : kind, kind === "poison", s))) return;
    dmg = this.dealt(m, dmg, src);
    if (src === this.player && dmg > 0 && !friendly(this.player, m)) tallyDealt(this.player, Math.min(dmg, Math.max(0, m.hp)));
    if (src === this.player && dmg > 0 && !friendly(this.player, m)) endAfterlife(this);
    // Poison and sticky flame do their work without you: they tell nobody where you are, and aren't a new attack each time.
    const venom = kind === "poison", lingers = venom || kind.endsWith(`:${BURNING}`);
    if (src === this.player && dmg > 0 && !lingers) religionOnHurtFoe(this, m, dmg);
    m.hp -= dmg;
    if (m.state === "asleep") m.state = "hunt";
    if (src && !lingers && hostileTo(src, m)) {
      m.targetUid = src.uid;
      m.goalX = tileX(src);
      m.goalY = tileY(src);
      if (m.state !== "flee") m.state = "hunt";
    }
    this.hooks.monsterHurt?.(m);
    if (dmg > 0) this.sfx({ k: "wound", m, dmg, src, kind });
    if (m.hp <= 0 && apostleYields(this, m)) return;
    if (m.hp <= 0) this.killMonster(m, src, kind, dmg);
    else if (dmg > 0 && !venom) {
      this.sfx({ k: "monHurt", m });
      talkHurt(this, m, dmg);
      if (src === this.player && !lingers) afterHurting(this, m);
    }
  }

  killMonster(m: Monster, killer: Actor | null, kind: string, dmg = 0): void {
    if (m.dead) return;
    if (m.avatarOf) { this.damageMonster(m, m.hp, killer, kind); return; }
    m.dead = true;
    m.hp = 0;
    const visible = this.seen.has(m.uid) || this.canSee(m);
    const p = this.player;
    if (visible) {
      const undead = m.def.holiness.includes("undead") || m.def.holiness.includes("nonliving");
      if (killer === p) this.msg(`You ${undead ? "destroy" : "kill"} ${m.name(true)}!`, "white");
      else this.msg(`${cap(m.name(true))} ${undead ? "is destroyed" : "dies"}!`, "lightgrey");
    }
    talkDeath(this, m, killer);
    this.sfx({ k: "monDie", m, dmg, src: killer, kind });
    // Experience for kills by the player or their allies
    if ((killer === p || killer?.team === "player") && m.team !== "player" && m.summonedFor <= 0 && !m.experienceGiven) {
      m.experienceGiven = true;
      p.kills++;
      if (m.def.unique) count(p, "uniques");
      const exp = Math.max(1, m.def.exp);
      for (const g of this.world.earners(this, m)) this.world.run(g, () => g.learn(exp));
    }
    // Drops
    if (m.summonedFor <= 0) {
      for (const it of [m.inv.weapon, m.inv.armour, m.inv.missile]) if (it) this.level.dropItem(it, m.tx, m.ty);
      keyFrom(this, m);
    }
    onMonsterKilled(this, m, killer);
    mutOnKill(this, m, killer === p || killer?.team === "player");
    religionOnKill(this, m, killer);
    beoghOnDeath(this, m);
    if (killer === p && m.team !== "player") onGearKill(this, m, kind);
    if (hasStatus(m, "inner_flame")) {
      this.explodeAt(m.px, m.py, p, { n: 3, s: Math.max(4, Math.floor(m.maxHp / 3)) }, "BEAM_FIRE", 1, "inner flame");
    }
    this.hooks.monsterDied?.(m);
    this.removeMonster(m);
  }

  /** Experience from a kill. */
  learn(exp: number): void {
    const p = this.player, xl = p.xl;
    for (const line of p.gainExp(exp)) this.msg(line, line.startsWith("Welcome") ? "yellow" : "lightblue");
    if (p.xl === xl) return;
    this.sfx({ k: "levelUp" });
    if (this.world.rules?.pvp && xl < 2) this.msg("You are no longer protected: other players can now attack you, and you them.", "lightred");
  }

  removeMonster(m: Monster): void {
    if (m.avatarOf) return;
    this.level.removeMonster(m);
  }

  /** Within `sure` tiles nobody sleeps through it. */
  noise(x: number, y: number, radius: number, sure = -1): void {
    if (radius <= 0) return;
    if (this.level.puzzles) noiseHeard(this, x, y, radius);
    for (const m of this.level.monsters) {
      const d = Math.max(Math.abs(m.tx - x), Math.abs(m.ty - y));
      if (d > radius) continue;
      if (m.state === "asleep" && (d <= sure || xChanceInY(radius - d + 2, radius + 2))) { m.state = "wander"; m.marks.set("woke_t", this.time); }
      if (m.team === "hostile" && m.state !== "flee") {
        m.goalX = x;
        m.goalY = y;
        if (m.state === "wander") m.state = "hunt";
      }
    }
  }

  alertMonster(m: Monster): void {
    if (m.state === "asleep" || m.state === "wander") m.state = "hunt";
    m.targetUid = this.player.uid;
    m.goalX = tileX(this.player);
    m.goalY = tileY(this.player);
    this.monsterNotices(m);
  }

  // ---------------------------------------------------------------------
  // Movement effects
  // ---------------------------------------------------------------------

  /** Some artefacts keep you where you are. */
  private anchored(): boolean {
    if (!this.player.hasFlag("notelep")) return false;
    this.msg("Something you are wearing holds you in place.", "lightred");
    return true;
  }

  blinkActor(a: Actor, dist: number, awayFrom?: Actor): void {
    if (this.victim(a, this.world.acting, (g) => g.blinkActor(g.player, dist, this.world.seenBy(g, awayFrom)))) return;
    if (a.isPlayer && this.anchored()) return;
    const l = this.level;
    const ox = tileX(a), oy = tileY(a);
    const cands: [number, number, number][] = [];
    for (let y = oy - dist; y <= oy + dist; y++) for (let x = ox - dist; x <= ox + dist; x++) {
      const d = Math.max(Math.abs(x - ox), Math.abs(y - oy));
      if (d < 2 || d > dist) continue;
      if (isSolid(l.get(x, y)) || l.monsterAt(x, y)) continue;
      if (!a.isPlayer && x === tileX(this.player) && y === tileY(this.player)) continue;
      if (!l.los(ox, oy, x, y, dist + 0.5)) continue;
      let score = rand();
      if (awayFrom) score += Math.hypot(x - tileX(awayFrom), y - tileY(awayFrom)) * 0.4;
      cands.push([x, y, score]);
    }
    if (!cands.length) return;
    cands.sort((p, q) => q[2] - p[2]);
    const [x, y] = awayFrom ? cands[0] : pick(cands);
    this.effectBurst(a.px, a.py, 0xc080ff, 0.6, "blink");
    this.sfx({ k: "teleport", x: a.px, y: a.py });
    this.moveActorTo(a, x, y);
    this.effectBurst(a.px, a.py, 0xc080ff, 0.6, "blink");
    if (a.isPlayer) this.msg("You blink.", "lightmagenta");
    else if (this.seen.has(a.uid)) this.msg(`${cap(a.name(true))} blinks!`, "lightmagenta");
  }

  blinkToward(a: Actor, t: Actor): boolean {
    const s = this.freeSpotNear(tileX(t), tileY(t), 1, true);
    if (!s) return false;
    this.effectBurst(a.px, a.py, 0xc080ff, 0.6, "blink");
    this.moveActorTo(a, s[0], s[1]);
    this.effectBurst(a.px, a.py, 0xc080ff, 0.6, "blink");
    if (this.seen.has(a.uid)) this.msg(`${cap(a.name(true))} blinks!`, "lightmagenta");
    return true;
  }

  moveActorTo(a: Actor, x: number, y: number): void {
    const other = a.avatarOf;
    if (other) { this.world.run(other, () => other.moveActorTo(other.player, x, y), this.world.acting); return; }
    a.status.delete("entangled");
    if (a.isPlayer) {
      const fx = tileX(a), fy = tileY(a);
      a.px = x + 0.5;
      a.py = y + 0.5;
      if (Math.max(Math.abs(fx - x), Math.abs(fy - y)) > 2) mutOnTranslocate(this, fx, fy);
      this.lastTrapCell = this.level.idx(x, y);
      this.updateVisibility();
    } else {
      const m = a as Monster;
      this.level.moveMonster(m, x, y);
      m.px = x + 0.5;
      m.py = y + 0.5;
      m.moveT = 1;
    }
  }

  knockback(t: Actor, src: Actor, n: number): void {
    if (this.victim(t, this.world.acting, (g) => g.knockback(g.player, { px: src.px, py: src.py } as Actor, n))) return;
    const dx = Math.sign(Math.round(t.px - src.px)), dy = Math.sign(Math.round(t.py - src.py));
    let x = tileX(t), y = tileY(t);
    for (let i = 0; i < n; i++) {
      const nx = x + dx, ny = y + dy;
      if (isSolid(this.level.get(nx, ny)) || this.level.monsterAt(nx, ny) || (nx === tileX(this.player) && ny === tileY(this.player))) break;
      x = nx; y = ny;
    }
    if (x !== tileX(t) || y !== tileY(t)) {
      this.moveActorTo(t, x, y);
      if (this.seen.has(t.uid) || t.isPlayer) this.msg(`${cap(t.isPlayer ? "you" : t.name(true))} ${t.isPlayer ? "are" : "is"} knocked back!`, "lightgrey");
    }
  }

  teleportPlayer(): void {
    const p = this.player;
    if (this.anchored()) return;
    const spot = this.level.randomFloor((x, y) => Math.hypot(x - p.px, y - p.py) > 15);
    if (!spot) return;
    this.effectBurst(p.px, p.py, 0x80a0ff, 1, "teleport");
    this.moveActorTo(p, spot[0], spot[1]);
    this.effectBurst(p.px, p.py, 0x80a0ff, 1, "teleport");
    this.sfx({ k: "teleport", x: p.px, y: p.py });
    this.msg("Your surroundings suddenly seem different.", "lightblue");
    this.flash(0x4060ff);
    // In the Abyss, as in Crawl, a teleport takes you into a different Abyss altogether.
    if (this.level.branch === "BRANCH_ABYSS") abyssShift(this);
  }

  scheduleTeleport(seconds: number): void {
    if (seconds > 0 && this.anchored()) return;
    this.teleportTimer = seconds;
    if (seconds > 0) this.msg("You feel strangely unstable.", "lightblue");
  }

  apport(a: Actor, dx: number, dy: number): boolean {
    const p = this.player;
    let best: { item: Item; x: number; y: number } | undefined;
    let bd = Infinity;
    for (const fi of this.level.items) {
      const vx = fi.x + 0.5 - p.px, vy = fi.y + 0.5 - p.py;
      const d = Math.hypot(vx, vy);
      if (d > 8 || d < 0.5 || !this.level.los(tileX(p), tileY(p), fi.x, fi.y)) continue;
      const ang = Math.acos(Math.min(1, (vx * dx + vy * dy) / d));
      if (ang < 0.35 && d < bd) { bd = d; best = fi; }
    }
    if (!best) { this.msg("There are no items there to apport.", "darkgrey"); return false; }
    best.x = tileX(p);
    best.y = tileY(p);
    this.msg(`Yoink! You pull ${itemName(best.item, { article: true })} towards yourself.`, "lightgrey");
    void a;
    return true;
  }

  // ---------------------------------------------------------------------
  // Allies / summons
  // ---------------------------------------------------------------------

  alliesOf(a: Actor, radius: number): Actor[] {
    const out: Actor[] = [];
    if (friendly(this.player, a) && Math.hypot(this.player.px - a.px, this.player.py - a.py) <= radius) out.push(this.player);
    for (const m of this.level.monsters) {
      if (m.team === a.team && !hostileTo(a, m) && m.alive() && Math.hypot(m.px - a.px, m.py - a.py) <= radius) out.push(m);
    }
    return out;
  }

  visibleFoes(a: Actor, radius: number): Actor[] {
    const out: Actor[] = [];
    const ax = tileX(a), ay = tileY(a);
    const p = this.player;
    if (hostileTo(a, p) && Math.hypot(p.px - a.px, p.py - a.py) <= radius && this.level.los(ax, ay, tileX(p), tileY(p))) out.push(p);
    for (const m of this.level.monsters) {
      if (!m.alive() || !hostileTo(a, m) || m.isFirewood()) continue;
      if (a.isPlayer && !this.seen.has(m.uid)) continue;
      if (Math.hypot(m.px - a.px, m.py - a.py) <= radius && this.level.los(ax, ay, m.tx, m.ty)) out.push(m);
    }
    return out;
  }

  summonNear(caster: Actor, def: MonsterDef, duration: number): Monster | undefined {
    return this.summonAt(tileX(caster), tileY(caster), caster.team, def, duration);
  }

  /** Summon a monster for `team` on the free spot nearest (x, y); duration 0 = permanent. */
  summonAt(x: number, y: number, team: Team, def: MonsterDef, duration: number, radius = 3): Monster | undefined {
    const forbid = team === "player" && godForbidsAllies(this.player);
    if (forbid) { this.msg(forbid, "lightred"); return undefined; }
    // Occupied squares (including the caster's) are skipped, so the centre itself is fine when free.
    const s = this.freeSpotNear(x, y, radius, false);
    if (!s) return undefined;
    const m = spawnMonster(this.level, def, s[0], s[1], absDepth(this.level.branch, this.level.depth));
    if (!m) return undefined;
    m.team = team;
    if (team === "player" && this.world.shared) m.lord = this.player;
    m.state = "hunt";
    m.summonedFor = duration;
    m.inv = {};
    this.effectBurst(m.px, m.py, team === "player" ? 0x60ff60 : 0xff6060, 0.7, "summon");
    return m;
  }

  applyEnchantment(src: Actor, target: Actor, flavour: string, power: number): boolean {
    const f = flavour.replace("BEAM_", "");
    const helpful = ["HASTE", "HEALING", "MIGHT", "INVISIBILITY", "AGILITY"].includes(f);
    const other = target.avatarOf;
    if (other && helpful) { this.world.run(other, () => other.applyEnchantment(this.world.seenBy(other, src)!, other.player, flavour, power)); return true; }
    if (this.victim(target, src, (g, s) => g.applyEnchantment(s!, g.player, flavour, power))) return true;
    const tn = target.isPlayer ? "you" : target.name(true);
    const Tn = cap(tn);
    const be = target.isPlayer ? "are" : "is";
    if (f === "ENSNARE") {
      addStatus(target, "netted", 3);
      addStatus(target, "webbed", 3);
      this.msg(`${Tn} ${be} caught in a sticky web!`, target.isPlayer ? "lightred" : "white");
      return true;
    }
    if (!helpful && this.willpowerResists(target, power)) {
      this.msg(`${Tn} ${target.isPlayer ? "resist" : "resists"}.`, "darkgrey");
      return true;
    }
    switch (f) {
      case "SLOW": addStatus(target, "slowed", 6 + power / 10); this.msg(`${Tn} ${be} slowing down.`, "lightred"); break;
      case "HASTE": addStatus(target, "hasted", 10); this.msg(`${Tn} ${be} moving faster.`, "yellow"); break;
      case "MIGHT": addStatus(target, "might", 10); this.msg(`${Tn} ${be} looking stronger.`, "yellow"); break;
      case "PARALYSIS": addStatus(target, "paralysed", 2 + random2(3)); this.msg(`${Tn} suddenly ${target.isPlayer ? "stop" : "stops"} moving!`, "lightred"); break;
      case "CONFUSION": addStatus(target, "confused", 5 + random2(5)); this.msg(`${Tn} ${target.isPlayer ? "feel" : "appears"} confused.`, "magenta"); break;
      case "INVISIBILITY": addStatus(target, "invisible", 15); this.msg(`${Tn} ${target.isPlayer ? "fade" : "flickers"} out of sight.`, "lightblue"); break;
      case "HEALING": target.hp = Math.min(target.maxHp, target.hp + 5 + random2(power / 3 + 5)); this.msg(`${Tn} ${be} healed.`, "green"); break;
      case "TELEPORT": case "BANISH":
        if (target.isPlayer && f === "BANISH") banishPlayer(this, `${cap(src.name(true))} banishes you!`);
        else if (f === "BANISH" && !(target as Monster).def.unique && this.level.branch !== "BRANCH_ABYSS") {
          this.effectBurst(target.px, target.py, 0x8040ff, 0.9, "teleport");
          if (this.seen.has(target.uid)) this.msg(`${Tn} is banished to the Abyss!`, "lightmagenta");
          (target as Monster).experienceGiven = true;
          this.removeMonster(target as Monster);
        } else if (target.isPlayer) this.teleportPlayer();
        else {
          // Teleport Other takes effect after a short delay, landing out of the caster's sight.
          this.msg(`${Tn} looks slightly unstable.`, "lightblue");
          const mon = target as Monster;
          startOngoing(this, { id: "tele_other", owner: mon, dur: TURN_SECONDS * (1 + random2(3)), end: (g, _o, cancelled) => {
            if (cancelled || !mon.alive()) return;
            const sx = tileX(src), sy = tileY(src);
            const s = g.level.randomFloor((x, y) => !g.level.monsterAt(x, y) && !g.level.los(sx, sy, x, y, 9)) ?? g.level.randomFloor();
            if (s) { g.effectBurst(mon.px, mon.py, 0x8080ff, 0.8, "teleport"); g.moveActorTo(mon, s[0], s[1]); if (g.seen.has(mon.uid)) g.msg(`${cap(mon.name(true))} disappears!`, "lightblue"); }
          } });
        }
        break;
      case "CHARM":
        if (!target.isPlayer) {
          const m = target as Monster;
          m.team = "player";
          if (this.world.shared) m.lord = this.player;
          addStatus(m, "charmed", 30 + power / 4);
          this.msg(`${Tn} is charmed.`, "lightgreen");
        } else {
          addStatus(target, "confused", 4);
          this.msg("You feel strangely compliant.", "magenta");
        }
        break;
      case "SLEEP": case "HIBERNATION":
        putToSleep(target, 4 + random2(4));
        if (!target.isPlayer) (target as Monster).state = "asleep";
        this.msg(`${Tn} ${target.isPlayer ? "fall" : "falls"} asleep!`, "lightblue");
        break;
      case "PETRIFY":
        if (target.isPlayer && mutPetrifyImmune(this.player)) { this.msg("Your stone body is unaffected.", "lightgrey"); break; }
        addStatus(target, "paralysed", 3); addStatus(target, "petrified", 3); this.msg(`${Tn} ${be} turned to stone!`, "lightgrey"); break;
      case "POLYMORPH":
        if (!target.isPlayer) this.polymorph(target as Monster);
        else { addStatus(target, "confused", 3); this.msg("You feel momentarily disoriented.", "magenta"); }
        break;
      case "PAIN": case "AGONY": case "CURSE_OF_AGONY": {
        if (target.resist("neg") >= 3) { this.msg(`${Tn} ${be} unaffected.`, "darkgrey"); break; }
        const d = f === "PAIN" ? rollDice(1, 4 + Math.floor(power / 5)) : Math.floor(target.hp / 2 * (target.isPlayer ? tormentFactor(this.player) : 1));
        this.applyDamageFrom(src, target, d, "BEAM_NEG", f === "PAIN" ? "causes pain to" : "torments");
        break;
      }
      case "VAMPIRIC_DRAINING": {
        const d = rollDice(2, 3 + Math.floor(power / 8));
        this.applyDamageFrom(src, target, d, "BEAM_NEG", "drains");
        src.hp = Math.min(src.maxHp, src.hp + Math.floor(d / 2));
        break;
      }
      case "DISPEL_UNDEAD": {
        const m = target as Monster;
        if (!target.isPlayer && m.def.holiness.includes("undead")) this.applyDamageFrom(src, target, rollDice(3, 6 + Math.floor(power / 6)), "BEAM_HOLY", "dispels");
        else this.msg(`${Tn} ${be} unaffected.`, "darkgrey");
        break;
      }
      case "MINDBURST": this.applyDamageFrom(src, target, rollDice(3, 4 + Math.floor(power / 8)), "BEAM_MMISSILE", "blasts the mind of"); break;
      case "VULNERABILITY": addStatus(target, "vulnerable", 15); this.msg(`${Tn} ${be} more vulnerable to magic.`, "magenta"); break;
      case "CORONA": addStatus(target, "corona", 15); this.msg(`${Tn} ${be} outlined in light.`, "yellow"); break;
      case "INNER_FLAME": addStatus(target, "inner_flame", 20); this.msg(`${Tn} ${be} filled with an inner flame.`, "red"); break;
      case "TUKIMAS_DANCE":
        if (!target.isPlayer && (target as Monster).inv.weapon && !(target as Monster).inv.weapon!.art?.unrand) {
          // The weapon is torn away and animated to attack its owner.
          const m = target as Monster;
          const w = m.inv.weapon!;
          m.inv.weapon = undefined;
          const def = DATA.monsterByName.get("dancing weapon");
          const dw = def ? this.summonAt(m.tx, m.ty, src.team, def, TURN_SECONDS * (15 + power / 5)) : undefined;
          if (dw) {
            dw.inv.weapon = w;
            dw.marks.set("only_target", m.uid);
            this.msg(`${Tn}'s ${itemName({ ...w, quantity: 1 })} begins to dance!`, "lightgreen");
          } else this.level.dropItem(w, m.tx, m.ty);
        } else this.msg("Nothing happens.", "darkgrey");
        break;
      case "BECKONING": {
        const s = this.freeSpotNear(tileX(src), tileY(src), 1, true);
        if (s) { this.moveActorTo(target, s[0], s[1]); this.msg(`${Tn} ${be} pulled towards ${src.isPlayer ? "you" : src.name(true)}.`, "lightgrey"); }
        break;
      }
      case "ENFEEBLE": addStatus(target, "weak", 10); addStatus(target, "slowed", 5); this.msg(`${Tn} ${be} enfeebled.`, "magenta"); break;
      case "MALMUTATE": case "WARP_BODY": addStatus(target, "weak", 10); this.msg(`${Tn} ${be} twisted by mutations.`, "magenta"); break;
      default: addStatus(target, "slowed", 4); this.msg(`${Tn} ${be} affected.`, "magenta"); break;
    }
    return true;
  }

  polymorph(m: Monster): void {
    if (m.avatarOf) return;
    const targetHd = m.def.hd;
    for (let i = 0; i < 30; i++) {
      const def = pickMonster(this.level.branch, Math.max(1, this.level.depth + random2(5) - 2), false);
      if (!def || def.id === m.def.id || Math.abs(def.hd - targetHd) > 5 || def.unique) continue;
      const nm = new Monster(def, m.tx, m.ty);
      nm.team = m.team;
      nm.lord = m.lord;
      nm.state = "hunt";
      const frac = m.hp / m.maxHp;
      this.msg(`${cap(m.name(true))} turns into ${nm.name(false)}!`, "lightmagenta");
      this.level.removeMonster(m);
      this.level.placeMonster(nm, m.tx, m.ty);
      nm.hp = Math.max(1, Math.round(nm.maxHp * frac));
      return;
    }
  }

  // ---------------------------------------------------------------------
  // Projectiles
  // ---------------------------------------------------------------------

  updateProjectiles(dt: number): void {
    for (const pr of this.projectiles) {
      const g = this.world.behind(pr.owner, this.level) ?? this;
      this.world.run(g, () => g.moveProjectile(pr, dt), pr.owner);
    }
    this.projectiles = this.projectiles.filter((x) => !x.dead);
  }

  private moveProjectile(pr: Projectile, dt: number): void {
    const l = this.level;
    const p = this.player;
    {
      if (pr.dead) return;
      pr.age += dt;
      if (pr.seek && !pr.homing?.alive()) {
        const foes = this.visibleFoes(pr.owner, 9).filter((f) => this.level.los(Math.floor(pr.x), Math.floor(pr.y), tileX(f), tileY(f)));
        foes.sort((a, b) => Math.hypot(a.px - pr.x, a.py - pr.y) - Math.hypot(b.px - pr.x, b.py - pr.y));
        pr.homing = foes[0];
      }
      if (pr.homing?.alive()) {
        // Orbs of destruction turn slowly towards their target.
        const want = Math.atan2(pr.homing.py - pr.y, pr.homing.px - pr.x);
        let cur = Math.atan2(pr.dy, pr.dx);
        let d = want - cur;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const rate = (pr.turnRate ?? 1.6) * dt;
        cur += Math.max(-rate, Math.min(rate, d));
        pr.dx = Math.cos(cur);
        pr.dy = Math.sin(cur);
      }
      let remaining = pr.speed * dt;
      while (remaining > 0 && !pr.dead) {
        const step = Math.min(0.2, remaining);
        remaining -= step;
        const ox = pr.x, oy = pr.y;
        pr.x += pr.dx * step;
        pr.y += pr.dy * step;
        pr.range -= step;
        const cx = Math.floor(pr.x), cy = Math.floor(pr.y);
        const f = l.get(cx, cy);
        if (pr.flavour === "BEAM_DIGGING") {
          // The tunnel is already open (see dig.ts): throw up dust where the wall was.
          if (pr.dug?.delete(l.idx(cx, cy))) crumble(this, cx, cy, l.wallFeat);
          if (pr.range <= 0) pr.dead = true;
          continue;
        }
        // A bell or a lever it flies into rings or is pulled.
        if (l.pieces && (cx !== Math.floor(ox) || cy !== Math.floor(oy)) && pr.team === "player" && shotInto(this, cx, cy)) { this.projectileEnd(pr, ox, oy); break; }
        if (isSolid(f) && f !== F.DEEP_WATER && f !== F.LAVA && f !== F.STATUE && f !== F.FOUNTAIN && f !== F.BLESSED_FOUNTAIN && f !== F.DRY_FOUNTAIN && f !== F.SHOP && f !== F.ABANDONED_SHOP || f === F.DOOR) {
          this.projectileEnd(pr, ox, oy);
          break;
        }
        // Actor collisions
        const targets: Actor[] = [];
        if ((pr.team !== "player" || rivals(pr.owner, p)) && !pr.hits.has(p.uid)) targets.push(p);
        for (const m of l.monsters) {
          if (!m.alive() || pr.hits.has(m.uid) || m === pr.owner) continue;
          if (pr.team === "player" ? isKeeper(m) || isMerc(m) || m.team === "player" && !rivals(pr.owner, m) : m.team !== "player") continue;
          targets.push(m);
        }
        for (const t of targets) {
          if (t === pr.owner) continue;
          const tr = t.isPlayer ? 0.3 : (t as Monster).girth();
          if (Math.hypot(t.px - pr.x, t.py - pr.y) > tr + pr.size) continue;
          pr.hits.add(t.uid);
          if (this.projectileHit(pr, t)) {
            if (pr.explode) { this.explodeAt(pr.x, pr.y, pr.owner, pr.dice, pr.flavour, pr.explode, pr.name); pr.dead = true; }
            else if (!pr.beam) {
              pr.dead = true;
              if (pr.item && !(pr.item.sub === "MI_DART" && oneChanceIn(3)) && !(pr.item.sub === "MI_THROWING_NET")) this.level.dropItem(pr.item, tileX(t), tileY(t));
              if (pr.item?.sub === "MI_THROWING_NET" && !t.isPlayer) {
                addStatus(t, "netted", 4);
                this.level.dropItem(pr.item, tileX(t), tileY(t));
              }
            }
            break;
          }
        }
        if (!pr.dead && pr.range <= 0) this.projectileEnd(pr, pr.x, pr.y);
      }
    }
  }

  private projectileEnd(pr: Projectile, x: number, y: number): void {
    pr.dead = true;
    if (!pr.ench && !pr.explode) {
      for (const [id, o] of [...(this.level.props ?? [])]) if (Math.hypot(o.x - x, o.y - y) < 0.55) hitProp(this, id, pr.dx, pr.dy, pr.flavour || "BEAM_MISSILE", pr.launcher || pr.item ? 1 : 2);
    }
    if (pr.explode) this.explodeAt(x, y, pr.owner, pr.dice, pr.flavour, pr.explode, pr.name);
    else {
      this.effectBurst(x, y, pr.colour, 0.25, pr.launcher || pr.item ? "missile" : pr.flavour);
      if (pr.launcher || pr.item) this.sfx({ k: "missileHit", x, y, wall: true });
    }
    if (pr.item) {
      let tx = Math.floor(x), ty = Math.floor(y);
      if (isSolid(this.level.get(tx, ty))) { tx = Math.floor(x - pr.dx * 0.5); ty = Math.floor(y - pr.dy * 0.5); }
      if (!isSolid(this.level.get(tx, ty))) this.level.dropItem(pr.item, tx, ty);
    }
  }

  /** Returns true if the projectile struck (and should stop unless it's a beam). */
  private projectileHit(pr: Projectile, t: Actor): boolean {
    let struck = false;
    if (this.victim(t, pr.owner, (g, s) => {
      const { owner, afterHit } = pr, hp = g.player.hp;
      pr.owner = s!;
      pr.afterHit = undefined;
      struck = g.projectileHit(pr, g.player);
      // Unless it was reflected.
      if (pr.owner === s) pr.owner = owner;
      pr.afterHit = afterHit;
      if (hp > g.player.hp) afterHit?.(this, t, hp - g.player.hp);
    })) return struck;
    const src = pr.owner;
    const tn = t.isPlayer ? "you" : t.name(true);
    const visible = t.isPlayer || this.seen.has(t.uid);
    const snipe = src.isPlayer && !t.isPlayer && (pr.launcher || pr.item) ? snipeFactor(this.player, t as Monster) : 1;
    if (!t.isPlayer) {
      const m = t as Monster;
      if (src.isPlayer || src.team === "player") {
        if (m.state === "asleep") m.state = "hunt";
        if (src.isPlayer) this.alertMonster(m);
      }
    }
    if (pr.ench) {
      this.applyEnchantment(src, t, pr.flavour, pr.power);
      this.effectBurst(t.px, t.py, pr.colour, 0.5, "hex");
      return true;
    }
    let toHit = pr.toHit;
    if ((hasStatus(t, "deflect") || (t.isPlayer && godDeflects(this.player))) && !pr.ench) toHit = Math.floor(toHit / 2);
    if (toHit < 1500 && !hasStatus(t, "sitting") && !testHit(random2(Math.max(1, toHit)), t.evasion() + (t.isPlayer && this.player.hasEgo("SPARM_REPULSION") ? 15 : 0), true)) {
      if (visible) this.msg(`The ${pr.name} misses ${tn}.`, "darkgrey");
      if (!t.isPlayer) evade(this, t as Monster, pr.dx, pr.dy, false);
      return false;
    }
    if (t.isPlayer && (pr.flavour === "BEAM_MISSILE" ? mutAbsorbsMissile(this) : false)) return true;
    if (t.isPlayer) {
      const sh = this.player.shield();
      if (sh > 0 && !pr.beam && random2(sh * 2 + 1) >= random2(15 + Math.floor(toHit / 3))) {
        this.msg(`You block the ${pr.name}.`, "lightgrey");
        this.sfx({ k: "block", who: t });
        this.player.exercise("shields", 1);
        return !reflectProjectile(this, pr);
      }
    }
    let dmg: number;
    if (pr.launcher) dmg = Math.floor(pr.power * snipe);
    else dmg = pr.dice ? rollDice(pr.dice.n, pr.dice.s) : 0;
    const res = resistAdjust(t, pr.flavour, dmg);
    dmg = res.dmg;
    if (pr.ac === "normal") dmg = acReduce(dmg, t.armourClass(), t.isPlayer ? 0.2 : 0);
    else if (pr.ac === "half") dmg = acReduce(dmg, Math.floor(t.armourClass() / 2));
    if (pr.brand && pr.launcher) dmg += applyBrand(this, src, t, pr.brand.startsWith("SPWPN") ? pr.brand : undefined, dmg);
    if (pr.brand === "SPMSL_POISONED" && t.resist("poison") <= 0) this.poison(t, 3 + random2(4), src);
    if (pr.brand === "SPMSL_CURARE" && t.resist("poison") <= 0) { this.poison(t, 6 + random2(6), src); addStatus(t, "slowed", 3); }
    if (pr.brand === "SPMSL_BLINDING" && !this.willpowerResists(t, 40)) addStatus(t, "confused", 4);
    if (pr.brand === "SPMSL_FRENZY" && !t.isPlayer && !this.willpowerResists(t, 40)) frenzy(this, t as Monster, 8);
    if (pr.brand === "SPMSL_SILVER" && !t.isPlayer && (t as Monster).def.holiness.some((h) => h === "demonic" || h === "undead")) dmg = Math.floor(dmg * 1.5);
    if (pr.brand === "SPMSL_DISJUNCTION") this.blinkActor(t, 4);
    if (visible) {
      const note = res.note === "resist" ? ", but it resists" : res.note === "immune" ? ", but it seems unaffected" : "";
      this.msg(`The ${pr.name} hits ${tn}${note}${dmg <= 0 ? " but does no damage." : dmg >= 10 ? "!" : "."}${this.harmNote(t, dmg, src)}`, t.isPlayer ? "lightred" : "white");
    }
    this.effectBurst(t.px, t.py, pr.colour, 0.35, pr.launcher || pr.item ? "missile" : pr.flavour);
    if (pr.launcher || pr.item) this.sfx({ k: "missileHit", x: t.px, y: t.py, wall: false });
    this.sideEffects(src, t, pr.flavour);
    if (t.isPlayer) this.damagePlayer(dmg, src.name(false), false, src);
    // Only solid missiles draw blood; bolts of magic have their own impacts.
    else this.damageMonster(t as Monster, dmg, src, pr.launcher || pr.item || pr.flavour === "BEAM_MISSILE" ? `missile:${pr.brand ?? ""}` : `bolt:${pr.flavour}`);
    if (dmg > 0) pr.afterHit?.(this, t, dmg);
    if (pr.knockback && t.alive()) this.knockback(t, { px: t.px - pr.dx, py: t.py - pr.dy } as Actor, pr.knockback);
    return true;
  }

  /** spare: a team that the blast doesn't harm (e.g. Ignition never hurts the caster's side). */
  explodeAt(x: number, y: number, src: Actor, dice: { n: number; s: number } | undefined, flavour: string, radius: number, name: string, spare?: Team): void {
    const by = this.gameBehindForeign(src);
    if (by) { this.world.run(by, () => by.explodeAt(x, y, by.player, dice, flavour, radius, name, spare)); return; }
    this.effectBurst(x, y, flavourColour(flavour), 1 + radius, `explode:${flavour}`);
    this.sfx({ k: "explosion", x, y, size: radius });
    blastProps(this, x, y, radius, flavour);
    const cx = Math.floor(x), cy = Math.floor(y);
    const victims: Actor[] = [];
    const p = this.player;
    if (Math.max(Math.abs(tileX(p) - cx), Math.abs(tileY(p) - cy)) <= radius) victims.push(p);
    for (const m of this.level.monsters) if (m.alive() && Math.max(Math.abs(m.tx - cx), Math.abs(m.ty - cy)) <= radius) victims.push(m);
    for (const v of victims) {
      if (spare && v.team === spare && !hostileTo(src, v)) continue;
      if (v.avatarOf && !this.world.mayHarm(src, v)) continue;
      if (!this.level.los(cx, cy, tileX(v), tileY(v), radius + 1)) continue;
      let d = dice ? rollDice(dice.n, dice.s) : 0;
      d = resistAdjust(v, flavour, d).dmg;
      d = acReduce(d, Math.floor(v.armourClass() / 2));
      if (v.isPlayer || this.seen.has(v.uid)) this.msg(`The ${name} engulfs ${v.isPlayer ? "you" : v.name(true)}${d > 0 ? "!" : "."}${this.harmNote(v, d, src)}`, v.isPlayer ? "lightred" : "white");
      if (v.isPlayer) this.damagePlayer(d, src.isPlayer ? "a self-inflicted explosion" : src.name(false));
      else this.damageMonster(v as Monster, d, src, `explosion:${flavour}`);
    }
    this.noise(cx, cy, 8);
  }

  /** Another player on this level, if `a` is one. */
  private gameBehindForeign(a: Actor): Game | undefined {
    const g = a.isPlayer && a !== this.player || a.avatarOf ? this.world.behind(a, this.level) : undefined;
    return g === this ? undefined : g;
  }

  // ---------------------------------------------------------------------
  // Spawning
  // ---------------------------------------------------------------------

  spawnWanderer(): void {
    const l = this.level;
    if (l.branch === "BRANCH_TEMPLE") return;
    const p = this.player;
    const def = pickMonster(l.branch, l.depth);
    if (!def) return;
    const spot = l.randomFloor((x, y) => Math.hypot(x - p.px, y - p.py) > 12 && !l.los(tileX(p), tileY(p), x, y));
    if (!spot) return;
    const m = spawnMonster(l, def, spot[0], spot[1], absDepth(l.branch, l.depth));
    if (m) m.state = "wander";
  }

  /** Called by monster AI after a hostile melee attack hits the player. */
  /** With the Orb taken, the dungeon is restless: now and then it shakes, and dust comes down. */
  unrest(): void {
    const p = this.player, power = 0.45 + rand() * 0.55;
    this.unrestT = 22 + random2(35);
    this.sfx({ k: "quake", x: p.px, y: p.py, power });
    this.msg(pick(["The ground shudders beneath you.", "A deep rumble rolls up from far below.", "The walls groan, and the floor trembles.", "Somewhere far below, something shifts."]), power > 0.75 ? "lightmagenta" : "magenta");
    talkQuake(this);
  }

  monsterHitPlayer(m: Monster, dmg: number, verb: string): void {
    this.msg(`${cap(m.name(true))} ${verb} you${dmg <= 0 ? " but does no damage." : dmg >= 10 ? "!!" : dmg >= 5 ? "!" : "."}${this.dmgNote(dmg)}`, "lightred");
    this.damagePlayer(dmg, m.name(false), false, m);
    religionOnPlayerHit(this, m, dmg);
    mutOnHurt(this, dmg, m);
    if (dmg > 0) formOnHurt(this, m);
    onStruck(this);
  }

  identifyMessage(item: Item): void {
    if (ID.identify(item)) this.msg(`It was ${itemName({ ...item, quantity: 1 }, { article: true })}.`, "lightblue");
  }

  revealLevel(): void {
    this.level.explored.fill(1);
  }

  depthLevel(): number {
    return absDepth(this.level.branch, this.level.depth);
  }
}
