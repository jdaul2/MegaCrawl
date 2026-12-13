"""
Builds the icons of the main menu, public/menu/*.png, from the Crawl tiles in public/tiles.
Each is 40x32 pixels and is shown at twice that size.

Usage:  python tools/build_menu_icons.py     (requires Pillow)
"""
import os

from PIL import Image, ImageDraw, ImageOps

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
W, H = 40, 32


def tile(path):
    return Image.open(os.path.join(ROOT, "tiles", path + ".png")).convert("RGBA")


def hero(*layers, flip=False):
    """A character: the species and what they wear, from bottom to top."""
    im = Image.new("RGBA", (32, 32))
    for name in layers:
        im.alpha_composite(tile("doll/player_" + name).crop((0, 0, 32, 32)))
    return ImageOps.mirror(im) if flip else im


def unframed(path):
    """The symbol of a spell or ability, without its frame and black ground."""
    im = tile(path).crop((3, 3, 29, 29))
    ink = im.convert("RGB").convert("L").point(lambda v: 255 if v >= 24 else 0)
    return Image.composite(im, Image.new("RGBA", im.size), ink)


def dim(im, f):
    """Further back."""
    r, g, b, a = im.split()
    return Image.merge("RGBA", [c.point(lambda v: int(v * f)) for c in (r, g, b)] + [a])


def icon(name, *parts):
    """parts: (picture, x, y), from back to front; without a place it goes in the middle."""
    out = Image.new("RGBA", (W, H))
    for im, *at in parts:
        x, y = at or ((W - im.width) // 2, (H - im.height) // 2)
        layer = Image.new("RGBA", (W, H))
        layer.paste(im, (x, y))
        out.alpha_composite(layer)
    out.save(os.path.join(ROOT, "menu", name + ".png"), optimize=True)


def main():
    os.makedirs(os.path.join(ROOT, "menu"), exist_ok=True)
    knight = ("base_human_f", "boots_short_red", "body_plate", "hand1_long_sword_slant", "hand2_kite_shield_knight_blue", "head_iron1")
    guard = tuple(x for x in knight if not x.startswith("hand1"))
    archer = ("base_human_f", "boots_short_red", "body_leather_armour", "hand1_shortbow", "head_hat_archer")
    mage = ("base_tengu_wingless_f", "body_robe_blue")
    orc = ("base_orc_f", "body_scalemail")
    troll = ("base_troll_f", "body_troll_leather")
    duellist = ("base_human_f", "boots_short_red", "body_plate", "hand1_long_sword_slant", "head_iron1")
    rival = ("base_oni_red_m", "body_chainmail", "hand1_long_sword_slant")
    gear = tile("item/item_amulet_i-acrobat")
    gear = gear.crop(gear.getbbox())

    icon("continue", (tile("item/item_misc_misc_lamp"),))
    icon("normal", (hero(*knight),))
    icon("hardcore", (unframed("gui/gui_spells_necromancy_symbol_of_torment"),))
    icon("coop", (hero(*archer), -5, 0), (hero(*guard), 11, 0))
    icon("pve", (dim(hero(*orc), 0.7), -8, -1), (dim(hero(*troll), 0.7), 4, -2), (dim(hero(*mage), 0.7), 16, -1), (hero(*archer), -2, 10), (hero(*guard), 11, 10))
    icon("pvp", (hero(*rival), 14, 0), (hero(*duellist, flip=True), -6, 0))
    torment = unframed("gui/gui_spells_necromancy_symbol_of_torment")
    icon("hcpve", (dim(torment, 0.55), 7, 3), (hero(*archer), -5, 0), (hero(*guard), 11, 0))
    icon("scores", (tile("item/item_gold_10"), 0, 4), (tile("item/item_misc_orb_of_zot1"), 8, 0))
    icon("victories", (hero(*knight), -6, 0), (tile("item/item_misc_orb_of_zot1"), 12, -2))
    eye = tile("gui/gui_spells_monster_summon_eyeballs").crop((7, 9, 21, 23))
    ball = Image.new("L", eye.size)
    ImageDraw.Draw(ball).ellipse((0, 0, 13, 13), fill=255)
    # Without the seal in front of it.
    for y in range(14):
        for x in range(14):
            r, g, b, a = eye.getpixel((x, y))
            if x > 8 and y > 6 and (a == 0 or r > g + 30 or r + g + b < 60):
                eye.putpixel((x, y), eye.getpixel((13 - y if 13 - y < x else 8, 5)) if x + y < 18 else (105, 105, 105, 255))
    eye = Image.composite(eye, Image.new("RGBA", eye.size), ball)
    icon("spectate", (eye.resize((28, 28), Image.NEAREST),))
    # Replays: a mirror that shows again what it saw.
    icon("replays", (tile("item/item_misc_misc_phantom_mirror"),))
    icon("options", (gear.resize((gear.width * 2, gear.height * 2), Image.NEAREST),))
    icon("help", (tile("dngn/altars/unknown"),))


if __name__ == "__main__":
    main()
