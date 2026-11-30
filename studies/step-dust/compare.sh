#!/usr/bin/env bash
# Puts each before and after capture side by side: an animated WebP (before left, after right) and a strip of frames.
# Run from the repository root after capture.browser.mjs has written both labels.
set -euo pipefail
root=artifacts/refactor/opus-stepdust
mkdir -p "$root/compare"
for dir in "$root"/after/*/; do
  name=$(basename "$dir")
  [ -d "$root/before/$name" ] || continue
  ffmpeg -y -loglevel error -framerate 15 -i "$root/before/$name/%03d.png" -framerate 15 -i "$root/after/$name/%03d.png" \
    -filter_complex "[0]drawtext=text='before':x=12:y=60:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5[a];[1]drawtext=text='after':x=12:y=60:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5[b];[a][b]hstack=shortest=1,scale=1440:-1" \
    -loop 0 -quality 80 "$root/compare/$name.webp"
  ffmpeg -y -loglevel error -i "$root/before/$name/%03d.png" -i "$root/after/$name/%03d.png" \
    -filter_complex "[0]select='not(mod(n\,5))',scale=320:-1,tile=6x1[a];[1]select='not(mod(n\,5))',scale=320:-1,tile=6x1[b];[a][b]vstack" \
    -frames:v 1 "$root/compare/$name-strip.png"
done
