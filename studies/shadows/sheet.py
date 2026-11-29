# Lays the before and after captures of studies/shadows/capture.mjs side by side, one sheet a view, a sheet of the
# morning, noon and evening light, and the day's time-lapses as animated webp.
#   python3 studies/shadows/sheet.py artifacts/refactor/opus-shadows
import sys
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(sys.argv[1] if len(sys.argv) > 1 else 'artifacts/refactor/opus-shadows')
before, after, out = root / 'before', root / 'after', root / 'sheets'
out.mkdir(exist_ok=True)
W, H = 960, 540


def labelled(path: Path, text: str) -> Image.Image:
    im = Image.open(path).convert('RGB').resize((W, H))
    d = ImageDraw.Draw(im)
    d.rectangle((0, H - 26, len(text) * 8 + 16, H), fill=(20, 20, 30))
    d.text((8, H - 20), text, fill=(240, 236, 220))
    return im


names = sorted(p.stem for p in after.glob('*.png'))
for name in names:
    pair = [(before / f'{name}.png', f'before {name}'), (after / f'{name}.png', f'after {name}')]
    if not pair[0][0].exists():
        continue
    sheet = Image.new('RGB', (2 * W, H))
    for i, (path, text) in enumerate(pair):
        sheet.paste(labelled(path, text), (i * W, 0))
    sheet.save(out / f'{name}.png')

# The light through the day: morning, noon and evening side by side.
for view in ['forest-z2.455', 'ridge-z2.455', 'settlement-z2.455', 'branch-z2.455', 'wreath-z2.455']:
    shots = [after / f'{view}-{t}.png' for t in ['morning', 'noon', 'evening']]
    if all(p.exists() for p in shots):
        sheet = Image.new('RGB', (3 * W, H))
        for i, p in enumerate(shots):
            sheet.paste(labelled(p, p.stem), (i * W, 0))
        sheet.save(out / f'day-{view}.png')

for lapse in sorted(after.glob('lapse-*')):
    frames = [Image.open(p).convert('RGB').resize((900, 525)) for p in sorted(lapse.glob('f*.png'))]
    if frames:
        frames[0].save(root / f'{lapse.name}.webp', save_all=True, append_images=frames[1:], duration=120, loop=0, quality=70)
print('sheets in', out)
