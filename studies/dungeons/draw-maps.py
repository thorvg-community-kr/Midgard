"""Draws dumped worlds as the player sees them (screen x = x - y, screen y = (x + y) / 2), places marked.

Usage: python3 draw-maps.py <dump dir> <out dir> <suffix>
Each dump may carry `places` (the hostile places, in order) to number; others are drawn hollow.
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

colours = [(122, 160, 74), (160, 182, 92), (54, 98, 52), (70, 110, 170), (130, 124, 112), (214, 196, 140),
           (44, 62, 110), (92, 84, 80), (96, 80, 72), (210, 220, 228), (240, 246, 252), (210, 80, 30)]
kinds = ['Cave', 'Crypt', 'Portal', 'Ruin', 'Hall', 'Return']
src, dst, suffix = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
dst.mkdir(parents=True, exist_ok=True)
for f in sorted(src.glob('world-*.json')):
    w = json.loads(f.read_text())
    W, H, s = w['width'], w['height'], 4
    img = Image.new('RGB', ((W + H) * s, (W + H) * s // 2 + 60), (20, 24, 40))
    d = ImageDraw.Draw(img)
    def at(x, y):
        return ((x - y + H) * s, (x + y) * s / 2)
    cold = w.get('cold')
    for y in range(H):
        for x in range(W):
            c = colours[w['terrain'][y * W + x]]
            if cold and cold[y * W + x]:
                c = tuple(int(v * .7 + k * .3) for v, k in zip(c, (120, 200, 255)))
            a, b, cc, dd = at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)
            d.polygon([a, b, cc, dd], fill=c)
    def ring(p, r, fill, outline):
        cx, cy = at(p['x'], p['y'])
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=outline, width=3)
    ring(w['camp'], 7, (255, 220, 80), (0, 0, 0))
    if w['volcano']:
        ring(w['volcano'], 7, (255, 60, 20), (0, 0, 0))
    places = w.get('places')
    for i, site in enumerate(w['sites']):
        p = {'x': site['origin']['x'] + 1, 'y': site['origin']['y'] + 1}
        cx, cy = at(p['x'], p['y'])
        if site['kind'] == 4:
            ring(p, 6, (40, 160, 160), (0, 0, 0))
            label = 'hall'
        elif places is None or i in places:
            ring(p, 9, (200, 20, 60), (255, 255, 255))
            tier = ['first', 'second', 'second', 'last'][places.index(i)] if places else ''
            label = f"{i} {site['name']}" if places is None else f"{tier}: {site['name']}"
        else:
            ring(p, 6, None, (200, 20, 60))
            label = f"({i})"
        d.text((cx + 11, cy - 6), label, fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    d.text((10, img.height - 40), f"seed {w['seed']} {suffix}: yellow camp, orange volcano, red places, teal giant halls, blue tint reachable snow; drawn as on screen",
           fill=(255, 255, 255))
    img.save(dst / f"seed-{w['seed']}-{suffix}.png")
