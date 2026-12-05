// Map 2's valley as laid since 2026-12-05 against the wider one its earlier saves keep: its box on the screen and in
// tiles, ground, trees and rocks, trees near the start, the given fire against the lane, and room for buildings.
// node studies/side-map/run.mjs size <seeds...>
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { captureShore, restoreShore } from '../../packages/engine/src/saved-shore';
import { ShoreLayout } from '../../packages/engine/src/laid-worlds';
import { deposit } from '../../packages/engine/src/mining';
import { isWater, Terrain } from '../../packages/engine/src/world-types';
import { distance, point, project } from '../../packages/engine/src/geometry';
import { Structure } from '../../packages/engine/src/building-catalog';
import type { WorldMap } from '../../packages/engine/src/world-map';

setExperiments({ ...experimentDefaults(), sideMap: true });
function measure(map: WorldMap, fire?: { x: number; y: number }) {
  const area = playArea(map), camp = map.camp(), way = area.entries[area.way];
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity, tl = Infinity, tr = -Infinity, tt = Infinity, tb = -Infinity, trees = 0, rocks = 0, near = 0, open = 0;
  for (let cell = 0; cell < area.inside.length; ++cell) {
    if (!area.inside[cell]) continue;
    const x = cell % area.width, y = Math.floor(cell / area.width), tile = map.at(x, y);
    if (isWater(tile.terrain)) continue;
    const p = project(x + 0.5, y + 0.5);
    l = Math.min(l, p.x); r = Math.max(r, p.x); t = Math.min(t, p.y); b = Math.max(b, p.y);
    tl = Math.min(tl, x); tr = Math.max(tr, x); tt = Math.min(tt, y); tb = Math.max(tb, y);
    trees += tile.trees;
    if (tile.terrain === Terrain.Rock && deposit(map, x, y)) ++rocks;
    if (tile.trees && distance(point(x + 0.5, y + 0.5), camp) <= 6) near += tile.trees;
    // Open buildable ground off the lane (more than 3 tiles from the line from the gate to the start).
    const g = way.gate, d = distance(g, camp), k = Math.max(0, Math.min(1, ((x + 0.5 - g.x) * (camp.x - g.x) + (y + 0.5 - g.y) * (camp.y - g.y)) / (d * d))),
      off = distance(point(x + 0.5, y + 0.5), point(g.x + (camp.x - g.x) * k, g.y + (camp.y - g.y) * k));
    if (!tile.trees && (tile.terrain === Terrain.Grass || tile.terrain === Terrain.Meadow) && off > 3) ++open;
  }
  const fireOff = fire ? (() => {
    const g = way.gate, d = distance(g, camp), k = Math.max(0, Math.min(1, ((fire.x - g.x) * (camp.x - g.x) + (fire.y - g.y) * (camp.y - g.y)) / (d * d)));
    return distance(fire, point(g.x + (camp.x - g.x) * k, g.y + (camp.y - g.y) * k)).toFixed(1);
  })() : '-';
  return `screen ${(r - l).toFixed(0)}x${(b - t).toFixed(0)} px, tiles ${tr - tl + 1}x${tb - tt + 1}, walkable ${area.land}, trees ${trees}, rocks ${rocks}, trees within 6 of the start ${near}, open ground off the lane ${open}, gate to start ${distance(way.gate, camp).toFixed(1)} tiles, ways ${area.entries.length}, fire off the lane ${fireOff} tiles`;
}
for (const seed of process.argv.slice(2).map(Number)) {
  const town = newOdinTown(seed), fire = town.placed.find((b) => b.kind === Structure.Campfire);
  console.log(`seed ${seed} now:    ${measure(town.world, fire?.center)}`);
  const wide = restoreShore({ ...captureShore(town.world), layout: ShoreLayout.Side, absolute: true, resources: [] });
  console.log(`seed ${seed} before: ${measure(wide)}`);
}
