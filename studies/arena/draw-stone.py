"""Draws the play area of Ymir's brow on seeds 5, 11 and 42 as on screen, with every quarryable rock (`deposit`) in play
marked white-ringed orange, from `dump.test.ts`'s worlds. Usage: python3 draw-stone.py <dump dir> <out png> <label>"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

dump, out, label = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
pics = []
for seed in (5, 11, 42):
    w = json.loads((dump / f'world-{seed}.json').read_text())
    W, H, camp, inside = w['width'], w['height'], w['camp'], w['inside']
    S, proj = 0.3, (lambda x, y: ((x - y) * 32, (x + y) * 16))
    cx, cy = proj(camp['x'], camp['y'])
    half = (1000, 650)
    img = Image.new('RGB', (int(2 * half[0] * S), int(2 * half[1] * S) + 20), (20, 24, 40))
    d = ImageDraw.Draw(img)
    at = lambda x, y: ((proj(x, y)[0] - cx + half[0]) * S, (proj(x, y)[1] - cy + half[1] - 20) * S)
    count = 0
    for y in range(H):
        for x in range(W):
            i = y * W + x
            t = w['terrain'][i]
            c = (70, 110, 170) if t in (3, 6) else (60, 55, 60) if t in (7, 10) else (130, 125, 110) if t == 4 else (110, 160, 95) if inside[i] else (120, 120, 112)
            if w['trees'][i] and t not in (3, 6, 7):
                c = tuple(int(v * 0.7) for v in c)
            d.polygon([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], fill=c)
    for y in range(H):
        for x in range(W):
            i = y * W + x
            if w['rock'][i] and inside[i]:
                count += 1
                px, py = at(x + .5, y + .5)
                d.ellipse([px - 4, py - 4, px + 4, py + 4], fill=(240, 140, 40), outline=(255, 255, 255))
    ox, oy = at(camp['x'], camp['y'])
    d.ellipse([ox - 4, oy - 4, ox + 4, oy + 4], fill=(255, 255, 255))
    d.text((6, img.height - 16), f"seed {seed} ({label}): {count} rocks in play (orange), start white, grey rock ground", fill=(240, 240, 240))
    pics.append(img)
o = Image.new('RGB', (sum(p.width for p in pics), pics[0].height))
xo = 0
for p in pics:
    o.paste(p, (xo, 0)); xo += p.width
o.save(out)
