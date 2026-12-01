"""Draws where a tent can be staked on Ymir's brow (seed 5), as on screen, from `stake-map.test.ts`: before (the old
reach of seven tiles round Odin at the start refused the rest: orange) and now (green: allowed anywhere on buildable
ground; red: refused by the ground itself, its reason listed).

Usage: python3 draw-stakes.py <dir>
"""
import json, sys
from collections import Counter
from pathlib import Path
from PIL import Image, ImageDraw

d = Path(sys.argv[1])
w = json.loads((d / 'stakes-5.json').read_text())
W, camp = w['width'], w['camp']
S, proj = 0.35, (lambda x, y: ((x - y) * 32, (x + y) * 16))
cx, cy = proj(camp['x'], camp['y'])
half = (900, 600)
reasons = Counter(c['problem'] for c in w['cells'] if not c['ok'])
pics = []
for name in ('before', 'now'):
    img = Image.new('RGB', (int(2 * half[0] * S), int(2 * half[1] * S) + 40), (20, 24, 40))
    g = ImageDraw.Draw(img)
    at = lambda x, y: ((proj(x, y)[0] - cx + half[0]) * S, (proj(x, y)[1] - cy + half[1]) * S)
    for c in w['cells']:
        x, y = c['x'], c['y']
        colour = (90, 190, 100) if c['ok'] else (200, 70, 60)
        if name == 'before' and c['ok'] and c['far']:
            colour = (230, 150, 40)
        g.polygon([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], fill=colour)
    ox, oy = at(camp['x'], camp['y'])
    g.ellipse([ox - 5, oy - 5, ox + 5, oy + 5], fill=(255, 220, 60))
    label = 'before: orange refused as too far from Odin (7 tiles)' if name == 'before' else 'now: green allowed, red refused by the ground'
    g.text((6, img.height - 36), f'{label}; Odin at the start (yellow)', fill=(240, 240, 240))
    g.text((6, img.height - 20), 'red reasons: ' + ', '.join(f'{k or "(none)"} x{v}' for k, v in reasons.most_common(4)), fill=(240, 240, 240))
    pics.append(img)
out = Image.new('RGB', (pics[0].width * 2, pics[0].height))
out.paste(pics[0], (0, 0)); out.paste(pics[1], (pics[0].width, 0))
out.save(d / 'stakes-5.png')
