"""Writes artifacts/refactor/opus-skillfix/gallery.html from the captures of bolt.browser.mjs.
   python3 studies/kind-gear/bolt.py"""
import os

root = os.path.join(os.path.dirname(__file__), '..', '..', 'artifacts', 'refactor', 'opus-skillfix')
moments = ['just before the contact', 'the contact', 'a tenth of a second after', 'the scorch']
out = ['''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Thor's Hammer Bolt</title><style>
:root{--bg:#f4eee1;--ink:#2e3329;--sub:#63675a;--line:#d8ccb5}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#1e231f;--ink:#e9e3d3;--sub:#aaa592;--line:#3e463d}}
:root[data-theme="dark"]{--bg:#1e231f;--ink:#e9e3d3;--sub:#aaa592;--line:#3e463d}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
main{max-width:1400px;margin:auto;padding:24px 16px 60px}
h1{font:600 1.9rem Georgia,serif;margin:0 0 6px}h2{font:600 1.3rem Georgia,serif;margin:30px 0 8px;border-top:1px solid var(--line);padding-top:14px}
h3{margin:14px 0 6px;font-size:1rem}.sub{color:var(--sub)}
img{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;display:block}
.strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}figure{margin:0}
figcaption{color:var(--sub);font-size:.8rem}
@media (max-width:700px){.strip{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style></head><body><main>
<h1>Thor's hammer: the bolt</h1>
<p class="sub">Before: one pale shape sized at least 70 screen pixels, 60 world pixels long. After: a thick wedge 24 world pixels long (about two tree children), a dark slate rim round a gilt body and a pale core, held a sixth of a second over its scorch. On the Combat Simulator's field: grass, and its snow field (whose open ground is drawn browned), a third-tier mage alone and inside 160 against 250.</p>''']
for ground in ['grass', 'snow']:
    for crowd in ['alone', 'crowd']:
        for zoom in ['close', 'usual', 'wide']:
            out.append(f'<h2>{ground}, {crowd}, {zoom} zoom</h2>')
            for tag in ['before', 'after']:
                out.append(f'<h3>{tag}</h3><div class="strip">')
                for i, moment in enumerate(moments):
                    f = f'bolt/{tag}-{ground}-{crowd}-{zoom}-{i}.png'
                    out.append(f'<figure><img src="{f}" alt="{tag}, {ground}, {crowd}, {zoom}, {moment}"><figcaption>{moment}</figcaption></figure>')
                out.append('</div>')
out.append('</main></body></html>')
open(os.path.join(root, 'gallery.html'), 'w').write('\n'.join(out))
print('written')
