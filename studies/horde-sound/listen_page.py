"""Writes the listening page for the horde's sound: the same scenes before and after (`record.ts`), every new clip on a
track of its own, and the levels (`levels.py`).

usage: python listen_page.py <before recordings> <after recordings> [--out artifacts/refactor/horde-sound]"""
from __future__ import annotations

import argparse
import html
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCENES = {
    "arrive": "A group arriving: the dawn horn, then 88 raiders of Ymir's thought walk in on a posted line of 40 (desktop).",
    "fight": "A big fight: 160 tree children against 250 raiders, at the widest desktop view.",
    "fight-phone": "The same fight on a phone (390 by 844, its widest view).",
    "thought": "A fight of Ymir's thought: 84 raiders against 40 (desktop).",
    "frost": "The same fight on day 8 of the campaign: the frost family.",
    "fire": "The same fight on day 12: the fire family.",
    "boss": "A boss: the rime giant walks in behind a group, slams and calls a swarm (Odin is kept standing).",
    "surtr": "Surtr, day 15: his arrival, his slams and his line of marks.",
    "dusk": "A day's end: the big fight, then at 10 s the day's boss falls and the horde left crumbles in a wave.",
}
CLIPS = {
    "Bites (Ymir's thought)": "bite_", "Bites (frost)": "frost_bite_", "Bites (fire)": "fire_bite_",
    "On a wall": "wall_", "Rime spit": "spit_",
    "A boss arrives": "boss_arrive_", "Surtr arrives": "surtr_arrive_", "A boss's slam": "boss_slam_",
    "Surtr's slam": "surtr_slam_",
}
STYLE = """
:root { --bg: #f4efe4; --ink: #2a2620; --soft: #6b6355; --line: #d9cfbd; --card: #fffaf0; --accent: #7a3b2e; }
@media (prefers-color-scheme: dark) { :root { --bg: #1d1b22; --ink: #ece6d8; --soft: #a89f8e; --line: #3a3642; --card: #26232c; --accent: #e0a080; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 980px; margin: 0 auto; padding: 24px 16px 64px; }
h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 19px; margin: 36px 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
p, li { color: var(--soft); } .scene { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; margin: 10px 0; }
.scene h3 { margin: 0 0 4px; font-size: 16px; } .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 8px; }
.pair div { min-width: 0; } .pair b { display: block; font-size: 13px; color: var(--accent); } audio { width: 100%; height: 34px; }
.clips { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.clip { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; font-size: 13px; }
table { border-collapse: collapse; width: 100%; font-size: 13px; font-variant-numeric: tabular-nums; }
th, td { border-bottom: 1px solid var(--line); padding: 4px 6px; text-align: right; } th:first-child, td:first-child { text-align: left; }
.wide { overflow-x: auto; } @media (max-width: 640px) { .pair { grid-template-columns: 1fr; } }
"""


def encode(wav: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "4", str(target)], check=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "artifacts/refactor/horde-sound")
    args = parser.parse_args()
    out = args.out
    levels = {side: json.loads((folder / "levels.json").read_text()) for side, folder in (("before", args.before), ("after", args.after))}
    stats = {side: {p.stem: json.loads(p.read_text()) for p in folder.glob("*.json") if p.stem != "levels"}
             for side, folder in (("before", args.before), ("after", args.after))}
    for side, folder in (("before", args.before), ("after", args.after)):
        for scene in SCENES:
            encode(folder / f"{scene}.wav", out / side / f"{scene}.ogg")
            encode(folder / f"{scene}.horde.wav", out / side / f"{scene}.horde.ogg")
    clip_dir = ROOT / "public/assets/audio/sfx/horde"
    shutil.rmtree(out / "clips", ignore_errors=True)
    (out / "clips").mkdir(parents=True, exist_ok=True)
    for path in clip_dir.glob("*.ogg"):
        shutil.copyfile(path, out / "clips" / path.name)
    parts = ["<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>",
             f"<title>Horde Sound</title><style>{STYLE}</style></head><body><main>",
             "<h1>The horde's sound</h1><p>The same scenes of the real engine, heard through the game's own sound code and mixer "
             "(rendered offline: <code>studies/horde-sound/record.ts</code>), before and after. Each scene has the full mix and the "
             "horde's sounds alone. After the user's word of 2026-12-02 (only blows and bosses) the horde has no bed, no voice "
             "and no death sound of its own: a monster's death is heard through the blow that felled it.</p>",
             "<h2>Scenes, before and after</h2>"]
    for scene, words in SCENES.items():
        parts.append(f"<div class='scene'><h3>{scene}</h3><p>{html.escape(words)}</p><div class='pair'>")
        for side in ("before", "after"):
            parts.append(f"<div><b>{side}: the mix</b><audio controls preload='none' src='{side}/{scene}.ogg'></audio>"
                         f"<b>{side}: the horde alone</b><audio controls preload='none' src='{side}/{scene}.horde.ogg'></audio></div>")
        parts.append("</div></div>")
    parts.append("<h2>Every new clip</h2>")
    for label, prefix in CLIPS.items():
        files = sorted(p.name for p in (out / "clips").glob(f"{prefix}*.ogg") if p.name[len(prefix):len(prefix) + 1].isdigit())
        parts.append(f"<h3>{html.escape(label)}</h3><div class='clips'>")
        for name in files:
            parts.append(f"<div class='clip'>{name}<audio controls preload='none' src='clips/{name}'></audio></div>")
        parts.append("</div>")
    parts.append("<h2>Levels</h2><p>Loudest momentary loudness (400 ms, LUFS) and the mean over the scene, of the mix, the horde "
                 "alone (before: with its bed) and Odin's side alone.</p><div class='wide'><table><tr><th>scene</th>"
                 + "".join(f"<th>{side} {part}</th>" for side in ("before", "after") for part in ("mix", "horde", "allies"))
                 + "</tr>")
    for scene in SCENES:
        cells = []
        for side in ("before", "after"):
            row = levels[side].get(scene, {})
            for part in ("mix", "horde", "allies"):
                v = row.get(part)
                cells.append(f"<td>{v['loudest']:.1f} / {v['mean']:.1f}</td>" if v and v["loudest"] > -150 else "<td>silent</td>")
        parts.append(f"<tr><td>{scene}</td>{''.join(cells)}</tr>")
    parts.append("</table></div><h2>Voices asked for and voiced</h2><div class='wide'><table><tr><th>scene</th><th>before</th><th>after</th></tr>")
    for scene in SCENES:
        cell = lambda side: html.escape(", ".join(f"{k} {v}/{stats[side][scene]['asked'].get(k, 0)}" for k, v in stats[side][scene]["voiced"].items())
                                       + f"; at most {stats[side][scene]['mostVoices']} at once")
        parts.append(f"<tr><td>{scene}</td><td style='text-align:left'>{cell('before')}</td><td style='text-align:left'>{cell('after')}</td></tr>")
    parts.append("</table></div><p>voiced/asked per cue, over the scene.</p></main></body></html>")
    (out / "listen.html").write_text("".join(parts))
    print(out / "listen.html")


if __name__ == "__main__":
    main()
