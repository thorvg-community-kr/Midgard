# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26", "opencv-python-headless>=4.9", "pillow>=10.1", "scikit-image>=0.22"]
# ///
"""Rebuild artist-editable paths from the original GPT Image sheets using Aurum from logperch.
Usage: uv run --script trace-parts.py /path/to/logperch/aurum/tools/vectorize [--assemble-only]
"""
import json
import sys
import tempfile
from pathlib import Path
from xml.etree import ElementTree as ET

import cv2
import numpy as np
from PIL import Image, ImageFilter

here = Path(__file__).resolve().parent
out = here.parents[1] / "artifacts/art-studies/traces"
out.mkdir(parents=True, exist_ok=True)
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
from vzlib.params import Options
from vzlib.pipeline import vectorize_file

# Each box is the actual painted piece, not a ninth of a contact sheet. The boots have independent sockets.
roles = ["face", "headwear", "follow", "coat", "work-arm", "far-arm", "left-boot", "right-boot", "prop", "mantle"]
boxes = {
    "yrsa": [(82,110,276,252), (433,92,389,275), (961,75,133,345), (78,463,279,340), (451,480,312,232),
             (949,471,154,340), (68,913,138,275), (251,915,137,273), (444,853,314,354), (825,932,391,236)],
    "ivar": [(59,74,316,299), (451,64,339,334), (857,90,338,325), (47,450,348,369), (457,492,340,224),
             (933,457,187,357), (48,927,142,266), (242,928,140,265), (434,852,359,369), (822,914,404,250)],
    "una": [(83,128,267,256), (474,40,349,384), (952,86,253,319), (102,470,253,332), (480,505,332,253),
            (936,520,265,216), (72,864,121,306), (257,865,109,306), (504,859,272,316), (868,831,395,339)],
    "village": [(43,53,565,362), (626,86,612,284), (1383,96,243,303),
                (50,447,514,410), (656,542,305,289), (1039,580,709,243)],
}
village = ["walls", "roof", "chimney", "canopy", "trunk", "ledge"]
ns = "{http://www.w3.org/2000/svg}"
cv2.setNumThreads(1)


def trace(name, im, count, detail=.50):
    target = out / (name + ".svg")
    with tempfile.TemporaryDirectory() as tmp:
        raster = Path(tmp) / "source.png"
        im.save(raster)
        vectorize_file(raster, target, Options(colors=count, detail=detail, smooth=.55, background="keep", lines="fill"))


def trace_sheets():
    for who, cells in boxes.items():
        sheet = Image.open(here / "sources" / (who + ".png")).convert("RGBA")
        for role, (x, y, w, h) in zip(village if who == "village" else roles, cells):
            piece = sheet.crop((x-2, y-2, x+w+2, y+h+2))
            piece.thumbnail((300, 300), Image.Resampling.LANCZOS)
            # Weld subpixel breaks within a cutout. A sleeve, an instrument opening and a second boot never share a mask.
            alpha = np.asarray(piece.getchannel("A"))
            mask = cv2.morphologyEx(np.uint8(alpha > 110) * 255, cv2.MORPH_CLOSE,
                                    cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
            clean = piece.convert("RGB").filter(ImageFilter.MedianFilter(3))
            clean.putalpha(Image.fromarray(mask))
            clean = clean.crop(clean.getbbox())
            count = {"face": 10, "headwear": 7, "coat": 6, "prop": 7, "walls": 9, "roof": 5}.get(role, 5)
            trace(who + "-" + role, clean, count)


def trace_landscape():
    # Pick inks from the generated landscape. Several peach samples describe one sky, preserving the drawn coastline,
    # cloud shapes, sun and hills while removing the raster's fine grain. The path can be lifted off intact meadow.
    inks = {
        "sky": ["d89d92", "e9a988", "f1ad81", "f9b57c"], "cloud": ["9a7697"], "sun": ["fcdb8e"],
        "far-ridge": ["967da5"], "near-ridge": ["836183"], "water": ["496e8e"], "headland": ["486682"],
        "bluff": ["6b7d98"], "sand": ["f1c596"], "meadow": ["668169"], "track": ["d5a36d"],
        "earth": ["b48068"], "cliff": ["8a6155"],
    }
    source = Image.open(here / "sources/land.png").convert("RGB").resize((1000,426), Image.Resampling.LANCZOS)
    rgb = np.asarray(source.filter(ImageFilter.MedianFilter(3)), dtype=np.float32)
    labels = np.zeros((426, 1000), np.uint8)
    best = np.full(labels.shape, np.inf)
    for index, values in enumerate(inks.values()):
        for ink in values:
            delta = rgb - np.array(list(bytes.fromhex(ink)))
            distance = np.sum(delta ** 2, axis=2)
            labels[distance < best] = index
            best = np.minimum(best, distance)
    labels = cv2.medianBlur(labels, 3)
    yy, xx = np.indices(labels.shape)
    def region(key):
        return labels == list(inks).index(key)

    land_layers = {}
    order = ["cloud", "sun", "far-ridge", "near-ridge", "water", "headland", "bluff", "sand", "meadow", "track", "earth", "cliff", "reflection"]
    for name in order:
        is_glint = region("sand") & (yy < 235) & (xx < 400)
        mask = is_glint if name == "reflection" else region(name)
        if name == "sand":
            mask = mask & ~is_glint
        if name == "water":
            # An uninterrupted water plane sits beneath the two bands of reflected light.
            mask = mask | is_glint
        if name == "meadow":
            mask = mask | region("track") | region("earth") | region("cliff")
        binary = np.uint8(mask) * 255
        n, lab, stats, _ = cv2.connectedComponentsWithStats(binary)
        keep = np.flatnonzero(stats[1:, cv2.CC_STAT_AREA] >= 14) + 1
        binary = np.uint8(np.isin(lab, keep)) * 255
        binary = cv2.dilate(binary, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3,3)))
        alpha = Image.fromarray(binary)
        bbox = alpha.getbbox()
        if not bbox:
            raise ValueError("Missing terrain layer " + name)
        color = inks["sand" if name == "reflection" else name][0]
        layer = Image.new("RGBA", alpha.size, "#" + color)
        layer.putalpha(alpha)
        trace("land-" + name, layer.crop(bbox), 1, .22)
        land_layers[name] = list(bbox)

    (out / "land-boxes.json").write_text(json.dumps(land_layers))


# Keep the traced masks independent of their display inks. Reuse the film's sky, sea and ice inks.
saga_inks = {name: bytes(rgb).hex() for name, rgb in
             json.loads((here.parents[1] / "packages/content/assets/saga-palette.json").read_text()).items()}
land_inks = {
    "cloud": "bf96ae", "sun": "sun", "far-ridge": "ridge", "near-ridge": "a3708a",
    "water": "bay", "headland": "4d6386", "bluff": "7a8caf", "sand": "sand",
    "meadow": "meadow", "track": "d9ac72", "earth": "b68077", "cliff": "805967", "reflection": "reflection",
}
# Local inks belong to the part, so the same input colour on skin, wood and metal can be treated separately.
part_inks = {
    "village-canopy": {"2c4850": "pine", "2e4b52": "pine", "3f6067": "568b71", "3f5e64": "568b71"},
    "village-roof": {"97514a": "ad534a", "b4764f": "c57949", "703f46": "713849", "70413f": "773e49"},
    "village-chimney": {"5f6176": "steelShade", "3c3d53": "dusk", "808298": "8a8daf"},
    "village-ledge": {"4d5167": "534b6c", "6a6f88": "7d768f", "858c59": "869858"},
    "yrsa-coat": {"405c63": "476885", "30444a": "344969", "809394": "849cb0"},
    "yrsa-far-arm": {"546d73": "4e718e"}, "yrsa-work-arm": {"435f66": "476885", "677f83": "6f8aa4"},
    "yrsa-prop": {"515f78": "steelShade", "959eb8": "frost", "919ab6": "frost", "3b4256": "dusk"},
    "ivar-headwear": {"484a5a": "steelShade", "626674": "frost", "323340": "dusk", "b38e5f": "ochre"},
    "ivar-mantle": {"747b8e": "8293b4", "d0c9c6": "rime", "51586c": "steelShade", "8f919c": "frost"},
    "ivar-prop": {"575a69": "steelShade", "bf955d": "ochre", "964846": "madder", "9da0ac": "frost"},
    "ivar-coat": {"64363a": "8f3f46", "513131": "683347"}, "ivar-far-arm": {"6c3b3e": "8f3f46"},
    "una-coat": {"614c77": "93446b", "49385f": "693a60", "492e47": "57324e"},
    "una-mantle": {"2d2a4d": "dusk", "3e3969": "493a78"},
    "una-far-arm": {"564470": "884567"}, "una-work-arm": {"584572": "884567", "48385e": "693a60"},
    "una-prop": {"cc9647": "ochre", "eeca90": "reflection", "eecd98": "reflection"},
}


def paint_ink(part, source):
    name = land_inks[part[5:]] if part.startswith("land-") else part_inks.get(part, {}).get(source, source)
    return "#" + saga_inks.get(name, name)


def assemble():
    land_layers = json.loads((out / "land-boxes.json").read_text())
    ET.register_namespace("", ns[1:-1])
    ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
    scene = ET.parse(here / "layout.svg")
    for node in scene.getroot().iter():
        if sky_ink := node.get("data-sky-ink"):
            node.set("stop-color", "#" + saga_inks[sky_ink])
        part = node.get("data-trace")
        if not part:
            continue
        traced = ET.parse(out / (part + ".svg")).getroot()
        _, _, w, h = map(float, traced.get("viewBox").split())
        node.set("data-source-size", f"{w:g} {h:g}")
        if part.startswith("land-"):
            x, y, r, b = land_layers[part[5:]]
            matrix = f"translate({x} {y}) scale({(r-x)/w:.6f} {(b-y)/h:.6f})"
        else:
            matrix = f"scale({100/w:.6f} {100/h:.6f})"
        paths = ET.SubElement(node, ns + "g", {"transform": matrix})
        previous_ink = previous_path = None
        for i, path in enumerate(traced.iter(ns + "path"), 1):
            ink = {key: value for key, value in path.attrib.items() if key not in ("id", "d")}
            # Join uninterrupted runs of the same ink inside one part. Keep holes and intervening paint in order.
            if previous_path is not None and ink == previous_ink and "fill-rule" not in ink:
                previous_path.set("d", previous_path.get("d") + " " + path.get("d"))
            else:
                source = path.get("fill")
                color = paint_ink(part, source[1:])
                if color != source:
                    path.set("data-source-ink", source)
                    path.set("fill", color)
                path.set("id", part + "-ink-" + str(i))
                paths.append(path)
                previous_ink, previous_path = ink, path
    ET.indent(scene, space="  ")
    scene.write(here / "shore.svg", encoding="utf-8", xml_declaration=True)


if "--assemble-only" not in sys.argv:
    trace_sheets()
    trace_landscape()
assemble()
