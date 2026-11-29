# /// script
# dependencies = ["shapely"]
# ///
"""Bake the intact sheet-01 cast, portrait variants, carried gear and loss puff.
The matching action exposures and intermediate drawings are built by bake-cels.py.
Regenerate this palette-checked art from the repository root with uv run --script studies/sprouts/bake.py.
"""
import json
import math
import re
import xml.etree.ElementTree as ET
from lineup import bake_lineup, code_of, colors
from shapely.geometry import Polygon, box
from shapely.ops import unary_union
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/sprouts.json"
rig = json.loads((here / "pawnfolk-rig.json").read_text())
sheet = (here / "pawnfolk-parts.svg").read_text()
palette = json.loads((root / "packages/content/assets/midgard-palette.json").read_text())

# Codex's spot inks, as the materials of the palette that carry them (added at the palette's end, exactly).
hexes = {
    "folkSkinFair": rig["skin"]["fair"], "folkSkinHoney": rig["skin"]["honey"], "folkSkinCopper": rig["skin"]["copper"],
    "folkSkinDeep": rig["skin"]["deepBrown"], "folkHairChestnut": rig["hair"]["chestnut"], "folkHairFlax": rig["hair"]["flax"],
    "folkHairDeep": rig["hair"]["deep"], "folkHairSilver": rig["hair"]["silver"], "folkGreen": rig["treeCloth"]["greenFir"],
    "folkRusset": rig["treeCloth"]["russetFir"], "folkOat": rig["treeCloth"]["snowTree"], "folkAsh": rig["treeCloth"]["deadSnag"],
    "folkSlate": ["#758094", "#414453"], "folkLeather": ["#96543e", "#503632"], "folkWood": rig["makes"]["wood"],
    "folkStone": rig["makes"]["stone"], "folkIron": rig["makes"]["iron"], "folkBoot": ["#763e36", "#503632"],
}
rgb = lambda h: [int(h[i:i + 2], 16) for i in (1, 3, 5)]
for material, (lit, shade) in hexes.items():
    if palette.get(material) != {"lit": rgb(lit), "shade": rgb(shade)}:
        raise SystemExit(f"the palette's {material} is not Codex's {lit} {shade}")
ink_hex = {i["hex"]: int(n) for n, i in rig["sourceInkIndex"].items()}
# The roles a person fills, and the fixed ones as their materials. Wood is the haft's own pair, chosen by its inks.
person_roles = {"skin", "hair", "cloth", "working"}
# The people of sheets 01 to 03 wear leather leggings and dark boots under the hem, not the kit's slate trousers.
fixed = {"trousers": "folkLeather", "leather": "folkLeather", "linen": "folkOat", "settlement": "folkRusset"}
by_pair = {(3, 4): "folkLeather", (13, 3): "folkWood", (10, 11): "folkAsh"}


def ink_of(part, path_id):
    role, tone = rig["parts"][part]["inkRole"][path_id].split(".")
    pairs = rig["parts"][part]["sourceInkPairs"]
    if (part == "cap" and role == "leather") or (part == "mail" and role == "working"):
        # The cap and the body armour take the make's working pair; their wooden make is plain leather (the engine's
        # wooden armour is leather and hide), never the honey of a wooden haft.
        return "cap" + (".shade" if tone == "shade" else "")
    if role in person_roles:
        return ("work" if role == "working" else role) + (".shade" if tone == "shade" else "")
    if role == "eye":
        return "folkSlate.shade"
    if role == "binding":
        return "folkLeather.shade"
    if part == "boot" and role == "leather":
        return "folkBoot" + (".shade" if tone == "shade" else "")
    material = fixed.get(role) or by_pair[tuple(pairs[role])]
    return material + (".shade" if tone == "shade" else "")


def parse(d):
    """SVG path data with absolute M, L, C, Z to contours: a start, then line ends or cubic triples."""
    contours = []
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", args)]
        if op == "M":
            contours.append([v[:2]])
        elif op in "LC":
            step = 2 if op == "L" else 6
            for i in range(0, len(v), step):
                contours[-1].append(v[i:i + step])
    return contours


groups = {}
for g in re.finditer(r'<g id="([^"]+)" transform="translate\(([-\d.]+) ([-\d.]+)\)">(.*?)</g>', sheet, re.S):
    groups[g[1]] = ((float(g[2]), float(g[3])),
                    [(p[1], parse(p[2])) for p in re.finditer(r'<path id="([^"]+)"[^>]*? d="([^"]*)"', g[4])])


def polyline(contour):
    points, at = [tuple(contour[0])], tuple(contour[0])
    for p in contour[1:]:
        if len(p) == 2:
            points.append(tuple(p))
        else:
            for k in range(1, 9):
                s = k / 8
                points.append(tuple((1 - s) ** 3 * at[j] + 3 * (1 - s) ** 2 * s * p[j] + 3 * (1 - s) * s * s * p[2 + j]
                                    + s ** 3 * p[4 + j] for j in (0, 1)))
        at = tuple(p[-2:])
    if len(points) > 1 and math.dist(points[0], points[-1]) < 0.02:
        points.pop()
    return points


def area(points):
    return sum(points[i][0] * points[(i + 1) % len(points)][1] - points[(i + 1) % len(points)][0] * points[i][1]
               for i in range(len(points))) / 2


def inside(point, points):
    x, y = point
    hit = False
    for i in range(len(points)):
        (ax, ay), (bx, by) = points[i], points[(i + 1) % len(points)]
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            hit = not hit
    return hit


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
    half = max(range(len(points)), key=lambda i: math.dist(points[0], points[i]))
    keep = [0] + run(0, half) + [half] + run(half, len(points) - 1) + [len(points) - 1]
    return [points[i] for i in keep]


def clip(points, a, b):
    """The part of a closed outline on the left of the line a -> b (Sutherland-Hodgman)."""
    side = lambda p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    out = []
    for i in range(len(points)):
        p, q = points[i], points[(i + 1) % len(points)]
        sp, sq = side(p), side(q)
        if sp <= 0:
            out.append(p)
        if (sp < 0) != (sq < 0):
            t = sp / (sp - sq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


# ThorVG flattens a curve again whenever its shape moves, so outlines go to the renderer already cut into chords:
# `fine` holds at the nearest zoom (a chord strays a fifth of a pixel at 137 px tall), `middle` from 22 px and
# `coarse` at the usual zoom, where a person is sixteen pixels and a design unit a sixth of a pixel; `crowd` strays
# under half a pixel there, for the many.
tolerances = {"fine": 0.14, "middle": 0.45, "coarse": 1.1, "crowd": 3.0}
# A crowd's silhouette strays this far (design units, a little under half a pixel at the usual zoom).
crowd_grain = 2.6
# Specks the vectoriser left (under about two sheet pixels square) are not art.
crumb = 0.6


def transform(m, x, y):
    a, b, c, d, e, f = m
    return a * x + c * y + e, b * x + d * y + f


def bearing(a, b):
    """The bearing of a -> b from straight down, positive toward the way the figure faces."""
    return math.atan2(b[0] - a[0], b[1] - a[1])


def turn(points, about, angle):
    """Points written about `about`, turned by `angle` (radians, clockwise on screen)."""
    c, s = math.cos(angle), math.sin(angle)
    return [(c * (x - about[0]) - s * (y - about[1]), s * (x - about[0]) + c * (y - about[1])) for x, y in points]


def bounds(rings):
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def overlap(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def piece(ink, lines, solid=False):
    """
    Several pieces share one fill and a fill is wound, not even-odd: every outer outline runs one way and a hole
    in its own path the other, so two overlapping pieces of one fill never cancel.
    """
    lines = [l for l in lines if len(l) >= 3 and abs(area(l)) > 0.05]
    wound = []
    for i, points in enumerate(lines):
        hole = sum(inside(points[0], other) for j, other in enumerate(lines) if j != i) % 2 == 1
        if hole and solid:
            continue
        if (area(points) < 0) != hole:
            points = points[::-1]
        wound.append(points)
    size = sum(abs(area(p)) * (-1 if k and sum(inside(p[0], o) for o in wound if o is not p) % 2 else 1) for k, p in enumerate(wound))
    out = {"ink": ink, "area": round(max(size, 0), 1)}
    for name, tolerance in tolerances.items():
        out[name] = [[round(v, 2) for point in kept for v in point]
                     for kept in (thin(points, tolerance) for points in wound) if len(kept) >= 3 and abs(area(kept)) > 0.05]
    out["_box"] = bounds(wound) if wound else (0, 0, 0, 0)
    return out


def gather(pieces):
    """Moves a piece back beside the last piece of its ink when nothing painted between overlaps it."""
    out = []
    for p in pieces:
        at = next((i for i in range(len(out) - 1, -1, -1) if out[i]["ink"] == p["ink"]), None)
        if at is not None and not any(overlap(q["_box"], p["_box"]) for q in out[at + 1:]):
            out.insert(at + 1, p)
        else:
            out.append(p)
    return out


# Art is bound in a 96-unit space, with the rest pelvis at (45, 66.5).
joints = {name: tuple(at) for name, at in rig["joints"].items()}
joints.update({"neck": (46,35), "shoulder.near": (35.5,42), "shoulder.far": (56,42),
               "hip.near": (39,66.5), "hip.far": (51,66.5)})
slots = rig["slots"]


def design(slot, part=None):
    """A part's paths in sheet order, as (ink, outlines in design units at the slot's rest)."""
    part = part or slots[slot]["part"]
    (tx, ty), paths = groups[part]
    m = slots[slot]["restMatrixSheetToDesign"]
    return [(ink_of(part, pid), [[transform(m, x + tx, y + ty) for x, y in polyline(c)] for c in contours])
            for pid, contours in paths]


def sheet_to_design(slot, point):
    return transform(slots[slot]["restMatrixSheetToDesign"], *point)


def make_part(slot, about, angle=0.0, part=None, keep=None, solid=False, scale=(1, 1), warp=None, inks=None, add=()):
    """`warp` moves every point after the part is placed about its joint, `inks` renames a piece's ink, `add` lays
    further pieces over it, already in the part's frame (ink, outlines)."""
    placed = []
    for ink, lines in design(slot, part):
        lines = [[(x * scale[0], y * scale[1]) for x, y in turn(l, about, angle)] for l in lines]
        if warp:
            lines = [[warp(x, y) for x, y in l] for l in lines]
        if keep:
            lines = [keep(l) for l in lines]
        placed.append((inks(ink) if inks else ink, lines))
    if callable(add):
        add = add(placed)
    return bake_part(placed + list(add), solid)


def bake_part(placed, solid=False):
    pieces = []
    for ink, lines in placed:
        made = piece(ink, lines, solid)
        if made["area"] >= crumb and made["fine"]:
            pieces.append(made)
    pieces = gather(pieces)
    for p in pieces:
        del p["_box"]
    return {"pieces": pieces, "crowd": silhouette(pieces)}


def union_of(placed):
    """The union of placed pieces' outlines as one shapely shape (holes kept)."""
    shapes = []
    for _, lines in placed:
        for k, ring in enumerate(lines):
            if len(ring) < 3 or sum(inside(ring[0], o) for j, o in enumerate(lines) if j != k) % 2:
                continue
            shapes.append(Polygon(ring, [h for j, h in enumerate(lines) if j != k and len(h) >= 3 and inside(h[0], ring)]).buffer(0))
    return unary_union(shapes)


def rings_of(shape):
    out = []
    for poly in getattr(shape, "geoms", [shape]):
        if poly.is_empty or poly.geom_type != "Polygon":
            continue
        out.append(list(poly.exterior.coords)[:-1])
        out.extend(list(h.coords)[:-1] for h in poly.interiors)
    return out


def silhouette(pieces):
    """The union of a part's pieces, thinned for a crowd: outer outlines wound one way, holes the other."""
    shapes = []
    for p in pieces:
        rings = [[(r[i], r[i + 1]) for i in range(0, len(r), 2)] for r in p["fine"]]
        for k, ring in enumerate(rings):
            if len(ring) < 3 or sum(inside(ring[0], o) for j, o in enumerate(rings) if j != k) % 2:
                continue
            shapes.append(Polygon(ring, [h for j, h in enumerate(rings) if j != k and len(h) >= 3 and inside(h[0], ring)]).buffer(0))
    whole = unary_union(shapes).buffer(0.35).buffer(-0.35).simplify(crowd_grain, preserve_topology=True)
    out = []
    for poly in getattr(whole, "geoms", [whole]):
        if poly.is_empty or poly.area < 2:
            continue
        for k, ring in enumerate([poly.exterior, *poly.interiors]):
            points = list(ring.coords)[:-1]
            if len(points) < 3 or (k and Polygon(points).area < 4):
                continue
            if (area(points) < 0) != (k > 0):
                points = points[::-1]
            out.append([round(v, 2) for point in points for v in point])
    return out


baked = {
    "height": rig["units"]["designHeight"],
    "ground": rig["units"]["groundY"],
    "parts": {},
}
parts = baked["parts"]
baked["cast"] = bake_lineup(parts, parse, polyline, rings_of, bake_part)
parts["load"] = make_part("load", joints["pelvis"])
# Plate 02 supplies the helmet actually worn, and plates 03 and 04 the two logs
# and the quiver that sit behind the shoulder. Only these named groups are in the local source.
role_cuts = {g.get("id"): g for g in ET.parse(here/"pawnfolk-role-cuts.svg").getroot()}
def role_cut(group, mask, origin, scale, inks):
    layers = []
    for path in role_cuts[group].findall("{*}path"):
        code = code_of[path.get("fill")]
        if code not in inks:
            continue
        shape = union_of([("",[polyline(c) for c in parse(path.get("d"))])]).intersection(mask)
        if not shape.is_empty:
            lines = [[((x-origin[0])*scale,(y-origin[1])*scale) for x,y in ring] for ring in rings_of(shape)]
            layers.append((inks[code],lines))
    return layers

for n,person in enumerate(baked["cast"],1):
    cx,by,w = person["hat"]
    by -= 3.5
    paths = design("cap")
    x0,y0,x1,y1 = bounds([line for _,ls in paths for line in ls])
    k = w/(x1-x0)
    parts[f"cap-{n}"] = bake_part([(ink,[[(cx+(x-(x0+x1)/2)*k,by+(y-y1)*k*.85+2) for x,y in line] for line in ls]) for ink,ls in paths])
    helmet = role_cut("axe-mail",box(20,0,97,48),(59,42),w/68,{"l":"work","s":"work.shade"})
    parts[f"helmet-{n}"] = bake_part([(ink,[[(x+cx,y+by) for x,y in line] for line in lines]) for ink,lines in helmet])
log_mask = Polygon([(2,27),(58,27),(62,40),(50,50),(36,68),(32,94),(4,82)])
quiver_mask = Polygon([(4,46),(51,46),(59,86),(58,108),(52,120),(3,83)])
parts["logs"] = bake_part(role_cut("carry-near",log_mask,(66,111),.54,{c:colors[c] for c in "pobrux"}))
parts["quiver"] = bake_part(role_cut("bow-nock",quiver_mask,(90,128),.52,{c:colors[c] for c in "ayobrux"}))
parts["shield"] = make_part("shield", sheet_to_design("shield", rig["parts"]["shield"]["anchors"]["mount"]), scale=(1.12,1.16))
# What a hand holds, about its grip with its haft turned to point ahead (angle 0); `support` is where the second
# hand closes, `tip` its working end. The bow's string is cut away and drawn by the renderer, drawn back or loose.
items = {}
for name in ("axe", "pick", "hammer", "club", "sword", "spear", "bow", "arrow", "maul"):
    anchors = rig["parts"][name]["anchors"]
    grip = sheet_to_design(name, anchors["grip"])
    lines = [l for _, ls in design(name) for l in ls]
    tip = max((p for l in lines for p in l), key=lambda p: math.dist(p, grip))
    if name == "bow":
        upper, lower = sheet_to_design(name, anchors["upperStringNock"]), sheet_to_design(name, anchors["lowerStringNock"])
        axis = math.atan2(upper[1] - lower[1], upper[0] - lower[0])
    elif "supportGrip" in anchors:
        support = sheet_to_design(name, anchors["supportGrip"])
        axis = math.atan2(support[1] - grip[1], support[0] - grip[0])
    else:
        axis = math.atan2(tip[1] - grip[1], tip[0] - grip[0])
    keep = None
    if name == "bow":
        # The string runs nock to nock; what lies a little behind the stave's chord on the string's side goes.
        a, b = turn([lower, upper], grip, -axis)
        off = 1.2
        keep = lambda l, a=a, b=b: clip(l, (b[0], b[1] + off), (a[0], a[1] + off))
    # A spear is held toward its butt, as the fighting sheet holds it, not at the middle where the parts sheet put it.
    if name == "spear":
        grip = (grip[0] - math.cos(axis) * 5, grip[1] - math.sin(axis) * 5)
    scale = (1.55,1) if name == "arrow" else (1.15,1.08) if name in ("axe","pick") else (1,1)
    parts[name] = make_part(name, grip, -axis, keep=keep, scale=scale)
    entry = {"tip": [round(v * scale[i],2) for i,v in enumerate(turn([tip],grip,-axis)[0])]}
    if "supportGrip" in anchors:
        entry["support"] = [round(v*scale[i],2) for i,v in enumerate(turn([sheet_to_design(name,anchors["supportGrip"])],grip,-axis)[0])]
    if name == "spear":
        entry["support"] = [18,0]
    if name == "bow":
        entry["nocks"] = [round(v, 2) for p in turn([upper, lower], grip, -axis) for v in p]
    items[name] = entry
# The action sheet's woodcutter swings a wedge. Register the blade about the two
# fists in the follow-through and continue the visible wooden handle through the palms.
blade = role_cut("axe-follow", box(188,98,230,147), (139,106), .54, {"l":"work", "s":"work.shade"})
haft = [("folkWood.shade", [polyline(parse("M-8 -2 C2 -3 26 -3 41 -2 L41 2 C20 2 3 3 -8 2 Z")[0])])]
angle = -math.atan2(13,68)
head = [(ink,[turn(line,(0,0),angle) for line in lines]) for ink,lines in blade]
parts["axe"] = bake_part(haft + head)
points = [p for _,lines in head for line in lines for p in line]
items["axe"] = {"tip":list(max(points,key=lambda p: math.hypot(*p))), "support":[13,0]}
baked["items"] = items
# The little puff where one ends: the `gone-puff` key (sheet 05 is two pixels a design unit), about its foot.
puff_svg = (here / "pawnfolk-puff.svg").read_text()
g = re.search(r'translate\(([-\d.]+) ([-\d.]+)\)', puff_svg)
puff = [(p[2], [[((x + float(g[1])) / 2, (y + float(g[2])) / 2) for x, y in polyline(c)] for c in parse(p[3])])
        for p in re.finditer(r'<path id="([^"]+)" fill="([^"]*)"[^>]*? d="([^"]*)"', puff_svg)]
pts = [p for _, ls in puff for l in ls for p in l]
foot = ((min(p[0] for p in pts) + max(p[0] for p in pts)) / 2, max(p[1] for p in pts))
tone = {"#e4d5ba": "folkOat", "#aaa094": "folkOat.shade", "#d6a455": "folkWood", "#96543e": "folkWood.shade"}
parts["puff"] = {"crowd": [], "pieces": [p for p in (piece(tone.get(ink, "folkOat"), [turn(l, foot, 0) for l in ls]) for ink, ls in puff)]}
for p in parts["puff"]["pieces"]:
    del p["_box"]

# The wardrobe, the inks a person and a make fill their roles with, and the engine's item looks.
baked["inks"] = {
    "cloth": ["folkGreen", "folkRusset", "folkSlate", "bark"],
    "makes": {"wood": "folkWood", "stone": "folkStone", "iron": "folkIron"},
}
baked["looks"] = {
    "axe": "axe", "pickaxe": "pick", "hoe": "pick", "shovel": "pick", "hammer": "hammer", "sickle": "hammer",
    "knife": "hammer", "saw": "hammer", "chisel": "hammer", "wateringCan": "hammer",
    "sword": "sword", "mace": ["club", "maul", "maul"], "staff": "club", "spear": "spear", "bow": "bow", "logs": "load",
}

# Only exposure times and contact labels are needed to play a drawn action.
baked["keys"] = {n: {k: key[k] for k in ("phase","cue","lift")} for n,key in rig["keys"].items() if n!="gone-puff"}
baked["clips"] = {clip: [n for n in names if n in baked["keys"]] for clip,names in rig["clips"].items()}
output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print("parts", len(parts), "pieces", sum(len(p["pieces"]) for p in parts.values()), "bytes", output.stat().st_size)
print("items", items)
