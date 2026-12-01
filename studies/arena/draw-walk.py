"""Draws where Odin's side can walk round the start of a dumped world, as on screen: walkable ground (green), ground
that cannot be walked (dark), water (blue), the rim of play (white), the start (yellow) and the World Tree's foot (pink).

Usage: python3 draw-walk.py <dump dir> <out dir> <name>
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

src, dst, name = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
dst.mkdir(parents=True, exist_ok=True)
pics = []
for f in sorted(src.glob('world-*.json'), key=lambda p: int(p.stem.split('-')[1])):
    w = json.loads(f.read_text())
    W, H, camp, inside, walk = w['width'], w['height'], w['camp'], w['inside'], w['walk']
    S = 0.32
    proj = lambda x, y: ((x - y) * 32, (x + y) * 16)
    cx, cy = proj(camp['x'], camp['y'])
    half = (1000, 700)
    img = Image.new('RGB', (int(2 * half[0] * S), int(2 * half[1] * S) + 18), (20, 24, 40))
    d = ImageDraw.Draw(img)
    at = lambda x, y: ((proj(x, y)[0] - cx + half[0]) * S, (proj(x, y)[1] - cy + half[1]) * S)
    for y in range(H):
        for x in range(W):
            px, py = at(x + .5, y + .5)
            if not (-10 < px < img.width + 10 and -10 < py < img.height + 10):
                continue
            i = y * W + x
            t = w['terrain'][i]
            c = (70, 110, 170) if t in (3, 6) else (90, 190, 100) if walk[i] else (110, 110, 110) if t not in (7, 10) else (60, 55, 60)
            if not inside[i] and walk[i]:
                c = (150, 150, 120)
            d.polygon([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], fill=c)
    for y in range(H):
        for x in range(W):
            if not inside[y * W + x]:
                continue
            for dx, dy, a, b in ((1, 0, (x + 1, y), (x + 1, y + 1)), (-1, 0, (x, y), (x, y + 1)), (0, 1, (x, y + 1), (x + 1, y + 1)), (0, -1, (x, y), (x + 1, y))):
                nx, ny = x + dx, y + dy
                if not (0 <= nx < W and 0 <= ny < H) or not inside[ny * W + nx]:
                    d.line([at(*a), at(*b)], fill=(255, 255, 255), width=2)
    ox, oy = at(camp['x'], camp['y'])
    d.ellipse([ox - 5, oy - 5, ox + 5, oy + 5], fill=(255, 220, 60))
    if w.get('foot'):
        fx, fy = at(w['foot']['x'], w['foot']['y'])
        d.ellipse([fx - 5, fy - 5, fx + 5, fy + 5], fill=(240, 130, 200))
    d.text((6, img.height - 15), f"seed {w['seed']} ({name}): green walkable in play, khaki walkable beyond the rim, grey/dark not walkable, blue water, white rim", fill=(240, 240, 240))
    pics.append(img)
out = Image.new('RGB', (sum(p.width for p in pics), max(p.height for p in pics)))
xoff = 0
for p in pics:
    out.paste(p, (xoff, 0)); xoff += p.width
out.save(dst / f'walk-{name}.png')
