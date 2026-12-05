#!/bin/sh
# days.sh <tag> <overrides a/b/c> [days]: the scripted player on each earned dawn of the seed-455 victory, one day each.
O=/tmp/claude-1000/balance-curve; T=/tmp/claude-1000/demo-video/take-E47cCa; tag=$1; P=$2; days=${3:-"1 2 3 4 5 6 7 8 9"}
for d in $days; do echo "$d"; done | xargs -P 4 -I@ sh -c "node studies/balance-curve/run.mjs curve 455 --user --map=2 --one --minutes=15 --load=$T/day-@.save --ovr='$P' --json=$O/$tag-@.json > $O/$tag-@.txt 2>&1"
for d in $days; do printf "d$d "; grep -h "^seed" $O/$tag-$d.txt | sed 's/.*reached, //' | cut -c1-110; grep -h "came at" $O/$tag-$d.txt | sed 's/^ */    /'; grep -h "day@start" $O/$tag-$d.txt | sed 's/.*OdinLow: //'; done
