"""Rebuild a SpriteCook background from its raw source when SpriteCook's own pixel-grid
detection fails (it sometimes returns a tiny 48x27 picture).

The raw picture is about 2048 px wide with each art pixel drawn as a block of about 6-11
screen pixels. This finds the block size and offset from where the colour changes most
often, takes the centre of each block, crops to the room's shape and saves
art/hd/<scene>-day.png at that native size. Records the asset id in spritecook-assets.json.
Usage:  python scripts/save-spritecook-raw.py <scene> <asset_id> <raw_url> [tall]
With 'tall' it is a 9:16 phone picture: no crop, saved as art/hd/<scene>-tall.png.
"""
import hashlib, io, json, os, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
scene, asset, url = sys.argv[1:4]
tall = sys.argv[4:5] == ['tall']
kind = 'tall' if tall else 'day'
raw = urllib.request.urlopen(url).read()
open(os.path.join(ROOT, f'art/hd/source/{scene}-{kind}-raw.png'), 'wb').write(raw)
a = np.asarray(Image.open(io.BytesIO(raw)).convert('RGB'), dtype=int)


def grid(edges):
    """Best (period, offset) for a 1-D edge profile: edges should line up on block borders."""
    best = (0, 0, 0)
    for p in np.arange(5, 13, 0.05):
        for o in np.arange(0, p, 0.5):
            idx = np.round(np.arange(o, len(edges) - 1, p)).astype(int)
            s = edges[idx].mean() / edges.mean()
            if s > best[0]: best = (s, p, o)
    return best[1], best[2]


ex = np.abs(np.diff(a, axis=1)).sum(2).sum(0)
ey = np.abs(np.diff(a, axis=0)).sum(2).sum(1)
px, ox = grid(ex)
py, oy = grid(ey)
p = (px + py) / 2                                   # art pixels are square
cx = np.arange(ox + 1 + p / 2, a.shape[1], p).astype(int)
cy = np.arange(oy + 1 + p / 2, a.shape[0], p).astype(int)
im = Image.fromarray(a[np.ix_(cy, cx)].astype(np.uint8))
w, h = im.size
cw = round(h * 96 / 56)
if tall:
    pass
elif cw <= w:
    x0 = (w - cw) // 2; im = im.crop((x0, 0, x0 + cw, h))
else:
    ch = round(w * 56 / 96); im = im.crop((0, h - ch, w, h))
dst = os.path.join(ROOT, f'art/hd/{scene}-{kind}.png')
im.save(dst)
man = os.path.join(ROOT, 'spritecook-assets.json')
data = json.load(open(man)) if os.path.exists(man) else {}
data[f'{scene}-{kind}'] = {'asset_id': asset, 'sha12': hashlib.sha256(open(dst, 'rb').read()).hexdigest()[:12],
                        'label': f'{scene} {kind} background (rebuilt from raw, {p:.2f}px grid)'}
json.dump(data, open(man, 'w'), indent=2)
print(f'{dst}: {im.size[0]}x{im.size[1]} (grid {p:.2f}px)')
