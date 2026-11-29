"""Bake the authored Odin and Gungnir cubics into the game's paper doll.

Run from the repository root with python3 studies/odin-kit/bake.py [--preview].
The original standing.svg and kit.svg are art references. The game uses odin.svg.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[1]
output = root / "packages/native-renderer/src/assets/odin.json"
svg = "{http://www.w3.org/2000/svg}"
inks = {
    "#2e2d56": "woad.shade", "#5b5b9a": "woad", "#f7e0c3": "limewash", "#bfad9d": "limewash.shade",
    "#fdb47d": "skinFair", "#da9626": "bronze", "#b87314": "bronze.shade",
}
coordinates = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)")
arity = {"M": 2, "L": 2, "C": 6, "Z": 0}


def fills(group):
    for path in group.findall(svg + "path"):
        commands = []
        for op, values in re.findall(r"([A-Za-z])([^A-Za-z]*)", path.attrib["d"]):
            values = values.split()
            if op not in arity or len(values) != arity[op] or not all(map(coordinates.fullmatch, values)):
                raise ValueError(f"Expected an explicit absolute M, L, C, or Z in {group.attrib.get('id', 'Gungnir')}")
            commands.append([op, *(float(value) if "." in value else int(value) for value in values)])
        if commands[0][0] != "M" or commands[-1][0] != "Z":
            raise ValueError("Each fill needs a closed outline")
        yield {"ink": inks[path.attrib["fill"]], "commands": commands}


figure = ET.parse(here / "odin.svg").getroot()
spear = ET.parse(here / "gungnir.svg").getroot()
layers = {group.attrib["id"]: list(fills(group)) for group in figure.findall(svg + "g")}
layers["spear"] = list(fills(spear))
baked = {
    "height": 534,
    "pivots": {
        "farHip": [29, -146], "nearHip": [-60, -136], "hips": [-15, -141], "neck": [20, -330],
        "hand": [125, -256], "shoulder": [55, -330],
    },
    "sleeveLength": 102,
    "layers": layers,
}
output.write_text(json.dumps(baked, separators=(",", ":")) + "\n")
print("Fills:", sum(map(len, layers.values())),
      "path commands:", sum(len(fill["commands"]) for layer in layers.values() for fill in layer),
      "bytes:", output.stat().st_size)

if "--preview" in sys.argv:
    palette = json.loads((root / "packages/content/assets/midgard-palette.json").read_text())
    hand = figure.find(f'{svg}g[@id="hand"]')
    pole = ET.Element(svg + "g", {"id": "spear", "transform": hand.attrib["transform"]})
    pole.extend(spear.findall(svg + "path"))
    figure.insert(list(figure).index(hand), pole)
    figure.set("viewBox", "-186 -629 370 634")
    figure.set("width", "370")
    figure.set("height", "634")
    for path in figure.iter(svg + "path"):
        material, _, shade = inks[path.attrib["fill"]].partition(".")
        path.set("fill", "#%02x%02x%02x" % tuple(palette[material]["shade" if shade else "lit"]))
    ET.register_namespace("", svg[1:-1])
    preview = root / "artifacts/odin-robe/standing.svg"
    preview.parent.mkdir(parents=True, exist_ok=True)
    ET.ElementTree(figure).write(preview, encoding="unicode")
    print("Preview:", preview)
