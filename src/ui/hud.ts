import { cheated } from "../game/cheats";
import type { RunStats } from "../game/tally";
import { drawCard, saveCard } from "./victory";
import { isKeeper, shopInReach } from "../game/keepers";
import { type Hired, isMerc, mercInReach } from "../game/mercs";
import { leverInReach, pulled } from "../game/secrets";
import { pieceInReach, piecePrompt } from "../game/setpieces";
import { fountainNear } from "../game/fountains";
import { hasKey, lockAt, lockInReach } from "../game/keys";
import { WAYPOINT_SECS, waypointName, waypointNear, wokenWaypoints } from "../game/waypoints";
import { TRAP_HELP, trapAt, trapName } from "../game/traps";
import { GXM, GYM, colourOf } from "../constants";
import { DATA } from "../data";
import { F } from "../dungeon/feature";
import { placeName } from "../dungeon/population";
import { SKILLS, hasStatus, hostileTo, tileX, tileY } from "../game/actor";
import { chestInReach, chestName } from "../game/chests";
import { act } from "../game/commands";
import type { Game, MenuShown } from "../game/game";
import { ID, type Item, itemDescription, itemGlyph, itemName, skillName } from "../game/items";
import { acquirementOffer } from "../game/acquire";
import { type ReadResult, canEnchantArmour, equipSlotsFor, isUsable } from "../game/itemuse";
import { monsterDescription } from "../game/monster";
import { EQUIP_SLOTS, expNeeded } from "../game/player";
import { type InventoryHost, bindInventory, renderInventory } from "./inventory";
import { abilityIcon, itemIcon, spellIcon, tileUrl } from "./tiles";
import { DRAG } from "./dnd";
import { itemColour } from "./itemcolour";
import { abilityInfo, spellInfo } from "./info";
import { playerAbilities } from "../game/abilities";
import { syncActionBar } from "../game/actionbar";
import { type Shop, itemPrice, shopIdentifies, shopItemName, soldUnidentified } from "../game/shops";
import { spellFailure, spellPower } from "../game/spells";
import { ABILITIES } from "../game/abilities";
import { GOD_BY_NAME, altarGod, cantJoin, godDef, pietyDescription, pietyStars, xomMood } from "../game/religion";
import { MODE_NAMES, PERIOD_NAMES } from "../game/world";
import { mutLevel, mutationLines } from "../game/mutations";
import { CURSES } from "../game/curses";
import { SACRIFICES } from "../game/religion_ext";
import { type End } from "../net/client";
import { NetGame } from "../net/mirror";
import { picture } from "../files";
import { optionsHtml, bindOptions } from "./options";

export const CSS: Record<string, string> = {
  lightgrey: "#c8c8c8", darkgrey: "#7a7a7a", white: "#ffffff", yellow: "#ffff60", lightred: "#ff6a6a",
  red: "#d03030", green: "#40c040", lightgreen: "#70ff70", lightblue: "#80a8ff", blue: "#4060ff",
  lightcyan: "#90ffff", cyan: "#40c0c0", magenta: "#d050d0", lightmagenta: "#ff80ff", orange: "#ff9a40", brown: "#b07a30",
};

/** 1st, 2nd, 3rd, 4th... */
const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

export const STATUS_LABELS: Record<string, [string, string]> = {
  afterlife: ["Afterlife", "#c0e0ff"], hasted: ["Fast", "#80c0ff"], slowed: ["Slow", "#ff6060"], might: ["Might", "#ffff60"], berserk: ["Berserk", "#ff4040"],
  invisible: ["Invis", "#a0a0ff"], confused: ["Conf", "#ff60ff"], paralysed: ["Para", "#ff4040"], poison: ["Pois", "#60ff60"],
  brilliance: ["Brill", "#80ffff"], agility: ["Agi", "#80ffff"], resistance: ["Resist", "#80ffff"], flying: ["Fly", "#80ffff"],
  measured_pace: ["Pace", "#c8ff90"], hydrated: ["Hydrated", "#60b8ff"],
  ozocubu: ["Ice Armour", "#a0e0ff"], swift: ["Swift", "#80c0ff"], corroded: ["Corr", "#ffff40"], weak: ["Weak", "#ff8040"],
  lignified: ["Tree", "#40c040"], exhausted: ["Exh", "#ff8040"], vulnerable: ["-Will", "#ff60ff"], silenced: ["Sil", "#c0c0c0"],
  protected: ["Prot", "#c0c0ff"], deflect: ["DMsl", "#c0c0ff"], netted: ["Net", "#ff8040"], fogged: ["Fog", "#c0c0c0"],
  enlightened: ["Enlight", "#ffffc0"], empowered: ["Empow", "#ffc0ff"], afraid: ["Fear", "#ff8040"],
  enkindled: ["Enkindled", "#a0ffff"], trogs_hand: ["Trog's Hand", "#80ff80"], fiery_armour: ["Fiery Armour", "#ff8040"],
  sentinel_mark: ["Marked", "#ff6060"],
  entangled: ["Vines", "#60c040"], parrying: ["Parry", "#c0c0ff"], devious: ["Devious", "#c080ff"], sundering: ["Sunder", "#ffc040"],
  passwall: ["Passwall", "#c0a080"], immotile: ["-Move", "#ff8040"], bound: ["Bound", "#ff8040"], held: ["Held", "#ff8040"], pinned: ["Pinned", "#ff8040"],
  deaths_door: ["Death's Door", "#ff60ff"], death_channel: ["DChan", "#c080ff"], animate_dead: ["Animate", "#c080ff"], fugue: ["Fugue", "#c080ff"],
  jinxbite: ["Jinx", "#ff80ff"], confusing_touch: ["Touch", "#ff80ff"], detonation_catalyst: ["Catalyst", "#ff8040"], rending_blade: ["Blade", "#ff80ff"],
  dimensional_bullseye: ["Bullseye", "#a080ff"], phalanx: ["Phalanx", "#c0c0ff"], fortress_lock: ["Fortress", "#ffd080"], sticky_flame: ["Sticky Flame", "#ff6020"],
  blind: ["Blind", "#ff6060"], dazed: ["Dazed", "#ff6060"], scorched: ["rF-", "#ff6020"], englaciated: ["Frozen", "#a0e0ff"],
  heroism: ["Hero", "#ffc060"], finesse: ["Finesse", "#ffc060"], divine_shield: ["Divine Shield", "#ffe060"], divine_vigour: ["Vigour", "#a0ffff"],
  channel_energy: ["Channel", "#6090ff"], black_torch: ["Torch", "#c060ff"], slaughter: ["Slaughter", "#ff3020"], time_step: ["Out of Time", "#c0a060"],
  beogh_challenge: ["Challenge", "#ff8000"], beogh_recruit: ["Recruit", "#ff8000"], beogh_vengeance: ["Vengeance", "#ff4010"],
  ephemeral_shield: ["E.Shield", "#c0c0ff"], shroud_broken: ["-Shroud", "#808080"],
  icemail_depleted: ["-Icemail", "#80a0c0"], sanguine_armour: ["Sanguine", "#ff4040"], powered_by_death: ["PbD", "#c0ffc0"],
  trickster: ["Trickster", "#c080ff"], fanatic: ["Fanatic", "#ff6040"], acrobat: ["Acrobat", "#a0e0ff"],
  serpents_lash: ["Lash", "#ffff60"], heavenly_storm: ["Storm", "#ffff60"], shackles: ["Shackles", "#c060ff"], sanctuary: ["Sanctuary", "#ffffff"], slimify: ["Slimify", "#60ff60"],
};

/** Icons for statuses: Crawl's spell ("spell:"), ability/invocation ("abil:") or potion ("item:") tiles. */
const STATUS_ICONS: Record<string, string> = {
  acrobat: "tile:gui/gui_mutations_acrobatic.png", measured_pace: "tile:gui/gui_startup_dungeon_sprint.png", hydrated: "tile:dngn/decor/blue_fountain.png",
  afterlife: "spell:DEATHS_DOOR", hasted: "item:POT_HASTE", slowed: "spell:SLOW", might: "item:POT_MIGHT", berserk: "item:POT_BERSERK_RAGE", invisible: "item:POT_INVISIBILITY",
  confused: "spell:CONFUSE", paralysed: "spell:PARALYSE", poison: "spell:VENOM_BOLT", brilliance: "item:POT_BRILLIANCE", agility: "spell:GAVOTTE",
  resistance: "item:POT_RESISTANCE", flying: "item:POT_ENLIGHTENMENT", enlightened: "item:POT_ENLIGHTENMENT", ozocubu: "spell:OZOCUBUS_ARMOUR",
  swift: "spell:SWIFTNESS", corroded: "spell:CORROSIVE_BOLT", weak: "spell:ENFEEBLE", lignified: "item:POT_LIGNIFY", vulnerable: "spell:STRIP_WILLPOWER",
  silenced: "spell:SILENCE", deflect: "spell:DEFLECT_MISSILES", netted: "spell:ENSNARE", afraid: "spell:CAUSE_FEAR", enkindled: "abil:ABIL_ENKINDLE",
  trogs_hand: "abil:INV_TROG_HAND", fiery_armour: "abil:INV_IGNIS_FIERY_ARMOUR", sentinel_mark: "spell:SENTINEL_MARK", passwall: "spell:PASSWALL",
  entangled: "spell:GRASPING_ROOTS", bound: "spell:SIGIL_OF_BINDING", held: "spell:BORGNJORS_VILE_CLUTCH", pinned: "spell:GRASPING_ROOTS", deaths_door: "spell:DEATHS_DOOR",
  death_channel: "spell:DEATH_CHANNEL", animate_dead: "spell:ANIMATE_DEAD", fugue: "spell:FUGUE_OF_THE_FALLEN", jinxbite: "spell:JINXBITE",
  confusing_touch: "spell:CONFUSING_TOUCH", detonation_catalyst: "spell:DETONATION_CATALYST", rending_blade: "spell:RENDING_BLADE",
  dimensional_bullseye: "spell:PORTAL_PROJECTILE", phalanx: "spell:PHALANX_BEETLE", fortress_lock: "spell:FORTRESS_BLAST", sticky_flame: "spell:STICKY_FLAME",
  dazed: "spell:STUNNING_BURST", scorched: "spell:SCORCH", englaciated: "spell:METABOLIC_ENGLACIATION", petrified: "spell:PETRIFY",
  heroism: "abil:INV_OKAWARU_HEROISM", finesse: "abil:INV_OKAWARU_FINESSE", divine_shield: "abil:INV_TSO_DIVINE_SHIELD", divine_vigour: "abil:INV_ELYVILON_DIVINE_VIGOUR",
  channel_energy: "abil:INV_SIF_MUNA_CHANNEL", black_torch: "abil:INV_YRED_LIGHT_THE_TORCH", slaughter: "abil:INV_MAKHLEB_VESSEL_OF_SLAUGHTER",
  time_step: "abil:INV_CHEIBRIADOS_TIME_STEP", serpents_lash: "abil:INV_WU_JIAN_SERPENTS_LASH", heavenly_storm: "abil:INV_WU_JIAN_HEAVENLY_STORM",
  shackles: "abil:INV_YRED_FATHOMLESS_SHACKLES", sanctuary: "abil:INV_ZIN_SANCTUARY", slimify: "abil:INV_JIYVA_SLIMIFY", fanatic: "abil:INV_MAKHLEB_MARK_OF_THE_FANATIC",
  powered_by_death: "spell:DEATH_RATTLE", sanguine_armour: "spell:SUBLIMATION_OF_BLOOD", ephemeral_shield: "spell:DIVINE_ARMAMENT",
};

/** Full names and effects, shown when hovering a buff or debuff icon. */
const STATUS_INFO: Record<string, [string, string]> = {
  hydrated: ["Hydrated", "You drank from a fountain: your health and magic come back 30% faster."],
  afterlife: ["Afterlife", "You have just died: you are invisible, and move, attack and cast half again as fast. It ends when you attack an enemy or reach floor 4."],
  hasted: ["Hasted", "You move, attack and cast half again as fast."],
  slowed: ["Slowed", "You move, attack and cast more slowly."],
  might: ["Might", "Your melee and thrown attacks deal more damage."],
  berserk: ["Berserk", "Faster, stronger and tougher (more max HP), but you can't cast, read or change equipment. Leaves you exhausted and slowed."],
  invisible: ["Invisible", "Monsters that can't see invisible have trouble finding and hitting you."],
  confused: ["Confused", "You stumble in random directions and can't read scrolls."],
  paralysed: ["Paralysed", "You can't move or act."],
  poison: ["Poisoned", "You lose health every other turn and don't regenerate. The number is the poison's strength."],
  brilliance: ["Brilliance", "Your spells are more powerful."],
  agility: ["Agility", "+5 evasion."],
  resistance: ["Resistance", "Resistance to fire, cold, electricity, poison and acid, and extra willpower."],
  flying: ["Flying", "You float over water, lava and traps."],
  enlightened: ["Enlightened", "You float, and see invisible things."],
  ozocubu: ["Ozocubu's Armour", "Icy armour boosts your AC; it shatters when you move."],
  swift: ["Swift", "You move faster. You'll be sluggish when it ends."],
  measured_pace: ["Measured Pace", "With no enemy in sight, you walk a little faster: 1% for each stack, building over 20 seconds, up to 40%. It ends when you see an enemy."],
  corroded: ["Corroded", "Your armour is weakened: -4 AC."],
  weak: ["Weakened", "Your melee attacks deal a third less damage."],
  lignified: ["Lignified", "You're a tree: you take half damage and are armoured, but can't move."],
  exhausted: ["Exhausted", "Too tired to go berserk again."],
  vulnerable: ["Vulnerable", "Your willpower is halved against hostile magic."],
  silenced: ["Silenced", "You can't cast spells or read scrolls."],
  deflect: ["Deflect Missiles", "Missiles are often deflected away from you."],
  netted: ["Caught", "You're tangled in a net or web; struggle to break free."],
  fogged: ["Fogged", "You are in thick smoke. Nobody can see further than two steps through it, and neither can you."],
  afraid: ["Afraid", "Terror makes you flee."],
  enkindled: ["Enkindled", "Your spells are much more powerful and can't fail."],
  trogs_hand: ["Trog's Hand", "Greatly increased regeneration and willpower."],
  fiery_armour: ["Fiery Armour", "Burning armour raises your AC and scorches attackers."],
  sentinel_mark: ["Sentinel's Mark", "Every monster on the level knows where you are."],
  passwall: ["Passwall", "You're passing through stone; extra AC while it lasts."],
  immotile: ["Immotile", "You can't move."],
  bound: ["Bound", "Bound in place by a sigil."],
  held: ["Held", "Something holds you in place."],
  pinned: ["Pinned", "You're pinned and can't move."],
  deaths_door: ["Death's Door", "You can't be brought below 1 HP, but healing does nothing."],
  death_channel: ["Death Channel", "Foes you slay rise as spectral servants."],
  animate_dead: ["Animate Dead", "Nearby corpses rise to fight for you."],
  fugue: ["Fugue of the Fallen", "Kills empower your melee with the souls of the fallen."],
  jinxbite: ["Jinxbite", "Sprites bite foes that attack you, sapping their willpower."],
  confusing_touch: ["Confusing Touch", "Your next melee hit confuses the target."],
  detonation_catalyst: ["Detonation Catalyst", "Your blasts detonate in larger explosions."],
  rending_blade: ["Rending Blade", "A spectral blade strikes alongside your attacks."],
  dimensional_bullseye: ["Dimensional Bullseye", "Your missiles curve toward the marked target."],
  phalanx: ["Phalanx", "Your beetle guards you: extra AC."],
  fortress_lock: ["Fortress", "You're braced like a fortress."],
  sticky_flame: ["Sticky Flame", "Burning liquid fire; moving puts it out."],
  blind: ["Blind", "You can barely see."],
  dazed: ["Dazed", "You lose some of your actions."],
  scorched: ["Scorched", "Your fire resistance is reduced."],
  englaciated: ["Englaciated", "Frozen and slowed."],
  petrified: ["Petrified", "You've been turned to stone."],
  heroism: ["Heroism", "Okawaru boosts your combat skills."],
  finesse: ["Finesse", "Okawaru speeds your attacks."],
  divine_shield: ["Divine Shield", "The Shining One shields you: extra SH."],
  divine_vigour: ["Divine Vigour", "Elyvilon raises your maximum HP and MP."],
  channel_energy: ["Channel Magic", "Sif Muna restores your magic over time."],
  black_torch: ["Black Torch", "Yredelemnul's torch burns your foes."],
  slaughter: ["Vessel of Slaughter", "Makhleb fills you with slaughter: stronger, faster attacks that heal you. Ends in the Crucible."],
  time_step: ["Out of Time", "Cheibriados has stepped you outside time."],
  serpents_lash: ["Serpent's Lash", "Wu Jian quickens your movement."],
  heavenly_storm: ["Heavenly Storm", "Wu Jian's storm empowers your martial attacks."],
  shackles: ["Fathomless Shackles", "Yredelemnul's shackles slow foes around you."],
  sanctuary: ["Sanctuary", "Zin's sanctuary: no fighting here."],
  slimify: ["Slimify", "Your next hits turn foes into slime allies."],
  ephemeral_shield: ["Ephemeral Shield", "A brief shield after casting: extra SH."],
  shroud_broken: ["Shroud Broken", "Your slime shroud is regrowing."],
  icemail_depleted: ["Icemail Melted", "Your icy envelope is reforming."],
  sanguine_armour: ["Sanguine Armour", "Your blood has hardened into armour: extra AC."],
  powered_by_death: ["Powered by Death", "Recent kills boost your regeneration."],
  trickster: ["Trickster", "Your hexes on nearby foes have earned you extra AC."],
  fanatic: ["Fanatic", "Recent kills have toughened your hide: extra AC."],
  acrobat: ["Acrobatic", "+15 evasion while moving or waiting."],
  beogh_challenge: ["Beogh's Challenge", "Slay the challenger to win Beogh's favour."],
  beogh_recruit: ["Recruit", "A defeated orc may join you."],
  beogh_vengeance: ["Vengeance", "Avenge your fallen apostle."],
  empowered: ["Empowered", "Your magic is empowered."],
  protected: ["Protected", "Your weapon protects you: +7 AC."],
  entangled: ["Entangled", "Vines hold you in place and squeeze you."],
  parrying: ["Parrying", "Extra SH as long as you keep attacking in melee."],
  devious: ["Devious", "Your stabs have earned you evasion and slaying: +3 each for every stab, up to +9. It lasts as long as you keep attacking in melee."],
  sundering: ["Sundering", "Your next blow does three times the damage and reaches further. Doing anything else loses it."],
};

/** Statuses shown with a red border (harmful). */
export const DEBUFFS = new Set([
  "slowed", "confused", "paralysed", "poison", "corroded", "weak", "lignified", "exhausted", "vulnerable", "silenced", "netted", "fogged",
  "afraid", "sentinel_mark", "immotile", "entangled", "bound", "held", "pinned", "blind", "dazed", "scorched", "englaciated", "sticky_flame", "petrified",
  "shroud_broken", "icemail_depleted",
]);

export function statusIconUrls(k: string): string[] {
  const ref = STATUS_ICONS[k] ?? (k.startsWith("form_") ? "abil:ABIL_END_TRANSFORMATION" : "");
  const [kind, id] = ref.split(":");
  if (kind === "spell") { const u = spellIcon(`SPELL_${id}`); return u ? [u] : []; }
  if (kind === "abil") { const u = abilityIcon(id); return u ? [u] : []; }
  if (kind === "tile") return [tileUrl(id)];
  if (kind === "item") return itemIcon({ uid: -1, cls: "potion", sub: id, quantity: 1, plus: 0 }, true);
  return [];
}

export function fmtTime(sec: number): string {
  if (sec >= 99.5 * 60) return "";
  if (sec >= 60) return `${Math.round(sec / 60)}m`;
  return `${Math.ceil(sec)}`;
}

export class Hud {
  private el = (id: string) => document.getElementById(id)!;
  private mini: CanvasRenderingContext2D;
  private uiTimer = 0;
  private miniTimer = 0;
  private hurtLevel = 0;
  bigMap = false;
  /** Longest remaining time seen per status (its full duration), and the icon element for each. */
  private buffMax = new Map<string, number>();
  private buffEls = new Map<string, { root: HTMLElement; sweep: HTMLElement; time: HTMLElement }>();
  private buffHover: string | null = null;

  constructor(private game: Game) {
    this.mini = (this.el("minimap") as HTMLCanvasElement).getContext("2d")!;
    this.el("hud").classList.remove("hidden");
  }

  attach(game: Game): void {
    this.game = game;
    const prev = game.hooks.playerHurt;
    game.hooks.playerHurt = (d) => {
      prev?.(d);
      this.hurtLevel = Math.min(1, this.hurtLevel + 0.25 + (d / Math.max(1, game.player.maxHp)) * 2);
    };
    const prevPick = game.hooks.pickedUp;
    game.hooks.pickedUp = (it) => {
      prevPick?.(it);
      this.showPickup(it);
    };
  }

  /** Brief toast near the lower centre of the screen; several stack and fade out on their own. */
  private showPickup(it: Item): void {
    const box = this.el("pickups");
    const col = itemColour(it, this.game.player, { inPack: false });
    const text = it.cls === "gold" ? `+${it.quantity} gold` : itemName(it) + (it.art ? " (artefact)" : "");
    const icons = itemIcon(it);
    const div = document.createElement("div");
    div.className = "pickup";
    div.innerHTML = (icons.length ? `<span class="icon">${icons.map((s) => `<img src="${s}" alt="">`).join("")}</span>` : `<span class="glyph">${esc(itemGlyph(it))}</span>`)
      + `<span style="color:${col}">${esc(text)}</span>`;
    box.appendChild(div);
    while (box.children.length > 6) box.firstElementChild!.remove();
    div.addEventListener("animationend", () => div.remove());
  }

  update(dt: number): void {
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.5);
    const p = this.game.player;
    const isLow = p.hp > 0 && p.hp < p.maxHp * 0.25;
    const low = isLow ? 0.25 + Math.sin(performance.now() / 200) * 0.1 : 0;
    this.el("hurt").style.opacity = String(Math.max(this.hurtLevel, low));
    this.el("lowhp").classList.toggle("hidden", !isLow);
    this.uiTimer -= dt;
    this.miniTimer -= dt;
    this.updateTarget();
    this.updateCastBar();
    if (this.uiTimer <= 0) {
      this.uiTimer = 0.1;
      if (!(this.game instanceof NetGame && this.game.watching)) syncActionBar(this.game);
      this.updateWatched();
      this.updateStats();
      this.updateMessages();
      this.updateQuickbar();
      this.updatePrompt();
    }
    if (this.miniTimer <= 0) {
      this.miniTimer = this.game.level.branch === "BRANCH_ABYSS" ? 0.07 : 0.2;
      this.drawMinimap();
    }
  }

  /** Fills while a spell is being cast; the spell goes off when it is full. */
  private updateCastBar(): void {
    const g = this.game, net = g instanceof NetGame ? g : undefined, to = (uid: number) => net?.mates.find((m) => m.uid === uid)?.name ?? "an ally";
    const c = g.casting ? { ...g.casting, what: DATA.spells[g.casting.id].name }
      : g.recall ? { ...g.recall, colour: 0x6080ff, what: `Teleporting to ${to(g.recall.to)}` }
      : g.waypointCast ? { ...g.waypointCast, colour: 0x60d0ff, what: `Travelling to ${waypointName(g.waypointCast.key)}` }
      : net?.incoming ? { ...net.incoming, colour: 0x6080ff, what: `${to(net.incoming.from)} is coming: keep still` } : undefined;
    const el = this.el("castbar");
    el.classList.toggle("hidden", !c);
    if (!c) return;
    const fill = el.firstElementChild as HTMLElement;
    fill.style.width = `${Math.max(0, Math.min(1, 1 - c.t / c.dur)) * 100}%`;
    fill.style.background = `#${c.colour.toString(16).padStart(6, "0")}`;
    el.lastElementChild!.textContent = c.what;
  }

  private bar(cur: number, max: number, colour: string, label: string): string {
    const pct = max > 0 ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0;
    return `<div class="bar"><div style="width:${pct}%;background:${colour}"></div><span>${label}</span></div>`;
  }

  private updateStats(): void {
    const g = this.game, p = g.player;
    const hpCol = p.hp < p.maxHp / 4 ? "#c02020" : p.hp < p.maxHp / 2 ? "#c0a020" : "#20a020";
    const w = p.equip.weapon;
    const statuses: string[] = [];
    this.updateBuffs();
    if (g.timeScale > 1) statuses.push(`<span style="color:#80ff80">Resting</span>`);
    if (g.sitting) statuses.push(`<span style="color:#80ff80">${g.sitting.phase === "down" ? "Sitting down" : g.sitting.phase === "sit" ? "Resting (helpless if attacked)" : "Getting up"}</span>`);
    if (g instanceof NetGame) this.updateParty(g);
    else { const bars = hiredBars(g.hired()); if (this.el("party").innerHTML !== bars) this.el("party").innerHTML = bars; }
    if (g.level.branch === "BRANCH_CRUCIBLE" && p.faith.crucibleDebt > 0) statuses.push(`<span style="color:#ff4020">Debt ${p.faith.crucibleDebt}</span>`);
    if (p.faith.duel) statuses.push(`<span style="color:#ffa040">Duel ${Math.max(0, Math.ceil(p.faith.duel.until - g.time))}s</span>`);
    this.el("statuses").innerHTML = statuses.join("");
    this.el("stats").innerHTML = `
      <div class="name">${esc(p.playerName)} the ${esc(p.species.name)} ${esc(p.job.name)}</div>
      ${this.bar(p.hp, p.maxHp, hpCol, `HP ${p.hp}/${p.maxHp}${p.drainedHp ? ` (-${p.drainedHp})` : ""}`)}
      ${this.bar(p.mp, p.maxMp, "#3050d0", `MP ${p.mp}/${p.maxMp}`)}
      ${this.bar(p.xpProgress(), 1, "#806020", `XL ${p.xl}  (${Math.floor(p.xpProgress() * 100)}% to next)`)}
      <div>AC <b>${p.armourClass()}</b>  EV <b>${p.evasion()}</b>  SH <b>${p.shield()}</b>   Str <b>${p.str()}</b> Int <b>${p.int()}</b> Dex <b>${p.dex()}</b></div>
      <div>Wp: <span style="color:${w ? itemColour(w, p, { inPack: false }) : "#fff"}">${w ? esc(itemName(w)) : "Unarmed"}</span></div>
      <div>Gold ${p.gold}  Runes ${p.runes.length}${p.hasOrb ? '  <span style="color:#ffd700">ORB</span>' : ""}  Time ${Math.floor(g.time)}s</div>
      ${p.god ? `<div>God: <span style="color:${godDef(p.god)?.colour ?? "#fff"}">${esc(p.god)}</span> ${p.god === "Xom" ? `<span class="muted">(${xomMood(p.faith.piety)})</span>` : `<span style="color:#ffd060;letter-spacing:1px">${pietyStars(p)}</span>`}</div>` : ""}`;
    this.el("place").textContent = `${DATA.branches[g.level.branch]?.longName ?? ""} — ${placeName(g.level.branch, g.level.depth)}`;
  }

  /** How many look over your shoulder. */
  private updateWatched(): void {
    const g = this.game, n = g instanceof NetGame && !g.watching ? g.watched : 0, text = n ? `\u{1F441} ${n} ${n === 1 ? "spectator" : "spectators"}` : "", el = this.el("watched");
    if (el.textContent !== text) el.textContent = text;
  }

  /** The health of those who are with you: your group, or in public your party and whoever is on the same floor. */
  private updateParty(g: NetGame): void {
    const me = g.player.uid, pvp = !!g.world.rules?.pvp;
    const who = g.mates.filter((m) => m.uid !== me && m.ally && (!["pve", "hcpve"].includes(g.world.rules?.mode ?? "") || m.level === g.level.key)).slice(0, 8);
    const c = g.convoy, leader = c && g.mates.find((m) => m.uid === c.leader)?.name;
    const way = !c ? "" : c.going ? `<div class="convoy">${g.held ? `Waiting for ${esc(g.held)}.` : `Travelling with ${c.leader === me ? "you in front" : esc(leader ?? "")}.`} Move to stop.</div>`
      : c.ready.includes(me) ? `<div class="convoy">Waiting for the others to agree to ${c.goal === "explore" ? "explore" : "travel"}...</div>`
      : `<div class="convoy ask">${esc(leader ?? "")} wants to ${c.goal === "explore" ? "explore" : `go to the stairs ${c.goal}`}. ${c.goal === "explore" ? "Shift" : c.goal === "down" ? "&gt;" : "&lt;"} to agree.</div>`;
    this.el("party").innerHTML = who.map((m) => `<div class="mate${m.over ? " dead" : ""}"><span>${esc(m.name)} <i>${m.xl}</i>${m.away ? " (away)" : m.over ? " (dead)" : m.sitting ? " (resting)" : m.level !== g.level.key ? ` (${esc(m.place)})` : ""}</span>`
      + `<div class="hp"><div style="width:${Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100))}%"></div></div></div>`).join("")
      + hiredBars(g.hired())
      + (pvp && g.invites.size ? `<div class="convoy ask">${esc([...g.invites].map((u) => g.mates.find((m) => m.uid === u)?.name ?? "Somebody").join(", "))} invites you to a party (P)</div>` : "") + way;
  }

  /**
   * WoW-style buff and debuff icons along the top: a dark shade sweeps clockwise over the icon as
   * the status runs out, with the seconds left in the corner. Refreshing a status resets the sweep.
   */
  private updateBuffs(): void {
    const p = this.game.player;
    const box = this.el("buffs");
    const live = new Set<string>();
    for (const [k, v] of p.status) {
      if (k.startsWith("_") || !(v > 0) || k === "shooting") continue;
      const lab = STATUS_LABELS[k] ?? (k.startsWith("form_") ? [k.slice(5) + " form", "#80ff80"] as [string, string] : undefined);
      if (!lab) continue;
      live.add(k);
      // Poison's value is its strength, and pace's its stacks, not a duration.
      const timed = k !== "poison" && k !== "measured_pace";
      const prev = this.buffMax.get(k) ?? 0;
      if (v > prev + 0.05) this.buffMax.set(k, v);
      const max = this.buffMax.get(k) ?? v;
      let e = this.buffEls.get(k);
      if (!e) {
        const root = document.createElement("div");
        root.className = `buff${DEBUFFS.has(k) ? " debuff" : ""}`;
        root.dataset.status = k;
        root.addEventListener("mouseenter", () => { this.buffHover = k; this.showBuffTip(); });
        root.addEventListener("mouseleave", () => { if (this.buffHover === k) { this.buffHover = null; this.el("bufftip").classList.add("hidden"); } });
        const urls = statusIconUrls(k);
        root.innerHTML = (urls.length ? urls.map((u) => `<img src="${u}" alt="">`).join("") : `<div class="badge" style="color:${lab[1]}">${esc(lab[0])}</div>`)
          + `<div class="sweep"></div><div class="time"></div>`;
        box.appendChild(root);
        e = { root, sweep: root.querySelector(".sweep") as HTMLElement, time: root.querySelector(".time") as HTMLElement };
        this.buffEls.set(k, e);
      }
      const gone = timed && max > 0 ? Math.max(0, Math.min(1, 1 - v / max)) : 0;
      e.sweep.style.background = gone > 0 ? `conic-gradient(rgba(0,0,0,0.68) 0turn ${gone}turn, transparent ${gone}turn 1turn)` : "";
      e.time.textContent = timed ? fmtTime(v) : k === "measured_pace" ? String(Math.round(v)) : String(Math.max(1, Math.round(v / 4)));
      e.root.classList.toggle("expiring", timed && v < 3 && max >= 6);
    }
    if (this.buffHover) this.showBuffTip();
    for (const [k, e] of this.buffEls) {
      if (live.has(k)) continue;
      e.root.remove();
      this.buffEls.delete(k);
      if (this.buffHover === k) { this.buffHover = null; this.el("bufftip").classList.add("hidden"); }
      this.buffMax.delete(k);
    }
  }

  /** Tooltip under the hovered buff: name, time left and what it does. */
  private showBuffTip(): void {
    const k = this.buffHover;
    const e = k && this.buffEls.get(k);
    const tip = this.el("bufftip");
    if (!k || !e) { tip.classList.add("hidden"); return; }
    const v = this.game.player.status.get(k) ?? 0;
    const info = STATUS_INFO[k] ?? (k.startsWith("form_") ? [`${k.slice(5)} form`, "You've taken on another form."] : [STATUS_LABELS[k]?.[0] ?? k, ""]);
    const left = k === "poison" ? `strength ${Math.max(1, Math.round(v / 4))}` : k === "measured_pace" ? `${Math.round(v)} stack${Math.round(v) === 1 ? "" : "s"}: +${Math.round(v)}% speed` : fmtTime(v) ? `${fmtTime(v)}${v < 60 ? "s" : ""} left` : "";
    const col = DEBUFFS.has(k) ? "#ff7070" : "#80ff80";
    tip.innerHTML = `${left ? `<span class="t">${left}</span>` : ""}<b style="color:${col}">${esc(info[0])}</b>${info[1] ? esc(info[1]) : ""}`;
    tip.classList.remove("hidden");
    const r = e.root.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${r.bottom + 6}px`;
  }

  private updateMessages(): void {
    const g = this.game;
    const recent = g.messages.slice(-9);
    this.el("messages").innerHTML = recent.map((m) => {
      const age = g.time - m.t;
      const op = Math.max(0.35, Math.min(1, 1.4 - age / 12));
      return `<div style="color:${CSS[m.colour] ?? m.colour};opacity:${op}">${esc(m.text)}${m.count > 1 ? ` x${m.count}` : ""}</div>`;
    }).join("");
  }

  private updateQuickbar(): void {
    const p = this.game.player;
    const q = p.quivered();
    const w = p.equip.weapon;
    const launcher = w?.cls === "weapon" && DATA.items.weapons[w.sub]?.skill === "SK_RANGED_WEAPONS";
    this.el("quickbar").innerHTML = `<div class="qb ${q || launcher ? "" : "empty"}"><span class="k">F</span>${launcher ? esc(itemName(w!)) : q ? esc(itemName(q)) : "nothing quivered"}</div>`;
  }

  private updatePrompt(): void {
    const g = this.game, p = g.player;
    const st = g.stairsHere();
    const items = g.level.itemsAt(tileX(p), tileY(p));
    const parts: string[] = [];
    if (st) parts.push(`[E] Take the ${st.label}`);
    if (items.length) parts.push(`[G] Pick up ${items.length === 1 ? itemName(items[0].item, { article: true }) : `${items.length} items`}`);
    const f = g.level.get(tileX(p), tileY(p));
    const shop = shopInReach(g), merc = mercInReach(g);
    if (!st && merc) parts.push(`[E] Hire ${merc.customName?.split(" ")[0] ?? "them"}`);
    else if (!st && shop) parts.push(shop.open ? `[E] Buy at ${g.shopAt(shop.x, shop.y)?.name ?? "the shop"}` : "This shop is closed.");
    else if (!st && f === F.ALTAR) parts.push(`You are standing at an altar of ${altarGod(g.level, tileX(p), tileY(p)) ?? "no god"}. Press E to kneel.`);
    const chest = chestInReach(g);
    if (chest && !st && !items.length) parts.push(chest.grand && !hasKey(g) ? "A grand treasure chest, locked. It needs a key." : `[E] ${chest.grand ? "Unlock" : "Open"} ${chestName(chest)}`);
    const lock = !st && !items.length && !chest ? lockInReach(g) : undefined;
    if (lock) parts.push(hasKey(g) ? `[E] Unlock the ${lockAt(g.level, lock[0], lock[1])?.kind === "cell" ? "cell door" : "door"}` : `The ${lockAt(g.level, lock[0], lock[1])?.kind === "cell" ? "cell door" : "door"} is locked. It needs a key.`);
    const lever = !st && !items.length && !lock ? leverInReach(g) : undefined;
    const piece = !st && !items.length && !lever && !chest ? pieceInReach(g) : undefined;
    if (lever) parts.push(pulled(g.level, lever[1]) ? "The lever is down." : "[E] Pull the lever");
    else if (piece) { const t = piecePrompt(g, piece); if (t) parts.push(t); }
    else if (!st && !items.length && !chest && waypointNear(g)) parts.push("[E] Use the waypoint");
    else if (!st && !items.length && !chest && fountainNear(g)) parts.push(fountainNear(g, true) ? "[E] Drink from the blessed fountain, or drop something into it" : "[E] Drink from the fountain");
    const trap = trapAt(g.level, tileX(p), tileY(p));
    if (trap?.type === "shaft") parts.push("[E / >] Jump down the shaft");
    else if (trap) parts.push(`You are standing on a ${trapName(trap)}.`);
    this.el("prompt").textContent = parts.join("    ");
    // What E or G would do here, for the button on a touch screen (ui/touch.ts).
    const first = parts.map((t) => /^\[(E|G|E \/ >)\] (.+)$/.exec(t)).find(Boolean);
    this.action = first ? { label: first[2], cmd: first[1] === "G" ? "pickup" : "interact" } : undefined;
  }

  /** What E (or G) would do where you stand, if anything. */
  action?: { label: string; cmd: "interact" | "pickup" };

  private updateTarget(): void {
    const g = this.game;
    const t = g.aimTarget;
    const ch = this.el("crosshair");
    if (!t) {
      ch.classList.remove("hot");
      this.el("target").innerHTML = "";
      return;
    }
    ch.classList.add("hot");
    const frac = t.hp / t.maxHp;
    const health = frac >= 1 ? "unharmed" : frac > 0.75 ? "lightly wounded" : frac > 0.5 ? "moderately wounded" : frac > 0.25 ? "heavily wounded" : "almost dead";
    const col = `#${colourOf(t.def.colour, 0xc0c0c0).toString(16).padStart(6, "0")}`;
    const state = t.rooted() ? "" : t.state === "asleep" ? ", asleep" : t.state === "wander" && t.team === "hostile" ? ", unaware" : t.state === "flee" ? ", fleeing" : "", venom = (t.status.get("poison") ?? 0) > 0 ? `, <span style="color:#80ff50">poisoned</span>` : "";
    const dist = Math.hypot(t.px - g.player.px, t.py - g.player.py).toFixed(1);
    this.el("target").innerHTML = `<span style="color:${col}">${esc(t.def.glyph)}</span> ${esc(t.name(false))} <span class="muted">(${health}${venom}${state}${t.team !== "player" ? "" : hostileTo(g.player, t) ? "" : ", ally"}${t.avatarOf ? `, level ${t.def.hd}` : ""}) ${dist}</span>`;
  }

  drawMinimap(): void {
    const g = this.game;
    const canvas = this.mini.canvas;
    const big = this.bigMap;
    // The big map as large as the screen allows; the small one smaller on a small screen.
    const scale = big ? Math.max(3, Math.min(9, Math.floor(Math.min((innerWidth - 20) / GXM, (innerHeight - 20) / GYM)))) : 3;
    const W = big ? GXM * scale : 240, H = big ? GYM * scale : 210;
    const shown = big ? 1 : Math.max(0.5, Math.min(1, innerHeight / 700));
    if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
    canvas.style.width = `${Math.round(W * shown)}px`;
    canvas.style.height = `${Math.round(H * shown)}px`;
    document.body.style.setProperty("--mini-h", `${Math.round(H * shown)}px`);
    document.body.style.setProperty("--mini-w", `${Math.round(W * shown)}px`);
    canvas.style.left = big ? `calc(50% - ${W / 2}px)` : "";
    canvas.style.right = big ? "auto" : "10px";
    canvas.style.top = big ? `calc(50% - ${H / 2}px)` : "10px";
    // The full map (Alt) is see-through so you can keep an eye on the world behind it.
    canvas.classList.toggle("big", big);
    drawMap(this.mini, g, scale, W, H, big);
  }
}

/** A name above a spot on the big map, in the current colour, kept inside the map. */
function mapName(ctx: CanvasRenderingContext2D, name: string, x: number, y: number): void {
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 3;
  const half = ctx.measureText(name).width / 2 + 3, tx = Math.max(half, Math.min(ctx.canvas.width - half, x)), ty = y < 22 ? y + 19 : y - 9;
  ctx.strokeText(name, tx, ty);
  ctx.fillText(name, tx, ty);
}

let snow: { c: HTMLCanvasElement; img: ImageData } | undefined;
/** Grey static over the whole map, new each time it is drawn. */
function drawStatic(ctx: CanvasRenderingContext2D, W: number, H: number, big: boolean): void {
  const grain = big ? 4 : 2, w = Math.ceil(W / grain), h = Math.ceil(H / grain);
  if (!snow || snow.c.width !== w || snow.c.height !== h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    snow = { c, img: new ImageData(w, h) };
  }
  const { c, img } = snow, d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.random() * 150 | 0;
    d[i] = v; d[i + 1] = v; d[i + 2] = v + 12; d[i + 3] = 255;
  }
  c.getContext("2d")!.putImageData(img, 0, 0);
  ctx.globalAlpha = big ? 0.6 : 1;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, 0, 0, W, H);
  ctx.globalAlpha = 1;
}

/** The map of the floor, W x H at scale pixels a square, into ctx: the page's minimap, or a video's (ui/videohud.ts). */
export function drawMap(ctx: CanvasRenderingContext2D, g: Game, scale: number, W: number, H: number, big: boolean): void {
  const l = g.level, p = g.player;
  if (big) ctx.clearRect(0, 0, W, H);
  else { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }
  // The Abyss can't be mapped: only static.
  if (l.branch === "BRANCH_ABYSS") { drawStatic(ctx, W, H, big); return; }
  ctx.globalAlpha = big ? 0.6 : 1;
  for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
    if (!l.explored[l.idx(x, y)]) continue;
    const f = l.get(x, y);
    let c: string;
    switch (f) {
      case F.FLOOR: c = "#3a3a3a"; break;
      case F.DOOR: case F.OPEN_DOOR: case F.RUNED_DOOR: c = "#a06a2a"; break;
      case F.STAIRS_DOWN: case F.BRANCH_DOWN: c = "#40ff60"; break;
      case F.STAIRS_UP: case F.EXIT_DUNGEON: case F.BRANCH_UP: c = "#60a0ff"; break;
      case F.SHALLOW_WATER: c = "#2a4a8a"; break;
      case F.DEEP_WATER: c = "#1a2a6a"; break;
      case F.LAVA: c = "#c03010"; break;
      case F.TREE: c = "#2a6a2a"; break;
      case F.ALTAR: c = godDef(l.altars.get(l.idx(x, y)))?.colour ?? "#ffffff"; break;
      case F.SHOP: c = "#ffd700"; break;
      case F.TRAP: c = "#c03030"; break;
      case F.STATUE: case F.FOUNTAIN: case F.GRATE: c = "#909090"; break;
      case F.BLESSED_FOUNTAIN: c = "#ffe890"; break;
      case F.WAYPOINT: c = "#60d0ff"; break;
      default: c = "#806a50";
    }
    ctx.fillStyle = c;
    ctx.fillRect(x * scale, y * scale, scale, scale);
  }
  ctx.globalAlpha = big ? 0.85 : 1;
  for (const fi of l.items) {
    if (!l.explored[l.idx(fi.x, fi.y)]) continue;
    ctx.fillStyle = fi.item.cls === "rune" || fi.item.cls === "orb" ? "#ff60ff" : "#b0b040";
    ctx.fillRect(fi.x * scale + scale / 4, fi.y * scale + scale / 4, Math.max(1, scale / 2), Math.max(1, scale / 2));
  }
  for (const c of l.chests ?? []) {
    if (c.open || !l.explored[l.idx(c.x, c.y)]) continue;
    ctx.fillStyle = c.enchanted ? "#ff80ff" : "#ffb020";
    ctx.fillRect(c.x * scale, c.y * scale, scale, scale);
  }
  for (const m of l.monsters) {
    if (!g.seen.has(m.uid)) continue;
    ctx.fillStyle = isKeeper(m) || isMerc(m) ? "#ffd700" : m.team === "player" ? (hostileTo(p, m) ? "#ff3030" : "#40ff40") : m.state === "asleep" ? "#a06060" : "#ff3030";
    ctx.fillRect(m.tx * scale, m.ty * scale, scale, scale);
  }
  ctx.globalAlpha = 1;
  // In Normal Mode, the ways into other branches, found or not; the big map names them.
  if (!g.hardcore) for (const s of l.stairs) {
    if (s.feat !== F.BRANCH_DOWN) continue;
    const x = (s.x + 0.5) * scale, y = (s.y + 0.5) * scale, r = big ? 6 : 3;
    ctx.fillStyle = "#000";
    ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
    ctx.fillStyle = "#ffa040";
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    if (big) mapName(ctx, DATA.branches[s.destBranch!]?.shortName ?? s.label ?? "", x, y);
  }
  // Allies, wherever on the level they are.
  if (g instanceof NetGame) for (const m of g.mates) {
    if (!m.ally || m.over || m.uid === p.uid || m.level !== l.key) continue;
    const body = l.monsters.find((o) => o.uid === m.uid), x = (body?.px ?? m.x + 0.5) * scale, y = (body?.py ?? m.y + 0.5) * scale, r = big ? 5 : 2.5;
    ctx.fillStyle = "#000";
    ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
    ctx.fillStyle = "#40ff40";
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    if (big) mapName(ctx, m.name, x, y);
  }
  // An X where you last died, with a dark edge so that it stands out on anything.
  if (g.lastDeath?.level === l.key) {
    const x = (g.lastDeath.x + 0.5) * scale, y = (g.lastDeath.y + 0.5) * scale, r = big ? 8 : 4.5;
    ctx.lineCap = "round";
    for (const [w, c] of big ? [[6, "#000"], [3, "#ff4040"]] as const : [[4, "#000"], [2, "#ff4040"]] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
      ctx.stroke();
    }
  }
  // player arrow
  const cx = p.px * scale, cy = p.py * scale;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.atan2(g.aimY, g.aimX) + Math.PI / 2);
  ctx.fillStyle = "#ffff40";
  ctx.beginPath();
  const s = Math.max(4, scale * 1.4);
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.6, s * 0.7);
  ctx.lineTo(-s * 0.6, s * 0.7);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

type OverlayKind = "inventory" | "spells" | "skills" | "character" | "help" | "gameover" | "select" | "shop" | "god" | "acquire" | "party" | "options" | "waypoints";

/** Parts of the inventory shown by themselves, by name, so that spectators can be shown the same. */
const BAGS: Record<string, (i: Item) => boolean> = {
  potions: (i) => i.cls === "potion",
  usable: (i) => i.cls === "wand" || i.cls === "misc" || i.cls === "talisman",
};
/** The menus spectators see too. Options, help and the party are the player's own business. */
const SHOWN: OverlayKind[] = ["inventory", "spells", "skills", "character", "select", "shop", "god", "acquire", "waypoints"];

/** What the party screen can do besides commands. */
export interface PartyHost { following(): number; follow(uid: number): void; leave(): void; again(): void; ping(): number; muted(uid: number): boolean; mute(uid: number): void; addBot(): void; dropBot(id: string): void }

export class Overlays {
  kind: OverlayKind | null = null;
  private root = document.getElementById("overlay")!;
  private selected: Item | null = null;
  private filter: ((i: Item) => boolean) | null = null;
  private bag = "";
  /** Told what is on the screen whenever that changes, for spectators. */
  onShown?: (m: MenuShown | null) => void;
  /** Showing what somebody else has open: look, don't touch. */
  private looking = false;
  private selectCb: ((i: Item | string | undefined) => void) | null = null;
  private selectTitle = "";
  private selectOptions: { key: string; label: string; value: Item | string }[] = [];
  private shop: Shop | null = null;
  /** God shown on the god screen, and whether you're kneeling at their altar. */
  private godName = "";
  private atAltar = false;
  private acquiring: { scroll: Item; offer: Item[]; sel: number; after?: () => void } | null = null;
  private shopSel = -1;
  private lastShopClick = { i: -1, t: 0 };
  /** The spell or ability whose details are unfolded. */
  private info = "";
  /** Set when playing with others. */
  party?: PartyHost;
  ended?: End;
  /** Single player: the card of a won run. */
  winStats?: RunStats;
  private card?: { s: RunStats; c: HTMLCanvasElement };
  /** Back to playing, and to the main menu. */
  resume?: () => void;
  toMain?: () => void;
  /** Something has changed that may be on the screen. */
  stale = false;
  private pressed = false;
  private drawn: OverlayKind | null = null;
  onClose?: () => void;
  onOpen?: () => void;
  onAction?: () => void;
  onError?: () => void;

  private invHost(): InventoryHost {
    const self = this;
    return {
      game: this.game,
      get selected() { return self.selected; },
      set selected(v) { self.selected = v; },
      filter: this.filter,
      act: (act, item, arg) => {
        this.selected = item;
        this.action(act, arg, true);
        return this.kind === "inventory";
      },
      rerender: () => this.render(),
      error: () => this.onError?.(),
    };
  }

  constructor(private game: Game, private hud: Hud) {
    this.root.addEventListener("mousedown", (e) => { e.stopPropagation(); this.pressed = true; });
    window.addEventListener("mouseup", () => { this.pressed = false; });
    this.root.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Redraw what the server has changed, but not under the player's hands. */
  refresh(): void {
    if (!this.stale || !this.kind || this.pressed || DRAG.payload || this.root.classList.contains("dragging")) return;
    this.stale = false;
    if (["inventory", "spells", "skills", "character", "shop", "party", "waypoints"].includes(this.kind)) this.render();
  }

  shopChanged(s: Shop): void {
    if (this.shop && this.shop.x === s.x && this.shop.y === s.y) { this.shop = s; this.shopSel = Math.min(this.shopSel, s.stock.length - 1); this.stale = true; }
  }

  attach(game: Game): void {
    this.game = game;
  }

  get open(): boolean {
    return this.kind !== null;
  }

  show(kind: OverlayKind, bag?: string): void {
    if (!this.kind) this.onOpen?.();
    this.kind = kind;
    this.bag = bag ?? "";
    this.filter = (bag && BAGS[bag]) || null;
    this.selected = null;
    this.game.paused = kind !== "gameover" && !this.game.world.shared;
    if (document.pointerLockElement) document.exitPointerLock();
    this.root.classList.remove("hidden");
    this.render();
  }

  close(): void {
    if (this.kind === "gameover") return;
    if (this.kind === "acquire" && this.acquiring) {
      // Backing out: the scroll is kept, and so is its offer.
      const { after } = this.acquiring;
      this.acquiring = null;
      this.game.msg("You put the scroll away. Its offer will wait for you.", "lightgrey");
      if (after) { after(); return; }
    }
    this.kind = this.drawn = null;
    this.selectCb = null;
    this.looking = false;
    this.root.classList.add("hidden");
    this.root.classList.remove("looking");
    this.root.innerHTML = "";
    this.game.paused = false;
    this.onShown?.(null);
    this.onClose?.();
  }

  /** A long list to look through, such as the cheats' (cheats.ts). */
  listing(text: string): void {
    this.selectTitle = text;
    this.selectOptions = [{ key: "e", label: "Put it away", value: "" }];
    this.selectCb = () => {};
    this.selectMore = {};
    this.listed = true;
    this.show("select");
  }
  private listed = false;
  private selectMore: { desc?: string; noCancel?: boolean } = {};

  /** `more.desc`: words (HTML) under the title; `more.noCancel`: no Cancel button, though Esc still answers with nothing. */
  select(title: string, options: { key: string; label: string; value: Item | string }[], cb: (v: Item | string | undefined) => void, more?: { desc?: string; noCancel?: boolean }): void {
    this.listed = false;
    this.selectMore = more ?? {};
    this.selectTitle = title;
    this.selectOptions = options;
    this.selectCb = cb;
    this.show("select");
  }

  handleKey(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    if (this.looking) return false;
    // E, which opened the waypoints, closes them too.
    if (e.key === "Escape" || (this.kind === "waypoints" && e.key.toLowerCase() === "e" && !e.ctrlKey && !e.repeat)) {
      if (this.kind === "select" && this.selectCb) {
        const cb = this.selectCb;
        this.selectCb = null;
        this.close();
        cb(undefined);
        return true;
      }
      this.close();
      return true;
    }
    if (this.kind === "acquire" && this.acquiring) {
      const a = this.acquiring, n = a.offer.length, i = e.key.length === 1 ? e.key.charCodeAt(0) - 97 : -1;
      if (i >= 0 && i < n) a.sel = i;
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") a.sel = (a.sel + 1) % n;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") a.sel = (a.sel + n - 1) % n;
      else if (e.key === "Enter") { this.finishAcquire(); return true; }
      else return true;
      this.render();
      return true;
    }
    if (this.kind === "shop" && this.shop) {
      if (/^[a-z]$/.test(e.key) && !e.ctrlKey) {
        const i = e.key.charCodeAt(0) - 97;
        if (i < this.shop.stock.length) { this.shopSel = i; this.render(); }
        return true;
      }
      if (e.key === "Enter" && this.shopSel >= 0) { this.buy(this.shopSel); return true; }
    }
    if (this.kind === "inventory" && /^[a-zA-Z]$/.test(e.key) && !e.ctrlKey) {
      const p = this.game.player;
      // With an item selected: w = wear/wield/put on (or take off), q = quaff (or quiver a missile),
      // r = read, e = evoke and d = drop.
      const sel = this.selected && p.inventory.includes(this.selected) ? this.selected : null;
      if (sel && ["w", "d", "q", "r", "e"].includes(e.key)) {
        const can = isUsable(sel);
        const refuse = (msg: string) => { this.game.msg(msg, "darkgrey"); this.onError?.(); };
        if (e.key === "d") this.action("drop");
        else if (e.key === "q") {
          if (sel.cls === "potion") this.action("quaff");
          else if (can.includes("quiver")) this.action("quiver");
          else refuse("You can't drink or quiver that!");
        } else if (e.key === "r") {
          if (can.includes("read")) this.action("read");
          else refuse("You can't read that!");
        } else if (e.key === "e") {
          if (can.includes("evoke")) this.action("evoke");
          else refuse("You can't evoke that!");
        }
        else if (p.isEquipped(sel)) this.action("remove");
        else if (isUsable(sel).some((a) => ["wield", "wear", "put on"].includes(a))) this.action("equip");
        else { this.game.msg("You can't wear or wield that.", "darkgrey"); this.onError?.(); }
        return true;
      }
      const idx = e.key >= "a" ? e.key.charCodeAt(0) - 97 : e.key.charCodeAt(0) - 65 + 26;
      const it = p.inventory[idx];
      if (it && (!this.filter || this.filter(it))) {
        this.selected = it;
        this.render();
      }
      return true;
    }
    if (this.kind === "select" && e.key.length === 1) {
      const o = this.selectOptions.find((x) => x.key === e.key);
      if (o) this.choose(o.value);
      return true;
    }
    if (["KeyI", "Tab", "KeyZ", "KeyM", "KeyC", "F1", ...(this.kind === "party" ? ["KeyP"] : [])].includes(e.code) && this.kind !== "select") {
      this.close();
      return true;
    }
    return true;
  }

  private choose(v: Item | string): void {
    const cb = this.selectCb;
    this.selectCb = null;
    this.close();
    cb?.(v);
  }

  render(): void {
    const k = this.kind;
    if (!k) return;
    let html = "";
    if (k === "inventory") html = renderInventory(this.invHost());
    else if (k === "spells") html = this.renderSpells();
    else if (k === "skills") html = this.renderSkills();
    else if (k === "character") html = this.renderCharacter();
    else if (k === "help") html = this.renderHelp();
    else if (k === "gameover") html = this.renderGameOver();
    else if (k === "select") html = this.renderSelect();
    else if (k === "shop") html = this.renderShop();
    else if (k === "god") html = this.renderGod();
    else if (k === "acquire") html = this.renderAcquire();
    else if (k === "party") html = this.renderParty();
    else if (k === "options") html = this.renderOptions();
    else if (k === "waypoints") html = this.renderWaypoints();
    const scroll = this.drawn === k ? [".panel", ".details", ".bag-pane"].map((s) => this.root.querySelector(s)?.scrollTop ?? 0) : undefined;
    this.drawn = k;
    this.root.innerHTML = `<div class="panel${k === "inventory" ? " inv-panel" : k === "shop" || k === "god" || k === "acquire" ? " shop-panel" : ""}">${html}</div>`;
    this.bind();
    if (k === "inventory") bindInventory(this.root, this.invHost());
    if (k === "options") bindOptions(this.root);
    if (k === "gameover") this.mountWin();
    scroll?.forEach((y, i) => { const el = this.root.querySelector([".panel", ".details", ".bag-pane"][i]); if (el && y) el.scrollTop = y; });
    if (!this.looking) this.onShown?.(this.shown());
    else this.root.querySelector(".panel")?.insertAdjacentHTML("afterbegin", `<div class="looking-at">${esc(this.game.player.playerName)} has this open</div>`);
  }

  /** What is open, as spectators are told it. */
  private shown(): MenuShown | null {
    const k = this.kind;
    if (!k || !SHOWN.includes(k)) return null;
    const m: MenuShown = { k };
    if (k === "inventory") { if (this.bag) m.bag = this.bag; if (this.selected) m.sel = this.selected.uid; }
    if (k === "shop" && this.shop) { m.x = this.shop.x; m.y = this.shop.y; m.sel = this.shopSel; }
    if (k === "god") { m.god = this.godName; if (this.atAltar) m.altar = 1; }
    if (k === "select") { m.title = this.selectTitle; m.opts = this.selectOptions.map((o) => `${o.key}) ${o.label}`); }
    if (k === "acquire" && this.acquiring) { m.title = "Acquirement"; m.opts = this.acquiring.offer.map((i) => itemName(i, { article: true })); m.sel = this.acquiring.sel; }
    if ((k === "spells" || k === "skills") && this.info) m.info = this.info;
    return m;
  }

  /** Show what a player you are watching has open (or nothing). */
  mirror(m: MenuShown | null): void {
    if (!m) { if (this.looking) this.close(); return; }
    if (this.kind && !this.looking) return;
    this.looking = true;
    this.root.classList.add("looking");
    const p = this.game.player, k = m.k as OverlayKind;
    this.info = m.info ?? "";
    if (k === "shop") {
      const s = this.game.level.shops.get(this.game.level.idx(m.x ?? 0, m.y ?? 0));
      if (!s) return;
      this.shop = s;
      this.shopSel = Math.min(m.sel ?? -1, s.stock.length - 1);
    }
    if (k === "god") { this.godName = m.god ?? ""; this.atAltar = !!m.altar; }
    if (k === "select" || k === "acquire") {
      // Only the words: the choice is theirs.
      this.selectTitle = `${m.title ?? ""}`;
      this.selectOptions = (m.opts ?? []).map((label, i) => ({ key: "", label: i === m.sel ? `▶ ${label}` : label, value: String(i) }));
      this.selectCb = () => {};
    }
    const was = this.kind;
    this.kind = k === "acquire" ? "select" : k;
    this.bag = m.bag ?? "";
    this.filter = (this.bag && BAGS[this.bag]) || null;
    this.selected = p.inventory.find((i) => i.uid === m.sel) ?? null;
    if (!was) this.onOpen?.();
    this.root.classList.remove("hidden");
    this.render();
  }

  private bind(): void {
    this.root.querySelectorAll<HTMLElement>("[data-item]").forEach((el) => {
      el.onclick = () => {
        const uid = Number(el.dataset.item);
        this.selected = this.game.player.inventory.find((i) => i.uid === uid) ?? null;
        this.render();
      };
    });
    this.root.querySelectorAll<HTMLElement>("[data-act]").forEach((el) => {
      el.onclick = () => this.action(el.dataset.act!, el.dataset.arg);
    });
    this.root.querySelectorAll<HTMLElement>("[data-choose]").forEach((el) => {
      el.onclick = () => {
        const o = this.selectOptions[Number(el.dataset.choose)];
        if (o) this.choose(o.value);
      };
    });
    this.root.querySelectorAll<HTMLElement>("[data-acquire]").forEach((el) => {
      el.onclick = () => {
        if (!this.acquiring) return;
        this.acquiring.sel = Number(el.dataset.acquire);
        this.render();
      };
    });
    this.root.querySelectorAll<HTMLElement>("[data-shop]").forEach((el) => {
      el.onclick = () => {
        const i = Number(el.dataset.shop);
        const now = performance.now();
        // The panel re-renders on click, so detect double-clicks by timing.
        if (this.lastShopClick.i === i && now - this.lastShopClick.t < 400) { this.lastShopClick = { i: -1, t: 0 }; this.buy(i); return; }
        this.lastShopClick = { i, t: now };
        this.shopSel = i;
        this.render();
      };
    });
    this.root.querySelectorAll<HTMLElement>("[data-drag-spell], [data-drag-ability]").forEach((el) => {
      el.addEventListener("dragstart", (e) => {
        DRAG.payload = el.dataset.dragSpell ? { k: "spell", id: el.dataset.dragSpell } : { k: "ability", id: el.dataset.dragAbility! };
        e.dataTransfer?.setData("text/plain", el.dataset.dragSpell ?? el.dataset.dragAbility ?? "");
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      el.addEventListener("dragend", () => { DRAG.payload = null; });
    });
  }

  private action(what: string, arg?: string, noRender = false): void {
    const g = this.game, it = this.selected, who = Number(arg);
    if (what === "buy") { this.buy(this.shopSel); return; }
    if (what === "acquire") { this.finishAcquire(); return; }
    if (what !== "close") this.onAction?.();
    switch (what) {
      case "close": this.close(); return;
      case "restart": location.reload(); return;
      case "savecard": { const s = this.wonStats(); if (s) void saveCard(s, this.card?.s === s ? this.card.c : undefined); return; }
      case "carryon":
        // Public Co-op: the card has been seen, and you go on.
        this.ended = this.winStats = this.card = undefined;
        this.kind = this.drawn = null;
        this.root.classList.add("hidden");
        return;
      case "options": case "help": case "party": this.show(what); return;
      case "resume": this.resume?.(); return;
      case "main": this.toMain?.(); return;
      case "equip": if (it) act(g, { k: "equip", item: it.uid, slot: arg }); break;
      // Using items keeps the inventory open (the selection moves on once a stack runs out). A scroll may ask for a target first.
      case "remove": case "quaff": case "read": case "evoke": case "quiver": if (it) act(g, { k: what, item: it.uid }); break;
      case "throw": if (it) { this.close(); act(g, { k: "throw", item: it.uid }); return; } break;
      case "drop": if (it) { act(g, { k: "drop", item: it.uid }); this.selected = null; } break;
      case "memorise": if (arg) act(g, { k: "memorise", spell: arg }); break;
      case "cast": if (arg) { this.close(); g.castSpell(Number(arg)); return; } break;
      case "use-ability": if (arg) { this.close(); act(g, { k: "ability", id: arg }); return; } break;
      case "join":
        if (this.godName && act(g, { k: "join", god: this.godName })) { if (!g.remote) syncActionBar(g); this.close(); return; }
        this.onError?.();
        break;
      case "train": if (arg) act(g, { k: "train", skill: arg }); break;
      case "spellup": act(g, { k: "spellup", i: Number(arg) }); break;
      case "info": this.info = this.info === arg ? "" : arg ?? ""; break;

      case "follow": this.close(); this.party?.follow(who); return;
      case "recall": this.close(); act(g, { k: "recall", who }); return;
      case "waypoint": if (arg) { this.close(); act(g, { k: "waypoint", place: arg }); } return;
      case "invite": case "accept": case "decline": act(g, { k: what, who }); break;
      case "mute": this.party?.mute(who); break;
      case "add-bot": this.party?.addBot(); break;
      case "drop-bot": if (arg) this.party?.dropBot(arg); break;
      case "leave-party": act(g, { k: "leaveParty" }); break;
      case "leave": this.party?.leave(); return;
      case "again": this.party?.again(); return;
    }
    if (!noRender) this.render();
  }

  askReadTarget(kind: NonNullable<ReadResult["needsTarget"]>, scroll?: Item): void {
    // Pick the target, then come back to the inventory.
    const after = this.kind === "inventory" ? () => this.show("inventory") : undefined;
    if (kind === "acquirement") {
      if (!scroll) return;
      this.acquiring = { scroll, offer: acquirementOffer(this.game.player), sel: 0, after };
      this.show("acquire");
      return;
    }
    const p = this.game.player;
    const letters = (i: Item) => p.letterOf(i);
    let opts: { key: string; label: string; value: Item | string }[] = [];
    let title = "";
    if (kind === "identify") {
      title = "Identify which item?";
      opts = p.inventory.filter((i) => !ID.isKnown(i)).map((i) => ({ key: letters(i), label: itemName(i), value: i }));
    } else if (kind === "enchant_weapon" || kind === "brand_weapon") {
      title = kind === "enchant_weapon" ? "Enchant which weapon?" : "Brand which weapon?";
      opts = p.inventory.filter((i) => i.cls === "weapon").map((i) => ({ key: letters(i), label: itemName(i), value: i }));
    } else if (kind === "enchant_armour") {
      title = "Enchant which armour?";
      opts = p.inventory.filter((i) => canEnchantArmour(p, i)).map((i) => ({ key: letters(i), label: itemName(i), value: i }));
    } else if (kind === "amnesia") {
      title = "Forget which spell?";
      opts = p.spells.map((s, i) => ({ key: String(i + 1), label: DATA.spells[s]?.name ?? s, value: s }));
    }
    if (!opts.length) {
      this.game.msg(kind === "identify" ? "You have nothing to identify." : "You have nothing suitable.", "darkgrey");
      if (after) this.render();
      return;
    }
    this.select(title, opts, (v) => {
      act(this.game, { k: "target", kind, ...(typeof v === "string" ? { spell: v } : v ? { item: v.uid } : {}) });
      after?.();
    });
  }

  private renderAcquire(): string {
    const p = this.game.player, { offer, sel } = this.acquiring!;
    const icon = (it: Item) => {
      const layers = itemIcon(it, true);
      return layers.length ? `<span class="shop-ic">${layers.map((src) => `<img src="${src}" alt="">`).join("")}</span>` : `<span class="shop-ic glyph">${esc(itemGlyph(it))}</span>`;
    };
    const name = (it: Item) => (it.cls === "gold" ? `${it.quantity} gold pieces` : itemName(it, { known: true }));
    const it = offer[sel];
    let html = `<h2>Scroll of acquirement <span class="muted">— choose one item to keep</span></h2>`
      + `<div class="muted">Click a card or press its letter to inspect it, then Enter or Acquire to take it. The scroll is only used up when you do.</div><div class="acquire-cards">`;
    offer.forEach((o, i) => {
      html += `<div class="acquire-card${i === sel ? " sel" : ""}${o.art ? " art" : ""}" data-acquire="${i}"><span class="letter">${String.fromCharCode(97 + i)}</span>${icon(o)}`
        + `<span class="acquire-cls">${o.cls === "staff" ? "magical staff" : o.cls}</span><span class="acquire-name" style="color:${itemColour(o, p, { inPack: false })}">${esc(name(o))}</span></div>`;
    });
    // What it would replace, to compare with.
    const worn = [...new Set(equipSlotsFor(it, p).map((s) => p.equip[s]).filter((x): x is Item => !!x))];
    const desc = it.cls === "gold" ? `A heap of gold. You have ${p.gold} gold pieces.` : itemDescription(it, true);
    return html + `</div><div class="desc-head">${icon(it)}<b>${esc(name(it))}</b></div>`
      + (worn.length ? `<div class="muted">You're using: ${worn.map((x) => esc(itemName(x))).join(", ")}</div>` : "")
      + `<div class="actions"><button data-act="acquire">Acquire (Enter)</button><button data-act="close">Not now (Esc)</button></div>`
      + `<div class="desc acquire-desc">${esc(desc)}</div>`;
  }

  private finishAcquire(): void {
    const a = this.acquiring;
    if (!a) return;
    this.acquiring = null;
    this.close();
    if (act(this.game, { k: "acquire", scroll: a.scroll.uid, choice: a.offer[a.sel].uid })) this.onAction?.();
  }

  private renderShop(): string {
    const g = this.game, p = g.player, s = this.shop!;
    const ident = shopIdentifies(s.type);
    // What can be told of it before it is bought.
    const unknown = (it: Item) => soldUnidentified(it, s), gear = (it: Item) => it.cls === "weapon" || it.cls === "armour";
    const seen = (it: Item): Item => (unknown(it) && gear(it) ? { ...it, brand: undefined, plus: 0, art: undefined } : it);
    const tag = (it: Item) => (unknown(it) ? ` <span class="unid">unidentified</span>` : "");
    const icon = (it: Item) => {
      const layers = itemIcon(it, ident), q = unknown(it) ? `<b class="unid-q">?</b>` : "";
      return layers.length ? `<span class="shop-ic">${layers.map((src) => `<img src="${src}" alt="">`).join("")}${q}</span>` : `<span class="shop-ic glyph">${esc(itemGlyph(it))}${q}</span>`;
    };
    let html = `<h2>${esc(s.name)} <span class="muted">— you have <span style="color:#ffd700">${p.gold} gold</span></span></h2>`;
    html += `<div class="muted">${esc(s.keeper)} ${ident ? "greets you." : "eyes you warily."} Click or press a letter to inspect; double-click, Enter or Buy to purchase. Esc to leave.</div>`;
    if (s.stock.some(unknown)) html += `<div class="unid-note"><b>?</b> Antiques are sold unidentified: what is marked like this may be better or worse than it looks.</div>`;
    if (!s.stock.length) html += `<div class="desc">"I'm afraid I'm all sold out," says ${esc(s.keeper)}.</div>`;
    html += `<div class="shop-list">`;
    s.stock.forEach((it, i) => {
      const price = itemPrice(it, s);
      const afford = price <= p.gold;
      html += `<div class="shop-row${i === this.shopSel ? " sel" : ""}" data-shop="${i}"><span class="letter">${String.fromCharCode(97 + i)}</span>${icon(it)}`
        + `<span class="shop-name" style="color:${itemColour(seen(it), p, { inPack: false })}">${esc(shopItemName(it, s))}${tag(it)}</span><span class="shop-price" style="color:${afford ? "#ffd700" : "#ff6060"}">${price} gp</span></div>`;
    });
    html += `</div>`;
    const it = s.stock[this.shopSel];
    if (it) {
      const price = itemPrice(it, s);
      const odd = /^(runed|glowing) /.test(shopItemName(it, s)), hint = unknown(it) && gear(it) ? `${odd ? "Something about it is out of the ordinary. " : ""}You find out what enchantment it has, if any, once it is yours.` : "";
      html += `<div class="desc-head">${icon(it)}<b>${esc(shopItemName(it, s))}</b>${tag(it)}</div>${hint ? `<div class="unid-note">${hint}</div>` : ""}<div class="desc">${esc(itemDescription(seen(it), ident))}</div>`
        + `<div class="actions"><button data-act="buy" ${price > p.gold ? "disabled" : ""}>Buy for ${price} gold</button><button data-act="close">Leave (Esc)</button></div>`;
    } else html += `<div class="actions"><button data-act="close">Leave (Esc)</button></div>`;
    return html;
  }

  showShop(shop: Shop): void {
    this.shop = shop;
    this.shopSel = shop.stock.length ? 0 : -1;
    this.show("shop");
  }

  private buy(i: number): void {
    if (!this.shop) return;
    if (this.game.buyFromShop(this.shop, i)) {
      this.onAction?.();
      this.shopSel = Math.min(i, this.shop.stock.length - 1);
    } else this.onError?.();
    this.render();
  }

  /** Show a god: at an altar (with the option to join) or your own god (^). */
  showGod(god: string, atAltar: boolean): void {
    this.godName = god;
    this.atAltar = atAltar;
    this.show("god");
  }

  private renderGod(): string {
    const p = this.game.player;
    const d = GOD_BY_NAME.get(this.godName);
    if (!d) {
      let html = `<h2>Religion</h2><div class="desc">You are not religious. Kneel at an altar (E) to learn about a god and join them; the Ecumenical Temple, a few levels down the Dungeon, has altars to most gods.</div>`;
      const pen = Object.entries(p.faith.penance);
      if (pen.length) html += `<h3>Penance</h3><div>${pen.map(([g2, n]) => `${esc(g2)}: ${n}`).join(", ")}</div>`;
      return html + `<div class="actions"><button data-act="close">Close (Esc)</button></div>`;
    }
    const low = d.name.toLowerCase();
    const yours = p.god === d.name;
    const txt = (k: string) => esc(DATA.descriptions[k] ?? "").replace(/\n(?!\n)/g, " ").replace(/\n\n/g, "<br><br>");
    let html = `<h2><img class="altar-ic" src="${picture(`tiles/dngn/altars/${d.tile}.png`)}" alt=""> <span style="color:${d.colour}">${esc(d.title.charAt(0).toUpperCase() + d.title.slice(1))}</span>`
      + `${yours ? ` <span class="muted">— your god</span>` : ""}</h2>`;
    if (yours) html += `<div><b>${esc(pietyDescription(p))}</b> <span style="color:#ffd060;letter-spacing:2px">${pietyStars(p)}</span></div>`;
    if (yours) html += godDetails(p);
    html += `<div class="desc">${txt(low)}</div>`;
    html += `<h3>Likes and dislikes</h3><div>${esc(d.title.charAt(0).toUpperCase() + d.title.slice(1))} likes it when ${esc(d.likes)}.${d.hates ? ` Hates it when ${esc(d.hates)}.` : ""}</div>`;
    const invs = ABILITIES.filter((a) => a.god === d.name);
    const rankStars = (r: number) => (r <= 1 ? "·" : "*".repeat(Math.min(6, r - 1)));
    html += `<h3>Powers</h3><table>`;
    for (const [r, t] of [...d.passives].sort((a, b) => a[0] - b[0])) html += `<tr><td style="color:#ffd060">${rankStars(r)}</td><td colspan="3">${esc(t)}</td></tr>`;
    for (const a of [...invs].sort((x, y) => (x.rank ?? 0) - (y.rank ?? 0))) {
      const have = yours && a.has(p);
      const cost = [a.piety ? `${a.piety} piety` : "", a.gold ? `${a.gold(p)} gold` : "", `${a.cooldown}s`].filter(Boolean).join(", ");
      html += `<tr${have ? "" : ' class="muted"'}><td style="color:#ffd060">${rankStars(a.rank ?? 0)}</td><td><b>${esc(a.name)}</b></td><td class="muted">${cost}</td>`
        + `<td style="white-space:normal">${esc(a.desc)}</td><td>${this.infoButton(a.id)}</td></tr>${this.infoRow(a.id, 5)}`;
    }
    html += `</table>`;
    if (!invs.length && d.name === "Xom") html += `<div class="muted">Xom grants no invocations, but acts on a whim.</div>`;
    const wrath = DATA.descriptions[`${low} wrath`];
    if (wrath && !yours) html += `<h3>Wrath</h3><div class="muted">${txt(`${low} wrath`)}</div>`;
    if ((p.faith.penance[d.name] ?? 0) > 0) html += `<div style="color:#ff6060">${esc(d.name)} is still angry with you (penance ${p.faith.penance[d.name]}).</div>`;
    html += `<div class="actions">`;
    if (this.atAltar && !yours) {
      const why = cantJoin(p, d.name);
      if (why) html += `<span style="color:#ff8080">${esc(why)}</span> `;
      else html += `<button data-act="join">${p.god ? `Abandon ${esc(p.god)} and join ${esc(d.name)}` : `Join ${esc(d.name)}`}</button>`;
    }
    return html + `<button data-act="close">Close (Esc)</button></div>`;
  }

  private renderSelect(): string {
    // Something to read: the words themselves, and only a way to put it away.
    if (this.selectOptions.length === 1 && this.selectOptions[0].value === "" && this.selectTitle.length > 40)
      return `<div class="reading${this.listed ? " listing" : ""}">${esc(this.selectTitle)}</div><div class="actions"><button data-choose="0">Put it away (E or Esc)</button></div>`;
    const more = this.selectMore;
    return `<h2>${esc(this.selectTitle)}</h2>${more.desc ? `<div class="desc">${more.desc}</div>` : ""}` + this.selectOptions.map((o, i) =>
      `<div class="row" data-choose="${i}"><span class="letter">${esc(o.key)}</span><span${typeof o.value === "string" ? "" : ` style="color:${itemColour(o.value, this.game.player)}"`}>${esc(o.label)}</span></div>`).join("")
      + (more.noCancel ? "" : `<div class="actions"><button data-act="close">Cancel (Esc)</button></div>`);
  }

  private infoButton(id: string): string {
    return `<button class="info" data-act="info" data-arg="${id}" title="What does it do?">${this.info === id ? "[hide]" : "[info]"}</button>`;
  }

  /** The details of a spell or ability as a row of their own, if they are unfolded. */
  private infoRow(id: string, cols: number): string {
    if (this.info !== id) return "";
    const a = ABILITIES.find((x) => x.id === id);
    return `<tr class="inforow"><td colspan="${cols}">${a ? abilityInfo(this.game.player, a) : spellInfo(this.game.player, id)}</td></tr>`;
  }

  private renderSpells(): string {
    const g = this.game, p = g.player;
    const icon = (src: string | undefined) => (src ? `<img class="sp-ic" src="${src}" alt="">` : `<span class="sp-ic"></span>`);
    let html = `<h2>Spells &amp; Abilities <span class="muted">— ${p.spellLevelsFree()} of ${p.spellLevelsTotal()} spell levels free. Drag a row onto the action bar below.</span></h2>`;
    html += `<table><tr class="muted"><td></td><td>Spell</td><td>Schools</td><td>Lvl</td><td>Fail</td><td>Power</td><td></td></tr>`;
    p.spells.forEach((id, i) => {
      const sp = DATA.spells[id];
      html += `<tr class="dragrow" draggable="true" data-drag-spell="${id}"><td>${icon(spellIcon(id))}</td><td>${esc(sp.name)}</td><td>${sp.schools.join("/")}</td><td>${sp.level}</td><td>${spellFailure(p, id)}%</td><td>${spellPower(p, id)}/${sp.powerCap}</td>`
        + `<td><button data-act="cast" data-arg="${i}">Cast</button>${i > 0 ? ` <button data-act="spellup" data-arg="${i}">▲</button>` : ""} ${this.infoButton(id)}</td></tr>${this.infoRow(id, 7)}`;
    });
    html += `</table>`;
    if (!p.spells.length) html += `<div class="muted">You don't know any spells.</div>`;
    const abils = playerAbilities(p);
    html += `<h3>Abilities${p.god ? ` <span class="muted">— you worship ${esc(p.god)}</span>` : ""}</h3>`;
    if (abils.length) {
      html += `<table>`;
      for (const a of abils) {
        const cd = p.abilityCd.get(a.id) ?? 0;
        html += `<tr class="dragrow" draggable="true" data-drag-ability="${a.id}"><td>${icon(abilityIcon(a.icon))}</td><td>${esc(a.name)}</td><td class="muted">${esc(a.source)}</td><td class="muted">${a.cooldown}s</td>`
          + `<td class="muted" style="max-width:340px;white-space:normal">${esc(a.desc)}</td><td><button data-act="use-ability" data-arg="${a.id}"${cd > 0 ? " disabled" : ""}>${cd > 0 ? `${Math.ceil(cd)}s` : "Use"}</button> ${this.infoButton(a.id)}</td></tr>${this.infoRow(a.id, 6)}`;
      }
      html += `</table>`;
    } else html += `<div class="muted">You have no special abilities${p.dracColour ? " yet (Draconians gain a breath weapon at XL 7)" : ""}.</div>`;
    const lib = [...p.library].filter((s) => !p.spells.includes(s));
    if (lib.length) {
      html += `<h3>Library (memorise to use)</h3><table>`;
      for (const id of lib.sort((a, b) => DATA.spells[a].level - DATA.spells[b].level)) {
        const sp = DATA.spells[id];
        const can = p.spellLevelsFree() >= sp.level;
        html += `<tr><td>${esc(sp.name)}</td><td>${sp.schools.join("/")}</td><td>L${sp.level}</td><td>${spellFailure(p, id)}%</td><td>${can ? `<button data-act="memorise" data-arg="${id}">Memorise</button>` : '<span class="muted">not enough levels</span>'} ${this.infoButton(id)}</td></tr>${this.infoRow(id, 5)}`;
      }
      html += `</table>`;
    }
    return html + `<div class="actions"><button data-act="close">Close (Esc)</button></div>`;
  }

  private renderSkills(): string {
    const p = this.game.player;
    // Gnolls learn everything at once, and have no say in it.
    const all = mutLevel(p, "MUT_DISTRIBUTED_TRAINING") > 0;
    let html = all
      ? `<h2>Skills <span class="muted">— as a gnoll, you learn every skill at once, equally. You can't choose what to train.</span></h2><table>`
      : `<h2>Skills <span class="muted">— click to toggle training: <span style="color:#666">off</span> / on / <span style="color:#ffd060">focus</span>. XP from kills trains skills you use.</span></h2><table>`;
    const rows = SKILLS.filter((s) => p.apt(s) > -99);
    for (let i = 0; i < rows.length; i += 2) {
      html += "<tr>";
      for (const s of rows.slice(i, i + 2)) {
        const st = p.skills[s];
        const col = all ? "#ddd" : st.train === 0 ? "#666" : st.train === 2 ? "#ffd060" : "#ddd";
        const apt = p.apt(s);
        html += `<td class="row"${all ? "" : ` data-act="train" data-arg="${s}"`} style="color:${col};cursor:${all ? "default" : "pointer"}">${skillName(s)}</td><td style="color:${col}">${st.level.toFixed(1)}</td><td class="muted">${apt > 0 ? "+" : ""}${apt}</td><td style="width:24px"></td>`;
      }
      html += "</tr>";
    }
    return html + `</table><div class="actions"><button data-act="close">Close (Esc)</button></div>`;
  }

  private renderCharacter(): string {
    const g = this.game, p = g.player;
    const res = (k: string) => {
      const r = p.resist(k);
      return r > 0 ? "+".repeat(r) : r < 0 ? "x" : ".";
    };
    let html = `<h2>${esc(p.playerName)} the ${esc(p.species.name)} ${esc(p.job.name)}</h2>`;
    html += `<table><tr><td>Health</td><td>${p.hp}/${p.maxHp}</td><td>AC</td><td>${p.armourClass()}</td><td>Str</td><td>${p.str()}</td></tr>`
      + `<tr><td>Magic</td><td>${p.mp}/${p.maxMp}</td><td>EV</td><td>${p.evasion()}</td><td>Int</td><td>${p.int()}</td></tr>`
      + `<tr><td>XL</td><td>${p.xl} (${p.xp}/${expNeeded(p.xl + 1, p.apt("xp"))} XP)</td><td>SH</td><td>${p.shield()}</td><td>Dex</td><td>${p.dex()}</td></tr>`
      + `<tr><td>Will</td><td>${p.willpower()}</td><td>Stealth</td><td>${p.stealth()}</td><td>Gold</td><td>${p.gold}</td></tr></table>`;
    html += `<h3>Religion</h3><div>${p.god ? `${esc(pietyDescription(p))} ${pietyStars(p)}` : "You are not religious."}${Object.keys(p.faith.penance).length ? ` Penance: ${Object.entries(p.faith.penance).map(([g2, n]) => `${esc(g2)} ${n}`).join(", ")}.` : ""}${p.faith.sacrifices.length ? ` Sacrifices: ${p.faith.sacrifices.join(", ")}.` : ""}</div>`;
    const muts = mutationLines(p);
    if (muts.length) html += `<h3>Mutations</h3>${muts.map((m) => `<div>${esc(m)}</div>`).join("")}`;
    html += `<h3>Resistances</h3><div>rFire ${res("fire")}  rCold ${res("cold")}  rElec ${res("elec")}  rPois ${res("poison")}  rNeg ${res("neg")}  rCorr ${res("acid")}  SInv ${p.seeInvisible() ? "+" : "."}  Fly ${g.playerFlies() ? "+" : "."}</div>`;
    html += `<h3>Equipment</h3>`;
    for (const s of EQUIP_SLOTS) html += `<div>${s.padEnd(8, " ").replace(/ /g, "&nbsp;")}: ${p.equip[s] ? `<span style="color:${itemColour(p.equip[s]!, p, { inPack: false })}">${esc(itemName(p.equip[s]!))}</span>` : '<span class="muted">-</span>'}</div>`;
    html += `<h3>Progress</h3><div>${g.hardcore ? "Hardcore" : "Casual"} Mode. Place: ${placeName(g.level.branch, g.level.depth)}. Kills: ${p.kills}. Runes: ${p.runes.join(", ") || "none"}. Gems: ${p.gems.join(", ") || "none"}.${p.hasOrb ? " You carry the Orb of Zot!" : ""}</div>`;
    const visited = (g instanceof NetGame ? g.visitedPlaces : [...g.levels.keys()]).map((k) => { const [b, d] = k.split(":"); return placeName(b, Number(d)); });
    html += `<div class="muted">Visited: ${visited.join(", ")}</div>`;
    return html + `<div class="actions"><button data-act="close">Close (Esc)</button></div>`;
  }

  private renderHelp(): string {
    const net = this.game.world.shared, coop = this.game.world.rules?.mode === "coop";
    const keys: [string, string][] = [
      ["WASD / Arrows", "Move"], ["Mouse", "Look (click the view to capture the mouse)"], ["Left click", "Melee attack / fire wielded launcher"],
      ["Right click", "Use the action-bar slot picked with the mouse wheel (fires the quiver if that slot is empty)"],
      ["1 - 9, 0", "Use action-bar slot (spells, abilities, potions, scrolls, wands)"], ["Mouse wheel", "Choose the action-bar slot for right click"],
      ["F", "Fire / throw quivered missile"], ["E", "Interact: stairs, doors, drink from a fountain; the item whose name shows, go and pick up just that one"], ["G or ,", "Pick up items"], ["> / <", "Take the stairs you're on, or travel to the nearest known down / up stairs (not into side branches)"],
      ["Tab / I", "Inventory paper doll: drag items onto the doll / slots to equip, to the floor to drop; double-click to use"], ["Q / U", "Quick quaff / evoke"], ["Hold X", "See yourself from outside: the mouse turns the camera around you, the wheel zooms"], ["Z", "Spells & abilities (cast, use, memorise; drag rows onto the action bar)"],
      ["M", "Skills (training)"], ["C", "Character sheet"], ["^", "Your god: piety, powers and invocations (kneel at an altar with E to join a god)"], ["Alt", "Toggle large map"], net ? ["R", "Sit down to rest: you recover ten times as fast, but are helpless if attacked. Not within 5 seconds of a fight"] : ["R", "Rest (fast-forward time while no enemies are in view)"],
      ["Shift", coop ? "Autoexplore together (tap): it starts once everybody has agreed, and all follow whoever asked first until somebody moves" : "Autoexplore (tap; stops when an enemy notices you, for damage, stairs, shops, altars and items)"], ["O", "Close nearest open door"], ...(net ? [["Enter or T", "Write to everybody in the room. The name of a spell or ability you have casts it: \"Mephitic Cloud!\""], ["V (hold)", "Speak to your group, or in public to whoever is near, or say a spell's name to cast it (see the options)"], ["P", "Party: follow or teleport to others, invitations, muting, the room's code, and leaving; and the mercenaries you have hired"]] as [string, string][] : [["P", "Party: the mercenaries you have hired"], ["Enter or T", "Type the name of a spell or ability you have to cast it: \"Mephitic Cloud!\""], ["V (hold)", "Say its name aloud instead, if your browser can recognise speech (see the options)"], ["Ctrl+S", "Save (the game also autosaves on every level change, every 30 s out of combat, and when you leave the page)"]] as [string, string][]), ["N", "Mute / unmute sound"], ["- / =", "Volume down / up"],
      ["Backspace", "Hide the tip shown on the right (tips about the controls can be turned off, or started again, in the options)"],
      ["Esc", "Close a menu; otherwise the options, from where you can go to the main menu"], ["F1 / H", "This help"],
    ];
    return `<h2>MegaCrawl — Help</h2>
      <div class="desc">A real-time, first-person adaptation of Dungeon Crawl Stone Soup 0.34. Monsters, items, spells, species, backgrounds,
branches and vaults come from Crawl's own data. Time flows continuously: one Crawl turn takes ${0.4} seconds, and every creature acts at its Crawl speed.
Find runes in the branches, enter the Realm of Zot with at least 3 runes, take the Orb of Zot from Zot:5, and escape up through D:1.
${this.game.world.rules?.pvp ? "PvP: from level 2 on players can kill each other. Death is permanent, and everything you had is left for whoever comes by. Only your party shares your experience." : this.game.hardcore ? "Hardcore Mode: death is permanent." : "Normal Mode: when you die, your gold and everything you don't have equipped stay where you fell, and you wake on D:1."}</div>
      <h3>Controls</h3><table class="keys">${keys.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
      <div class="actions"><button data-act="options">Options</button><button data-act="close">Close (Esc)</button></div>`;
  }

  private renderOptions(): string {
    const mode = this.game.world.rules?.mode, looks = this.game instanceof NetGame && !!this.game.watching;
    const about = looks ? `You are watching ${esc(this.game.player.playerName)}.` : !mode ? "The game is paused. Going to the main menu saves it, and you can continue from there."
      : `The game goes on while you are here. ${mode === "coop" ? "If you go to the main menu, the room is kept, and you can come back to it. In a fight you stay for another 10 seconds."
        : mode === "pve" ? "If you go to the main menu, your character is kept, and you can come back with it. In a fight you stay for another 10 seconds."
        : "If you go to the main menu, your character is kept, but stays in the dungeon for another 30 seconds and can be killed."}`;
    return `<h2>Options</h2>
      <div class="actions top"><button data-act="resume">Back to the game (Esc)</button>${mode && !looks ? `<button data-act="party">Party</button>` : ""}<button data-act="help">Help</button><button data-act="main">Main menu</button></div>
      <div class="muted">${about}</div>${optionsHtml()}`;
  }

  private renderWaypoints(): string {
    const g = this.game, p = g.player, here = g.level.key, list = wokenWaypoints(p);
    const orb = p.hasOrb ? "The Orb of Zot holds you here" : "";
    const rows = list.map((w) => `<tr><td style="color:#80d8ff">${esc(w.name)}</td><td class="muted">Floor ${w.depth}</td><td>${w.key === here
      ? '<span class="muted">you are here</span>'
      : `<button data-act="waypoint" data-arg="${esc(w.key)}"${orb ? ` disabled title="${orb}"` : ""}>Go Here</button>`}</td></tr>`).join("");
    return `<h2>Waypoints</h2>
      <table class="party">${rows}</table>
      <div class="muted">${list.length > 1 ? `Waypoints you have woken. Travelling takes ${WAYPOINT_SECS} seconds: keep still. Being hurt or an enemy in sight stops it.` : "This is the only waypoint you have woken. There is one on the first floor and on every third floor after it: touch each one you find, and you can travel between them."}${orb ? " The Orb of Zot can't be carried by waypoint." : ""}</div>
      <div class="actions"><button data-act="close">Close (Esc)</button></div>`;
  }

  private renderParty(): string {
    const g = this.game;
    if (!(g instanceof NetGame)) {
      const p = g.player, hired = g.hired();
      return `<h2>Your party</h2>
      <table class="party"><tr><td style="color:#80ff80">${esc(p.playerName)} (you)</td><td class="muted">level ${p.xl} ${esc(p.species.name)} ${esc(p.job.name)}</td><td>${hpBar(p.hp, p.maxHp)}</td><td></td></tr>${hiredRows(hired)}</table>
      <div class="muted">${hired.length ? "Mercenaries you have paid fight at your side, come with you from floor to floor, find their way back to you when they get lost, and mend in time. Tell them what to do, in the chat or out loud, by name or to whoever is nearest: <i>&quot;wait here&quot;</i>, <i>&quot;follow me&quot;</i>, <i>&quot;pick up that sword&quot;</i>, <i>&quot;wear that&quot;</i>, <i>&quot;give me your bow&quot;</i>, <i>&quot;drop the mace&quot;</i>, <i>&quot;what have you got?&quot;</i>. Whoever dies is gone for good." : "Nobody is with you. Now and then you meet a mercenary in the dungeon: walk up to them and press E to hear their price."}</div>
      <div class="actions"><button data-act="close">Close (Esc)</button></div>`;
    }
    const me = g.player.uid, pvp = !!g.world.rules?.pvp, mode = g.world.rules!.mode, following = this.party?.following() ?? 0;
    const btn = (a: string, uid: number, label: string, off = "") => `<button data-act="${a}" data-arg="${uid}"${off ? ` disabled title="${off}"` : ""}>${label}</button>`;
    const row = (m: NetGame["mates"][number]) => {
      const acts: string[] = [];
      if (m.uid !== me && m.ally && !m.over) {
        const far = m.level !== g.level.key || Math.hypot(m.x - g.player.px, m.y - g.player.py) > 12;
        acts.push(m.uid === following ? "<span style=\"color:#80ff80\">following</span>" : btn("follow", m.uid, "Follow", far ? "Too far away" : ""), btn("recall", m.uid, `Teleport (${g.world.rules!.recallSecs}s)`));
      }
      if (pvp && !m.ally) acts.push(m.invited ? `${btn("accept", m.uid, "Accept invitation")}${btn("decline", m.uid, "Decline")}` : btn("invite", m.uid, "Invite"));
      if (m.bot) acts.push(`<button data-act="drop-bot" data-arg="${esc(m.bot)}" title="Leaves behind what it was given or found">Send away</button>`);
      else if (m.uid !== me) acts.push(btn("mute", m.uid, this.party?.muted(m.uid) ? "Unmute" : "Mute"));
      const hp = m.ally ? `<div class="bar" style="width:130px;margin:0"><div style="width:${Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100))}%;background:#20a020"></div><span>${m.over ? "dead" : `${m.hp}/${m.maxHp}`}</span></div>` : m.pvp ? "" : `<span class="muted">can't be attacked yet</span>`;
      return `<tr><td style="color:${m.ally ? "#80ff80" : "#ff9090"}">${esc(m.name)}${m.uid === me ? " (you)" : ""}${m.bot ? ` <span class="muted">bot</span>` : ""}</td><td class="muted">level ${m.xl} ${esc(m.title)}</td><td>${hp}</td><td>${esc(m.place)}${m.away ? " <span class=\"muted\">(away)</span>" : ""}</td><td>${acts.join(" ")}</td></tr>`;
    };
    const own = g.mates.filter((m) => m.ally), others = g.mates.filter((m) => !m.ally), head = mode === "coop" ? "Your group" : pvp ? "Your party" : "Adventurers";
    return `<h2>${head} <span class="muted">— ${MODE_NAMES[mode]}${mode === "coop" ? (g.hardcore ? ", Hardcore" : ", Casual") : ""}</span></h2>
      <div>Invite code: <b class="code">${esc(g.code)}</b> <span class="muted">${mode === "coop" ? "Others enter it under PvE Private Co-op, now or later. The room is kept when you leave." : "Friends can enter it to get into this room."} Round trip ${Math.round(this.party?.ping() ?? 0)} ms.</span></div>
      <table class="party">${own.map(row).join("")}${hiredRows(g.hired())}</table>
      ${others.length ? `<h3>Others</h3><table class="party">${others.map(row).join("")}</table>` : ""}
      ${pvp ? `<div class="muted">Party members share experience and aren't picked as targets, but your blows still hurt them. ${g.player.pvp ? "" : "Until level 2 nobody can harm you, and you can harm nobody."}</div>` : ""}
      ${mode === "coop" ? `<div class="muted">Bots are played by the computer, with a character at random and as much experience as the least of you. They stay with you, take better gear they find (leaving rare things you could use to you), and use what you drop for them.</div>` : ""}
      ${g.mates.some((m) => m.bot) ? `<div class="muted">Tell them what to do, in the chat or out loud, by name or to whoever is nearest: <i>"${esc(g.mates.find((m) => m.bot)?.name ?? "")}, pick up the sword"</i>, <i>"wear that"</i>, <i>"loot"</i>, <i>"give me the potions"</i>, <i>"drop the mace"</i>, <i>"wait here"</i>, <i>"follow me"</i>, <i>"what have you got?"</i>. "That" is what you look at.</div>` : ""}
      <div class="actions">${mode === "coop" ? `<button data-act="add-bot"${g.mates.length >= g.world.rules!.maxPlayers ? ' disabled title="The room is full"' : ""}>Add a bot</button>` : ""}${pvp && g.player.party !== undefined ? `<button data-act="leave-party">Leave party</button>` : ""}<button data-act="leave">Leave the game</button><button data-act="close">Close (Esc)</button></div>
      ${pvp ? `<div class="muted">When you leave, your character stays in the dungeon for another 30 seconds.</div>` : ""}`;
  }

  /** The stats of a won run, if it was. */
  private wonStats(): RunStats | undefined {
    return this.ended ? (this.ended.over === "won" ? this.ended.stats : undefined) : this.game.over === "won" ? this.winStats : undefined;
  }

  /** The card of a won run, drawn once. */
  private mountWin(): void {
    const s = this.wonStats(), at = this.root.querySelector(".wincard-at");
    if (!s || !at) return;
    if (this.card?.s === s) { at.replaceChildren(this.card.c); return; }
    void drawCard(s).then((c) => {
      c.className = "wincard";
      this.card = { s, c };
      const now = this.root.querySelector(".wincard-at");
      if (now && this.wonStats() === s) now.replaceChildren(c);
    });
  }

  private renderGameOver(): string {
    const g = this.game, p = g.player, e = this.ended;
    const won = this.wonStats();
    if (won) {
      const placed = e?.ranks && e.mode && e.points ? (Object.entries(e.ranks) as [keyof typeof PERIOD_NAMES, number][]).filter(([, r]) => r <= 50) : [];
      const when = { all: "of all time", week: "this week", day: "today" } as const;
      const cheer = placed.length ? `<div class="placed"><div class="placed-head">Congratulations!</div>
        <div>You placed ${placed.map(([k, r]) => `<b>${ordinal(r)}</b> ${when[k]}`).join(", ")} on the ${esc(MODE_NAMES[e!.mode!])} leaderboard${placed.length > 1 ? "s" : ""}.</div></div>` : "";
      const score = e?.points !== undefined ? `<div class="muted">Score: ${e.points} points${e.points ? `, rank ${e.rank}` : ""}.</div>` : "";
      const go = e?.goOn ? `<button data-act="carryon">Carry on</button>` : `<button data-act="restart">Main menu</button>`;
      return `<h2>You have won!</h2>${cheer}${score}
      <div class="actions"><button data-act="savecard">Save picture</button>${go}</div>
      <div class="wincard-at"></div>
      <div class="muted">${e?.goOn ? "Your character goes on, at the mouth of the dungeon. " : ""}${!e && cheated(g) ? "Cheats were on in this game, so this win doesn't count and isn't kept." : "Every win is kept in this browser, under Victories on the main menu."}</div>`;
    }
    if (e) {
      const again = e.again ? `<button data-act="again">New character in this room</button>` : "";
      // On a leaderboard: to be in its top fifty is to place.
      const placed = e.ranks && e.mode && e.points ? (Object.entries(e.ranks) as [keyof typeof PERIOD_NAMES, number][]).filter(([, r]) => r <= 50) : [];
      const when = { all: "of all time", week: "this week", day: "today" } as const;
      const cheer = placed.length ? `<div class="placed"><div class="placed-head">Congratulations!</div>
        <div>You placed ${placed.map(([k, r]) => `<b>${ordinal(r)}</b> ${when[k]}`).join(", ")} on the ${esc(MODE_NAMES[e.mode!])} leaderboard${placed.length > 1 ? "s" : ""}.</div>
        <div class="muted">${e.points} points · level ${e.xl} ${esc(e.title)} · ${e.over === "won" ? "escaped with the Orb of Zot" : `fell on ${esc(e.place)}`}</div></div>` : "";
      return `<h2>${e.over === "won" ? "You have won!" : "You have died."}</h2>${cheer}<div class="desc">${esc(p.playerName)} the ${esc(e.title)} (level ${e.xl})
${e.over === "dead" ? `Killed by ${esc(e.cause || "something")} on ${esc(e.place)}. Everything you had was left there.` : "The Orb of Zot has been brought out of the dungeon."}${e.points !== undefined ? `\n\nScore: ${e.points} points${e.points ? `, rank ${e.rank}` : ""}.` : ""}${e.again ? "\n\nThe others are still alive. You can join them again from level 1." : ""}</div>
      <div class="actions">${again}<button data-act="restart">Main menu</button></div>`;
    }
    const title = g.over === "won" ? "You have won!" : g.over === "escaped" ? "You escaped the dungeon." : "You have died.";
    const cause = g.over === "dead" ? `Killed by ${esc(p.deathCause || "something")} on ${placeName(g.level.branch, g.level.depth)}.` : "";
    return `<h2>${title}</h2><div class="desc">${esc(p.playerName)} the ${esc(p.species.name)} ${esc(p.job.name)} (XL ${p.xl})
${cause}
Kills: ${p.kills}   Gold: ${p.gold}   Runes: ${p.runes.length}   Gems: ${p.gems.length}   Time: ${Math.floor(g.time)}s</div>
      <div class="actions"><button data-act="restart">Main menu</button></div>`;
  }
}

/** A health bar for the party screen. */
function hpBar(hp: number, max: number): string {
  return `<div class="bar" style="width:130px;margin:0"><div style="width:${Math.max(0, Math.min(100, (hp / Math.max(1, max)) * 100))}%;background:#20a020"></div><span>${hp}/${max}</span></div>`;
}

/** Your hired mercenaries, as rows of the party screen. */
function hiredRows(hired: Hired[]): string {
  return hired.map((h) => `<tr><td style="color:#80ff80">${esc(h.name)} <span class="muted">hired</span></td><td class="muted">level ${h.hd} ${esc(h.kind)}</td><td>${hpBar(h.hp, h.maxHp)}</td><td></td></tr>`).join("");
}

/** Your hired mercenaries, under the others on the left of the screen. */
function hiredBars(hired: Hired[]): string {
  return hired.map((h) => `<div class="mate"><span>${esc(h.name)} <i>hired</i></span><div class="hp"><div style="width:${Math.max(0, Math.min(100, (h.hp / Math.max(1, h.maxHp)) * 100))}%"></div></div></div>`).join("");
}

/** God-specific state on the god screen: Ashenzari's curses, Ru's offers, Beogh's apostles, Nemelex's decks. */
function godDetails(p: Game["player"]): string {
  const f = p.faith;
  const rows: string[] = [];
  if (p.god === "Ashenzari") {
    const bound = Object.values(p.equip).filter((it) => it?.cursed);
    rows.push(`Bound items: ${bound.length ? bound.map((it) => esc(itemName(it!))).join(", ") : "none"}.`);
    rows.push(f.curseOffer ? `Ashenzari offers a curse of ${f.curseOffer.map((c) => CURSES[c].name).join(" and ")} (use Curse Item).` : "Ashenzari will offer another curse as you explore.");
  }
  if (p.god === "Ru") {
    rows.push(f.ruOffers.length ? `Ru asks you to sacrifice: ${f.ruOffers.map((k) => `${SACRIFICES[k].name.replace(/^Sacrifice (an? )?/, "")} (+${SACRIFICES[k].piety})`).join(", ")}.` : "Ru will ask for new sacrifices as you explore.");
    if (f.sacrifices.length) rows.push(`Sacrificed: ${f.sacrifices.join(", ")}.`);
  }
  if (p.god === "Beogh") {
    rows.push(f.apostles.length ? `Apostles: ${f.apostles.map((a) => `${esc(a.name)} the ${a.kind} (HD ${a.hd})${a.revive ? " - fallen, returns in time" : ""}`).join("; ")}.` : "You have no apostles yet. At ** piety Beogh sends challengers; defeat one to recruit them.");
  }
  if (p.god === "Nemelex Xobeh") rows.push(`Decks: ${Object.entries(f.decks).map(([k, n]) => `${k} ${n}`).join(", ")}.`);
  return rows.length ? `<div class="desc">${rows.join("<br>")}</div>` : "";
}

export function describeLook(g: Game): void {
  const t = g.aimTarget;
  if (t?.avatarOf) {
    const o = t.avatarOf.player;
    g.msg(`${o.playerName}, a level ${t.def.hd} ${o.species.name} ${o.job.name}${t.inv.weapon ? `, wielding ${itemName(t.inv.weapon, { article: true })}` : ""}.`, "lightgrey");
    return;
  }
  if (t) {
    g.msg(monsterDescription(t).split("\n").slice(0, 3).join(" — "), "lightgrey");
    return;
  }
  const p = g.player;
  // A trap just ahead of the crosshair.
  for (let d = 1; d <= 6; d += 0.5) {
    const x = Math.floor(p.px + g.aimX * d), y = Math.floor(p.py + g.aimY * d);
    if (g.level.solid(x, y)) break;
    const t = trapAt(g.level, x, y);
    if (t && g.level.explored[g.level.idx(x, y)]) { g.msg(`You see a ${trapName(t)}. ${TRAP_HELP[t.type]}`, "yellow"); return; }
  }
  const here = g.level.itemsAt(tileX(p), tileY(p));
  if (here.length) g.msg(`Here: ${here.map((f) => itemName(f.item, { article: true })).join(", ")}.`, "lightgrey");
  else g.msg(`You see nothing of interest. ${hasStatus(p, "confused") ? "(You are confused.)" : ""}`, "darkgrey");
}
