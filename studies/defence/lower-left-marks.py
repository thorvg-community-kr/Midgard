"""Marks on the captures of `lower-left.browser.mjs`: on each minute's screen, where the hostile creatures born in that
minute were born (red) and where they first stood in the play area (yellow by the one way, orange by another), every
way's gate (white ring; the one way's filled) and an arrow from the screen's middle toward where they were born.
Usage: python3 lower-left-marks.py <dir> <tag>"""
import json, sys, math
from PIL import Image, ImageDraw
d, tag = sys.argv[1], sys.argv[2]
m = json.load(open(f'{d}/marks-{tag}.json'))
way = m['info']['way']
def screen(p, cam):
    x, y = (p['x'] - p['y']) * 32, (p['x'] + p['y']) * 16
    return ((x - cam['x']) * cam['zoom'] + cam['w'] / 2, (y - cam['y']) * cam['zoom'] + cam['h'] / 2)
def clip(x, y, cam):
    return (min(max(x, 8), cam['w'] - 8), min(max(y, 8), cam['h'] - 8))
summary = []
for minute, shot in enumerate(m['shots'], 1):
    cam = shot['camera']
    im = Image.open(f"{d}/{shot['file']}").convert('RGB')
    dr = ImageDraw.Draw(im)
    mine = [r for r in m['tracks'] if minute - 1 < r['at'] <= minute and r['raider']]
    sx = sy = 0
    for r in mine:
        x, y = screen(r['born'], cam)
        sx += x; sy += y
        x, y = clip(x, y, cam)
        dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(230, 40, 40), outline=(0, 0, 0))
    for r in mine:
        if 'came' not in r: continue
        x, y = clip(*screen(r['came'], cam), cam)
        c = (250, 220, 60) if r['by'] == way else (255, 120, 0)
        dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=c, outline=(0, 0, 0))
    for k, e in enumerate(m['info']['entries']):
        x, y = screen(e['gate'], cam)
        if 0 <= x <= cam['w'] and 0 <= y <= cam['h']:
            dr.ellipse([x - 14, y - 14, x + 14, y + 14], outline=(255, 255, 255), width=4)
            dr.text((x + 16, y - 8), 'the one way' if k == way else f'way {k}', fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    if mine:
        bx, by = sx / len(mine), sy / len(mine)
        cx, cy = cam['w'] / 2, cam['h'] / 2
        ang = math.atan2(by - cy, bx - cx)
        ex, ey = cx + math.cos(ang) * 300, cy + math.sin(ang) * 300
        dr.line([cx, cy, ex, ey], fill=(230, 40, 40), width=6)
        dr.ellipse([ex - 10, ey - 10, ex + 10, ey + 10], fill=(230, 40, 40))
        deg = (math.degrees(ang) + 360) % 360
        side = ('right' if math.cos(ang) > 0.38 else 'left' if math.cos(ang) < -0.38 else '') + (' lower' if math.sin(ang) > 0.38 else ' upper' if math.sin(ang) < -0.38 else '')
        summary.append(f"minute {minute}: {len(mine)} born, their middle {round(bx - cx)} px across and {round(by - cy)} px down from the screen's middle ({side.strip() or 'middle'}); came in by the one way {sum(1 for r in mine if r.get('by') == way)}, by another {sum(1 for r in mine if 'came' in r and r['by'] != way)}")
    dr.text((10, cam['h'] - 26), "red: born this minute (at the screen's edge if beyond it); yellow: first stood in the play area by the one way; orange: by another; arrow: toward where they were born", fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    im.save(f"{d}/{shot['file'].replace('.png', '-marked.png')}")
open(f'{d}/summary-{tag}.txt', 'w').write('\n'.join(summary) + '\n')
print('\n'.join(summary))
