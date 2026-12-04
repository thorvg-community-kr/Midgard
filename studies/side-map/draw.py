# Draws the maps `map.ts --out=DIR` wrote, as the screen sees them (the isometric slant): python3 draw.py DIR
import json, sys, glob, os
from PIL import Image, ImageDraw
colours = {'w': (60, 70, 110), 'r': (120, 115, 110), 'd': (200, 190, 170), 'm': (90, 80, 80), 't': (40, 90, 50), 'g': (120, 140, 90)}
for path in sorted(glob.glob(os.path.join(sys.argv[1], 'map*.json'))):
    data = json.load(open(path)); rows = data['rows']; h = len(rows); w = len(rows[0]); s = 6
    proj = lambda x, y: ((x - y) * s + h * s + 10, (x + y) * s / 2 + 10)
    img = Image.new('RGB', ((w + h) * s + 20, (w + h) * s // 2 + 20), (20, 20, 30)); d = ImageDraw.Draw(img)
    for y, row in enumerate(rows):
        for x, k in enumerate(row):
            c = colours[k.lower()]
            if k.isupper(): c = tuple(min(255, int(v * 1.35)) for v in c)
            else: c = tuple(int(v * 0.6) for v in c)
            d.polygon([proj(x, y), proj(x + 1, y), proj(x + 1, y + 1), proj(x, y + 1)], fill=c)
    for key, c in (('camp', (255, 255, 255)), ('gate', (255, 60, 60)), ('mouth', (255, 160, 0)), ('shore', (80, 200, 255))):
        if data.get(key):
            px, py = proj(*data[key]); d.ellipse([px - 6, py - 6, px + 6, py + 6], fill=c)
    d.text((10, 10), os.path.basename(path)[:-5] + '  white start, red gate, orange mouth, blue World Tree shore; bright = play area, pale = stone to quarry', fill=(255, 255, 255))
    img.save(path[:-5] + '.png')
