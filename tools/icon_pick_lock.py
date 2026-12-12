# Draws the Pick Lock spell icon (not one of Crawl's) in the style of the others: a 32x32 tile, a bevelled frame.
# Usage: python tools/icon_pick_lock.py public/tiles/gui/gui_spells_forgecraft_pick_lock.png
import sys
from PIL import Image
out = sys.argv[1]
C = {
 'o': (24, 16, 6), '1': (112, 70, 18), '2': (184, 132, 40), '3': (236, 196, 92), '4': (255, 236, 160),
 's': (66, 68, 80), 'S': (140, 142, 156), 'W': (214, 218, 230),
 'K': (0, 0, 0), 'p': (80, 19, 112), 'P': (131, 43, 176), 'L': (205, 137, 236), 'w': (255, 255, 255),
}
g = [['.'] * 26 for _ in range(26)]
def put(x, y, c):
    if 0 <= x < 26 and 0 <= y < 26: g[y][x] = c
# Shackle, sprung open: the left leg still in the body, the right one lifted clear of it.
for y in range(4, 11): put(7, y, 'W'); put(8, y, 'S')
for y in range(4, 8): put(15, y, 'S'); put(16, y, 's')
for x in range(9, 15): put(x, 2, 'W'); put(x, 3, 'S')
put(8, 3, 'W'); put(15, 3, 'S'); put(8, 2, 'o'); put(15, 2, 'W')
put(15, 8, 's'); put(16, 8, 'o')
# Body
for y in range(10, 22):
    for x in range(4, 20):
        if (x in (4, 19)) and (y in (10, 21)): continue
        c = '2'
        if y == 10 or x == 4: c = '3'
        if y == 21 or x == 19: c = '1'
        put(x, y, c)
put(5, 11, '4'); put(6, 11, '3'); put(5, 12, '3')
for x in range(5, 19): put(x, 12 if x > 6 else 13, g[12][x] if x <= 6 else '1')
for x in range(5, 19): put(x, 19, '1')
for (x, y) in [(6, 15), (17, 15)]: put(x, y, '3'); put(x, y + 1, '1')
for y in range(17, 21):
    for x in range(5, 19):
        if g[y][x] == '2' and (x + y) % 2 and (y > 18 or x % 4 == 1): put(x, y, '1')
# Keyhole
for (x, y) in [(11, 14), (12, 14), (10, 15), (11, 15), (12, 15), (13, 15), (11, 16), (12, 16), (11, 17), (12, 17)]: put(x, y, 'K')
for (x, y) in [(11, 13), (12, 13), (10, 14), (13, 14), (9, 15), (14, 15), (10, 16), (13, 16), (10, 17), (13, 17), (11, 18), (12, 18)]: put(x, y, '1')
# The pick, out of the keyhole and down to the right, with a ring for a handle.
pts = [(12, 16), (13, 17), (14, 18), (15, 19), (16, 20), (17, 21), (18, 22), (19, 23)]
for i, (x, y) in enumerate(pts):
    put(x, y, 'W' if i else 'S'); put(x + 1, y, 'o' if g[y][x + 1] != '.' else 'o'); put(x, y + 1, 's')
for (x, y) in [(20, 23), (21, 22), (22, 22), (23, 23), (23, 24), (22, 25), (21, 25), (20, 24)]: put(x, y, 'S')
put(21, 22, 'W'); put(20, 23, 'W'); put(21, 23, 'K'); put(22, 23, 'K'); put(21, 24, 'K'); put(22, 24, 'K')
# Translocation sparkle: a burst at the keyhole and stars by the lifted leg.
for (x, y, c) in [(12, 12, 'L'), (11, 12, 'P'), (13, 12, 'p'), (9, 13, 'P'), (14, 13, 'P'), (8, 14, 'p'), (15, 14, 'p')]: put(x, y, c)
def star(cx, cy, n):
    put(cx, cy, 'w')
    for d in range(1, n + 1):
        c = 'L' if d == 1 else 'P' if d == 2 else 'p'
        for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]: put(cx + dx * d, cy + dy * d, c)
star(21, 6, 3)
star(18, 9, 1)
put(23, 11, 'P'); put(3, 6, 'p'); put(2, 8, 'P'); put(24, 2, 'p')
im = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
for y in range(2, 30):
    for x in range(2, 30): im.putpixel((x, y), (0, 0, 0, 255))
for i in range(2, 30):
    im.putpixel((i, 2), (195, 195, 195, 255)); im.putpixel((2, i), (195, 195, 195, 255))
    im.putpixel((i, 29), (47, 47, 47, 255)); im.putpixel((29, i), (47, 47, 47, 255))
im.putpixel((29, 2), (143, 143, 143, 255)); im.putpixel((2, 29), (143, 143, 143, 255))
for y in range(26):
    for x in range(26):
        c = g[y][x]
        if c != '.' and 3 + x < 29 and 3 + y < 29: im.putpixel((3 + x, 3 + y), C[c] + (255,))
im.save(out)
