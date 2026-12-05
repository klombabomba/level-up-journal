"""Builds the one palette every HD scene background is drawn in (art/hd/palette.json).

The colours come from the old hand-coded rooms (art/scenes) together with the source
pictures of the new backgrounds (art/hd/source), so new scenes sit next to old ones.
A few colours are always kept: lamp/window light (the code-made night version keeps
these lit), pure white, and the dark outline colour.
Run once, or again after adding very different scenes:  python scripts/make-palette.py
"""
import glob, json, os, random
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
FIXED = ['#fff59d', '#ffcc80', '#ffe0a0', '#ffffff', '#1c1424', '#2e2238']   # lights, white, outlines
SIZE = 48                                                                       # learned colours

random.seed(1)
pixels = []
for f in glob.glob(os.path.join(ROOT, 'art/scenes/*-day.png')) + glob.glob(os.path.join(ROOT, 'art/hd/source/*.png')):
    im = Image.open(f).convert('RGB')
    im.thumbnail((192, 192))
    data = list(im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata())
    pixels += random.sample(data, min(len(data), 4000))      # same weight per picture

sheet = Image.new('RGB', (len(pixels), 1))
sheet.putdata(pixels)
pal = sheet.quantize(colors=SIZE, method=Image.Quantize.MEDIANCUT, kmeans=10).getpalette()[:SIZE * 3]
learned = ['#%02x%02x%02x' % tuple(pal[i:i + 3]) for i in range(0, len(pal), 3)]
colours = FIXED + [c for c in learned if c not in FIXED]
lum = lambda h: 0.3 * int(h[1:3], 16) + 0.59 * int(h[3:5], 16) + 0.11 * int(h[5:7], 16)
colours.sort(key=lum)
json.dump(colours, open(os.path.join(ROOT, 'art/hd/palette.json'), 'w'), indent=0)
print(f'art/hd/palette.json: {len(colours)} colours')
