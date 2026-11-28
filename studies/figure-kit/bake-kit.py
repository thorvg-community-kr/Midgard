# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26", "pillow>=10.1"]
# ///
"""Bake the figure kit: trace the neutral two-tone parts sheet, place each part on the skeleton, add the
hand-drawn parts and write packages/native-renderer/src/assets/figures/kit.json.

Run from anywhere:
  uv run --script studies/figure-kit/bake-kit.py /path/to/aurum/tools/vectorize/vectorize.py [--preview]

The sheet is sources/08-two-tone-kit.png (lit ink and shade ink on white). Coordinates in the kit are figure
units: feet at the origin, +x the way the figure faces, y down, the neck 11 units up. Each piece names the bone
that carries it; an ink is `role` (lit tone) or `role.shade`. The role `main` takes the dye of the part's slot,
`skin`, `hair` and `trim` take the person's, anything else is a material of the palette.
"""
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/figures/kit.json"
tool_rest = (0.6, -0.8)
# The skeleton a person stands on (HumanoidBuild in humanoid-rig.ts); the kit carries it so art and bones agree.
skeleton = {"hip": 5.4, "chest": 8, "neck": 11, "shoulder": 3.0, "shoulderDrop": 1, "upperArm": 2.9, "forearm": 3.2,
            "stance": 1.7, "knee": 2.9, "ankle": 0.6}
# The wrist of the tool hand and of the far hand at rest.
near_hand, far_hand = (3.0, -3.9), (-3.0, -3.9)


def trace(vectorize: Path, name: str = "08-two-tone-kit") -> list[tuple[str, list[list[list[float]]], tuple[float, float, float, float]]]:
    """A sheet's fills in paint order: (ink, contours, box)."""
    with tempfile.TemporaryDirectory() as tmp:
        sheet = np.asarray(Image.open(here / f"sources/{name}.png").convert("RGBA")).copy()
        paper = np.median(sheet[:15, :100, :3].reshape(-1, 3), axis=0)
        sheet[(np.abs(sheet[..., :3].astype(int) - paper) <= 20).all(axis=2), 3] = 0
        keyed, svg = Path(tmp) / "kit.png", Path(tmp) / "kit.svg"
        Image.fromarray(sheet).save(keyed)
        subprocess.run(["uv", "run", "--script", str(vectorize), str(keyed), "-o", str(svg),
                        "--colors", "2", "--lines", "fill", "--detail", "0.5"], check=True)
        text = svg.read_text()
        (here / f"{name}.svg").write_text(text)
    fills = []
    for swatch, d in re.findall(r'<path id="fill-\d+-s(\d)"[^>]* d="([^"]+)"', text):
        contours = parse(d)
        xs = [v for c in contours for p in c for v in p[0::2]]
        ys = [v for c in contours for p in c for v in p[1::2]]
        fills.append(("lit" if swatch == "0" else "shade", contours, (min(xs), min(ys), max(xs), max(ys))))
    return fills


def parse(d: str) -> list[list[list[float]]]:
    """SVG path data with absolute M, L, C, Z to contours: a move, then line ends or cubic triples."""
    contours: list[list[list[float]]] = []
    for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        values = [float(v) for v in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", args)]
        if op == "M":
            contours.append([values[:2]])
        elif op == "L":
            for i in range(0, len(values), 2):
                contours[-1].append(values[i:i + 2])
        elif op == "C":
            for i in range(0, len(values), 6):
                contours[-1].append(values[i:i + 6])
    for contour in contours:
        # The tracer ends on a segment back to the start.
        if len(contour) > 2 and all(abs(a - b) < 0.02 for a, b in zip(contour[-1][-2:], contour[0])):
            if len(contour[-1]) == 2:
                contour.pop()
    return contours


def similarity(p1, p2, q1, q2, flip=False):
    """The turn, scale and shift that carries p1 to q1 and p2 to q2 (mirrored across the line when `flip`)."""
    px, py, qx, qy = p2[0] - p1[0], p2[1] - p1[1], q2[0] - q1[0], q2[1] - q1[1]
    scale = math.hypot(qx, qy) / math.hypot(px, py)
    turn = math.atan2(qy, qx) - math.atan2(py, px)
    c, s = math.cos(turn) * scale, math.sin(turn) * scale

    def carry(x, y):
        x, y = x - p1[0], y - p1[1]
        if flip:
            # Mirror across the source line before turning.
            length = math.hypot(px, py)
            ux, uy = px / length, py / length
            along, across = x * ux + y * uy, -x * uy + y * ux
            x, y = along * ux + across * uy, along * uy - across * ux
        return q1[0] + c * x - s * y, q1[1] + s * x + c * y

    return carry


def placed(contours, carry):
    return [[[round(v, 2) for i in range(0, len(p), 2) for v in carry(p[i], p[i + 1])] for p in c] for c in contours]


def fit(box, left, top, width):
    """Scale a sheet box to `width` figure units with its top left at (left, top)."""
    k = width / (box[2] - box[0])
    return similarity((box[0], box[1]), (box[2], box[1]), (left, top), (left + width, top))


def hand(d: str):
    return [[[round(v, 2) for v in p] for p in c] for c in parse(d)]


def oval(cx, cy, rx, ry=None):
    ry, k = rx if ry is None else ry, 0.5523
    return hand(f"M{cx - rx} {cy}C{cx - rx} {cy - ry * k} {cx - rx * k} {cy - ry} {cx} {cy - ry}"
                f"C{cx + rx * k} {cy - ry} {cx + rx} {cy - ry * k} {cx + rx} {cy}"
                f"C{cx + rx} {cy + ry * k} {cx + rx * k} {cy + ry} {cx} {cy + ry}"
                f"C{cx - rx * k} {cy + ry} {cx - rx} {cy + ry * k} {cx - rx} {cy}Z")


def capsule(ax, ay, bx, by, ra, rb=None):
    """A limb from a to b, rounded at both ends, `ra` thick at a and `rb` at b."""
    rb = ra if rb is None else rb
    length = math.hypot(bx - ax, by - ay)
    ux, uy = (bx - ax) / length, (by - ay) / length
    nx, ny, k = -uy, ux, 0.5523
    p = lambda x, y: f"{x:.3f} {y:.3f}"
    return hand(
        f"M{p(ax + nx * ra, ay + ny * ra)}L{p(bx + nx * rb, by + ny * rb)}"
        f"C{p(bx + nx * rb + ux * rb * k * 2.4, by + ny * rb + uy * rb * k * 2.4)} "
        f"{p(bx - nx * rb + ux * rb * k * 2.4, by - ny * rb + uy * rb * k * 2.4)} {p(bx - nx * rb, by - ny * rb)}"
        f"L{p(ax - nx * ra, ay - ny * ra)}"
        f"C{p(ax - nx * ra - ux * ra * k * 2.4, ay - ny * ra - uy * ra * k * 2.4)} "
        f"{p(ax + nx * ra - ux * ra * k * 2.4, ay + ny * ra - uy * ra * k * 2.4)} {p(ax + nx * ra, ay + ny * ra)}Z")


# ---- The sheet: where each part sits (pixels), and how it lands on the figure --------------------------------
# cell: left, top, right, bottom on the sheet. Every fill whose centre lies in the cell belongs to the part.
cells = {
    "head": (180, 0, 370, 210), "swept": (470, 0, 715, 180), "bob": (795, 0, 1030, 192), "bun": (1110, 0, 1355, 190),
    "beardShort": (85, 245, 260, 370), "beardLong": (345, 222, 525, 400), "hood": (570, 205, 822, 396),
    "helmet": (875, 225, 1115, 372), "hat": (1140, 208, 1462, 372),
    "tunic": (45, 400, 305, 612), "robe": (348, 400, 590, 628), "cloak": (650, 400, 932, 648),
    "arm": (998, 400, 1165, 600), "leg": (1270, 392, 1432, 620),
    "shield": (45, 622, 280, 852), "axe": (335, 632, 555, 864), "pick": (628, 640, 862, 846),
    "hammer": (952, 640, 1128, 838), "spear": (1182, 624, 1498, 840),
    "bow": (72, 848, 428, 1004), "staff": (548, 808, 656, 1024), "lyre": (778, 832, 1004, 1024),
    "sword": (1098, 872, 1462, 990),
}


# Sheet 09 (more hair, beards and headgear): each part's cell, and where the top left of the bare head it was
# drawn for would lie on that sheet. The head is placed exactly as the head of sheet 08, so the parts drop onto it.
more_cells = {
    "crop": (195, 95, 370, 245), "fall": (505, 95, 690, 260), "braid": (830, 95, 1015, 280), "ponytail": (1140, 90, 1360, 260),
    "twinBraids": (185, 325, 360, 505), "curly": (490, 325, 690, 495), "topknot": (845, 325, 1010, 440), "loose": (1140, 325, 1360, 505),
    "chinBeard": (218, 565, 340, 678), "roundBeard": (520, 560, 670, 690), "forkedBeard": (848, 558, 995, 690),
    "braidedBeard": (1185, 545, 1320, 715),
    "softCap": (175, 770, 365, 910), "kerchief": (485, 775, 695, 910), "circlet": (828, 802, 1010, 882),
}
# The middle of each part's crown on sheet 09 and where that point sits on the kit's head. Codex drew these a
# little smaller than the bare head of sheet 08, so they are set 1.3 times larger to close over the skull.
more_crowns = {
    "crop": (280, 108, -20.5), "fall": (608, 108, -20.5), "braid": (928, 108, -20.5), "ponytail": (1282, 116, -20.4),
    "twinBraids": (272, 337, -20.5), "curly": (600, 337, -20.8), "topknot": (930, 362, -19.9), "loose": (1272, 337, -20.5),
    "softCap": (274, 782, -20.9), "kerchief": (612, 787, -20.7), "circlet": (919, 812, -18.2),
}
crown_x, crown_scale = 0.2, 1.3 * 8.8 / 175


def build(fills, more, preview: bool) -> dict:
    def sheet(name):
        if name in more_cells:
            l, t, r, b = more_cells[name]
            mine = [f for f in more if l <= (f[2][0] + f[2][2]) / 2 <= r and t <= (f[2][1] + f[2][3]) / 2 <= b]
            if not mine:
                raise SystemExit(f"No traced fill in the cell of {name}")
            return mine, (min(f[2][0] for f in mine), min(f[2][1] for f in mine), max(f[2][2] for f in mine), max(f[2][3] for f in mine))
        l, t, r, b = cells[name]
        mine = [f for f in fills if l <= (f[2][0] + f[2][2]) / 2 <= r and t <= (f[2][1] + f[2][3]) / 2 <= b]
        if not mine:
            raise SystemExit(f"No traced fill in the cell of {name}")
        box = (min(f[2][0] for f in mine), min(f[2][1] for f in mine), max(f[2][2] for f in mine), max(f[2][3] for f in mine))
        return mine, box

    def inks(name, carry, role="main", pick=None):
        """The part's fills as inks. `pick(index, ink, box)` may send a fill to another role or drop it (None)."""
        out: dict[str, list] = {}
        mine, _ = sheet(name)
        for index, (ink, contours, box) in enumerate(mine):
            to = pick(index, ink, box) if pick else role
            if to is None:
                continue
            out.setdefault(to if ink == "lit" else to + ".shade", []).extend(placed(contours, carry))
        # Lit first, its shade over it.
        return dict(sorted(out.items(), key=lambda item: (item[0].split(".")[0] != role, item[0].split(".")[0], item[0].endswith(".shade"))))

    def scaled(name, left, top, width):
        return fit(sheet(name)[1], left, top, width)

    def held(name, grip, tip, length, at=near_hand, flip=False):
        """A prop in the tool hand: `grip` on the sheet goes to the wrist, `tip` up the rest line `length` away."""
        return similarity(grip, tip, at, (at[0] + tool_rest[0] * length, at[1] + tool_rest[1] * length), flip)

    parts: dict[str, dict] = {}

    def part(name, slot, *pieces):
        parts[name] = {"slot": slot, "pieces": list(pieces)}

    def piece(bone, pivot, ink_map, layer="front"):
        return {"bone": bone, "pivot": list(pivot), "layer": layer, "inks": ink_map}

    neck = (0, -11)
    # ---- Head, hair, beards, headgear: all ride the head bone, which turns about the neck.
    eye = {"eye": oval(2.35, -15.0, 0.52, 0.62)}
    part("head", "head", piece("head", neck, {**inks("head", scaled("head", -4.0, -19.7, 8.8), "skin"), **eye}))
    part("swept", "hair", piece("head", neck, inks("swept", scaled("swept", -6.4, -20.9, 10.9), "hair")))
    part("bob", "hair", piece("head", neck, inks("bob", scaled("bob", -5.6, -20.6, 9.9), "hair")))
    part("bun", "hair", piece("head", neck, inks("bun", scaled("bun", -7.2, -21.0, 11.6), "hair")))
    part("beardShort", "beard", piece("head", neck, inks("beardShort", scaled("beardShort", -1.9, -14.3, 6.4), "hair")))
    part("beardLong", "beard", piece("head", neck, inks("beardLong", scaled("beardLong", -1.8, -14.6, 6.6), "hair")))
    # Odin's beard: the same locks grown to the chest, a clear pale shape against the cloak.
    part("beardGreat", "beard", piece("head", neck, inks("beardLong", scaled("beardLong", -3.4, -15.4, 9.6), "hair")))
    part("hood", "headgear", piece("head", neck, inks("hood", scaled("hood", -7.4, -22.0, 13.2))))
    part("helmet", "headgear", piece("head", neck, inks("helmet", scaled("helmet", -4.9, -21.0, 10.4))))
    part("cap", "headgear", piece("head", neck, inks("helmet", scaled("helmet", -4.7, -20.6, 9.8))))
    part("hat", "headgear", piece("head", neck, inks("hat", scaled("hat", -9.4, -24.4, 19.6))))

    # ---- Sheet 09: hair and headgear drawn for the same bare head, beards fitted under its nose.
    def on_head(name):
        cx, top, y = more_crowns[name]
        return similarity((cx, top), (cx + 100, top), (crown_x, y), (crown_x + 100 * crown_scale, y))

    for name in ("crop", "fall", "braid", "ponytail", "twinBraids", "curly", "topknot", "loose"):
        part(name, "hair", piece("head", neck, inks(name, on_head(name), "hair")))
    for name in ("softCap", "kerchief", "circlet"):
        part(name, "headgear", piece("head", neck, inks(name, on_head(name))))
    part("chinBeard", "beard", piece("head", neck, inks("chinBeard", scaled("chinBeard", 0.3, -14.3, 4.6), "hair")))
    part("roundBeard", "beard", piece("head", neck, inks("roundBeard", scaled("roundBeard", -1.9, -14.5, 6.3), "hair")))
    part("forkedBeard", "beard", piece("head", neck, inks("forkedBeard", scaled("forkedBeard", -1.9, -14.5, 6.3), "hair")))
    part("braidedBeard", "beard", piece("head", neck, inks("braidedBeard", scaled("braidedBeard", -1.7, -14.7, 5.9), "hair")))

    # ---- Garments: one shape on the chest, the hem hiding the hips.
    # The sheet's two shirts spread their sleeves; the figure's arms are their own parts, so the tunic and the
    # robe are redrawn below as one bell each. The caped cloak is used as traced.
    part("cloak", "torso", piece("chest", (0, -8), inks("cloak", scaled("cloak", -5.4, -12.3, 10.8))))

    # ---- Props in the tool hand, drawn along the rest line of a held tool.
    wood_iron = lambda edge: (lambda i, ink, box: "iron" if (box[0] + box[2]) / 2 > edge else "wood")
    part("axe", "prop", piece("hand.r", near_hand, inks("axe", held("axe", (372, 792), (462, 668), 7.2), "wood",
                                                         lambda i, ink, box: "iron" if box[1] < 700 and box[0] > 410 else "wood")))
    part("pick", "prop", piece("hand.r", near_hand, inks("pick", held("pick", (722, 800), (752, 672), 7.4), "iron")))
    part("hammer", "prop", piece("hand.r", near_hand, inks("hammer", held("hammer", (988, 792), (1052, 700), 6.4), "wood")))
    part("spear", "prop", piece("hand.r", near_hand, inks("spear", held("spear", (1262, 790), (1470, 645), 13.5, (3.0 - 0.6 * 3.5, -3.9 + 0.8 * 3.5)), "wood")))
    part("sword", "prop", piece("hand.r", near_hand, inks("sword", held("sword", (1168, 935), (1452, 922), 14.6, (3.0 - 0.6 * 1.3, -3.9 + 0.8 * 1.3)), "iron",
                                                           lambda i, ink, box: "bronze" if box[2] < 1235 else "iron")))
    part("staff", "prop", piece("hand.r", near_hand, inks("staff", held("staff", (578, 935), (598, 850), 4.6), "wood")))
    part("lyre", "prop", piece("hand.r", near_hand, inks("lyre", scaled("lyre", 2.0, -9.8, 6.2), "bronze")))
    part("shield", "offhand", piece("hand.l", far_hand, inks("shield", scaled("shield", -5.4, -8.8, 8.0), "trim")))

    if preview:
        for name in cells:
            mine, box = sheet(name)
            print(f"{name:11s} {len(mine)} fills  box {tuple(round(v) for v in box)}")
    return parts


def hand_parts(parts: dict) -> None:
    """Parts the sheet does not hold, or holds in one piece where the skeleton needs two."""
    def part(name, slot, *pieces):
        parts[name] = {"slot": slot, "pieces": list(pieces)}

    def piece(bone, pivot, ink_map, layer="front"):
        return {"bone": bone, "pivot": list(pivot), "layer": layer, "inks": ink_map}

    # Legs: a thigh under the hem and a boot that is the whole lower leg, toe ahead.
    def leg(side, x):
        thigh = capsule(x, -5.4, x, -2.8, 1.0)
        boot = hand(f"M{x - 0.9} -2.7C{x - 0.9} -3.3 {x + 0.8} -3.3 {x + 0.8} -2.7L{x + 0.8} -1.8"
                    f"C{x + 1.25} -1.7 {x + 1.5} -1.1 {x + 1.4} -0.4C{x + 1.35} 0.0 {x + 1.15} 0.15 {x + 0.85} 0.15"
                    f"L{x - 0.6} 0.15C{x - 0.85} 0.15 {x - 0.95} -0.1 {x - 0.9} -0.5Z")
        sole = hand(f"M{x - 0.2} -0.95C{x + 0.4} -0.9 {x + 1.0} -0.8 {x + 1.4} -0.4C{x + 1.35} 0.0 {x + 1.15} 0.15 {x + 0.85} 0.15"
                    f"L{x - 0.6} 0.15C{x - 0.85} 0.15 {x - 0.95} -0.1 {x - 0.9} -0.5C{x - 0.7} -0.6 {x - 0.5} -0.9 {x - 0.2} -0.95Z")
        return [piece(f"leg.{side}.1", (x, -5.4), {"boots.shade": thigh}),
                piece(f"leg.{side}.2", (x, -2.9), {"boots": boot, "boots.shade": sole})]

    part("legNear", "legNear", *leg("r", 1.7))
    part("legFar", "legFar", *leg("l", -1.7))

    # Arms: a sleeve from the shoulder and a forearm ending in a mitten.
    def arm(side, x):
        upper = capsule(x, -9.9, x, -7.0, 1.2, 1.05)
        fore = capsule(x, -7.0, x, -4.7, 1.0, 0.9)
        mitten = oval(x + 0.1, -3.9, 1.2, 1.15)
        return [piece(f"arm.{side}.1", (x, -10), {"main": upper}),
                piece(f"arm.{side}.2", (x, -7.1), {"main": fore, "skin": mitten})]

    part("armNear", "armNear", *arm("r", 3.0))
    part("armFar", "armFar", *arm("l", -3.0))

    # Garments are one bell each: narrow under the chin, wide at the hem, the shade a single wedge on the far side.
    def bell(hem, half):
        # Slim: narrower than the head at the shoulder and no wider than it at the hem.
        lit = hand(f"M-2.9 -11.5C-1.6 -12.3 1.6 -12.3 2.9 -11.5C3.6 -9.6 {half} {hem - 3.0} {half} {hem}"
                   f"C{half * 0.5} {hem + 0.7} {-half * 0.5} {hem + 0.7} {-half} {hem}C{-half} {hem - 3.0} -3.6 -9.6 -2.9 -11.5Z")
        shade = hand(f"M2.9 -11.5C3.6 -9.6 {half} {hem - 3.0} {half} {hem}C{half * 0.72} {hem + 0.42} {half * 0.4} {hem + 0.56} {half * 0.12} {hem + 0.56}"
                     f"C{half * 0.42} {hem - 2.6} 2.2 -7.4 1.2 -9.4C1.8 -10.3 2.4 -11.1 2.9 -11.5Z")
        return {"main": lit, "main.shade": shade}

    part("tunic", "torso", piece("chest", (0, -8), bell(-4.7, 3.9)))
    part("longRobe", "torso", piece("chest", (0, -8), bell(-1.9, 4.4)))

    # Back pieces hang from the chest behind everything.
    cloak = hand("M-3.0 -11.8C-1.0 -12.5 1.6 -12.5 3.0 -11.6C3.5 -8.0 3.8 -4.6 3.6 -1.6C1.2 -0.8 -2.8 -0.7 -5.2 -1.4"
                 "C-6.6 -1.8 -7.6 -1.2 -8.4 -0.4C-7.6 -4.2 -5.4 -8.6 -3.0 -11.8Z")
    cloak_shade = hand("M-5.2 -1.4C-6.6 -1.8 -7.6 -1.2 -8.4 -0.4C-7.8 -3.0 -6.5 -5.9 -5.0 -8.6C-4.8 -5.6 -4.2 -3.0 -2.9 -1.0"
                       "C-3.8 -1.1 -4.5 -1.2 -5.2 -1.4Z")
    part("longCloak", "back", piece("chest", (0, -11), {"main": cloak, "main.shade": cloak_shade}, "back"))
    cape = hand("M-3.0 -11.7C-1.0 -12.4 1.4 -12.4 3.0 -11.6C3.4 -9.2 3.6 -6.6 3.4 -4.4C1.0 -3.7 -2.8 -3.6 -5.0 -4.2"
                "C-4.7 -6.8 -4.0 -9.6 -3.0 -11.7Z")
    cape_shade = hand("M-5.0 -4.2C-4.8 -6.2 -4.3 -8.4 -3.7 -10.2C-3.3 -7.8 -2.6 -5.6 -1.5 -3.8C-2.8 -3.8 -4.0 -4.0 -5.0 -4.2Z")
    part("cape", "back", piece("chest", (0, -11), {"main": cape, "main.shade": cape_shade}, "back"))
    pack = hand("M-6.2 -10.6C-6.2 -12.0 -5.3 -12.8 -4.2 -12.8L-3.0 -12.8C-2.0 -12.8 -1.5 -12.1 -1.5 -11.2L-1.5 -6.0"
                "C-1.5 -5.1 -2.1 -4.6 -3.0 -4.6L-4.8 -4.6C-5.7 -4.6 -6.2 -5.2 -6.2 -6.0Z")
    pack_shade = hand("M-6.2 -8.4C-4.8 -7.9 -3.0 -7.9 -1.5 -8.4L-1.5 -6.0C-1.5 -5.1 -2.1 -4.6 -3.0 -4.6L-4.8 -4.6"
                      "C-5.7 -4.6 -6.2 -5.2 -6.2 -6.0Z")
    roll = capsule(-5.6, -13.2, -2.0, -13.2, 0.95)
    part("pack", "back", piece("chest", (0, -11), {"madder": pack, "madder.shade": pack_shade, "linen": roll}, "back"))
    quiver = capsule(-3.8, -5.8, -2.0, -12.0, 1.05, 0.95)
    fletch = oval(-1.7, -13.0, 0.7, 0.9) + oval(-2.9, -12.7, 0.6, 0.8)
    part("quiver", "back", piece("chest", (0, -11), {"leather": quiver, "linen": fletch}, "back"))

    # Props the sheet lacks. All lie on the rest line of a held tool unless they are held level.
    hx, hy = near_hand
    line = lambda a, b: (hx + tool_rest[0] * a - tool_rest[1] * b, hy + tool_rest[1] * a + tool_rest[0] * b)

    def along(points):
        return " ".join(f"{x:.3f} {y:.3f}" for x, y in (line(a, b) for a, b in points))

    pts = along
    shaft = lambda back, ahead, r: capsule(*line(-back, 0), *line(ahead, 0), r)
    # Gungnir: a long plain haft and a broad leaf point. Like every tool it lies on the rest line; the hand
    # that carries it turns it upright.
    leaf = hand(f"M{pts([(21.8, 0)])}C{pts([(19.8, 0.6), (18.0, 1.8), (17.0, 1.9)])}C{pts([(16.2, 1.7), (15.4, 1.0), (14.8, 0.6)])}"
                f"L{pts([(14.8, -0.6)])}C{pts([(15.4, -1.0), (16.2, -1.7), (17.0, -1.9)])}C{pts([(18.0, -1.8), (19.8, -0.6), (21.8, 0)])}Z")
    leaf_shade = hand(f"M{pts([(21.8, 0)])}C{pts([(19.8, 0.6), (18.0, 1.8), (17.0, 1.9)])}C{pts([(16.2, 1.7), (15.4, 1.0), (14.8, 0.6)])}"
                      f"L{pts([(14.8, 0)])}Z")
    collar = capsule(*line(14.3, -0.8), *line(14.3, 0.8), 0.42)
    part("gungnir", "prop", piece("hand.r", near_hand, {"bronze": shaft(7.2, 15.2, 0.5) + collar, "snow": leaf, "snow.shade": leaf_shade}))
    # The bow stands upright ahead of the hand, belly forward; its string is drawn by the game as it is pulled.
    bx, by = hx + 0.2, hy
    bow = hand(f"M{bx - 0.9} {by - 6.6}C{bx + 1.6} {by - 5.6} {bx + 3.3} {by - 2.8} {bx + 3.3} {by}"
               f"C{bx + 3.3} {by + 2.8} {bx + 1.6} {by + 5.6} {bx - 0.9} {by + 6.6}"
               f"C{bx + 0.9} {by + 4.9} {bx + 2.0} {by + 2.4} {bx + 2.0} {by}C{bx + 2.0} {by - 2.4} {bx + 0.9} {by - 4.9} {bx - 0.9} {by - 6.6}Z")
    part("bow", "prop", piece("hand.r", near_hand, {"bronze": bow}))
    # The seer's cap: a soft cone bent over at the tip, with no brim (the brim is Odin's alone).
    cap = hand("M-4.6 -16.6C-4.4 -19.6 -2.6 -22.6 0.2 -24.4C1.6 -25.4 3.4 -26.0 5.2 -25.6C6.6 -25.2 7.2 -24.0 6.8 -22.9"
               "C6.0 -23.6 5.0 -23.6 4.2 -22.8C5.0 -21.0 5.3 -18.9 5.0 -16.9C2.0 -17.9 -1.8 -17.8 -4.6 -16.6Z")
    cap_shade = hand("M4.2 -22.8C5.0 -21.0 5.3 -18.9 5.0 -16.9C3.9 -17.3 2.7 -17.5 1.4 -17.6C2.6 -19.4 3.0 -21.6 2.4 -23.8"
                     "C3.2 -24.6 4.4 -25.2 5.2 -25.6C6.6 -25.2 7.2 -24.0 6.8 -22.9C6.0 -23.6 5.0 -23.6 4.2 -22.8Z")
    band = hand("M-4.6 -16.6C-1.8 -17.8 2.0 -17.9 5.0 -16.9L5.0 -15.9C2.0 -16.9 -1.8 -16.8 -4.6 -15.6Z")
    part("seerCap", "headgear", piece("head", (0, -11), {"main": cap, "main.shade": cap_shade, "bronze": band}))
    # A walking staff and the seer's crescent staff, both upright in the hand.
    part("walkingStaff", "prop", piece("hand.r", near_hand, {"wood": shaft(7.0, 5.2, 0.55)}))
    crescent = hand(f"M{pts([(13.2, -1.9)])}C{pts([(11.0, -2.6), (8.9, -1.4), (8.9, 0)])}C{pts([(8.9, 1.4), (11.0, 2.6), (13.2, 1.9)])}"
                    f"C{pts([(11.6, 1.5), (10.4, 0.9), (10.4, 0)])}C{pts([(10.4, -0.9), (11.6, -1.5), (13.2, -1.9)])}Z")
    part("crescentStaff", "prop", piece("hand.r", near_hand, {"woad": shaft(7.0, 9.3, 0.55) + crescent}))
    # An offering bowl held level before the body.
    bowl = hand(f"M{hx - 1.6} {hy - 1.9}C{hx - 0.4} {hy - 2.5} {hx + 3.0} {hy - 2.5} {hx + 4.2} {hy - 1.9}"
                f"C{hx + 4.1} {hy - 0.4} {hx + 2.9} {hy + 0.5} {hx + 1.3} {hy + 0.5}C{hx - 0.3} {hy + 0.5} {hx - 1.5} {hy - 0.4} {hx - 1.6} {hy - 1.9}Z")
    bowl_in = hand(f"M{hx - 1.2} {hy - 1.85}C{hx - 0.2} {hy - 2.3} {hx + 2.8} {hy - 2.3} {hx + 3.8} {hy - 1.85}"
                   f"C{hx + 2.8} {hy - 1.35} {hx - 0.2} {hy - 1.35} {hx - 1.2} {hy - 1.85}Z")
    part("bowl", "prop", piece("hand.r", near_hand, {"bronze": bowl, "bronze.shade": bowl_in}))
    part("mace", "prop", piece("hand.r", near_hand, {"wood": shaft(1.2, 6.6, 0.45), "stone": oval(*line(7.4, 0), 1.6, 1.6)}))
    for name, head_ink, blade in (("hoe", "iron", [(7.6, -0.4), (8.3, -0.4), (8.3, 2.6), (7.2, 2.6)]),
                                  ("shovel", "iron", [(7.4, -1.3), (10.6, -1.0), (10.6, 1.0), (7.4, 1.3)]),
                                  ("sickle", "iron", None), ("knife", "iron", [(1.4, -0.5), (4.6, -0.1), (4.4, 0.4), (1.4, 0.5)]),
                                  ("saw", "iron", [(1.6, -0.3), (8.4, -0.3), (8.4, 1.5), (1.6, 0.9)]),
                                  ("chisel", "iron", [(2.4, -0.4), (4.4, -0.3), (4.4, 0.3), (2.4, 0.4)])):
        reach = {"hoe": 8.0, "shovel": 7.6, "sickle": 2.2, "knife": 1.5, "saw": 1.8, "chisel": 2.6}[name]
        if blade:
            head = hand(f"M{along(blade[:1])}L{along(blade[1:2])}L{along(blade[2:3])}L{along(blade[3:4])}Z")
        else:
            head = hand(f"M{along([(1.8, -0.4)])}C{along([(4.6, -1.6), (6.2, 0.6), (5.0, 3.0)])}C{along([(5.2, 1.2), (4.2, 0.2), (1.8, 0.5)])}Z")
        part(name, "prop", piece("hand.r", near_hand, {"wood": shaft(1.2, reach, 0.42), head_ink: head}))
    can = hand(f"M{hx - 0.6} {hy - 0.4}L{hx + 2.6} {hy - 0.4}L{hx + 2.9} {hy + 3.0}L{hx - 0.9} {hy + 3.0}Z"
               f"M{hx + 2.7} {hy + 0.6}L{hx + 5.2} {hy - 0.8}L{hx + 5.5} {hy - 0.3}L{hx + 2.8} {hy + 1.6}Z")
    part("wateringCan", "prop", piece("hand.r", near_hand, {"iron": can}))

    # Loads on the back and in the arms.
    part("sack", "load", piece("chest", (0, -11), {"canvas": oval(-5.0, -9.4, 3.3, 3.8), "canvas.shade": oval(-5.6, -8.2, 2.5, 2.5)}, "back"))
    logs = sum((capsule(-8.4 + i * 0.5, -12.6 + i * 1.9, -2.2 + i * 0.5, -13.4 + i * 1.9, 1.05) for i in range(3)), [])
    ends = sum((oval(-2.2 + i * 0.5, -13.4 + i * 1.9, 0.75, 1.0) for i in range(3)), [])
    part("logs", "load", piece("chest", (0, -11), {"wood": logs, "thatch": ends}, "back"))
    stone = hand("M-8.2 -8.4C-8.6 -10.6 -7.2 -13.2 -5.0 -13.4C-3.2 -13.6 -1.8 -12.0 -1.8 -10.2C-1.8 -8.6 -2.6 -7.4 -4.2 -7.2C-5.8 -7.0 -7.6 -7.2 -8.2 -8.4Z")
    stone_shade = hand("M-8.2 -8.4C-6.6 -8.0 -3.6 -8.6 -1.9 -10.9C-1.5 -9.0 -2.4 -7.4 -4.2 -7.2C-5.8 -7.0 -7.6 -7.2 -8.2 -8.4Z")
    part("stone", "load", piece("chest", (0, -11), {"stone": stone, "stone.shade": stone_shade}, "back"))
    part("cutStone", "load", piece("chest", (0, -11), {"slate": hand("M-8.2 -12.8L-2.0 -12.8L-2.0 -7.6L-8.2 -7.6Z"),
                                                        "slate.shade": hand("M-8.2 -9.6L-2.0 -9.6L-2.0 -7.6L-8.2 -7.6Z")}, "back"))
    planks = sum((hand(f"M-9.4 {-13.2 + i * 1.5}L-1.2 {-14.2 + i * 1.5}L-1.2 {-13.1 + i * 1.5}L-9.4 {-12.1 + i * 1.5}Z") for i in range(3)), [])
    part("planks", "load", piece("chest", (0, -11), {"thatch": planks}, "back"))
    ribs = sum((hand(f"M{-3.0 - i} -7.6C{-3.6 - i} -10.4 {-5.6 - i} -13.2 {-8.4 - i} -14.4C{-6.2 - i} -14.4 {-2.8 - i} -11.8 {-1.9 - i} -7.9Z") for i in (0, 1.6)), [])
    part("bones", "load", piece("chest", (0, -11), {"bone": ribs}, "back"))


def shift_loads(parts: dict, dx: float) -> None:
    """Loads were drawn for a broad back: bring them in against the slim one."""
    for part in parts.values():
        if part["slot"] != "load":
            continue
        for item in part["pieces"]:
            for contours in item["inks"].values():
                for contour in contours:
                    for point in contour:
                        for i in range(0, len(point), 2):
                            point[i] = round(point[i] + dx, 2)


def preview(parts: dict) -> None:
    """A plain SVG of every part in its place, to check placement without the game."""
    tones = {"main": "#ccA054", "skin": "#e8be9f", "hair": "#b26048", "trim": "#b25848", "iron": "#9ca4ac", "wood": "#987255",
             "bronze": "#cda054", "boots": "#845c42", "eye": "#2a2838", "leather": "#845c42", "linen": "#ded4be",
             "woad": "#4c5480", "stone": "#677885", "hairDark": "#2c2a3c", "canvas": "#d4c29e", "thatch": "#c49a62", "slate": "#969aa6",
             "bone": "#d4c29e"}

    def shade(hexa):
        r, g, b = (int(hexa[i:i + 2], 16) for i in (1, 3, 5))
        return "#%02x%02x%02x" % (int(r * 0.7), int(g * 0.68), int(b * 0.8))

    def d(contours):
        out = []
        for c in contours:
            out.append("M%s %s" % tuple(c[0]))
            out += [("L%s %s" if len(p) == 2 else "C%s %s %s %s %s %s") % tuple(p) for p in c[1:]]
            out.append("Z")
        return "".join(out)

    cellw, cols = 34, 9
    names = list(parts)
    rows = math.ceil(len(names) / cols)
    body = []
    for i, name in enumerate(names):
        x, y = (i % cols) * cellw + 14, (i // cols) * 34 + 28
        body.append(f'<g transform="translate({x} {y})"><line x1="-12" x2="18" y1="0" y2="0" stroke="#9ab" stroke-width="0.1"/>')
        for item in parts[name]["pieces"]:
            for ink, contours in item["inks"].items():
                role = ink.split(".")[0]
                tone = tones.get(role, "#f0f")
                body.append(f'<path fill="{shade(tone) if ink.endswith(".shade") else tone}" fill-rule="evenodd" d="{d(contours)}"/>')
        body.append(f'<text x="-12" y="4.5" font-size="2.6" fill="#234">{name}</text></g>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {cols * cellw} {rows * 34}" width="{cols * cellw * 6}" '
           f'height="{rows * 34 * 6}"><rect width="100%" height="100%" fill="#dff0e6"/>{"".join(body)}</svg>')
    (root / "artifacts/refactor/units").mkdir(parents=True, exist_ok=True)
    (root / "artifacts/refactor/units/kit-parts.svg").write_text(svg)


if __name__ == "__main__":
    fills = trace(Path(sys.argv[1]).resolve())
    kit = build(fills, trace(Path(sys.argv[1]).resolve(), "09-hair-beard-kit"), "--preview" in sys.argv)
    hand_parts(kit)
    shift_loads(kit, 1.5)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({"build": skeleton, "parts": kit}, separators=(",", ":")) + "\n")
    count = sum(len(c) for p in kit.values() for item in p["pieces"] for c in item["inks"].values())
    print(f"{len(kit)} parts, {count} contours, {output.stat().st_size} bytes -> {output}")
    if "--preview" in sys.argv:
        preview(kit)
