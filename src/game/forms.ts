// Shapes you take by putting on a talisman, as in Crawl: you are in that form for as long as you wear it. Each form's numbers
// (public/data/forms.json, from Crawl's dat/forms) grow with Shapeshifting skill from its minimum to its maximum; below the
// minimum it costs a tenth of your health for each missing level. What it suppresses is "melded": you keep it, but it does
// nothing until you are yourself again. The little that each form does besides is in formOnHit and the like here.
import { type FormDef, type FormScaling, DATA } from "../data";
import { type Actor, addStatus, hasStatus } from "./actor";
import type { Item } from "./items";
import type { Player, EquipSlot } from "./player";
import { random2 } from "../rng";

/** The form a talisman gives: TALISMAN_DRAGON is "dragon", TALISMAN_PROTEAN is "protean". */
export function formForTalisman(sub: string): FormDef | undefined {
  const name = sub.replace(/^TALISMAN_/, "").toLowerCase();
  return Object.values(DATA.forms ?? {}).find((f) => f.talisman === name);
}

/** The form you are in. */
export function formOf(p: Player): FormDef | undefined {
  // A vampire's Bat Swarm is a form for a while, over the talisman's.
  if (p.status.has("form_bat_swarm") && DATA.forms?.bat_swarm) return DATA.forms.bat_swarm;
  const t = p.equip.talisman;
  return t ? formForTalisman(t.sub) : undefined;
}

export const formStatus = (f: FormDef): string => `form_${f.enum}`;
export const formName = (f: FormDef): string => f.short_name ?? f.enum.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Your Shapeshifting skill as far as the form uses it. */
function level(p: Player, f: FormDef): number { return Math.min(p.skill("shapeshifting"), f.skill?.max ?? 27); }

/** A value of the form at your skill (Crawl's raw_scaling_value, without its factor of a hundred). */
export function scaled(p: Player, f: FormDef, sc: FormScaling | undefined): number {
  if (sc === undefined) return 0;
  if (typeof sc === "number") return sc;
  const base = sc.base ?? 0, sl = sc.scaling ?? 0;
  if (sc.xl_based) return base + (sl * p.xl) / 27;
  const lo = f.skill?.min ?? 0, hi = f.skill?.max ?? 0;
  if (hi === lo) return base;
  return base + ((level(p, f) - lo) * sl) / (hi - lo);
}

/** How many Shapeshifting levels short of the talisman you are. */
export function shortfall(p: Player, f: FormDef): number { return Math.max(0, (f.skill?.min ?? 0) - p.skill("shapeshifting")); }

// ------------------------------------------------------------------ what a form changes

/** Slots of yours that a form suppresses. */
export function meldedSlots(f: FormDef): EquipSlot[] {
  const out = new Set<EquipSlot>();
  for (const m of f.melds ?? []) switch (m) {
    case "physical": case "all": for (const s of ["weapon", "offhand", "body", "cloak", "helmet", "gloves", "boots"] as EquipSlot[]) out.add(s); break;
    case "held": out.add("weapon"); out.add("offhand"); break;
    case "aux": for (const s of ["cloak", "helmet", "gloves", "boots"] as EquipSlot[]) out.add(s); break;
    case "barding": out.add("boots"); break;
    case "weapon": case "offhand": case "body": case "cloak": case "helmet": case "gloves": case "boots": out.add(m); break;
  }
  return [...out];
}

export function formAC(p: Player): number { const f = formOf(p); return f ? Math.max(0, scaled(p, f, f.ac)) : 0; }
export function formEV(p: Player): number {
  const f = formOf(p);
  if (!f) return 0;
  // A statue is slow to get out of the way.
  return Math.max(0, scaled(p, f, f.ev)) - (f.enum === "statue" ? 5 : 0);
}
/** Percent more (or less) that body armour protects. */
export function bodyACMult(p: Player): number { const f = formOf(p); return f ? Math.max(-100, scaled(p, f, f.body_ac_mult)) : 0; }
export function formStr(p: Player): number { return formOf(p)?.str ?? 0; }
export function formDex(p: Player): number { return formOf(p)?.dex ?? 0; }
export function formSize(p: Player): string | undefined { const s = formOf(p)?.size; return s ? `SIZE_${s.toUpperCase()}` : undefined; }
export function formResist(p: Player, kind: string): number {
  const r = formOf(p)?.resists;
  if (!r) return 0;
  const k = kind === "acid" ? "corr" : kind;
  return r[k] ?? 0;
}
export function formFlies(p: Player): boolean { return !!formOf(p)?.can_fly; }

/** Your health in this form, from what it would be otherwise. */
export function formHP(p: Player, hp: number): number {
  const f = formOf(p);
  if (!f) return hp;
  const short = Math.min(9, shortfall(p, f) * (f.hp_skill_penalty_mult ?? 1));
  return Math.floor((hp * (f.hp_mod ?? 100) * (10 - short)) / 1000);
}

/** What your bare blows do before skill, in a form (Crawl: 3, and what the form adds). */
export function formUnarmed(p: Player): number | undefined {
  const f = formOf(p);
  return f ? 3 + Math.max(0, scaled(p, f, f.unarmed)) : undefined;
}
/** The brand of your bare blows in a form. */
export function formBrand(p: Player): string | undefined {
  const b = formOf(p)?.unarmed_brand;
  return b ? `SPWPN_${b.toUpperCase()}` : undefined;
}
/** How fast you get about: slower as a statue or a crab. */
export function formMoveMult(p: Player): number {
  const f = formOf(p);
  if (!f) return 1;
  if (f.enum === "statue") return 2 / 3;
  if (f.enum === "fortress_crab") return 0.75;
  return f.move_speed ? 10 / f.move_speed : 1;
}
/** How long your blows take, in a form. */
export function formAttackMult(p: Player): number { return formOf(p)?.enum === "statue" ? 1.5 : 1; }
/** Faster healing in some forms. */
export function formRegenMult(p: Player): number { const e = formOf(p)?.enum; return e === "hive" ? 1.5 : 1; }
/** Why you can't cast this spell in your form. */
export function formCastBlock(p: Player, level: number): string | undefined {
  const f = formOf(p);
  if (!f) return undefined;
  if (f.can_cast === false) return `You can't cast spells as a ${formName(f).toLowerCase()}.`;
  if (f.enum === "walking_scroll" && level > 4) return "Your inky body can't hold spells above level 4.";
  return undefined;
}
export function formCanDrink(p: Player): boolean { return formOf(p)?.enum !== "death"; }
/** What your blows are called: "Teeth and claws". */
export function formAttackName(p: Player): string | undefined { return formOf(p)?.unarmed_name; }
export function formVerb(p: Player, dmg: number): string | undefined {
  const v = formOf(p)?.unarmed_verbs;
  if (!v?.length) return undefined;
  return v[Math.min(v.length - 1, Math.floor(dmg / 7))];
}

/** Whether an item is melded into your form. */
export function isMelded(p: Player, it: Item): boolean {
  for (const s of meldedSlots(formOf(p) ?? ({} as FormDef))) if (p.marks.get(`meld_${s}`) === it.uid) return true;
  return false;
}

// ------------------------------------------------------------------ what each does besides

/** What a form game needs here: messages, damage to others, and status. */
interface Host {
  player: Player;
  msg(text: string, colour?: string): void;
  damageMonster(m: never, dmg: number, src: Actor | null, kind: string): void;
}

/** You struck somebody in melee, for `dmg`. Returns extra damage that was dealt. */
export function formOnHit(g: Host, target: Actor, dmg: number): void {
  const p = g.player, f = formOf(p);
  if (!f || !target.alive() || dmg <= 0) return;
  const sk = level(p, f), name = target.name(true), hurt = (n: number, kind: string, text: string, colour = "white") => {
    if (n <= 0 || !target.alive()) return;
    g.msg(text.replace("$", name), colour);
    g.damageMonster(target as never, n, p, kind);
  };
  const living = !(target as { def?: { holiness?: string[] } }).def?.holiness?.some((h) => h === "undead" || h === "nonliving" || h === "demonic");
  switch (f.enum) {
    case "eel_hands": if (random2(3) === 0) hurt(1 + random2(4 + Math.floor(sk / 2)), "BEAM_ELECTRICITY", "Your eels jolt $!", "lightcyan"); break;
    case "medusa": if (!hasStatus(target, "poison")) { addStatus(target, "poison", 3 + random2(3 + Math.floor(sk / 3))); g.msg(`Your tendrils poison ${name}.`, "lightgreen"); } break;
    case "spore": if (random2(3) === 0 && living) { addStatus(target, "weak", 6); g.msg(`Spores weaken ${name}.`, "lightgreen"); } break;
    case "spider": if (random2(4) === 0 && !hasStatus(target, "netted")) { addStatus(target, "netted", 2 + random2(3)); g.msg(`You web ${name}!`, "white"); } break;
    case "vampire": if (living) { const h = Math.max(1, Math.floor(dmg / 3)); p.hp = Math.min(p.maxHp, p.hp + h); g.msg(`You drink ${name}'s blood.`, "lightred"); } break;
    case "sphinx": hurt(random2(2 + Math.floor(sk / 2)), "BEAM_AIR", "Cutting winds slash $.", "lightcyan"); break;
    case "maw": if (random2(2) === 0) hurt(2 + random2(6 + sk), "melee", "Your maw bites $!", "lightred"); break;
    case "serpent": if (random2(2) === 0) hurt(1 + random2(4 + Math.floor(sk / 2)), "melee", "You squeeze $.", "white"); break;
    case "blade": hurt(random2(2 + Math.floor(sk / 3) + Math.max(0, p.slaying())), "melee", "Your blades cut $.", "white"); break;
    case "walking_scroll": if (random2(3) === 0 && p.mp < p.maxMp) { p.mp = Math.min(p.maxMp, p.mp + 1 + random2(3)); g.msg("Ink flows back into you.", "lightblue"); } break;
  }
}

/** You killed somebody in melee. */
export function formOnKill(g: Host): void {
  const p = g.player, f = formOf(p);
  if (f?.enum === "werewolf") { addStatus(p, "might", 6); g.msg("You howl in bloodlust!", "lightred"); }
}

/** Somebody struck you in melee. */
export function formOnHurt(g: Host, attacker: Actor | null | undefined): void {
  const p = g.player, f = formOf(p);
  if (!f || !attacker || !attacker.alive() || attacker === p) return;
  if (f.enum === "quill" && random2(2) === 0) {
    const n = 1 + random2(3 + Math.floor(level(p, f) / 2));
    g.msg(`Your quills stab ${attacker.name(true)}.`, "white");
    g.damageMonster(attacker as never, n, p, "melee");
  }
}
