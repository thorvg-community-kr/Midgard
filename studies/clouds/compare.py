# Builds the cloud study's page: time-lapse GIFs, the mean shade each shape lays against `none`, and index.html.
#   python3 studies/clouds/compare.py <dir>
import sys, os, glob
from PIL import Image, ImageStat

d = sys.argv[1]
shapes = [s for s in ['veil', 'puffs', 'a', 'b', 'c'] if os.path.exists(f'{d}/{s}-desk-cloudy.png')]
names = {'veil': 'Veil: the wide layer only (new default)', 'puffs': "Today's puffs", 'a': 'A: long banks', 'b': 'B: torn cumulus', 'c': 'C: mottled field'}


def mean(path):
    img = Image.open(path).convert('L').crop((0, 130, 1440, 660))
    return ImageStat.Stat(img).mean[0]


rows = []
for kind in ['lapse', 'clearlapse']:
    ref = sorted(glob.glob(f'{d}/none-desk-{kind}-*.png'))
    for s in shapes:
        own = sorted(glob.glob(f'{d}/{s}-desk-{kind}-*.png'))
        if ref and own:
            shade = sum(mean(r) - mean(o) for r, o in zip(ref, own)) / min(len(ref), len(own))
            rows.append(f'{kind} {s}: mean shade {shade:.2f} grey levels')
        frames = [Image.open(p).convert('RGB').resize((720, 450)) for p in own]
        if frames:
            frames[0].save(f'{d}/{s}-desk-{kind}.gif', save_all=True, append_images=frames[1:], duration=120, loop=0)
open(f'{d}/shade.txt', 'w').write('\n'.join(rows) + '\n')
print('\n'.join(rows))

views = [('desk-cloudy.png', 'Cloudy, desktop zoom 2.5'), ('phone-cloudy.png', 'Cloudy, phone widest'),
         ('desk-clear.png', 'Clear, desktop'), ('desk-rain.png', 'Rain, desktop (cloud shadows are off in rain today)'),
         ('desk-lapse.gif', 'Cloudy time-lapse: 1 s of game a frame, 40 s'),
         ('desk-clearlapse.gif', 'Clear time-lapse: 2 s of game a frame')]
html = ['<!doctype html><meta charset=utf-8><title>Cloud shadows</title><style>body{background:#1b1d26;color:#ddd;font:14px sans-serif}'
        'div.row{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}img{width:100%}h2{margin:18px 0 4px}</style>',
        '<h1>Cloud shadow study (2026-12-05)</h1><pre>' + '\n'.join(rows) + '</pre>']
for f, label in views:
    html.append(f'<h2>{label}</h2><div class=row>')
    for s in shapes:
        html.append(f'<figure><figcaption>{names[s]}</figcaption><img src="{s}-{f}"></figure>')
    html.append('</div>')
html.append('<h2>The two kinds in A (committed A, Cloudy, one frame): the wide one is the overcast layer, the ellipses are the cloud objects</h2><img style="max-width:1440px" src="layers.png">')
open(f'{d}/index.html', 'w').write(''.join(html))
