# Draws the probe's maps: sea, the play area, the giants' halls (retired hollow) and the giants (red).
import json, sys, glob, os
from PIL import Image, ImageDraw
src = sys.argv[1]
files = sorted(glob.glob(os.path.join(src, '*.json')))
S = 3
tiles = []
for f in files:
    d = json.load(open(f)); w, h = d['w'], d['h']
    im = Image.new('RGB', (w * S, h * S + 14), (200, 190, 160)); dr = ImageDraw.Draw(im)
    for i, (wa, ins) in enumerate(zip(d['water'], d['inside'])):
        x, y = i % w, i // w
        c = (60, 30, 50) if wa else (110, 170, 80) if ins else None
        if c: dr.rectangle([x * S, y * S, x * S + S - 1, y * S + S - 1], fill=c)
    for hl in d['halls']:
        x, y = hl['origin']['x'] * S, hl['origin']['y'] * S
        dr.rectangle([x, y, x + 2 * S, y + 2 * S], outline=(255, 255, 255), width=2, fill=None if hl['retired'] else (240, 200, 60))
    for g in d['giants']:
        x, y = g['at'][0] * S, g['at'][1] * S
        dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(230, 30, 30))
    dr.text((4, h * S + 1), os.path.basename(f)[:-5] + f"  giants {len(d['giants'])}", fill=(0, 0, 0))
    tiles.append(im.crop((40 * S, 10 * S, 170 * S, 110 * S + 14)) if False else im)
W = sum(t.width for t in tiles[:3]); H = tiles[0].height * ((len(tiles) + 2) // 3)
out = Image.new('RGB', (W, H), (255, 255, 255))
for k, t in enumerate(tiles): out.paste(t, ((k % 3) * t.width, (k // 3) * t.height))
out.save(os.path.join(src, 'map.png')); print(os.path.join(src, 'map.png'), out.size)
