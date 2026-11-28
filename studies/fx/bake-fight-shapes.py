#!/usr/bin/env python3
"""Cuts the effect shapes of a fight out of Codex's traced sheets (01-unit-attacks.svg, 02-odin-skills.svg) into
packages/native-renderer/src/assets/fight-shapes.json. Run from the repository root; never edit the JSON by hand.

Each shape keeps the trace's own outline as closed cubic loops, in sheet pixels about its anchor, and names the
palette material nearest the trace's ink (`name` for the lit tone, `name.shade` for the shade)."""
import json, re, sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
palette = json.loads((root / 'packages/content/assets/midgard-palette.json').read_text())
# Materials an effect may be painted in: the trace's inks land on these exactly or within a few steps.
allowed = ['glass', 'wild', 'shingle', 'water', 'rimeCrest', 'rime', 'bone', 'linen', 'thatch', 'pine', 'snow']

# The sheets' pale bone is warm pale wood here, not snow.
named = {'#f2e8d2': 'linen'}

def ink(hexa):
    if hexa in named:
        return named[hexa]
    rgb = [int(hexa[i:i + 2], 16) for i in (1, 3, 5)]
    best = None
    for name in allowed:
        for tone in ('lit', 'shade'):
            d = sum((a - b) ** 2 for a, b in zip(rgb, palette[name][tone]))
            if best is None or d < best[0]:
                best = (d, name if tone == 'lit' else name + '.shade')
    return best[1]

def fills(sheet):
    text = (Path(__file__).parent / sheet).read_text()
    out = {}
    for m in re.finditer(r'<path id="fill-(\d+)-s\d+" fill="([^"]+)"[^>]*d="([^"]+)"', text):
        out[int(m.group(1))] = (m.group(2), m.group(3))
    return out

def loops(d, ox, oy):
    """Absolute M/L/C/Z path data as loops of [x0, y0, (c1x, c1y, c2x, c2y, x, y)*]."""
    out, cur = [], None
    for cmd, args in re.findall(r'([MLCZ])([^MLCZ]*)', d):
        n = [float(v) for v in re.findall(r'-?\d+\.?\d*', args)]
        if cmd == 'M':
            cur = [n[0] - ox, n[1] - oy]
            out.append(cur)
            n = n[2:]
            cmd = 'L'
        if cmd == 'L':
            for i in range(0, len(n), 2):
                x0, y0, x, y = cur[-2], cur[-1], n[i] - ox, n[i + 1] - oy
                cur += [x0 + (x - x0) / 3, y0 + (y - y0) / 3, x0 + (x - x0) * 2 / 3, y0 + (y - y0) * 2 / 3, x, y]
        elif cmd == 'C':
            for i in range(0, len(n), 6):
                cur += [n[i] - ox, n[i + 1] - oy, n[i + 2] - ox, n[i + 3] - oy, n[i + 4] - ox, n[i + 5] - oy]
    return [[round(v, 2) for v in loop] for loop in out]

def centre(d):
    n = [float(v) for v in re.findall(r'-?\d+\.?\d*', d)]
    xs, ys = n[0::2], n[1::2]
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2

skills, attacks = fills('02-odin-skills.svg'), fills('01-unit-attacks.svg')
# name: (sheet, fill id, anchor in the key's own pixels; None = the shape's own middle)
cuts = {
    # Gungnir in flight, pointing +x, anchored at the point of its head.
    'spearShaft': (skills, 257, (174, 58.5)),
    'spearHead': (skills, 276, (174, 58.5)),
    'spearHeadShade': (skills, 285, (174, 58.5)),
    # The call's front, opening along +x from Odin's boots.
    'callFront': (skills, 428, (44, 128)),
    'callFrontShade': (skills, 429, (44, 128)),
    # Roots round one enemy's ankles, anchored at its feet; the knuckles that lift the earth first; the last stub.
    'rootDark': (skills, 578, (184, 93)),
    'rootLit': (skills, 584, (184, 93)),
    'knuckleLit': (skills, 553, (138, 105)),
    'knucklePale': (skills, 550, (138, 105)),
    'stubLit': (skills, 631, (165, 92)),
    'stubPale': (skills, 629, (165, 92)),
    # Chips of a blow, each about its own middle: wood off a club or bare timber, bark off a shield or an edge,
    # cold off a point or an arrow, rime off a struck brow, earth under a maul.
    'woodChipA': (attacks, 41, None),
    'woodChipB': (attacks, 42, None),
    'barkChipA': (attacks, 108, None),
    'barkChipB': (attacks, 109, None),
    'coldChipA': (attacks, 181, None),
    'coldChipB': (attacks, 184, None),
    'rimeChipA': (attacks, 295, None),
    'rimeChipB': (attacks, 297, None),
    'earthChipA': (attacks, 252, None),
    'earthChipB': (attacks, 253, None),
    'earthScoop': (attacks, 250, None),
    # The dart in flight, pointing +x.
    'dart': (attacks, 162, None),
}
out = {}
for name, (sheet, fill, anchor) in cuts.items():
    colour, d = sheet[fill]
    ox, oy = anchor or centre(d)
    out[name] = {'ink': ink(colour), 'loops': loops(d, ox, oy)}
target = root / 'packages/native-renderer/src/assets/fight-shapes.json'
target.write_text(json.dumps(out, separators=(',', ':')) + '\n')
print(target, {k: v['ink'] for k, v in out.items()}, file=sys.stderr)
