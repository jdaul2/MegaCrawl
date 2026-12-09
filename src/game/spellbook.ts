// Spell dispatch: the overhauled handlers in spellbook_a/b take precedence over spells.ts.
import "./spellbook_a";
import "./spellbook_b";
import { BOOK } from "./spellcore";
import { type CastCtx, castEffect } from "./spells";

export function castSpellEffect(c: CastCtx): boolean {
  const h = BOOK[c.spell.id];
  return h ? h(c) : castEffect(c);
}

export function hasBookHandler(id: string): boolean {
  return !!BOOK[id];
}
