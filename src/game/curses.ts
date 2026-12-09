// Ashenzari's curses (god-abil.cc _ashenzari_curses): each boosts a group of skills while bound to a worn item.
export const CURSES: Record<string, { name: string; abbr: string; skills: string[] }> = {
  melee: { name: "Melee Combat", abbr: "Melee", skills: ["short_blades", "long_blades", "axes", "maces_and_flails", "polearms", "staves", "unarmed_combat"] },
  ranged: { name: "Ranged Combat", abbr: "Range", skills: ["ranged_weapons", "throwing"] },
  elements: { name: "Elements", abbr: "Elem", skills: ["fire_magic", "ice_magic", "air_magic", "earth_magic"] },
  sorcery: { name: "Sorcery", abbr: "Sorc", skills: ["conjurations", "alchemy"] },
  companions: { name: "Companions", abbr: "Comp", skills: ["summoning", "necromancy", "forgecraft"] },
  beguiling: { name: "Beguiling", abbr: "Bglg", skills: ["hexes", "translocations"] },
  self: { name: "Introspection", abbr: "Self", skills: ["fighting", "spellcasting"] },
  fortitude: { name: "Fortitude", abbr: "Fort", skills: ["armour", "shields"] },
  cunning: { name: "Cunning", abbr: "Cun", skills: ["dodging", "stealth"] },
  devices: { name: "Devices", abbr: "Dev", skills: ["evocations", "shapeshifting"] },
};

export function curseSkills(curse: string): string[] {
  return CURSES[curse]?.skills ?? [];
}

export function curseLabel(curses: string[] | undefined): string {
  return (curses ?? []).map((c) => CURSES[c]?.abbr ?? c).join(", ");
}
