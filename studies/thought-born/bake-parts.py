"""Cut the creatures of sheet 06 out of its trace and write them as parts the renderer reads.

From the repository root: python3 studies/thought-born/bake-parts.py

Each creature's traced fills are kept as they are (body mass in void, brow in rime, top plane and blade in
rimeCrest, the cleft as its own dark fill). What bends on the skeleton (legs, arms, fingers) is cut off the dark
mass along straight lines; the game draws those as limbs. Coordinates are written facing right, y up negative,
in units of the creature's own height, about an anchor on its foot line.
"""
import json
import math
import re
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(here.parent / "asset-budget"))
from closed_contours import compact_contour

source = here / "06-brow-family-scale.svg"
output = here.parents[1] / "packages/native-renderer/src/assets/thought-born.json"
inks = {"#26283d": "void", "#d8ddd4": "rime", "#91b2d0": "rimeCrest"}
foot = 798


def outline(d):
    """One closed polyline for a path of M, L, C and Z, each curve cut into short chords."""
    points, at = [], (0, 0)
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in args.split()]
        if op in "ML":
            at = (v[0], v[1])
            points.append(at)
        elif op == "C":
            for i in range(0, len(v), 6):
                p0, p1, p2, p3 = at, (v[i], v[i + 1]), (v[i + 2], v[i + 3]), (v[i + 4], v[i + 5])
                for k in range(1, 9):
                    t = k / 8
                    points.append(tuple(
                        (1 - t) ** 3 * p0[j] + 3 * (1 - t) ** 2 * t * p1[j] + 3 * (1 - t) * t * t * p2[j] + t ** 3 * p3[j]
                        for j in (0, 1)))
                at = p3
    return points


def thin(points, tolerance):
    """Ramer-Douglas-Peucker on a closed outline."""
    def run(a, b):
        if b <= a + 1:
            return []
        (ax, ay), (bx, by) = points[a], points[b]
        span = math.hypot(bx - ax, by - ay) or 1e-9
        far, worst = a, 0
        for i in range(a + 1, b):
            gap = abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / span
            if gap > worst:
                far, worst = i, gap
        return run(a, far) + [far] + run(far, b) if worst > tolerance else []
    if len(points) < 4:
        return points
    half = max(range(len(points)), key=lambda i: math.dist(points[0], points[i]))
    keep = [0] + run(0, half) + [half] + run(half, len(points) - 1) + [len(points) - 1]
    return [points[i] for i in keep]


def clip(points, box):
    """Sutherland-Hodgman against an axis box (left, top, right, bottom); None leaves a side open."""
    sides = [(0, box[0], 1), (1, box[1], 1), (0, box[2], -1), (1, box[3], -1)]
    for axis, limit, sign in sides:
        if limit is None or not points:
            continue
        inside = lambda p: (p[axis] - limit) * sign >= 0
        out = []
        for i, p in enumerate(points):
            q = points[i - 1]
            if inside(p) != inside(q):
                t = (limit - q[axis]) / (p[axis] - q[axis])
                out.append((q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t))
            if inside(p):
                out.append(p)
        points = out
    return points


# For each creature: the x of its anchor, the top of its art, and its parts as
# name: (path number in the trace, clip box, list of boxes, or None). Several parts may cut the same path.
creatures = {
    "swarm": (215, 704, {
        "body": (14, (None, None, None, 772)), "brow": (21, None), "rime": (27, None)}),
    "warrior": (395, 602, {
        "body": (7, (352, None, 442, 748)), "bib": (22, None), "ribs": ((30, 31), None),
        "brow": (19, None), "rime": (26, None)}),
    "hunter": (598, 684, {
        "rear": (6, (622, None, None, 752)), "front": (6, (538, None, 640, 752)), "head": (6, (None, None, 562, 752)),
        "brow": (16, None), "cleft": (29, None), "rimeRear": (17, (622, None, None, None)), "rimeFront": (17, (None, None, 622, None))}),
    "brute": (890, 514, {
        "body": (3, (790, None, 1000, 690)), "brow": (11, None), "cleft": (25, None), "rime": (12, None)}),
    "giant": (1190, 253, {
        "body": (1, [(1127, None, 1262, 588), (None, None, None, 440)]), "brow": (9, None), "cleft": (24, None), "mantle": (10, None)}),
    "guardian": (1540, 243, {
        "mass": (2, (None, None, None, 705)), "face": (4, None), "beard": (5, None), "rime": (8, None),
        "marks": ((20, 18, 28), None)}),
}
# The warrior's blade is written about its grip, turned to lie along the hand's own axis (0.6, -0.8).
blade = {"path": 15, "grip": (350, 722), "tip": (258, 672)}

paths = {}
for found in re.finditer(r'<path id="fill-(\d+)-s\d+" fill="([^"]*)" d="([^"]*)"', source.read_text()):
    paths[int(found[1])] = (inks.get(found[2]), outline(found[3]))

baked = {}
for name, (anchor, top, parts) in creatures.items():
    height = foot - top
    entry = {}
    for part, (numbers, box) in parts.items():
        loops = []
        for number in numbers if isinstance(numbers, tuple) else (numbers,):
            ink, points = paths[number]
            for cut in box if isinstance(box, list) else [box]:
                kept = thin(clip(points, cut) if cut else points, height * 0.003)
                if len(kept) >= 3:
                    loops.append([[round((anchor - x) / height, 4), round((y - foot) / height, 4)] for x, y in kept])
        entry[part] = {"ink": ink, "loops": loops}
    baked[name] = entry

ink, points = paths[blade["path"]]
gx, gy = blade["grip"]
# Mirrored to face right, then turned from its drawn slope onto the hand's axis.
drawn = math.atan2(blade["tip"][1] - gy, gx - blade["tip"][0])
turn = math.atan2(-0.8, 0.6) - drawn
height = foot - creatures["warrior"][1]
loop = []
for x, y in thin(points, height * 0.003):
    u, v = (gx - x) / height, (y - gy) / height
    loop.append([round(u * math.cos(turn) - v * math.sin(turn), 4), round(u * math.sin(turn) + v * math.cos(turn), 4)])
baked["warrior"]["blade"] = {"ink": ink, "loops": [loop]}

for parts in baked.values():
    for fill in parts.values():
        fill["loops"] = [compact_contour(loop) for loop in fill["loops"]]

output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print({name: {part: sum(len(l) for l in piece["loops"]) for part, piece in entry.items()} for name, entry in baked.items()})
