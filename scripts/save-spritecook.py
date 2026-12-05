"""Save a SpriteCook background as art/hd/<scene>-day.png at its own resolution.

Downloads the picture, flattens any transparency onto black, crops the sides to the room's
shape (96x56), and records the asset id in spritecook-assets.json. No shrinking: the game
draws scene pictures at full size (see backdrop() in js/sprite.js).
Usage:  python scripts/save-spritecook.py <scene> <asset_id> <sprite_url>
"""
import hashlib, io, json, os, sys, urllib.request
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
scene, asset, url = sys.argv[1:4]
raw = urllib.request.urlopen(url).read()
open(os.path.join(ROOT, f'art/hd/source/{scene}-day-sc.png'), 'wb').write(raw)
im = Image.open(io.BytesIO(raw)).convert('RGBA')
flat = Image.new('RGB', im.size, (0, 0, 0)); flat.paste(im, mask=im.split()[3])
w, h = flat.size
cw = round(h * 96 / 56)
if cw <= w:
    x0 = (w - cw) // 2; flat = flat.crop((x0, 0, x0 + cw, h))
else:
    ch = round(w * 56 / 96); y0 = h - ch; flat = flat.crop((0, y0, w, h))   # keep the floor
dst = os.path.join(ROOT, f'art/hd/{scene}-day.png')
flat.save(dst)
man = os.path.join(ROOT, 'spritecook-assets.json')
data = json.load(open(man)) if os.path.exists(man) else {}
data[f'{scene}-day'] = {'asset_id': asset, 'sha12': hashlib.sha256(open(dst, 'rb').read()).hexdigest()[:12], 'label': f'{scene} background'}
json.dump(data, open(man, 'w'), indent=2)
print(f'{dst}: {flat.size[0]}x{flat.size[1]}')
