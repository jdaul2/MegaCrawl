// Chooses a model for each monster and animates it. The models themselves are in creatures.ts and humanoids.ts.
import * as THREE from "three";
import { type Habit, busyWith } from "../game/habits";
import { EYE_HEIGHT, TILE, colourOf } from "../constants";
import { DATA } from "../data";
import type { Item } from "../game/items";
import { CALM } from "../net/mood";
import { speaks } from "../game/talk";
import { isKeeper, wasKeeper } from "../game/keepers";
import { isMerc } from "../game/actor";
import type { Monster } from "../game/monster";
import { Bed } from "./bed";
import { Kit, type Parts, mix, natural } from "./bodykit";
import { sculpt } from "./sculpt";
import { Shadow } from "./shadows";
import * as C from "./creatures";
import { DEMONS } from "./demons";
import { FIRE } from "./fire";
import { Fighter } from "./fighter";
import type { Fate } from "../game/fate";
import { innards } from "../game/innards";
import { LOOKS } from "./fates";
import { type Figure, emptyArmour, figure } from "./humanoids";
import { PALETTE } from "./palette";
import { type PlayerLook, playerParts } from "./players";
import { textSprite } from "./textures";
import { unique } from "./uniques";

/** Crawl's console colours tell letters apart; some animals need their own to be recognisable. */
const NATURAL: Record<string, number> = {
  iguana: 0x5aa03c, "giant lizard": 0x6a9a48, "komodo dragon": 0x6a6248, crocodile: 0x55663a, alligator: 0x465a34, "frilled lizard": 0xa08a58, basilisk: 0x7a8a50,
  hound: 0x9a7248, jackal: 0xc09a5c, wolf: 0x80807c, warg: 0x4c4844, hog: 0xc08a78, rat: 0x7a6656, "river rat": 0x5e6a5a, quokka: 0xa07c54, felid: 0xc08040, Natasha: 0x2c2830,
  "black bear": 0x2e2824, "polar bear": 0xf0eee4, bear: 0x6a4a30, yak: 0x5a3e28, "death yak": 0x3a2c34, elephant: 0x8c8a88, "dire elephant": 0x6a6468, "dream sheep": 0xf0ecf8,
  bullfrog: 0x5c8a3a, "cane toad": 0x8a7048, "giant frog": 0x5c9a40, "snapping turtle": 0x6a7a4a, "alligator snapping turtle": 0x5a5a40, raven: 0x24242c, bat: 0x5a4a40,
  "killer bee": 0xf0c030, "queen bee": 0xf0c030, hornet: 0xf09020, scorpion: 0x8a5a2c, "emperor scorpion": 0x30303c, "wolf spider": 0x7a6248, tarantella: 0x6a3c2a, redback: 0x1c1418,
  "hell hound": 0x5a2018, catoblepas: 0x4c4644, hippogriff: 0xb08a54, sphinx: 0xc89a5c, "guardian sphinx": 0xd8b878, "sphinx marauder": 0xa87444, manticore: 0xa8482c, crab: 0xc06a48, "ghost crab": 0xd0dce8,
  skyshark: 0x7890a8, "crystal echidna": 0x78c8b8, "iron golem": 0x70747c, "iron troll": 0x6c7078, "iron dragon": 0x70747c, "iron giant": 0x70747c, moth: 0xb8a078, centaur: 0x9a6a3c,
  "howler monkey": 0x6a4426, "vampire mosquito": 0x8a5050, bunyip: 0x6a5a3c, plant: 0x4a9a3a, bush: 0x3c7a30, "withered plant": 0x8a7848,
};

const SKIN = { human: 0xd8a47c, tan: 0xb07a50, pale: 0xe8d0c0, elf: 0xe4d4b4, orc: 0x7a8c50, goblin: 0x8aa04a, hobgoblin: 0xb0703c, kobold: 0x8c6848, gnoll: 0xa8844c, dead: 0x9aa890, grey: 0x8890a0, dark: 0x8a7a9c, green: 0x7ab068, sea: 0x8cb8b0, fur: 0x7a5232 };
const HAIR = [0x3a2414, 0x6a3c18, 0xc89a48, 0x1c1814, 0x8a2c14, 0xa8a8a8];
const pickBy = <T>(s: string, l: readonly T[]): T => l[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % l.length];

/** Where the icon's most common colour is its armour, its clothes or only its outline. */
const OWN: Record<string, number> = {
  "orc priest": 0x1c7c24, "dream sheep": 0xd4d8f4, "death drake": 0x3c3a42, "deep troll": 0x2c4c9c, "deep troll earth mage": 0x2c4c9c, "deep troll shaman": 0x2c4c9c, Chuck: 0x8c8474, "elephant slug": 0x8a8078, jelly: 0xb82414, "martyred shade": 0xe89820,
  "molten gargoyle": 0xb84018, "weeping skull": 0x2c74c0, daeva: 0xc08c28, angel: 0xa0b0cc, juggernaut: 0x52645c, "polar bear": 0xdcd8cc, "snake": 0x5c8a3c, "fulminant prism": 0xe0b848, "shadow prism": 0x4a3484, "star jelly": 0xa8b0c0,
};
const CAPES: Record<string, number> = { "vault guard": 0x2c9c94, "vault sentinel": 0x2448b0, "vault warden": 0xb02418, "ironbound preserver": 0x1c7a2c, "ironbound beastmaster": 0x7a5428, "ironbound convoker": 0xd09428 };

type Maker = (k: Kit, m: Monster) => Parts;
const person = (f: Figure): Maker => (k, m) => figure(k, f, m.inv.weapon);
const floating = (p: Parts): Parts => { p.floats = true; return p; };
/** What an animated weapon is, when the game didn't say. */
const anyWeapon = (m: Monster, sub: string): Item => m.inv.weapon ?? { uid: 0, cls: "weapon", sub, quantity: 1, plus: 0 };

/** Dress for a job: wizards get hats, knights helmets, priests mitres. */
function calling(name: string): Figure {
  if (/necromancer|death mage|demonolog|occult|warlock|hellbinder|hexer|soul scholar|corrupter|soulmonger|boggart/i.test(name)) return { dress: "robe", hat: "hood" };
  if (/mage|wizard|sorcer|conjur|mancer|annihilator|elementalist|arcanist|shaman|enchantress|witch|illusion|mystic|convoker|ritualist|meteoran|scorcher|stormcaller|Cassandra|Josephine|Jessica|Kirke|Nikola|Louise|Cloud|Roxanne|Sprozz|Ilsuiw|Fannar|Dowan|shifter/i.test(name)) return { dress: "robe", hat: "wizard" };
  if (/priest|acolyte|hierophant|saint|monk|druid|servant of|whisper|apostle|oracle|Norris|Nergalle|Roka/i.test(name)) return { dress: "robe", hat: "mitre" };
  if (/knight|warrior|warden|guard|sentinel|warlord|sergeant|captain|preserver|champion|defender|blademaster|myrmidon|warmonger|instructor|beastmaster|thunderhulk|reaver|Frederick|Margery|Rupert|Donald|Duvessa|Wiglaf|Jorgrun|Frances|Saint|Urug|Harold|Louise|Zenata|tyrant|annihil/i.test(name)) return { dress: "armour", hat: "helmet" };
  return { dress: "tunic" };
}

const vivid = (c: number): number => { const q = new THREE.Color(c).convertLinearToSRGB(); return Math.max(q.r, q.g, q.b) - Math.min(q.r, q.g, q.b); };
const TAILS: Record<string, number> = { naga: 0x1c6a2c, nagaraja: 0xb02814, "naga sharpshooter": 0x9a9ca4, merfolk: 0x3c9c88 };
/** People down to the waist. The rest has a colour of its own. */
const naga = (k: Kit): Figure => ({ skin: mix(k.palette[0] ?? k.colour, 0xd8a070, 0.3), hide: TAILS[k.body.name] ?? [...k.palette.slice(1)].sort((a, b) => vivid(b) - vivid(a))[0] ?? k.colour, hair: 0x1c1410, eye: 0xffe040, bulk: 1.15, chest: 1.25, waist: 0.75, hands: 1.5, head: 1.1 });

const demonEye = 0xff3010;
const seedOf = (m: Monster): number => m.def.name.length * 7 + m.def.name.charCodeAt(0);

/** First match wins. Names come before the general rules by letter and shape in `general`. */
const BY_NAME: [RegExp, Maker][] = [
  // --- things that fight by themselves
  [/^dancing weapon$/, (k, m) => C.weapon(k, anyWeapon(m, pickBy(String(m.uid), ["WPN_LONG_SWORD", "WPN_WAR_AXE", "WPN_MACE", "WPN_SCIMITAR", "WPN_HALBERD", "WPN_TRIDENT"])))],
  [/^spectral weapon$/, (k, m) => C.weapon(k, anyWeapon(m, "WPN_LONG_SWORD"), { ghost: true })],
  [/^rending blade$/, (k, m) => C.weapon(k, anyWeapon(m, "WPN_SCIMITAR"), { ghost: true })],
  [/^undying armoury$/, (k, m) => C.weapon(k, anyWeapon(m, "WPN_GREAT_SWORD"), { count: 5 })],
  [/haunted armour|armour echo/, (k, m) => emptyArmour(k, m.inv.weapon)],
  [/ tome$/, (k) => C.tome(k)],
  [/^living spell$/, (k) => C.energyOrb(k, { kind: "comet" })],
  // --- four legs
  [/iguana/, (k) => C.lizard(k, { crest: true })],
  [/frilled lizard/, (k) => C.lizard(k, { frill: true })],
  [/basilisk/, (k) => C.lizard(k, { crown: true, scutes: true })],
  [/snapping turtle/, (k, m) => C.turtle(k, { spiked: m.def.name.startsWith("alligator") })],
  [/mountainshell/, (k) => C.turtle(k, { mountain: true })],
  [/crocodile|alligator/, (k) => C.lizard(k, { snout: 0.42, scutes: true, bulk: 1.35 })],
  [/komodo/, (k) => C.lizard(k, { snout: 0.24, tongue: true, bulk: 1.2 })],
  [/giant lizard/, (k) => C.lizard(k)],
  [/bunyip/, (k) => C.lizard(k, { snout: 0.26, bulk: 1.5, scutes: true })],
  [/seismosaurus egg/, (k) => C.construct(k, { kind: "egg" })],
  [/seismosaurus/, (k) => C.sauropod(k)],
  [/felid|Natasha/, (k) => C.cat(k)],
  [/hell hound|oblivion hound/, (k, m) => C.canine(k, { fire: /hell/.test(m.def.name), mane: true, eyes: demonEye })],
  [/raiju|inugami/, (k) => C.canine(k, { mane: true, eyes: 0x80e0ff })],
  [/warg/, (k) => C.canine(k, { mane: true })],
  [/hound|jackal|wolf$/, (k) => C.canine(k)],
  [/hell hog/, (k) => C.hog(k, { fire: true })],
  [/hog$|swine/, (k) => C.hog(k)],
  [/ice beast/, (k) => C.bear(k, { ice: true })],
  [/bear$/, (k) => C.bear(k)],
  [/echidna/, (k) => C.rodent(k, { spines: true })],
  [/quokka/, (k) => C.rodent(k, { tail: "short" })],
  [/\brat$/, (k) => C.rodent(k)],
  [/hellephant/, (k) => C.elephant(k, { fire: true })],
  [/elephant$|Nellie/, (k) => C.elephant(k)],
  [/dream sheep/, (k) => C.bovine(k, { wool: true })],
  [/yak$/, (k) => C.bovine(k, { shag: true })],
  [/catoblepas/, (k) => C.bovine(k, { droop: true, shag: true, horn: 0.18 })],
  [/apis/, (k) => C.bovine(k, { gold: true })],
  [/sphinx/, (k) => C.chimera(k, { head: "human", wings: true })],
  [/hippogriff/, (k) => C.chimera(k, { head: "eagle", wings: true })],
  [/manticore/, (k) => C.chimera(k, { head: "lion", wings: true, spikes: true })],
  [/mutant beast/, (k) => C.chimera(k, { head: "beast" })],
  [/frog|toad$|Ribbit/, (k, m) => C.frog(k, { warts: /toad|goliath/.test(m.def.name), crown: /Ribbit/.test(m.def.name) })],
  [/crab$/, (k, m) => C.crab(k, { fire: /fire|apocalypse/.test(m.def.name), big: /apocalypse/.test(m.def.name) })],
  // --- dragons
  [/hydra$/, (k, m) => C.dragon(k, { heads: /Lernaean/.test(m.def.name) ? 9 : 5 })],
  [/Bai Suzhen/, (k, m) => (m.def.shape === "snake" ? C.snake(k, { horns: true }) : figure(k, { skin: SKIN.pale, dress: "robe", hair: 0xf0f0f8, horns: "small" }, m.inv.weapon))],
  [/bone dragon/, (k) => C.dragon(k, { wings: true, bones: true })],
  [/iron dragon/, (k) => C.dragon(k, { long: true })],
  [/lindwurm/, (k) => C.dragon(k, { wyvern: true, long: true })],
  [/wyrmhole/, (k) => C.snake(k, { horns: true })],
  [/drake$|wyvern/, (k) => C.dragon(k, { wings: true, wyvern: true })],
  [/dragon$|Xtahua|Serpent of Hell/, (k) => C.dragon(k, { wings: true })],
  // --- creeping and flying
  [/Arachne|jorogumo/, (k) => C.spider(k, { rider: (kk) => { figure(kk, { skin: SKIN.pale, hair: 0x181418, lower: "none", seat: -0.22, dress: "tunic" }); } })],
  [/scorpion/, (k) => C.scorpion(k)],
  [/redback/, (k) => C.spider(k, { mark: 0xff2020 })],
  [/broodmother/, (k) => C.spider(k, { fat: 1.35, hairy: true })],
  [/orb spider/, (k) => C.spider(k, { fat: 1.15, mark: 0xf0f060 })],
  [/wolf spider|tarantella/, (k) => C.spider(k, { hairy: true })],
  [/spider|culicivora/, (k) => C.spider(k)],
  [/demonic crawler/, (k) => C.snake(k, { worm: true, legged: true })],
  [/pharaoh ant/, (k) => C.insect(k, { kind: "ant" })],
  [/clockroach|radroach/, (k, m) => C.insect(k, { kind: "roach", metal: /clock/.test(m.def.name) })],
  [/beetle|scarab|program bug/, (k, m) => C.insect(k, { kind: "beetle", horn: /boulder|phalanx/.test(m.def.name) })],
  [/clockwork bee/, (k) => C.insect(k, { kind: "bee", metal: true })],
  [/meliai/, person({ skin: 0xe0b040, dress: "bare", wings: "insect", face: "ant", tail: "thick" })],
  [/bee$/, (k) => C.insect(k, { kind: "bee", stripes: true })],
  [/hornet|wasp/, (k) => C.insect(k, { kind: "wasp", stripes: true })],
  [/mosquito/, (k) => C.insect(k, { kind: "mosquito" })],
  [/moth|butterfly/, (k) => C.insect(k, { kind: "moth" })],
  [/fire bat/, (k) => C.bat(k, { fire: true })],
  [/bat$/, (k) => C.bat(k)],
  [/bennu/, (k) => C.bird(k, { crest: true, tail: 0.55, glow: true })],
  [/shrike|raven/, (k, m) => C.bird(k, { beak: /shrike/.test(m.def.name) ? 0.26 : 0.17 })],
  [/sky beast/, (k) => C.fish(k)],
  [/skyshark/, (k) => C.fish(k, { shark: true })],
  [/marrowcuda/, (k) => C.fish(k, { bones: true, shark: true })],
  [/rock fish/, (k) => C.fish(k, { rock: true })],
  // --- long and legless
  [/brain worm|ribbon worm/, (k) => C.snake(k, { worm: true })],
  [/steelbarb/, (k) => C.snake(k, { worm: true, maw: true, spines: true })],
  [/worm$/, (k) => C.snake(k, { worm: true, maw: true })],
  [/leech/, (k) => C.snake(k, { worm: true, leech: true })],
  [/bes kemwar/, (k) => C.snake(k, { worm: true })],
  [/snaplasher/, (k) => C.tentacle(k, { vine: true })],
  [/tentacle( segment)?$/, (k) => C.tentacle(k)],
  [/eel$|sea snake/, (k) => C.snake(k, { fin: true })],
  [/mamba|guardian serpent|mana viper|Aizul/, (k) => C.snake(k, { hood: true })],
  // --- sea and slime
  [/^kraken$/, (k) => C.kraken(k)],
  [/octopode|Erica/, (k) => C.octopus(k)],
  [/jellyfish/, (k) => C.octopus(k, { arms: 10 })],
  [/nargun|rockslime/, (k) => C.blob(k, { rock: true })],
  [/slymdra/, (k) => C.blob(k, { heads: 4 })],
  [/Royal Jelly/, (k) => C.blob(k, { crown: true, eyes: 5 })],
  [/ooze|Dissolution|amoeba|plasmodium/, (k) => C.blob(k, { eyes: 6 })],
  [/elephant slug/, (k) => C.slug(k, { trunk: true })],
  [/dart slug/, (k) => C.slug(k, { darts: true })],
  [/snail|Gastronok/, (k) => C.slug(k, { shell: true })],
  // --- plants
  [/wandering mushroom|deathcap|sleepcap/, (k) => C.mushroom(k, { walks: true })],
  [/burstshroom|ballistomycete$|sporangium/, (k) => C.mushroom(k, { balloon: true })],
  [/toadstool|fungus/, (k) => C.mushroom(k)],
  [/ballistomycete spore/, (k) => C.construct(k, { kind: "spore" })],
  [/oklob/, (k) => C.plant(k, { kind: "oklob" })],
  [/lotus/, (k) => C.plant(k, { kind: "lotus" })],
  [/briar/, (k) => C.plant(k, { kind: "briar" })],
  [/nettle/, (k) => C.plant(k, { kind: "nettle" })],
  [/withered/, (k) => C.plant(k, { kind: "dry" })],
  [/starflower/, (k) => C.plant(k, { kind: "coils" })],
  [/flower/, (k) => C.plant(k, { kind: "flower" })],
  [/demonic plant|alderking|thorn hunter/, (k, m) => (m.def.name === "demonic plant" ? C.plant(k, { kind: "coils" }) : C.tree(k, { thorns: true }))],
  [/mangrove/, (k) => C.tree(k, { roots: true })],
  [/animated tree/, (k) => C.tree(k)],
  [/^plant$|^bush$/, (k) => C.plant(k, { kind: "bush" })],
  // --- eyes, orbs and skulls
  [/brain$/, (k) => C.eye(k, { kind: "brain" })],
  [/great orb of eyes/, (k) => C.eye(k, { kind: "many" })],
  [/^ophan$/, (k) => C.eye(k, { kind: "wheel" })],
  [/golden eye/, (k) => C.eye(k, { kind: "gold" })],
  [/shining eye|eye of devastation/, (k) => C.eye(k, { kind: "spiked" })],
  [/eye of draining/, (k) => C.eye(k, { kind: "draining" })],
  [/glass eye/, (k) => C.eye(k, { kind: "glass" })],
  [/lost soul|soul wisp|will-o|bound soul/, (k) => C.wisp(k, { face: true })],
  [/creeping inferno/, (k) => C.wisp(k, { ground: true, fire: FIRE })],
  [/foxfire/, (k) => C.wisp(k, { fire: FIRE })],
  [/solar ember|blazeheart core/, (k) => C.energyOrb(k, { kind: "sun" })],
  [/orb of fire/, (k) => C.energyOrb(k, { kind: "flames" })],
  [/shooting star/, (k) => C.energyOrb(k, { kind: "shooting" })],
  [/ball lightning|thermic dynamo/, (k) => C.energyOrb(k, { kind: "bolts" })],
  [/prism/, (k) => C.energyOrb(k, { kind: "prism" })],
  [/orb of winter/, (k) => C.energyOrb(k, { kind: "frost" })],
  [/wretched star/, (k) => C.energyOrb(k, { kind: "star" })],
  [/orb of entropy/, (k) => C.energyOrb(k, { kind: "entropy" })],
  [/globe of annihilation|lurking horror/, (k) => C.energyOrb(k, { kind: "dark" })],
  [/^boulder$/, (k) => C.construct(k, { kind: "boulder" })],
  [/bomblet|monarch bomb/, (k, m) => C.construct(k, { kind: /monarch/.test(m.def.name) ? "bigbomb" : "bomb" })],
  [/aspiring flesh/, (k, m) => C.aberration(k, { eyes: 3, seed: seedOf(m) })],
  [/battlesphere|destruction/, (k) => C.energyOrb(k)],
  [/curse toe/, (k) => C.toe(k)],
  [/chonchon/, (k) => C.skull(k, { ears: true, flesh: true })],
  [/putrid mouth/, (k) => C.skull(k, { flesh: true })],
  [/skull$|Murray/, (k, m) => C.skull(k, { horns: /curse|Murray/.test(m.def.name), red: /laughing/.test(m.def.name) })],
  // --- the Abyss and worse
  [/^tentacled|Mlioglotl/, (k, m) => C.monstrosity(k, { eye: m.def.name === "tentacled monstrosity" ? undefined : 0xd050ff })],
  [/crawling flesh cage|tentacled|Mlioglotl|horror$/, (k, m) => C.aberration(k, { tentacles: 8, eyes: 7, seed: seedOf(m) })],
  [/starcursed mass/, (k) => C.blob(k, { eyes: 14 })],
  [/zyme/, (k) => C.blob(k, { eyes: 8 })],
  [/abomination|ugly thing/, (k, m) => C.aberration(k, { eyes: 4, spikes: /very|large/.test(m.def.name), seed: seedOf(m) })],
  [/worldbinder/, (k) => C.vortex(k, { eyes: true, pale: true })],
  [/Orb Guardian/, person({ bulk: 1.5, arms: 1.15, claws: true, horns: "crown", glow: true, face: "troll", eye: 0xff80ff, tail: "thick" })],
  // --- elements and weather
  [/earth elemental/, (k) => C.elemental(k, { kind: "earth" })],
  [/iron elemental|quicksilver elemental/, (k) => C.elemental(k, { kind: "iron" })],
  [/fire elemental/, (k) => C.elemental(k, { kind: "fire" })],
  [/erythrospite/, (k, m) => C.aberration(k, { eyes: 5, limbs: true, spikes: true, seed: seedOf(m) })],
  [/water elemental|wellspring/, (k) => C.elemental(k, { kind: "water" })],
  [/air elemental|^elemental$/, (k) => C.elemental(k, { kind: "air" })],
  [/fire vortex/, (k) => C.vortex(k, { fire: true })],
  [/poltergeist|polterguardian/, (k) => C.vortex(k, { eyes: true, debris: true })],
  [/vortex|maelstrom|twister/, (k, m) => C.vortex(k, { debris: /twister/.test(m.def.name) })],
  // --- made things
  [/lightning spire|pillar of|screaming refraction/, (k) => C.construct(k, { kind: "spire" })],
  [/obelisk/, (k) => C.construct(k, { kind: "obelisk" })],
  [/block of ice/, (k) => C.construct(k, { kind: "block" })],
  [/barricade/, (k) => C.construct(k, { kind: "barricade" })],
  [/cannon|mortar/, (k) => C.construct(k, { kind: "cannon" })],
  [/turret/, (k) => C.construct(k, { kind: "turret" })],
  [/sawblade/, (k) => C.construct(k, { kind: "saw" })],
  [/tesseract/, (k) => C.construct(k, { kind: "cubes" })],
  [/pile of/, (k) => C.construct(k, { kind: "pile" })],
  [/machine|alembic/, (k) => C.construct(k, { kind: "machine" })],
  [/undertaker/, (k) => C.scorpion(k)],
  [/peacekeeper/, person({ metal: true, dress: "bare", lower: "armadillo", face: "blank", bulk: 1.2 })],
  [/ushabti/, person({ stone: true, dress: "wraps", face: "muzzle", ears: "dog" })],
  [/crystal (guardian|statue)|orange crystal|ice statue|Roxanne/, person({ crystal: true, bulk: 1.2, face: "blank" })],
  [/training dummy/, person({ skin: 0xd8b878, dress: "wraps", face: "blank" })],
  [/gargoyle/, person({ stone: true, bulk: 1.2, chest: 1.35, waist: 0.74, hands: 1.8, feet: 1.7, arms: 1.3, stoop: 0.3, leg: 0.7, horns: "small", wings: "bat", tail: "devil", claws: true, face: "troll" })],
  [/golem|paragon|spellspark servitor|statue|saltling|Vv/, (k, m) => figure(k, { bulk: 1.5, arms: 1.4, head: 0.7, chest: 1.4, waist: 0.72, hands: 2, fore: 1.6, feet: 1.7, leg: 0.62, stoop: 0.12, face: "blank", stone: !/iron|platinum|electric/.test(m.def.name), metal: /iron|platinum|electric/.test(m.def.name), eye: /blazeheart|iron/.test(m.def.name) ? 0xff8020 : 0x80e0ff }, m.inv.weapon)],
  // --- the dead
  [/death cob/, person({ skin: 0x60a038, dress: "bare", face: "cob", bulk: 0.8 })],
  [/ancient champion/, person({ dress: "bones", face: "skull", head: 1.25, hands: 1.7, arms: 1.15, hat: "helmet", cape: 0x6a1420, eye: 0xff6020 })],
  [/skeletal|champion|bone/, (k, m) => figure(k, { dress: "bones", face: "skull", head: 1.3, hands: 1.7, arms: 1.15, hat: /warrior|champion/.test(m.def.name) ? "helmet" : undefined, cape: /warrior|champion/.test(m.def.name) ? k.second : undefined }, m.inv.weapon)],
  [/lich$|Boris|Josephina|halazid|stoker/, (k, m) => figure(k, { skin: 0xe0d8c0, dress: "robe", face: "skull", hat: /lich|Boris/.test(m.def.name) ? "crown" : "hood", eye: 0x60ff90 }, m.inv.weapon)],
  [/mummy|Khufu|Menkaure/, (k, m) => figure(k, { dress: "wraps", skin: 0xd8c8a0, face: "blank", eye: 0xffa030, hat: /royal|Khufu|Menkaure/.test(m.def.name) ? "crown" : /priest/.test(m.def.name) ? "mitre" : undefined, cape: /royal|Khufu|Menkaure/.test(m.def.name) ? 0x24408c : /priest/.test(m.def.name) ? 0xa83020 : undefined, hands: 1.6, head: 1.15, stoop: 0.16 }, m.inv.weapon)],
  [/draugr/, person({ skin: 0x8c9488, dress: "armour", mail: "mail", face: "skull", hat: "helmet", hands: 1.6, stoop: 0.15, cape: 0x3c3428, eye: 0x60c0ff })],
  [/zombie|ghoul|necrophage|husk|bog body|cognitogaunt|wretch|wendigo/, (k, m) => figure(k, { skin: /wendigo/.test(m.def.name) ? undefined : mix(SKIN.dead, k.colour, 0.35), dress: "tunic", stoop: 0.45, arms: 1.35, hands: 1.8, feet: 1.4, head: 1.15, waist: 0.75, claws: true, bulk: /bloated/.test(m.def.name) ? 1.4 : 0.95, eye: 0xf0ff80, horns: /wendigo/.test(m.def.name) ? "crown" : undefined, face: /wendigo/.test(m.def.name) ? "skull" : "human" }, m.inv.weapon)],
  [/simulacrum/, person({ crystal: true, face: "blank" })],
  [/spectral thing|player ghost|shadow puppet/, person({ dress: "shroud" })],
  [/burial acolyte/, person({ skin: 0x24243c, face: "muzzle", ears: "dog", dress: "robe", hands: 1.5, eye: 0xffc030 })],
  [/Blorkula/, person({ skin: 0x9a9488, dress: "robe", cape: 0x8a1018, bulk: 1.3, head: 1.15, jaw: 1.6, hands: 1.6, tusks: true, ears: "pointed", eye: 0xff2020 })],
  [/flayed ghost/, person({ skin: 0xa82c24, dress: "bones", face: "skull", head: 1.3, hands: 1.8, arms: 1.4, stoop: 0.3, lower: "smoke", hide: 0x8a1410, eye: 0xffffff })],
  [/vampire|Jory/, person({ skin: SKIN.pale, dress: "robe", cape: 0x8a1018, hair: 0x14100e, eye: 0xff2020, ears: "pointed" })],
  [/jiangshi/, person({ skin: 0x98b0a0, dress: "robe", hat: "wizard", eye: 0xff4040 })],
  [/wight|revenant|Nobody|death knight|hell knight/, person({ skin: 0xa8a8a0, dress: "armour", hat: "helmet", cape: 0x2c2030, face: "skull", eye: 0x80c0ff })],
  // --- people of other shapes
  [/spriggan rider/, (k, m) => { const p = C.insect(k, { kind: "wasp", stripes: true }); figure(k, { skin: SKIN.green, seat: -0.2, head: 1.1, leg: 0.5, ears: "pointed", bulk: 0.75, hat: "helmet" }, m.inv.weapon); k.P.floats = true; k.P.flap = [40, 0.35]; k.P.height = 2.2; return p; }],
  [/goblin rider/, (k, m) => { const own = k.colour; k.colour = 0x4c6a48; C.dragon(k, { wings: true, wyvern: true }); k.colour = own; figure(k, { skin: SKIN.goblin, seat: 0.62, leg: 0.45, ears: "long", bulk: 0.75, head: 1.1 }, m.inv.weapon); return k.finish(2); }],
  [/fenstrider/, person({ skin: SKIN.green, dress: "robe", hat: "wizard", leg: 1.15, bulk: 0.8 })],
  [/howler monkey/, person({ bulk: 1, arms: 1.85, hands: 1.8, feet: 1.5, tail: "monkey", stoop: 0.75, leg: 0.5, head: 1.35, face: "troll", ears: "round", tusks: true, hair: 0x6a2c14 })],
  [/minotaur|Asterion/, person({ skin: 0x8a5a38, bulk: 1.35, chest: 1.4, waist: 0.75, hands: 1.7, arms: 1.2, fore: 1.35, head: 1.25, stoop: 0.18, face: "bull", horns: "bull", lower: "goat", dress: "tunic" })],
  [/yaktaur/, person({ skin: 0x7a5232, face: "bull", horns: "bull", lower: "horse", bulk: 1.15 })],
  [/centaur|Nessos/, person({ skin: SKIN.tan, hair: 0x3a2414, lower: "horse" })],
  [/armataur/, person({ skin: 0xa08060, lower: "armadillo", face: "snout", ears: "round" })],
  [/faun|satyr/, person({ skin: SKIN.tan, horns: "curled", lower: "goat", beard: 0x4a2c18, hair: 0x4a2c18 })],
  [/naga|Vashnia|salamander/, (k, m) => figure(k, { ...calling(m.def.name), ...naga(k), lower: "snake" }, m.inv.weapon)],
  [/merfolk|Ilsuiw|siren/, (k, m) => figure(k, { ...calling(m.def.name), dress: "tunic", hat: undefined, skin: /avatar|siren|Ilsuiw/.test(m.def.name) ? SKIN.sea : SKIN.tan, hide: naga(k).hide, lower: "fish", hair: pickBy(m.def.name, [0x208060, 0x2060a0, 0xb04060]) }, m.inv.weapon)],
  [/nymph|dryad|eleionoma/, (k, m) => figure(k, { skin: /nymph/.test(m.def.name) ? 0x90c8e8 : 0x9ac078, hair: /nymph/.test(m.def.name) ? 0x3080d0 : 0x3c8a30, dress: "robe", ears: "pointed" }, m.inv.weapon)],
  [/harpy/, person({ skin: SKIN.tan, hair: 0x4a2c18, wings: "feather", web: 0xb05a24, claws: true, lower: "goat" })],
  [/formicid|entropy weaver|Xak'krixis/, person({ skin: undefined, dress: "bare", face: "ant", fourArms: true, bulk: 1.05 })],
  [/barachi|Jeremiah/, person({ skin: 0x6a9a4a, face: "frog", head: 1.15 })],
  [/tengu|Sojobo/, (k, m) => figure(k, { ...calling(m.def.name), hat: undefined, skin: 0x34343e, face: "beak", wings: "feather", web: 0x2c2c38, claws: true, hands: 1.6 }, m.inv.weapon)],
  [/rakshasa|nekomata/, person({ skin: 0xd08840, face: "cat", ears: "dog", dress: "robe", tail: "monkey", claws: true })],
  [/djinni|efreet/, person({ dress: "bare", lower: "smoke", bulk: 1.2, horns: "small", beard: 0x201410, eye: 0xffe060 })],
  [/Azrael|Mara$/, person({ dress: "bare", lower: "smoke", bulk: 1.25, horns: "bull", eye: 0xffe060 })],
  [/vine stalker|Maurice/, (k, m) => figure(k, { skin: m.def.name === "Maurice" ? SKIN.tan : 0x6a9a50, hair: m.def.name === "Maurice" ? 0x3a2414 : 0x2c6a24, hat: m.def.name === "Maurice" ? "hood" : undefined, dress: "tunic" }, m.inv.weapon)],
  [/Crazy Yiuf/, (k, m) => figure(k, { skin: 0x5c3517, dress: "bare", face: "muzzle", ears: "dog", head: 1.5, bulk: 0.92, chest: 1.2, waist: 0.8, leg: 0.5, arms: 1.25, hands: 1.8, feet: 1.75, fore: 1.3, stoop: 0.34, claws: true, tail: "thin", eye: 0x58e000, live: speaks(m), wild: { mane: 0x7c766a, rag: 0x2e5a3a } }, m.inv.weapon)],
  [/Klown/, person({ skin: 0xfff4ec, hair: 0xff8020, redNose: true })],
  [/shapeshifter|protean/, person({ face: "blank", crystal: true, arms: 1.15 })],
];

/** Anything the list above doesn't name, by its console letter and then by shape. */
function general(k: Kit, m: Monster): Parts {
  const d = m.def, w = m.inv.weapon, job: Figure = wasKeeper(m) ? { dress: "tunic", apron: pickBy(m.customName!, [0xe8dcc0, 0xd8b070, 0xa8c0a0]), scarf: pickBy(m.customName!, [0xb03a2c, 0x3a62a8, 0x2e7058, 0xc08a2c]) } : calling(d.name), say = (f: Figure) => figure(k, { live: speaks(m), ...job, ...f }, w), n = d.name;
  if (/humanoid|^misc$/.test(d.shape)) {
    if (/^[ogK]$/.test(d.glyph) && job.hat === "mitre") job.hat = /^orc /.test(d.name) ? undefined : "hood";
    const hair = pickBy(n, HAIR), bearded = !/female|neutral/.test(d.flags.join()) && n.length % 3 === 0;
    switch (d.glyph) {
      case "@": case "p": case "a":
        return say({ skin: pickBy(n, [SKIN.human, SKIN.human, SKIN.tan, SKIN.pale]), hair, beard: bearded ? hair : undefined, bulk: n === "halfling" ? 0.9 : 1, cape: CAPES[n] ?? (d.unique ? 0x5a2030 : undefined) });
      case "o": return say({ skin: 0xa87850, tusks: true, bulk: 1.25, chest: 1.22, hands: 1.55, feet: 1.45, leg: 0.64, arms: 1.16, stoop: 0.16, head: 1.1, jaw: 1.6, face: "human", ears: "pointed", hair: undefined, eye: 0xff5030 });
      case "g": return /dwarf|Jorgrun|Wiglaf|mechanist/.test(n) ? say({ skin: SKIN.human, beard: 0xa04c1c, hair: 0xa04c1c, leg: 0.46, bulk: 1.3, head: 1.25, hands: 1.7, feet: 1.6, fore: 1.35 })
        : say({ skin: n === "hobgoblin" ? SKIN.hobgoblin : 0xb03c24, ears: "long", head: 1.55, bulk: 0.88, leg: 0.5, arms: 1.2, hands: 1.8, feet: 1.75, stoop: 0.28, jaw: 1.45, tusks: true, eye: 0xffe040 });
      case "K": return say({ skin: n === "kobold" ? 0x5c6c6c : mix(0x5c6c6c, k.colour, 0.25), face: "snout", ears: "dog", head: 1.5, bulk: 0.82, leg: 0.5, arms: 1.15, hands: 1.7, feet: 1.7, stoop: 0.3, tail: "thin", eye: 0xff4020 });
      case "j": return say({ skin: SKIN.gnoll, face: "muzzle", ears: "dog", stoop: 0.32, arms: 1.25, hands: 1.6, feet: 1.5, head: 1.3, chest: 1.25, waist: 0.75, tail: "thin", claws: true, eye: 0xffc030 });
      case "e": return say({ skin: SKIN.elf, ears: "pointed", hair: pickBy(n, [0xe8d8a0, 0xf0f0f0, 0xb0b0c0, 0x3a2c50]), bulk: 0.82, leg: 0.94, waist: 0.76, hands: 1.15, feet: 1.12, fore: 1, arms: 1.1, jaw: 0.9, eye: 0xff3030 });
      case "i": return say({ skin: SKIN.green, ears: "pointed", hair: 0x4a7a2c, bulk: 0.76, head: 1.5, leg: 0.52, hands: 1.5, feet: 1.6, eye: 0x80ff60 });
      // Ogres talk, so they get a face that moves (one head only: a face is made for a single head).
      case "O": return figure(k, { live: speaks(m) && !/two-headed/.test(n), dress: "bare", bulk: 1.75, arms: 1.22, head: 0.85, hands: 1.6, feet: 1.45, leg: 0.6, chest: 1.08, waist: 1.12, fore: 1.3, stoop: 0.12, face: "troll", tusks: true, heads: /two-headed/.test(n) ? 2 : 1, horns: /^oni/.test(n) ? "small" : undefined, hat: /mage/.test(n) ? "wizard" : undefined }, w);
      case "T": return figure(k, { dress: "bare", bulk: 1.3, arms: 1.75, stoop: 0.55, chest: 1.4, waist: 0.7, hands: 2, feet: 1.75, fore: 1.4, leg: 0.64, head: 1.1, eye: 0xff3018, face: "troll", claws: true, tusks: true, ears: "pointed", metal: /iron/.test(n) }, w);
      case "C": return figure(k, { skin: /cactus|stone|iron|leviathan|fire|frost|jugger|Chuck/.test(n) ? undefined : SKIN.tan, dress: /cactus|stone|iron|leviathan|jugger|fire|frost|Chuck/.test(n) ? "bare" : /titan|Antaeus/.test(n) ? "armour" : "tunic", bulk: 1.5, chest: 1.3, waist: 0.82, arms: 1.25, hands: 1.7, feet: 1.5, fore: 1.35, leg: 0.62, head: 0.82, jaw: 1.5, stoop: 0.12, heads: n === "ettin" ? 2 : 1, oneEye: /cyclops|Polyphemus/.test(n), spikes: /cactus/.test(n) ? 0xf0f0c0 : undefined, stone: /stone/.test(n), metal: /iron/.test(n), beard: /fire/.test(n) ? 0xff6020 : /frost|titan|Antaeus/.test(n) ? 0xe0f0ff : undefined, hair: /fire/.test(n) ? 0xff6020 : /frost|titan|Antaeus/.test(n) ? 0xe0f0ff : undefined }, w);
      case "A": return figure(k, { skin: /profane/.test(n) ? 0x8a8098 : 0xf0d8b8, web: /profane/.test(n) ? 0x34303c : /seraph/.test(n) ? 0xf0b840 : undefined, dress: /seraph|daeva|Mennas|profane|angel/.test(n) ? "armour" : "robe", wings: "feather", halo: !/profane/.test(n), hair: 0xf0d070, eye: 0xfff0a0 }, w);
      case "W": return figure(k, { dress: "shroud", claws: true, hat: undefined, eye: /shadow/.test(n) ? 0xc060ff : 0xc0f0ff }, w);
      case "V": return say({ skin: SKIN.pale, cape: 0x8a1018, eye: 0xff2020 });
      case "Z": case "z": return figure(k, { skin: mix(SKIN.dead, k.colour, 0.35), dress: "tunic", stoop: 0.35, arms: 1.2, hands: 1.6, head: 1.15, waist: 0.78, eye: 0xf0ff80 }, w);
      case "d": case "q": return figure(k, { ...job, dress: job.dress === "tunic" ? "bare" : job.dress, hat: undefined, skin: d.glyph === "q" ? mix(k.colour, 0x508050, 0.4) : k.colour, face: "dragon", tail: "thick", claws: true, bulk: 1.1, wings: /wing/.test(d.shape) ? "bat" : undefined }, w);
      case "6": return say({ skin: mix(k.colour, 0xa04050, 0.5), horns: "curled", tail: "devil", eye: demonEye });
      case "&": return figure(k, { dress: "armour", skin: mix(k.colour, 0x803030, 0.3), bulk: 1.35, horns: "crown", claws: true, eye: demonEye, wings: "bat", cape: 0x400810, tail: "devil" }, w);
      case "1": case "2": case "3": case "4": case "5": {
        const big = d.glyph <= "2", imp = d.glyph === "5";
        if (/reaper/.test(n)) return figure(k, { dress: "robe", skin: 0xe8e0c8, face: "skull", hat: "hood" }, w ?? { uid: 0, cls: "weapon", sub: "WPN_SCYTHE" in DATA.items.weapons ? "WPN_SCYTHE" : "WPN_GLAIVE", quantity: 1, plus: 0 });
        if (/shadow|smoke|soul eater|drude/.test(n)) return figure(k, { dress: "bare", lower: "smoke", horns: "curled", claws: true, eye: 0xffffff, arms: 1.2 }, w);
        if (/green death|neqoxec|zykzyl|cacodemon|sin beast/.test(n)) return figure(k, { dress: "bare", bulk: 1.75, chest: 1.25, hands: 1.8, feet: 1.6, leg: 0.6, fore: 1.35, stoop: 0.2, face: "troll", horns: "small", claws: true, arms: 1.15, eye: demonEye, tusks: true }, w);
        if (/Sentinel/.test(n)) return figure(k, { dress: "armour", bulk: 1.6, face: "blank", horns: "crown", spikes: 0x909098, eye: demonEye, hat: "helmet" }, w);
        return figure(k, {
          dress: "bare", bulk: big ? 1.35 : imp ? 0.8 : 1.05, head: imp ? 1.55 : 1.1, chest: imp ? 1.1 : 1.35, waist: imp ? 1.05 : 0.72, hands: 1.75, feet: 1.6, arms: imp ? 1.15 : 1.3, leg: imp ? 0.45 : 0.74, stoop: 0.2, jaw: 1.4, horns: pickBy(n, ["bull", "curled", "small"] as const), tail: "devil", claws: true, eye: demonEye, face: pickBy(n, ["troll", "human", "bull"] as const), ears: imp ? "long" : "pointed",
          wings: /wing/.test(d.shape) ? "bat" : undefined, spikes: /Executioner|tormentor|rust|iron/.test(n) ? 0xd0c8b0 : undefined, metal: /iron|rust/.test(n), crystal: /ice|Ice/.test(n),
        }, w);
      }
    }
    if (/humanoid/.test(d.shape)) return say({ skin: SKIN.human, hair, wings: /wing/.test(d.shape) ? "bat" : undefined, tail: /tail/.test(d.shape) ? "thin" : undefined });
    if (/^(player|giant|human)$/.test(n)) return say({ skin: SKIN.human, hair });
  }
  switch (d.shape) {
    case "centaur": return say({ skin: SKIN.tan, lower: "horse" });
    case "naga": return say({ skin: SKIN.green, lower: "snake" });
    case "quadruped_winged": return C.dragon(k, { wings: true });
    case "quadruped": case "quadruped_tailless": return C.canine(k);
    case "snake": return C.snake(k);
    case "centipede": return C.snake(k, { worm: true, legged: true });
    case "fish": return C.fish(k);
    case "insect": return C.insect(k, { kind: "beetle" });
    case "insect_winged": return C.insect(k, { kind: "bee" });
    case "arachnid": return C.spider(k);
    case "bat": return C.bat(k);
    case "bird": return C.bird(k);
    case "blob": return C.blob(k);
    case "snail": return C.slug(k, { shell: true });
    case "fungus": return C.mushroom(k);
    case "plant": return C.plant(k, { kind: "bush" });
    case "orb": return d.glyph === "G" ? C.eye(k) : C.energyOrb(k);
  }
  if (d.genus === "jelly" || d.glyph === "J") return C.blob(k);
  if (d.glyph === "S") return C.snake(k);
  if (d.glyph === "G") return C.eye(k);
  if (d.glyph === "X" || d.glyph === "x") return C.aberration(k, { tentacles: 5, seed: seedOf(m) });
  return C.marker(k);
}

/** Another player's looks, and a word for them that changes when they put on something else. */
function lookOf(m: Monster): PlayerLook | undefined {
  const p = m.avatarOf?.player as unknown as { playerName: string; species: { id: string }; job: { id: string }; helmet?: string; offhand?: Item; cloak?: string; gloves?: string; boots?: string; equip?: Partial<Record<"helmet" | "offhand" | "cloak" | "gloves" | "boots", Item>> } | undefined;
  const e = p?.equip;
  return p && {
    name: p.playerName, species: p.species.id, job: p.job.id, helmet: p.helmet ?? e?.helmet?.sub ?? "", offhand: p.offhand ?? e?.offhand,
    cloak: p.cloak ?? e?.cloak?.sub, gloves: p.gloves ?? e?.gloves?.sub, boots: p.boots ?? e?.boots?.sub,
  };
}
export function outfit(m: Monster): string {
  const l = lookOf(m);
  return l ? `${l.name} ${l.helmet} ${l.offhand?.sub} ${m.inv.armour?.sub} ${l.cloak} ${l.gloves} ${l.boots} ${shapeOf(m) ?? ""}` : "";
}

/** The creature each form looks like to others. Forms that leave you in your own body are not here. */
const SHAPES: Record<string, string> = {
  dragon: "MONS_FIRE_DRAGON", statue: "MONS_STATUE", spider: "MONS_WOLF_SPIDER", hive: "MONS_QUEEN_BEE", fortress_crab: "MONS_CRAB",
  maw: "MONS_PUTRID_MOUTH", medusa: "MONS_FORMLESS_JELLYFISH", rime_yak: "MONS_YAK", serpent: "MONS_ANACONDA", sphinx: "MONS_SPHINX",
  storm: "MONS_TWISTER", sun_scarab: "MONS_BOMBARDIER_BEETLE", vampire: "MONS_VAMPIRE", walking_scroll: "MONS_WALKING_TOME",
  werewolf: "MONS_WOLF", death: "MONS_ANCIENT_CHAMPION", aqua: "MONS_WATER_ELEMENTAL", bat: "MONS_BAT", pig: "MONS_HOG",
  jelly: "MONS_JELLY", fungus: "MONS_WANDERING_MUSHROOM", wisp: "MONS_INSUBSTANTIAL_WISP", bat_swarm: "MONS_BAT",
};

/** The monster another player has become, if their form changes how they look. */
export function shapeOf(m: Monster): string | undefined {
  if (!m.avatarOf) return undefined;
  if (m.status.has("form_bat_swarm")) return DATA.monsters.MONS_VAMPIRE_BAT ? "MONS_VAMPIRE_BAT" : "MONS_BAT";
  for (const k of m.status.keys()) if (k.startsWith("form_")) { const id = SHAPES[k.slice(5)]; if (id && DATA.monsters[id]) return id; }
  return undefined;
}

/** Icons are small and shout; pigments on something this large don't. */
function muted(c: number): number {
  const q = new THREE.Color(c), o = { h: 0, s: 0, l: 0 };
  q.getHSL(o, THREE.SRGBColorSpace);
  const loud = Math.max(0, o.s - 0.6) * Math.min(1, o.l / 0.4);
  return q.setHSL(o.h, o.s - loud * 0.5, o.l * (1 - loud * 0.35), THREE.SRGBColorSpace).getHex();
}

export function build(m: Monster): Parts {
  const shape = shapeOf(m);
  // Someone in a creature's form is drawn as that creature, holding nothing.
  if (shape) return build(Object.create(m, { def: { value: DATA.monsters[shape] }, avatarOf: { value: undefined }, inv: { value: {} } }) as Monster);
  const you = lookOf(m);
  if (you) return playerParts(you, m);
  const def = m.def, name = def.name;
  const paint = (PALETTE.get(def.id?.replace("MONS_", "") ?? "") ?? []).map(muted);
  if (OWN[name] !== undefined) paint.unshift(OWN[name]);
  const k = new Kit(paint[0] ?? NATURAL[name] ?? natural(colourOf(def.colour, 0xc0c0c0)), paint);
  k.body.name = name;
  const demon = DEMONS.find(([re]) => re.test(name))?.[1];
  const own = unique(m), P = !own && demon ? demon(k, m.inv.weapon) : (own ?? BY_NAME.find(([re]) => re.test(name))?.[1] ?? general)(k, m);
  if (def.holiness.includes("demonic") && /fiend|demon|devil|hell/i.test(name)) for (const mm of P.mats) if (!mm.emissiveIntensity || mm.emissive.getHex() === 0) { mm.emissive = new THREE.Color(k.colour); mm.emissiveIntensity = 0.06; }
  if (/ghost|phantom|wraith|spectre|spectral|shadow|eidolon|shade$|soul$|soul (wisp|eater)|polter|unseen/.test(name) || def.flags.includes("insubstantial") && def.glyph === "W") {
    for (const mm of P.mats) { mm.transparent = true; mm.opacity = Math.min(mm.opacity, 0.78); if (mm.emissive.getHex() === 0) { mm.emissive = new THREE.Color(k.colour); mm.emissiveIntensity = 0.25; } }
  }
  return P;
}

/** Whether a monster is held up in the air. Tentacles reach up out of the floor, whirlwinds touch it, and fish stay in their water. */
function airborne(m: Monster, floats: boolean): boolean {
  const d = m.def;
  // Those for hire stand on their own feet, whatever they are.
  if (isMerc(m)) return false;
  return (floats || d.flags.includes("flies")) && !/tentacle|vortex|maelstrom|twister|elemental/.test(d.name) && !/water|lava|wall/.test(d.habitat);
}

/** How far a flier is raised so that it meets the player's eye. `box` is the model standing on the floor. */
function hover(box: THREE.Box3): number {
  const h = box.max.y - box.min.y;
  // Anything person-sized already has its head up there, and only needs to clear the floor.
  const want = h > 1.6 ? 0.35 - box.min.y : EYE_HEIGHT - (box.min.y + box.max.y) / 2;
  return Math.max(0, Math.min(want, 2.85 - box.max.y));
}

/** You can see through them, but there is something. */
const SPIRITS = /ghost|phantom|wraith|spectre|spectral|shadow|eidolon|shade$|soul/;
/** Seconds a monster reels from a blow. */
const REEL = 0.3, FLASH = 0.16, SLIP = 0.34;

/** The way somebody can lie with their middle at (x, z), reaching `half` to both sides, without a wall in the way: `a` or the nearest to it. */
export function roomToLie(x: number, z: number, a: number, half: number, free: (x: number, z: number) => boolean): number {
  for (let i = 0; i < 16; i++) {
    const b = a + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8, dx = Math.cos(b) * half, dz = Math.sin(b) * half;
    if ([-1, -0.6, 0.6, 1].every((k) => free(x + dx * k, z + dz * k))) return b;
  }
  return a;
}

export class MonsterView {
  parts: Parts;
  root = new THREE.Group();
  /** How far above the floor a flier is held. */
  readonly lift: number;
  /** Heights of the model's top and middle above the floor, for effects. */
  readonly top: number;
  readonly mid: number;
  hpBar: THREE.Mesh;
  hpBg: THREE.Mesh;
  allyRing?: THREE.Mesh;
  zzz?: THREE.Sprite;
  private walkPhase = Math.random() * 6;
  private lastX: number;
  private lastY: number;
  dying = 0;
  /** Seconds the corpse stays visible before the renderer drops it. */
  deathTime = 1.7;
  /** Height above the ground while hopping or toppling, added by the renderer. */
  rise = 0;
  /** It burst: nothing is left to fall over. */
  private burst = false;
  /** Its pieces have been taken away. */
  gone = false;
  private lastAttack = 0;
  private attackTime = 0.4;
  /** Alternates between ways of attacking. */
  private attackStyle = Math.floor(Math.random() * 3);
  /** Seconds left of the flash when struck. */
  private flashT = 0;
  /** Jumping out of the way of a blow: direction (world x, z), how far, and seconds left. */
  private slip = { x: 0, z: 0, far: 0, t: 0 };
  /** What killed it shows: which way, when it starts, and the time at which a frozen body stopped moving. */
  private fate?: { fate: Fate; delay: number; stopped: number };
  private size0 = 1;
  /** Reeling from a blow: direction (world x, z), strength and seconds left. */
  private reel = { x: 0, z: 1, s: 0, t: 0 };

  /** What the model was built holding; the renderer rebuilds it if that changes. */
  readonly weapon: Item | undefined;
  readonly outfit: string;
  private readonly fighter?: Fighter;
  private readonly release: () => void;
  private sculpted = false;
  private waiting: (() => void)[] = [];
  /** Where it will stay lying (in tiles), and towards which side it falls. */
  private lies?: { x: number; y: number; a: number };
  /** It is you: no name, ring or bar. */
  own = false;
  /** Another player (or their ally) who can harm you. */
  foe = false;
  private ringFoe = false;
  private label?: THREE.Sprite;
  private sit = 0;
  /** How high its hips are: how far down it goes to sit or kneel. */
  private hips?: number;
  /** How far down it is now for that. */
  private sunk = 0;
  private readonly bed: Bed;
  /** Whether there is room at a place (world x, z) to lie there. */
  free = (_x: number, _z: number): boolean => true;
  /** On the floor below it; the renderer puts it there. */
  readonly shadow?: Shadow;
  private fallen = 0;
  /** Says something, to somebody: seconds it takes, and how long ago it began. */
  private talk?: { to?: { px: number; py: number }; secs: number; t: number; laughs?: boolean };

  constructor(public m: Monster) {
    this.weapon = m.inv.weapon;
    this.outfit = outfit(m);
    this.parts = build(m);
    this.release = sculpt(this.parts, () => { this.sculpted = true; for (const f of this.waiting.splice(0)) f(); });
    this.fighter = Fighter.of(this.parts, m);
    // Giants still have to fit under a corridor's ceiling, with room below them if they fly.
    // And the smallest have to be big enough to spot and aim at.
    const flier = airborne(m, this.parts.floats), size = new THREE.Box3().setFromObject(this.parts.root).getSize(new THREE.Vector3());
    let s = Math.min(Math.max(m.sizeScale(), 0.6 / Math.max(size.x, size.y, size.z)), (flier ? 2.45 : 2.8) / this.parts.height);
    this.parts.root.scale.setScalar(s);
    if (m.rooted()) {
      // As wide as its tile, so that nobody tries to run past it, and at least waist-high.
      const wide = (TILE * 0.97) / Math.max(0.2, Math.min(size.x, size.z) * 0.5 + Math.max(size.x, size.z) * 0.5), tall = Math.min(Math.max(wide * 0.9, 1.1 / this.parts.height), 2.5 / this.parts.height);
      s = tall;
      this.parts.root.scale.set(wide, tall, wide);
    }
    this.size0 = s;
    const box = new THREE.Box3().setFromObject(this.parts.root);
    this.lift = flier ? hover(box) : 0;
    this.parts.root.position.y = this.lift;
    this.top = this.parts.height * s + this.lift;
    this.mid = (box.min.y + box.max.y) / 2 + this.lift;
    // Living light casts none. Weapons and wings reach further than the body, and count for less.
    if (!innards(m).glow || SPIRITS.test(m.def.name) || m.avatarOf) {
      const tall = box.max.y - box.min.y, wide = (box.max.x - box.min.x) / 2, long = (box.max.z - box.min.z) / 2, most = Math.max(0.3, tall * 0.42), fit = (r: number) => 1.45 * (r < most ? r : most + (r - most) * 0.4);
      this.shadow = new Shadow(Math.max(0.2, fit(wide)), Math.max(0.2, fit(long)));
    }
    this.bed = new Bed(m, this.parts, this.lift, this.top - this.lift);
    this.root.add(this.bed.group);
    this.bed.group.add(this.parts.root);
    const bgGeo = new THREE.PlaneGeometry(0.8, 0.08);
    this.hpBg = new THREE.Mesh(bgGeo, new THREE.MeshBasicMaterial({ color: 0x300000, depthTest: false, transparent: true, opacity: 0.85 }));
    this.hpBar = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.08), new THREE.MeshBasicMaterial({ color: 0x30e030, depthTest: false, transparent: true }));
    this.hpBg.position.y = this.hpBar.position.y = this.top + 0.2;
    this.hpBar.renderOrder = 11;
    this.hpBg.renderOrder = 10;
    this.root.add(this.hpBg, this.hpBar);
    if (m.def.unique && !m.avatarOf) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5 * Math.max(0.8, s), 0.03, 6, 20), new THREE.MeshBasicMaterial({ color: 0xff4040 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.03;
      this.root.add(ring);
    }
    this.lastX = m.px;
    this.lastY = m.py;
    // Until it has somewhere to look.
    this.parts.root.rotation.y = (m.uid * 2.39996) % (Math.PI * 2);
    this.root.position.set(m.px * TILE, 0, m.py * TILE);
  }

  /** Like `top` and `mid`, but lower for those who lie down. */
  get heights(): { top: number; mid: number } {
    const k = this.bed.k;
    return k > 0 ? { top: this.bed.top, mid: this.mid * (1 - k) + (this.bed.top / 2) * k } : this;
  }

  /** Lays its shadow on the floor, whose height `ground` knows. `base`: where its feet would stand. */
  castShadow(base: number, ground: (x: number, z: number) => number, wet: number): void {
    const s = this.shadow, m = this.m, r = this.root;
    if (!s) return;
    if (!r.visible || this.gone) { s.mesh.visible = false; return; }
    const seen = this.parts.mats[0], thin = seen?.transparent ? Math.min(1, seen.opacity * (SPIRITS.test(m.def.name) ? 0.6 : 1)) : 1;
    const end = this.dying > 0 ? Math.max(0, Math.min(1, (this.deathTime - this.dying) / 0.4)) : 1;
    const up = r.position.y - base + this.parts.root.position.y, b = this.bed.lain;
    if (b) s.update(r.position.x + b.x, r.position.z + b.z, this.parts.root.rotation.y, up, thin * end * wet, ground, { k: b.k, x: b.dx, z: b.dz, tall: b.tall });
    else s.update(r.position.x, r.position.z, this.parts.root.rotation.y, up, thin * end * wet, ground, this.fallen > 0 ? { k: this.fallen, x: this.reel.x, z: this.reel.z, tall: this.top - this.lift } : undefined);
  }

  /** Knocked back by a blow from the opposite side. */
  flinch(x: number, z: number, s: number): void {
    this.flashT = FLASH;
    if (s > 0 && !this.lies && !this.m.rooted()) this.reel = { x, z, s: this.m.stationary() ? s * 0.4 : s, t: REEL };
  }

  speak(secs: number, to?: { px: number; py: number }, laughs = false): void { this.talk = { secs, to, t: 0, laughs }; }

  /** A blow is caught with the shield. */
  block(): void { this.fighter?.block(); }

  /** Jump aside from a blow, and back again unless the monster really moved. */
  dodge(x: number, z: number, moved: boolean): void {
    if (this.m.rooted()) return;
    const still = this.m.stationary();
    this.slip = { x, z, far: still ? 0.12 : moved ? 0 : 0.62, t: SLIP };
  }

  /** Once it has its final shape. */
  whenSculpted(f: () => void): void { if (this.sculpted) f(); else this.waiting.push(f); }
  /** Whether it is a beast that falls on its flank (spiders end on their backs), and how far it reaches each way when it lies. */
  get long(): boolean { return this.bed.long && this.m.def.shape !== "arachnid"; }
  get half(): number { return this.bed.long ? this.bed.length / 2 : (this.top - this.lift) / 2; }

  /** The separate pieces a body comes apart into: limbs, heads, wings, segments. */
  pieces(): THREE.Object3D[] {
    const P = this.parts, out: THREE.Object3D[] = [], limbs = new Set<THREE.Object3D>([...P.legs, ...P.arms, ...P.wings, ...(P.face ? [P.face.head] : [])]);
    // What can be seen: what it held is hidden by now, and falls as an item.
    const solid = (o: THREE.Object3D) => { let n = 0; o.traverseVisible((c) => { if (c instanceof THREE.Mesh) n++; }); return n > 0; };
    const visit = (o: THREE.Object3D) => {
      for (const c of o.children) {
        if (c instanceof THREE.Mesh) continue;
        if (limbs.has(c) || !c.children.some((x) => !(x instanceof THREE.Mesh) && solid(x))) { if (solid(c)) out.push(c); } else visit(c);
      }
    };
    visit(P.body);
    return out.sort(() => Math.random() - 0.5).slice(0, 9);
  }

  /** Start dying: fall over, or burst when the blow lands, in so many seconds. */
  die(burst?: number, fate?: { fate: Fate; delay: number; dir: THREE.Vector3 }, lies?: { x: number; y: number; a: number }): void {
    this.dying = 0.0001;
    // What it held falls to the floor as an item of its own (or, summoned, is gone with it).
    if (!this.m.avatarOf) this.parts.root.traverse((o) => { if (o.userData.wielded) o.visible = false; });
    if (fate) {
      this.fate = { fate: fate.fate, delay: fate.delay, stopped: 0 };
      this.reel = { x: fate.dir.x, z: fate.dir.z, s: 0, t: 0 };
      this.deathTime = fate.delay + LOOKS[fate.fate].stay;
      this.flashT = 0;
    }
    if (lies) {
      this.lies = lies;
      // Beasts lie the way they stood, others where there is room for them.
      const a = this.long ? lies.a : roomToLie(lies.x * TILE, lies.y * TILE, lies.a, this.half, this.free);
      this.reel = { x: Math.cos(a), z: Math.sin(a), s: 0, t: 0 };
    }
    if (burst !== undefined) { this.burst = true; this.deathTime = burst + 0.05; }
  }

  /** Turns towards a direction in the plane; the front of a model is -z. */
  private turn(dx: number, dy: number, k: number): void {
    if (Math.hypot(dx, dy) < 1e-4) return;
    const r = this.parts.root.rotation, diff = Math.atan2(-dx, -dy) - r.y;
    r.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, k);
  }

  /** `look`: what it has its eyes on, in tiles. `known`: you have noticed it, so its health shows. */
  update(dt: number, time: number, camPos: THREE.Vector3, visible: boolean, look?: { x: number; y: number }, known = true): void {
    const m = this.m;
    const root = this.root;
    if (this.gone) { this.dying += dt; return; }
    root.visible = visible || this.dying > 0;
    if (!root.visible) return;
    const wx = m.px * TILE, wz = m.py * TILE;
    const moved = Math.hypot(m.px - this.lastX, m.py - this.lastY);
    this.slip.t = Math.max(0, this.slip.t - dt);
    // Something frozen stops where it is.
    const fate = this.fate, still = fate && this.dying > fate.delay && (fate.fate === "ice" || fate.fate === "stone");
    if (still) time = fate.stopped ||= time;
    // It looks where it strikes, or else where it goes, or else at whatever it is after. A jump from one place to another
    // (blinking, being knocked back) is no walk, and a dodge doesn't turn its back on you.
    const walks = moved > 0.0005 && moved < 0.7 && this.slip.t <= 0;
    // Players look where they look, even when they walk sideways or back off.
    const back = walks && m.avatarOf && look && (m.px - this.lastX) * (look.x - m.px) + (m.py - this.lastY) * (look.y - m.py) < -0.3 * moved;
    if (walks) this.walkPhase += moved * (back ? -9 : 9);
    if (this.talk && (this.talk.t += dt) > this.talk.secs) this.talk = undefined;
    const said = this.talk, to = said?.to;
    if (this.dying > 0 || m.rooted()) { /* turns no more */ } else if (to && !walks && m.attackAnim <= 0 && !m.avatarOf) this.turn(to.px - m.px, to.py - m.py, dt * 6);
    else if (look && m.avatarOf) this.turn(look.x - m.px, look.y - m.py, dt * 14);
    else if (look && (m.attackAnim > 0 || !walks)) this.turn(look.x - m.px, look.y - m.py, dt * (m.attackAnim > 0 ? 14 : 7));
    else if (walks) this.turn(m.px - this.lastX, m.py - this.lastY, dt * 12);
    this.lastX = m.px;
    this.lastY = m.py;
    root.position.set(wx, 0, wz);
    this.rise = 0;
    this.reel.t = Math.max(0, this.reel.t - dt);
    const rl = this.reel, jerk = rl.t > 0 ? Math.sin(Math.PI * Math.sqrt(1 - rl.t / REEL)) * rl.s : 0;
    root.quaternion.setFromAxisAngle(new THREE.Vector3(rl.z, 0, -rl.x), jerk * 0.3);
    root.position.x += rl.x * jerk * 0.28;
    root.position.z += rl.z * jerk * 0.28;
    if (this.slip.t > 0) {
      // Quick to the side, leaning away from the blow, slower back.
      const sl = this.slip, k = 1 - sl.t / SLIP, out = Math.sin(Math.PI * Math.min(1, k ** 0.6)), lean = Math.sin(Math.PI * Math.min(1, k ** 0.75));
      root.position.x += sl.x * sl.far * out;
      root.position.z += sl.z * sl.far * out;
      root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(sl.z, 0, -sl.x), lean * 0.32));
      if (!m.stationary()) this.rise += Math.sin(Math.PI * k) * 0.14;
    }

    const P = this.parts;
    const swing = Math.sin(this.walkPhase) * 0.6 * Math.min(1, moved / Math.max(dt, 0.004) + 0.05);
    P.legs.forEach((l, i) => { l.rotation.x = (i % 2 ? swing : -swing) * P.stride; });
    if (m.attackAnim > this.lastAttack) { this.attackTime = m.attackAnim; this.attackStyle = (this.attackStyle + 1) % 3; this.fighter?.strike(m.attackAnim, m.attackHow); }
    this.lastAttack = m.attackAnim;
    // Draw back, strike, recover.
    const ak = m.attackAnim > 0 && this.dying === 0 ? 1 - m.attackAnim / this.attackTime : 1;
    const ease = (x: number) => x * x * (3 - 2 * x);
    const atk = ak < 0.12 ? -0.4 * ease(ak / 0.12) : ak < 0.34 ? -0.4 + 1.4 * ease((ak - 0.12) / 0.22) : 1 - ease((ak - 0.34) / 0.66);
    const style = this.attackStyle, armed = !!m.inv.weapon, fights = this.fighter;
    P.arms.forEach((a, i) => {
      const restZ = (a.userData.restZ ??= a.rotation.z) as number, side = i % 2 ? 1 : -1;
      if (fights) {
        // They hang and swing with the steps, unless they have something to do; see below.
        a.rotation.set((i % 2 ? -swing : swing) * 0.6, 0, restZ);
        return;
      }
      // An overhead blow, a sweep across the body, or both arms at once. The weapon is in the second arm.
      const uses = style === 2 || i === 1 || (style === 1 && !armed);
      const k = !uses ? 0 : style === 1 && !armed && i === 1 ? 0.15 : 1;
      a.rotation.x = (i % 2 ? -swing : swing) * 0.6 - atk * k * (style === 1 ? 1.15 : style === 2 ? 2.2 : 1.8);
      a.rotation.z = restZ - side * atk * k * (style === 1 ? 0.75 : 0.1);
    });
    const restY = (P.body.userData.restY ??= P.body.rotation.y) as number;
    if (fights) {
      fights.update(this.dying === 0 ? dt : 0, m.avatarOf ? 1 - this.sit : 0, walks);
      P.body.rotation.y = restY + fights.twist;
      P.body.position.z = -fights.lunge * (m.avatarOf ? 0.12 : 0.3);
    } else {
      P.body.rotation.y = restY + (style === 0 ? 0.25 : style === 1 ? 0.6 : 0) * atk * (style === 1 && !armed && P.arms.length ? -1 : 1);
      P.body.position.z = -atk * (P.arms.length ? 0.32 : 0.42);
    }
    if (style === 2 && !fights && !m.stationary()) this.rise += Math.max(0, Math.sin(Math.PI * Math.min(1, ak * 1.6))) * (ak < 1 ? 0.16 : 0);
    P.wings.forEach((w, i) => { w.rotation.z = Math.sin(time * P.flap[0] + m.uid) * P.flap[1] * (i % 2 ? 1 : -1); });
    P.sway.forEach((o, i) => {
      const r = (o.userData.rest ??= o.rotation.clone()) as THREE.Euler;
      o.rotation.set(r.x + Math.sin(time * 1.9 + i * 0.55 + m.uid) * 0.05, r.y + Math.sin(time * 1.6 + i * 0.6 + m.uid) * 0.09, r.z);
    });
    if (this.dying === 0 && P.face) {
      // What they think of you, as long as they say nothing (then chat.ts moves the mouth).
      if (!m.avatarOf && !said && m.state !== "asleep") P.face.drive(isKeeper(m) ? { mood: "happy", k: 0.55 } : m.state === "flee" ? { mood: "scared", k: 0.8 } : m.state === "hunt" && m.team === "hostile" ? { mood: "angry", k: 0.8 } : CALM);
      P.face.asleep = m.state === "asleep" && !m.avatarOf;
      P.face.update(dt);
    }
    P.spin.forEach((o, i) => { o.rotation.y = time * (i % 2 ? -1.7 : 2.3) + i; });
    P.tail.forEach((t, i) => { t.position.x = Math.sin(time * 3 - (i * 8) / Math.max(16, P.tail.length)) * ((P.tail[0].userData.wave as number | undefined) ?? 0.15) * Math.min(1, i / 5); });
    if (P.floats) P.body.position.y = (P.body.userData.baseY ?? 0) + Math.sin(time * 2.5 + m.uid) * 0.1;
    const asleep = m.state === "asleep" && !m.avatarOf && !m.rooted(), sits = !!m.avatarOf && m.status.has("sitting") && this.dying === 0;
    if (m.avatarOf) {
      // Down on the floor with the legs stretched out.
      this.sit += ((sits ? 1 : 0) - this.sit) * Math.min(1, dt * 5);
      const two = P.legs.length === 2;
      if (two) P.legs.forEach((l) => { l.rotation.x += (1.45 - l.rotation.x) * this.sit; });
      // Whoever has no legs for that crouches.
      else P.body.scale.y = 1 - this.sit * 0.25;
      this.sunk = two ? this.sit * 0.68 * this.size0 : 0;
      if (!this.own) {
        this.label ??= this.nameTag(m);
        this.label.visible = this.dying === 0;
        this.label.position.y = this.top + 0.4 - this.sit * 0.6;
      }
    }
    const busy = !m.avatarOf && m.state === "wander" && m.attackAnim <= 0 && this.dying === 0 ? busyWith(m)?.what : undefined;
    if (!m.avatarOf && (busy || this.sit > 0.001)) this.rest(busy, dt);
    P.body.rotation.x = -(fights ? fights.lunge * 0.14 : atk * (P.arms.length ? 0.16 : style === 1 ? 0.05 : 0.22));
    if (busy) this.attend(busy, time);
    if (said && !asleep && this.dying === 0) {
      // Nods along, and talks with the empty hand, unless it is fighting.
      const k = Math.min(1, said.t * 4, (said.secs - said.t) * 4) * (m.attackAnim > 0 ? 0.2 : 1), a = P.arms[0], beat = said.t * 5.5 + m.uid;
      P.body.rotation.x -= k * (0.03 + 0.045 * Math.sin(beat * 1.6));
      P.body.rotation.y += k * 0.08 * Math.sin(beat * 0.55);
      // Laughing shakes them, with the head thrown back.
      if (said.laughs) P.body.rotation.x += k * (0.16 + 0.05 * Math.sin(said.t * 24));
      if (a) { a.rotation.x += k * (0.65 + 0.3 * Math.sin(beat)); a.rotation.z -= k * 0.15 * Math.sin(beat * 0.7); }
    }

    if (this.dying === 0) {
      this.bed.update(dt, time, asleep, this.free);
      // Lying down sets how high it is too, so sitting comes after that.
      P.root.position.y = this.lift * (1 - this.bed.ease) - this.sunk;
    }
    const top = this.heights.top;

    // Hit flash / status tint
    const flash = this.flashT > 0 && !fate, hot = this.flashT > FLASH * 0.65;
    this.flashT = Math.max(0, this.flashT - dt);
    for (const mat of P.mats) {
      if (!mat.userData.init) { mat.userData.init = true; mat.userData.baseEmissive = mat.emissive.getHex(); mat.userData.baseIntensity = mat.emissiveIntensity; }
      if (flash) { mat.emissive.setHex(hot ? 0xffd0c0 : 0xff1818); mat.emissiveIntensity = hot ? 0.16 : 0.5 * this.flashT / FLASH; }
      else if (mat.userData.flashing) { mat.emissive.setHex(mat.userData.baseEmissive ?? 0); mat.emissiveIntensity = mat.userData.baseIntensity ?? 0; }
      mat.userData.flashing = flash;
    }
    const invis = m.status.has("invisible");
    for (const mat of P.mats) {
      if (invis) { mat.userData.solid ??= [mat.transparent, mat.opacity]; mat.transparent = true; mat.opacity = 0.2; }
      else if (mat.userData.solid) { [mat.transparent, mat.opacity] = mat.userData.solid as [boolean, number]; delete mat.userData.solid; }
    }

    // HP bar
    const frac = Math.max(0, m.hp / m.maxHp);
    const showBar = known && frac < 1 && this.dying === 0;
    this.hpBar.visible = this.hpBg.visible = showBar;
    if (showBar) {
      this.hpBar.scale.x = Math.max(0.001, frac);
      this.hpBar.position.x = 0;
      (this.hpBar.material as THREE.MeshBasicMaterial).color.setHex(frac > 0.5 ? 0x30e030 : frac > 0.25 ? 0xe0c030 : 0xe03030);
      this.hpBg.quaternion.copy(this.cameraQuat(camPos));
      this.hpBar.quaternion.copy(this.hpBg.quaternion);
      this.hpBg.position.y = top + 0.2;
      this.hpBar.position.set(0, top + 0.2, 0);
      const offset = new THREE.Vector3(-(1 - frac) * 0.4, 0, 0).applyQuaternion(this.hpBg.quaternion);
      this.hpBar.position.add(offset);
    }
    if (this.foe !== this.ringFoe) {
      // They turned on you, or made peace.
      this.ringFoe = this.foe;
      (this.allyRing?.material as THREE.MeshBasicMaterial | undefined)?.color.setHex(this.ringColour());
      this.label?.material.color.setHex(this.foe ? 0xff8080 : 0xffffff);
    }
    // Those for hire have a ring of their own colour, and their name over them.
    const hire = isMerc(m);
    if ((m.team === "player" || hire) && !this.allyRing && !this.own) {
      this.allyRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.03, 6, 20), new THREE.MeshBasicMaterial({ color: this.ringColour() }));
      this.allyRing.rotation.x = Math.PI / 2;
      this.allyRing.position.y = 0.04;
      root.add(this.allyRing);
    } else if (m.team !== "player" && !hire && this.allyRing) {
      root.remove(this.allyRing);
      this.allyRing = undefined;
    }
    if (hire) {
      this.label ??= this.nameTag(m);
      this.label.visible = this.dying === 0;
      this.label.position.y = this.top + 0.4;
    } else if (this.label && !m.avatarOf) { this.root.remove(this.label); this.label = undefined; }
    if (asleep && !this.zzz) {
      this.zzz = textSprite("z", "#a0c0ff");
      this.zzz.position.set(0.3, top + 0.45, 0);
      root.add(this.zzz);
    } else if (!asleep && this.zzz) {
      root.remove(this.zzz);
      this.zzz = undefined;
    }
    if (this.zzz) this.zzz.position.y = top + 0.45 + Math.sin(time * 2) * 0.1;

    if (this.dying > 0) {
      this.dying += dt;
      if (fate) this.meetFate(fate.fate, this.dying - fate.delay, time, wx, wz);
      else if (!this.burst) {
        this.fall(this.dying, wx, wz);
        if (!this.lies) this.fade((this.dying - this.deathTime + 0.6) / 0.6);
      }
    }
  }

  /** Sits down by a fire, or kneels to pray; and gets up again. */
  private rest(busy: Habit | undefined, dt: number): void {
    const P = this.parts, legs = P.legs, down = busy === "pray" || (busy === "fire" && this.m.uid % 3 !== 0);
    if (legs.length !== 2 || P.floats) return;
    // Its hips are measured while it stands, not as it gets up from sleep.
    if (this.hips === undefined && this.bed.k > 0) return;
    if (this.hips === undefined) { legs[0].updateWorldMatrix(true, false); this.hips = Math.max(0, new THREE.Vector3().setFromMatrixPosition(legs[0].matrixWorld).y - new THREE.Vector3().setFromMatrixPosition(this.root.matrixWorld).y - this.lift); }
    if (down) this.kneels = busy === "pray";
    this.sit += ((down ? 1 : 0) - this.sit) * Math.min(1, dt * 5);
    for (const l of legs) l.rotation.x += ((this.kneels ? -1.4 : 1.5) - l.rotation.x) * this.sit;
    this.sunk = this.sit * Math.max(0, this.hips - 0.2 * this.size0);
  }
  private kneels = false;

  /** What it does with its hands, or its head, while it is busy. */
  private attend(busy: Habit, time: number): void {
    const P = this.parts, t = time + (this.m.uid % 17), [a, b] = P.arms;
    const reach = (x: number, z = 0) => { if (a) { a.rotation.x = x; a.rotation.z -= z; } if (b) { b.rotation.x = x; b.rotation.z += z; } };
    switch (busy) {
      case "fire": reach(0.95 + 0.12 * Math.sin(t * 1.3)); P.body.rotation.x -= 0.06 + 0.03 * Math.sin(t * 0.8); break;
      case "grind": reach(1.15 + 0.07 * Math.sin(t * 9)); P.body.rotation.x -= 0.24 + 0.03 * Math.sin(t * 4.5); break;
      case "pray": reach(1.3); P.body.rotation.x -= 0.22 + 0.22 * Math.max(0, Math.sin(t * 0.7)); break;
      case "wrap": P.legs.forEach((l, i) => { l.rotation.x += Math.sin(t * 8 + i * 2.1) * 0.3; }); P.body.rotation.x -= 0.1; P.body.rotation.y += Math.sin(t * 1.7) * 0.25; break;
      // Head down to it, and up now and then to listen.
      default: { const up = Math.max(0, Math.sin(t * 0.5) - 0.75) * 4; P.body.rotation.x -= (1 - up) * (0.3 + 0.05 * Math.sin(t * (busy === "feed" ? 7 : 3.5))); }
    }
  }

  private ringColour(): number {
    return isMerc(this.m) ? 0xffd700 : this.foe ? 0xff4040 : 0x40ff40;
  }

  private nameTag(m: Monster): THREE.Sprite {
    const s = textSprite(m.name(), "#ffffff", 48);
    s.scale.multiplyScalar(0.55);
    if (this.foe) s.material.color.setHex(0xff8080);
    this.root.add(s);
    return s;
  }

  private fade(k: number): void {
    if (k <= 0) return;
    this.rise -= Math.min(1, k) * 0.25;
    for (const mat of this.parts.mats) { mat.transparent = true; mat.opacity = Math.min(mat.opacity, Math.max(0, 1 - k)); }
  }

  /** The change that fire, frost and the rest work on a body, t seconds after it began. */
  private meetFate(fate: Fate, t: number, time: number, wx: number, wz: number): void {
    if (t <= 0) return;
    const L = LOOKS[fate], k = Math.min(1, t / L.turn), P = this.parts, r = P.root;
    // Embers die down, sparks flicker, light grows.
    const glow = fate === "char" ? (0.035 + 0.6 * Math.exp(-t * 3.5)) * (0.7 + 0.3 * Math.sin(time * 7 + this.m.uid)) * Math.max(0, 1 - t / 6)
      : fate === "shock" ? (t < 0.6 ? (Math.sin(t * 90) > 0 ? 1 : 0.15) : Math.max(0, 0.12 - (t - 0.6) * 0.1)) : k;
    for (const mat of P.mats) {
      const u = mat.userData;
      u.fate = true;
      u.ownColour ??= mat.color.getHex();
      mat.color.setHex(u.ownColour);
      mat.color.setRGB(mat.color.r * (1 + (L.tint[0] - 1) * k), mat.color.g * (1 + (L.tint[1] - 1) * k), mat.color.b * (1 + (L.tint[2] - 1) * k));
      mat.emissive.setHex(L.glow);
      mat.emissiveIntensity = L.power * glow;
    }
    // Eyes and other glowing bits go out.
    if (k >= 0.5 && !r.userData.dark) {
      r.userData.dark = true;
      r.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) o.material.color.setHex(L.glow).multiplyScalar(fate === "char" || fate === "wither" ? 0.1 : 0.7); });
    }
    const s = this.size0, smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
    switch (fate) {
      case "shock": {
        // Convulses before it drops.
        const j = t < 0.55 ? 0.06 : 0;
        this.fall(Math.max(0, t - 0.55), wx, wz);
        this.root.position.x += (Math.random() - 0.5) * j;
        this.root.position.z += (Math.random() - 0.5) * j;
        if (j) P.arms.concat(P.legs).forEach((a) => { a.rotation.x += (Math.random() - 0.5) * 0.9; });
        break;
      }
      case "toxic": {
        const swell = 1 + 0.16 * smooth(t / 0.7) - 0.22 * smooth((t - 1.6) / 2.5);
        r.scale.set(s * swell, s * (2 - swell) ** 0.5, s * swell);
        this.fall(Math.max(0, t - 0.45), wx, wz);
        break;
      }
      case "acid": {
        // Sinks into itself.
        const m = smooth(t / 1.6);
        r.scale.set(s * (1 + 0.35 * m), s * (1 - 0.95 * m), s * (1 + 0.35 * m));
        r.position.y = this.lift * (1 - m);
        P.body.rotation.x += m * 0.4;
        break;
      }
      case "wither": {
        const w = 1 - 0.38 * smooth(t / 0.7);
        r.scale.set(s * w, s * (0.6 + 0.4 * w), s * w);
        this.fall(Math.max(0, t - 0.4), wx, wz);
        break;
      }
      case "light":
        this.rise += 0.5 * t * t;
        r.scale.set(s * (1 - 0.3 * smooth(t)), s * (1 + 0.15 * smooth(t)), s * (1 - 0.3 * smooth(t)));
        break;
      case "arcane":
        r.scale.setScalar(s * (1 + Math.sin(t * 60) * 0.04 - 0.18 * k));
        this.rise += 0.15 * k;
        break;
      case "char": this.fall(Math.max(0, t - 0.15), wx, wz); break;
      default: break;
    }
    if (!this.burst && !this.lies) {
      if (fate === "char") { const c = smooth((t - 6) / 0.8); r.scale.setScalar(s * (1 - 0.35 * c)); this.rise -= c * 0.3; } else if (fate !== "ice" && fate !== "stone") this.fade((t - L.stay + 0.5) / 0.5);
    }
  }

  /** Thrown over backwards by the last blow, t seconds ago. Low creatures flip onto their backs instead. */
  private fall(t: number, wx: number, wz: number): void {
    const rl = this.reel, root = this.root, P = this.parts;
    // Killed in its sleep: it stays where it lies.
    if (this.bed.k > 0.4) { const s = 0.15 * Math.min(1, t / 0.3); root.position.set(wx + rl.x * s, 0, wz + rl.z * s); return; }
    const tall = this.top - this.lift, long = this.long, low = !long && (tall < 0.75 || this.m.def.shape === "arachnid"), turn = low ? Math.PI : Math.PI / 2;
    const land = 0.42, k = Math.min(1, t / land), settle = t > land ? Math.abs(Math.sin((t - land) * 14)) * Math.exp(-(t - land) * 9) * 0.12 : 0;
    const a = turn * k * k - settle, slide = 0.45 * (1 - (1 - Math.min(1, t / 0.6)) ** 2);
    if (long) {
      // A beast goes over sideways, rolling about its own length, away from the blow, and lies on its flank: not up on end.
      const y = P.root.rotation.y, along = new THREE.Vector3(Math.sin(y), 0, Math.cos(y)), across = rl.x * Math.cos(y) - rl.z * Math.sin(y);
      root.quaternion.setFromAxisAngle(along, (across < 0 || (across === 0 && this.m.uid % 2) ? 1 : -1) * a);
    } else root.quaternion.setFromAxisAngle(new THREE.Vector3(rl.z, 0, -rl.x), a);
    if (this.lies) {
      // Its middle comes to lie on the mark it leaves.
      const s = 1 - (1 - Math.min(1, t / 0.6)) ** 2, mid = long || low ? 0 : tall / 2;
      root.position.set(wx + (this.lies.x * TILE - rl.x * mid - wx) * s, 0, wz + (this.lies.y * TILE - rl.z * mid - wz) * s);
      if (!long && !low) {
        // It ends on its back or its face, whichever is nearer, not on an arm: with wings, on its face.
        const y = P.root.rotation.y, winged = P.wings.length > 0, off = Math.atan2(rl.x, rl.z) + (winged ? Math.PI : 0) - y, each = winged ? Math.PI * 2 : Math.PI;
        P.root.rotation.y = y + (off - each * Math.round(off / each)) * k * k;
        this.limp(Math.min(1, t / 0.5));
      }
    } else root.position.set(wx + rl.x * slide, 0, wz + rl.z * slide);
    this.rise = low ? tall * (1 - Math.cos(a)) / 2 + Math.sin(Math.PI * k) * 0.25 : long ? this.bed.flank * Math.sin(a) : 0.16 * Math.sin(a);
    P.root.position.y = Math.max(0, this.lift - 9 * t * t);
    if (!low) this.fallen = Math.sin(Math.min(a, Math.PI / 2));
  }

  /** Arms and legs fall apart, on its back or on its face. */
  private limp(t: number): void {
    const P = this.parts, y = P.root.rotation.y, k = t * t * (3 - 2 * t), back = this.reel.x * Math.sin(y) + this.reel.z * Math.cos(y) >= 0;
    if (P.legs.length === 2) P.legs.forEach((o, i) => { o.rotation.x += ((i % 2 ? 0.1 : -0.04) - o.rotation.x) * k; o.rotation.z += ((i % 2 ? 1 : -1) * (0.12 + (this.m.uid % 3) * 0.05) - o.rotation.z) * k; });
    if (!/^humanoid|^naga|^centaur/.test(this.m.def.shape)) return;
    P.arms.forEach((o, i) => {
      const s = i % 2 ? 1 : -1;
      o.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (-s * Math.PI) / 2, s * ((back ? 0.5 : 0.8) + (i % 2) * 0.3), "ZYX")), k);
    });
  }

  private cameraQuat(camPos: THREE.Vector3): THREE.Quaternion {
    const yaw = Math.atan2(camPos.x - this.root.position.x, camPos.z - this.root.position.z);
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  }

  dispose(): void {
    this.release();
    this.shadow?.dispose();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && !o.geometry.userData.shared) o.geometry.dispose();
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        const mm = o.material as THREE.Material | THREE.Material[];
        (Array.isArray(mm) ? mm : [mm]).forEach((x) => {
          (x as THREE.SpriteMaterial).map?.dispose?.();
          x.dispose();
        });
      }
    });
  }
}
