"""Builds artifacts/refactor/opus-ui/gallery.html: every capture of capture.browser.mjs, before and after, side by side.

  python3 studies/ui-windows/gallery.py
"""
import html
import json
import os

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'artifacts', 'refactor', 'opus-ui')


def rows(phase):
    out = {}
    folder = os.path.join(ROOT, phase)
    for name in sorted(os.listdir(folder)):
        if name.startswith('rows') and name.endswith('.json'):
            for row in json.load(open(os.path.join(folder, name))):
                if row.get('file'):
                    out[row['file']] = row
    return out


before, after = rows('before'), rows('after')
files = sorted(set(before) | set(after), key=lambda f: (f.split('-')[0], f.split('-')[1], f))
groups = {}
for f in files:
    row = after.get(f) or before.get(f)
    groups.setdefault(f"{row['width']}x{row['height']} · {row['locale']}", []).append(f)


def figure(phase, f, table):
    if f not in table:
        return '<div class="none">not captured</div>'
    row = table[f]
    wins = ', '.join(f"{w['id']} {round(w['x'])},{round(w['y'])} {round(w['w'])}×{round(w['h'])}" for w in row.get('windows', []))
    return (f'<a href="{phase}/{html.escape(f)}"><img loading="lazy" src="{phase}/{html.escape(f)}"></a>'
            f'<div class="meta">{html.escape(wins or "no window")}</div>')


parts = []
for title, fs in groups.items():
    parts.append(f'<h2>{html.escape(title)}</h2>')
    for f in fs:
        row = after.get(f) or before.get(f)
        parts.append(f'<section><h3>{html.escape(row["name"])} — {html.escape(row.get("note", ""))}</h3><div class="pair">'
                     f'<figure><figcaption>Before</figcaption>{figure("before", f, before)}</figure>'
                     f'<figure><figcaption>After</figcaption>{figure("after", f, after)}</figure></div></section>')

page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Windows Gallery</title>
<style>
:root {{ --bg:#f4f1ea; --ink:#2a2733; --muted:#6b6676; --card:#fffdf8; --line:#ddd6c8; }}
@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{ --bg:#1d1b24; --ink:#ece8df; --muted:#a19cab; --card:#27242f; --line:#3a3644; }} }}
:root[data-theme="dark"] {{ --bg:#1d1b24; --ink:#ece8df; --muted:#a19cab; --card:#27242f; --line:#3a3644; }}
body {{ margin:0; padding:16px; background:var(--bg); color:var(--ink); font:15px/1.45 system-ui, sans-serif; }}
h1 {{ font-size:22px; margin:4px 0 8px; }} h2 {{ margin:32px 0 8px; border-bottom:1px solid var(--line); padding-bottom:4px; }}
h3 {{ font-size:14px; font-weight:600; margin:18px 0 6px; color:var(--muted); }}
.pair {{ display:grid; grid-template-columns:1fr 1fr; gap:12px; }}
@media (max-width:700px) {{ .pair {{ grid-template-columns:1fr; }} }}
figure {{ margin:0; background:var(--card); border:1px solid var(--line); border-radius:6px; padding:8px; }}
figcaption {{ font-weight:600; font-size:13px; margin-bottom:6px; }}
img {{ width:100%; height:auto; display:block; max-height:640px; object-fit:contain; }}
.meta, .none {{ font-size:12px; color:var(--muted); margin-top:4px; word-break:break-word; }}
</style></head><body>
<h1>Windows, before and after</h1>
<p>Every window of a game in every state, desktop 1440×900 with a mouse, phone 390×844 and 844×390 by touch, English and
Korean (<code>studies/ui-windows/capture.browser.mjs</code>). Under each picture: the windows' controls on screen.
A phone held sideways (844×390) now shows only the card asking to turn it upright, so its other states have no after picture. “Opening” is five frames after the press with the arc shown: before, an empty board grows out of Odin's Act.</p>
{''.join(parts)}
</body></html>"""
open(os.path.join(ROOT, 'gallery.html'), 'w').write(page)
print(f'{len(files)} captures in the gallery')
