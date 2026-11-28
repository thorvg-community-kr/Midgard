"""Bake the tree children: Codex's folk, traced, as data the renderer assembles.

From the repository root: python3 studies/sprouts/bake.py [--preview out.png]

Reads, beside this file and copied from artifacts/art-refactor/vectors/folk: folk-parts.svg (sheet 05, the 22 cut
parts, unchanged), folk-rig.json (the manifest, trimmed to the keys read here) and folk-puff.svg (the `gone` key of
sheet 06). Writes packages/native-renderer/src/assets/sprouts.json.

Nothing is drawn here: every outline is Codex's trace, carried by the manifest's own matrices to where its
standing recipes put it. One person; a style of tree is a haircut and a set of inks; what is worn and held are
parts of their own, and a make (wood, stone, iron) is two inks for an item's working face.

A part is pieces in paint order. A piece: `ink` (a role of the style: skin, cloth, hair; of the make: work; or a
palette tone), `fill` (the fill it joins up close), `far` (the fill it joins from the usual zoom outward; absent,
it is too small to draw there), `lead` (its ink colours that far fill; a held item's `whole` is the one ink it takes
in a crowd) and its outline cut into chords at two
finenesses. Coordinates are design units (a person stands 96 tall), x the way it faces, y down, the feet at the
origin. A leg is written about its hip, an arm about its shoulder, a held item about its grip and the shield about
its mount, so the renderer only turns and places them.
"""
import json
import math
import re
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/sprouts.json"
rig = json.loads((here / "folk-rig.json").read_text())
sheet = (here / "folk-parts.svg").read_text()
palette = json.loads((root / "packages/content/assets/midgard-palette.json").read_text())
# The ground line and the middle of the two boots in the manifest's design space.
origin = (44, 96)

# Codex's spot inks are palette tones already; the bake only checks that they still are.
tones = {}
for number, ink in rig["inks"].items():
    if ink["material"] == "paper":
        continue
    material, _, tone = ink["material"].partition(".")
    if palette[material][tone or "lit"] != ink["rgb"]:
        raise SystemExit(f"ink {number} is no longer the palette's {ink['material']}")
    tones[int(number)] = material if tone in ("", "lit") else f"{material}.shade"
# The source inks that stand for a role: the head's and arm's skin, the tunic's cloth, an item's working face.
SKIN, CLOTH, WORK = (1, 2), (5, 6), (11, 12)
EYE = 13
# The engine's kinds of tree, in its order, and Codex's style for each.
styles = {"greenFir": "fir", "russetFir": "russet", "snowTree": "snow", "snag": "snag"}
# How a held thing is used: the pose of its work and of its blow.
uses = {"axe": "swing", "pick": "swing", "hammer": "tap", "club": "swing", "sword": "cut", "spear": "thrust",
        "bow": "shoot", "maul": "heavy"}
# The engine's item looks (`ItemSpec.visual`, and `logs` for carried wood) and the part that shows each. A list is
# by make: the wooden club is the club, a stone or iron mace the maul. The kit has no hoe, shovel, sickle, knife,
# saw, chisel, can or staff: each takes the nearest silhouette.
items = {
    "axe": "axe", "pickaxe": "pick", "hoe": "pick", "shovel": "pick", "hammer": "hammer", "sickle": "hammer",
    "knife": "hammer", "saw": "hammer", "chisel": "hammer", "wateringCan": "hammer",
    "sword": "sword", "mace": ["club", "maul", "maul"], "staff": "club", "spear": "spear", "bow": "bow", "logs": "load",
}


def parse(d):
    """SVG path data with absolute M, L, C, Z to contours: a start, then line ends or cubic triples."""
    contours = []
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(n) for n in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", args)]
        if op == "M":
            contours.append([v[:2]])
        else:
            step = 2 if op == "L" else 6
            for i in range(0, len(v), step):
                contours[-1].append(v[i:i + step])
    return contours


def paths_of(svg):
    return {m[1]: parse(m[2]) for m in re.finditer(r'<path id="([^"]+)" fill="[^"]*" d="([^"]*)"', svg)}


paths = paths_of(sheet)


def carried(contours, m, about):
    """Contours from a part's source pixels (two a design unit) through an SVG matrix, written about `about`."""
    a, b, c, d, e, f = m
    return [[[v for i in range(0, len(p), 2)
              for v in (a * p[i] / 2 + c * p[i + 1] / 2 + e - about[0], b * p[i] / 2 + d * p[i + 1] / 2 + f - about[1])]
             for p in contour] for contour in contours]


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


# ThorVG flattens a curve again whenever its shape moves, so the renderer is given the outlines already cut into
# chords: `fine` holds up close (a chord strays under a third of a pixel at the nearest zoom), `coarse` is for the
# usual zoom and wider, where a person is sixteen pixels tall and a chord strays a sixth of a pixel.
tolerances = {"fine": 0.18, "coarse": 1.0}


def piece(ink, fill, contours, far=None):
    """
    Several pieces share one fill, and a fill is wound, not even-odd: every outer outline runs one way and a hole
    in its own path the other, so two overlapping pieces of one fill never cancel.
    """
    lines = [polyline(c) for c in contours]
    wound = []
    for i, points in enumerate(lines):
        hole = sum(inside(points[0], other) for j, other in enumerate(lines) if j != i) % 2 == 1
        if (area(points) < 0) != hole:
            points = points[::-1]
        wound.append(points)
    out = {"ink": ink, "fill": fill}
    if far:
        out["far"] = far
    for name, tolerance in tolerances.items():
        out[name] = [[round(v, 1) for point in kept for v in point]
                     for kept in (thin(points, tolerance) for points in wound) if len(kept) >= 3]
    out["_area"] = sum(abs(area(points)) for points in wound)
    return out


def lead(pieces):
    """In each far fill, the piece of the largest area gives the colour. Returns the ink of the largest of them all."""
    for far in {p.get("far") for p in pieces} - {None}:
        max((p for p in pieces if p.get("far") == far), key=lambda p: p["_area"])["lead"] = True
    whole = max((p for p in pieces if p.get("far")), key=lambda p: p["_area"], default=None)
    for p in pieces:
        del p["_area"]
    return whole and whole["ink"]


def source(part):
    """A part's paths in paint order with their source ink numbers."""
    entry = rig["parts"][part]
    return [(entry["sourceInkByPathId"][i], paths[i]) for i in entry["pathIds"]]


def draw(recipe, slot):
    return next(d for d in rig["standingRecipes"][recipe]["draws"] if d["slot"] == slot)


def rel(point, about=origin):
    return [round(point[0] - about[0], 2), round(point[1] - about[1], 2)]


def turn(matrix):
    return round(math.atan2(matrix[1], matrix[0]), 4)


def role(number, roles):
    """A source ink as a role's name, or as its palette tone."""
    for name, (lit, shade) in roles.items():
        if number == lit:
            return name
        if number == shade:
            return f"{name}.shade"
    return tones[number]


identity = [1, 0, 0, 1, 0, 0]
sockets = rig["sockets"]
bare, armed, guarded = "fir-empty-none-iron", "fir-axe-none-iron", "fir-sword-both-iron-shield"
arm_pivot = rig["parts"]["arm"]["localPivotDesign"]
shield_arm = draw(guarded, "near-arm")["matrix"]
baked = {
    "height": rig["units"]["designHeight"],
    "pivots": {
        "hips": rel([(sockets["nearHip"][0] + sockets["farHip"][0]) / 2, sockets["nearHip"][1]]),
        "farHip": rel(sockets["farHip"]), "nearHip": rel(sockets["nearHip"]),
        "shoulder": rel(sockets["shoulder"]), "farShoulder": rel(sockets["farShoulder"]),
        # Behind a shield the near arm reaches across: its shoulder as that recipe places it.
        "shieldShoulder": rel([shield_arm[0] * arm_pivot[0] + shield_arm[2] * arm_pivot[1] + shield_arm[4],
                               shield_arm[1] * arm_pivot[0] + shield_arm[3] * arm_pivot[1] + shield_arm[5]]),
        # The hand, about the shoulder of an arm that is not turned; and where the shield is mounted.
        "hand": rel(rig["parts"]["arm"]["handSocketDesign"], arm_pivot),
        "shield": rel(sockets["forearm"]),
    },
    # How each arm is turned in the standing recipes: hanging, holding an item, and behind the shield.
    "stance": {
        "nearRest": turn(draw(bare, "near-arm")["matrix"]), "nearHold": turn(draw(armed, "near-arm")["matrix"]),
        "nearShield": turn(shield_arm), "farRest": turn(draw(bare, "far-arm")["matrix"]),
        "farHold": turn(draw(guarded, "far-arm")["matrix"]),
    },
    "styles": {},
    "makes": {name: {"work": tones[make["workingFace"]], "work.shade": tones[make["workingShade"]]}
              for name, make in rig["makes"].items()},
    "items": items,
    "parts": {},
}
skin, cloth, work = {"skin": SKIN}, {"cloth": CLOTH}, {"work": WORK}


def part(name, pieces, **more):
    whole = lead(pieces)
    baked["parts"][name] = {"pieces": pieces, **more}
    if "use" in more and whole:
        # In a crowd a held item is one fill in the ink of its largest piece.
        baked["parts"][name]["whole"] = whole


# The two legs about their hips, as the stand turns them: cloth, boot and the cloth's shaded edge. From afar a
# leg is one dark shape with its boot (the manifest's own fallback, cloth shade into leather): a walker then
# rewrites one fill, and the tunic never moves with the legs.
for name, slot, pivot in (("legFar", "far-leg", "farHip"), ("legNear", "near-leg", "nearHip")):
    matrix = draw(bare, slot)["matrix"]
    part(name, [piece(role(ink, cloth), {5: "leg", 4: "boot", 6: "leg2"}[ink], carried(contours, matrix, sockets[pivot]),
                      {5: "legs", 4: "legs"}.get(ink)) for ink, contours in source(slot)])
    # The boot's dark leads: from afar a leg is one dark shape.
    for made in baked["parts"][name]["pieces"]:
        if made.get("far"):
            made["lead"] = made["ink"] == "leather.shade"
            if not made["lead"]:
                del made["lead"]
# One arm, about its shoulder: lit when it is in front, in the skin's shade when it hangs behind the body.
arm = [(ink, carried(contours, identity, arm_pivot)) for ink, contours in source("arm")]
part("arm", [piece(role(ink, skin), "arm" if ink == SKIN[0] else "arm2", contours, "skin" if ink == SKIN[0] else None)
             for ink, contours in arm])
part("armBack", [piece("skin.shade", "armBack", contours) for ink, contours in arm])
part("tunic", [piece(role(ink, cloth), "tunic" if ink == CLOTH[0] else "tunic2", carried(contours, draw(bare, "tunic")["matrix"], origin),
                     "cloth" if ink == CLOTH[0] else "cloth2") for ink, contours in source("tunic")])
part("head", [piece("leather.shade" if ink == EYE else role(ink, skin), {1: "skin", 2: "cheek", 13: "eye"}[ink],
                    carried(contours, draw(bare, "head")["matrix"], origin), "skin" if ink == SKIN[0] else None)
              for ink, contours in source("head")])
for style, codex in styles.items():
    spec = rig["styles"][codex]
    hair = {"hair": tuple(spec["hairLitShade"])}
    matrix = draw(f"{codex}-empty-none-iron", spec["hairPart"])["matrix"]
    part(f"hair.{style}", [piece(role(ink, hair), "hair" if ink == hair["hair"][0] else "hair2", carried(contours, matrix, origin), "hair")
                           for ink, contours in source(spec["hairPart"])])
    baked["styles"][style] = {
        "hair": f"hair.{style}",
        "inks": {f"{name}{'.shade' if k else ''}": tones[spec[key][k]]
                 for name, key in (("cloth", "clothLitShade"), ("skin", "skinLitShade"), ("hair", "hairLitShade")) for k in (0, 1)},
    }
# Worn on the crown in place of the hair, and over the tunic.
for name, recipe in (("cap", "fir-cap-none-iron"), ("helmet", "fir-helmet-none-iron")):
    part(name, [piece(role(ink, work), f"hat.{ink}", carried(contours, draw(recipe, name)["matrix"], origin), "hat")
                for ink, contours in source(name)])
part("mail", [piece(role(ink, work), "mail" if ink == WORK[0] else "mail2", carried(contours, draw("fir-mail-none-iron", "mail")["matrix"], origin), "mail")
              for ink, contours in source("mail")])
# The load rides the back, behind everything; its binding is too thin to draw from afar.
part("load", [piece(role(ink, work), f"load.{ink}", carried(contours, draw("fir-load-none-iron", "load")["matrix"], origin),
                    None if ink in WORK else "load") for ink, contours in source("load")], use="carry")
# The shield about its mount on the forearm: one colour for the whole settlement, the boss in its make.
part("shield", [piece(role(ink, work), f"shield.{ink}", carried(contours, identity, rig["parts"]["shield"]["localPivotDesign"]),
                      None if ink in WORK else "shield") for ink, contours in source("shield")])
# What a hand holds, about its grip, upright as the stand holds it; `aim` is the way its working end points.
for name, use in uses.items():
    grip = rig["parts"][name]["localPivotDesign"]
    cut = [(ink, carried(contours, identity, grip)) for ink, contours in source(name)]
    tip = max((point for _, contours in cut for contour in contours for point in polyline(contour)), key=lambda p: math.hypot(*p))
    part(name, [piece(role(ink, work), f"item.{ink}", contours, "blade" if ink in WORK else "haft") for ink, contours in cut],
         use=use, aim=round(math.atan2(tip[1], tip[0]), 3), reach=round(math.hypot(*tip), 1))
# The little puff where one ends: the `gone` key, about the middle of its foot.
puff = paths_of((here / "folk-puff.svg").read_text())
points = [p for contours in puff.values() for c in contours for p in polyline(c)]
foot = ((min(p[0] for p in points) + max(p[0] for p in points)) / 4, max(p[1] for p in points) / 2)
part("puff", [piece(tones[int(name.rsplit("-", 1)[1])], f"puff.{i}", carried(contours, identity, foot), f"puff.{i}")
              for i, (name, contours) in enumerate(puff.items())])

output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print({name: len(p["pieces"]) for name, p in baked["parts"].items()}, "bytes:", output.stat().st_size)
print("stance", baked["stance"], "pivots", baked["pivots"])

if "--preview" in sys.argv:
    # The stand of each style and a few outfits, assembled as the renderer does, to check the bake by eye.
    from PIL import Image, ImageDraw
    k, outfits = 4, [(), ("axe",), ("sword", "shield"), ("bow", "helmet"), ("maul", "mail", "cap"), ("load",)]
    image = Image.new("RGB", (len(outfits) * 110 * k, 4 * 140 * k), tuple(rig["inks"]["0"]["rgb"]))
    pen = ImageDraw.Draw(image)
    pv, st = baked["pivots"], baked["stance"]

    def colour(ink, style, make="iron"):
        name = baked["styles"][style]["inks"].get(ink) or baked["makes"][make].get(ink) or ink
        material, _, tone = name.partition(".")
        return tuple(palette[material][tone or "lit"])

    for r, style in enumerate(baked["styles"]):
        for c, outfit in enumerate(outfits):
            ox, oy = (c * 110 + 45) * k, (r * 140 + 125) * k

            def put(name, at=(0, 0), angle=0.0, tone=None):
                cs, sn = math.cos(angle), math.sin(angle)
                for p in baked["parts"][name]["pieces"]:
                    for ring in p["fine"]:
                        pen.polygon([(ox + (cs * ring[i] - sn * ring[i + 1] + at[0]) * k, oy + (sn * ring[i] + cs * ring[i + 1] + at[1]) * k)
                                     for i in range(0, len(ring), 2)], fill=colour(tone or p["ink"], style))

            held = next((i for i in outfit if i in uses), None)
            shield = "shield" in outfit
            if "load" in outfit:
                put("load")
            put("legFar", pv["farHip"])
            put("legNear", pv["nearHip"])
            if not shield:
                put("armBack", pv["farShoulder"], st["farRest"])
            put("tunic")
            if "mail" in outfit:
                put("mail")
            put("head")
            put(next((h for h in ("cap", "helmet") if h in outfit), baked["styles"][style]["hair"]))
            shoulder, angle = (pv["farShoulder"], st["farHold"]) if shield else (pv["shoulder"], st["nearHold"] if held else st["nearRest"])
            hand = (shoulder[0] + math.cos(angle) * pv["hand"][0] - math.sin(angle) * pv["hand"][1],
                    shoulder[1] + math.sin(angle) * pv["hand"][0] + math.cos(angle) * pv["hand"][1])
            if held:
                put(held, hand)
            put("arm", shoulder, angle)
            if shield:
                put("arm", pv["shieldShoulder"], st["nearShield"])
                put("shield", pv["shield"])
    image.save(sys.argv[sys.argv.index("--preview") + 1])
