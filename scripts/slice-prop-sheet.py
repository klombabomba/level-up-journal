"""Cut a SpriteCook prop sheet (several objects on a transparent background) into one PNG per object.

Usage:  python scripts/slice-prop-sheet.py <sheet_name> <asset_id> <sprite_url> <name1,name2,...>
Saves art/spritecook/props/<sheet_name>.png and art/spritecook/props/<name>.png for each object,
in reading order (top row first, left to right), cropped to the object, never resized: one picture
pixel is one fine (half) pixel of the room. Records them in spritecook-assets.json.
Then run node scripts/embed-props.js.
"""
import hashlib, io, json, os, sys, urllib.request
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'art', 'spritecook', 'props')
sheet_name, asset_id, url, names = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4].split(',')
os.makedirs(OUT, exist_ok=True)
im = Image.open(io.BytesIO(urllib.request.urlopen(url).read())).convert('RGBA')
im.save(os.path.join(OUT, sheet_name + '.png'))
w, h = im.size
a = im.getchannel('A').load()
solid = lambda x, y: a[x, y] > 128

# Connected groups of solid pixels (8-way, with a 2px reach so a thin gap inside an object
# does not split it); tiny specks are dropped.
seen, boxes = set(), []
for y0 in range(h):
    for x0 in range(w):
        if (x0, y0) in seen or not solid(x0, y0):
            continue
        stack, x1, y1, x2, y2, n = [(x0, y0)], x0, y0, x0, y0, 0
        seen.add((x0, y0))
        while stack:
            x, y = stack.pop(); n += 1
            x1, y1, x2, y2 = min(x1, x), min(y1, y), max(x2, x), max(y2, y)
            for dx in range(-2, 3):
                for dy in range(-2, 3):
                    q = (x + dx, y + dy)
                    if 0 <= q[0] < w and 0 <= q[1] < h and q not in seen and solid(*q):
                        seen.add(q); stack.append(q)
        if n > 40:
            boxes.append([x1, y1, x2 + 1, y2 + 1])
# Merge boxes that overlap (an object's loose part, e.g. a ball beside a hoop, stays separate
# only when it is clearly apart).
merged = True
while merged:
    merged = False
    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            p, q = boxes[i], boxes[j]
            if p[0] < q[2] + 2 and q[0] < p[2] + 2 and p[1] < q[3] + 2 and q[1] < p[3] + 2:
                boxes[i] = [min(p[0], q[0]), min(p[1], q[1]), max(p[2], q[2]), max(p[3], q[3])]
                del boxes[j]; merged = True; break
        if merged:
            break
# Reading order: group into rows by vertical centre, then left to right.
boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
rows = []
for b in boxes:
    if rows and abs((rows[-1][-1][1] + rows[-1][-1][3]) / 2 - (b[1] + b[3]) / 2) < h / 6:
        rows[-1].append(b)
    else:
        rows.append([b])
boxes = [b for r in rows for b in sorted(r)]
print(f'{sheet_name}: {w}x{h}, {len(boxes)} objects')
manifest_path = os.path.join(ROOT, 'spritecook-assets.json')
manifest = json.load(open(manifest_path))
manifest['props-' + sheet_name] = {'asset_id': asset_id, 'label': 'prop sheet: ' + ', '.join(names)}
for name, b in zip(names, boxes):
    piece = im.crop(b)
    path = os.path.join(OUT, name + '.png')
    piece.save(path)
    manifest['prop-' + name] = {'asset_id': asset_id, 'sha12': hashlib.sha256(open(path, 'rb').read()).hexdigest()[:12],
                                'label': f'{name}, cut from prop sheet {sheet_name}'}
    print(f'  {name}: {piece.size[0]}x{piece.size[1]} (fine px) = {piece.size[0] / 2}x{piece.size[1] / 2} room px')
for b in boxes[len(names):]:
    print('  (unnamed extra object)', b)
json.dump(manifest, open(manifest_path, 'w'), indent=1)
