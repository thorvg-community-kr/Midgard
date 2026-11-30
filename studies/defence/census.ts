// What the play area holds on a seed: its size, its ground, its trees and rocks, and its ways in.
import { deposit } from '../../packages/engine/src/mining';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { DungeonKind, isWater, Terrain } from '../../packages/engine/src/world-types';
import { distance } from '../../packages/engine/src/geometry';

for (const seed of process.argv.slice(2).map(Number)) {
  const town = newOdinTown(seed), map = town.world, area = playArea(map), camp = map.camp();
  let tiles = 0, land = 0, trees = 0, rocks = 0;
  for (let y = area.box.top; y < area.box.bottom; ++y)
    for (let x = area.box.left; x < area.box.right; ++x) {
      if (!area.inside[y * area.width + x]) continue;
      ++tiles;
      const tile = map.at(x, y);
      if (!isWater(tile.terrain)) ++land;
      trees += tile.trees;
      if (tile.terrain === Terrain.Rock && deposit(map, x, y)) ++rocks;
    }
  console.log(`seed ${seed}: box ${area.box.right - area.box.left}x${area.box.bottom - area.box.top}, ${tiles} tiles, ${land} of land, ${area.land} walkable, ${trees} trees, ${rocks} rocks; World Tree's shore ${distance(area.shore, camp).toFixed(1)} tiles from the start`);
  area.entries.forEach((e, i) =>
    console.log(`   way in ${i}: gate (${(e.gate.x - camp.x).toFixed(0)},${(e.gate.y - camp.y).toFixed(0)}) from the start, width ${e.width}, mouth ${distance(e.gate, e.mouth).toFixed(1)} tiles out, kind ${e.lair < 0 ? '-' : DungeonKind[map.dungeons()[e.lair].kind]}`));
}
