"""Draws a dumped world's play area as on screen, cropped round it, with what the widest views show with Odin at the
start: desktop 1440x900 (gold), phone portrait 390x844 (white) and landscape 844x390 (cyan), and the World Tree's
reach (its limbs climb up and to the right of where it rises; pink box).

Usage: python3 draw-views.py <dump dir> <out dir> [lift]   (lift: the view's lean up the screen, a share of half the view)
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

colours = [(122, 160, 74), (160, 182, 92), (54, 98, 52), (70, 110, 170), (130, 124, 112), (214, 196, 140),
           (44, 62, 110), (92, 84, 80), (96, 80, 72), (210, 220, 228), (240, 246, 252), (210, 80, 30)]
src, dst = Path(sys.argv[1]), Path(sys.argv[2])
lift = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
dst.mkdir(parents=True, exist_ok=True)
S = 0.25  # image px per world px
views = [('desktop', (880, 550), (240, 190, 70)), ('portrait', (550, 1190), (255, 255, 255)), ('landscape', (1190, 550), (90, 220, 230))]
for f in sorted(src.glob('world-*.json')):
    w = json.loads(f.read_text())
    W, H = w['width'], w['height']
    inside, field = w['inside'], w.get('field', [0] * W * H)
    proj = lambda x, y: ((x - y) * 32, (x + y) * 16)
    camp = w['camp']
    cx, cy = proj(camp['x'], camp['y'])
    half = (1500, 1150)
    img = Image.new('RGB', (int(2 * half[0] * S), int(2 * half[1] * S)), (20, 24, 40))
    d = ImageDraw.Draw(img)
    at = lambda x, y: ((proj(x, y)[0] - cx + half[0]) * S, (proj(x, y)[1] - cy + half[1]) * S)
    for y in range(H):
        for x in range(W):
            px, py = at(x + .5, y + .5)
            if not (-20 < px < img.width + 20 and -20 < py < img.height + 20):
                continue
            i = y * W + x
            t = w['terrain'][i]
            c = colours[t]
            if inside[i] and t in (0, 1, 2, 5):
                c = tuple(int(v * .55 + k * .45) for v, k in zip(c, (90, 205, 95)))
            if field[i] and t not in (3, 6):
                c = tuple(int(v * .6 + k * .4) for v, k in zip(c, (226, 204, 130)))
            d.polygon([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], fill=c)
            if w['trees'][i]:
                d.ellipse([px - 2, py - 5, px + 2, py], fill=(20, 70, 30))
            if w['rock'][i]:
                d.rectangle([px - 2, py - 2, px + 2, py + 2], fill=(235, 235, 235))
    # The rim of play.
    for y in range(H):
        for x in range(W):
            if not inside[y * W + x]:
                continue
            for dx, dy, a, b in ((1, 0, (x + 1, y), (x + 1, y + 1)), (-1, 0, (x, y), (x, y + 1)), (0, 1, (x, y + 1), (x + 1, y + 1)), (0, -1, (x, y), (x + 1, y))):
                nx, ny = x + dx, y + dy
                if not (0 <= nx < W and 0 <= ny < H) or not inside[ny * W + nx]:
                    d.line([at(*a), at(*b)], fill=(255, 255, 255), width=2)
    one = w['entries'][w['way']] if w['way'] >= 0 else None
    if one:
        d.line([at(p['x'], p['y']) for p in w['walkIn']] or [at(one['mouth']['x'], one['mouth']['y'])], fill=(230, 50, 40), width=3)
        for p, r in ((one['gate'], 6), (one['mouth'], 8)):
            gx, gy = at(p['x'], p['y'])
            d.ellipse([gx - r, gy - r, gx + r, gy + r], fill=(230, 50, 40), outline=(0, 0, 0))
    if w.get('foot'):
        fx, fy = at(w['foot']['x'], w['foot']['y'])
        d.ellipse([fx - 7, fy - 7, fx + 7, fy + 7], fill=(240, 130, 200), outline=(0, 0, 0), width=2)
        # The branch: from 400 left to 1500 right of its foot, up past every view; drawn to the crop.
        d.rectangle([fx - 400 * S, fy - 2800 * S, fx + 1500 * S, fy + 200 * S], outline=(240, 130, 200), width=2)
    ox, oy = at(camp['x'], camp['y'])
    d.ellipse([ox - 6, oy - 6, ox + 6, oy + 6], fill=(255, 220, 60), outline=(0, 0, 0), width=2)
    for name, (vw, vh), colour in views:
        mx, my = ox, oy - 32 * S - lift * vh / 2 * S
        d.rectangle([mx - vw / 2 * S, my - vh / 2 * S, mx + vw / 2 * S, my + vh / 2 * S], outline=colour, width=2)
    d.text((8, img.height - 16), f"seed {w['seed']}: gold desktop, white portrait, cyan landscape: the widest view with Odin at the start (yellow). Red: the one way in. Pink: the World Tree.", fill=(240, 240, 240))
    img.save(dst / f"views-{w['seed']}.png")
