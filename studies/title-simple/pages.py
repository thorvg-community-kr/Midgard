# Builds the title study's two pages from its captures: the audit of the title as it was and the gallery of before,
# variants, after and the frame numbers. Run from the repository root: python3 studies/title-simple/pages.py
import html
import json
from pathlib import Path

root = Path('artifacts/refactor/opus-title2')
style = """<style>
:root{--bg:#f4efe6;--ink:#2b2620;--muted:#6b6257;--line:#d9cfbf;--card:#fffaf1}
@media (prefers-color-scheme:dark){:root{--bg:#1b1a20;--ink:#ece4d6;--muted:#a59c8f;--line:#3a3742;--card:#24232b}}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
main{max-width:1500px;margin:0 auto;padding:24px 16px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:32px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
p,li{color:var(--ink)}.muted{color:var(--muted)}
.row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}
figure{margin:0;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px}
figure img{display:block;max-width:100%;height:auto}figcaption{font-size:13px;color:var(--muted);padding-top:4px}
.desk img{width:560px}.tablet img{width:420px}.phone img{width:200px}.sideways img{width:300px}
table{border-collapse:collapse;font-size:14px}td,th{border:1px solid var(--line);padding:4px 8px;text-align:left}
code{font-size:13px}
</style>"""


def fig(path, caption, kind):
    return f'<figure class="{kind}"><a href="{path}"><img src="{path}" alt="{html.escape(caption)}" loading="lazy"></a><figcaption>{html.escape(caption)}</figcaption></figure>'


def shots(folder, states=('fresh', 'kept'), sizes=('desk', 'tablet', 'phone', 'sideways')):
    out = []
    for size in sizes:
        cells = []
        for lang in ('ENG', 'KR'):
            for state in states:
                name = f'{size}-{lang}-{state}.png'
                if (root / folder / name).exists():
                    label = f"{size} · {'English' if lang == 'ENG' else 'Korean'} · {'no save, no best' if state == 'fresh' else 'a game to continue, best kept'}"
                    cells.append(fig(f'{folder}/{name}', label, size))
        if cells:
            out.append('<div class="row">' + ''.join(cells) + '</div>')
    return '\n'.join(out)


def page(title, body):
    return f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>{style}</head><body><main>{body}</main></body></html>'


def controls(folder):
    report = json.loads((root / folder / 'report.json').read_text())
    rows = ''.join(f'<tr><td>{k}</td><td>{" ".join(c["id"] + ("" if c["enabled"] else " (dimmed)") for c in v["controls"])}</td></tr>' for k, v in report.items())
    return f'<table><tr><th>capture</th><th>controls on the title</th></tr>{rows}</table>'


audit = f"""<h1>Title audit</h1><p class="muted">The title of the live game before the change, 2026-12-01: desktop 1440x900, tablet 1024x768 (touch), phone 390x844 upright (touch); English and Korean; fresh and with a game to continue and a best run kept.</p>
<h2>What is on it</h2><ul>
<li><b>Wordmark</b> "MIDGARD" (gold SVG lettering) at the right on a wide screen, high in the middle on a phone.</li>
<li><b>Continue</b>, always there, dimmed when there is nothing to continue.</li>
<li><b>Start New Game</b>, which plays the saga and arrives on the shore.</li>
<li><b>Load Game</b>, dimmed unless a manual save slot exists (the autosave is what Continue loads), so in every capture it stood dimmed.</li>
<li><b>Map Editor</b>, a creator tool.</li>
<li><b>Settings</b> (language, animations, debug mode, guide cards, Invasion, Odin, Experiments).</li>
<li><b>Combat Simulator</b>, a smaller line under the menu: a developer's tool.</li>
<li><b>Best run</b>, one small line "Best 25:03 · 9120 felled" when a best is kept.</li>
<li>Small text: "Click or tap to enable sound" at the foot, the page's own HTML hint (not the title's), shown in English in both languages.</li>
<li>A stray world word "Level 3" with a small chevron stood over the camp: the levels the staged tents and fire give the hidden Odin, frozen there because the title's clock never runs (fixed: the staged scene's events are cleared).</li>
<li>Not on it: no language switch (it is in Settings), no saga replay, no version or credits, no Building Studio (a launch option only), no Character Studio. The code for a "Following ..." caption remained though the still scene names nobody.</li>
<li>The scene: the old shore, not the new land (the title was never laid as Ymir's brow), with the World Tree's bark filling the upper half on every screen.</li>
</ul>
<h2>Controls as captured</h2>{controls('before')}
<h2>Captures</h2>{shots('before', sizes=('desk', 'tablet', 'phone'))}"""
(root / 'audit.html').write_text(page('Title audit', audit))


def lag(name):
    path = root / f'{name}.json'
    return {(r['width'], r['height'], r['dpr']): r for r in json.loads(path.read_text())} if path.exists() else {}


before, after, giant = lag('lag-before'), lag('lag-after'), lag('lag-giant')
rows = ''
for key in before:
    b, a = before[key], after.get(key)
    def cell(r):
        if not r:
            return '<td colspan="5">-</td>'
        return f"<td>{r['js']['mean']:.2f} / {r['js']['p99']:.1f}</td><td>{r['tvg']['mean']:.2f} / {r['tvg']['p99']:.1f}</td><td>{r['interval']['median']:.1f} / {r['interval']['p99']:.1f}</td><td>{r['over33']}</td><td>{r['rebuild']['firstFrame']:.0f}</td>"
    rows += f'<tr><td>{key[0]}x{key[1]} @{key[2]}x</td><td>before (old shore)</td>{cell(b)}</tr><tr><td></td><td>new land, near view</td>{cell(a)}</tr><tr><td></td><td>sleeping giant (shipped)</td>{cell(giant.get(key))}</tr>'
frame_table = f'<table><tr><th>window</th><th></th><th>script ms (mean / p99)</th><th>ThorVG ms (mean / p99)</th><th>frame interval ms (median / p99)</th><th>frames over 33 ms</th><th>first frame after a rebuild, ms</th></tr>{rows}</table>'
probe = ''
for name, caption in [('probe-cost/z085.png', 'the wide composition first tried (zoom 0.85): about 19 ms a frame'),
                      ('probe-near/d12.png', 'zoom 1.2: about 10 ms'), ('probe-near/d14.png', 'zoom 1.4: about 8 ms'),
                      ('probe-near/d18.png', 'zoom 1.8: about 6 ms')]:
    if (root / name).exists():
        probe += fig(name, caption, 'tablet')

gallery = f"""<h1>Title, simplified, on the new land</h1>
<p class="muted">The user, 2026-12-01: "Simplify the title. And make the title anew too, with the new map."</p>
<h2>After: the saga's sleeping giant (for now)</h2><p>The user, 2026-12-02: "For now, quickly change the title to the saga's Ymir giant with his eyes closed + a fire effect... the giant in the middle", then "put in exactly the effect that is in the saga... the scene with the eyes closed + the effect of the hair and beard swaying, exactly as it is." The title's picture is the saga's first scene on its first shot, drawn and moved by the saga's own panel (its fire bank and embers, the sway of his hair and beard, the stars) on the frame clock; no town is built for the title. Upright, a quiet plate stands under the entries where they cross the giant.</p>
{shots('giant')}
<h2>The live new land behind the title (held until trees are cheap)</h2><p>The wordmark over Continue (only with a game to continue), New Game and Settings, and the best run as one small line. Load Game and the Combat Simulator stand side by side first in the title's Settings (the map editor, first moved there too, was removed on 2026-12-02). The world is laid as a new game's is (Ymir's brow).</p>
{shots('after')}
<h2>Settings on the title</h2><div class="row">{''.join(fig(p, c, k) for p, c, k in [('after/desk-settings.png', 'desktop: Load Game and the Combat Simulator first', 'desk'), ('after/tablet-settings.png', 'tablet', 'tablet'), ('after/phone-settings.png', 'phone', 'phone'), ('after/sideways-settings.png', 'phone held sideways', 'sideways')] if (root / p).exists())}</div>
<h2>Before</h2>{shots('before', sizes=('desk', 'tablet', 'phone'))}
<h2>Layout variants (on the first, wide composition)</h2>
<p><b>Column</b> (chosen): the wordmark over the entries on one axis, over the sea or the open meadow at the right on a wide screen, the wordmark high and the entries low upright. <b>Centred</b>: the same column centred on every screen; on a wide screen the wordmark lies over the range's woods and the entries over the busy south coast. <b>Board</b>: the entries on a board; a heavy box that makes the title read as a dialog, and the title theme's transparent surface draws it black.</p>
<div class="row">{''.join(fig(f'variant-{v}/desk-ENG-kept.png', v, 'desk') + fig(f'variant-{v}/phone-ENG-kept.png', v + ', phone', 'phone') for v in ('column', 'centred', 'board'))}</div>
<h2>Compositions and their cost</h2><p>Every tree in view costs the frame (the objects layer is most of it) and the new land has about three times the trees of the old shore, so the wide composition that held the range, the saddle and the World Tree cost several times the old title. The chosen view stays near the camp (zoom about 1.4 on a desktop, 1.2 on a phone): the meadow, the camp, the lake at the left and the coast at the right; the range and the World Tree are out of view. Even a close-up of the camp at zoom 2 costs about twice the old title (4.7 against 2.4 ms in the same harness), since the old title's picture was mostly the branch's bark; meeting the old cost needs the renderer's tree work, not framing.</p><div class="row">{probe}</div>
<h2>Frame numbers</h2><p class="muted">studies/title-still/lag.mjs, the real frame loop for 30 s across the weather spells.</p>{frame_table}"""
(root / 'gallery.html').write_text(page('Title gallery', gallery))
print('written')
