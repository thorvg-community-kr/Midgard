# Writes artifacts/refactor/boss-fx/gallery.html from the capture's two indexes (before and after) and the frame table.
#   python3 studies/boss-fx/gallery.py
import json, html, os
base = 'artifacts/refactor/boss-fx'
before = json.load(open(f'{base}/shots/before/index.json'))
after = json.load(open(f'{base}/shots/after/index.json'))
perf = open(f'{base}/perf/table.md').read() if os.path.exists(f'{base}/perf/table.md') else ''
titles = {
  'fragment-slam-grass': 'Fragment of Ymir: the slam, on grass', 'fragment-slam-snow': 'Fragment of Ymir: the slam, on snow',
  'frost-slam-grass': 'Frost giant lord: the slam and the chill (its step\'s own ground)',
  'fire-slam-grass': 'Fire giant captain: the slam and the burn (its step\'s own ground)',
  'giant-summon-grass': 'Rime giant: the summons, on grass', 'giant-summon-snow': 'Rime giant: the summons, on snow',
  'surtr-line-grass': 'Surtr: the line of marks and its fire', 'crowd-slam': 'A slam in a crowd', 'crowd-fire': 'A fire slam in a crowd',
  'night-slam': 'At night by a campfire: the slam', 'night-fire': 'At night by a campfire: a fire slam',
  'fall-fragment': 'A boss falls: the Fragment', 'fall-surtr': 'A boss falls: Surtr',
}
def strip(rows, name, zoom):
    cells = [r for r in rows if r['name'] == name and r['zoom'] == zoom]
    return ''.join(f'<figure><img loading="lazy" src="shots/{"%s"}/{html.escape(r["file"])}"><figcaption>+{r["offset"]:.2f} s</figcaption></figure>' for r in cells)
names = []
for r in after:
    if r['name'] not in names: names.append(r['name'])
out = ['''<!doctype html><html><head><meta charset="utf-8"><title>Boss effects</title><style>
body{font:14px/1.45 system-ui,sans-serif;margin:16px;background:#f4f1ea;color:#222}h2{margin:28px 0 6px}
.row{display:flex;gap:4px;overflow-x:auto}figure{margin:0}img{height:200px;display:block}figcaption{font-size:11px;color:#666}
.tag{font-weight:600;margin:8px 0 2px}pre{background:#fff;padding:8px;overflow-x:auto}
</style></head><body><h1>Boss effects: before and after</h1>
<p>The user, 2026-12-01: "Polish the bosses' skill effects. Right now they are a little odd: they feel too much like vectors... Is a stroke outline really needed on an effect?"
Before: an even translucent circle with a thin rim ring and straight teeth, and rocks over darker copies of themselves. After: no strokes or rings; a two-tone stain with a soft feather whose lit tone spreads to the edge on the blow, cracks as filled wedges, chunks, a low dust wave, and fire, rime and ash by the boss's family. Times are from the start of the wind-up (the blow lands at 1.60 s; Surtr's line at 1.40 s).</p>''']
if perf: out.append('<h2>Frame (160 against 240 and a boss slamming beside Odin)</h2><pre>' + html.escape(perf) + '</pre>')
for name in names:
    out.append(f'<h2>{html.escape(titles.get(name, name))}</h2>')
    for zoom in ('usual', 'close'):
        for tag, rows in (('before', before), ('after', after)):
            cells = strip(rows, name, zoom).replace('shots/%s/', f'shots/{tag}/')
            if cells: out.append(f'<div class="tag">{tag}, {zoom} zoom</div><div class="row">{cells}</div>')
out.append('</body></html>')
open(f'{base}/gallery.html', 'w').write('\n'.join(out))
print('written')
