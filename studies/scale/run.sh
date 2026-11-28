#!/bin/sh
# Bundles and runs the measurement: studies/scale/run.sh [ticks]
cd "$(dirname "$0")/../.." || exit 1
out="${TMPDIR:-/tmp}/midgard-scale-measure.mjs"
npx esbuild studies/scale/measure.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$out" && node "$out" "$@"
rm -f "$out"
