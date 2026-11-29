# /// script
# dependencies = ["pillow"]
# ///
"""Bake the World Tree's twigs and leaves from Codex's crown branch kit (round 4, sheet G) into data the renderer reads.

From the repository root: uv run --script studies/world-tree/bake-wreath.py [--trace]

`--trace` crops each part of `sources/03-crown-branch-tracing-kit.png` into `sources/wreath/` and traces it with
Aurum's vectoriser (fill-only cubics); without it the traces already there are baked. The sheet's inks are
palette materials already; the kit's pale wood (`bone`) is written as the tree's own `bark`. Coordinates are kit
pixels about where a twig's stalk leaves its branch (the middle of its cut, or the top of the first leaf's stalk),
y down. Only the leaves are written: the kit's bare twigs and the traced wood under the leaves are no longer drawn (the
user, 2026-11-29: the small wood "sticks out a little and does not look good"); the renderer draws the stalks as small
limbs along the kit's own (`stalksOf` in world-tree-bough.ts). The limbs themselves are drawn by branch-shape.ts in the
kit's proportions (a face 56 px high, 32 of lit bark over 24 of shade), as one curve rather than joined spans.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
sources = here / "sources/crown"
output = here.parents[1] / "packages/native-renderer/src/assets/world-wreath.json"
vectorize = Path("/home/soon/orca/Build/src/Vector/aurum/tools/vectorize/vectorize.py")
wood = "bark"
inks = {
    "#bcae9c": (wood, "lit"), "#7c6c6e": (wood, "shade"),
    "#78926e": ("moss", "lit"), "#546c62": ("moss", "shade"),
    "#e2b462": ("gilt", "lit"), "#aa864e": ("gilt", "shade"),
}
palette_rgb = {k: tuple(int(k[i:i + 2], 16) for i in (1, 3, 5)) for k in inks}
# Bounds of each part on the 1536 x 1244 sheet, and the colours its trace keeps.
parts = {
    "first-leaf": ((1140, 706, 1331, 859), 4), "spray-green": ((562, 964, 940, 1119), 4), "spray-gold": ((1058, 964, 1437, 1119), 4),
}
margin = 8


def trace():
    from PIL import Image
    sheet = Image.open(here / "sources/03-crown-branch-tracing-kit.png").convert("RGB")
    sources.mkdir(parents=True, exist_ok=True)
    for name, ((x0, y0, x1, y1), colours) in parts.items():
        png = sources / f"{name}.png"
        sheet.crop((x0 - margin, y0 - margin, x1 + 1 + margin, y1 + 1 + margin)).save(png)
        subprocess.run(["uv", "run", "--script", str(vectorize), str(png), "-o", str(sources / f"{name}.svg"),
                        "--colors", str(colours), "--detail", "0.5", "--smooth", "0.6", "--lines", "fill",
                        "--background", "auto"], check=True, stdout=subprocess.DEVNULL)


def segments(d):
    """Sub-paths of M, L, C and Z as lists of points: a start, then three points a cubic."""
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


def ink(colour):
    """The palette ink nearest a traced colour (the trace keeps the sheet's own inks within a step or two)."""
    rgb = tuple(int(colour[i:i + 2], 16) for i in (1, 3, 5))
    best = min(palette_rgb, key=lambda k: sum((a - b) ** 2 for a, b in zip(palette_rgb[k], rgb)))
    return inks[best]


def read(name):
    out = []
    for found in re.finditer(r'<path id="fill-\d+-s\d+" fill="([^"]*)"(?: fill-rule="evenodd")? d="([^"]*)"',
                             (sources / f"{name}.svg").read_text()):
        material, tone = ink(found[1])
        out.append({"ink": material, "tone": tone, "loops": segments(found[2])})
    return out


def points(paths):
    return [p for path in paths for loop in path["loops"] for p in loop]


def place(paths, ox, oy):
    return [{"ink": p["ink"], "tone": p["tone"],
             "loops": [[round(n, 1) for q in loop for n in (q[0] - ox, q[1] - oy)] for loop in p["loops"]]}
            for p in paths]


def is_wood(path):
    return path["ink"] == wood


def specks_out(paths):
    """Drops the trace's specks (a loop a few kit pixels across) that would show as a stray tick by a leaf."""
    out = []
    for path in paths:
        loops = [loop for loop in path["loops"]
                 if max(max(p[0] for p in loop) - min(p[0] for p in loop), max(p[1] for p in loop) - min(p[1] for p in loop)) >= 12]
        if loops:
            out.append({**path, "loops": loops})
    return out


def bake():
    out = {"wood": wood}
    for name in parts:
        paths = read(name)
        stalk = [p for p in paths if is_wood(p)]
        left = min(p[0] for p in points(stalk))
        end = [p[1] for p in points(stalk) if p[0] < left + 4]
        # The socket: the middle of the stalk's cut where it leaves its branch.
        socket = (left, (min(end) + max(end)) / 2)
        # Only the leaves are kept: the wood that carries them is drawn as small limbs (`stalksOf` in world-tree-bough.ts).
        out[name] = {"leaves": place(specks_out([p for p in paths if not is_wood(p)]), *socket)}
    output.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(output, {name: len(part["leaves"]) for name, part in out.items() if isinstance(part, dict)})


if __name__ == "__main__":
    if "--trace" in sys.argv:
        trace()
    bake()
