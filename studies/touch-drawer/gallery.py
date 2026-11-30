"""Writes artifacts/refactor/opus-touch2/gallery.html from the captures and probes of capture.browser.mjs."""
import html
import json
import os

out = os.path.join(os.path.dirname(__file__), '..', '..', 'artifacts', 'refactor', 'opus-touch2')
data = json.load(open(os.path.join(out, 'captures.json')))
rows = {}
for shot in data['shots']:
    rows.setdefault(shot['name'], []).append(shot)
page = [
    '<!doctype html><meta charset="utf-8"><title>Touch drawer</title>',
    '<style>body{font:14px system-ui;background:#2a2838;color:#eee;margin:16px}h2{margin:24px 0 6px}'
    'figure{display:inline-block;margin:6px;vertical-align:top}img{max-height:420px;border:1px solid #555}'
    'figcaption{font-size:12px;max-width:420px}td,th{padding:2px 8px;text-align:left}</style>',
    "<h1>Odin's drawer on a phone, and Give life held</h1>",
]
for name, shots in rows.items():
    page.append(f'<h2>{html.escape(name)}</h2><p>{html.escape(shots[0]["note"])}</p>')
    for s in shots:
        controls = ', '.join(s['controls']) or 'none'
        page.append(f'<figure><img src="{s["file"]}"><figcaption>{s["width"]}x{s["height"]} {s["locale"]} · controls: {html.escape(controls)}</figcaption></figure>')
for probe in data['probe']:
    if 'errors' in probe:
        page.append(f'<h2>Errors {html.escape(probe["size"])}</h2><pre>{html.escape(chr(10).join(probe["errors"]))}</pre>')
        continue
    page.append(f'<h2>Probe: {probe["kind"]} · {probe["size"]} {html.escape(probe.get("input", ""))}</h2><table>')
    keys = [k for k in probe['cases'][0] if k != 'name'] if probe['cases'] else []
    page.append('<tr><th>case</th>' + ''.join(f'<th>{k}</th>' for k in keys) + '</tr>')
    for case in probe['cases']:
        page.append(f'<tr><td>{html.escape(case["name"])}</td>' + ''.join(f'<td>{case.get(k)}</td>' for k in keys) + '</tr>')
    page.append('</table>')
open(os.path.join(out, 'gallery.html'), 'w').write('\n'.join(page))
