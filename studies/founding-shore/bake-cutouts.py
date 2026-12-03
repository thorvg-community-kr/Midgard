# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26", "opencv-python-headless>=4.9", "pillow>=10.1", "scikit-image>=0.22"]
# ///
"""Bake the study's named inks into compact, recolourable paths for the game.
Run with uv run --script bake-cutouts.py /path/to/logperch/aurum/tools/vectorize.
Add --landforms to trace the relief pieces of the forming world.
Add --trace-wardrobe to retrace the editable calling-wardrobe.svg from its original GPT Image sheet.
"""
import io
import json
import re
import subprocess
import sys
import tempfile
from copy import copy
from pathlib import Path
from xml.etree import ElementTree as ET

import cv2
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
from vzlib.params import Options
from vzlib.pipeline import vectorize_file

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "asset-budget"))
from closed_contours import compact_contour

master = ET.parse(here / "shore.svg")
output = here.parents[1] / "packages/native-renderer/src/assets/shore-cutouts.json"
svg = "{http://www.w3.org/2000/svg}"
# Paint order matters. An asterisk covers the full cutout, including its interior openings.
inks = {
    "kerchief": ("yrsa-kerchief", {"hair": "*", "strands": "8e3e25 843a22 7f3721", "cloth": "ab373f 7b2328 88272e", "fold": "7b2328 88272e"}),
    "braid": ("yrsa-braid", {"hair": "*", "locks": "853b23", "tie": "ab383e"}),
    "beard": ("ivar-beard", {"hair": "*", "locks": "8d93a3 9197a7 969ba9", "lip": "a4a2a6"}),
    "cap": ("una-cap", {"hair": "*", "strands": "292037", "felt": "632f59 733863 462743 4b2747", "brim": "462743 4b2747"}),
    "feather": ("una-quill", {"quill": "*", "barbs": "a19eb0 aaa6b3"}),
    "collar": ("yrsa-capelet", {"linen": "*", "fleece": "f2dec5 efdac1", "fold": "bda78f b5a089"}),
    "mantle": ("ivar-mantle", {"wool": "*", "fell": "d0c9c6", "under": "51586c"}),
    "boot": ("yrsa-left-boot", {"hose": "*", "leather": "4d3634 744e45 78554b", "sole": "4d3634"}),
    "cloak": ("una-cloak", {"wool": "*", "fold": "2d2a4d", "pin": "9286a9 a89cba"}),
    "lyre": ("una-lyre", {"wood": "*", "rim": "a87132 a7732f ad7832", "strings": "eeca90 e7c184 eecd98"}),
    "shield": ("ivar-shield", {"iron": "*", "ochre": "bf955d", "madder": "964846", "boss": "696d7e 9da0ac"}),
    "fir": ("fir-boughs", {"needles": "*", "boughs": "2c4850 2e4b52 0c2222", "rime": "*"}),
    "trunk": ("fir-trunk", {"wood": "*"}),
}

def paths(mask, directory):
    # Reject isolated flecks smaller than a rendered pixel in the village.
    binary = np.uint8(mask) * 255
    _, labels, stats, _ = cv2.connectedComponentsWithStats(binary)
    keep = np.flatnonzero(stats[1:, cv2.CC_STAT_AREA] >= 4) + 1
    alpha = Image.fromarray(np.uint8(np.isin(labels, keep)) * 255)
    image = Image.new("RGBA", alpha.size, "white")
    image.putalpha(alpha)
    image.save(directory / "ink.png")
    vectorize_file(directory / "ink.png", directory / "ink.svg",
                   Options(colors=1, detail=.28, smooth=.60, background="keep", lines="fill"))
    out = []
    for path in ET.parse(directory / "ink.svg").iter(svg + "path"):
        for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", path.get("d")):
            if op == "M":
                out.append([])
            if op != "Z":
                out[-1].append([round(float(v) / alpha.width, 4) for v in args.split()])
    return out

# The wardrobe atlas is arranged by calling from top to bottom. Each ink has a material name so
# the game can dye the traced cloth without recolouring the clasp, feather or bedroll with it.
wardrobe = {
    "travelHat": {"felt": "b7832c", "fold": "79521f", "band": "dbc6a6"},
    "travelScarf": {"cloth": "9b4b37", "fold": "692e25", "hem": "d8ba97"},
    "travelPack": {"hide": "774a32", "seam": "523225", "roll": "cfa95b"},
    "rangerCowl": {"wool": "566234", "fold": "36401f", "pin": "a26930"},
    "quiver": {"hide": "603b29", "seam": "492d22", "strap": "845733", "feathers": "dcc9ac"},
    "rangerCape": {"wool": "40553c", "fold": "243525", "hem": "586e50"},
    "seerCap": {"felt": "353f5c", "fold": "282f45", "band": "566885", "pin": "d7aa52"},
    "seerYoke": {"wool": "525071", "fold": "393852", "stripe": "e0d0b9", "pin": "bb852c"},
    "tassel": {"yarn": "b9862d", "knot": "936523", "cord": "563622"},
    "circlet": {"linen": "ddccaf", "inner": "a79476", "amber": "bb7828"},
    "stole": {"linen": "dfceb3", "braid": "bc882e", "knot": "946422"},
    "vowRibbon": {"wool": "b9852c", "fold": "966620", "mark": "deceb2"},
}
wardrobe_svg = here / "calling-wardrobe.svg"


def trace_wardrobe(directory):
    source = np.asarray(Image.open(here / "sources/callings.png").convert("RGBA"))
    height, width = source.shape[:2]
    count, labels, stats, centres = cv2.connectedComponentsWithStats(np.uint8(source[:, :, 3] > 125))
    by_cell = [[] for _ in wardrobe]
    for i in range(1, count):
        if stats[i, cv2.CC_STAT_AREA] < 24:
            continue
        cx, cy = centres[i]
        by_cell[min(3, int(cy * 4 / height)) * 3 + min(2, int(cx * 3 / width))].append(i)
    root = ET.Element("svg", {"xmlns": svg[1:-1], "viewBox": "0 0 300 400", "role": "img"})
    ET.SubElement(root, "title").text = "The founding shore — travelling clothes and guild dress"
    for cell, (name, swatches) in enumerate(wardrobe.items()):
        mask = np.isin(labels, by_cell[cell])
        ys, xs = np.where(mask)
        box = np.s_[ys.min():ys.max()+1, xs.min():xs.max()+1]
        w, h = int(np.ptp(xs)) + 1, int(np.ptp(ys)) + 1
        pixel = Image.fromarray(source[box].copy())
        pixel.putalpha(Image.fromarray(mask[box].astype("uint8") * 255))
        pixel = np.asarray(pixel.resize((72, 72), Image.Resampling.LANCZOS)).astype("int32")
        inks_rgb = np.array([list(bytes.fromhex(value)) for value in swatches.values()])
        nearest = np.argmin(((pixel[:, :, None, :3] - inks_rgb) ** 2).sum(axis=3), axis=2)
        opaque = pixel[:, :, 3] >= 115
        size = 84 / max(w, h)
        x = cell % 3 * 100 + (100 - w * size) / 2
        y = cell // 3 * 100 + (100 - h * size) / 2
        part = ET.SubElement(root, "g", {"id": name, "data-part": name,
              "transform": f"translate({x:.3f} {y:.3f}) scale({w*size:.3f} {h*size:.3f})"})
        for ink, (material, color) in enumerate(swatches.items()):
            loops = paths(opaque if ink == 0 else opaque & (nearest == ink), directory)
            if not loops:
                raise ValueError(f"Empty ink in {name}.{material}")
            segments = []
            for loop in loops:
                for j, row in enumerate(loop):
                    cmd = "M" if j == 0 else "L" if len(row) == 2 else "C"
                    segments.append(cmd + " ".join(str(v) for v in row))
                segments.append("Z")
            ET.SubElement(part, "path", {"id": name + "-" + material, "fill": "#" + color,
                          "fill-rule": "evenodd", "data-material": material, "d": " ".join(segments)})
    ET.indent(root)
    ET.ElementTree(root).write(wardrobe_svg, encoding="unicode")


def read_wardrobe():
    result = {}
    for part in ET.parse(wardrobe_svg).iter(svg + "g"):
        inks = {}
        for path in part.findall(svg + "path"):
            loops = []
            for op, args in re.findall(r"([MLCZ])([^MLCZ]*)", path.get("d")):
                if op == "M":
                    loops.append([])
                if op != "Z":
                    loops[-1].append([float(v) for v in args.split()])
            inks[path.get("data-material")] = loops
        result[part.get("data-part")] = inks
    return result


def bake():
    result = {}
    with tempfile.TemporaryDirectory() as temporary:
        directory = Path(temporary)
        for name, (source, materials) in inks.items():
            part = master.find(f".//*[@id='{source}']")
            raw = ET.Element(svg + "svg", {"width": "72", "height": "72", "preserveAspectRatio": "none",
                                          "viewBox": "0 0 " + part.get("data-source-size")})
            # Rebuild the material mask from its original traced colours, independently of the village lighting.
            for path in part.iter(svg + "path"):
                contour = copy(path)
                contour.set("fill", path.get("data-source-ink", path.get("fill")))
                raw.append(contour)
            bitmap = subprocess.run(["rsvg-convert"], input=ET.tostring(raw), capture_output=True, check=True).stdout
            pixels = np.asarray(Image.open(io.BytesIO(bitmap)).convert("RGBA"))
            colors = sorted({p.get("fill")[1:] for p in raw})
            palette = np.array([list(bytes.fromhex(c)) for c in colors], dtype="int32")
            distances = pixels[:, :, None, :3].astype("int32") - palette
            nearest = np.argmin((distances ** 2).sum(axis=3), axis=2)
            opaque = pixels[:, :, 3] >= 112
            result[name] = {}
            for material, swatches in materials.items():
                mask = opaque if swatches == "*" else opaque & np.isin(nearest, [colors.index(c) for c in swatches.split()])
                if material == "rime":
                    y, x = np.indices(mask.shape) / mask.shape[0]
                    mask = mask & (y < .22 - (x - .5) * .18 + .018 * np.cos(x * 21))
                result[name][material] = paths(mask, directory)
                if not result[name][material]:
                    raise ValueError(f"Empty ink in {name}.{material}")
        if "--trace-wardrobe" in sys.argv:
            trace_wardrobe(directory)
    result.update(read_wardrobe())
    # One contour per line, in the same local square as its neighbours.
    rows = ["{"]
    for index, (name, materials) in enumerate(result.items()):
        rows.append(f'  "{name}": {{')
        for i, (material, loops) in enumerate(materials.items()):
            rows.append(f'    "{material}": [')
            rows.append(",\n".join("      " + json.dumps(compact_contour(loop), separators=(",", ":")) for loop in loops))
            rows.append("    ]" + ("," if i < len(materials)-1 else ""))
        rows.append("  }" + ("," if index < len(result)-1 else ""))
    output.write_text("\n".join(rows + ["}", ""]))

def bake_landforms():
    directory = here.parent / "first-land"
    sheet = Image.open(directory / "landforms.png").convert("RGBA")
    pigments = json.loads((here.parents[1] / "packages/content/assets/saga-palette.json").read_text())
    # The bottom ink fills the whole silhouette. Upper inks keep the holes and openings of the cutout.
    materials = {
        "rib": {"boneShade": "806880", "bone": "ead8c0", "basalt": "746a82"},
        "ice": {"frozenStone": "8b8fc1", "oldSnow": "eaf2fa", "iceCrevice": "5273bb"},
        "vent": {"basalt": "4e3049", "cinder": "a0483c", "ember": "ea7318", "sun": "ef9827"},
    }
    materials["skull"] = {"cinder": "77483b", "boneShade": "997568", "deepBlood": "382530", "bone": "d9b78e"}
    master = ET.Element("svg", {"xmlns": svg[1:-1], "viewBox": "0 0 400 100", "role": "img"})
    ET.SubElement(master, "title").text = "Fossil rib, glacier shelf, molten basalt and a broken cranium"
    result = {}
    with tempfile.TemporaryDirectory() as temp:
        for column, (form, swatches) in enumerate(materials.items()):
            cell = Image.open(directory / "skull.png").convert("RGBA") if form == "skull" else sheet.crop((sheet.width * column // 3, 0, sheet.width * (column + 1) // 3, sheet.height))
            alpha = np.uint8(np.asarray(cell)[:, :, 3] > 168)
            _, labels, stats, _ = cv2.connectedComponentsWithStats(alpha)
            keep = np.flatnonzero(stats[1:, cv2.CC_STAT_AREA] >= np.max(stats[1:, cv2.CC_STAT_AREA]) * .009) + 1
            mask = Image.fromarray(np.uint8(np.isin(labels, keep)) * 255)
            bounds = mask.getbbox()
            cell.putalpha(mask)
            rgba = np.asarray(cell.crop(bounds).resize((104, 104), Image.Resampling.LANCZOS)).astype("int32")
            rgb = np.array([list(bytes.fromhex(value)) for value in swatches.values()])
            nearest = np.argmin(((rgba[:, :, None, :3] - rgb) ** 2).sum(axis=3), axis=2)
            aspect = round((bounds[2] - bounds[0]) / (bounds[3] - bounds[1]), 3)
            result[form] = {"aspect": aspect, "inks": {}}
            group = ET.SubElement(master, "g", {"id": form, "transform":
                f"translate({column * 100 + 3} {94 - 94 / aspect:.3f}) scale(94 {94 / aspect:.3f})"})
            for i, name in enumerate(swatches):
                material = rgba[:, :, 3] > 128
                if i:
                    material &= nearest == i
                if form == "rib" and name == "basalt":
                    material[:75, :] = False
                loops = paths(material, Path(temp))
                if not loops:
                    raise ValueError(f"Empty landform ink {form}.{name}")
                result[form]["inks"][name] = [compact_contour(loop) for loop in loops]
                d = []
                for loop in loops:
                    for j, row in enumerate(loop):
                        d.append(("M" if j == 0 else "L" if len(row) == 2 else "C") + " ".join(map(str, row)))
                    d.append("Z")
                ET.SubElement(group, "path", {"data-material": name, "fill": "#" + bytes(pigments[name]).hex(),
                                             "fill-rule": "evenodd", "d": " ".join(d)})
    ET.indent(master, space="  ")
    ET.ElementTree(master).write(directory / "landforms.svg", encoding="unicode")
    asset = here.parents[1] / "packages/native-renderer/src/assets/first-land.json"
    asset.write_text(json.dumps(result, separators=(",", ":")) + "\n")


cv2.setNumThreads(1)
if "--landforms" in sys.argv:
    bake_landforms()
else:
    bake()
