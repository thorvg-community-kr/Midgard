"""Counts the pixels that differ between each pair of title pictures written by compare-region.mjs."""
import sys
from pathlib import Path
from PIL import Image, ImageChops

folder = Path(sys.argv[1] if len(sys.argv) > 1 else "artifacts/refactor/opus-title/region-compare")
for region in sorted(folder.glob("*-region.png")):
    whole = region.with_name(region.name.replace("-region", "-whole"))
    a, b = Image.open(region).convert("RGB"), Image.open(whole).convert("RGB")
    d = ImageChops.difference(a, b)
    values = [max(p) for p in d.getdata()]
    over = sum(1 for v in values if v > 2)
    print(f"{region.name.replace('-region.png', ''):>18}: {over} of {len(values)} pixels differ by more than 2, most {max(values)}, box {d.getbbox()}")
