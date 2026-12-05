"""Turn an AI picture into a plain, hand-pixeled looking scene background.

AI pictures give themselves away with soft gradients, noisy texture, hundreds of colours
and a different palette in every picture. This redraws one in the game's own style:
  1. crop to the room's shape (96x56, the logical room X0..X1 by H),
  2. map every pixel to the shared palette (art/hd/palette.json, see make-palette.py),
     so all scenes share one set of colours, like the old hand-coded rooms,
  3. shrink to the grid keeping the most common colour of each 2x2 block, never a
     blend, so edges stay sharp. The grid is 192x112 by default; --chunk 2 gives the
     old rooms' 96x56, which loses thin lines (court markings, mat seams),
  4. flatten texture: a pixel takes its neighbourhood's colour where most of the
     neighbourhood agrees, and lone stray pixels go, leaving flat filled areas,
  5. outline: where an object meets a much lighter area, its edge pixel turns dark,
     so every object reads clearly,
  6. save at 192x112 (each pixel 2x2, hard edges), the size the game loads.

Usage:  python scripts/pixelize.py in.png art/hd/<scene>-day.png [--top 0.0] [--bottom 1.0]
        [--outline 70] [--no-outline] [--chunk 1|2] [--flatten 2]
--top/--bottom pick which vertical band of a taller picture to keep (fractions 0..1).
--outline is the brightness jump (0-255) that counts as an object edge; higher = fewer lines.
--floor F moves the picture's floor line (F = its height fraction after cropping) to --floor-to
(default 0.73, just above Buddy's feet at 46 of 56): the wall above is squashed and the floor
below stretched, since AI pictures tend to show only a thin strip of floor.
"""
import argparse, json, os
import numpy as np
from PIL import Image

W, H = 96, 56          # the grid; --chunk 1 makes it 192x112 (see main)
ROOT = os.path.join(os.path.dirname(__file__), '..')


def palette():
    hexes = json.load(open(os.path.join(ROOT, 'art/hd/palette.json')))
    return np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in hexes], dtype=float)


def nearest(rgb, pal):
    """Index of the nearest palette colour for each pixel ('redmean' weighted RGB distance)."""
    flat = rgb.reshape(-1, 3)[:, None, :]
    rm = (flat[..., 0] + pal[None, :, 0]) / 2
    d = flat - pal[None]
    dist = (2 + rm / 256) * d[..., 0] ** 2 + 4 * d[..., 1] ** 2 + (2 + (255 - rm) / 256) * d[..., 2] ** 2
    return dist.argmin(1).reshape(rgb.shape[:2])


def trim(im):
    """Cut off a white/light-grey page border (pictures copied off a web page), plus 4px for rounded corners."""
    a = np.asarray(im, dtype=int)
    content = (np.abs(a - a[:, :, :1]).max(2) > 12) | (a.min(2) < 200)      # coloured or not-light
    rows, cols = np.where(content.mean(1) > 0.5)[0], np.where(content.mean(0) > 0.5)[0]
    if len(rows) and len(cols):
        im = im.crop((cols[0] + 4, rows[0] + 4, cols[-1] - 3, rows[-1] - 3))
    return im


def crop_to_room(im, top, bottom):
    w, h = im.size
    y0, y1 = int(h * top), int(h * bottom)
    band = y1 - y0
    want_h = round(w * H / W)
    if want_h <= band:                       # too tall: keep a band of the right height, centred
        y0 += (band - want_h) // 2
        return im.crop((0, y0, w, y0 + want_h))
    want_w = round(band * W / H)             # too wide: trim the sides
    x0 = (w - want_w) // 2
    return im.crop((x0, y0, x0 + want_w, y1))


def move_floor(im, at, to):
    w, h = im.size
    fy, ty = int(h * at), int(h * to)
    out = Image.new('RGB', (w, h))
    out.paste(im.crop((0, 0, w, fy)).resize((w, ty), Image.LANCZOS), (0, 0))
    out.paste(im.crop((0, fy, w, h)).resize((w, h - ty), Image.LANCZOS), (0, ty))
    return out


def mode_shrink(idx, lum):
    """2x2 blocks -> 1 pixel: the most common colour; a tie goes to the darker (keeps thin lines)."""
    out = np.zeros((H, W), dtype=int)
    for y in range(H):
        for x in range(W):
            block = idx[2 * y:2 * y + 2, 2 * x:2 * x + 2].ravel()
            vals, counts = np.unique(block, return_counts=True)
            best = vals[counts == counts.max()]
            out[y, x] = best[np.argmin(lum[best])]
    return out


def flatten(idx, passes=2):
    """Majority filter: a pixel takes the colour that fills at least 5 of its 3x3 neighbourhood,
    and a pixel matching none of its 4 neighbours takes its most common neighbour."""
    for _ in range(passes):
        src = np.pad(idx, 1, mode='edge')
        out = idx.copy()
        for y in range(H):
            for x in range(W):
                win = src[y:y + 3, x:x + 3].ravel()
                vals, counts = np.unique(win, return_counts=True)
                c = src[y + 1, x + 1]
                if counts.max() >= 5:
                    out[y, x] = vals[counts.argmax()]
                elif c not in (src[y, x + 1], src[y + 2, x + 1], src[y + 1, x], src[y + 1, x + 2]):
                    ring = np.delete(win, 4)
                    v, n = np.unique(ring, return_counts=True)
                    out[y, x] = v[n.argmax()]
        idx = out
    return idx


def outline(idx, pal, lum, jump):
    """Darken the edge pixel of a darker area where it meets a much lighter one."""
    dark = nearest((pal * 0.45)[None], pal)[0]          # each colour's darker shade, from the palette
    out = idx.copy()
    for y in range(H):
        for x in range(W):
            c = idx[y, x]
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and lum[idx[ny, nx]] - lum[c] > jump:
                    out[y, x] = dark[c]
                    break
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('dst')
    ap.add_argument('--top', type=float, default=0.0)
    ap.add_argument('--bottom', type=float, default=1.0)
    ap.add_argument('--floor', type=float, help="the picture's floor line, as a fraction of its height")
    ap.add_argument('--floor-to', type=float, default=0.73)
    ap.add_argument('--outline', type=float, default=70)
    ap.add_argument('--no-outline', action='store_true')
    ap.add_argument('--chunk', type=int, default=1, choices=(1, 2), help='1 = 192x112 grid (default), 2 = chunky 96x56')
    ap.add_argument('--flatten', type=int, default=1, help='flattening passes (more = flatter, but thin lines break)')
    a = ap.parse_args()
    global W, H
    W, H = 192 // a.chunk, 112 // a.chunk
    pal = palette()
    lum = pal @ np.array([0.3, 0.59, 0.11])
    im = crop_to_room(trim(Image.open(a.src).convert('RGB')), a.top, a.bottom)
    if a.floor:
        im = move_floor(im, a.floor, a.floor_to)
    im = im.resize((W * 2, H * 2), Image.LANCZOS)
    idx = mode_shrink(nearest(np.asarray(im, dtype=float), pal), lum)
    idx = flatten(idx, a.flatten)
    if not a.no_outline:
        idx = outline(idx, pal, lum, a.outline)
    out = Image.fromarray(pal[idx].astype(np.uint8), 'RGB').resize((192, 112), Image.NEAREST)
    out.save(a.dst)
    print(f'{a.dst}: 192x112 ({W}x{H} grid), {len(np.unique(idx))} colours')


if __name__ == '__main__':
    main()
