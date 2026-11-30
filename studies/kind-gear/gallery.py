"""Writes artifacts/refactor/opus-kindgear/gallery.html from the captures of gallery.browser.mjs and the play logs.
   python3 studies/kind-gear/gallery.py"""
import glob
import html
import json
import os

root = os.path.join(os.path.dirname(__file__), '..', '..', 'artifacts', 'refactor', 'opus-kindgear')
gallery = os.path.join(root, 'gallery')
index = {'figures': [], 'skills': [], 'crowd': []}
for path in sorted(glob.glob(os.path.join(gallery, 'index-*.json'))):
    part = json.load(open(path))
    for key in index:
        index[key] += part.get(key, [])
names = {
    'charge': 'Piercing charge (spear, tier 2)', 'glide': 'Passing thrust (sword, tier 2)', 'riposte': 'Guard riposte (sword, tier 3)',
    'leap': 'Leaping chop (axe)', 'slam': 'Leaping slam (breaker, tier 2)', 'lift': 'Rising blow (breaker, tier 3)',
    'pin': 'Pinning shot (archer, tier 2)', 'storm': 'Arrow storm (archer, tier 3)', 'runner': 'Fire runner (mage, tier 2)',
    'hammer': "Thor's hammer (mage, tier 3)", 'timber': 'Timber rhythm (worker, tier 2)',
}
out = ['''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kind Gear Gallery</title><style>
:root{--bg:#f4eee1;--ink:#2e3329;--sub:#63675a;--line:#d8ccb5}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#1e231f;--ink:#e9e3d3;--sub:#aaa592;--line:#3e463d}}
:root[data-theme="dark"]{--bg:#1e231f;--ink:#e9e3d3;--sub:#aaa592;--line:#3e463d}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
main{max-width:1400px;margin:auto;padding:24px 16px 60px}
h1{font:600 1.9rem Georgia,serif;margin:0 0 6px}h2{font:600 1.3rem Georgia,serif;margin:34px 0 8px;border-top:1px solid var(--line);padding-top:16px}
h3{margin:18px 0 6px;font-size:1rem}.sub{color:var(--sub)}
img{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;display:block}
.strip{display:flex;gap:6px;overflow-x:auto}.strip figure{margin:0;flex:0 0 auto;max-width:300px}
figcaption{color:var(--sub);font-size:.8rem}.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media (max-width:700px){.pair{grid-template-columns:1fr}}
</style></head><body><main>
<h1>Merged gear, kind clothes and kind skills</h1>
<p class="sub">The experiment <code>kindUpgrades</code>, captured headless in the real app (seed 5). See also <a href="review.html">the review of the Codex session</a>.</p>''']
out.append('<h2>Figures: each kind at tiers 1, 2, 3, in two tree dyes</h2><p class="sub">Rows: worker, warrior (spear, sword, axe by column), archer, mage, breaker. Columns: tiers 1, 2, 3 of a green fir, then of a russet fir. Left: switch off (today). Right: switch on.</p>')
for zoom in ['close', 'usual', 'wide']:
    out.append(f'<h3>{zoom} zoom{" (the crowd cut)" if zoom == "wide" else ""}</h3><div class="pair">')
    for on in [False, True]:
        f = f'gallery/figures-{"on" if on else "off"}-{zoom}.png'
        if os.path.exists(os.path.join(root, f)):
            out.append(f'<figure><img src="{f}" alt="Lineup of tree children, {zoom} zoom, switch {"on" if on else "off"}"><figcaption>{"after" if on else "before"}</figcaption></figure>')
    out.append('</div>')
out.append('<h2>Skills across their life</h2><p class="sub">Each strip: just begun, the wind-up, the contact, a fifth of a second after, the end. Enemies are held still and do not fall, so the scene stays readable.</p>')
for entry in index['skills']:
    out.append(f'<h3>{html.escape(names.get(entry["skill"], entry["skill"]))}, {entry["zoom"]} zoom</h3><div class="strip">')
    for frame in entry['strip']:
        out.append(f'<figure><img src="gallery/{frame["file"]}" alt="{entry["skill"]} at {frame["t"]} s"><figcaption>+{frame["t"]} s</figcaption></figure>')
    out.append('</div>')
if index['crowd']:
    out.append('<h2>In a crowd: 160 tree children (a quarter merged) against 240</h2><p class="sub">Four moments, 0.8 s apart. Left: switch off. Right: switch on.</p>')
    for zoom in ['usual', 'wide']:
        for k in range(4):
            out.append('<div class="pair">')
            for on in [False, True]:
                f = f'gallery/crowd-{"on" if on else "off"}-{zoom}-{k}.png'
                if os.path.exists(os.path.join(root, f)):
                    out.append(f'<figure><img src="{f}" alt="Crowd fight, {zoom} zoom, switch {"on" if on else "off"}"><figcaption>{zoom}, {"after" if on else "before"}, moment {k + 1}</figcaption></figure>')
            out.append('</div>')
out.append('</main></body></html>')
open(os.path.join(root, 'gallery.html'), 'w').write('\n'.join(out))
print('gallery.html', len(index['skills']), 'skill strips')
