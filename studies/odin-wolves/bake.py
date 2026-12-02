"""Cut Geri and Freki out of Codex's rig fit and write them as hunter-rig parts the renderer reads.

From the repository root: python3 studies/odin-wolves/bake.py [--preview DIR]

The source is Codex's static assembly (`artifacts/art-refactor/vectors/odin-wolves/05-rest-fit.svg`, copied here as
`rest-fit.svg`): every part already registered to the four-legged mannequin of `quadruped-rig.ts` in its rest pose
(world units, +x forward, +y down), with the small offsets of that fit. Each part goes on its bone as the notes ask:
the body cut across the back into `hips` and `chest` with an overlap, ruff and collar on `neck`, head and ears on
`head` (the lower jaw too, closed), the plume on `tail`, and each whole leg on its chain's upper bone.

Simplified for the game (the user, 2026-12-02: "far too much detail... no mouth on the wolf"): the lower jaw is
drawn on the head, closed, its mouth filled with the coat (a bite reads by the lunge); the claws of the near feet are left out, the
near ear is one shaded tone; every outline is blurred along its length so fur tufts round away (`smoothing`, rig units) and
written again with few points (`outline_smoothing.py`).

Two changes from the sheet, after Codex's own critique (they blend at 16 px on snow, Geri sinks in firelight): the
woad collar is larger and a step darker (its light plane takes woad's shade, its shade plane the void's), and under
the body lies a dark edge of the coat's own shade a step darker (`edge`: the renderer mixes the shade toward dusk),
so the outline holds on snow. Inks are palette tones ("wolfPewter.lit"). Re-run after a redraw; nothing in the JSON
is edited by hand.
"""
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from outline_smoothing import oriented, smooth, thin

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/odin-wolves.json"
palette = json.loads((root / "packages/content/assets/midgard-palette.json").read_text())
tones = {"#%02x%02x%02x" % tuple(t[side]): f"{name}.{side}" for name, t in palette.items() for side in ("lit", "shade")}
paper = "#f7e5d7"
# The collar a step darker than the sheet.
darker = {"woad.lit": "woad.shade", "woad.shade": "void.shade"}
collar_size = 1.5


def ink_of(color):
    ink = tones[color.lower()]
    return ink


def outline(d):
    """One closed polyline for a path of M, L, C and Z, each curve cut into short chords."""
    points, at = [], (0, 0)
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?(?:e-?\d+)?", args)]
        if op in "ML":
            for i in range(0, len(v), 2):
                at = (v[i], v[i + 1])
                points.append(at)
        elif op == "C":
            for i in range(0, len(v), 6):
                p0, p1, p2, p3 = at, (v[i], v[i + 1]), (v[i + 2], v[i + 3]), (v[i + 4], v[i + 5])
                for k in range(1, 9):
                    t = k / 8
                    points.append(tuple((1 - t) ** 3 * p0[j] + 3 * (1 - t) ** 2 * t * p1[j] + 3 * (1 - t) * t * t * p2[j] + t ** 3 * p3[j] for j in (0, 1)))
                at = p3
    return points


def clip_plane(points, side):
    out = []
    for i, p in enumerate(points):
        q = points[i - 1]
        sp, sq = side(p), side(q)
        if (sp >= 0) != (sq >= 0):
            t = sq / (sq - sp)
            out.append((q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t))
        if sp >= 0:
            out.append(p)
    return out


def area(points):
    return abs(sum(points[i - 1][0] * p[1] - p[0] * points[i - 1][1] for i, p in enumerate(points))) / 2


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
            cx, cy = (v[1], v[2]) if len(v) > 2 else (0, 0)
            n = mul(mul((1, 0, 0, 1, cx, cy), (math.cos(r), math.sin(r), -math.sin(r), math.cos(r), 0, 0)), (1, 0, 0, 1, -cx, -cy))
        else:
            raise ValueError(op)
        m = mul(m, n)
    return m


def apply(m, p):
    return (m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5])


ns = "{http://www.w3.org/2000/svg}"
sheet = ET.parse(here / "rest-fit.svg").getroot()
groups = {g.get("id"): g for g in sheet.iter(ns + "g") if g.get("id")}

# Bone of each part, in the fit's drawing order; the body's two halves meet across the back at `cut`.
bones = {"ear-far": "head", "leg-hind-far": "leg.hl.1", "leg-fore-far": "leg.fl.1", "tail": "tail", "body": None,
         "leg-hind-near": "leg.hr.1", "leg-fore-near": "leg.fr.1", "ruff": "neck", "head": "head",
         "collar": "neck", "ear-near": "head"}
cut, overlap, tolerance = -2.5, 0.45, 0.035
# How much each part's outline is rounded, and which of its paths stay (by index in the sheet; all if not named): the
# near legs lose their claws, the near ear its pale rim, the collar the thin shadow under its clasp.
smoothing = {"ear-far": 0.12, "leg-hind-far": 0.18, "leg-fore-far": 0.18, "tail": 0.4, "body": 0.35, "leg-hind-near": 0.18,
             "leg-fore-near": 0.18, "ruff": 0.4, "jaw": 0.12, "head": 0.12, "collar": 0.08, "ear-near": 0.12}
kept = {"leg-hind-near": {0}, "leg-fore-near": {0}, "ear-near": {0}, "collar": {0, 1, 2}}


def fills_of(group, part, edit=lambda p: p, keep=None, ink_map=lambda ink: ink, fills=None):
    m = transform(group.get("transform"))
    fills = [] if fills is None else fills
    for index, path in enumerate(group.iter(ns + "path")):
        if path.get("fill", "").lower() == paper or (part in kept and index not in kept[part]):
            continue
        loop = oriented(smooth([edit(apply(m, p)) for p in outline(path.get("d"))], smoothing[part]))
        if keep:
            loop = clip_plane(loop, keep)
        loop = thin(loop, tolerance)
        if len(loop) < 3 or area(loop) < 0.01:
            continue
        ink = ink_map(ink_of(path.get("fill")))
        loop = [[round(x, 3), round(y, 3)] for x, y in loop]
        same = next((f for f in fills if f["ink"] == ink), None) if part == "head" else (fills[-1] if fills and fills[-1]["ink"] == ink else None)
        if same:
            same["loops"].append(loop)
        else:
            fills.append({"ink": ink, "loops": [loop]})
    return fills


def wolf(name):
    pieces = []
    for part, bone in bones.items():
        group = groups[f"{name}-{part}" if part != "tail" else f"{name}-tail-{name}"]
        if part == "body":
            # The dark edge first: the whole body's silhouette in the coat's shade, a little lower and wider.
            box = [apply(transform(group.get("transform")), p) for path in group.iter(ns + "path") for p in outline(path.get("d"))]
            mx = sum(x for x, _ in box) / len(box)
            for half, bone_, keep in (("hips", "hips", lambda p: cut + overlap - p[0]), ("chest", "chest", lambda p: p[0] - (cut - overlap))):
                edge = fills_of(group, part, lambda p: (mx + (p[0] - mx) * 1.04, p[1] + 0.55), keep, lambda ink: ink.split(".")[0] + ".edge")
                pieces.append([bone_, [{"ink": edge[0]["ink"], "loops": [l for f in edge for l in f["loops"]]}]])
            for half, bone_, keep in (("hips", "hips", lambda p: cut + overlap - p[0]), ("chest", "chest", lambda p: p[0] - (cut - overlap))):
                pieces.append([bone_, fills_of(group, part, keep=keep)])
        elif part == "collar":
            box = [apply(transform(group.get("transform")), p) for path in group.iter(ns + "path") for p in outline(path.get("d"))]
            cx = (min(x for x, _ in box) + max(x for x, _ in box)) / 2
            cy = (min(y for _, y in box) + max(y for _, y in box)) / 2
            pieces.append([bone, fills_of(group, part, lambda p: (cx + (p[0] - cx) * collar_size, cy + (p[1] - cy) * collar_size),
                                          ink_map=lambda ink: darker.get(ink, ink))])
        elif part == "head":
            coat = ink_of(next(p for p in group.iter(ns + "path")).get("fill"))
            # The closed jaw is part of the head: its coat merges into the head's, and no mouth is drawn.
            pieces.append([bone, fills_of(group, part, fills=fills_of(groups[f"{name}-jaw"], "jaw", ink_map=lambda ink: coat))])
        elif part == "ear-near":
            # One tone, the coat's shade, in place of the pale rim round a shaded inner ear.
            pieces.append([bone, fills_of(group, part, ink_map=lambda ink: ink.replace(".lit", ".shade"))])
        else:
            pieces.append([bone, fills_of(group, part)])
    # The edge pieces belong under the body: move them just before the first body half.
    edges = [p for p in pieces if p[1] and p[1][0]["ink"].endswith(".edge")]
    rest = [p for p in pieces if p not in edges]
    at = next(i for i, p in enumerate(rest) if p[0] == "hips")
    return rest[:at] + edges + rest[at:]


baked = {"geri": wolf("geri"), "freki": wolf("freki")}
output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
for name, pieces in baked.items():
    print(name, sum(len(l) for _, fills in pieces for f in fills for l in f["loops"]), "points,",
          sum(len(fills) for _, fills in pieces), "fills,", len(pieces), "pieces")

if "--preview" in sys.argv:
    from PIL import Image, ImageDraw
    folder = Path(sys.argv[sys.argv.index("--preview") + 1])
    folder.mkdir(parents=True, exist_ok=True)

    def tone(ink):
        name, side = ink.split(".")
        if side == "edge":
            s, d = palette[name]["shade"], palette["void"]["lit"]
            return tuple(round(a + (b - a) * 0.35) for a, b in zip(s, d))
        return tuple(palette[name][side])
    for ground, color in (("grass", (120, 160, 90)), ("snow", (226, 232, 232))):
        im = Image.new("RGB", (1200, 500), color)
        d = ImageDraw.Draw(im)
        for i, (name, pieces) in enumerate(baked.items()):
            for _, fills in pieces:
                for fill in fills:
                    for loop in fill["loops"]:
                        d.polygon([(300 + 600 * i + x * 22, 440 + y * 22) for x, y in loop], fill=tone(fill["ink"]))
        im.save(folder / f"rest-{ground}.png")
