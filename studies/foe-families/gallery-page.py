"""Writes artifacts/refactor/exp-steps/gallery.html from the captures of gallery.browser.mjs (run from the repository root)."""
from pathlib import Path

root = Path("artifacts/refactor/exp-steps")
shots = root / "shots"
sections = [
    ("The new bodies, usual zoom", "Odin, a tree child, then a wolf, the upright one with each of its held items, the archer and the giant.",
     [f"lineup-{f}-{g}-usual" for f in ("frost", "fire") for g in ("grass", "snow")]),
    ("The new bodies, close", "The same at zoom 6.", [f"lineup-{f}-{g}-close" for f in ("frost", "fire") for g in ("grass", "snow")]),
    ("Bosses beside Odin and a tree child", "Days 5, 10 (the first step's own), 15, 20, 25 and 30.",
     ["boss-fragment", "boss-rime-giant", "boss-frost-lord", "boss-skeleton-king", "boss-fire-captain", "boss-surtr"]),
    ("Three families side by side", "Ymir's thought, the frost, the fire: at the usual zoom, then seventy of each as a horde's pictures at the widest zoom.",
     ["side-usual", "side-horde"]),
    ("Weather by step", "A thunderstorm of the first step, the frost's snow, Muspell's ash and embers under the reddened overcast.",
     ["weather-thought-storm", "weather-frost-snow", "weather-fire-ash"]),
    ("Surtr", "His line of fire marked, landing; his slam winding up and landing.",
     ["surtr-line-marked", "surtr-line-lands", "surtr-slam-winding", "surtr-slam-lands"]),
]
sections.append(("A won campaign and its ending (desktop, then phone portrait)",
    "Jumped to day 29 (`won.browser.mjs`): Surtr on day 30, then the in-world ending from his fall: the field crumbles, the sea turns blue, the row on the shore, the words and the sheet.",
    [f"won/{d}-{n}" for d in ("desk", "phone") for n in ("surtr", "ending-1", "ending-5", "ending-9", "ending-words", "ending-sheet")]))
strips = sorted({p.name.rsplit("-", 1)[0] for p in (shots / "strips").glob("*.png")})
html = ["<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Campaign families</title>",
        "<style>body{font:15px system-ui;background:#1f1d2a;color:#e8e2d6;margin:16px}img{max-width:100%;display:block;margin:6px 0}"
        ".row{display:flex;gap:2px;overflow-x:auto}.row img{width:150px;margin:0}h2{margin-top:32px}p{color:#bdb5a6}</style>",
        "<h1>Thirty days in three steps: the families</h1><p>Captured by <code>studies/foe-families/gallery.browser.mjs</code> in the real app (WebGL, headless).</p>"]
for title, words, names in sections:
    html.append(f"<h2>{title}</h2><p>{words}</p>")
    html += [f"<p>{n}</p><img src='shots/{n}.png' alt='{n}'>" for n in names if (shots / f"{n}.png").exists()]
html.append("<h2>Walking and striking</h2><p>Eight frames each, 0.12 s apart walking and 0.16 s striking, the crop following the creature.</p>")
for name in strips:
    html.append(f"<p>{name}</p><div class=row>" + "".join(f"<img src='shots/strips/{name}-{i}.png'>" for i in range(8)) + "</div>")
(root / "gallery.html").write_text("\n".join(html))
print(root / "gallery.html")
