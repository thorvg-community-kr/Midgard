"""Bake Odin: cut Codex's kit of sheet 07's Odin into the paper doll the renderer draws.

From the repository root: python3 studies/odin-kit/bake.py [--preview]

Reads standing.svg (the reviewed standing figure of sheet 07, traced and registered as layers), kit.svg (the
complete pieces, for the spear arm's whole sleeve) and rig.json (Codex's manifest for this role), all copied
unchanged from artifacts/art-refactor/vectors/units/kits, and writes packages/native-renderer/src/assets/odin.json.
Nothing is redrawn: every outline is the trace's own, cut into chords (ThorVG flattens a curve again on every
move). Coordinates are sheet pixels, x the way he faces, y down, about the middle of his feet on the ground; each
part that turns is written about its own pivot. An ink is a palette material, lit tone or `.shade`.
"""
import json
import math
import re
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
output = here.parents[1] / "packages/native-renderer/src/assets/odin.json"
rig = json.loads((here / "rig.json").read_text())
# Codex's spot inks as materials of the one palette: indigo is Odin's alone.
inks = {
    "#2e2d56": "woad.shade", "#5b5b9a": "woad", "#f7e0c3": "limewash", "#bfad9d": "limewash.shade",
    "#fdb47d": "skinFair", "#c37b53": "skinFair.shade", "#da9626": "bronze", "#b87314": "bronze.shade",
}
# The standing figure in its own drawing: the middle of the feet on the ground line, the crown of the hat.
origin = (185, 630)
crown = 96
# Joints, read from the manifest's sockets and the registered layers (standing.svg pixels).
pivots = {
    "farHip": (214, 484), "nearHip": (125, 494), "hips": (170, 489), "neck": (205, 300),
    # The spear hand at rest and the shoulder its sleeve comes from under the cloak.
    "hand": (310, 374), "shoulder": (240, 300),
}
tolerance = 0.5


def parse(d):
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


def rings(d, shift, about, turn=0.0):
    """A path as closed polylines [x, y, ...] moved by `shift`, written about `about` and turned by `turn`."""
    out = []
    c, s = math.cos(turn), math.sin(turn)
    for contour in parse(d):
        points, at = [tuple(contour[0])], tuple(contour[0])
        for p in contour[1:]:
            if len(p) == 2:
                points.append(tuple(p))
            else:
                for k in range(1, 9):
                    u = k / 8
                    points.append(tuple((1 - u) ** 3 * at[j] + 3 * (1 - u) ** 2 * u * p[j] + 3 * (1 - u) * u * u * p[2 + j]
                                        + u ** 3 * p[4 + j] for j in (0, 1)))
            at = tuple(p[-2:])
        if math.dist(points[0], points[-1]) < 0.05:
            points.pop()
        kept = thin(points, tolerance)
        if len(kept) >= 3:
            ring = []
            for x, y in kept:
                x, y = x + shift[0] - about[0], y + shift[1] - about[1]
                ring += [round(c * x - s * y, 1), round(s * x + c * y, 1)]
            out.append(ring)
    return out


def fills(paths, shift, about, turn=0.0):
    """Paths as fills in paint order; neighbours of one ink share a fill."""
    out = []
    for fill, d in paths:
        ink = inks[fill]
        cut = rings(d, shift, about, turn)
        if out and out[-1]["ink"] == ink:
            out[-1]["rings"] += cut
        else:
            out.append({"ink": ink, "rings": cut})
    return out


standing = (here / "standing.svg").read_text()
layers = {}
for name, tx, ty, body in re.findall(r'<g id="([^"]+)" transform="translate\(([-\d.]+) ([-\d.]+)\)">(.*?)</g>', standing, flags=re.S):
    layers[name] = ((float(tx), float(ty)), re.findall(r'<path id="[^"]+" fill="([^"]+)" d="([^"]+)"', body))
assert list(layers) == rig["standingDrawOrder"], "the registered layers are not in the manifest's order"

# Where each layer turns: the legs about their hips, spear and hand about the hand; the rest ride the trunk.
about = {"far_leg": "farHip", "near_leg": "nearHip", "spear": "hand", "far_hand": "hand"}
names = {"far_leg": "farLeg", "near_leg": "nearLeg", "body": "body", "far_arm": "armRest", "near_arm": "nearArm",
         "cloak": "cloak", "head": "head", "hair": "hair", "beard": "beard", "hat": "hat", "spear": "spear", "far_hand": "hand"}
baked = {
    "height": origin[1] - crown,
    "pivots": {name: [x - origin[0], y - origin[1]] for name, (x, y) in pivots.items()},
    "layers": {},
}
for name, (shift, paths) in layers.items():
    baked["layers"][names[name]] = fills(paths, shift, pivots[about[name]] if name in about else origin)

# The spear arm's whole sleeve, from the kit's complete piece: written about its grip with the shoulder socket
# straight up (-y), so the renderer turns it from the hand toward the shoulder. Its mitten is the standing hand.
kit = (here / "kit.svg").read_text()
arm = next(part for part in rig["parts"] if part["slot"] == "far_arm")
piece = re.search(r'<g id="piece-far_arm">(.*?)</g>', kit, flags=re.S)[1]
sleeve = [(fill, d) for fill, d in re.findall(r'<path id="[^"]+" fill="([^"]+)" d="([^"]+)"', piece) if inks[fill].startswith("woad")]
grip = (arm["box"][0] + arm["gripInPart"][0], arm["box"][1] + arm["gripInPart"][1])
socket = (arm["box"][0] + arm["upperSocketInPart"][0], arm["box"][1] + arm["upperSocketInPart"][1])
upright = -math.pi / 2 - math.atan2(socket[1] - grip[1], socket[0] - grip[0])
baked["layers"]["sleeve"] = fills(sleeve, (0, 0), grip, upright)
baked["sleeveLength"] = round(math.dist(grip, socket), 1)

output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print({name: (len(layer), sum(len(r) // 2 for f in layer for r in f["rings"])) for name, layer in baked["layers"].items()},
      "fills:", sum(len(layer) for layer in baked["layers"].values()), "bytes:", output.stat().st_size)

if "--preview" in sys.argv:
    # The standing doll as the renderer assembles it at rest, beside nothing: to lay over Codex's standing/odin.png.
    palette = json.loads((here.parents[1] / "packages/content/assets/midgard-palette.json").read_text())

    def colour(ink):
        name, _, tone = ink.partition(".")
        return "#%02x%02x%02x" % tuple(palette[name]["shade" if tone else "lit"])

    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="366" height="637" viewBox="0 0 366 637">']
    for name in ("farLeg", "nearLeg", "body", "armRest", "nearArm", "cloak", "head", "hair", "beard", "hat", "spear", "hand"):
        source = next(k for k, v in names.items() if v == name)
        ax, ay = pivots[about[source]] if source in about else origin
        for fill in baked["layers"][name]:
            d = "".join("M" + " ".join(f"{ring[i] + ax} {ring[i + 1] + ay}" for i in range(0, len(ring), 2)) + "Z" for ring in fill["rings"])
            svg.append(f'<path fill="{colour(fill["ink"])}" d="{d}"/>')
    svg.append("</svg>")
    preview = here.parents[1] / "artifacts/refactor/sprout-art/odin-doll-preview.svg"
    preview.write_text("\n".join(svg))
    print("preview:", preview)
