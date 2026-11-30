"""Writes artifacts/refactor/opus-kindgear/skills-v2/gallery.html: the skills before and after their authored poses
and the reworked effects, on the refined figures.  python3 studies/kind-gear/skills-v2.py"""
import json
import os

root = os.path.join(os.path.dirname(__file__), '..', '..', 'artifacts', 'refactor', 'opus-kindgear', 'skills-v2')
names = {
    'charge': 'Piercing charge (spear)', 'glide': 'Passing thrust (sword)', 'riposte': 'Guard riposte (sword, tier 3)',
    'leap': 'Leaping chop (axe)', 'slam': 'Leaping slam (breaker)', 'lift': 'Rising blow (breaker, tier 3)',
    'pin': 'Pinning shot (archer)', 'storm': 'Arrow storm (archer, tier 3)', 'runner': 'Fire runner (mage)',
    'hammer': "Thor's hammer (mage, tier 3)", 'timber': 'Timber rhythm (worker)',
}
casts = json.load(open(os.path.join(root, 'casts.json')))
out = ['''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Skills on the Refined Figures</title><style>
:root{--bg:#f4eee1;--ink:#2e3329;--sub:#63675a;--line:#d8ccb5}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#1e231f;--ink:#e9e3d3;--sub:#aaa592;--line:#3e463d}}
:root[data-theme="dark"]{--bg:#1e231f;--ink:#e9e3d3;--sub:#aaa592;--line:#3e463d}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
main{max-width:1400px;margin:auto;padding:24px 16px 60px}
h1{font:600 1.9rem Georgia,serif;margin:0 0 6px}h2{font:600 1.3rem Georgia,serif;margin:34px 0 8px;border-top:1px solid var(--line);padding-top:16px}
h3{margin:16px 0 6px;font-size:1rem}.sub{color:var(--sub)}
img{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;display:block}
.strip{display:flex;gap:6px;overflow-x:auto}.strip figure{margin:0;flex:0 0 auto;max-width:260px}
figcaption{color:var(--sub);font-size:.8rem}.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media (max-width:700px){.pair{grid-template-columns:1fr}}
table{border-collapse:collapse;font-size:.9rem;margin:8px 0}th,td{border:1px solid var(--line);padding:4px 8px;text-align:right}th:first-child,td:first-child{text-align:left}
</style></head><body><main>
<h1>Skills on the refined figures</h1>
<p class="sub">Merged tree children's skills (<code>kindUpgrades</code>) with the Codex session's outfits and tier gear, the skill clips authored in the rig, and the reworked effects. Before: the earlier captures (old figures, the skills played on the plain blow clips). After: now.</p>
<h2>The authored skill clips</h2>
<p class="sub">Rows: Piercing charge, Passing thrust, Guard riposte, Leaping chop, Leaping slam, Rising blow, Pinning shot, Arrow storm, Fire runner, Thor's hammer. Seven drawings across each clip, the contact in the fifth. Left: the plain clips they played before. Right: the authored ones.</p>
<div class="pair"><figure><img src="poses-before.png" alt="Skills on the plain clips"><figcaption>before</figcaption></figure><figure><img src="poses-after.png" alt="Skills on the authored clips"><figcaption>after</figcaption></figure></div>
<h2>Casts in ten minutes of scripted play</h2>''']
skills = sorted({k for run in casts.values() for k in run['casts']})
out.append('<table><tr><th>Run</th>' + ''.join(f'<th>{s}</th>' for s in skills) + '<th>struck</th><th>felled</th></tr>')
for label, run in casts.items():
    out.append(f'<tr><td>{label}</td>' + ''.join(f'<td>{run["casts"].get(s, 0)}</td>' for s in skills) + f'<td>{run["struck"]}</td><td>{run["felled"]}</td></tr>')
out.append('</table>')
out.append('<h2>Each skill across its life</h2><p class="sub">Just begun, the wind-up, the contact, a fifth of a second after, the end.</p>')
for skill in names:
    for zoom in ['close', 'usual']:
        for when in ['before', 'after']:
            files = [f'{when}/skill-{skill}-{zoom}-{i}.png' for i in range(5)]
            if not all(os.path.exists(os.path.join(root, f)) for f in files):
                continue
            out.append(f'<h3>{names[skill]}, {zoom} zoom, {when}</h3><div class="strip">')
            out += [f'<figure><img src="{f}" alt="{skill} {when} {i}"><figcaption>{i + 1}</figcaption></figure>' for i, f in enumerate(files)]
            out.append('</div>')
out.append('<h2>In a crowd: 160 against 240</h2>')
for zoom in ['usual', 'wide']:
    for k in range(4):
        out.append('<div class="pair">')
        for when in ['before', 'after']:
            f = f'{when}/crowd-on-{zoom}-{k}.png'
            if os.path.exists(os.path.join(root, f)):
                out.append(f'<figure><img src="{f}" alt="Crowd {zoom} {when} {k}"><figcaption>{zoom}, {when}, moment {k + 1}</figcaption></figure>')
        out.append('</div>')
out.append('</main></body></html>')
open(os.path.join(root, 'gallery.html'), 'w').write('\n'.join(out))
print('written')
