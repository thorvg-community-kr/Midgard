"""The labelled contact sheet of the World Tree from the shots of capture.mjs.

From the repository root: python3 studies/world-tree/sheet.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

here = Path(__file__).resolve().parent
shots = here.parents[1] / "artifacts/refactor/tree/shots"
font = ImageFont.truetype("/usr/share/fonts/TTF/DejaVuSans.ttf", 22) if Path("/usr/share/fonts/TTF/DejaVuSans.ttf").exists() else ImageFont.load_default()
height, gap, label = 600, 16, 34


def shot(name, box=None):
    image = Image.open(shots / (name + ".png")).convert("RGB")
    return image.crop(box) if box else image


concept = Image.open(here / "sources/06-world-tree-first-frame.png").convert("RGB")
rows = [
    [("First frame of play, 1200 x 760", shot("desk-first")), ("Arrival, opened wide", shot("arrival")),
     ("Phone, first frame", shot("phone-first"))],
    [("Widest zoom (0.6), from Odin's start", shot("wide-start")), ("Widest zoom, at the beach", shot("wide-beach")),
     ("Widest zoom, far end of the shore", shot("wide-far"))],
    [("Codex: the proof", concept), ("Usual zoom, Odin's start", shot("usual-start")), ("Usual zoom, the roots", shot("usual-roots"))],
    [("3x, roots", shot("close-roots")), ("3x, the east root", shot("close-east-root")), ("3x, bark", shot("close-bark"))],
    [("3x, where the bough leaves the flank", shot("close-flank")), ("3x, the hanging leaf", shot("close-leaf")),
     ("The line in the notice feed", shot("notice", (300, 380, 1200, 760)))],
    [("Bare", shot("state-bare")), ("First leaf", shot("state-leaf")), ("Four purified", shot("state-four"))],
    [("Eight purified, won", shot("state-eight")), ("Dusk", shot("dusk-four")), ("Night", shot("night-four"))],
    [("Seed 11, frost country: Odin beside the trunk", shot("veil-before")), ("Stepping out from behind it (changing)", shot("veil-during")),
     ("Behind the trunk: see-through, a snow tree picked", shot("veil-after"))],
    [("Far up the trunk at the widest zoom", shot("high-trunk"))],
]
placed = []
for row in rows:
    placed.append([(text, image.resize((round(image.width * height / image.height), height), Image.LANCZOS)) for text, image in row])
width = max(sum(image.width for _, image in row) + gap * (len(row) + 1) for row in placed)
sheet = Image.new("RGB", (width, len(placed) * (height + label + gap) + gap), (238, 227, 200))
draw = ImageDraw.Draw(sheet)
y = gap
for row in placed:
    x = gap
    for text, image in row:
        draw.text((x, y + 4), text, fill=(38, 40, 61), font=font)
        sheet.paste(image, (x, y + label))
        x += image.width + gap
    y += height + label + gap
sheet.save(here.parents[1] / "artifacts/refactor/tree/world-tree-sheet.jpg", quality=90)
print(sheet.size)
