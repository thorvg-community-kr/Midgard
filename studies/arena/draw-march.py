"""Draws where the horde walked in on Ymir's brow, as on screen: the ground (green walkable in play, grey beyond,
dark mountains, blue water), the rim of play (white), the raiders' positions over the first three minutes (red dots,
from `march.ts`), the gate and the mouth of the one way (yellow, orange).

Usage: python3 draw-march.py <dump dir> <march dir> <out png> <label>
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

dump, march, out, label = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]
pics = []
for seed in (5, 11, 42):
    w = json.loads((dump / f'world-{seed}.json').read_text())
    m = json.loads((march / f'march-{seed}.json').read_text())
    W, H, camp, inside, walk = w['width'], w['height'], w['camp'], w['inside'], w['walk']
    S, proj = 0.3, (lambda x, y: ((x - y) * 32, (x + y) * 16))
    cx, cy = proj(camp['x'], camp['y'])
    half = (1000, 900)
    img = Image.new('RGB', (int(2 * half[0] * S), int(2 * half[1] * S) + 34), (20, 24, 40))
    d = ImageDraw.Draw(img)
    at = lambda x, y: ((proj(x, y)[0] - cx + half[0]) * S, (proj(x, y)[1] - cy + half[1] + 200) * S)
    for y in range(H):
        for x in range(W):
            px, py = at(x + .5, y + .5)
            if not (-10 < px < img.width + 10 and -10 < py < img.height + 10):
                continue
            i = y * W + x
            t = w['terrain'][i]
            c = (70, 110, 170) if t in (3, 6) else (60, 55, 60) if t in (7, 10) else (130, 125, 110) if t == 4 else (110, 160, 95) if inside[i] else (120, 120, 112)
            if w['trees'][i] and t not in (3, 6, 7):
                c = tuple(int(v * 0.7) for v in c)
            d.polygon([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], fill=c)
    for y in range(H):
        for x in range(W):
            if not inside[y * W + x]:
                continue
            for dx, dy, a, b in ((1, 0, (x + 1, y), (x + 1, y + 1)), (-1, 0, (x, y), (x, y + 1)), (0, 1, (x, y + 1), (x + 1, y + 1)), (0, -1, (x, y), (x + 1, y))):
                nx, ny = x + dx, y + dy
                if not (0 <= nx < W and 0 <= ny < H) or not inside[ny * W + nx]:
                    d.line([at(*a), at(*b)], fill=(255, 255, 255), width=1)
    for x, y in m['trail']:
        px, py = at(x, y)
        d.point((px, py), fill=(235, 60, 50))
    for p, c in ((m['gate'], (255, 220, 60)), (m['mouth'], (255, 150, 40))):
        px, py = at(p['x'], p['y'])
        d.ellipse([px - 5, py - 5, px + 5, py + 5], fill=c, outline=(0, 0, 0))
    ox, oy = at(camp['x'], camp['y'])
    d.ellipse([ox - 4, oy - 4, ox + 4, oy + 4], fill=(255, 255, 255))
    d.text((6, img.height - 30), f"seed {seed} ({label}): red raiders' steps, 3 min; yellow gate, orange mouth, white start", fill=(240, 240, 240))
    d.text((6, img.height - 16), f"across the gate {m['spread']} tiles; {m['abreastMedian']} at the gate at once; {m['stuckRaiders']} raiders stood stuck, {m['stuckChildren']} tree children", fill=(240, 240, 240))
    pics.append(img)
o = Image.new('RGB', (sum(p.width for p in pics), pics[0].height))
xo = 0
for p in pics:
    o.paste(p, (xo, 0)); xo += p.width
o.save(out)
