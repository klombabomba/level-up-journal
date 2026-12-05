"""Chess club, redrawn by hand on top of the AI layout (art/hd/source/chess-day.png).

The processed AI picture (art/hd/chess-day.png) gives the layout and keeps its floor;
the wall, bookshelf, lamp and window are drawn here as clean flat shapes in the shared
palette, with 1-2 shading tones and dark outlines, like the old hand-coded rooms.
Run:  python scripts/redraw/chess.py   (writes art/hd/chess-day.png)
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
SRC = os.path.join(ROOT, 'art/hd/chess-day.png')
FLOOR_Y = 91                                            # rows from here down keep the processed floor

INK = '#1c1424'                                         # outlines
WALL, WALL_HI, WALL_LO = '#d9b98f', '#e6caa2', '#b8956c'
TRIM, TRIM_DK = '#684031', '#4e2b2b'
WOOD, WOOD_HI, WOOD_DK = '#91512f', '#b5703f', '#4e2b2b'
BACK = '#2e2238'
GLASS, GLASS_HI = '#fff59d', '#ffffff'
LAMP, LAMP_HI, BULB = '#3d8a4a', '#62b05a', '#fff59d'
BOOKS = ['#c0392b', '#3068a5', '#3d8a4a', '#e09848', '#7b4f9d', '#cd622c', '#f4d27e']


def box(d, x0, y0, x1, y1, fill, outline=INK):
    d.rectangle((x0, y0, x1, y1), fill=fill, outline=outline)


def main():
    im = Image.open(SRC).convert('RGB')
    d = ImageDraw.Draw(im)

    # Wall: flat fill, a darker band under the ceiling, a skirting board on the floor line.
    d.rectangle((0, 0, 191, FLOOR_Y - 1), fill=WALL)
    d.rectangle((0, 0, 191, 5), fill=TRIM_DK)
    d.rectangle((0, 6, 191, 7), fill=WALL_LO)
    d.rectangle((0, FLOOR_Y - 5, 191, FLOOR_Y - 1), fill=TRIM)
    d.line((0, FLOOR_Y - 5, 191, FLOOR_Y - 5), fill=WOOD_HI)
    d.line((0, FLOOR_Y - 1, 191, FLOOR_Y - 1), fill=INK)
    for x in range(64, 158, 31):                           # a few faint wallpaper stripes
        d.line((x, 8, x, FLOOR_Y - 6), fill=WALL_HI)

    # Bookshelf (left): frame, four shelves of books in mixed heights, a chess set, a drawer.
    x0, y0, x1, y1 = 4, 12, 56, FLOOR_Y - 2
    box(d, x0, y0, x1, y1, WOOD)
    d.line((x0 + 1, y0 + 1, x1 - 1, y0 + 1), fill=WOOD_HI)
    d.rectangle((x0 + 3, y0 + 4, x1 - 3, y1 - 14), fill=BACK)
    for i, sy in enumerate(range(y0 + 4, y1 - 14, 15)):
        base = sy + 13
        d.rectangle((x0 + 3, base, x1 - 3, base + 1), fill=WOOD)
        x, k = x0 + 4, i * 3
        while x < x1 - 6:
            if (k + i) % 9 == 4:                           # a small chess piece among the books
                d.rectangle((x + 1, base - 4, x + 2, base - 1), fill='#f1e6cf')
                d.rectangle((x, base - 1, x + 3, base - 1), fill='#f1e6cf')
                x += 5; k += 1; continue
            w, h = 2 + k % 2, 8 + (k * 5) % 4
            col = BOOKS[k % len(BOOKS)]
            d.rectangle((x, base - h, x + w - 1, base - 1), fill=col)
            d.line((x, base - h, x, base - 1), fill=GLASS if col in ('#f4d27e', '#e09848') else WALL_HI)
            x += w + (1 if k % 4 == 3 else 0); k += 1
    box(d, x0 + 3, y1 - 12, x1 - 3, y1 - 3, WOOD)          # drawer
    d.rectangle((26, y1 - 8, 33, y1 - 7), fill=WOOD_DK)

    # Window (right): frame, sky panes, cross bars, a sill.
    wx0, wy0, wx1, wy1 = 158, 14, 186, 66
    box(d, wx0, wy0, wx1, wy1, WOOD)
    d.rectangle((wx0 + 3, wy0 + 3, wx1 - 3, wy1 - 3), fill='#9fd3f0')
    d.rectangle((wx0 + 3, wy0 + 3, wx1 - 3, wy0 + 12), fill='#c6e6f7')
    for gx in (wx0 + 5, wx0 + 16):                         # light streaks on the glass
        d.line((gx, wy0 + 6, gx + 4, wy0 + 2 + 4), fill=GLASS_HI)
    d.rectangle(((wx0 + wx1) // 2 - 1, wy0 + 3, (wx0 + wx1) // 2, wy1 - 3), fill=WOOD)
    d.rectangle((wx0 + 3, (wy0 + wy1) // 2 - 1, wx1 - 3, (wy0 + wy1) // 2), fill=WOOD)
    box(d, wx0 - 3, wy1, wx1 + 3, wy1 + 3, WOOD_HI)

    # Hanging lamp (top centre): cord, green shade with a highlight, warm bulb, a little light.
    cx = 96
    d.line((cx, 0, cx, 9), fill=INK)
    d.polygon([(cx - 3, 10), (cx + 3, 10), (cx + 8, 17), (cx - 8, 17)], fill=LAMP, outline=INK)
    d.line((cx - 2, 11, cx - 6, 16), fill=LAMP_HI)
    d.rectangle((cx - 2, 18, cx + 2, 20), fill=BULB, outline=INK)

    # A framed chess-board picture on the wall, right of centre.
    px0, py0 = 118, 32
    box(d, px0, py0, px0 + 22, py0 + 22, TRIM)
    for i in range(4):
        for j in range(4):
            d.rectangle((px0 + 3 + i * 4, py0 + 3 + j * 4, px0 + 6 + i * 4, py0 + 6 + j * 4),
                        fill='#f1e6cf' if (i + j) % 2 else '#3b2a2a')

    # Floor: wooden planks in rows, staggered seams, a highlight on each plank's top edge.
    tones = (WOOD, '#a35f34', WOOD)
    for r, py in enumerate(range(FLOOR_Y, 112, 5)):
        d.rectangle((0, py, 191, py + 4), fill=tones[r % 3])
        d.line((0, py, 191, py), fill=WOOD_HI)
        d.line((0, py + 4, 191, py + 4), fill=WOOD_DK)
        for sx in range((r * 17) % 36, 192, 36):
            d.line((sx, py + 1, sx, py + 3), fill=WOOD_DK)
    d.rectangle((0, FLOOR_Y, 191, FLOOR_Y), fill=INK)

    im.save(SRC)
    print('art/hd/chess-day.png redrawn')


if __name__ == '__main__':
    main()
