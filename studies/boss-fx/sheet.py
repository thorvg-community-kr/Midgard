# A contact sheet of one strip of the capture (`capture.browser.mjs`): its frames side by side, scaled down.
#   python3 studies/boss-fx/sheet.py SHOTS_DIR NAME ZOOM OUT [WIDTH]
import sys, glob, re
from PIL import Image
shots, name, zoom, out = sys.argv[1:5]
width = int(sys.argv[5]) if len(sys.argv) > 5 else 360
files = sorted(glob.glob(f'{shots}/{name}-{zoom}-*.png'), key=lambda f: int(re.search(r'-(\d+)\.png$', f).group(1)))
ims = [Image.open(f) for f in files]
ims = [im.resize((width, round(im.height * width / im.width))) for im in ims]
cols = min(5, len(ims))
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * width, rows * ims[0].height), 'white')
for i, im in enumerate(ims):
    sheet.paste(im, ((i % cols) * width, (i // cols) * ims[0].height))
sheet.save(out)
