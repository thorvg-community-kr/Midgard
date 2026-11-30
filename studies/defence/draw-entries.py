"""Draws each seed's play area with its entries: gates (orange), mouths (red), lines between, and where raiders of
each entry first stood in play (small dots in the entry's colour).

Usage: python3 draw-entries.py <dump dir> <ways-in json> <out dir>
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

src, ways, dst = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()), Path(sys.argv[3])
dst.mkdir(parents=True, exist_ok=True)
hues = [(230, 60, 60), (60, 120, 230), (230, 170, 30), (170, 60, 200), (40, 180, 160)]
for f in sorted(src.glob('world-*.json')):
    w = json.loads(f.read_text())
    seed, W = w['seed'], w['width']
    cx, cy, R, s = int(w['camp']['x']), int(w['camp']['y']), 40, 12
    img = Image.new('RGB', ((2 * R + 1) * s, (2 * R + 1) * s), (20, 24, 40))
    d = ImageDraw.Draw(img)
    for ty in range(cy - R, cy + R + 1):
        for tx in range(cx - R, cx + R + 1):
            i = ty * W + tx
            px, py = (tx - cx + R) * s, (ty - cy + R) * s
            c = (40, 60, 110) if w['terrain'][i] in (3, 6) else (110, 105, 95) if not w['walk'][i] else (150, 150, 110)
            if w['inside'][i]:
                c = (90, 170, 80) if w['walk'][i] else (60, 100, 60)
            d.rectangle([px, py, px + s - 1, py + s - 1], fill=c)
    for ty in range(cy - R, cy + R + 1):
        for tx in range(cx - R, cx + R + 1):
            i = ty * W + tx
            if w['inside'][i] or not w['walk'][i]:
                continue
            if any(w['inside'][i + o] and w['walk'][i + o] for o in (1, -1, W, -W)):
                px, py = (tx - cx + R) * s, (ty - cy + R) * s
                d.rectangle([px + 3, py + 3, px + s - 4, py + s - 4], fill=(255, 255, 255))
    at = lambda p: ((p['x'] - cx + R) * s, (p['y'] - cy + R) * s)
    for k, e in enumerate(w['entries']):
        hue = hues[k % len(hues)]
        for p in (ways.get(str(seed), {}).get('entries', [{}] * 9)[k].get('crossings') or []):
            x, y = at(p)
            d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=hue)
        g, m = at(e['gate']), at(e['mouth'])
        d.line([g, m], fill=hue, width=2)
        d.ellipse([g[0] - 5, g[1] - 5, g[0] + 5, g[1] + 5], fill=(250, 200, 80), outline=(0, 0, 0))
        d.ellipse([m[0] - 7, m[1] - 7, m[0] + 7, m[1] + 7], fill=hue, outline=(0, 0, 0))
        d.text((m[0] + 9, m[1] - 6), f"{k} w{e['width']} lair {e.get('lair')}", fill=(255, 255, 255))
    if w.get('shore'):
        x, y = at(w['shore'])
        d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 255, 255))
    img.save(dst / f'entries-{seed}.png')
