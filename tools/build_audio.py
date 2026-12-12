"""
Builds public/audio/ from sound packs downloaded into _src/audio/.

CC0 / public domain:
  Kenney  - RPG Audio, Impact Sounds, Interface Sounds          https://kenney.nl
  OpenGameArt.org:
    loopable-dungeon-ambience, dark-ambiences, ambient-horror,
    80-cc0-rpg-sfx, 80-cc0-creature-sfx, rpg-sound-pack, magic-spell-sfx,
    ice-spells, big-scary-troll-sounds, teleport-spell,
    150-combat-sound-effects (with sounds by lentikula, Kenney, Kronbits and Cosmo Myzrail Gorynych),
    cure-magic, 3-dark-magic-spells, ice-breakingshattering, 100-cc0-sfx-2, 25-cc0-bang-firework-sfx,
    fantasy-sound-effects-tinysized-sfx, fantasy-weapons-and-apparel-sfx-library, 37-hitspunches,
    8-wet-squish-slurp-impacts, 75-cc0-breaking-falling-hit-sfx, swishes-sound-pack,
    15-vocal-male-strainhurtpainjump-sounds, grunts-male-death-and-pain, female-hurt-grunts-groans,
    80-cc0-creture-sfx-2, zombies-sound-pack, goblins-sound-pack

CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), changed here: cut, mixed to mono and evened out in loudness:
  "JC Sounds - Fantasy SFX Pack Vol 1" by JC Sounds    https://opengameart.org/content/jc-sounds-fantasy-sfx-pack-vol-1
  "8 Magic Attacks" by leohpaz                         https://opengameart.org/content/8-magic-attacks

Each event name maps to one or more source clips; the game picks one at random.
A few are put together here (MADE): a flintlock from several of these, and trumpets from nothing.
Clips are converted to OGG Vorbis (mono for SFX, stereo for ambience). Effects are packed into one file. They begin at once, end when they have died away,
and those of a sort are equally loud at their loudest.

Usage:  python tools/build_audio.py        (needs ffmpeg and numpy; unpack each newer OpenGameArt archive into oga/<entry>/x)
"""
import glob
import hashlib
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "_src", "audio")
OUT = os.path.join(ROOT, "public", "audio")

K_RPG = "rpg-audio/**/"
K_IMP = "impact-sounds/**/"
K_UI = "interface-sounds/**/"
O = "oga/"
RPG80 = O + "80-cc0-rpg-sfx/**/"
CR1 = O + "80-cc0-creature-sfx/**/"
CR2 = O + "80-cc0-creture-sfx-2/x/"
PACK = O + "rpg-sound-pack/**/"
MAGIC = O + "150-combat-sound-effects/x/04_magic_spells/"
BLAST = O + "150-combat-sound-effects/x/03_explosions_destruction/"
BANG = O + "25-cc0-bang-firework-sfx/x/"
JC = O + "jc-sounds-fantasy-sfx-pack-vol-1/x/**/Single_Fantasy SFX Pack Vol 1_"
JC_SEQ = O + "jc-sounds-fantasy-sfx-pack-vol-1/x/**/Seq_Fantasy SFX Pack Vol 1_"
M8 = O + "8-magic-attacks/x/"
TINY = O + "fantasy-sound-effects-tinysized-sfx/x/sfx-cc0/"
ARMS = O + "fantasy-weapons-and-apparel-sfx-library/x/sfx/"
BFH = O + "75-cc0-breaking-falling-hit-sfx/x/bfh1_"
V2 = O + "100-cc0-sfx-2/x/sfx100v2_"
PUNCH = O + "37-hitspunches/x/hits/hit"
SPLAT = O + "8-wet-squish-slurp-impacts/x/impsplat/impactsplat"
DARK = O + "3-dark-magic-spells/x/dark_magic/fout-"
SWISH = O + "swishes-sound-pack/x/swishes/swish-"

# event -> list of glob patterns (relative to _src/audio); "|split" takes a recording of several sounds apart
EVENTS = {
    # --- ambience loops ---------------------------------------------------
    "amb_dungeon": [O + "loopable-dungeon-ambience/dungeon_ambient_1*.ogg"],
    "amb_dark": [O + "dark-ambiences/**/ambience-[1-5].wav"],
    "amb_horror": [O + "ambient-horror/ambient_horror_0.ogg"],
    # --- movement / world -------------------------------------------------
    "step_stone": [K_IMP + "footstep_concrete_00[0-4].ogg"],
    "step_grass": [K_IMP + "footstep_grass_00[0-4].ogg"],
    "step_wood": [K_IMP + "footstep_wood_00[0-4].ogg"],
    "step_soft": [K_IMP + "footstep_carpet_00[0-4].ogg"],
    "step_water": [V2 + "footstep_wet_0[1-3].ogg"],
    "step_boot": [ARMS + "boots-leather-step-0[1-4].wav", ARMS + "boots-leather-jump-0[13].wav"],
    "step_hoof": [V2 + "wood_hit_0[12].ogg", BFH + "wood_hit_0[1-3].ogg"],
    "step_heavy": [CR2 + "stomp_01.ogg", K_IMP + "impactSoft_heavy_00[0-4].ogg"],
    "step_bone": [TINY + "wood-bowl-spoon-0[1-4].wav"],
    "step_tick": [BFH + "rock_hit_01.ogg", BFH + "hit_05.ogg", BFH + "hit_09.ogg", V2 + "hit_03.ogg"],
    "step_slither": [ARMS + "sheath-squeeze-0[1-5].wav"],
    "step_slime": [CR2 + "slime_0[1-4].ogg", CR2 + "slime_0[78].ogg"],
    "step_metal": [V2 + "metal_0[236].ogg", RPG80 + "chain_0[1-3].ogg", BFH + "metal_falling_0[345].ogg"],
    "step_rock": [BFH + "rock_falling_0[2478].ogg", V2 + "stones_0[12].ogg"],
    "step_drag": [V2 + "footstep_0[12].ogg", TINY + "soil-steps-01.wav|split", TINY + "mud-steps-03.wav|split"],
    "door_open": [K_RPG + "doorOpen_[12].ogg"],
    "door_close": [K_RPG + "doorClose_[1-4].ogg"],
    "stairs": [RPG80 + "stones_0[1-4].ogg"],
    # --- melee ------------------------------------------------------------
    "swing": [PACK + "swing.wav", PACK + "swing[23].wav", JC + "Sword_Swing_0[1-3].wav"],
    "swing_light": [JC + "Dagger_Swing_0[1-3].wav"],
    "swing_heavy": [JC + "Heavy Sword_Swing_0[1-3].wav"],
    "swing_fist": [SWISH + "[1-9].wav"],
    "hit_flesh": [K_IMP + "impactPunch_medium_00[0-4].ogg", PUNCH + "2[3-9]*.flac", PUNCH + "3[0-2]*.flac"],
    "hit_heavy": [K_IMP + "impactPunch_heavy_00[0-4].ogg", PUNCH + "0[278]*.flac", PUNCH + "2[0-2]*.flac", PUNCH + "3[3-5]*.flac"],
    "hit_blade": [K_RPG + "knifeSlice*.ogg", RPG80 + "blade_0[1-3].ogg", TINY + "apple-cut-0[1-3].wav"],
    "hit_armour": [K_IMP + "impactPlate_medium_00[0-4].ogg", JC + "Sword_Hit_Metal_0[1-3].wav", JC + "Heavy Sword_Hit_Metal_0[1-3].wav"],
    "hit_gore": [SPLAT + "0[1-8]*.flac"],
    "hit_bone": [BFH + "wood_breaking_0[1-4].ogg", TINY + "wood-twigs-break-01.wav", BFH + "breaking_0[23].ogg"],
    "hit_stone": [K_IMP + "impactMining_00[0-4].ogg", BFH + "rock_breaking_0[13].ogg"],
    "hit_wood": [K_IMP + "impactPlank_medium_00[0-4].ogg"],
    "hit_ice": [K_IMP + "impactGlass_heavy_00[0-4].ogg"],
    "hit_slime": [CR2 + "slime_0[56].ogg", SPLAT + "0[78]*.flac", RPG80 + "creature_slime_0[1-4].ogg"],
    "hit_spirit": [V2 + "air_0[23].ogg"],
    "block": [K_IMP + "impactMetal_light_00[0-4].ogg", ARMS + "sword-knife-clash-1[3-6].wav", ARMS + "sword-knife-clash-2[0249].wav"],
    "player_hurt": [K_IMP + "impactSoft_heavy_00[0-4].ogg"],
    "pain_low": [O + "15-vocal-male-strainhurtpainjump-sounds/x/slightscream-*.flac"],
    "pain_high": [O + "female-hurt-grunts-groans/*.ogg|split"],
    "die_low": [O + "grunts-male-death-and-pain/*.wav|split"],
    # --- missiles ---------------------------------------------------------
    "throw": [K_RPG + "cloth[1-4].ogg", SWISH + "[3479].wav"],
    "shoot": [JC + "Bow_Arrow_Shoot_0[12].wav"],
    "missile_hit": [JC + "Bow_Arrow_Hit_0[12].wav", TINY + "apple-cut-0[13].wav", K_IMP + "impactWood_light_00[0-2].ogg"],
    "missile_wall": [K_IMP + "impactGeneric_light_00[0-4].ogg"],
    # --- magic: how a spell of each kind is cast ----------------------------
    "cast": [O + "magic-spell-sfx/magical_*.ogg", PACK + "magic1.wav", PACK + "spell.wav"],
    "cast_fire": [RPG80 + "spell_fire_0[1-7].ogg", JC + "Fireball Launch_0[1-3].wav"],
    "cast_ice": [O + "ice-spells/**/*.wav", JC + "Ice Shard Projectile_Launch_0[1-3].wav"],
    "cast_air": [JC + "Electric Spell_Launch_0[1-3].wav"],
    "cast_wind": [M8 + "25_Wind_01.wav", MAGIC + "Wind Spell Impact [1-5]_*.wav"],
    "cast_earth": [M8 + "30_Earth_02.wav", MAGIC + "Earth Spell Impact [24]_*.wav"],
    "cast_poison": [M8 + "46_Poison_01.wav", MAGIC + "Plant Spell Impact [135]_*.wav"],
    "cast_dark": [RPG80 + "spell_0[12].ogg", DARK + "0[13].flac", JC_SEQ + "Mana Drain_Start.wav"],
    "cast_hex": [DARK + "02.flac", MAGIC + "Retro Charge Magic 11_*.wav", JC_SEQ + "Mana Drain_End.wav"],
    "cast_summon": [JC + "Teleport_In.wav", M8 + "45_Charge_05.wav"],
    "cast_forge": [TINY + "metal-hammer-hit-0[12].wav", ARMS + "sword-thermos-hit-01.wav"],
    "heal": [O + "cure-magic/x/Cure[1-8].wav", JC + "Healing Chime_0[12].wav"],
    "ward": [JC + "Magic Shield_Activation_0[12].wav"],
    "teleport": [O + "teleport-spell/teleport.wav", JC + "Teleport_In.wav", JC + "Teleport_Out.wav"],
    "miscast": [MAGIC + "Retro Electric Sparks *.wav", MAGIC + "Retro Charge Electric Off 07_*.wav"],
    # --- magic: where it strikes --------------------------------------------
    "impact_fire": [JC + "Fireball Impact_0[1-3].wav", MAGIC + "Fire Spell Impact [2-5]_*.wav", M8 + "04_Fire*.wav"],
    "impact_cold": [JC + "Ice Shard  Projectile_Impact_0[1-3].wav", MAGIC + "Ice Spell Impact [1-5]_*.wav", M8 + "13_Ice*.wav"],
    "impact_elec": [JC + "Electric Spell_Hit_0[1-3].wav", MAGIC + "Lightning Spell Impact [145]_*.wav", M8 + "18_Thunder_02.wav"],
    "impact_water": [MAGIC + "Water Spell Impact [1-5]_*.wav", M8 + "22_Water_02.wav"],
    "impact_poison": [M8 + "46_Poison_01.wav", MAGIC + "Plant Spell Impact [24]_*.wav"],
    "impact_acid": [SPLAT + "0[126]*.flac"],
    "impact_neg": [BLAST + "GravityBomb_0[1-3]_*.wav", DARK + "02.flac"],
    "impact_holy": [MAGIC + "Healing Spell Impact [369]_*.wav", MAGIC + "Healing Spell Impact 13_*.wav"],
    "impact_earth": [MAGIC + "Earth Spell Impact [135]_*.wav", BFH + "rock_breaking_0[12].ogg"],
    "impact_magic": [BLAST + "BlastImpact_0[1-3]_*.wav"],
    "blast": [BANG + "bang_0[13479].ogg", BANG + "cannon_0[12].ogg", BLAST + "explosion_crunch_00[134]_*.wav"],
    "thunder": [V2 + "thunder_01.ogg"],
    "ice_break": [O + "ice-breakingshattering/x/IceShatters/*.ogg"],
    # --- monsters ---------------------------------------------------------
    "mon_roar": [CR1 + "roar_0[1-3].ogg", RPG80 + "creature_roar_0[1-3].ogg", CR2 + "roar_0[4-6].ogg"],
    "mon_growl": [CR1 + "monster_0[1-7].ogg", PACK + "mnstr*.wav", CR2 + "monster_0[89].ogg", CR2 + "monster_1[0-9].ogg"],
    "mon_shout": [CR1 + "grunt_0[1-5].ogg", CR2 + "grunt_0[6-9].ogg"],
    "mon_giant": [PACK + "ogre[1-5].wav", PACK + "giant[1-5].wav", O + "big-scary-troll-sounds/troll-roars*.ogg"],
    "mon_bark": [CR1 + "barking_0[12].ogg", CR1 + "howl.ogg"],
    "mon_hiss": [CR1 + "breath.ogg", CR1 + "spit_0[1-3].ogg"],
    "mon_buzz": [CR1 + "bug_0[1-4].ogg", CR2 + "bug_0[5-9].ogg", CR2 + "bug_1[0-3].ogg"],
    "mon_scream": [CR1 + "scream_0[12].ogg", CR1 + "alien_0[1-6].ogg"],
    "mon_ghost": [PACK + "shade*.wav"],
    "mon_slime": [PACK + "slime*.wav", RPG80 + "creature_slime_0[1-4].ogg"],
    "mon_small": [CR1 + "cute_0[1-9].ogg", CR1 + "burble_0[12].ogg"],
    "mon_hurt": [CR1 + "hurt_0[1-5].ogg", RPG80 + "creature_hurt_0[12].ogg"],
    "mon_die": [RPG80 + "creature_die_01.ogg", CR1 + "hurt_0[3-5].ogg", RPG80 + "creature_misc_0[1-4].ogg", CR2 + "die_0[1-4].ogg"],
    "mon_bite": [PACK + "bite-small*.wav"],
    "mon_zombie": [O + "zombies-sound-pack/x/zombies/zombie-*.wav"],
    "mon_goblin": [O + "goblins-sound-pack/x/goblins/goblin-*.wav"],
    # --- items ------------------------------------------------------------
    "pickup_gold": [K_RPG + "handleCoins*.ogg", RPG80 + "item_coins_0[1-4].ogg"],
    "pickup": [K_RPG + "handleSmallLeather*.ogg", K_RPG + "dropLeather.ogg", K_RPG + "beltHandle[12].ogg"],
    "pickup_gem": [RPG80 + "item_gem_0[1-4].ogg"],
    "pickup_book": [K_RPG + "bookPlace[1-3].ogg"],
    "quaff": [PACK + "bubble*.wav", PACK + "bottle.wav"],
    "read": [K_RPG + "bookFlip[1-3].ogg", K_RPG + "bookOpen.ogg"],
    "wield": [PACK + "sword-unsheathe*.wav", K_RPG + "drawKnife[1-3].ogg"],
    "wear": [PACK + "chainmail[12].wav", PACK + "armor-light.wav", K_RPG + "clothBelt*.ogg"],
    "zap": [K_RPG + "metalClick.ogg", K_RPG + "metalLatch.ogg"],
    # --- ui / meta --------------------------------------------------------
    "ui_open": [K_UI + "open_00[1-4].ogg"],
    "ui_close": [K_UI + "close_00[1-4].ogg"],
    "ui_select": [K_UI + "select_00[1-4].ogg"],
    "ui_error": [K_UI + "error_00[1-4].ogg"],
    "ui_hover": [K_UI + "tick_00[124].ogg"],
    "ui_click": [K_UI + "click_00[1-5].ogg"],
    "level_up": [K_UI + "confirmation_00[1-4].ogg"],
    "rune": [K_IMP + "impactBell_heavy_00[0-2].ogg"],
    "death": [K_IMP + "impactBell_heavy_00[3-4].ogg"],
}

# Those that are made here: see `gunshot`, `horn` and `slurp`.
MADE = {"gunshot": lambda: [gunshot(i) for i in range(3)], "horn": lambda: [horn(i) for i in range(2)], "slurp": lambda: [slurp(i) for i in range(3)], "bell": lambda: [bell(i) for i in range(2)]}

AMBIENT = {"amb_dungeon", "amb_dark", "amb_horror"}
RATE = 44100
# The strength of an effect in its loudest twentieth of a second, by the beginning of its name, and the longest one goes on, in seconds.
LOUD = {"step_heavy": 0.34, "step": 0.17, "stairs": 0.13, "ui_": 0.16, "pickup": 0.13, "read": 0.12, "wield": 0.15, "wear": 0.17, "zap": 0.14, "level_up": 0.3,
        "hit_flesh": 0.4, "hit_heavy": 0.45, "player_hurt": 0.45, "blast": 0.45, "gunshot": 0.55, "horn": 0.5, "mon_bite": 0.17, "": 0.24}
LONGEST = 3.2


def ambience(src, dst):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", src, "-af", "loudnorm=I=-24:TP=-3:LRA=11", "-ar", str(RATE),
                    "-ac", "2", "-c:a", "libvorbis", "-q:a", "4", dst], check=True)


def read(src):
    p = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"], check=True, capture_output=True)
    return np.frombuffer(p.stdout, np.float32).copy()


def envelope(x, step):
    if len(x) <= step:
        return np.array([np.sqrt(np.sum(x ** 2) / step)])
    return np.sqrt(np.array([np.mean(x[i:i + step] ** 2) for i in range(0, len(x) - step // 2, step)]))


def pieces(x):
    """The separate sounds in one recording, with a pause of at least a sixth of a second between them."""
    step = RATE // 100
    e = envelope(x, step)
    out, start, gap = [], None, 0
    for i, on in enumerate([*(e > 0.04 * e.max()), *[False] * 20]):
        if on:
            start, gap = (i if start is None else start), 0
        elif start is not None:
            gap += 1
            if gap > 16:
                if i - gap - start > 12:
                    out.append(x[max(0, start - 2) * step:(i - gap + 8) * step])
                start = None
    return out


def even(x, loud):
    """Cut to where it can be heard, and as loud as others of its sort."""
    step = RATE // 200
    e = envelope(x, step)
    first, last = np.where(e > 0.03 * e.max())[0][0], np.where(e > 0.006 * e.max())[0][-1]
    x = x[max(0, first - 1) * step:(last + 6) * step]
    long = len(x) > LONGEST * RATE
    x = x[:int(LONGEST * RATE)]
    # What sticks out far is bent back rather than making the rest too quiet.
    x = np.tanh(x * (loud / max(1e-5, envelope(x, RATE // 20).max())) / 0.9) * 0.9
    fade = RATE // 2 if long else min(len(x) // 3, int(0.04 * RATE))
    x[-fade:] *= np.linspace(1, 0, fade)
    return x


def encode(x):
    return subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libvorbis", "-q:a", "3",
                           "-map_metadata", "-1", "-f", "ogg", "-"], input=x.astype(np.float32).tobytes(), check=True, capture_output=True).stdout


def one(pattern):
    return read(sorted(glob.glob(os.path.join(SRC, pattern), recursive=True))[0])


def mix(secs, *parts):
    """`parts`: (sound, when it begins, how loud at its loudest, how fast)."""
    out = np.zeros(int(secs * RATE))
    for x, at, loud, rate in parts:
        x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)[:len(out) - int(at * RATE)]
        out[int(at * RATE):int(at * RATE) + len(x)] += x * loud / np.abs(x).max()
    return out


def echo(x, secs, wet, dull, seed):
    """As in a stone hall."""
    n = int(secs * RATE)
    r = np.random.default_rng(seed).standard_normal(n) * np.exp(-6.9 * np.arange(n) / n)
    k = np.exp(-np.arange(64) * dull)
    r = np.convolve(r, k / k.sum())[:n]
    size = len(x) + n
    tail = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(r, size), size)
    return np.concatenate([x, np.zeros(n)]) + tail * wet * np.abs(x).max() / np.abs(tail).max()


def gunshot(i):
    """A flintlock: the lock snaps, the priming hisses, and the charge goes off with a boom that rolls through the hall."""
    rng = np.random.default_rng(40 + i)
    n = int(0.06 * RATE)
    hiss = np.diff(rng.standard_normal(n + 1)) * np.linspace(0.2, 1, n)
    t = np.arange(int(0.45 * RATE)) / RATE
    # The thump in the chest: a tone that falls from 120 to 45 Hz.
    thump = np.sin(2 * np.pi * (45 * t + 75 * 0.05 * (1 - np.exp(-t / 0.05)))) * np.exp(-t / 0.11)
    bang = 0.055 + 0.006 * i
    x = mix(1.1, (one(K_RPG + "metalLatch.ogg")[int(0.03 * RATE):], 0, 0.22, 1.2), (hiss, bang - 0.05, 0.12, 1),
            (one(BANG + f"shot_0{1 + i}.ogg"), bang, 1, 0.8), (one(BANG + ["cannon_02", "cannon_05", "cannon_02"][i] + ".ogg"), bang, 0.8, 0.85 + 0.07 * i), (thump, bang + 0.01, 0.9, 1))
    return echo(np.tanh(x * 1.6), 1.3, 0.3, 0.12, i)


def brass(hz, secs, rng):
    """One trumpet. The harder it is blown the brighter it gets, and the note is found from a little below."""
    t = np.arange(int(secs * RATE)) / RATE
    blow = np.minimum(1, t / 0.045) * (0.82 + 0.18 * np.minimum(1, t / max(0.1, secs * 0.7))) * np.minimum(1, (secs - t) / 0.07)
    f = hz * (1 - 0.035 * np.exp(-t / 0.025) + 0.004 * np.sin(2 * np.pi * (5.3 + rng.random()) * t) * np.minimum(1, t / 0.5) + 0.0015 * rng.standard_normal())
    phase = 2 * np.pi * np.cumsum(f) / RATE + rng.random() * 6
    out = np.zeros(len(t))
    for k in range(1, int(min(30, 13000 / hz))):
        # A hump around 1300 Hz, as the bell has it, and a slope that flattens as it gets louder.
        body = 0.35 + np.exp(-((k * hz - 1300) / 900) ** 2)
        out += body * np.exp(-k * (0.1 + 0.55 * (1 - blow))) * np.sin(k * phase)
    return out * blow * (1 + 0.04 * rng.standard_normal(len(t)))


def horn(i):
    """Trumpets sound the alarm: short, short, and long, in fifths and octaves, rather too loud."""
    rng = np.random.default_rng(7 + i)
    root = [233.1, 220.0][i]
    call = [(0, 0.16, 1), (0.19, 0.16, 1), (0.38, 1.5, 1.5)] if i == 0 else [(0, 0.2, 1), (0.22, 1.65, 4 / 3)]
    parts = [(brass(root * up * chord * (1 + 0.003 * rng.standard_normal()), secs, rng), at + 0.012 * rng.random(), loud, 1)
             for at, secs, up in call for chord, loud in ((1, 1), (1, 0.9), (2, 0.8), (1.5, 0.6), (0.5, 0.7))]
    x = mix(2.0, *parts)
    return echo(np.tanh(x / np.abs(x).max() * 2.2), 1.5, 0.35, 0.2, i)


def suck(secs, lo, hi, rng):
    """Air drawn in over water through the lips: a hiss whose ring rises as the mouth fills, and wobbles as the water breaks up."""
    n = int(secs * RATE)
    t = np.arange(n) / RATE
    noise = rng.standard_normal(n)
    f = lo * (hi / lo) ** (t / secs)
    # A two-pole resonator, its centre following f.
    out, y1, y2, r = np.zeros(n), 0.0, 0.0, 0.985
    c = 2 * r * np.cos(2 * np.pi * f / RATE)
    for k in range(n):
        y = noise[k] + c[k] * y1 - r * r * y2
        out[k], y2, y1 = y, y1, y
    wobble = 0.55 + 0.45 * np.abs(np.sin(2 * np.pi * np.cumsum(28 + 18 * rng.random(n)) / RATE))
    return out * wobble * np.minimum(1, t / 0.04) * np.minimum(1, (secs - t) / 0.06)


def slurp(i):
    """Drinking from a fountain with cupped hands: a long slurp, the water in it, and a gulp."""
    rng = np.random.default_rng(90 + i)
    secs = [0.42, 0.34, 0.5][i]
    fill = one(TINY + "water-vial-fill-01.wav")
    start = int((0.2 + 0.5 * i) * RATE)
    gulp = 0.08 + secs
    x = mix(secs + 0.45, (suck(secs, [420, 500, 380][i], [1700, 2100, 1500][i], rng), 0, 1, 1),
            (fill[start:start + int(secs * 1.3 * RATE)], 0.02, 0.55, 1.3),
            (one(TINY + f"water-drop-0{1 + i}.wav"), gulp, 0.75, 0.6),
            (one(PACK + ["bubble.wav", "bubble2.wav", "bubble3.wav"][i]), gulp + 0.05, 0.3, 0.8))
    return x


def bell(i):
    """A cast bronze bell struck once: the hum, the strike note and the bright partials above it, each dying away at its own rate."""
    rng = np.random.default_rng(31 + i)
    f = [523.25, 587.33][i]
    secs = 3.2
    t = np.arange(int(secs * RATE)) / RATE
    x = np.zeros_like(t)
    for ratio, loud, decay in ((0.5, 0.5, 0.9), (1.0, 1.0, 1.6), (1.19, 0.55, 2.2), (1.5, 0.45, 2.6), (2.0, 0.5, 3.2), (2.5, 0.25, 4.5), (3.0, 0.2, 5.5), (4.2, 0.12, 7.0)):
        w = f * ratio * (1 + 0.002 * rng.standard_normal())
        beat = 1 + 0.08 * np.sin(2 * np.pi * (1.3 + rng.random()) * t)
        x += loud * beat * np.sin(2 * np.pi * w * t + rng.random() * 6.28) * np.exp(-decay * t)
    clang = rng.standard_normal(len(t)) * np.exp(-t * 60) * 0.4
    x = (x + clang) * np.minimum(1, t / 0.002)
    return x / np.abs(x).max() * 0.9


def convert(job):
    src, split, loud = job
    return [even(x, loud) for x in (pieces(read(src)) if split else [read(src)])]


def main():
    if not os.path.isdir(SRC):
        sys.exit(f"missing {SRC}; download the packs listed in this file's docstring first")
    os.makedirs(OUT, exist_ok=True)
    for f in glob.glob(os.path.join(OUT, "*.ogg")):
        os.remove(f)
    loops, effects, pack = {}, {}, bytearray()
    pool = ThreadPoolExecutor(8)
    for event, patterns in [*EVENTS.items(), *((k, []) for k in MADE)]:
        files = []
        for pat in patterns:
            pat, _, how = pat.partition("|")
            found = [f for f in sorted(glob.glob(os.path.join(SRC, pat), recursive=True)) if not os.path.basename(f).startswith("._")]
            if not found:
                print(f"WARNING: nothing like {pat} for {event}")
            files += [(f, how == "split") for f in found if (f, how == "split") not in files]
        if not files and event not in MADE:
            continue
        if event in AMBIENT:
            out = [f"{event}_{i}.ogg" for i in range(len(files))]
            for (f, _), name in zip(files, out):
                ambience(f, os.path.join(OUT, name))
            loops[event] = out
            print(f"{event}: {len(out)}")
        else:
            loud = next(v for k, v in LOUD.items() if event.startswith(k))
            clips = [x for xs in pool.map(convert, [(*f, loud) for f in files]) for x in xs] + [even(x, loud) for x in (MADE[event]() if event in MADE else [])]
            effects[event] = []
            for ogg in pool.map(encode, clips):
                effects[event].append([len(pack), len(ogg)])
                pack += ogg
            secs = [len(x) / RATE for x in clips]
            print(f"{event}: {len(clips)}, {min(secs):.2f} to {max(secs):.2f} s")
    with open(os.path.join(OUT, "effects.bin"), "wb") as fh:
        fh.write(pack)
    # `effects`: where each clip begins in effects.bin, and how long it is, in bytes. `version` keeps an older file from being used with it.
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf8") as fh:
        json.dump({"version": hashlib.sha1(pack).hexdigest()[:10], "loops": loops, "effects": effects}, fh, separators=(",", ":"))
    with open(os.path.join(OUT, "CREDITS.txt"), "w", encoding="utf8") as fh:
        fh.write("The sounds of MegaCrawl\n\n" + __doc__[__doc__.index("CC0"):__doc__.index("Each event")].strip()
                 + "\n\nCC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/\n")
    print(f"total {sum(len(v) for v in effects.values())} clips, {len(pack) / 1048576:.1f} MB")


if __name__ == "__main__":
    main()
