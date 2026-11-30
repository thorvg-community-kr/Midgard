"""Draws dumped worlds: the whole map as the player sees it and the founding shore in tiles, with the play area
(its rim in white), the field toward the one way in (sand) and the side of the trees, the one way in (red: its mouth,
the walk to its gate), the ways shaping closed (grey: their old gates; magenta: the crag on their rim; white squares:
the rocks of stone set inside), and the shore the creatures march on.

Usage: python3 draw-maps.py <dump dir> <out dir>
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

colours = [(122, 160, 74), (160, 182, 92), (54, 98, 52), (70, 110, 170), (130, 124, 112), (214, 196, 140),
           (44, 62, 110), (92, 84, 80), (96, 80, 72), (210, 220, 228), (240, 246, 252), (210, 80, 30)]
wild = lambda c: tuple(int(v * .62 + k * .38) for v, k in zip(c, (112, 88, 60)))
living = lambda c: tuple(int(v * .5 + k * .5) for v, k in zip(c, (70, 200, 90)))
src, dst = Path(sys.argv[1]), Path(sys.argv[2])
dst.mkdir(parents=True, exist_ok=True)
for f in sorted(src.glob('world-*.json')):
    w = json.loads(f.read_text())
    W, H = w['width'], w['height']
    inside = w['inside']
    field = w.get('field', [0] * len(inside))
    way = w.get('way', -1)
    sand = lambda c: tuple(int(v * .45 + k * .55) for v, k in zip(c, (226, 204, 130)))
    shaping = w.get('shaping') or {'crag': [], 'rocks': [], 'closed': []}
    crag, rocks = set(shaping['crag']), set(shaping['rocks'])
    def tone(i):
        t = w['terrain'][i]
        c = colours[t]
        if t in (0, 1, 2):
            c = living(c) if inside[i] else wild(c)
        if field[i] and t not in (3, 6):
            c = sand(c)
        if i in crag:
            c = (190, 60, 170)
        return c
    # 1. The whole map as on screen.
    s = 4
    img = Image.new('RGB', ((W + H) * s, (W + H) * s // 2 + 44), (20, 24, 40))
    d = ImageDraw.Draw(img)
    at = lambda x, y: ((x - y + H) * s, (x + y) * s / 2)
    for y in range(H):
        for x in range(W):
            d.polygon([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], fill=tone(y * W + x))
    for y in range(H):
        for x in range(W):
            if not inside[y * W + x]:
                continue
            for dx, dy, a, b in ((1, 0, (x + 1, y), (x + 1, y + 1)), (-1, 0, (x, y), (x, y + 1)), (0, 1, (x, y + 1), (x + 1, y + 1)), (0, -1, (x, y), (x + 1, y))):
                nx, ny = x + dx, y + dy
                if not (0 <= nx < W and 0 <= ny < H) or not inside[ny * W + nx]:
                    d.line([at(*a), at(*b)], fill=(255, 255, 255), width=2)
    for y in range(H):
        for x in range(W):
            if inside[y * W + x] and w['trees'][y * W + x]:
                cx, cy = at(x + .5, y + .5)
                d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=(10, 60, 20))
    def dot(p, r, fill, label=''):
        cx, cy = at(p['x'], p['y'])
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=(0, 0, 0), width=2)
        if label:
            d.text((cx + r + 3, cy - 6), label, fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    for i in rocks:
        cx, cy = at(i % W + .5, i // W + .5)
        d.rectangle([cx - 2, cy - 2, cx + 2, cy + 2], fill=(255, 255, 255), outline=(0, 0, 0))
    for g in shaping['closed']:
        dot(g['gate'], 4, (150, 150, 150), "closed")
    for k, e in enumerate(w['entries']):
        if k == way:
            continue
        dot(e['gate'], 4, (150, 150, 150), f"entry {k + 1}: nobody comes by it")
    if way >= 0:
        e, walk = w['entries'][way], w.get('walkIn') or []
        line = [at(e['mouth']['x'], e['mouth']['y'])] + [at(p['x'], p['y']) for p in walk]
        d.line(line, fill=(255, 60, 60), width=3)
        dot(e['mouth'], 6, (255, 60, 60), f"the one way in ({e['width']} wide): its mouth")
        dot(e['gate'], 5, (255, 200, 60), 'gate')
    dot(w['camp'], 5, (255, 220, 80), 'start')
    if w['foot']:
        dot(w['foot'], 6, (255, 140, 220), 'World Tree')
    if w['shore']:
        dot(w['shore'], 4, (255, 255, 255))
    if w['volcano']:
        dot(w['volcano'], 6, (255, 110, 30), 'volcano')
    d.text((10, img.height - 34), f"seed {w['seed']}: the whole map as on screen. White rim: the play area ({w['land']} tiles of ground). Sand: the field toward the one way in, no trees; green: the side of the trees. Red: the one way in, its mouth and the walk to its gate. Grey: closed ways; magenta: their crag; white squares: the stone set inside.",
           fill=(255, 255, 255))
    img.save(dst / f"world-{w['seed']}.png")
    # 2. The founding shore in tiles.
    cx, cy = int(w['camp']['x']), int(w['camp']['y'])
    R, s = 34, 14
    img = Image.new('RGB', ((2 * R + 1) * s, (2 * R + 1) * s + 30), (20, 24, 40))
    d = ImageDraw.Draw(img)
    px = lambda x, y: ((x - cx + R) * s, (y - cy + R) * s)
    for ty in range(cy - R, cy + R + 1):
        for tx in range(cx - R, cx + R + 1):
            if not (0 <= tx < W and 0 <= ty < H):
                continue
            i = ty * W + tx
            x0, y0 = px(tx, ty)
            d.rectangle([x0, y0, x0 + s - 1, y0 + s - 1], fill=tone(i))
            if not w['walk'][i]:
                d.line([x0, y0, x0 + s - 1, y0 + s - 1], fill=(0, 0, 0))
            for k in range(w['trees'][i]):
                d.ellipse([x0 + 2 + 4 * k, y0 + 2, x0 + 5 + 4 * k, y0 + 6], fill=(10, 60, 20))
            if w['rock'][i]:
                d.rectangle([x0 + 3, y0 + 7, x0 + 9, y0 + 12], fill=(230, 230, 240), outline=(0, 0, 0))
    for ty in range(cy - R, cy + R + 1):
        for tx in range(cx - R, cx + R + 1):
            if not (0 <= tx < W and 0 <= ty < H) or not inside[ty * W + tx]:
                continue
            x0, y0 = px(tx, ty)
            for dx, dy, a, b in ((1, 0, (x0 + s, y0), (x0 + s, y0 + s)), (-1, 0, (x0, y0), (x0, y0 + s)), (0, 1, (x0, y0 + s), (x0 + s, y0 + s)), (0, -1, (x0, y0), (x0 + s, y0))):
                nx, ny = tx + dx, ty + dy
                if not (0 <= nx < W and 0 <= ny < H) or not inside[ny * W + nx]:
                    d.line([a, b], fill=(255, 255, 255), width=2)
    def mark(p, r, fill, label=''):
        x, y = px(p['x'], p['y'])
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill, outline=(0, 0, 0))
        if label:
            d.text((x + r + 2, y - 6), label, fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    for g in shaping['closed']:
        mark(g['gate'], 5, (150, 150, 150), "closed")
    for k, e in enumerate(w['entries']):
        if k == way:
            continue
        mark(e['gate'], 5, (150, 150, 150), f"entry {k + 1} (nobody)")
    if way >= 0:
        e, walk = w['entries'][way], w.get('walkIn') or []
        line = [px(e['mouth']['x'], e['mouth']['y'])] + [px(p['x'], p['y']) for p in walk]
        d.line(line, fill=(255, 60, 60), width=3)
        mark(e['mouth'], 7, (255, 60, 60), f"the one way in ({e['width']})")
        mark(e['gate'], 5, (255, 200, 60), 'gate')
    mark(w['camp'], 6, (255, 220, 80), 'start')
    if w['foot']:
        mark(w['foot'], 6, (255, 140, 220), 'World Tree')
    if w['shore']:
        mark(w['shore'], 4, (255, 255, 255), 'shore')
    for site in w['sites']:
        mark({'x': site['origin']['x'] + 1, 'y': site['origin']['y'] + 1}, 5, (120, 120, 120), site['name'] + (' (retired)' if site['retired'] else ''))
    d.text((6, img.height - 22), f"seed {w['seed']}: tiles (x right, y down). White rim: the play area. Slash: cannot be walked. Dots: trees. Boxes: stone. Sand: the field. Red: the one way in. Magenta: crag. Grey: closed.",
           fill=(255, 255, 255))
    img.save(dst / f"shore-{w['seed']}.png")
