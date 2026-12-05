"""Save a SpriteCook 9:16 picture as a scene's tall (phone) version.

Usage:  python scripts/save-spritecook-tall.py <scene> <asset_id> <sprite_url>
Downloads the picture, flattens any transparency onto black, saves art/hd/<scene>-tall.png
plus a source copy in art/hd/source/, and records it in spritecook-assets.json.
Then set the scene's feet line and ceiling colours in TALL (js/hd-scenes.js) and run
node scripts/embed-hd-art.js.
"""
import hashlib, io, json, os, sys, urllib.request
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
scene, asset_id, url = sys.argv[1:4]
im = Image.open(io.BytesIO(urllib.request.urlopen(url).read())).convert('RGBA')
bg = Image.new('RGBA', im.size, (0, 0, 0, 255))
bg.alpha_composite(im)
out = os.path.join(ROOT, 'art', 'hd', f'{scene}-tall.png')
bg.convert('RGB').save(out)
bg.convert('RGB').save(os.path.join(ROOT, 'art', 'hd', 'source', f'{scene}-tall-sc.png'))
manifest_path = os.path.join(ROOT, 'spritecook-assets.json')
manifest = json.load(open(manifest_path))
manifest[f'{scene}-tall'] = {'asset_id': asset_id, 'sha12': hashlib.sha256(open(out, 'rb').read()).hexdigest()[:12],
                             'label': f'{scene} tall 9:16'}
json.dump(manifest, open(manifest_path, 'w'), indent=1)
print(f'{out}: {im.size[0]}x{im.size[1]}')
