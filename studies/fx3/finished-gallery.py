# Life strips and the gallery for artifacts/refactor/opus-fx3/finished-v2: before (v1, kicks along the foot) beside
# after (v2, a dust cloud), for each building, ground and zoom. Run after studies/fx3/capture.browser.mjs.
import os, sys
from PIL import Image, ImageDraw
root = sys.argv[1] if len(sys.argv) > 1 else 'artifacts/refactor/opus-fx3/finished-v2'
kinds, grounds, views = ['tent', 'campfire', 'lumberyard', 'manor'], ['grass', 'snow'], ['close', 'usual']
def strip(side, name):
    d = f'{root}/{side}/{name}'
    frames = list(range(1, 19, 2))
    w, h = 220, 165
    img = Image.new('RGB', (w * len(frames), h + 16), (30, 28, 40))
    dr = ImageDraw.Draw(img)
    for k, f in enumerate(frames):
        p = f'{d}/{f:03d}.png'
        if not os.path.exists(p): break
        img.paste(Image.open(p).crop((200, 70, 760, 490)).resize((w, h)), (k * w, 16))
        dr.text((k * w + 4, 2), f'+{(f - 1) * 4 / 60:.2f} s', fill=(230, 220, 200))
    out = f'{root}/{side}/life-{name}.png'
    img.save(out)
    return out
rows = []
for kind in kinds:
    for g in grounds:
        for v in views:
            name = f'done-{kind}-{g}-{v}'
            for side in ('before', 'after'):
                if os.path.isdir(f'{root}/{side}/{name}'): strip(side, name)
            rows.append((kind, g, v, name))
h = ['<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finished buildings</title>',
     '<style>:root{--bg:#1e1c28;--ink:#e8e0d0;--mute:#a89f90}body{background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif;margin:0;padding:16px;max-width:1600px}h2{font-size:17px;margin:28px 0 4px}p{color:var(--mute);max-width:900px}img{max-width:100%;display:block;border-radius:4px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:700px){.pair{grid-template-columns:1fr}}.l{color:var(--mute);font-size:13px}</style></head><body>',
     '<h1>A building finished, v2</h1><p>The user, 2026-12-01: "The building\'s dust cloud should be bigger and fewer in number, and should cover the building slightly." Left: v1 as merged (small kicks along the foot). Right: v2 (a few big puffs billowing up in front, veiling the lower half, then thinning). Real app, WebGL, seed 5, one picture every four ticks; close is zoom 4.5, usual 2.6.</p>']
for kind, g, v, name in rows:
    h.append(f'<h2>{kind}, {g}, {v}</h2><div class="pair">')
    for side in ('before', 'after'):
        h.append(f'<div><div class="l">{"v1 (before)" if side == "before" else "v2 (after)"}</div><img src="{side}/{name}.webp" alt="{kind} {g} {v} {side}"><img src="{side}/life-{name}.png" alt="{kind} {g} {v} {side} across its life"></div>')
    h.append('</div>')
h.append('</body></html>')
open(f'{root}/gallery.html', 'w').write('\n'.join(h))
print('ok', len(rows))
