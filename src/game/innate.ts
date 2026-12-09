// Species innate mutations (dat/species/*.yaml `mutations:` by XL) and Demonspawn facets
// (mutation.cc: _select_ds_mutations, _order_ds_mutations, _schedule_ds_mutations).
import { DATA } from "../data";
import { oneChanceIn, pick, random2, xChanceInY } from "../rng";
import type { Player } from "./player";

/** Innate mutations a species gains at a given XL. */
export function innateAt(p: Player, xl: number): Record<string, number> {
  const sp = p.species;
  const table = sp.id === "SP_BASE_DRACONIAN" && p.dracColour ? sp.draconianMutations?.[p.dracColour] ?? sp.mutations : sp.mutations;
  const out: Record<string, number> = { ...(table?.[String(xl)] ?? {}) };
  if (sp.id === "SP_DEMONSPAWN") for (const [lv, id] of p.dsSchedule ?? []) if (lv === xl) out[id] = (out[id] ?? 0) + 1;
  return out;
}

/**
 * Grant every innate mutation due up to the current XL that hasn't been granted yet. Innate
 * mutations are permanent (they can't be cured). Returns the gain messages.
 */
export function grantInnateMutations(p: Player): string[] {
  const msgs: string[] = [];
  if (p.species.id === "SP_DEMONSPAWN" && !p.dsSchedule?.length) p.dsSchedule = scheduleDemonspawn();
  const from = (p.innateXl ?? 0) + 1;
  for (let xl = from; xl <= p.xl; xl++) {
    for (const [id, n] of Object.entries(innateAt(p, xl))) {
      const d = DATA.mutations?.[id];
      if (!d) continue;
      for (let i = 0; i < n; i++) {
        const lv = p.mutations[id] ?? 0;
        if (lv >= d.levels) {
          // Already at the cap from a random mutation: the innate part simply becomes permanent.
          p.permMutations[id] = Math.min(d.levels, (p.permMutations[id] ?? 0) + 1);
          continue;
        }
        p.mutations[id] = lv + 1;
        p.permMutations[id] = Math.min(p.mutations[id], (p.permMutations[id] ?? 0) + 1);
        if (xl > 1 && d.gain[lv]) msgs.push(d.gain[lv]);
      }
    }
  }
  p.innateXl = Math.max(p.innateXl ?? 0, p.xl);
  return msgs;
}

// ---------------------------------------------------------------------------
// Demonspawn
// ---------------------------------------------------------------------------

interface Facet { tier: number; muts: [string, string, string]; when: [number, number, number] }

const F = (tier: number, muts: string[], when: number[]): Facet => ({ tier, muts: muts.map((m) => `MUT_${m}`) as Facet["muts"], when: when as Facet["when"] });
const same = (m: string): string[] => [m, m, m];

const FACETS: Facet[] = [
  // Body slot facets
  ...["CLAWS", "HORNS", "ANTENNAE", "HOOVES", "WEAKNESS_STINGER", "DEMONIC_TOUCH"].map((m) => F(0, same(m), [-33, -33, -33])),
  // Scale mutations
  ...["DISTORTION_FIELD", "ICY_BLUE_SCALES", "LARGE_BONE_PLATES", "MOLTEN_SCALES", "RUGGED_BROWN_SCALES", "SLIMY_GREEN_SCALES",
    "THIN_METALLIC_SCALES", "THIN_SKELETAL_STRUCTURE", "YELLOW_SCALES", "STURDY_FRAME", "SANGUINE_ARMOUR", "BIG_BRAIN", "SHARP_SCALES"]
    .map((m) => F(1, same(m), [-33, -33, 0])),
  // Tier 2
  F(2, same("IGNITE_BLOOD"), [-33, 0, 0]),
  F(2, ["CONDENSATION_SHIELD", "ICEMAIL", "ICEMAIL"], [-33, 0, 0]),
  ...["DEMONIC_MAGIC", "POWERED_BY_DEATH", "DEMONIC_GUARDIAN", "SPINY", "POWERED_BY_PAIN", "FOUL_STENCH"].map((m) => F(2, same(m), [-33, 0, 0])),
  F(2, ["MANA_REGENERATION", "MANA_SHIELD", "MANA_LINK"], [-33, 0, 0]),
  F(2, same("FOUL_SHADOW"), [-33, 0, 0]),
  // Tier 3
  F(3, ["DEMONIC_WILL", "TORMENT_RESISTANCE", "HURL_DAMNATION"], [50, 50, 50]),
  F(3, same("ROBUST"), [50, 50, 50]),
  F(3, ["HEX_ENHANCER", "BLACK_MARK", "SILENCE_AURA"], [50, 50, 50]),
  F(3, same("AUGMENTATION"), [50, 50, 50]),
  F(3, ["CORRUPTING_PRESENCE", "CORRUPTING_PRESENCE", "WORD_OF_CHAOS"], [50, 50, 50]),
];

/** The equipment slot a body facet occupies; two facets may not share one. */
const SLOT: Record<string, string> = {
  MUT_CLAWS: "gloves", MUT_DEMONIC_TOUCH: "gloves", MUT_HORNS: "helmet", MUT_ANTENNAE: "helmet", MUT_HOOVES: "boots",
};

interface DsMut { mut: string; when: number; facet: number }

function selectFacets(): DsMut[] {
  const count = [1, 1, 2, 1];
  if (oneChanceIn(10)) { count[0] = 3; count[1] = 0; }
  for (;;) {
    const out: DsMut[] = [];
    const used = new Set<Facet>();
    const slots = new Set<string>();
    let elemental = 0, cloud = 0, retaliation = 0, abs = 0;
    for (let tier = 3; tier >= 0; tier--) {
      for (let n = 0; n < count[tier]; n++) {
        const options = FACETS.filter((f) => f.tier === tier && !used.has(f) && !(SLOT[f.muts[0]] && slots.has(SLOT[f.muts[0]])));
        const f = pick(options)!;
        used.add(f);
        if (SLOT[f.muts[0]]) slots.add(SLOT[f.muts[0]]);
        f.muts.forEach((m, i) => out.push({ mut: m, when: f.when[i], facet: abs }));
        const m0 = f.muts[0];
        if (m0 === "MUT_CONDENSATION_SHIELD" || m0 === "MUT_IGNITE_BLOOD") elemental++;
        if (m0 === "MUT_FOUL_STENCH" || m0 === "MUT_IGNITE_BLOOD") cloud++;
        if (m0 === "MUT_SPINY" || m0 === "MUT_FOUL_STENCH" || m0 === "MUT_FOUL_SHADOW") retaliation++;
        abs++;
      }
    }
    if (elemental <= 1 && cloud <= 1 && retaliation <= 1) return out;
  }
}

/** Order the facet mutations in time; mutations within a facet keep their order. */
function orderFacets(muts: DsMut[]): string[] {
  const slots = new Array<number>(1000).fill(-1);
  const times: number[] = [];
  muts.forEach((m, i) => {
    const first = Math.max(0, m.when), last = Math.min(100, m.when + 100);
    let k: number;
    do k = 10 * first + random2(10 * (last - first)); while (slots[k] >= 0);
    slots[k] = i;
    times.push(k);
    for (let j = i; j > 0; j--) {
      if (muts[j].facet !== muts[j - 1].facet || times[j] >= times[j - 1]) break;
      const earlier = times[j], later = times[j - 1];
      slots[earlier] = j - 1; slots[later] = j;
      times[j - 1] = earlier; times[j] = later;
    }
  });
  return slots.filter((s) => s >= 0).map((s) => muts[s].mut);
}

/** [XL, mutation] pairs spread over XL 2-27, always starting at XL 2. */
export function scheduleDemonspawn(): [number, string][] {
  const left = orderFacets(selectFacets());
  const out: [number, string][] = [];
  for (let xl = 2; xl <= 27 && left.length; xl++) {
    if (!out.length || xChanceInY(left.length, 28 - xl)) out.push([xl, left.shift()!]);
  }
  return out;
}
