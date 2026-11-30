# Writes artifacts/refactor/exp-merge/gallery.html from the captures of look/, press/ and play/.
import os, html
import sys
version = sys.argv[1] if len(sys.argv) > 1 else ''
root = os.path.join(os.path.dirname(__file__), '..', '..', 'artifacts', 'refactor', 'exp-merge', version)
sections = [
    ('How a tier reads (160 tree children, a third of each tier; none / size 1.2 and 1.4 / size 1.25 and 1.5, chosen; cmp-* side by side)', 'look'),
    ('Give life by the earlier hold: before, each quarter second of the hold as the tree pales, and the making', 'press'),
    ('Ten-minute runs in the real app with all three experiments on (scripted player and a hand mashing five a second)', 'play'),
]
out = ['<!doctype html><meta charset="utf-8"><title>Merge experiments</title><style>body{font:14px sans-serif;background:#222;color:#eee;margin:16px}figure{display:inline-block;margin:6px;vertical-align:top}img{max-width:460px;max-height:460px;display:block}figcaption{font-size:12px}</style><h1>Merge, random births, mashing</h1>']
for title, folder in sections:
    out.append(f'<h2>{html.escape(title)}</h2>')
    path = os.path.join(root, folder)
    if not os.path.isdir(path): continue
    for name in sorted(os.listdir(path)):
        if name.endswith('.png'):
            out.append(f'<figure><a href="{folder}/{name}"><img src="{folder}/{name}" loading="lazy"></a><figcaption>{html.escape(name)}</figcaption></figure>')
open(os.path.join(root, 'gallery.html'), 'w').write('\n'.join(out))
