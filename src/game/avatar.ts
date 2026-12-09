// How players see each other. The rules know one player ("you") and monsters, so in everybody else's view a player is an
// Avatar: something shaped like a monster whose body, health and statuses are the player's own. What others do to an avatar
// is passed on to the player it stands for (see Game.damageMonster and World.run).
import { DATA } from "../data";
import { hasStatus, tileX, tileY } from "./actor";
import type { Game } from "./game";
import { type MonState, Monster } from "./monster";

/** Statuses that allies may give you. Others only come from those who may harm you. */
const HELPFUL = new Set([
  "hasted", "might", "invisible", "agility", "brilliance", "resistance", "flying", "swift", "empowered", "berserk", "divine_shield", "trogs_hand",
  "heroism", "finesse", "divine_vigour", "sanctuary", "regenerating", "deflect", "fogged",
]);

const SIZES: Record<string, string> = { SIZE_TINY: "tiny", SIZE_LITTLE: "little", SIZE_SMALL: "small", SIZE_MEDIUM: "medium", SIZE_LARGE: "large", SIZE_BIG: "big", SIZE_GIANT: "giant" };
const UNDEAD = ["SP_MUMMY", "SP_REVENANT", "SP_POLTERGEIST"];

export class Avatar extends Monster {
  constructor(g: Game) {
    const p = g.player;
    super({
      ...DATA.monsters.MONS_HUMAN, id: "PLAYER", name: p.playerName, hd: p.xl, exp: 0, unique: true, spells: null, size: SIZES[p.size()] ?? "medium",
      holiness: [UNDEAD.includes(p.species.id) ? "undead" : "natural"], flags: ["warm_blood", "speaks", "no_flee"],
    }, tileX(p), tileY(p));
    this.avatarOf = g;
    this.lord = p;
    this.uid = p.uid;
    this.team = "player";
    const own = (k: string, get: () => unknown, set: (v: never) => void = () => {}) => Object.defineProperty(this, k, { get, set, enumerable: true });
    own("px", () => p.px, (v: number) => { p.px = v; });
    own("py", () => p.py, (v: number) => { p.py = v; });
    own("tx", () => tileX(p));
    own("ty", () => tileY(p));
    own("yaw", () => p.yaw);
    own("hp", () => p.hp, (v: number) => { p.hp = v; });
    own("maxHp", () => p.maxHp);
    own("status", () => p.status);
    own("marks", () => p.marks);
    own("dead", () => !!g.over);
    // Sitting down to rest leaves you as open to attack as sleep does.
    own("state", (): MonState => hasStatus(p, "sitting") ? "asleep" : "hunt");
    own("inv", () => ({ weapon: p.equip.weapon, armour: p.equip.body }));
  }

  override name(): string { return this.avatarOf!.player.playerName; }
  override hd(): number { return this.avatarOf!.player.xl; }
  override armourClass(): number { return this.avatarOf!.player.armourClass(); }
  override evasion(): number { return this.avatarOf!.player.evasion(); }
  override willpower(): number { return this.avatarOf!.player.willpower(); }
  override resist(kind: string): number { return this.avatarOf!.player.resist(kind); }
  override shield(): number { return this.avatarOf!.player.shield(); }
  override stationary(): boolean { return false; }
  override isFirewood(): boolean { return false; }

  wards(s: string): boolean {
    const g = this.avatarOf!;
    if (g.player.wards?.(s)) return true;
    return !HELPFUL.has(s) && !g.world.mayHarm(g.world.acting, g.player);
  }
}
