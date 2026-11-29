# Labelled contact sheet: python3 studies/world-tree/contact.py OUT.png COLUMNS WIDTH IMAGE...
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out, cols, width = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
files = sys.argv[4:]
tiles = []
for f in files:
    im = Image.open(f).convert('RGB')
    h = round(im.height * width / im.width)
    tiles.append((Path(f).stem, im.resize((width, h), Image.LANCZOS)))
th = max(t.height for _, t in tiles) + 22
rows = (len(tiles) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (width + 6), rows * th), (24, 22, 30))
d = ImageDraw.Draw(sheet)
for i, (name, im) in enumerate(tiles):
    x, y = (i % cols) * (width + 6), (i // cols) * th
    sheet.paste(im, (x, y + 20))
    d.text((x + 4, y + 4), name, fill=(240, 230, 200))
sheet.save(out)
