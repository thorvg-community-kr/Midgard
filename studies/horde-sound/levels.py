"""Loudness of the recordings of `record.ts`: the loudest momentary loudness (400 ms, K-weighted, ITU-R BS.1770, in
LUFS) of the full mix, the horde's stem and Odin's side's, and their averages over the scene.

usage: python levels.py <recordings dir> [<recordings dir> ...]   (needs numpy, scipy and soundfile)
Each column is loudest/mean. Prints one row a scene and writes levels.json beside the recordings."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal


def k_weight(x: np.ndarray, rate: int) -> np.ndarray:
    f0, gain, q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    k = math.tan(math.pi * f0 / rate)
    vh, a0 = 10 ** (gain / 20), 1 + k / q + k * k
    vb = vh ** 0.4996667741545416
    y = signal.lfilter([(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0],
                       [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], x, axis=0)
    f0, q = 38.13547087602444, 0.5003270373238773
    k = math.tan(math.pi * f0 / rate)
    d = 1 + k / q + k * k
    return signal.lfilter([1, -2, 1], [1, 2 * (k * k - 1) / d, (1 - k / q + k * k) / d], y, axis=0)


def momentary(path: Path) -> np.ndarray:
    """Momentary loudness every 100 ms over 400 ms windows."""
    x, rate = sf.read(path)
    y = k_weight(x, rate)
    power = (y * y).sum(axis=1)
    w, hop = int(0.4 * rate), int(0.1 * rate)
    c = np.concatenate([[0.0], np.cumsum(power)])
    sums = (c[w:] - c[:-w])[::hop] / w
    return 10 * np.log10(sums + 1e-20) - 0.691


def summary(path: Path) -> dict:
    m = momentary(path)
    gated = m[m > -70]
    mean = 10 * math.log10(np.mean(10 ** (gated / 10))) if len(gated) else -99.0
    return {"loudest": round(float(m.max()), 1), "mean": round(mean, 1)}


def main() -> None:
    for folder in map(Path, sys.argv[1:]):
        rows = {}
        for wav in sorted(folder.glob("*.wav")):
            if wav.name.count(".") > 1:
                continue
            row = rows[wav.stem] = {"mix": summary(wav)}
            for part in ("horde", "allies"):
                stem = wav.with_name(f"{wav.stem}.{part}.wav")
                row[part] = summary(stem) if stem.exists() else {"loudest": float("nan"), "mean": float("nan")}
            print(f"{folder.name:11} {wav.stem:12}" + "".join(
                f"  {part} {row[part]['loudest']:6.1f}/{row[part]['mean']:6.1f}" for part in ("mix", "horde", "allies")))
        (folder / "levels.json").write_text(json.dumps(rows, indent=1) + "\n")


if __name__ == "__main__":
    main()
