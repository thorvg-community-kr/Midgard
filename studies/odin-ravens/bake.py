"""Bake Huginn and Muninn from Codex's assembled raven keys into the asset the renderer reads.

From the repository root: python3 studies/odin-ravens/bake.py

The source is Codex's `06-assembled-keys.svg` (copied here as `assembled-keys.svg` from
`artifacts/art-refactor/vectors/odin-ravens/`, used as it is): every key (wings up, mid-downstroke, wings down,
mid-upstroke, glide, bank, landing, ground, hop, perch) places the same parts (body, head, tail, the near and far inner
arm and outer hand, the folded wings, the feet) by an affine matrix of its own about the body's root. The parts' own
outlines are written once, in the plate's pixels, with their cubics as traced; each key keeps one matrix a part, the
key's pitch folded in, scaled so that the glide is `span` pixels across, the body's root at the origin, facing +x and
y down. Inks are palette tones ("woad.lit"). Muninn is the renderer's recolouring (`raven-figure.ts`).

Simplified for the game (the user, 2026-12-02: "far too much detail"): the small sheen on each outer hand is left out
(the eye is the one small mark kept), and every outline is blurred along its length so throat hackles, toes and shallow
feather cuts round away while the fingered wing and the wedge tail stay (`smoothing`, plate pixels), then fitted again
with few cubics (`studies/odin-wolves/outline_smoothing.py`).

    python3 studies/odin-ravens/bake.py [--preview DIR]
"""
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "odin-wolves"))
from outline_smoothing import closed, fit, smooth  # noqa: E402

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/odin-ravens.json"
palette = json.loads((root / "packages/content/assets/midgard-palette.json").read_text())
tones = {"#%02x%02x%02x" % tuple(t[side]): f"{name}.{side}" for name, t in palette.items() for side in ("lit", "shade")}
keys = ["wings-up", "mid-downstroke", "wings-down", "mid-upstroke", "glide", "bank", "landing", "ground", "hop", "perch"]
span = 12.0
# How much each part's outline is rounded (plate pixels), the fit's tolerance, and the fills left out.
smoothing = {"tail": 22, "far-hand": 14, "near-hand": 14, "far-arm": 14, "near-arm": 14, "body": 18, "head": 16,
             "far-foot": 16, "near-foot": 16, "far-folded": 18, "near-folded": 18}
# Notches narrower than this (plate pixels) are filled first: the tail's and the hands' shallow feather cuts.
notches = {"tail": 30, "far-hand": 18, "near-hand": 18, "far-folded": 24, "near-folded": 24}
eye_smoothing, fit_tolerance = 0, 4
dropped = {("far-hand", "woad.lit"), ("near-hand", "woad.lit")}


def mul(m, n):
    a, b, c, d, e, f = m
    a2, b2, c2, d2, e2, f2 = n
    return (a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f)


def transform(text):
    m = (1, 0, 0, 1, 0, 0)
    for op, args in re.findall(r"(\w+)\(([^)]*)\)", text or ""):
        v = [float(n) for n in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", args)]
        if op == "translate":
            n = (1, 0, 0, 1, v[0], v[1] if len(v) > 1 else 0)
        elif op == "scale":
            n = (v[0], 0, 0, v[1] if len(v) > 1 else v[0], 0, 0)
        elif op == "matrix":
            n = tuple(v)
        elif op == "rotate":
            r = math.radians(v[0])
            n = (math.cos(r), math.sin(r), -math.sin(r), math.cos(r), 0, 0)
        m = mul(m, n)
    return m


def commands(d):
    """A path's commands as numbers: 0 x y (move), 1 x y (line), 2 x1 y1 x2 y2 x y (cubic), 3 (close)."""
    out = []
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [round(float(n), 1) for n in re.findall(r"-?\d+(?:\.\d+)?", args)]
        if op == "M":
            out += [0, *v[:2]]
            for i in range(2, len(v), 2):
                out += [1, *v[i:i + 2]]
        elif op == "L":
            for i in range(0, len(v), 2):
                out += [1, *v[i:i + 2]]
        elif op == "C":
            for i in range(0, len(v), 6):
                out += [2, *v[i:i + 6]]
        else:
            out.append(3)
    return out


def polyline(cmds):
    """A path's commands (one closed outline) as dense points."""
    out, at, i = [], (0, 0), 0
    while i < len(cmds):
        op = cmds[i]
        if op in (0, 1):
            at = (cmds[i + 1], cmds[i + 2])
            out.append(at)
            i += 3
        elif op == 2:
            c = cmds[i + 1:i + 7]
            for k in range(1, 11):
                t, u = k / 10, 1 - k / 10
                out.append((u ** 3 * at[0] + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t ** 3 * c[4],
                            u ** 3 * at[1] + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t ** 3 * c[5]))
            at = (c[4], c[5])
            i += 7
        else:
            i += 1
    if len(out) > 1 and math.dist(out[0], out[-1]) < 1e-6:
        out.pop()
    return out


def simplified(cmds, sigma, notch=0):
    """One outline with its narrow notches filled, rounded by `sigma` and fitted again with few cubics."""
    if sigma <= 0:
        return cmds
    loop = polyline(cmds)
    curves = fit(smooth(closed(loop, notch) if notch else loop, sigma), fit_tolerance)
    out = [0, round(curves[0][0][0], 1), round(curves[0][0][1], 1)]
    for c in curves:
        out += [2, *(round(v, 1) for p in c[1:] for v in p)]
    return out + [3]


def polyline_ops(cmds):
    """The anchor points of a path's commands (one per move, line or cubic)."""
    i = 0
    while i < len(cmds):
        op = cmds[i]
        if op != 3:
            yield op
        i += {0: 3, 1: 3, 2: 7, 3: 1}[op]


ns = "{http://www.w3.org/2000/svg}"
sheet = ET.parse(here / "assembled-keys.svg").getroot()
groups = {g.get("id"): g for g in sheet.iter(ns + "g") if g.get("id")}
parts, baked_keys = {}, {}
for key in keys:
    group = groups[key]
    pitch = transform(re.sub(r"translate\([^)]*\)", "", group.get("transform")))
    order, matrices = [], {}
    for child in group.findall(ns + "g"):
        name = child.get("id")[len(key) + 1:]
        if name not in parts:
            fills = []
            for path in child.iter(ns + "path"):
                ink = tones[path.get("fill").lower()]
                if (name, ink) in dropped:
                    continue
                shape = simplified(commands(path.get("d")), eye_smoothing if ink == "gilt.lit" else smoothing[name],
                                   notches.get(name, 0) if ink == "void.shade" else 0)
                if fills and fills[-1]["ink"] == ink:
                    fills[-1]["paths"].append(shape)
                else:
                    fills.append({"ink": ink, "paths": [shape]})
            parts[name] = fills
        order.append(name)
        matrices[name] = mul(pitch, transform(child.get("transform")))
    baked_keys[key] = {"order": order, "m": matrices}

# The glide's width across all its outlines sets the scale.
def extent(key):
    xs = []
    for name, m in baked_keys[key]["m"].items():
        for fill in parts[name]:
            for path in fill["paths"]:
                i = 0
                while i < len(path):
                    op = path[i]
                    n = {0: 2, 1: 2, 2: 6, 3: 0}[op]
                    pts = path[i + 1:i + 1 + n]
                    for j in range(0, n, 2):
                        x, y = pts[j], pts[j + 1]
                        xs.append(m[0] * x + m[2] * y + m[4])
                    i += 1 + n
    return min(xs), max(xs)

lo, hi = extent("glide")
k = span / (hi - lo)
for key in keys:
    baked_keys[key]["m"] = {name: [round(v * k, 6) for v in m] for name, m in baked_keys[key]["m"].items()}
order = ["tail", "far-hand", "far-arm", "far-folded", "far-foot", "near-foot", "body", "near-folded", "near-hand", "near-arm", "head"]
for key in keys:
    assert all(name in order for name in baked_keys[key]["order"]), key
output.write_text(json.dumps({"span": span, "order": order, "parts": parts, "keys": baked_keys}, separators=(",", ":")) + "\n")
anchors = sum(sum(1 for op in polyline_ops(p)) for fills in parts.values() for f in fills for p in f["paths"])
print(len(parts), "parts,", sum(len(f) for f in parts.values()), "fills,", anchors, "anchor points, scale", round(k, 4))

if "--preview" in sys.argv:
    from PIL import Image, ImageDraw
    folder = Path(sys.argv[sys.argv.index("--preview") + 1])
    folder.mkdir(parents=True, exist_ok=True)
    zoom = 24
    im = Image.new("RGB", (5 * 16 * zoom, 2 * 14 * zoom), (226, 232, 232))
    d = ImageDraw.Draw(im)
    for n, key in enumerate(keys):
        ox, oy = (n % 5 * 16 + 8) * zoom, (n // 5 * 14 + 8) * zoom
        for name in order:
            m = baked_keys[key]["m"].get(name)
            if not m:
                continue
            for fill in parts[name]:
                for path in fill["paths"]:
                    pts = [(ox + (m[0] * x + m[2] * y + m[4]) * zoom, oy + (m[1] * x + m[3] * y + m[5]) * zoom) for x, y in polyline(path)]
                    if len(pts) > 2:
                        d.polygon(pts, fill=tuple(palette[fill["ink"].split(".")[0]][fill["ink"].split(".")[1]]))
    im.save(folder / "ravens.png")
