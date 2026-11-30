"""Draws the founding shore of dumped worlds as tiles (map x right, map y down) and as on screen.

Usage: python3 draw-shore.py <dump dir> <out dir>
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

colours = [(122, 160, 74), (160, 182, 92), (54, 98, 52), (70, 110, 170), (130, 124, 112), (214, 196, 140),
           (44, 62, 110), (92, 84, 80), (96, 80, 72), (210, 220, 228), (240, 246, 252), (210, 80, 30)]
src, dst = Path(sys.argv[1]), Path(sys.argv[2])
dst.mkdir(parents=True, exist_ok=True)
for f in sorted(src.glob('world-*.json')):
    w = json.loads(f.read_text())
    W, H = w['width'], w['height']
    cx, cy = int(w['camp']['x']), int(w['camp']['y'])
    R, s = 34, 14
    img = Image.new('RGB', ((2 * R + 1) * s, (2 * R + 1) * s + 30), (20, 24, 40))
    d = ImageDraw.Draw(img)
    for ty in range(cy - R, cy + R + 1):
        for tx in range(cx - R, cx + R + 1):
            if not (0 <= tx < W and 0 <= ty < H):
                continue
            i = ty * W + tx
            px, py = (tx - cx + R) * s, (ty - cy + R) * s
            c = colours[w['terrain'][i]]
            life = w['life'][i]
            if life >= 7 and w['terrain'][i] in (0, 1, 2):
                k = .25 if life < 32 else .45 if life < 59 else .65
                c = tuple(int(v * (1 - k) + g * k) for v, g in zip(c, (60, 220, 90)))
            d.rectangle([px, py, px + s - 1, py + s - 1], fill=c)
            if not w['walk'][i]:
                d.line([px, py, px + s - 1, py + s - 1], fill=(0, 0, 0))
            for k in range(w['trees'][i]):
                d.ellipse([px + 2 + 4 * k, py + 2, px + 5 + 4 * k, py + 6], fill=(10, 60, 20))
            if w['rock'][i]:
                d.rectangle([px + 3, py + 7, px + 9, py + 12], fill=(230, 230, 240), outline=(0, 0, 0))
    def mark(p, r, fill, label):
        x, y = (p['x'] - cx + R) * s, (p['y'] - cy + R) * s
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill, outline=(0, 0, 0))
        d.text((x + r + 2, y - 6), label, fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    mark(w['camp'], 6, (255, 220, 80), 'camp')
    if w['foot']:
        mark(w['foot'], 6, (255, 140, 220), 'tree foot')
    if w['mere']:
        mark(w['mere']['center'], 4, (120, 160, 255), 'mere')
    for site in w['sites']:
        mark({'x': site['origin']['x'] + 1, 'y': site['origin']['y'] + 1}, 7, (200, 20, 60), site['name'])
    d.text((6, img.height - 22), f"seed {w['seed']}: tiles (x right, y down); green tint = shoreLife bands .07/.32/.59; slash = not walkable; dots trees; white box rock",
           fill=(255, 255, 255))
    img.save(dst / f"shore-{w['seed']}.png")
