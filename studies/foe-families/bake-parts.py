"""Cut the frost and fire families out of Codex's traced sheets and write them as rig parts the renderer reads.

From the repository root: python3 studies/foe-families/bake-parts.py [--preview DIR]

The sheets (copied here from the art board, `artifacts/art-refactor/vectors/foes-frost` and `foes-fire`) face left;
every part is mirrored to face +x and laid on the existing rigs in their rest pose:

- a wolf on the four-legged hunter's skeleton (`quadruped-rig.ts`, its mannequin at scale 1): the kit's head on
  `head`, its trunk cut in two across the back (`hips` and `chest`), one front and one rear kit leg on each leg chain;
- the skeleton soldier's torso and limbs on the tree child's modular rig (`sprout-modular-motion.ts`): the arm is
  fitted between shoulder and fist, and the leg between hip and ankle;
- held items as separate modules about their grip (the armory's grip diamonds), along the tool bone's +x, one unit
  long from the grip to the tip; a bow with its tips on the tree child's string ends.

Fills keep the trace's own stacking; neighbouring fills of one ink become one shape. Inks are written as palette
tones ("rime.lit"), so the game paints them from `midgard-palette.json`. Coordinates are the rig's rest pose (world units for
the wolf rig, paper units for the modular one), y up negative, feet on y = 0. Heads for the skeletons and the art for
giants and bosses are authored as cubics in the renderer.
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
    fills = []
    for color, points in sheet.groups[group]:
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


def weapon(sheet, group, grip, tip, flip=False, axis=(0.6, -0.8)):
    """A held item one unit long from `grip` to `tip`, turned so that way lies along the hand's `axis`."""
    gx, gy = grip
    mirror = 1 if flip else -1
    drawn = math.atan2(tip[1] - gy, mirror * (tip[0] - gx))
    turn = math.atan2(axis[1], axis[0]) - drawn
    length = dist(grip, tip)

    def place(p):
        u, v = mirror * (p[0] - gx) / length, (p[1] - gy) / length
        return (u * math.cos(turn) - v * math.sin(turn), u * math.sin(turn) + v * math.cos(turn))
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
    """The skeleton soldier's torso and near limbs, fitted to the tree child's rest joints."""
    leg, arm, torso = kit["leg"], kit["arm"], kit["torso"]
    k = (paper["hip"] - paper["neck"][1]) / dist(torso["pelvis"], torso["neck"])
    tol = 0.5
    sh, hand = paper["near-shoulder"], paper["near-hand"]
    upper, lower = dist(arm["shoulder"], arm["elbow"]), dist(arm["elbow"], arm["fist"])
    elbow = (sh[0], sh[1] + (hand[1] - sh[1]) * upper / (upper + lower))
    hip, ankle = paper["near-hip"], (paper["near-hip"][0], paper["toe"] - (leg["sole"] - leg["ankle"][1]) * k * 0.6)
    thigh, shin = dist(leg["hip"], leg["knee"]), dist(leg["knee"], leg["ankle"])
    knee = (hip[0], hip[1] + (ankle[1] - hip[1]) * thigh / (thigh + shin))
    m = kit.get("margin", 14)
    parts = {
        "torso": part(sheet, torso["group"], similarity(torso["pelvis"], (0, paper["hip"]), torso["neck"], paper["neck"]), tolerance=tol),
        "arm": part(sheet, arm["group"], fitted(arm["shoulder"], sh, arm["elbow"], elbow, k), lambda p: limb_cut(p, arm["elbow"], arm["shoulder"], arm["wrist"], m), tol)
        + part(sheet, arm["group"], fitted(arm["elbow"], elbow, arm["fist"], hand, k), lambda p: limb_cut(p, arm["elbow"], arm["wrist"], arm["shoulder"], m), tol),
        "leg": part(sheet, leg["group"], fitted(leg["hip"], hip, leg["knee"], knee, k), lambda p: limb_cut(p, leg["knee"], leg["hip"], leg["ankle"], m), tol)
        + part(sheet, leg["group"], fitted(leg["knee"], knee, leg["ankle"], ankle, k), lambda p: limb_cut(p, leg["knee"], leg["ankle"], leg["hip"], m), tol),
    }
    return {"parts": parts}


def bow_module(sheet, group, grip, tip_a, tip_b):
    """A bow on the tree child's tool bone: its tips on the string's ends (-27, -48) and (-27, 48), its belly ahead."""
    for flip in (False, True):
        ta, tb = (tip_a, tip_b) if not flip else (tip_b, tip_a)
        place = similarity(ta, (-27, -48), tb, (-27, 48))
        if place(grip)[0] > -27:
            return part(sheet, group, place, tolerance=0.5)
    raise ValueError(group)


frost_parts, frost_arms = Sheet("frost-parts.svg"), Sheet("frost-armory.svg")
fire_parts, fire_arms = Sheet("fire-parts.svg"), Sheet("fire-armory.svg")

baked = {
    "frost": {
        "wolf": wolf(frost_parts, {
            "trunk": {"group": "wolf-trunk-and-tail", "shoulder": (600, 200), "hip": (850, 200), "joinY": 5.6, "cut": 730},
            "head": {"group": "wolf-head", "neck": (335, 195), "at": (4.7, -8.0)},
            "front": {"group": "wolf-front-leg", "top": (1175, 95), "foot": (1135, 268)},
            "rear": {"group": "wolf-rear-leg", "top": (1515, 100), "foot": (1500, 268)},
        }),
    },
    "fire": {
        "wolf": wolf(fire_parts, {
            "trunk": {"group": "wolf-trunk-and-tail", "shoulder": (600, 190), "hip": (835, 190), "joinY": 5.6, "cut": 720},
            "head": {"group": "wolf-head", "neck": (330, 190), "at": (4.8, -8.0)},
            "front": {"group": "wolf-front-leg", "top": (1215, 85), "foot": (1150, 262)},
            "rear": {"group": "wolf-rear-leg", "top": (1530, 80), "foot": (1510, 262)},
        }),
    },
}

# The skeleton's body is on the tree child's rig, and the armory uses the tool bone's origin as its grip.
soldier = {
    "torso": {"group": "soldier-torso", "pelvis": (705, 470), "neck": (700, 338)},
    "arm": {"group": "soldier-arm", "shoulder": (1185, 352), "elbow": (1208, 452), "wrist": (1112, 482), "fist": (1080, 490)},
    "leg": {"group": "soldier-leg", "hip": (1540, 355), "knee": (1490, 425), "ankle": (1510, 505), "sole": 535},
}
baked["modular"] = {
    "frost": {"soldier": modular(frost_parts, soldier)},
    "arms": {
        "sword": weapon(frost_arms, "sword", nearest_grip(frost_arms, (390, 400)), (50, 32), axis=(1, 0)),
        "axe": weapon(frost_arms, "axe", nearest_grip(frost_arms, (805, 338)), (715, 95), axis=(1, 0)),
        "spear": weapon(frost_arms, "spear", nearest_grip(frost_arms, (1283, 315)), (1000, 22), axis=(1, 0)),
        "shield": weapon(frost_arms, "shield", nearest_grip(frost_arms, (265, 772)), (265, 566), axis=(0, -1)),
        "bow": bow_module(frost_arms, "bow", nearest_grip(frost_arms, (765, 745)), (545, 545), (715, 985)),
        "fireSpear": weapon(fire_arms, "spear", nearest_grip(fire_arms, (1418, 414)), (1048, 44), axis=(1, 0)),
        "fireBow": bow_module(fire_arms, "bow", nearest_grip(fire_arms, (667, 310)), (492, 32), (975, 462)),
    },
}

output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")


def count(fills):
    return sum(len(loop) for fill in fills for loop in fill["loops"])


for family in ("frost", "fire"):
    for body, entry in [*baked[family].items(), *baked["modular"].get(family, {}).items()]:
        print(family, body, {name: (len(fills), count(fills)) for name, fills in entry["parts"].items()})
print("arms", {name: (len(fills), count(fills)) for name, fills in baked["modular"]["arms"].items()})

if "--preview" in sys.argv:
    # Check the baked wolf cuts before the game puts them on the running rig.
    from PIL import Image, ImageDraw
    folder = Path(sys.argv[sys.argv.index("--preview") + 1])
    folder.mkdir(parents=True, exist_ok=True)
    order = ["leg.hl.1", "leg.fl.1", "hips", "leg.hr.1", "chest", "leg.fr.1", "head"]
    for family in ("frost", "fire"):
        im = Image.new("RGB", (900, 900), (120, 160, 90))
        d = ImageDraw.Draw(im)
        for name in order:
            for fill in baked[family]["wolf"]["parts"][name]:
                material, side = fill["ink"].split(".")
                for loop in fill["loops"]:
                    d.polygon([(520 + x * 45, 860 + y * 45) for x, y in loop], fill=tuple(palette[material][side]))
        d.line([(0, 860), (900, 860)], fill=(0, 0, 0))
        im.save(folder / f"{family}-wolf.png")
