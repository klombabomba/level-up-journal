"""Fit the notebook diary art (art/notebook, from SpriteCook) to the game and copy it into ui/.

The notebook keeps its size; it sets the pixel size on screen. The hands are shrunk to 3/4
(nearest neighbour) and their arms carry on to the screen edge in the game. Skin is already Buddy's six colours
(see 03_art in the vault), so the game can swap them for any skin.

Run: python scripts/notebook-art.py   (prints the numbers js/notebook.js uses)
"""
import json, os
from collections import Counter
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art', 'notebook')
OUT = os.path.join(ROOT, 'ui')
os.makedirs(OUT, exist_ok=True)


def half(im):
    """Halve a pixel picture: each 2x2 block becomes its most common opaque colour."""
    w, h = (im.width + 1) // 2, (im.height + 1) // 2
    src, out = im.load(), Image.new('RGBA', (w, h), (0, 0, 0, 0))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            px = [src[i, j] for i in (2 * x, 2 * x + 1) for j in (2 * y, 2 * y + 1) if i < im.width and j < im.height]
            solid = [p for p in px if p[3] > 127]
            if len(solid) >= 2:
                dst[x, y] = (*Counter(p[:3] for p in solid).most_common(1)[0][0], 255)
    return out


SKIN = [(0x8b, 0x55, 0x24), (0xc8, 0x84, 0x3f), (0xe0, 0xac, 0x6a), (0xff, 0xad, 0x60), (0xff, 0xc4, 0x7e), (0xff, 0xe2, 0x9e)]


def snap_skin(im):
    """Skin-like colours become the nearest of Buddy's six skin colours, so the game can recolour them."""
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a < 128: px[x, y] = (0, 0, 0, 0); continue
            if r >= g >= b and r - b > 40:
                px[x, y] = (*min(SKIN, key=lambda c: (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2), 255)
            else:
                px[x, y] = (r, g, b, 255)
    return im


HAND_SCALE = 0.75   # hands at 3/4 of SpriteCook's size (Klomba: bigger hands)


def shrink(im, k=HAND_SCALE):
    """Nearest-neighbour shrink, so the hands keep hard pixels the size of the book's."""
    return im.resize((round(im.width * k), round(im.height * k)), Image.NEAREST)


def arm(im):
    """The arm leaves the picture at its bottom row; the game repeats that row down to the screen edge.
    Returns [first x of the row, its width, sideways step per row]."""
    px = im.load()
    def span(y):
        xs = [x for x in range(im.width) if px[x, y][3]]
        return (xs[0], xs[-1]) if xs else None
    h = im.height
    a, b = span(h - 1), span(h - 13)
    dx = ((a[0] + a[1]) - (b[0] + b[1])) / 2 / 12
    return [a[0], a[1] - a[0] + 1, round(dx, 3)]


def frames(path, n):
    sheet = Image.open(path).convert('RGBA')
    fw = sheet.width // n
    return [sheet.crop((i * fw, 0, (i + 1) * fw, sheet.height)) for i in range(n)]


def union(boxes):
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def strip(fr, box):
    w, h = box[2] - box[0], box[3] - box[1]
    out = Image.new('RGBA', (w * len(fr), h), (0, 0, 0, 0))
    for i, f in enumerate(fr):
        out.alpha_composite(f.crop(box), (i * w, 0))
    return out, w, h


info = {}

# 1. Notebook: as it is.
nb = Image.open(os.path.join(SRC, 'notebook.png')).convert('RGBA')
nb.save(os.path.join(OUT, 'nb-book.png'))
info['book'] = [nb.width, nb.height]

# 2. Page turn: frames cropped to the area every frame uses; `at` = where the still book sits in it.
fr = frames(os.path.join(SRC, 'page-turn.png'), 6)
b0, u = fr[0].getbbox(), union([f.getbbox() for f in fr])
s, w, h = strip(fr, u)
s.save(os.path.join(OUT, 'nb-turn.png'))
info['turn'] = {'w': w, 'h': h, 'n': 6, 'at': [b0[0] - u[0], b0[1] - u[1]], 'book': [b0[2] - b0[0], b0[3] - b0[1]]}

# 3. Hands at 3/4 size.
pen = snap_skin(shrink(Image.open(os.path.join(SRC, 'pen-hand.png')).convert('RGBA')))
pen = pen.crop(pen.getbbox())
pen.save(os.path.join(OUT, 'nb-pen.png'))
px = pen.load()
tip = next((x, y) for y in range(pen.height) for x in range(pen.width) if px[x, y][3])   # top-most pixel = pen tip
info['pen'] = {'w': pen.width, 'h': pen.height, 'tip': list(tip), 'arm': arm(pen)}

# Klomba's cut of the SpriteCook book-hold hand (book-hand-klomba2.png): the hand layer of
# book-hold-edit-me.psd with the palm cut flat where the book's bottom edge is, only the thumb above it.
# Its shape is his picture; its colours come from the full-quality layer. Shrunk to game size.
mask = Image.open(os.path.join(SRC, 'book-hand-klomba2.png')).convert('RGB')
bk = Image.open(os.path.join(SRC, 'book-hold-layer-hand.png')).convert('RGBA').crop((54, 51, 97, 157))
mp, hp = mask.load(), bk.load()
for y in range(bk.height):
    for x in range(bk.width):
        if sum(mp[x, y]) < 40: hp[x, y] = (0, 0, 0, 0)          # his black = empty
bk = snap_skin(shrink(bk, 0.9))          # a little bigger than the pen hand (0.75)
bk = bk.crop(bk.getbbox())
hp = bk.load()
# The cut: the first row where the palm (its left edge) starts; above it there is only the thumb.
HAND_CUT = next(y for y in range(bk.height) if any(hp[x, y][3] for x in range(bk.width // 3)))
bk.save(os.path.join(OUT, 'nb-hand.png'))
info['hand'] = {'w': bk.width, 'h': bk.height, 'arm': arm(bk), 'cut': HAND_CUT}

# 4. Pen fidget: frames shrunk like the pen hand on a shared canvas; `at` = where the still pen hand sits in it.
fr = [snap_skin(shrink(f)) for f in frames(os.path.join(SRC, 'pen-twirl.png'), 6)]
b0, u = fr[0].getbbox(), union([f.getbbox() for f in fr])
s, w, h = strip(fr, u)
s.save(os.path.join(OUT, 'nb-twirl.png'))
info['twirl'] = {'w': w, 'h': h, 'n': 6, 'at': [b0[0] - u[0], b0[1] - u[1]]}

print(json.dumps(info))
