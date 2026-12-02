"""Cut the frost and fire families out of Codex's traced sheets and write them as rig parts the renderer reads.

From the repository root: python3 studies/foe-families/bake-parts.py [--preview DIR]

The sheets (copied here from the art board, `artifacts/art-refactor/vectors/foes-frost` and `foes-fire`) face left;
every part is mirrored to face +x and laid on the existing rigs in their rest pose:

- a wolf on the four-legged hunter's skeleton (`quadruped-rig.ts`, its mannequin at scale 1): the kit's head on
  `head`, its trunk cut in two across the back (`hips` and `chest`), one front and one rear kit leg on each leg chain;
- a skeleton soldier and a giant on the tree child's modular rig (`sprout-modular-motion.ts`, its paper
  units), as the tree child is built: head and torso at the paper's neck and waist, the kit's arm laid straight
  from shoulder to fist (cut at the elbow along the bend's bisector) and its leg from hip to ankle, so the tree
  child's own clips swing it;
- a boss from its selected lineup figure: the body on `spine`, each leg below the crotch on its own hip, and a held
  weapon with its arm bound to a separate hinge while the source layers keep their order;
- held items as separate modules about their grip (the armory's grip diamonds), along the tool bone's +x, one unit
  long from the grip to the tip; a bow with its tips on the tree child's string ends.

Fills keep the trace's own stacking; neighbouring fills of one ink become one shape. Inks are written as palette
tones ("rime.lit"), so the game paints them from `midgard-palette.json`. Coordinates are the rig's rest pose (world units for
the monster rigs, paper units for the modular one), y up negative, feet on y = 0. Re-run after a redraw: nothing in the JSON is edited by hand.
"""
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/foe-families.json"
palette = json.loads((root / "packages/content/assets/midgard-palette.json").read_text())
tone_names = {}
for name, tones in palette.items():
    for side in ("lit", "shade"):
        tone_names.setdefault("#%02x%02x%02x" % tuple(tones[side]), f"{name}.{side}")


def ink_of(hex_color):
    if hex_color in tone_names:
        return tone_names[hex_color]
    r, g, b = (int(hex_color[i:i + 2], 16) for i in (1, 3, 5))
    best = min(tone_names, key=lambda h: sum((int(h[1 + 2 * i:3 + 2 * i], 16) - c) ** 2 for i, c in enumerate((r, g, b))))
    return tone_names[best]


def outline(d):
    """One closed polyline for a path of M, L, C and Z, each curve cut into short chords."""
    points, at = [], (0, 0)
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", args)]
        if op in "ML":
            for i in range(0, len(v), 2):
                at = (v[i], v[i + 1])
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


def clip_box(points, box):
    """Sutherland-Hodgman against an axis box (left, top, right, bottom); None leaves a side open."""
    for axis, limit, sign in [(0, box[0], 1), (1, box[1], 1), (0, box[2], -1), (1, box[3], -1)]:
        if limit is None or not points:
            continue
        points = clip_plane(points, lambda p, a=axis, l=limit, s=sign: (p[a] - l) * s)
    return points


def clip_plane(points, side):
    """Keeps what lies where `side(p) >= 0`."""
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


class Sheet:
    """A traced sheet: its groups, each a list of (ink, outline) in stacking order."""

    def __init__(self, name):
        tree = ET.parse(here / name)
        ns = "{http://www.w3.org/2000/svg}"
        self.groups = {}
        for group in tree.getroot().iter(ns + "g"):
            paths = [(p.get("fill"), outline(p.get("d"))) for p in group.findall(ns + "path")]
            if paths:
                self.groups[group.get("id")] = paths

    def grips(self):
        """Centres of the grip diamonds."""
        return [(sum(x for x, _ in pts) / len(pts), sum(y for _, y in pts) / len(pts)) for _, pts in self.groups.get("grip-guides", [])]


def similarity(a, A, b, B):
    """The map of the mirrored sheet (x -> -x) taking sheet points a and b onto rig points A and B."""
    za, zb = complex(-a[0], a[1]), complex(-b[0], b[1])
    k = (complex(*B) - complex(*A)) / (zb - za)
    return lambda p: (lambda z: (z.real, z.imag))(complex(*A) + (complex(-p[0], p[1]) - za) * k)


def scaled(a, A, k):
    """The mirrored sheet scaled by `k` about sheet point `a`, laid at rig point `A`."""
    return lambda p: (A[0] - (p[0] - a[0]) * k, A[1] + (p[1] - a[1]) * k)


def part(sheet, group, place, keep=None, tolerance=0.004, smallest=0.0):
    """The fills of `group`, cut by `keep` (a list of boxes, or a function on sheet points), mapped by `place`."""
    return mapped_part(sheet.groups[group], place, keep, tolerance, smallest)


def mapped_part(paths, place, keep=None, tolerance=0.004, smallest=0.0):
    fills = []
    for color, points in paths:
        loops = []
        if keep is None:
            loops = [points]
        elif callable(keep):
            loops = [keep(points)]
        else:
            loops = [clip_box(points, box) for box in keep]
        for loop in loops:
            if len(loop) < 3:
                continue
            mapped = thin([place(p) for p in loop], tolerance)
            if len(mapped) < 3 or area(mapped) < smallest:
                continue
            ink = ink_of(color)
            loop = [[round(x, 3), round(y, 3)] for x, y in mapped]
            if fills and fills[-1]["ink"] == ink:
                fills[-1]["loops"].append(loop)
            else:
                fills.append({"ink": ink, "loops": [loop]})
    return fills


def limb_cut(points, joint, toward, other, margin):
    """Keeps the side of the bisector of the bend at `joint` (between the ways to `toward` and `other`) that holds
    `toward`, and `margin` past it (sheet pixels)."""
    def unit(p):
        dx, dy = p[0] - joint[0], p[1] - joint[1]
        n = math.hypot(dx, dy)
        return dx / n, dy / n
    u, w = unit(toward), unit(other)
    bx, by = u[0] + w[0], u[1] + w[1]
    if math.hypot(bx, by) < 1e-3:
        nx, ny = u
    else:
        nx, ny = -by, bx
        if nx * u[0] + ny * u[1] < 0:
            nx, ny = -nx, -ny
        n = math.hypot(nx, ny)
        nx, ny = nx / n, ny / n
    return clip_plane(points, lambda p: (p[0] - joint[0]) * nx + (p[1] - joint[1]) * ny + margin)


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


# The four-legged mannequin's rest joints (quadruped-rig.ts at scale 1): hip, then foot, of each leg.
quad_legs = {"hl": ((-5.6, -5.6), (-5.6, -0.5)), "hr": ((-4.6, -5.6), (-4.6, -0.5)),
             "fl": ((1.8, -5.4), (2.2, -0.5)), "fr": ((2.8, -5.4), (3.2, -0.5))}


def wolf(sheet, kit):
    """A wolf from its kit, its trunk set by the points where the legs join it."""
    t = kit["trunk"]
    place = similarity(t["shoulder"], (2.3, -t["joinY"]), t["hip"], (-5.1, -t["joinY"]))
    k = 7.4 / dist(t["shoulder"], t["hip"])
    pieces = {
        # The trunk in two overlapping lengths, so the back can bend where the chest meets the hips.
        "hips": part(sheet, t["group"], place, [(t["cut"] - 20, None, None, None)], 0.03),
        "chest": part(sheet, t["group"], place, [(None, None, t["cut"] + 20, None)], 0.03),
        "head": part(sheet, kit["head"]["group"], scaled(kit["head"]["neck"], kit["head"]["at"], k * kit["head"].get("size", 1)), tolerance=0.03),
    }
    for name, (top, foot) in quad_legs.items():
        spec = kit["front" if name[0] == "f" else "rear"]
        pieces[f"leg.{name}.1"] = part(sheet, spec["group"], similarity(spec["top"], top, spec["foot"], foot), tolerance=0.03)
    return {"parts": pieces}


def box(x, y, right, bottom):
    return [(x, y), (right, y), (right, bottom), (x, bottom)]


def split_region(points, region):
    """Take a convex region from a fill and return its cut along with disjoint pieces of the rest."""
    outside = []
    for (ax, ay), (bx, by) in zip(region, region[1:] + region[:1]):
        def side(p):
            return (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)
        outside.append(clip_plane(points, lambda p: -side(p)))
        points = clip_plane(points, side)
    return points, outside


def arm_layers(held, bend):
    if bend is None:
        return [("weapon-arm", held)]
    elbow, wrist = bend
    dx, dy = wrist[0] - elbow[0], wrist[1] - elbow[1]
    length = math.hypot(dx, dy)
    dx, dy = dx / length, dy / length

    # Overlap the cuts around the joint so turning the forearm cannot expose a seam.
    def seat(points, joint, direction):
        return clip_plane(points, lambda p: 5 + direction * ((p[0] - joint[0]) * dx + (p[1] - joint[1]) * dy))

    return [
        ("weapon-arm", [seat(points, elbow, -1) for points in held]),
        ("weapon-forearm", [seat(seat(points, elbow, 1), wrist, -1) for points in held]),
        ("weapon-grip", [seat(points, wrist, 1) for points in held]),
    ]


def boss_upper(paths, spec, rig, place, scale, tolerance):
    """Keep the source fill order where a cut moves the hand and the weapon together."""
    standing = []
    layers = []
    remap = {}
    if "bend" in rig:
        elbow, wrist = [(x, y) for x, y, _ in rig["bend"]]
        shoulder_at, elbow_at = place(rig["shoulder"]), place(rig["elbow"])
        remap["weapon-arm"] = fitted(rig["at"], shoulder_at, elbow, elbow_at, scale * 1.12)
        remap["weapon-forearm"] = fitted(elbow, elbow_at, wrist, place(wrist), scale)
    for index, (color, points) in enumerate(paths):
        held = []
        rest = [points]
        if index in rig["whole"]:
            rest, held = [], [points]
        for region in rig.get("cuts", {}).get(index, []):
            remaining = []
            for piece in rest:
                inside, outside = split_region(piece, region)
                held.append(inside)
                remaining.extend(outside)
            rest = remaining
        # A haft can cross a solid loin or chest on the source sheet. Keep that surface under the lifted weapon.
        for region in rig.get("haft", {}).get(index, []):
            held.append(split_region(points, region)[0])
        standing.extend((color, piece) for piece in rest)
        pieces = [("spine", rest, spec["mass"])]
        pieces.extend((bone, loops, None) for bone, loops in arm_layers(held, rig.get("bend")))
        for bone, loops, keep in pieces:
            fills = mapped_part([(color, loop) for loop in loops], remap.get(bone, place), keep, tolerance, 0.02)
            if not fills:
                continue
            if layers and layers[-1]["bone"] == bone:
                layers[-1]["fills"].extend(fills)
            else:
                layers.append({"bone": bone, "fills": fills})
    return standing, layers


def boss(sheet, spec, height):
    """Keep the lineup's fills at rest and bind the weapon and its forearm to their hinge."""
    k = height / (spec["ground"] - spec["top"])
    place = scaled((spec["mid"], spec["ground"]), (0, 0), k)
    tol = 0.003 * height
    paths = sheet.groups[spec["group"]]
    rig = spec.get("wield")
    if rig:
        paths, layers = boss_upper(paths, spec, rig, place, k, tol)
    pieces = {
        # The leg nearer the sheet's left steps ahead once mirrored: it is the near (+x) one.
        "leg.r.1": mapped_part(paths, place, spec["near"], tol, 0.02),
        "leg.l.1": mapped_part(paths, place, spec["far"], tol, 0.02),
    }
    hip = (spec["ground"] - spec["hip"]) * k
    figure = {
        "build": {"hip": round(hip, 3), "stance": round(spec["stance"] * k, 3), "neck": round((spec["ground"] - spec["neck"]) * k, 3)},
        "top": round(height, 3), "parts": pieces,
    }
    if rig:
        wield = {"at": [round(v, 3) for v in place(rig.get("shoulder", rig["at"]))], "cap": round(rig["cap"] * k, 3), "layers": layers}
        if "bend" in rig:
            elbow, wrist = rig["bend"]
            wield["bend"] = [[round(px, 3), round(py, 3), round(radius * k, 3)] for (px, py), radius in [
                (place(rig["elbow"]), elbow[2]), (place(wrist[:2]), wrist[2]),
            ]]
        figure["wield"] = wield
    else:
        pieces["mass"] = mapped_part(paths, place, spec["mass"], tol, 0.02)
    return figure


def weapon(sheet, group, grip, tip, flip=False, axis=(0.6, -0.8), setback=0.0):
    """Turn the grip-to-tip axis along the hand's axis. A two-handed haft can sit farther back in the hands."""
    gx, gy = grip
    mirror = 1 if flip else -1
    drawn = math.atan2(tip[1] - gy, mirror * (tip[0] - gx))
    turn = math.atan2(axis[1], axis[0]) - drawn
    length = dist(grip, tip)

    def place(p):
        u, v = mirror * (p[0] - gx) / length, (p[1] - gy) / length
        return (u * math.cos(turn) - v * math.sin(turn) - setback * axis[0],
                u * math.sin(turn) + v * math.cos(turn) - setback * axis[1])
    return part(sheet, group, place, tolerance=0.004)


def nearest_grip(sheet, near):
    return min(sheet.grips(), key=lambda g: dist(g, near))


# The tree child's modular rig (`sprout-modular-motion.ts`), in its paper units (feet on y = 0, facing +x): its rest
# joints. An upright enemy is laid on these bones so the tree child's own clips swing it and its held item.
paper = {
    "hip": -63, "neck": (4, -112), "near-shoulder": (-29, -102), "near-hand": (-29, -62), "near-hip": (-17, -63), "toe": -5,
}


def fitted(a, A, b, B, k):
    """The mirrored sheet laid so `a` falls on `A` and `b` on `B`: stretched along a-b to fit, `k` across it."""
    ax, ay, bx, by = -a[0], a[1], -b[0], b[1]
    sl = math.hypot(bx - ax, by - ay)
    ux, uy = (bx - ax) / sl, (by - ay) / sl
    tl = math.hypot(B[0] - A[0], B[1] - A[1])
    Ux, Uy = (B[0] - A[0]) / tl, (B[1] - A[1]) / tl

    def place(p):
        px, py = -p[0] - ax, p[1] - ay
        along, across = px * ux + py * uy, -px * uy + py * ux
        along *= tl / sl
        across *= k
        return (A[0] + along * Ux - across * Uy, A[1] + along * Uy + across * Ux)
    return place


def modular(sheet, kit):
    """An upright enemy as modules on the tree child's bones: head and torso to the paper's neck and waist at one
    scale, the near arm laid straight from shoulder to fist, the near leg from hip to ankle (the far ones are the same
    art at the far joints, drawn darker). Returns the parts and the scale (paper units a sheet pixel)."""
    leg, arm, torso, head = kit["leg"], kit["arm"], kit["torso"], kit["head"]
    k = (paper["hip"] - paper["neck"][1]) / dist(torso["pelvis"], torso["neck"])
    tol = 0.5
    crown = (paper["neck"][0], paper["neck"][1] - dist(head["neck"], head["crown"]) * k)
    sh, hand = paper["near-shoulder"], paper["near-hand"]
    upper, lower = dist(arm["shoulder"], arm["elbow"]), dist(arm["elbow"], arm["fist"])
    elbow = (sh[0], sh[1] + (hand[1] - sh[1]) * upper / (upper + lower))
    hip, ankle = paper["near-hip"], (paper["near-hip"][0], paper["toe"] - (leg["sole"] - leg["ankle"][1]) * k * 0.6)
    thigh, shin = dist(leg["hip"], leg["knee"]), dist(leg["knee"], leg["ankle"])
    knee = (hip[0], hip[1] + (ankle[1] - hip[1]) * thigh / (thigh + shin))
    m = kit.get("margin", 14)
    parts = {
        "head": part(sheet, head["group"], similarity(head["neck"], paper["neck"], head["crown"], crown), tolerance=tol),
        "torso": part(sheet, torso["group"], similarity(torso["pelvis"], (0, paper["hip"]), torso["neck"], paper["neck"]), tolerance=tol),
        "arm": part(sheet, arm["group"], fitted(arm["shoulder"], sh, arm["elbow"], elbow, k), lambda p: limb_cut(p, arm["elbow"], arm["shoulder"], arm["wrist"], m), tol)
        + part(sheet, arm["group"], fitted(arm["elbow"], elbow, arm["fist"], hand, k), lambda p: limb_cut(p, arm["elbow"], arm["wrist"], arm["shoulder"], m), tol),
        "leg": part(sheet, leg["group"], fitted(leg["hip"], hip, leg["knee"], knee, k), lambda p: limb_cut(p, leg["knee"], leg["hip"], leg["ankle"], m), tol)
        + part(sheet, leg["group"], fitted(leg["knee"], knee, leg["ankle"], ankle, k), lambda p: limb_cut(p, leg["knee"], leg["ankle"], leg["hip"], m), tol),
    }
    top = -min(y for fills in parts.values() for fill in fills for loop in fill["loops"] for _, y in loop)
    return {"top": round(top, 2), "scale": round(k, 5), "parts": parts}


def bow_module(sheet, group, grip, tip_a, tip_b, seat_grip=False):
    """Fit the bow tips and string pins together, optionally setting the handle on the tool bone."""
    for flip in (False, True):
        ta, tb = (tip_a, tip_b) if not flip else (tip_b, tip_a)
        fit = similarity(ta, (-27, -48), tb, (-27, 48))
        grip_x, _ = fit(grip)
        if grip_x > -27:
            break
    else:
        raise ValueError(group)
    offset = grip_x if seat_grip else 0.0

    def place(p):
        x, y = fit(p)
        return (x - offset, y)

    # Set the fire bow's string just inside the ends of the traced stave.
    return part(sheet, group, place, tolerance=0.5), {"tip": round(-27 - offset, 3), "span": 47.5 if seat_grip else 48}


frost_parts, frost_arms, frost_lineup = Sheet("frost-parts.svg"), Sheet("frost-armory.svg"), Sheet("frost-lineup.svg")
fire_parts, fire_arms, fire_lineup = Sheet("fire-parts.svg"), Sheet("fire-armory.svg"), Sheet("fire-lineup.svg")

baked = {
    "frost": {
        "wolf": wolf(frost_parts, {
            "trunk": {"group": "wolf-trunk-and-tail", "shoulder": (600, 200), "hip": (850, 200), "joinY": 5.6, "cut": 730},
            "head": {"group": "wolf-head", "neck": (335, 195), "at": (4.7, -8.0)},
            "front": {"group": "wolf-front-leg", "top": (1175, 95), "foot": (1135, 268)},
            "rear": {"group": "wolf-rear-leg", "top": (1515, 100), "foot": (1500, 268)},
        }),
        "lord": boss(frost_lineup, {
            "group": "frost-giant-lord", "top": 445, "ground": 964, "mid": 712, "hip": 790, "neck": 560, "stance": 60,
            "mass": [(None, None, None, 805), (None, None, 600, 870), (835, None, None, 870)],
            "near": [(600, 790, 712, None), (None, 872, 712, None)],
            "far": [(712, 790, 835, None), (712, 872, None, None)],
        }, 46),
        "king": boss(frost_lineup, {
            "group": "skeleton-king", "top": 461, "ground": 963, "mid": 1270, "hip": 790, "neck": 590, "stance": 70,
            "mass": [(None, None, None, 800), (1215, None, 1325, 855)],
            "near": [(None, 785, 1270, None)],
            "far": [(1270, 785, None, None)],
            "wield": {
                # Blade, lit hand and knuckle shading. The dark base connects the shaft and its front fist.
                "at": (1205, 629), "cap": 19, "whole": [1, 9, 12, 24],
                "cuts": {0: [box(1080, 612, 1212, 752), box(1376, 783, 1460, 877)]},
                "haft": {0: [[(1116, 651), (1432, 799), (1440, 858), (1116, 729)]]},
            },
        }, 40),
    },
    "fire": {
        "wolf": wolf(fire_parts, {
            "trunk": {"group": "wolf-trunk-and-tail", "shoulder": (600, 190), "hip": (835, 190), "joinY": 5.6, "cut": 720},
            "head": {"group": "wolf-head", "neck": (330, 190), "at": (4.8, -8.0)},
            "front": {"group": "wolf-front-leg", "top": (1215, 85), "foot": (1150, 262)},
            "rear": {"group": "wolf-rear-leg", "top": (1530, 80), "foot": (1510, 262)},
        }),
        "captain": boss(fire_lineup, {
            "group": "fire-giant-captain", "top": 523, "ground": 1002, "mid": 720, "hip": 860, "neck": 610, "stance": 75,
            "mass": [(None, None, None, 875), (None, None, 575, None)],
            "near": [(575, 860, 720, None)],
            "far": [(720, 860, None, None)],
            "wield": {
                # The ember and dark lip of the mace head and the forearm that holds its haft.
                "at": (827, 731), "cap": 24, "whole": [7, 10],
                "cuts": {0: [box(441, 825, 624, 980)], 1: [box(761, 724, 910, 850)]},
                "haft": {0: [[(570, 882), (844, 814), (850, 848), (570, 912)], box(798, 811, 855, 849)]},
            },
        }, 48),
        "surtr": boss(fire_lineup, {
            "group": "surtr", "top": 18, "ground": 1001, "mid": 1200, "hip": 830, "neck": 560, "stance": 80,
            "mass": [(None, None, None, 835), (None, None, 1115, 895)],
            "near": [(1115, 820, 1200, None), (None, 895, 1200, None)],
            "far": [(1200, 820, None, None)],
            "wield": {
                # The flame planes stay whole on the wrist with the fist and guard.
                "at": (1266, 540), "cap": 23, "bend": [(1292, 477, 18), (1302, 444, 15)],
                # The left shoulder sits behind the chest. The overhead wrist stays at the sword's original grip.
                "shoulder": (1253, 577), "elbow": (1339, 556), "whole": [2, 4, 6],
                "cuts": {0: [[(1241, 350), (1440, 350), (1440, 589), (1241, 529)]]},
            },
        }, 100),
    },
}

# The upright enemies on the tree child's rig, and their held items on its tool bone (grip at the origin, tip along +x).
frost_kits = {
    "soldier": {
        "head": {"group": "soldier-head", "neck": (272, 500), "crown": (268, 352)},
        "torso": {"group": "soldier-torso", "pelvis": (705, 470), "neck": (700, 338)},
        "arm": {"group": "soldier-arm", "shoulder": (1185, 352), "elbow": (1208, 452), "wrist": (1112, 482), "fist": (1080, 490)},
        "leg": {"group": "soldier-leg", "hip": (1540, 355), "knee": (1490, 425), "ankle": (1510, 505), "sole": 535},
    },
}
fire_kits = {
    "giant": {
        "head": {"group": "giant-head", "neck": (262, 790), "crown": (240, 630)},
        "torso": {"group": "giant-torso", "pelvis": (690, 795), "neck": (690, 602)},
        "arm": {"group": "giant-arm", "shoulder": (1215, 642), "elbow": (1190, 748), "wrist": (1080, 800), "fist": (1042, 815)},
        "leg": {"group": "giant-leg", "hip": (1540, 642), "knee": (1555, 740), "ankle": (1530, 830), "sole": 865},
    },
}

giant = modular(fire_parts, fire_kits["giant"])
# Keep the two broad head planes. The small third fill was an eye in the concept sheet.
giant["parts"]["head"] = giant["parts"]["head"][:2]
# The original fist cut closes over the shaft. It moves with the same bone as the full arm.
giant["parts"]["grip"] = []
for fill in giant["parts"]["arm"]:
    loops = [clip_box(points, (None, -68, None, None)) for points in fill["loops"]]
    loops = [[[round(x, 3), round(y, 3)] for x, y in loop] for loop in loops if len(loop) >= 3 and area(loop) >= .05]
    if loops:
        giant["parts"]["grip"].append({"ink": fill["ink"], "loops": loops})

fire_bow, fire_bow_pins = bow_module(fire_arms, "bow", nearest_grip(fire_arms, (667, 310)), (492, 32), (975, 462), seat_grip=True)
baked["modular"] = {
    "frost": {"soldier": modular(frost_parts, frost_kits["soldier"])},
    "fire": {"giant": giant},
    "fireBowPins": fire_bow_pins,
    "arms": {
        "sword": weapon(frost_arms, "sword", nearest_grip(frost_arms, (390, 400)), (50, 32), axis=(1, 0)),
        "axe": weapon(frost_arms, "axe", nearest_grip(frost_arms, (805, 338)), (715, 95), axis=(1, 0)),
        "spear": weapon(frost_arms, "spear", nearest_grip(frost_arms, (1283, 315)), (1000, 22), axis=(1, 0)),
        "shield": weapon(frost_arms, "shield", nearest_grip(frost_arms, (265, 772)), (265, 566), axis=(0, -1)),
        "bow": bow_module(frost_arms, "bow", nearest_grip(frost_arms, (765, 745)), (545, 545), (715, 985))[0],
        "club": weapon(fire_arms, "club", nearest_grip(fire_arms, (343, 370)), (95, 120), axis=(1, 0)),
        # Move the original haft back by one eighth of its grip-to-tip length to seat the supporting hand.
        "fireSpear": weapon(fire_arms, "spear", nearest_grip(fire_arms, (1418, 414)), (1048, 44), axis=(1, 0), setback=0.125),
        "fireBow": fire_bow,
    },
}

output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")


def count(fills):
    return sum(len(loop) for fill in fills for loop in fill["loops"])


for family in ("frost", "fire"):
    for body, entry in [*baked[family].items(), *baked["modular"][family].items()]:
        print(family, body, {name: (len(fills), count(fills)) for name, fills in entry["parts"].items()})
print("arms", {name: (len(fills), count(fills)) for name, fills in baked["modular"]["arms"].items()})

if "--preview" in sys.argv:
    # A quick look at every body in its rest pose, before the game draws it.
    from PIL import Image, ImageDraw
    folder = Path(sys.argv[sys.argv.index("--preview") + 1])
    folder.mkdir(parents=True, exist_ok=True)
    tone = lambda ink: tuple(palette[ink.split(".")[0]][ink.split(".")[1]])
    order = {"wolf": ["leg.hl.1", "leg.fl.1", "hips", "leg.hr.1", "chest", "leg.fr.1", "head"],
             "boss": ["leg.l.1", "leg.r.1", "mass"]}
    for family in ("frost", "fire"):
        for body, entry in baked[family].items():
            kind = "wolf" if body == "wolf" else "boss"
            s = 900 / max(20, entry.get("top", 12) * 1.4)
            im = Image.new("RGB", (900, 900), (120, 160, 90))
            cx = 520 if kind == "wolf" else 450
            d = ImageDraw.Draw(im)
            for name in order[kind]:
                for fill in entry["parts"].get(name, []):
                    for loop in fill["loops"]:
                        d.polygon([(cx + x * s, 860 + y * s) for x, y in loop], fill=tone(fill["ink"]))
            for layer in entry.get("wield", {}).get("layers", []):
                for fill in layer["fills"]:
                    for loop in fill["loops"]:
                        d.polygon([(cx + x * s, 860 + y * s) for x, y in loop], fill=tone(fill["ink"]))
            d.line([(0, 860), (900, 860)], fill=(0, 0, 0))
            im.save(folder / f"{family}-{body}.png")
