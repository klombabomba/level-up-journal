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
FIT = {'bucket': ('q-bucket', 38), 'trucker': ('q-trucker', 36), 'cowboy': ('q-cowboy', 46), 'catbeanie': ('q-catbeanie', 35),
       'catheadset': ('q-catheadset', 40), 'wolfcut': ('q-wolfcut', 38), 'buns': ('q-buns', 40), 'shield': ('q-shield', 30),
       'oval': ('q-oval', 28), 'balaclava': ('q-balaclava', 36), 'bow': ('q-bow', 20), 'fisherman': ('q-fisherman', 36),
       'frog': ('q-frog', 38), 'visor': ('q-visor', 38), 'halo': ('q-halo', 34), 'horns': ('q-horns', 34),
       'mullet': ('q-mullet', 38), 'buzz': ('q-buzz', 35), 'afro': ('q-afro', 46), 'rect': ('q-rect', 29),
       'knighthelm': ('q-knighthelm', 38), 'ninjaband': ('q-ninjaband', 38), 'crown': ('q-crown', 30), 'tricorn': ('q-tricorn', 42), 'wizardhat': ('q-wizardhat', 40), 'kabuto': ('q-kabuto', 38), 'chefhat': ('q-chefhat', 34), 'tophat': ('q-tophat', 36), 'cybervisor': ('q-cybervisor', 38), 'flowercrown': ('q-flowercrown', 36), 'tiara': ('q-tiara', 28), 'mushroom': ('q-mushroom', 40), 'bunny': ('q-bunny', 32), 'propeller': ('q-propeller', 36), 'pith': ('q-pith', 40), 'aviator': ('q-aviator', 36), 'gradcap': ('q-gradcap', 40), 'archer': ('q-archer', 40), 'hardhat': ('q-hardhat', 38), 'captain': ('q-captain', 38), 'spiky': ('q-spiky', 42), 'pigtails': ('q-pigtails', 46), 'mohawk': ('q-mohawk', 36), 'longblue': ('q-longblue', 38), 'braids': ('q-braids', 38), 'curly': ('q-curly', 40), 'ponytail': ('q-ponytail', 42), 'bob': ('q-bob', 38), 'dreads': ('q-dreads', 40), 'orangespiky': ('q-orangespiky', 40), 'spacebob': ('q-spacebob', 38), 'herohair': ('q-herohair', 40), 'halfbun': ('q-halfbun', 38), 'rainbowhair': ('q-rainbowhair', 38), 'silverlong': ('q-silverlong', 40), 'pompadour': ('q-pompadour', 38), 'surfer': ('q-surfer', 40), 'sidepart': ('q-sidepart', 36), 'emo': ('q-emo', 38), 'braidcrown': ('q-braidcrown', 36)}

def palette(im):
    cols = {}
    for r, g, b, a in im.get_flattened_data():
        if a > 128: cols[(r, g, b)] = cols.get((r, g, b), 0) + 1
    return [c for c, n in sorted(cols.items(), key=lambda kv: -kv[1]) if n >= 2][:64]

def fit(src, tw, th=None):
    im = Image.open(os.path.join(SRC, src + '.png')).convert('RGBA')
    th = th or max(1, round(im.height * tw / im.width))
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

# Clothes: squashed to the body's exact box (tops 20x10 fine over the torso, shorts 22x9),
# since they must line up with the arms and legs; the art is drawn a little taller than that.
CLOTHES = {k: ('c-' + k, 20, 10) for k in ['flame', 'babytee', 'tiedye', 'rugby', 'jersey', 'varsity', 'puffer', 'denimjkt', 'hoodie', 'mesh',
                                        'blokecore', 'argyle', 'flannel', 'windbreaker', 'smiley', 'crochet', 'startee', 'utility', 'moto', 'cardigan',
                                        'bolt', 'panda', 'limetank', 'split', 'moon', 'heart', 'sailor', 'flower', 'hazard', 'rainbow',
                                        'knight', 'ninja', 'astro', 'cyber', 'pirate', 'wizard', 'hero', 'racer', 'samurai', 'sheriff', 'mech', 'zombie', 'vampire', 'explorer', 'hockey', 'karate', 'scuba', 'chef', 'alien', 'pharaoh', 'skate', 'bomber', 'biker', 'overall', 'trackjkt', 'camohood', 'hawaii', 'bowling', 'turtle', 'fleece', 'gingham', 'bluejersey', 'redpuffer', 'chore', 'kimono', 'fringe', 'sequin', 'raincoat', 'polo', 'lavhood']}
CLOTHES.update({k: ('c-' + k, 22, 9) for k in ['jorts', 'camo', 'track', 'skirt', 'bball', 'parachute', 'checker', 'cord', 'bike', 'sweat',
                                        'floral', 'plaid', 'miniskirt', 'cargo', 'runner', 'linen', 'flameswim', 'nylon', 'leopard', 'utilshort',
                                        'swim', 'cherry', 'skyjorts', 'lilac', 'bee', 'pinkcheck', 'camoskirt', 'starshort', 'tennis', 'tartan',
                                        'knightskirt', 'ninjashort', 'astroshort', 'cybershort', 'pirateshort', 'wizardskirt', 'heroshort', 'hakama', 'chaps', 'karateshort', 'kilt', 'hula', 'tutu', 'leather', 'overallshort', 'orangebball', 'rainbowskirt', 'greysweat', 'safari', 'pharaohskirt']})

# Brimmed hats show their dark inside (the back of the hat) through the opening; on Buddy that
# band sat across his forehead, in front of his head. Repaint it in the brim's own colour, so
# it reads as the top of the front brim and the inside stays hidden behind his head.
HIDE_INSIDE = ['bucket', 'fisherman', 'frog']
def hide_inside(o):
    w, h = o.size; px = o.load(); y0 = int(h * 0.5)
    dark = lambda c: c[3] and sum(c[:3]) < 200
    cols = {}
    for y in range(y0, h):
        for x in range(w):
            c = px[x, y]
            if c[3] and not dark(c): cols[c] = cols.get(c, 0) + 1
    brim = max(cols, key=cols.get)
    shade = tuple(max(0, v - 28) for v in brim[:3]) + (255,)
    for y in range(y0, h - 1):
        for x in range(1, w - 1):
            # inner dark pixels only: solid below and on both sides (the outline keeps its edge)
            if dark(px[x, y]) and px[x, y + 1][3] and px[x - 1, y][3] and px[x + 1, y][3] and y + 2 < h:
                px[x, y] = shade if dark(px[x, y - 1]) is False else brim
    return o

# Openings where his head should show through: the backwards cap's strap hole and the
# balaclava's dark inner hood. The dark pixels there become see-through; a pixel that touches
# the item's lit colour stays, as the opening's outline.
OPEN_UP = {'trucker': (12, 14, 30, 22), 'balaclava': (8, 12, 30, 28)}   # x0, y0, x1, y1 to look in
# Hair pieces show their dark inside (where the head goes) over his face: clear it below the top
# third. Black hairstyles (braids, dreads, pompadour) are left alone, or the hair itself would go.
# Red and green hair have a brown inside, lighter than the usual cut-off.
HAIR_DARK = {'curly': 160, 'mohawk': 200}
HAIR_OPEN = ['spiky', 'pigtails', 'mohawk', 'longblue', 'curly', 'ponytail', 'bob', 'orangespiky', 'spacebob', 'herohair',
             'halfbun', 'rainbowhair', 'silverlong', 'surfer', 'sidepart', 'emo', 'braidcrown']
def open_up(o, box, limit=120):
    w, h = o.size; px = o.load(); x0, y0, x1, y1 = box
    dark = lambda c: c[3] and sum(c[:3]) < limit
    lit = lambda x, y: 0 <= x < w and 0 <= y < h and px[x, y][3] and not dark(px[x, y])
    clear = [(x, y) for y in range(y0, y1) for x in range(x0, x1)
             if dark(px[x, y]) and not any(lit(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for x, y in clear: px[x, y] = (0, 0, 0, 0)
    return o

os.makedirs(OUT, exist_ok=True)
# Hand-fixed for the pixelated-clothes feature (back loops cut, face cleared, afro and ninja band redrawn).
# Rebuilding them here would undo that work, so they are skipped unless the script runs with --all.
HAND_FIXED = {'halo', 'horns', 'bunny', 'afro', 'ninjaband', 'wolfcut', 'buns', 'mullet', 'buzz', 'spiky', 'pigtails',
              'mohawk', 'longblue', 'braids', 'curly', 'ponytail', 'bob', 'dreads', 'orangespiky', 'spacebob', 'herohair',
              'halfbun', 'rainbowhair', 'silverlong', 'pompadour', 'surfer', 'sidepart', 'emo'}
import sys
for k, (src, tw) in FIT.items():
    if k in HAND_FIXED and '--all' not in sys.argv: print(k, 'hand-fixed, skipped'); continue
    o = fit(src, tw)
    if k in HIDE_INSIDE: o = hide_inside(o)
    if k in OPEN_UP: o = open_up(o, OPEN_UP[k])
    if k in HAIR_OPEN: o = open_up(o, (0, int(o.size[1] * 0.35), o.size[0], o.size[1]), HAIR_DARK.get(k, 120))
    o.save(os.path.join(OUT, k + '.png')); print(k, o.size)
for k, (src, tw, th) in CLOTHES.items():
    o = fit(src, tw, th); o.save(os.path.join(OUT, k + '.png'))
    cols = {}
    for c in o.get_flattened_data():
        if c[3] and sum(c[:3]) > 90: cols[c[:3]] = cols.get(c[:3], 0) + 1
    main = max(cols, key=cols.get) if cols else (0, 0, 0)
    print(k, o.size, 'main colour #%02x%02x%02x' % main)   # the sleeve colour for a top
