"""Lay out the World Tree's trunk from Codex's kit trace and write it as data the renderer reads.

From the repository root: python3 studies/world-tree/bake-trunk.py

One trace pixel is one world pixel: the foot's top cut and the repeatable segment are both 450 px wide, the
segment 900 px high, the boundary of light and shade crossing every cut at 58%. Coordinates are world pixels
about the middle of the old anchorage (`map.giant()`), y down; the foot is set so that its foremost root ends in
the water just short of the founding beach. Of the segment only its folds are written, about its own lower
left corner: the renderer draws the two tones of the trunk as one outline for all its height.
"""
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
output = here.parents[1] / "packages/native-renderer/src/assets/world-tree-trunk.json"
inks = {
    "#d4c29e": ("bone", "lit"), "#b0947c": ("bone", "shade"),
    "#8e9296": ("stone", "lit"), "#5e6274": ("stone", "shade"),
}
width, boundary = 450, 0.58
middle = 430          # the trunk's middle in the trace
cut = 195             # the foot's top cut in the trace
front = 813           # the foremost root's end in the trace
shore = 92            # how far before the anchorage that root ends: the beach begins a little farther


def segments(d):
    """Sub-paths of M, L, C and Z as [x0, y0, then six numbers a cubic]."""
    loops, at = [], None
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in args.replace(",", " ").split()]
        if op == "M":
            at = (v[0], v[1])
            loops.append([at])
            v, op = v[2:], "L"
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


paths = {}
for found in re.finditer(r'<path id="fill-(\d+)-s\d+" fill="([^"]*)" d="([^"]*)"', (here / "sources/05-trunk-kit.svg").read_text()):
    paths[int(found[1])] = (inks[found[2]], segments(found[3]))


def piece(numbers, place):
    out = []
    for number in numbers:
        (material, tone), loops = paths[number]
        out.append({"ink": material, "tone": tone,
                    "loops": [[round(n, 1) for p in loop for n in place(p)] for loop in loops]})
    return out


def standing(p):
    return (p[0] - middle, p[1] - front + shore)


def set_at(heel, to, size=1.0, mirror=False):
    """A loose piece with the trace point `heel` set on `to`, scaled, and mirrored to reach left."""
    return lambda p: (to[0] + (p[0] - heel[0]) * size * (-1 if mirror else 1), to[1] + (p[1] - heel[1]) * size)


baked = {
    "width": width,
    "cut": cut - front + shore,
    "boundary": boundary,
    # The far root goes down behind the trunk on the seaward side, toward the low coast in the west.
    "back": piece((11, 18), set_at((1440, 630), (-250, -150), 1.0, True)),
    "foot": piece((3, 4, 5, 7, 21, 23, 25, 26, 28, 30, 31, 32), standing)
    # The long near root lies out to the east and dives where the beach's sand begins.
    + piece((10, 12, 29), set_at((1420, 130), (200, 20), 0.9)),
    "segment": {
        "height": 900,
        "folds": piece((13, 9, 6), lambda p: (p[0] - 868, p[1] - 945)),
    },
}
output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print({key: (len(value) if isinstance(value, list) else value) for key, value in baked.items() if key != "segment"}, output.stat().st_size, "bytes")
