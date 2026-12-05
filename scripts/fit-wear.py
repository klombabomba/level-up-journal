"""Rebuild SpriteCook wardrobe items at Buddy's head size (they come out 1.4-2x too big:
the model keeps its own pixel scale whatever size is asked for).

The cut-out items (art/spritecook/props/<src>.png) are used as the reference: each is reduced
with area averaging, every pixel is snapped back to the item's own palette (so no blurry new
colours), and a fresh 1px dark outline is drawn round it. Output: art/spritecook/wear/<id>.png,
one picture pixel = one fine pixel. Then run node scripts/embed-props.js.
Usage: python scripts/fit-wear.py
"""
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC, OUT = os.path.join(ROOT, 'art', 'spritecook', 'props'), os.path.join(ROOT, 'art', 'spritecook', 'wear')
# id: (source cut-out, target width in fine pixels)
FIT = {'bucket': ('x-bucket', 38), 'trucker': ('x-trucker', 36), 'cowboy': ('x-cowboy', 46), 'catbeanie': ('x-catbeanie', 35),
       'catheadset': ('x-catheadset', 40), 'wolfcut': ('x-wolfcut', 38), 'buns': ('x-buns', 40), 'shield': ('x-shield', 30),
       'oval': ('x-oval', 28), 'balaclava': ('x-balaclava', 36), 'bow': ('x-bow', 20), 'fisherman': ('x-fisherman', 36),
       'frog': ('x-frog', 38), 'visor': ('x-visor', 38), 'halo': ('x-halo', 34), 'horns': ('x-horns', 34),
       'mullet': ('x-mullet', 38), 'buzz': ('x-buzz', 35), 'afro': ('x-afro', 46), 'rect': ('x-rect', 29)}

def palette(im):
    cols = {}
    for r, g, b, a in im.get_flattened_data():
        if a > 128: cols[(r, g, b)] = cols.get((r, g, b), 0) + 1
    return [c for c, n in sorted(cols.items(), key=lambda kv: -kv[1]) if n >= 2][:64]

def fit(src, tw):
    im = Image.open(os.path.join(SRC, src + '.png')).convert('RGBA')
    th = max(1, round(im.height * tw / im.width))
    pal = palette(im)
    dark = min(pal, key=sum)
    # premultiplied area average, so transparent pixels do not darken the edges
    pm = Image.new('RGBA', im.size)
    pm.putdata([(r * a // 255, g * a // 255, b * a // 255, a) for r, g, b, a in im.get_flattened_data()])
    sm = pm.resize((tw, th), Image.BOX)
    out = Image.new('RGBA', (tw, th), (0, 0, 0, 0))
    px, sp = out.load(), sm.load()
    for y in range(th):
        for x in range(tw):
            r, g, b, a = sp[x, y]
            if a < 110: continue
            c = (r * 255 // a, g * 255 // a, b * 255 // a)
            px[x, y] = min(pal, key=lambda p: sum((p[i] - c[i]) ** 2 for i in range(3))) + (255,)
    # fresh outline: every solid pixel touching transparency (4-way) or the picture edge
    edge = [(x, y) for y in range(th) for x in range(tw) if px[x, y][3] and any(
        not (0 <= x + dx < tw and 0 <= y + dy < th) or not px[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for x, y in edge: px[x, y] = dark + (255,)
    return out

os.makedirs(OUT, exist_ok=True)
for k, (src, tw) in FIT.items():
    o = fit(src, tw); o.save(os.path.join(OUT, k + '.png')); print(k, o.size)
