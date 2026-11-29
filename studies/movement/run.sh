#!/bin/sh
# Bundles and runs a movement study: studies/movement/run.sh jitter|paths [args]
cd "$(dirname "$0")/../.." || exit 1
name="$1"; shift
out="${TMPDIR:-/tmp}/midgard-movement-$name-$$.mjs"
npx esbuild "studies/movement/$name.ts" --bundle --platform=node --format=esm --log-level=warning --outfile="$out" && node "$out" "$@"
rm -f "$out"
