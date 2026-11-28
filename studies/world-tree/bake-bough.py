"""Assemble a great low bough of the World Tree from Codex's traces and write it as data the renderer reads.

From the repository root: python3 studies/world-tree/bake-bough.py [--proof]

The four state traces share one 768 x 512 view, so their parts register. The bare wood comes from `bare.svg`,
the wood that carries the first leaf's stalk and the hanging leaf from `first-leaf.svg`, the eight sprays from
`eight-purified.svg`; the traced rock is not used, since the bough now leaves the trunk (bake-trunk.py). The
traces are cubic already; straight runs are written as cubics too, so the renderer reads one kind of segment.
Wood and leaves are tipped clockwise and foreshortened together. Coordinates are world pixels about a point
beside the heel, y down. `--proof` also writes an SVG of each state beside this script.
"""
import json
import math
import re
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
output = here.parents[1] / "packages/native-renderer/src/assets/world-tree-bough.json"
inks = {
    "#d4c29e": ("bone", "lit"), "#b0947c": ("bone", "shade"),
    "#8e9296": ("stone", "lit"), "#5e6274": ("stone", "shade"),
    "#e2b462": ("gilt", "lit"), "#aa864e": ("gilt", "shade"),
}
anchor = (165, 408)   # beside the heel in the traces: what the renderer sets in the trunk
foot = (112, 398)     # where the heel stands; the timber turns about it
size = 1.36           # world pixels for one trace pixel: the old statue's height against the firs
tilt = math.radians(11)
squeeze = 0.8         # the arm runs away from the eye toward the beach


def segments(d):
    """Sub-paths of M, L, C and Z as [x0, y0, then six numbers a cubic]."""
    loops, at = [], None
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in args.replace(",", " ").split()]
        if op == "M":
            at = (v[0], v[1])
            loops.append([at])
            v = v[2:]
            op = "L"
        if op == "L":
            for i in range(0, len(v), 2):
                to = (v[i], v[i + 1])
                loops[-1] += [tuple(at[j] + (to[j] - at[j]) / 3 for j in (0, 1)),
                              tuple(at[j] + (to[j] - at[j]) * 2 / 3 for j in (0, 1)), to]
                at = to
        elif op == "C":
            for i in range(0, len(v), 6):
                loops[-1] += [(v[i], v[i + 1]), (v[i + 2], v[i + 3]), (v[i + 4], v[i + 5])]
                at = (v[i + 4], v[i + 5])
    return loops


def read(name):
    paths = {}
    for found in re.finditer(r'<path id="fill-(\d+)-s\d+" fill="([^"]*)" d="([^"]*)"', (here / "sources" / name).read_text()):
        paths[int(found[1])] = (inks[found[2]], segments(found[3]))
    return paths


def level(p):
    return ((p[0] - anchor[0]) * size, (p[1] - anchor[1]) * size)


def tipped(p):
    x, y = p[0] - foot[0], p[1] - foot[1]
    x, y = x * math.cos(tilt) - y * math.sin(tilt), x * math.sin(tilt) + y * math.cos(tilt)
    return level((foot[0] + x * squeeze, foot[1] + y))


def piece(paths, numbers, place=tipped):
    out = []
    for number in numbers:
        (material, tone), loops = paths[number]
        out.append({"ink": material, "tone": tone,
                    "loops": [[round(n, 1) for p in loop for n in place(p)] for loop in loops]})
    return out


bare, leaf, eight = read("bare.svg"), read("first-leaf.svg"), read("eight-purified.svg")
# The sprays in the order they are drawn, each with the socket it turns about and its place in the order of
# opening: the four of the half-dressed keyframe first, then the last of the upper rail, then the three below.
sprays = [
    ("heel", (4, 5, 30), (236, 108), 0),
    ("rail", (8, 10, 40), (312, 96), 2),
    ("crest", (7, 12), (412, 106), 4),
    ("reach", (9, 11, 41), (512, 130), 1),
    ("under", (14, 17), (292, 150), 5),
    ("hollow", (13, 16), (376, 150), 6),
    ("tip", (18, 19), (612, 172), 3),
    ("droop", (15, 22, 20, 36), (592, 192), 7),
]
baked = {
    "bare": piece(bare, (1, 2, 5, 6, 7, 9, 10, 11)),
    "living": piece(leaf, (1, 2, 7, 11, 14, 18, 19, 22, 23)),
    "sprays": [{"name": name, "opens": opens, "pivot": [round(n, 1) for n in tipped(pivot)], "paths": piece(eight, numbers)}
               for name, numbers, pivot, opens in sprays],
    # Twigs and the tip's underside, which stand in front of the leaves.
    "front": piece(eight, (24, 33, 34)),
    "pendant": {"pivot": [round(n, 1) for n in tipped((656, 224))],
                "paths": piece(leaf, (21, 5, 6, 8, 9, 10, 12, 13, 17, 15, 16))},
}
output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print({key: len(value) for key, value in baked.items()}, output.stat().st_size, "bytes")

if "--proof" in sys.argv:
    palette = json.loads((here.parents[1] / "packages/content/assets/midgard-palette.json").read_text())

    def colour(path):
        tone = palette[path["ink"]][path["tone"]]
        return tone if isinstance(tone, str) else "#%02x%02x%02x" % tuple(tone[:3])

    def draw(paths):
        out = ""
        for path in paths:
            d = ""
            for loop in path["loops"]:
                d += "M%s %s" % (loop[0], loop[1])
                for i in range(2, len(loop), 6):
                    d += "C" + " ".join(str(n) for n in loop[i:i + 6])
                d += "Z"
            out += '<path fill="%s" d="%s"/>' % (colour(path), d)
        return out

    for name, pendant, count in (("bare", False, 0), ("first-leaf", True, 0), ("four", True, 4), ("eight", True, 8)):
        body = draw(baked["living" if pendant else "bare"])
        for spray in baked["sprays"]:
            if spray["opens"] < count:
                body += draw(spray["paths"])
        body += draw(baked["front"])
        if pendant:
            body += draw(baked["pendant"]["paths"])
        (here / ("proof-" + name + ".svg")).write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-260 -560 1000 660" width="2000" height="1320">'
            '<rect x="-260" y="-560" width="1000" height="660" fill="#863e4e"/>' + body + "</svg>")
